import type { Agent } from '../core/agent';
import type { ScenarioId } from '../core/types';

// Sous-titres de la scène, en deux lignes : ce que l'observateur croit voir, puis la règle qui
// le produit réellement. C'est le propos du projet (Heider & Simmel 1944) rendu visible pendant
// que la scène joue. Fonction pure : chaque phrase découle d'un état lu sur les agents.
export interface Narration {
  seen: string;
  rule: string;
}

export interface NarrationInput {
  scenario: ScenarioId;
  agents: Agent[];
  panicRadius: number;
  corpses: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

// Paramètre d'ordre de Vicsek : 1 = tous dans la même direction, 0 = directions sans rapport.
export function polarization(agents: Agent[]): number {
  if (agents.length === 0) return 0;
  let x = 0, y = 0;
  for (const a of agents) { x += Math.cos(a.angle); y += Math.sin(a.angle); }
  return Math.hypot(x, y) / agents.length;
}

export function narrate({ scenario, agents, panicRadius, corpses }: NarrationInput): Narration | null {
  const panicking = agents.filter((a) => a.isPanicking).length;

  if (scenario === 'heider') {
    const hunters = agents.filter((a) => a.type === 'chasseur');
    if (panicking > 0) return { seen: 'Il a peur.', rule: `Seuil de menace franchi (${panicRadius} px) : le petit triangle accélère à l’opposé.` };
    if (agents.some((a) => a.type === 'gardien' && a._defendTarget)) return { seen: 'Le rond le protège.', rule: 'Le cercle vise un point entre les deux triangles.' };
    if (hunters.some((a) => a._fleeing)) return { seen: 'Le grand recule.', rule: 'Un cercle proche inverse le cap du grand triangle.' };
    if (hunters.some((a) => a._hunting)) return { seen: 'Il le poursuit.', rule: 'Le grand triangle tourne vers le petit le plus proche.' };
    return agents.length > 0 ? { seen: 'Ils s’ignorent.', rule: 'Aucune forme n’est dans le rayon de perception d’une autre.' } : null;
  }

  if (scenario === 'ants') {
    const following = agents.filter((a) => a._followingTrail).length;
    const carrying = agents.filter((a) => a._carryingFood).length;
    if (following > 1) return { seen: 'Elles se passent le mot.', rule: `${following} fourmis remontent une piste de retour, sans se parler.` };
    if (carrying > 0) return { seen: 'Elles rapportent à manger.', rule: `${plural(carrying, 'porteuse dépose', 'porteuses déposent')} la piste verte en rentrant.` };
    if (corpses > 0) return { seen: 'Il y a eu un mort.', rule: 'Une fossoyeuse à portée le portera à la décharge.' };
    return agents.length > 0 ? { seen: 'Elles cherchent.', rule: 'Chacune marche au hasard et laisse une piste orange.' } : null;
  }

  if (scenario === 'poisson') {
    const fish = agents.filter((a) => a.type === 'poisson');
    if (fish.length < 2) return null;
    const pol = Math.round(polarization(fish) * 100);
    if (panicking > 0) return { seen: panicking > 1 ? 'Le banc éclate.' : 'Un poisson décroche.', rule: `${plural(panicking, 'poisson fuit', 'poissons fuient')} le prédateur, seuil à ${panicRadius} px.` };
    if (pol >= 80) return { seen: 'Le banc ne fait qu’un.', rule: `Caps alignés à ${pol} %, sans meneur : chacun copie ses voisins.` };
    if (pol >= 45) return { seen: 'Le banc hésite.', rule: `Caps alignés à ${pol} % : tous ne visent pas la même direction.` };
    return { seen: 'Chacun pour soi.', rule: `Caps alignés à ${pol} % seulement.` };
  }

  if (agents.length === 0) return null;
  if (panicking > 0) return { seen: 'La panique gagne.', rule: `${plural(panicking, 'piéton réagit', 'piétons réagissent')} à une alarme proche.` };
  const slow = agents.filter((a) => a._lastSpeed !== undefined && a._lastSpeed < 18).length;
  if (slow >= 3 && slow > agents.length * 0.3) return { seen: 'Ça bouchonne.', rule: `${slow} piétons ralentis par la densité autour d’eux.` };
  return { seen: 'Ils suivent le mouvement.', rule: 'Chacun vise la sortie la plus proche et s’aligne sur ses voisins.' };
}
