<?php
declare(strict_types=1);
// Shared helpers. config.local.php, if present, is loaded instead of config.php (for local testing).
require is_file(__DIR__ . '/config.local.php') ? __DIR__ . '/config.local.php' : __DIR__ . '/config.php';

date_default_timezone_set('Asia/Kolkata');

const CDN = 'https://cdnjs.cloudflare.com';

function security_headers(): void {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: same-origin');
    header("Content-Security-Policy: default-src 'self'; img-src 'self' data: blob:; "
        . "style-src 'self' 'unsafe-inline' https://api.fontshare.com; font-src 'self' https://cdn.fontshare.com data:; "
        . "script-src 'self' 'unsafe-inline' " . CDN . "; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'");
}

function start_session(): void {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    $https = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
    session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'secure' => $https, 'httponly' => true, 'samesite' => 'Lax']);
    session_name('rvsid');
    session_start();
}

// ---------- database (MySQL on hosting, SQLite for local testing) ----------
function is_mysql(): bool { return !defined('DB_DRIVER') || DB_DRIVER === 'mysql'; }

function db(): PDO {
    static $pdo = null;
    if ($pdo) return $pdo;
    $opt = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC];
    if (is_mysql()) {
        $opt[PDO::ATTR_EMULATE_PREPARES] = false;
        $pdo = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, $opt);
        $pdo->exec("SET time_zone = '+05:30'");
    } else {
        if (!is_dir(dirname(SQLITE_PATH))) mkdir(dirname(SQLITE_PATH), 0755, true);
        $pdo = new PDO('sqlite:' . SQLITE_PATH, null, null, $opt);
        $pdo->exec('PRAGMA journal_mode = WAL');
    }
    return $pdo;
}

function schema_sql(): array {
    $my = is_mysql();
    $id = $my ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
    $t = $my ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
    $q = [
        "CREATE TABLE IF NOT EXISTS users (id $id, username VARCHAR(30) NOT NULL UNIQUE, pass_hash VARCHAR(255) NOT NULL, created_at DATETIME NOT NULL)$t",
        "CREATE TABLE IF NOT EXISTS products (id $id,
            product_name VARCHAR(150) NOT NULL, company VARCHAR(150) NOT NULL, agency VARCHAR(150) NOT NULL,
            scheme VARCHAR(255) NOT NULL DEFAULT '', drug VARCHAR(255) NOT NULL DEFAULT '', doctor_name VARCHAR(150) NOT NULL DEFAULT '',
            mr_name VARCHAR(100) NOT NULL, mr_number VARCHAR(20) NOT NULL,
            image_path VARCHAR(100) NULL, image_orig_name VARCHAR(150) NULL,
            stock_qty INT NOT NULL DEFAULT 0, status VARCHAR(10) NOT NULL DEFAULT 'new',
            created_at DATETIME NOT NULL, updated_at DATETIME NULL"
            . ($my ? ', INDEX (created_at), INDEX (status)' : '') . ")$t",
        "CREATE TABLE IF NOT EXISTS stock_items (id $id, name VARCHAR(200) NOT NULL, salt VARCHAR(255) NOT NULL DEFAULT '',
            company VARCHAR(150) NOT NULL DEFAULT '', mrp DECIMAL(10,2) NULL, stock DECIMAL(12,2) NOT NULL DEFAULT 0, location VARCHAR(60) NOT NULL DEFAULT '',
            firm VARCHAR(10) NOT NULL DEFAULT '', scheme VARCHAR(255) NOT NULL DEFAULT ''"
            . ($my ? ', INDEX (name), INDEX (firm)' : '') . ")$t",
        "CREATE TABLE IF NOT EXISTS stock_uploads (id $id, created_at DATETIME NOT NULL, message VARCHAR(300) NOT NULL DEFAULT '',
            item_count INT NOT NULL DEFAULT 0, snapshot " . ($my ? 'LONGTEXT' : 'TEXT') . " NULL)$t",
        "CREATE TABLE IF NOT EXISTS settings (k VARCHAR(50) NOT NULL PRIMARY KEY, v TEXT NOT NULL)$t",
        "CREATE TABLE IF NOT EXISTS attempts (id $id, kind VARCHAR(10) NOT NULL, ip VARCHAR(45) NOT NULL, created_at DATETIME NOT NULL"
            . ($my ? ', INDEX (kind, ip, created_at)' : '') . ")$t",
    ];
    if (!$my) {
        $q[] = 'CREATE INDEX IF NOT EXISTS p_created ON products (created_at)';
        $q[] = 'CREATE INDEX IF NOT EXISTS s_name ON stock_items (name)';
        $q[] = 'CREATE INDEX IF NOT EXISTS s_firm ON stock_items (firm)';
        $q[] = 'CREATE INDEX IF NOT EXISTS a_kind ON attempts (kind, ip, created_at)';
    }
    return $q;
}

