<?php
declare(strict_types=1);

require_once __DIR__ . '/http.php';

/*
 * SMS and email delivery.
 *   SMS_DRIVER  = africastalking | twilio | log | none
 *   MAIL_DRIVER = smtp | log | none
 * The "log" drivers write messages to the PHP error log and are only
 * honoured outside production, so codes never end up in production logs.
 */

function smsDriver(): string
{
    $driver = strtolower(env('SMS_DRIVER', 'none'));
    if ($driver === 'log' && isProduction()) {
        return 'none';
    }
    return in_array($driver, ['africastalking', 'twilio', 'log'], true) ? $driver : 'none';
}

function mailDriver(): string
{
    $driver = strtolower(env('MAIL_DRIVER', 'none'));
    if ($driver === 'log' && isProduction()) {
        return 'none';
    }
    return in_array($driver, ['smtp', 'log'], true) ? $driver : 'none';
}

function smsAvailable(): bool
{
    return smsDriver() !== 'none';
}

function emailAvailable(): bool
{
    return mailDriver() !== 'none';
}

/**
 * Normalizes a phone number to international digits without "+".
 * Local Rwandan numbers (07XXXXXXXX) get the 250 country code.
 */
function normalizePhone(string $phone): ?string
{
    $digits = preg_replace('/[^0-9]/', '', $phone) ?? '';
    $defaultCountry = preg_replace('/[^0-9]/', '', env('DEFAULT_COUNTRY_CODE', '250')) ?? '250';
    if (str_starts_with($digits, '00')) {
        $digits = substr($digits, 2);
    } elseif (str_starts_with($digits, '0')) {
        $digits = $defaultCountry . substr($digits, 1);
    }
    if ($defaultCountry === '250' && str_starts_with($digits, '250') && preg_match('/^2507[2389][0-9]{7}$/', $digits) !== 1) {
        return null;
    }
    return preg_match('/^[1-9][0-9]{7,14}$/', $digits) === 1 ? $digits : null;
}

function maskPhone(string $phone): string
{
    $digits = preg_replace('/[^0-9]/', '', $phone) ?? '';
    return strlen($digits) < 6 ? '••••' : '+' . substr($digits, 0, 3) . ' ••• ••• ' . substr($digits, -3);
}

function maskEmail(string $email): string
{
    [$local, $domain] = array_pad(explode('@', $email, 2), 2, '');
    return substr($local, 0, 1) . str_repeat('•', max(2, strlen($local) - 1)) . '@' . $domain;
}

function sendSms(string $phone, string $message): void
{
    $to = normalizePhone($phone);
    if ($to === null) {
        throw new RuntimeException('The phone number is not valid for SMS.');
    }

    switch (smsDriver()) {
        case 'log':
            error_log('[PRINCE SMS to +' . $to . '] ' . $message);
            return;

        case 'africastalking':
            $username = env('AFRICASTALKING_USERNAME');
            $apiKey = env('AFRICASTALKING_API_KEY');
            if ($username === '' || $apiKey === '') {
                throw new RuntimeException("Africa's Talking is not configured.");
            }
            $host = $username === 'sandbox' ? 'https://api.sandbox.africastalking.com' : 'https://api.africastalking.com';
            $fields = ['username' => $username, 'to' => '+' . $to, 'message' => $message];
            if (env('AFRICASTALKING_SENDER_ID') !== '') {
                $fields['from'] = env('AFRICASTALKING_SENDER_ID');
            }
            [$status, $json, $raw] = httpRequest('POST', $host . '/version1/messaging', [
                'apiKey: ' . $apiKey,
                'Accept: application/json',
                'Content-Type: application/x-www-form-urlencoded',
            ], http_build_query($fields));
            $recipient = $json['SMSMessageData']['Recipients'][0] ?? null;
            if ($status >= 300 || !is_array($recipient) || !in_array((int)($recipient['statusCode'] ?? 0), [100, 101, 102], true)) {
                $reason = is_array($recipient) ? (string)($recipient['status'] ?? '') : substr($raw, 0, 200);
                throw new RuntimeException('SMS delivery failed: ' . $reason);
            }
            return;

        case 'twilio':
            $sid = env('TWILIO_ACCOUNT_SID');
            $token = env('TWILIO_AUTH_TOKEN');
            $from = env('TWILIO_FROM');
            if ($sid === '' || $token === '' || $from === '') {
                throw new RuntimeException('Twilio is not configured.');
            }
            $fields = ['To' => '+' . $to, 'Body' => $message];
            $fields[str_starts_with($from, 'MG') ? 'MessagingServiceSid' : 'From'] = $from;
            [$status, $json, $raw] = httpRequest(
                'POST',
                'https://api.twilio.com/2010-04-01/Accounts/' . rawurlencode($sid) . '/Messages.json',
                [
                    'Authorization: Basic ' . base64_encode($sid . ':' . $token),
                    'Content-Type: application/x-www-form-urlencoded',
                ],
                http_build_query($fields)
            );
            if ($status >= 300) {
                throw new RuntimeException('SMS delivery failed: ' . (string)($json['message'] ?? substr($raw, 0, 200)));
            }
            return;
    }

    throw new RuntimeException('SMS sending is not configured. Set SMS_DRIVER in .env.');
}

