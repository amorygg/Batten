/* Shared UI pieces: tooltip, dropdown, order drawer, confirm dialog, toast. */
(function (DC) {
  "use strict";
  const { $, $$, esc, money, plural } = DC;

  // ---------- Pills ----------
  DC.statusPill = (o) => `<span class="status status-${o.outcome}">${DC.OUTCOME[o.outcome].label}</span>`;
  DC.reasonFlag = (o) => DC.isAwaiting(o) ? `<span class="flag flag-${o.status.toLowerCase()}">${DC.AWAITING[o.status]}</span>` : "";
  DC.ICON = {
    air: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 9.5 14 5.5c.8-.3 1.2.7.5 1.1L4.3 12.2 2.6 11z"/><path d="M6.4 7.8 5 3.6l1.5-.5 3.4 3.5"/></svg>',
    truck: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 4h8v7h-8zM9.5 6.5h3l2 2.5V11h-5"/><circle cx="4.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/></svg>',
    chevron: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5l3-3"/></svg>',
    check: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.2 5 8.5l4.5-5"/></svg>',
    close: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8"/></svg>',
  };
  DC.routeText = (o) => `${o.origin} → ${o.cityEn}, ${o.country}`;

  // ---------- Stat card ----------
  const STAT_ICONS = {
    box: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6.5 10 3l7 3.5v7L10 17l-7-3.5z"/><path d="M3 6.5 10 10l7-3.5M10 10v7"/></svg>',
    truck: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 5h10v8H2zM12 8h3.5L18 11v2h-6"/><circle cx="5.5" cy="14.5" r="1.6"/><circle cx="14.5" cy="14.5" r="1.6"/></svg>',
    wallet: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="5" width="15" height="11" rx="2"/><path d="M2.5 8.5h15M13 12.2h1.5"/></svg>',
    alert: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3 18 17H2z"/><path d="M10 8.5v3.5M10 14.5v.01"/></svg>',
    log: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="3" width="12" height="14" rx="2"/><path d="M7 7h6M7 10h6M7 13h4"/></svg>',
  };
  /** One KPI card: title, subtitle, big number, secondary numbers. tone: "hero" | "alert" | "". */
  DC.statCard = function ({ title, subtitle, big, unit, pairs, icon, tone, link }) {
    return `
      <div class="stat-group card${tone ? " is-" + tone : ""}">
        <span class="stat-icon" aria-hidden="true">${STAT_ICONS[icon] || ""}</span>
        <div class="stat-head"><h2>${title}</h2></div>
        <p class="subtitle">${subtitle}</p>
        <p class="stat-big"><strong>${big}</strong>${unit ? `<span>${unit}</span>` : ""}${link ? `<a class="stat-link" href="${link.href}">${link.label}<span aria-hidden="true"> →</span></a>` : ""}</p>
        <dl class="stat-pair${pairs.length === 3 ? " stat-pair-3" : ""}">${pairs.map(([k, v, bad]) => `<div><dt>${k}</dt><dd class="num${bad ? " is-bad" : ""}">${v}</dd></div>`).join("")}</dl>
      </div>`;
  };

  // ---------- Tooltip ----------
  const tip = $("#tooltip");
  DC.showTip = function (html, evt, anchor) {
    tip.innerHTML = html;
    tip.hidden = false;
    let x, y;
    if (evt && evt.clientX !== undefined && evt.type !== "focus") { x = evt.clientX + 14; y = evt.clientY + 14; }
    else { const r = anchor.getBoundingClientRect(); x = r.right + 8; y = r.top; }
    const w = tip.offsetWidth, h = tip.offsetHeight;
    if (x + w > window.innerWidth - 8) x = Math.max(8, x - w - 28);
    if (y + h > window.innerHeight - 8) y = Math.max(8, window.innerHeight - h - 8);
    tip.style.left = x + "px"; tip.style.top = y + "px";
  };
  DC.hideTip = () => { tip.hidden = true; };
  DC.bindTip = function (el, htmlFn) {
    el.addEventListener("mousemove", (e) => DC.showTip(htmlFn(), e, el));
    el.addEventListener("mouseleave", DC.hideTip);
    el.addEventListener("focus", (e) => DC.showTip(htmlFn(), e, el));
    el.addEventListener("blur", DC.hideTip);
  };
  DC.ttRow = (label, value) => `<div class="tt-row"><span>${label}</span><b>${value}</b></div>`;

  // ---------- Dropdown (listbox) ----------
  // Replaces the native <select>: a button that opens a styled option list.
  // Keyboard: Enter/Space/ArrowDown open; arrows, Home/End and first letter move; Enter picks; Esc/Tab close.
  let dropdownSeq = 0;
  DC.dropdown = function (host, { label, options, value, onChange, align }) {
    const id = "dd" + ++dropdownSeq;
    let current = value, active = 0, open = false;
    host.classList.add("dropdown");
    host.innerHTML = `
      <button type="button" class="chip dropdown-button" id="${id}-btn" aria-haspopup="listbox" aria-expanded="false" aria-controls="${id}-list" aria-label="${esc(label)}">
        <span class="dropdown-value"></span>${DC.ICON.chevron}
      </button>
      <ul class="dropdown-list${align === "right" ? " align-right" : ""}" id="${id}-list" role="listbox" tabindex="-1" aria-label="${esc(label)}" hidden></ul>`;
    const btn = $(".dropdown-button", host), list = $(".dropdown-list", host);
    const labelOf = (v) => (options.find((o) => o.value === v) || options[0] || { label: "" }).label;

    function paint() {
      $(".dropdown-value", host).textContent = labelOf(current);
      list.innerHTML = options.map((o, i) => `
        <li role="option" id="${id}-o${i}" data-i="${i}" aria-selected="${o.value === current}" class="${i === active ? "is-active" : ""}">
          <span>${esc(o.label)}</span>${o.meta !== undefined ? `<span class="dropdown-meta">${esc(o.meta)}</span>` : ""}${DC.ICON.check}
        </li>`).join("");
      list.setAttribute("aria-activedescendant", `${id}-o${active}`);
    }
    function setOpen(next) {
      open = next;
      list.hidden = !open;
      btn.setAttribute("aria-expanded", String(open));
      if (open) {
        active = Math.max(0, options.findIndex((o) => o.value === current));
        paint(); list.focus();
        const el = $(`#${id}-o${active}`, list); if (el) el.scrollIntoView({ block: "nearest" });
      }
    }
    function choose(i) {
      const opt = options[i];
      setOpen(false); btn.focus();
      if (opt.value !== current) { current = opt.value; paint(); onChange(current); }
    }
    function move(i) {
      active = (i + options.length) % options.length;
      paint();
      $(`#${id}-o${active}`, list).scrollIntoView({ block: "nearest" });
    }
    btn.addEventListener("click", () => setOpen(!open));
    btn.addEventListener("keydown", (e) => {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); setOpen(true); }
    });
    list.addEventListener("keydown", (e) => {
      const k = e.key;
      if (k === "ArrowDown") { e.preventDefault(); move(active + 1); }
      else if (k === "ArrowUp") { e.preventDefault(); move(active - 1); }
      else if (k === "Home") { e.preventDefault(); move(0); }
      else if (k === "End") { e.preventDefault(); move(options.length - 1); }
      else if (k === "Enter" || k === " ") { e.preventDefault(); choose(active); }
      else if (k === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); btn.focus(); }
      else if (k === "Tab") { setOpen(false); }
      else if (k.length === 1) {
        const i = options.findIndex((o, j) => j > active && o.label.toLowerCase().startsWith(k.toLowerCase()));
        const first = options.findIndex((o) => o.label.toLowerCase().startsWith(k.toLowerCase()));
        if (i >= 0) move(i); else if (first >= 0) move(first);
      }
    });
    list.addEventListener("click", (e) => { const li = e.target.closest("li"); if (li) choose(+li.dataset.i); });
    list.addEventListener("mousemove", (e) => { const li = e.target.closest("li"); if (li && +li.dataset.i !== active) { active = +li.dataset.i; paint(); } });
    document.addEventListener("pointerdown", (e) => { if (open && !host.contains(e.target)) setOpen(false); });
    paint();
    return {
      setValue(v) { current = v; paint(); },
      setOptions(o) { options = o; paint(); },
      focus() { btn.focus(); },
    };
  };

  // ---------- Modal plumbing (drawer and dialog) ----------
  const backdrop = $("#backdrop");
  const layers = []; // open modal elements, top last
  function trapFocus(e) {
    const top = layers[layers.length - 1];
    if (!top || e.key !== "Tab") return;
    const f = $$("button:not([disabled]), [href], textarea, input, [tabindex]:not([tabindex='-1'])", top).filter((el) => el.offsetParent !== null);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && layers.length) { const top = layers[layers.length - 1]; top._close(); }
    else if (e.key === "Escape") DC.hideTip();
    trapFocus(e);
  });
  backdrop.addEventListener("click", () => { if (layers.length) layers[layers.length - 1]._close(); });
  function openLayer(el, returnTo, onClose) {
    DC.hideTip();
    el.hidden = false; backdrop.hidden = false;
    el._close = () => {
      el.hidden = true;
      layers.splice(layers.indexOf(el), 1);
      backdrop.hidden = layers.length === 0;
      backdrop.classList.toggle("is-over-drawer", false);
      if (onClose) onClose();
      if (returnTo && document.body.contains(returnTo)) returnTo.focus();
    };
    layers.push(el);
    backdrop.classList.toggle("is-over-drawer", layers.length > 1);
  }

  // ---------- Order drawer (plan 5.5) ----------
  // The drawer shows one view at a time: {kind: "order" | "customer", id, back}.
  const drawer = $("#drawer");
  let drawerView = null, drawerReturn = null;
  function showDrawer(view, html) {
    drawerView = view;
    drawer.innerHTML = html;
    $(".drawer-close", drawer).addEventListener("click", () => drawer._close());
    const back = $("[data-drawer-back]", drawer);
    if (back) back.addEventListener("click", () => DC.openCustomer(view.back.id));
    $$("[data-open-order]", drawer).forEach((b) => b.addEventListener("click", () =>
      DC.openDrawer(+b.dataset.openOrder, null, view.kind === "customer" ? { kind: "customer", id: view.id } : null)));
    $$("[data-open-customer]", drawer).forEach((b) => b.addEventListener("click", () => DC.openCustomer(+b.dataset.openCustomer)));
    DC.bindDecisionButtons(drawer);
    if (drawer.hidden) openLayer(drawer, drawerReturn, () => { drawerView = null; drawerReturn = null; });
    $(".drawer-close", drawer).focus();
  }
  const drawerHead = (title, extra, back) => `
    ${back ? `<button type="button" class="back-link" data-drawer-back>← ${esc(back)}</button>` : ""}
    <div class="drawer-head">
      <h2 id="drawer-title">${title}</h2>
      ${extra || ""}
      <button type="button" class="icon-button drawer-close" aria-label="Close details">${DC.ICON.close}</button>
    </div>`;

  DC.openDrawer = function (id, from, back) {
    if (from) drawerReturn = from;
    const o = DC.byId.get(id);
    if (!o) return;
    const planned = new Date(o.date.getTime() + o.plannedDays * 86400000);
    const delayText = o.shipped && o.delay > 0 ? `<span class="t-delay">+${plural(o.delay, "day")}</span>`
      : o.shipped && o.delay < 0 ? `<span class="t-date"> · ${plural(-o.delay, "day")} early</span>` : "";
    const transportReason = o.transport === "truck"
      ? "Store on the US mainland and destination reachable by land"
      : DC.ISLAND_STATES.has(o.originState) ? "Leaves an island location (" + o.originState + ")" : "Overseas destination";
    const awaiting = DC.isAwaiting(o);
    const decided = DC.AUDIT.filter((a) => a.orderId === o.id);
    const backLabel = back && back.kind === "customer" ? "Back to " + DC.customersById.get(back.id).name : null;
    showDrawer({ kind: "order", id, back }, `
      ${drawerHead(`Order #${o.id}`, DC.statusPill(o) + " " + DC.reasonFlag(o), backLabel)}
      ${awaiting ? `
        <div class="decision-box">
          <p><strong>Awaiting decision:</strong> ${esc(DC.STATUS_LABEL[o.status].toLowerCase())}.</p>
          ${DC.decisionButtons(o)}
        </div>` : ""}
      ${decided.length ? `<p class="notice">Decided on the Exceptions screen: ${decided.map((a) => `${DC.ACTIONS[a.action].past} by ${esc(a.user)}`).join(", ")}. Source status was ${esc(DC.STATUS_LABEL[o.sourceStatus])}.</p>` : ""}
      <h3>Timeline</h3>
      <ol class="timeline">
        <li><div class="t-label">Ordered</div><div class="t-date">${DC.fmtDateTime(o.date)}</div></li>
        <li class="${o.late ? "is-late-link" : ""}"><div class="t-label">Planned arrival</div><div class="t-date">${DC.fmtDateTime(planned)} · ${plural(o.plannedDays, "day")} (${esc(o.mode)})</div></li>
        <li class="${o.late ? "is-late" : o.outcome === "canceled" ? "is-canceled" : ""}"><div class="t-label">${o.outcome === "canceled" ? "Shipment canceled" : "Shipped"}${delayText}</div><div class="t-date">${DC.fmtDateTime(o.shipDateObj)} · ${plural(o.realDays, "day")} actual</div></li>
      </ol>
      <h3>Details</h3>
      <dl class="details">
        <div><dt>Customer</dt><dd><button type="button" class="link-button" data-open-customer="${o.customerId}">${esc(o.customer)}</button><small>${esc(o.segment)} · ID ${o.customerId}</small></dd></div>
        <div><dt>From (registered location)</dt><dd>${esc(o.origin)}<small>Store, per data dictionary</small></dd></div>
        <div><dt>Destination</dt><dd>${esc(o.cityEn)}, ${esc(o.country)}<small>${esc(o.region)} · ${esc(o.market)}</small></dd></div>
        <div><dt>Transport</dt><dd>${o.transport === "air" ? "Air" : "Truck"} (assumed)<small>${transportReason}</small></dd></div>
        <div><dt>Shipping mode</dt><dd>${esc(o.mode)}<small>Planned ${plural(o.plannedDays, "day")}, actual ${o.realDays}</small></dd></div>
        <div><dt>Payment type</dt><dd>${esc(o.payment.charAt(0) + o.payment.slice(1).toLowerCase())}</dd></div>
        <div><dt>Order status</dt><dd>${DC.STATUS_LABEL[o.status] || esc(o.status)}</dd></div>
        <div><dt>Total</dt><dd class="num">${money(o.total, 2)}<small class="${o.profit < 0 ? "is-bad" : ""}">Profit ${money(o.profit, 2)}</small></dd></div>
      </dl>
      <h3>Items</h3>
      <table class="data-table">
        <thead><tr><th>Product</th><th class="n">Qty</th><th class="n">Total</th></tr></thead>
        <tbody>${o.items.map((i) => `<tr><td>${esc(i.product)}<br><span class="subtitle">${esc(i.category)} · ${esc(i.department)}</span></td><td class="n">${i.qty}</td><td class="n">${money(i.total, 2)}</td></tr>`).join("")}</tbody>
        <tfoot><tr><td>Order total</td><td class="n">${o.items.reduce((a, i) => a + i.qty, 0)}</td><td class="n">${money(o.total, 2)}</td></tr></tfoot>
      </table>`);
  };

  // ---------- Customer drawer ----------
  DC.openCustomer = function (id, from) {
    if (from) drawerReturn = from;
    const c = DC.customersById.get(id);
    if (!c) return;
    const m = DC.metrics(c.orders);
    showDrawer({ kind: "customer", id }, `
      ${drawerHead(esc(c.name), `<span class="flag">${esc(c.segment)}</span>`)}
      <p class="subtitle">Customer ID ${c.id}</p>
      <div class="mini-stats">
        <div><span>Orders</span><b class="num">${m.orders}</b></div>
        <div><span>Net sales</span><b class="num">${money(m.sales)}</b></div>
        <div><span>Profit</span><b class="num${m.profit < 0 ? " is-bad" : ""}">${money(m.profit)}</b></div>
        <div><span>Late</span><b class="num${m.late ? " is-bad" : ""}">${m.shipped ? `${m.late} of ${m.shipped}` : "–"}</b></div>
      </div>
      <h3>Details</h3>
      <dl class="details">
        <div><dt>Registered location</dt><dd>${esc(c.origin)}<small>Store, per data dictionary</small></dd></div>
        <div><dt>Registered address</dt><dd>${esc(c.street)}<small>Zip ${esc(c.zipcode)}</small></dd></div>
        <div><dt>Payment types</dt><dd>${[...new Set(c.orders.map((o) => DC.titleCase(o.payment)))].map(esc).join(", ")}</dd></div>
        <div><dt>Items bought</dt><dd>${m.items}<small>${plural(c.orders.reduce((a, o) => a + o.items.reduce((b, i) => b + i.qty, 0), 0), "unit")}</small></dd></div>
      </dl>
      <p class="notice">The dictionary says street and zip belong to the store where the purchase was registered, but each customer has their own. Treat this as unconfirmed until the group decides (plan 10.1).</p>
      <h3>Orders</h3>
      <div class="order-list">${c.orders.map((o) => `
        <button type="button" class="order-line" data-open-order="${o.id}">
          <span><b>#${o.id}</b><small>${DC.fmtDate(o.date)} · ${esc(o.cityEn)}, ${esc(o.country)}</small></span>
          <span class="order-line-tags">${DC.statusPill(o)}${DC.reasonFlag(o)}</span>
          <span class="num order-line-total">${money(o.total)}</span>
        </button>`).join("")}
      </div>`);
  };

  DC.refreshDrawer = () => {
    if (!drawerView || drawer.hidden) return;
    if (drawerView.kind === "order") DC.openDrawer(drawerView.id, null, drawerView.back);
    else DC.openCustomer(drawerView.id);
  };

  // ---------- Decisions: buttons + confirm dialog ----------
  DC.decisionButtons = function (o, compact) {
    return `<div class="decision-actions${compact ? " is-compact" : ""}">${["approve", "escalate", "cancel"].map((a) => {
      const rule = DC.ruleFor(o, a);
      const blocked = rule.blocked ? ` aria-disabled="true" data-blocked="${esc(rule.blocked)}"` : "";
      return `<button type="button" class="btn btn-${a}" data-decide="${a}" data-order="${o.id}"${blocked}>${DC.ACTIONS[a].label}</button>`;
    }).join("")}</div>`;
  };
  DC.bindDecisionButtons = function (root) {
    $$("[data-decide]", root).forEach((b) => {
      if (b.dataset.blocked) DC.bindTip(b, () => `<strong>Not available</strong><div class="tt-row"><span>${esc(b.dataset.blocked)}</span></div>`);
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        if (b.dataset.blocked) { DC.toast(b.dataset.blocked, "bad"); return; }
        DC.confirmDecision(+b.dataset.order, b.dataset.decide, b);
      });
    });
  };

  const dialog = $("#dialog");
  DC.demo = { failAudit: false };
  DC.confirmDecision = function (orderId, action, from) {
    const o = DC.byId.get(orderId);
    const rule = DC.ruleFor(o, action);
    const seenVersion = o.version;
    const needsNote = action !== "approve";
    const same = rule.to === o.status;
    dialog.innerHTML = `
      <form class="dialog-body" novalidate>
        <h2 id="dialog-title">${DC.ACTIONS[action].label} order #${o.id}?</h2>
        <p class="dialog-change">
          <span class="flag flag-${o.status.toLowerCase()}">${DC.STATUS_LABEL[o.status]}</span>
          <span aria-hidden="true">→</span>
          <span class="flag flag-${rule.to.toLowerCase()}">${DC.STATUS_LABEL[rule.to]}</span>
          <span class="visually-hidden">Status changes from ${DC.STATUS_LABEL[o.status]} to ${DC.STATUS_LABEL[rule.to]}.</span>
        </p>
        <p class="subtitle">${esc(o.customer)} · ${money(o.total)} · ${esc(DC.routeText(o))}</p>
        ${same ? `<p class="subtitle">The status stays the same; the escalation is recorded in the audit log.</p>` : ""}
        <label class="field">
          <span>Note${needsNote ? "" : " (optional)"}</span>
          <textarea rows="3" name="note" ${needsNote ? 'required aria-required="true"' : ""} placeholder="${action === "cancel" ? "Why is the order canceled?" : action === "escalate" ? "What should the next person check?" : "e.g. payment confirmed by bank"}"></textarea>
          <small class="field-error" hidden>Add a short note for the audit log.</small>
        </label>
        <p class="dialog-fine">The status change and its audit entry are saved together. If either fails, neither is saved.</p>
        <div class="dialog-buttons">
          <button type="button" class="btn btn-ghost" data-close>Back</button>
          <button type="submit" class="btn btn-${action} btn-solid">${DC.ACTIONS[action].label}</button>
        </div>
      </form>`;
    const form = $("form", dialog), note = $("textarea", form), err = $(".field-error", form);
    $("[data-close]", dialog).addEventListener("click", () => dialog._close());
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (needsNote && !note.value.trim()) { err.hidden = false; note.setAttribute("aria-invalid", "true"); note.focus(); return; }
      try {
        const entry = DC.decide(orderId, action, note.value.trim(), seenVersion, { failAudit: DC.demo.failAudit });
        DC.demo.failAudit = false;
        dialog._close();
        DC.toast(`Order #${orderId} ${DC.ACTIONS[action].past}: ${DC.STATUS_LABEL[entry.from]} → ${DC.STATUS_LABEL[entry.to]}. Audit entry #${entry.no} saved.`, "good");
      } catch (ex) {
        if (!ex.kind) throw ex;
        if (ex.kind === "rollback") DC.demo.failAudit = false;
        dialog._close();
        DC.toast(ex.message, "bad");
      }
      DC.rerender();
    });
    openLayer(dialog, from);
    note.focus();
  };

  // ---------- Toast ----------
  const toastEl = $("#toast");
  let toastTimer;
  DC.toast = function (msg, tone) {
    toastEl.className = "toast" + (tone ? " is-" + tone : "");
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 6000);
  };
})(window.DC);
