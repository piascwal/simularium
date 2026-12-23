import type { ScenarioId } from '../core/types';

// Décors fixes, peints une fois par taille d'écran puis recopiés à chaque image. Aucun objet
// dessiné ici ne doit pouvoir passer pour un obstacle : seulement de la matière et de la lumière.
type Ctx = CanvasRenderingContext2D;

// Aléa local : le décor ne doit pas consommer celui de la simulation (core/rng.ts).
function seeded(seed: number): () => number {
  let s = seed;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function vignette(ctx: Ctx, w: number, h: number, inner: string, outer: string, cx = 0.5, cy = 0.45): void {
  const r = Math.hypot(w, h) * 0.62;
  const g = ctx.createRadialGradient(w * cx, h * cy, r * 0.15, w * cx, h * cy, r);
  g.addColorStop(0, inner); g.addColorStop(1, outer);
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
}

function specks(ctx: Ctx, w: number, h: number, rnd: () => number, density: number, colors: string[], max: number): void {
  const n = Math.min(6000, Math.round(w * h * density));
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[i % colors.length];
    const s = 0.5 + rnd() * max;
    ctx.fillRect(rnd() * w, rnd() * h, s, s);
  }
}

function leafShadow(ctx: Ctx, x: number, y: number, len: number, angle: number): void {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
  ctx.beginPath(); ctx.moveTo(0, 0);
  ctx.bezierCurveTo(len * 0.3, -len * 0.26, len * 0.75, -len * 0.2, len, 0);
  ctx.bezierCurveTo(len * 0.75, len * 0.2, len * 0.3, len * 0.26, 0, 0);
  ctx.fill(); ctx.restore();
}

export function paintBackdrop(ctx: Ctx, scene: ScenarioId, w: number, h: number, tile: number): void {
  const rnd = seeded(1944);
  if (scene === 'heider') {
    ctx.fillStyle = '#d9dad3'; ctx.fillRect(0, 0, w, h);
    vignette(ctx, w, h, 'rgba(250,250,244,.95)', 'rgba(136,140,134,.62)');
    specks(ctx, w, h, rnd, 0.006, ['rgba(20,22,20,.10)', 'rgba(255,255,255,.35)'], 1);
    return;
  }
  if (scene === 'ants') {
    ctx.fillStyle = '#e3b46e'; ctx.fillRect(0, 0, w, h);
    vignette(ctx, w, h, 'rgba(249,214,148,.85)', 'rgba(190,122,52,.55)', 0.42, 0.36);
    specks(ctx, w, h, rnd, 0.008, ['rgba(120,66,22,.24)', 'rgba(255,238,200,.55)', 'rgba(160,92,34,.22)'], 1.6);
    // Rameaux hors champ : on n'en voit que l'ombre.
    ctx.fillStyle = 'rgba(122,66,22,.17)';
    const L = Math.max(180, Math.min(w, h) * 0.42);
    for (const [bx, by, dir] of [[w * 1.02, -L * 0.05, Math.PI * 0.8], [-w * 0.02, h * 1.02, -Math.PI * 0.2]]) {
      for (let i = 0; i < 5; i++) {
        const k = i * L * 0.24;
        leafShadow(ctx, bx + Math.cos(dir) * k, by + Math.sin(dir) * k, L * (0.74 - i * 0.07), dir + (i % 2 ? 0.75 : -0.75));
      }
    }
    return;
  }
  if (scene === 'poisson') {
    const g = ctx.createLinearGradient(0, 0, w * 0.25, h);
    g.addColorStop(0, '#2aa0a0'); g.addColorStop(0.45, '#12707f'); g.addColorStop(1, '#0a3f58');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 6; i++) {
      const x = w * (i * 0.2 - 0.12 + rnd() * 0.08), bw = w * (0.03 + rnd() * 0.07);
      const s = ctx.createLinearGradient(0, 0, 0, h * 0.95);
      s.addColorStop(0, 'rgba(196,255,236,.17)'); s.addColorStop(1, 'rgba(196,255,236,0)');
      ctx.fillStyle = s; ctx.beginPath();
      ctx.moveTo(x, 0); ctx.lineTo(x + bw, 0); ctx.lineTo(x + bw * 2.2 + h * 0.36, h); ctx.lineTo(x + h * 0.3, h);
      ctx.closePath(); ctx.fill();
    }
    vignette(ctx, w, h, 'rgba(4,34,52,0)', 'rgba(4,34,52,.5)', 0.4, 0.3);
    specks(ctx, w, h, rnd, 0.0007, ['rgba(220,255,244,.30)'], 1.8);
    return;
  }
  ctx.fillStyle = '#434d5c'; ctx.fillRect(0, 0, w, h);
  const step = tile * 2;
  for (let y = 0, j = 0; y < h; y += step, j++) {
    for (let x = -(j % 2) * step * 0.5; x < w; x += step) {
      const v = rnd();
      ctx.fillStyle = v > 0.5 ? `rgba(214,226,240,${(v - 0.5) * 0.11})` : `rgba(10,16,28,${(0.5 - v) * 0.22})`;
      ctx.fillRect(x + 0.6, y + 0.6, step - 1.2, step - 1.2);
    }
  }
  specks(ctx, w, h, rnd, 0.003, ['rgba(10,14,22,.22)', 'rgba(230,238,248,.10)'], 1.1);
  vignette(ctx, w, h, 'rgba(18,24,36,0)', 'rgba(14,19,30,.62)', 0.55, 0.5);
}

let cache: HTMLCanvasElement | null = null;
let cacheKey = '';

export function getBackdrop(scene: ScenarioId, w: number, h: number, dpr: number, tile: number): HTMLCanvasElement {
  const key = `${scene}|${w}|${h}|${dpr}|${tile}`;
  if (cache && cacheKey === key) return cache;
  cache = cache ?? document.createElement('canvas');
  cache.width = Math.max(1, Math.round(w * dpr)); cache.height = Math.max(1, Math.round(h * dpr));
  const c = cache.getContext('2d')!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  paintBackdrop(c, scene, w, h, tile);
  cacheKey = key;
  return cache;
}
