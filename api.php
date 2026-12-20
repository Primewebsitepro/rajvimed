<?php
declare(strict_types=1);
// Public JSON API used by the homepage stock search.
require __DIR__ . '/lib.php';
security_headers();

$a = (string)($_GET['a'] ?? '');
try {
    $S = settings();
    if ($a === 'stock') {
        if (!$S['publicStock']) json_out(['items' => [], 'disabled' => true]);
        $low = (int)$S['lowStockLimit'];
        $sql = 'SELECT name, salt, company, mrp, stock, firm, scheme FROM stock_items' . ($S['showOutOfStock'] ? '' : ' WHERE stock > 0') . ' ORDER BY name, firm';
        $items = [];
        $qty = $S['stockDisplay'] === 'qty'; // Settings: exact quantity or status only
        foreach (db()->query($sql) as $r) {
            $q = (float)$r['stock'];
            // compact rows (see "fields") keep the download small for ~20,000 products
            $items[] = [$r['name'], $r['salt'], $r['company'], $r['mrp'] === null ? null : (float)$r['mrp'], $qty ? $q : null,
                        $q <= 0 ? 'out' : ($q <= $low ? 'low' : 'in'), $r['firm'], $r['scheme']];
        }
        $last = db()->query('SELECT created_at FROM stock_uploads ORDER BY id DESC LIMIT 1')->fetchColumn();
        json_out(['fields' => ['name', 'salt', 'company', 'mrp', 'stock', 'status', 'firm', 'scheme'], 'items' => $items, 'firms' => firms(),
                  'asOf' => $last ? nice_date($last) : '', 'siteName' => $S['siteName']]);
    }
    json_out(['error' => 'Not found'], 404);
} catch (Throwable $e) {
    json_out(['error' => 'Server error'], 500);
}
