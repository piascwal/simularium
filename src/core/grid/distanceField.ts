import { DIST_CELL, DIST_MAX_CELLS } from '../constants';
import { closestPointOnSegment } from './geometry';
import type { Obstacle, Point } from '../types';

// Distance réelle à un but en contournant les murs, calculée par fast marching (Sethian 1996) :
// contrairement à un parcours de cases en largeur, le front avance à la même vitesse dans toutes
// les directions, donc les agents marchent droit au lieu de suivre des diagonales à 45°.
export interface DistanceField {
  cell: number;
  cols: number;
  rows: number;
  dist: Float32Array; // Infinity : hors d'atteinte
  fx: Float32Array;   // direction unitaire vers le but, prolongée d'une case dans les murs
  fy: Float32Array;
}

export interface FieldOptions {
  clearance?: number; // demi-largeur du corps qui doit passer
  cell?: number;
  // Surcoût local (1 = normal) : permet de contourner une zone dangereuse sans l'interdire.
  cost?: (x: number, y: number) => number;
}

const WALL_COMFORT = 16; // en deçà, longer le mur coûte plus cher : on arrondit les angles

// Tas binaire minimal (clé, case), le front d'onde du fast marching.
class Heap {
  private k: number[] = [];
  private v: number[] = [];
  get size(): number { return this.k.length; }
  push(key: number, val: number): void {
    const { k, v } = this;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop(): number {
    const { k, v } = this;
    const out = v[0], key = k.pop()!, val = v.pop()!, n = k.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= key) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = key; v[i] = val;
    }
    return out;
  }
}

export function computeDistanceField(
  sources: (Point & { r?: number })[], worldW: number, worldH: number, obstacles: Obstacle[], opts: FieldOptions = {},
): DistanceField | null {
  if (!sources.length || worldW <= 0 || worldH <= 0) return null;
  const cell = opts.cell ?? Math.max(DIST_CELL, Math.sqrt((worldW * worldH) / DIST_MAX_CELLS));
  const clearance = opts.clearance ?? 5.5;
  const cols = Math.max(1, Math.ceil(worldW / cell)), rows = Math.max(1, Math.ceil(worldH / cell));
  const n = cols * rows;

  // Place libre jusqu'au mur le plus proche, limitée au voisinage de chaque segment.
  const gap = new Float32Array(n).fill(Infinity);
  for (const o of obstacles) {
    const reach = o.thickness + WALL_COMFORT;
    for (let s = 0; s < Math.max(1, o.points.length - 1); s++) {
      const p = o.points[s], q = o.points[s + 1] ?? p;
      const x0 = Math.max(0, Math.floor((Math.min(p.x, q.x) - reach) / cell)), x1 = Math.min(cols - 1, Math.floor((Math.max(p.x, q.x) + reach) / cell));
      const y0 = Math.max(0, Math.floor((Math.min(p.y, q.y) - reach) / cell)), y1 = Math.min(rows - 1, Math.floor((Math.max(p.y, q.y) + reach) / cell));
      for (let gy = y0; gy <= y1; gy++) {
        for (let gx = x0; gx <= x1; gx++) {
          const cx = (gx + 0.5) * cell, cy = (gy + 0.5) * cell;
          const c = closestPointOnSegment(cx, cy, p, q);
          const g = Math.hypot(cx - c.x, cy - c.y) - o.thickness;
          const i = gy * cols + gx;
          if (g < gap[i]) gap[i] = g;
        }
      }
    }
  }

  const dist = new Float32Array(n).fill(Infinity);
  const done = new Uint8Array(n);
  const heap = new Heap();
  for (const src of sources) {
    const gx = Math.min(cols - 1, Math.max(0, Math.floor(src.x / cell))), gy = Math.min(rows - 1, Math.max(0, Math.floor(src.y / cell)));
    const i = gy * cols + gx;
    gap[i] = Infinity; // le but reste praticable, même avec un mur tracé dessus
    dist[i] = 0;
    heap.push(0, i);
    // Un but étendu (sortie) s'atteint par n'importe quel côté dégagé, même si un mur en couvre le
    // centre.
    const reach = Math.floor((src.r ?? 0) * 0.8 / cell);
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const nx = gx + dx, ny = gy + dy, d = Math.hypot(dx, dy) * cell;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || d > reach * cell) continue;
        const j = ny * cols + nx;
        if (gap[j] >= clearance && d < dist[j]) { dist[j] = d; heap.push(d, j); }
      }
    }
  }
  const at = (gx: number, gy: number) => (gx < 0 || gy < 0 || gx >= cols || gy >= rows ? Infinity : dist[gy * cols + gx]);
  while (heap.size) {
    const i = heap.pop();
    if (done[i]) continue;
    done[i] = 1;
    const gx = i % cols, gy = (i / cols) | 0;
    for (let k = 0; k < 4; k++) {
      const nx = gx + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = gy + (k === 2 ? 1 : k === 3 ? -1 : 0);
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const j = ny * cols + nx;
      if (done[j] || gap[j] < clearance) continue;
      let cost = gap[j] < WALL_COMFORT ? 1 + 1.5 * (1 - gap[j] / WALL_COMFORT) : 1;
      if (opts.cost) cost *= opts.cost((nx + 0.5) * cell, (ny + 0.5) * cell);
      const f = cost * cell;
      const a = Math.min(at(nx - 1, ny), at(nx + 1, ny)), b = Math.min(at(nx, ny - 1), at(nx, ny + 1));
      const d = Math.abs(a - b) < f ? (a + b + Math.sqrt(2 * f * f - (a - b) * (a - b))) / 2 : Math.min(a, b) + f;
      if (d < dist[j]) { dist[j] = d; heap.push(d, j); }
    }
  }

  const fx = new Float32Array(n), fy = new Float32Array(n);
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const i = gy * cols + gx, d = dist[i];
      let vx = 0, vy = 0;
      if (d < Infinity) {
        const l = at(gx - 1, gy), r = at(gx + 1, gy), u = at(gx, gy - 1), w = at(gx, gy + 1);
        if (Math.min(l, r) < d) vx = l < r ? -(d - l) : d - r;
        if (Math.min(u, w) < d) vy = u < w ? -(d - u) : d - w;
      } else {
        // Case de mur en bordure : ramène vers les cases praticables voisines.
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (at(gx + dx, gy + dy) < Infinity) { vx += dx; vy += dy; }
      }
      const m = Math.hypot(vx, vy);
      if (m > 0) { fx[i] = vx / m; fy[i] = vy / m; }
    }
  }
  return { cell, cols, rows, dist, fx, fy };
}

