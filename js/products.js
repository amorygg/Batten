/* Products screen: what sells, what it earns, and how much discount it took. */
(function (DC) {
  "use strict";
  const { $, $$, esc, money, pct, plural, bindTip, ttRow } = DC;

  const SORTS = {
    sales: { label: "Net sales", fn: (a, b) => b.sales - a.sales },
    profit: { label: "Profit", fn: (a, b) => b.profit - a.profit },
    margin: { label: "Margin", fn: (a, b) => b.margin - a.margin },
    units: { label: "Units sold", fn: (a, b) => b.units - a.units },
    discount: { label: "Discount rate", fn: (a, b) => b.discountRate - a.discountRate },
  };
  const state = { dept: "all", sort: "sales" };
  const initials = (name) => name.replace(/[^A-Za-z0-9 ]/g, "").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  const pct1 = (v) => (v * 100).toFixed(1) + "%";

  function mount(view) {
    view.innerHTML = `
      <header class="page-header">
        <div class="page-title">
          <h1 tabindex="-1">Products</h1>
          <p class="subtitle">What sells, what it earns, and how much discount it took</p>
        </div>
        <div class="filters"><div id="product-sort"></div></div>
      </header>
      <section class="stats" aria-label="Product figures" id="product-stats"></section>
      <section class="charts charts-2" aria-label="Product charts">
        <article class="chart-card" id="chart-cat-profit"></article>
        <article class="chart-card" id="chart-discount"></article>
      </section>
      <section class="panel" aria-labelledby="product-table-title">
        <div class="panel-head panel-pad">
          <div>
            <h2 id="product-table-title">All products</h2>
            <p class="subtitle" id="product-sub"></p>
          </div>
          <div class="tabs tabs-wrap" role="tablist" aria-label="Department" id="dept-tabs"></div>
        </div>
        <div id="product-table" role="tabpanel"></div>
      </section>
      <p class="page-foot">Product images: the <code>Product Image</code> links point to a domain that no longer exists, so each product shows its initials instead.</p>`;
    DC.dropdown($("#product-sort"), {
      label: "Sort products", value: state.sort, align: "right",
      options: Object.entries(SORTS).map(([value, s]) => ({ value, label: "Sort: " + s.label })),
      onChange: (v) => { state.sort = v; render(); },
    });
    render();
  }

  function renderStats() {
    const P = DC.PRODUCTS;
    const sum = (k) => P.reduce((a, p) => a + p[k], 0);
    const sales = sum("sales"), profit = sum("profit"), gross = sum("gross"), discount = sum("discount"), units = sum("units");
    const loss = P.filter((p) => p.profit < 0).length;
    $("#product-stats").innerHTML =
      DC.statCard({ title: "Catalogue", subtitle: "Products sold in the sample", icon: "box", tone: "hero",
        big: P.length, unit: "products",
        pairs: [["Categories", new Set(P.map((p) => p.category)).size], ["Departments", new Set(P.map((p) => p.department)).size]] }) +
      DC.statCard({ title: "Units sold", subtitle: "Quantity over all order lines", icon: "truck",
        big: units, unit: "units",
        pairs: [["Order lines", sum("lines")], ["Net per unit", money(sales / units)]] }) +
      DC.statCard({ title: "Discounts", subtitle: "Given off list price", icon: "wallet",
        big: money(discount),
        pairs: [["Avg rate", pct1(discount / gross)], ["Gross sales", money(gross)]] }) +
      DC.statCard({ title: "Margin", subtitle: "Profit ÷ net sales", icon: "log", tone: loss ? "alert" : "",
        big: pct1(profit / sales),
        pairs: [["Profit", money(profit), profit < 0], ["Loss-making", loss, loss > 0]] });
  }

  function chartHead(card, title, subtitle) {
    card.innerHTML = `<div class="chart-head"><div><h2>${title}</h2><p class="subtitle">${subtitle}</p></div></div><div class="chart-body"></div>`;
    return $(".chart-body", card);
  }

  // Diverging bars around zero: profit can be negative.
  function renderCategoryProfit() {
    const map = new Map();
    DC.PRODUCTS.forEach((p) => {
      const c = map.get(p.category) || { name: p.category, department: p.department, profit: 0, sales: 0 };
      c.profit += p.profit; c.sales += p.sales; map.set(p.category, c);
    });
    const data = [...map.values()].sort((a, b) => b.profit - a.profit);
    const maxPos = Math.max(0, ...data.map((d) => d.profit));
    const maxNeg = Math.max(0, ...data.map((d) => -d.profit));
    const span = maxPos + maxNeg || 1;
    const zero = (maxNeg / span) * 100;
    const body = chartHead($("#chart-cat-profit"), "Profit by category", "Sum of item profit; red bars lose money");
    body.innerHTML = `<div class="bars">${data.map((d, i) => {
      const w = (Math.abs(d.profit) / span) * 100;
      const left = d.profit >= 0 ? zero : zero - w;
      return `<div class="bar-row" data-i="${i}" tabindex="0" aria-label="${esc(d.name)}: profit ${money(d.profit)}">
        <span class="bar-label">${esc(d.name)}</span>
        <span class="bar-track div-track"><span class="div-zero" style="left:${zero}%"></span><span class="bar-fill div-fill" style="left:${left}%; width:${w}%; background:${d.profit < 0 ? "var(--late)" : "var(--navy)"}"></span></span>
        <span class="bar-value${d.profit < 0 ? " is-bad" : ""}">${money(d.profit)}</span>
      </div>`; }).join("")}</div>
      <p class="chart-note">Shop By Sport loses money because of one toddler running shoe sold at a loss.</p>`;
    $$(".bar-row", body).forEach((row) => {
      const d = data[+row.dataset.i];
      bindTip(row, () => `<strong>${esc(d.name)}</strong>` + ttRow("Department", esc(d.department)) + ttRow("Net sales", money(d.sales)) + ttRow("Profit", money(d.profit)) + ttRow("Margin", pct1(d.sales ? d.profit / d.sales : 0)));
    });
    // Only show the note when it is true for the data on screen.
    const shop = data.find((d) => d.name === "Shop By Sport");
    if (!shop || shop.profit >= 0) $(".chart-note", body).remove();
  }

  function renderDiscount() {
    const data = DC.PRODUCTS.slice().sort((a, b) => b.discountRate - a.discountRate);
    const max = Math.max(...data.map((d) => d.discountRate)) || 1;
    const body = chartHead($("#chart-discount"), "Discount rate by product", "Discount ÷ list-price value of the units sold");
    body.innerHTML = `<div class="bars">${data.map((d, i) => `
      <div class="bar-row bar-row-wide" data-i="${i}" tabindex="0" aria-label="${esc(d.name)}: ${pct1(d.discountRate)} discount">
        <span class="bar-label" title="${esc(d.name)}">${esc(d.name)}</span>
        <span class="bar-track"><span class="bar-fill" style="width:${(d.discountRate / max) * 100}%; background: var(--sky)"></span></span>
        <span class="bar-value">${pct1(d.discountRate)}</span>
      </div>`).join("")}</div>`;
    $$(".bar-row", body).forEach((row) => {
      const d = data[+row.dataset.i];
      bindTip(row, () => `<strong>${esc(d.name)}</strong>` + ttRow("Discount", money(d.discount, 2)) + ttRow("List value", money(d.gross, 2)) + ttRow("Margin", pct1(d.margin)));
    });
  }

  function renderTable() {
    const depts = [...new Set(DC.PRODUCTS.map((p) => p.department))].sort();
    const tabs = [["all", "All", DC.PRODUCTS.length]].concat(depts.map((d) => [d, d, DC.PRODUCTS.filter((p) => p.department === d).length]));
    const tabsEl = $("#dept-tabs");
    tabsEl.innerHTML = tabs.map(([key, label, n]) =>
      `<button type="button" role="tab" class="tab" data-d="${esc(key)}" aria-selected="${state.dept === key}" tabindex="${state.dept === key ? 0 : -1}">${esc(label)}<span class="count">${n}</span></button>`).join("");
    $$(".tab", tabsEl).forEach((b, i) => {
      b.addEventListener("click", () => { state.dept = b.dataset.d; render(); $$(".tab", tabsEl)[i].focus(); });
      b.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        const j = (i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
        state.dept = tabs[j][0]; render(); $$(".tab", tabsEl)[j].focus();
      });
    });
    const rows = DC.PRODUCTS.filter((p) => state.dept === "all" || p.department === state.dept).sort(SORTS[state.sort].fn);
    $("#product-sub").textContent = `${plural(rows.length, "product")} · sorted by ${SORTS[state.sort].label.toLowerCase()}`;
    const maxMargin = Math.max(...DC.PRODUCTS.map((p) => Math.abs(p.margin))) || 1;
    $("#product-table").innerHTML = `
      <div class="table-scroll"><table class="queue-table product-table">
        <thead><tr><th>Product</th><th class="n">Price</th><th class="n">Units</th><th class="n">Net sales</th><th class="n">Discount</th><th class="n">Profit</th><th>Margin</th></tr></thead>
        <tbody>${rows.map((p) => `
          <tr>
            <td data-label="Product"><span class="product-cell"><span class="thumb" aria-hidden="true">${initials(p.name)}</span><span>${esc(p.name)}<small>${esc(p.category)} · ${esc(p.department)} · ${plural(p.orders.size, "order")}</small></span></span></td>
            <td data-label="Price" class="n">${money(p.price, 2)}</td>
            <td data-label="Units" class="n">${p.units}</td>
            <td data-label="Net sales" class="n">${money(p.sales)}</td>
            <td data-label="Discount" class="n">${money(p.discount)}<small>${pct1(p.discountRate)}</small></td>
            <td data-label="Profit" class="n${p.profit < 0 ? " is-bad" : ""}">${money(p.profit)}</td>
            <td data-label="Margin"><span class="margin-cell"><span class="bar-track"><span class="bar-fill" style="width:${(Math.abs(p.margin) / maxMargin) * 100}%; background:${p.margin < 0 ? "var(--late)" : "var(--navy)"}"></span></span><b class="num${p.margin < 0 ? " is-bad" : ""}">${pct1(p.margin)}</b>${p.profit < 0 ? `<span class="flag flag-loss">Loss</span>` : ""}</span></td>
          </tr>`).join("")}
        </tbody>
      </table></div>`;
  }

  function render() {
    renderStats();
    renderCategoryProfit();
    renderDiscount();
    renderTable();
  }

  DC.screens = DC.screens || {};
  DC.screens.products = { title: "Products", mount, update: render };
})(window.DC);
