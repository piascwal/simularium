import { CELL, PCELL } from '../core/constants';
import { gage, gcols, grows } from '../core/grid/conway';
import { pherReturn, pherSearch, pcols, prows } from '../core/grid/pheromone';
import { getMidden } from '../core/agent';
import type { Agent, FoodSource, Exit, Alarm, Corpse, Door } from '../core/agent';
import type { AgentTypeDef, Obstacle, Point, ScenarioId } from '../core/types';
import { THEMES } from './themes';
import type { SceneTheme } from './themes';
import { getBackdrop } from './backdrop';
import { drawFigure, drawFigureShadow, hashId } from './sprites';

// Lecture seule vis-à-vis de l'état de simulation : tout ce qui est mémorisé ici (sillages,
// fondu de la grille de Conway) ne sert qu'à l'image et ne revient jamais vers le moteur.
export interface RenderState {
  W: number;
  H: number;
  DPR: number;
  zoneScale: number;
  worldW: number;
  worldH: number;
  t: number;
  scenario: ScenarioId;
  TYPES: Record<string, AgentTypeDef>;
  agents: Agent[];
  obstacles: Obstacle[];
  doors: Door[];
  food: FoodSource[];
  exits: Exit[];
  alarms: Alarm[];
  corpses: Corpse[];
  refuge: (Point & { r: number }) | null;
  showPherSearch: boolean;
  showPherReturn: boolean;
  selectedTrail: Point[];
  selectedAgentId: string | null;
}

type Ctx = CanvasRenderingContext2D;

// ---------- Champs scalaires (Conway, phéromones) ----------
// Une case = un pixel d'une petite image, agrandie avec lissage : des nappes continues au lieu
// d'un damier, et un seul drawImage au lieu de milliers de fillRect.
class FieldLayer {
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private img: ImageData | null = null;

  begin(cols: number, rows: number): Uint8ClampedArray {
    if (!this.img || this.canvas.width !== cols || this.canvas.height !== rows) {
      this.canvas.width = cols; this.canvas.height = rows;
      this.img = this.ctx.createImageData(cols, rows);
    }
    return this.img.data;
  }
  paint(target: Ctx, cell: number): void {
    this.ctx.putImageData(this.img!, 0, 0);
    target.imageSmoothingEnabled = true;
    target.imageSmoothingQuality = 'high';
    target.drawImage(this.canvas, 0, 0, this.canvas.width * cell, this.canvas.height * cell);
  }
}
const lifeLayer = new FieldLayer();
const pherLayer = new FieldLayer();
let lifeShown = new Float32Array(0);

function drawLife(ctx: Ctx, th: SceneTheme): void {
  if (!gage) return;
  if (lifeShown.length !== gage.length) lifeShown = new Float32Array(gage.length);
  const px = lifeLayer.begin(gcols, grows);
  for (let i = 0; i < gage.length; i++) {
    lifeShown[i] += (gage[i] - lifeShown[i]) * 0.06; // fondu : la grille change par à-coups
    px[i * 4] = th.life[0]; px[i * 4 + 1] = th.life[1]; px[i * 4 + 2] = th.life[2];
    px[i * 4 + 3] = lifeShown[i] * th.lifeAlpha * 255;
  }
  lifeLayer.paint(ctx, CELL);
}

function drawPheromones(ctx: Ctx, showSearch: boolean, showReturn: boolean): void {
  if (!pherReturn || !pherSearch || (!showSearch && !showReturn)) return;
  const px = pherLayer.begin(pcols, prows);
  for (let i = 0; i < pherReturn.length; i++) {
    const s = showSearch ? Math.min(0.5, pherSearch[i] * 0.62) : 0;
    const r = showReturn ? Math.min(0.8, pherReturn[i] * 1.1) : 0;
    const a = r + s * (1 - r);
    const k = a > 0 ? r / a : 0; // la piste de retour passe devant celle de recherche
    px[i * 4] = 214 + (22 - 214) * k; px[i * 4 + 1] = 84 + (122 - 84) * k; px[i * 4 + 2] = 18 + (72 - 18) * k;
    px[i * 4 + 3] = a * 255;
  }
  pherLayer.paint(ctx, PCELL);
}

// ---------- Sillages ----------
const wakes = new Map<string, Point[]>();
let wakeT = 0;
const WAKE_LEN = 26;

