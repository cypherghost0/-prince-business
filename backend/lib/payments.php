<?php
declare(strict_types=1);

require_once __DIR__ . '/http.php';

/*
 * Mobile-money collections through pawaPay (API v2).
 *   PAYMENT_DRIVER = pawapay | fake | none
 * "fake" simulates pawaPay for local testing only (APP_ENV=local): a deposit
 * completes ~8 seconds after it starts; phone numbers ending in 000 fail.
 */

const PAYMENT_PROVIDERS = [
    'MTN_MOMO_RWA' => 'MTN MoMo',
    'AIRTEL_RWA' => 'Airtel Money',
];

function paymentDriver(): string
{
    $driver = strtolower(env('PAYMENT_DRIVER', 'none'));
    if ($driver === 'fake') {
        return isLocalEnvironment() ? 'fake' : 'none';
    }
    if ($driver === 'pawapay' && env('PAWAPAY_API_TOKEN') !== '') {
        return 'pawapay';
    }
    return 'none';
}

function paymentCurrency(): string
{
    return strtoupper(env('PAWAPAY_CURRENCY', 'RWF'));
}

function pawapayBaseUrl(): string
{
    return strtolower(env('PAWAPAY_ENV', 'sandbox')) === 'production'
        ? 'https://api.pawapay.io'
        : 'https://api.sandbox.pawapay.io';
}

function uuidV4(): string
{
    $bytes = random_bytes(16);
    $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
    $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
}

function isUuid(string $value): bool
{
    return preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i', $value) === 1;
}

/** Predicts the provider from a Rwandan number: 078/079 MTN, 072/073 Airtel. */
function predictProvider(string $msisdn): ?string
{
    if (preg_match('/^2507[89]/', $msisdn) === 1) {
        return 'MTN_MOMO_RWA';
    }
    if (preg_match('/^2507[23]/', $msisdn) === 1) {
        return 'AIRTEL_RWA';
    }
    return null;
}

function pawapayCall(string $method, string $path, ?array $body = null): array
{
    return httpRequest(
        $method,
        pawapayBaseUrl() . $path,
        [
            'Authorization: Bearer ' . env('PAWAPAY_API_TOKEN'),
            'Content-Type: application/json',
            'Accept: application/json',
        ],
        $body === null ? null : json_encode($body, JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR),
        30
    );
}

function customerMessage(): string
{
    $message = preg_replace('/[^A-Za-z0-9 ]/', '', env('PAWAPAY_CUSTOMER_MESSAGE', 'Le Prince Business')) ?? '';
    $message = substr(trim($message), 0, 22);
    return strlen($message) >= 4 ? $message : 'Le Prince Business';
}

/**
 * Starts a deposit. Returns ['status' => ACCEPTED|REJECTED|UNKNOWN, 'failureCode', 'failureMessage'].
 * UNKNOWN means the outcome is uncertain (network/5xx); the status check decides later.
 */
function initiateDeposit(string $depositId, int $amount, string $phone, string $provider, string $reference): array
{
    if (paymentDriver() === 'fake') {
        return ['status' => 'ACCEPTED', 'failureCode' => null, 'failureMessage' => null];
    }

    try {
        [$status, $json] = pawapayCall('POST', '/v2/deposits', [
            'depositId' => $depositId,
            'amount' => (string)$amount,
            'currency' => paymentCurrency(),
            'payer' => [
                'type' => 'MMO',
                'accountDetails' => ['phoneNumber' => $phone, 'provider' => $provider],
            ],
            'customerMessage' => customerMessage(),
            'clientReferenceId' => substr($reference, 0, 60),
        ]);
    } catch (RuntimeException $error) {
        error_log('pawaPay initiate failed: ' . $error->getMessage());
        return ['status' => 'UNKNOWN', 'failureCode' => null, 'failureMessage' => null];
    }

    $result = (string)($json['status'] ?? '');
    if ($result === 'ACCEPTED' || $result === 'DUPLICATE_IGNORED') {
        return ['status' => 'ACCEPTED', 'failureCode' => null, 'failureMessage' => null];
    }
    if ($result === 'REJECTED' || ($status >= 400 && $status < 500)) {
        return [
            'status' => 'REJECTED',
            'failureCode' => (string)($json['failureReason']['failureCode'] ?? 'REJECTED'),
            'failureMessage' => (string)($json['failureReason']['failureMessage'] ?? 'The payment was rejected by the provider.'),
        ];
    }
    return ['status' => 'UNKNOWN', 'failureCode' => null, 'failureMessage' => null];
}

