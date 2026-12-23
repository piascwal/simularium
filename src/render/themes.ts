import type { ScenarioId } from '../core/types';

// Une scène = une matière + une lumière. Les couleurs d'interface correspondantes vivent
// dans styles.css (body[data-scene=…]) ; ici, uniquement ce que le <canvas> doit connaître.
export interface SceneTheme {
  shadow: string;      // ombre portée au sol (lumière venant du haut à gauche)
  wall: string;        // flanc des obstacles
  wallTop: string;     // face éclairée des obstacles
  door: string;
  doorTop: string;
  panic: string;
  wake: string | null; // sillage laissé par les agents (null : aucun)
  select: string;      // anneau et vitesse réelle de l'agent observé
  desire: string;      // direction désirée de l'agent observé
  life: [number, number, number]; // teinte de la grille de Conway fondue dans le décor
  lifeAlpha: number;
  // Racine de la surface du monde visée à l'ouverture : cadre la scène pour que les agents
  // restent lisibles sur grand écran, au lieu de trois points perdus dans un vide.
  worldSpan: number;
}

export const THEMES: Record<ScenarioId, SceneTheme> = {
  // Pellicule de 1944 : écran argentique clair, formes découpées à l'encre.
  heider: {
    shadow: 'rgba(30,32,30,.20)', wall: '#17181a', wallTop: '#36393b',
    door: '#7c4a12', doorTop: '#c98524', panic: '#e2371c', wake: 'rgba(23,24,26,.30)',
    select: '#17181a', desire: '#1f55c4', life: [70, 74, 70], lifeAlpha: 0.055, worldSpan: 580,
  },
  // Sol sableux en plein soleil, ombres de feuillage.
  ants: {
    shadow: 'rgba(92,48,14,.30)', wall: '#6d5a4a', wallTop: '#a08d7a',
    door: '#6b3f16', doorTop: '#a8692b', panic: '#c4222f', wake: null,
    select: '#3a1c0c', desire: '#0b5fa5', life: [150, 88, 30], lifeAlpha: 0.10, worldSpan: 760,
  },
  // Pleine eau, lumière qui tombe de la surface.
  poisson: {
    shadow: 'rgba(2,28,42,.26)', wall: '#0a3445', wallTop: '#2b6f78',
    door: '#0a3445', doorTop: '#2b6f78', panic: '#ffffff', wake: 'rgba(214,250,240,.30)',
    select: '#ffffff', desire: '#8df0ff', life: [150, 240, 222], lifeAlpha: 0.17, worldSpan: 700,
  },
  // Dalle de nuit ; la sortie est la seule vraie source de lumière.
  foule: {
    shadow: 'rgba(8,12,20,.42)', wall: '#1b212b', wallTop: '#77818c',
    door: '#1b212b', doorTop: '#77818c', panic: '#ff4a55', wake: null,
    select: '#ffffff', desire: '#7fe9ff', life: [190, 208, 226], lifeAlpha: 0.07, worldSpan: 660,
  },
};
