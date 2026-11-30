"use client";
import { useEffect, useRef, useState } from "react";

// December, every year, by itself: a light fall of snow, snow gathering on the coloured boxes and buttons, a string of
// lights along the top of the page (computer screens, where there is room), and a dog in antlers peeking over a card. (The hats on the logo and on the
// sign-in dog are plain markup, shown by the same switch: components/FestiveBits.tsx.) Nobody turns it on or off: it is on
// when this device's calendar says December (app/layout.tsx sets data-festive before the page paints) and gone on January 1.
// To look at it in any other month, open the app once with ?festive=1 (and ?festive=0 to stop).
//
// It can't get in the way: one canvas over the page that taps go straight through, nothing in the page moves, it stops
// while the app is in the background, and with "reduce motion" on nothing falls or bobs (the settled snow just sits there).
const BIN = 5, DOG_H = 56;
const BULBS = ["#C8283C", "#D9A521", "#2F7D5B", "#9878F8"];
type Surface = { el: Element; bins: Float32Array; max: number; radius: number };
type Flake = { x: number; y: number; r: number; vy: number; sway: number; ph: number; a: number };

export function Festive() {
  const [on, setOn] = useState(false);
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search).get("festive");
      if (q === "1") localStorage.setItem("dw-festive", "1");
      if (q === "0") localStorage.removeItem("dw-festive");
      const yes = new Date().getMonth() === 11 || localStorage.getItem("dw-festive") === "1";
      if (yes) document.documentElement.setAttribute("data-festive", "1"); else document.documentElement.removeAttribute("data-festive");
      setOn(yes);
    } catch { setOn(new Date().getMonth() === 11); }
  }, []);

  useEffect(() => {
    const canvas = cv.current;
    if (!on || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const store = new WeakMap<Element, Float32Array>();
    let lightsWere: { el: Element; skip: DOMRect[] } | null = null;
    let W = 0, H = 0, dpr = 1, flakes: Flake[] = [], surfaces: Surface[] = [], visitor: Element | null = null, home: Element | null = null, visitorAt = 0, born = 0, blocked = 0, lights: { el: Element; skip: DOMRect[] } | null = null, raf = 0, last = 0, scanned = 0, alive = true;

    const size = () => { dpr = Math.min(window.devicePixelRatio || 1, 2); W = window.innerWidth; H = window.innerHeight; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); };
    const seed = (b: Float32Array, max: number) => { const p = Math.random() * 9; for (let i = 0; i < b.length; i++) b[i] = max * (0.6 + 0.2 * Math.sin(i * 0.16 + p) + 0.12 * Math.sin(i * 0.41 + p * 2)); };
    // The boxes with colour, where white reads as snow: the greeting, the main buttons, anything marked data-snow
    const scan = () => {
      const found: Surface[] = [];
      document.querySelectorAll(".bg-mint, .btn-ink, [data-snow]").forEach((el) => {
        if (found.length >= 8 || (el as HTMLElement).closest("[data-nosnow]")) return;
        const b = el.getBoundingClientRect();
        if (b.width < 120 || b.height < 40 || b.top < 0 || b.top > H - 4) return;
        // Covered by a pop-up or a bar that sticks to the top? Then no snow is drawn for it (the canvas is above them)
        if (![0.25, 0.5, 0.75].every((f) => { const hit = document.elementFromPoint(b.left + b.width * f, b.top + 2); return !!hit && (hit === el || el.contains(hit)); })) return;
        const n = Math.max(4, Math.ceil(b.width / BIN)), max = Math.min(10, Math.max(5.5, b.height * 0.11));
        let bins = store.get(el);
        if (!bins || bins.length !== n) { bins = new Float32Array(n); seed(bins, max); store.set(el, bins); }
        found.push({ el, bins, max, radius: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0 });
      });
      surfaces = found;
      const { top: bandTop, bottom: bandBottom } = band();
      // The visitor peeks over a card, and only where the space above that card is empty (never over words or buttons).
      // Once it has picked a spot it stays there, so it doesn't hop between cards as the page scrolls.
      const spot = (b: DOMRect, dx: number) => b.top - DOG_H >= bandTop && b.top < bandBottom && [[8, 46], [37, 46], [66, 46], [8, 12], [37, 22], [66, 12]].every(([px, py]) => clear(b.left + dx + px, b.top - py));
      if (home && !home.isConnected) home = null;
      if (!home) {
        const roomy = (el: Element) => { const b = el.getBoundingClientRect(); return b.width >= 240 && b.height >= 44; };
        const cards = [...Array.from(document.querySelectorAll("[data-visitor]")), ...Array.from(document.querySelectorAll("main .bg-mint, main .panel"))].filter(roomy).slice(0, 16);
        pick: for (const el of cards) {
          const b = el.getBoundingClientRect();
          const tries = el.getAttribute("data-visitor") === "left" ? [28, b.width - 104] : [b.width - 104, 28, b.width / 2 - 37];
          for (const dx of tries) if (spot(b, dx)) { home = el; visitorAt = dx; born = last; break pick; }
        }
      }
      // It shows only while its spot is still empty (a pop-up opening, or the card sliding under a bar, hides it)
      visitor = null;
      if (home) {
        const b = home.getBoundingClientRect();
        if (spot(b, visitorAt)) { visitor = home; blocked = 0; }
        else if (b.top - DOG_H >= bandTop && b.top < bandBottom && ++blocked >= 3) { home = null; blocked = 0; } // in view but something is in its spot now: find another
      }
      // The lights hang along the top of the page itself (they scroll away with it), on screens with room for them,
      // and only when that strip is empty; bulbs that would land on a hat are left out
      lights = null;
      const main = W >= 768 ? document.querySelector("main") : null;
      if (main) {
        const b = main.getBoundingClientRect(), col = (main.parentElement && main.parentElement !== document.body ? main.parentElement : main).getBoundingClientRect();
        if (b.top >= bandTop - 1 && b.top + 30 < bandBottom && [0.04, 0.2, 0.35, 0.5, 0.65, 0.8, 0.96].every((f) => clear(col.left + col.width * f, b.top + 8) && clear(col.left + col.width * f, b.top + 24))) {
          lights = { el: main, skip: Array.from(document.querySelectorAll(".festive-only")).map((h) => h.getBoundingClientRect()).filter((r) => r.width > 0) };
        } else if (b.top < bandTop - 1) lights = lightsWere; // scrolled part-way off: keep what was decided at the top
      }
      lightsWere = lights;
    };
    // Is this point empty page (background or a layout box), with nothing to read or press on it?
    const clear = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return false;
      const el = document.elementFromPoint(x, y);
      if (!el) return false;
      if (el === document.body || el === document.documentElement || el.tagName === "MAIN") return true;
      if (/^(IMG|SVG|PATH|CANVAS|A|BUTTON|INPUT|SELECT|TEXTAREA|LABEL|VIDEO|IFRAME)$/i.test(el.tagName) || el.closest("a, button, label, header, nav, [role=dialog]")) return false;
      // Anything with its own colour, edge or stuck-in-place position between here and the page (a card, a tinted band,
      // a pop-up's backdrop, a bar that stays put while the page scrolls) is not empty page
      for (let up: Element | null = el; up && up.tagName !== "MAIN" && up !== document.body; up = up.parentElement) {
        const cs = getComputedStyle(up);
        if (cs.borderTopWidth !== "0px" || !(cs.backgroundColor === "rgba(0, 0, 0, 0)" || cs.backgroundColor === "transparent") || cs.backgroundImage !== "none" || cs.position === "sticky" || cs.position === "fixed") return false;
      }
      // Words: a paragraph's box runs the full width, so look at where its own letters actually are
      for (const n of Array.from(el.childNodes)) {
        if (n.nodeType !== 3 || !(n.textContent || "").trim()) continue;
        const r = document.createRange(); r.selectNodeContents(n);
        if (Array.from(r.getClientRects()).some((t) => x > t.left - 8 && x < t.right + 8 && y > t.top - 6 && y < t.bottom + 6)) return false;
      }
      return true;
    };
    // Nothing settles or peeks over the app's own bars: between the top bar and the bottom tabs only
    const band = () => {
      const bar = document.querySelector<HTMLElement>("[data-app-bar]"), nav = document.querySelector<HTMLElement>("nav.fixed");
      const top = bar && bar.offsetParent !== null ? Math.max(0, bar.getBoundingClientRect().bottom) : 0;
      const bottom = nav && nav.offsetParent !== null ? nav.getBoundingClientRect().top : H;
      return { top, bottom };
    };
    const edge = (x: number, left: number, w: number) => { const d = Math.min(x - left, left + w - x), t = Math.max(0, Math.min(1, d / 26)); return 0.55 + 0.45 * t * t * (3 - 2 * t); };
    const flake = (anywhere: boolean): Flake => { const d = Math.random(); return { x: Math.random() * W, y: anywhere ? Math.random() * H : -8, r: 1 + d * 2.2, vy: 16 + d * 30, sway: 6 + Math.random() * 14, ph: Math.random() * 6.3, a: 0.55 + d * 0.45 }; };

    const dog = (x: number, top: number, t: number) => {
      // A dog in a reindeer headband, drawn only above the card's top edge, so it reads as peeking from behind it
      const rise = Math.max(0, 1 - (t - born) / 650); // pops up when it first finds its spot
      const duck = calm ? 0 : Math.max(rise * rise * 40, Math.max(0, Math.sin(t / 1100 - 1.2) - 0.86) * 250); // mostly up; ducks now and then
      ctx.save(); ctx.beginPath(); ctx.rect(x - 10, top - 80, 110, 80.5); ctx.clip();
      ctx.translate(x, top - 53 + Math.min(54, duck)); ctx.scale(0.92, 0.92);
      ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#8A5A2B"; ctx.lineWidth = 3.2;
      ctx.stroke(new Path2D("M27 26 22 8M24 16l-8-5M23 12l6-6")); ctx.stroke(new Path2D("M53 26l5-18M56 16l8-5M57 12l-6-6"));
      ctx.strokeStyle = "#C8283C"; ctx.lineWidth = 4; ctx.stroke(new Path2D("M20 30h40"));
      ctx.fillStyle = "#6E4FE0"; ctx.fill(new Path2D("M14 34c-7 2-10 12-6 22 6-2 9-8 10-14z")); ctx.fill(new Path2D("M66 34c7 2 10 12 6 22-6-2-9-8-10-14z"));
      ctx.fillStyle = "#9878F8"; ctx.fill(new Path2D("M14 70V48c0-13 11-22 26-22s26 9 26 22v22z"));
      ctx.fillStyle = "#EDE6FF"; ctx.beginPath(); ctx.ellipse(40, 60, 13, 10, 0, 0, 6.3); ctx.fill();
      ctx.fillStyle = "#281870"; for (const ex of [29, 51]) { ctx.beginPath(); ctx.arc(ex, 46, 3.4, 0, 6.3); ctx.fill(); }
      ctx.beginPath(); ctx.ellipse(40, 55, 4.6, 3.4, 0, 0, 6.3); ctx.fill();
      ctx.fillStyle = "#fff"; for (const ex of [30.2, 52.2]) { ctx.beginPath(); ctx.arc(ex, 44.8, 1.1, 0, 6.3); ctx.fill(); }
      ctx.restore();
    };

    const string = (l: { el: Element; skip: DOMRect[] }, t: number) => {
      const m = l.el.getBoundingClientRect(), p = l.el.parentElement, c = (p && p !== document.body ? p : l.el).getBoundingClientRect();
      const b = { left: c.left, width: c.width, top: m.top }, n = Math.max(8, Math.min(18, Math.round(b.width / 80))), step = b.width / n, y0 = b.top + 3;
      if (b.top + 30 < 0) return;
      ctx.save(); ctx.lineWidth = 1.2; ctx.strokeStyle = "#5D5880"; ctx.beginPath(); ctx.moveTo(b.left, y0);
      for (let i = 0; i < n; i++) ctx.quadraticCurveTo(b.left + (i + 0.5) * step, y0 + 12, b.left + (i + 1) * step, y0);
      ctx.stroke();
      for (let i = 0; i < n; i++) {
        const x = b.left + (i + 0.5) * step, y = y0 + 6;
        if (l.skip.some((r) => x > r.left - 10 && x < r.right + 10 && y + 14 > r.top - 6 && y < r.bottom + 6)) continue;
        const c = BULBS[i % 4];
        ctx.globalAlpha = calm ? 0.95 : 0.7 + 0.3 * Math.sin(t / 620 + i * 2.1);
        ctx.fillStyle = "#5D5880"; ctx.fillRect(x - 1.5, y - 1, 3, 3);
        ctx.shadowColor = c; ctx.shadowBlur = 7; ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y + 7, 3.6, 5.4, 0, 0, 6.3); ctx.fill(); ctx.shadowBlur = 0;
        ctx.globalAlpha *= 0.55; ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.ellipse(x - 1.1, y + 5.2, 0.9, 1.8, 0, 0, 6.3); ctx.fill();
      }
      ctx.restore(); ctx.globalAlpha = 1;
    };

    const draw = (t: number, dt: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      const { top: bandTop, bottom: bandBottom } = band();
      const rects = surfaces.map((s) => ({ s, b: s.el.getBoundingClientRect() })).filter(({ b }) => b.top >= bandTop - 1 && b.top < bandBottom - 8 && b.width >= 120);
      // Falling
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i], py = f.y;
        f.y += f.vy * dt; f.x += Math.sin(t / 1000 + f.ph) * f.sway * dt;
        let landed = false;
        for (const { s, b } of rects) {
          if (f.x > b.left + 4 && f.x < b.right - 4 && py <= b.top + 1 && f.y >= b.top + 1) {
            const k = Math.floor((f.x - b.left) / BIN);
            for (let d = -2; d <= 2; d++) { const j = k + d; if (j >= 0 && j < s.bins.length) s.bins[j] = Math.min(s.max, s.bins[j] + f.r * 0.1 * (3 - Math.abs(d)) / 3); }
            landed = true; break;
          }
        }
        if (landed || f.y > H + 8 || f.x < -12 || f.x > W + 12) flakes[i] = flake(false);
      }
      ctx.save(); ctx.beginPath(); ctx.rect(0, bandTop, W, Math.max(0, bandBottom - bandTop)); ctx.clip();
      if (lights) string(lights, t);
      if (visitor) { const b = visitor.getBoundingClientRect(); if (b.top < bandBottom && b.width >= 240) dog(b.left + visitorAt, b.top, t); }
      // Settled: a cap of snow inside each box's own rounded shape, so it follows the corners and never hangs over the side
      for (const { s, b } of rects) {
        const bins = s.bins, n = bins.length;
        for (let j = 1; j < n - 1; j++) bins[j] += ((bins[j - 1] + bins[j + 1]) / 2 - bins[j]) * 0.04;
        const rr = Math.min(s.radius, b.height / 2, b.width / 2);
        const pts: [number, number][] = [];
        for (let i = 0; i <= n; i++) { const x = Math.min(b.right, b.left + i * BIN); pts.push([x, b.top + Math.max(1.5, bins[Math.min(n - 1, i)] * edge(x, b.left, b.width))]); }
        ctx.save();
        const L = b.left - 0.6, R = b.right + 0.6, T = b.top - 0.6, B = b.bottom, cr = rr + 0.6; // a hair wider than the box, so its edge doesn't show through as a dark line
        ctx.beginPath(); ctx.moveTo(L + cr, T); ctx.arcTo(R, T, R, B, cr); ctx.arcTo(R, B, L, B, cr); ctx.arcTo(L, B, L, T, cr); ctx.arcTo(L, T, R, T, cr); ctx.closePath(); ctx.clip();
        ctx.beginPath(); ctx.moveTo(b.left - 2, b.top - 2); ctx.lineTo(b.right + 2, b.top - 2); ctx.lineTo(b.right + 2, pts[pts.length - 1][1]);
        for (let q = pts.length - 1; q > 0; q--) ctx.quadraticCurveTo(pts[q][0], pts[q][1], (pts[q][0] + pts[q - 1][0]) / 2, (pts[q][1] + pts[q - 1][1]) / 2);
        ctx.lineTo(b.left - 2, pts[0][1]); ctx.closePath();
        const g = ctx.createLinearGradient(0, b.top, 0, b.top + s.max); g.addColorStop(0, "#FFFFFF"); g.addColorStop(1, "#F1EDFC");
        ctx.shadowColor = "rgba(40,24,112,.28)"; ctx.shadowBlur = 4; ctx.shadowOffsetY = 1.5; ctx.fillStyle = g; ctx.fill();
        // A faint line along the top of the snow, so on a white card it still reads as snow on the box and not a bite out of it
        ctx.shadowColor = "transparent"; ctx.clip();
        ctx.beginPath(); ctx.moveTo(L + cr, T + 0.9); ctx.arcTo(R - 0.3, T + 0.9, R - 0.3, B, cr); ctx.lineTo(R - 0.3, B); ctx.moveTo(L + cr, T + 0.9); ctx.arcTo(L + 0.3, T + 0.9, L + 0.3, B, cr); ctx.lineTo(L + 0.3, B);
        ctx.lineWidth = 1.2; ctx.strokeStyle = "#CFC6EE"; ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
      for (const p of flakes) { ctx.globalAlpha = p.a * 0.85; ctx.fillStyle = "#D3C9F6"; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.3); ctx.fill(); ctx.globalAlpha = p.a; ctx.fillStyle = "#FFFFFF"; ctx.beginPath(); ctx.arc(p.x - p.r * 0.15, p.y - p.r * 0.2, p.r * 0.55, 0, 6.3); ctx.fill(); }
      ctx.globalAlpha = 1;
    };

    const want = () => (calm ? 0 : W < 640 ? 26 : 54);
    const tick = (t: number) => {
      if (!alive) return;
      raf = requestAnimationFrame(tick);
      if (t - last < 33) return; // about 30 a second is plenty for snow, and half the work
      const dt = Math.min(0.06, (t - last) / 1000 || 0.033); last = t;
      if (t - scanned > 700) { scanned = t; scan(); }
      const n = want();
      while (flakes.length < n) flakes.push(flake(true));
      if (flakes.length > n) flakes.length = n;
      draw(t, dt);
    };
    const still = () => { scan(); draw(0, 0); };
    const start = () => { cancelAnimationFrame(raf); if (calm) still(); else { last = performance.now(); raf = requestAnimationFrame(tick); } };
    const onSize = () => { size(); if (calm) still(); };
    const onHide = () => { if (document.hidden) cancelAnimationFrame(raf); else start(); };
    const onScroll = () => { if (calm) still(); else if (performance.now() - scanned > 120) scanned = 0; };
    size(); scan(); start();
    window.addEventListener("resize", onSize); window.addEventListener("scroll", onScroll, { passive: true }); document.addEventListener("visibilitychange", onHide);
    const slow = calm ? window.setInterval(still, 1500) : 0;
    return () => { alive = false; cancelAnimationFrame(raf); window.clearInterval(slow); window.removeEventListener("resize", onSize); window.removeEventListener("scroll", onScroll); document.removeEventListener("visibilitychange", onHide); };
  }, [on]);

  if (!on) return null;
  return (
    <>
      <canvas ref={cv} aria-hidden className="pointer-events-none fixed inset-0 z-[45] h-full w-full" />
    </>
  );
}
