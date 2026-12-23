import type { AgentTypeDef, ScenarioSliderDefaults } from '../types';

export const types: Record<string, AgentTypeDef> = {
  ouvriere: { color: '#9a4f17', shape: 'triangleSmall', radius: 4.5, label: 'Ouvrière' },
  eclaireuse: { color: '#0d7f78', shape: 'triangleSmall', radius: 4.5, label: 'Éclaireuse' },
  soldat: { color: '#3148ab', shape: 'triangleBig', radius: 7, label: 'Soldat' },
  nourrice: { color: '#d0608f', shape: 'circle', radius: 4.5, label: 'Nourrice' },
  fossoyeuse: { color: '#6f6650', shape: 'triangleSmall', radius: 4.5, label: 'Fossoyeuse' },
  reine: { color: '#a3175c', shape: 'circle', radius: 9, label: 'Reine' },
  intrus: { color: '#d02434', shape: 'triangleBig', radius: 7.5, label: 'Intrus' },
};

export const sliderDefaults: ScenarioSliderDefaults = {
  perception: 120,
  force: 12,
  speed: 45,
  panicRadius: 80,
  avoidance: 30,
};
