<?php
declare(strict_types=1);
require __DIR__ . '/lib.php';
security_headers();
header('Cache-Control: no-store');
start_session();

$a = (string)($_GET['a'] ?? ($_POST['a'] ?? ''));
$isPost = $_SERVER['REQUEST_METHOD'] === 'POST';
$loginErr = '';

const SUB_FIELDS = ['product_name', 'company', 'agency', 'scheme', 'drug', 'doctor_name', 'mr_name', 'mr_number', 'image_orig_name'];

// ================= LOGIN / LOGOUT =================
if ($isPost && $a === 'login') {
    csrf_check();
    try {
        if (attempts('login', 15) >= 5) {
            $loginErr = 'Too many failed attempts. Please try again in 15 minutes.';
        } else {
            // password-only login: there is one staff account
            $u = db()->query('SELECT id, pass_hash FROM users ORDER BY id LIMIT 1')->fetch();
            $hash = $u['pass_hash'] ?? password_hash(bin2hex(random_bytes(8)), PASSWORD_DEFAULT); // same timing when user missing
            if (password_verify((string)($_POST['password'] ?? ''), $hash) && $u) {
                session_regenerate_id(true);
                $_SESSION['uid'] = (int)$u['id'];
                $_SESSION['last'] = time();
                $_SESSION['csrf'] = bin2hex(random_bytes(32));
                header('Location: staff.php', true, 303);
                exit;
            }
            add_attempt('login');
            usleep(400000);
            $loginErr = 'Incorrect password.';
        }
    } catch (Throwable $ex) {
        $loginErr = 'Server error. Has the setup (install.php) been completed?';
    }
}
if ($isPost && $a === 'logout') {
    csrf_check();
    $_SESSION = [];
    session_destroy();
    header('Location: staff.php', true, 303);
    exit;
}

$in = staff_logged_in();

// ================= JSON API (login required) =================
function sub_row(array $r): array {
    return [
        'id' => (int)$r['id'], 'product_name' => $r['product_name'], 'company' => $r['company'], 'agency' => $r['agency'],
        'scheme' => $r['scheme'], 'drug' => $r['drug'], 'doctor_name' => $r['doctor_name'], 'mr_name' => $r['mr_name'],
        'mr_number' => $r['mr_number'], 'image' => $r['image_path'] ? 'staff.php?a=img&id=' . (int)$r['id'] : null,
        'image_name' => $r['image_orig_name'], 'stock' => (int)$r['stock_qty'], 'status' => $r['status'],
        'is_new' => $r['created_at'] > now(-86400 * NEW_PRODUCT_DAYS), 'date' => nice_date($r['created_at']),
    ];
}
function csv_cell($v): string {
    $v = (string)$v;
    if ($v !== '' && strpos('=+-@', $v[0]) !== false) $v = "'" . $v; // prevents spreadsheet formula injection
    return '"' . str_replace('"', '""', $v) . '"';
}

// Fast bulk insert for big stock files (100 rows per statement).
function insert_stock(PDO $pdo, array $rows): void {
    foreach (array_chunk($rows, 100) as $chunk) {
        $sql = 'INSERT INTO stock_items (name, salt, company, mrp, stock, location, firm, scheme) VALUES '
             . implode(',', array_fill(0, count($chunk), '(?,?,?,?,?,?,?,?)'));
        $args = [];
        foreach ($chunk as $r) foreach (array_values($r) as $v) $args[] = $v;
        $pdo->prepare($sql)->execute($args);
    }
}

