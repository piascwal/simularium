import type { AgentTypeDef, ScenarioSliderDefaults } from '../types';

export const types: Record<string, AgentTypeDef> = {
  pieton: { color: '#f1dcb4', shape: 'triangleSmall', radius: 5, label: 'Piéton' },
};

export const sliderDefaults: ScenarioSliderDefaults = {
  perception: 180,
  force: 12,
  speed: 45,
  panicRadius: 140,
  avoidance: 30,
};