function now(int $offset = 0): string { return date('Y-m-d H:i:s', time() + $offset); }
function like(string $s): string { return '%' . str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $s) . '%'; } // use with ESCAPE '!'
function e($s): string { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }
function clip($v, int $n): string { return mb_substr(trim(preg_replace('/\s+/u', ' ', (string)($v ?? ''))), 0, $n); }
function client_ip(): string { return substr($_SERVER['REMOTE_ADDR'] ?? '0', 0, 45); }
function nice_date(string $dt): string { return date('d M Y, h:i A', strtotime($dt)); }

function json_out($d, int $code = 200): void {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($d, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
function json_body(): array { $d = json_decode((string)file_get_contents('php://input'), true); return is_array($d) ? $d : []; }

// ---------- settings (Staff > Settings) ----------
const DEFAULT_FIRMS = [
    ['code' => 'MD', 'name' => 'Rajvimed Distributors', 'color' => '#1f9d57'],
    ['code' => 'MM', 'name' => 'Rajvimed Medical',      'color' => '#d64545'],
    ['code' => 'MC', 'name' => 'Rajvimed Chemist',      'color' => '#e8c11a'],
    ['code' => 'MP', 'name' => 'Rajvimed Pharmacy',     'color' => '#2f6fd6'],
    ['code' => 'MH', 'name' => 'Rajvimed Healthcare',   'color' => '#e8841a'],
];
function firms(): array {
    $f = json_decode((string)settings()['firms'], true);
    return is_array($f) && $f ? $f : DEFAULT_FIRMS;
}
function settings_defaults(): array {
    return ['firms' => json_encode(DEFAULT_FIRMS),'siteName' => 'Rajvi Med', 'tagline' => 'Pharma & Medical', 'phone' => '', 'address' => '', 'gst' => '',
            'stockDisplay' => 'qty', 'lowStockLimit' => LOW_STOCK_LIMIT, 'showOutOfStock' => 1, 'publicStock' => 1, 'publicRecent' => 1];
}
function settings(bool $fresh = false): array {
    static $s = null;
    if ($s !== null && !$fresh) return $s;
    $s = settings_defaults();
    try {
        foreach (db()->query('SELECT k, v FROM settings') as $r)
            if (array_key_exists($r['k'], $s)) $s[$r['k']] = is_int($s[$r['k']]) ? (int)$r['v'] : $r['v'];
    } catch (Throwable $e) { /* not installed yet */ }
    return $s;
}
function firms_clean($in): array {
    $out = []; $seen = [];
    foreach (is_array($in) ? $in : [] as $f) {
        $code = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string)($f['code'] ?? '')));
        $code = substr($code, 0, 6);
        $name = clip($f['name'] ?? '', 60);
        $col = (string)($f['color'] ?? '');
        if ($code === '' || $name === '' || isset($seen[$code])) continue;
        $seen[$code] = 1;
        $out[] = ['code' => $code, 'name' => $name, 'color' => preg_match('/^#[0-9a-fA-F]{6}$/', $col) ? strtolower($col) : '#5f7a83'];
        if (count($out) >= 12) break;
    }
    return $out ?: DEFAULT_FIRMS;
}
function settings_save(array $in): array {
    $d = settings_defaults();
    $s = [
        'siteName' => clip($in['siteName'] ?? '', 100) ?: $d['siteName'],
        'tagline' => clip($in['tagline'] ?? '', 100),
        'phone' => preg_replace('/[^\d+ ]/', '', clip($in['phone'] ?? '', 20)),
        'address' => clip($in['address'] ?? '', 300),
        'gst' => strtoupper(clip($in['gst'] ?? '', 20)),
        'stockDisplay' => ($in['stockDisplay'] ?? '') === 'status' ? 'status' : 'qty',
        'lowStockLimit' => max(0, min(100000, (int)($in['lowStockLimit'] ?? LOW_STOCK_LIMIT))),
        'showOutOfStock' => empty($in['showOutOfStock']) ? 0 : 1,
        'publicStock' => empty($in['publicStock']) ? 0 : 1,
        'publicRecent' => empty($in['publicRecent']) ? 0 : 1,
        'firms' => json_encode(firms_clean($in['firms'] ?? null)),
    ];
    $pdo = db();
    $pdo->beginTransaction();
    $pdo->exec('DELETE FROM settings');
    $st = $pdo->prepare('INSERT INTO settings (k, v) VALUES (?, ?)');
    foreach ($s as $k => $v) $st->execute([$k, (string)$v]);
    $pdo->commit();
    return settings(true);
}

