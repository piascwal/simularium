import type { Agent } from '../core/agent';
import type { ScenarioId } from '../core/types';

// Sous-titres de la scène, en deux lignes : ce que l'observateur croit voir, puis la règle qui
// le produit réellement. C'est le propos du projet (Heider & Simmel 1944) rendu visible pendant
// que la scène joue. Fonction pure : chaque phrase découle d'un état lu sur les agents.
export interface Narration {
  seen: string;
  rule: string;
  basis: string; // primitive (core/primitives.ts) dont relève la règle citée
}

export interface NarrationInput {
  scenario: ScenarioId;
  agents: Agent[];
  t: number;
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

export function narrate({ scenario, agents, t, corpses }: NarrationInput): Narration | null {
  const panicking = agents.filter((a) => a.isPanicking).length;

  if (scenario === 'heider') {
    const hunters = agents.filter((a) => a.type === 'chasseur');
    if (agents.some((a) => a._pauseUntil && t < a._pauseUntil)) return { seen: 'Il l’a bousculé.', rule: 'Au contact, le petit triangle est projeté et le grand marque un temps.', basis: 'bousculadeContact' };
    if (hunters.some((a) => a._fleeing)) return { seen: 'Le grand recule.', rule: 'Un cercle tout proche inverse le cap du grand triangle.', basis: 'interposition' };
    if (panicking > 0) return { seen: 'Il a peur.', rule: 'Une forme grossit vite dans son champ de vision : le petit triangle file à l’opposé.', basis: 'looming' };
    if (agents.some((a) => a.type === 'gardien' && a._defendTarget)) return { seen: 'Le rond le protège.', rule: 'Le cercle vise un point entre les deux triangles.', basis: 'interposition' };
    if (hunters.some((a) => a._hunting)) return { seen: 'Il le poursuit.', rule: 'Le grand triangle tourne vers le petit le plus proche.', basis: 'poursuivre' };
    return agents.length > 0 ? { seen: 'Ils s’ignorent.', rule: 'Aucune forme n’en vise une autre : chacune dérive au hasard.', basis: 'errance' } : null;
  }

  if (scenario === 'ants') {
    const following = agents.filter((a) => a._followingTrail).length;
    const carrying = agents.filter((a) => a._carryingFood).length;
    if (following > 1) return { seen: 'Elles se passent le mot.', rule: `${following} fourmis remontent une piste de retour, sans se parler.`, basis: 'suivreGradient' };
    const remembering = agents.filter((a) => a._rule === 'memoireRoute').length;
    if (remembering > carrying) return { seen: 'Elles connaissent le chemin.', rule: `${plural(remembering, 'ouvrière refait', 'ouvrières refont')} de mémoire leur dernier trajet.`, basis: 'memoireRoute' };
    if (carrying > 0) return { seen: 'Elles rapportent à manger.', rule: `${plural(carrying, 'porteuse dépose', 'porteuses déposent')} la piste verte en rentrant.`, basis: 'deposerTrace' };
    if (corpses > 0) return { seen: 'Il y a eu un mort.', rule: 'Une fossoyeuse à portée le portera à la décharge.', basis: 'necrophorese' };
    return agents.length > 0 ? { seen: 'Elles cherchent.', rule: 'Chacune marche au hasard et laisse une piste orange.', basis: 'errance' } : null;
  }

  if (scenario === 'poisson') {
    const fish = agents.filter((a) => a.type === 'poisson');
    if (fish.length < 2) return null;
    const pol = Math.round(polarization(fish) * 100);
    if (panicking > 0) return { seen: panicking > 1 ? 'Le banc éclate.' : 'Un poisson décroche.', rule: `${plural(panicking, 'poisson fuit', 'poissons fuient')} un prédateur qui grossit trop vite.`, basis: 'looming' };
    if (pol >= 80) return { seen: 'Le banc ne fait qu’un.', rule: `Caps alignés à ${pol} %, sans meneur : chacun copie ses voisins.`, basis: 'cohesionBanc' };
    if (pol >= 45) return { seen: 'Le banc hésite.', rule: `Caps alignés à ${pol} % : tous ne visent pas la même direction.`, basis: 'cohesionBanc' };
    return { seen: 'Chacun pour soi.', rule: `Caps alignés à ${pol} % seulement.`, basis: 'cohesionBanc' };
  }

  if (agents.length === 0) return null;
  const trapped = agents.filter((a) => a._rule === 'sansIssue').length;
  if (trapped === agents.length) return { seen: 'Ils sont enfermés.', rule: 'Aucun passage assez large ne mène à une sortie.', basis: 'sansIssue' };
  const jammed = agents.filter((a) => a._lastSpeed !== undefined && a._lastSpeed < 0.35 * (a._wantedSpeed ?? 0)).length;
  const blocked = jammed >= 5 && jammed > agents.length * 0.25;
  if (blocked && panicking > 0) return { seen: 'Ils s’écrasent au goulot.', rule: `${jammed} piétons poussent sans avancer : les corps serrés frottent et se bloquent.`, basis: 'goulot' };
  if (panicking > 0) return { seen: 'La panique gagne.', rule: `${plural(panicking, 'piéton presse', 'piétons pressent')} le pas et ${panicking > 1 ? 's’écartent' : 's’écarte'} de l’alarme.`, basis: 'alarmeFoule' };
  if (blocked) return { seen: 'Ça bouchonne.', rule: `${jammed} piétons voudraient avancer et sont retenus par ceux qui les entourent.`, basis: 'forceSociale' };
  if (trapped > 0) return { seen: 'Certains n’ont pas d’issue.', rule: `${plural(trapped, 'piéton est coupé', 'piétons sont coupés')} de toute sortie par les murs, les autres évacuent.`, basis: 'sansIssue' };
  return { seen: 'Ils gagnent la sortie.', rule: 'Chacun avance vers la sortie en gardant ses distances.', basis: 'forceSociale' };
}
