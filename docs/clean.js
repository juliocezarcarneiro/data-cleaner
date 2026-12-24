// Cleaning rules for the browser data cleaner. Pure functions, no page code,
// so the same rules can be tested on their own. They follow the steps in
// notebooks/data_cleaning_template.ipynb, except that blanks are flagged, never filled.

(function (root) {
  const FOOTNOTE = /\s*(\[[^\]]{1,6}\])+|\s*[†‡*]+$/g;
  const CURRENCY = /^(?:R\$|CA\$|C\$|US\$|A\$|\$|€|£|¥)|(?:R\$|\$|€|£)$/;
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

  const isBlank = v => v == null || String(v).trim() === "" ||
    /^(nan|null|none|n\/a|na|#n\/a|-|—)$/i.test(String(v).trim());

  function tidyText(v, opts) {
    let s = String(v == null ? "" : v).replace(/\u00a0/g, " ");
    s = s.replace(/\s+/g, " ").trim();
    if (opts.footnotes) s = stripNotes(s);
    return s;
  }

  // Removes footnote markers such as [1], [a], † and ‡, unless the cell holds nothing else.
  function stripNotes(s) {
    let out = s, prev;
    do { prev = out; out = out.replace(FOOTNOTE, "").trim(); } while (out !== prev);
    return out || s;
  }

  function tidyHeader(h, i) {
    let s = stripNotes(String(h == null ? "" : h).trim()).replace(/\(s\)/gi, "s");
    s = s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (!s) return `Column_${i + 1}`;
    s = s.split(" ").join("_");
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function uniqueNames(names) {
    const seen = {};
    return names.map(n => {
      if (!seen[n]) { seen[n] = 1; return n; }
      seen[n] += 1;
      return `${n}_${seen[n]}`;
    });
  }

  // Numbers, currency and percentages. Commas are read as thousands separators.
  function parseNumber(s) {
    let t = s.replace(/\s/g, "");
    if (!t) return null;
    let neg = false;
    if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
    if (t.startsWith("-")) { neg = !neg; t = t.slice(1); }
    const currency = CURRENCY.test(t);
    t = t.replace(CURRENCY, "");
    if (t.startsWith("-")) { neg = !neg; t = t.slice(1); }
    const percent = t.endsWith("%");
    if (percent) t = t.slice(0, -1);
    if (/^0\d/.test(t)) return null;                       // leading zero: an ID or code, keep as text
    if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$|^\.\d+$/.test(t)) return null;
    const n = parseFloat(t.replace(/,/g, ""));
    if (!isFinite(n)) return null;
    return { n: neg ? -n : n, currency, percent };
  }

  const pad = n => String(n).padStart(2, "0");
  function validDate(y, m, d) {
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1) return null;
    return `${y}-${pad(m)}-${pad(d)}`;
  }
  const fullYear = y => (y.length === 2 ? (+y < 50 ? 2000 + +y : 1900 + +y) : +y);
  const monthIndex = w => MONTHS.indexOf(w.slice(0, 3).toLowerCase()) + 1;

  // Returns { iso } or { a, b, y } for slash dates whose day and month order is not known yet.
  function parseDate(s) {
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/);
    if (m) return { iso: validDate(+m[1], +m[2], +m[3]) };
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:[ T].*)?$/);
    if (m) return { a: +m[1], b: +m[2], y: fullYear(m[3]) };
    m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/);
    if (m && monthIndex(m[1])) return { iso: validDate(+m[3], monthIndex(m[1]), +m[2]) };
    m = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3,9})\.?[\s-](\d{2}|\d{4})$/);
    if (m && monthIndex(m[2])) return { iso: validDate(fullYear(m[3]), monthIndex(m[2]), +m[1]) };
    return null;
  }

  function detectType(values) {
    const filled = values.filter(v => !isBlank(v));
    if (!filled.length) return { type: "empty" };
    let num = 0, cur = 0, pct = 0, date = 0, dayFirst = false, monthFirst = false;
    for (const v of filled) {
      const p = parseNumber(v);
      if (p) { num++; if (p.currency) cur++; if (p.percent) pct++; continue; }
      const d = parseDate(v);
      if (d && (d.iso || d.a)) {
        date++;
        if (d.a > 12) dayFirst = true;
        if (d.b > 12) monthFirst = true;
      }
    }
    const share = x => x / filled.length;
    if (share(num) >= 0.8) {
      if (cur / num >= 0.5) return { type: "currency" };
      if (pct / num >= 0.5) return { type: "percent" };
      return { type: "number" };
    }
    if (share(date) >= 0.8) {
      const order = dayFirst && !monthFirst ? "dmy" : "mdy";
      return { type: "date", order, ambiguous: !dayFirst && !monthFirst && filled.some(v => (parseDate(v) || {}).a) };
    }
    return { type: "text" };
  }

  function convert(v, info) {
    if (info.type === "currency" || info.type === "number" || info.type === "percent") {
      const p = parseNumber(v);
      return p ? { v: p.n } : { v, odd: true };
    }
    if (info.type === "date") {
      const d = parseDate(v);
      if (!d) return { v, odd: true };
      if (d.iso) return { v: d.iso };
      const iso = info.order === "dmy" ? validDate(d.y, d.b, d.a) : validDate(d.y, d.a, d.b);
      return iso ? { v: iso } : { v, odd: true };
    }
    return { v };
  }

  function quantile(sorted, q) {
    const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }

  // rows: array of arrays of strings, first row is the header.
  function clean(rows, opts) {
    const o = Object.assign({ footnotes: true, duplicates: true, flagBlanks: true }, opts);
    const width = Math.max(0, ...rows.map(r => r.length));
    const header = (rows[0] || []).concat(Array(width).fill("")).slice(0, width);
    let body = rows.slice(1).map(r => r.concat(Array(width).fill("")).slice(0, width));
    const stats = { rowsIn: body.length, columnsIn: width, emptyRows: 0, duplicates: 0, emptyColumns: 0, trimmed: 0 };

    // Quick fixes: tidy every cell, drop empty rows, drop exact duplicates
    body = body.map(r => r.map(c => {
      const raw = c == null ? "" : String(c);
      const t = tidyText(raw, o);
      if (t !== raw) stats.trimmed++;
      return isBlank(t) ? "" : t;
    }));
    const beforeEmpty = body.length;
    body = body.filter(r => r.some(c => c !== ""));
    stats.emptyRows = beforeEmpty - body.length;
    if (o.duplicates) {
      const seen = new Set();
      body = body.filter(r => { const k = JSON.stringify(r); if (seen.has(k)) return false; seen.add(k); return true; });
      stats.duplicates = beforeEmpty - stats.emptyRows - body.length;
    }

    // Drop columns that are empty from top to bottom, with no header either
    const keep = header.map((h, j) => !(isBlank(h) && body.every(r => r[j] === "")));
    stats.emptyColumns = keep.filter(k => !k).length;
    const origNames = header.filter((_, j) => keep[j]).map(h => tidyText(h, { footnotes: false }));
    body = body.map(r => r.filter((_, j) => keep[j]));
    const names = uniqueNames(origNames.map((h, i) => tidyHeader(h, i)));

    // Formats and health check, column by column
    const columns = names.map((name, j) => {
      const values = body.map(r => r[j]);
      const info = detectType(values);
      const cells = values.map(v => (v === "" ? { v: "", blank: true } : convert(v, info)));
      const filled = cells.filter(c => !c.blank);
      const nums = filled.filter(c => typeof c.v === "number").map(c => c.v).sort((a, b) => a - b);
      let outliers = 0;
      if (nums.length >= 8) {
        const q1 = quantile(nums, 0.25), q3 = quantile(nums, 0.75), iqr = q3 - q1;
        cells.forEach(c => {
          if (typeof c.v === "number" && iqr > 0 && (c.v < q1 - 3 * iqr || c.v > q3 + 3 * iqr)) { c.odd = true; c.outlier = true; outliers++; }
        });
      }
      const negatives = info.type === "currency" ? nums.filter(n => n < 0).length : 0;
      const unreadable = cells.filter(c => c.odd && !c.outlier).length;
      const blanks = cells.length - filled.length;
      const example = (filled.find(c => !c.odd) || filled[0] || { v: "" }).v;
      return {
        name, original: origNames[j], info, cells,
        blanks, filled: filled.length, distinct: new Set(filled.map(c => c.v)).size,
        unreadable, outliers, negatives, example,
        renamed: origNames[j] !== name
      };
    });

    // Missing values: flag, never fill
    const review = body.map((_, i) => columns.filter(c => c.cells[i].blank).map(c => c.name));
    stats.rowsOut = body.length;
    stats.columnsOut = columns.length;
    stats.blanks = columns.reduce((a, c) => a + c.blanks, 0);
    stats.rowsWithBlanks = review.filter(r => r.length).length;
    stats.unusual = columns.reduce((a, c) => a + c.unreadable + c.outliers, 0);
    stats.renamed = columns.filter(c => c.renamed).length;

    return { columns, review, stats, flagBlanks: o.flagBlanks };
  }

  // Output table as arrays, header first. Adds Needs_review when blanks are flagged.
  function table(result) {
    const head = result.columns.map(c => c.name);
    const flag = result.flagBlanks && result.stats.rowsWithBlanks > 0;
    if (flag) head.push("Needs_review");
    const rows = result.review.map((rv, i) => {
      const r = result.columns.map(c => c.cells[i].v);
      if (flag) r.push(rv.length ? "Blank: " + rv.join(", ") : "");
      return r;
    });
    return [head, ...rows];
  }

  const TYPE_LABEL = { currency: "Currency", number: "Number", percent: "Percent", date: "Date", text: "Text", empty: "Empty" };

  function report(result) {
    const n = result.stats.rowsOut || 1;
    const head = ["Column", "Original name", "Type", "Filled", "Blank", "Blank %", "Distinct", "Unreadable", "Outliers", "Notes"];
    const rows = result.columns.map(c => {
      const notes = [];
      if (c.info.type === "date") notes.push(c.info.order === "dmy" ? "Read as day first" : "Read as month first");
      if (c.info.ambiguous) notes.push("day and month order could not be confirmed");
      if (c.negatives) notes.push(`${c.negatives} negative values`);
      if (c.unreadable) notes.push("unreadable values kept as written");
      return [c.name, c.original, TYPE_LABEL[c.info.type], c.filled, c.blanks,
        Math.round(c.blanks / n * 1000) / 10, c.distinct, c.unreadable, c.outliers, notes.join("; ")];
    });
    return [head, ...rows];
  }

  function toCSV(rows) {
    return rows.map(r => r.map(v => {
      const s = v == null ? "" : String(v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(",")).join("\r\n");
  }

  const api = { clean, table, report, toCSV, tidyHeader, parseNumber, parseDate, detectType, TYPE_LABEL };
  if (typeof module !== "undefined") module.exports = api; else root.Cleaner = api;
})(this);