// ---------- CSRF ----------
function csrf(): string {
    start_session();
    if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(32));
    return $_SESSION['csrf'];
}
function csrf_check(bool $json = false): void {
    start_session();
    $t = $_POST['csrf'] ?? ($_SERVER['HTTP_X_CSRF'] ?? '');
    if (!hash_equals($_SESSION['csrf'] ?? '', (string)$t)) {
        if ($json) json_out(['error' => 'Your session has expired. Please refresh the page.'], 400);
        http_response_code(400);
        exit('Invalid request. Please refresh the page and try again.');
    }
}

// ---------- rate limiting ----------
function attempts(string $kind, int $minutes): int {
    $s = db()->prepare('SELECT COUNT(*) FROM attempts WHERE kind = ? AND ip = ? AND created_at > ?');
    $s->execute([$kind, client_ip(), now(-60 * $minutes)]);
    return (int)$s->fetchColumn();
}
function add_attempt(string $kind): void {
    db()->prepare('INSERT INTO attempts (kind, ip, created_at) VALUES (?, ?, ?)')->execute([$kind, client_ip(), now()]);
    db()->prepare('DELETE FROM attempts WHERE created_at < ?')->execute([now(-2 * 86400)]);
}

// ---------- staff auth ----------
function staff_logged_in(): bool {
    start_session();
    if (empty($_SESSION['uid'])) return false;
    if (time() - ($_SESSION['last'] ?? 0) > SESSION_IDLE_SECONDS) { $_SESSION = []; session_destroy(); return false; }
    $_SESSION['last'] = time();
    return true;
}
function strong_password_error(string $p): ?string {
    if (strlen($p) < 12) return 'Password must be at least 12 characters.';
    if (!preg_match('/[a-z]/', $p) || !preg_match('/[A-Z]/', $p) || !preg_match('/\d/', $p) || !preg_match('/[^a-zA-Z0-9]/', $p))
        return 'Password must include a capital letter, a small letter, a number and a symbol.';
    return null;
}

// ---------- image upload (stored in uploads/, served only to logged-in staff) ----------
const IMAGE_TYPES = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/gif' => 'gif', 'image/webp' => 'webp', 'image/bmp' => 'bmp',
    'image/x-ms-bmp' => 'bmp', 'image/avif' => 'avif', 'image/heic' => 'heic', 'image/heif' => 'heif', 'image/tiff' => 'tif',
    'image/x-icon' => 'ico', 'image/vnd.microsoft.icon' => 'ico'];

