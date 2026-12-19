/* Import data screen: load a DataCo CSV that replaces the data on every screen.
   Reading, cleaning and checking follow tools/build_data.py and cleaning_log.md. */
(function (DC) {
  "use strict";
  const { $, $$, esc, money, plural } = DC;

  const MAX_ROWS = 5000; // what the browser can comfortably store and draw; the real site uses the database
  const ORDER_FIELDS = {
    "Order Id": ["id", "int"],
    "order date (DateOrders)": ["orderDate", "date"],
    "shipping date (DateOrders)": ["shipDate", "date"],
    "Days for shipping (real)": ["realDays", "int"],
    "Days for shipment (scheduled)": ["plannedDays", "int"],
    "Delivery Status": ["delivery", "str"],
    "Order Status": ["status", "str"],
    "Shipping Mode": ["mode", "str"],
    "Type": ["payment", "str"],
    "Customer Id": ["customerId", "int"],
    "Customer Fname": ["firstName", "str"],
    "Customer Lname": ["lastName", "str"],
    "Customer Segment": ["segment", "str"],
    "Customer City": ["originCity", "str"],
    "Customer State": ["originState", "str"],
    "Customer Street": ["street", "str"],
    "Customer Zipcode": ["zipcode", "str"],
    "Latitude": ["lat", "num"],
    "Longitude": ["lon", "num"],
    "Market": ["market", "str"],
    "Order Region": ["region", "str"],
    "Order Country": ["countryEs", "str"],
    "Order State": ["orderState", "str"],
    "Order City": ["city", "str"],
  };
  const ITEM_FIELDS = {
    "Order Item Id": ["itemId", "int"],
    "Product Card Id": ["productId", "int"],
    "Product Name": ["product", "str"],
    "Category Name": ["category", "str"],
    "Department Name": ["department", "str"],
    "Order Item Quantity": ["qty", "int"],
    "Product Price": ["price", "num"],
    "Order Item Discount": ["discount", "num"],
    "Order Item Discount Rate": ["discountRate", "num"],
    "Order Item Total": ["total", "num"],
    "Order Profit Per Order": ["profit", "num"],
    "Product Image": ["image", "str"],
  };
  const OPTIONAL = new Set(["Product Image", "Customer Street", "Customer Zipcode", "Order State", "Order Item Discount Rate"]);
  const ALLOWED = {
    delivery: ["Late delivery", "Shipping on time", "Advance shipping", "Shipping canceled"],
    status: Object.keys(DC.STATUS_LABEL),
    mode: DC.MODES,
    payment: ["DEBIT", "TRANSFER", "CASH", "PAYMENT"],
  };
  const US_COUNTRY = new Set(["EE. UU.", "Puerto Rico", "Estados Unidos", "USA", "United States"]);

  // ---------- CSV parsing (RFC 4180: quotes, doubled quotes, CRLF) ----------
  function parseCsv(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const rows = [];
    let row = [], field = "", i = 0, quoted = false;
    while (i < text.length) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
          quoted = false; i++; continue;
        }
        field += ch; i++; continue;
      }
      if (ch === '"') { quoted = true; i++; continue; }
      if (ch === ",") { row.push(field); field = ""; i++; continue; }
      if (ch === "\r") { i++; continue; }
      if (ch === "\n") { row.push(field); rows.push(row); row = []; field = ""; i++; continue; }
      field += ch; i++;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows.filter((r) => r.length > 1 || r[0] !== "");
  }

  // Try UTF-8 first; the original DataCo export is often Windows-1252 (Latin-1).
  function readFile(file) {
    const read = (enc) => new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.onerror = () => rej(fr.error);
      fr.readAsText(file, enc);
    });
    return read("utf-8").then((t) => (t.includes("\uFFFD") ? read("windows-1252").then((t2) => ({ text: t2, encoding: "Windows-1252" })) : { text: t, encoding: "UTF-8" }));
  }

  const DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2})$/;
  function convert(value, type) {
    const v = value.trim();
    if (type === "str") return v;
    if (type === "date") return DATE_RE.test(v) ? v : undefined;
    if (v === "") return undefined;
    const n = Number(v);
    if (!Number.isFinite(n)) return undefined;
    return type === "int" ? (Number.isInteger(n) ? n : undefined) : n;
  }

  /** Parse, clean and check. Returns {orders, report} without saving anything. */
  function build(text, fileName, encoding) {
    const table = parseCsv(text);
    if (!table.length) throw new Error("The file is empty.");
    const header = table[0].map((h) => h.trim());
    const col = new Map(header.map((h, i) => [h, i]));
    const needed = Object.keys(ORDER_FIELDS).concat(Object.keys(ITEM_FIELDS));
    const missing = needed.filter((h) => !col.has(h) && !OPTIONAL.has(h));
    if (missing.length) throw new Error("This doesn't look like a DataCo file. Missing columns: " + missing.join(", ") + ".");
    const body = table.slice(1);
    if (body.length > MAX_ROWS) throw new Error(`The file has ${body.length.toLocaleString("en-US")} rows. The browser prototype takes up to ${MAX_ROWS.toLocaleString("en-US")}; load bigger files into the database instead.`);

    const report = { fileName, encoding, rowsRead: body.length, rejected: [], fixes: { lonFlipped: 0, lonInvalid: 0, zipPadded: 0, nameRestored: 0, spaces: 0 }, conflicts: [] };
    const reject = (line, reason) => report.rejected.push({ line, reason });
    const get = (r, h) => (col.has(h) ? (r[col.get(h)] ?? "") : "");
    const orders = new Map();

    body.forEach((r, idx) => {
      const line = idx + 2; // 1-based, after the header
      if (r.length < header.length - 1) return reject(line, `has ${r.length} fields instead of ${header.length}`);
      const o = {}, item = {};
      for (const [h, [key, type]] of Object.entries(ORDER_FIELDS)) {
        let v = convert(get(r, h), type);
        if (v === undefined && !OPTIONAL.has(h)) return reject(line, `bad value in "${h}": "${get(r, h)}"`);
        o[key] = v === undefined ? "" : v;
      }
      for (const [h, [key, type]] of Object.entries(ITEM_FIELDS)) {
        let v = convert(get(r, h), type);
        if (v === undefined && !OPTIONAL.has(h)) return reject(line, `bad value in "${h}": "${get(r, h)}"`);
        item[key] = v === undefined ? (type === "str" ? "" : 0) : v;
      }
      for (const [key, allowed] of Object.entries(ALLOWED)) {
        if (!allowed.includes(o[key])) return reject(line, `unknown ${key === "status" ? "order status" : key === "mode" ? "shipping mode" : key === "payment" ? "payment type" : "delivery status"} "${o[key]}"`);
      }
      // Cleaning rules (cleaning_log.md, part 1)
      const isUS = US_COUNTRY.has(get(r, "Customer Country").trim()) || !col.has("Customer Country");
      if (isUS && o.lon > 0) { o.lon = -o.lon; report.fixes.lonFlipped++; }
      if (isUS && (o.lon > -60 || o.lon < -180 || o.lat < 15 || o.lat > 72)) { o.lat = null; o.lon = null; report.fixes.lonInvalid++; }
      if (/^\d{1,4}$/.test(o.zipcode)) { o.zipcode = o.zipcode.padStart(5, "0"); report.fixes.zipPadded++; }
      for (const key of ["region", "countryEs", "city", "originCity", "orderState"]) {
        const v = o[key].replace(/ {2,}/g, " ").trim();
        if (v !== o[key]) { o[key] = v; report.fixes.spaces++; }
      }
      if (item.image) {
        const slug = decodeURIComponent(item.image.split("/").pop().replace(/\+/g, " "));
        if (slug !== item.product && slug.startsWith(item.product)) { item.product = slug; report.fixes.nameRestored++; }
      }
      for (const k of ["price", "discount", "total", "profit"]) item[k] = Math.round(item[k] * 100) / 100;
      item._line = line;

      const existing = orders.get(o.id);
      if (!existing) { orders.set(o.id, Object.assign(o, { items: [item], _lines: [line] })); return; }
      const diff = Object.keys(o).find((k) => k !== "items" && String(existing[k]) !== String(o[k]) && !(k === "lat" || k === "lon"));
      if (diff) { existing._conflict = existing._conflict || `"${diff}" differs between its rows`; }
      existing.items.push(item); existing._lines.push(line);
    });

    // An order whose rows disagree on order-level values is rejected as a whole.
    const good = [];
    orders.forEach((o) => {
      if (o._conflict) { report.conflicts.push({ id: o.id, reason: o._conflict, lines: o._lines }); o._lines.forEach((l) => reject(l, `order ${o.id}: ${o._conflict}`)); return; }
      delete o._lines; o.items.forEach((i) => delete i._line);
      good.push(o);
    });
    if (!good.length) throw new Error("No usable rows: every row was rejected. " + (report.rejected[0] ? "First problem: line " + report.rejected[0].line + " " + report.rejected[0].reason + "." : ""));

    // Countries the map can't place
    const unknown = new Map(), offMap = new Map();
    good.forEach((o) => {
      const c = DC.resolveCountry(o.countryEs);
      if (!c) unknown.set(o.countryEs, (unknown.get(o.countryEs) || 0) + 1);
      else if (!c[2]) offMap.set(c[0], (offMap.get(c[0]) || 0) + 1);
    });
    const dates = good.map((o) => { const m = DATE_RE.exec(o.orderDate); return new Date(+m[3], +m[1] - 1, +m[2]); });
    Object.assign(report, {
      rowsLoaded: good.reduce((a, o) => a + o.items.length, 0),
      orders: good.length,
      customers: new Set(good.map((o) => o.customerId)).size,
      products: new Set(good.flatMap((o) => o.items.map((i) => i.productId))).size,
      countries: new Set(good.map((o) => o.countryEs)).size,
      sales: good.reduce((a, o) => a + o.items.reduce((b, i) => b + i.total, 0), 0),
      from: new Date(Math.min(...dates)), to: new Date(Math.max(...dates)),
      unknown: [...unknown.entries()], offMap: [...offMap.entries()],
    });
    return { orders: good, report };
  }

  // ---------- Screen ----------
  let pending = null;

  function mount(view) {
    view.innerHTML = `
      <header class="page-header">
        <div class="page-title">
          <h1 tabindex="-1">Import data</h1>
          <p class="subtitle">Load a DataCo CSV. It replaces the data on every screen until you restore the sample.</p>
        </div>
      </header>
      <section class="stats stats-3" id="import-current" aria-label="Current data"></section>
      <section class="panel panel-pad" aria-labelledby="upload-title">
        <h2 id="upload-title">Choose a file</h2>
        <p class="subtitle">Same columns as the DataCo export (the original file or a sample of it). Up to ${MAX_ROWS.toLocaleString("en-US")} rows.</p>
        <label class="dropzone" id="dropzone">
          <input type="file" id="file-input" accept=".csv,text/csv">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/></svg>
          <strong>Drop a CSV here or click to choose</strong>
          <span>Nothing is replaced until you confirm.</span>
        </label>
        <div id="import-result" aria-live="polite"></div>
      </section>
      <section class="panel panel-pad" aria-labelledby="rules-title">
        <h2 id="rules-title">What happens on import</h2>
        <div class="rules-grid">
          <div>
            <h3>Cleaned automatically</h3>
            <ul class="plain-list">
              <li>US and Puerto Rico store longitudes that are positive get their sign flipped.</li>
              <li>Longitudes that are still impossible (a missing digit) are marked invalid; those orders have no route on the map.</li>
              <li>Zip codes get their leading zeros back (<code>725</code> → <code>00725</code>).</li>
              <li>Product names cut at 45 characters are restored from the image link.</li>
              <li>Double spaces in place names are removed.</li>
            </ul>
          </div>
          <div>
            <h3>Rejected</h3>
            <ul class="plain-list">
              <li>Rows with a missing or unreadable number or date.</li>
              <li>Rows with an unknown delivery status, order status, shipping mode or payment type.</li>
              <li>Whole orders whose rows disagree on order-level values (e.g. two different order dates).</li>
            </ul>
            <h3>Kept as recorded</h3>
            <ul class="plain-list">
              <li>Status contradictions, catalogue oddities and Spanish place names, as in <code>cleaning_log.md</code>.</li>
            </ul>
          </div>
        </div>
        <details class="columns-list">
          <summary>Columns the file needs</summary>
          <p>${Object.keys(ORDER_FIELDS).concat(Object.keys(ITEM_FIELDS)).map((h) => `<code>${esc(h)}</code>${OPTIONAL.has(h) ? " (optional)" : ""}`).join(", ")}. Other columns are ignored.</p>
        </details>
      </section>`;
    renderCurrent();
    const input = $("#file-input"), zone = $("#dropzone");
    input.addEventListener("change", () => { if (input.files[0]) handle(input.files[0]); input.value = ""; });
    ["dragenter", "dragover"].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.add("is-over"); }));
    ["dragleave", "drop"].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.remove("is-over"); }));
    zone.addEventListener("drop", (e) => { const f = e.dataTransfer.files[0]; if (f) handle(f); });
    if (pending) renderReport(pending.report);
  }

  function renderCurrent() {
    const m = DC.metrics(DC.ORDERS);
    const imp = DC.IMPORT;
    $("#import-current").innerHTML =
      DC.statCard({ title: "Current data", subtitle: imp ? "Imported file" : "Bundled sample", icon: "log",
        big: imp ? esc(imp.fileName) : "Sample", unit: "", tone: "hero is-filename",
        pairs: [["Rows", m.items], ["Since", imp ? DC.fmtDate(new Date(imp.importedAt)) : "built in"]] }) +
      DC.statCard({ title: "Orders", subtitle: "In the current data", icon: "box",
        big: m.orders, unit: "orders", pairs: [["Customers", m.customers], ["Net sales", money(m.sales)]] }) +
      `<div class="stat-group card restore-card">
        <div class="stat-head"><h2>Sample data</h2></div>
        <p class="subtitle">${imp ? "Go back to the 100-row sample from dataco_sample_100_clean.csv." : "You are using the 100-row sample. Import a file to replace it."}</p>
        ${imp ? `<button type="button" class="btn" id="restore-sample">Restore sample data</button>` : ""}
      </div>`;
    const restore = $("#restore-sample");
    if (restore) restore.addEventListener("click", () => {
      if (!restore.classList.contains("is-armed")) {
        restore.classList.add("is-armed"); restore.textContent = "Click again to restore";
        setTimeout(() => { if (document.body.contains(restore)) { restore.classList.remove("is-armed"); restore.textContent = "Restore sample data"; } }, 4000);
        return;
      }
      localStorage.removeItem(DC.DATA_KEY);
      DC.resetDecisions();
      sessionStorage.setItem("dataco.flash", "Sample data restored.");
      location.reload();
    });
  }

  function handle(file) {
    const out = $("#import-result");
    out.innerHTML = `<p class="subtitle import-status">Reading ${esc(file.name)}…</p>`;
    readFile(file).then(({ text, encoding }) => {
      pending = build(text, file.name, encoding);
      renderReport(pending.report);
    }).catch((e) => {
      pending = null;
      out.innerHTML = `<p class="notice is-bad-notice">${esc(e.message || String(e))}</p>`;
    });
  }

  function renderReport(r) {
    const f = r.fixes;
    const fixes = [
      [f.lonFlipped, "longitudes sign-flipped"], [f.lonInvalid, "invalid coordinates marked"], [f.zipPadded, "zip codes padded"],
      [f.nameRestored, "product names restored"], [f.spaces, "double spaces removed"],
    ].filter(([n]) => n);
    const grouped = new Map();
    r.rejected.forEach((x) => { const k = x.reason.replace(/"[^"]*"$/, "").replace(/order \d+: /, "order: "); (grouped.get(k) || grouped.set(k, []).get(k)).push(x.line); });
    $("#import-result").innerHTML = `
      <div class="import-report">
        <div class="import-head">
          <div>
            <h3>${esc(r.fileName)}</h3>
            <p class="subtitle">${r.encoding} · ${r.rowsRead.toLocaleString("en-US")} rows read · orders from ${DC.fmtDate(r.from)} to ${DC.fmtDate(r.to)}</p>
          </div>
          <div class="import-actions">
            <button type="button" class="btn btn-ghost" id="import-cancel">Cancel</button>
            <button type="button" class="btn btn-solid btn-approve" id="import-confirm">Replace current data</button>
          </div>
        </div>
        <div class="mini-stats">
          <div><span>Rows loaded</span><b class="num">${r.rowsLoaded.toLocaleString("en-US")}</b></div>
          <div><span>Rows rejected</span><b class="num${r.rejected.length ? " is-bad" : ""}">${r.rejected.length}</b></div>
          <div><span>Orders</span><b class="num">${r.orders.toLocaleString("en-US")}</b></div>
          <div><span>Net sales</span><b class="num">${money(r.sales)}</b></div>
        </div>
        <p class="subtitle import-line">${plural(r.customers, "customer")} · ${plural(r.products, "product")} · ${plural(r.countries, "destination country", "destination countries")}</p>
        ${fixes.length ? `<p class="import-line"><b>Cleaned:</b> ${fixes.map(([n, t]) => `${n} ${t}`).join(", ")}.</p>` : `<p class="import-line"><b>Cleaned:</b> nothing needed fixing.</p>`}
        ${grouped.size ? `<div class="import-line"><b>Rejected:</b><ul class="plain-list">${[...grouped.entries()].slice(0, 8).map(([reason, lines]) => `<li>${plural(lines.length, "row")}: ${esc(reason)} <span class="subtitle">(line ${lines.slice(0, 5).join(", ")}${lines.length > 5 ? "…" : ""})</span></li>`).join("")}</ul></div>` : ""}
        ${r.unknown.length ? `<p class="import-line is-bad"><b>Unknown countries</b> (kept, but not on the map): ${r.unknown.map(([n, c]) => `${esc(n)} (${c})`).join(", ")}</p>` : ""}
        ${r.offMap.length ? `<p class="import-line"><b>Too small for the world map</b> (kept, no bubble): ${r.offMap.map(([n, c]) => `${esc(n)} (${c})`).join(", ")}</p>` : ""}
        <p class="dialog-fine">Replacing the data also clears the Exceptions decisions and audit log, because they belong to the old orders.</p>
      </div>`;
    $("#import-cancel").addEventListener("click", () => { pending = null; $("#import-result").innerHTML = ""; $("#file-input").focus(); });
    $("#import-confirm").addEventListener("click", confirmImport);
    $("#import-confirm").focus();
  }

  function confirmImport() {
    const { orders, report } = pending;
    const payload = JSON.stringify({ meta: { fileName: report.fileName, importedAt: new Date().toISOString(), rows: report.rowsLoaded, encoding: report.encoding }, orders });
    try {
      localStorage.setItem(DC.DATA_KEY, payload);
    } catch (e) {
      $("#import-result").insertAdjacentHTML("afterbegin", `<p class="notice is-bad-notice">The browser couldn't store this file (about ${(payload.length / 1048576).toFixed(1)} MB). Try a smaller file; the real website loads large files into the database.</p>`);
      return;
    }
    DC.resetDecisions();
    pending = null;
    sessionStorage.setItem("dataco.flash", `Imported ${report.fileName}: ${plural(report.orders, "order")}, ${plural(report.rowsLoaded, "row")}.`);
    location.hash = "#/overview";
    location.reload();
  }

  DC.importCsvText = build; // exposed for testing
  DC.screens = DC.screens || {};
  DC.screens.import = { title: "Import data", mount, update: renderCurrent };
})(window.DC);
