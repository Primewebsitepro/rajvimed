<?php
declare(strict_types=1);
// Run once: creates the tables and the staff user. Delete this file from the server afterwards.
require __DIR__ . '/lib.php';
security_headers();
start_session();

$lock = __DIR__ . '/install.lock';
$msg = ''; $done = false;
if (file_exists($lock)) { http_response_code(403); exit('Already installed. Please delete install.php from the server.'); }

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    csrf_check();
    $u = 'staff'; // login is by password only; this is just the account's internal name
    $p = (string)($_POST['password'] ?? '');
    if ($err = strong_password_error($p)) $msg = $err;
    elseif ($p !== (string)($_POST['password2'] ?? '')) $msg = 'The two passwords do not match.';
    else {
        try {
            $pdo = db();
            foreach (schema_sql() as $sql) $pdo->exec($sql);
            $pdo->prepare('INSERT INTO users (username, pass_hash, created_at) VALUES (?, ?, ?)')->execute([$u, password_hash($p, PASSWORD_DEFAULT), now()]);
            file_put_contents($lock, date('c'));
            $done = true;
        } catch (Throwable $ex) {
            $msg = 'Database error: please check the DB details in config.php. (' . $ex->getMessage() . ')';
        }
    }
}
?><!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Setup - Rajvi Med</title><meta name="robots" content="noindex">
<link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600,700&display=swap">
<link rel="stylesheet" href="assets/style.css">
</head><body>
<main class="wrap narrow">
  <img src="logo.svg" alt="Rajvi Med" class="logo-big">
  <div class="card pad">
    <h1 class="title">Setup</h1>
    <?php if ($done): ?>
      <p class="msg ok">Setup complete. Now delete <b>install.php</b> from the server, then go to <a href="staff.php">Staff Login</a>.</p>
    <?php else: ?>
      <?php if ($msg): ?><p class="msg err"><?= e($msg) ?></p><?php endif; ?>
      <p class="hint">Choose the staff password (12+ characters with capital, small, number and symbol). Staff log in with this password only.</p>
      <form method="post" autocomplete="off">
        <input type="hidden" name="csrf" value="<?= e(csrf()) ?>">
        <div class="field"><label for="password">Password</label><input id="password" type="password" name="password" required minlength="12"></div>
        <div class="field"><label for="password2">Confirm password</label><input id="password2" type="password" name="password2" required minlength="12"></div>
        <button class="btn-main green" type="submit">Install</button>
      </form>
    <?php endif; ?>
  </div>
</main>
<footer class="foot slim"><div class="wrap foot-in"><a class="credit" href="https://primewebsitepro.com/" target="_blank" rel="noopener">Website Design &amp; Development by Prime Website Pro</a></div></footer>
</body></html>
