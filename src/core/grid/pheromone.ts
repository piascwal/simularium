import { PCELL } from '../constants';

// Deux pistes distinctes (colonie de fourmis) : "retour" (recrutement vers la nourriture) et
// "recherche" (terrain déjà exploré). Voir les primitives deposerTrace et marquageExploration.
export let pcols = 0;
export let prows = 0;
export let pherReturn: Float32Array | null = null;
export let pherSearch: Float32Array | null = null;

export function pidx(x: number, y: number): number {
  return y * pcols + x;
}

export function initPheromoneGrid(worldW: number, worldH: number): void {
  if (worldW <= 0 || worldH <= 0) return;
  pcols = Math.max(1, Math.ceil(worldW / PCELL));
  prows = Math.max(1, Math.ceil(worldH / PCELL));
  pherReturn = new Float32Array(pcols * prows);
  pherSearch = new Float32Array(pcols * prows);
}

// Plafond de concentration : assez haut pour qu'une piste très fréquentée reste plus attirante
// qu'une piste qui débute, au lieu que toutes saturent au même niveau.
const PHER_MAX = 6;

// Dépôt et lecture sont interpolés entre les quatre cases voisines : la piste est un ruban continu,
// et une fourmi lit une vraie différence entre sa gauche et sa droite.
export function depositPheromone(field: Float32Array | null, x: number, y: number, amount: number): void {
  if (!field) return;
  const fx = x / PCELL - 0.5, fy = y / PCELL - 0.5;
  const x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < 2; i++) {
      const gx = x0 + i, gy = y0 + j;
      if (gx < 0 || gy < 0 || gx >= pcols || gy >= prows) continue;
      const k = pidx(gx, gy);
      field[k] = Math.min(PHER_MAX, field[k] + amount * (i ? ax : 1 - ax) * (j ? ay : 1 - ay));
    }
  }
}

export function samplePheromone(field: Float32Array | null, x: number, y: number): number {
  if (!field) return 0;
  const fx = x / PCELL - 0.5, fy = y / PCELL - 0.5;
  const x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
  let v = 0;
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < 2; i++) {
      const gx = x0 + i, gy = y0 + j;
      if (gx < 0 || gy < 0 || gx >= pcols || gy >= prows) continue;
      v += field[pidx(gx, gy)] * (i ? ax : 1 - ax) * (j ? ay : 1 - ay);
    }
  }
  return v;
}

function evaporatePheromoneField(field: Float32Array | null, dt: number, rate: number): void {
  if (!field) return;
  const f = Math.max(0, 1 - rate * dt);
  for (let i = 0; i < field.length; i++) {
    field[i] *= f;
    if (field[i] < 0.003) field[i] = 0;
  }
}

// Durées de vie accélérées pour l'écran : une piste réelle dure de quelques minutes à plusieurs
// heures. Le critère retenu est qu'une piste survive à un aller-retour complet (une vingtaine de
// secondes ici), faute de quoi personne n'arrive jamais à temps pour la suivre.
export function evaporatePheromone(dt: number, persistence: number = 1): void {
  const p = Math.max(0.05, persistence);
  evaporatePheromoneField(pherReturn, dt, 0.035 / p);
  evaporatePheromoneField(pherSearch, dt, 0.05 / p);
}
