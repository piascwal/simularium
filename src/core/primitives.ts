import type { ScenarioId } from './types';

export type PrimitiveStatus = 'established' | 'adapted' | 'artifact';

export interface Primitive {
  label: string;
  status: PrimitiveStatus;
  ref: string | null;   // auteurs, année, revue
  url: string | null;   // lien vers la publication
  found: string | null; // ce qui a été observé ou démontré, indépendamment de Simularium
  code: string;         // ce que fait réellement le moteur
}

// Catalogue des règles de comportement. Le statut porte sur la RÈGLE CODÉE, pas sur le phénomène
// qui l'inspire : un phénomène bien réel, simulé par une règle inventée, est « adapté ».
//   'established' -> la règle codée est celle de la publication (même forme, même mécanisme)
//   'adapted'     -> phénomène documenté, mais règle simplifiée ou choisie pour la simulation
//   'artifact'    -> procédé technique, qui ne prétend décrire aucun être vivant
// found et code sont séparés pour que l'écart entre les deux reste lisible dans l'interface.
const doi = (id: string) => `https://doi.org/${id}`;

export const PRIMITIVES: Record<string, Primitive> = {
  // ---------- Règles dont la forme vient d'une publication ----------
  forceSociale: {
    label: 'Force sociale',
    status: 'established',
    ref: 'Helbing, Farkas & Vicsek 2000, Nature', url: doi('10.1038/35035023'),
    found: 'Les mouvements d’une foule se décrivent comme des forces : l’envie d’avancer, la distance gardée aux autres et aux murs, puis la compression et le frottement quand les corps se touchent.',
    code: 'Les équations 1 à 3 de l’article, avec leurs constantes (80 kg, 2 000 N, portée de 8 cm). Un piéton mesure 60 cm, soit 10 pixels.',
  },
  looming: {
    label: 'Fuite devant ce qui grossit',
    status: 'established',
    ref: 'Dill 1974, Animal Behaviour', url: doi('10.1016/s0003-3472(74)80022-9'),
    found: 'Un poisson-zèbre s’enfuit quand l’image du prédateur grossit trop vite sur sa rétine. Un prédateur rapide le fait donc fuir de plus loin.',
    code: 'La distance de fuite croît avec la racine de la vitesse d’approche, ce qui équivaut à ce seuil visuel. Un prédateur qui s’éloigne ne fait pas fuir. Une distance minimale a été ajoutée.',
  },
  cohesionBanc: {
    label: 'Cohésion, alignement, séparation',
    status: 'established',
    ref: 'Reynolds 1987, SIGGRAPH', url: doi('10.1145/37402.37406'),
    found: 'Trois règles locales (se rapprocher, s’aligner, s’écarter) suffisent à produire un groupe qui bouge comme un seul corps.',
    code: 'Ces trois règles, chacune avec son curseur. C’est un modèle : il montre que ces règles suffisent, pas que les poissons les suivent exactement.',
  },
  errance: {
    label: 'Marche aléatoire corrélée',
    status: 'established',
    ref: 'Kareiva & Shigesada 1983, Oecologia', url: doi('10.1007/bf00379695'),
    found: 'Un insecte qui cherche ne change pas de cap au hasard complet : chaque pas ressemble au précédent, et la direction se perd peu à peu.',
    code: 'Le cap dérive de façon continue et aléatoire. La vitesse de cette dérive est réglée à l’œil.',
  },
  sansIssue: {
    label: 'Aucune issue accessible',
    status: 'adapted',
    ref: null, url: null, found: null,
    code: 'Quand aucun passage assez large ne mène à une sortie, le piéton marche au hasard à petite vitesse, ou s’éloigne de l’alarme de moins en moins vite. Règle inventée pour la simulation.',
  },
  suivreGradient: {
    label: 'Suivi de piste',
    status: 'established',
    ref: 'Perna et al. 2012, PLoS Computational Biology', url: doi('10.1371/journal.pcbi.1002592'),
    found: 'La fourmi d’Argentine tourne vers le côté le plus odorant, d’un angle proportionnel à la différence entre gauche et droite divisée par leur somme.',
    code: 'Ce même rapport gauche-droite guide les ouvrières (anneau bleu). Ajout maison : une fourmi à vide s’éloigne du nid, car une piste ne dit pas dans quel sens elle mène.',
  },
  deposerTrace: {
    label: 'Piste de recrutement',
    status: 'established',
    ref: 'Goss, Aron, Deneubourg & Pasteels 1989, Naturwissenschaften', url: doi('10.1007/bf00462870'),
    found: 'Chaque fourmi renforce la piste qu’elle emprunte. Le chemin le plus court, parcouru plus souvent, finit par l’emporter sans que personne ne compare.',
    code: 'Les porteuses déposent la piste verte en rentrant, et elle s’évapore. Une vraie piste dure de quelques minutes à plusieurs heures ; ici une vingtaine de secondes, à l’échelle de l’écran.',
  },
  naissanceProie: {
    label: 'Croissance logistique des proies',
    status: 'established',
    ref: 'Verhulst 1838', url: null,
    found: 'Une population croît lentement quand elle est petite, vite à mi-capacité, puis plafonne quand le milieu est saturé.',
    code: 'Le taux de naissance suit r·N·(1 − N/K). K est le curseur de capacité, et le curseur de natalité fixe le rythme maximal.',
  },

  // ---------- Phénomènes réels, règle simplifiée ----------
  goulot: {
    label: 'La porte plafonne',
    status: 'adapted',
    ref: 'Helbing, Farkas & Vicsek 2000 ; Pastor et al. 2015, Physical Review E', url: doi('10.1103/physreve.92.062817'),
    found: 'Devant une porte étroite, se presser davantage peut ralentir la sortie : les corps qui se poussent se bloquent en arche. L’effet a été mesuré sur des grains, des moutons et des humains.',
    code: 'Aucune règle ne le programme, il naît du frottement. Ici l’effet est plus faible que dans l’article : au-delà d’environ 2,5 m/s, courir deux fois plus vite ne vide la salle que 20 % plus tôt. Mets le frottement à zéro et la foule s’écoule de plus en plus vite.',
  },
  evitementAffluence: {
    label: 'Choix de la sortie',
    status: 'adapted',
    ref: 'Haghani & Sarvi 2019, Safety Science', url: doi('10.1016/j.ssci.2019.02.034'),
    found: 'On croit souvent qu’une foule pressée suit le mouvement. Dans des expériences avec de vrais groupes, les participants évitaient plutôt la direction choisie par la majorité.',
    code: 'Chacun vise la sortie la plus proche, mais chaque personne massée devant compte comme un petit détour. Le poids de ce détour est un choix.',
  },
  alarmeFoule: {
    label: 'Réaction à l’alarme',
    status: 'adapted',
    ref: 'Helbing et al. 2000 (vitesse désirée en situation de panique)', url: doi('10.1038/35035023'),
    found: 'Une foule nerveuse cherche à avancer nettement plus vite qu’au calme.',
    code: 'Près d’une alarme, la vitesse désirée est multipliée par 2,5, puis retombe en quatre secondes. La foule contourne l’alarme ou change de sortie si elle le peut. Ce détour est une règle maison.',
  },
  grilleDistanceSortie: {
    label: 'Chemin vers la sortie',
    status: 'adapted',
    ref: 'Hughes 2002, Transportation Research Part B', url: doi('10.1016/s0191-2615(01)00015-7'),
    found: 'On modélise souvent une foule comme si chacun descendait une carte des distances jusqu’à la sortie.',
    code: 'Cette carte est calculée d’avance, murs compris. Tous les piétons connaissent donc parfaitement les lieux, ce qui n’est pas le cas d’un vrai public.',
  },
  memoireRoute: {
    label: 'Mémoire du trajet',
    status: 'adapted',
    ref: 'Grüter, Czaczkes & Ratnieks 2011, Behavioral Ecology and Sociobiology', url: doi('10.1007/s00265-010-1020-2'),
    found: 'Chez la fourmi noire des jardins, une ouvrière expérimentée se fie souvent à son propre souvenir plutôt qu’à la piste des autres.',
    code: 'L’ouvrière garde des repères de son dernier retour et les relit à l’envers. Le souvenir est exact, et s’efface si un mur est apparu ou si la nourriture est épuisée.',
  },
  grilleDistanceNid: {
    label: 'Retour au nid',
    status: 'adapted',
    ref: 'Müller & Wehner 1988, PNAS', url: doi('10.1073/pnas.85.14.5287'),
    found: 'Une fourmi du désert additionne ses pas et ses virages, et sait à tout moment dans quelle direction se trouve son nid.',
    code: 'En terrain ouvert, le retour est cette même ligne droite, sans l’erreur qui s’accumule chez l’animal. S’il y a des murs, la fourmi suit le plus court chemin réel, qu’aucune vraie fourmi ne connaîtrait d’avance.',
  },
  marquageExploration: {
    label: 'Terrain déjà exploré',
    status: 'adapted',
    ref: 'Hunt, Franks & Baddeley 2020, Journal of the Royal Society Interface', url: doi('10.1098/rsif.2019.0848'),
    found: 'Des fourmis Temnothorax marquent chimiquement l’espace exploré, ce qui aiderait la colonie à répartir ses recherches.',
    code: 'La piste orange détourne légèrement celles qui cherchent vers le terrain vierge. L’intensité de ce détour est un choix.',
  },
  explorationScout: {
    label: 'Éclaireuses',
    status: 'adapted',
    ref: 'Beckers, Deneubourg & Goss 1992, Journal of Theoretical Biology', url: doi('10.1016/s0022-5193(05)80686-1'),
    found: 'Quelques fourmis trouvent la nourriture par elles-mêmes, puis leur piste recrute les autres.',
    code: 'L’éclaireuse ignore les pistes, marche plus droit et marque presque deux fois plus fort au retour. En faire un métier fixe est une simplification.',
  },
  odeurNourriture: {
    label: 'Nourriture sentie de près',
    status: 'adapted', ref: null, url: null, found: null,
    code: 'À quelques longueurs de corps, une fourmi va droit vers la nourriture si aucun mur ne la cache. La portée est un choix.',
  },
  necrophorese: {
    label: 'Évacuation des morts',
    status: 'adapted',
    ref: 'Wilson, Durlach & Roth 1958, Psyche', url: doi('10.1155/1958/69391'),
    found: 'Des fourmis portent leurs mortes hors du nid quand elles sentent des composés de décomposition, comme l’acide oléique.',
    code: 'La fossoyeuse repère un corps par sa position, pas par son odeur, et en fait son seul métier.',
  },
  soinCouvain: {
    label: 'Nourrices',
    status: 'adapted',
    ref: 'Robinson 1992, Annual Review of Entomology', url: doi('10.1146/annurev.en.37.010192.003225'),
    found: 'Dans une colonie, les tâches se répartissent, souvent selon l’âge : les plus jeunes soignent le couvain.',
    code: 'Chaque nourrice proche accélère la ponte de moitié, jusqu’à trois nourrices. Ce chiffre est inventé.',
  },
  roleStatique: {
    label: 'Reine immobile',
    status: 'adapted', ref: null, url: null,
    found: 'La reine pond et ne cherche pas de nourriture.',
    code: 'Elle ne bouge jamais, même percutée, et les nouvelles ouvrières naissent adultes.',
  },
  defenseColonie: {
    label: 'Défense du nid',
    status: 'adapted', ref: null, url: null,
    found: 'Beaucoup de fourmis gardent leur nid et attaquent les intruses.',
    code: 'Le soldat garde le nid, fonce sur l’intrus qu’il voit et le neutralise au premier contact. Un vrai combat est long et souvent collectif.',
  },
  fuir: {
    label: 'Fuite à distance',
    status: 'adapted',
    ref: 'Lima & Dill 1990, Canadian Journal of Zoology', url: doi('10.1139/z90-092'),
    found: 'Un animal arbitre sans cesse entre se nourrir et éviter les prédateurs.',
    code: 'Une menace en vue repousse l’agent, d’autant plus fort qu’elle est proche. Il n’y a pas d’arbitrage fin.',
  },
  confusionPredateur: {
    label: 'Confusion du prédateur',
    status: 'adapted',
    ref: 'Landeau & Terborgh 1986, Animal Behaviour', url: doi('10.1016/s0003-3472(86)80208-1'),
    found: 'Un black-bass capture bien moins souvent un poisson quand celui-ci est dans un banc.',
    code: 'La chance de capture vaut 1 / (1 + voisins × force). La forme de cette formule est un choix.',
  },
  predationBordure: {
    label: 'Danger en bordure',
    status: 'adapted',
    ref: 'Hamilton 1971, Journal of Theoretical Biology', url: doi('10.1016/0022-5193(71)90189-5'),
    found: 'Se placer au milieu des autres réduit son propre risque : c’est le « troupeau égoïste ».',
    code: 'Rien n’est programmé pour cela. Au bord on a moins de voisins, donc moins de confusion. Le compteur de captures permet de le vérifier.',
  },
  predationContact: {
    label: 'Capture au contact',
    status: 'adapted',
    ref: 'Holling 1959, The Canadian Entomologist', url: doi('10.4039/ent91385-7'),
    found: 'Un prédateur ne peut pas capturer sans limite : manger prend du temps.',
    code: 'Toucher un poisson peut suffire à le capturer, sans temps de digestion.',
  },
  sursautAttaque: {
    label: 'Accélération finale',
    status: 'adapted',
    ref: 'Domenici & Blake 1997, Journal of Experimental Biology', url: doi('10.1242/jeb.200.8.1165'),
    found: 'Les poissons disposent d’un départ explosif, très bref, pour attaquer ou s’enfuir.',
    code: 'La vitesse augmente de 70 % à moins de 45 pixels de la proie, aussi longtemps que celle-ci reste à portée.',
  },
  motivationSatiete: {
    label: 'La faim fait chasser',
    status: 'adapted',
    ref: 'Beukema 1968, Behaviour', url: doi('10.1163/156853968x00018'),
    found: 'Une épinoche rassasiée chasse moins qu’une épinoche affamée.',
    code: 'L’envie de chasser croît en ligne droite avec le temps écoulé depuis le dernier repas.',
  },
  mortParFamine: {
    label: 'Mort de faim',
    status: 'adapted',
    ref: 'Lotka 1925 ; Volterra 1926', url: null,
    found: 'Sans proies, une population de prédateurs décline.',
    code: 'Chaque prédateur meurt après une durée fixe sans repas. Les équations d’origine décrivent des populations, pas des individus.',
  },
  poursuivre: {
    label: 'Poursuite',
    status: 'adapted',
    ref: 'Reynolds 1987, SIGGRAPH (agents qui se dirigent)', url: doi('10.1145/37402.37406'),
    found: null,
    code: 'L’agent se tourne vers la position actuelle de sa cible, sans anticiper sa course.',
  },
  interposition: {
    label: 'Le rond s’interpose',
    status: 'adapted',
    ref: 'Heider & Simmel 1944, American Journal of Psychology', url: doi('10.2307/1416950'),
    found: 'Devant un film de formes en mouvement, presque tous les spectateurs racontent une histoire de personnes, avec des intentions.',
    code: 'Le cercle vise le point entre les deux triangles. Dans le film, les trajets étaient dessinés à la main : cette règle est inventée pour provoquer la même impression.',
  },
  bousculadeContact: {
    label: 'Bousculade',
    status: 'adapted',
    ref: 'Heider & Simmel 1944, American Journal of Psychology', url: doi('10.2307/1416950'),
    found: 'Dans le film, les deux triangles se battent, et les spectateurs y voient de l’agressivité.',
    code: 'Le contact projette le fugitif, qui titube, puis le chasseur marque un temps. Le fugitif s’essouffle en fuyant, sinon il ne serait jamais rattrapé.',
  },
  rechercheRefuge: {
    label: 'Retour au refuge',
    status: 'adapted', ref: null, url: null, found: null,
    code: 'Sans chasseur à portée, le petit triangle rejoint le cercle de lumière. Règle de mise en scène.',
  },
  perceptionBord: {
    label: 'Bord perçu',
    status: 'adapted', ref: null, url: null, found: null,
    code: 'Les agents s’écartent du bord avant de le toucher, comme d’un mur.',
  },

  // ---------- Procédés techniques ----------
  contournementMur: {
    label: 'Contournement des murs',
    status: 'artifact',
    ref: 'Calcul : Sethian 1996, PNAS', url: doi('10.1073/pnas.93.4.1591'), found: null,
    code: 'Quand un mur cache sa cible, l’agent reçoit le plus court chemin calculé par l’ordinateur.',
  },
  evitementObstacle: {
    label: 'Recul devant un mur',
    status: 'artifact', ref: null, url: null, found: null,
    code: 'Une répulsion à courte distance évite de racler les murs.',
  },
  separationCorps: {
    label: 'Pas de superposition',
    status: 'artifact', ref: null, url: null, found: null,
    code: 'Deux agents qui se chevauchent sont écartés après coup.',
  },
  antiBlocage: {
    label: 'Pas de côté',
    status: 'artifact', ref: null, url: null, found: null,
    code: 'Un agent qui n’avance plus depuis deux secondes fait un court écart au hasard.',
  },
  porteRefuge: {
    label: 'Porte automatique',
    status: 'artifact', ref: null, url: null, found: null,
    code: 'La porte s’ouvre au fugitif si aucun chasseur n’est proche, puis se referme après 2,5 secondes. Le film de 1944 montrait aussi une maison avec une porte.',
  },
  rebondBord: {
    label: 'Rebond sur le bord',
    status: 'artifact', ref: null, url: null, found: null,
    code: 'L’agent repart comme une bille, et les coins le repoussent pour éviter les entassements. Aucun animal ne fait cela.',
  },
  murBord: {
    label: 'Bords fermés',
    status: 'artifact', ref: null, url: null, found: null,
    code: 'Les bords de l’écran repoussent les piétons comme des murs.',
  },
  topologieTorique: {
    label: 'Monde sans bord',
    status: 'artifact',
    ref: 'Convention courante, par exemple Vicsek et al. 1995', url: doi('10.1103/physrevlett.75.1226'), found: null,
    code: 'Qui sort d’un côté réapparaît de l’autre. Les modélisateurs s’en servent pour étudier un groupe sans l’influence des murs.',
  },
};

