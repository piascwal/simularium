import { depositPheromone, samplePheromone, pherReturn, pherSearch } from '../grid/pheromone';
import { nestFlow } from '../grid/nestDistance';
import { clearPath, wanderTurn } from '../navigate';
import type { Agent, FoodSource } from '../agent';
import type { Obstacle, Point } from '../types';

// Ouvrières et éclaireuses. Quatre sources d'information, de la plus sûre à la plus vague : la
// nourriture sentie de près, le trajet que la fourmi vient de faire, la piste des autres, le hasard.
export interface ForagerContext {
  queen: Agent | null | undefined;
  nestRadius: number;
  food: FoodSource[];
  obstacles: Obstacle[];
  sense: number; // portée des antennes, px
  t: number;
}

const TRAIL_MIN = 0.04;   // en dessous, la piste est imperceptible
const ROUTE_STEP = 22;    // px entre deux repères mémorisés
const GIVE_UP = 50;       // s de recherche vaine avant de repasser au nid

// Réponse de Weber mesurée chez la fourmi d'Argentine (Perna et al. 2012) : l'angle de rotation
// est proportionnel à (gauche − droite) / (gauche + droite), pas à la concentration elle-même.
function weber(field: Float32Array | null, a: Agent, sense: number): { turn: number; total: number } {
  const l = samplePheromone(field, a.x + Math.cos(a.angle - 0.6) * sense, a.y + Math.sin(a.angle - 0.6) * sense);
  const r = samplePheromone(field, a.x + Math.cos(a.angle + 0.6) * sense, a.y + Math.sin(a.angle + 0.6) * sense);
  const total = l + r;
  return { turn: total > 0 ? (r - l) / total : 0, total };
}

function forget(a: Agent): void { a._route = undefined; a._routeT = undefined; }

// Renvoie la direction désirée, ou null si la fourmi poursuit simplement son cap.
export function forage(a: Agent, dt: number, c: ForagerContext): Point | null {
  const isScout = a.type === 'eclaireuse';
  const home = nestFlow(a.x, a.y);
  const dNest = c.queen ? Math.hypot(c.queen.x - a.x, c.queen.y - a.y) : Infinity;
  const atNest = dNest < c.nestRadius + 14;
  a._followingTrail = false;

  if (a._carryingFood) {
    if (atNest) {
      a._carryingFood = false;
      a._searchT = 0;
      a.angle += Math.PI;
      // L'éclaireuse repart explorer ailleurs, l'ouvrière retourne là où elle a trouvé.
      if (isScout || !a._foodLeft) forget(a);
      else a._routeT = c.t;
    } else {
      const last = a._route?.[a._route.length - 1];
      if (!last || Math.hypot(last.x - a.x, last.y - a.y) > ROUTE_STEP) (a._route ??= []).push({ x: a.x, y: a.y });
      depositPheromone(pherReturn, a.x, a.y, (isScout ? 4 : 2.2) * dt);
      a._rule = 'grilleDistanceNid';
      if (!home) { wanderTurn(a, dt, 0.9); return null; } // enfermée : aucun chemin ne mène au nid
      // Sur une piste existante, la porteuse s'y cale : les retours se superposent en une seule route.
      const w = weber(pherReturn, a, c.sense * 0.6), k = w.total > TRAIL_MIN ? w.turn * 0.35 : 0;
      return { x: home.x - home.y * k, y: home.y + home.x * k };
    }
  }

  // Nourriture à portée d'antennes, sans mur entre les deux.
  for (const f of c.food) {
    if (f.qty <= 0) continue;
    const dx = f.x - a.x, dy = f.y - a.y, d = Math.hypot(dx, dy);
    if (d < f.r) {
      f.qty -= 1;
      a._carryingFood = true;
      a._foodLeft = f.qty > 0;
      a._route = [];
      a.angle += Math.PI;
      return home;
    }
    if (d < f.r + c.sense * 1.5 && clearPath(a, f, c.obstacles)) { a._rule = 'odeurNourriture'; return { x: dx / d, y: dy / d }; }
  }

  depositPheromone(pherSearch, a.x, a.y, 0.5 * dt);
  a._searchT = (a._searchT ?? 0) + dt;

  // Mémoire de route : reparcourt à l'envers les repères du dernier retour, chemin déjà praticable.
  if (a._route?.length) {
    const next = a._route[a._route.length - 1];
    const dx = next.x - a.x, dy = next.y - a.y, d = Math.hypot(dx, dy);
    if (d < 16) { a._route.pop(); a._routeT = c.t; }
    if (c.t - (a._routeT ?? c.t) > 4) forget(a); // un mur est apparu depuis : souvenir périmé
    else { a._rule = 'memoireRoute'; a._searchT = 0; return { x: dx / (d || 1), y: dy / (d || 1) }; }
  }

  // Bredouille depuis longtemps : repasse au nid, où se croisent les pistes des autres.
  if (a._searchT > GIVE_UP && home) {
    if (dNest < 60) a._searchT = 0;
    a._rule = 'grilleDistanceNid';
    return home;
  }

  if (!isScout) {
    const w = weber(pherReturn, a, c.sense);
    if (w.total > TRAIL_MIN) {
      a._followingTrail = true;
      a._rule = 'suivreGradient';
      wanderTurn(a, dt, 0.25);
      const ang = a.angle + w.turn * 1.1;
      let x = Math.cos(ang), y = Math.sin(ang);
      // Une piste n'indique pas dans quel sens elle mène : la fourmi qui sort s'éloigne du nid.
      if (home && x * -home.x + y * -home.y < 0.2) { x -= home.x * 1.2; y -= home.y * 1.2; }
      return { x, y };
    }
  }

  // Exploration : hasard, avec une légère préférence pour le terrain que personne n'a marqué.
  a._rule = isScout ? 'explorationScout' : 'errance';
  const s = weber(pherSearch, a, c.sense);
  if (s.total > TRAIL_MIN) a.angle -= s.turn * 0.8 * dt;
  wanderTurn(a, dt, isScout ? 0.45 : 0.65);
  return null;
}
