/* DataCo Control Tower: overview screen.
   Data: window.DATACO_ORDERS (tools/build_data.py), window.WORLD_MAP (tools/map/build_map.mjs).
   Metric definitions follow dashboard_plan.md section 9. */
(function () {
  "use strict";

  // ---------- Lookups ----------
  // Order Country is in Spanish: name -> English, world-atlas id, centre [lon, lat].
  const COUNTRIES = {
    "Alemania": ["Germany", "276", [10.4, 51.2]],
    "Arabia Saudí": ["Saudi Arabia", "682", [45.0, 24.0]],
    "Argentina": ["Argentina", "032", [-64.0, -34.0]],
    "Australia": ["Australia", "036", [134.0, -25.5]],
    "Austria": ["Austria", "040", [14.5, 47.5]],
    "Bielorrusia": ["Belarus", "112", [28.0, 53.5]],
    "China": ["China", "156", [104.0, 35.0]],
    "Egipto": ["Egypt", "818", [30.0, 26.5]],
    "Estados Unidos": ["United States", "840", [-98.0, 39.0]],
    "Francia": ["France", "250", [2.5, 46.5]],
    "Ghana": ["Ghana", "288", [-1.0, 7.9]],
    "Indonesia": ["Indonesia", "360", [117.0, -2.5]],
    "Kazajistán": ["Kazakhstan", "398", [67.0, 48.0]],
    "México": ["Mexico", "484", [-102.0, 23.5]],
    "Nueva Zelanda": ["New Zealand", "554", [172.5, -41.5]],
    "Panamá": ["Panama", "591", [-80.0, 8.6]],
    "Portugal": ["Portugal", "620", [-8.2, 39.6]],
    "Reino Unido": ["United Kingdom", "826", [-2.0, 53.0]],
    "República Democrática del Congo": ["DR Congo", "180", [23.6, -2.9]],
    "República Dominicana": ["Dominican Republic", "214", [-70.4, 18.8]],
    "Senegal": ["Senegal", "686", [-14.5, 14.4]],
    "SudAfrica": ["South Africa", "710", [24.0, -29.0]],
  };
  const CITY_EN = { "Viena": "Vienna", "Yakarta": "Jakarta", "Berlín": "Berlin", "Gómel": "Gomel" };
  // Assumed transport rule (plan 10.2): truck only from the US mainland to a destination reachable by land.
  const TRUCK_COUNTRIES = new Set(["United States", "Canada", "Mexico", "Guatemala", "Belize", "Honduras", "El Salvador", "Nicaragua", "Costa Rica", "Panama"]);
  const ISLAND_STATES = new Set(["PR", "HI"]);
  const AWAITING = { SUSPECTED_FRAUD: "Fraud check", PAYMENT_REVIEW: "Payment review", PENDING_PAYMENT: "Pending payment", ON_HOLD: "On hold" };
  const STATUS_LABEL = {
    SUSPECTED_FRAUD: "Suspected fraud", PAYMENT_REVIEW: "Payment review", PENDING_PAYMENT: "Pending payment",
    ON_HOLD: "On hold", COMPLETE: "Complete", CLOSED: "Closed", PROCESSING: "Processing", PENDING: "Pending", CANCELED: "Canceled",
  };
  const OUTCOME = {
    late: { label: "Late", color: "var(--late)", hex: "#E5484D" },
    ontime: { label: "On time", color: "var(--navy)", hex: "#2F4CB3" },
    early: { label: "Early", color: "var(--sky)", hex: "#6C94F0" },
    canceled: { label: "Canceled", color: "var(--ink-3)", hex: "#A0A7B4" },
  };
  const OUTCOME_FROM_STATUS = { "Late delivery": "late", "Shipping on time": "ontime", "Advance shipping": "early", "Shipping canceled": "canceled" };
  const MODES = ["Same Day", "First Class", "Second Class", "Standard Class"];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  // ---------- Helpers ----------
  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (v, dp = 0) => (v < 0 ? "−$" : "$") + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const pct = (v) => Math.round(v * 100) + "%";
  const signed = (v, dp = 1) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(dp);
  const plural = (n, one, many) => n + " " + (n === 1 ? one : many || one + "s");
  const fmtDate = (d) => d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
  const fmtDateTime = (d) => fmtDate(d) + ", " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  const parseDate = (s) => { // "M/D/YYYY H:MM"
    const [date, time] = s.split(" ");
    const [m, d, y] = date.split("/").map(Number);
    const [h, min] = time.split(":").map(Number);
    return new Date(y, m - 1, d, h, min);
  };
  const svg = (tag, attrs) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  };

  // Natural Earth projection with the parameters the map was built with.
  const MAP = window.WORLD_MAP;
  function project(lon, lat) {
    const l = (lon * Math.PI) / 180, p = (lat * Math.PI) / 180, p2 = p * p, p4 = p2 * p2;
    const x = l * (0.8707 - 0.131979 * p2 + p4 * (-0.013791 + p4 * (0.003971 * p2 - 0.001529 * p4)));
    const y = p * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4)));
    return [MAP.translate[0] + MAP.scale * x, MAP.translate[1] - MAP.scale * y];
  }
  (function checkProjection() {
    const [x, y] = project(MAP.check.lonlat[0], MAP.check.lonlat[1]);
    if (Math.abs(x - MAP.check.xy[0]) > 0.5 || Math.abs(y - MAP.check.xy[1]) > 0.5) console.warn("Map projection mismatch", [x, y], MAP.check.xy);
  })();

  // ---------- Prepare orders ----------
  const stores = new Map(); // "City, ST" -> {name, lat, lon, n}
  const ORDERS = window.DATACO_ORDERS.map((o) => {
    const c = COUNTRIES[o.countryEs] || [o.countryEs, null, null];
    if (!COUNTRIES[o.countryEs]) console.warn("Unknown country:", o.countryEs);
    const origin = o.originCity + ", " + o.originState;
    if (!stores.has(origin)) stores.set(origin, { name: origin, lat: 0, lon: 0, n: 0 });
    const s = stores.get(origin);
    s.lat += o.lat; s.lon += o.lon; s.n += 1;
    const outcome = OUTCOME_FROM_STATUS[o.delivery];
    const total = o.items.reduce((a, i) => a + i.total, 0);
    const profit = o.items.reduce((a, i) => a + i.profit, 0);
    const truck = !ISLAND_STATES.has(o.originState) && TRUCK_COUNTRIES.has(c[0]);
    return Object.assign({}, o, {
      country: c[0], iso: c[1], destLonLat: c[2],
      cityEn: CITY_EN[o.city] || o.city,
      origin, outcome,
      shipped: outcome !== "canceled",
      late: outcome === "late",
      delay: o.realDays - o.plannedDays,
      awaiting: o.status in AWAITING,
      date: parseDate(o.orderDate), shipDateObj: parseDate(o.shipDate),
      total, profit,
      transport: truck ? "truck" : "air",
      customer: o.firstName + " " + o.lastName,
    });
  });
  // Group nearby coordinates of one city + state into one marker (plan 5.3).
  stores.forEach((s) => { s.lat /= s.n; s.lon /= s.n; s.xy = project(s.lon, s.lat); });
  ORDERS.forEach((o) => { o.originXY = stores.get(o.origin).xy; o.destXY = o.destLonLat ? project(o.destLonLat[0], o.destLonLat[1]) : null; });
  ORDERS.sort((a, b) => b.date - a.date);

  // Fixed quarter axis over the whole sample, so filters never shift it.
  const QUARTERS = (() => {
    const min = new Date(Math.min(...ORDERS.map((o) => o.date)));
    const max = new Date(Math.max(...ORDERS.map((o) => o.date)));
    const list = [];
    let y = min.getFullYear(), q = Math.floor(min.getMonth() / 3);
    while (y < max.getFullYear() || (y === max.getFullYear() && q <= Math.floor(max.getMonth() / 3))) {
      list.push({ key: y + "-" + q, label: "'" + String(y).slice(2) + " Q" + (q + 1), long: "Q" + (q + 1) + " " + y });
      q += 1; if (q > 3) { q = 0; y += 1; }
    }
    return list;
  })();
  const quarterKey = (d) => d.getFullYear() + "-" + Math.floor(d.getMonth() / 3);

  // ---------- State ----------
  const state = { market: "all", country: null, tab: "all", tables: {} };
  const inMarket = () => ORDERS.filter((o) => state.market === "all" || o.market === state.market);
  const inScope = () => inMarket().filter((o) => !state.country || o.country === state.country);

  // ---------- Tooltip ----------
  const tip = $("#tooltip");
  function showTip(html, evt, anchor) {
    tip.innerHTML = html;
    tip.hidden = false;
    let x, y;
    if (evt && evt.clientX !== undefined && evt.type !== "focus") { x = evt.clientX + 14; y = evt.clientY + 14; }
    else { const r = anchor.getBoundingClientRect(); x = r.right + 8; y = r.top; }
    const w = tip.offsetWidth, h = tip.offsetHeight;
    if (x + w > window.innerWidth - 8) x = Math.max(8, x - w - 28);
    if (y + h > window.innerHeight - 8) y = Math.max(8, window.innerHeight - h - 8);
    tip.style.left = x + "px"; tip.style.top = y + "px";
  }
  const hideTip = () => { tip.hidden = true; };
  function bindTip(el, htmlFn) {
    el.addEventListener("mousemove", (e) => showTip(htmlFn(), e, el));
    el.addEventListener("mouseleave", hideTip);
    el.addEventListener("focus", (e) => showTip(htmlFn(), e, el));
    el.addEventListener("blur", hideTip);
  }
  const ttRow = (label, value) => `<div class="tt-row"><span>${label}</span><b>${value}</b></div>`;

  // ---------- Metrics (plan section 9) ----------
  function metrics(list) {
    const shipped = list.filter((o) => o.shipped);
    const late = shipped.filter((o) => o.late);
    const items = list.reduce((a, o) => a + o.items.length, 0);
    const byStatus = (s) => list.filter((o) => o.status === s).length;
    return {
      orders: list.length,
      items,
      customers: new Set(list.map((o) => o.customerId)).size,
      shipped: shipped.length,
      late: late.length,
      onTime: shipped.length ? 1 - late.length / shipped.length : null,
      avgVsPlan: shipped.length ? shipped.reduce((a, o) => a + o.delay, 0) / shipped.length : null,
      sales: list.reduce((a, o) => a + o.total, 0),
      profit: list.reduce((a, o) => a + o.profit, 0),
      lossOrders: list.filter((o) => o.profit < 0).length,
      awaiting: list.filter((o) => o.awaiting).length,
      fraud: byStatus("SUSPECTED_FRAUD"),
      payment: byStatus("PENDING_PAYMENT") + byStatus("PAYMENT_REVIEW"),
      onHold: byStatus("ON_HOLD"),
    };
  }

  // ---------- Header ----------
  function renderHeader(list) {
    const chip = $("#country-chip");
    chip.hidden = !state.country;
    $("#country-chip-label").textContent = state.country || "";
    const dates = list.map((o) => o.date);
    $("#date-range").textContent = dates.length
      ? fmtDate(new Date(Math.min(...dates))) + " – " + fmtDate(new Date(Math.max(...dates)))
      : "No orders in this view";
  }

  // ---------- Stat strip ----------
  function renderStats(m) {
    const group = (title, subtitle, big, unit, pairs) => `
      <div class="stat-group">
        <h2>${title}</h2>
        <p class="subtitle">${subtitle}</p>
        <p class="stat-big"><strong>${big}</strong>${unit ? `<span>${unit}</span>` : ""}</p>
        <dl class="stat-pair">${pairs.map(([k, v, bad]) => `<div><dt>${k}</dt><dd class="num${bad ? " is-bad" : ""}">${v}</dd></div>`).join("")}</dl>
      </div>`;
    const avg = m.avgVsPlan === null ? "–" : signed(m.avgVsPlan) + " d";
    $("#stats").innerHTML =
      group("Shipments", "Orders in sample", m.orders.toLocaleString("en-US"), m.orders === 1 ? "order" : "orders",
        [["Items", m.items], ["Customers", m.customers]]) +
      group("Delivery", `On time or early, of ${plural(m.shipped, "shipped order")}`, m.onTime === null ? "–" : pct(m.onTime), "",
        [["Late", m.late, m.late > 0], ["Avg vs plan", avg]]) +
      group("Revenue", "Net sales, after discount", money(m.sales), "",
        [["Profit", money(m.profit), m.profit < 0], ["Loss orders", m.lossOrders, m.lossOrders > 0]]) +
      group("Exceptions", `Awaiting decision${m.onHold ? ` · incl. ${m.onHold} on hold` : ""}`, m.awaiting, m.awaiting === 1 ? "order" : "orders",
        [["Fraud", m.fraud, m.fraud > 0], ["Payment", m.payment]]);
  }

  // ---------- Map ----------
  const mapEl = $("#map");
  let landLayer, routeLayer, storeLayer, bubbleLayer;
  function initMap() {
    mapEl.setAttribute("viewBox", `0 0 ${MAP.width} ${MAP.height}`);
    landLayer = svg("g", {}); routeLayer = svg("g", {}); storeLayer = svg("g", {}); bubbleLayer = svg("g", {});
    MAP.countries.forEach((c) => {
      const p = svg("path", { d: c.d, class: "land", "data-id": c.id || "" });
      landLayer.appendChild(p);
    });
    mapEl.append(landLayer, routeLayer, storeLayer, bubbleLayer);
  }

  function routePath(a, b, air) {
    if (!air) return `M${a[0]},${a[1]}L${b[0]},${b[1]}`;
    const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1;
    let nx = -dy / d, ny = dx / d;
    if (ny > 0) { nx = -nx; ny = -ny; } // arc bends upward
    const h = Math.min(d * 0.22, 70);
    const cx = (a[0] + b[0]) / 2 + nx * h * 2, cy = (a[1] + b[1]) / 2 + ny * h * 2;
    return `M${a[0]},${a[1]}Q${cx},${cy} ${b[0]},${b[1]}`;
  }
  function wedge(cx, cy, r, f) {
    if (f <= 0) return "";
    if (f >= 1) return `M${cx - r},${cy}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`;
    const a = f * 2 * Math.PI, x = cx + r * Math.sin(a), y = cy - r * Math.cos(a);
    return `M${cx},${cy}L${cx},${cy - r}A${r},${r} 0 ${f > 0.5 ? 1 : 0},1 ${x},${y}Z`;
  }

  function renderMap(marketList) {
    // Countries with orders in the market scope get the darker land colour.
    const hit = new Set(marketList.map((o) => o.iso));
    landLayer.querySelectorAll(".land").forEach((p) => p.classList.toggle("has-orders", hit.has(p.dataset.id)));

    routeLayer.replaceChildren();
    marketList.filter((o) => o.destXY).forEach((o) => {
      const p = svg("path", {
        d: routePath(o.originXY, o.destXY, o.transport === "air"),
        class: "route" + (o.late ? " is-late" : "") + (state.country && o.country !== state.country ? " is-dim" : ""),
        stroke: OUTCOME[o.outcome].hex,
      });
      routeLayer.appendChild(p);
    });

    storeLayer.replaceChildren();
    const storeCounts = new Map();
    marketList.forEach((o) => storeCounts.set(o.origin, (storeCounts.get(o.origin) || 0) + 1));
    storeCounts.forEach((n, name) => {
      const s = stores.get(name);
      const r = svg("rect", { x: s.xy[0] - 3.5, y: s.xy[1] - 3.5, width: 7, height: 7, rx: 1.5, class: "store" });
      bindTip(r, () => `<strong>${esc(name)}</strong><div class="tt-row"><span>Registered location (store, per data dictionary)</span></div>${ttRow("Orders in view", n)}`);
      storeLayer.appendChild(r);
    });

    bubbleLayer.replaceChildren();
    const byCountry = new Map();
    marketList.forEach((o) => {
      if (!o.destXY) return;
      if (!byCountry.has(o.country)) byCountry.set(o.country, { country: o.country, xy: o.destXY, list: [] });
      byCountry.get(o.country).list.push(o);
    });
    const groups = [...byCountry.values()].sort((a, b) => b.list.length - a.list.length);
    groups.forEach((g) => {
      const m = metrics(g.list);
      const r = 8 * Math.sqrt(m.orders);
      const [cx, cy] = g.xy;
      const selected = state.country === g.country;
      const el = svg("g", {
        class: "bubble" + (selected ? " is-selected" : "") + (state.country && !selected ? " is-dim" : ""),
        tabindex: 0, role: "button",
        "aria-pressed": selected ? "true" : "false",
        "aria-label": `${g.country}: ${plural(m.orders, "order")}, ${m.late} of ${m.shipped} shipped late, net sales ${money(m.sales)}. Press Enter to filter.`,
      });
      el.appendChild(svg("circle", { cx, cy, r, fill: m.shipped ? OUTCOME.ontime.hex : OUTCOME.canceled.hex }));
      if (m.shipped) {
        const w = wedge(cx, cy, r, m.late / m.shipped);
        if (w) el.appendChild(svg("path", { d: w, fill: OUTCOME.late.hex }));
      }
      el.appendChild(svg("circle", { cx, cy, r: r + 1, class: "ring" }));
      el.appendChild(svg("circle", { cx, cy, r: Math.max(r + 4, 12), fill: "transparent" })); // larger hit area
      bindTip(el, () => {
        const canceled = m.orders - m.shipped;
        return `<strong>${esc(g.country)}</strong>` +
          ttRow("Orders", m.orders) +
          (m.shipped ? ttRow("Late", `${m.late} of ${m.shipped} shipped`) : ttRow("Shipped", "none")) +
          (canceled ? ttRow("Canceled", canceled) : "") +
          ttRow("Net sales", money(m.sales));
      });
      const toggle = () => { state.country = selected ? null : g.country; hideTip(); render(); focusBubble(g.country); };
      el.addEventListener("click", toggle);
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
      el.dataset.country = g.country;
      bubbleLayer.appendChild(el);
    });
  }
  function focusBubble(country) {
    const el = [...bubbleLayer.querySelectorAll(".bubble")].find((b) => b.dataset.country === country);
    if (el && document.activeElement !== el) el.focus({ preventScroll: true });
  }

  // ---------- Shipment list ----------
  const ICON = {
    air: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 9.5 14 5.5c.8-.3 1.2.7.5 1.1L4.3 12.2 2.6 11z"/><path d="M6.4 7.8 5 3.6l1.5-.5 3.4 3.5"/></svg>',
    truck: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 4h8v7h-8zM9.5 6.5h3l2 2.5V11h-5"/><circle cx="4.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/></svg>',
  };
  const statusPill = (o) => `<span class="status status-${o.outcome}">${OUTCOME[o.outcome].label}</span>`;
  const routeText = (o) => `${o.origin} → ${o.cityEn}, ${o.country}`;

  function renderList(list) {
    const tabs = [
      ["all", "All", list],
      ["late", "Late", list.filter((o) => o.late)],
      ["exceptions", "Exceptions", list.filter((o) => o.awaiting)],
    ];
    $("#list-scope").textContent = (state.country || "All destinations") + (state.market !== "all" ? " · " + state.market : "");
    const tabsEl = $("#tabs");
    tabsEl.innerHTML = tabs.map(([key, label, l]) =>
      `<button type="button" role="tab" class="tab" id="tab-${key}" data-tab="${key}" aria-selected="${state.tab === key}" tabindex="${state.tab === key ? 0 : -1}">${label}<span class="count">${l.length}</span></button>`).join("");
    tabsEl.querySelectorAll(".tab").forEach((b) => {
      b.addEventListener("click", () => { state.tab = b.dataset.tab; renderList(inScope()); $("#tab-" + state.tab).focus(); });
      b.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        const keys = tabs.map((t) => t[0]);
        const i = (keys.indexOf(state.tab) + (e.key === "ArrowRight" ? 1 : keys.length - 1)) % keys.length;
        state.tab = keys[i]; renderList(inScope()); $("#tab-" + state.tab).focus();
      });
    });
    const body = $("#shipment-list");
    body.setAttribute("aria-labelledby", "tab-" + state.tab);
    const rows = tabs.find((t) => t[0] === state.tab)[2];
    if (!rows.length) {
      body.innerHTML = `<p class="empty">No shipments match this view. Pick another tab or clear the country filter.</p>`;
      return;
    }
    body.innerHTML = rows.map((o) => `
      <button type="button" class="ship-row" data-id="${o.id}">
        <span class="ship-line1">
          <span class="ship-id">#${o.id}</span>
          <span class="ship-customer">${esc(o.customer)}</span>
          ${statusPill(o)}
          ${o.awaiting ? `<span class="flag">${AWAITING[o.status]}</span>` : ""}
        </span>
        <span class="ship-line2" title="${o.transport === "air" ? "Air" : "Truck"} (assumed)">${ICON[o.transport]}<span>${esc(routeText(o))}</span></span>
        <span class="ship-right">${o.late ? `<span class="is-bad">+${o.delay} d</span><small>late</small>` : `${money(o.total)}<small>${plural(o.items.length, "item")}</small>`}</span>
      </button>`).join("");
    body.querySelectorAll(".ship-row").forEach((b) => b.addEventListener("click", () => openDrawer(+b.dataset.id, b)));
  }

  // ---------- Charts ----------
  function chartShell(id, title, subtitle, legend) {
    const card = $("#" + id);
    const showTable = !!state.tables[id];
    card.innerHTML = `
      <div class="chart-head">
        <div><h2>${title}</h2><p class="subtitle">${subtitle}</p></div>
        <button type="button" class="view-toggle" aria-pressed="${showTable}">Table</button>
      </div>
      ${legend && !showTable ? `<ul class="chart-legend">${legend.map((k) => `<li><span class="key key-bar" style="--c:${OUTCOME[k].color}"></span>${OUTCOME[k].label}</li>`).join("")}</ul>` : ""}
      <div class="chart-body"></div>`;
    card.querySelector(".view-toggle").addEventListener("click", () => {
      state.tables[id] = !state.tables[id];
      render();
      $("#" + id + " .view-toggle").focus();
    });
    return { body: card.querySelector(".chart-body"), showTable };
  }

  function renderQuarterChart(list) {
    const stack = ["late", "ontime", "early", "canceled"]; // bottom to top
    const data = QUARTERS.map((q) => {
      const l = list.filter((o) => quarterKey(o.date) === q.key);
      const c = { total: l.length };
      stack.forEach((k) => { c[k] = l.filter((o) => o.outcome === k).length; });
      return Object.assign({}, q, c);
    });
    const { body, showTable } = chartShell("chart-quarter", "Orders per quarter", "Orders by order date, split by delivery outcome. Empty quarters had no orders", stack);
    if (showTable) {
      body.innerHTML = `<table class="data-table"><thead><tr><th>Quarter</th>${stack.map((k) => `<th class="n">${OUTCOME[k].label}</th>`).join("")}<th class="n">Total</th></tr></thead><tbody>${
        data.map((d) => `<tr><td>${d.long}</td>${stack.map((k) => `<td class="n">${d[k]}</td>`).join("")}<td class="n">${d.total}</td></tr>`).join("")}</tbody></table>`;
      return;
    }
    const max = Math.max(1, ...data.map((d) => d.total));
    const step = max <= 6 ? 1 : max <= 12 ? 2 : Math.ceil(max / 5);
    const top = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = 0; v <= top; v += step) ticks.push(v);
    const y = (v) => `${(v / top) * 100}%`;
    body.innerHTML = `
      <div class="qchart">
        <div class="qyaxis"><div class="qarea">${ticks.map((v) => `<span style="bottom:${y(v)}">${v}</span>`).join("")}</div></div>
        <div class="qplot"><div class="qarea">
          ${ticks.map((v) => `<span class="qgrid" style="bottom:${y(v)}"></span>`).join("")}
          <div class="qcols">${data.map((d, i) => {
            const segs = stack.filter((k) => d[k]);
            const gaps = 2 * (segs.length - 1); // 2px surface gap between segments
            return `
            <button type="button" class="qcol" data-i="${i}" aria-label="${d.long}: ${plural(d.total, "order")}${d.total ? ", " + segs.map((k) => d[k] + " " + OUTCOME[k].label.toLowerCase()).join(", ") : ""}">
              <span class="qtrack">${segs.map((k) => `<span class="qseg" style="height:calc(${y(d[k])} - ${(gaps * d[k]) / d.total}px); background:${OUTCOME[k].color}"></span>`).join("")}</span>
              ${d.total ? `<span class="qcap" style="bottom:${y(d.total)}">${d.total}</span>` : ""}
            </button>`; }).join("")}</div>
        </div></div>
        <div class="qxaxis">${data.map((d) => `<span>${d.label}</span>`).join("")}</div>
      </div>`;
    body.querySelectorAll(".qcol").forEach((col) => {
      const d = data[+col.dataset.i];
      bindTip(col, () => `<strong>${d.long}</strong>` + (d.total
        ? stack.filter((k) => d[k]).map((k) => `<div class="tt-row"><span><i class="tt-key" style="background:${OUTCOME[k].color}"></i>${OUTCOME[k].label}</span><b>${d[k]}</b></div>`).join("") + ttRow("Total", d.total)
        : `<div class="tt-row"><span>No orders this quarter</span></div>`));
    });
  }

  function renderModeChart(list) {
    const data = MODES.map((mode) => {
      const l = list.filter((o) => o.mode === mode);
      const m = metrics(l);
      return { mode, orders: m.orders, shipped: m.shipped, late: m.late, rate: m.shipped ? m.late / m.shipped : null };
    }).filter((d) => d.orders > 0);
    const { body, showTable } = chartShell("chart-mode", "Late rate by shipping mode", "Late ÷ shipped orders per service level");
    if (!data.length) { body.innerHTML = `<p class="empty">No orders in this view.</p>`; return; }
    if (showTable) {
      body.innerHTML = `<table class="data-table"><thead><tr><th>Mode</th><th class="n">Orders</th><th class="n">Shipped</th><th class="n">Late</th><th class="n">Late rate</th></tr></thead><tbody>${
        data.map((d) => `<tr><td>${d.mode}</td><td class="n">${d.orders}</td><td class="n">${d.shipped}</td><td class="n">${d.late}</td><td class="n">${d.rate === null ? "–" : pct(d.rate)}</td></tr>`).join("")}</tbody></table>`;
    } else {
      body.innerHTML = `<div class="bars">${data.map((d, i) => `
        <div class="bar-row" data-i="${i}" tabindex="0" aria-label="${d.mode}: ${d.rate === null ? "no shipped orders" : pct(d.rate) + " late, " + d.late + " of " + d.shipped + " shipped"}">
          <span class="bar-label">${d.mode}</span>
          <span class="bar-track"><span class="bar-fill" style="width:${(d.rate || 0) * 100}%; background: var(--late)"></span></span>
          <span class="bar-value">${d.rate === null ? "–" : pct(d.rate)}<small>${d.shipped ? `${d.late} of ${d.shipped}` : `${d.orders} canceled`}</small></span>
        </div>`).join("")}</div>`;
      body.querySelectorAll(".bar-row").forEach((row) => {
        const d = data[+row.dataset.i];
        bindTip(row, () => `<strong>${d.mode}</strong>` + ttRow("Orders", d.orders) + ttRow("Shipped", d.shipped) + ttRow("Late", d.late) + (d.orders > d.shipped ? ttRow("Canceled", d.orders - d.shipped) : ""));
      });
    }
    body.insertAdjacentHTML("beforeend", `<p class="chart-note">First Class is planned at 1 day but always takes 2 in this dataset, so it is always late. That is how the data is built, not a carrier problem.</p>`);
  }

  function renderDeptChart(list) {
    const totals = new Map();
    list.forEach((o) => o.items.forEach((i) => totals.set(i.department, (totals.get(i.department) || 0) + i.total)));
    const data = [...totals.entries()].map(([dept, sales]) => ({ dept, sales })).sort((a, b) => b.sales - a.sales);
    const { body, showTable } = chartShell("chart-dept", "Net sales by department", "Sum of item totals after discount, high to low");
    if (!data.length) { body.innerHTML = `<p class="empty">No orders in this view.</p>`; return; }
    const sum = data.reduce((a, d) => a + d.sales, 0);
    if (showTable) {
      body.innerHTML = `<table class="data-table"><thead><tr><th>Department</th><th class="n">Net sales</th><th class="n">Share</th></tr></thead><tbody>${
        data.map((d) => `<tr><td>${esc(d.dept)}</td><td class="n">${money(d.sales, 2)}</td><td class="n">${pct(d.sales / sum)}</td></tr>`).join("")}</tbody><tfoot><tr><td>Total</td><td class="n">${money(sum, 2)}</td><td></td></tr></tfoot></table>`;
    } else {
      const max = data[0].sales;
      body.innerHTML = `<div class="bars">${data.map((d, i) => `
        <div class="bar-row" data-i="${i}" tabindex="0" aria-label="${esc(d.dept)}: ${money(d.sales)}">
          <span class="bar-label">${esc(d.dept)}</span>
          <span class="bar-track"><span class="bar-fill" style="width:${(d.sales / max) * 100}%; background: var(--navy)"></span></span>
          <span class="bar-value">${money(d.sales)}</span>
        </div>`).join("")}</div>`;
      body.querySelectorAll(".bar-row").forEach((row) => {
        const d = data[+row.dataset.i];
        bindTip(row, () => `<strong>${esc(d.dept)}</strong>` + ttRow("Net sales", money(d.sales, 2)) + ttRow("Share", pct(d.sales / sum)));
      });
    }
    body.insertAdjacentHTML("beforeend", `<p class="chart-note">Departments are as recorded in the source catalogue, which files some products oddly (e.g. a golf polo under Golf → Women's Apparel).</p>`);
  }

  // ---------- Order drawer ----------
  const drawer = $("#drawer"), backdrop = $("#drawer-backdrop");
  let returnFocus = null;
  function openDrawer(id, from) {
    const o = ORDERS.find((x) => x.id === id);
    if (!o) return;
    returnFocus = from || null;
    hideTip();
    const planned = new Date(o.date.getTime() + o.plannedDays * 86400000);
    const shipLabel = o.outcome === "canceled" ? "Canceled" : "Shipped";
    const delayText = o.shipped && o.delay > 0 ? `<span class="t-delay">+${plural(o.delay, "day")}</span>`
      : o.shipped && o.delay < 0 ? `<span class="t-date"> · ${plural(-o.delay, "day")} early</span>` : "";
    const transportReason = o.transport === "truck"
      ? "Store on the US mainland and destination reachable by land"
      : ISLAND_STATES.has(o.originState) ? "Leaves an island location (" + o.originState + ")" : "Overseas destination";
    let notice = "";
    if (o.awaiting) {
      notice = `<p class="notice">Awaiting decision: ${STATUS_LABEL[o.status].toLowerCase()}. Decisions are made on the Exceptions screen.</p>`;
      if (o.outcome === "canceled") notice += `<p class="notice is-bad">The shipment is already canceled, so Approve is not available for this order (plan 6.3a).</p>`;
    }
    drawer.innerHTML = `
      <div class="drawer-head">
        <h2 id="drawer-title">Order #${o.id}</h2>
        ${statusPill(o)}
        <button type="button" class="drawer-close" aria-label="Close order details"><svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8"/></svg></button>
      </div>
      ${notice}
      <h3>Timeline</h3>
      <ol class="timeline">
        <li><div class="t-label">Ordered</div><div class="t-date">${fmtDateTime(o.date)}</div></li>
        <li class="${o.late ? "is-late-link" : ""}"><div class="t-label">Planned arrival</div><div class="t-date">${fmtDateTime(planned)} · ${plural(o.plannedDays, "day")} (${esc(o.mode)})</div></li>
        <li class="${o.late ? "is-late" : o.outcome === "canceled" ? "is-canceled" : ""}"><div class="t-label">${shipLabel}${delayText}</div><div class="t-date">${fmtDateTime(o.shipDateObj)} · ${plural(o.realDays, "day")} actual</div></li>
      </ol>
      <h3>Details</h3>
      <dl class="details">
        <div><dt>Customer</dt><dd>${esc(o.customer)}<small>${esc(o.segment)} · ID ${o.customerId}</small></dd></div>
        <div><dt>From (registered location)</dt><dd>${esc(o.origin)}<small>Store, per data dictionary</small></dd></div>
        <div><dt>Destination</dt><dd>${esc(o.cityEn)}, ${esc(o.country)}<small>${esc(o.region)} · ${esc(o.market)}</small></dd></div>
        <div><dt>Transport</dt><dd>${o.transport === "air" ? "Air" : "Truck"} (assumed)<small>${transportReason}</small></dd></div>
        <div><dt>Shipping mode</dt><dd>${esc(o.mode)}<small>Planned ${plural(o.plannedDays, "day")}, actual ${o.realDays}</small></dd></div>
        <div><dt>Payment type</dt><dd>${esc(o.payment.charAt(0) + o.payment.slice(1).toLowerCase())}</dd></div>
        <div><dt>Order status</dt><dd>${STATUS_LABEL[o.status] || esc(o.status)}</dd></div>
        <div><dt>Total</dt><dd class="num">${money(o.total, 2)}<small class="${o.profit < 0 ? "is-bad" : ""}">Profit ${money(o.profit, 2)}</small></dd></div>
      </dl>
      <h3>Items</h3>
      <table class="data-table">
        <thead><tr><th>Product</th><th class="n">Qty</th><th class="n">Total</th></tr></thead>
        <tbody>${o.items.map((i) => `<tr><td>${esc(i.product)}<br><span class="subtitle">${esc(i.category)} · ${esc(i.department)}</span></td><td class="n">${i.qty}</td><td class="n">${money(i.total, 2)}</td></tr>`).join("")}</tbody>
        <tfoot><tr><td>Order total</td><td class="n">${o.items.reduce((a, i) => a + i.qty, 0)}</td><td class="n">${money(o.total, 2)}</td></tr></tfoot>
      </table>`;
    drawer.hidden = false; backdrop.hidden = false;
    drawer.querySelector(".drawer-close").addEventListener("click", closeDrawer);
    drawer.querySelector(".drawer-close").focus();
  }
  function closeDrawer() {
    if (drawer.hidden) return;
    drawer.hidden = true; backdrop.hidden = true;
    if (returnFocus && document.body.contains(returnFocus)) returnFocus.focus();
  }
  backdrop.addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeDrawer(); hideTip(); }
    if (e.key === "Tab" && !drawer.hidden) { // keep focus inside the open drawer
      const f = [...drawer.querySelectorAll("button, [href], [tabindex]:not([tabindex='-1'])")];
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  });

  // ---------- Filters & render ----------
  function initFilters() {
    const markets = [...new Set(ORDERS.map((o) => o.market))].sort();
    const sel = $("#market-filter");
    sel.innerHTML = `<option value="all">All markets</option>` + markets.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join("");
    sel.addEventListener("change", () => { state.market = sel.value; state.country = null; render(); });
    $("#country-chip").addEventListener("click", () => { state.country = null; render(); $("#market-filter").focus(); });
    const all = metrics(ORDERS);
    const counts = { orders: all.orders, awaiting: all.awaiting, customers: all.customers, products: new Set(ORDERS.flatMap((o) => o.items.map((i) => i.productId))).size };
    document.querySelectorAll("[data-count]").forEach((el) => { el.textContent = counts[el.dataset.count]; });
  }

  function render() {
    const marketList = inMarket();
    const list = inScope();
    renderHeader(list);
    renderStats(metrics(list));
    renderMap(marketList);
    renderList(list);
    renderQuarterChart(list);
    renderModeChart(list);
    renderDeptChart(list);
  }

  initMap();
  initFilters();
  render();
})();
