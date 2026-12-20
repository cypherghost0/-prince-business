<?php
declare(strict_types=1);

ini_set('display_errors', '0');
ini_set('log_errors', '1');

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/lib/totp.php';
require_once __DIR__ . '/lib/notify.php';
require_once __DIR__ . '/lib/payments.php';

header('Content-Type: application/json; charset=utf-8');
sendSecurityHeaders(true);

final class ApiException extends RuntimeException
{
    public int $status;

    public function __construct(string $message, int $status)
    {
        parent::__construct($message);
        $this->status = $status;
    }
}

function respond(array $payload, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function fail(string $message, int $status): void
{
    throw new ApiException($message, $status);
}

function requestBody(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || strlen($raw) > 7_000_000) {
        fail('Request is too large.', 413);
    }
    if ($raw === '') {
        return [];
    }

    try {
        $body = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
    } catch (JsonException $error) {
        fail('Request body must be valid JSON.', 400);
    }

    if (!is_array($body)) {
        fail('Request body must be a JSON object.', 400);
    }

    return $body;
}

function checkSameOrigin(): void
{
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin === '') {
        return;
    }

    $originHost = parse_url($origin, PHP_URL_HOST);
    $originPort = parse_url($origin, PHP_URL_PORT);
    $requestHost = $_SERVER['HTTP_HOST'] ?? '';
    $request = parse_url('//' . $requestHost);

    if (!$originHost || strtolower($originHost) !== strtolower((string)($request['host'] ?? '')) ||
        ($originPort && $originPort !== ($request['port'] ?? null))) {
        fail('Cross-origin requests are not allowed.', 403);
    }
}

function requireCsrf(): void
{
    $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (empty($_SESSION['csrf']) || !is_string($token) ||
        !hash_equals((string)$_SESSION['csrf'], $token)) {
        fail('Your security token expired. Reload the page and try again.', 419);
    }
}

function authenticatedUser(bool $required = true): ?array
{
    if (empty($_SESSION['user_id'])) {
        if ($required) {
            fail('Please sign in again.', 401);
        }
        return null;
    }

    if (time() - (int)($_SESSION['last_activity'] ?? 0) > sessionIdleSeconds()) {
        resetSession();
        if ($required) {
            fail('Your session expired. Please sign in again.', 401);
        }
        return null;
    }

    $user = userById((int)$_SESSION['user_id']);

    if (!$user || !(int)$user['is_active'] ||
        (int)$user['session_version'] !== (int)($_SESSION['session_version'] ?? -1)) {
        resetSession();
        if ($required) {
            fail('Your session is no longer valid. Please sign in again.', 401);
        }
        return null;
    }

    $_SESSION['last_activity'] = time();
    return $user;
}

/** Clears the session but keeps a fresh CSRF token so the sign-in form keeps working. */
function resetSession(): void
{
    $_SESSION = [];
    session_regenerate_id(true);
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
}

function requireRole(array $roles): array
{
    $user = authenticatedUser();
    if (!in_array($user['role'], $roles, true)) {
        fail('You do not have permission to perform this action.', 403);
    }
    return $user;
}

function roleCode(string $role): string
{
    $role = strtoupper(trim($role));
    $aliases = [
        'BUSINESS OWNER' => 'OWNER',
        'STOCK MANAGER' => 'STOCK',
        'IT SYSTEM MANAGER' => 'IT',
    ];
    return $aliases[$role] ?? $role;
}

function passwordIsStrong(string $password): bool
{
    return strlen($password) >= 8 &&
        preg_match('/[A-Z]/', $password) === 1 &&
        preg_match('/[a-z]/', $password) === 1 &&
        preg_match('/[0-9]/', $password) === 1 &&
        preg_match('/[^A-Za-z0-9]/', $password) === 1;
}

function clientIp(): string
{
    return substr((string)($_SERVER['REMOTE_ADDR'] ?? 'unknown'), 0, 45);
}

function recordAttempt(string $kind, string $username = ''): void
{
    $insert = database()->prepare('INSERT INTO auth_attempts (ip, username, kind) VALUES (?, ?, ?)');
    $insert->execute([clientIp(), strtolower(substr($username, 0, 120)), $kind]);
    if (random_int(1, 100) === 1) {
        database()->exec('DELETE FROM auth_attempts WHERE created_at < NOW() - INTERVAL 1 DAY');
    }
}

function countAttempts(string $kind, int $minutes, ?string $username = null): int
{
    $sql = 'SELECT COUNT(*) FROM auth_attempts WHERE kind = ? AND ip = ? AND created_at > NOW() - INTERVAL ? MINUTE';
    $params = [$kind, clientIp(), $minutes];
    if ($username !== null) {
        $sql .= ' AND username = ?';
        $params[] = strtolower($username);
    }
    $query = database()->prepare($sql);
    $query->execute($params);
    return (int)$query->fetchColumn();
}

/**
 * Throttles by client IP (and username where given) instead of locking the
 * account itself, so nobody can lock a colleague out by guessing on purpose.
 */
function throttle(string $kind, int $limit, int $minutes, ?string $username = null): void
{
    if (countAttempts($kind, $minutes, $username) >= $limit) {
        fail('Too many attempts. Wait ' . $minutes . ' minutes and try again.', 429);
    }
}

function validateImageDataUrl(mixed $value, string $label, int $maxBytes = 1_200_000): string
{
    if ($value === null || $value === '') {
        return '';
    }
    if (!is_string($value) ||
        preg_match('#^data:(image/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$#', $value, $parts) !== 1) {
        fail($label . ' must be a JPG, PNG or WebP image.', 422);
    }
    $contents = base64_decode($parts[2], true);
    if ($contents === false || strlen($contents) > $maxBytes) {
        fail($label . ' exceeds the allowed file size.', 413);
    }
    if ((new finfo(FILEINFO_MIME_TYPE))->buffer($contents) !== $parts[1]) {
        fail($label . ' file content does not match its file type.', 422);
    }
    return $value;
}

function validatePdfDataUrl(mixed $value, string $label): string
{
    if ($value === null || $value === '') {
        return '';
    }
    validateRegistrationFile(is_string($value) ? $value : '', 'application/pdf', 1_500_000, $label);
    return (string)$value;
}

function validateEmail(mixed $value): ?string
{
    $email = strtolower(trim((string)($value ?? '')));
    if ($email === '') {
        return null;
    }
    if (strlen($email) > 190 || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
        fail('Enter a valid email address.', 422);
    }
    return $email;
}

function validateAddressParts(mixed $value): array
{
    $result = [];
    foreach (['province', 'district', 'sector', 'cell', 'village'] as $field) {
        $part = is_array($value) ? ($value[$field] ?? '') : '';
        if (!is_string($part) || strlen($part) > 120) {
            fail('Address fields must be short text values.', 422);
        }
        $result[$field] = trim($part);
    }
    return $result;
}

function validateShortText(mixed $value, string $label, int $max = 160): string
{
    if ($value !== null && !is_scalar($value)) {
        fail($label . ' is not valid.', 422);
    }
    $text = trim((string)($value ?? ''));
    if (strlen($text) > $max) {
        fail($label . ' is too long.', 422);
    }
    return $text;
}

/** Cleans every profile field accepted from a client. */
function sanitizeProfile(array $profile): array
{
    $clean = [];
    foreach (['phone', 'fatherName', 'fatherPhone', 'motherName', 'motherPhone', 'address', 'nationalIdName', 'capitalContractName'] as $field) {
        if (array_key_exists($field, $profile)) {
            $clean[$field] = validateShortText($profile[$field], $field, $field === 'address' ? 400 : 160);
        }
    }
    if (array_key_exists('gender', $profile)) {
        $gender = (string)$profile['gender'];
        $clean['gender'] = in_array($gender, ['Female', 'Male', 'Other'], true) ? $gender : '';
    }
    if (array_key_exists('addressParts', $profile)) {
        $clean['addressParts'] = validateAddressParts($profile['addressParts']);
    }
    if (array_key_exists('image', $profile)) {
        $clean['image'] = validateImageDataUrl($profile['image'], 'Profile photo');
    }
    if (array_key_exists('nationalId', $profile)) {
        $clean['nationalId'] = validatePdfDataUrl($profile['nationalId'], 'National ID');
    }
    if (array_key_exists('capitalContract', $profile)) {
        $clean['capitalContract'] = validatePdfDataUrl($profile['capitalContract'], 'Capital contract');
    }
    return $clean;
}

function validateRegistrationFile(string $dataUrl, string $mimeType, int $maxBytes, string $label): void
{
    $prefix = 'data:' . $mimeType . ';base64,';
    if (strncmp($dataUrl, $prefix, strlen($prefix)) !== 0) {
        fail($label . ' must be a valid ' . ($mimeType === 'application/pdf' ? 'PDF' : 'JPG') . ' file.', 422);
    }

    $contents = base64_decode(substr($dataUrl, strlen($prefix)), true);
    if ($contents === false || strlen($contents) > $maxBytes) {
        fail($label . ' exceeds the allowed file size.', 413);
    }

    $fileInfo = new finfo(FILEINFO_MIME_TYPE);
    if ($fileInfo->buffer($contents) !== $mimeType) {
        fail($label . ' file content does not match its file type.', 422);
    }
}

function profileFields(array $profile): array
{
    $fields = [
        'phone', 'fatherName', 'fatherPhone', 'motherName', 'motherPhone',
        'gender', 'address', 'addressParts', 'image', 'nationalId',
        'nationalIdName', 'capitalContract', 'capitalContractName',
        'createdFromApproval',
    ];
    $result = [];
    foreach ($fields as $field) {
        if (array_key_exists($field, $profile)) {
            $result[$field] = $profile[$field];
        }
    }
    return $result;
}

