
// Corps du moteur historique (monofichier), déplacé verbatim ici en Phase 0.
// Sera découpé en modules typés core/render/ui dans la Phase 1 (voir le plan de migration).
import { rand } from './core/rng';
import { MENU_BAR_H, CELL, PCELL, DIST_CELL, AGENT_CELL, OBSTACLE_DRAW_SPACING, OBSTACLE_FUSION_DIST } from './core/constants';
import { closestPointOnSegment, closestPointOnWall, mergeTouchingObstacles } from './core/grid/geometry';
import { gcols, grows, grid, gage, initGrid, gidx, stepConway, disturbGridAt } from './core/grid/conway';
import { pcols, prows, pidx, pherReturn, pherSearch, initPheromoneGrid, depositPheromone, samplePheromone, evaporatePheromone } from './core/grid/pheromone';
import { maybeRecomputeNestField } from './core/grid/nestDistance';
import { maybeRecomputeExitField } from './core/grid/exitDistance';
import { buildAgentGrid, forEachNearby, nearestBy } from './core/grid/agentSpatialHash';
import { SCENARIO_TYPES, SCENARIO_SLIDER_DEFAULTS } from './core/scenarios';
import { PRIMITIVES, STATUS_ORDER, activePrimitives, statusMeta } from './core/primitives';
import { createAgent, ageCorpses as ageCorpsesCore, getMidden as getMiddenCore } from './core/agent';
import { updateAgents as updateAgentsCore } from './core/simulate';
import { render as renderCore } from './render/draw';
import { updateWorldSize as updateWorldSizeCore, resize as resizeCore } from './ui/resize';
import { pointerWorldPos as pointerWorldPosCore, findAgentNear as findAgentNearCore, eraseAt as eraseAtCore } from './ui/canvasInput';
import { buildInspectorContent as buildInspectorContentCore } from './ui/inspector';
import { buildPopCounterContent as buildPopCounterContentCore, sampleStatsHistory as sampleStatsHistoryCore, renderStatsChartHtml as renderStatsChartHtmlCore } from './ui/stats';
import { applyScenarioVisibility as applyScenarioVisibilityCore, guardRangeFromScroll, setupCollapsibles } from './ui/panel';
import { buildTypeButtonsHtml as buildTypeButtonsHtmlCore } from './ui/toolbar';
import { applyScenarioSliderDefaults as applyScenarioSliderDefaultsCore } from './ui/sliders';
import { createLoopState as createLoopStateCore, createLoop as createLoopCore } from './ui/loop';
import { createHome } from './ui/home';
import { narrate } from './ui/narration';
import { THEMES } from './render/themes';
import { resolveShortcut } from './ui/shortcuts';
import { computeQuickMenuPosition } from './ui/quickMenu';
import type { Agent, FoodSource, Exit, Alarm, Corpse, Door } from './core/agent';
import type { ScenarioId, AgentTypeDef, Obstacle, Point } from './core/types';

// Raccourci typé pour document.getElementById : tous les ids référencés ici sont
// connus (fixés dans index.html), donc l'assertion est sans risque runtime — évite
// de re-vérifier `!== null` à chaque site d'appel dans tout ce fichier de câblage DOM.
function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