function api(string $a, bool $post): void {
    $pdo = db();
    $S = settings();
    $low = (int)$S['lowStockLimit'];
    $need = function (bool $p) use ($post) { if ($post !== $p) json_out(['error' => 'Wrong method'], 405); };

    switch ($a) {
    case 'dash':
        $need(false);
        $latest = $pdo->query('SELECT * FROM products ORDER BY id DESC LIMIT 5')->fetchAll();
        $unseen = $pdo->query("SELECT * FROM products WHERE status = 'new' ORDER BY id DESC LIMIT 5")->fetchAll();
        $c = $pdo->prepare("SELECT COUNT(*) AS t, SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS today,
                            SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) AS unseen FROM products");
        $c->execute([date('Y-m-d 00:00:00')]);
        $c = $c->fetch();
        $s = $pdo->prepare('SELECT COUNT(*) AS t, SUM(CASE WHEN stock <= 0 THEN 1 ELSE 0 END) AS o,
                            SUM(CASE WHEN stock > 0 AND stock <= ? THEN 1 ELSE 0 END) AS l FROM stock_items');
        $s->execute([$low]);
        $s = $s->fetch();
        $hist = $pdo->query('SELECT id, created_at, message, item_count, (snapshot IS NOT NULL) AS can_undo FROM stock_uploads ORDER BY id DESC LIMIT 20')->fetchAll();
        json_out([
            'latest' => array_map('sub_row', $latest),
            'notify' => ['count' => (int)$c['unseen'], 'list' => array_map('sub_row', $unseen)],
            'subs' => ['total' => (int)$c['t'], 'today' => (int)$c['today'], 'unseen' => (int)$c['unseen']],
            'stock' => ['total' => (int)$s['t'], 'out' => (int)$s['o'], 'low' => (int)$s['l']],
            'history' => array_map(fn($h) => ['date' => nice_date($h['created_at']), 'message' => $h['message'], 'count' => (int)$h['item_count'], 'can_undo' => (bool)$h['can_undo']], $hist),
            'low_limit' => $low,
        ]);

    case 'subs':
        $need(false);
        $q = clip($_GET['q'] ?? '', 100);
        $status = (string)($_GET['status'] ?? 'all');
        $offset = max(0, (int)($_GET['offset'] ?? 0));
        $limit = 40;
        $where = []; $p = [];
        // har word kisi bhi field mein mile (product, company, agency, scheme, drug, doctor, MR, mobile, image name)
        foreach (array_slice(preg_split('/\s+/', $q, -1, PREG_SPLIT_NO_EMPTY), 0, 6) as $tok) {
            $where[] = '(' . implode(' OR ', array_map(fn($f) => "$f LIKE ? ESCAPE '!'", SUB_FIELDS)) . ')';
            foreach (SUB_FIELDS as $_) $p[] = like($tok);
        }
        if (in_array($status, ['new', 'seen', 'done'], true)) { $where[] = 'status = ?'; $p[] = $status; }
        $w = $where ? ' WHERE ' . implode(' AND ', $where) : '';
        $st = $pdo->prepare("SELECT COUNT(*) FROM products$w"); $st->execute($p);
        $total = (int)$st->fetchColumn();
        $st = $pdo->prepare("SELECT * FROM products$w ORDER BY id DESC LIMIT $limit OFFSET $offset"); $st->execute($p);
        $out = ['items' => array_map('sub_row', $st->fetchAll()), 'total' => $total, 'low_limit' => $low];
        if ($offset === 0) $out['latest'] = array_map('sub_row', $pdo->query('SELECT * FROM products ORDER BY id DESC LIMIT 5')->fetchAll());
        json_out($out);

    case 'sub_update':
        $need(true);
        $b = json_body(); $id = (int)($b['id'] ?? 0);
        if (isset($b['status'])) {
            if (!in_array($b['status'], ['new', 'seen', 'done'], true)) json_out(['error' => 'Invalid status'], 422);
            $pdo->prepare('UPDATE products SET status = ?, updated_at = ? WHERE id = ?')->execute([$b['status'], now(), $id]);
        }
        if (isset($b['stock'])) {
            $qty = filter_var($b['stock'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 0, 'max_range' => 10000000]]);
            if ($qty === false) json_out(['error' => 'Stock must be 0 or a higher whole number.'], 422);
            $pdo->prepare('UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ?')->execute([$qty, now(), $id]);
        }
        json_out(['ok' => true]);

    case 'sub_delete':
        $need(true);
        $id = (int)(json_body()['id'] ?? 0);
        $st = $pdo->prepare('SELECT image_path FROM products WHERE id = ?'); $st->execute([$id]);
        $img = $st->fetchColumn();
        $pdo->prepare('DELETE FROM products WHERE id = ?')->execute([$id]);
        if ($img && preg_match('#^uploads/[a-f0-9]{32}\.[a-z0-9]+$#', $img)) @unlink(__DIR__ . '/' . $img);
        json_out(['ok' => true]);

    case 'seen_all':
        $need(true);
        $pdo->prepare("UPDATE products SET status = 'seen', updated_at = ? WHERE status = 'new'")->execute([now()]);
        json_out(['ok' => true]);

    case 'img':
        $st = $pdo->prepare('SELECT image_path, image_orig_name FROM products WHERE id = ?');
        $st->execute([(int)($_GET['id'] ?? 0)]);
        $r = $st->fetch();
        if (!$r || !$r['image_path'] || !preg_match('#^uploads/[a-f0-9]{32}\.([a-z0-9]+)$#', $r['image_path'], $m) || !is_file(__DIR__ . '/' . $r['image_path'])) {
            http_response_code(404); exit;
        }
        $mime = array_search($m[1], IMAGE_TYPES, true) ?: 'application/octet-stream';
        header('Content-Type: ' . $mime);
        header('Cache-Control: private, max-age=86400');
        $dl = isset($_GET['dl']);
        header('Content-Disposition: ' . ($dl ? 'attachment' : 'inline') . '; filename="' . str_replace(['"', "\r", "\n"], '', (string)($r['image_orig_name'] ?: 'image.' . $m[1])) . '"');
        readfile(__DIR__ . '/' . $r['image_path']);
        exit;

    case 'csv':
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="submissions-' . date('Y-m-d') . '.csv"');
        $o = fopen('php://output', 'w');
        fwrite($o, "\xEF\xBB\xBF" . implode(',', array_map('csv_cell', ['ID', 'Date', 'Product Name', 'Company', 'Agency', 'Scheme', 'Drug', 'Doctor Name', 'MR Name', 'MR Number', 'Image Name', 'Stock', 'Status'])) . "\r\n");
        foreach ($pdo->query('SELECT * FROM products ORDER BY id DESC') as $r) {
            fwrite($o, implode(',', array_map('csv_cell', [$r['id'], nice_date($r['created_at']), $r['product_name'], $r['company'], $r['agency'], $r['scheme'],
                $r['drug'], $r['doctor_name'], $r['mr_name'], $r['mr_number'], $r['image_orig_name'], $r['stock_qty'], $r['status']])) . "\r\n");
        }
        exit;

    case 'stock':
        $need(false);
        $items = [];
        foreach ($pdo->query('SELECT name, salt, company, mrp, stock, location, firm, scheme FROM stock_items ORDER BY name, firm') as $r) {
            $q = (float)$r['stock'];
            $items[] = ['name' => $r['name'], 'salt' => $r['salt'], 'company' => $r['company'], 'mrp' => $r['mrp'] === null ? null : (float)$r['mrp'],
                        'stock' => $q, 'location' => $r['location'], 'firm' => $r['firm'], 'scheme' => $r['scheme'], 'status' => $q <= 0 ? 'out' : ($q <= $low ? 'low' : 'in')];
        }
        $last = $pdo->query('SELECT created_at FROM stock_uploads ORDER BY id DESC LIMIT 1')->fetchColumn();
        json_out(['items' => $items, 'firms' => firms(), 'asOf' => $last ? nice_date($last) : '', 'low_limit' => $low, 'siteName' => $S['siteName']]);

    case 'stock_publish':
        $need(true);
        $b = json_body();
        if (!isset($b['items']) || !is_array($b['items']) || !$b['items']) json_out(['error' => 'No products found in the file.'], 422);
        if (count($b['items']) > 60000) json_out(['error' => 'Too many rows (maximum 60,000).'], 422);
        $codes = array_column(firms(), 'code');
        $default = strtoupper(clip($b['firm'] ?? '', 6));
        $rows = []; $touched = [];
        foreach ($b['items'] as $it) {
            $name = clip($it['name'] ?? '', 200);
            if ($name === '') continue;
            $firm = strtoupper(clip($it['firm'] ?? '', 6)) ?: $default;
            if ($firm === '' || !in_array($firm, $codes, true)) json_out(['error' => $firm === '' ? 'Please choose which firm this file is for.' : 'Unknown firm "' . $firm . '". Add it in Settings first.'], 422);
            $mrp = isset($it['mrp']) && is_numeric($it['mrp']) ? round((float)$it['mrp'], 2) : null;
            $touched[$firm] = ($touched[$firm] ?? 0) + 1;
            $rows[] = [$name, clip($it['salt'] ?? '', 255), clip($it['company'] ?? '', 150), $mrp, round(max(0.0, min(100000000.0, (float)($it['stock'] ?? 0))), 2),
                       clip($it['location'] ?? '', 60), $firm, clip($it['scheme'] ?? '', 255)];
        }
        if (!$rows) json_out(['error' => 'No products found in the file.'], 422);
        $snapshot = json_encode($pdo->query('SELECT name, salt, company, mrp, stock, location, firm, scheme FROM stock_items')->fetchAll(PDO::FETCH_NUM), JSON_UNESCAPED_UNICODE);
        $pdo->beginTransaction();
        $pdo->prepare('INSERT INTO stock_uploads (created_at, message, item_count, snapshot) VALUES (?, ?, ?, ?)')
            ->execute([now(), clip($b['message'] ?? '', 300) ?: 'Stock upload (' . implode(', ', array_keys($touched)) . ')', count($rows), $snapshot]);
        // only the firms present in this file are replaced; other firms keep their stock
        $del = $pdo->prepare('DELETE FROM stock_items WHERE firm = ?');
        foreach (array_keys($touched) as $f) $del->execute([$f]);
        insert_stock($pdo, $rows);
        $keep = $pdo->query('SELECT id FROM stock_uploads WHERE snapshot IS NOT NULL ORDER BY id DESC LIMIT 1 OFFSET 4')->fetchColumn();
        if ($keep) $pdo->prepare('UPDATE stock_uploads SET snapshot = NULL WHERE id < ?')->execute([(int)$keep]);
        $pdo->commit();
        json_out(['ok' => true, 'count' => count($rows), 'firms' => $touched]);

    case 'stock_undo':
        $need(true);
        $u = $pdo->query('SELECT id, message, snapshot FROM stock_uploads WHERE snapshot IS NOT NULL ORDER BY id DESC LIMIT 1')->fetch();
        if (!$u) json_out(['error' => 'There is no earlier stock to restore.'], 422);
        $prev = json_decode((string)$u['snapshot'], true) ?: [];
        $pdo->beginTransaction();
        $pdo->exec('DELETE FROM stock_items');
        insert_stock($pdo, $prev);
        $pdo->prepare('UPDATE stock_uploads SET snapshot = NULL, message = ? WHERE id = ?')->execute([mb_substr($u['message'] . ' (undone)', 0, 300), $u['id']]);
        $pdo->prepare('INSERT INTO stock_uploads (created_at, message, item_count, snapshot) VALUES (?, ?, ?, NULL)')
            ->execute([now(), 'Previous stock restored (undo)', count($prev)]);
        $pdo->commit();
        json_out(['ok' => true, 'count' => count($prev)]);

    case 'settings':
        $need(false);
        json_out(['settings' => $S, 'firms' => firms()]);

    case 'settings_save':
        $need(true);
        $saved = settings_save(json_body());
        json_out(['ok' => true, 'settings' => $saved, 'firms' => firms()]);

    case 'passwd':
        $need(true);
        $b = json_body();
        $st = $pdo->prepare('SELECT pass_hash FROM users WHERE id = ?'); $st->execute([$_SESSION['uid']]);
        if (!password_verify((string)($b['old'] ?? ''), (string)$st->fetchColumn())) json_out(['error' => 'Current password is incorrect.'], 422);
        if ($er = strong_password_error((string)($b['new'] ?? ''))) json_out(['error' => $er], 422);
        if (($b['new'] ?? '') !== ($b['new2'] ?? '')) json_out(['error' => 'The new passwords do not match.'], 422);
        $pdo->prepare('UPDATE users SET pass_hash = ? WHERE id = ?')->execute([password_hash((string)$b['new'], PASSWORD_DEFAULT), $_SESSION['uid']]);
        json_out(['ok' => true]);
    }
    json_out(['error' => 'Not found'], 404);
}

