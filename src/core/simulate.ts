import { rand } from './rng';
import { evaporatePheromone } from './grid/pheromone';
import { disturbGridAt } from './grid/conway';
import { closestPointOnWall } from './grid/geometry';
import { buildAgentGrid, forEachNearby, nearestBy, wrapDx, wrapDy } from './grid/agentSpatialHash';
import { createAgent, ageCorpses as ageCorpsesCore, getMidden as getMiddenCore } from './agent';
import { MENU_BAR_H } from './constants';
import { clearPath, headingTo, wanderTurn } from './navigate';
import { forage } from './behaviors/forager';
import { stepCrowd } from './behaviors/crowd';
import type { Agent, FoodSource, Exit, Alarm, Corpse, Door } from './agent';
import type { AgentTypeDef, Obstacle, Point, ScenarioId } from './types';

// forEachNearby/nearestBy (agentSpatialHash.ts) sont génériques sur T extends
// SpatialAgent ; sans indice de type explicite à chaque site d'appel, TypeScript
// infère T=SpatialAgent (la contrainte) plutôt que Agent, faute de mieux. Ces deux
// wrappers fixent T=Agent une bonne fois pour tout ce fichier, plutôt que d'annoter
// chaque callback individuellement dans le corps verbatim ci-dessous.
function forEachNearbyAgents(x: number, y: number, radius: number, cb: (other: Agent) => void): void {
  forEachNearby<Agent>(x, y, radius, cb);
}
function nearestAgentBy(agent: Agent, match: (other: Agent) => boolean, maxRadius?: number) {
  return nearestBy<Agent>(agent, match, maxRadius);
}
// updateAgents() déplacé en bloc depuis le monolithe (tranche 9 du plan de migration),
// structure interne intouchée. La fonction ne touche jamais le DOM — c'est justement
// cette propriété qui permettra plus tard de la réutiliser telle quelle dans un
// wrapper Capacitor (mobile) sans changement.
//
// Comme plusieurs endroits du corps réassignent (pas seulement mutent) `agents`,
// `corpses` et quelques compteurs — un simple import ne peut pas être réassigné par
// qui l'importe — l'état partagé transite par un objet `SimulationState` explicite :
// on le déstructure en variables locales en entrée (le corps ci-dessous n'a donc besoin
// d'aucune modification), puis on réécrit dedans les champs réassignés en sortie.
export interface SimulationState {
  // Entités (lecture-écriture : agents/corpses sont réassignés via .filter() à l'intérieur)
  agents: Agent[];
  corpses: Corpse[];
  // Entités (lecture seule ici — mutées en place mais jamais réassignées)
  obstacles: Obstacle[];
  doors: Door[];
  food: FoodSource[];
  exits: Exit[];
  alarms: Alarm[];
  refuge: (Point & { r: number }) | null;
  // Contexte de scénario
  scenario: ScenarioId;
  TYPES: Record<string, AgentTypeDef>;
  // Monde
  worldW: number;
  worldH: number;
  zoneScale: number;
  // Horloge (lecture-écriture)
  t: number;
  // Bords / évitement
  boundaryMode: 'bounce' | 'perceive' | 'wrap';
  avoidanceSensitivity: number;
  // Bascules de comportement
  loomingMode: boolean;
  predationMode: boolean;
  popDynamicsMode: boolean;
  // Écologie proie-prédateur (poisson)
  starvationTime: number;
  birthRate: number;
  birthAccumulator: number; // lecture-écriture
  totalBirths: number; // lecture-écriture
  carryingCapacity: number;
  noCapacityLimit: boolean;
  confusionStrength: number;
  edgeCaptures: number; // lecture-écriture
  interiorCaptures: number; // lecture-écriture
  // Boids (poisson)
  cohesionWeight: number;
  alignmentWeight: number;
  separationWeight: number;
  // Colonie de fourmis
  pheromoneRange: number;
  pheromonePersistence: number;
  antCarryingCapacity: number;
  antNoCapacityLimit: boolean;
  // Foule humaine
  crowdFriction: number; // 1 = frottement publié par Helbing et al., 0 = aucun
  exitRemovesAgents: boolean;
  totalEvacuated: number; // lecture-écriture
  // Sélection / inspecteur (selectedTrail muté en place, jamais réassigné ici)
  selectedAgentId: string | null;
  selectedTrail: Point[];
}

