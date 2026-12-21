/* 3D map mode (plan 5.6): warehouses, parcel stacks, routes and moving vehicles on a map slab.
   three.js is loaded from jsDelivr only when the 3D view is opened. Same data and filters as 2D. */
(function (DC) {
  "use strict";
  const THREE_URL = "https://cdn.jsdelivr.net/npm/three@0.170.0/+esm";
  const ORBIT_URL = "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/controls/OrbitControls.js/+esm";
  const MAX_ROUTES = 400;      // keeps the scene light with large imports
  const MAX_STACK = 24;        // cubes per destination stack
  const HUB_RADIUS = 16;       // stores closer than this (map units) share one warehouse
  const WAREHOUSE_SCALE = 2.2;

  let libsPromise = null;
  const loadLibs = () => libsPromise || (libsPromise = Promise.all([import(THREE_URL), import(ORBIT_URL)])
    .then(([T, O]) => ({ T, OrbitControls: O.OrbitControls }))
    .catch((e) => { libsPromise = null; throw e; }));
  const webglOk = () => {
    try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch (e) { return false; }
  };
  const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const isDark = () => document.documentElement.getAttribute("data-theme") === "dark";
  const reducedMotion = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  class Map3D {
    constructor(container, libs, hooks) {
      const { T, OrbitControls } = libs;
      this.T = T; this.container = container; this.hooks = hooks;
      this.canvasHost = container.querySelector(".map3d-canvas");
      this.W = DC.MAP.width; this.H = DC.MAP.height;
      this.playing = !reducedMotion();
      this.visible = true;
      this.vehicles = []; this.pickables = []; this.perScene = [];
      this.mats = new Map();

      this.renderer = new T.WebGLRenderer({ antialias: true, alpha: false });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.outputColorSpace = T.SRGBColorSpace;
      this.canvasHost.appendChild(this.renderer.domElement);
      this.renderer.domElement.setAttribute("aria-label", "3D map of routes. Use the shipment list for the same data as text.");
      this.renderer.domElement.setAttribute("role", "img");

      this.scene = new T.Scene();
      this.camera = new T.PerspectiveCamera(35, 2, 1, 5000);
      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, minDistance: 140, maxDistance: 1500, maxPolarAngle: 1.25, minPolarAngle: 0.12, screenSpacePanning: false });
      this.controls.addEventListener("change", () => { this.dirty = true; });
      this.controls.addEventListener("start", () => { this.userMoved = true; });

      this.scene.add(new T.AmbientLight(0xffffff, 1.6));
      const sun = new T.DirectionalLight(0xffffff, 1.6);
      sun.position.set(-300, 600, 400);
      this.scene.add(sun);

      // Shared geometry: every model is built from these, scaled.
      this.geo = {
        box: new T.BoxGeometry(1, 1, 1),
        cyl: new T.CylinderGeometry(0.5, 0.5, 1, 12),
        cone4: new T.ConeGeometry(0.5, 1, 4),
        cone: new T.ConeGeometry(0.5, 1, 12),
        disc: new T.CircleGeometry(0.5, 24),
      };
      this.shadowTex = this.makeShadowTexture();

      this.raycaster = new T.Raycaster();
      this.raycaster.params.Line.threshold = 2.5;
      this.pointer = new T.Vector2();
      this.bindEvents();
      this.resize();
      this.resetView();
      this.clock = new T.Clock();
      this.loop = this.loop.bind(this);
      this.raf = requestAnimationFrame(this.loop);
    }

    // ---------- helpers ----------
    pos(xy, y = 0) { return new this.T.Vector3(xy[0] - this.W / 2, y, xy[1] - this.H / 2); }
    mat(color, opts = {}) {
      const key = color + JSON.stringify(opts);
      if (!this.mats.has(key)) this.mats.set(key, new this.T.MeshLambertMaterial(Object.assign({ color }, opts)));
      return this.mats.get(key);
    }
    mesh(geo, material, sx, sy, sz, x = 0, y = 0, z = 0) {
      const m = new this.T.Mesh(geo, material);
      m.scale.set(sx, sy, sz); m.position.set(x, y, z);
      return m;
    }
    makeShadowTexture() {
      const c = document.createElement("canvas"); c.width = c.height = 64;
      const g = c.getContext("2d"), grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
      grad.addColorStop(0, "rgba(0,0,0,0.55)"); grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
      const t = new this.T.CanvasTexture(c); t.colorSpace = this.T.SRGBColorSpace;
      return t;
    }
    palette() {
      const dark = isDark();
      return {
        bg: cssVar("--surface") || (dark ? "#161B26" : "#FFFFFF"),
        ocean: dark ? "#10141D" : "#F7F9FC",
        land: dark ? "#232B3A" : "#E4E8EE",
        landHit: dark ? "#34415E" : "#D3DAE7",
        slabSide: dark ? "#1B2230" : "#E9ECF1",
        border: dark ? "#10141D" : "#FFFFFF",
        wall: dark ? "#C9CED8" : "#F7F5F0",
        roof: cssVar("--navy") || "#2F4CB3",
        door: dark ? "#5E6778" : "#A0A7B4",
        kraft: "#C69A6D",
        white: dark ? "#E8EBF1" : "#FFFFFF",
        late: cssVar("--late"), ontime: cssVar("--navy"), early: cssVar("--sky"), canceled: cssVar("--ink-3"),
      };
    }

    // ---------- scene build ----------
    clearScene() {
      this.perScene.forEach((o) => { if (o.geometry && !Object.values(this.geo).includes(o.geometry)) o.geometry.dispose(); if (o.disposeTex) o.disposeTex.dispose(); });
      if (this.root) this.scene.remove(this.root);
      this.mats.forEach((m) => m.dispose());
      this.mats.clear();
      (this.extraMats || []).forEach((m) => m.dispose());
      this.extraMats = [];
      this.perScene = []; this.vehicles = []; this.pickables = []; this.cubeOf = new Map();
      this.focusPoint = null; this.pulse = null; this.hoverId = null;
    }

    // selected: country name or null. route: order id or null (its country is highlighted too).
    // opts.timeline: vehicles and cubes follow setTime() instead of looping.
    build(list, selected, route, opts = {}) {
      const T = this.T, P = this.palette();
      this.clearScene();
      this.list = list; this.selected = selected; this.route = route || null;
      this.timeline = !!opts.timeline;
      this.colorOf = this.hooks.colorOf || ((o) => P[o.outcome]);
      const routeOrder = this.route ? list.find((o) => o.id === this.route) : null;
      this.focusCountry = routeOrder ? routeOrder.country : selected;
      this.lines = new Map();
      this.renderer.setClearColor(P.bg, 1);
      const root = (this.root = new T.Group());
      this.scene.add(root);

      // Map slab with the 2D map drawn on top
      const hit = new Set(list.map((o) => o.iso));
      const cw = 2048, ch = Math.round((2048 * this.H) / this.W);
      const canvas = document.createElement("canvas"); canvas.width = cw; canvas.height = ch;
      const g = canvas.getContext("2d");
      g.fillStyle = P.ocean; g.fillRect(0, 0, cw, ch);
      g.scale(cw / this.W, ch / this.H);
      g.lineWidth = 0.6; g.strokeStyle = P.border;
      DC.MAP.countries.forEach((c) => {
        const p = new Path2D(c.d);
        g.fillStyle = hit.has(c.id) ? P.landHit : P.land;
        g.fill(p); g.stroke(p);
      });
      const tex = new T.CanvasTexture(canvas);
      tex.colorSpace = T.SRGBColorSpace;
      tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      const side = new T.MeshLambertMaterial({ color: P.slabSide });
      const top = new T.MeshBasicMaterial({ map: tex });
      const slab = new T.Mesh(this.geo.box, [side, side, top, side, side, side]);
      slab.scale.set(this.W + 16, 10, this.H + 16);
      slab.position.y = -5;
      slab.disposeTex = tex;
      root.add(slab);
      this.perScene.push(slab, { disposeTex: tex });
      this.extraMats.push(side, top);

      // Warehouses: stores close together share one building
      const hubs = [];
      const storeCount = new Map();
      list.forEach((o) => { if (o.originXY) storeCount.set(o.origin, (storeCount.get(o.origin) || 0) + 1); });
      storeCount.forEach((n, name) => {
        const xy = DC.stores.get(name).xy;
        let hub = hubs.find((h) => Math.hypot(h.xy[0] - xy[0], h.xy[1] - xy[1]) < HUB_RADIUS);
        if (!hub) { hub = { xy: xy.slice(), stores: [], n: 0 }; hubs.push(hub); }
        hub.stores.push([name, n]); hub.n += n;
      });
      const hubOf = new Map();
      hubs.forEach((h) => { h.stores.forEach(([name]) => hubOf.set(name, h)); root.add(this.warehouse(h, P)); });

      // Parcel stacks per destination country: one cube per order
      const byCountry = new Map();
      list.forEach((o) => { if (o.destXY) (byCountry.get(o.country) || byCountry.set(o.country, { xy: o.destXY, list: [] }).get(o.country)).list.push(o); });
      byCountry.forEach((c, name) => root.add(this.stack(name, c, P)));

      // Routes and vehicles
      const pairCount = new Map();
      list.filter((o) => o.originXY && o.destXY).slice(0, MAX_ROUTES).forEach((o) => {
        const hub = hubOf.get(o.origin);
        const key = o.origin + ">" + o.country;
        const k = pairCount.get(key) || 0; pairCount.set(key, k + 1);
        const a = this.pos(hub.xy, 3.2 * WAREHOUSE_SCALE), b = this.pos(o.destXY, 1);
        const dist = a.distanceTo(b);
        let curve;
        if (o.transport === "air") {
          const mid = a.clone().lerp(b, 0.5);
          mid.y = Math.min(dist * 0.42, 160) + k * 9;
          curve = new T.QuadraticBezierCurve3(a, mid, b);
        } else {
          const a2 = a.clone(); a2.y = 0.5; const b2 = b.clone(); b2.y = 0.5;
          a2.x += k * 2; b2.x += k * 2;
          curve = new T.LineCurve3(a2, b2);
        }
        // Focus rules: a selected route stands out alone; a selected country keeps its routes.
        const isSel = this.route === o.id;
        const inFocus = this.route ? isSel : !selected || o.country === selected;
        const base = inFocus ? (o.late ? 0.65 : 0.55) : 0.13;
        const pts = curve.getPoints(o.transport === "air" ? 64 : 2);
        const geom = new T.BufferGeometry().setFromPoints(pts);
        const color = this.colorOf(o);
        const lineMat = o.late
          ? new T.LineDashedMaterial({ color, dashSize: 4, gapSize: 3, transparent: true, opacity: base })
          : new T.LineBasicMaterial({ color, transparent: true, opacity: base });
        const line = new T.Line(geom, lineMat);
        if (o.late) line.computeLineDistances();
        line.userData = { kind: "route", order: o };
        root.add(line);
        this.pickables.push(line); // dimmed routes stay clickable, so a click switches the selection
        const rec = { mat: lineMat, base, curve, line, o };
        this.lines.set(o.id, rec);
        this.perScene.push(line);
        this.extraMats.push(lineMat);
        if (isSel) {
          const tube = new T.Mesh(new T.TubeGeometry(curve, o.transport === "air" ? 80 : 2, 0.9, 8, false), new T.MeshBasicMaterial({ color }));
          tube.userData = line.userData;
          root.add(tube); this.pickables.push(tube); this.perScene.push(tube); this.extraMats.push(tube.material);
          rec.tube = tube;
          this.focusPoint = curve.getPoint(0.5).setY(0);
          const ring = new T.Mesh(new T.RingGeometry(5, 6.2, 40), new T.MeshBasicMaterial({ color, side: T.DoubleSide, transparent: true }));
          ring.rotation.x = -Math.PI / 2; ring.position.copy(b).setY(0.1);
          root.add(ring); this.perScene.push(ring); this.extraMats.push(ring.material);
          this.pulse = ring;
        }
        if (o.outcome === "canceled" || !inFocus) return; // canceled: grey route, no vehicle
        const v = o.transport === "air" ? this.plane(color, P) : this.truck(color, P);
        if (isSel) v.scale.multiplyScalar(1.35);
        v.userData = { kind: "vehicle", order: o };
        v.traverse((m) => { if (m.isMesh) { m.userData = v.userData; this.pickables.push(m); } });
        root.add(v);
        const seed = (o.id * 9301 + 49297) % 233280 / 233280;
        this.vehicles.push({ obj: v, curve, o, duration: Math.max(1.5, o.realDays) * 1.8, phase: seed });
      });
      this.placeVehicles(this.elapsed || 0);

      // Glide the camera to what was just selected (route midpoint or country stack); back home when cleared.
      const key = this.route ? "r" + this.route : selected ? "c" + selected : "";
      if (key !== this.focusKey) {
        const stackXY = selected && byCountry.get(selected) ? byCountry.get(selected).xy : null;
        const to = this.route && this.focusPoint ? this.focusPoint.clone()
          : stackXY ? this.pos(stackXY, 0) : this.home.clone();
        if (this.focusKey !== undefined) this.flyTo(to);
        else if (key) { this.camera.position.add(to.clone().sub(this.controls.target)); this.controls.target.copy(to); }
        this.focusKey = key;
      }
      this.dirty = true;
    }

    flyTo(target) {
      const from = this.controls.target.clone();
      if (reducedMotion()) { this.camera.position.add(target.clone().sub(from)); this.controls.target.copy(target); this.dirty = true; return; }
      this.tween = { from, to: target, start: performance.now(), dur: 650, camFrom: this.camera.position.clone() };
    }
    stepTween() {
      const tw = this.tween; if (!tw) return;
      const k = Math.min(1, (performance.now() - tw.start) / tw.dur);
      const e = 1 - Math.pow(1 - k, 3);
      const t = tw.from.clone().lerp(tw.to, e);
      this.controls.target.copy(t);
      this.camera.position.copy(tw.camFrom.clone().add(t.clone().sub(tw.from)));
      this.dirty = true;
      if (k >= 1) this.tween = null;
    }

    /** Highlight one route while its list row or line is hovered (null to clear). */
    setHover(id) {
      if (this.hoverId === id) return;
      const prev = this.lines && this.lines.get(this.hoverId);
      if (prev) prev.mat.opacity = prev.base;
      this.hoverId = id;
      const cur = this.lines && this.lines.get(id);
      if (cur) cur.mat.opacity = 1;
      this.dirty = true;
    }

    warehouse(h, P) {
      const T = this.T, grp = new T.Group();
      const p = this.pos(h.xy, 0);
      grp.position.copy(p);
      const shadow = new T.Mesh(this.geo.disc, new T.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false, opacity: 0.55 }));
      shadow.rotation.x = -Math.PI / 2; shadow.scale.set(11, 11, 1); shadow.position.y = 0.05;
      this.extraMats.push(shadow.material);
      grp.add(shadow);
      grp.add(this.mesh(this.geo.box, this.mat(P.wall), 4.6, 2.8, 3.8, 0, 1.4, 0));
      const roof = this.mesh(this.geo.cone4, this.mat(P.roof), 4.6 / 0.707, 1.8, 3.8 / 0.707, 0, 2.8 + 0.9, 0);
      roof.rotation.y = Math.PI / 4;
      grp.add(roof);
      grp.add(this.mesh(this.geo.box, this.mat(P.door), 1.3, 1.6, 0.15, 0, 0.8, 1.95));
      const pile = Math.min(h.n, 9);
      for (let i = 0; i < pile; i++) {
        const layer = Math.floor(i / 3), j = i % 3;
        grp.add(this.mesh(this.geo.box, this.mat(P.kraft), 0.95, 0.85, 0.95, 3.1 + (j % 2) * 1.05, 0.43 + layer * 0.88, -1.2 + j * 0.95));
      }
      grp.scale.setScalar(WAREHOUSE_SCALE);
      grp.userData = { kind: "warehouse", hub: h };
      grp.traverse((m) => { if (m.isMesh && m !== shadow) { m.userData = grp.userData; this.pickables.push(m); } });
      return grp;
    }

    stack(name, c, P) {
      const T = this.T, grp = new T.Group();
      grp.position.copy(this.pos(c.xy, 0));
      // Bottom to top: by color key; on the timeline, in the order the parcels land.
      const rank = this.hooks.rankOf || (() => 0);
      const sorted = c.list.slice().sort(this.timeline ? (a, b) => a.shipDateObj - b.shipDateObj : (a, b) => rank(a) - rank(b)).slice(0, MAX_STACK);
      const size = 5, gap = 0.7;
      const dim = this.focusCountry && this.focusCountry !== name;
      sorted.forEach((o, i) => {
        const col = i % 2, row = Math.floor(i / 2);
        const cube = this.mesh(this.geo.box, this.mat(this.colorOf(o), dim ? { transparent: true, opacity: 0.35 } : {}), size, size, size,
          sorted.length === 1 ? 0 : (col - 0.5) * (size + gap), size / 2 + row * (size + gap), 0);
        this.cubeOf.set(o.id, cube);
        grp.add(cube);
      });
      if (this.focusCountry === name && !this.route) {
        const ring = new T.Mesh(new T.RingGeometry(8.5, 10, 40), new T.MeshBasicMaterial({ color: cssVar("--ink") || "#161A23", side: T.DoubleSide }));
        ring.rotation.x = -Math.PI / 2; ring.position.y = 0.08;
        this.perScene.push(ring); this.extraMats.push(ring.material);
        grp.add(ring);
      }
      grp.userData = { kind: "stack", country: name, list: c.list };
      grp.traverse((m) => { if (m.isMesh) { m.userData = grp.userData; this.pickables.push(m); } });
      return grp;
    }

    // Models face +Z so lookAt() points them along the route.
    plane(color, P) {
      const g = new this.T.Group();
      const body = this.mesh(this.geo.cyl, this.mat(P.white), 0.9, 4.2, 0.9); body.rotation.x = Math.PI / 2; g.add(body);
      const nose = this.mesh(this.geo.cone, this.mat(P.white), 0.9, 0.9, 0.9, 0, 0, 2.55); nose.rotation.x = Math.PI / 2; g.add(nose);
      g.add(this.mesh(this.geo.box, this.mat(color), 4.6, 0.14, 1.1, 0, 0, 0.2));
      g.add(this.mesh(this.geo.box, this.mat(color), 1.8, 0.12, 0.55, 0, 0.1, -1.8));
      g.add(this.mesh(this.geo.box, this.mat(color), 0.14, 1.0, 0.8, 0, 0.5, -1.8));
      g.scale.setScalar(3.2);
      return g;
    }
    truck(color, P) {
      const g = new this.T.Group();
      g.add(this.mesh(this.geo.box, this.mat(color), 1.7, 1.6, 3.2, 0, 1.15, -0.6));
      g.add(this.mesh(this.geo.box, this.mat(P.white), 1.7, 1.3, 1.2, 0, 1.0, 1.65));
      [[-0.85, 1.2], [0.85, 1.2], [-0.85, -1.4], [0.85, -1.4]].forEach(([x, z]) => {
        const w = this.mesh(this.geo.cyl, this.mat("#2A2F3A"), 0.7, 0.3, 0.7, x, 0.35, z); w.rotation.z = Math.PI / 2; g.add(w);
      });
      g.scale.setScalar(3);
      return g;
    }

    /** Timeline: show what exists at time t (ms). Routes appear on the order date, the vehicle
        travels until the shipping date, then the parcel lands on its stack. */
    setTime(t) {
      this.timeT = t;
      const tmp = new this.T.Vector3();
      this.lines.forEach((l) => { const on = +l.o.date <= t; l.line.visible = on; if (l.tube) l.tube.visible = on; });
      this.vehicles.forEach((v) => {
        const o = v.o, on = +o.date <= t && t < +o.shipDateObj;
        v.obj.visible = on;
        if (!on) return;
        const u = Math.min(0.995, Math.max(0, (t - o.date) / Math.max(1, o.shipDateObj - o.date)));
        v.obj.position.copy(v.curve.getPointAt(u));
        v.curve.getPointAt(Math.min(u + 0.01, 1), tmp);
        v.obj.lookAt(tmp);
      });
      this.cubeOf.forEach((cube, id) => { cube.visible = +DC.byId.get(id).shipDateObj <= t; });
      this.dirty = true;
    }

    placeVehicles(t) {
      if (this.timeline) return;
      const tmp = new this.T.Vector3();
      this.vehicles.forEach((v) => {
        const u = ((t / v.duration) + v.phase) % 1;
        const p = v.curve.getPointAt(u);
        v.obj.position.copy(p);
        v.curve.getPointAt(Math.min(u + 0.01, 1), tmp);
        if (u < 0.99) v.obj.lookAt(tmp);
      });
    }

    // ---------- camera ----------
    // Distance from the target at which the whole slab fits, limited by width or height,
    // whichever runs out first (leaves room for the buttons at the top).
    fitDistance() {
      const T = this.T, cam = this.camera.clone(), home = new T.Vector3(0, 0, -6);
      const hw = (this.W + 16) / 2, hh = (this.H + 16) / 2;
      const corners = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, z]) => new T.Vector3(x, 0, z));
      const fits = (d) => {
        cam.position.copy(home).addScaledVector(this.viewDir, d);
        cam.lookAt(home); cam.updateMatrixWorld();
        return corners.every((c) => { const v = c.clone().project(cam); return v.z < 1 && Math.abs(v.x) <= 0.98 && Math.abs(v.y) <= 0.86; });
      };
      let lo = 60, hi = 6000;
      for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
      this.controls.maxDistance = Math.max(1500, hi * 1.4);
      return hi;
    }
    resetView() {
      this.viewDir = new this.T.Vector3(0, 0.74, 0.66).normalize();
      this.home = new this.T.Vector3(0, 0, -6);
      this.camera.position.copy(this.home).addScaledVector(this.viewDir, this.fitDistance());
      this.userMoved = false;
      this.controls.target.copy(this.home);
      this.tween = null;
      this.controls.update();
      this.dirty = true;
    }
    resize() {
      const w = this.canvasHost.clientWidth || 600, h = this.canvasHost.clientHeight || 360;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      // Refit to the new size (full screen, list opened) unless the camera was moved by hand.
      if (this.viewDir && !this.userMoved) this.camera.position.copy(this.controls.target).addScaledVector(this.viewDir, this.fitDistance());
      this.dirty = true;
    }

    // ---------- loop ----------
    loop() {
      this.raf = requestAnimationFrame(this.loop);
      if (!this.visible || document.hidden) { this.clock.getDelta(); return; }
      const dt = Math.min(this.clock.getDelta(), 0.1);
      this.stepTween();
      const moved = this.controls.update();
      const animate = this.playing || this.timeline;
      if (animate) {
        this.elapsed = (this.elapsed || 0) + dt; this.placeVehicles(this.elapsed);
        if (this.pulse) { const k = (this.elapsed * 0.9) % 1; this.pulse.scale.setScalar(1 + k * 0.9); this.pulse.material.opacity = 1 - k; }
      }
      if (animate || moved || this.dirty) {
        this.renderer.render(this.scene, this.camera);
        this.dirty = false;
        if (this.hoverPending) this.pick();
      }
    }
    setPlaying(on) { this.playing = on; this.dirty = true; }

    // ---------- hover & click ----------
    bindEvents() {
      const el = this.renderer.domElement;
      this.onMove = (e) => { this.lastEvent = e; this.hoverPending = true; this.dirty = true; };
      this.onLeave = () => { this.hoverPending = false; DC.hideTip(); el.style.cursor = ""; };
      this.onDown = (e) => { this.downAt = [e.clientX, e.clientY]; };
      this.onUp = (e) => {
        if (!this.downAt || Math.hypot(e.clientX - this.downAt[0], e.clientY - this.downAt[1]) > 4) return;
        const hit = this.hitAt(e);
        if (!hit) { this.hooks.onClear(); return; }
        if (hit.kind === "vehicle" || hit.kind === "route") this.hooks.onSelectRoute(hit.order.id);
        if (hit.kind === "stack") this.hooks.onSelectCountry(hit.country);
      };
      el.addEventListener("pointermove", this.onMove);
      el.addEventListener("pointerleave", this.onLeave);
      el.addEventListener("pointerdown", this.onDown);
      el.addEventListener("pointerup", this.onUp);
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(this.canvasHost);
      this.io = new IntersectionObserver((entries) => { this.visible = entries[0].isIntersecting; this.dirty = true; });
      this.io.observe(this.canvasHost);
      this.mo = new MutationObserver(() => {
        if (!this.list) return;
        this.build(this.list, this.selected, this.route, { timeline: this.timeline });
        if (this.timeline && this.timeT !== undefined) this.setTime(this.timeT);
      });
      this.mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    }
    hitAt(e) {
      const r = this.renderer.domElement.getBoundingClientRect();
      this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const shown = (o) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
      const hits = this.raycaster.intersectObjects(this.pickables, false).filter((h) => shown(h.object));
      if (!hits.length) return null;
      // Stacks first (planes land on them), then vehicles; thin route lines last. Among overlapping
      // routes, take the line closest to the pointer rather than the first one along the ray.
      const rank = { stack: 0, vehicle: 1, warehouse: 2, route: 3 };
      const ray = this.raycaster.ray;
      hits.sort((x, y) => rank[x.object.userData.kind] - rank[y.object.userData.kind] ||
        (x.object.userData.kind === "route" ? ray.distanceToPoint(x.point) - ray.distanceToPoint(y.point) : x.distance - y.distance));
      return hits[0].object.userData;
    }
    pick() {
      this.hoverPending = false;
      const e = this.lastEvent; if (!e) return;
      const hit = this.hitAt(e);
      this.renderer.domElement.style.cursor = hit && hit.kind !== "warehouse" ? "pointer" : "";
      this.setHover(hit && (hit.kind === "route" || hit.kind === "vehicle") ? hit.order.id : null);
      if (!hit) { DC.hideTip(); return; }
      const { esc, money, plural, ttRow } = DC;
      let html = "";
      if (hit.kind === "vehicle" || hit.kind === "route") {
        const o = hit.order;
        html = `<strong>Order #${o.id}</strong>` + ttRow("From", esc(o.origin)) + ttRow("To", `${esc(o.cityEn)}, ${esc(o.country)}`) +
          ttRow("Status", DC.OUTCOME[o.outcome].label + (o.late ? ` (+${plural(o.delay, "day")})` : "")) +
          ttRow("Days", `${o.realDays} actual, ${o.plannedDays} planned`) + ttRow("Transport", (o.transport === "air" ? "Air" : "Truck") + " (assumed)") +
          `<div class="tt-row"><span>${this.route === o.id ? "Selected · click again to clear" : "Click to select this route"}</span></div>`;
      } else if (hit.kind === "warehouse") {
        html = `<strong>${hit.hub.stores.length > 1 ? "Registered locations" : esc(hit.hub.stores[0][0])}</strong>` +
          hit.hub.stores.map(([n, c]) => ttRow(esc(n), plural(c, "order"))).join("") +
          `<div class="tt-row"><span>Store, per data dictionary</span></div>`;
      } else if (hit.kind === "stack") {
        const m = DC.metrics(this.timeline ? hit.list.filter((o) => +o.shipDateObj <= this.timeT) : hit.list);
        html = `<strong>${esc(hit.country)}</strong>` + ttRow("Orders", m.orders) +
          (m.shipped ? ttRow("Late", `${m.late} of ${m.shipped} shipped`) : ttRow("Shipped", "none")) + ttRow("Net sales", money(m.sales)) +
          (hit.list.length > MAX_STACK ? `<div class="tt-row"><span>Stack shows the first ${MAX_STACK}</span></div>` : "") +
          `<div class="tt-row"><span>${this.selected === hit.country && !this.route ? "Filtered · click again to clear" : "Click to filter by this country"}</span></div>`;
      }
      DC.showTip(html, e, this.renderer.domElement);
    }

    destroy() {
      cancelAnimationFrame(this.raf);
      const el = this.renderer.domElement;
      el.removeEventListener("pointermove", this.onMove);
      el.removeEventListener("pointerleave", this.onLeave);
      el.removeEventListener("pointerdown", this.onDown);
      el.removeEventListener("pointerup", this.onUp);
      this.ro.disconnect(); this.io.disconnect(); this.mo.disconnect();
      this.clearScene();
      Object.values(this.geo).forEach((g) => g.dispose());
      this.shadowTex.dispose();
      this.controls.dispose();
      this.renderer.dispose();
      el.remove();
      DC.hideTip();
    }
  }

  // Public API used by the overview screen.
  let instance = null;
  DC.map3d = {
    supported: webglOk,
    /** Loads three.js (first time) and starts the scene in container. Rejects if WebGL or the download fails. */
    mount(container, hooks) {
      if (instance) instance.destroy();
      instance = null;
      if (!webglOk()) return Promise.reject(new Error("WebGL is not available in this browser."));
      return loadLibs().then((libs) => {
        if (!document.body.contains(container)) throw new Error("The map was closed before 3D loaded.");
        instance = new Map3D(container, libs, hooks);
        return instance;
      });
    },
    update(list, selected, route, opts) { if (instance) instance.build(list, selected, route, opts); },
    setTime(t) { if (instance) instance.setTime(t); },
    hover(id) { if (instance) instance.setHover(id); },
    resetView() { if (instance) instance.resetView(); },
    setPlaying(on) { if (instance) instance.setPlaying(on); },
    isPlaying() { return instance ? instance.playing : false; },
    destroy() { if (instance) { instance.destroy(); instance = null; } },
    get active() { return !!instance; },
    /** For tests: screen position of a map point, and scene counts. */
    debug() {
      if (!instance) return null;
      const i = instance, r = i.renderer.domElement.getBoundingClientRect();
      return {
        vehicles: i.vehicles.length, pickables: i.pickables.length,
        objects: (() => { let n = 0; i.scene.traverse(() => n++); return n; })(),
        screen(xy, y = 3) {
          const v = i.pos(xy, y).project(i.camera);
          return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
        },
        routeScreen(id, t = 0.5) {
          const l = i.lines.get(id); if (!l) return null;
          const v = l.curve.getPoint(t).project(i.camera);
          return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
        },
        route: i.route, focus: i.focusCountry, tweening: !!i.tween,
      };
    },
  };
})(window.DC);
