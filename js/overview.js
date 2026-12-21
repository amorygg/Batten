/* Overview screen (plan section 5). */
(function (DC) {
  "use strict";
  const { $, $$, esc, money, pct, signed, plural, OUTCOME, metrics, bindTip, ttRow, hideTip } = DC;

  // Fixed quarter axis over all orders, so filters never shift it.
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
  // What the map shows: the four outcomes, and whether late routes are dashed. Remembered in this browser.
  const SHOW_KEY = "dataco.mapShow";
  const OUTCOMES = ["ontime", "early", "late", "canceled"];
  const show = { ontime: true, early: true, late: true, canceled: true, lateRoute: true };
  try { Object.assign(show, JSON.parse(localStorage.getItem(SHOW_KEY)) || {}); } catch (e) { /* defaults */ }
  const onMap = (list) => list.filter((o) => show[o.outcome]);
  const inMarket = () => DC.ORDERS.filter((o) => state.market === "all" || o.market === state.market);
  const store = (key, value) => { try { localStorage.setItem(key, value); } catch (e) { /* not remembered */ } };

  // ---------- Route colors ----------
  // What the routes, bubbles and 3D cubes are colored by. Market: the three largest markets get the
  // first three categorical slots (fixed by count over all orders, so filters never repaint them),
  // the rest fold into "Other". Shipping mode: one blue ramp, darker = faster.
  const COLOR_KEY = "dataco.mapColor";
  const marketCount = new Map();
  DC.ORDERS.forEach((o) => marketCount.set(o.market, (marketCount.get(o.market) || 0) + 1));
  const MARKETS_BY_COUNT = [...marketCount.keys()].sort((a, b) => marketCount.get(b) - marketCount.get(a) || a.localeCompare(b));
  const TOP_MARKETS = MARKETS_BY_COUNT.slice(0, 3), OTHER_MARKETS = MARKETS_BY_COUNT.slice(3);
  const COLOR_BY = {
    outcome: { label: "Outcome", keys: ["late", "early", "ontime", "canceled"], of: (o) => o.outcome,
      name: (k) => OUTCOME[k].label, color: (k) => OUTCOME[k].color },
    market: { label: "Market", keys: TOP_MARKETS.concat(OTHER_MARKETS.length ? ["other"] : []),
      of: (o) => (TOP_MARKETS.includes(o.market) ? o.market : "other"),
      name: (k) => (k === "other" ? "Other (" + OTHER_MARKETS.join(", ") + ")" : k),
      color: (k) => (k === "other" ? "var(--ink-3)" : `var(--cat-${TOP_MARKETS.indexOf(k) + 1})`) },
    mode: { label: "Shipping mode", keys: DC.MODES.slice(), of: (o) => o.mode,
      name: (k) => k, color: (k) => `var(--mode-${DC.MODES.indexOf(k) + 1})` },
    profit: { label: "Profit / loss", keys: ["profit", "loss"], of: (o) => (o.profit < 0 ? "loss" : "profit"),
      name: (k) => (k === "loss" ? "Loss" : "Profit"), color: (k) => (k === "loss" ? "var(--late)" : "var(--navy)") },
  };
  let colorBy = "outcome";
  try { const v = localStorage.getItem(COLOR_KEY); if (COLOR_BY[v]) colorBy = v; } catch (e) { /* default */ }
  const CB = () => COLOR_BY[colorBy];
  const colorOf = (o) => CB().color(CB().of(o));
  const rankOf = (o) => CB().keys.indexOf(CB().of(o));
  /** "var(--x)" -> its current value, for three.js, which can't read CSS variables. */
  const resolveColor = (c) => {
    const m = /^var\((--[\w-]+)\)$/.exec(c);
    return m ? getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim() : c;
  };

  // ---------- Timeline ----------
  // Off: the map shows every order. On: only orders placed by the cursor date; an order travels
  // from its order date to its shipping date (the dataset's shipping days), then lands.
  const DAY = 864e5;
  const TL_MIN = Math.min(...DC.ORDERS.map((o) => +o.date));
  const TL_MAX = Math.max(...DC.ORDERS.map((o) => +o.shipDateObj));
  let tl = null; // { cursor, playing, raf, last, sig }
  const started = (o) => !tl || +o.date <= tl.cursor;
  const arrived = (o) => !tl || +o.shipDateObj <= tl.cursor;
  const progress = (o) => Math.min(1, Math.max(0, (tl.cursor - o.date) / Math.max(1, o.shipDateObj - o.date)));
  const inScope = () => inMarket().filter((o) => !state.country || o.country === state.country);

  let marketDropdown, landLayer, routeLayer, storeLayer, bubbleLayer;

  function mount(view) {
    view.innerHTML = `
      <header class="page-header">
        <div class="page-title">
          <h1 tabindex="-1">Operations overview</h1>
          <p class="subtitle">Orders, delivery and exceptions across the DataCo database</p>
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
              <p class="subtitle" id="map-sub"></p>
            </div>
            <div class="map-actions">
              <div id="color-by"></div>
              <button type="button" class="btn map-action" id="tl-toggle" aria-pressed="false">${TL_ICON}<span>Timeline</span></button>
              <button type="button" class="btn map-action" id="list-toggle" aria-pressed="false" aria-controls="ship-panel" hidden>${LIST_ICON}<span>Shipments</span></button>
              <button type="button" class="btn map-action map-full-btn" id="map-full" aria-pressed="false">${FULL_ICON}<span>Full screen</span></button>
            </div>
          </div>
          <div class="map-toolbar">
            <div class="map-toggles" role="group" aria-label="Show on map" id="map-toggles"></div>
            <span class="map-key" id="map-key">${KEY_2D}</span>
          </div>
          <div class="map-wrap">
            <svg id="map" role="group" aria-label="World map of destinations"></svg>
            <div class="map-zoom" id="map-zoom" role="group" aria-label="Zoom">
              <button type="button" class="map-zoom-btn" data-zoom="in" aria-label="Zoom in"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"/></svg></button>
              <button type="button" class="map-zoom-btn" data-zoom="out" aria-label="Zoom out"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h9"/></svg></button>
              <button type="button" class="map-zoom-btn" data-zoom="reset" aria-label="Show the whole world"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/></svg></button>
            </div>
            <p class="map-empty" id="map-empty" hidden>Nothing to show. Turn on an outcome above the map.</p>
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
          <div class="timeline" id="timeline" role="group" aria-label="Timeline" hidden>
            <button type="button" class="btn tl-play" id="tl-play"></button>
            <div class="tl-track">
              <div class="tl-marks" id="tl-marks" aria-hidden="true"></div>
              <input type="range" id="tl-range" min="${TL_MIN}" max="${TL_MAX}" step="${DAY}" value="${TL_MIN}" aria-label="Date on the timeline">
            </div>
            <div class="tl-read"><output class="tl-date" id="tl-date" for="tl-range"></output><span class="tl-count" id="tl-count"></span></div>
            <button type="button" class="icon-button tl-close" id="tl-close" aria-label="Close timeline">${DC.ICON.close}</button>
          </div>
          <div class="route-card" id="route-card" role="region" aria-label="Selected route" aria-live="polite" hidden></div>
          <p class="caption" id="map-caption">${CAPTION_2D}</p>
        </div>
        <div class="list-panel" id="ship-panel">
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
        <p>Source: the DataCo 3NF database (12 tables, SQL in <code>sql/</code>): ${DC.plural(DC.ORDERS.length, "order")} with ${DC.ORDERS.reduce((a, o) => a + o.items.length, 0)} order items, joined into <code>data/orders.js</code>.</p>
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
    vb = { x: 0, y: 0, w: DC.MAP.width, h: DC.MAP.height };
    applyViewBox();
    bindZoom(map);
    $("#map-toggles").addEventListener("click", (e) => {
      const b = e.target.closest("[data-show]");
      if (!b || b.getAttribute("aria-disabled") === "true") return;
      show[b.dataset.show] = !show[b.dataset.show];
      store(SHOW_KEY, JSON.stringify(show));
      hideTip();
      if (state.route && !show[DC.byId.get(state.route).outcome]) state.route = null;
      refreshSelection();
    });
    landLayer = DC.svg("g", {}); routeLayer = DC.svg("g", {}); storeLayer = DC.svg("g", {}); bubbleLayer = DC.svg("g", {});
    DC.MAP.countries.forEach((c) => landLayer.appendChild(DC.svg("path", { d: c.d, class: "land", "data-id": c.id || "" })));
    map.append(landLayer, routeLayer, storeLayer, bubbleLayer);

    $$(".seg [data-view]").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
    $("#m3-reset").addEventListener("click", () => DC.map3d.resetView());
    $("#m3-play").addEventListener("click", () => { DC.map3d.setPlaying(!DC.map3d.isPlaying()); paintPlay(); });
    $("#map-full").addEventListener("click", () => setFull(!isFull()));
    $("#list-toggle").addEventListener("click", () => setListOpen($(".map-module").classList.contains("list-closed")));
    DC.dropdown($("#color-by"), {
      label: "Color routes by", value: colorBy, align: "right",
      options: Object.entries(COLOR_BY).map(([value, c]) => ({ value, label: "Color: " + c.label })),
      onChange: (v) => { colorBy = v; store(COLOR_KEY, v); hideTip(); renderMap(inMarket()); update3d(); },
    });
    $("#tl-toggle").addEventListener("click", () => (tl ? closeTimeline() : openTimeline()));
    $("#tl-close").addEventListener("click", () => { closeTimeline(); $("#tl-toggle").focus(); });
    $("#tl-play").addEventListener("click", () => setTlPlaying(!tl.playing));
    $("#tl-range").addEventListener("input", (e) => { setTlPlaying(false); tl.cursor = +e.target.value; tlUpdate(); });
    render();
    // 3D stays the choice for this tab, but phones start in 2D (plan 5.6).
    if (sessionStorage.getItem("dataco.mapView") === "3d" && window.innerWidth >= 760) setView("3d");
  }

  // ---------- 2D / 3D switch ----------
  const SUB_2D = (by) => `Bubble = orders per destination country, split by ${by}; lines = routes from the registered location`;
  const SUB_3D = (by) => `Warehouses = registered locations; cube stacks = orders per destination, colored by ${by}`;
  const KEY_2D = `<span class="key key-square"></span>Registered location`;
  const KEY_3D = `Canceled orders have no vehicle`;
  const CAPTION_2D = "Ctrl + scroll to zoom. Air or truck is assumed (the data has no transport column).";
  const CAPTION_3D = "One cube = one order. Air or truck is assumed (the data has no transport column).";
  const TL_ICON = `<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.75"/><path d="M8 4.75V8l2.25 1.5"/></svg>`;
  const LIST_ICON = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01"/></svg>`;
  const FULL_ICON = `<svg viewBox="0 0 16 16" aria-hidden="true"><path class="i-open" d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/><path class="i-close" d="M6 2.5V6H2.5M13.5 6H10V2.5M10 13.5V10h3.5M2.5 10H6v3.5"/></svg>`;

  // ---------- Full screen ----------
  // The map module (map + shipment list) covers the window (CSS class), and the browser goes full
  // screen on the whole page so the tooltip, drawer and toasts still show above it.
  const isFull = () => !!document.querySelector(".map-module.is-full");
  function setListOpen(open) {
    $(".map-module").classList.toggle("list-closed", !open);
    $("#list-toggle").setAttribute("aria-pressed", String(open));
  }
  function setFull(on) {
    const panel = $(".map-module"), btn = $("#map-full");
    if (!panel || on === isFull()) return;
    panel.classList.toggle("is-full", on);
    $("#list-toggle").hidden = !on;
    if (on) setListOpen(window.innerWidth >= 1000); // beside the map on wide screens, closed over it on narrow ones
    else panel.classList.remove("list-closed");
    document.body.classList.toggle("map-is-full", on);
    btn.setAttribute("aria-pressed", String(on));
    btn.querySelector("span").textContent = on ? "Exit full screen" : "Full screen";
    hideTip();
    const doc = document.documentElement;
    if (on && doc.requestFullscreen && !document.fullscreenElement) doc.requestFullscreen().catch(() => { /* window-sized only */ });
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    btn.focus();
  }
  // Esc in browser full screen leaves it: take the map out of full screen with it.
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && isFull()) setFull(false); });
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
    $("#map-caption").textContent = is3d ? CAPTION_3D : CAPTION_2D;
    $("#map-zoom").hidden = is3d;
    if (is3d) $("#map-empty").hidden = true;
    renderToggles(inMarket());
    renderKey(inMarket());
    $("#m3-play").hidden = !!tl;
    if (!is3d) { DC.map3d.destroy(); return; }
    $("#m3-loading").hidden = false;
    $("#m3-loading").textContent = "Loading 3D view…";
    DC.map3d.mount($("#map3d"), {
      onOpenOrder: (id) => DC.openDrawer(id, $(".seg [data-view='3d']")),
      onSelectCountry: selectCountry,
      onSelectRoute: selectRoute,
      onClear: clearSelection,
      colorOf: (o) => resolveColor(colorOf(o)),
      rankOf,
    }).then(() => {
      $("#m3-loading").hidden = true;
      paintPlay();
      update3d();
    }).catch((e) => {
      console.warn("3D view unavailable:", e);
      view = "3d"; setView("2d");
      const why = e && /WebGL/.test(e.message) ? "this browser has WebGL turned off" : "the 3D library couldn't be downloaded (no internet?)";
      DC.toast(`The 3D view couldn't start: ${why}. Showing the 2D map.`, "bad");
    });
  }
  function unmount() { stopTimeline(); setFull(false); DC.map3d.destroy(); view = "2d"; }
  function update3d(marketList = inMarket()) {
    if (view !== "3d" || !DC.map3d.active) return;
    DC.map3d.update(onMap(marketList), state.country, state.route, { timeline: !!tl });
    if (tl) DC.map3d.setTime(tl.cursor);
  }

  // ---------- Timeline ----------
  function openTimeline() {
    tl = { cursor: TL_MIN, playing: false, raf: 0, last: 0, sig: "" };
    $("#timeline").hidden = false;
    $("#tl-toggle").setAttribute("aria-pressed", "true");
    $("#m3-play").hidden = true;
    renderMap(inMarket());
    update3d();
    tlUpdate(true);
    setTlPlaying(true);
  }
  function stopTimeline() { if (tl) cancelAnimationFrame(tl.raf); tl = null; }
  function closeTimeline() {
    if (!tl) return;
    stopTimeline();
    $("#timeline").hidden = true;
    $("#tl-toggle").setAttribute("aria-pressed", "false");
    $("#m3-play").hidden = false;
    hideTip();
    renderMap(inMarket());
    update3d();
  }
  function setTlPlaying(on) {
    if (!tl) return;
    cancelAnimationFrame(tl.raf);
    if (on && tl.cursor >= TL_MAX) { tl.cursor = TL_MIN; tl.sig = ""; }
    tl.playing = on;
    tl.last = 0;
    if (on) tl.raf = requestAnimationFrame(tlTick);
    paintTimeline();
  }
  // Plays 3 days a second while an order is on its way; empty stretches go by at 120 days a
  // second and stop at the next order date, so every shipment gets its moment.
  function tlTick(now) {
    if (!tl || !tl.playing) return;
    const dt = tl.last ? Math.min(0.1, (now - tl.last) / 1000) : 0;
    tl.last = now;
    const list = onMap(inMarket());
    const moving = list.some((o) => started(o) && !arrived(o));
    let next = tl.cursor + (moving ? 3 : 120) * DAY * dt;
    if (!moving) {
      const upcoming = list.filter((o) => +o.date > tl.cursor).map((o) => +o.date);
      if (upcoming.length) next = Math.min(next, Math.min(...upcoming));
    }
    tl.cursor = Math.min(next, TL_MAX);
    if (tl.cursor >= TL_MAX) tl.playing = false;
    tlUpdate();
    if (tl.playing) tl.raf = requestAnimationFrame(tlTick);
  }
  /** Redraws the 2D map only when an order starts or lands; in between it just moves the dots. */
  function tlUpdate(force) {
    if (!tl) return;
    const list = onMap(inMarket());
    const sig = list.filter(started).length + "|" + list.filter(arrived).length;
    if (force || sig !== tl.sig) { tl.sig = sig; renderMap(inMarket()); } else placeTransit();
    if (view === "3d" && DC.map3d.active) DC.map3d.setTime(tl.cursor);
    paintTimeline();
  }
  function paintTimeline() {
    if (!tl) return;
    const list = onMap(inMarket());
    const placed = list.filter(started).length, moving = list.filter((o) => started(o) && !arrived(o)).length;
    $("#tl-range").value = tl.cursor;
    $("#tl-range").setAttribute("aria-valuetext", DC.fmtDate(new Date(tl.cursor)));
    $("#tl-date").textContent = DC.fmtDate(new Date(tl.cursor));
    $("#tl-count").textContent = `${placed} of ${plural(list.length, "order")} placed` + (moving ? ` · ${moving} on the way` : "");
    $("#tl-play").textContent = tl.playing ? "Pause" : tl.cursor >= TL_MAX ? "Replay" : "Play";
  }
  function renderTlMarks(list) {
    $("#tl-marks").innerHTML = list.map((o) =>
      `<span class="tl-mark" style="left:${((o.date - TL_MIN) / (TL_MAX - TL_MIN)) * 100}%; --c:${colorOf(o)}"></span>`).join("");
  }
  function placeTransit() {
    $$("#map .transit-dot").forEach((dot) => {
      const o = DC.byId.get(+dot.dataset.route), path = $(`#map .route[data-route="${o.id}"]`);
      if (!path) return;
      const pt = path.getPointAtLength(progress(o) * path.getTotalLength());
      dot.setAttribute("cx", pt.x); dot.setAttribute("cy", pt.y);
    });
  }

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
      DC.statCard({ title: "Shipments", subtitle: "Orders in database", icon: "box", tone: "hero",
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
  // Zoom and pan change the SVG viewBox. Marks keep their screen size: radii and text are divided
  // by the zoom factor k here, stroke widths use the --k variable in the CSS.
  let vb = null;
  const MAX_ZOOM = 8;
  const zoomK = () => DC.MAP.width / vb.w;
  function applyViewBox() {
    const W = DC.MAP.width, H = DC.MAP.height;
    vb.w = Math.min(W, Math.max(W / MAX_ZOOM, vb.w)); vb.h = (vb.w * H) / W;
    vb.x = Math.min(W - vb.w, Math.max(0, vb.x)); vb.y = Math.min(H - vb.h, Math.max(0, vb.y));
    const map = $("#map");
    map.setAttribute("viewBox", `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    map.style.setProperty("--k", zoomK());
    map.classList.toggle("is-zoomed", zoomK() > 1.001);
    const btn = (z) => $(`[data-zoom="${z}"]`);
    if (btn("in")) {
      btn("in").disabled = zoomK() >= MAX_ZOOM - 0.001;
      btn("out").disabled = btn("reset").disabled = zoomK() <= 1.001;
    }
  }
  /** Zoom by factor around a point in map units (default: the centre of the view). */
  function zoomBy(factor, px, py) {
    if (px === undefined) { px = vb.x + vb.w / 2; py = vb.y + vb.h / 2; }
    const w = Math.min(DC.MAP.width, Math.max(DC.MAP.width / MAX_ZOOM, vb.w / factor)), s = w / vb.w;
    vb = { x: px - (px - vb.x) * s, y: py - (py - vb.y) * s, w, h: vb.h * s };
    applyViewBox();
    hideTip();
    renderMap(inMarket());
  }
  function bindZoom(map) {
    const toMap = (e) => {
      const r = map.getBoundingClientRect();
      return [vb.x + ((e.clientX - r.left) / r.width) * vb.w, vb.y + ((e.clientY - r.top) / r.height) * vb.h];
    };
    $("#map-zoom").addEventListener("click", (e) => {
      const b = e.target.closest("[data-zoom]");
      if (!b) return;
      if (b.dataset.zoom === "in") zoomBy(1.6);
      else if (b.dataset.zoom === "out") zoomBy(1 / 1.6);
      else { vb = { x: 0, y: 0, w: DC.MAP.width, h: DC.MAP.height }; applyViewBox(); renderMap(inMarket()); }
    });
    // Ctrl/Cmd + wheel (and trackpad pinch) zooms; a plain wheel keeps scrolling the page.
    map.addEventListener("wheel", (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const [px, py] = toMap(e);
      zoomBy(Math.exp(-e.deltaY * 0.0025), px, py);
    }, { passive: false });
    map.addEventListener("dblclick", (e) => {
      if (e.target.closest(".bubble, .route-hit, .store")) return;
      const [px, py] = toMap(e);
      zoomBy(e.shiftKey ? 1 / 1.6 : 1.6, px, py);
    });
    // Drag to pan when zoomed in. A drag doesn't count as a click on what's under the pointer.
    let drag = null, dragged = false;
    map.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || zoomK() <= 1.001) return;
      drag = { x: e.clientX, y: e.clientY, vx: vb.x, vy: vb.y, id: e.pointerId };
      dragged = false;
    });
    map.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!dragged && Math.hypot(dx, dy) < 4) return;
      if (!dragged) { dragged = true; map.setPointerCapture(drag.id); map.classList.add("is-panning"); hideTip(); }
      const s = vb.w / map.getBoundingClientRect().width;
      vb.x = drag.vx - dx * s; vb.y = drag.vy - dy * s;
      applyViewBox();
    });
    const end = () => { drag = null; map.classList.remove("is-panning"); };
    map.addEventListener("pointerup", end);
    map.addEventListener("pointercancel", end);
    map.addEventListener("click", (e) => { if (dragged) { e.stopPropagation(); dragged = false; } }, true);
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
  /** Pie slices from 12 o'clock, clockwise. parts: [{n, color}] with n > 0. */
  function pie(cx, cy, r, parts) {
    const total = parts.reduce((a, p) => a + p.n, 0);
    if (parts.length === 1) return [DC.svg("circle", { cx, cy, r, style: `fill:${parts[0].color}` })];
    let a0 = 0;
    return parts.map((p) => {
      const a1 = a0 + (p.n / total) * 2 * Math.PI;
      const x0 = cx + r * Math.sin(a0), y0 = cy - r * Math.cos(a0), x1 = cx + r * Math.sin(a1), y1 = cy - r * Math.cos(a1);
      const el = DC.svg("path", { d: `M${cx},${cy}L${x0},${y0}A${r},${r} 0 ${a1 - a0 > Math.PI ? 1 : 0},1 ${x1},${y1}Z`, style: `fill:${p.color}` });
      a0 = a1;
      return el;
    });
  }

  const SHOW_LABEL = { ontime: "On time", early: "Early", late: "Late", canceled: "Canceled" };
  function renderToggles(marketList) {
    const count = (k) => marketList.filter((o) => o.outcome === k).length;
    const chip = (key, swatch, label, n, disabled) =>
      `<button type="button" class="map-toggle" data-show="${key}" aria-pressed="${show[key]}"${disabled ? ' aria-disabled="true" title="Turn on Late to see late routes"' : ""}>
        ${swatch}<span>${label}</span>${n === null ? "" : `<b>${n}</b>`}</button>`;
    $("#map-toggles").innerHTML =
      OUTCOMES.map((k) => chip(k, colorBy === "outcome" ? `<span class="key key-dot" style="--c:${OUTCOME[k].color}"></span>` : "", SHOW_LABEL[k], count(k))).join("") +
      `<span class="map-toggles-sep" aria-hidden="true"></span>` +
      chip("lateRoute", `<span class="key key-dash"></span>`, "Late route", view === "3d" ? null : count("late"), !show.late || view === "3d");
  }

  /** Legend: the outcome chips are the legend for Outcome; other color modes list their keys. */
  function renderKey(marketList) {
    const by = CB().label.toLowerCase();
    $("#map-sub").textContent = view === "3d" ? SUB_3D(by) : SUB_2D(by);
    const store2d = view === "3d" ? "" : `<span class="map-key-item">${KEY_2D}</span>`;
    if (colorBy === "outcome") { $("#map-key").innerHTML = view === "3d" ? KEY_3D : KEY_2D; return; }
    const present = new Set(onMap(marketList).map((o) => CB().of(o)));
    $("#map-key").innerHTML = CB().keys.filter((k) => present.has(k)).map((k) =>
      `<span class="map-key-item"><span class="key key-dot" style="--c:${CB().color(k)}"></span>${esc(CB().name(k))}</span>`).join("") + store2d;
  }

  function renderMap(marketList) {
    const k = zoomK();
    const visible = onMap(marketList).filter(started);
    const landed = visible.filter(arrived);
    renderToggles(marketList);
    renderKey(marketList);
    if (tl) renderTlMarks(onMap(marketList));
    $("#map-empty").hidden = view === "3d" || visible.length > 0;
    const hit = new Set(marketList.map((o) => o.iso));
    $$(".land", landLayer).forEach((p) => p.classList.toggle("has-orders", hit.has(p.dataset.id)));

    routeLayer.replaceChildren();
    const routed = visible.filter((o) => o.destXY && o.originXY);
    // Late routes over the others, the selected route on top.
    const rank = (o) => (o.id === state.route ? 2 : o.late && show.lateRoute ? 1 : 0);
    routed.sort((x, y) => rank(x) - rank(y)).forEach((o) => {
      const d = routePath(o.originXY, o.destXY, o.transport === "air");
      const isSel = state.route === o.id;
      const dim = state.route ? !isSel : state.country && o.country !== state.country;
      const path = DC.svg("path", {
        d, class: "route out-" + o.outcome + (o.late && show.lateRoute ? " is-late" : "") + (dim ? " is-dim" : "") + (isSel ? " is-selected" : ""),
        style: `stroke:${colorOf(o)}`, "data-route": o.id,
      });
      const hitPath = DC.svg("path", { d, class: "route-hit" });
      bindTip(hitPath, () => routeTip(o));
      hitPath.addEventListener("mouseenter", () => path.classList.add("is-hover"));
      hitPath.addEventListener("mouseleave", () => path.classList.remove("is-hover"));
      hitPath.addEventListener("click", () => selectRoute(o.id));
      routeLayer.append(path, hitPath);
      if (isSel) {
        routeLayer.appendChild(DC.svg("circle", { cx: o.destXY[0], cy: o.destXY[1], r: 5 / k, class: "route-end", style: `stroke:${colorOf(o)}` }));
      }
    });
    // Timeline: a dot travels each route while the order is on its way.
    routed.filter((o) => !arrived(o)).forEach((o) => {
      routeLayer.appendChild(DC.svg("circle", { r: 4.5 / k, class: "transit-dot", "data-route": o.id, style: `fill:${colorOf(o)}` }));
    });
    if (tl) placeTransit();

    storeLayer.replaceChildren();
    const storeCounts = new Map();
    visible.forEach((o) => storeCounts.set(o.origin, (storeCounts.get(o.origin) || 0) + 1));
    storeCounts.forEach((n, name) => {
      const s = DC.stores.get(name);
      if (!s.xy) return; // no valid coordinates for this location
      const size = 7 / k;
      const r = DC.svg("rect", { x: s.xy[0] - size / 2, y: s.xy[1] - size / 2, width: size, height: size, rx: 1.5 / k, class: "store" });
      bindTip(r, () => `<strong>${esc(name)}</strong><div class="tt-row"><span>Registered location (store, per data dictionary)</span></div>${ttRow("Orders on the map", n)}`);
      storeLayer.appendChild(r);
    });

    bubbleLayer.replaceChildren();
    const byCountry = new Map();
    landed.forEach((o) => {
      if (!o.destXY) return;
      if (!byCountry.has(o.country)) byCountry.set(o.country, { country: o.country, xy: o.destXY, list: [] });
      byCountry.get(o.country).list.push(o);
    });
    [...byCountry.values()].sort((a, b) => b.list.length - a.list.length).forEach((g) => {
      const m = metrics(g.list);
      const cb = CB(), n = {};
      cb.keys.forEach((key) => { n[key] = g.list.filter((o) => cb.of(o) === key).length; });
      const r = (9 + 5 * Math.sqrt(m.orders - 1)) / k;
      const [cx, cy] = g.xy;
      const selected = state.country === g.country;
      const parts = cb.keys.filter((key) => n[key]).map((key) => ({ n: n[key], color: cb.color(key) }));
      const summary = cb.keys.filter((key) => n[key]).map((key) => `${n[key]} ${cb.name(key)}`).join(", ");
      const el = DC.svg("g", {
        class: "bubble" + (selected ? " is-selected" : "") + (state.country && !selected ? " is-dim" : ""),
        tabindex: 0, role: "button", "aria-pressed": selected ? "true" : "false",
        "aria-label": `${g.country}: ${plural(m.orders, "order")} (${summary}), net sales ${money(m.sales)}. Press Enter to filter.`,
      });
      pie(cx, cy, r, parts).forEach((s) => el.appendChild(s));
      el.appendChild(DC.svg("circle", { cx, cy, r, class: "ring" }));
      const label = DC.svg("text", { x: cx, y: cy, class: "bubble-n", "font-size": 11.5 / k, dy: "0.35em" });
      label.textContent = m.orders;
      el.appendChild(label);
      el.appendChild(DC.svg("circle", { cx, cy, r: Math.max(r + 4 / k, 12 / k), fill: "transparent" })); // larger hit area
      bindTip(el, () => `<strong>${esc(g.country)}</strong>` + ttRow("Orders on the map", m.orders) +
        cb.keys.filter((key) => n[key]).map((key) => ttRow(`<span class="tt-swatch" style="background:${cb.color(key)}"></span>${esc(cb.name(key))}`, n[key])).join("") +
        ttRow("Net sales", money(m.sales)));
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
    update3d(marketList);
    renderRouteCard();
    markListSelection(true);
    paintTimeline();
  }
  function routeTip(o) {
    return `<strong>Order #${o.id}</strong>` + ttRow("From", esc(o.origin)) + ttRow("To", `${esc(o.cityEn)}, ${esc(o.country)}`) +
      ttRow("Status", OUTCOME[o.outcome].label + (o.late ? ` (+${plural(o.delay, "day")})` : "")) +
      (colorBy === "outcome" ? "" : ttRow(CB().label, esc(CB().name(CB().of(o))))) +
      (tl && !arrived(o) ? ttRow("On the way", `arrives ${DC.fmtDate(o.shipDateObj)}`) : "") +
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
    else if (isFull()) setFull(false); // window-sized full screen (no browser full screen)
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
        const o = DC.byId.get(id);
        // Timeline: an order not placed yet jumps the timeline to the day it lands.
        if (tl && !started(o)) { setTlPlaying(false); tl.cursor = +o.shipDateObj; tl.sig = ""; }
        if (isFull()) { state.route = state.route === id ? null : id; refreshSelection(); return; } // route card has "Open order"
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
    if (state.route && !onMap(list).some((o) => o.id === state.route)) state.route = null;
    renderMap(marketList);
    update3d(marketList);
    renderRouteCard();
    renderList(list);
    paintTimeline();
    renderQuarterChart(list);
    renderModeChart(list);
    renderDeptChart(list);
  }

  DC.screens = DC.screens || {};
  DC.screens.overview = { title: "Operations overview", mount, update: render, unmount };
})(window.DC);
