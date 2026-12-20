/* Smart stock search: parts of words ("prost" -> MISOPROST) and one typo or swapped letters ("agumentin" -> AUGMENTIN). */
(function () {
  function norm(s) { return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim(); }

  // true if a and b differ by at most one edit (insert, delete, replace) or one swap of neighbouring letters
  function near(a, b) {
    if (a === b) return true;
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    if (la === lb) {
      var i = 0; while (i < la && a[i] === b[i]) i++;
      if (i < la - 1 && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)) return true;
    }
    var x = 0, y = 0, d = 0;
    while (x < la && y < lb) {
      if (a[x] === b[y]) { x++; y++; continue; }
      if (++d > 1) return false;
      if (la > lb) x++; else if (lb > la) y++; else { x++; y++; }
    }
    return d + (la - x) + (lb - y) <= 1;
  }

  function index(items) {
    return items.map(function (it) {
      var name = norm(it.name), hay = norm([it.name, it.salt, it.company].join(' '));
      return { it: it, name: name, hay: ' ' + hay, words: hay.split(' ') };
    });
  }

  function tokenScore(row, t) {
    if (row.name.indexOf(t) === 0) return 4;
    if (row.hay.indexOf(' ' + t) > -1) return 3;
    if (row.hay.indexOf(t) > -1) return 2;
    if (t.length >= 4) {
      for (var i = 0; i < row.words.length; i++) {
        var w = row.words[i];
        if (w.length >= t.length - 1 && (near(t, w) || near(t, w.slice(0, t.length)))) return 1;
      }
    }
    return 0;
  }

  function find(idx, q) {
    var toks = norm(q).split(' ').filter(Boolean);
    if (!toks.length) return [];
    var out = [];
    for (var i = 0; i < idx.length; i++) {
      var s = 0, ok = true;
      for (var j = 0; j < toks.length; j++) { var v = tokenScore(idx[i], toks[j]); if (!v) { ok = false; break; } s += v; }
      if (ok) out.push({ s: s, it: idx[i].it, n: idx[i].name });
    }
    out.sort(function (a, b) { return b.s - a.s || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0); });
    return out.map(function (o) { return o.it; });
  }

  window.StockSearch = { index: index, find: find, norm: norm };
})();
