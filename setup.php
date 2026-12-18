<?php
declare(strict_types=1);

include("./backend/config.php");

session_name('prince_setup');
session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/',
    'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
    'httponly' => true,
    'samesite' => 'Strict',
]);
session_start();
header('Cache-Control: no-store');

$error = '';
$complete = false;

try {
    $pdo = database();
    $count = (int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn();
    $complete = $count > 0;

    if ($_SERVER['REQUEST_METHOD'] === 'POST' && !$complete) {
        $token = (string)($_POST['csrf'] ?? '');
        if (empty($_SESSION['csrf']) || !hash_equals((string)$_SESSION['csrf'], $token)) {
            throw new RuntimeException('This setup form expired. Reload the page and try again.');
        }

        $username = trim((string)($_POST['username'] ?? ''));
        $name = trim((string)($_POST['name'] ?? ''));
        $password = (string)($_POST['password'] ?? '');
        $confirm = (string)($_POST['confirm_password'] ?? '');

        if ($username === '' || strlen($username) > 120 || $name === '' || strlen($name) > 160) {
            throw new RuntimeException('Enter a valid username and full name.');
        }
        if ($password !== $confirm) {
            throw new RuntimeException('The passwords do not match.');
        }
        if (strlen($password) < 8 ||
            preg_match('/[A-Z]/', $password) !== 1 ||
            preg_match('/[a-z]/', $password) !== 1 ||
            preg_match('/[0-9]/', $password) !== 1 ||
            preg_match('/[^A-Za-z0-9]/', $password) !== 1) {
            throw new RuntimeException('Use at least 8 characters, including uppercase and lowercase letters, a number, and a symbol.');
        }

        if ((int)$pdo->query("SELECT GET_LOCK('prince_first_account_setup', 5)")->fetchColumn() !== 1) {
            throw new RuntimeException('Another setup request is in progress. Try again shortly.');
        }
        try {
            $pdo->beginTransaction();
            if ((int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn() > 0) {
                $pdo->rollBack();
                $complete = true;
            } else {
                $profile = json_encode([], JSON_THROW_ON_ERROR);
                $insert = $pdo->prepare(
                    'INSERT INTO users (username, name, role, password_hash, profile_json)
                     VALUES (?, ?, ?, ?, ?)'
                );
                $insert->execute([
                    $username,
                    $name,
                    'IT',
                    password_hash($password, PASSWORD_DEFAULT),
                    $profile,
                ]);
                $pdo->commit();
                header('Location: ../index.php', true, 303);
                exit;
            }
        } finally {
            $pdo->query("SELECT RELEASE_LOCK('prince_first_account_setup')");
        }
    }

    if (empty($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }
} catch (PDOException $exception) {
    error_log((string)$exception);
    $error = 'Cannot connect to MySQL. Check the PHP database settings and server logs.';
} catch (RuntimeException $exception) {
    $error = $exception->getMessage();
} catch (Throwable $exception) {
    error_log((string)$exception);
    $error = 'Setup failed unexpectedly. Check the PHP error log.';
}

if (empty($_SESSION['csrf'])) {
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
}

function escapeHtml(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Set up Le Prince Business Group</title>
    <style>
        body { font: 16px Arial, sans-serif; background: #f3f5f8; margin: 0; padding: 32px 16px; }
        main { background: white; border-radius: 12px; box-shadow: 0 8px 30px #1720331a; margin: 40px auto; max-width: 460px; padding: 28px; }
        h1 { font-size: 23px; margin-top: 0; }
        label { display: block; font-weight: 600; margin: 16px 0 6px; }
        input { border: 1px solid #ccd2dc; border-radius: 6px; box-sizing: border-box; font: inherit; padding: 11px; width: 100%; }
        button { background: #176b52; border: 0; border-radius: 6px; color: white; cursor: pointer; font: inherit; margin-top: 22px; padding: 12px; width: 100%; }
        .error { background: #fff0ef; color: #9c2520; padding: 12px; }
        .note { color: #4c5666; line-height: 1.5; }
        a { color: #176b52; }
    </style>
</head>
<body>
<main>
    <h1>Initial system setup</h1>
    <?php if ($complete): ?>
        <p class="note">An account already exists, so initial setup is disabled. <a href="../index.php">Open the application</a>.</p>
    <?php else: ?>
        <p class="note">Create the first IT System Manager account. This one-time setup is disabled as soon as the account is created.</p>
        <?php if ($error !== ''): ?><p class="error"><?= escapeHtml($error) ?></p><?php endif; ?>
        <form method="post" autocomplete="off">
            <input type="hidden" name="csrf" value="<?= escapeHtml((string)($_SESSION['csrf'] ?? '')) ?>">
            <label for="name">Full name</label>
            <input id="name" name="name" maxlength="160" required>
            <label for="username">Username</label>
            <input id="username" name="username" maxlength="120" autocomplete="username" required>
            <label for="password">Password</label>
            <input id="password" name="password" type="password" minlength="8" autocomplete="new-password" required>
            <label for="confirm_password">Confirm password</label>
            <input id="confirm_password" name="confirm_password" type="password" minlength="8" autocomplete="new-password" required>
            <button type="submit">Create initial IT account</button>
        </form>
    <?php endif; ?>
</main>
<!-- Code injected by live-server -->
<script>
	// <![CDATA[  <-- For SVG support
	if ('WebSocket' in window) {
		(function () {
			function refreshCSS() {
				var sheets = [].slice.call(document.getElementsByTagName("link"));
				var head = document.getElementsByTagName("head")[0];
				for (var i = 0; i < sheets.length; ++i) {
					var elem = sheets[i];
					var parent = elem.parentElement || head;
					parent.removeChild(elem);
					var rel = elem.rel;
					if (elem.href && typeof rel != "string" || rel.length == 0 || rel.toLowerCase() == "stylesheet") {
						var url = elem.href.replace(/(&|\?)_cacheOverride=\d+/, '');
						elem.href = url + (url.indexOf('?') >= 0 ? '&' : '?') + '_cacheOverride=' + (new Date().valueOf());
					}
					parent.appendChild(elem);
				}
			}
			var protocol = window.location.protocol === 'http:' ? 'ws://' : 'wss://';
			var address = protocol + window.location.host + window.location.pathname + '/ws';
			var socket = new WebSocket(address);
			socket.onmessage = function (msg) {
				if (msg.data == 'reload') window.location.reload();
				else if (msg.data == 'refreshcss') refreshCSS();
			};
			if (sessionStorage && !sessionStorage.getItem('IsThisFirstTime_Log_From_LiveServer')) {
				console.log('Live reload enabled.');
				sessionStorage.setItem('IsThisFirstTime_Log_From_LiveServer', true);
			}
		})();
	}
	else {
		console.error('Upgrade your browser. This Browser is NOT supported WebSocket for Live-Reloading.');
	}
	// ]]>
</script>
</body>
</html>
