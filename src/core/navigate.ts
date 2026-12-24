import { closestPointOnSegment } from './grid/geometry';
import { computeDistanceField, flowAt } from './grid/distanceField';
import { DIST_CELL } from './constants';
import { randn } from './rng';
import type { Agent } from './agent';
import type { Obstacle, Point } from './types';

function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const o = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

// Vrai si aucun mur ne s'interpose. margin : place à garder de part et d'autre (0 pour la vue,
// un rayon de corps pour savoir si l'on peut passer tout droit).
export function clearPath(a: Point, b: Point, walls: Obstacle[], margin = 0): boolean {
  for (const o of walls) {
    const r = o.thickness + margin;
    for (let i = 0; i < Math.max(1, o.points.length - 1); i++) {
      const p = o.points[i], q = o.points[i + 1] ?? p;
      if (segmentsCross(a, b, p, q)) return false;
      for (const [e, s0, s1] of [[p, a, b], [q, a, b]] as const) {
        const c = closestPointOnSegment(e.x, e.y, s0, s1);
        if (Math.hypot(c.x - e.x, c.y - e.y) < r) return false;
      }
    }
  }
  return true;
}

const REFRESH = 0.35; // s entre deux recalculs d'itinéraire vers une cible mobile

// Primitive "contournementMur" (adapted) : direction vers une cible, tout droit si la voie est
// libre, sinon par le chemin praticable le plus court. Sans issue (cible enfermée), vise la ligne
// droite : l'agent vient buter contre l'obstacle, ce qui se lit comme « il attend derrière ».
export function headingTo(agent: Agent, target: Point, walls: Obstacle[], t: number, worldW: number, worldH: number): Point {
  const dx = target.x - agent.x, dy = target.y - agent.y, d = Math.hypot(dx, dy) || 1;
  if (!walls.length || clearPath(agent, target, walls, 7)) { agent._nav = undefined; return { x: dx / d, y: dy / d }; }
  let nav = agent._nav;
  if (!nav || t - nav.t > REFRESH || t < nav.t) {
    // Case élargie sur les très grands mondes : le coût d'un recalcul reste borné.
    const cell = Math.max(DIST_CELL, Math.sqrt((worldW * worldH) / 16000));
    nav = agent._nav = { t, field: computeDistanceField([target], worldW, worldH, walls, { cell }) };
  }
  return flowAt(nav.field, agent.x, agent.y) ?? { x: dx / d, y: dy / d };
}

// Primitive "errance" (established) : marche aléatoire corrélée (Kareiva & Shigesada 1983). Le cap
// dérive sans mémoire de sa valeur initiale ; la vitesse de rotation est lissée sur TAU pour que la
// trajectoire soit courbe et non tremblée. spread : dispersion du cap après une seconde, en radians.
const TAU = 0.4;
export function wanderTurn(agent: Agent, dt: number, spread: number): void {
  const w = (agent._turn ?? 0) * Math.exp(-dt / TAU) + (spread / TAU) * Math.sqrt(dt) * randn();
  agent._turn = w;
  agent.angle += w * dt;
}
