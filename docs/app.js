// Page code for the data cleaner. Files are read and cleaned in this tab only.

const $ = id => document.getElementById(id);
const fmt = n => Number(n).toLocaleString("en-CA");
const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;
let book = null, baseName = "data", result = null;

function showError(msg) { $("error").textContent = msg || ""; }

async function readFile(file) {
  showError("");
  baseName = file.name.replace(/\.[^.]+$/, "") || "data";
  $("fileName").textContent = file.name;
  try {
    if (/\.(xlsx|xls)$/i.test(file.name)) {
      book = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
    } else {
      book = XLSX.read(await file.text(), { type: "string", raw: true });
    }
  } catch (e) {
    book = null;
    showError("This file could not be read. Try saving it as CSV or as an Excel workbook (.xlsx) and drop it in again.");
    $("results").hidden = true;
    return;
  }
  const sel = $("sheet");
  sel.innerHTML = book.SheetNames.map((n, i) => `<option value="${i}">${n.replace(/</g, "&lt;")}</option>`).join("");
  $("sheetWrap").hidden = book.SheetNames.length < 2;
  run();
}

function run() {
  if (!book) return;
  const ws = book.Sheets[book.SheetNames[+$("sheet").value || 0]];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "", dateNF: "yyyy-mm-dd", blankrows: true });
  if (!rows.length || rows.length < 2) {
    showError("This sheet has no rows under the header, so there is nothing to clean.");
    $("results").hidden = true;
    return;
  }
  result = Cleaner.clean(rows, {
    duplicates: $("optDup").checked,
    footnotes: $("optNotes").checked,
    flagBlanks: $("optFlag").checked
  });
  render();
}

function render() {
  const s = result.stats;
  $("summary").innerHTML = [
    [fmt(s.rowsOut), `rows kept of ${fmt(s.rowsIn)}`],
    [fmt(s.columnsOut), "columns"],
    [fmt(s.blanks), "blank cells flagged"],
    [fmt(s.unusual), "values to check"]
  ].map(([v, l]) => `<div><div class="v">${v}</div><div class="l">${l}</div></div>`).join("");

  const removed = [];
  if (s.duplicates) removed.push(plural(s.duplicates, "duplicate row", "duplicate rows"));
  if (s.emptyRows) removed.push(plural(s.emptyRows, "empty row", "empty rows"));
  if (s.emptyColumns) removed.push(plural(s.emptyColumns, "empty column", "empty columns"));
  const parts = [];
  parts.push(removed.length ? `Removed ${joinList(removed)}.` : "No duplicate or empty rows were found.");
  if (s.renamed) parts.push(`Tidied ${plural(s.renamed, "header", "headers")}.`);
  parts.push(s.blanks
    ? `${plural(s.rowsWithBlanks, "row has", "rows have")} at least one blank, and ${s.rowsWithBlanks === 1 ? "it is" : "they are"} flagged for review rather than filled in.`
    : "There are no blank cells.");
  if (s.unusual) parts.push(`${plural(s.unusual, "value is", "values are")} worth a second look, shown in the health check.`);
  $("story").textContent = parts.join(" ");

  const head = ["Column", "Type", "Filled", "Blank", "Distinct", "Unreadable", "Outliers", "Notes"];
  const rep = Cleaner.report(result).slice(1);
  $("report").innerHTML = `<thead><tr>${head.map((h, i) => `<th class="${i >= 2 && i <= 6 ? "n" : ""}">${h}</th>`).join("")}</tr></thead><tbody>` +
    result.columns.map((c, i) => {
      const r = rep[i];
      const pct = r[5] ? ` <span class="${r[5] >= 20 ? "warn" : ""}">(${r[5]}%)</span>` : "";
      return `<tr>
        <td>${esc(c.name)}${c.renamed ? `<span class="orig">was ${esc(c.original || "blank")}</span>` : ""}</td>
        <td>${r[2]}</td><td class="n">${fmt(r[3])}</td><td class="n">${fmt(r[4])}${pct}</td>
        <td class="n">${fmt(r[6])}</td><td class="n ${r[7] ? "warn" : ""}">${fmt(r[7])}</td>
        <td class="n">${fmt(r[8])}</td><td class="notes">${esc(r[9])}</td></tr>`;
    }).join("") + "</tbody>";

  const out = Cleaner.table(result);
  const limit = 25;
  $("previewNote").textContent = `The first ${Math.min(limit, out.length - 1)} of ${fmt(out.length - 1)} rows. Shaded cells are blank, and values in red could not be read or sit far outside the usual range.`;
  $("preview").innerHTML = `<thead><tr>${out[0].map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>` +
    out.slice(1, limit + 1).map((row, i) => `<tr>${row.map((v, j) => {
      const cell = j < result.columns.length ? result.columns[j].cells[i] : {};
      const cls = [cell.blank ? "blank" : "", cell.odd ? "odd" : "", typeof v === "number" ? "num" : ""].join(" ").trim();
      const shown = typeof v === "number" ? v.toLocaleString("en-CA", { maximumFractionDigits: 6 }) : v;
      return `<td class="${cls}" title="${esc(String(v))}">${esc(String(shown))}</td>`;
    }).join("")}</tr>`).join("") + "</tbody>";
  $("results").hidden = false;
}

function joinList(a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]; }
function esc(s) { return String(s).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch])); }

function download(name, blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
const csvBlob = rows => new Blob(["\ufeff" + Cleaner.toCSV(rows)], { type: "text/csv;charset=utf-8" });

$("dlCsv").addEventListener("click", () => result && download(`${baseName}_clean.csv`, csvBlob(Cleaner.table(result))));
$("dlReport").addEventListener("click", () => result && download(`${baseName}_health_check.csv`, csvBlob(Cleaner.report(result))));
$("dlXlsx").addEventListener("click", () => {
  if (!result) return;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(Cleaner.table(result)), "Cleaned data");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(Cleaner.report(result)), "Health check");
  XLSX.writeFile(wb, `${baseName}_clean.xlsx`);
});

const drop = $("drop");
$("choose").addEventListener("click", e => { e.stopPropagation(); $("file").click(); });
drop.addEventListener("click", e => { if (e.target === drop || e.target.classList.contains("drop-main")) $("file").click(); });
drop.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("file").click(); } });
$("file").addEventListener("change", e => e.target.files[0] && readFile(e.target.files[0]));
["dragenter", "dragover"].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", e => e.dataTransfer.files[0] && readFile(e.dataTransfer.files[0]));
$("sample").addEventListener("click", async e => {
  e.stopPropagation();
  const text = await (await fetch("sample.csv")).text();
  readFile(new File([text], "concert-tours-sample.csv", { type: "text/csv" }));
});
["optDup", "optNotes", "optFlag", "sheet"].forEach(id => $(id).addEventListener("change", run));
