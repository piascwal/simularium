// Constantes numériques partagées, extraites du monolithe telles quelles
// (mêmes valeurs, mêmes noms) — relocation pure, aucun changement de comportement.

// Marge basse réservée à une barre recouvrant la scène. Nulle depuis que la barre de commandes
// occupe sa propre bande sous le canvas : tout le monde visible est praticable.
export const MENU_BAR_H = 0;
export const CELL = 20; // grille de Conway (fond animé)
export const PCELL = 11; // grille de phéromones : assez fine pour distinguer la gauche de la droite d'une fourmi
export const DIST_CELL = 3; // champs de distances : assez fin pour voir tout passage où un corps tient
export const DIST_MAX_CELLS = 70000; // au-delà (très grands mondes), la case s'élargit pour borner le calcul
export const PX_PER_M = 17; // échelle de la foule : un piéton de 10 px fait 0,6 m de large, comme dans l'étude
export const AGENT_CELL = 70; // grille spatiale de voisinage des agents
export const OBSTACLE_DRAW_SPACING = 14; // distance min. entre deux points ajoutés au tracé pendant le glisser
export const OBSTACLE_FUSION_DIST = 20; // distance de "magnétisme" pour fusionner deux tracés dont les bouts se touchent
