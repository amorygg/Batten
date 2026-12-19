/* Router: #/overview and #/exceptions. Keeps nav, counts and the open drawer in sync. */
(function (DC) {
  "use strict";
  const { $, $$ } = DC;
  const view = $("#view");
  let current = null;

  function updateNav() {
    const all = DC.metrics(DC.ORDERS);
    const counts = { orders: all.orders, awaiting: all.awaiting, customers: all.customers, products: new Set(DC.ORDERS.flatMap((o) => o.items.map((i) => i.productId))).size };
    $$("[data-count]").forEach((el) => { el.textContent = counts[el.dataset.count]; });
    $$(".nav-item[data-route]").forEach((a) => {
      const on = a.dataset.route === current;
      a.classList.toggle("is-active", on);
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
  }

  function route() {
    const name = (location.hash.replace(/^#\/?/, "") || "overview").split("?")[0];
    const screen = DC.screens[name] ? name : "overview";
    const changed = screen !== current;
    current = screen;
    if (changed) {
      DC.hideTip();
      DC.screens[screen].mount(view);
      document.title = DC.screens[screen].title + " · DataCo Control Tower";
      window.scrollTo(0, 0);
      if (DC.routedOnce) $("h1", view).focus({ preventScroll: true });
      DC.routedOnce = true;
    }
    updateNav();
  }

  // Redraw after a decision (here or in another tab) without losing the user's place.
  DC.rerender = function () {
    const active = document.activeElement;
    DC.screens[current].update();
    updateNav();
    DC.refreshDrawer();
    if (!document.body.contains(active) || active === document.body) {
      const h = $("h1", view); if (h) h.focus({ preventScroll: true });
    }
  };
  DC.onStoreChange(() => { DC.rerender(); DC.toast("Another tab saved a decision. The figures are updated.", ""); });

  // Theme switch: light / dark, remembered in this browser.
  const toggle = $("#theme-toggle");
  function paintToggle() {
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    toggle.setAttribute("aria-pressed", String(dark));
    toggle.querySelector("span").textContent = dark ? "Light mode" : "Dark mode";
    toggle.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  }
  toggle.addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("dataco.theme", next); } catch (e) { /* private mode: not remembered */ }
    paintToggle();
  });
  paintToggle();

  window.addEventListener("hashchange", route);
  route();
})(window.DC);
