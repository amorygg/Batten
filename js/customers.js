/* Customers screen: who orders, where they are registered, and how their deliveries go. */
(function (DC) {
  "use strict";
  const { $, $$, esc, money, pct, plural, bindTip, ttRow } = DC;

  const SORTS = {
    sales: { label: "Net sales", fn: (a, b) => b.m.sales - a.m.sales },
    orders: { label: "Orders", fn: (a, b) => b.m.orders - a.m.orders || b.m.sales - a.m.sales },
    late: { label: "Late orders", fn: (a, b) => b.m.late - a.m.late || b.m.orders - a.m.orders },
    recent: { label: "Last order", fn: (a, b) => b.last - a.last },
  };
  const state = { segment: "all", sort: "sales", q: "" };
  const rows = () => DC.CUSTOMERS.map((c) => ({ c, m: DC.metrics(c.orders), last: Math.max(...c.orders.map((o) => o.date)) }));

  function mount(view) {
    view.innerHTML = `
      <header class="page-header">
        <div class="page-title">
          <h1 tabindex="-1">Customers</h1>
          <p class="subtitle">Who orders, where they are registered, and how their deliveries go</p>
        </div>
        <div class="filters"><div id="customer-sort"></div></div>
      </header>
      <section class="stats" aria-label="Customer figures" id="customer-stats"></section>
      <section class="charts charts-2" aria-label="Customer charts">
        <article class="chart-card" id="chart-segment"></article>
        <article class="chart-card" id="chart-payment"></article>
      </section>
      <section class="panel" aria-labelledby="customer-table-title">
        <div class="panel-head panel-pad">
          <div>
            <h2 id="customer-table-title">All customers</h2>
            <p class="subtitle" id="customer-sub"></p>
          </div>
          <div class="table-tools">
            <label class="search">
              <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg>
              <span class="visually-hidden">Search customers</span>
              <input type="search" id="customer-search" placeholder="Search name, ID or city" autocomplete="off">
            </label>
            <div class="tabs tabs-wrap" role="tablist" aria-label="Segment" id="segment-tabs"></div>
          </div>
        </div>
        <div id="customer-table" role="tabpanel"></div>
      </section>`;
    DC.dropdown($("#customer-sort"), {
      label: "Sort customers", value: state.sort, align: "right",
      options: Object.entries(SORTS).map(([value, s]) => ({ value, label: "Sort: " + s.label })),
      onChange: (v) => { state.sort = v; renderTable(); },
    });
    const search = $("#customer-search");
    search.value = state.q;
    search.addEventListener("input", () => { state.q = search.value; renderTable(); });
    render();
  }

  function renderStats() {
    const R = rows();
    const repeat = R.filter((r) => r.m.orders > 1).length;
    const withLate = R.filter((r) => r.m.late > 0).length;
    const allLate = R.filter((r) => r.m.shipped > 0 && r.m.late === r.m.shipped).length;
    const waiting = R.filter((r) => r.m.awaiting > 0);
    const sales = R.reduce((a, r) => a + r.m.sales, 0);
    const orders = R.reduce((a, r) => a + r.m.orders, 0);
    $("#customer-stats").innerHTML =
      DC.statCard({ title: "Customers", subtitle: "Distinct customer IDs", icon: "box", tone: "hero",
        big: R.length, unit: "customers",
        pairs: [["Repeat", repeat], ["Avg orders", (orders / R.length).toFixed(1)]] }) +
      DC.statCard({ title: "Value", subtitle: "Net sales per customer", icon: "wallet",
        big: money(sales / R.length),
        pairs: [["Highest", money(Math.max(...R.map((r) => r.m.sales)))], ["Lowest", money(Math.min(...R.map((r) => r.m.sales)))]] }) +
      DC.statCard({ title: "Delivery", subtitle: "Customers with a late order", icon: "truck", tone: withLate ? "alert" : "",
        big: withLate, unit: `of ${R.length}`,
        pairs: [["Every order late", allLate, allLate > 0], ["Never late", R.length - withLate]] }) +
      DC.statCard({ title: "Waiting", subtitle: "Customers with an order in the queue", icon: "alert",
        big: waiting.length, unit: waiting.length === 1 ? "customer" : "customers",
        link: { href: "#/exceptions", label: "Open queue" },
        pairs: [["Orders waiting", waiting.reduce((a, r) => a + r.m.awaiting, 0)], ["Value", money(waiting.reduce((a, r) => a + r.c.orders.filter(DC.isAwaiting).reduce((b, o) => b + o.total, 0), 0))]] });
  }

  function barList(cardId, title, subtitle, data, valueFmt, tip, color) {
    const card = $("#" + cardId);
    card.innerHTML = `<div class="chart-head"><div><h2>${title}</h2><p class="subtitle">${subtitle}</p></div></div><div class="chart-body"></div>`;
    const body = $(".chart-body", card);
    const max = Math.max(...data.map((d) => d.value)) || 1;
    body.innerHTML = `<div class="bars">${data.map((d, i) => `
      <div class="bar-row" data-i="${i}" tabindex="0" aria-label="${esc(d.label)}: ${valueFmt(d)}">
        <span class="bar-label">${esc(d.label)}</span>
        <span class="bar-track"><span class="bar-fill" style="width:${(d.value / max) * 100}%; background:${color}"></span></span>
        <span class="bar-value">${valueFmt(d)}</span>
      </div>`).join("")}</div>`;
    $$(".bar-row", body).forEach((row) => { const d = data[+row.dataset.i]; bindTip(row, () => tip(d)); });
    return body;
  }

  function renderCharts() {
    const R = rows();
    const segs = [...new Set(R.map((r) => r.c.segment))].map((s) => {
      const list = R.filter((r) => r.c.segment === s);
      return { label: s, value: list.reduce((a, r) => a + r.m.sales, 0), customers: list.length, orders: list.reduce((a, r) => a + r.m.orders, 0) };
    }).sort((a, b) => b.value - a.value);
    barList("chart-segment", "Net sales by segment", "Customer Segment column; bars show net sales", segs,
      (d) => money(d.value),
      (d) => `<strong>${esc(d.label)}</strong>` + ttRow("Customers", d.customers) + ttRow("Orders", d.orders) + ttRow("Net sales", money(d.value)), "var(--navy)")
      .insertAdjacentHTML("beforeend", `<p class="chart-note">${segs.map((d) => `${esc(d.label)}: ${plural(d.customers, "customer")}, ${plural(d.orders, "order")}`).join(" · ")}</p>`);

    const types = ["DEBIT", "TRANSFER", "PAYMENT", "CASH"].map((t) => {
      const list = DC.ORDERS.filter((o) => o.payment === t);
      return { label: DC.titleCase(t), value: list.length, awaiting: list.filter(DC.isAwaiting).length, fraud: list.filter((o) => o.sourceStatus === "SUSPECTED_FRAUD").length };
    }).filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
    barList("chart-payment", "Orders by payment type", "Type column: how each order was paid", types,
      (d) => plural(d.value, "order"),
      (d) => `<strong>${esc(d.label)}</strong>` + ttRow("Orders", d.value) + ttRow("In queue now", d.awaiting) + ttRow("Flagged as fraud (source)", d.fraud), "var(--sky)")
      .insertAdjacentHTML("beforeend", `<p class="chart-note">Every order paid by type "Payment" is in the queue as pending payment or payment review in the source data.</p>`);
  }

  function renderTable() {
    const all = rows();
    const segs = [...new Set(all.map((r) => r.c.segment))].sort();
    const tabs = [["all", "All"]].concat(segs.map((s) => [s, s]));
    const tabsEl = $("#segment-tabs");
    tabsEl.innerHTML = tabs.map(([key, label]) => {
      const n = key === "all" ? all.length : all.filter((r) => r.c.segment === key).length;
      return `<button type="button" role="tab" class="tab" data-s="${esc(key)}" aria-selected="${state.segment === key}" tabindex="${state.segment === key ? 0 : -1}">${esc(label)}<span class="count">${n}</span></button>`;
    }).join("");
    $$(".tab", tabsEl).forEach((b, i) => {
      b.addEventListener("click", () => { state.segment = b.dataset.s; renderTable(); $$(".tab", tabsEl)[i].focus(); });
      b.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        const j = (i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
        state.segment = tabs[j][0]; renderTable(); $$(".tab", tabsEl)[j].focus();
      });
    });
    const q = state.q.trim().toLowerCase();
    const list = all
      .filter((r) => state.segment === "all" || r.c.segment === state.segment)
      .filter((r) => !q || r.c.name.toLowerCase().includes(q) || String(r.c.id).includes(q) || r.c.origin.toLowerCase().includes(q))
      .sort(SORTS[state.sort].fn);
    $("#customer-sub").textContent = `${plural(list.length, "customer")} · sorted by ${SORTS[state.sort].label.toLowerCase()}`;
    const body = $("#customer-table");
    if (!list.length) {
      body.innerHTML = `<p class="empty empty-pad">No customers match "${esc(state.q)}". Try a name, a customer ID or a city.</p>`;
      return;
    }
    body.innerHTML = `
      <div class="table-scroll"><table class="queue-table customer-table">
        <thead><tr><th>Customer</th><th>Registered location</th><th class="n">Orders</th><th class="n">Net sales</th><th class="n">Profit</th><th>Late</th><th>Last order</th></tr></thead>
        <tbody>${list.map(({ c, m, last }) => `
          <tr>
            <td data-label="Customer"><button type="button" class="link-button" data-customer="${c.id}">${esc(c.name)}</button><small>ID ${c.id} · ${esc(c.segment)}</small></td>
            <td data-label="Registered location">${esc(c.origin)}<small>${esc(c.street)}</small></td>
            <td data-label="Orders" class="n">${m.orders}<small>${plural(m.items, "item")}</small></td>
            <td data-label="Net sales" class="n">${money(m.sales)}</td>
            <td data-label="Profit" class="n${m.profit < 0 ? " is-bad" : ""}">${money(m.profit)}</td>
            <td data-label="Late">${m.shipped ? `<span class="${m.late ? "is-bad" : ""}"><b class="num">${m.late}</b> of ${m.shipped} shipped</span>` : `<span class="subtitle">none shipped</span>`}${m.awaiting ? `<small><span class="flag">${plural(m.awaiting, "order")} waiting</span></small>` : ""}</td>
            <td data-label="Last order" class="nowrap">${DC.fmtDate(new Date(last))}</td>
          </tr>`).join("")}
        </tbody>
      </table></div>`;
    $$("[data-customer]", body).forEach((b) => b.addEventListener("click", () => DC.openCustomer(+b.dataset.customer, b)));
  }

  function render() {
    renderStats();
    renderCharts();
    renderTable();
  }

  DC.screens = DC.screens || {};
  DC.screens.customers = { title: "Customers", mount, update: render };
})(window.DC);