function nearestReached(f: DistanceField, x: number, y: number): number {
  const gx = Math.min(f.cols - 1, Math.max(0, Math.floor(x / f.cell))), gy = Math.min(f.rows - 1, Math.max(0, Math.floor(y / f.cell)));
  // Un corps pressé contre un mur déborde des cases praticables : on cherche jusqu'à 8 px, moins que
  // l'épaisseur du plus fin des murs.
  const ring = Math.max(1, Math.floor(8 / f.cell));
  let best = -1, bd = Infinity;
  for (let dy = -ring; dy <= ring; dy++) {
    for (let dx = -ring; dx <= ring; dx++) {
      const nx = gx + dx, ny = gy + dy;
      if (nx < 0 || ny < 0 || nx >= f.cols || ny >= f.rows || f.dist[ny * f.cols + nx] === Infinity) continue;
      const d = Math.hypot((nx + 0.5) * f.cell - x, (ny + 0.5) * f.cell - y);
      if (d < bd) { bd = d; best = ny * f.cols + nx; }
    }
  }
  return best;
}

// Distance à parcourir jusqu'au but, ou -1 si aucun chemin n'y mène.
export function distanceAt(f: DistanceField | null, x: number, y: number): number {
  if (!f) return -1;
  const i = nearestReached(f, x, y);
  return i < 0 ? -1 : f.dist[i];
}

// Direction à prendre pour rejoindre le but, ou null si aucun chemin n'y mène.
export function flowAt(f: DistanceField | null, x: number, y: number): Point | null {
  if (!f) return null;
  const near = nearestReached(f, x, y);
  if (near < 0) return null;
  const gx = x / f.cell - 0.5, gy = y / f.cell - 0.5;
  const x0 = Math.floor(gx), y0 = Math.floor(gy), ax = gx - x0, ay = gy - y0;
  let vx = 0, vy = 0;
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < 2; i++) {
      const cx = x0 + i, cy = y0 + j;
      if (cx < 0 || cy < 0 || cx >= f.cols || cy >= f.rows) continue;
      const w = (i ? ax : 1 - ax) * (j ? ay : 1 - ay), k = cy * f.cols + cx;
      vx += f.fx[k] * w; vy += f.fy[k] * w;
    }
  }
  const m = Math.hypot(vx, vy);
  // Deux itinéraires équivalents s'annulent sur la ligne de partage : on en choisit un.
  return m > 0.25 ? { x: vx / m, y: vy / m } : { x: f.fx[near], y: f.fy[near] };
}
