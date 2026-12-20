(function () {
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function size(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }

  /* ---- success message: keep it, clean the URL ---- */
  if (/[?&]ok=1/.test(location.search) && history.replaceState) history.replaceState(null, '', location.pathname + '#form');

  /* ---- photo upload ---- */
  var inp = $('image'), drop = $('drop'), err = $('imgErr'), url = null;
  function showErr(m) { err.textContent = m; err.hidden = !m; }
  function clearPhoto() { inp.value = ''; if (url) URL.revokeObjectURL(url); url = null; $('upPrev').hidden = true; $('upEmpty').hidden = false; drop.classList.remove('has'); }
  function pick(cam) { if (cam) inp.setAttribute('capture', 'environment'); else inp.removeAttribute('capture'); inp.click(); }
  $('camBtn').addEventListener('click', function (e) { e.stopPropagation(); pick(true); });
  $('galBtn').addEventListener('click', function (e) { e.stopPropagation(); pick(false); });
  drop.addEventListener('click', function (e) { if (!e.target.closest('button')) pick(false); });
  $('prevRm').addEventListener('click', function (e) { e.stopPropagation(); clearPhoto(); showErr(''); });
  inp.addEventListener('change', function () {
    var f = inp.files[0]; showErr('');
    if (!f) return clearPhoto();
    if (f.size > window.MAX_IMG) { clearPhoto(); return showErr('This image is too large (' + size(f.size) + '). Please choose an image under 3 MB.'); }
    if (f.type && f.type.indexOf('image/') !== 0) { clearPhoto(); return showErr('Please choose an image file.'); }
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(f);
    var im = $('prevImg'); im.onerror = function () { im.removeAttribute('src'); }; im.src = url;
    $('prevName').textContent = f.name; $('prevSize').textContent = size(f.size);
    $('upEmpty').hidden = true; $('upPrev').hidden = false; drop.classList.add('has');
  });
  ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) {
    if (e.dataTransfer && e.dataTransfer.files.length) { try { inp.files = e.dataTransfer.files; inp.dispatchEvent(new Event('change')); } catch (x) {} }
  });

  /* ---- form check before sending ---- */
  var form = $('pf');
  form.addEventListener('input', function (e) { if (e.target.classList) e.target.classList.remove('bad'); });
  form.addEventListener('submit', function (e) {
    var first = null;
    form.querySelectorAll('input[required]').forEach(function (i) {
      var bad = !i.value.trim() || (i.type === 'tel' && !/^[0-9+() \-]{6,20}$/.test(i.value.trim()));
      i.classList.toggle('bad', bad); if (bad && !first) first = i;
    });
    if (first) { e.preventDefault(); first.focus(); first.scrollIntoView({ block: 'center' }); return; }
    var b = $('sendBtn'); b.disabled = true; b.querySelector('span').textContent = 'Submitting...';
  });

  /* ---- recent submissions carousel (phones). On desktop the cards are a plain list. ---- */
  var track = $('track');
  if (track) {
    var cards = track.children, dots = $('dots'), auto = null;
    for (var i = 0; i < cards.length; i++) { var d = document.createElement('button'); d.type = 'button'; d.setAttribute('aria-label', 'Go to ' + (i + 1)); dots.appendChild(d); }
    var sideways = function () { return track.scrollWidth > track.clientWidth + 4; };
    var cur = function () { var w = cards[0].offsetWidth + 12; return Math.round(track.scrollLeft / w); };
    var go = function (n) { n = (n + cards.length) % cards.length; track.scrollTo({ left: n * (cards[0].offsetWidth + 12), behavior: 'smooth' }); };
    var mark = function () { var c = Math.min(cur(), cards.length - 1); [].forEach.call(dots.children, function (d, k) { d.classList.toggle('on', k === c); }); };
    var stop = function () { clearInterval(auto); auto = null; };
    track.addEventListener('scroll', function () { window.requestAnimationFrame(mark); }, { passive: true });
    $('cPrev').addEventListener('click', function () { stop(); go(cur() - 1); });
    $('cNext').addEventListener('click', function () { stop(); go(cur() + 1); });
    dots.addEventListener('click', function (e) { var k = [].indexOf.call(dots.children, e.target); if (k > -1) { stop(); go(k); } });
    track.addEventListener('keydown', function (e) { if (e.key === 'ArrowRight') { stop(); go(cur() + 1); } if (e.key === 'ArrowLeft') { stop(); go(cur() - 1); } });
    track.addEventListener('pointerdown', stop);
    if (cards.length > 1 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) auto = setInterval(function () {
      if (!sideways()) return;
      var r = track.getBoundingClientRect(); if (r.top < innerHeight && r.bottom > 0) go(cur() + 1);
    }, 4000);
    mark();
  }

  /* ---- stock search ---- */
  var q = $('q');
  if (!q) return;
  var data = null, idx = null, res = [], shown = 0, loading = null, t, FIRMS = [], FB = {}, firmSel = '';
  function ink(hex) { var n = parseInt(String(hex).slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255; return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#1a1a1a' : '#fff'; }
  function ftag(code) { if (!code) return ''; var f = FB[code], c = f ? f.color : '#5f7a83'; return '<span class="ftag" style="background:' + esc(c) + ';color:' + ink(c) + '" title="' + esc(f ? f.name : code) + '">' + esc(code) + '</span>'; }
  function buildFirms() {
    var used = {}; (data.items || []).forEach(function (it) { used[it.firm] = 1; });
    var list = FIRMS.filter(function (f) { return used[f.code]; });
    var bar = $('firmBar');
    if (list.length < 2) { bar.innerHTML = ''; return; }
    bar.innerHTML = '<button type="button" data-f="" aria-pressed="true">All firms</button>' + list.map(function (f) {
      return '<button type="button" data-f="' + esc(f.code) + '" aria-pressed="false"><i style="background:' + esc(f.color) + '"></i>' + esc(f.name) + '</button>'; }).join('');
  }
  function load() {
    if (!loading) loading = fetch('api.php?a=stock', { credentials: 'same-origin' }).then(function (r) { return r.json(); })
      .then(function (d) {
        var F = d.fields || [];
        d.items = (d.items || []).map(function (r) { var o = {}; F.forEach(function (k, i) { o[k] = r[i]; }); return o; });
        FIRMS = d.firms || []; FB = {}; FIRMS.forEach(function (f) { FB[f.code] = f; });
        data = d; idx = StockSearch.index(d.items); buildFirms(); return d;
      })
      .catch(function () { loading = null; throw new Error('Could not load stock. Please check your connection and try again.'); });
    return loading;
  }
  var ST = { in: 'In stock', low: 'Low stock', out: 'Out of stock' };
  function badge(it) { var n = it.stock != null && it.status !== 'out' ? ': ' + it.stock : ''; return '<span class="st ' + it.status + '">' + ST[it.status] + n + '</span>'; }
  function li(it) {
    return '<li><div class="r-main"><b>' + ftag(it.firm) + ' ' + esc(it.name) + '</b>' + (it.salt ? '<span class="r-salt">' + esc(it.salt) + '</span>' : '') +
      '<span class="r-co">' + esc(it.company || '') + (it.mrp != null ? ' &middot; MRP Rs. ' + Number(it.mrp).toFixed(2) : '') + (it.scheme ? ' &middot; Scheme: ' + esc(it.scheme) : '') + '</span></div>' + badge(it) + '</li>';
  }
  function render(more) {
    var R = $('results');
    if (!more) { shown = 0; R.innerHTML = ''; }
    var next = res.slice(shown, shown + 30); shown += next.length;
    R.insertAdjacentHTML('beforeend', next.map(li).join(''));
    $('more').hidden = shown >= res.length;
  }
  function run() {
    var v = q.value.trim(); $('qClear').hidden = !v;
    if (!v) { $('results').innerHTML = ''; $('srow').hidden = true; $('more').hidden = true; $('firmBar').hidden = true; return; }
    load().then(function (d) {
      if (q.value.trim() !== v) return;
      res = StockSearch.find(idx, v).filter(function (it) { return !firmSel || it.firm === firmSel; });
      $('srow').hidden = false; $('firmBar').hidden = !$('firmBar').children.length;
      $('smeta').textContent = (d.items.length ? res.length + ' result' + (res.length === 1 ? '' : 's') : 'Stock list has not been uploaded yet') + (d.asOf ? ' \u00b7 Stock as on ' + d.asOf : '');
      render(false);
      if (!res.length && d.items.length) $('results').innerHTML = '<li class="none">No match for "' + esc(v) + '". Try a different spelling or the company name.</li>';
    }).catch(function (e) { $('srow').hidden = false; $('smeta').textContent = e.message; });
  }
  q.addEventListener('focus', function () { load().catch(function () {}); }, { once: true });
  q.addEventListener('input', function () { clearTimeout(t); t = setTimeout(run, 120); });
  $('firmBar').addEventListener('click', function (e) {
    var b = e.target.closest('[data-f]'); if (!b) return; firmSel = b.dataset.f;
    [].forEach.call(this.children, function (c) { c.setAttribute('aria-pressed', c === b); }); run();
  });
  $('qClear').addEventListener('click', function () { q.value = ''; run(); q.focus(); });
  $('more').addEventListener('click', function () { render(true); });
  $('pdfBtn').addEventListener('click', function () {
    var b = this; b.disabled = true;
    load().then(function (d) {
      var list = q.value.trim() ? res : d.items;
      return StockPDF.download(list, { title: (d.siteName || 'Stock') + ' - Stock list', subtitle: (d.asOf ? 'Stock as on ' + d.asOf + '  |  ' : '') + list.length + ' products', showQty: list.length && list[0].stock != null });
    }).catch(function (e) { var m = $('smeta'); $('srow').hidden = false; m.textContent = e.message; }).then(function () { b.disabled = false; });
  });
})();
