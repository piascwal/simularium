# Simularium

Un théâtre d'agents : des formes simples qui bougent selon des règles locales,
et qu'on regarde en train de composer — sans le vouloir — de la chasse, de la
panique, de la coopération ou de l'organisation collective.

Simularium n'est pas une seule simulation mais quatre, qui partagent le même
moteur :

- **Heider-Simmel** — la ré-interprétation de l'expérience de 1944 : on prête
  spontanément des intentions à de simples formes géométriques en mouvement.
- **Colonie de fourmis** — intelligence collective via phéromones, mémoire de
  route et division du travail (recrutement, exploration, nécrophorèse...).
- **Banc de poissons** — auto-organisation façon *boids* (cohésion,
  alignement, séparation) avec prédation et effet de confusion du prédateur.
- **Foule humaine** — modèle de force sociale de Helbing, Farkas & Vicsek
  (2000) : devant une porte étroite, se presser ne fait presque rien gagner.

## Le mélange science / jeu

Chaque comportement activable dans l'interface est répertorié comme une
« primitive » et étiqueté selon sa provenance :

- **Découverte scientifique** — la règle codée est celle d'une étude publiée,
  citée avec son lien (force sociale, réponse de Weber à une piste, fuite
  devant ce qui grossit...).
- **Adapté pour la simulation** — souvent un phénomène réel, mais une règle
  simplifiée ou choisie pour l'écran.
- **Astuce technique** — nécessaire au moteur (contournement des murs, bords...),
  sans prétention scientifique.

Le statut porte sur la règle codée, pas sur le phénomène qui l'inspire. Il
s'affiche en direct sous chaque sous-titre de la scène, dans la fiche d'un agent
observé, et dans le panneau « Comprendre », où chaque règle sépare ce qui a été
découvert de ce que fait réellement Simularium. Le catalogue est dans
`src/core/primitives.ts`.

## Utiliser Simularium

**En ligne : [piascwal.github.io/simularium](https://piascwal.github.io/simularium/)**

Ou en local :

```bash
npm install
npm run dev
```

## Installer comme app (PWA)

Le site en ligne est une PWA installable directement depuis le navigateur,
sans store ni APK : dans Chrome (Android) ou Safari (iOS), menu → « Ajouter
à l'écran d'accueil » / « Installer l'application ». Elle se lance ensuite
en plein écran avec sa propre icône, et reste utilisable hors-ligne
(service worker en cache-réseau-d'abord, `public/sw.js`) — l'app étant
100% statique, rien ne dépend d'un serveur au runtime.

## Version mobile (Android)

Le moteur ne touchant jamais le DOM directement (voir plus bas), l'appli
s'empaquette telle quelle via [Capacitor](https://capacitorjs.com/) :

```bash
npm run build:capacitor   # build web avec chemins relatifs (nécessaire hors navigateur)
npx cap sync android      # recopie les assets + synchronise le projet natif
npx cap open android      # ouvre le projet dans Android Studio
```

Compilation en ligne de commande vérifiée (`./gradlew assembleDebug`, APK généré) :
il faut un JDK **21** (le JBR fourni avec Android Studio est souvent plus
récent — 25 au moment de l'écriture — et n'est pas encore supporté par la
version de Gradle utilisée ici). Pointer `JAVA_HOME` dessus avant d'appeler
`gradlew`, ou laisser Android Studio gérer son propre JDK de build via
*Project Structure → Gradle JDK*.

`minSdkVersion` est fixé à 24 (Android 7.0, 2016), qui couvre déjà la quasi-
totalité des appareils actifs d'après les statistiques de distribution
Android — c'est indépendant du JDK utilisé pour compiler, qui ne fait que
déterminer l'outillage de build, pas la compatibilité de l'appli installée.

iOS demande un Mac (Xcode) : `npx cap add ios` n'a pas pu être tenté ici.

### Release signée (installation sans mode développeur)

Un APK debug ne s'installe pas sans le débogage USB activé sur le
téléphone. Pour un APK release signé — transférable par simple copie de
fichier (USB/MTP) et installable via le gestionnaire de fichiers, sans
jamais activer les options développeur :

```bash
JAVA_HOME="<jdk21>" ./gradlew assembleRelease
```

nécessite `android/keystore.properties` (non committé, voir
`android/.gitignore`) pointant vers un keystore local, généré une fois via
`keytool -genkeypair`. Sans ce fichier, `assembleRelease` produit un APK
non signé, inutilisable tel quel. **À conserver précieusement** : perdre ce
keystore empêche de mettre à jour l'app en place sur un appareil (Android
exige la même signature pour accepter une mise à jour).

## Architecture

Le monolithe d'origine est découpé en trois couches :

- **`src/core/`** — moteur de simulation pur, aucune dépendance au DOM
  (agents, scénarios, grilles de phéromones/Conway, champs de distances...).
  `behaviors/` contient les deux comportements les plus riches : le butinage
  (`forager.ts`) et la foule (`crowd.ts`).
  C'est cette propriété qui permet à Capacitor de réutiliser le même code
  sans changement.
- **`src/render/`** — dessin sur le `<canvas>`, lecture seule vis-à-vis de
  l'état. Chaque scénario a sa scène : palette (`themes.ts`), décor
  (`backdrop.ts`) et silhouettes (`sprites.ts`). Les formes de Heider-Simmel
  restent volontairement nues, sans yeux ni membres : c'est à l'observateur
  de leur prêter une intention.
- **`src/ui/`** — logique d'interface (sliders, inspecteur, statistiques,
  boucle d'animation), accueil animé (`home.ts`) et sous-titres
  (`narration.ts`) qui opposent en direct ce qu'on croit voir et la règle qui
  le produit.
- **`src/main.ts`** — bootstrap et câblage DOM (événements, sélection
  d'éléments) ; ce qui reste du monofichier d'origine, réduit à la colle
  entre les trois couches ci-dessus.

Le projet est en TypeScript strict partout, `main.ts` compris
(`npm run typecheck`). `npm test` fait tourner les simulations sans navigateur et
vérifie leurs comportements visibles : nourriture rapportée malgré des murs, salle
évacuée, alarme contournée...

## Licence

Apache License 2.0 — voir [LICENSE](LICENSE).
