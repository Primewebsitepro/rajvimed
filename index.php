<?php
declare(strict_types=1);
require __DIR__ . '/lib.php';
security_headers();
start_session();
$S = settings();

// name => [label, placeholder, max length, required, input type]
$FIELDS = [
    'product_name' => ['Product Name', 'Enter product name', 150, true, 'text'],
    'company'      => ['Company', 'Enter company name', 150, true, 'text'],
    'agency'       => ['Agency / Distributor', 'Enter agency or distributor name', 150, true, 'text'],
    'scheme'       => ['Scheme / Offer', 'Enter scheme or offer details', 255, false, 'text'],
    'drug'         => ['Drug / Composition', 'Enter drug or composition', 255, true, 'text'],
    'doctor_name'  => ['Doctor Name', 'Enter doctor name', 150, false, 'text'],
    'mr_name'      => ['MR Name', 'Enter your name', 100, true, 'text'],
    'mr_number'    => ['MR Mobile Number', 'Enter mobile number', 20, true, 'tel'],
];
$v = array_fill_keys(array_keys($FIELDS), '');
$err = '';
$ok = isset($_GET['ok']);

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    csrf_check();
    foreach ($FIELDS as $k => $f) $v[$k] = clip($_POST[$k] ?? '', $f[2]);
    $path = null;
    try {
        if (!empty($_POST['website'])) throw new RuntimeException('Spam detected.'); // honeypot
        if (attempts('form', 60) >= 20) throw new RuntimeException('Too many submissions. Please try again later.');
        foreach ($FIELDS as $k => $f) if ($f[3] && $v[$k] === '') throw new RuntimeException($f[0] . ' is required.');
        if (!preg_match('/^[0-9+() \-]{6,20}$/', $v['mr_number'])) throw new RuntimeException('Enter a valid mobile number (digits only).');

        [$path, $orig] = save_image($_FILES['image'] ?? ['error' => UPLOAD_ERR_NO_FILE]);
        add_attempt('form');
        db()->prepare('INSERT INTO products (product_name, company, agency, scheme, drug, doctor_name, mr_name, mr_number, image_path, image_orig_name, status, created_at)
                       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
            ->execute([$v['product_name'], $v['company'], $v['agency'], $v['scheme'], $v['drug'], $v['doctor_name'], $v['mr_name'], $v['mr_number'], $path, $orig, 'new', now()]);

        $lines = [];
        foreach ($FIELDS as $k => $f) $lines[] = $f[0] . ': ' . ($v[$k] !== '' ? $v[$k] : '-');
        $lines[] = 'Image: ' . ($orig ?? '-');
        @smtp_send(NOTIFY_TO, 'New product: ' . $v['product_name'], "A new product form was submitted.\n\n" . implode("\n", $lines) . "\n");

        header('Location: ./?ok=1#form', true, 303);
        exit;
    } catch (RuntimeException $ex) {
        if ($path) @unlink(__DIR__ . '/' . $path);
        $err = $ex->getMessage();
    } catch (Throwable $ex) {
        if ($path) @unlink(__DIR__ . '/' . $path);
        $err = 'Server error. Please try again later.';
    }
}

$recent = [];
if ($S['publicRecent']) {
    try {
        $recent = db()->query('SELECT product_name, company, created_at FROM products ORDER BY id DESC LIMIT 8')->fetchAll();
    } catch (Throwable $e) { $recent = []; }
}
$newCut = now(-86400 * NEW_PRODUCT_DAYS);
$site = $S['siteName'];
?><!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title><?= e($site) ?> - Search Stock &amp; Submit Product</title>
<meta name="description" content="<?= e($site) ?>: search medicine stock and submit new product details.">
<meta name="theme-color" content="#0b4a5a">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://api.fontshare.com">
<link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600,700&display=swap">
<link rel="stylesheet" href="assets/style.css?v=4">
</head><body>

<header class="nav">
  <div class="nav-in">
    <a href="./" class="brand"><img src="logo.svg" alt="<?= e($site) ?>"></a>
    <a href="staff.php" class="login-btn">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
      <span>Staff Login</span>
    </a>
  </div>
</header>

