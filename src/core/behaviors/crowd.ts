import { closestPointOnWall } from '../grid/geometry';
import { forEachNearby } from '../grid/agentSpatialHash';
import { exitDistanceTo, exitFlow } from '../grid/exitDistance';
import { disturbGridAt } from '../grid/conway';
import { randn } from '../rng';
import { wanderTurn } from '../navigate';
import { PX_PER_M } from '../constants';
import type { Agent, Alarm, Exit } from '../agent';
import type { Obstacle } from '../types';

// Foule humaine : modèle de force sociale de Helbing, Farkas & Vicsek (Nature, 2000), avec leurs
// équations 1 à 3 et leurs constantes, converties à l'échelle de la scène (PX_PER_M). Chaque
// piéton accélère vers sa vitesse désirée, est repoussé par les autres et par les murs, et, au
// contact, subit compression et frottement. Aucune règle ne parle d'embouteillage : c'est le
// frottement entre corps pressés qui forme des arches devant une porte.
const MASS = 80;           // kg
const TAU = 0.5;           // s, temps pour atteindre la vitesse désirée
const A = 2000 / MASS;     // m/s², répulsion à distance
const B = 0.08;            // m, portée de cette répulsion
const K_BODY = 1.2e5 / MASS;     // 1/s², compression des corps
const KAPPA = 2.4e5 / MASS;      // 1/(m·s), frottement tangentiel
const MAX_STEP = 1 / 240;  // s : ces forces de contact sont trop raides pour le pas d'une image
const RANGE = 24;          // px entre centres : au-delà la répulsion est négligeable
const PANIC_SPEEDUP = 1.5; // une alarme multiplie la vitesse désirée par 2,5
const NOISE = 0.25;        // m/s par √s, petites fluctuations individuelles

export interface CrowdParams {
  exits: Exit[];
  alarms: Alarm[];
  obstacles: Obstacle[];
  worldW: number;
  worldH: number;
  wrap: boolean;
  speed: number;        // vitesse désirée au calme, px/s
  panicRadius: number;
  panicOn: boolean;
  friction: number;     // 1 = valeur publiée, 0 = corps parfaitement glissants
  exitRemovesAgents: boolean;
}

// Primitive "evitementAffluence" : chacun prend la sortie la plus proche, chaque personne déjà
// massée devant elle comptant comme un détour. HOLD évite les hésitations entre deux sorties.
const QUEUE_RADIUS = 160, QUEUE_COST = 7, HOLD = 40;
function chooseExits(agents: Agent[], p: CrowdParams): void {
  const n = p.exits.length;
  const queue = p.exits.map(() => [] as number[]);
  const dist = agents.map((a) => p.exits.map((_, k) => exitDistanceTo(k, a.x, a.y)));
  if (n > 1) {
    agents.forEach((a, i) => {
      if (a._exit !== undefined && a._exit < n && dist[i][a._exit] >= 0 && dist[i][a._exit] < QUEUE_RADIUS) queue[a._exit].push(dist[i][a._exit]);
    });
  }
  agents.forEach((a, i) => {
    let best: number | undefined, bestCost = Infinity;
    for (let k = 0; k < n; k++) {
      const d = dist[i][k];
      if (d < 0) continue;
      const ahead = queue[k].reduce((c, q) => c + (q < d ? 1 : 0), 0);
      const cost = d + ahead * QUEUE_COST - (k === a._exit ? HOLD : 0);
      if (cost < bestCost) { bestCost = cost; best = k; }
    }
    a._exit = best;
  });
}

interface Walker {
  a: Agent;
  r: number;
  ex: number; ey: number; v0: number;
  walls: Obstacle[];
}