function sendEmail(string $to, string $subject, string $text): void
{
    if (filter_var($to, FILTER_VALIDATE_EMAIL) === false) {
        throw new RuntimeException('The email address is not valid.');
    }
    $subject = trim(str_replace(["\r", "\n"], ' ', $subject));

    switch (mailDriver()) {
        case 'log':
            error_log('[PRINCE EMAIL to ' . $to . '] ' . $subject . ' — ' . str_replace("\n", ' | ', $text));
            return;
        case 'smtp':
            smtpSend($to, $subject, $text);
            return;
    }
    throw new RuntimeException('Email sending is not configured. Set MAIL_DRIVER in .env.');
}

function smtpSend(string $to, string $subject, string $text): void
{
    $host = env('SMTP_HOST');
    $port = envInt('SMTP_PORT', 587);
    $encryption = strtolower(env('SMTP_ENCRYPTION', 'tls')); // tls (STARTTLS) | ssl | none
    $username = env('SMTP_USERNAME');
    $password = env('SMTP_PASSWORD');
    $from = env('MAIL_FROM_ADDRESS', $username);
    $fromName = str_replace(["\r", "\n", '"'], '', env('MAIL_FROM_NAME', 'Le Prince Business Group'));
    if ($host === '' || filter_var($from, FILTER_VALIDATE_EMAIL) === false) {
        throw new RuntimeException('SMTP is not configured. Set SMTP_HOST and MAIL_FROM_ADDRESS in .env.');
    }

    $context = stream_context_create(['ssl' => [
        'verify_peer' => true,
        'verify_peer_name' => true,
        'peer_name' => $host,
    ]]);
    $socket = @stream_socket_client(
        ($encryption === 'ssl' ? 'ssl://' : 'tcp://') . $host . ':' . $port,
        $errorNumber,
        $errorText,
        15,
        STREAM_CLIENT_CONNECT,
        $context
    );
    if ($socket === false) {
        throw new RuntimeException('Cannot connect to the SMTP server: ' . $errorText);
    }
    stream_set_timeout($socket, 20);

    $read = static function (array $expected) use ($socket): string {
        $response = '';
        while (($line = fgets($socket, 1024)) !== false) {
            $response .= $line;
            if (strlen($line) < 4 || $line[3] === ' ') {
                break;
            }
        }
        $code = (int)substr($response, 0, 3);
        if (!in_array($code, $expected, true)) {
            throw new RuntimeException('SMTP error: ' . trim($response ?: 'no response'));
        }
        return $response;
    };
    $command = static function (string $line, array $expected) use ($socket, $read): string {
        fwrite($socket, $line . "\r\n");
        return $read($expected);
    };

    try {
        $heloName = preg_replace('/[^A-Za-z0-9.-]/', '', (string)gethostname()) ?: 'localhost';
        $read([220]);
        $command('EHLO ' . $heloName, [250]);
        if ($encryption === 'tls') {
            $command('STARTTLS', [220]);
            $crypto = STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT;
            if (defined('STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT')) {
                $crypto |= STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT;
            }
            if (!stream_socket_enable_crypto($socket, true, $crypto)) {
                throw new RuntimeException('Could not start TLS with the SMTP server.');
            }
            $command('EHLO ' . $heloName, [250]);
        }
        if ($username !== '') {
            $command('AUTH LOGIN', [334]);
            $command(base64_encode($username), [334]);
            $command(base64_encode($password), [235]);
        }
        $command('MAIL FROM:<' . $from . '>', [250]);
        $command('RCPT TO:<' . $to . '>', [250, 251]);
        $command('DATA', [354]);

        $domain = substr((string)strrchr($from, '@'), 1) ?: 'localhost';
        $headers = [
            'Date: ' . date(DATE_RFC2822),
            'From: "' . $fromName . '" <' . $from . '>',
            'To: <' . $to . '>',
            'Subject: =?UTF-8?B?' . base64_encode($subject) . '?=',
            'Message-ID: <' . bin2hex(random_bytes(12)) . '@' . $domain . '>',
            'MIME-Version: 1.0',
            'Content-Type: text/plain; charset=UTF-8',
            'Content-Transfer-Encoding: base64',
        ];
        $message = implode("\r\n", $headers) . "\r\n\r\n" .
            rtrim(chunk_split(base64_encode($text), 76, "\r\n")) . "\r\n.";
        $command($message, [250]);
        $command('QUIT', [221]);
    } finally {
        fclose($socket);
    }
}

/**
 * Sends to a user through SMS and/or email. Best-effort: failures are logged,
 * never thrown, so a notification problem cannot break the main action.
 */
function notifyUser(array $userRow, string $subject, string $message): void
{
    $profile = json_decode((string)($userRow['profile_json'] ?? ''), true);
    $phone = is_array($profile) ? (string)($profile['phone'] ?? '') : '';
    $email = (string)($userRow['email'] ?? '');

    if ($email !== '' && emailAvailable()) {
        try {
            sendEmail($email, $subject, $message);
        } catch (Throwable $error) {
            error_log('Email notification failed: ' . $error->getMessage());
        }
    }
    if ($phone !== '' && smsAvailable()) {
        try {
            sendSms($phone, $message);
        } catch (Throwable $error) {
            error_log('SMS notification failed: ' . $error->getMessage());
        }
    }
}