function drawWakes(ctx: Ctx, agents: Agent[], t: number, color: string): void {
  if (t < wakeT || t - wakeT > 0.05) {
    wakeT = t;
    const alive = new Set<string>();
    for (const a of agents) {
      alive.add(a.id);
      let w = wakes.get(a.id);
      if (!w) wakes.set(a.id, w = []);
      const last = w[w.length - 1];
      // Saut brutal = traversée d'un bord torique : on coupe le sillage plutôt que de barrer l'écran.
      if (last && Math.hypot(last.x - a.x, last.y - a.y) > 60) w.length = 0;
      w.push({ x: a.x, y: a.y });
      if (w.length > WAKE_LEN) w.shift();
    }
    for (const id of wakes.keys()) if (!alive.has(id)) wakes.delete(id);
  }
  ctx.save();
  ctx.strokeStyle = color; ctx.lineCap = 'round';
  for (const a of agents) {
    const w = wakes.get(a.id);
    if (!w) continue;
    for (let i = 1; i < w.length; i += 2) {
      const k = i / w.length;
      ctx.globalAlpha = k * k; ctx.lineWidth = 0.6 + k * 1.8;
      ctx.beginPath(); ctx.moveTo(w[i - 1].x, w[i - 1].y); ctx.lineTo(w[i].x, w[i].y); ctx.stroke();
    }
  }
  ctx.restore();
}