$API = ['dash', 'subs', 'sub_update', 'sub_delete', 'seen_all', 'img', 'csv', 'stock', 'stock_publish', 'stock_undo', 'settings', 'settings_save', 'passwd'];
if (in_array($a, $API, true)) {
    if (!$in) { if ($a === 'img' || $a === 'csv') { header('Location: staff.php'); exit; } json_out(['error' => 'login'], 401); }
    if ($isPost) csrf_check(true);
    try { api($a, $isPost); }
    catch (Throwable $ex) {
        if (db()->inTransaction()) db()->rollBack();
        error_log('staff api ' . $a . ': ' . $ex->getMessage());
        json_out(['error' => 'Server error. Please try again.'], 500);
    }
}
$site = settings()['siteName'];
?><!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Staff - <?= e($site) ?></title>
<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#0b4a5a">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://api.fontshare.com">
<link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600,700&display=swap">
<link rel="stylesheet" href="assets/style.css?v=3">
<?php if ($in): ?><link rel="stylesheet" href="assets/admin.css?v=3"><?php endif; ?>
</head><body>

<?php if (!$in): ?>
<header class="nav"><div class="nav-in"><a href="./" class="brand"><img src="logo.svg" alt="<?= e($site) ?>"></a>
  <a href="./" class="pdf-btn">&larr; Home</a></div></header>
