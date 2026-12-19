/* Exceptions screen (plan 6.3 and 6.3a): queue, decisions, audit log, transaction demo. */
(function (DC) {
  "use strict";
  const { $, $$, esc, money, plural } = DC;

  const FILTERS = [
    ["all", "All"],
    ["SUSPECTED_FRAUD", "Fraud check"],
    ["PAYMENT_REVIEW", "Payment review"],
    ["PENDING_PAYMENT", "Pending payment"],
    ["ON_HOLD", "On hold"],
  ];
  const SORTS = {
    oldest: { label: "Oldest first", fn: (a, b) => a.date - b.date },
    newest: { label: "Newest first", fn: (a, b) => b.date - a.date },
    value: { label: "Highest value", fn: (a, b) => b.total - a.total },
  };
  const state = { filter: "all", sort: "oldest" };
  let resetArmed = null;

  function mount(view) {
    view.innerHTML = `
      <header class="page-header">
        <div class="page-title">
          <h1 tabindex="-1">Exceptions</h1>
          <p class="subtitle">Orders that need a decision before they can move on</p>
        </div>
        <div class="filters"><div id="sort-filter"></div></div>
      </header>

      <section class="panel stats stats-3" aria-label="Queue figures" id="ex-stats"></section>

      <section class="panel queue" aria-labelledby="queue-title">
        <div class="panel-head panel-pad">
          <div>
            <h2 id="queue-title">Decision queue</h2>
            <p class="subtitle" id="queue-sub"></p>
          </div>
          <div class="tabs tabs-wrap" role="tablist" aria-label="Exception type" id="ex-tabs"></div>
        </div>
        <div id="queue-body" role="tabpanel"></div>
      </section>

      <div class="two-col">
        <section class="panel" aria-labelledby="audit-title">
          <div class="panel-head panel-pad">
            <div>
              <h2 id="audit-title">Audit log</h2>
              <p class="subtitle">Every decision, newest first. Saved in the same transaction as the status change.</p>
            </div>
          </div>
          <div id="audit-body"></div>
        </section>

        <section class="panel panel-pad demo" aria-labelledby="demo-title">
          <h2 id="demo-title">Transaction demo</h2>
          <p class="subtitle">How a decision is saved, for the Database lab (plan 6.5)</p>
          <ol class="demo-steps">
            <li>Read the order's current status and version.</li>
            <li>Check the version is still the one you saw, and that the decision is allowed.</li>
            <li>Write the new status <em>and</em> the audit entry in one commit.</li>
          </ol>
          <label class="switch">
            <input type="checkbox" id="fail-audit">
            <span class="switch-track" aria-hidden="true"></span>
            <span><strong>Make the next audit write fail</strong><small>The decision is rolled back: the status stays as it was and nothing is logged.</small></span>
          </label>
          <div class="demo-note">
            <strong>Concurrency</strong>
            <p>Open this page in a second tab. Open the same order in both tabs, decide in one, then try in the other: the second decision is refused because the order's version changed.</p>
            <p class="subtitle">This tab is signed in as <b id="tab-user"></b>.</p>
          </div>
          <button type="button" class="btn btn-ghost" id="reset-demo">Reset demo data</button>
        </section>
      </div>`;

    DC.dropdown($("#sort-filter"), {
      label: "Sort queue",
      value: state.sort,
      align: "right",
      options: Object.entries(SORTS).map(([value, s]) => ({ value, label: s.label })),
      onChange: (v) => { state.sort = v; render(); },
    });
    $("#tab-user").textContent = DC.TAB_USER;
    const fail = $("#fail-audit");
    fail.checked = DC.demo.failAudit;
    fail.addEventListener("change", () => { DC.demo.failAudit = fail.checked; });
    $("#reset-demo").addEventListener("click", (e) => {
      const b = e.currentTarget;
      if (!resetArmed) {
        b.textContent = "Click again to clear all decisions";
        b.classList.add("is-armed");
        resetArmed = setTimeout(() => { resetArmed = null; b.textContent = "Reset demo data"; b.classList.remove("is-armed"); }, 4000);
        return;
      }
      clearTimeout(resetArmed); resetArmed = null;
      DC.resetDecisions();
      DC.toast("Demo data reset: every order is back to its status in the CSV.", "good");
      DC.rerender();
    });
    render();
  }

  function renderStats() {
    const queue = DC.ORDERS.filter(DC.isAwaiting);
    const m = DC.metrics(queue);
    const count = (a) => DC.AUDIT.filter((x) => x.action === a).length;
    const group = (title, subtitle, big, unit, pairs) => `
      <div class="stat-group">
        <div class="stat-head"><h2>${title}</h2></div>
        <p class="subtitle">${subtitle}</p>
        <p class="stat-big"><strong>${big}</strong>${unit ? `<span>${unit}</span>` : ""}</p>
        <dl class="stat-pair stat-pair-3">${pairs.map(([k, v, bad]) => `<div><dt>${k}</dt><dd class="num${bad ? " is-bad" : ""}">${v}</dd></div>`).join("")}</dl>
      </div>`;
    $("#ex-stats").innerHTML =
      group("In queue", "Orders awaiting a decision", m.orders, m.orders === 1 ? "order" : "orders",
        [["Fraud", m.fraud, m.fraud > 0], ["Payment", m.payment], ["On hold", m.onHold]]) +
      group("At stake", "Net sales of queued orders", money(m.sales), "",
        [["Shipped late", m.late, m.late > 0], ["Not shipped", m.orders - m.shipped], ["Customers", m.customers]]) +
      group("Decisions", "Saved in the audit log", DC.AUDIT.length, DC.AUDIT.length === 1 ? "entry" : "entries",
        [["Approved", count("approve")], ["Escalated", count("escalate")], ["Canceled", count("cancel")]]);
  }

  function renderQueue() {
    const queue = DC.ORDERS.filter(DC.isAwaiting);
    const tabs = $("#ex-tabs");
    tabs.innerHTML = FILTERS.map(([key, label]) => {
      const n = key === "all" ? queue.length : queue.filter((o) => o.status === key).length;
      return `<button type="button" role="tab" class="tab" id="extab-${key}" data-f="${key}" aria-selected="${state.filter === key}" tabindex="${state.filter === key ? 0 : -1}">${label}<span class="count">${n}</span></button>`;
    }).join("");
    $$(".tab", tabs).forEach((b) => {
      b.addEventListener("click", () => { state.filter = b.dataset.f; render(); $("#extab-" + state.filter).focus(); });
      b.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        const keys = FILTERS.map((f) => f[0]);
        state.filter = keys[(keys.indexOf(state.filter) + (e.key === "ArrowRight" ? 1 : keys.length - 1)) % keys.length];
        render(); $("#extab-" + state.filter).focus();
      });
    });
    const rows = queue.filter((o) => state.filter === "all" || o.status === state.filter).sort(SORTS[state.sort].fn);
    $("#queue-sub").textContent = `${plural(rows.length, "order")} · ${SORTS[state.sort].label.toLowerCase()}`;
    const body = $("#queue-body");
    body.setAttribute("aria-labelledby", "extab-" + state.filter);
    if (!rows.length) {
      body.innerHTML = `<p class="empty empty-pad">${queue.length ? "No orders of this type are waiting. Pick another tab." : "The queue is clear: every order has a decision. Decisions are listed in the audit log."}</p>`;
      return;
    }
    body.innerHTML = `
      <table class="queue-table">
        <thead><tr><th>Order</th><th>Customer</th><th>Reason</th><th>Delivery</th><th>Route</th><th class="n">Total</th><th><span class="visually-hidden">Decision</span></th></tr></thead>
        <tbody>${rows.map((o) => `
          <tr data-id="${o.id}">
            <td data-label="Order"><button type="button" class="link-button" data-open="${o.id}">#${o.id}</button><small>${DC.fmtDate(o.date)}</small></td>
            <td data-label="Customer">${esc(o.customer)}<small>${esc(o.segment)} · ${esc(o.payment.charAt(0) + o.payment.slice(1).toLowerCase())}</small></td>
            <td data-label="Reason">${DC.reasonFlag(o)}</td>
            <td data-label="Delivery">${DC.statusPill(o)}${o.late ? `<small class="is-bad">+${plural(o.delay, "day")}</small>` : ""}</td>
            <td data-label="Route" class="route-cell"><span>${DC.ICON[o.transport]}${esc(DC.routeText(o))}</span></td>
            <td data-label="Total" class="n">${money(o.total)}<small>${plural(o.items.length, "item")}</small></td>
            <td class="actions-cell">${DC.decisionButtons(o, true)}</td>
          </tr>`).join("")}
        </tbody>
      </table>`;
    $$("[data-open]", body).forEach((b) => b.addEventListener("click", () => DC.openDrawer(+b.dataset.open, b)));
    DC.bindDecisionButtons(body);
  }

  function renderAudit() {
    const body = $("#audit-body");
    if (!DC.AUDIT.length) {
      body.innerHTML = `<p class="empty empty-pad">No decisions yet. When you approve, escalate or cancel an order, it appears here with the time, the status change and your note.</p>`;
      return;
    }
    body.innerHTML = `
      <div class="table-scroll"><table class="data-table audit-table">
        <thead><tr><th class="n">#</th><th>Time</th><th>Order</th><th>Change</th><th>Note</th><th>By</th></tr></thead>
        <tbody>${DC.AUDIT.slice().reverse().map((a) => {
          const at = new Date(a.at);
          return `<tr>
            <td class="n">${a.no}</td>
            <td class="nowrap">${DC.fmtDate(at)}<small>${DC.fmtTime(at)}</small></td>
            <td><button type="button" class="link-button" data-open="${a.orderId}">#${a.orderId}</button><small>${DC.ACTIONS[a.action].past}</small></td>
            <td class="nowrap">${DC.STATUS_LABEL[a.from]} → <b>${DC.STATUS_LABEL[a.to]}</b></td>
            <td>${a.note ? esc(a.note) : `<span class="subtitle">—</span>`}</td>
            <td class="nowrap">${esc(a.user)}</td>
          </tr>`; }).join("")}
        </tbody>
      </table></div>`;
    $$("[data-open]", body).forEach((b) => b.addEventListener("click", () => DC.openDrawer(+b.dataset.open, b)));
  }

  function render() {
    renderStats();
    renderQueue();
    renderAudit();
    const fail = $("#fail-audit");
    if (fail) fail.checked = DC.demo.failAudit;
  }

  DC.screens = DC.screens || {};
  DC.screens.exceptions = { title: "Exceptions", mount, update: render };
})(window.DC);