// ---------- Éléments posés ----------
function tracePoints(ctx: Ctx, points: Point[]): void {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  // Un point seul se dessine comme un segment nul : le bout rond en fait un disque.
  if (points.length === 1) ctx.lineTo(points[0].x + 0.01, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
}

function drawSlab(ctx: Ctx, points: Point[], thickness: number, side: string, top: string, shadow: string): void {
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  tracePoints(ctx, points);
  ctx.translate(5, 7); ctx.strokeStyle = shadow; ctx.lineWidth = thickness * 2; ctx.stroke(); ctx.translate(-5, -7);
  ctx.strokeStyle = side; ctx.lineWidth = thickness * 2; ctx.stroke();
  ctx.translate(-0.8, -1.6); ctx.strokeStyle = top; ctx.lineWidth = Math.max(2, thickness * 2 - 5); ctx.stroke();
  ctx.restore();
}

function disc(ctx: Ctx, x: number, y: number, r: number, fill: string): void {
  ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

function glow(ctx: Ctx, x: number, y: number, r: number, from: string, to: string): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, from); g.addColorStop(1, to);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

// Nid : cratère de terre remuée autour de la reine.
export function drawNest(ctx: Ctx, x: number, y: number): void {
  glow(ctx, x, y, 58, 'rgba(110,56,18,.75)', 'rgba(110,56,18,0)');
  for (let i = 0; i < 34; i++) {
    const a = i * 2.39996, r = 27 + (i * 7 % 13);
    disc(ctx, x + Math.cos(a) * r, y + Math.sin(a) * r, 2 + (i % 3) * 0.9, i % 2 ? '#a9672c' : '#c98742');
  }
  disc(ctx, x, y, 25, '#7d4519'); disc(ctx, x + 1.5, y + 2.5, 21, '#a06230');
}

// Nourriture : une grappe dont chaque grain vaut une part fixe du stock, donc le reste se lit
// directement. Les grains disparaissent de l'extérieur vers le centre.
const FOOD_BEADS = 30;
export function drawFood(ctx: Ctx, x: number, y: number, r: number, ratio: number, shadow: string): void {
  const n = Math.ceil(FOOD_BEADS * Math.max(0, Math.min(1, ratio)));
  const spread = r / Math.sqrt(FOOD_BEADS);
  ctx.save();
  ctx.strokeStyle = 'rgba(122,24,40,.35)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  const at = (i: number): [number, number] => [x + Math.cos(i * 2.39996) * Math.sqrt(i + 0.4) * spread * 0.92, y + Math.sin(i * 2.39996) * Math.sqrt(i + 0.4) * spread * 0.92];
  for (let i = 0; i < n; i++) { const [bx, by] = at(i); disc(ctx, bx + 3, by + 4.5, spread * 0.86, shadow); }
  for (let i = n - 1; i >= 0; i--) {
    const [bx, by] = at(i);
    disc(ctx, bx, by, spread * 0.88, '#9d1536'); disc(ctx, bx - 0.5, by - 0.7, spread * 0.7, '#d8304f');
    disc(ctx, bx - 1.5, by - 1.8, spread * 0.2, 'rgba(255,232,226,.85)');
  }
  ctx.restore();
}

export function drawExit(ctx: Ctx, x: number, y: number, r: number): void {
  glow(ctx, x, y, r * 9, 'rgba(120,255,190,.34)', 'rgba(120,255,190,0)');
  disc(ctx, x, y, r, '#0f8a56'); disc(ctx, x, y, r - 3, '#d9ffe9');
  // Pictogramme : une porte ouverte.
  ctx.fillStyle = '#0f8a56';
  ctx.fillRect(x - r * 0.36, y - r * 0.5, r * 0.72, r);
  ctx.fillStyle = '#d9ffe9';
  ctx.beginPath(); ctx.moveTo(x - r * 0.24, y - r * 0.38); ctx.lineTo(x + r * 0.12, y - r * 0.24);
  ctx.lineTo(x + r * 0.12, y + r * 0.5); ctx.lineTo(x - r * 0.24, y + r * 0.38); ctx.closePath(); ctx.fill();
}

function drawAlarm(ctx: Ctx, x: number, y: number, t: number, color: string): void {
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    const k = (t * 0.8 + i / 3) % 1;
    ctx.globalAlpha = (1 - k) * 0.8;
    ctx.beginPath(); ctx.arc(x, y, 10 + k * 46, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  disc(ctx, x, y, 10, color); disc(ctx, x, y, 6.5, '#fff'); disc(ctx, x, y, 3.4, color);
  ctx.restore();
}

function drawAgent(ctx: Ctx, a: Agent, state: RenderState, th: SceneTheme): void {
  const { TYPES, scenario, t } = state;
  const def = TYPES[a.type];
  ctx.save();
  ctx.translate(a.x, a.y);

  // Anneaux d'état : jamais une forme pleine, qui se lirait comme un agent de plus.
  if (a.isPanicking) {
    const cycle = (t * 2.4 + a.wander * 0.002) % 1;
    ctx.globalAlpha = 1 - cycle; ctx.strokeStyle = th.panic; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 11 + cycle * 14, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (a._followingTrail) {
    ctx.strokeStyle = '#0b5fa5'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.rotate(a.angle);
  // Sursaut d'attaque : traits de vitesse derrière le prédateur, à courte distance de sa proie.
  if (a.type === 'predateur' && a._preyDist !== undefined && a._preyDist < 45) {
    ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.beginPath();
    for (const y of [-8, 0, 8]) { ctx.moveTo(-27, y); ctx.lineTo(-37 - Math.sin(t * 22 + y) * 5, y); }
    ctx.stroke();
  }
  const seed = hashId(a.id);
  const speed = a._lastSpeed ?? 0;
  drawFigure(ctx, scenario, a.type, def, {
    phase: t * (scenario === 'ants' ? 16 : 9) + (seed % 63) / 10,
    stride: a.type === 'reine' ? 0 : Math.min(1, speed / 30),
    seed, panic: a.isPanicking,
    carrying: a._carryingFood ? 'food' : a._carryingCorpse ? 'corpse' : null,
  }, th.panic);
  ctx.restore();
}

function drawSelection(ctx: Ctx, state: RenderState, th: SceneTheme): void {
  const { selectedTrail, selectedAgentId, agents, TYPES } = state;
  const sel = agents.find((a) => a.id === selectedAgentId);
  if (!sel) return;
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (selectedTrail.length > 1) {
    ctx.beginPath(); ctx.moveTo(selectedTrail[0].x, selectedTrail[0].y);
    for (let i = 1; i < selectedTrail.length; i++) ctx.lineTo(selectedTrail[i].x, selectedTrail[i].y);
    ctx.globalAlpha = 0.6; ctx.strokeStyle = th.select; ctx.lineWidth = 1.5; ctx.setLineDash([2, 5]); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
  const r = TYPES[sel.type].radius + 13;
  ctx.strokeStyle = th.select; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(sel.x, sel.y, r, 0, Math.PI * 2); ctx.stroke();
  const arrow = (angle: number, len: number, color: string) => {
    const c = Math.cos(angle), s = Math.sin(angle);
    const ex = sel.x + c * (r + len), ey = sel.y + s * (r + len);
    ctx.strokeStyle = color; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(sel.x + c * r, sel.y + s * r); ctx.lineTo(ex, ey);
    ctx.moveTo(ex - Math.cos(angle - 0.5) * 6, ey - Math.sin(angle - 0.5) * 6); ctx.lineTo(ex, ey);
    ctx.lineTo(ex - Math.cos(angle + 0.5) * 6, ey - Math.sin(angle + 0.5) * 6); ctx.stroke();
  };
  if (sel._lastHasDesire && (sel._lastDesiredX || sel._lastDesiredY)) {
    arrow(Math.atan2(sel._lastDesiredY ?? 0, sel._lastDesiredX ?? 0), 15, th.desire);
  }
  arrow(sel.angle, 20, th.select);
  ctx.restore();
}

export function render(ctx: Ctx, state: RenderState): void {
  const { W, H, DPR, zoneScale, worldW, worldH, t, scenario, TYPES, agents, corpses, refuge } = state;
  if (W <= 0 || H <= 0) return;
  const th = THEMES[scenario];

  ctx.drawImage(getBackdrop(scenario, W, H, DPR, CELL / zoneScale), 0, 0, W, H);
  ctx.save();
  ctx.scale(1 / zoneScale, 1 / zoneScale);
  drawLife(ctx, th);

  if (scenario === 'ants') {
    drawPheromones(ctx, state.showPherSearch, state.showPherReturn);
    for (const a of agents) if (a.type === 'reine') drawNest(ctx, a.x, a.y);
    for (const f of state.food) drawFood(ctx, f.x, f.y, f.r, f.qty / f.maxQty, th.shadow);
    if (corpses.length > 0) {
      const m = getMidden(worldW, worldH);
      glow(ctx, m.x, m.y, 26, 'rgba(84,62,40,.6)', 'rgba(84,62,40,0)');
      ctx.save(); ctx.strokeStyle = 'rgba(84,62,40,.8)'; ctx.setLineDash([3, 4]); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(m.x, m.y, 18, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 2.4; ctx.strokeStyle = '#6b5f4a'; ctx.setLineDash([]); ctx.lineCap = 'round';
      for (const c of corpses) {
        ctx.globalAlpha = Math.max(0.25, 1 - c.age / 20);
        ctx.beginPath(); ctx.moveTo(c.x - 5, c.y - 5); ctx.lineTo(c.x + 5, c.y + 5);
        ctx.moveTo(c.x + 5, c.y - 5); ctx.lineTo(c.x - 5, c.y + 5); ctx.stroke();
      }
      ctx.restore();
    }
  }

  if (refuge) {
    // Refuge : une poursuite de théâtre, un rond de lumière où l'on est à l'abri.
    glow(ctx, refuge.x, refuge.y, refuge.r * 1.5, 'rgba(255,255,255,.95)', 'rgba(255,255,255,0)');
    disc(ctx, refuge.x, refuge.y, refuge.r, 'rgba(255,255,255,.75)');
    ctx.strokeStyle = '#17181a'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(refuge.x, refuge.y, refuge.r, 0, Math.PI * 2); ctx.stroke();
  }
  if (scenario === 'foule') for (const ex of state.exits) drawExit(ctx, ex.x, ex.y, ex.r);

  if (th.wake) drawWakes(ctx, agents, t, th.wake);

  const drop = scenario === 'poisson' ? 13 : scenario === 'heider' ? 4 : 3;
  for (const a of agents) {
    ctx.save(); ctx.translate(a.x + drop * 0.7, a.y + drop); ctx.rotate(a.angle);
    drawFigureShadow(ctx, scenario, TYPES[a.type], a.type, th.shadow);
    ctx.restore();
  }
  for (const o of state.obstacles) drawSlab(ctx, o.points, o.thickness, th.wall, th.wallTop, th.shadow);
  for (const d of state.doors) {
    if (d.open) {
      ctx.save(); ctx.lineCap = 'round'; tracePoints(ctx, d.points);
      ctx.strokeStyle = th.doorTop; ctx.lineWidth = 2.5; ctx.setLineDash([6, 7]); ctx.stroke(); ctx.restore();
    } else drawSlab(ctx, d.points, d.thickness, th.door, th.doorTop, th.shadow);
  }
  if (scenario === 'foule') for (const al of state.alarms) drawAlarm(ctx, al.x, al.y, t, th.panic);

  for (const a of agents) drawAgent(ctx, a, state, th);
  drawSelection(ctx, state, th);
  ctx.restore();
}
