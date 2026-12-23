import type { Agent } from '../core/agent';
import type { AgentTypeDef, ScenarioId } from '../core/types';

// Logique de comptage/mise en forme pour le compteur de population et le graphique
// d'historique — séparée de la mise à jour DOM elle-même, qui reste dans main.ts
// (tranche 11 du plan de migration).

function countByType(agents: Agent[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const a of agents) counts[a.type] = (counts[a.type] || 0) + 1;
  return counts;
}

export interface PopCounterParams {
  agents: Agent[];
  TYPES: Record<string, AgentTypeDef>;
  popDynamicsMode: boolean;
  scenario: ScenarioId;
  totalBirths: number;
  noCapacityLimit: boolean;
  carryingCapacity: number;
  exitRemovesAgents: boolean;
  totalEvacuated: number;
  predationMode: boolean;
  edgeCaptures: number;
  interiorCaptures: number;
}

export interface PopCounterContent {
  counts: Record<string, number>;
  popCounterHtml: string;
  confusionStatsHtml: string | null;
}

export function buildPopCounterContent(p: PopCounterParams): PopCounterContent {
  // Les effectifs par type sont affichés dans la barre, sur le bouton de chaque agent ; il ne
  // reste ici que ce qui n'appartient à aucun d'eux.
  const counts = countByType(p.agents);
  let popCounterHtml = '';
  if (p.popDynamicsMode && p.scenario === 'poisson') {
    popCounterHtml += `<div><b>${p.totalBirths}</b> ${p.totalBirths > 1 ? 'naissances' : 'naissance'}, population ${counts['poisson'] || 0} sur ${p.noCapacityLimit ? '∞' : p.carryingCapacity}</div>`;
  }
  if (p.scenario === 'foule' && p.exitRemovesAgents) {
    popCounterHtml += `<div><b>${p.totalEvacuated}</b> ${p.totalEvacuated > 1 ? 'évacués' : 'évacué'}</div>`;
  }
  let confusionStatsHtml: string | null = null;
  if (p.scenario === 'poisson' && p.predationMode) {
    const total = p.edgeCaptures + p.interiorCaptures;
    const pct = total > 0 ? Math.round((p.edgeCaptures / total) * 100) : 0;
    confusionStatsHtml = `Captures en bordure : <b>${p.edgeCaptures}</b> · au centre : <b>${p.interiorCaptures}</b>${total > 0 ? ` (${pct}% en bordure)` : ''}`;
  }
  return { counts, popCounterHtml, confusionStatsHtml };
}

export const STATS_MAX_POINTS = 90; // ~90s de fenêtre glissante

// Mutation en place (push/shift) : statsHistory reste le même tableau, pas besoin
// de réécriture côté appelant.
export function sampleStatsHistory(statsHistory: Record<string, number>[], agents: Agent[]): void {
  statsHistory.push(countByType(agents));
  if (statsHistory.length > STATS_MAX_POINTS) statsHistory.shift();
}

export function renderStatsChartHtml(statsHistory: Record<string, number>[], TYPES: Record<string, AgentTypeDef>): string {
  const types = Object.keys(TYPES);
  if (statsHistory.length < 2) {
    return '<p class="stats-empty">Lance la simulation : la courbe commence après deux secondes.</p>';
  }
  const w = 320, h = 170, pad = 6;
  let maxV = 1;
  for (const snap of statsHistory) {
    for (const ty of types) {
      if ((snap[ty] || 0) > maxV) maxV = snap[ty] || 0;
    }
  }
  const stepX = (w - pad * 2) / (statsHistory.length - 1);
  const paths = types.map((ty) => {
    const d = statsHistory.map((snap, i) => {
      const x = pad + i * stepX;
      const y = pad + (h - pad * 2) * (1 - (snap[ty] || 0) / maxV);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    return `<path d="${d}" fill="none" stroke="${TYPES[ty].color}" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
  }).join('');
  const last = statsHistory[statsHistory.length - 1];
  const legend = types.map((ty) =>
    `<li><i style="background:${TYPES[ty].color}"></i>${TYPES[ty].label}<b>${last[ty] || 0}</b></li>`,
  ).join('');
  return `<div class="stats-plot"><span>${maxV}</span><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Effectifs par type au cours du temps">${paths}</svg><span>0</span></div><ul class="stats-legend">${legend}</ul>`;
}