function publicUser(array $row, bool $includePrivate = false, bool $includeContact = true): array
{
    $email = (string)($row['email'] ?? '');
    $profile = json_decode((string)$row['profile_json'], true);
    if (!is_array($profile)) {
        $profile = [];
    }
    unset($profile['password'], $profile['password_hash']);
    if (!$includePrivate) {
        unset(
            $profile['nationalId'],
            $profile['nationalIdName'],
            $profile['capitalContract'],
            $profile['capitalContractName'],
            $profile['fatherName'],
            $profile['fatherPhone'],
            $profile['motherName'],
            $profile['motherPhone']
        );
    }
    if (!$includeContact) {
        unset(
            $profile['phone'],
            $profile['address'],
            $profile['addressParts'],
            $profile['gender'],
            $profile['image']
        );
    }

    $result = array_merge($profile, [
        'id' => (int)$row['id'],
        'username' => $row['username'],
        'name' => $row['name'],
        'role' => $row['role'],
    ]);
    if ($includeContact) {
        $result['email'] = $email;
    }
    return $result;
}

/** The signed-in user's own view, including security settings. */
function selfUser(array $row): array
{
    return array_merge(publicUser($row, false, true), [
        'twoFactorMethod' => (string)($row['two_factor_method'] ?? 'none'),
        'twoFactorSetupRequired' => twoFactorSetupRequired($row),
    ]);
}

function twoFactorSetupRequired(array $row): bool
{
    return ($row['two_factor_method'] ?? 'none') === 'none' &&
        in_array(strtoupper((string)$row['role']), envList('TWO_FACTOR_REQUIRED_ROLES'), true);
}

function stateDefaults(): array
{
    return [
        'bar_products' => [],
        'bar_cashier_inventories' => (object)[],
        'bar_jibu_startup_materials' => (object)[],
        'bar_business_capital_allocations' => (object)[],
        'bar_startup_capital_evaluations' => (object)[],
        'bar_business_reports' => [],
        'bar_agency_banks' => (object)[],
        'bar_sales' => [],
        'bar_purchase_orders' => [],
        'bar_business' => [
            'name' => 'MY BAR',
            'location' => 'Kigali, Rwanda',
            'phone' => '',
            'logo' => '',
        ],
        'bar_stock_requests' => [],
        'bar_activity_log' => [],
        'bar_stock_profit_reports' => [],
    ];
}

function normalizedJson(mixed $value): string
{
    if (is_object($value)) {
        $value = (array)$value;
    }
    if (is_array($value)) {
        $isList = $value === [] || array_keys($value) === range(0, count($value) - 1);
        if (!$isList) {
            ksort($value);
        }
        foreach ($value as &$child) {
            $child = json_decode(normalizedJson($child), true);
        }
        unset($child);
    }
    return json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
}

