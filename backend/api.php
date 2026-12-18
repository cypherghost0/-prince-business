<?php
declare(strict_types=1);

ini_set('display_errors', '0');
ini_set('log_errors', '1');
header('Content-Type: application/json; charset=utf-8');

require_once __DIR__ . '/config.php';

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

    if (time() - (int)($_SESSION['last_activity'] ?? 0) > 180) {
        $_SESSION = [];
        session_regenerate_id(true);
        if ($required) {
            fail('Your session expired. Please sign in again.', 401);
        }
        return null;
    }

    $query = database()->prepare(
        'SELECT id, username, name, role, profile_json, session_version, is_active
         FROM users WHERE id = ?'
    );
    $query->execute([(int)$_SESSION['user_id']]);
    $user = $query->fetch();

    if (!$user || !(int)$user['is_active'] ||
        (int)$user['session_version'] !== (int)($_SESSION['session_version'] ?? -1)) {
        $_SESSION = [];
        session_regenerate_id(true);
        if ($required) {
            fail('Your session is no longer valid. Please sign in again.', 401);
        }
        return null;
    }

    $_SESSION['last_activity'] = time();
    return $user;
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

    return array_merge($profile, [
        'id' => (int)$row['id'],
        'username' => $row['username'],
        'name' => $row['name'],
        'role' => $row['role'],
    ]);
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

