import type { Agent } from '../core/agent';
import type { AgentTypeDef } from '../core/types';
import { PX_PER_M } from '../core/constants';
import { PRIMITIVES, statusMeta } from '../core/primitives';

// Construit le contenu texte du panneau inspecteur pour un agent donné — la partie
// avec de la vraie logique (quelles lignes afficher selon le type/l'état de l'agent) ;
// séparée de sa mise à jour DOM (document.getElementById(...).textContent = ...),
// qui reste dans main.ts avec le reste du câblage d'événements (tranche 11 du plan
// de migration).
export interface InspectorContent {
  title: string;
  bodyHtml: string;
}

export function buildInspectorContent(
  agent: Agent,
  TYPES: Record<string, AgentTypeDef>,
  popDynamicsMode: boolean,
  starvationTime: number,
): InspectorContent {
  const meta = TYPES[agent.type];
  const deg = Math.round((((agent.angle as number) * 180 / Math.PI) % 360 + 360) % 360);
  const lines = [
    `<div>Position <b>${Math.round(agent.x)}, ${Math.round(agent.y)}</b></div>`,
    `<div>Cap <b>${deg}°</b></div>`,
    agent.type === 'pieton'
      ? `<div>Vitesse <b>${((agent._lastSpeed ?? 0) / PX_PER_M).toFixed(1)}</b> m/s</div>`
      : `<div>Vitesse <b>${((agent._lastSpeed as number) || 0).toFixed(1)}</b> u/s</div>`,
    `<div>Poursuit un but <b>${agent._lastHasDesire ? 'oui' : 'non'}</b></div>`,
  ];
  if (agent.type === 'fugitif' || agent.type === 'poisson' || agent.type === 'pieton') {
    lines.push(`<div>Panique <b>${agent.isPanicking ? 'oui' : 'non'}</b></div>`);
  }
  if (agent.type === 'chasseur') {
    lines.push(`<div>État <b>${agent._fleeing ? 'fuit le gardien' : agent._hunting ? 'chasse' : 'errance'}</b></div>`);
  }
  if (agent.type === 'gardien') {
    lines.push(`<div>État <b>${agent._defendTarget ? 'défend' : 'monte la garde'}</b></div>`);
  }
  if (agent.type === 'predateur') {
    lines.push(`<div>État <b>${agent._hunting ? 'chasse' : 'errance'}</b></div>`);
    if (popDynamicsMode) {
      lines.push(`<div>Faim <b>${((agent._hunger as number) || 0).toFixed(1)}s</b> / ${starvationTime}s</div>`);
      const mot = (agent._huntMotivation as number) ?? 1;
      lines.push(`<div>Motivation de chasse <b>${mot < 0.15 ? 'rassasié, peu motivé' : mot < 0.6 ? 'modérée' : 'affamé, forte'}</b></div>`);
    }
  }
  if (agent.type === 'ouvriere' || agent.type === 'eclaireuse') {
    lines.push(`<div>Charge nourriture <b>${agent._carryingFood ? 'oui' : 'non'}</b></div>`);
  }
  const rule = agent._rule ? PRIMITIVES[agent._rule] : undefined;
  if (rule) lines.push(`<div class="insp-rule prim-${rule.status}"><b>${rule.label}</b><span class="prim-dot"></span>${statusMeta(rule.status).word}</div>`);
  lines.push('<div class="insp-key"><i class="k-real"></i>va par là <i class="k-want"></i>voudrait aller</div>');
  return { title: meta.label, bodyHtml: lines.join('') };
}
