/* Company-wise stock PDF. Loads jsPDF only when the button is pressed. */
(function () {
  var LIBS = ['https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
              'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js'];
  var loading = null;
  function load(src) {
    return new Promise(function (ok, bad) {
      var s = document.createElement('script'); s.src = src; s.onload = ok;
      s.onerror = function () { bad(new Error('Could not load the PDF library. Please check your internet connection.')); };
      document.head.appendChild(s);
    });
  }
  function ready() {
    if (!loading) loading = load(LIBS[0]).then(function () { return load(LIBS[1]); });
    return loading;
  }
  var ST = { in: 'In stock', low: 'Low', out: 'Out of stock' };

  // items: [{name, salt, company, mrp, stock, status}] ; opt: {title, subtitle, showQty}
  function download(items, opt) {
    opt = opt || {};
    return ready().then(function () {
      var doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4' });
      var list = items.slice().sort(function (a, b) {
        var c = (a.company || 'ZZZ').localeCompare(b.company || 'ZZZ'); return c || String(a.name).localeCompare(String(b.name));
      });
      var body = [], last = null;
      list.forEach(function (it) {
        var co = it.company || 'Other';
        if (co !== last) { body.push([{ content: co, colSpan: 4, styles: { fillColor: [226, 242, 234], fontStyle: 'bold', textColor: [11, 74, 90] } }]); last = co; }
        var st = opt.showQty && it.stock != null ? String(it.stock) : ST[it.status] || '';
        body.push([it.name, it.salt || '', it.mrp != null ? 'Rs. ' + Number(it.mrp).toFixed(2) : '', st]);
      });
      doc.setFontSize(15); doc.setTextColor(11, 74, 90); doc.text(opt.title || 'Stock list', 40, 40);
      doc.setFontSize(9); doc.setTextColor(95, 122, 131); doc.text(opt.subtitle || '', 40, 56);
      doc.autoTable({
        startY: 68, head: [['Product', 'Salt / Generic', 'MRP', opt.showQty ? 'Stock' : 'Status']], body: body,
        styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: [11, 74, 90] },
        columnStyles: { 2: { halign: 'right', cellWidth: 70 }, 3: { halign: 'right', cellWidth: 70 } },
        didDrawPage: function (d) { doc.setFontSize(8); doc.setTextColor(140); doc.text('Page ' + doc.internal.getNumberOfPages(), d.settings.margin.left, doc.internal.pageSize.height - 16); }
      });
      var day = new Date().toISOString().slice(0, 10);
      doc.save((opt.file || 'stock') + '-' + day + '.pdf');
    });
  }
  window.StockPDF = { download: download };
})();
