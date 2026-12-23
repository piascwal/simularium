import type { AgentTypeDef, ScenarioSliderDefaults } from '../types';

export const types: Record<string, AgentTypeDef> = {
  chasseur: { color: '#17181a', shape: 'triangleBig', radius: 8, label: 'Chasseur' },
  fugitif: { color: '#e2371c', shape: 'triangleSmall', radius: 5.5, label: 'Fugitif' },
  gardien: { color: '#1f55c4', shape: 'circle', radius: 6, label: 'Gardien' },
  neutre: { color: '#7d817c', shape: 'square', radius: 6, label: 'Errant' },
};

export const sliderDefaults: ScenarioSliderDefaults = {
  perception: 230,
  force: 12,
  speed: 45,
  panicRadius: 80,
  avoidance: 30,
};