<main class="wrap narrow">
  <section class="card">
    <div class="card-h"><svg viewBox="0 0 24 24" class="fill" aria-hidden="true"><path d="M17 10V7A5 5 0 0 0 7 7v3H5v12h14V10zm-8 0V7a3 3 0 0 1 6 0v3z"/></svg><h1>Staff Login</h1></div>
    <div class="pad">
      <?php if ($loginErr): ?><p class="msg err" role="alert"><?= e($loginErr) ?></p><?php endif; ?>
      <form method="post" autocomplete="off">
        <input type="hidden" name="a" value="login"><input type="hidden" name="csrf" value="<?= e(csrf()) ?>">
        <div class="field"><label for="password">Password</label><input id="password" type="password" name="password" required autofocus autocomplete="current-password" placeholder="Enter staff password"></div>
        <button class="btn-main dark" style="margin-top:16px" type="submit">Login</button>
      </form>
    </div>
  </section>
</main>

<?php else: ?>
<header class="anav">
  <div class="anav-in">
    <a href="./" class="brand" target="_blank" rel="noopener" title="View website"><img src="logo.svg" alt="<?= e($site) ?>"></a>
    <nav class="tabs" id="tabs" role="tablist" aria-label="Staff sections">
      <button data-tab="dash" role="tab">Dashboard</button>
      <button data-tab="subs" role="tab">Submissions <i class="cnt" id="tabCnt" hidden></i></button>
      <button data-tab="upload" role="tab">Upload Stock</button>
      <button data-tab="stock" role="tab">Stock List</button>
      <button data-tab="settings" role="tab">Settings</button>
    </nav>
    <div class="clock" aria-hidden="true"><b id="clkT"></b><span id="clkD"></span></div>
    <a class="hbtn ghost" href="./" target="_blank" rel="noopener">View site</a>
    <button class="hbtn" id="logoutBtn" type="button">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg><span>Logout</span>
    </button>
  </div>