function save_image(array $f): array {
    if ($f['error'] === UPLOAD_ERR_NO_FILE) return [null, null];
    if ($f['error'] === UPLOAD_ERR_INI_SIZE || $f['error'] === UPLOAD_ERR_FORM_SIZE) throw new RuntimeException('The image is larger than 3 MB.');
    if ($f['error'] !== UPLOAD_ERR_OK) throw new RuntimeException('The image could not be uploaded. Please try again.');
    if ($f['size'] > MAX_IMAGE_BYTES) throw new RuntimeException('The image is larger than 3 MB.');
    if (!is_uploaded_file($f['tmp_name'])) throw new RuntimeException('Invalid upload.');
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']);
    if (!isset(IMAGE_TYPES[$mime])) throw new RuntimeException('Only image files are allowed (jpg, png, webp, gif, bmp, heic, avif, jfif...).');
    $dir = __DIR__ . '/uploads';
    if (!is_dir($dir)) mkdir($dir, 0755, true);
    $name = bin2hex(random_bytes(16)) . '.' . IMAGE_TYPES[$mime];
    if (!move_uploaded_file($f['tmp_name'], $dir . '/' . $name)) throw new RuntimeException('The image could not be saved.');
    $orig = preg_replace('/[^\p{L}\p{N}._ \-()]/u', '_', basename((string)$f['name']));
    return ['uploads/' . $name, mb_substr($orig, 0, 150)];
}

// ---------- SMTP mail (no library needed) ----------
function smtp_send(string $to, string $subject, string $body): bool {
    if (SMTP_HOST === '' || strpos(SMTP_PASS, 'CHANGE_ME') === 0) return false;
    $clean = fn(string $s) => str_replace(["\r", "\n"], ' ', $s);
    $fp = @stream_socket_client((SMTP_SECURE === 'ssl' ? 'ssl://' : '') . SMTP_HOST . ':' . SMTP_PORT, $en, $es, 15);
    if (!$fp) return false;
    stream_set_timeout($fp, 15);
    $read = function () use ($fp): string {
        $r = '';
        while (($l = fgets($fp, 515)) !== false) { $r .= $l; if (strlen($l) < 4 || $l[3] === ' ') break; }
        return $r;
    };
    $send = function (string $c, string $ok) use ($fp, $read): bool { fwrite($fp, $c . "\r\n"); return strncmp($read(), $ok, 3) === 0; };
    try {
        if (strncmp($read(), '220', 3) !== 0) return false;
        $host = $_SERVER['SERVER_NAME'] ?? 'localhost';
        if (!$send("EHLO $host", '250')) return false;
        if (SMTP_SECURE === 'tls') {
            if (!$send('STARTTLS', '220') || !stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT) || !$send("EHLO $host", '250')) return false;
        }
        if (!$send('AUTH LOGIN', '334') || !$send(base64_encode(SMTP_USER), '334') || !$send(base64_encode(SMTP_PASS), '235')) return false;
        if (!$send('MAIL FROM:<' . $clean(SMTP_FROM) . '>', '250') || !$send('RCPT TO:<' . $clean($to) . '>', '250') || !$send('DATA', '354')) return false;
        $head = 'From: =?UTF-8?B?' . base64_encode(SMTP_FROM_NAME) . '?= <' . $clean(SMTP_FROM) . ">\r\n"
              . 'To: <' . $clean($to) . ">\r\nSubject: =?UTF-8?B?" . base64_encode($clean($subject)) . "?=\r\n"
              . 'Date: ' . date('r') . "\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n";
        fwrite($fp, $head . chunk_split(base64_encode($body)) . "\r\n.\r\n");
        $ok = strncmp($read(), '250', 3) === 0;
        fwrite($fp, "QUIT\r\n");
        return $ok;
    } finally { fclose($fp); }
}
