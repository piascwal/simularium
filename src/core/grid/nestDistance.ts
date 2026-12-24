import { computeDistanceField, flowAt } from './distanceField';
import type { DistanceField } from './distanceField';
import type { Obstacle, Point } from '../types';

// Primitive "grilleDistanceNid" (adapted) : chemin du retour au nid, murs compris. Calculé une fois
// par tracé de mur, pas par fourmi ni par image.
let nestField: DistanceField | null = null;

export function nestFlow(x: number, y: number): Point | null {
  return flowAt(nestField, x, y);
}

export function maybeRecomputeNestField(
  isAntsScenario: boolean, queen: Point | null | undefined, worldW: number, worldH: number, obstacles: Obstacle[],
): void {
  nestField = isAntsScenario && queen ? computeDistanceField([queen], worldW, worldH, obstacles) : null;
}