// Avance toute la foule d'un pas et renvoie les piétons qui viennent de sortir.
export function stepCrowd(agents: Agent[], radiusOf: (a: Agent) => number, dt: number, p: CrowdParams): Agent[] {
  const walkers: Walker[] = [];
  const evacuated: Agent[] = [];
  const indexOf = new Map<Agent, number>();

  // Point de rassemblement : le groupe s'arrête quand il est formé, au lieu de se comprimer sans fin.
  const packRadius = Math.sqrt(agents.length) * 7;

  chooseExits(agents, p);
  agents.forEach((a, i) => {
    a._panicIntensity = Math.max(0, (a._panicIntensity ?? 0) - dt / 4);
    let alarm: Alarm | null = null, da = Infinity;
    if (p.panicOn) for (const al of p.alarms) { const d = Math.hypot(al.x - a.x, al.y - a.y); if (d < da) { da = d; alarm = al; } }
    if (alarm && da < p.panicRadius) a._panicIntensity = 1;
    const panic = a._panicIntensity;
    a.isPanicking = panic > 0.05;

    let v0 = p.speed * (1 + PANIC_SPEEDUP * panic);
    let e = a._exit === undefined ? null : exitFlow(a._exit, a.x, a.y);
    a._rule = panic > 0.05 ? 'alarmeFoule' : 'forceSociale';
    if (!e) {
      // Aucune issue accessible : on s'écarte de l'alarme, de moins en moins vite à mesure qu'elle
      // s'éloigne, sinon on tourne en rond sans presser. Pousser à fond écraserait tout le monde
      // contre le mur opposé.
      a._rule = 'sansIssue';
      if (alarm && da < p.panicRadius) {
        e = { x: (a.x - alarm.x) / (da || 1), y: (a.y - alarm.y) / (da || 1) };
        v0 *= 1 - da / p.panicRadius;
      }
      else { wanderTurn(a, dt, 0.9); e = { x: Math.cos(a.angle), y: Math.sin(a.angle) }; v0 *= 0.45; }
    } else {
      if (!p.exitRemovesAgents) v0 *= Math.max(0, Math.min(1, (exitDistanceTo(a._exit!, a.x, a.y) - packRadius) / 40));
    }

    const r = radiusOf(a);
    const walls = p.obstacles.filter((o) => {
      const c = closestPointOnWall(a.x, a.y, o.points);
      return Math.hypot(a.x - c.x, a.y - c.y) < o.thickness + r + 30;
    });
    indexOf.set(a, i);
    walkers.push({ a, r, ex: e.x, ey: e.y, v0, walls });
    a._vx ??= Math.cos(a.angle) * p.speed * 0.5;
    a._vy ??= Math.sin(a.angle) * p.speed * 0.5;
  });

  // Paires susceptibles d'interagir pendant cette image (marge pour les déplacements en cours).
  const pairs: number[] = [];
  walkers.forEach((w, i) => forEachNearby<Agent>(w.a.x, w.a.y, RANGE + 12, (o) => {
    const j = indexOf.get(o);
    if (j !== undefined && j > i && Math.hypot(o.x - w.a.x, o.y - w.a.y) < RANGE + 12) pairs.push(i, j);
  }));

  const steps = Math.max(1, Math.ceil(dt / MAX_STEP)), h = dt / steps;
  const ax = new Float64Array(walkers.length), ay = new Float64Array(walkers.length);
  const kappa = KAPPA * p.friction;
  for (let s = 0; s < steps; s++) {
    for (let i = 0; i < walkers.length; i++) {
      const w = walkers[i], a = w.a;
      const vx = a._vx! / PX_PER_M, vy = a._vy! / PX_PER_M, v0 = w.v0 / PX_PER_M;
      ax[i] = (v0 * w.ex - vx) / TAU + (NOISE * randn()) / Math.sqrt(h);
      ay[i] = (v0 * w.ey - vy) / TAU + (NOISE * randn()) / Math.sqrt(h);
      const push = (nx: number, ny: number, gapPx: number) => {
        const over = -gapPx / PX_PER_M; // > 0 : contact
        const fn = A * Math.exp(Math.min(3, over / B)) + (over > 0 ? K_BODY * over : 0);
        ax[i] += fn * nx; ay[i] += fn * ny;
        if (over > 0) {
          const vt = -vx * ny + vy * nx;
          const f = Math.min(kappa * over, 0.5 / h) * vt;
          ax[i] += f * ny; ay[i] -= f * nx;
        }
      };
      // Des traits qui se chevauchent forment un seul mur : dans une même direction (à 60° près), seul
      // le plus proche pousse, sinon repasser sur un mur doublerait sa force et boucherait les passages.
      const near = w.walls.map((o) => {
        const c = closestPointOnWall(a.x, a.y, o.points);
        const dx = a.x - c.x, dy = a.y - c.y, d = Math.hypot(dx, dy) || 1e-4;
        return { nx: dx / d, ny: dy / d, gap: d - o.thickness - w.r };
      }).sort((m, n) => m.gap - n.gap);
      near.forEach((m, k) => {
        for (let q = 0; q < k; q++) if (near[q].nx * m.nx + near[q].ny * m.ny > 0.5) return;
        push(m.nx, m.ny, m.gap);
      });
      if (!p.wrap) {
        if (a.x < 40) push(1, 0, a.x - w.r);
        if (p.worldW - a.x < 40) push(-1, 0, p.worldW - a.x - w.r);
        if (a.y < 40) push(0, 1, a.y - w.r);
        if (p.worldH - a.y < 40) push(0, -1, p.worldH - a.y - w.r);
      }
    }
    for (let k = 0; k < pairs.length; k += 2) {
      const i = pairs[k], j = pairs[k + 1], wi = walkers[i], wj = walkers[j], a = wi.a, b = wj.a;
      const dx = a.x - b.x, dy = a.y - b.y, d = Math.hypot(dx, dy) || 1e-4;
      if (d > RANGE) continue;
      const nx = dx / d, ny = dy / d, over = (wi.r + wj.r - d) / PX_PER_M;
      const fn = A * Math.exp(Math.min(3, over / B)) + (over > 0 ? K_BODY * over : 0);
      let fx = fn * nx, fy = fn * ny;
      if (over > 0) {
        const dv = (-(b._vx! - a._vx!) * ny + (b._vy! - a._vy!) * nx) / PX_PER_M;
        const f = Math.min(kappa * over, 0.25 / h) * dv; // borné : jamais plus que l'arrêt du glissement
        fx -= f * ny; fy += f * nx;
      }
      ax[i] += fx; ay[i] += fy; ax[j] -= fx; ay[j] -= fy;
    }
    for (let i = 0; i < walkers.length; i++) {
      const a = walkers[i].a;
      a._vx! += ax[i] * h * PX_PER_M; a._vy! += ay[i] * h * PX_PER_M;
      const v = Math.hypot(a._vx!, a._vy!), cap = 12 * PX_PER_M;
      if (v > cap) { a._vx! *= cap / v; a._vy! *= cap / v; }
      a.x += a._vx! * h; a.y += a._vy! * h;
    }
  }

  for (const w of walkers) {
    const a = w.a;
    // Garde-fou : jamais à l'intérieur d'un mur, même après un tracé posé sur la foule.
    for (const o of p.obstacles) {
      const c = closestPointOnWall(a.x, a.y, o.points);
      const dx = a.x - c.x, dy = a.y - c.y, d = Math.hypot(dx, dy) || 1e-4, min = o.thickness + w.r * 0.9;
      if (d < min) { a.x += (dx / d) * (min - d); a.y += (dy / d) * (min - d); }
    }
    if (p.wrap) { a.x = (a.x + p.worldW) % p.worldW; a.y = (a.y + p.worldH) % p.worldH; }
    else { a.x = Math.min(p.worldW - 4, Math.max(4, a.x)); a.y = Math.min(p.worldH - 4, Math.max(4, a.y)); }

    // Le corps s'oriente vers sa marche, ou vers son but quand il piétine.
    const v = Math.hypot(a._vx!, a._vy!), k = Math.min(1, v / (p.speed * 0.5));
    const want = Math.atan2(a._vy! * k + w.ey * p.speed * (1 - k), a._vx! * k + w.ex * p.speed * (1 - k));
    const diff = Math.atan2(Math.sin(want - a.angle), Math.cos(want - a.angle));
    a.angle += diff * Math.min(1, dt * 7);
    a._lastSpeed = v;
    a._wantedSpeed = w.v0;
    a._lastHasDesire = w.v0 > 0;
    a._lastDesiredX = w.ex; a._lastDesiredY = w.ey;
    disturbGridAt(a.x, a.y, a.isPanicking ? 28 : 22);
    if (p.exitRemovesAgents && p.exits.some((ex) => Math.hypot(ex.x - a.x, ex.y - a.y) < ex.r)) evacuated.push(a);
  }
  return evacuated;
}