function rowBelongsToUser(array $row, string $username, string $name, ?string $field): bool
{
    if ($field !== null && isset($row[$field])) {
        return (string)$row[$field] === $username;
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
                static fn($row): bool => is_array($row) &&
                    ((isset($row['username']) && (string)$row['username'] === $username) ||
                     ((string)($row['by'] ?? '') === $name && (string)($row['role'] ?? '') === $role))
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
        $scope = static fn($row): bool => is_array($row) &&
            ((isset($row['username']) && (string)$row['username'] === $username) ||
             ((string)($row['by'] ?? '') === $name && (string)($row['role'] ?? '') === $role));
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

function userById(int $id): ?array
{
    $query = database()->prepare(
        'SELECT id, username, name, role, profile_json, session_version, is_active
         FROM users WHERE id = ?'
    );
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

    $safeProfile = profileFields($profile);
    try {
        $statement = database()->prepare(
            'INSERT INTO users (username, name, role, password_hash, profile_json)
             VALUES (?, ?, ?, ?, ?)'
        );
        $statement->execute([
            $username,
            $name,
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

    $safeProfile = profileFields($profile);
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

function handleRequest(): void
{
    checkSameOrigin();
    $action = (string)($_GET['action'] ?? '');
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if ($action === 'auth/me' && $method === 'GET') {
        $user = authenticatedUser(false);
        if (empty($_SESSION['csrf'])) {
            $_SESSION['csrf'] = bin2hex(random_bytes(32));
        }
        respond([
            'user' => $user ? publicUser($user, false, true) : null,
            'csrf' => $_SESSION['csrf'],
        ]);
    }

    if ($action === 'auth/register' && $method === 'POST') {
        requireCsrf();
        $body = requestBody();
        if (!is_array($body['profile'] ?? null)) {
            fail('Registration profile is required.', 422);
        }
        createRegistrationRequest($body['profile'], (string)($body['password'] ?? ''));
        respond(['ok' => true], 201);
    }

    if ($action === 'auth/password-reset-request' && $method === 'POST') {
        requireCsrf();
        $body = requestBody();
        $username = trim((string)($body['username'] ?? ''));
        if ($username === '' || strlen($username) > 120) {
            fail('Enter a valid username.', 422);
        }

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
        }

        respond(['ok' => true], 202);
    }

    if ($action === 'auth/login' && $method === 'POST') {
        $body = requestBody();
        $username = trim((string)($body['username'] ?? ''));
        $password = (string)($body['password'] ?? '');
        if ($username === '' || $password === '') {
            fail('Enter your username and password.', 422);
        }

        $query = database()->prepare(
            'SELECT id, username, name, role, password_hash, profile_json, failed_attempts,
                    locked_until, session_version, is_active
             FROM users WHERE username = ?'
        );
        $query->execute([$username]);
        $user = $query->fetch();

        if (!$user || !(int)$user['is_active']) {
            password_verify($password, '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2uheWG/igi.');
            fail('Invalid username or password.', 401);
        }
        if ($user['locked_until'] && strtotime((string)$user['locked_until']) > time()) {
            fail('This account is temporarily locked. Submit a reset request using Forgot Password for IT review.', 423);
        }
        if (!password_verify($password, $user['password_hash'])) {
            $attempts = (int)$user['failed_attempts'] + 1;
            $lockedUntil = $attempts >= 5 ? date('Y-m-d H:i:s', time() + 900) : null;
            $update = database()->prepare(
                'UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?'
            );
            $update->execute([$lockedUntil ? 5 : $attempts, $lockedUntil, $user['id']]);
            fail('Invalid username or password.', 401);
        }

        $update = database()->prepare(
            'UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?'
        );
        $update->execute([$user['id']]);
        session_regenerate_id(true);
        $_SESSION['user_id'] = (int)$user['id'];
        $_SESSION['session_version'] = (int)$user['session_version'];
        $_SESSION['last_activity'] = time();
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        respond([
            'user' => publicUser($user, false, true),
            'csrf' => $_SESSION['csrf'],
        ]);
    }

    if ($action === 'auth/logout' && $method === 'POST') {
        authenticatedUser();
        requireCsrf();
        $_SESSION = [];
        session_regenerate_id(true);
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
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
        $name = trim((string)($body['name'] ?? ''));
        $username = trim((string)($body['username'] ?? ''));
        if ($name === '' || strlen($name) > 160 || $username === '' || strlen($username) > 120) {
            fail('A valid name and username are required.', 422);
        }
        if (isset($body['image']) && strlen((string)$body['image']) > 1_700_000) {
            fail('The profile image is too large.', 413);
        }

        $profile = json_decode((string)$user['profile_json'], true) ?: [];
        foreach (['phone', 'address', 'addressParts', 'image'] as $field) {
            if (array_key_exists($field, $body)) {
                $profile[$field] = $body[$field];
            }
        }
        try {
            $update = database()->prepare(
                'UPDATE users SET username = ?, name = ?, profile_json = ? WHERE id = ?'
            );
            $update->execute([
                $username,
                $name,
                json_encode(profileFields($profile), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR),
                $user['id'],
            ]);
        } catch (PDOException $error) {
            if ((string)$error->getCode() === '23000') {
                fail('That username is already in use.', 409);
            }
            throw $error;
        }
        $updated = userById((int)$user['id']);
        respond(['user' => publicUser($updated, false, true)]);
    }

    if ($action === 'users' && $method === 'GET') {
        $currentUser = authenticatedUser();
        $query = database()->query(
            'SELECT id, username, name, role, profile_json FROM users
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
            $insert = $pdo->prepare(
                'INSERT INTO users (username, name, role, password_hash, profile_json)
                 VALUES (?, ?, ?, ?, ?)'
            );
            $insert->execute([
                $registration['username'],
                $registration['name'],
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
        $update = database()->prepare(
            'UPDATE users SET password_hash = ?, failed_attempts = 0,
             locked_until = NULL, session_version = session_version + 1
             WHERE username = ?'
        );
        $update->execute([password_hash($password, PASSWORD_DEFAULT), $username]);
        if ($update->rowCount() === 0) {
            fail('No account was found for that username.', 404);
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
            'SELECT id, username, name, role, profile_json FROM users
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

$secureCookie = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
ini_set('session.use_strict_mode', '1');
ini_set('session.use_only_cookies', '1');
session_name('prince_session');
session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/',
    'secure' => $secureCookie,
    'httponly' => true,
    'samesite' => 'Strict',
]);

try {
    session_start();
    handleRequest();
} catch (ApiException $error) {
    respond(['error' => $error->getMessage()], $error->status);
} catch (Throwable $error) {
    error_log((string)$error);
    respond(['error' => 'The server could not complete the request. Check the PHP error log.'], 500);
}