<main class="wrap">
  <?php if ($S['publicStock']): ?>
  <!-- ===== Big stock search (top of page) ===== -->
  <section id="search" class="search-sec">
    <div class="sbox hero">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input id="q" type="search" placeholder="Search medicine, salt or company" autocomplete="off" spellcheck="false" enterkeyhint="search" aria-label="Search medicines">
      <button type="button" class="sclear" id="qClear" aria-label="Clear search" hidden>&times;</button>
    </div>
    <div class="chips firmbar" id="firmBar" hidden></div>
    <div class="srow" id="srow" hidden><span id="smeta"></span><button type="button" class="pdf-btn" id="pdfBtn">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M5 21h14"/></svg>Download PDF</button></div>
    <ul class="results" id="results"></ul>
    <button type="button" class="more" id="more" hidden>Show more</button>
  </section>
  <?php endif; ?>

  <div class="cols">
    <!-- ===== Submit New Product ===== -->
    <section class="card" id="form">
      <div class="card-h">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8M7.5 5.5l9 5"/></svg>
        <h1>Submit New Product</h1>
      </div>
      <div class="pad">
        <p class="lead">Share product details with our pharmacy team</p>
        <?php if ($ok): ?><p class="msg ok" role="status">Thank you! Your product has been submitted.</p><?php endif; ?>
        <?php if ($err): ?><p class="msg err" role="alert"><?= e($err) ?></p><?php endif; ?>

        <form method="post" enctype="multipart/form-data" id="pf" novalidate>
          <input type="hidden" name="csrf" value="<?= e(csrf()) ?>">
          <div class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>
          <div class="fgrid">
          <?php foreach ($FIELDS as $k => $f): ?>
            <div class="field<?= in_array($k, ['product_name', 'scheme', 'drug', 'mr_number'], true) ? ' wide' : '' ?>">
              <label for="<?= $k ?>"><?= e($f[0]) ?><?= $f[3] ? '' : ' <span class="opt">(optional)</span>' ?></label>
              <input id="<?= $k ?>" name="<?= $k ?>" type="<?= $f[4] ?>" placeholder="<?= e($f[1]) ?>" maxlength="<?= $f[2] ?>"
                value="<?= e($v[$k]) ?>"<?= $f[3] ? ' required' : '' ?><?= $f[4] === 'tel' ? ' inputmode="tel" autocomplete="tel"' : '' ?>>
            </div>
          <?php endforeach; ?>
          </div>

          <div class="upload" id="drop">
            <input type="file" name="image" id="image" accept="image/*" hidden>
            <div class="up-empty" id="upEmpty">
              <div class="up-icons">
                <button type="button" id="camBtn" aria-label="Take photo with camera"><svg viewBox="0 0 24 24"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg></button>
                <span class="sep"></span>
                <button type="button" id="galBtn" aria-label="Choose from gallery"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg></button>
              </div>
              <b>Upload Product Photo</b>
              <small>Tap to upload or choose from gallery &middot; max 3 MB</small>
            </div>
            <div class="up-prev" id="upPrev" hidden>
              <img id="prevImg" alt="Selected photo">
              <div class="up-meta"><b id="prevName"></b><small id="prevSize"></small></div>
              <button type="button" id="prevRm" class="up-rm">Remove</button>
            </div>
          </div>
          <p class="msg err" id="imgErr" hidden></p>

          <button class="btn-main green" type="submit" id="sendBtn">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/></svg>
            <span>Submit Product</span>
          </button>
        </form>
      </div>
    </section>

    <?php if ($S['publicRecent']): ?>
    <!-- ===== Recent Submissions ===== -->
    <section class="card side" id="recent">
      <div class="card-h">
        <svg viewBox="0 0 24 24" aria-hidden="true" class="fill"><path d="m12 2.5 2.9 6 6.6.8-4.9 4.6 1.3 6.5L12 17.2l-5.9 3.2 1.3-6.5L2.5 9.3l6.6-.8z"/></svg>
        <h2>Recent Submissions</h2>
      </div>
      <div class="pad">
        <?php if (!$recent): ?>
          <p class="hint center">No submissions yet.</p>
        <?php else: ?>
        <div class="car">
          <button class="car-btn prev" type="button" id="cPrev" aria-label="Previous">&#8249;</button>
          <div class="track" id="track" tabindex="0" aria-label="Recent submissions">
            <?php foreach ($recent as $r): $isNew = $r['created_at'] > $newCut; ?>
            <article class="rc">
              <span class="rc-ic" aria-hidden="true"><svg viewBox="0 0 48 48"><rect x="13" y="6" width="22" height="7" rx="2"/><path d="M11 15h26v25a3 3 0 0 1-3 3H14a3 3 0 0 1-3-3z"/><path d="M24 22v12M18 28h12" class="w"/></svg></span>
              <div class="rc-b">
                <div class="rc-top"><b><?= e($r['product_name']) ?></b><?php if ($isNew): ?><span class="pill">New</span><?php endif; ?></div>
                <span class="rc-co"><?= e($r['company']) ?></span>
                <span class="rc-dt"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg><?= e(nice_date($r['created_at'])) ?></span>
              </div>
            </article>
            <?php endforeach; ?>
          </div>
          <button class="car-btn next" type="button" id="cNext" aria-label="Next">&#8250;</button>
        </div>
        <div class="dots" id="dots"></div>
        <?php endif; ?>
      </div>
    </section>
    <?php endif; ?>
  </div>
</main>

<footer class="foot">
  <div class="wrap foot-in">
    <div class="foot-l">
      <b><?= e($site) ?></b>
      <?php if ($S['address']): ?><span><?= e($S['address']) ?></span><?php endif; ?>
      <?php if ($S['phone']): ?><span>Phone: <a href="tel:<?= e(preg_replace('/\s/', '', $S['phone'])) ?>"><?= e($S['phone']) ?></a></span><?php endif; ?>
      <small>&copy; <?= date('Y') ?> <?= e($site) ?></small>
    </div>
    <a class="credit" href="https://primewebsitepro.com/" target="_blank" rel="noopener">Website Design &amp; Development by Prime Website Pro</a>
  </div>
</footer>

<script>window.MAX_IMG = <?= MAX_IMAGE_BYTES ?>;</script>
<script src="assets/search.js?v=4"></script>
<script src="assets/pdf.js?v=4"></script>
<script src="assets/home.js?v=4"></script>
</body></html>
