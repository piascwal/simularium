// Fait tourner le moteur sans navigateur, à travers la chaîne de compilation du projet.
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const load = (p) => server.ssrLoadModule(`/src/core/${p}.ts`);
const { updateAgents } = await load('simulate');
const { initPheromoneGrid } = await load('grid/pheromone');
const { maybeRecomputeNestField } = await load('grid/nestDistance');
const { maybeRecomputeExitField } = await load('grid/exitDistance');
const { createAgent } = await load('agent');
const { SCENARIO_TYPES, SCENARIO_SLIDER_DEFAULTS } = await load('scenarios/index');
export const { rand, seedRng } = await load('rng');
export const { PRIMITIVES } = await load('primitives');
export const field = await load('grid/distanceField');
export const close = () => server.close();

export function scene(scenario, worldW, worldH, extra = {}) {
  const d = SCENARIO_SLIDER_DEFAULTS[scenario];
  return {
    agents: [], corpses: [], obstacles: [], doors: [], food: [], exits: [], alarms: [], refuge: null,
    scenario, TYPES: SCENARIO_TYPES[scenario], worldW, worldH, zoneScale: 1, t: 0,
    boundaryMode: 'bounce', avoidanceSensitivity: d.avoidance / 100,
    loomingMode: true, predationMode: false, popDynamicsMode: false,
    starvationTime: 20, birthRate: 0.15, birthAccumulator: 0, totalBirths: 0, carryingCapacity: 24, noCapacityLimit: false,
    confusionStrength: 0.15, edgeCaptures: 0, interiorCaptures: 0,
    cohesionWeight: 0.4, alignmentWeight: 1, separationWeight: 1.2,
    pheromoneRange: 26, pheromonePersistence: 1, antCarryingCapacity: 26, antNoCapacityLimit: false,
    crowdFriction: 1, exitRemovesAgents: true, totalEvacuated: 0, selectedAgentId: null, selectedTrail: [],
    sliders: { ...d }, ...extra,
  };
}
export const wall = (thickness, ...pts) => ({ thickness, points: pts.map(([x, y]) => ({ x, y })) });
export const add = (s, type, x, y) => { const a = createAgent(type, x, y, rand); s.agents.push(a); return a; };
export function prepare(s) {
  if (s.scenario === 'ants') { initPheromoneGrid(s.worldW, s.worldH); maybeRecomputeNestField(true, s.agents.find((a) => a.type === 'reine'), s.worldW, s.worldH, s.obstacles); }
  maybeRecomputeExitField(s.scenario === 'foule', s.exits, s.worldW, s.worldH, s.obstacles, s.alarms, s.sliders.panicRadius * 0.7);
}
// each(s) peut renvoyer true pour arrêter avant la fin.
export function run(s, seconds, each) {
  const p = s.sliders;
  for (let i = 0; i < seconds * 60; i++) {
    updateAgents(s, 1 / 60, p.perception, p.force, p.speed, p.panicRadius);
    if (each?.(s)) return;
  }
}
export const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
