/* Shipments screen (plan 6.2): every order, with search, filters, sortable columns and CSV export. */
(function (DC) {
  "use strict";
  const { $, $$, esc, money, pct, signed, plural } = DC;

  const OUTCOMES = ["late", "ontime", "early", "canceled"];
  const COLUMNS = [
    { key: "id", label: "Order", sort: (o) => o.date.getTime() },
    { key: "customer", label: "Customer", sort: (o) => o.customer.toLowerCase() },
    { key: "route", label: "Route", sort: (o) => o.country + o.cityEn },
    { key: "mode", label: "Mode", sort: (o) => DC.MODES.indexOf(o.mode) },
    { key: "delivery", label: "Delivery", sort: (o) => (o.shipped ? o.delay : -99) },
    { key: "status", label: "Order status", sort: (o) => DC.STATUS_LABEL[o.status] },
    { key: "total", label: "Total", sort: (o) => o.total, num: true },
    { key: "profit", label: "Profit", sort: (o) => o.profit, num: true },
  ];
  const state = { q: "", outcome: "all", mode: "all", market: "all", sortKey: "id", dir: -1 };

  function filtered(except) {
    const q = state.q.trim().toLowerCase().replace(/^#/, "");
    return DC.ORDERS.filter((o) =>
      (except === "outcome" || state.outcome === "all" || o.outcome === state.outcome) &&
      (except === "mode" || state.mode === "all" || o.mode === state.mode) &&
      (except === "market" || state.market === "all" || o.market === state.market) &&
      (!q || String(o.id).includes(q) || o.customer.toLowerCase().includes(q) ||
        o.country.toLowerCase().includes(q) || o.cityEn.toLowerCase().includes(q) || o.countryEs.toLowerCase().includes(q)));
  }

  let dd = {};
  function mount(view) {
    view.innerHTML = `
      <header class="page-header">
        <div class="page-title">
          <h1 tabindex="-1">Shipments</h1>
          <p class="subtitle">Every order in the database, with its route, service level and outcome</p>
        </div>
        <div class="filters"><button type="button" class="btn" id="export-csv">
          <svg viewBox="0 0 16 16" aria-hidden="true" class="btn-icon"><path d="M8 2.5v8M4.5 7 8 10.5 11.5 7M3 13.5h10"/></svg>
          Download CSV</button></div>
      </header>
      <section class="stats" aria-label="Figures for the filtered orders" id="ship-stats"></section>
      <section class="panel" aria-labelledby="ship-title">
        <div class="panel-head panel-pad">
          <div>
            <h2 id="ship-title">Orders</h2>
            <p class="subtitle" id="ship-sub" aria-live="polite"></p>
          </div>
          <div class="table-tools">
            <label class="search">
              <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg>
              <span class="visually-hidden">Search orders</span>
              <input type="search" id="ship-search" placeholder="Order, customer, country" autocomplete="off">
            </label>
            <div id="f-outcome"></div><div id="f-mode"></div><div id="f-market"></div>
            <button type="button" class="btn btn-ghost" id="clear-filters" hidden>Clear filters</button>
          </div>
        </div>
        <div id="ship-table"></div>
      </section>`;

    const search = $("#ship-search");
    search.value = state.q;
    search.addEventListener("input", () => { state.q = search.value; update(); });
    dd.outcome = DC.dropdown($("#f-outcome"), { label: "Delivery outcome", value: state.outcome, options: [], onChange: (v) => { state.outcome = v; update(); } });
    dd.mode = DC.dropdown($("#f-mode"), { label: "Shipping mode", value: state.mode, options: [], onChange: (v) => { state.mode = v; update(); } });
    dd.market = DC.dropdown($("#f-market"), { label: "Market", value: state.market, options: [], onChange: (v) => { state.market = v; update(); } });
    $("#clear-filters").addEventListener("click", () => {
      Object.assign(state, { q: "", outcome: "all", mode: "all", market: "all" });
      search.value = "";
      ["outcome", "mode", "market"].forEach((k) => dd[k].setValue("all"));
      update(); search.focus();
    });
    $("#export-csv").addEventListener("click", exportCsv);
    update();
  }

  // Filter options show how many orders each choice would give, given the other filters.
  function refreshOptions() {
    const count = (except, fn) => filtered(except).filter(fn).length;
    dd.outcome.setOptions([{ value: "all", label: "All outcomes", meta: filtered("outcome").length }]
      .concat(OUTCOMES.map((k) => ({ value: k, label: DC.OUTCOME[k].label, meta: count("outcome", (o) => o.outcome === k) }))));
    dd.mode.setOptions([{ value: "all", label: "All modes", meta: filtered("mode").length }]
      .concat(DC.MODES.map((m) => ({ value: m, label: m, meta: count("mode", (o) => o.mode === m) }))));
    const markets = [...new Set(DC.ORDERS.map((o) => o.market))].sort();
    dd.market.setOptions([{ value: "all", label: "All markets", meta: filtered("market").length }]
      .concat(markets.map((m) => ({ value: m, label: m, meta: count("market", (o) => o.market === m) }))));
  }

  function renderStats(list) {
    const m = DC.metrics(list);
    $("#ship-stats").innerHTML =
      DC.statCard({ title: "Orders", subtitle: "Matching the filters", icon: "box", tone: "hero",
        big: m.orders, unit: m.orders === 1 ? "order" : "orders",
        pairs: [["Items", m.items], ["Customers", m.customers]] }) +
      DC.statCard({ title: "Delivery", subtitle: "On time or early", icon: "truck",
        big: m.onTime === null ? "–" : pct(m.onTime), unit: m.shipped ? `of ${m.shipped} shipped` : "",
        pairs: [["Late", m.late, m.late > 0], ["Avg vs plan", m.avgVsPlan === null ? "–" : signed(m.avgVsPlan) + " d"]] }) +
      DC.statCard({ title: "Revenue", subtitle: "Net sales, after discount", icon: "wallet",
        big: money(m.sales),
        pairs: [["Profit", money(m.profit), m.profit < 0], ["Loss orders", m.lossOrders, m.lossOrders > 0]] }) +
      DC.statCard({ title: "Exceptions", subtitle: "Awaiting decision", icon: "alert", tone: m.awaiting ? "alert" : "",
        big: m.awaiting, unit: m.awaiting === 1 ? "order" : "orders",
        link: { href: "#/exceptions", label: "Open queue" },
        pairs: [["Fraud", m.fraud, m.fraud > 0], ["Payment", m.payment], ["On hold", m.onHold]] });
  }

  function renderTable(list) {
    const col = COLUMNS.find((c) => c.key === state.sortKey);
    const rows = list.slice().sort((a, b) => {
      const x = col.sort(a), y = col.sort(b);
      return (x < y ? -1 : x > y ? 1 : 0) * state.dir || b.date - a.date;
    });
    const active = state.q || state.outcome !== "all" || state.mode !== "all" || state.market !== "all";
    $("#clear-filters").hidden = !active;
    $("#ship-sub").textContent = `${plural(rows.length, "order")} of ${DC.ORDERS.length} · sorted by ${col.label.toLowerCase()} ${state.dir < 0 ? "(high to low)" : "(low to high)"}`;
    const body = $("#ship-table");
    if (!rows.length) {
      body.innerHTML = `<p class="empty empty-pad">No orders match these filters. Change the search or clear the filters.</p>`;
      return;
    }
    body.innerHTML = `
      <div class="table-scroll"><table class="queue-table ship-table">
        <thead><tr>${COLUMNS.map((c) => {
          const on = c.key === state.sortKey;
          return `<th class="${c.num ? "n" : ""}" aria-sort="${on ? (state.dir < 0 ? "descending" : "ascending") : "none"}">
            <button type="button" class="sort-button" data-sort="${c.key}">${c.label}<span class="sort-mark" aria-hidden="true">${on ? (state.dir < 0 ? "↓" : "↑") : "↕"}</span></button></th>`;
        }).join("")}</tr></thead>
        <tbody>${rows.map((o) => `
          <tr>
            <td data-label="Order"><button type="button" class="link-button" data-open="${o.id}">#${o.id}</button><small>${DC.fmtDate(o.date)}</small></td>
            <td data-label="Customer"><button type="button" class="plain-link" data-customer="${o.customerId}">${esc(o.customer)}</button><small>${esc(o.segment)} · ${esc(DC.titleCase(o.payment))}</small></td>
            <td data-label="Route" class="route-cell route-cell-always"><span>${DC.ICON[o.transport]}${esc(DC.routeText(o))}</span><small>${esc(o.market)} · ${o.transport === "air" ? "Air" : "Truck"} (assumed)</small></td>
            <td data-label="Mode">${esc(o.mode)}<small>Planned ${o.plannedDays} d, actual ${o.realDays} d</small></td>
            <td data-label="Delivery">${DC.statusPill(o)}${o.shipped && o.delay > 0 ? `<small class="is-bad">+${plural(o.delay, "day")}</small>` : o.shipped && o.delay < 0 ? `<small>${plural(-o.delay, "day")} early</small>` : ""}</td>
            <td data-label="Order status">${DC.STATUS_LABEL[o.status]}${DC.isAwaiting(o) ? `<small><span class="flag">Awaiting decision</span></small>` : ""}</td>
            <td data-label="Total" class="n">${money(o.total)}<small>${plural(o.items.length, "item")}</small></td>
            <td data-label="Profit" class="n${o.profit < 0 ? " is-bad" : ""}">${money(o.profit)}</td>
          </tr>`).join("")}
        </tbody>
      </table></div>`;
    $$("[data-sort]", body).forEach((b) => b.addEventListener("click", () => {
      const key = b.dataset.sort;
      if (state.sortKey === key) state.dir = -state.dir;
      else { state.sortKey = key; state.dir = COLUMNS.find((c) => c.key === key).num || key === "id" || key === "delivery" ? -1 : 1; }
      update();
      $(`[data-sort="${key}"]`).focus();
    }));
    $$("[data-open]", body).forEach((b) => b.addEventListener("click", () => DC.openDrawer(+b.dataset.open, b)));
    $$("[data-customer]", body).forEach((b) => b.addEventListener("click", () => DC.openCustomer(+b.dataset.customer, b)));
  }

  // One row per order with the columns shown on screen; values quoted where needed.
  function exportCsv() {
    const list = filtered();
    const cell = (v) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const head = ["order_id", "order_date", "customer_id", "customer", "segment", "payment_type", "origin", "destination_city", "destination_country", "market", "shipping_mode", "planned_days", "real_days", "delivery_status", "order_status", "items", "net_sales", "profit"];
    const lines = list.map((o) => [o.id, o.orderDate, o.customerId, o.customer, o.segment, o.payment, o.origin, o.cityEn, o.country, o.market, o.mode, o.plannedDays, o.realDays, o.delivery, o.status, o.items.length, o.total.toFixed(2), o.profit.toFixed(2)].map(cell).join(","));
    const blob = new Blob([[head.join(",")].concat(lines).join("\n") + "\n"], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "dataco_shipments.csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    DC.toast(`Downloaded ${plural(list.length, "order")} as dataco_shipments.csv.`, "good");
  }

  function update() {
    const list = filtered();
    refreshOptions();
    renderStats(list);
    renderTable(list);
  }

  DC.screens = DC.screens || {};
  DC.screens.shipments = { title: "Shipments", mount, update };
})(window.DC);
