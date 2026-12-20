/* Overview screen (plan section 5). */
(function (DC) {
  "use strict";
  const { $, $$, esc, money, pct, signed, plural, OUTCOME, metrics, bindTip, ttRow, hideTip } = DC;

  // Fixed quarter axis over the whole sample, so filters never shift it.
  const QUARTERS = (() => {
    const dates = DC.ORDERS.map((o) => o.date);
    const min = new Date(Math.min(...dates)), max = new Date(Math.max(...dates));
    const list = [];
    let y = min.getFullYear(), q = Math.floor(min.getMonth() / 3);
    while (y < max.getFullYear() || (y === max.getFullYear() && q <= Math.floor(max.getMonth() / 3))) {
      list.push({ key: y + "-" + q, label: "'" + String(y).slice(2) + " Q" + (q + 1), long: "Q" + (q + 1) + " " + y });
      q += 1; if (q > 3) { q = 0; y += 1; }
    }
    return list;
  })();
  const quarterKey = (d) => d.getFullYear() + "-" + Math.floor(d.getMonth() / 3);

  const state = { market: "all", country: null, route: null, tab: "all", tables: {} };
  const inMarket = () => DC.ORDERS.filter((o) => state.market === "all" || o.market === state.market);
  const inScope = () => inMarket().filter((o) => !state.country || o.country === state.country);

  let marketDropdown, landLayer, routeLayer, storeLayer, bubbleLayer;

  function mount(view) {
    view.innerHTML = `
      <header class="page-header">
        <div class="page-title">
          <h1 tabindex="-1">Operations overview</h1>
          <p class="subtitle">Orders, delivery and exceptions across the DataCo ${DC.IMPORT ? "import" : "sample"}</p>
        </div>
        <div class="filters" role="group" aria-label="Filters">
          <div id="market-filter"></div>
          <button type="button" class="chip chip-country" id="country-chip" hidden>
            <span id="country-chip-label"></span>${DC.ICON.close}
            <span class="visually-hidden">Clear country filter</span>
          </button>
        </div>
        <p class="date-range" id="date-range"></p>
      </header>

      <section class="stats" aria-label="Key figures" id="stats"></section>

      <section class="panel map-module" aria-labelledby="map-title">
        <div class="map-panel">
          <div class="panel-head">
            <div>
              <div class="map-title-row">
                <h2 id="map-title">Where orders are going</h2>
                <div class="seg" role="group" aria-label="Map view">
                  <button type="button" data-view="2d" aria-pressed="true">2D</button>
                  <button type="button" data-view="3d" aria-pressed="false">3D</button>
                </div>
              </div>
              <p class="subtitle" id="map-sub">Bubble size = orders per destination country; red wedge = share of shipped orders that were late</p>
            </div>
            <ul class="legend" id="map-legend" aria-label="Map legend">
              <li><span class="key key-dot" style="--c: var(--navy)"></span>On time or early</li>
              <li><span class="key key-dot" style="--c: var(--late)"></span>Late share</li>
              <li><span class="key key-dot" style="--c: var(--ink-3)"></span>No shipped orders</li>
              <li><span class="key key-square"></span>Registered location</li>
              <li><span class="key key-dash"></span>Late route</li>
            </ul>
          </div>
          <div class="map-wrap">
            <svg id="map" role="group" aria-label="World map of destinations"></svg>
            <div class="map3d" id="map3d" hidden>
              <div class="map3d-canvas"></div>
              <div class="map3d-hud">
                <button type="button" class="btn" id="m3-play"></button>
                <button type="button" class="btn" id="m3-reset">Reset view</button>
              </div>
              <p class="map3d-hint">Drag to rotate · scroll to zoom · right-drag to pan · click a route, vehicle or stack · Esc clears</p>
              <p class="map3d-loading" id="m3-loading">Loading 3D view…</p>
            </div>
          </div>
          <div class="route-card" id="route-card" role="region" aria-label="Selected route" aria-live="polite" hidden></div>
          <p class="caption">Origin = registered location (the store, per the data dictionary). Air or truck is <em>assumed</em> from the route: the dataset has no transport column. Destinations are placed at the country centre.<span id="m3-caption" hidden> In 3D, each cube is one order and vehicles move faster or slower with the actual shipping days.</span></p>
        </div>
        <div class="list-panel">
          <div class="list-head">
            <h2>Shipments</h2>
            <p class="subtitle" id="list-scope"></p>
            <div class="tabs" role="tablist" aria-label="Shipment filter" id="tabs"></div>
          </div>
          <div class="list-body" id="shipment-list" role="tabpanel"></div>
        </div>
      </section>

      <section class="charts" aria-label="Trends">
        <article class="chart-card chart-wide" id="chart-quarter"></article>
        <article class="chart-card" id="chart-mode"></article>
        <article class="chart-card" id="chart-dept"></article>
      </section>

      <footer class="page-foot">
        <p>${DC.IMPORT ? `Source: <code>${esc(DC.IMPORT.fileName)}</code>, imported ${DC.fmtDate(new Date(DC.IMPORT.importedAt))} (${DC.ORDERS.reduce((a, o) => a + o.items.length, 0).toLocaleString("en-US")} order items, cleaned on import). Restore the sample on the Import data screen.` : `Source: <code>dataco_sample_100_clean.csv</code>, 100 order items from the DataCo dataset (cleaning in <code>cleaning_log.md</code>).`} Prototype on static data. The live version reads the same figures from the group's database.</p>
      </footer>`;

    const markets = [...new Set(DC.ORDERS.map((o) => o.market))].sort();
    marketDropdown = DC.dropdown($("#market-filter"), {
      label: "Market",
      value: state.market,
      options: [{ value: "all", label: "All markets", meta: DC.ORDERS.length }].concat(
        markets.map((m) => ({ value: m, label: m, meta: DC.ORDERS.filter((o) => o.market === m).length }))),
      onChange: (v) => { state.market = v; state.country = null; state.route = null; render(); },
    });
    $("#country-chip").addEventListener("click", () => { state.country = null; state.route = null; render(); marketDropdown.focus(); });
    // Clicking empty map space clears the selection (route first, then country).
    $("#map").addEventListener("click", (e) => { if (!e.target.closest(".bubble, .route-hit, .store")) clearSelection(); });

    const map = $("#map");
    map.setAttribute("viewBox", `0 0 ${DC.MAP.width} ${DC.MAP.height}`);
    landLayer = DC.svg("g", {}); routeLayer = DC.svg("g", {}); storeLayer = DC.svg("g", {}); bubbleLayer = DC.svg("g", {});
    DC.MAP.countries.forEach((c) => landLayer.appendChild(DC.svg("path", { d: c.d, class: "land", "data-id": c.id || "" })));
    map.append(landLayer, routeLayer, storeLayer, bubbleLayer);

    $$(".seg [data-view]").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
    $("#m3-reset").addEventListener("click", () => DC.map3d.resetView());
    $("#m3-play").addEventListener("click", () => { DC.map3d.setPlaying(!DC.map3d.isPlaying()); paintPlay(); });
    render();
    // 3D stays the choice for this tab, but phones start in 2D (plan 5.6).
    if (sessionStorage.getItem("dataco.mapView") === "3d" && window.innerWidth >= 760) setView("3d");
  }

  // ---------- 2D / 3D switch ----------
  const LEGEND_2D = `
    <li><span class="key key-dot" style="--c: var(--navy)"></span>On time or early</li>
    <li><span class="key key-dot" style="--c: var(--late)"></span>Late share</li>
    <li><span class="key key-dot" style="--c: var(--ink-3)"></span>No shipped orders</li>
    <li><span class="key key-square"></span>Registered location</li>
    <li><span class="key key-dash"></span>Late route</li>`;
  const LEGEND_3D = `
    <li><span class="key key-bar" style="--c: var(--navy)"></span>On time</li>
    <li><span class="key key-bar" style="--c: var(--sky)"></span>Early</li>
    <li><span class="key key-bar" style="--c: var(--late)"></span>Late</li>
    <li><span class="key key-bar" style="--c: var(--ink-3)"></span>Canceled (no vehicle)</li>
    <li><span class="key key-dash"></span>Late route</li>`;
  let view = "2d";
  function paintPlay() {
    const b = $("#m3-play");
    if (b) b.textContent = DC.map3d.isPlaying() ? "Pause" : "Play";
  }
  function setView(next) {
    if (next === view && (next === "2d" || DC.map3d.active)) return;
    view = next;
    sessionStorage.setItem("dataco.mapView", next);
    $$(".seg [data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === next)));
    const is3d = next === "3d";
    $("#map").style.display = is3d ? "none" : "";
    $("#map3d").hidden = !is3d;
    $("#m3-caption").hidden = !is3d;
    $("#map-legend").innerHTML = is3d ? LEGEND_3D : LEGEND_2D;
    $("#map-sub").textContent = is3d
      ? "Warehouses = registered locations; cube stacks = orders per destination, colored by outcome"
      : "Bubble size = orders per destination country; red wedge = share of shipped orders that were late";
    if (!is3d) { DC.map3d.destroy(); return; }
    $("#m3-loading").hidden = false;
    $("#m3-loading").textContent = "Loading 3D view…";
    DC.map3d.mount($("#map3d"), {
      onOpenOrder: (id) => DC.openDrawer(id, $(".seg [data-view='3d']")),
      onSelectCountry: selectCountry,
      onSelectRoute: selectRoute,
      onClear: clearSelection,
    }).then(() => {
      $("#m3-loading").hidden = true;
      paintPlay();
      DC.map3d.update(inMarket(), state.country, state.route);
    }).catch((e) => {
      console.warn("3D view unavailable:", e);
      view = "3d"; setView("2d");
      const why = e && /WebGL/.test(e.message) ? "this browser has WebGL turned off" : "the 3D library couldn't be downloaded (no internet?)";
      DC.toast(`The 3D view couldn't start: ${why}. Showing the 2D map.`, "bad");
    });
  }
  function unmount() { DC.map3d.destroy(); view = "2d"; }

  // ---------- Header & stats ----------
  function renderHeader(list) {
    $("#country-chip").hidden = !state.country;
    $("#country-chip-label").textContent = state.country || "";
    const dates = list.map((o) => o.date);
    $("#date-range").textContent = dates.length
      ? DC.fmtDate(new Date(Math.min(...dates))) + " – " + DC.fmtDate(new Date(Math.max(...dates)))
      : "No orders in this view";
  }

  function renderStats(m) {
    const avg = m.avgVsPlan === null ? "–" : signed(m.avgVsPlan) + " d";
    $("#stats").innerHTML =
      DC.statCard({ title: "Shipments", subtitle: DC.IMPORT ? "Orders in imported file" : "Orders in sample", icon: "box", tone: "hero",
        big: m.orders.toLocaleString("en-US"), unit: m.orders === 1 ? "order" : "orders",
        pairs: [["Items", m.items], ["Customers", m.customers]] }) +
      DC.statCard({ title: "Delivery", subtitle: "On time or early", icon: "truck",
        big: m.onTime === null ? "–" : pct(m.onTime), unit: `of ${m.shipped} shipped`,
        pairs: [["Late", m.late, m.late > 0], ["Avg vs plan", avg]] }) +
      DC.statCard({ title: "Revenue", subtitle: "Net sales, after discount", icon: "wallet",
        big: money(m.sales),
        pairs: [["Profit", money(m.profit), m.profit < 0], ["Loss orders", m.lossOrders, m.lossOrders > 0]] }) +
      DC.statCard({ title: "Exceptions", subtitle: "Awaiting decision", icon: "alert",
        tone: m.awaiting ? "alert" : "", big: m.awaiting, unit: m.awaiting === 1 ? "order" : "orders",
        link: { href: "#/exceptions", label: "Open queue" },
        pairs: [["Fraud", m.fraud, m.fraud > 0], ["Payment", m.payment], ["On hold", m.onHold]] });
  }

  // ---------- Map ----------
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
    const hit = new Set(marketList.map((o) => o.iso));
    $$(".land", landLayer).forEach((p) => p.classList.toggle("has-orders", hit.has(p.dataset.id)));

    routeLayer.replaceChildren();
    const routed = marketList.filter((o) => o.destXY && o.originXY);
    // Selected route last, so it draws on top of the others.
    routed.sort((x, y) => (x.id === state.route) - (y.id === state.route)).forEach((o) => {
      const d = routePath(o.originXY, o.destXY, o.transport === "air");
      const isSel = state.route === o.id;
      const dim = state.route ? !isSel : state.country && o.country !== state.country;
      const path = DC.svg("path", {
        d, class: "route" + (o.late ? " is-late" : "") + (dim ? " is-dim" : "") + (isSel ? " is-selected" : ""),
        style: `stroke:${OUTCOME[o.outcome].color}`, "data-route": o.id,
      });
      const hitPath = DC.svg("path", { d, class: "route-hit" });
      bindTip(hitPath, () => routeTip(o));
      hitPath.addEventListener("mouseenter", () => path.classList.add("is-hover"));
      hitPath.addEventListener("mouseleave", () => path.classList.remove("is-hover"));
      hitPath.addEventListener("click", () => selectRoute(o.id));
      routeLayer.append(path, hitPath);
      if (isSel) {
        routeLayer.appendChild(DC.svg("circle", { cx: o.destXY[0], cy: o.destXY[1], r: 5, class: "route-end", style: `stroke:${OUTCOME[o.outcome].color}` }));
      }
    });

    storeLayer.replaceChildren();
    const storeCounts = new Map();
    marketList.forEach((o) => storeCounts.set(o.origin, (storeCounts.get(o.origin) || 0) + 1));
    storeCounts.forEach((n, name) => {
      const s = DC.stores.get(name);
      if (!s.xy) return; // no valid coordinates for this location
      const r = DC.svg("rect", { x: s.xy[0] - 3.5, y: s.xy[1] - 3.5, width: 7, height: 7, rx: 1.5, class: "store" });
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
    [...byCountry.values()].sort((a, b) => b.list.length - a.list.length).forEach((g) => {
      const m = metrics(g.list);
      const r = 8 * Math.sqrt(m.orders);
      const [cx, cy] = g.xy;
      const selected = state.country === g.country;
      const el = DC.svg("g", {
        class: "bubble" + (selected ? " is-selected" : "") + (state.country && !selected ? " is-dim" : ""),
        tabindex: 0, role: "button", "aria-pressed": selected ? "true" : "false",
        "aria-label": `${g.country}: ${plural(m.orders, "order")}, ${m.late} of ${m.shipped} shipped late, net sales ${money(m.sales)}. Press Enter to filter.`,
      });
      el.appendChild(DC.svg("circle", { cx, cy, r, style: `fill:${m.shipped ? OUTCOME.ontime.color : OUTCOME.canceled.color}` }));
      if (m.shipped) {
        const w = wedge(cx, cy, r, m.late / m.shipped);
        if (w) el.appendChild(DC.svg("path", { d: w, style: `fill:${OUTCOME.late.color}` }));
      }
      el.appendChild(DC.svg("circle", { cx, cy, r: r + 1, class: "ring" }));
      el.appendChild(DC.svg("circle", { cx, cy, r: Math.max(r + 4, 12), fill: "transparent" })); // larger hit area
      bindTip(el, () => {
        const canceled = m.orders - m.shipped;
        return `<strong>${esc(g.country)}</strong>` + ttRow("Orders", m.orders) +
          (m.shipped ? ttRow("Late", `${m.late} of ${m.shipped} shipped`) : ttRow("Shipped", "none")) +
          (canceled ? ttRow("Canceled", canceled) : "") + ttRow("Net sales", money(m.sales));
      });
      const toggle = () => { selectCountry(g.country); focusBubble(g.country); };
      el.addEventListener("click", toggle);
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
      el.dataset.country = g.country;
      bubbleLayer.appendChild(el);
    });
  }
  function focusBubble(country) {
    const el = $$(".bubble", bubbleLayer).find((b) => b.dataset.country === country);
    if (el && document.activeElement !== el) el.focus({ preventScroll: true });
  }

  // ---------- Selection (shared by 2D and 3D) ----------
  // Clicking another country or route switches straight to it; clicking the same one again,
  // empty map space or Esc clears it. No need to clear with the chip first.
  function selectCountry(country) {
    if (state.country === country && !state.route) state.country = null;
    else { state.country = country; state.route = null; }
    hideTip(); render();
  }
  function selectRoute(id) {
    const o = DC.byId.get(id);
    if (!o) return;
    if (state.route === id) { state.route = null; refreshSelection(); return; }
    state.route = id;
    if (state.country && o.country !== state.country) { state.country = o.country; hideTip(); render(); return; }
    hideTip(); refreshSelection();
  }
  function clearSelection() {
    if (state.route) { state.route = null; refreshSelection(); }
    else if (state.country) { state.country = null; render(); }
  }
  // Route selection doesn't change the figures: redraw only the map, card and list highlight.
  function refreshSelection() {
    const marketList = inMarket();
    renderMap(marketList);
    if (view === "3d" && DC.map3d.active) DC.map3d.update(marketList, state.country, state.route);
    renderRouteCard();
    markListSelection(true);
  }
  function routeTip(o) {
    return `<strong>Order #${o.id}</strong>` + ttRow("From", esc(o.origin)) + ttRow("To", `${esc(o.cityEn)}, ${esc(o.country)}`) +
      ttRow("Status", OUTCOME[o.outcome].label + (o.late ? ` (+${plural(o.delay, "day")})` : "")) +
      `<div class="tt-row"><span>${state.route === o.id ? "Selected · click again to clear" : "Click to select this route"}</span></div>`;
  }
  function renderRouteCard() {
    const card = $("#route-card");
    const o = state.route ? DC.byId.get(state.route) : null;
    if (!o) { card.hidden = true; card.innerHTML = ""; return; }
    card.hidden = false;
    const days = `${plural(o.realDays, "day")}${o.shipped ? `, planned ${o.plannedDays}` : ""}${o.shipped && o.delay > 0 ? ` (+${o.delay})` : o.shipped && o.delay < 0 ? ` (${o.delay})` : ""}`;
    card.innerHTML = `
      <div class="route-card-main">
        <div class="route-card-head"><strong>Order #${o.id}</strong>${DC.statusPill(o)}${DC.reasonFlag(o)}</div>
        <p class="route-card-path">${DC.ICON[o.transport]}<span>${esc(o.origin)} → ${esc(o.cityEn)}, ${esc(o.country)}</span></p>
        <p class="route-card-facts">${o.transport === "air" ? "Air" : "Truck"} (assumed) · ${esc(o.mode)} · <span class="${o.late ? "is-bad" : ""}">${days}</span> · ${money(o.total)} · ${esc(o.customer)}</p>
      </div>
      <div class="route-card-actions">
        <button type="button" class="btn btn-solid btn-approve" id="route-open">Open order</button>
        <button type="button" class="icon-button route-card-close" aria-label="Clear route selection">${DC.ICON.close}</button>
      </div>`;
    $(".route-card-close", card).addEventListener("click", () => { state.route = null; refreshSelection(); });
    $("#route-open", card).addEventListener("click", (e) => DC.openDrawer(o.id, e.currentTarget));
  }
  function markListSelection(scroll) {
    $$("#shipment-list .ship-row").forEach((r) => {
      const on = +r.dataset.id === state.route;
      r.classList.toggle("is-selected", on);
      r.setAttribute("aria-current", on ? "true" : "false");
      if (on && scroll) r.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !document.getElementById("route-card")) return;
    if (!$("#drawer").hidden || !$("#dialog").hidden || document.querySelector(".dropdown-list:not([hidden])")) return;
    if (state.route || state.country) clearSelection();
  }, true); // capture: runs before the drawer's own Esc handler closes it

  // ---------- Shipment list ----------
  function renderList(list) {
    const tabs = [
      ["all", "All", list],
      ["late", "Late", list.filter((o) => o.late)],
      ["exceptions", "Exceptions", list.filter(DC.isAwaiting)],
    ];
    $("#list-scope").textContent = (state.country || "All destinations") + (state.market !== "all" ? " · " + state.market : "");
    const tabsEl = $("#tabs");
    tabsEl.innerHTML = tabs.map(([key, label, l]) =>
      `<button type="button" role="tab" class="tab" id="tab-${key}" data-tab="${key}" aria-selected="${state.tab === key}" tabindex="${state.tab === key ? 0 : -1}">${label}<span class="count">${l.length}</span></button>`).join("");
    $$(".tab", tabsEl).forEach((b) => {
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
        <span class="ship-line1"><span class="ship-id">#${o.id}</span><span class="ship-customer">${esc(o.customer)}</span></span>
        <span class="ship-line2" title="${o.transport === "air" ? "Air" : "Truck"} (assumed)">${DC.ICON[o.transport]}<span>${esc(DC.routeText(o))}</span></span>
        <span class="ship-tags">${DC.statusPill(o)}${DC.reasonFlag(o)}</span>
        <span class="ship-right">${o.late ? `<span class="is-bad">+${o.delay} d</span><small>late</small>` : `${money(o.total)}<small>${plural(o.items.length, "item")}</small>`}</span>
      </button>`).join("");
    $$(".ship-row", body).forEach((b) => {
      const id = +b.dataset.id;
      b.addEventListener("click", () => {
        if (state.route !== id) { state.route = id; refreshSelection(); }
        DC.openDrawer(id, b);
      });
      const hover = (on) => {
        const p = $(`#map .route[data-route="${id}"]`); if (p) p.classList.toggle("is-hover", on);
        if (view === "3d") DC.map3d.hover(on ? id : null);
      };
      b.addEventListener("mouseenter", () => hover(true));
      b.addEventListener("mouseleave", () => hover(false));
    });
    markListSelection(false);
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
    $(".view-toggle", card).addEventListener("click", () => {
      state.tables[id] = !state.tables[id];
      render();
      $("#" + id + " .view-toggle").focus();
    });
    return { body: $(".chart-body", card), showTable };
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
    $$(".qcol", body).forEach((col) => {
      const d = data[+col.dataset.i];
      bindTip(col, () => `<strong>${d.long}</strong>` + (d.total
        ? stack.filter((k) => d[k]).map((k) => `<div class="tt-row"><span><i class="tt-key" style="background:${OUTCOME[k].color}"></i>${OUTCOME[k].label}</span><b>${d[k]}</b></div>`).join("") + ttRow("Total", d.total)
        : `<div class="tt-row"><span>No orders this quarter</span></div>`));
    });
  }

  function renderModeChart(list) {
    const data = DC.MODES.map((mode) => {
      const m = metrics(list.filter((o) => o.mode === mode));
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
      $$(".bar-row", body).forEach((row) => {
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
      $$(".bar-row", body).forEach((row) => {
        const d = data[+row.dataset.i];
        bindTip(row, () => `<strong>${esc(d.dept)}</strong>` + ttRow("Net sales", money(d.sales, 2)) + ttRow("Share", pct(d.sales / sum)));
      });
    }
    body.insertAdjacentHTML("beforeend", `<p class="chart-note">Departments are as recorded in the source catalogue, which files some products oddly (e.g. a golf polo under Golf → Women's Apparel).</p>`);
  }

  function render() {
    const marketList = inMarket(), list = inScope();
    renderHeader(list);
    renderStats(metrics(list));
    if (state.route && !list.some((o) => o.id === state.route)) state.route = null;
    renderMap(marketList);
    if (view === "3d" && DC.map3d.active) DC.map3d.update(marketList, state.country, state.route);
    renderRouteCard();
    renderList(list);
    renderQuarterChart(list);
    renderModeChart(list);
    renderDeptChart(list);
  }

  DC.screens = DC.screens || {};
  DC.screens.overview = { title: "Operations overview", mount, update: render, unmount };
})(window.DC);