</header>
<form id="lo" method="post" hidden><input type="hidden" name="a" value="logout"><input type="hidden" name="csrf" value="<?= e(csrf()) ?>"></form>

<main class="awrap">
  <!-- DASHBOARD -->
  <section class="tab" id="t-dash" hidden>
    <div class="sbox hero">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input id="dq" type="search" placeholder="Search product, doctor, MR, agency, drug, image name" autocomplete="off" aria-label="Search all submissions">
      <button type="button" class="sclear" id="dqClear" aria-label="Clear search" hidden>&times;</button>
    </div>
    <div id="dRes" hidden>
      <div class="bar"><span id="dMeta" class="small"></span><a class="btn-s" href="#subs" id="dAll">Open in Submissions</a></div>
      <div id="dList" class="plist grid"></div>
    </div>
    <div class="dash" id="dBlocks">
      <div class="stats" id="stats"></div>
      <div class="dcol">
        <div class="blk"><div class="bh amber"><span>Notifications</span><i class="cnt" id="nCnt">0</i></div><div class="bd" id="nBody"></div></div>
        <div class="blk"><div class="bh yellow"><span>New Products &middot; latest 5</span><a href="#subs">View all &rarr;</a></div><div class="bd"><div class="hs" id="dLatest"></div></div></div>
      </div>
      <div class="dcol">
        <div class="blk"><div class="bh green"><span>Stock</span><a href="#stock">Stock List &rarr;</a></div><div class="bd"><div class="tiles" id="stTiles"></div><p class="small" id="lastUp"></p></div></div>
        <div class="blk"><div class="bh"><span>Stock upload history</span><button class="btn-s light" id="undoBtn" hidden>Undo last upload</button></div><div class="bd" id="hist"></div></div>
      </div>
    </div>
  </section>

  <!-- SUBMISSIONS -->
  <section class="tab" id="t-subs" hidden>
    <div class="sbox hero">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input id="sq" type="search" placeholder="Search: product, doctor, MR, agency, drug, image name..." autocomplete="off" aria-label="Search submissions">
      <button type="button" class="sclear" id="sqClear" aria-label="Clear" hidden>&times;</button>
    </div>
    <div class="chips" id="sChips">
      <button data-s="all">All</button><button data-s="new">New</button><button data-s="seen">Seen</button><button data-s="done">Done</button>
    </div>
    <div class="bar"><span id="sMeta" class="small"></span>
      <div class="bar-r"><div class="vt"><button data-v="grid" aria-label="Grid view">&#9638;</button><button data-v="list" aria-label="List view">&#9776;</button></div>
      <a class="btn-s" href="staff.php?a=csv">Excel (CSV)</a></div></div>
    <div id="sLatestWrap" class="blk"><div class="bh yellow"><span>New Products &middot; latest 5</span></div><div class="bd"><div class="hs" id="sLatest"></div></div></div>
    <div id="sList"></div>
    <button class="more" id="sMore" hidden>Show more</button>
  </section>

  <!-- UPLOAD STOCK -->
  <section class="tab" id="t-upload" hidden>
    <div class="blk"><div class="bh green"><span>Upload stock</span></div><div class="bd">
      <p class="small">Choose the stock file from your billing software (<b>.xlsx, .xls, .csv</b>). Columns are detected automatically
        (Item Name, Generic / Salt, Company, MRP, Stock, Scheme, Location). Only the <b>selected firm's</b> stock is replaced; other firms keep their stock.
        A file with a <b>Firm</b> column can load several firms at once. If you make a mistake, use <b>Undo</b>.</p>
      <div class="field"><label>1. This file is for</label><div class="firmpick" id="firmPick" role="radiogroup" aria-label="Firm"></div></div>
      <label class="drop" id="fDrop">
        <input type="file" id="fFile" accept=".xlsx,.xls,.csv" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M12 18v-6m-3 3 3-3 3 3"/></svg>
        <b>2. Tap to choose file</b><small>or drag &amp; drop here</small>
      </label>
      <div id="upRes"></div>
    </div></div>
  </section>

  <!-- STOCK LIST -->
  <section class="tab" id="t-stock" hidden>
    <div class="bar"><h2 class="h2">Current stock</h2><button class="btn-s" id="pdfAll">Download PDF</button></div>
    <div class="frow">
      <div class="sbox"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input id="pq" type="search" placeholder="Search products, salt, company..." autocomplete="off" aria-label="Search stock"></div>
      <select id="pf" aria-label="Filter"><option value="">All products</option><option value="in">In stock</option><option value="low">Low stock</option><option value="out">Out of stock</option><option value="nosalt">Missing salt</option></select>
      <select id="pfirm" aria-label="Firm"></select>
    </div>
    <p class="small" id="pMeta"></p>
    <div class="tbl"><table><thead><tr><th>Product</th><th>Salt / Generic</th><th>Company</th><th class="num">MRP</th><th class="num">Stock</th></tr></thead><tbody id="pBody"></tbody></table></div>
    <button class="more" id="pMore" hidden>Show more</button>
  </section>

  <!-- SETTINGS -->
  <section class="tab" id="t-settings" hidden>
    <form class="blk" id="setForm"><div class="bh"><span>Website settings</span></div><div class="bd">
      <div class="field"><label for="shareLink">Website link (share it on WhatsApp)</label>
        <div class="frow"><input id="shareLink" readonly><button type="button" class="btn-s" id="copyLink">Copy</button></div></div>
      <div class="grid2">
        <div class="field"><label for="siteName">Business name</label><input id="siteName" maxlength="100"></div>
        <div class="field"><label for="tagline">Tagline</label><input id="tagline" maxlength="100"></div>
        <div class="field"><label for="phone">Contact number</label><input id="phone" type="tel" maxlength="20"></div>
        <div class="field"><label for="gst">GST number</label><input id="gst" maxlength="20"></div>
      </div>
      <div class="field"><label for="address">Address</label><input id="address" maxlength="300"></div>
      <div class="grid2">
        <div class="field"><label for="stockDisplay">Stock shown on homepage</label><select id="stockDisplay"><option value="qty">Exact quantity</option><option value="status">Status only (In / Low / Out)</option></select></div>
        <div class="field"><label for="lowStockLimit">"Low stock" when quantity is at most</label><input id="lowStockLimit" type="number" min="0"></div>
      </div>
      <label class="chk"><input type="checkbox" id="showOutOfStock"> Show out-of-stock products on the homepage</label>
      <label class="chk"><input type="checkbox" id="publicStock"> Show stock search on the homepage</label>
      <label class="chk"><input type="checkbox" id="publicRecent"> Show Recent Submissions on the homepage</label>
      <div class="field"><label>Firms (stock sources)</label>
        <p class="small">Each firm has a short code (the same code used in the stock file), a name and a colour shown on the website.</p>
        <div id="firmRows" class="firmrows"></div>
        <button type="button" class="btn-s" id="addFirm">+ Add firm</button></div>
      <button class="btn-main green">Save settings</button>
    </div></form>

    <form class="blk" id="pwForm"><div class="bh"><span>Change password</span></div><div class="bd">
      <p class="small">Strong password: 12+ characters with capital, small, number and symbol.</p>
      <div class="field"><label for="pwOld">Current password</label><input id="pwOld" type="password" autocomplete="current-password" required></div>
      <div class="field"><label for="pwNew">New password</label><input id="pwNew" type="password" autocomplete="new-password" required minlength="12"></div>
      <div class="field"><label for="pwNew2">Confirm new password</label><input id="pwNew2" type="password" autocomplete="new-password" required minlength="12"></div>
      <button class="btn-main dark">Update password</button>
    </div></form>
  </section>
</main>

<div class="sheet" id="sheet" hidden><div class="scrim" data-close></div><div class="panel" role="dialog" aria-modal="true" aria-label="Product details" id="panel"></div></div>
<div class="toast" id="toast" role="status" hidden></div>

<script>window.ADMIN = <?= json_encode(['csrf' => csrf(), 'site' => $site]) ?>;</script>
<script src="assets/search.js?v=3"></script>
<script src="assets/pdf.js?v=3"></script>
<script src="assets/admin.js?v=3"></script>
<?php endif; ?>
<footer class="foot slim"><div class="wrap foot-in"><a class="credit" href="https://primewebsitepro.com/" target="_blank" rel="noopener">Website Design &amp; Development by Prime Website Pro</a></div></footer>
</body></html>
