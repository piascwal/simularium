import { SCENARIO_TYPES } from '../core/scenarios';
import { THEMES } from '../render/themes';
import { paintBackdrop } from '../render/backdrop';
import { drawExit, drawFood, drawNest } from '../render/draw';
import { drawFigure, drawFigureShadow } from '../render/sprites';
import type { Pose } from '../render/sprites';
import type { ScenarioId } from '../core/types';

// Accueil : chaque scénario se présente par un aperçu animé, avec les décors et silhouettes de la
// vraie scène. Trajectoires écrites d'avance : le moteur garde ses grilles en singletons de
// module, on ne peut donc pas en faire tourner quatre à la fois.
interface Actor { type: string; x: number; y: number; angle: number; seed: number; carrying?: Pose['carrying'] }
type Path = (s: number) => [number, number];

function onPath(path: Path, s: number, type: string, seed: number): Actor {
  const [x, y] = path(s), [x2, y2] = path(s + 0.02);
  return { type, x, y, angle: Math.atan2(y2 - y, x2 - x), seed };
}

const NEST = { x: -52, y: 34 }, FOOD = { x: 74, y: -52 };

// Repère centré sur l'aperçu, environ 260 unités de large.
const CASTS: Record<ScenarioId, (t: number) => Actor[]> = {
  heider: (t) => {
    const p: Path = (s) => [Math.sin(s * 0.9) * 76, Math.sin(s * 1.8 + 0.5) * 46];
    const g: Path = (s) => { const [x, y] = p(s - 1.5); return [x * 0.8, y * 0.8]; };
    return [onPath(p, t, 'fugitif', 1), onPath(p, t - 0.62, 'chasseur', 2), onPath(g, t, 'gardien', 3)];
  },
  ants: (t) => {
    const out: Actor[] = [{ type: 'reine', ...NEST, angle: -0.4, seed: 0 }];
    for (let i = 0; i < 11; i++) {
      const u = (t * 0.075 + i / 11) % 1, back = u > 0.5;
      const k = back ? 2 - u * 2 : u * 2, side = back ? 5 : -5;
      const at = (q: number): [number, number] => [NEST.x + (FOOD.x - NEST.x) * q + Math.sin(q * 6.3) * 15, NEST.y + (FOOD.y - NEST.y) * q + Math.sin(q * 6.3) * 15 + side];
      const [x, y] = at(k), [x2, y2] = at(k + (back ? -0.02 : 0.02));
      out.push({ type: i === 4 ? 'eclaireuse' : 'ouvriere', x, y, angle: Math.atan2(y2 - y, x2 - x), seed: i, carrying: back ? 'food' : null });
    }
    return out;
  },
  poisson: (t) => {
    const out: Actor[] = [];
    for (let i = 0; i < 26; i++) {
      const a = i * 2.39996, r = Math.sqrt(i + 0.5) * 9.5;
      const p: Path = (s) => [Math.cos(s * 0.55 + 0.4) * 48 + Math.cos(a) * r * (1.15 + 0.12 * Math.sin(s + i)), Math.sin(s * 0.55 + 0.4) * 38 + Math.sin(a) * r];
      out.push(onPath(p, t, 'poisson', i));
    }
    const h: Path = (s) => [Math.cos(s * 0.55 - 1.95) * 92, Math.sin(s * 0.55 - 1.95) * 84];
    out.push(onPath(h, t, 'predateur', 5));
    return out;
  },
  foule: (t) => {
    const out: Actor[] = [];
    for (let i = 0; i < 30; i++) {
      const u = (t * 0.045 + i * 0.6180339) % 1, a = Math.PI * (0.6 + ((i * i * 0.7548777 + i * 0.1) % 1) * 0.8);
      const d = 24 + Math.pow(1 - u, 1.5) * 150;
      out.push({ type: 'pieton', x: 62 + Math.cos(a) * d, y: Math.sin(a) * d, angle: Math.atan2(-Math.sin(a), -Math.cos(a)), seed: i * 11 });
    }
    return out;
  },
};

function drawCard(canvas: HTMLCanvasElement, back: HTMLCanvasElement, scene: ScenarioId, t: number): void {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cw = Math.round(w * dpr), ch = Math.round(h * dpr);
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = back.width = cw; canvas.height = back.height = ch;
    const b = back.getContext('2d')!;
    b.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintBackdrop(b, scene, w, h, 26);
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(back, 0, 0);
  const wide = w > h; // bandeau horizontal (mobile) : l'action passe à droite, le texte reste à gauche
  const s = wide ? Math.min(w / 470, h / 200) : Math.min(w / 235, h / 330);
  ctx.setTransform(dpr * s, 0, 0, dpr * s, cw * (wide ? 0.75 : 0.5), ch * (wide ? 0.5 : 0.42));

  const th = THEMES[scene];
  if (scene === 'ants') {
    ctx.strokeStyle = 'rgba(22,122,72,.34)'; ctx.lineWidth = 17; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let q = 0; q <= 1.001; q += 0.05) ctx.lineTo(NEST.x + (FOOD.x - NEST.x) * q + Math.sin(q * 6.3) * 15, NEST.y + (FOOD.y - NEST.y) * q + Math.sin(q * 6.3) * 15);
    ctx.stroke();
    drawNest(ctx, NEST.x, NEST.y); drawFood(ctx, FOOD.x, FOOD.y, 26, 0.85, th.shadow);
  }
  if (scene === 'foule') drawExit(ctx, 62, 0, 20);

  const cast = CASTS[scene](t), types = SCENARIO_TYPES[scene];
  const k = scene === 'heider' ? 1.7 : 1.15, drop = scene === 'poisson' ? 13 : 4;
  for (const a of cast) {
    ctx.save(); ctx.translate(a.x + drop * 0.7, a.y + drop); ctx.rotate(a.angle); ctx.scale(k, k);
    drawFigureShadow(ctx, scene, types[a.type], a.type, th.shadow); ctx.restore();
  }
  for (const a of cast) {
    ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(a.angle); ctx.scale(k, k);
    drawFigure(ctx, scene, a.type, types[a.type], { phase: t * 9 + a.seed * 1.7, stride: a.type === 'reine' ? 0 : 0.8, seed: a.seed, carrying: a.carrying }, th.panic);
    ctx.restore();
  }
}

export function createHome(screen: HTMLElement): { start(): void; stop(): void } {
  const cards = [...screen.querySelectorAll<HTMLElement>('.scenario-card')].map((el) => ({
    canvas: el.querySelector('canvas')!, back: document.createElement('canvas'), scene: el.dataset.scenario as ScenarioId,
  }));
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  let raf = 0;
  const paint = (now: number) => { for (const c of cards) drawCard(c.canvas, c.back, c.scene, 3 + now / 1000); };
  const frame = (now: number) => { raf = requestAnimationFrame(frame); paint(now); };
  window.addEventListener('resize', () => { if (still.matches) paint(0); });
  return {
    start() { cancelAnimationFrame(raf); if (still.matches) paint(0); else raf = requestAnimationFrame(frame); },
    stop() { cancelAnimationFrame(raf); },
  };
}