/**
 * Asks the provider for the deposit's current state.
 * Returns ['status' => PROCESSING|COMPLETED|FAILED|NOT_FOUND|UNKNOWN, ...].
 */
function fetchDepositStatus(array $payment): array
{
    if (paymentDriver() === 'fake') {
        if ((int)($payment['age_seconds'] ?? 0) < 8) {
            return ['status' => 'PROCESSING'];
        }
        return str_ends_with((string)$payment['phone'], '000')
            ? ['status' => 'FAILED', 'failureCode' => 'PAYMENT_NOT_APPROVED', 'failureMessage' => 'The customer did not approve the payment (simulated).']
            : ['status' => 'COMPLETED', 'providerTransactionId' => 'FAKE-' . substr((string)$payment['deposit_id'], 0, 8)];
    }
    if (paymentDriver() !== 'pawapay') {
        return ['status' => 'UNKNOWN'];
    }

    try {
        [$httpStatus, $json] = pawapayCall('GET', '/v2/deposits/' . rawurlencode((string)$payment['deposit_id']));
    } catch (RuntimeException $error) {
        error_log('pawaPay status check failed: ' . $error->getMessage());
        return ['status' => 'UNKNOWN'];
    }
    if ($httpStatus >= 500 || !is_array($json)) {
        return ['status' => 'UNKNOWN'];
    }
    if (($json['status'] ?? '') === 'NOT_FOUND') {
        return ['status' => 'NOT_FOUND'];
    }

    $data = $json['data'] ?? [];
    $state = (string)($data['status'] ?? '');
    if ($state === 'COMPLETED') {
        // Defensive: the provider must confirm the amount and currency we asked for.
        if ((int)round((float)($data['amount'] ?? 0)) !== (int)$payment['amount'] ||
            strtoupper((string)($data['currency'] ?? '')) !== (string)$payment['currency']) {
            error_log('pawaPay amount mismatch for deposit ' . $payment['deposit_id']);
            return ['status' => 'FAILED', 'failureCode' => 'AMOUNT_MISMATCH', 'failureMessage' => 'The confirmed amount does not match the sale.'];
        }
        return ['status' => 'COMPLETED', 'providerTransactionId' => (string)($data['providerTransactionId'] ?? '')];
    }
    if ($state === 'FAILED') {
        return [
            'status' => 'FAILED',
            'failureCode' => (string)($data['failureReason']['failureCode'] ?? 'FAILED'),
            'failureMessage' => (string)($data['failureReason']['failureMessage'] ?? 'The payment failed.'),
        ];
    }
    return ['status' => 'PROCESSING'];
}

function failureMessageFor(?string $code, ?string $fallback): string
{
    $messages = [
        'PAYMENT_NOT_APPROVED' => 'The customer did not approve the payment on their phone.',
        'INSUFFICIENT_BALANCE' => 'The customer does not have enough mobile-money balance.',
        'PAYER_NOT_FOUND' => 'This phone number is not registered for mobile money with the selected provider.',
        'PAYER_LIMIT_REACHED' => 'The customer has reached their mobile-money transaction limit.',
        'PAYMENT_IN_PROGRESS' => 'The customer already has a payment in progress. Ask them to finish it, then try again.',
        'INVALID_PHONE_NUMBER' => 'The phone number is not valid for the selected provider.',
        'AMOUNT_OUT_OF_BOUNDS' => 'The amount is outside the provider’s allowed limits.',
        'PROVIDER_TEMPORARILY_UNAVAILABLE' => 'The mobile-money provider is temporarily unavailable. Try again shortly or take cash.',
    ];
    return $messages[(string)$code] ?? ($fallback ?: 'The payment could not be completed.');
}