(function(){
  const canvas = byId<HTMLCanvasElement>('cv');
  const ctx = canvas.getContext('2d')!;
  let W=0, H=0, DPR=1;
  let zoneScale = 1, worldW=0, worldH=0;

  // resize() / updateWorldSize() vivent maintenant dans ui/resize.ts (tranche 11
  // du plan de migration) : wrapper au même schéma que updateAgents/render (petit
  // état explicite, réécrit ici après l'appel).
  function updateWorldSize(){
    const size = { W, H, DPR, zoneScale, worldW, worldH };
    updateWorldSizeCore(size, recomputeNestFieldForCurrentState);
    worldW = size.worldW; worldH = size.worldH;
  }
  function resize(){
    const size = { W, H, DPR, zoneScale, worldW, worldH };
    resizeCore(size, canvas, ctx, recomputeNestFieldForCurrentState);
    W = size.W; H = size.H; DPR = size.DPR; worldW = size.worldW; worldH = size.worldH;
  }
  // La scène change de taille avec la fenêtre mais aussi avec la barre (une ou deux rangées selon
  // la largeur) : on observe donc le canvas lui-même.
  new ResizeObserver(()=>{ if(canvas.clientWidth!==W || canvas.clientHeight!==H) resize(); }).observe(canvas);

  // ---------- Grille de Conway ----------
  // initGrid / gidx / stepConway / disturbGridAt : voir core/grid/conway.ts

  // ---------- Obstacles en polyligne (tracé libre + épaisseur réglable) ----------
  // closestPointOnSegment / closestPointOnWall : voir core/grid/geometry.ts

  // ---------- Champ de distances au nid (colonie de fourmis) ----------
  // maybeRecomputeNestField :
  // voir core/grid/nestDistance.ts
  // ---------- Champ de distances à la sortie la plus proche (foule humaine) ----------
  // maybeRecomputeExitField :
  // voir core/grid/exitDistance.ts — même principe, un champ par sortie.
  function recomputeNestFieldForCurrentState(){
    maybeRecomputeNestField(scenario==='ants', agents.find(a=>a.type==='reine'), worldW, worldH, obstacles);
    maybeRecomputeExitField(scenario==='foule', exits, worldW, worldH, obstacles, loomingMode ? alarms : [], +byId<HTMLInputElement>('panicRadius').value * 0.7);
  }

  // ---------- Phéromones (colonie de fourmis) ----------
  // initPheromoneGrid / pidx / depositPheromone / samplePheromone / evaporatePheromone :
  // voir core/grid/pheromone.ts
  // ---------- Grille spatiale des agents (accélère les requêtes de voisinage) ----------
  // buildAgentGrid / forEachNearby / nearestBy : voir core/grid/agentSpatialHash.ts
  function rebuildAgentGrid(){ buildAgentGrid(agents, worldW, worldH); }

  // ---------- Agents ----------
  // SCENARIO_TYPES : voir core/scenarios/*.ts
  let scenario: ScenarioId = 'heider';
  let TYPES: Record<string, AgentTypeDef> = SCENARIO_TYPES[scenario];
  let agents: Agent[] = [];
  let refuge: (Point & { r: number }) | null = null;
  let obstacles: Obstacle[] = [];
  let doors: Door[] = [];      // Heider-Simmel : {points,thickness,open} — bloque comme un mur quand fermée
  let food: FoodSource[] = [];       // colonie de fourmis : {x,y,r,qty}
  let exits: Exit[] = [];      // foule humaine : {x,y,r} — sorties recherchées par les piétons
  let alarms: Alarm[] = [];     // foule humaine : {x,y,r} — déclenche la panique à proximité
  let antCarryingCapacity = 26;
  let antNoCapacityLimit = false;
  let corpses: Corpse[] = []; // {x,y,age} — cadavres en attente d'évacuation (nécrophorèse)
  function getMidden(){ return getMiddenCore(worldW, worldH); }
  function ageCorpses(dt: number){
    corpses = ageCorpsesCore(corpses, dt);
  }

  function addAgent(type: string, x: number, y: number){
    agents.push(createAgent(type, x, y, rand));
  }

  function reset(){
    agents = [];
    refuge = null;
    obstacles = [];
    doors = [];
    food = [];
    exits = [];
    alarms = [];
    corpses = [];
    edgeCaptures = 0;
    interiorCaptures = 0;
    totalBirths = 0;
    totalEvacuated = 0;
    deselectAgent();
    statsHistory = [];
    renderStatsChart();
  }

  // relation() / nearest() : voir core/simulate.ts (utilisées uniquement par
  // updateAgents, déplacée en bloc avec elles)
  // Catalogue de primitives comportementales (PRIMITIVES) et statusMeta : voir core/primitives.ts

  // Les règles actives, rangées par statut : la première question à laquelle ce panneau répond est
  // « est-ce vrai ? », la seconde « d'où cela vient-il ? ».
  function renderPrimitiveBadges(){
    const ids = activePrimitives({ scenario, boundaryMode, loomingMode, predationMode, popDynamicsMode, hasDoors: doors.length>0 });
    byId('primitiveBadges').innerHTML = STATUS_ORDER.map(status=>{
      const group = ids.filter(id=>PRIMITIVES[id].status===status);
      if(!group.length) return '';
      const meta = statusMeta(status);
      return `<section class="prim-group prim-${status}">
        <h3><span class="prim-dot"></span>${meta.group}<b>${group.length}</b></h3>
        <p>${meta.explain}</p>
        ${group.map(id=>{
          const p = PRIMITIVES[id];
          const source = p.ref ? (p.url ? `<a href="${p.url}" target="_blank" rel="noopener">${p.ref}</a>` : p.ref) : '';
          return `<details id="prim-${id}"><summary>${p.label}</summary>
            ${p.found ? `<p><b>${status==='established' ? 'Ce qui a été découvert.' : 'Dans la réalité.'}</b> ${p.found}</p>` : ''}
            <p><b>Dans Simularium.</b> ${p.code}</p>
            ${source ? `<p class="prim-ref">${source}</p>` : ''}</details>`;
        }).join('')}
      </section>`;
    }).join('');
  }

  let t=0;

  // updateAgents() vit maintenant dans core/simulate.ts (tranche 9 du plan de
  // migration) : on lui passe un instantané des variables locales concernées dans
  // un objet SimulationState, puis on réécrit ici celles qu'elle a réassignées
  // (un import ne peut pas être réassigné par le module qui l'importe).
  function updateAgents(dt: number, perception: number, forceMag: number, speed: number, panicRadius: number){
    const state = {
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
    };
    updateAgentsCore(state, dt, perception, forceMag, speed, panicRadius);
    t = state.t;
    agents = state.agents;
    corpses = state.corpses;
    birthAccumulator = state.birthAccumulator;
    totalBirths = state.totalBirths;
    totalEvacuated = state.totalEvacuated;
    edgeCaptures = state.edgeCaptures;
    interiorCaptures = state.interiorCaptures;
  }

  // ---------- Rendu ----------
  // drawShape() / render() vivent maintenant dans render/draw.ts (tranche 10 du
  // plan de migration) : lecture seule vis-à-vis de l'état, donc pas de réécriture
  // nécessaire en sortie, juste un objet de paramètres en entrée.
  function render(){
    if(homeOpen) return; // l'accueil recouvre tout, inutile de dessiner dessous
    renderCore(ctx, {
      W, H, DPR, zoneScale, worldW, worldH, t, scenario, TYPES, agents,
      obstacles, doors, food, exits, alarms, corpses, refuge,
      showPherSearch, showPherReturn, selectedTrail, selectedAgentId,
    });
  }

  // ---------- Boucle ----------
  // Fabrique de la boucle d'animation : voir ui/loop.ts. loopState est partagé avec
  // les boutons lecture/pause et cycle de vitesse plus bas (même objet, propriétés
  // réassignées directement).
  const loopState = createLoopStateCore();
  const loop = createLoopCore(loopState, {
    getSliderValue: (id: string) => +byId<HTMLInputElement>(id).value,
    updateAgents, stepConway, sampleStatsHistory, render, updateInspector, updatePopCounter,
  });

  // ---------- UI ----------
  let selectedType = 'chasseur';
  let placeCount = 1;
  // On arrive en spectateur : toucher la scène observe, et n'ajoute un agent qu'après avoir
  // choisi quoi poser dans la barre.
  type Mode = 'place' | 'inspect' | 'refuge' | 'food' | 'exit' | 'alarm' | 'obstacle' | 'erase' | 'porte';
  let mode = 'inspect' as Mode;
  let homeOpen = true;
  let loomingMode = true;
  let predationMode = false;
  let popDynamicsMode = false;
  let starvationTime = 20;   // secondes sans repas avant la mort du chasseur
  let birthRate = 0.15;      // naissances par seconde au plus fort de la croissance logistique
  let birthAccumulator = 0;
  let cohesionWeight = 0.5;
  let alignmentWeight = 0.7;
  let separationWeight = 1.1;
  let confusionStrength = 0.15;
  let pheromoneRange = 26;
  let pheromonePersistence = 1;

  // Valeurs par défaut pensées pour rapprocher chaque scénario du comportement de la population
  // étudiée, plutôt qu'un seul jeu de curseurs générique partagé sans rapport avec le sujet :
  // - Heider-Simmel : rayon élargi pour que chasseur/fugitif se détectent vite au démarrage,
  //   l'enjeu étant la lisibilité de la démonstration, pas une contrainte biologique.
  // - Fourmis : portée sensorielle courte (contact/antennes), sans pénaliser la détection
  //   d'intrus par les soldats au point de les rendre inefficaces.
  // - Poisson : rayon resserré + alignement dominant sur la cohésion, pour un banc polarisé et
  //   lisible par défaut (Couzin et al. 2002), plutôt qu'un nuage lâche.
  // - Foule : rayon de déclenchement du Looming élargi, une panique se percevant/se propageant
  //   au-delà de la seule proximité géographique immédiate (Helbing et al. 2000).
  // SCENARIO_SLIDER_DEFAULTS : voir core/scenarios/*.ts
  // voir ui/sliders.ts
  function applyScenarioSliderDefaults(){
    applyScenarioSliderDefaultsCore(scenario);
  }
  let crowdFriction = 1; // 1 = valeur publiée (Helbing, Farkas & Vicsek 2000)
  let exitRemovesAgents = true; // true = sortie (évacuation), false = point de rassemblement
  let totalEvacuated = 0;
  let edgeCaptures = 0;
  let interiorCaptures = 0;
  let totalBirths = 0;
  let carryingCapacity = 24; // capacité de charge K (Verhulst 1838), réglable via slider
  let noCapacityLimit = false;
  let showPherReturn = true;
  let showPherSearch = true;
  let boundaryMode: 'bounce' | 'perceive' | 'wrap' = 'bounce';
  let avoidanceSensitivity = 1.0; // 0.3 (permet de se faufiler) à 2.0 (évitement très large)
  let selectedAgentId: string | null = null;
  let selectedTrail: Point[] = [];

  byId<HTMLInputElement>('loomingMode').addEventListener('change', function(){ loomingMode = this.checked; recomputeNestFieldForCurrentState(); renderPrimitiveBadges(); updateConditionalRows(); });
  byId<HTMLInputElement>('predationMode').addEventListener('change', function(){ predationMode = this.checked; renderPrimitiveBadges(); updateConditionalRows(); });
  byId<HTMLInputElement>('popDynamicsMode').addEventListener('change', function(){
    popDynamicsMode = this.checked;
    renderPrimitiveBadges();
    updateConditionalRows();
  });
  byId<HTMLInputElement>('starvation').addEventListener('input', function(){
    starvationTime = +this.value;
    byId('vStarvation').textContent = this.value + 's';
  });
  byId<HTMLInputElement>('birthRateSlider').addEventListener('input', function(){
    birthRate = (+this.value)/100;
    byId('vBirthRate').textContent = this.value + '%';
  });
  byId<HTMLInputElement>('capacitySlider').addEventListener('input', function(){
    carryingCapacity = +this.value;
    byId('vCapacity').textContent = this.value;
  });
  byId<HTMLInputElement>('noCapacityLimit').addEventListener('change', function(){
    noCapacityLimit = this.checked;
    byId('rowCapacity').classList.toggle('hidden', noCapacityLimit || scenario==='ants' || !popDynamicsMode);
  });
  byId<HTMLInputElement>('cohesion').addEventListener('input', function(){
    cohesionWeight = (+this.value)/10;
    byId('vCohesion').textContent = cohesionWeight.toFixed(1);
  });
  byId<HTMLInputElement>('alignment').addEventListener('input', function(){
    alignmentWeight = (+this.value)/10;
    byId('vAlignment').textContent = alignmentWeight.toFixed(1);
  });
  byId<HTMLInputElement>('separation').addEventListener('input', function(){
    separationWeight = (+this.value)/10;
    byId('vSeparation').textContent = separationWeight.toFixed(1);
  });
  byId<HTMLInputElement>('confusion').addEventListener('input', function(){
    confusionStrength = (+this.value)/100;
    byId('vConfusion').textContent = this.value + '%';
  });
  byId<HTMLInputElement>('friction').addEventListener('input', function(){
    crowdFriction = (+this.value)/100;
    byId('vFriction').textContent = this.value + '%';
  });
  renderPrimitiveBadges();

  byId<HTMLInputElement>('showPherReturn').addEventListener('change', function(){ showPherReturn = this.checked; });
  byId<HTMLInputElement>('showPherSearch').addEventListener('change', function(){ showPherSearch = this.checked; });

  byId<HTMLInputElement>('antCapacitySlider').addEventListener('input', function(){
    antCarryingCapacity = +this.value;
    byId('vAntCapacity').textContent = this.value;
  });
  byId<HTMLInputElement>('pheromoneRangeSlider').addEventListener('input', function(){
    pheromoneRange = +this.value;
    byId('vPheromoneRange').textContent = this.value;
  });
  byId<HTMLInputElement>('pheromonePersistenceSlider').addEventListener('input', function(){
    pheromonePersistence = (+this.value)/100;
    byId('vPheromonePersistence').textContent = this.value + '%';
  });
  byId<HTMLInputElement>('antNoCapacityLimit').addEventListener('change', function(){
    antNoCapacityLimit = this.checked;
    byId('rowAntCapacity').classList.toggle('hidden', scenario!=='ants' || antNoCapacityLimit);
  });
  byId<HTMLInputElement>('exitRemovesAgents').addEventListener('change', function(){
    exitRemovesAgents = this.checked;
  });

  const SPEED_STEPS = [1,2,3,4];
  // Synchronise les deux affichages de la vitesse (bouton du panneau + menu rapide mobile).
  function updateSpeedBtnText(){
    byId('speedCycleBtn').textContent = `×${loopState.simSpeedMultiplier}`;
    byId('speedCycleBtn').setAttribute('aria-label', `Vitesse ×${loopState.simSpeedMultiplier}`);
    byId('speedCycleBtn').classList.toggle('active', loopState.simSpeedMultiplier>1);
    byId('qmSpeed').textContent = `×${loopState.simSpeedMultiplier}`;
  }
  // direction=1 : bouton dans le panneau (cycle) et menu rapide ; aussi réutilisé par les
  // raccourcis +/- (desktop).
  function cycleSpeed(direction: 1 | -1){
    const i = SPEED_STEPS.indexOf(loopState.simSpeedMultiplier);
    const next = (i + direction + SPEED_STEPS.length) % SPEED_STEPS.length;
    loopState.simSpeedMultiplier = SPEED_STEPS[next];
    updateSpeedBtnText();
  }
  byId('speedCycleBtn').addEventListener('click', ()=> cycleSpeed(1));
  byId<HTMLInputElement>('showPopCounter').addEventListener('change', function(){
    document.body.classList.toggle('no-counts', !this.checked);
  });
  byId<HTMLInputElement>('showNarration').addEventListener('change', function(){
    byId('narration').classList.toggle('hidden', !this.checked);
  });

  const HINT_TEXTS: Record<Mode, string> = {
    inspect: '',
    place: 'Touche la scène pour poser',
    obstacle: 'Glisse pour tracer un mur',
    porte: 'Glisse pour tracer une porte. Elle s’ouvre au fugitif.',
    refuge: 'Touche la scène pour y mettre le refuge',
    food: 'Touche la scène pour y mettre de la nourriture',
    exit: 'Touche la scène pour ajouter une sortie',
    alarm: 'Touche la scène pour déclencher une alarme',
    erase: 'Touche ou glisse pour effacer',
  };
  // Bandeau contextuel : il n'existe que lorsqu'un outil est en main, avec ses seuls réglages.
  function updateHintText(){
    byId('hint').textContent = mode==='place' ? `${HINT_TEXTS.place} : ${TYPES[selectedType].label}` : HINT_TEXTS[mode];
    byId('placeBar').classList.toggle('hidden', mode==='inspect');
    byId('countRow').classList.toggle('hidden', mode!=='place');
    document.body.classList.toggle('placing', mode!=='inspect');
  }

  // Source unique de vérité pour tous les états "actif" liés au mode courant (outils ET type
  // d'agent sélectionné) — avant, chaque bouton gérait sa propre classe active indépendamment,
  // si bien que passer en mode obstacle/effacer laissait le dernier type d'agent cliqué visible
  // comme actif (aucun code ne le désélectionnait), donnant l'impression trompeuse qu'un clic sur
  // la scène allait encore placer un agent.
  function updateToolActiveStates(){
    byId('inspectBtn').classList.toggle('active', mode==='inspect');
    byId('refugeBtn').classList.toggle('active', mode==='refuge');
    byId('foodBtn').classList.toggle('active', mode==='food');
    byId('exitBtn').classList.toggle('active', mode==='exit');
    byId('alarmBtn').classList.toggle('active', mode==='alarm');
    byId('obstacleBtn').classList.toggle('active', mode==='obstacle');
    byId('eraseBtn').classList.toggle('active', mode==='erase');
    byId('porteBtn').classList.toggle('active', mode==='porte');
    byId('rowThickness').classList.toggle('hidden', mode!=='obstacle' && mode!=='porte');
    byId('typesContainer').querySelectorAll('.type-btn').forEach((bEl)=>{
      const b = bEl as HTMLElement;
      b.classList.toggle('active', mode==='place' && b.dataset.type===selectedType);
    });
  }

  function toggleInspectMode(){
    mode = 'inspect';
    updateToolActiveStates();
    updateHintText();
  }
  byId('inspectBtn').addEventListener('click', toggleInspectMode);

  function backToPlaceMode(){
    mode = 'place'; updateToolActiveStates(); updateHintText();
  }

  function setPlaceCount(n: number){
    placeCount = n;
    document.querySelectorAll<HTMLElement>('#countRow button').forEach(b=> b.classList.toggle('active', Number(b.dataset.count)===n));
  }
  document.querySelectorAll<HTMLElement>('#countRow button').forEach(b=>{
    b.addEventListener('click', ()=> setPlaceCount(+b.dataset.count!));
  });

  // Construction du HTML des boutons : voir ui/toolbar.ts
  let countEls: HTMLElement[] = [];
  function renderTypeButtons(){
    const container = byId('typesContainer');
    container.innerHTML = buildTypeButtonsHtmlCore(scenario, TYPES);
    countEls = [...container.querySelectorAll<HTMLElement>('.type-btn-count')];
    selectedType = Object.keys(TYPES)[0];
    setPlaceCount(1);
    container.querySelectorAll<HTMLElement>('.type-btn').forEach((btn)=>{
      btn.addEventListener('click', ()=>{
        const type = btn.dataset.type as string;
        // Retoucher l'outil en main le repose, comme pour tous les autres outils.
        if(mode==='place' && selectedType===type){ mode = 'inspect'; }
        else {
          if(selectedType!==type) setPlaceCount(1); // évite d'en poser dix par erreur en changeant de type
          selectedType = type; mode = 'place';
        }
        updateToolActiveStates(); updateHintText();
      });
    });
  }

  function setupDefaultPopulation(){
    if(scenario==='heider'){
      addAgent('chasseur', worldW*0.25, worldH*0.3);
      addAgent('fugitif', worldW*0.65, worldH*0.65);
      addAgent('gardien', worldW*0.5, worldH*0.5);
      // Entier à l'écran, et sous les boutons du haut.
      refuge = {x: Math.min(worldW*0.85, worldW-71), y: Math.max(worldH*0.15, 55+70*zoneScale), r:55};
    } else if(scenario==='poisson'){
      for(let i=0;i<14;i++){
        addAgent('poisson', worldW*0.5+(rand()-0.5)*220, worldH*0.5+(rand()-0.5)*220);
      }
      addAgent('predateur', worldW*0.15, worldH*0.15);
    } else if(scenario==='foule'){
      // Une salle et une porte d’un mètre, comme dans l’étude : sans goulot, le modèle n'a rien à montrer.
      const wallX = worldW*0.74, half = 8.5, th = 8;
      exits.push({x: Math.min(worldW*0.92, worldW-26), y: worldH*0.5, r:22});
      // Prolongés hors champ : agrandir le monde ne doit pas ouvrir de passage au bout des murs.
      obstacles.push({ thickness: th, points: [{x:wallX, y:-worldH}, {x:wallX, y:worldH*0.5-half-th}] });
      obstacles.push({ thickness: th, points: [{x:wallX, y:worldH*0.5+half+th}, {x:wallX, y:worldH*2}] });
      for(let i=0;i<60;i++){
        addAgent('pieton', worldW*0.08+rand()*(wallX-worldW*0.08-30), worldH*0.12+rand()*worldH*0.76);
      }
    } else {
      addAgent('reine', worldW*0.5, worldH*0.5);
      for(let i=0;i<6;i++){
        const ang = rand()*Math.PI*2;
        addAgent('ouvriere', worldW*0.5+Math.cos(ang)*30, worldH*0.5+Math.sin(ang)*30);
      }
      for(let i=0;i<2;i++){
        const ang = rand()*Math.PI*2;
        addAgent('eclaireuse', worldW*0.5+Math.cos(ang)*30, worldH*0.5+Math.sin(ang)*30);
      }
      addAgent('soldat', worldW*0.5+40, worldH*0.5);
      food.push({x: worldW*0.15, y: worldH*0.2, r:26, qty:60, maxQty:60});
      food.push({x: worldW*0.85, y: worldH*0.8, r:26, qty:60, maxQty:60});
      addAgent('intrus', worldW*0.1, worldH*0.85);
      addAgent('nourrice', worldW*0.5-40, worldH*0.5);
      addAgent('fossoyeuse', worldW*0.5, worldH*0.5-40);
    }
  }

  // Table id->caché et application au DOM : voir ui/panel.ts
  function applyScenarioVisibility(){
    applyScenarioVisibilityCore(scenario, antNoCapacityLimit);
  }

  function switchScenario(name: ScenarioId){
    scenario = name;
    TYPES = SCENARIO_TYPES[scenario];
    document.body.dataset.scene = scenario;
    reset();
    hideUndo();
    frameWorld();
    initPheromoneGrid(worldW, worldH);
    renderTypeButtons();
    applyScenarioVisibility();
    mode = 'inspect'; updateToolActiveStates(); updateHintText();
    setupDefaultPopulation();
    recomputeNestFieldForCurrentState();
    applyScenarioSliderDefaults();
    if(scenario!=='poisson'){
      // Ces options n'ont plus de case à cocher visible en dehors du Poisson : on les remet à
      // zéro pour éviter un état actif invisible et incohérent (ex. prédation qui "reste allumée").
      predationMode = false;
      popDynamicsMode = false;
      byId<HTMLInputElement>('predationMode').checked = false;
      byId<HTMLInputElement>('popDynamicsMode').checked = false;
    }
    renderPrimitiveBadges();
    updateConditionalRows();

    const scenarioLabels = {heider:'Heider-Simmel', ants:'Colonie de fourmis', poisson:'Banc de poissons', foule:'Foule humaine'};
    byId('currentScenarioLabel').textContent = scenarioLabels[scenario];
    byId('closeScenarioScreen').classList.remove('hidden');
    closeHome();
    // La scène joue dès l'entrée : une scène figée sans explication passait pour une panne.
    setRunning(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    showFirstRunHintIfNeeded();
  }

  // Cadrage d'ouverture : même surface de monde quel que soit l'écran (voir worldSpan), pour que
  // les agents gardent une taille lisible sur grand écran. Le curseur reste libre ensuite.
  function frameWorld(){
    const el = byId<HTMLInputElement>('zone');
    const pct = THEMES[scenario].worldSpan / Math.sqrt(Math.max(1, W*H)) * 100;
    el.value = String(Math.max(50, Math.min(100, Math.round(pct/5)*5)));
    zoneScale = (+el.value)/100;
    updateWorldSize(); syncLabels();
  }

  // ---------- Accueil ----------
  const home = createHome(byId('scenarioScreen'));
  let resumeAfterHome = false;
  function openHome(){
    resumeAfterHome = loopState.running;
    setRunning(false);
    setPanelOpen(false);
    homeOpen = true;
    byId('scenarioScreen').classList.remove('hidden');
    byId('app').inert = true;
    home.start();
  }
  function closeHome(){
    homeOpen = false;
    byId('scenarioScreen').classList.add('hidden');
    byId('app').inert = false;
    home.stop();
  }
  document.querySelectorAll<HTMLElement>('.scenario-card').forEach((btn)=>{
    btn.addEventListener('click', ()=> switchScenario(btn.dataset.scenario as ScenarioId));
  });
  byId('openScenarioScreen').addEventListener('click', openHome);
  byId('closeScenarioScreen').addEventListener('click', ()=>{ closeHome(); setRunning(resumeAfterHome); });

  document.querySelectorAll('.boundary-btn').forEach((btnEl)=>{
    const btn = btnEl as HTMLElement;
    btn.addEventListener('click', ()=>{
      boundaryMode = btn.dataset.boundary as 'bounce' | 'perceive' | 'wrap';
      document.querySelectorAll('.boundary-btn').forEach(b=>b.classList.toggle('active', b===btn));
      renderPrimitiveBadges();
    });
  });

  byId('refugeBtn').addEventListener('click', function(){
    mode = (mode==='refuge') ? 'inspect' : 'refuge'; updateToolActiveStates(); updateHintText();
  });
  byId('exitBtn').addEventListener('click', function(){
    mode = (mode==='exit') ? 'inspect' : 'exit'; updateToolActiveStates(); updateHintText();
  });
  byId('alarmBtn').addEventListener('click', function(){
    mode = (mode==='alarm') ? 'inspect' : 'alarm'; updateToolActiveStates(); updateHintText();
  });
  byId('foodBtn').addEventListener('click', function(){
    mode = (mode==='food') ? 'inspect' : 'food'; updateToolActiveStates(); updateHintText();
  });
  byId('obstacleBtn').addEventListener('click', function(){
    mode = (mode==='obstacle') ? 'inspect' : 'obstacle'; updateToolActiveStates(); updateHintText();
  });
  byId<HTMLInputElement>('thickness').addEventListener('input', function(){
    obstacleThickness = +this.value;
    byId('vThickness').textContent = this.value + 'px';
  });
  byId('eraseBtn').addEventListener('click', function(){
    mode = (mode==='erase') ? 'inspect' : 'erase'; updateToolActiveStates(); updateHintText();
  });
  byId('porteBtn').addEventListener('click', function(){
    mode = (mode==='porte') ? 'inspect' : 'porte'; updateToolActiveStates(); updateHintText();
  });

  let isDrawing = false;
  let lastDrawPoint: Point | null = null;
  let currentWall: Obstacle | null = null;
  let currentDoor: Door | null = null;
  let obstacleThickness = 20;

  // pointerWorldPos / eraseAt / findAgentNear : voir ui/canvasInput.ts
  function pointerWorldPos(e: PointerEvent){
    return pointerWorldPosCore(e, canvas, zoneScale);
  }
  function eraseAt(x: number, y: number){
    const state = { agents, refuge, obstacles, doors, food, exits, alarms };
    eraseAtCore(state, zoneScale, x, y);
    refuge = state.refuge;
  }

  function selectAgent(id: string){
    selectedAgentId = id;
    selectedTrail = [];
    byId('inspector').classList.remove('hidden');
  }
  function deselectAgent(){
    selectedAgentId = null;
    selectedTrail = [];
    byId('inspector').classList.add('hidden');
  }
  byId('inspClose').addEventListener('click', deselectAgent);

  // Logique de construction du contenu (quelles lignes selon le type/l'état) : voir
  // ui/inspector.ts. Ne reste ici que la mise à jour DOM.
  function updateInspector(){
    if(!selectedAgentId) return;
    const a = agents.find(x=>x.id===selectedAgentId);
    if(!a){ deselectAgent(); return; } // l'agent a été mangé/retiré entre-temps
    const content = buildInspectorContentCore(a, TYPES, popDynamicsMode, starvationTime);
    byId('inspTitle').textContent = content.title;
    byId('inspBody').innerHTML = content.bodyHtml;
  }

  // Logique de comptage/mise en forme : voir ui/stats.ts. Ne reste ici que la mise
  // à jour DOM.
  let lastPopHtml = '';
  // Une phrase reste affichée le temps d'être lue, même si l'état a déjà changé dessous ; la ligne
  // de règle, elle, suit ses chiffres tant que la phrase est la même.
  const NARRATION_HOLD_MS = 1800;
  let narrationSince = 0;
  function updateNarration(){
    if(homeOpen) return;
    const next = narrate({ scenario, agents, t, corpses: corpses.length }) ?? { seen: '', rule: '', basis: '' };
    const seenEl = byId('narrSeen'), ruleEl = byId('narrRule'), basisEl = byId('narrBasis');
    const now = performance.now();
    if(next.seen===seenEl.textContent && now-narrationSince < 600) return;
    if(next.seen!==seenEl.textContent && now-narrationSince < NARRATION_HOLD_MS) return;
    narrationSince = now;
    seenEl.textContent = next.seen; ruleEl.textContent = next.rule;
    const basis = PRIMITIVES[next.basis];
    basisEl.classList.toggle('hidden', !basis);
    if(basis && basisEl.dataset.basis!==next.basis){
      basisEl.dataset.basis = next.basis;
      basisEl.className = `prim-${basis.status}`;
      basisEl.lastElementChild!.textContent = statusMeta(basis.status).word;
      basisEl.setAttribute('aria-label', `${statusMeta(basis.status).word} : ${basis.label}. Voir la source.`);
    }
  }
  // L'étiquette du sous-titre mène à la fiche de la règle : ce qui a été découvert, ce que fait le code.
  byId('narrBasis').addEventListener('click', function(){
    const id = this.dataset.basis!;
    renderPrimitiveBadges();
    setPanelOpen(true);
    selectTab(tabs[0]);
    byId('scienceCollapse').classList.remove('collapsed');
    const el = document.getElementById(`prim-${id}`) as HTMLDetailsElement | null;
    if(el){ el.open = true; el.scrollIntoView({ block: 'center' }); }
  });
  function updatePopCounter(){
    const content = buildPopCounterContentCore({
      agents, TYPES, popDynamicsMode, scenario, totalBirths,
      noCapacityLimit, carryingCapacity, exitRemovesAgents, totalEvacuated,
      predationMode, edgeCaptures, interiorCaptures,
    });
    for(const el of countEls){
      const n = String(content.counts[el.dataset.countFor!] || 0);
      if(el.textContent!==n) el.textContent = n;
    }
    // Écrit seulement ce qui change : cette fonction tourne à chaque image.
    if(content.popCounterHtml!==lastPopHtml){ lastPopHtml = content.popCounterHtml; byId('popCounter').innerHTML = lastPopHtml; }
    updateNarration();
    if(content.confusionStatsHtml!==null){
      byId('confusionStats').innerHTML = content.confusionStatsHtml;
    }
  }

  // ---------- Statistiques : historique des effectifs dans le temps ----------
  let statsHistory: Record<string, number>[] = [];

  function sampleStatsHistory(){
    sampleStatsHistoryCore(statsHistory, agents);
    renderStatsChart();
  }

  function renderStatsChart(){
    const el = byId("statsChart");
    if(!el) return;
    el.innerHTML = renderStatsChartHtmlCore(statsHistory, TYPES);
  }

  function findAgentNear(x: number, y: number){
    return findAgentNearCore(agents, TYPES, x, y);
  }

  // Menu rapide (appui long) : voir ui/quickMenu.ts pour le calcul de position.
  const quickMenuEl = byId('quickMenu');
  function openQuickMenu(clientX: number, clientY: number){
    quickMenuEl.classList.remove('hidden');
    const rect = quickMenuEl.getBoundingClientRect();
    const pos = computeQuickMenuPosition(clientX, clientY, rect.width, rect.height, window.innerWidth, window.innerHeight);
    quickMenuEl.style.left = `${pos.left}px`;
    quickMenuEl.style.top = `${pos.top}px`;
  }
  function closeQuickMenu(){
    quickMenuEl.classList.add('hidden');
  }

  // Indice de découvrabilité (une fois, au tout premier scénario) : rien n'indique autrement que
  // l'appui long (mobile) ou les raccourcis clavier (desktop) existent. try/catch : le
  // localStorage peut être bloqué dans certaines WebView, ça ne doit jamais casser le reste.
  const FIRST_RUN_HINT_SEEN_KEY = 'simularium_seenQuickHint';
  const firstRunHintEl = byId('firstRunHint');
  let firstRunHintDismissTimer: ReturnType<typeof setTimeout> | undefined;
  function dismissFirstRunHint(){
    clearTimeout(firstRunHintDismissTimer);
    firstRunHintEl.classList.remove('show');
  }
  function showFirstRunHintIfNeeded(){
    try{
      if(localStorage.getItem(FIRST_RUN_HINT_SEEN_KEY)) return;
      localStorage.setItem(FIRST_RUN_HINT_SEEN_KEY, '1');
    } catch { return; }
    const isTouch = window.matchMedia('(pointer: coarse)').matches;
    firstRunHintEl.textContent = isTouch
      ? 'Appui long sur la scène : lecture, vitesse et observation sous le doigt.'
      : 'Espace : pause. + et − : vitesse. M : réglages. Échap : reposer l’outil.';
    firstRunHintEl.classList.add('show');
    firstRunHintDismissTimer = setTimeout(dismissFirstRunHint, 5000);
  }

  // Détection d'appui long, uniquement pour les modes "un tap = une action" (place, inspect,
  // refuge, food, exit, alarm) — erase/obstacle gardent leur geste de glissement intact,
  // le maintien y sert déjà à dessiner/effacer en continu.
  const LONG_PRESS_MS = 500;
  const LONG_PRESS_MOVE_THRESHOLD = 10;
  let longPressTimer: ReturnType<typeof setTimeout> | undefined;
  let longPressPending: { x: number; y: number; clientX: number; clientY: number } | null = null;
  let longPressTriggered = false;

  function commitTapAction(x: number, y: number){
    if(mode==='refuge'){ refuge = {x,y,r:55}; return; }
    if(mode==='food'){ food.push({x,y,r:26,qty:60,maxQty:60}); return; }
    if(mode==='exit'){ exits.push({x,y,r:22}); recomputeNestFieldForCurrentState(); return; }
    if(mode==='alarm'){ alarms.push({x,y,r:10}); return; }
    if(mode==='inspect'){
      const found = findAgentNear(x,y);
      if(found) selectAgent(found.id); else deselectAgent();
      return;
    }
    const found = findAgentNear(x,y);
    if(found){ selectAgent(found.id); return; }
    for(let i=0;i<placeCount;i++){
      const ox = placeCount>1 ? (rand()-0.5)*50 : 0;
      const oy = placeCount>1 ? (rand()-0.5)*50 : 0;
      addAgent(selectedType, x+ox, y+oy);
    }
  }

  function cancelLongPress(){
    if(longPressTimer !== undefined){ clearTimeout(longPressTimer); longPressTimer = undefined; }
    longPressPending = null;
  }

  canvas.addEventListener('pointerdown', (e)=>{
    const {x,y} = pointerWorldPos(e);
    if(mode==='erase'){ eraseAt(x,y); isDrawing=true; lastDrawPoint={x,y}; canvas.setPointerCapture(e.pointerId); return; }
    if(mode==='obstacle'){
      // Outil de dessin (aucun statut scientifique) : un tracé continu forme une seule
      // polyligne à épaisseur réglable, un clic simple n'y ajoute qu'un point.
      currentWall = { points:[{x,y}], thickness: obstacleThickness };
      obstacles.push(currentWall);
      isDrawing = true; lastDrawPoint = {x,y};
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    if(mode==='porte'){
      // Même geste de tracé que l'obstacle, mais dans son propre tableau : une porte porte un
      // état ouvert/fermé qu'un mur ordinaire n'a pas, elle ne fusionne donc jamais avec les murs.
      currentDoor = { points:[{x,y}], thickness: obstacleThickness, open: false };
      doors.push(currentDoor);
      isDrawing = true; lastDrawPoint = {x,y};
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    longPressTriggered = false;
    longPressPending = { x, y, clientX: e.clientX, clientY: e.clientY };
    longPressTimer = setTimeout(()=>{
      longPressTriggered = true;
      longPressTimer = undefined;
      navigator.vibrate?.(10);
      dismissFirstRunHint();
      if(longPressPending) openQuickMenu(longPressPending.clientX, longPressPending.clientY);
    }, LONG_PRESS_MS);
  });

  canvas.addEventListener('pointermove', (e)=>{
    if(longPressPending){
      const dLp = Math.hypot(e.clientX-longPressPending.clientX, e.clientY-longPressPending.clientY);
      if(dLp >= LONG_PRESS_MOVE_THRESHOLD) cancelLongPress();
    }
    if(!isDrawing || !lastDrawPoint) return;
    const {x,y} = pointerWorldPos(e);
    const d = Math.hypot(x-lastDrawPoint.x, y-lastDrawPoint.y);
    if(mode==='obstacle' && currentWall && d>=OBSTACLE_DRAW_SPACING){
      currentWall.points.push({x,y});
      lastDrawPoint = {x,y};
    } else if(mode==='porte' && currentDoor && d>=OBSTACLE_DRAW_SPACING){
      currentDoor.points.push({x,y});
      lastDrawPoint = {x,y};
    } else if(mode==='erase' && d>=10){
      eraseAt(x,y);
      lastDrawPoint = {x,y};
    }
  });

  function stopDrawing(){
    if(mode==='obstacle' && currentWall){
      // Fusionne avec un obstacle voisin si ce tracé vient d'en toucher un par une extrémité
      // libre — voir mergeTouchingObstacles (core/grid/geometry.ts) pour le raisonnement complet.
      obstacles = mergeTouchingObstacles(obstacles, currentWall, OBSTACLE_FUSION_DIST);
    }
    isDrawing = false; lastDrawPoint = null; currentWall = null; currentDoor = null; recomputeNestFieldForCurrentState();
  }
  canvas.addEventListener('pointerup', ()=>{
    if(longPressPending){
      const pending = longPressPending;
      const triggered = longPressTriggered;
      cancelLongPress();
      if(!triggered) commitTapAction(pending.x, pending.y);
    }
    stopDrawing();
  });
  canvas.addEventListener('pointercancel', ()=>{ cancelLongPress(); stopDrawing(); });
  canvas.addEventListener('pointerleave', ()=>{ cancelLongPress(); stopDrawing(); });

  byId('qmRun').addEventListener('click', ()=>{ toggleRun(); closeQuickMenu(); });
  // Reste ouvert après le clic : on veut pouvoir cycler ×1→×4 sans réarmer un appui long à chaque cran.
  byId('qmSpeed').addEventListener('click', ()=> cycleSpeed(1));
  byId('qmInspect').addEventListener('click', ()=>{ toggleInspectMode(); closeQuickMenu(); });
  byId('qmPlace').addEventListener('click', ()=>{ backToPlaceMode(); closeQuickMenu(); });
  document.addEventListener('pointerdown', (e)=>{
    if(quickMenuEl.classList.contains('hidden')) return;
    if(e.target instanceof Node && quickMenuEl.contains(e.target)) return;
    closeQuickMenu();
  });

  window.addEventListener('keydown', (e)=>{
    if(homeOpen) return;
    const activeTag = document.activeElement ? document.activeElement.tagName : '';
    const action = resolveShortcut(e.key, activeTag);
    if(!action) return;
    dismissFirstRunHint();
    switch(action){
      case 'toggleRun': toggleRun(); break;
      case 'speedUp': cycleSpeed(1); break;
      case 'speedDown': cycleSpeed(-1); break;
      case 'toggleInspect': toggleInspectMode(); break;
      case 'backToPlace': toggleInspectMode(); closeQuickMenu(); setPanelOpen(false); break;
      case 'toggleMenu': setPanelOpen(!panelEl.classList.contains('open')); break;
    }
    e.preventDefault();
  });

  const panelEl = byId('panel');
  // Le panneau s'arrête au-dessus de la barre sur grand écran : lecture et outils restent à portée
  // pendant qu'on règle un curseur.
  new ResizeObserver(()=> document.documentElement.style.setProperty('--dock-h', byId('dock').offsetHeight+'px')).observe(byId('dock'));
  function setPanelOpen(open: boolean){
    panelEl.classList.toggle('open', open);
    panelEl.inert = !open; // fermé = hors écran : ses réglages ne doivent pas capter le focus
    document.body.classList.toggle('panel-open', open);
    byId('burgerBtn').setAttribute('aria-expanded', String(open));
  }
  byId('burgerBtn').addEventListener('click', ()=> setPanelOpen(!panelEl.classList.contains('open')));
  byId('closePanel').addEventListener('click', ()=> setPanelOpen(false));
  const tabs = [...document.querySelectorAll<HTMLElement>('#dragHandle [data-tab]')];
  function selectTab(tab: HTMLElement){
    for(const other of tabs){
      other.setAttribute('aria-selected', String(other===tab));
      byId(other.dataset.tab!).classList.toggle('hidden', other!==tab);
    }
    panelEl.scrollTop = 0;
  }
  for(const tab of tabs) tab.addEventListener('click', ()=> selectTab(tab));

  // Geste mobile : une fois remonté tout en haut du menu, un glissement supplémentaire vers le
  // bas (l'overscroll classique en haut d'une liste) referme le menu entier, sans avoir à viser
  // la poignée. On ne l'arme que si le panneau était déjà au sommet au moment du contact.
  {
    let dragStartY: number | null = null;
    panelEl.addEventListener('touchstart', (e)=>{
      dragStartY = panelEl.scrollTop <= 0 ? e.touches[0].clientY : null;
    }, {passive:true});
    panelEl.addEventListener('touchmove', (e)=>{
      if(dragStartY===null) return;
      const dy = e.touches[0].clientY - dragStartY;
      if(panelEl.scrollTop<=0 && dy > 60){
        setPanelOpen(false);
        dragStartY = null;
      }
    }, {passive:true});
    panelEl.addEventListener('touchend', ()=>{ dragStartY = null; });
  }

  function setRunning(on: boolean){
    loopState.running = on;
    const btn = byId('playBtn');
    btn.querySelector('span')!.textContent = on ? 'Pause' : 'Lancer';
    btn.setAttribute('aria-label', on ? 'Pause' : 'Lancer');
    document.body.classList.toggle('running', on);
  }
  function toggleRun(){ setRunning(!loopState.running); }
  byId('playBtn').addEventListener('click', toggleRun);

  // Recommencer / Vider : effet immédiat, mais annulable. reset() remplace les tableaux au lieu
  // de les vider, donc garder les anciennes références suffit à tout restaurer.
  let undoRestore: (()=>void) | null = null;
  let undoTimer: ReturnType<typeof setTimeout> | undefined;
  function hideUndo(){ clearTimeout(undoTimer); undoRestore = null; byId('undoBar').classList.add('hidden'); }
  function withUndo(label: string, action: ()=>void){
    const old = { agents, refuge, obstacles, doors, food, exits, alarms, corpses, edgeCaptures, interiorCaptures, totalBirths, totalEvacuated, statsHistory };
    action();
    recomputeNestFieldForCurrentState();
    undoRestore = ()=>{
      ({ agents, refuge, obstacles, doors, food, exits, alarms, corpses, edgeCaptures, interiorCaptures, totalBirths, totalEvacuated, statsHistory } = old);
      deselectAgent(); recomputeNestFieldForCurrentState(); renderStatsChart();
    };
    byId('undoText').textContent = label;
    byId('undoBar').classList.remove('hidden');
    clearTimeout(undoTimer);
    undoTimer = setTimeout(hideUndo, 6000);
  }
  byId('undoBtn').addEventListener('click', ()=>{ undoRestore?.(); hideUndo(); });
  byId('restartBtn').addEventListener('click', ()=> withUndo('Scène recommencée', ()=>{
    reset(); initPheromoneGrid(worldW, worldH); setupDefaultPopulation();
  }));
  byId('clearBtn').addEventListener('click', ()=> withUndo('Scène vidée', reset));

  // Réinitialisations ciblées : ne touchent qu'à leur propre collapse, jamais aux agents en scène.
  byId<HTMLInputElement>('resetConfigBtn').addEventListener('click', function(){
    loomingMode = true; predationMode = false; popDynamicsMode = false; noCapacityLimit = false;
    showPherReturn = true; showPherSearch = true; antNoCapacityLimit = false;
    boundaryMode = 'bounce'; loopState.simSpeedMultiplier = 1;
    byId<HTMLInputElement>('loomingMode').checked = true;
    byId<HTMLInputElement>('predationMode').checked = false;
    byId<HTMLInputElement>('popDynamicsMode').checked = false;
    byId<HTMLInputElement>('noCapacityLimit').checked = false;
    byId<HTMLInputElement>('showPherReturn').checked = true;
    byId<HTMLInputElement>('showPherSearch').checked = true;
    byId<HTMLInputElement>('antNoCapacityLimit').checked = false;
    document.querySelectorAll('.boundary-btn').forEach(b=>b.classList.toggle('active', (b as HTMLElement).dataset.boundary==='bounce'));
    updateSpeedBtnText();
    renderPrimitiveBadges();
    updateConditionalRows();
  });

  byId<HTMLInputElement>('resetSlidersBtn').addEventListener('click', function(){
    const defaults: Record<string, number> = {
      starvation:20, birthRateSlider:15, capacitySlider:24,
      cohesion:5, alignment:7, separation:11, confusion:15, friction:100,
      antCapacitySlider:26, pheromoneRangeSlider:26, pheromonePersistenceSlider:100,
      ...SCENARIO_SLIDER_DEFAULTS[scenario]
    };
    for(const id in defaults){
      const el = byId<HTMLInputElement>(id);
      el.value = String(defaults[id]);
      el.dispatchEvent(new Event('input', {bubbles:true}));
    }
  });

  function syncLabels(){
    byId('vPerc').textContent = byId<HTMLInputElement>('perception').value;
    byId('vForce').textContent = byId<HTMLInputElement>('force').value;
    byId('vSpeed').textContent = byId<HTMLInputElement>('speed').value;
    byId('vPanic').textContent = byId<HTMLInputElement>('panicRadius').value + 'px';
    byId('vAvoid').textContent = byId<HTMLInputElement>('avoidance').value + '%';
    byId('vThickness').textContent = byId<HTMLInputElement>('thickness').value + 'px';
    byId('vStarvation').textContent = byId<HTMLInputElement>('starvation').value + 's';
    byId('vBirthRate').textContent = byId<HTMLInputElement>('birthRateSlider').value + '%';
    byId('vCapacity').textContent = byId<HTMLInputElement>('capacitySlider').value;
    byId('vAntCapacity').textContent = byId<HTMLInputElement>('antCapacitySlider').value;
    byId('vPheromoneRange').textContent = byId<HTMLInputElement>('pheromoneRangeSlider').value;
    byId('vPheromonePersistence').textContent = byId<HTMLInputElement>('pheromonePersistenceSlider').value + '%';
    byId('vCohesion').textContent = cohesionWeight.toFixed(1);
    byId('vAlignment').textContent = alignmentWeight.toFixed(1);
    byId('vSeparation').textContent = separationWeight.toFixed(1);
    byId('vConfusion').textContent = byId<HTMLInputElement>('confusion').value + '%';
    byId('vFriction').textContent = byId<HTMLInputElement>('friction').value + '%';
    byId('vZone').textContent = byId<HTMLInputElement>('zone').value + '%';
  }
  ['perception','force','speed','panicRadius'].forEach(id=>{
    byId(id).addEventListener('input', syncLabels);
  });
  // L'emprise de l'alarme change les chemins de la foule.
  byId('panicRadius').addEventListener('change', recomputeNestFieldForCurrentState);
  byId<HTMLInputElement>('avoidance').addEventListener('input', function(){
    avoidanceSensitivity = (+this.value)/100; syncLabels();
  });
  byId<HTMLInputElement>('zone').addEventListener('input', function(){
    zoneScale = (+this.value)/100; updateWorldSize(); syncLabels();
  });

  // Optimisation d'interface : un slider qui n'a de sens que si son option est active
  // (ici, la zone de déclenchement du Looming) ne s'affiche que dans ce cas précis.
  function updateConditionalRows(){
    byId('rowPanic').classList.toggle('hidden', scenario==='ants' || !loomingMode);
    byId('rowStarvation').classList.toggle('hidden', scenario!=='poisson' || !popDynamicsMode);
    byId('rowBirthRate').classList.toggle('hidden', scenario!=='poisson' || !popDynamicsMode);
    byId('rowCapacity').classList.toggle('hidden', scenario!=='poisson' || !popDynamicsMode || noCapacityLimit);
    byId('rowNoLimit').classList.toggle('hidden', scenario!=='poisson' || !popDynamicsMode);
    const showConfusion = scenario==='poisson' && predationMode;
    byId('rowConfusion').classList.toggle('hidden', !showConfusion);
    byId('confusionStats').classList.toggle('hidden', !showConfusion);
    byId('rowFriction').classList.toggle('hidden', scenario!=='foule');
  }
  
  // Garde anti-scroll-accidentel : le CSS touch-action:pan-y aide pour la direction du geste,
  // mais un <input type="range"> natif "saute" à la position touchée dès le contact, avant même
  // que la direction du geste soit connue. On corrige donc activement : si le geste s'avère être
  // un scroll (mouvement surtout vertical), on remet le curseur à sa valeur d'avant, en continu,
  // tant que le geste reste vertical — la valeur ne se fige que si l'utilisateur fait un geste
  // clairement horizontal sur le slider, qui est alors laissé libre de répondre normalement.

  setupCollapsibles();
  document.querySelectorAll('#panel input[type="range"]').forEach((el)=>guardRangeFromScroll(el as HTMLInputElement));

  syncLabels();
  updateConditionalRows();
  applyScenarioVisibility();
  resize();
  frameWorld();
  renderTypeButtons();
  setupDefaultPopulation();
  recomputeNestFieldForCurrentState();
  applyScenarioSliderDefaults();
  updateHintText();
  updatePopCounter();
  renderStatsChart();
  openHome();
  requestAnimationFrame(loop);
})();

// PWA : app 100% statique, aucune dépendance backend — installable et utilisable hors-ligne
// une fois la première visite en cache. import.meta.env.BASE_URL suit la config de vite.config.ts
// (racine en dev, /simularium/ sur GitHub Pages) pour enregistrer le service worker au bon scope.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  });
}
