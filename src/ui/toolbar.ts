import { figureIcon } from '../render/sprites';
import type { AgentTypeDef, ScenarioId } from '../core/types';

// Un bouton par type d'agent : sa silhouette telle qu'en scène, son nom et son effectif en
// direct (rempli par updatePopCounter dans main.ts). Le câblage des clics reste dans main.ts,
// qui possède selectedType et mode.
export function buildTypeButtonsHtml(scenario: ScenarioId, TYPES: Record<string, AgentTypeDef>): string {
  return Object.keys(TYPES).map((k) =>
    `<button class="type-btn" data-type="${k}" aria-label="Placer : ${TYPES[k].label}"><img src="${figureIcon(scenario, k, TYPES[k])}" alt="" width="34" height="34"><b class="type-btn-count" data-count-for="${k}"></b><span>${TYPES[k].label}</span></button>`,
  ).join('');
}