export function updateAgents(
  state: SimulationState,
  dt: number,
  perception: number,
  forceMag: number,
  speed: number,
  panicRadius: number,
): void {
  let {
    agents, corpses, obstacles, doors, food, exits, alarms, refuge,
    scenario, TYPES, worldW, worldH, zoneScale, t,
    boundaryMode, avoidanceSensitivity,
    loomingMode, predationMode, popDynamicsMode,
    starvationTime, birthRate, birthAccumulator, totalBirths,
    carryingCapacity, noCapacityLimit, confusionStrength,
    edgeCaptures, interiorCaptures,
    cohesionWeight, alignmentWeight, separationWeight,
    pheromoneRange, pheromonePersistence, antCarryingCapacity, antNoCapacityLimit,
    crowdFriction, exitRemovesAgents, totalEvacuated,
    selectedAgentId, selectedTrail,
  } = state;

  // Raccourcis liés à l'état de cette frame.
  function nearest(agent: Agent, type: string) {
    return nearestAgentBy(agent, (o: Agent) => o.type === type);
  }
  function addAgent(type: string, x: number, y: number): void {
    agents.push(createAgent(type, x, y, rand));
  }
  // Primitive "looming" (Dill 1974) : la proie réagit à la vitesse à laquelle l'image du prédateur
  // grossit. Pour un prédateur de taille S approchant à la vitesse v, ce seuil est franchi à une
  // distance proportionnelle à √(S·v) : un prédateur rapide fait fuir de plus loin, un prédateur
  // qui s'éloigne ne fait pas fuir. panicRadius est la distance pour une approche à vitesse de
  // croisière ; le plancher évite qu'une proie se laisse frôler sans réagir.
  function loomingDistance(prey: Agent, hunter: Agent): number {
    const dx = wrapDx(prey.x-hunter.x), dy = wrapDy(prey.y-hunter.y), d = Math.hypot(dx,dy) || 1;
    const approach = (hunter._lastSpeed ?? speed) * (Math.cos(hunter.angle)*dx + Math.sin(hunter.angle)*dy) / d;
    return panicRadius * Math.max(0.4, Math.sqrt(Math.max(0, approach) / speed));
  }
  function wander(agent: Agent, spread: number): void {
    wanderTurn(agent, dt, spread);
    agent._rule = 'errance';
  }
  // Cap vers un point, en contournant les murs s'il y en a.
  function heading(agent: Agent, x: number, y: number): Point {
    return headingTo(agent, {x, y}, blockingObstacles, t, worldW, worldH);
  }
  // Perçoit-on cet agent ? Un mur cache ce qui est derrière.
  function sees(agent: Agent, hit: { a: Agent; d: number } | null): Agent | null {
    return hit && clearPath(agent, hit.a, blockingObstacles) ? hit.a : null;
  }
  function getMidden(): Point {
    return getMiddenCore(worldW, worldH);
  }
  function rebuildAgentGrid(): void {
    buildAgentGrid(agents, worldW, worldH, boundaryMode==='wrap');
  }
  function ageCorpses(dt: number): void {
    corpses = ageCorpsesCore(corpses, dt);
  }
  // Attirance (> 0) ou répulsion (< 0) à distance entre deux types d'agents.
  function relation(self: string, other: string): number {
    if (scenario === 'heider') {
      if (self === 'fugitif' && other === 'chasseur') return -1;
      if (self === 'fugitif' && other === 'gardien') return -0.3;
      if (self === 'fugitif' && other === 'neutre') return -0.2;
      // chasseur → fugitif : 0 ici, géré par un bloc dédié plus bas (poursuite sans limite de
      // distance) plutôt que par ce mécanisme générique, capé à perception.
      if (self === 'chasseur' && other === 'fugitif') return 0;
      if (self === 'chasseur' && other === 'gardien') return -1.4;
      if (self === 'gardien' && other === 'chasseur') return 0;
      if (self === 'gardien' && other === 'fugitif') return 0;
      if (self === 'neutre') return other === 'neutre' ? 0 : -0.15;
      return 0;
    }
    if (scenario === 'poisson') {
      // Même mécanisme générique que chasseur/fugitif, seul l'habillage change —
      // exactement la validation d'architecture recherchée.
      if (self === 'poisson' && other === 'predateur') return -1;
      if (self === 'predateur' && other === 'poisson') return 1;
      return 0;
    }
    return 0;
  }

    t += dt;
    evaporatePheromone(dt, pheromonePersistence);
    ageCorpses(dt);
    rebuildAgentGrid();

    // La foule a sa propre dynamique (forces et inertie), sans rapport avec les agents qui
    // choisissent un cap et avancent : elle ne passe par rien de ce qui suit.
    if(scenario==='foule'){
      const out = stepCrowd(agents, a=>TYPES[a.type].radius, dt, {
        exits, alarms, obstacles, worldW, worldH, wrap: boundaryMode==='wrap',
        speed, panicRadius, panicOn: loomingMode,
        friction: crowdFriction, exitRemovesAgents,
      });
      const sel = selectedAgentId ? agents.find(a=>a.id===selectedAgentId) : null;
      if(sel){ selectedTrail.push({x:sel.x, y:sel.y}); if(selectedTrail.length>500) selectedTrail.shift(); }
      state.t = t;
      if(out.length) state.agents = agents.filter(a=>!out.includes(a));
      state.totalEvacuated = totalEvacuated + out.length;
      return;
    }

    // Reine mise en cache une fois par frame : appeler agents.find() depuis chaque fourmi
    // (comme avant) redevient O(n) par fourmi, donc O(n²) au global sur une grosse colonie.
    const queenRef = scenario==='ants' ? agents.find(a=>a.type==='reine') : null;

    // --- pré-passe : chasseurs (Heider-Simmel) ---
    // Chasse sans limite de distance (nearest() couvre déjà toute la grille) : l'agresseur ne
    // perd jamais la piste d'un fugitif repéré, aussi loin soit-il — cohérent avec la figure de
    // l'agresseur acharné perçue dans l'expérience originale (Heider & Simmel 1944), plutôt
    // qu'une portée de détection arbitraire. _fleeing affiné par la pré-passe des gardiens
    // ci-dessous (fuite seulement si un gardien défend activement CE chasseur, pas juste "un
    // gardien est dans les parages").
    for(const a of agents){
      if(a.type!=='chasseur') continue;
      a._target = nearest(a,'fugitif');
      a._hunting = !!a._target;
      a._fleeing = t < (a._fleeUntil ?? 0);
    }

    // --- pré-passe : gardiens (Heider-Simmel) ---
    // Doit s'exécuter après la pré-passe des chasseurs (a besoin de _hunting/_target) et avant la
    // boucle principale, pour que le chasseur visé sache dès sa propre itération qu'il doit fuir.
    // Le gardien lui-même n'a pas de limite de distance (il peut réagir depuis n'importe où sur
    // la scène), mais ne se déclenche que si le chasseur est réellement proche du fugitif qu'il
    // poursuit (< perception) — sans ce filtre, un chasseur qui vient tout juste de choisir un
    // fugitif à l'autre bout de la scène déclenche déjà l'interposition, et le gardien arrive
    // systématiquement en position avant que le chasseur n'ait la moindre chance de s'approcher :
    // plus aucune tension, la menace de l'expérience originale disparaît. Choix du fugitif à
    // défendre fondé sur la proximité au fugitif attaqué (pas au chasseur), pour rester cohérent
    // quand plusieurs fugitifs sont menacés à la fois.
    for(const a of agents){
      if(a.type!=='gardien') continue;
      let bestCh: Agent | null = null, bestD = Infinity;
      for(const other of agents){
        if(other.type!=='chasseur' || !other._hunting || !other._target) continue;
        if(other._target.d > perception) continue;
        const d = Math.hypot(other._target.a.x-a.x, other._target.a.y-a.y);
        if(d<bestD){ bestD=d; bestCh=other; }
      }
      a._defendTarget = bestCh;
      // Le chasseur ne recule que devant un gardien arrivé tout près : s'il tournait bride dès que
      // le gardien s'intéresse à lui, il n'atteindrait jamais personne et la scène perdrait sa tension.
      if(bestCh && Math.hypot(bestCh.x-a.x, bestCh.y-a.y) < perception*0.18){
        bestCh._fleeing = true;
        bestCh._fleeUntil = t + 2.5; // un recul franc, sinon il hésite sur place à la limite du rayon
      }
    }

    // --- pré-passe : portes (Heider-Simmel) ---
    // Une porte fermée bloque comme un mur (voir blockingObstacles ci-dessous) ; elle s'ouvre
    // d'elle-même quand un fugitif s'en approche ET qu'aucun chasseur n'est déjà là pour s'y
    // engouffrer aussi — sans ce garde-fou, la porte s'ouvrirait dès qu'un chasseur approche pour
    // traquer, ce qui reviendrait à annuler tout son rôle protecteur. Se referme après un délai
    // fixe une fois ouverte, que le fugitif (et parfois le chasseur, à la faveur du délai) ait eu
    // le temps de passer ou non : c'est ce délai qui crée le suspense (la porte se referme-t-elle
    // à temps ?), plutôt qu'une fermeture instantanée dès que le fugitif l'a franchie.
    const DOOR_OPEN_TRIGGER_DIST = 50;
    const DOOR_OPEN_BLOCK_DIST = 90;
    const DOOR_OPEN_DURATION = 2.5;
    if(scenario==='heider' && doors.length>0){
      for(const door of doors){
        const p0 = door.points[0], p1 = door.points[door.points.length-1];
        const midX = (p0.x+p1.x)/2, midY = (p0.y+p1.y)/2;
        if(!door.open){
          let nearestFugDist = Infinity, nearestChaDist = Infinity;
          for(const a of agents){
            if(a.type==='fugitif') nearestFugDist = Math.min(nearestFugDist, Math.hypot(a.x-midX, a.y-midY));
            else if(a.type==='chasseur') nearestChaDist = Math.min(nearestChaDist, Math.hypot(a.x-midX, a.y-midY));
          }
          if(nearestFugDist < DOOR_OPEN_TRIGGER_DIST && nearestChaDist > DOOR_OPEN_BLOCK_DIST){
            door.open = true;
            door._openUntil = t + DOOR_OPEN_DURATION;
          }
        } else if(t >= (door._openUntil ?? 0)){
          door.open = false;
        }
      }
    }
    // Liste de blocage physique effective pour cette frame : les murs plus les portes actuellement
    // fermées. Une porte ouverte ne bloque plus rien, exactement comme si elle n'existait pas.
    const closedDoors = doors.filter(d=>!d.open);
    const blockingObstacles: Obstacle[] = closedDoors.length ? [...obstacles, ...closedDoors] : obstacles;

    const toStarve: Agent[] = [];
    const toEvacuate: Agent[] = [];
    for(const agent of agents){
      let desiredX = Math.cos(agent.angle), desiredY = Math.sin(agent.angle);
      let hasDesire = false;
      // L'intensité de panique retombe progressivement (~1.5s) plutôt que de s'arrêter net dès la
      // sortie du rayon de danger — sans quoi la vitesse revient instantanément à la normale et
      // aucune pression ne se propage dans la foule qui suit (Helbing, Farkas & Vicsek 2000 :
      // l'agitation d'un groupe qui vient de fuir persiste un moment, c'est ce qui crée un
      // embouteillage plus loin, pas seulement la zone de panique elle-même).
      agent._panicIntensity = Math.max(0, (agent._panicIntensity ?? 0) - dt/1.5);
      agent.isPanicking = agent._panicIntensity > 0.05;

      // Primitive "mortParFamine" (established, Lotka 1925 ; Volterra 1926) : un prédateur
      // qui ne mange pas meurt. Activable/paramétrable via le toggle "Dynamique de population".
      if(popDynamicsMode && agent.type==='predateur'){
        agent._hunger = (agent._hunger||0) + dt;
        if(agent._hunger > starvationTime) toStarve.push(agent);
      }

      // Vérification de la présence d'un prédateur dans le champ de perception pour la proie
      // (fugitif face au chasseur, poisson face au prédateur — même mécanisme, autre habillage).
      const isPreyType = agent.type==='fugitif' || agent.type==='poisson';
      const predatorTypeFor = agent.type==='poisson' ? 'predateur' : 'chasseur';
      let nearestHunter = null;
      if(isPreyType){
        nearestHunter = nearest(agent, predatorTypeFor);
      }

      // --- 1. PRIORITÉ ABSOLUE : EFFET LOOMING / FUITE DU PRÉDATEUR ---
      // Primitives : "looming" (established) déclenche "fuir" (established).
      if(loomingMode && isPreyType && nearestHunter && nearestHunter.d < loomingDistance(agent, nearestHunter.a)){
        agent._panicIntensity = 1;
        agent.isPanicking = true;
        const dx = wrapDx(agent.x - nearestHunter.a.x);
        const dy = wrapDy(agent.y - nearestHunter.a.y);
        const d = Math.hypot(dx,dy) || 1;
        agent._rule = 'looming';
        desiredX += (dx/d) * 12.0;
        desiredY += (dy/d) * 12.0;
        hasDesire = true;
      }

      // --- 2. COMPORTEMENTS SECONDAIRES (Uniquement si non paniqué ou pas de menace immédiate) ---
      // Recherche de refuge : extrapolation (adapted), pas une primitive isolée de la littérature.
      if(!agent.isPanicking){
        // Le refuge n'est cherché QUE si aucun chasseur n'est proche ou détecté à portée de perception
        const dangerPresent = nearestHunter && nearestHunter.d < perception;
        
        if(agent.type==='fugitif' && refuge && !dangerPresent){
          // Une porte fermée ne le détourne pas : elle s'ouvrira à son approche.
          const h = headingTo(agent, refuge, obstacles, t, worldW, worldH);
          desiredX += h.x*1.4; desiredY += h.y*1.4; hasDesire=true; agent._rule = 'rechercheRefuge';
        }

      }

      // --- GESTION DU BORD D'ÉCRAN : 3 modes explicites, voir toggle "Bords de l'écran" ---
      if(boundaryMode==='bounce'){
        // Primitive "rebondBord" (artifact). Patch de coin nécessaire car le rebond seul
        // provoque un empilement dans les angles (aucune anticipation, réflexion instantanée).
        const corners = [[0,0],[worldW,0],[0,worldH],[worldW,worldH]];
        const cornerInfluence = 150*avoidanceSensitivity;
        for(const [cx,cy] of corners){
          const dx=agent.x-cx, dy=agent.y-cy;
          const d=Math.hypot(dx,dy);
          if(d<cornerInfluence){
            const w=(1-d/cornerInfluence)*1.6*avoidanceSensitivity;
            desiredX += (dx/(d||1))*w; desiredY += (dy/(d||1))*w; hasDesire=true;
          }
        }
      } else if(boundaryMode==='perceive'){
        // Primitive "perceptionBord" (adapted) : le bord est senti et évité en amont, comme une
        // paroi (analogue simplifié de la thigmotaxie), pas de réflexion brutale au contact.
        const edgeInfluence = 130*avoidanceSensitivity;
        const edx0 = agent.x, edx1 = worldW-agent.x, edy0 = agent.y, edy1 = worldH-agent.y;
        if(edx0<edgeInfluence){ const w=(1-edx0/edgeInfluence)*1.8*avoidanceSensitivity; desiredX += w; hasDesire=true; }
        if(edx1<edgeInfluence){ const w=(1-edx1/edgeInfluence)*1.8*avoidanceSensitivity; desiredX -= w; hasDesire=true; }
        if(edy0<edgeInfluence){ const w=(1-edy0/edgeInfluence)*1.8*avoidanceSensitivity; desiredY += w; hasDesire=true; }
        if(edy1<edgeInfluence){ const w=(1-edy1/edgeInfluence)*1.8*avoidanceSensitivity; desiredY -= w; hasDesire=true; }
      }
      // en mode "wrap" (topologieTorique) : aucune anticipation nécessaire, il n'y a pas de bord.

      // ================= BANC DE POISSONS =================
      if(agent.type==='poisson'){
        // Primitive "cohesionBanc" (established, Reynolds 1987 ; Couzin et al. 2002) : trois
        // règles locales indépendamment pondérées, sans lien avec l'attribution d'intention
        // de Heider-Simmel — un paradigme d'auto-organisation à part entière.
        if(!agent.isPanicking){
          const boidRadius = perception*0.55;
          let ax=0, ay=0, cx=0, cy=0, sx=0, sy=0, n=0;
          forEachNearbyAgents(agent.x, agent.y, boidRadius, other=>{
            if(other===agent || other.type!=='poisson') return;
            const dx=wrapDx(other.x-agent.x), dy=wrapDy(other.y-agent.y);
            const d=Math.hypot(dx,dy);
            if(d>boidRadius || d<0.001) return;
            n++;
            ax += Math.cos(other.angle); ay += Math.sin(other.angle);
            cx += agent.x+dx; cy += agent.y+dy;
            if(d<28){ sx -= dx/d; sy -= dy/d; }
          });
          if(n>0){
            agent._rule = 'cohesionBanc';
            desiredX += (ax/n)*alignmentWeight; desiredY += (ay/n)*alignmentWeight;
            const mx=cx/n, my=cy/n;
            const cdx=mx-agent.x, cdy=my-agent.y;
            const cd=Math.hypot(cdx,cdy)||1;
            desiredX += (cdx/cd)*cohesionWeight; desiredY += (cdy/cd)*cohesionWeight;
            desiredX += sx*separationWeight; desiredY += sy*separationWeight;
            hasDesire = true;
          } else {
            // Primitive "errance" (adapted) : aucun voisin détecté, dérive aléatoire.
            wander(agent, 0.8);
          }
        }
      }

      if(agent.type==='predateur'){
        const py = nearest(agent,'poisson');
        agent._hunting = !!(py && py.d < perception);
        agent._preyDist = py ? py.d : Infinity;
        // Primitive "motivationSatiete" (established, Beukema 1968 — épinoche) : un prédateur
        // rassasié chasse beaucoup moins activement. Sans dynamique de population (donc sans
        // notion de faim), motivation maximale par défaut — comportement inchangé pour qui
        // n'active pas cette option.
        agent._huntMotivation = popDynamicsMode ? Math.min(1, (agent._hunger||0) / Math.max(1, starvationTime*0.4)) : 1;
        if(!agent._hunting){
          // Primitive "errance" (adapted) : même correctif que le chasseur — recherche active.
          wander(agent, 0.8);
        }
      }

      if(agent.type==='gardien'){
        // Primitive "interposition" (adapted) : se place entre le chasseur en chasse et sa cible
        // (cible du chasseur choisie en pré-passe plus haut, sans limite de distance).
        const bc = agent._defendTarget;
        if(bc && bc._target){
          const fu = bc._target.a;
          const mx=(bc.x+fu.x)/2, my=(bc.y+fu.y)/2;
          const h = heading(agent, mx, my);
          desiredX += h.x*1.2; desiredY += h.y*1.2; hasDesire=true; agent._rule = 'interposition';
        } else {
          // Primitive "errance" (adapted) : au repos (aucun fugitif attaqué à défendre), dérive
          // aléatoire comme les autres rôles inactifs — sans jamais trop s'éloigner du fugitif le
          // plus proche, le gardien "montant la garde" plutôt que de dériver indéfiniment.
          wander(agent, 0.8);
          const fu = nearest(agent,'fugitif');
          const leashRadius = perception*0.8;
          if(fu && fu.d > leashRadius){
            const dx=fu.a.x-agent.x, dy=fu.a.y-agent.y;
            const d=Math.hypot(dx,dy)||1;
            desiredX += (dx/d)*1.0; desiredY += (dy/d)*1.0; hasDesire=true;
          }
        }
      }

      if(agent.type==='neutre'){
        // Primitive "errance" (adapted) : marche aléatoire simplifiée, sans but.
        wander(agent, 0.8);
      }

      if(agent.type==='chasseur'){
        if(agent._hunting && agent._target && !agent._fleeing && t >= (agent._pauseUntil ?? 0)){
          // Primitive "poursuivre" (established) sans limite de distance : contrairement au
          // mécanisme générique de relation (capé à perception), le chasseur ne perd jamais la
          // piste d'un fugitif repéré — cohérent avec la figure de l'agresseur acharné perçue
          // dans l'expérience originale (Heider & Simmel 1944), plutôt qu'une portée de
          // détection arbitraire.
          const fu = agent._target.a;
          const h = heading(agent, fu.x, fu.y);
          desiredX += h.x*1.2; desiredY += h.y*1.2; hasDesire=true; agent._rule = 'poursuivre';
        } else {
          // Primitive "errance" (adapted) : sans poursuite active (aucun fugitif en scène, ou un
          // gardien défend contre lui — priorité à la survie), recherche/dérive plutôt que ligne
          // droite indéfinie.
          wander(agent, 0.8);
        }
      }

      // ================= COLONIE DE FOURMIS =================
      if(agent.type==='ouvriere' || agent.type==='eclaireuse'){
        // Un intrus en vue prend le pas sur le butinage ; sinon, voir behaviors/forager.ts.
        const threat = sees(agent, nearestAgentBy(agent, o=>o.type==='intrus', perception*0.6));
        if(threat){
          const dx=agent.x-threat.x, dy=agent.y-threat.y;
          const d=Math.hypot(dx,dy)||1;
          desiredX += (dx/d)*2.2; desiredY += (dy/d)*2.2; hasDesire=true;
          agent._followingTrail = false; agent._rule = 'fuir';
        } else {
          const want = forage(agent, dt, {
            queen: queenRef, nestRadius: TYPES.reine.radius, food, obstacles, sense: pheromoneRange, t,
          });
          if(want){ desiredX = want.x*2; desiredY = want.y*2; hasDesire = true; }
          else { desiredX = Math.cos(agent.angle); desiredY = Math.sin(agent.angle); }
        }
      }

      if(agent.type==='soldat'){
        // Primitive "poursuivre" (adapted, Heider & Simmel 1944 + Reynolds 1987) réutilisée telle
        // quelle : le soldat n'a de rôle réel que s'il y a une menace à intercepter.
        const intrusTarget = sees(agent, nearestAgentBy(agent, o=>o.type==='intrus', perception*1.5));
        if(intrusTarget){
          const h = heading(agent, intrusTarget.x, intrusTarget.y);
          desiredX += h.x*1.6; desiredY += h.y*1.6; hasDesire=true; agent._rule = 'defenseColonie';
        } else {
          // Garde rapprochée du nid en l'absence de menace : extrapolation directe du rôle
          // de garde déjà utilisé pour le gardien, aucune primitive scientifique dédiée.
          const queen = queenRef;
          if(queen){
            const dx=queen.x-agent.x, dy=queen.y-agent.y;
            const d=Math.hypot(dx,dy);
            if(d>140){ const h = heading(agent, queen.x, queen.y); desiredX += h.x; desiredY += h.y; hasDesire=true; agent._rule = 'defenseColonie'; }
            else { wander(agent, 0.8); }
          }
        }
      }

      if(agent.type==='intrus'){
        // L'intrus traque les fourmis non-combattantes isolées ; sans cible, il erre (primitive
        // "errance", adapted). C'est ce qui donne au soldat quelque chose à intercepter.
        const target = sees(agent, nearestAgentBy(agent, o=>o.type==='ouvriere' || o.type==='eclaireuse' || o.type==='nourrice' || o.type==='fossoyeuse', perception));
        if(target){
          const dx=target.x-agent.x, dy=target.y-agent.y;
          const d=Math.hypot(dx,dy)||1;
          desiredX += (dx/d)*1.3; desiredY += (dy/d)*1.3; hasDesire=true; agent._rule = 'poursuivre';
        } else {
          wander(agent, 0.8);
        }
      }

      if(agent.type==='nourrice'){
        // Reste au nid pour s'occuper du couvain ; ne butine jamais.
        const nearestIntrus = sees(agent, nearestAgentBy(agent, o=>o.type==='intrus', perception*0.6));
        if(nearestIntrus){
          const dx=agent.x-nearestIntrus.x, dy=agent.y-nearestIntrus.y;
          const d=Math.hypot(dx,dy)||1;
          desiredX += (dx/d)*2.2; desiredY += (dy/d)*2.2; hasDesire=true; agent._rule = 'fuir';
        } else {
          const queen = queenRef;
          if(queen){
            const dx=queen.x-agent.x, dy=queen.y-agent.y;
            const d=Math.hypot(dx,dy);
            if(d>60){ const h = heading(agent, queen.x, queen.y); desiredX += h.x; desiredY += h.y; hasDesire=true; agent._rule = 'soinCouvain'; }
            else { wander(agent, 0.8); agent._rule = 'soinCouvain'; }
          }
        }
      }

      if(agent.type==='fossoyeuse'){
        // Primitive "necrophorese" (established, Wilson, Durlach & Roth 1958).
        if(agent._carryingCorpse){
          const midden = getMidden();
          const dx=midden.x-agent.x, dy=midden.y-agent.y;
          const d=Math.hypot(dx,dy)||1;
          const h = heading(agent, midden.x, midden.y);
          desiredX += h.x*1.6; desiredY += h.y*1.6; hasDesire=true; agent._rule = 'necrophorese';
          if(d < 20) agent._carryingCorpse = false; // dépose le corps sur la décharge
        } else {
          let nearestCorpse=null, bdC=Infinity;
          for(const c of corpses){
            const d = Math.hypot(c.x-agent.x, c.y-agent.y);
            if(d<perception && d<bdC){ bdC=d; nearestCorpse=c; }
          }
          if(nearestCorpse){
            const dx=nearestCorpse.x-agent.x, dy=nearestCorpse.y-agent.y;
            const d=Math.hypot(dx,dy)||1;
            const h = heading(agent, nearestCorpse.x, nearestCorpse.y);
            desiredX += h.x*1.6; desiredY += h.y*1.6; hasDesire=true; agent._rule = 'necrophorese';
            if(d < 12){
              corpses = corpses.filter(c=>c!==nearestCorpse);
              agent._carryingCorpse = true;
              agent.angle += Math.PI;
              hasDesire = true;
            }
          } else {
            wander(agent, 0.8);
          }
        }
      }

      if(agent.type==='reine'){
        // Primitive "roleStatique" (established, Bonabeau et al. 1996) : la reine ne se déplace pas.
        desiredX = 0; desiredY = 0; hasDesire = false; agent._rule = 'roleStatique';
        // Primitive "soinCouvain" (established, Wilson 1971 ; Robinson 1992) : les nourrices à
        // proximité accélèrent la production de nouvelles ouvrières, jusqu'à ×2.5 avec 3 nourrices.
        const nursesNearby = agents.filter(a=>a.type==='nourrice' && Math.hypot(a.x-agent.x,a.y-agent.y)<80).length;
        const spawnSpeedFactor = 1 + Math.min(nursesNearby,3)*0.5;
        agent._spawnCooldown -= dt*spawnSpeedFactor;
        if(agent._spawnCooldown <= 0){
          const workers = agents.filter(a=>a.type==='ouvriere').length;
          if(antNoCapacityLimit || workers < antCarryingCapacity){
            const ang = rand()*Math.PI*2;
            addAgent('ouvriere', agent.x+Math.cos(ang)*20, agent.y+Math.sin(ang)*20);
          }
          agent._spawnCooldown = 4 + rand()*3;
        }
      }

      // réaction à distance classique — primitives "poursuivre" / "fuir" selon le signe de la relation
      if(!agent.isPanicking){
        forEachNearbyAgents(agent.x, agent.y, perception, other=>{
          if(other===agent) return;
          const dx = wrapDx(other.x-agent.x), dy = wrapDy(other.y-agent.y);
          const d = Math.hypot(dx,dy);
          if(d>perception || d<1) return;
          let rel = relation(agent.type, other.type);
          if(agent.type==='chasseur' && !agent._fleeing) rel = 0;
          if(agent.type==='predateur' && other.type==='poisson') rel *= (agent._huntMotivation ?? 1);
          if(rel===0) return;
          const w = rel * (1 - d/perception) * (forceMag/12);
          desiredX += (dx/d)*w;
          desiredY += (dy/d)*w;
          hasDesire = true;
          if(rel > 0) agent._rule = 'poursuivre';
          else if(rel <= -1) agent._rule = 'fuir';
        });
      }

      // Primitive "evitementObstacle" (adapted)
      for(const o of blockingObstacles){
        const cp = closestPointOnWall(agent.x, agent.y, o.points);
        const dx = agent.x-cp.x, dy = agent.y-cp.y;
        const d = Math.hypot(dx,dy);
        const influence = o.thickness + 90*avoidanceSensitivity;
        if(d<influence){
          const w = (1 - d/influence) * 2.2 * avoidanceSensitivity;
          desiredX += (dx/(d||1))*w;
          desiredY += (dy/(d||1))*w;
          hasDesire = true;
        }
      }

      // Primitive "antiBlocage" (artifact) : pas de côté en cours, voir la détection plus bas.
      if(agent._escapeUntil && t < agent._escapeUntil){
        desiredX = Math.cos(agent._escapeAngle!); desiredY = Math.sin(agent._escapeAngle!);
        hasDesire = true; agent._rule = 'antiBlocage';
      }

      // --- MOTEUR ET DIRECTION ---
      // Capture pour l'inspecteur (clic sur agent) : vecteur désiré final, tel qu'il existe
      // au moment où il est consommé pour tourner l'agent, avant tout autre traitement.
      agent._lastDesiredX = desiredX;
      agent._lastDesiredY = desiredY;
      agent._lastHasDesire = hasDesire;

      if(hasDesire && (desiredX!==0 || desiredY!==0)){
        const targetAngle = Math.atan2(desiredY, desiredX);
        let diff = targetAngle - agent.angle;
        while(diff>Math.PI) diff-=Math.PI*2;
        while(diff<-Math.PI) diff+=Math.PI*2;
        
        let turnRate = 3.2*dt;
        if(agent.type==='fugitif'){
          const ch = nearest(agent,'chasseur');
          if(ch && ch.d < 60) turnRate = 7.5*dt;

          if(agent.isPanicking) turnRate = 18.0 * dt;
          // Titubement après une bousculade au contact (voir plus bas) : le cap reste bloqué près
          // de la direction de la poussée, même en pleine panique — sans cette priorité, le taux de
          // rotation de panique (18 rad/s) effacerait le titubement en une fraction de frame,
          // rendant le contact invisible dans la trajectoire malgré le déplacement brusque.
          if(agent._stumbleUntil && t < agent._stumbleUntil) turnRate = 0.6*dt;
        }
        const turnDelta = Math.max(-turnRate, Math.min(turnRate, diff));
        agent.angle += turnDelta;
      }

      let currentSpeed = speed * (agent.type==='chasseur'?1.08 : agent.type==='fugitif'?1.15-0.3*(agent._fatigue??0) : agent.type==='predateur'?1.08 : agent.type==='poisson'?1.15 : agent.type==='ouvriere'?0.85 : agent.type==='eclaireuse'?1.05 : agent.type==='soldat'?0.95 : agent.type==='reine'?0 : 1.0);
      if(agent._panicIntensity){
        // Proportionnel à l'intensité (qui retombe progressivement, voir plus haut) plutôt qu'un
        // ×1.8 fixe : un agent qui vient de fuir garde un peu d'élan un moment après être sorti
        // du danger, au lieu de retomber instantanément à vitesse normale.
        // Un fugitif s'essouffle : un sprint sans fin le rendrait impossible à rattraper, et la
        // bousculade n'arriverait jamais. Il récupère en quelques secondes de calme.
        currentSpeed *= 1 + 0.8*agent._panicIntensity*(1 - 0.9*(agent._fatigue ?? 0));
      }
      if(agent.type==='fugitif') agent._fatigue = Math.max(0, Math.min(1, (agent._fatigue ?? 0) + (agent.isPanicking ? dt/4 : -dt/5)));
      if(agent.type==='predateur' && agent._preyDist! < 45){
        // Primitive "sursautAttaque" (established, Domenici & Blake 1997 — "fast-start"/C-start
        // des poissons prédateurs) : accélération brève réservée à l'attaque finale à courte
        // distance, pas une vitesse de croisière soutenue — pondérée par la motivation de chasse.
        currentSpeed *= 1 + 0.7*(agent._huntMotivation ?? 1);
      }
      if(agent.type==='chasseur' && agent._hunting && !agent._fleeing && agent._target && agent._target.d < 45){
        // Même primitive "sursautAttaque" que le prédateur (pas de motivation de chasse ici, donc
        // un facteur fixe) : l'accélération finale juste avant le contact donne le "sentiment de
        // force" qui enclenche la bousculade ci-dessous, plutôt qu'une approche à vitesse constante
        // qui rendrait le contact anodin.
        currentSpeed *= 1.7;
      }
      if(agent._pauseUntil && t < agent._pauseUntil) currentSpeed *= 0.25;
      agent._lastSpeed = currentSpeed;

      agent.x += Math.cos(agent.angle)*currentSpeed*dt;
      agent.y += Math.sin(agent.angle)*currentSpeed*dt;

      if(agent.id===selectedAgentId){
        selectedTrail.push({x:agent.x, y:agent.y});
        if(selectedTrail.length>500) selectedTrail.shift();
      }

      // Primitive "antiBlocage" (artifact) : l'itinéraire évite déjà les murs (navigate.ts), reste le
      // cas de deux agents nez à nez ou d'un recoin. Qui veut avancer et n'a presque pas bougé
      // depuis deux secondes fait un court pas de côté.
      agent._stuckTimer += dt;
      if(agent._stuckTimer > 2){
        const moved = Math.hypot(agent.x-agent._lastCheckX, agent.y-agent._lastCheckY);
        if(hasDesire && currentSpeed > 0 && moved < currentSpeed*0.25){
          agent._escapeUntil = t + 0.7;
          agent._escapeAngle = Math.atan2(desiredY, desiredX) + (rand()<0.5 ? -1 : 1)*(1.4 + rand());
        }
        agent._lastCheckX = agent.x; agent._lastCheckY = agent.y;
        agent._stuckTimer = 0;
      }

      // bords
      const pad=16;
      const menuMargin = MENU_BAR_H*zoneScale;
      if(boundaryMode==='wrap'){
        // Primitive "topologieTorique" (established) : sort d'un côté, réapparaît de l'autre.
        if(agent.x<0) agent.x += worldW;
        if(agent.x>worldW) agent.x -= worldW;
        if(agent.y<0) agent.y += worldH-menuMargin;
        if(agent.y>worldH-menuMargin) agent.y -= (worldH-menuMargin);
      } else if(boundaryMode==='perceive'){
        // Filet de sécurité de position uniquement : la direction n'est jamais inversée ici,
        // la perception anticipée (ci-dessus) est censée avoir déjà évité le contact.
        if(agent.x<pad) agent.x=pad;
        if(agent.x>worldW-pad) agent.x=worldW-pad;
        if(agent.y<pad) agent.y=pad;
        if(agent.y>worldH-pad-menuMargin) agent.y=worldH-pad-menuMargin;
      } else {
        // Primitive "rebondBord" (artifact) : réflexion physique instantanée au contact.
        if(agent.x<pad){agent.x=pad; agent.angle = Math.PI-agent.angle;}
        if(agent.x>worldW-pad){agent.x=worldW-pad; agent.angle = Math.PI-agent.angle;}
        if(agent.y<pad){agent.y=pad; agent.angle = -agent.angle;}
        if(agent.y>worldH-pad-menuMargin){agent.y=worldH-pad-menuMargin; agent.angle = -agent.angle;}
      }

      disturbGridAt(agent.x, agent.y, agent.isPanicking ? 28 : 22);
    }

    if(toStarve.length>0){
      agents = agents.filter(a=>!toStarve.includes(a));
    }
    if(toEvacuate.length>0){
      agents = agents.filter(a=>!toEvacuate.includes(a));
      totalEvacuated += toEvacuate.length;
    }

    // Primitive "naissanceProie" (Verhulst 1838) : natalité logistique r·N·(1 − N/K). Presque nulle
    // pour un banc décimé, maximale à mi-capacité, nulle à saturation. birthRate est ce maximum, en
    // naissances par seconde. Sans limite, il ne reste que la croissance exponentielle r·N.
    if(popDynamicsMode && scenario==='poisson'){
      const prey = agents.filter(a=>a.type==='poisson');
      const x = prey.length/Math.max(1, carryingCapacity);
      birthAccumulator += dt * birthRate * (noCapacityLimit ? 2*x : Math.max(0, 4*x*(1-x)));
      while(birthAccumulator >= 1 && prey.length > 0){
        birthAccumulator -= 1;
        const parent = prey[Math.floor(rand()*prey.length)];
        addAgent('poisson', parent.x + (rand()-0.5)*30, parent.y + (rand()-0.5)*30);
        totalBirths++;
      }
    }

    // --- Empêche la superposition ---
    // Primitive "separationCorps" (adapted) : contrainte d'exclusion de volume, pas un comportement social en soi.
    const toEat = new Set();
    const iterations = 3;
    // Grille reconstruite une seule fois pour les 3 itérations de relaxation : chaque correction
    // ne déplace un agent que de quelques pixels, bien moins que la taille de cellule — rester sur
    // la même grille pour les 3 passes reste donc correct et évite de la reconstruire à chaque fois.
    rebuildAgentGrid();
    const COLLISION_SEARCH_RADIUS = 30; // > (rayon max d'un agent × 2 + marge de fusion de 2)
    for(let iter=0; iter<iterations; iter++){
      for(let i=0;i<agents.length;i++){
        const a = agents[i];
        forEachNearbyAgents(a.x, a.y, COLLISION_SEARCH_RADIUS, other=>{
          if(other._gidx! <= a._gidx!) return; // ordre stable de la grille : chaque paire traitée une fois
          const b = other;
          const dx=wrapDx(b.x-a.x), dy=wrapDy(b.y-a.y);
          let d=Math.hypot(dx,dy);
          const minD = TYPES[a.type].radius + TYPES[b.type].radius + 2;
          if(d<minD){
            // Primitive "predationContact" (adapted) : un chasseur au contact d'un fugitif l'élimine.
            // Primitives "confusionPredateur" (established, Landeau & Terborgh 1986) et
            // "predationBordure" (established, Hamilton 1971 — théorie du "troupeau égoïste") :
            // la capture n'est plus automatique, sa probabilité chute avec la densité locale de
            // poissons autour de la cible. La prédation de bordure en découle naturellement, sans
            // code séparé : un poisson en périphérie a moins de voisins, donc moins de confusion,
            // donc plus de risque — exactement le mécanisme décrit dans la littérature.
            if(predationMode && scenario==='poisson'){
              let predator=null, prey=null;
              if(a.type==='predateur' && b.type==='poisson'){ predator=a; prey=b; }
              else if(b.type==='predateur' && a.type==='poisson'){ predator=b; prey=a; }
              if(predator && prey){
                let neighborCount = 0;
                forEachNearbyAgents(prey.x, prey.y, 45, other2=>{
                  if(other2===prey || other2.type!=='poisson') return;
                  if(Math.hypot(wrapDx(other2.x-prey!.x), wrapDy(other2.y-prey!.y)) < 45) neighborCount++;
                });
                const captureProb = 1 / (1 + neighborCount*confusionStrength);
                if(rand() < captureProb){
                  toEat.add(prey);
                  predator._hunger = 0;
                  if(neighborCount < 3) edgeCaptures++; else interiorCaptures++;
                }
              }
            }
            // Même primitive réutilisée côté colonie : le soldat neutralise l'intrus au contact ;
            // à défaut d'interception, l'intrus élimine la fourmi non-combattante qu'il rattrape,
            // qui laisse un cadavre au sol (voir primitive "necrophorese").
            if(scenario==='ants'){
              const isVulnerable = (t: string) => ['ouvriere','eclaireuse','nourrice','fossoyeuse'].includes(t);
              if(a.type==='soldat' && b.type==='intrus') toEat.add(b);
              else if(b.type==='soldat' && a.type==='intrus') toEat.add(a);
              else if(a.type==='intrus' && isVulnerable(b.type)){ toEat.add(b); corpses.push({x:b.x,y:b.y,age:0}); }
              else if(b.type==='intrus' && isVulnerable(a.type)){ toEat.add(a); corpses.push({x:a.x,y:a.y,age:0}); }
            }
            // Primitive "bousculadeContact" (adapted, contact physique du film original de Heider
            // & Simmel 1944) : le contact ne se contente pas d'empêcher la superposition (comme la
            // correction générique plus bas), il projette le fugitif au loin — le "sentiment de
            // force" du chasseur, précédé du sursaut d'attaque ci-dessus. Titubement bref (cap
            // bloqué, voir la limite de turnRate plus haut) : sans lui, la panique réoriente le
            // fugitif vers la fuite en une fraction de frame et la poussée ne se remarque jamais
            // dans la trajectoire. Garde sur le titubement précédent pour ne pas mitrailler une
            // poussée par frame tant que le chasseur reste au contact.
            if(scenario==='heider'){
              let chasseurAgent: Agent | null = null, fugitifAgent: Agent | null = null;
              if(a.type==='chasseur' && b.type==='fugitif'){ chasseurAgent=a; fugitifAgent=b; }
              else if(b.type==='chasseur' && a.type==='fugitif'){ chasseurAgent=b; fugitifAgent=a; }
              if(chasseurAgent && fugitifAgent && (!fugitifAgent._stumbleUntil || t>=fugitifAgent._stumbleUntil)){
                const SHOVE_DIST = 30;
                const pdx = fugitifAgent.x-chasseurAgent.x, pdy = fugitifAgent.y-chasseurAgent.y;
                const pd = Math.hypot(pdx,pdy)||1;
                fugitifAgent.x += (pdx/pd)*SHOVE_DIST;
                fugitifAgent.y += (pdy/pd)*SHOVE_DIST;
                fugitifAgent.angle = Math.atan2(pdy/pd, pdx/pd);
                fugitifAgent._stumbleUntil = t + 0.4;
                // Le chasseur marque un temps après son coup : le fugitif a une vraie chance de repartir.
                chasseurAgent._pauseUntil = t + 2.5;
              }
            }
            if(d<0.0001){ d=0.0001; }
            const nx=dx/d, ny=dy/d;
            // léger angle de glissement aléatoire : évite que deux agents restent bloqués nez-à-nez
            const jitter=(rand()-0.5)*0.6;
            const cs=Math.cos(jitter), sn=Math.sin(jitter);
            const jnx=nx*cs-ny*sn, jny=nx*sn+ny*cs;
            // La reine a une masse effectivement infinie : jamais déplacée, même percutée.
            const aFixed = a.type==='reine', bFixed = b.type==='reine';
            if(aFixed && !bFixed){
              b.x += jnx*(minD-d); b.y += jny*(minD-d);
            } else if(bFixed && !aFixed){
              a.x -= jnx*(minD-d); a.y -= jny*(minD-d);
            } else if(!aFixed && !bFixed){
              const overlap=(minD-d)/2;
              a.x -= jnx*overlap; a.y -= jny*overlap;
              b.x += jnx*overlap; b.y += jny*overlap;
            }
          }
        });
      }
      for(const a of agents){
        for(const o of blockingObstacles){
          const cp = closestPointOnWall(a.x, a.y, o.points);
          const dx=a.x-cp.x, dy=a.y-cp.y;
          let d=Math.hypot(dx,dy);
          const minD = o.thickness + TYPES[a.type].radius + 1;
          if(d<minD){
            if(d<0.0001){ d=0.0001; }
            const nx=dx/d, ny=dy/d;
            const push = minD-d;
            a.x += nx*push; a.y += ny*push;
          }
        }
      }
    }

    if(toEat.size>0){
      agents = agents.filter(a=>!toEat.has(a));
    }

  // ---- fin du corps historique ----

  // Réécriture des champs réassignés dans le corps ci-dessus (agents/corpses via
  // .filter(), compteurs et horloge) : un import ne peut pas être réassigné par le
  // module qui l'importe, donc l'écriture doit repasser explicitement par `state`.
  state.t = t;
  state.agents = agents;
  state.corpses = corpses;
  state.birthAccumulator = birthAccumulator;
  state.totalBirths = totalBirths;
  state.totalEvacuated = totalEvacuated;
  state.edgeCaptures = edgeCaptures;
  state.interiorCaptures = interiorCaptures;
}
