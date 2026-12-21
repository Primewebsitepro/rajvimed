/* Rajvi Med staff panel: Dashboard, Submissions, Upload Stock, Stock List, Settings. */
(function () {
  'use strict';
  var CFG = window.ADMIN || {};
  var $ = function (id) { return document.getElementById(id); };
  var CACHE = {};          // submission id -> item (for the detail sheet)
  var LOW = 10;

  /* ---------- helpers ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function hue(s) { var h = 0; s = String(s || '').toLowerCase(); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; }
  function chip(a) { if (!a) return ''; var h = hue(a); return '<span class="chip" style="background:hsl(' + h + ',75%,92%);color:hsl(' + h + ',60%,26%);border-color:hsl(' + h + ',55%,72%)">' + esc(a) + '</span>'; }
  function stClass(n) { return n <= 0 ? 'out' : n <= LOW ? 'low' : 'in'; }
  function stBadge(n) { var c = stClass(n); return '<span class="st ' + c + '">' + (c === 'out' ? 'Out of stock' : (c === 'low' ? 'Low: ' : 'Stock: ') + n) + '</span>'; }
  var STATUS = { new: 'Unseen', seen: 'Seen', ordered: 'Ordered', done: 'Ordered' };
  function thumb(p, cls) {
    var ph = '<span class="th ph ' + (cls || '') + '" style="background:hsl(' + hue(p.agency) + ',42%,45%)">' + esc((p.product_name || '?').charAt(0).toUpperCase()) + '</span>';
    return p.image ? '<img class="th ' + (cls || '') + '" loading="lazy" src="' + esc(p.image) + '" alt="" data-ph="' + esc((p.product_name || '?').charAt(0).toUpperCase()) + '">' : ph;
  }
  // if the browser cannot show an image (e.g. HEIC), show the first letter instead
  document.addEventListener('error', function (e) {
    var t = e.target; if (t.tagName !== 'IMG' || !t.hasAttribute('data-ph')) return;
    var s = document.createElement('span'); s.className = t.className + ' ph'; s.style.background = '#5f7a83'; s.textContent = t.getAttribute('data-ph'); t.replaceWith(s);
  }, true);
  function hl(s, toks) {
    s = String(s == null ? '' : s); if (!toks.length || !s) return esc(s);
    var low = s.toLowerCase(), mk = [];
    toks.forEach(function (t) { var i = 0; while ((i = low.indexOf(t, i)) > -1) { for (var k = i; k < i + t.length; k++) mk[k] = 1; i += t.length; } });
    var o = '', on = false;
    for (var i = 0; i < s.length; i++) { if (mk[i] && !on) { o += '<mark>'; on = true; } if (!mk[i] && on) { o += '</mark>'; on = false; } o += esc(s[i]); }
    return o + (on ? '</mark>' : '');
  }
  function toast(m, bad) { var t = $('toast'); t.textContent = m; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 2600); }
  function api(a, body, qs) {
    var o = { credentials: 'same-origin', headers: {} };
    if (body !== undefined) { o.method = 'POST'; o.headers['Content-Type'] = 'application/json'; o.headers['X-CSRF'] = CFG.csrf; o.body = JSON.stringify(body); }
    return fetch('staff.php?a=' + a + (qs ? '&' + qs : ''), o).then(function (r) {
      if (r.status === 401) { location.reload(); throw new Error('Please log in again'); }
      return r.json().catch(function () { return { error: 'Server error' }; }).then(function (d) { if (!r.ok || d.error) throw new Error(d.error || 'Error'); return d; });
    });
  }
  function fail(e) { toast(e.message || 'Error', true); }
  function remember(list) { (list || []).forEach(function (p) { CACHE[p.id] = p; }); return list || []; }

  /* ---------- header: clock, menu, logout ---------- */
  function tick() {
    var n = new Date();
    $('clkT').textContent = n.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    $('clkD').textContent = n.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  }
  tick(); setInterval(tick, 1000);
  $('logoutBtn').addEventListener('click', function () { $('lo').submit(); });

  /* ---------- tabs (#dash #subs #upload #stock #settings) ---------- */
  var TABS = ['dash', 'subs', 'upload', 'stock', 'settings'], loaded = {};
  function show() {
    var t = location.hash.slice(1); if (TABS.indexOf(t) < 0) t = 'dash';
    TABS.forEach(function (x) { $('t-' + x).hidden = x !== t; });
    document.querySelectorAll('#tabs button').forEach(function (b) { b.setAttribute('aria-selected', b.dataset.tab === t); });
    var b = document.querySelector('#tabs [data-tab="' + t + '"]'); if (b && b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'center' });
    if (t === 'dash') { loadDash(); if (DQ && DQ.q) dashSearch(); }
    if (t === 'subs' && !loaded.subs) { loaded.subs = 1; $('sq').value = S.q; loadSubs(false); }
    if (t === 'upload') { loadFirms().then(paintFirmPick); loadHist(); }
    if (t === 'stock') loadStock();
    if (t === 'settings' && !loaded.settings) { loaded.settings = 1; loadSettings(); }
    window.scrollTo(0, 0);
  }
  $('tabs').addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (!b) return; if (location.hash === '#' + b.dataset.tab) show(); else location.hash = b.dataset.tab; });
  window.addEventListener('hashchange', show);

  /* ---------- small cards ---------- */
  function dr(n) { n = String(n || '').trim(); return n && !/^dr\b\.?/i.test(n) ? 'Dr. ' + n : n; }
  function miniCard(p) {
    return '<button class="nw" data-open="' + p.id + '">' + thumb(p) + '<b>' + esc(p.product_name) + '</b>' + chip(p.agency) +
      '<small>' + (p.doctor_name ? esc(dr(p.doctor_name)) + '<br>' : '') + esc(p.date) + '</small></button>';
  }
  function notifRow(p) {
    return '<li><button data-open="' + p.id + '">' + thumb(p) + '<span><b>' + esc(p.product_name) + '</b><small>' + esc(p.mr_name) + ' &middot; ' + esc(p.agency) + ' &middot; ' + esc(p.date) + '</small></span><i class="dot"></i></button></li>';
  }

  /* ---------- DASHBOARD ---------- */
  var lastUnseen = null;
  function setBadge(n) { var c = $('tabCnt'); c.hidden = !n; c.textContent = n; }
  function loadDash() {
    return api('dash').then(function (d) {
      LOW = d.low_limit; remember(d.latest); remember(d.notify.list);
      setBadge(d.notify.count); lastUnseen = d.notify.count;
      $('nCnt').textContent = d.notify.count;
      $('nBody').innerHTML = d.notify.count
        ? '<ul class="nl">' + d.notify.list.map(notifRow).join('') + '</ul><div class="nl-foot">' + (d.notify.count > 5 ? '<a href="#subs" data-status="new">View all ' + d.notify.count + ' &rarr;</a>' : '<span></span>') + '<button class="btn-s light" id="seenAll">Mark all as seen</button></div>'
        : '<p class="small center">No new submissions. New ones will appear here.</p>';
      $('stats').innerHTML = '<div class="stat a"><b>' + d.notify.count + '</b><span>Unseen</span></div>';
      $('dLatest').innerHTML = d.latest.length ? d.latest.map(miniCard).join('') : '<p class="small">No submissions yet.</p>';
    }).catch(fail);
  }
  function loadHist() {
    return api('dash').then(function (d) {
      $('hist').innerHTML = d.history.length ? '<div class="tbl"><table><thead><tr><th>Date</th><th>Details</th><th class="num">Items</th></tr></thead><tbody>' +
        d.history.map(function (h) { return '<tr><td class="nowrap">' + esc(h.date) + '</td><td>' + esc(h.message) + '</td><td class="num">' + h.count + '</td></tr>'; }).join('') + '</tbody></table></div>'
        : '<p class="small">No uploads yet.</p>';
      $('undoBtn').hidden = !d.history.some(function (h) { return h.can_undo; });
    }).catch(fail);
  }
  $('t-dash').addEventListener('click', function (e) {
    if (e.target.id === 'seenAll') return api('seen_all', {}).then(function () { toast('All marked as seen'); loadDash(); loaded.subs = 0; }).catch(fail);
    var a = e.target.closest('[data-pf]'); if (a) PF.next = a.dataset.pf;
    var s = e.target.closest('[data-status]'); if (s) { S.status = s.dataset.status; loaded.subs = 0; }
  });
  $('undoBtn').addEventListener('click', function () {
    var b = this;
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Really undo?'; setTimeout(function () { delete b.dataset.sure; b.textContent = 'Undo last upload'; }, 4000); return; }
    delete b.dataset.sure; b.textContent = 'Undo last upload';
    api('stock_undo', {}).then(function (d) { toast('Previous stock restored (' + d.count + ' items)'); STK.data = null; loadHist(); }).catch(fail);
  });

  // check for new submissions every 30 seconds
  setInterval(function () {
    if (document.hidden) return;
    api('dash').then(function (d) {
      if (lastUnseen !== null && d.notify.count > lastUnseen) {
        toast((d.notify.count - lastUnseen) + ' new submission' + ((d.notify.count - lastUnseen) > 1 ? 's' : '') + ' received');
        if (!$('t-dash').hidden) loadDash();
        if (!$('t-subs').hidden && !S.q && S.status === 'all') loadSubs(false);
        else loaded.subs = 0;
      }
      lastUnseen = d.notify.count; setBadge(d.notify.count);
    }).catch(function () {});
  }, 30000);

  /* ---------- DASHBOARD SEARCH (big bar on top; results replace the dashboard blocks) ---------- */
  var DQ = { q: '', t: null };
  function dashSearch() {
    var q = DQ.q = $('dq').value.trim(), on = !!q;
    $('dqClear').hidden = !on; $('dRes').hidden = !on; $('dBlocks').hidden = on;
    if (!on) return;
    api('subs', undefined, 'q=' + encodeURIComponent(q) + '&status=all&offset=0').then(function (d) {
      if (q !== DQ.q) return;
      LOW = d.low_limit; remember(d.items);
      var tk = q.toLowerCase().split(/\s+/).filter(Boolean);
      $('dMeta').textContent = 'Submissions: ' + d.total + ' for "' + q + '"' + (d.total > d.items.length ? ' (showing ' + d.items.length + ')' : '');
      $('dList').innerHTML = d.items.length ? d.items.map(function (p) { return subCard(p, tk, 'grid'); }).join('') : '<p class="small">No matching submissions.</p>';
      $('dStock').innerHTML = '<h3 class="dh">Stock</h3><p class="small">Searching stock...</p>';
      return ensureStock().then(function () {
        if (q !== DQ.q) return;
        var res = StockSearch.find(STK.idx, q), shown = res.slice(0, 50);
        $('dStock').innerHTML = '<h3 class="dh">Stock <span>' + (STK.data.items.length ? res.length.toLocaleString() + ' match' + (res.length === 1 ? '' : 'es') : '') + '</span></h3>' +
          (shown.length ? '<div class="tbl"><table><thead><tr><th>Product</th><th>Salt</th><th>Company</th><th class="num">MRP</th><th class="num">Stock</th></tr></thead><tbody>' +
            shown.map(function (it) {
              return '<tr><td>' + ftag(it.firm) + ' <b>' + esc(it.name) + '</b>' + (it.scheme ? '<small class="loc">Scheme: ' + esc(it.scheme) + '</small>' : '') + '</td><td>' + esc(it.salt) + '</td><td>' + esc(it.company) + '</td><td class="num">' + (it.mrp != null ? it.mrp.toFixed(2) : '') + '</td><td class="num"><span class="st ' + it.status + '">' + it.stock + '</span></td></tr>';
            }).join('') + '</tbody></table></div>' +
            (res.length > shown.length ? '<p class="small">Showing the first ' + shown.length + '. <a href="#stock" id="dMoreStock">Open in Stock List</a></p>' : '')
            : '<p class="small">' + (STK.data.items.length ? 'No matching stock.' : 'No stock uploaded yet. Use the "Upload Stock" tab.') + '</p>');
      });
    }).catch(fail);
  }
  $('dq').addEventListener('input', function () { clearTimeout(DQ.t); DQ.t = setTimeout(dashSearch, 250); $('dqClear').hidden = !this.value.trim(); });
  $('dqClear').addEventListener('click', function () { $('dq').value = ''; dashSearch(); $('dq').focus(); });
  $('dRes').addEventListener('click', function (e) { if (e.target.id === 'dMoreStock') { $('pq').value = DQ.q; STK.data && paintStock(); } });
  $('dAll').addEventListener('click', function () { $('sq').value = DQ.q; S.q = DQ.q; S.status = 'all'; loaded.subs = 0; });

  /* ---------- SUBMISSIONS ---------- */
  var S = { q: '', status: 'all', view: 'list', items: [], total: 0, selMode: false, sel: {} };
  try { S.view = localStorage.getItem('rv_view') || 'list'; } catch (e) {}
  var FIELD_LABEL = { scheme: 'Scheme', doctor_name: 'Doctor', mr_name: 'MR', mr_number: 'MR No.', image_name: 'Image' };
  function toks() { return S.q.toLowerCase().split(/\s+/).filter(Boolean); }
  function subCard(p, tk, view) {
    view = view || S.view;
    var lines = '';
    if (view === 'list') {
      lines = '<span class="ln">' + hl(p.company, tk) + '</span>' +
        (p.doctor_name ? '<span class="ln">Doctor: ' + hl(p.doctor_name, tk) + '</span>' : '') +
        '<span class="ln">MR: ' + hl(p.mr_name, tk) + ' &middot; ' + hl(p.mr_number, tk) + '</span>' +
        (p.scheme ? '<span class="ln">Scheme: ' + hl(p.scheme, tk) + '</span>' : '') +
        (p.image_name ? '<span class="ln img">Image: ' + hl(p.image_name, tk) + '</span>' : '');
    } else if (tk.length) {
      // grid: show the hidden field that matched
      for (var f in FIELD_LABEL) { var v = String(p[f] || '').toLowerCase(); if (v && tk.some(function (t) { return v.indexOf(t) > -1; })) { lines = '<span class="ln">' + FIELD_LABEL[f] + ': ' + hl(p[f], tk) + '</span>'; break; } }
    }
    return '<button class="pc ' + (p.is_new ? 'isnew ' : '') + 's-' + p.status + (S.sel[p.id] ? ' picked' : '') + '" data-open="' + p.id + '">' + (S.selMode ? '<i class="ck" aria-hidden="true">' + (S.sel[p.id] ? '&#10003;' : '') + '</i>' : '') + thumb(p) +
      '<span class="info"><span class="nm">' + hl(p.product_name, tk) + '</span>' +
      '<span class="tags">' + '<span class="sdot ' + p.status + '">' + STATUS[p.status] + '</span></span>' +
      '<span>' + chip(p.agency) + '</span><span>' + stBadge(p.stock) + '</span>' + lines +
      '<span class="ln dt">' + esc(p.date) + '</span></span></button>';
  }
  function paintSubs() {
    var tk = toks();
    document.querySelectorAll('#sChips button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.s === S.status); });
    document.querySelectorAll('.vt button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.v === S.view); });
    $('sMeta').textContent = S.total + ' submission' + (S.total === 1 ? '' : 's') + (S.q ? ' for "' + S.q + '"' : '') + (S.status !== 'all' ? ' (' + STATUS[S.status] + ')' : '');
    var L = $('sList'); L.className = 'plist ' + S.view;
    L.innerHTML = S.items.length ? S.items.map(function (p) { return subCard(p, tk); }).join('')
      : '<p class="empty">' + (S.q ? 'No matches. Try another name or spelling.' : 'No submissions yet.') + '</p>';
    $('sMore').hidden = S.items.length >= S.total;
    $('sqClear').hidden = !S.q;
    $('selBtn').textContent = S.selMode ? 'Done' : 'Select';
    $('selBar').hidden = !S.selMode;
    var n = Object.keys(S.sel).length;
    $('selCnt').textContent = n + ' selected'; $('selDel').disabled = !n;
    if (!$('selDel').dataset.sure) $('selDel').textContent = 'Delete selected';
  }
  function loadSubs(more) {
    var qs = 'q=' + encodeURIComponent(S.q) + '&status=' + S.status + '&offset=' + (more ? S.items.length : 0), q0 = S.q;
    return api('subs', undefined, qs).then(function (d) {
      if (q0 !== S.q) return;
      LOW = d.low_limit; remember(d.items);
      S.items = more ? S.items.concat(d.items) : d.items; S.total = d.total;
      paintSubs();
    }).catch(fail);
  }
  var sqT;
  $('sq').addEventListener('input', function () { clearTimeout(sqT); S.q = this.value.trim(); $('sqClear').hidden = !S.q; sqT = setTimeout(function () { loadSubs(false); }, 250); });
  $('sqClear').addEventListener('click', function () { $('sq').value = ''; S.q = ''; loadSubs(false); $('sq').focus(); });
  $('sChips').addEventListener('click', function (e) { var b = e.target.closest('[data-s]'); if (!b) return; S.status = b.dataset.s; loadSubs(false); });
  document.querySelector('.vt').addEventListener('click', function (e) { var b = e.target.closest('[data-v]'); if (!b) return; S.view = b.dataset.v; try { localStorage.setItem('rv_view', S.view); } catch (x) {} paintSubs(); });
  $('sMore').addEventListener('click', function () { loadSubs(true); });

  /* ---------- select & delete several submissions ---------- */
  function selReset() { S.selMode = false; S.sel = {}; var d = $('selDel'); delete d.dataset.sure; }
  $('selBtn').addEventListener('click', function () { if (S.selMode) selReset(); else S.selMode = true; paintSubs(); });
  $('selCancel').addEventListener('click', function () { selReset(); paintSubs(); });
  $('selAll').addEventListener('click', function () { S.items.forEach(function (p) { S.sel[p.id] = 1; }); paintSubs(); });
  $('selDel').addEventListener('click', function () {
    var ids = Object.keys(S.sel).map(Number), b = this;
    if (!ids.length) return;
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Really delete ' + ids.length + '?'; setTimeout(function () { if (b.dataset.sure) { delete b.dataset.sure; b.textContent = 'Delete selected'; } }, 4000); return; }
    delete b.dataset.sure;
    api('sub_delete', { ids: ids }).then(function (d) {
      ids.forEach(function (i) { delete CACHE[i]; });
      toast(d.deleted + ' submission' + (d.deleted === 1 ? '' : 's') + ' deleted');
      selReset(); loadSubs(false);
      api('dash').then(function (x) { lastUnseen = x.notify.count; setBadge(x.notify.count); }).catch(function () {});
    }).catch(fail);
  });

  /* ---------- detail sheet ---------- */
  var openId = null, delSure = false;
  function row(k, v) { return v ? '<dt>' + k + '</dt><dd>' + v + '</dd>' : ''; }
  function paintSheet() {
    var p = CACHE[openId]; if (!p) return closeSheet();
    var keep = $('qty') ? $('qty').value : null;
    $('panel').innerHTML =
      '<button class="close" data-close aria-label="Close">&times;</button>' +
      (p.image ? '<a href="' + esc(p.image) + '" target="_blank" rel="noopener" class="hero-a"><img class="hero-img" src="' + esc(p.image) + '" alt="' + esc(p.product_name) + '" data-ph="' + esc(p.product_name.charAt(0).toUpperCase()) + '"></a>'
               : '<div class="ph big" style="background:hsl(' + hue(p.agency) + ',42%,45%)">' + esc(p.product_name.charAt(0).toUpperCase()) + '</div>') +
      '<div class="in"><h2>' + esc(p.product_name) + '</h2>' +
      '<div class="tags">' + chip(p.agency) + ' ' + stBadge(p.stock) + '</div>' +
      '<div class="seg two" role="group" aria-label="Status">' + ['seen', 'ordered'].map(function (s) { return '<button data-status-set="' + s + '" aria-pressed="' + (p.status === s) + '">' + STATUS[s] + '</button>'; }).join('') + '</div>' +
      '<dl>' + row('Company', esc(p.company)) + row('Agency', esc(p.agency)) + row('Scheme', esc(p.scheme)) +
      row('Doctor Name', esc(p.doctor_name)) + row('MR Name', esc(p.mr_name)) + row('MR Number', '<a href="tel:' + esc(p.mr_number) + '">' + esc(p.mr_number) + '</a>') +
      row('Image name', p.image ? esc(p.image_name || '-') + ' &middot; <a href="' + esc(p.image) + '&dl=1">Download</a>' : '-') + row('Submitted', esc(p.date)) + '</dl>' +
      '<div class="se"><b>Stock quantity</b><div class="stp"><button data-step="-1" aria-label="Decrease">&minus;</button><input id="qty" type="number" min="0" inputmode="numeric" value="' + esc(keep != null ? keep : p.stock) + '" aria-label="Stock quantity"><button data-step="1" aria-label="Increase">+</button></div>' +
      '<button class="btn-main green sm" data-save>Stock save</button></div>' +
      '<div class="acts">' + (delSure ? '<button class="b-del" data-del-yes>Yes, delete</button><button class="b-cancel" data-del-no>Cancel</button>' : '<button class="b-del" data-del>Delete submission</button>') + '</div></div>';
  }
  function openSheet(id) {
    if (!CACHE[id]) return;
    openId = id; delSure = false; paintSheet(); $('sheet').hidden = false; document.body.classList.add('lock');
    var c = $('panel').querySelector('.close'); if (c) c.focus();
    if (CACHE[id].status === 'new') setStatus(id, 'seen', true); // opening it counts as seen
  }
  function closeSheet() { openId = null; $('sheet').hidden = true; document.body.classList.remove('lock'); }
  function refreshViews() { if (!$('t-subs').hidden) loadSubs(false); else loaded.subs = 0; if (!$('t-dash').hidden) loadDash(); }
  function setStatus(id, s, quiet) {
    return api('sub_update', { id: id, status: s }).then(function () {
      CACHE[id].status = s; if (openId === id) paintSheet();
      if (!quiet) toast('Status: ' + STATUS[s]);
      S.items.forEach(function (p) { if (p.id === id) p.status = s; }); if (!$('t-subs').hidden) paintSubs();
      api('dash').then(function (d) { lastUnseen = d.notify.count; setBadge(d.notify.count); if (!$('t-dash').hidden) loadDash(); }).catch(function () {});
    }).catch(fail);
  }
  document.addEventListener('click', function (e) {
    var o = e.target.closest('[data-open]'); if (!o) return;
    e.preventDefault();
    if (S.selMode && o.closest('#sList')) { var i = +o.dataset.open; if (S.sel[i]) delete S.sel[i]; else S.sel[i] = 1; delete $('selDel').dataset.sure; return paintSubs(); }
    openSheet(+o.dataset.open);
  });
  $('sheet').addEventListener('click', function (e) {
    var el;
    if (e.target.closest('[data-close]')) return closeSheet();
    if ((el = e.target.closest('[data-status-set]'))) return setStatus(openId, el.dataset.statusSet);
    if ((el = e.target.closest('[data-step]'))) { var i = $('qty'); i.value = Math.max(0, (parseInt(i.value, 10) || 0) + (+el.dataset.step)); return; }
    if (e.target.closest('[data-save]')) {
      var q = parseInt($('qty').value, 10); if (isNaN(q) || q < 0) return toast('Enter a stock quantity of 0 or more.', true);
      var id = openId;
      return api('sub_update', { id: id, stock: q }).then(function () { CACHE[id].stock = q; $('qty').value = q; paintSheet(); toast('Stock saved'); refreshViews(); }).catch(fail);
    }
    if (e.target.closest('[data-del]')) { delSure = true; return paintSheet(); }
    if (e.target.closest('[data-del-no]')) { delSure = false; return paintSheet(); }
    if (e.target.closest('[data-del-yes]')) {
      var did = openId; closeSheet();
      return api('sub_delete', { id: did }).then(function () { delete CACHE[did]; toast('Submission deleted'); refreshViews(); if ($('t-dash').hidden) api('dash').then(function (d) { lastUnseen = d.notify.count; setBadge(d.notify.count); }); }).catch(fail);
    }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('sheet').hidden) closeSheet(); });

  /* ---------- FIRMS (stock sources) ---------- */
  var FIRMS = [], FIRM_BY = {};
  function setFirms(f) { FIRMS = f || []; FIRM_BY = {}; FIRMS.forEach(function (x) { FIRM_BY[x.code] = x; }); }
  function loadFirms() { return FIRMS.length ? Promise.resolve(FIRMS) : api('settings').then(function (d) { setFirms(d.firms); return FIRMS; }); }
  function ink(hex) { var n = parseInt(String(hex).slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255; return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#1a1a1a' : '#fff'; }
  function ftag(code) {
    var f = FIRM_BY[code]; if (!code || FIRMS.length < 2) return '';
    var c = f ? f.color : '#5f7a83';
    return '<span class="ftag" style="background:' + esc(c) + ';color:' + ink(c) + '" title="' + esc(f ? f.name : code) + '">' + esc(code) + '</span>';
  }

  /* ---------- UPLOAD STOCK (Excel / CSV) ---------- */
  var XLSX_URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', xlsxP = null, pickedFirm = '';
  function loadXLSX() {
    if (window.XLSX) return Promise.resolve();
    if (!xlsxP) xlsxP = new Promise(function (ok, bad) { var s = document.createElement('script'); s.src = XLSX_URL; s.onload = ok; s.onerror = function () { xlsxP = null; bad(new Error('Could not load the Excel reader. Please check your internet connection.')); }; document.head.appendChild(s); });
    return xlsxP;
  }
  function paintFirmPick() {
    if (!pickedFirm && FIRMS.length) pickedFirm = FIRMS[0].code;
    if (!FIRM_BY[pickedFirm] && FIRMS.length) pickedFirm = FIRMS[0].code;
    $('firmPick').parentNode.hidden = FIRMS.length < 2; // one firm only: nothing to choose
    $('firmPick').innerHTML = FIRMS.map(function (f) {
      return '<button type="button" role="radio" class="fp" data-firm="' + esc(f.code) + '" aria-checked="' + (pickedFirm === f.code) + '"><i style="background:' + esc(f.color) + '"></i>' + esc(f.name) + ' <small>' + esc(f.code) + '</small></button>';
    }).join('');
  }
  $('firmPick').addEventListener('click', function (e) { var b = e.target.closest('[data-firm]'); if (!b) return; pickedFirm = b.dataset.firm; paintFirmPick(); if (PARSED) showParsed(PARSED.file, PARSED); });

  var ALIAS = {
    name: ['itemname', 'item', 'product', 'productname', 'name', 'itemdescription', 'description', 'medicine', 'medicinename', 'particulars', 'productdescription'],
    salt: ['generic', 'genericname', 'salt', 'saltname', 'groupsalt', 'composition', 'content', 'drug', 'molecule', 'group'],
    company: ['company', 'companyname', 'mfg', 'mfr', 'manufacturer', 'mfgname', 'make', 'brand', 'mfgby'],
    mrp: ['mrp', 'lastmrp', 'mrprate', 'mrprs', 'rate', 'price', 'salerate'],
    stock: ['stock', 'qty', 'quantity', 'closingstock', 'closing', 'balance', 'clstock', 'closingqty', 'stockqty', 'currentstock', 'balqty', 'balanceqty'],
    scheme: ['scheme', 'offer', 'schemeoffer'],
    location: ['location', 'rack', 'shelf', 'loc', 'rackno'],
    firm: ['firm', 'firmcode', 'firmname']
  };
  function key(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, ''); }
  function mapHeader(row) {
    var m = {}, used = {};
    Object.keys(ALIAS).forEach(function (f) {               // exact header names first
      for (var i = 0; i < row.length; i++) if (!used[i] && ALIAS[f].indexOf(key(row[i])) > -1) { m[f] = i; used[i] = 1; break; }
    });
    Object.keys(ALIAS).forEach(function (f) {               // then partial names such as "Closing Stock Qty"
      if (m[f] != null || f === 'firm') return;
      for (var i = 0; i < row.length; i++) { var k = key(row[i]); if (!used[i] && k && ALIAS[f].some(function (a) { return a.length > 2 && k.indexOf(a) > -1; })) { m[f] = i; used[i] = 1; break; } }
    });
    return m;
  }
  function num(v) { if (typeof v === 'number') return v; var s = String(v == null ? '' : v).replace(/[^0-9.\-]/g, ''); return s === '' || s === '-' ? NaN : parseFloat(s); }
  function firmCode(v) {          // accepts a code (MM) or a firm name (Rajvimed Medical)
    v = String(v == null ? '' : v).trim(); if (!v) return '';
    var u = v.toUpperCase();
    for (var i = 0; i < FIRMS.length; i++) if (FIRMS[i].code === u || FIRMS[i].name.toUpperCase() === u) return FIRMS[i].code;
    return u;
  }
  var PARSED = null;
  function parseRows(rows) {
    var hi = -1, map = null;
    for (var r = 0; r < Math.min(rows.length, 25); r++) { var m = mapHeader(rows[r] || []); if (m.name != null && (m.stock != null || m.mrp != null || m.salt != null)) { hi = r; map = m; break; } }
    if (hi < 0) throw new Error('Header row not found. The file needs "Item Name" and "Stock / Qty" columns.');
    if (map.stock == null) throw new Error('No "Stock" or "Qty" column found.');
    var txt = function (c, k) { return map[k] != null ? String(c[map[k]] == null ? '' : c[map[k]]).trim() : ''; };
    var byKey = {}, items = [], skipped = 0, merged = 0, noSalt = 0, neg = 0, firms = {};
    for (var i = hi + 1; i < rows.length; i++) {
      var c = rows[i] || [], name = String(c[map.name] == null ? '' : c[map.name]).trim().replace(/\s+/g, ' ');
      if (!name || /^(grand\s*)?total\b/i.test(name)) { if (c.some(function (x) { return String(x).trim(); })) skipped++; continue; }
      var st = num(c[map.stock]); st = isNaN(st) ? 0 : Math.round(st * 100) / 100; if (st < 0) { neg++; st = 0; }
      var mrp = map.mrp != null ? num(c[map.mrp]) : NaN, fr = firmCode(txt(c, 'firm'));
      var it = { name: name, salt: txt(c, 'salt'), company: txt(c, 'company'), mrp: isNaN(mrp) ? null : Math.round(mrp * 100) / 100, stock: st, location: txt(c, 'location'), scheme: txt(c, 'scheme'), firm: fr };
      var k = (it.name + '|' + it.company + '|' + it.firm).toUpperCase();
      if (byKey[k]) { byKey[k].stock += it.stock; if (it.mrp != null) byKey[k].mrp = it.mrp; if (!byKey[k].salt) byKey[k].salt = it.salt; merged++; continue; }
      byKey[k] = it; items.push(it); firms[fr] = (firms[fr] || 0) + 1;
    }
    items.forEach(function (it) { if (!it.salt) noSalt++; });
    var cols = Object.keys(map).map(function (f) { return f + ' = "' + rows[hi][map[f]] + '"'; });
    return { items: items, cols: cols, skipped: skipped, merged: merged, noSalt: noSalt, neg: neg, hasSalt: map.salt != null, hasFirm: map.firm != null, firms: firms };
  }
  function today() { return new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); }
  function showParsed(file, P) {
    P.file = file;
    var w = [], target = '', bad = [];
    if (P.hasFirm) {
      Object.keys(P.firms).forEach(function (c) { if (!c) bad.push('rows with an empty Firm'); else if (!FIRM_BY[c]) bad.push('unknown firm "' + c + '"'); });
      target = 'This file contains several firms: ' + Object.keys(P.firms).filter(Boolean).map(function (c) { return ftag(c) + ' ' + P.firms[c]; }).join(' &nbsp; ') + '. Only these firms will be replaced.';
    } else {
      var f = FIRM_BY[pickedFirm];
      target = 'All products will be saved under ' + (f ? ftag(f.code) + ' <b>' + esc(f.name) + '</b>' : '<b>(choose a firm above)</b>') + '. Only this firm\'s stock is replaced.';
      if (!f) bad.push('no firm selected');
    }
    if (P.merged) w.push(P.merged + ' duplicate rows were merged (stock added together)');
    if (P.skipped) w.push(P.skipped + ' rows were skipped (empty name or total row)');
    if (P.neg) w.push(P.neg + ' products had negative stock, treated as 0');
    if (P.noSalt) w.push(P.noSalt + ' products have no salt / generic');
    if (!P.hasSalt) w.push('No Salt / Generic column found');
    P.blocked = bad.length ? bad.join(', ') : '';
    $('upRes').innerHTML = '<div class="up-sum"><b>' + esc(file) + '</b><span>' + P.items.length + ' products found</span></div>' +
      '<p class="small">' + target + '</p><p class="small">Columns: ' + esc(P.cols.join(', ')) + '</p>' +
      (w.length ? '<ul class="warn">' + w.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
      (P.blocked ? '<p class="msg err">Cannot publish: ' + esc(P.blocked) + '. Add the firm in Settings or fix the file.</p>' : '') +
      '<div class="tbl"><table><thead><tr><th>Product</th><th>Salt</th><th>Company</th><th class="num">MRP</th><th class="num">Stock</th></tr></thead><tbody>' +
      P.items.slice(0, 8).map(function (it) { return '<tr><td>' + ftag(it.firm || (P.hasFirm ? '' : pickedFirm)) + ' ' + esc(it.name) + '</td><td>' + esc(it.salt) + '</td><td>' + esc(it.company) + '</td><td class="num">' + (it.mrp != null ? it.mrp.toFixed(2) : '') + '</td><td class="num"><span class="st ' + stClass(it.stock) + '">' + it.stock + '</span></td></tr>'; }).join('') +
      '</tbody></table></div>' + (P.items.length > 8 ? '<p class="small">... and ' + (P.items.length - 8).toLocaleString() + ' more products</p>' : '') +
      '<div class="field"><label for="upMsg">Note (shown in history)</label><input id="upMsg" maxlength="300" value="Stock as on ' + esc(today()) + '"></div>' +
      '<div class="acts"><button class="btn-main green sm" id="pubBtn"' + (P.blocked ? ' disabled' : '') + '>Publish ' + P.items.length.toLocaleString() + ' products</button><button class="b-cancel" id="pubCancel">Cancel</button></div>';
  }
  function readFile(f) {
    if (!f) return;
    if (!/\.(xlsx|xls|csv)$/i.test(f.name)) return toast('Please choose an .xlsx, .xls or .csv file.', true);
    $('upRes').innerHTML = '<p class="small">Reading file...</p>';
    Promise.all([loadXLSX(), loadFirms()]).then(function () { return f.arrayBuffer(); }).then(function (buf) {
      var wb = XLSX.read(buf, { type: 'array' }), ws = wb.Sheets[wb.SheetNames[0]];
      PARSED = parseRows(XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' }));
      if (!PARSED.items.length) throw new Error('No products found in the file.');
      showParsed(f.name, PARSED);
    }).catch(function (e) { PARSED = null; $('upRes').innerHTML = '<p class="msg err">' + esc(e.message) + '</p>'; });
  }
  $('fFile').addEventListener('change', function () { readFile(this.files[0]); this.value = ''; });
  var drop = $('fDrop');
  ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) { if (e.dataTransfer.files.length) readFile(e.dataTransfer.files[0]); });
  $('upRes').addEventListener('click', function (e) {
    if (e.target.id === 'pubCancel') { PARSED = null; $('upRes').innerHTML = ''; return; }
    if (e.target.id !== 'pubBtn' || !PARSED || PARSED.blocked) return;
    var b = e.target; b.disabled = true; b.textContent = 'Publishing... (large files can take a minute)';
    api('stock_publish', { items: PARSED.items, firm: PARSED.hasFirm ? '' : pickedFirm, message: $('upMsg').value }).then(function (d) {
      PARSED = null; STK.data = null;
      $('upRes').innerHTML = '<p class="msg ok">Stock updated: ' + d.count.toLocaleString() + ' products (' + Object.keys(d.firms).map(function (c) { return esc(c) + ' ' + d.firms[c].toLocaleString(); }).join(', ') + '). <a href="#stock">View Stock List</a> &middot; <a href="#dash">Dashboard</a></p>';
      toast('Stock published');
    }).catch(function (x) { b.disabled = false; b.textContent = 'Publish'; fail(x); });
  });

  /* ---------- STOCK LIST ---------- */
  var STK = { data: null, idx: null, list: [], shown: 0 }, PF = { next: null };
  function ensureStock() {
    if (STK.data) return Promise.resolve();
    return api('stock').then(function (d) {
      LOW = d.low_limit; setFirms(d.firms); STK.data = d; STK.idx = StockSearch.index(d.items);
      var sel = $('pfirm'), cur = sel.value;
      sel.innerHTML = '<option value="">All firms</option>' + FIRMS.map(function (f) { return '<option value="' + esc(f.code) + '">' + esc(f.name) + '</option>'; }).join('');
      sel.value = cur; sel.hidden = FIRMS.length < 2;
    });
  }
  function loadStock() {
    if (PF.next !== null) { $('pf').value = PF.next; PF.next = null; }
    if (STK.data) return paintStock();
    $('pMeta').textContent = 'Loading...';
    ensureStock().then(function () { paintStock(); }).catch(fail);
  }
  function paintStock(more) {
    var d = STK.data; if (!d) return;
    if (!more) {
      var q = $('pq').value.trim(), f = $('pf').value, fm = $('pfirm').value;
      var base = q ? StockSearch.find(STK.idx, q) : d.items;
      STK.list = base.filter(function (it) { return (!fm || it.firm === fm) && (!f || (f === 'nosalt' ? !it.salt : it.status === f)); });
      STK.shown = 0; $('pBody').innerHTML = '';
    }
    var next = STK.list.slice(STK.shown, STK.shown + 100); STK.shown += next.length;
    $('pBody').insertAdjacentHTML('beforeend', next.map(function (it) {
      return '<tr><td>' + ftag(it.firm) + ' <b>' + esc(it.name) + '</b>' + (it.location ? '<small class="loc">' + esc(it.location) + '</small>' : '') + (it.scheme ? '<small class="loc">Scheme: ' + esc(it.scheme) + '</small>' : '') + '</td><td>' + (it.salt ? esc(it.salt) : '<span class="miss">missing</span>') + '</td><td>' + esc(it.company) +
        '</td><td class="num">' + (it.mrp != null ? it.mrp.toFixed(2) : '') + '</td><td class="num"><span class="st ' + it.status + '">' + it.stock + '</span></td></tr>';
    }).join(''));
    if (!STK.list.length) $('pBody').innerHTML = '<tr><td colspan="5" class="empty">' + (d.items.length ? 'No matches.' : 'No stock uploaded yet. Use the "Upload Stock" tab to add a file.') + '</td></tr>';
    $('pMeta').textContent = STK.list.length.toLocaleString() + ' of ' + d.items.length.toLocaleString() + ' products' + (d.asOf ? ' \u00b7 Last upload ' + d.asOf : '');
    $('pMore').hidden = STK.shown >= STK.list.length;
  }
  var pqT;
  $('pq').addEventListener('input', function () { clearTimeout(pqT); pqT = setTimeout(function () { paintStock(); }, 150); });
  $('pf').addEventListener('change', function () { paintStock(); });
  $('pfirm').addEventListener('change', function () { paintStock(); });
  $('pMore').addEventListener('click', function () { paintStock(true); });
  $('pdfAll').addEventListener('click', function () {
    if (!STK.data) return;
    if (STK.list.length > 4000 && !window.confirm('This PDF has ' + STK.list.length.toLocaleString() + ' products and may take a minute to create. Continue?')) return;
    var b = this; b.disabled = true;
    StockPDF.download(STK.list, { title: (STK.data.siteName || CFG.site) + ' - Stock (full qty)', subtitle: (STK.data.asOf ? 'Last upload ' + STK.data.asOf + '  |  ' : '') + STK.list.length + ' products', showQty: true, file: 'stock-full' })
      .catch(fail).then(function () { b.disabled = false; });
  });

  /* ---------- SETTINGS ---------- */
  var SET_FIELDS = ['siteName', 'tagline', 'phone', 'address', 'gst', 'lowStockLimit'], SET_CHECKS = ['publicRecent'];
  function firmRow(f) {
    return '<div class="firmrow"><input class="fr-code" maxlength="6" placeholder="Code" aria-label="Firm code" value="' + esc(f.code) + '"><input class="fr-name" maxlength="60" placeholder="Firm name" aria-label="Firm name" value="' + esc(f.name) + '">' +
      '<input class="fr-color" type="color" aria-label="Firm colour" value="' + esc(f.color || '#5f7a83') + '"><button type="button" class="fr-del" aria-label="Remove firm">&times;</button></div>';
  }
  function loadSettings() {
    $('shareLink').value = new URL('./', location.href).href;
    api('settings').then(function (d) {
      SET_FIELDS.forEach(function (k) { $(k).value = d.settings[k]; });
      SET_CHECKS.forEach(function (k) { $(k).checked = !!+d.settings[k]; });
      setFirms(d.firms); $('firmRows').innerHTML = FIRMS.map(firmRow).join('');
    }).catch(fail);
  }
  $('addFirm').addEventListener('click', function () { $('firmRows').insertAdjacentHTML('beforeend', firmRow({ code: '', name: '', color: '#5f7a83' })); });
  $('firmRows').addEventListener('click', function (e) { var d = e.target.closest('.fr-del'); if (d) d.closest('.firmrow').remove(); });
  $('copyLink').addEventListener('click', function () {
    var v = $('shareLink').value;
    (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(function () { toast('Link copied'); }, function () { $('shareLink').select(); toast('Link selected. Press Ctrl+C to copy.'); });
  });
  $('setForm').addEventListener('submit', function (e) {
    e.preventDefault(); var b = {};
    SET_FIELDS.forEach(function (k) { b[k] = $(k).value; }); SET_CHECKS.forEach(function (k) { b[k] = $(k).checked ? 1 : 0; });
    b.firms = [].map.call($('firmRows').querySelectorAll('.firmrow'), function (r) { return { code: r.querySelector('.fr-code').value, name: r.querySelector('.fr-name').value, color: r.querySelector('.fr-color').value }; });
    api('settings_save', b).then(function (d) {
      LOW = d.settings.lowStockLimit; STK.data = null; setFirms(d.firms); $('firmRows').innerHTML = FIRMS.map(firmRow).join(''); paintFirmPick(); toast('Settings saved');
    }).catch(fail);
  });
  $('pwForm').addEventListener('submit', function (e) {
    e.preventDefault(); var f = this;
    api('passwd', { old: $('pwOld').value, new: $('pwNew').value, new2: $('pwNew2').value }).then(function () { f.reset(); toast('Password changed'); }).catch(fail);
  });

  show();
})();
