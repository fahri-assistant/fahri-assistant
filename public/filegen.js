/* =====================================================================
   filegen.js - Pengirim file untuk Fahri Assistant
   AI menulis blok:   [[FILE: nama.ext]] isi [[/FILE]]
   Skrip ini mengubah blok itu menjadi file sungguhan + kartu unduh.
   Format: docx, xlsx, pdf, csv, txt, md, html, json, dan berkas kode.
   DOCX & XLSX dibuat sendiri (tanpa library), PDF memakai jsPDF (CDN, dimuat saat dibutuhkan).
   ===================================================================== */
(function () {
  'use strict';
  var G = typeof window !== 'undefined' ? window : globalThis;
  if (G.FahriFile) return;

  var MIME = {
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pdf: 'application/pdf'
  };
  var TEKS = {
    txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json',
    html: 'text/html', css: 'text/css', js: 'text/javascript', py: 'text/x-python',
    sql: 'text/plain', xml: 'application/xml', java: 'text/plain', php: 'text/plain',
    ts: 'text/plain', c: 'text/plain', cpp: 'text/plain', sh: 'text/plain',
    yml: 'text/plain', yaml: 'text/plain', ini: 'text/plain', log: 'text/plain'
  };

  /* ---------- Nama file & parser blok ---------- */
  function bersihNama(n) {
    n = String(n || '').replace(/[\\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, '-').trim();
    var m = n.match(/^(.*?)(?:\.([A-Za-z0-9_]{1,16}))?$/);
    var base = ((m && m[1]) || 'dokumen').replace(/^\.+/, '').slice(0, 60) || 'dokumen';
    var ext = ((m && m[2]) || '').toLowerCase();
    if (ext === 'doc' || ext === 'rtf' || ext === 'odt' || ext === 'pptx' || ext === 'ppt' || ext === 'odp' || ext === 'pages') ext = 'docx';
    if (ext === 'xls' || ext === 'ods' || ext === 'numbers') ext = 'xlsx';
    if (ext === 'markdown') ext = 'md';
    if (ext === 'htm') ext = 'html';
    // Ekstensi lain (.material, .fragment, .mcfunction, .glsl, .lang, dll) dipertahankan apa adanya: tidak ada .txt otomatis.
    return { nama: ext ? base + '.' + ext : base, ext: ext };
  }

  /* ---------- Pemeriksaan NYATA isi berkas sebelum ditampilkan ---------- */
  function periksa(f) {
    var cat = [], ok = [], isi = String(f.isi || ''), ext = f.ext;
    if (f.terpotong) cat.push('Berkas kemungkinan terpotong karena jawaban terhenti sebelum selesai.');
    if (!isi.trim()) { cat.push('Isi berkas kosong.'); return { catatan: cat, lolos: ok }; }
    try {
      if (ext === 'json') { try { JSON.parse(isi); ok.push('JSON valid'); } catch (e) { cat.push('JSON tidak valid, belum bisa dipakai apa adanya.'); } }
      if (ext === 'js' && !/^\s*(import|export)\b/m.test(isi) && !/\bawait\b/.test(isi)) {
        try { new Function(isi); ok.push('Sintaks JavaScript valid'); } catch (e) { if (e instanceof SyntaxError) cat.push('Sintaks JavaScript bermasalah, kemungkinan ada kurung atau kutip yang tidak lengkap.'); }
      }
      if (ext === 'csv' || ext === 'xlsx') {
        var R = barisTabel(isi), w = R[0].length, beda = R.filter(function (r) { return r.length !== w; }).length;
        if (R.length > 1 && beda) cat.push(beda + ' baris punya jumlah kolom berbeda dari baris judul.');
        else if (R.length > 1) ok.push('Jumlah kolom tiap baris konsisten (' + R.length + ' baris, ' + w + ' kolom)');
      }
      if (ext === 'html' && /<!doctype html|<html[\s>]/i.test(isi) && !/<\/html>\s*$/i.test(isi)) cat.push('Penutup </html> tidak ditemukan, kemungkinan berkas terpotong.');
      if (/^(docx|pdf|txt|md|csv|xlsx|html)$/.test(ext)) {
        var ph = isi.match(/\[(?:[A-ZÀ-Ý][A-Za-zÀ-ÿ0-9\/ .-]{2,34}|perlu diverifikasi)\](?!\()/g) || [], uniq = [];
        ph.forEach(function (p) { if (uniq.indexOf(p) < 0) uniq.push(p); });
        if (uniq.length) cat.push(uniq.length + ' bagian perlu kamu isi: ' + uniq.slice(0, 4).join(', ') + (uniq.length > 4 ? ', dan lainnya' : '') + '.');
      }
    } catch (e) {}
    return { catatan: cat, lolos: ok };
  }

  var RE_FILE = /\[\[FILE:\s*([^\]\n]+?)\s*\]\]\r?\n?([\s\S]*?)(\[\[\/FILE\]\]|$)/g;
  function parse(reply) {
    var files = [];
    var teks = String(reply == null ? '' : reply).replace(RE_FILE, function (_, nama, isi, tutup) {
      isi = String(isi || '').replace(/^\s*```[a-zA-Z0-9]*\r?\n/, '').replace(/\r?\n```\s*$/, '').replace(/\s+$/, '');
      var n = bersihNama(nama);
      var item = { nama: n.nama, ext: n.ext, isi: isi, terpotong: !tutup };
      var hasilPeriksa = periksa(item); item.catatan = hasilPeriksa.catatan; item.lolos = hasilPeriksa.lolos;
      files.push(item);
      return '';
    }).replace(/\n{3,}/g, '\n\n').trim();
    return { teks: teks, files: files };
  }

  /* ---------- ZIP (tanpa kompresi) untuk DOCX/XLSX ---------- */
  var CT = (function () {
    var t = [], c, n, k;
    for (n = 0; n < 256; n++) { c = n; for (k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = CT[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  function zip(files, mime) {
    var enc = new TextEncoder(), parts = [], central = [], offset = 0;
    files.forEach(function (f) {
      var nm = enc.encode(f.name), data = enc.encode(f.data), crc = crc32(data);
      var lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint16(8, 0, true); lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
      lh.setUint16(26, nm.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), nm, data);
      var ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
      ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
      ch.setUint16(28, nm.length, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), nm);
      offset += 30 + nm.length + data.length;
    });
    var csize = 0; central.forEach(function (p) { csize += p.length; });
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, csize, true); end.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [new Uint8Array(end.buffer)]), { type: mime });
  }

  function x(s) {
    return String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  var XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

  /* ---------- DOCX (dari Markdown sederhana) ---------- */
  function runs(t, base) {
    var out = '';
    String(t).split(/(\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|`[^`]+`)/).forEach(function (p) {
      if (!p) return;
      var rp = base || '', txt = p;
      if (/^\*\*[^*]+\*\*$/.test(p) || /^__[^_]+__$/.test(p)) { txt = p.slice(2, -2); if (rp.indexOf('<w:b/>') < 0) rp += '<w:b/>'; }
      else if (/^\*[^*]+\*$/.test(p)) { txt = p.slice(1, -1); rp += '<w:i/>'; }
      else if (/^`[^`]+`$/.test(p)) { txt = p.slice(1, -1); rp = '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>' + rp; }
      out += '<w:r>' + (rp ? '<w:rPr>' + rp + '</w:rPr>' : '') + '<w:t xml:space="preserve">' + x(txt) + '</w:t></w:r>';
    });
    return out;
  }
  function para(inner, pPr) { return '<w:p>' + (pPr ? '<w:pPr>' + pPr + '</w:pPr>' : '') + inner + '</w:p>'; }

  function tabelDocx(rows) {
    var data = rows.filter(function (r) { return !/^\|[\s:|-]+\|$/.test(r); })
      .map(function (r) { return r.replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); }); });
    if (!data.length) return '';
    var n = Math.max.apply(null, data.map(function (r) { return r.length; }));
    var w = Math.floor(9026 / n);
    var b = '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(function (k) {
      return '<w:' + k + ' w:val="single" w:sz="4" w:space="0" w:color="999999"/>';
    }).join('') + '</w:tblBorders>';
    var o = '<w:tbl><w:tblPr><w:tblW w:w="9026" w:type="dxa"/>' + b + '<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>';
    for (var g = 0; g < n; g++) o += '<w:gridCol w:w="' + w + '"/>';
    o += '</w:tblGrid>';
    data.forEach(function (r, ri) {
      o += '<w:tr>';
      for (var c = 0; c < n; c++) {
        o += '<w:tc><w:tcPr><w:tcW w:w="' + w + '" w:type="dxa"/>' +
          (ri === 0 ? '<w:shd w:val="clear" w:color="auto" w:fill="EDE9FE"/>' : '') + '</w:tcPr>' +
          para(runs(r[c] || '', ri === 0 ? '<w:b/>' : ''), '<w:spacing w:after="40"/>') + '</w:tc>';
      }
      o += '</w:tr>';
    });
    return o + '</w:tbl>' + para('');
  }

  function mdDocx(md) {
    var L = String(md).replace(/\r/g, '').split('\n'), out = '', i = 0, kode = false, m;
    while (i < L.length) {
      var s = L[i], t = s.trim();
      if (/^```/.test(t)) { kode = !kode; i++; continue; }
      if (kode) {
        out += para('<w:r><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="20"/></w:rPr><w:t xml:space="preserve">' + x(s) + '</w:t></w:r>',
          '<w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/><w:spacing w:after="0"/>');
        i++; continue;
      }
      if (!t) { i++; continue; }
      if (/^\|.*\|$/.test(t)) {
        var rows = [];
        while (i < L.length && /^\|.*\|$/.test(L[i].trim())) { rows.push(L[i].trim()); i++; }
        out += tabelDocx(rows); continue;
      }
      if ((m = t.match(/^(#{1,3})\s+(.*)$/))) { out += para(runs(m[2]), '<w:pStyle w:val="Heading' + m[1].length + '"/>'); i++; continue; }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { out += para('', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr>'); i++; continue; }
      var lvl = Math.min(3, Math.floor((s.length - s.replace(/^\s+/, '').length) / 2));
      var ind = '<w:spacing w:after="60"/><w:ind w:left="' + (720 + 360 * lvl) + '" w:hanging="360"/>';
      if ((m = t.match(/^[-*\u2022]\s+(.*)$/))) {
        out += para('<w:r><w:t>\u2022</w:t></w:r><w:r><w:tab/></w:r>' + runs(m[1]), ind); i++; continue;
      }
      if ((m = t.match(/^(\d+)[.)]\s+(.*)$/))) {
        out += para('<w:r><w:t>' + m[1] + '.</w:t></w:r><w:r><w:tab/></w:r>' + runs(m[2]), ind); i++; continue;
      }
      t = t.replace(/^>\s?/, '');
      out += para(runs(t)); i++;
    }
    return out || para('');
  }

  function buatDocx(isi) {
    var W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    var REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    var PK = 'http://schemas.openxmlformats.org/package/2006/relationships';
    function judul(id, nama, sz, lv) {
      return '<w:style w:type="paragraph" w:styleId="Heading' + id + '"><w:name w:val="heading ' + id + '"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>' +
        '<w:pPr><w:keepNext/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="' + lv + '"/></w:pPr>' +
        '<w:rPr><w:b/><w:color w:val="4C1D95"/><w:sz w:val="' + sz + '"/></w:rPr></w:style>';
    }
    var styles = XML + '<w:styles ' + W + '><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="id-ID"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      judul(1, 'Heading 1', 36, 0) + judul(2, 'Heading 2', 30, 1) + judul(3, 'Heading 3', 26, 2) + '</w:styles>';
    var doc = XML + '<w:document ' + W + '><w:body>' + mdDocx(isi) +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>';
    return zip([
      { name: '[Content_Types].xml', data: XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>' },
      { name: '_rels/.rels', data: XML + '<Relationships xmlns="' + PK + '"><Relationship Id="rId1" Type="' + REL + '/officeDocument" Target="word/document.xml"/></Relationships>' },
      { name: 'word/document.xml', data: doc },
      { name: 'word/styles.xml', data: styles },
      { name: 'word/_rels/document.xml.rels', data: XML + '<Relationships xmlns="' + PK + '"><Relationship Id="rId1" Type="' + REL + '/styles" Target="styles.xml"/></Relationships>' }
    ], MIME.docx);
  }

  /* ---------- XLSX (dari tabel Markdown / CSV) ---------- */
  function csvBaris(l, d) {
    var r = [], c = '', q = false;
    for (var i = 0; i < l.length; i++) {
      var ch = l[i];
      if (q) { if (ch === '"') { if (l[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
      else if (ch === '"') q = true;
      else if (ch === d) { r.push(c.trim()); c = ''; }
      else c += ch;
    }
    r.push(c.trim());
    return r;
  }
  function barisTabel(isi) {
    var L = String(isi).replace(/\r/g, '').split('\n').filter(function (l) { return l.trim(); });
    if (!L.length) return [['']];
    var pipa = L.filter(function (l) { return /^\s*\|/.test(l); }).length;
    if (pipa >= Math.ceil(L.length / 2)) {
      return L.filter(function (l) { return /^\s*\|/.test(l) && !/^\s*\|[\s:|-]+\|?\s*$/.test(l); })
        .map(function (l) { return l.trim().replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); }); });
    }
    var h = L[0], d = ',';
    if (h.split(';').length > h.split(',').length) d = ';';
    else if (h.split('\t').length > h.split(',').length) d = '\t';
    return L.map(function (l) { return csvBaris(l, d); });
  }
  function kolom(n) { var s = ''; n++; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }

  function buatXlsx(isi) {
    var R = barisTabel(isi), maxC = 0, wid = [];
    R.forEach(function (r) { maxC = Math.max(maxC, r.length); });
    var rows = R.map(function (r, ri) {
      var cells = '', st = ri === 0 ? ' s="1"' : '';
      r.forEach(function (v, ci) {
        v = String(v).replace(/\*\*/g, '');
        if (v === '') return;
        var ref = kolom(ci) + (ri + 1);
        var panjang = /^=/.test(v) ? 12 : v.length + 2;
        wid[ci] = Math.max(wid[ci] || 10, Math.min(60, panjang));
        if (/^=/.test(v)) cells += '<c r="' + ref + '"' + st + '><f>' + x(v.slice(1)) + '</f></c>';
        else if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(v)) cells += '<c r="' + ref + '"' + st + '><v>' + v + '</v></c>';
        else cells += '<c r="' + ref + '"' + st + ' t="inlineStr"><is><t xml:space="preserve">' + x(v) + '</t></is></c>';
      });
      return '<row r="' + (ri + 1) + '">' + cells + '</row>';
    }).join('');
    var cols = '';
    for (var c = 0; c < maxC; c++) cols += '<col min="' + (c + 1) + '" max="' + (c + 1) + '" width="' + (wid[c] || 10) + '" customWidth="1"/>';
    var NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
    var REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    var PK = 'http://schemas.openxmlformats.org/package/2006/relationships';
    var sheet = XML + '<worksheet ' + NS + '><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<cols>' + cols + '</cols><sheetData>' + rows + '</sheetData></worksheet>';
    var styles = XML + '<styleSheet ' + NS + '><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>' +
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF7C3AED"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    return zip([
      { name: '[Content_Types].xml', data: XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
      { name: '_rels/.rels', data: XML + '<Relationships xmlns="' + PK + '"><Relationship Id="rId1" Type="' + REL + '/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', data: XML + '<workbook ' + NS + ' xmlns:r="' + REL + '"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets><calcPr fullCalcOnLoad="1"/></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', data: XML + '<Relationships xmlns="' + PK + '"><Relationship Id="rId1" Type="' + REL + '/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="' + REL + '/styles" Target="styles.xml"/></Relationships>' },
      { name: 'xl/worksheets/sheet1.xml', data: sheet },
      { name: 'xl/styles.xml', data: styles }
    ], MIME.xlsx);
  }

  /* ---------- PDF (jsPDF dimuat saat dibutuhkan) ---------- */
  var jsPdfP = null;
  function muatJsPdf() {
    if (G.jspdf && G.jspdf.jsPDF) return Promise.resolve(G.jspdf.jsPDF);
    if (jsPdfP) return jsPdfP;
    jsPdfP = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
      s.onload = function () { G.jspdf && G.jspdf.jsPDF ? res(G.jspdf.jsPDF) : (jsPdfP = null, rej(new Error('jsPDF tidak tersedia'))); };
      s.onerror = function () { jsPdfP = null; rej(new Error('jsPDF gagal dimuat (cek internet)')); };
      document.head.appendChild(s);
    });
    return jsPdfP;
  }
  function pdfTeks(s) {
    return String(s).replace(/\*\*|__|`/g, '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, '-').replace(/\u2022/g, '-').replace(/\u2026/g, '...').replace(/\t/g, '    ')
      .replace(/[^\u0020-\u007E\u00A0-\u00FF]/g, '');
  }
  function buatPdf(isi) {
    return muatJsPdf().then(function (J) {
      var doc = new J({ unit: 'pt', format: 'a4' });
      var W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 56, maxW = W - 2 * M, y = M;
      function tulis(txt, size, bold, indent, after, font) {
        doc.setFont(font || 'helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size);
        var lh = size * 1.35;
        doc.splitTextToSize(pdfTeks(txt), maxW - (indent || 0)).forEach(function (l) {
          if (y + lh > H - M) { doc.addPage(); y = M; }
          y += lh; doc.text(l, M + (indent || 0), y);
        });
        y += after || 0;
      }
      var kode = false, m;
      String(isi).replace(/\r/g, '').split('\n').forEach(function (s) {
        var t = s.trim();
        if (/^```/.test(t)) { kode = !kode; return; }
        if (kode) { tulis(s || ' ', 9, false, 6, 0, 'courier'); return; }
        if (!t) { y += 6; return; }
        if (/^\|[\s:|-]+\|$/.test(t)) return;
        if (/^\|.*\|$/.test(t)) { tulis(t.replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); }).join('  |  '), 10, false, 0, 2); return; }
        if ((m = t.match(/^(#{1,3})\s+(.*)$/))) { tulis(m[2], [0, 20, 16, 13][m[1].length], true, 0, 6); return; }
        if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { y += 4; doc.line(M, y, W - M, y); y += 6; return; }
        if ((m = t.match(/^[-*\u2022]\s+(.*)$/))) { tulis('- ' + m[1], 11, false, 10, 2); return; }
        if ((m = t.match(/^(\d+)[.)]\s+(.*)$/))) { tulis(m[1] + '. ' + m[2], 11, false, 10, 2); return; }
        var penuh = t.match(/^\*\*([^*]+)\*\*$/);
        tulis(penuh ? penuh[1] : t.replace(/^>\s?/, ''), 11, !!penuh, 0, 4);
      });
      return doc.output('blob');
    });
  }

  /* ---------- Pembuat blob berdasar ekstensi ---------- */
  function buat(f) {
    if (f._blob) return Promise.resolve(f._blob);
    var p;
    if (f.ext === 'docx') p = Promise.resolve(buatDocx(f.isi));
    else if (f.ext === 'xlsx') p = Promise.resolve(buatXlsx(f.isi));
    else if (f.ext === 'pdf') p = buatPdf(f.isi);
    else if (f.ext === 'csv') p = Promise.resolve(new Blob(['\ufeff' + f.isi], { type: 'text/csv;charset=utf-8' }));
    else p = Promise.resolve(new Blob([f.isi], { type: (TEKS[f.ext] || 'text/plain') + ';charset=utf-8' }));
    return p.then(function (b) { f._blob = b; return b; });
  }

  /* ---------- Simpan / bagikan ---------- */
  function isNative() { return !!(G.Capacitor && G.Capacitor.isNativePlatform && G.Capacitor.isNativePlatform()); }
  function bisaBagikan() {
    try { return !!(navigator.share && navigator.canShare && navigator.canShare({ files: [new File(['x'], 'a.txt', { type: 'text/plain' })] })); }
    catch (e) { return false; }
  }
  async function simpan(blob, nama, bagikan) {
    if (isNative()) {
      var P = G.FahriNativePlugins || {}, FS = P.Filesystem, SH = P.Share, DIR = P.Directory;
      if (!FS || !SH || !DIR) throw new Error('Plugin Filesystem/Share belum dimuat. Jalankan npm run build:plugins lalu npx cap sync android.');
      var data = await new Promise(function(resolve,reject){
        var reader = new FileReader();
        reader.onload = function(){ var value=String(reader.result||''); resolve(value.slice(value.indexOf(',')+1)); };
        reader.onerror = reject; reader.readAsDataURL(blob);
      });
      var safeName = String(nama || 'dokumen').replace(/[\\/:*?"<>|]/g,'-');
      var saved = await FS.writeFile({ path:safeName, data:data, directory:DIR.Cache, recursive:true });
      await SH.share({ title:safeName, text:'Pilih aplikasi untuk menyimpan atau membagikan berkas.', files:[saved.uri], dialogTitle:'Simpan atau bagikan berkas' });
      return;
    }
    var file = null;
    try { file = new File([blob], nama, { type: blob.type }); } catch (e) {}
    if (bagikan && file && navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: nama }); return; }
      catch (e) { if (e && e.name === 'AbortError') throw e; }
    }
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a'); a.href = url; a.download = nama;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }

  /* ---------- Kartu unduh di chat ---------- */
  var IKON = { docx: '📝', pdf: '📕', xlsx: '📊', csv: '📊', txt: '📄', md: '📄', html: '🌐', json: '🧾' };
  var LABEL = { docx: 'Dokumen Word', pdf: 'Dokumen PDF', xlsx: 'Lembar Excel', csv: 'Data CSV', txt: 'Teks', md: 'Markdown', html: 'Halaman HTML', json: 'Data JSON' };

  function pasangCss() {
    if (document.getElementById('f-filegen-css')) return;
    var st = document.createElement('style'); st.id = 'f-filegen-css';
    st.textContent = '.f-files{margin-top:10px;display:flex;flex-direction:column;gap:8px}' +
      '.f-file{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:rgba(139,92,246,.16);border:1px solid rgba(167,139,250,.35)}' +
      '.f-file-i{font-size:26px;line-height:1}.f-file-t{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}' +
      '.f-file-t b{font-size:13px;word-break:break-all}.f-file-t span{font-size:11px;opacity:.7}' +
      '.f-file-c{font-size:11.5px;line-height:1.4;color:#9A4A18}.f-file-ok{font-size:11.5px;line-height:1.4;color:#2F6B3F}' +
      '.f-file-b{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}' +
      '.f-file-b button{border:none;border-radius:99px;padding:8px 12px;font-size:12px;font-weight:700;color:#fff;background:#8b5cf6;cursor:pointer}' +
      '.f-file-b button.sek{background:#3f3f46}.f-file-b button:disabled{opacity:.6}';
    document.head.appendChild(st);
  }

  function tombol(teks, kelas, aksi) {
    var b = document.createElement('button'); b.type = 'button'; b.textContent = teks; if (kelas) b.className = kelas;
    b.onclick = async function () {
      var lama = b.textContent; b.disabled = true; b.textContent = '⏳ Menyiapkan...';
      var hasil = lama;
      try { await aksi(); hasil = '✅ Selesai'; }
      catch (e) { if (!(e && e.name === 'AbortError')) { hasil = '⚠️ Gagal, ketuk lagi'; try { void 0; } catch (_) {} } }
      b.textContent = hasil;
      setTimeout(function () { b.textContent = lama; b.disabled = false; }, 1800);
      if (hasil === lama) b.disabled = false;
    };
    return b;
  }

  function tambahKartu(bubble, files) {
    if (!bubble || !files || !files.length) return;
    pasangCss();
    var box = document.createElement('div'); box.className = 'f-files';
    files.forEach(function (f) {
      var k = document.createElement('div'); k.className = 'f-file';
      var i = document.createElement('div'); i.className = 'f-file-i'; i.textContent = IKON[f.ext] || '💻';
      var t = document.createElement('div'); t.className = 'f-file-t';
      var n = document.createElement('b'); n.textContent = f.nama;
      var s = document.createElement('span'); s.textContent = LABEL[f.ext] || ('Berkas ' + f.ext.toUpperCase());
      t.appendChild(n); t.appendChild(s);
      (f.lolos || []).forEach(function (x) { var o = document.createElement('div'); o.className = 'f-file-ok'; o.textContent = '✓ ' + x; t.appendChild(o); });
      (f.catatan || []).forEach(function (x) { var c = document.createElement('div'); c.className = 'f-file-c'; c.textContent = '⚠️ ' + x; t.appendChild(c); });
      var bt = document.createElement('div'); bt.className = 'f-file-b';
      var nat = isNative();
      bt.appendChild(tombol(nat ? '📤 Simpan / Bagikan' : '⬇️ Unduh', '', function () { return buat(f).then(function (b) { return simpan(b, f.nama, false); }); }));
      if (!nat && bisaBagikan()) bt.appendChild(tombol('📤 Bagikan', 'sek', function () { return buat(f).then(function (b) { return simpan(b, f.nama, true); }); }));
      k.appendChild(i); k.appendChild(t); k.appendChild(bt); box.appendChild(k);
    });
    bubble.appendChild(box);
  }

  var API = { parse: parse, tambahKartu: tambahKartu, buat: buat, _buatDocx: buatDocx, _buatXlsx: buatXlsx, _bersihNama: bersihNama, _periksa: periksa };
  G.FahriFile = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