export const STATUS_ORDER: PrimitiveStatus[] = ['established', 'adapted', 'artifact'];

export function statusMeta(status: PrimitiveStatus): { word: string; group: string; explain: string } {
  if (status === 'established') return { word: 'Découverte scientifique', group: 'Découvertes scientifiques', explain: 'La règle codée est celle d’une étude publiée.' };
  if (status === 'adapted') return { word: 'Adapté pour la simulation', group: 'Adaptations', explain: 'Souvent un phénomène réel, mais une règle simplifiée ou choisie par nous.' };
  return { word: 'Astuce technique', group: 'Astuces techniques', explain: 'Nécessaire à l’écran, sans prétention scientifique.' };
}

export interface ActiveContext {
  scenario: ScenarioId;
  boundaryMode: 'bounce' | 'perceive' | 'wrap';
  loomingMode: boolean;
  predationMode: boolean;
  popDynamicsMode: boolean;
  hasDoors: boolean;
}

// Règles réellement à l'œuvre dans la configuration courante.
export function activePrimitives(c: ActiveContext): string[] {
  const boundary = c.boundaryMode === 'wrap' ? 'topologieTorique' : c.scenario === 'foule' ? 'murBord' : c.boundaryMode === 'perceive' ? 'perceptionBord' : 'rebondBord';
  if (c.scenario === 'foule') return ['forceSociale', 'goulot', 'evitementAffluence', 'grilleDistanceSortie', 'sansIssue', ...(c.loomingMode ? ['alarmeFoule'] : []), boundary];
  const common = ['errance', 'contournementMur', 'evitementObstacle', 'separationCorps', 'antiBlocage', boundary];
  if (c.scenario === 'ants') {
    return ['suivreGradient', 'deposerTrace', 'memoireRoute', 'grilleDistanceNid', 'marquageExploration', 'explorationScout', 'odeurNourriture',
      'necrophorese', 'soinCouvain', 'roleStatique', 'defenseColonie', 'poursuivre', 'fuir', ...common];
  }
  const looming = c.loomingMode ? ['looming'] : [];
  if (c.scenario === 'poisson') {
    return ['cohesionBanc', ...looming, 'fuir', 'poursuivre', 'sursautAttaque',
      ...(c.predationMode ? ['predationContact', 'confusionPredateur', 'predationBordure'] : []),
      ...(c.popDynamicsMode ? ['naissanceProie', 'mortParFamine', 'motivationSatiete'] : []),
      ...common.filter((id) => id !== 'contournementMur')];
  }
  return ['interposition', 'bousculadeContact', 'poursuivre', 'fuir', 'rechercheRefuge', ...looming, 'sursautAttaque', ...(c.hasDoors ? ['porteRefuge'] : []), ...common];
}
