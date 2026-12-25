import { computeDistanceField, distanceAt, flowAt } from './distanceField';
import type { DistanceField } from './distanceField';
import type { Obstacle, Point } from '../types';
import type { Alarm, Exit } from '../agent';

// Primitive "grilleDistanceSortie" (adapted) : chemin vers chaque sortie, murs compris. Le voisinage
// d'une alarme coûte plus cher à traverser : la foule fait un détour ou change de sortie quand elle
// le peut, et ne la frôle que s'il n'y a pas d'autre issue.
let exitFields: (DistanceField | null)[] = [];

export function exitDistanceTo(k: number, x: number, y: number): number {
  return distanceAt(exitFields[k] ?? null, x, y);
}

export function exitFlow(k: number, x: number, y: number): Point | null {
  return flowAt(exitFields[k] ?? null, x, y);
}

export function maybeRecomputeExitField(
  isFouleScenario: boolean, exits: Exit[], worldW: number, worldH: number, obstacles: Obstacle[],
  alarms: Alarm[] = [], alarmRadius = 0,
): void {
  const cost = alarms.length && alarmRadius > 0
    ? (x: number, y: number) => {
        let c = 1;
        for (const a of alarms) {
          const k = 1 - Math.hypot(x - a.x, y - a.y) / alarmRadius;
          if (k > 0) c += 14 * k;
        }
        return c;
      }
    : undefined;
  exitFields = isFouleScenario ? exits.map((e) => computeDistanceField([e], worldW, worldH, obstacles, { cost, clearance: 4.5 })) : [];
}