function canWriteStateKey(string $key, string $role): bool
{
    $permissions = [
        'bar_products' => ['IT', 'OWNER', 'STOCK'],
        'bar_cashier_inventories' => ['IT', 'OWNER', 'STOCK', 'CASHIER', 'JIBU', 'AGENCY BANKING', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'],
        'bar_jibu_startup_materials' => ['IT', 'STOCK', 'JIBU'],
        'bar_business_capital_allocations' => ['IT', 'OWNER'],
        'bar_startup_capital_evaluations' => ['IT', 'STOCK', 'CASHIER', 'JIBU', 'AGENCY BANKING', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'],
        'bar_business_reports' => ['IT', 'OWNER', 'STOCK', 'CASHIER', 'JIBU', 'AGENCY BANKING', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'],
        'bar_agency_banks' => ['IT', 'AGENCY BANKING'],
        'bar_sales' => ['IT', 'OWNER', 'CASHIER', 'JIBU', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'],
        'bar_purchase_orders' => ['IT', 'OWNER', 'CASHIER', 'WAITER'],
        'bar_business' => ['IT', 'OWNER'],
        'bar_stock_requests' => ['IT', 'OWNER', 'STOCK', 'CASHIER', 'JIBU', 'AGENCY BANKING', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'],
        'bar_activity_log' => ['IT', 'OWNER', 'STOCK', 'CASHIER', 'JIBU', 'WAITER', 'AGENCY BANKING', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'],
        'bar_stock_profit_reports' => ['IT', 'STOCK'],
    ];
    return isset($permissions[$key]) && in_array($role, $permissions[$key], true);
}

function canReadStateKey(string $key, string $role): bool
{
    $permissions = [
        'bar_products' => ['IT', 'OWNER', 'STOCK', 'CASHIER', 'JIBU', 'WAITER', 'AGENCY BANKING', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'],
        'bar_cashier_inventories' => ['IT', 'OWNER', 'STOCK', 'CASHIER', 'WAITER', 'JIBU', 'AGENCY BANKING', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'],
        'bar_jibu_startup_materials' => ['IT', 'STOCK', 'JIBU'],
        'bar_business_capital_allocations' => ['IT', 'OWNER', 'STOCK', 'CASHIER', 'JIBU', 'AGENCY BANKING', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'],
        'bar_startup_capital_evaluations' => ['IT', 'OWNER', 'STOCK', 'CASHIER', 'JIBU', 'AGENCY BANKING', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'],
        'bar_business_reports' => ['IT', 'OWNER', 'STOCK', 'CASHIER', 'JIBU', 'AGENCY BANKING', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'],
        'bar_agency_banks' => ['IT', 'OWNER', 'AGENCY BANKING'],
        'bar_sales' => ['IT', 'OWNER', 'CASHIER', 'JIBU', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'],
        'bar_purchase_orders' => ['IT', 'OWNER', 'CASHIER', 'WAITER'],
        'bar_business' => ['IT', 'OWNER', 'STOCK', 'CASHIER', 'JIBU', 'WAITER', 'AGENCY BANKING', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'],
        'bar_stock_requests' => ['IT', 'OWNER', 'STOCK', 'CASHIER', 'JIBU', 'AGENCY BANKING', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'],
        'bar_activity_log' => ['IT', 'OWNER', 'STOCK', 'CASHIER', 'JIBU', 'WAITER', 'AGENCY BANKING', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'],
        'bar_stock_profit_reports' => ['IT', 'OWNER', 'STOCK'],
    ];
    return isset($permissions[$key]) && in_array($role, $permissions[$key], true);
}

function canManageWholeStateKey(string $key, string $role): bool
{
    $permissions = [
        'bar_cashier_inventories' => ['IT', 'OWNER', 'STOCK'],
        'bar_jibu_startup_materials' => ['IT', 'STOCK'],
        'bar_business_capital_allocations' => ['IT', 'OWNER'],
        'bar_startup_capital_evaluations' => ['IT', 'OWNER', 'STOCK'],
        'bar_business_reports' => ['IT', 'OWNER'],
        'bar_agency_banks' => ['IT', 'OWNER'],
        'bar_sales' => ['IT', 'OWNER'],
        'bar_purchase_orders' => ['IT', 'OWNER', 'CASHIER'],
        'bar_stock_requests' => ['IT', 'OWNER', 'STOCK'],
        'bar_stock_profit_reports' => ['IT', 'OWNER', 'STOCK'],
    ];
    return isset($permissions[$key]) && in_array($role, $permissions[$key], true);
}

function isOwnerRole(array $user): bool
{
    return in_array($user['role'], ['IT', 'OWNER'], true);
}

/**
 * Old rows only carry a display name. They are matched by name only when no
 * other account shares that name, so a duplicate name cannot grant access.
 */
function legacyNameIsUnique(string $name): bool
{
    static $cache = [];
    if (!array_key_exists($name, $cache)) {
        $query = database()->prepare('SELECT COUNT(*) FROM users WHERE name = ?');
        $query->execute([$name]);
        $cache[$name] = (int)$query->fetchColumn() === 1;
    }
    return $cache[$name];
}

function rowBelongsToUser(array $row, string $username, string $name, ?string $field): bool
{
    if ($field !== null && isset($row[$field])) {
        return (string)$row[$field] === $username;
    }
    if (!legacyNameIsUnique($name)) {
        return false;
    }
    $legacyField = match ($field) {
        'cashierUsername' => 'cashier',
        'submittedByUsername' => 'submittedBy',
        'requestedByUsername' => 'requestedBy',
        'waiterUsername' => 'waiter',
        default => 'by',
    };
    return isset($row[$legacyField]) && (string)$row[$legacyField] === $name;
}

function activityBelongsToUser(array $row, string $username, string $name, string $role): bool
{
    if (isset($row['username'])) {
        return (string)$row['username'] === $username;
    }
    return legacyNameIsUnique($name) &&
        (string)($row['by'] ?? '') === $name && (string)($row['role'] ?? '') === $role;
}

function filterStateForUser(array $state, array $user): array
{
    $role = $user['role'];
    $username = (string)$user['username'];
    $name = (string)$user['name'];
    foreach (array_keys($state) as $key) {
        if (!canReadStateKey($key, $role)) {
            unset($state[$key]);
            continue;
        }
        if (in_array($key, [
            'bar_cashier_inventories',
            'bar_jibu_startup_materials',
            'bar_business_capital_allocations',
            'bar_startup_capital_evaluations',
            'bar_agency_banks',
        ], true)) {
            $collection = is_array($state[$key]) ? $state[$key] : (array)$state[$key];
            if ($key === 'bar_cashier_inventories' && $role === 'WAITER') {
                $cashierUsers = database()->query(
                    'SELECT username, role FROM users WHERE is_active = 1'
                )->fetchAll();
                $cashierUsernames = [];
                foreach ($cashierUsers as $cashier) {
                    if (roleCode((string)$cashier['role']) === 'CASHIER') {
                        $cashierUsernames[] = (string)$cashier['username'];
                    }
                }

                $collection = array_intersect_key($collection, array_flip($cashierUsernames));
                $visibleFields = array_flip(['id', 'name', 'price', 'quantity']);
                foreach ($collection as $cashierUsername => $inventory) {
                    $visibleInventory = [];
                    $products = is_array($inventory) ? $inventory : [];
                    foreach ($products as $product) {
                        if (!is_array($product) || (float)($product['quantity'] ?? 0) <= 0) {
                            continue;
                        }
                        $visibleInventory[] = array_intersect_key($product, $visibleFields);
                    }
                    $collection[$cashierUsername] = $visibleInventory;
                }
                $state[$key] = (object)$collection;
                continue;
            }
            if (!isOwnerRole($user) && !canManageWholeStateKey($key, $role)) {
                $collection = isset($collection[$username])
                    ? [$username => $collection[$username]]
                    : [];
            }
            $state[$key] = (object)$collection;
            continue;
        }
        if (isOwnerRole($user) || canManageWholeStateKey($key, $role)) {
            continue;
        }

        if ($key === 'bar_sales') {
            $state[$key] = array_values(array_filter(
                is_array($state[$key]) ? $state[$key] : [],
                static fn($row): bool => is_array($row) && rowBelongsToUser($row, $username, $name, 'cashierUsername')
            ));
        } elseif ($key === 'bar_business_reports') {
            $state[$key] = array_values(array_filter(
                is_array($state[$key]) ? $state[$key] : [],
                static fn($row): bool => is_array($row) && rowBelongsToUser($row, $username, $name, 'submittedByUsername')
            ));
        } elseif ($key === 'bar_stock_requests') {
            $state[$key] = array_values(array_filter(
                is_array($state[$key]) ? $state[$key] : [],
                static fn($row): bool => is_array($row) && rowBelongsToUser($row, $username, $name, 'requestedByUsername')
            ));
        } elseif ($key === 'bar_purchase_orders' && $role === 'WAITER') {
            $state[$key] = array_values(array_filter(
                is_array($state[$key]) ? $state[$key] : [],
                static fn($row): bool => is_array($row) && rowBelongsToUser($row, $username, $name, 'waiterUsername')
            ));
        } elseif ($key === 'bar_activity_log' && !in_array($role, ['STOCK'], true)) {
            $state[$key] = array_values(array_filter(
                is_array($state[$key]) ? $state[$key] : [],
                static fn($row): bool => is_array($row) && activityBelongsToUser($row, $username, $name, $role)
            ));
        }
    }
    return $state;
}

function mergeScopedState(string $key, mixed $existing, mixed $submitted, array $user): mixed
{
    if ($key === 'bar_business_capital_allocations' && is_array($submitted)) {
        $submitted = (array)$submitted;
        if (!isOwnerRole($user)) {
            $submitted = [];
        }
        unset($submitted[$user['username']]);
        $eligibleRoles = ['CASHIER', 'STOCK', 'JIBU', 'AGENCY BANKING', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'];
        foreach (array_keys($submitted) as $username) {
            $find = database()->prepare('SELECT role FROM users WHERE username = ? AND is_active = 1');
            $find->execute([(string)$username]);
            $role = $find->fetchColumn();
            if (!is_string($role) || !in_array($role, $eligibleRoles, true)) {
                unset($submitted[$username]);
            }
        }
    }
    if (isOwnerRole($user) || canManageWholeStateKey($key, $user['role']) ||
        !is_array($existing) || !is_array($submitted)) {
        return $submitted;
    }
    $username = (string)$user['username'];
    $name = (string)$user['name'];
    $role = (string)$user['role'];

    if (in_array($key, [
        'bar_cashier_inventories',
        'bar_jibu_startup_materials',
        'bar_business_capital_allocations',
        'bar_startup_capital_evaluations',
        'bar_agency_banks',
    ], true)) {
        if (array_key_exists($username, $submitted)) {
            $existing[$username] = $submitted[$username];
        } else {
            unset($existing[$username]);
        }
        return $existing;
    }

    $field = match ($key) {
        'bar_sales' => 'cashierUsername',
        'bar_business_reports' => 'submittedByUsername',
        'bar_stock_requests' => 'requestedByUsername',
        'bar_purchase_orders' => 'waiterUsername',
        default => null,
    };
    if ($field !== null) {
        $scope = static fn($row): bool => is_array($row) &&
            rowBelongsToUser($row, $username, $name, $field);
        $merged = array_values(array_filter($existing, static fn($row): bool => !$scope($row)));
        foreach ($submitted as $row) {
            if (is_array($row) && $scope($row)) {
                $merged[] = $row;
            }
        }
        return $merged;
    }

    if ($key === 'bar_activity_log') {
        $scope = static fn($row): bool => is_array($row) && activityBelongsToUser($row, $username, $name, $role);
        $merged = array_values(array_filter($existing, static fn($row): bool => !$scope($row)));
        foreach ($submitted as $row) {
            if (is_array($row) && $scope($row)) {
                $merged[] = $row;
            }
        }
        return $merged;
    }

    return $submitted;
}

function canWriteProducts(mixed $oldValue, mixed $newValue, array $user): bool
{
    if (in_array($user['role'], ['IT', 'OWNER', 'STOCK'], true)) {
        return true;
    }
    if (!in_array($user['role'], ['CASHIER', 'JIBU'], true) ||
        !is_array($oldValue) || !is_array($newValue)) {
        return false;
    }

    $existing = [];
    foreach ($oldValue as $product) {
        if (!is_array($product) || !isset($product['id'])) {
            return false;
        }
        $existing[(string)$product['id']] = $product;
    }

    $seen = [];
    foreach ($newValue as $product) {
        if (!is_array($product) || !isset($product['id'])) {
            return false;
        }
        $id = (string)$product['id'];
        if (isset($seen[$id])) {
            return false;
        }
        $seen[$id] = true;

        if (isset($existing[$id])) {
            if (normalizedJson($existing[$id]) !== normalizedJson($product)) {
                return false;
            }
            unset($existing[$id]);
            continue;
        }

        if (($product['createdBy'] ?? '') !== $user['username'] ||
            (float)($product['price'] ?? -1) !== 0.0 ||
            (int)($product['quantity'] ?? -1) !== 0 ||
            !empty($product['priceSet'])) {
            return false;
        }
    }

    return $existing === [];
}

function canWriteInventories(mixed $oldValue, mixed $newValue, array $user): bool
{
    if (in_array($user['role'], ['IT', 'OWNER', 'STOCK'], true)) {
        return true;
    }
    if (!in_array($user['role'], ['CASHIER', 'JIBU', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'], true) ||
        !is_array($oldValue) || !is_array($newValue)) {
        return false;
    }

    $username = (string)$user['username'];
    $inventoryKeys = array_unique(array_merge(array_keys($oldValue), array_keys($newValue)));
    foreach ($inventoryKeys as $key) {
        if ((string)$key !== $username &&
            normalizedJson($oldValue[$key] ?? null) !== normalizedJson($newValue[$key] ?? null)) {
            return false;
        }
    }

    $oldItems = $oldValue[$username] ?? [];
    $newItems = $newValue[$username] ?? [];
    if (!is_array($oldItems) || !is_array($newItems)) {
        return false;
    }

    $isOwnShop = in_array($user['role'], ['MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'], true);
    $source = str_replace(' ', '_', $user['role']) . '_OWN';
    $existing = [];
    foreach ($oldItems as $item) {
        if (!is_array($item) || !isset($item['id'])) {
            return false;
        }
        $existing[(string)$item['id']] = $item;
    }

    $seen = [];
    foreach ($newItems as $item) {
        if (!is_array($item) || !isset($item['id'])) {
            return false;
        }
        $id = (string)$item['id'];
        if (isset($seen[$id])) {
            return false;
        }
        $seen[$id] = true;

        if (!isset($existing[$id])) {
            $isDraft = in_array($user['role'], ['CASHIER', 'JIBU'], true) &&
                ($item['createdBy'] ?? '') === $username &&
                (float)($item['price'] ?? -1) === 0.0 &&
                (int)($item['quantity'] ?? -1) === 0 &&
                empty($item['priceSet']);
            $isNewOwnProduct = $isOwnShop &&
                ($item['ownerUsername'] ?? '') === $username &&
                ($item['source'] ?? '') === $source &&
                (float)($item['price'] ?? 0) > 0 &&
                (int)($item['quantity'] ?? -1) >= 0 &&
                !empty($item['priceSet']);
            if (!$isDraft && !$isNewOwnProduct) {
                return false;
            }
            continue;
        }

        $previous = $existing[$id];
        unset($existing[$id]);
        $isOwnProduct = $isOwnShop &&
            ($previous['ownerUsername'] ?? '') === $username &&
            ($previous['source'] ?? '') === $source;
        if ($isOwnProduct) {
            if (($item['ownerUsername'] ?? '') !== $username ||
                ($item['source'] ?? '') !== $source ||
                (float)($item['price'] ?? 0) <= 0 ||
                (int)($item['quantity'] ?? -1) < 0 ||
                empty($item['priceSet'])) {
                return false;
            }
        } elseif ((int)($item['quantity'] ?? -1) > (int)($previous['quantity'] ?? 0)) {
            return false;
        } else {
            $previousQuantity = $previous['quantity'] ?? null;
            $itemQuantity = $item['quantity'] ?? null;
            unset($previous['quantity'], $item['quantity']);
            if (normalizedJson($previous) !== normalizedJson($item)) {
                return false;
            }
            if ($previousQuantity === null || $itemQuantity === null) {
                return false;
            }
        }
    }

    foreach ($existing as $item) {
        if (!$isOwnShop ||
            ($item['ownerUsername'] ?? '') !== $username ||
            ($item['source'] ?? '') !== $source) {
            return false;
        }
    }
    return true;
}

const USER_COLUMNS = 'id, username, name, email, role, password_hash, profile_json, two_factor_method,
    totp_secret, totp_last_counter, session_version, is_active';

const SALES_ROLES = ['CASHIER', 'JIBU', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP'];

function rowsById(array $rows): array
{
    $result = [];
    foreach ($rows as $row) {
        if (is_array($row) && isset($row['id']) && is_scalar($row['id'])) {
            $result[(string)$row['id']] = $row;
        }
    }
    return $result;
}

function numberValue(mixed $value): ?float
{
    return (is_int($value) || is_float($value) || (is_string($value) && is_numeric($value)))
        ? (float)$value
        : null;
}

/**
 * Rules for users who may only touch their own rows: they cannot approve
 * their own stock requests, edit past sales, or record a sale without the
 * matching stock leaving their inventory and the payment being real.
 */
function validateScopedWrites(PDO $pdo, array $oldValues, array $newValues, array $user): void
{
    if (isOwnerRole($user)) {
        return;
    }
    $role = (string)$user['role'];
    $username = (string)$user['username'];
    $name = (string)$user['name'];

    if (array_key_exists('bar_stock_requests', $newValues) && !canManageWholeStateKey('bar_stock_requests', $role)) {
        $mine = static fn(array $rows): array => rowsById(array_filter(
            is_array($rows) ? $rows : [],
            static fn($row): bool => is_array($row) && rowBelongsToUser($row, $username, $name, 'requestedByUsername')
        ));
        $before = $mine((array)$oldValues['bar_stock_requests']);
        $after = $mine((array)$newValues['bar_stock_requests']);
        foreach ($after as $id => $row) {
            if (isset($before[$id])) {
                if (normalizedJson($before[$id]) !== normalizedJson($row)) {
                    fail('Submitted stock requests cannot be changed.', 403);
                }
                continue;
            }
            if (($row['status'] ?? '') !== 'PENDING' || !empty($row['approvedBy']) || !empty($row['approvedByUsername']) ||
                ($row['requestedByUsername'] ?? '') !== $username) {
                fail('New stock requests must be submitted as pending.', 403);
            }
        }
        foreach ($before as $id => $row) {
            if (!isset($after[$id]) && ($row['status'] ?? '') !== 'PENDING') {
                fail('Reviewed stock requests cannot be deleted.', 403);
            }
        }
    }

    if (!array_key_exists('bar_sales', $newValues) || !in_array($role, SALES_ROLES, true)) {
        return;
    }
    $mineSales = static fn(array $rows): array => rowsById(array_filter(
        $rows,
        static fn($row): bool => is_array($row) && rowBelongsToUser($row, $username, $name, 'cashierUsername')
    ));
    $beforeSales = $mineSales((array)$oldValues['bar_sales']);
    $afterSales = $mineSales((array)$newValues['bar_sales']);
    foreach ($beforeSales as $id => $row) {
        if (!isset($afterSales[$id]) || normalizedJson($afterSales[$id]) !== normalizedJson($row)) {
            fail('Recorded sales cannot be changed or deleted.', 403);
        }
    }

    $newSales = array_diff_key($afterSales, $beforeSales);
    if ($newSales === []) {
        return;
    }

    $inventoryBefore = rowsById((array)(((array)($oldValues['bar_cashier_inventories'] ?? []))[$username] ?? []));
    $inventoryAfter = rowsById((array)(((array)($newValues['bar_cashier_inventories'] ?? []))[$username] ?? []));
    $sold = [];

    foreach ($newSales as $saleId => $sale) {
        if (strlen((string)$saleId) > 64 || ($sale['cashierUsername'] ?? '') !== $username) {
            fail('The sale record is not valid.', 422);
        }
        $items = $sale['items'] ?? null;
        if (!is_array($items) || $items === [] || count($items) > 200) {
            fail('A sale must contain at least one product.', 422);
        }
        $computedTotal = 0.0;
        foreach ($items as $item) {
            $productId = is_array($item) && isset($item['productId']) && is_scalar($item['productId'])
                ? (string)$item['productId'] : null;
            $quantity = is_array($item) ? numberValue($item['quantity'] ?? null) : null;
            $price = is_array($item) ? numberValue($item['price'] ?? null) : null;
            if ($productId === null || $quantity === null || $price === null ||
                $quantity < 1 || floor($quantity) !== $quantity || $price < 0) {
                fail('A sale item is not valid.', 422);
            }
            $stocked = $inventoryBefore[$productId] ?? null;
            if ($stocked === null || abs((float)($stocked['price'] ?? -1) - $price) > 0.001) {
                fail('A sale item does not match the price in your stock.', 422);
            }
            $sold[$productId] = ($sold[$productId] ?? 0) + (int)$quantity;
            $computedTotal += $price * $quantity;
        }

        $total = numberValue($sale['total'] ?? null);
        $paid = numberValue($sale['paid'] ?? null);
        if ($total === null || abs($total - $computedTotal) > 0.01 || $paid === null) {
            fail('The sale total does not match its items.', 422);
        }

        $method = (string)($sale['paymentMethod'] ?? 'CASH');
        if ($method === 'CASH') {
            if ($paid + 0.001 < $total) {
                fail('Amount paid is not enough.', 422);
            }
        } elseif ($method === 'MOBILE_MONEY') {
            $reference = (string)($sale['paymentReference'] ?? '');
            $find = $pdo->prepare('SELECT * FROM payments WHERE deposit_id = ? FOR UPDATE');
            $find->execute([$reference]);
            $payment = $find->fetch();
            if (!$payment || $payment['status'] !== 'COMPLETED' || (int)$payment['created_by'] !== (int)$user['id'] ||
                (int)$payment['amount'] !== (int)round($total) || abs($paid - $total) > 0.001 || $payment['sale_id'] !== null) {
                fail('The mobile-money payment for this sale is not confirmed.', 422);
            }
            $link = $pdo->prepare('UPDATE payments SET sale_id = ? WHERE id = ?');
            $link->execute([(string)$saleId, $payment['id']]);
        } else {
            fail('Unsupported payment method.', 422);
        }
    }

    foreach ($sold as $productId => $quantity) {
        $before = (int)($inventoryBefore[$productId]['quantity'] ?? 0);
        $after = (int)($inventoryAfter[$productId]['quantity'] ?? 0);
        if ($after > $before - $quantity) {
            fail('Sold products must be deducted from your stock.', 422);
        }
    }
}

function loadStateValue(PDO $pdo, string $key): mixed
{
    $find = $pdo->prepare('SELECT state_value FROM app_state WHERE state_key = ? FOR UPDATE');
    $find->execute([$key]);
    $value = $find->fetchColumn();
    return $value === false
        ? json_decode(json_encode(stateDefaults()[$key], JSON_THROW_ON_ERROR), true)
        : json_decode((string)$value, true);
}

function userById(int $id): ?array
{
    $query = database()->prepare('SELECT ' . USER_COLUMNS . ' FROM users WHERE id = ?');
    $query->execute([$id]);
    $row = $query->fetch();
    return $row ?: null;
}

function addUser(array $profile, string $password): array
{
    $name = trim((string)($profile['name'] ?? ''));
    $username = trim((string)($profile['username'] ?? ''));
    $role = roleCode((string)($profile['role'] ?? ''));
    $allowedRoles = [
        'OWNER', 'STOCK', 'CASHIER', 'IT', 'JIBU', 'WAITER',
        'AGENCY BANKING', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP',
    ];
    if ($name === '' || strlen($name) > 160 || $username === '' || strlen($username) > 120) {
        fail('A valid name and username are required.', 422);
    }
    if (!in_array($role, $allowedRoles, true)) {
        fail('The selected user role is not supported.', 422);
    }
    if (!passwordIsStrong($password)) {
        fail('Password must be at least 8 characters and include uppercase and lowercase letters, a number, and a symbol.', 422);
    }

    $email = validateEmail($profile['email'] ?? null);
    $safeProfile = profileFields(sanitizeProfile($profile));
    try {
        $statement = database()->prepare(
            'INSERT INTO users (username, name, email, role, password_hash, profile_json)
             VALUES (?, ?, ?, ?, ?, ?)'
        );
        $statement->execute([
            $username,
            $name,
            $email,
            $role,
            password_hash($password, PASSWORD_DEFAULT),
            json_encode($safeProfile, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR),
        ]);
    } catch (PDOException $error) {
        if ((string)$error->getCode() === '23000') {
            fail('That username is already in use.', 409);
        }
        throw $error;
    }

    $row = userById((int)database()->lastInsertId());
    return publicUser($row, true);
}

function createRegistrationRequest(array $profile, string $password): void
{
    $name = trim((string)($profile['name'] ?? ''));
    $username = trim((string)($profile['username'] ?? ''));
    $role = 'CASHIER'; // Compatibility placeholder only; IT assigns the actual account role at approval.
    if ($name === '' || strlen($name) > 160 || $username === '' || strlen($username) > 120) {
        fail('A valid name and username are required.', 422);
    }
    if (!passwordIsStrong($password)) {
        fail('Password must be at least 8 characters and include uppercase and lowercase letters, a number, and a symbol.', 422);
    }

    foreach (['phone', 'fatherName', 'fatherPhone', 'motherName', 'motherPhone'] as $field) {
        if (trim((string)($profile[$field] ?? '')) === '') {
            fail('Complete all required registration form fields.', 422);
        }
    }
    if (!in_array((string)($profile['gender'] ?? ''), ['Female', 'Male', 'Other'], true)) {
        fail('Select a valid gender.', 422);
    }

    $addressParts = $profile['addressParts'] ?? null;
    if (!is_array($addressParts)) {
        fail('Complete all address fields.', 422);
    }
    foreach (['province', 'district', 'sector', 'cell', 'village'] as $field) {
        if (trim((string)($addressParts[$field] ?? '')) === '') {
            fail('Complete all address fields.', 422);
        }
    }

    $profile['email'] = validateEmail($profile['email'] ?? null) ?? '';
    $profile['name'] = $name;
    $profile['username'] = $username;
    unset($profile['role'], $profile['capitalContract'], $profile['capitalContractName']);
    $profile['address'] = implode(', ', array_map(
        static fn(string $part): string => trim((string)$addressParts[$part]),
        ['province', 'district', 'sector', 'cell', 'village']
    ));

    $image = (string)($profile['image'] ?? '');
    validateRegistrationFile($image, 'image/jpeg', 1_200_000, 'Profile photo');
    $nationalId = (string)($profile['nationalId'] ?? '');
    validateRegistrationFile($nationalId, 'application/pdf', 1_500_000, 'National ID');

    $safeProfile = profileFields(sanitizeProfile($profile));
    $safeProfile['email'] = $profile['email'];
    try {
        $pdo = database();
        $pdo->beginTransaction();
        $existing = $pdo->prepare(
            'SELECT 1 FROM users WHERE username = ?
             UNION ALL
             SELECT 1 FROM user_registration_requests WHERE username = ?
             LIMIT 1'
        );
        $existing->execute([$username, $username]);
        if ($existing->fetchColumn()) {
            $pdo->rollBack();
            fail('That username is already in use or has a pending request.', 409);
        }

        $insert = $pdo->prepare(
            'INSERT INTO user_registration_requests
             (username, name, role, password_hash, profile_json)
             VALUES (?, ?, ?, ?, ?)'
        );
        $insert->execute([
            $username,
            $name,
            $role,
            password_hash($password, PASSWORD_DEFAULT),
            json_encode($safeProfile, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR),
        ]);
        $pdo->commit();
    } catch (Throwable $error) {
        if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
            $pdo->rollBack();
        }
        if ($error instanceof PDOException && (string)$error->getCode() === '23000') {
            fail('That username is already in use or has a pending request.', 409);
        }
        throw $error;
    }
}

function clientConfig(): array
{
    $providers = [];
    foreach (PAYMENT_PROVIDERS as $code => $label) {
        $providers[] = ['code' => $code, 'label' => $label];
    }
    return [
        'appName' => env('APP_NAME', 'Le Prince Business'),
        'sessionIdleSeconds' => sessionIdleSeconds(),
        'twoFactor' => ['totp' => true, 'sms' => smsAvailable(), 'email' => emailAvailable()],
        'payments' => [
            'enabled' => paymentDriver() !== 'none',
            'testMode' => paymentDriver() === 'fake' || strtolower(env('PAWAPAY_ENV', 'sandbox')) !== 'production',
            'currency' => paymentCurrency(),
            'providers' => $providers,
        ],
    ];
}

function completeLogin(array $user): void
{
    session_regenerate_id(true);
    unset($_SESSION['pending_2fa']);
    $_SESSION['user_id'] = (int)$user['id'];
    $_SESSION['session_version'] = (int)$user['session_version'];
    $_SESSION['last_activity'] = time();
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    $clear = database()->prepare("DELETE FROM auth_attempts WHERE kind IN ('login', '2fa') AND username = ? AND ip = ?");
    $clear->execute([strtolower((string)$user['username']), clientIp()]);
    respond([
        'user' => selfUser($user),
        'csrf' => $_SESSION['csrf'],
        'config' => clientConfig(),
    ]);
}

function secondFactorDestination(array $user, string $method): string
{
    if ($method === 'sms') {
        if (!smsAvailable()) {
            fail('SMS sending is not configured on this server. Ask IT to configure it or choose another method.', 503);
        }
        $profile = json_decode((string)$user['profile_json'], true);
        $phone = is_array($profile) ? normalizePhone((string)($profile['phone'] ?? '')) : null;
        if ($phone === null) {
            fail('Add a valid phone number to your profile first.', 422);
        }
        return $phone;
    }
    if ($method === 'email') {
        if (!emailAvailable()) {
            fail('Email sending is not configured on this server. Ask IT to configure it or choose another method.', 503);
        }
        if ((string)($user['email'] ?? '') === '') {
            fail('Add an email address to your profile first.', 422);
        }
        return (string)$user['email'];
    }
    fail('Unsupported verification method.', 422);
}

/** Generates a 6-digit code into a session slot and sends it. Returns the masked destination. */
function issueCode(string $slot, array $user, string $method, string $purpose): string
{
    $destination = secondFactorDestination($user, $method);
    $code = str_pad((string)random_int(0, 999999), 6, '0', STR_PAD_LEFT);
    $_SESSION[$slot]['code_hash'] = hash('sha256', $code);
    $_SESSION[$slot]['code_expires'] = time() + 600;
    $_SESSION[$slot]['sent_at'] = time();
    $message = 'Your Le Prince Business ' . $purpose . ' code is ' . $code . '. It expires in 10 minutes. Never share it.';
    recordAttempt('2fa-send', (string)$user['username']);
    try {
        if ($method === 'sms') {
            sendSms($destination, $message);
            return maskPhone($destination);
        }
        sendEmail($destination, 'Your verification code', $message);
        return maskEmail($destination);
    } catch (RuntimeException $error) {
        error_log('Verification code delivery failed: ' . $error->getMessage());
        fail('The verification code could not be sent. Try again shortly or contact IT.', 502);
    }
}

function sendLoginCode(array $user): string
{
    return issueCode('pending_2fa', $user, (string)$user['two_factor_method'], 'sign-in');
}

function sendSetupCode(array $user, string $method): string
{
    return issueCode('pending_2fa_setup', $user, $method, 'setup');
}

function codeMatches(array $slot, string $code): bool
{
    $code = preg_replace('/\s+/', '', $code) ?? '';
    return isset($slot['code_hash'], $slot['code_expires']) &&
        $slot['code_expires'] >= time() &&
        preg_match('/^[0-9]{6}$/', $code) === 1 &&
        hash_equals((string)$slot['code_hash'], hash('sha256', $code));
}

function verifySecondFactor(array $user, string $method, string $code, array $pending): bool
{
    if ($method !== 'totp') {
        return codeMatches($pending, $code);
    }
    if (empty($user['totp_secret'])) {
        return false;
    }
    $lastCounter = $user['totp_last_counter'] === null ? null : (int)$user['totp_last_counter'];
    $counter = totpVerify(decryptSecret((string)$user['totp_secret']), $code, $lastCounter);
    if ($counter === null) {
        return false;
    }
    $update = database()->prepare('UPDATE users SET totp_last_counter = ? WHERE id = ?');
    $update->execute([$counter, $user['id']]);
    return true;
}

function notifyRole(string $role, string $subject, string $message): void
{
    try {
        $query = database()->prepare('SELECT ' . USER_COLUMNS . ' FROM users WHERE role = ? AND is_active = 1');
        $query->execute([$role]);
        foreach ($query->fetchAll() as $row) {
            notifyUser($row, $subject, $message);
        }
    } catch (Throwable $error) {
        error_log('Role notification failed: ' . $error->getMessage());
    }
}

/* Ages are computed by the database so PHP and MySQL time zones never disagree. */
const PAYMENT_SELECT = 'SELECT payments.*,
    TIMESTAMPDIFF(SECOND, payments.created_at, NOW()) AS age_seconds,
    TIMESTAMPDIFF(SECOND, payments.updated_at, NOW()) AS idle_seconds,
    UNIX_TIMESTAMP(payments.created_at) AS created_unix
    FROM payments';

function findPayment(string $column, string|int $value): ?array
{
    $find = database()->prepare(PAYMENT_SELECT . ' WHERE payments.' . $column . ' = ?');
    $find->execute([$value]);
    return $find->fetch() ?: null;
}

function paymentView(array $row): array
{
    return [
        'depositId' => $row['deposit_id'],
        'status' => $row['status'],
        'amount' => (int)$row['amount'],
        'currency' => $row['currency'],
        'provider' => $row['provider'],
        'providerLabel' => PAYMENT_PROVIDERS[$row['provider']] ?? $row['provider'],
        'phone' => maskPhone((string)$row['phone']),
        'failureMessage' => $row['status'] === 'FAILED'
            ? failureMessageFor($row['failure_code'], $row['failure_message'])
            : null,
        'saleId' => $row['sale_id'],
        'createdAt' => gmdate('c', (int)$row['created_unix']),
    ];
}

/** Re-checks a non-final payment with the provider and stores the result. */
function refreshPayment(array $row): array
{
    if (!in_array($row['status'], ['PENDING', 'PROCESSING'], true)) {
        return $row;
    }
    $result = fetchDepositStatus($row);
    $status = $result['status'];
    if ($status === 'NOT_FOUND') {
        if ((int)$row['age_seconds'] < 120) {
            return $row;
        }
        $status = 'FAILED';
        $result['failureCode'] = 'NOT_STARTED';
        $result['failureMessage'] = 'The payment was not started by the provider. Try again.';
    }
    if (!in_array($status, ['PROCESSING', 'COMPLETED', 'FAILED'], true) || $status === $row['status']) {
        return $row;
    }
    $update = database()->prepare(
        "UPDATE payments SET status = ?, failure_code = ?, failure_message = ?, provider_transaction_id = ?
         WHERE id = ? AND status IN ('PENDING', 'PROCESSING')"
    );
    $update->execute([
        $status,
        $result['failureCode'] ?? null,
        isset($result['failureMessage']) ? substr((string)$result['failureMessage'], 0, 255) : null,
        $result['providerTransactionId'] ?? null,
        $row['id'],
    ]);
    return array_merge($row, findPayment('id', (int)$row['id']) ?? []);
}

function handleRequest(): void
{
    checkSameOrigin();
    $action = (string)($_GET['action'] ?? '');
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if (!str_starts_with($action, 'auth/') && $action !== 'payments/callback') {
        $current = authenticatedUser(false);
        if ($current && twoFactorSetupRequired($current)) {
            fail('Set up two-step verification to continue.', 403);
        }
    }

    if ($action === 'payments/callback' && $method === 'POST') {
        // pawaPay server-to-server callback. The body is never trusted: the
        // deposit's state is re-read from pawaPay before anything changes.
        $payload = json_decode((string)file_get_contents('php://input'), true);
        $depositId = is_array($payload) ? (string)($payload['depositId'] ?? '') : '';
        if (isUuid($depositId) && ($row = findPayment('deposit_id', $depositId))) {
            refreshPayment($row);
        }
        respond(['ok' => true]);
    }

    if ($action === 'payments/deposits' && $method === 'POST') {
        $user = requireRole(SALES_ROLES);
        requireCsrf();
        if (paymentDriver() === 'none') {
            fail('Mobile-money payments are not configured. Ask IT to set up pawaPay.', 503);
        }
        throttle('payment', 20, 10, (string)$user['username']);
        $body = requestBody();
        $amount = numberValue($body['amount'] ?? null);
        if ($amount === null || $amount < 1 || floor($amount) !== $amount || $amount > envInt('PAYMENT_MAX_AMOUNT', 5000000)) {
            fail('Enter a whole amount between 1 and ' . number_format(envInt('PAYMENT_MAX_AMOUNT', 5000000)) . ' ' . paymentCurrency() . '.', 422);
        }
        $phone = normalizePhone((string)($body['phone'] ?? ''));
        if ($phone === null || (paymentCurrency() === 'RWF' && !str_starts_with($phone, '250'))) {
            fail('Enter the customer’s mobile-money number, for example 0788123456.', 422);
        }
        $provider = (string)($body['provider'] ?? '') ?: (predictProvider($phone) ?? '');
        if (!array_key_exists($provider, PAYMENT_PROVIDERS)) {
            fail('Choose MTN MoMo or Airtel Money.', 422);
        }

        recordAttempt('payment', (string)$user['username']);
        $depositId = uuidV4();
        $insert = database()->prepare(
            "INSERT INTO payments (deposit_id, provider, phone, amount, currency, status, created_by)
             VALUES (?, ?, ?, ?, ?, 'PENDING', ?)"
        );
        $insert->execute([$depositId, $provider, $phone, (int)$amount, paymentCurrency(), $user['id']]);

        $result = initiateDeposit($depositId, (int)$amount, $phone, $provider, 'SALE-' . $user['id'] . '-' . time());
        $status = match ($result['status']) {
            'ACCEPTED' => 'PROCESSING',
            'REJECTED' => 'FAILED',
            default => 'PENDING',
        };
        $update = database()->prepare(
            'UPDATE payments SET status = ?, failure_code = ?, failure_message = ? WHERE deposit_id = ?'
        );
        $update->execute([$status, $result['failureCode'], $result['failureMessage'] ? substr($result['failureMessage'], 0, 255) : null, $depositId]);

        respond(['payment' => paymentView(findPayment('deposit_id', $depositId))], 201);
    }

    if (preg_match('#^payments/deposits/([0-9a-fA-F-]{36})$#', $action, $matches) === 1 && $method === 'GET') {
        $user = authenticatedUser();
        $row = findPayment('deposit_id', strtolower($matches[1]));
        if (!$row || (!isOwnerRole($user) && (int)$row['created_by'] !== (int)$user['id'])) {
            fail('Payment was not found.', 404);
        }
        respond(['payment' => paymentView(refreshPayment($row))]);
    }

    if ($action === 'payments' && $method === 'GET') {
        $user = authenticatedUser();
        if (isOwnerRole($user)) {
            $query = database()->query(
                str_replace('payments.*,', 'payments.*, users.name AS cashier_name,', PAYMENT_SELECT) .
                ' LEFT JOIN users ON users.id = payments.created_by
                 ORDER BY payments.created_at DESC, payments.id DESC LIMIT 200'
            );
        } elseif (in_array($user['role'], SALES_ROLES, true)) {
            $query = database()->prepare(
                str_replace('payments.*,', 'payments.*, users.name AS cashier_name,', PAYMENT_SELECT) .
                ' LEFT JOIN users ON users.id = payments.created_by
                 WHERE payments.created_by = ?
                 ORDER BY payments.created_at DESC, payments.id DESC LIMIT 30'
            );
            $query->execute([$user['id']]);
        } else {
            fail('You do not have permission to view payments.', 403);
        }
        $payments = array_map(static function (array $row): array {
            if (in_array($row['status'], ['PENDING', 'PROCESSING'], true) &&
                (int)$row['idle_seconds'] > 20 && (int)$row['age_seconds'] < 86400) {
                $row = array_merge($row, refreshPayment($row));
            }
            return array_merge(paymentView($row), ['cashier' => $row['cashier_name'] ?? 'Former user']);
        }, $query->fetchAll());
        respond(['payments' => $payments]);
    }

    if ($action === 'auth/me' && $method === 'GET') {
        $user = authenticatedUser(false);
        if (empty($_SESSION['csrf'])) {
            $_SESSION['csrf'] = bin2hex(random_bytes(32));
        }
        respond([
            'user' => $user ? selfUser($user) : null,
            'csrf' => $_SESSION['csrf'],
            'config' => clientConfig(),
        ]);
    }

    if ($action === 'auth/register' && $method === 'POST') {
        requireCsrf();
        throttle('register', 5, 60);
        $body = requestBody();
        if (!is_array($body['profile'] ?? null)) {
            fail('Registration profile is required.', 422);
        }
        createRegistrationRequest($body['profile'], (string)($body['password'] ?? ''));
        recordAttempt('register');
        notifyRole('IT', 'New account request', 'A new staff account request is waiting for IT review in Le Prince Business Group.');
        respond(['ok' => true], 201);
    }

    if ($action === 'auth/password-reset-request' && $method === 'POST') {
        requireCsrf();
        throttle('reset-request', 5, 60);
        $body = requestBody();
        $username = trim((string)($body['username'] ?? ''));
        if ($username === '' || strlen($username) > 120) {
            fail('Enter a valid username.', 422);
        }
        recordAttempt('reset-request', $username);

        $query = database()->prepare(
            'SELECT id FROM users WHERE username = ? AND is_active = 1'
        );
        $query->execute([$username]);
        $userId = $query->fetchColumn();
        if ($userId !== false) {
            $insert = database()->prepare(
                'INSERT IGNORE INTO password_reset_requests (user_id) VALUES (?)'
            );
            $insert->execute([(int)$userId]);
            if ($insert->rowCount() > 0) {
                notifyRole('IT', 'Password reset requested', 'A password reset was requested for account "' . $username . '". Review it in Le Prince Business Group.');
            }
        }

        respond(['ok' => true], 202);
    }

    if ($action === 'auth/login' && $method === 'POST') {
        requireCsrf();
        $body = requestBody();
        $username = trim((string)($body['username'] ?? ''));
        $password = (string)($body['password'] ?? '');
        if ($username === '' || $password === '') {
            fail('Enter your username and password.', 422);
        }
        throttle('login', 30, 15);
        throttle('login', 5, 15, $username);

        $query = database()->prepare('SELECT ' . USER_COLUMNS . ' FROM users WHERE username = ?');
        $query->execute([$username]);
        $user = $query->fetch();

        $valid = $user && (int)$user['is_active'] && password_verify($password, $user['password_hash']);
        if (!$user) {
            password_verify($password, '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2uheWG/igi.');
        }
        if (!$valid) {
            recordAttempt('login', $username);
            fail('Invalid username or password.', 401);
        }
        if (password_needs_rehash($user['password_hash'], PASSWORD_DEFAULT)) {
            $rehash = database()->prepare('UPDATE users SET password_hash = ? WHERE id = ?');
            $rehash->execute([password_hash($password, PASSWORD_DEFAULT), $user['id']]);
        }

        $method2fa = (string)$user['two_factor_method'];
        if ($method2fa !== 'none') {
            session_regenerate_id(true);
            unset($_SESSION['user_id'], $_SESSION['session_version'], $_SESSION['last_activity']);
            $_SESSION['pending_2fa'] = [
                'user_id' => (int)$user['id'],
                'method' => $method2fa,
                'expires' => time() + 600,
                'attempts' => 0,
            ];
            $destination = $method2fa === 'totp' ? null : sendLoginCode($user);
            respond([
                'twoFactorRequired' => true,
                'method' => $method2fa,
                'destination' => $destination,
                'csrf' => $_SESSION['csrf'],
            ]);
        }

        completeLogin($user);
    }

    if ($action === 'auth/2fa/verify' && $method === 'POST') {
        requireCsrf();
        $pending = $_SESSION['pending_2fa'] ?? null;
        if (!is_array($pending) || $pending['expires'] < time()) {
            unset($_SESSION['pending_2fa']);
            fail('Your verification step expired. Sign in again.', 401);
        }
        throttle('2fa', 10, 15);
        $user = userById((int)$pending['user_id']);
        if (!$user || !(int)$user['is_active']) {
            unset($_SESSION['pending_2fa']);
            fail('Sign in again.', 401);
        }
        $code = (string)(requestBody()['code'] ?? '');
        if (!verifySecondFactor($user, (string)$pending['method'], $code, $pending)) {
            recordAttempt('2fa', (string)$user['username']);
            $_SESSION['pending_2fa']['attempts'] = (int)$pending['attempts'] + 1;
            if ($_SESSION['pending_2fa']['attempts'] >= 5) {
                unset($_SESSION['pending_2fa']);
                fail('Too many incorrect codes. Sign in again.', 401);
            }
            fail('The verification code is incorrect or expired.', 422);
        }
        unset($_SESSION['pending_2fa']);
        completeLogin($user);
    }

    if ($action === 'auth/2fa/resend' && $method === 'POST') {
        requireCsrf();
        $pending = $_SESSION['pending_2fa'] ?? null;
        if (!is_array($pending) || $pending['expires'] < time() || $pending['method'] === 'totp') {
            fail('Sign in again to receive a new code.', 401);
        }
        if (time() - (int)($pending['sent_at'] ?? 0) < 30) {
            fail('Wait 30 seconds before requesting another code.', 429);
        }
        throttle('2fa-send', 6, 60);
        $user = userById((int)$pending['user_id']);
        if (!$user) {
            fail('Sign in again.', 401);
        }
        respond(['ok' => true, 'destination' => sendLoginCode($user)]);
    }

    if ($action === 'auth/logout' && $method === 'POST') {
        authenticatedUser(false);
        requireCsrf();
        resetSession();
        respond(['ok' => true, 'csrf' => $_SESSION['csrf']]);
    }

    if ($action === 'auth/heartbeat' && $method === 'POST') {
        authenticatedUser();
        requireCsrf();
        respond(['ok' => true]);
    }

    if ($action === 'auth/profile' && $method === 'PUT') {
        $user = authenticatedUser();
        requireCsrf();
        $body = requestBody();
        // Name and username identify a user's records, so only IT can change them.
        if ((array_key_exists('name', $body) && trim((string)$body['name']) !== $user['name']) ||
            (array_key_exists('username', $body) && trim((string)$body['username']) !== $user['username'])) {
            fail('Ask the IT System Manager to change your name or username.', 403);
        }

        $profile = json_decode((string)$user['profile_json'], true) ?: [];
        $changes = sanitizeProfile(array_intersect_key($body, array_flip(['phone', 'address', 'addressParts', 'image'])));
        if (array_key_exists('phone', $changes) && $changes['phone'] === '') {
            fail('A phone number is required.', 422);
        }
        if (array_key_exists('phone', $changes) && $changes['phone'] !== (string)($profile['phone'] ?? '') &&
            normalizePhone($changes['phone']) === null) {
            fail('Enter a valid phone number, for example 0788123456.', 422);
        }
        $email = array_key_exists('email', $body) ? validateEmail($body['email']) : ($user['email'] ?: null);

        $method2fa = (string)$user['two_factor_method'];
        if (($method2fa === 'sms' && array_key_exists('phone', $changes) && $changes['phone'] !== (string)($profile['phone'] ?? '')) ||
            ($method2fa === 'email' && $email !== ($user['email'] ?: null))) {
            fail('Turn off two-step verification before changing the phone number or email it uses.', 409);
        }

        $profile = array_merge($profile, $changes);
        $update = database()->prepare('UPDATE users SET email = ?, profile_json = ? WHERE id = ?');
        $update->execute([
            $email,
            json_encode(profileFields($profile), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR),
            $user['id'],
        ]);
        respond(['user' => selfUser(userById((int)$user['id']))]);
    }

    if ($action === 'auth/2fa/setup' && $method === 'POST') {
        $user = authenticatedUser();
        requireCsrf();
        $body = requestBody();
        if (!password_verify((string)($body['password'] ?? ''), $user['password_hash'])) {
            recordAttempt('2fa-setup', (string)$user['username']);
            throttle('2fa-setup', 5, 15, (string)$user['username']);
            fail('Your current password is incorrect.', 422);
        }
        $requested = (string)($body['method'] ?? '');
        if ($requested === 'totp') {
            $secret = totpGenerateSecret();
            $_SESSION['pending_2fa_setup'] = ['method' => 'totp', 'secret' => $secret, 'expires' => time() + 900];
            respond([
                'method' => 'totp',
                'secret' => trim(chunk_split($secret, 4, ' ')),
                'otpauthUri' => totpUri($secret, (string)$user['username'], env('APP_NAME', 'Le Prince Business')),
            ]);
        }
        if ($requested !== 'sms' && $requested !== 'email') {
            fail('Choose an authenticator app, SMS, or email.', 422);
        }
        throttle('2fa-send', 6, 60);
        $_SESSION['pending_2fa_setup'] = ['method' => $requested, 'expires' => time() + 600];
        respond(['method' => $requested, 'destination' => sendSetupCode($user, $requested)]);
    }

    if ($action === 'auth/2fa/enable' && $method === 'POST') {
        $user = authenticatedUser();
        requireCsrf();
        $pending = $_SESSION['pending_2fa_setup'] ?? null;
        if (!is_array($pending) || $pending['expires'] < time()) {
            fail('Setup expired. Start again.', 410);
        }
        throttle('2fa', 10, 15);
        $code = (string)(requestBody()['code'] ?? '');
        if ($pending['method'] === 'totp') {
            $counter = totpVerify((string)$pending['secret'], $code);
            if ($counter === null) {
                recordAttempt('2fa', (string)$user['username']);
                fail('That code is not correct. Check the time on your phone and try the newest code.', 422);
            }
            $update = database()->prepare(
                "UPDATE users SET two_factor_method = 'totp', totp_secret = ?, totp_last_counter = ? WHERE id = ?"
            );
            try {
                $encrypted = encryptSecret((string)$pending['secret']);
            } catch (RuntimeException $error) {
                error_log((string)$error);
                fail('The server is missing APP_KEY. Ask IT to open /backend/setup.php or set APP_KEY in .env.', 500);
            }
            $update->execute([$encrypted, $counter, $user['id']]);
        } else {
            if (!codeMatches($pending, $code)) {
                recordAttempt('2fa', (string)$user['username']);
                fail('That code is not correct or has expired.', 422);
            }
            $update = database()->prepare(
                'UPDATE users SET two_factor_method = ?, totp_secret = NULL, totp_last_counter = NULL WHERE id = ?'
            );
            $update->execute([$pending['method'], $user['id']]);
        }
        unset($_SESSION['pending_2fa_setup']);
        respond(['user' => selfUser(userById((int)$user['id']))]);
    }

    if ($action === 'auth/2fa/disable' && $method === 'POST') {
        $user = authenticatedUser();
        requireCsrf();
        if (!password_verify((string)(requestBody()['password'] ?? ''), $user['password_hash'])) {
            recordAttempt('2fa-setup', (string)$user['username']);
            throttle('2fa-setup', 5, 15, (string)$user['username']);
            fail('Your current password is incorrect.', 422);
        }
        if (in_array(strtoupper((string)$user['role']), envList('TWO_FACTOR_REQUIRED_ROLES'), true)) {
            fail('Two-step verification is required for your role. Switch to another method instead.', 403);
        }
        $update = database()->prepare(
            "UPDATE users SET two_factor_method = 'none', totp_secret = NULL, totp_last_counter = NULL WHERE id = ?"
        );
        $update->execute([$user['id']]);
        respond(['user' => selfUser(userById((int)$user['id']))]);
    }

    if ($action === 'notifications/test' && $method === 'POST') {
        $user = requireRole(['IT']);
        requireCsrf();
        $body = requestBody();
        $channel = (string)($body['channel'] ?? '');
        $to = trim((string)($body['to'] ?? ''));
        try {
            if ($channel === 'sms') {
                sendSms($to, 'Test SMS from Le Prince Business Group. SMS delivery is working.');
            } elseif ($channel === 'email') {
                sendEmail($to, 'Test email from Le Prince Business Group', "Hello,\n\nEmail delivery is working.\n\nSent by " . $user['name'] . '.');
            } else {
                fail('Choose SMS or email.', 422);
            }
        } catch (RuntimeException $error) {
            if ($error instanceof ApiException) {
                throw $error;
            }
            fail($error->getMessage(), 502);
        }
        respond(['ok' => true]);
    }

    if ($action === 'users' && $method === 'GET') {
        $currentUser = authenticatedUser();
        $query = database()->query(
            'SELECT id, username, name, email, role, profile_json FROM users
             WHERE is_active = 1 ORDER BY name, id'
        );
        $users = array_map(
            static fn(array $row): array => publicUser(
                $row,
                $currentUser['role'] === 'IT',
                in_array($currentUser['role'], ['IT', 'OWNER'], true)
            ),
            $query->fetchAll()
        );
        respond(['users' => $users]);
    }

    if ($action === 'users' && $method === 'POST') {
        requireRole(['IT']);
        requireCsrf();
        $body = requestBody();
        if (!is_array($body['profile'] ?? null)) {
            fail('User profile is required.', 422);
        }
        respond([
            'user' => addUser($body['profile'], (string)($body['password'] ?? '')),
        ], 201);
    }

    if ($action === 'users/password-reset-requests' && $method === 'GET') {
        requireRole(['IT']);
        $query = database()->query(
            'SELECT requests.id, users.username, users.name, users.role,
                    requests.created_at
             FROM password_reset_requests AS requests
             INNER JOIN users ON users.id = requests.user_id
             ORDER BY requests.created_at, requests.id'
        );
        $requests = array_map(
            static fn(array $row): array => [
                'id' => (int)$row['id'],
                'username' => $row['username'],
                'name' => $row['name'],
                'role' => $row['role'],
                'requestedAt' => $row['created_at'],
            ],
            $query->fetchAll()
        );
        respond(['requests' => $requests]);
    }

    if (preg_match('#^users/password-reset-requests/([0-9]+)/dismiss$#', $action, $matches) === 1 &&
        $method === 'POST') {
        requireRole(['IT']);
        requireCsrf();
        $delete = database()->prepare('DELETE FROM password_reset_requests WHERE id = ?');
        $delete->execute([(int)$matches[1]]);
        if ($delete->rowCount() === 0) {
            fail('Password-reset request was not found.', 404);
        }
        respond(['ok' => true]);
    }

    if ($action === 'users/registrations' && $method === 'GET') {
        requireRole(['IT']);
        $query = database()->query(
            'SELECT id, username, name, role, profile_json, created_at
             FROM user_registration_requests ORDER BY created_at, id'
        );
        $requests = array_map(static function (array $row): array {
            $profile = json_decode((string)$row['profile_json'], true);
            return array_merge(is_array($profile) ? $profile : [], [
                'id' => (int)$row['id'],
                'username' => $row['username'],
                'name' => $row['name'],
                'role' => $row['role'],
                'requestedAt' => $row['created_at'],
            ]);
        }, $query->fetchAll());
        respond(['requests' => $requests]);
    }

    if (preg_match('#^users/registrations/([0-9]+)/(approve|reject)$#', $action, $matches) === 1 &&
        $method === 'POST') {
        requireRole(['IT']);
        requireCsrf();
        $requestId = (int)$matches[1];
        if ($matches[2] === 'reject') {
            $delete = database()->prepare('DELETE FROM user_registration_requests WHERE id = ?');
            $delete->execute([$requestId]);
            if ($delete->rowCount() === 0) {
                fail('Registration request was not found.', 404);
            }
            respond(['ok' => true]);
        }

        $body = requestBody();
        $role = roleCode((string)($body['role'] ?? ''));
        $allowedRoles = [
            'OWNER', 'STOCK', 'CASHIER', 'JIBU', 'WAITER',
            'AGENCY BANKING', 'MTN EXPRESS SHOP', 'AIRTEL MONEY SHOP',
        ];
        if (!in_array($role, $allowedRoles, true)) {
            fail('IT must assign a valid role before approving this account.', 422);
        }

        $pdo = database();
        try {
            $pdo->beginTransaction();
            $query = $pdo->prepare(
                'SELECT id, username, name, role, password_hash, profile_json
                 FROM user_registration_requests WHERE id = ? FOR UPDATE'
            );
            $query->execute([$requestId]);
            $registration = $query->fetch();
            if (!$registration) {
                $pdo->rollBack();
                fail('Registration request was not found.', 404);
            }

            $profile = json_decode((string)$registration['profile_json'], true);
            if (!is_array($profile)) {
                fail('Registration profile is invalid.', 500);
            }
            $profile['createdFromApproval'] = true;
            $email = filter_var((string)($profile['email'] ?? ''), FILTER_VALIDATE_EMAIL) ?: null;
            $insert = $pdo->prepare(
                'INSERT INTO users (username, name, email, role, password_hash, profile_json)
                 VALUES (?, ?, ?, ?, ?, ?)'
            );
            $insert->execute([
                $registration['username'],
                $registration['name'],
                $email,
                $role,
                $registration['password_hash'],
                json_encode(
                    profileFields($profile),
                    JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR
                ),
            ]);
            $newUserId = (int)$pdo->lastInsertId();
            $delete = $pdo->prepare('DELETE FROM user_registration_requests WHERE id = ?');
            $delete->execute([$requestId]);
            $pdo->commit();

            $newUser = userById($newUserId);
            notifyUser($newUser, 'Your account was approved', 'Hello ' . $newUser['name'] . ', your Le Prince Business Group account "' . $newUser['username'] . '" was approved. You can now sign in.');
            respond(['user' => publicUser($newUser, true)], 201);
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            if ($error instanceof PDOException && (string)$error->getCode() === '23000') {
                fail('That username is already in use. Reject this request and ask the applicant to choose another.', 409);
            }
            throw $error;
        }
    }

    if (preg_match('#^users/([0-9]+)$#', $action, $matches) === 1 && $method === 'DELETE') {
        requireRole(['IT']);
        requireCsrf();
        $targetId = (int)$matches[1];
        $target = userById($targetId);
        if (!$target) {
            fail('User account was not found.', 404);
        }
        if (in_array($target['role'], ['IT', 'OWNER'], true)) {
            fail('Business Owner and IT accounts are protected.', 403);
        }
        $delete = database()->prepare('DELETE FROM users WHERE id = ?');
        $delete->execute([$targetId]);
        respond(['ok' => true]);
    }

    if ($action === 'users/reset-password' && $method === 'POST') {
        requireRole(['IT']);
        requireCsrf();
        $body = requestBody();
        $username = trim((string)($body['username'] ?? ''));
        $password = (string)($body['password'] ?? '');
        if (!passwordIsStrong($password)) {
            fail('Password must be at least 8 characters and include uppercase and lowercase letters, a number, and a symbol.', 422);
        }
        $resetTwoFactor = !empty($body['resetTwoFactor']);
        $update = database()->prepare(
            'UPDATE users SET password_hash = ?, failed_attempts = 0,
             locked_until = NULL, session_version = session_version + 1' .
            ($resetTwoFactor ? ", two_factor_method = 'none', totp_secret = NULL, totp_last_counter = NULL" : '') .
            ' WHERE username = ?'
        );
        $update->execute([password_hash($password, PASSWORD_DEFAULT), $username]);
        if ($update->rowCount() === 0) {
            fail('No account was found for that username.', 404);
        }
        $clear = database()->prepare("DELETE FROM auth_attempts WHERE kind = 'login' AND username = ?");
        $clear->execute([strtolower($username)]);
        $find = database()->prepare('SELECT ' . USER_COLUMNS . ' FROM users WHERE username = ?');
        $find->execute([$username]);
        if ($target = $find->fetch()) {
            notifyUser($target, 'Your password was reset', 'Hello ' . $target['name'] . ', the IT System Manager reset the password for your Le Prince Business Group account' .
                ($resetTwoFactor ? ' and turned off two-step verification' : '') . '. If you did not ask for this, contact IT immediately.');
        }
        $deleteRequest = database()->prepare(
            'DELETE requests FROM password_reset_requests AS requests
             INNER JOIN users ON users.id = requests.user_id
             WHERE users.username = ?'
        );
        $deleteRequest->execute([$username]);
        respond(['ok' => true]);
    }

    if ($action === 'state' && $method === 'GET') {
        $user = authenticatedUser();
        $query = database()->query('SELECT state_key, state_value, state_version FROM app_state');
        $state = stateDefaults();
        $versions = [];
        foreach ($query->fetchAll() as $row) {
            $state[$row['state_key']] = json_decode((string)$row['state_value'], true);
            $versions[$row['state_key']] = (int)$row['state_version'];
        }
        $state = filterStateForUser($state, $user);

        $usersQuery = database()->query(
            'SELECT id, username, name, email, role, profile_json FROM users
             WHERE is_active = 1 ORDER BY name, id'
        );
        $users = array_map(
            static fn(array $row): array => publicUser(
                $row,
                $user['role'] === 'IT',
                in_array($user['role'], ['IT', 'OWNER'], true)
            ),
            $usersQuery->fetchAll()
        );
        respond(['state' => $state, 'versions' => $versions, 'users' => $users]);
    }

    if ($action === 'state' && $method === 'PUT') {
        $user = authenticatedUser();
        requireCsrf();
        $body = requestBody();
        $state = $body['state'] ?? null;
        $versions = $body['versions'] ?? [];
        if (!is_array($state) || !is_array($versions)) {
            fail('State must be a JSON object.', 422);
        }

        $pdo = database();
        $defaults = stateDefaults();
        $pdo->beginTransaction();
        try {
            $find = $pdo->prepare('SELECT state_value, state_version FROM app_state WHERE state_key = ? FOR UPDATE');
            $update = $pdo->prepare(
                'UPDATE app_state
                 SET state_value = ?, state_version = state_version + 1, updated_by = ?
                 WHERE state_key = ? AND state_version = ?'
            );
            $insert = $pdo->prepare(
                'INSERT INTO app_state (state_key, state_value, updated_by)
                 VALUES (?, ?, ?)'
            );

            $oldValues = [];
            $newValues = [];
            foreach ($state as $key => $value) {
                if (!is_string($key) || !array_key_exists($key, $defaults)) {
                    fail('Unsupported application data key.', 422);
                }
                $find->execute([$key]);
                $row = $find->fetch();
                $oldValue = $row
                    ? json_decode((string)$row['state_value'], true)
                    : json_decode(json_encode($defaults[$key], JSON_THROW_ON_ERROR), true);
                $value = mergeScopedState($key, $oldValue, $value, $user);
                $oldValues[$key] = $oldValue;
                $newValues[$key] = $value;

                if (normalizedJson($oldValue) === normalizedJson($value)) {
                    continue;
                }
                if ($key === 'bar_products') {
                    $canWrite = canWriteProducts($oldValue, $value, $user);
                } elseif ($key === 'bar_cashier_inventories') {
                    $canWrite = canWriteInventories($oldValue, $value, $user);
                } else {
                    $canWrite = canWriteStateKey($key, $user['role']);
                }
                if (!$canWrite) {
                    fail('You do not have permission to update this application data.', 403);
                }
                $expectedVersion = (int)($versions[$key] ?? 0);
                $currentVersion = $row ? (int)$row['state_version'] : 0;
                if ($expectedVersion !== $currentVersion) {
                    fail('Application data changed in another session. Reload the page before saving again.', 409);
                }

                $encoded = json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
                if ($row) {
                    $update->execute([$encoded, $user['id'], $key, $currentVersion]);
                    if ($update->rowCount() !== 1) {
                        fail('Application data changed in another session. Reload the page before saving again.', 409);
                    }
                } else {
                    try {
                        $insert->execute([$key, $encoded, $user['id']]);
                    } catch (PDOException $error) {
                        if ((string)$error->getCode() === '23000') {
                            fail('Application data changed in another session. Reload the page before saving again.', 409);
                        }
                        throw $error;
                    }
                }
            }
            if (array_key_exists('bar_sales', $newValues) && !array_key_exists('bar_cashier_inventories', $newValues)) {
                $oldValues['bar_cashier_inventories'] = loadStateValue($pdo, 'bar_cashier_inventories');
                $newValues['bar_cashier_inventories'] = $oldValues['bar_cashier_inventories'];
            }
            validateScopedWrites($pdo, $oldValues, $newValues, $user);
            $pdo->commit();
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $error;
        }
        $versionQuery = $pdo->query('SELECT state_key, state_version FROM app_state');
        $savedVersions = [];
        foreach ($versionQuery->fetchAll() as $row) {
            $savedVersions[$row['state_key']] = (int)$row['state_version'];
        }
        respond(['ok' => true, 'versions' => $savedVersions]);
    }

    fail('Endpoint not found.', 404);
}

try {
    startAppSession();
    handleRequest();
} catch (ApiException $error) {
    respond(['error' => $error->getMessage()], $error->status);
} catch (Throwable $error) {
    error_log((string)$error);
    respond(['error' => 'The server could not complete the request. Check the PHP error log.'], 500);
}
