/* Shared data, helpers and the decision store.
   Data: window.DATACO_ORDERS (tools/build_data.py, joined from the 3NF tables), window.WORLD_MAP (tools/map/build_map.mjs).
   Metric definitions follow dashboard_plan.md section 9. */
window.DC = window.DC || {};
(function (DC) {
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
  const CITY_EN = { "Viena": "Vienna", "Yakarta": "Jakarta", "Berlín": "Berlin", "Gómel": "Gomel", "Seúl": "Seoul" };

  // Any other country name is matched through the browser's own
  // Spanish and English country names, then placed at the centre of its largest land area.
  const norm = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
  const ALIASES = { // DataCo spellings that differ from the standard Spanish names
    costademarfil: "CI", hongkong: "HK", republicadelcongo: "CG", suazilandia: "SZ", macedonia: "MK",
    republicacheca: "CZ", timororiental: "TL", birmania: "MM", myanmarbirmania: "MM", estadosunidos: "US",
  };
  const EN_OVERRIDE = { US: "United States", CD: "DR Congo", CG: "Republic of the Congo", HK: "Hong Kong", MM: "Myanmar" };
  const countryIndex = (() => {
    const index = new Map();
    const byA2 = new Map(window.WORLD_MAP.countries.filter((c) => c.a2).map((c) => [c.a2, c]));
    let dnEs = null, dnEn = null;
    try {
      dnEs = new Intl.DisplayNames(["es"], { type: "region", fallback: "none" });
      dnEn = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
    } catch (e) { /* very old browser: only the fixed table below works */ }
    const entry = (a2) => {
      const m = byA2.get(a2);
      return { a2, en: EN_OVERRIDE[a2] || (dnEn && dnEn.of(a2)) || (m && m.name) || a2, id: m ? m.id : null, lonlat: m ? m.c : null };
    };
    if (dnEs) {
      const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
      for (const x of A) for (const y of A) {
        const a2 = x + y, es = dnEs.of(a2), en = dnEn.of(a2);
        if (!es && !en) continue;
        const e = entry(a2);
        if (es) index.set(norm(es), e);
        if (en && !index.has(norm(en))) index.set(norm(en), e);
      }
    }
    byA2.forEach((m, a2) => { if (!index.has(norm(m.name))) index.set(norm(m.name), entry(a2)); });
    Object.entries(ALIASES).forEach(([k, a2]) => index.set(k, entry(a2)));
    return index;
  })();
  /** Spanish country name -> [English name, world-atlas id or null, [lon, lat] or null]. Unknown -> null. */
  DC.resolveCountry = function (es) {
    if (COUNTRIES[es]) return COUNTRIES[es];
    const e = countryIndex.get(norm(es));
    return e ? [e.en, e.id, e.lonlat] : null;
  };
  // Assumed transport rule (plan 10.2): truck only from the US mainland to a destination reachable by land.
  const TRUCK_COUNTRIES = new Set(["United States", "Canada", "Mexico", "Guatemala", "Belize", "Honduras", "El Salvador", "Nicaragua", "Costa Rica", "Panama"]);
  DC.ISLAND_STATES = new Set(["PR", "HI"]);

  DC.AWAITING = { SUSPECTED_FRAUD: "Fraud check", PAYMENT_REVIEW: "Payment review", PENDING_PAYMENT: "Pending payment", ON_HOLD: "On hold" };
  DC.STATUS_LABEL = {
    SUSPECTED_FRAUD: "Suspected fraud", PAYMENT_REVIEW: "Payment review", PENDING_PAYMENT: "Pending payment",
    ON_HOLD: "On hold", COMPLETE: "Complete", CLOSED: "Closed", PROCESSING: "Processing", PENDING: "Pending", CANCELED: "Canceled",
  };
  DC.OUTCOME = {
    late: { label: "Late", color: "var(--late)", hex: "#E5484D" },
    ontime: { label: "On time", color: "var(--navy)", hex: "#2F4CB3" },
    early: { label: "Early", color: "var(--sky)", hex: "#6C94F0" },
    canceled: { label: "Canceled", color: "var(--ink-3)", hex: "#A0A7B4" },
  };
  const OUTCOME_FROM_STATUS = { "Late delivery": "late", "Shipping on time": "ontime", "Advance shipping": "early", "Shipping canceled": "canceled" };
  DC.MODES = ["Same Day", "First Class", "Second Class", "Standard Class"];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  // ---------- Helpers ----------
  DC.$ = (sel, root) => (root || document).querySelector(sel);
  DC.$$ = (sel, root) => [...(root || document).querySelectorAll(sel)];
  DC.esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  DC.money = (v, dp = 0) => (v < 0 ? "−$" : "$") + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  DC.pct = (v) => Math.round(v * 100) + "%";
  DC.signed = (v, dp = 1) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(dp);
  DC.plural = (n, one, many) => n + " " + (n === 1 ? one : many || one + "s");
  DC.fmtDate = (d) => d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
  DC.fmtTime = (d) => String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  DC.fmtDateTime = (d) => DC.fmtDate(d) + ", " + DC.fmtTime(d);
  // "YYYY-MM-DD HH:MM[:SS]" (3NF sheet, SQL) or "M/D/YYYY H:MM" (original DataCo export). Unreadable -> null.
  const ISO_DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::\d{2})?$/;
  const US_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2})$/;
  const parseDate = (DC.parseDate = (s) => {
    let m = ISO_DATE.exec(String(s).trim());
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    m = US_DATE.exec(String(s).trim());
    return m ? new Date(+m[3], +m[1] - 1, +m[2], +m[4], +m[5]) : null;
  });
  DC.svg = (tag, attrs) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  };

  // Natural Earth projection with the parameters the map was built with.
  const MAP = (DC.MAP = window.WORLD_MAP);
  DC.project = function (lon, lat) {
    const l = (lon * Math.PI) / 180, p = (lat * Math.PI) / 180, p2 = p * p, p4 = p2 * p2;
    const x = l * (0.8707 - 0.131979 * p2 + p4 * (-0.013791 + p4 * (0.003971 * p2 - 0.001529 * p4)));
    const y = p * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4)));
    return [MAP.translate[0] + MAP.scale * x, MAP.translate[1] - MAP.scale * y];
  };
  (function checkProjection() {
    const [x, y] = DC.project(MAP.check.lonlat[0], MAP.check.lonlat[1]);
    if (Math.abs(x - MAP.check.xy[0]) > 0.5 || Math.abs(y - MAP.check.xy[1]) > 0.5) console.warn("Map projection mismatch", [x, y], MAP.check.xy);
  })();

  // ---------- Prepare orders ----------
  // Data: the 3NF tables joined into orders (data/orders.js, same shape the database queries return).
  const source = window.DATACO_ORDERS;
  try { localStorage.removeItem("dataco.import.v1"); } catch (e) { /* left over from the removed Import screen */ }

  DC.stores = new Map(); // "City, ST" -> {name, lat, lon, n, xy}
  DC.ORDERS = source.map((o) => {
    const c = DC.resolveCountry(o.countryEs) || [o.countryEs, null, null];
    const origin = o.originCity + ", " + o.originState;
    if (!DC.stores.has(origin)) DC.stores.set(origin, { name: origin, lat: 0, lon: 0, n: 0 });
    const s = DC.stores.get(origin);
    if (o.lat !== null && o.lon !== null) { s.lat += o.lat; s.lon += o.lon; s.n += 1; } // invalid coordinates are null
    const outcome = OUTCOME_FROM_STATUS[o.delivery];
    const truck = !DC.ISLAND_STATES.has(o.originState) && TRUCK_COUNTRIES.has(c[0]);
    return Object.assign({}, o, {
      sourceStatus: o.status, version: 0,
      country: c[0], iso: c[1], destLonLat: c[2],
      cityEn: CITY_EN[o.city] || o.city,
      origin, outcome,
      shipped: outcome !== "canceled",
      late: outcome === "late",
      delay: o.realDays - o.plannedDays,
      date: parseDate(o.orderDate), shipDateObj: parseDate(o.shipDate),
      total: o.items.reduce((a, i) => a + i.total, 0),
      profit: o.items.reduce((a, i) => a + i.profit, 0),
      transport: truck ? "truck" : "air",
      customer: o.firstName + " " + o.lastName,
    });
  });
  // Group nearby coordinates of one city + state into one marker (plan 5.3).
  DC.stores.forEach((s) => {
    if (s.n) { s.lat /= s.n; s.lon /= s.n; s.xy = DC.project(s.lon, s.lat); } else { s.xy = null; }
  });
  DC.ORDERS.forEach((o) => {
    o.originXY = DC.stores.get(o.origin).xy;
    o.destXY = o.destLonLat ? DC.project(o.destLonLat[0], o.destLonLat[1]) : null;
  });
  DC.ORDERS.sort((a, b) => b.date - a.date);
  DC.byId = new Map(DC.ORDERS.map((o) => [o.id, o]));
  DC.isAwaiting = (o) => o.status in DC.AWAITING;
  DC.titleCase = (s) => s.charAt(0) + s.slice(1).toLowerCase();

  // Customers: one entry per Customer Id, newest order first (names repeat, so count by ID).
  DC.customersById = new Map();
  DC.ORDERS.forEach((o) => {
    if (!DC.customersById.has(o.customerId)) {
      DC.customersById.set(o.customerId, {
        id: o.customerId, name: o.customer, segment: o.segment, origin: o.origin,
        street: o.street, zipcode: o.zipcode, orders: [],
      });
    }
    DC.customersById.get(o.customerId).orders.push(o);
  });
  DC.CUSTOMERS = [...DC.customersById.values()];

  // Products: totals over all order items. Margin = profit / net sales.
  DC.PRODUCTS = (() => {
    const map = new Map();
    DC.ORDERS.forEach((o) => o.items.forEach((i) => {
      if (!map.has(i.productId)) {
        map.set(i.productId, {
          id: i.productId, name: i.product, category: i.category, department: i.department,
          price: i.price, image: i.image, units: 0, lines: 0, sales: 0, gross: 0, discount: 0, profit: 0, orders: new Set(),
        });
      }
      const p = map.get(i.productId);
      p.units += i.qty; p.lines += 1; p.sales += i.total; p.gross += i.sales != null ? i.sales : i.price * i.qty; // Sales = before discount
      p.discount += i.discount; p.profit += i.profit; p.orders.add(o.id);
    }));
    return [...map.values()].map((p) => Object.assign(p, {
      margin: p.sales ? p.profit / p.sales : 0,
      discountRate: p.gross ? p.discount / p.gross : 0,
    }));
  })();

  // ---------- Metrics (plan section 9) ----------
  DC.metrics = function (list) {
    const shipped = list.filter((o) => o.shipped);
    const late = shipped.filter((o) => o.late);
    const byStatus = (s) => list.filter((o) => o.status === s).length;
    return {
      orders: list.length,
      items: list.reduce((a, o) => a + o.items.length, 0),
      customers: new Set(list.map((o) => o.customerId)).size,
      shipped: shipped.length,
      late: late.length,
      onTime: shipped.length ? 1 - late.length / shipped.length : null,
      avgVsPlan: shipped.length ? shipped.reduce((a, o) => a + o.delay, 0) / shipped.length : null,
      sales: list.reduce((a, o) => a + o.total, 0),
      profit: list.reduce((a, o) => a + o.profit, 0),
      lossOrders: list.filter((o) => o.profit < 0).length,
      awaiting: list.filter(DC.isAwaiting).length,
      fraud: byStatus("SUSPECTED_FRAUD"),
      payment: byStatus("PENDING_PAYMENT") + byStatus("PAYMENT_REVIEW"),
      onHold: byStatus("ON_HOLD"),
    };
  };

  // ---------- Exceptions: decision rules (plan 6.3a) ----------
  DC.ACTIONS = {
    approve: { label: "Approve", past: "approved" },
    cancel: { label: "Cancel order", past: "canceled" },
    escalate: { label: "Escalate", past: "escalated" },
  };
  const NEXT_STATUS = {
    approve: { SUSPECTED_FRAUD: "PROCESSING", PAYMENT_REVIEW: "PROCESSING", PENDING_PAYMENT: "PROCESSING", ON_HOLD: "PROCESSING" },
    cancel: { SUSPECTED_FRAUD: "CANCELED", PAYMENT_REVIEW: "CANCELED", PENDING_PAYMENT: "CANCELED", ON_HOLD: "CANCELED" },
    escalate: { SUSPECTED_FRAUD: "ON_HOLD", PAYMENT_REVIEW: "ON_HOLD", PENDING_PAYMENT: "ON_HOLD", ON_HOLD: "ON_HOLD" },
  };
  /** Returns {to} if allowed, or {blocked: reason}. */
  DC.ruleFor = function (o, action) {
    if (!DC.isAwaiting(o)) return { blocked: "This order is not awaiting a decision." };
    if (action === "approve" && o.outcome === "canceled") return { blocked: "The shipment is already canceled, so the order can't be released." };
    return { to: NEXT_STATUS[action][o.status] };
  };

  // ---------- Decision store ----------
  // Stands in for the database in this static prototype. One localStorage key holds the
  // status changes AND the audit log, so a decision is written with a single setItem:
  // both parts are saved together or not at all, like one database transaction.
  // Each order carries a version number for optimistic locking: a decision only commits
  // if the version is still the one the user saw (open two tabs to see a conflict).
  const KEY = "dataco.decisions.v1";
  DC.TAB_USER = sessionStorage.getItem("dataco.user") || ("Manager " + Math.random().toString(16).slice(2, 6).toUpperCase());
  sessionStorage.setItem("dataco.user", DC.TAB_USER);

  const readStore = () => {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.orders && Array.isArray(s.audit)) return s;
    } catch (e) { /* corrupt store: start over */ }
    return { orders: {}, audit: [] };
  };
  function applyStore(s) {
    DC.ORDERS.forEach((o) => {
      const saved = s.orders[o.id];
      o.status = saved ? saved.status : o.sourceStatus;
      o.version = saved ? saved.version : 0;
    });
    DC.AUDIT = s.audit;
  }
  applyStore(readStore());

  class DecisionError extends Error {
    constructor(kind, message) { super(message); this.kind = kind; }
  }
  /**
   * Runs one decision as a transaction:
   * 1. read the latest saved state (the "lock" step), 2. check the version and the rule,
   * 3. build the status change and the audit entry, 4. commit both in one write.
   * Any error before step 4 leaves everything unchanged (rollback).
   */
  DC.decide = function (orderId, action, note, seenVersion, opts = {}) {
    const latest = readStore();
    applyStore(latest); // refresh memory with what other tabs saved
    const o = DC.byId.get(orderId);
    if (o.version !== seenVersion) {
      throw new DecisionError("conflict", `Order #${orderId} was already decided by someone else (now ${DC.STATUS_LABEL[o.status]}). Nothing was changed.`);
    }
    const rule = DC.ruleFor(o, action);
    if (rule.blocked) throw new DecisionError("blocked", rule.blocked);

    const next = { orders: Object.assign({}, latest.orders), audit: latest.audit.slice() };
    next.orders[orderId] = { status: rule.to, version: o.version + 1 };
    const entry = {
      no: latest.audit.length ? latest.audit[latest.audit.length - 1].no + 1 : 1,
      at: new Date().toISOString(), orderId, action, from: o.status, to: rule.to,
      note: note || "", user: DC.TAB_USER,
    };
    if (opts.failAudit) {
      throw new DecisionError("rollback", `The audit entry couldn't be written, so the whole decision was rolled back. Order #${orderId} is still ${DC.STATUS_LABEL[o.status]}.`);
    }
    next.audit.push(entry);
    localStorage.setItem(KEY, JSON.stringify(next)); // commit
    applyStore(next);
    return entry;
  };
  DC.resetDecisions = function () { localStorage.removeItem(KEY); applyStore(readStore()); };

  // Another tab saved a decision: reload and redraw.
  const listeners = [];
  DC.onStoreChange = (fn) => listeners.push(fn);
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY && e.key !== null) return;
    applyStore(readStore());
    listeners.forEach((fn) => fn());
  });
})(window.DC);
