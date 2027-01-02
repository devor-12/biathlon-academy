# 🎿 Biathlon Academy

**Biathlon Academy** est un jeu de management de biathlon multijoueur (et contre l'IA) : dirigez un club de biathlon, recrutez et formez vos athlètes, signez des sponsors, construisez votre academy, et vivez vos courses en **3D en direct** sur des circuits en boucles avec pente, vent, énergie, aspiration, contrôle d'effort et boucles de pénalité. Le monde actuel est **100 % masculin** : tous les athlètes et jeunes de l'academy sont des hommes.

Le jeu est entièrement en français, servi par un serveur Node.js unique (REST + Socket.IO + SQLite) et un client React/Vite/Three.js. Il est pensé pour être déployé derrière Caddy sur le réseau Docker `cognixia-games`.

---

## Sommaire

- [Fonctionnalités](#fonctionnalités)
- [Règles du jeu](#règles-du-jeu)
- [La course en direct 3D](#la-course-en-direct-3d)
- [Stack technique](#stack-technique)
- [Démarrage local](#démarrage-local)
- [Tests](#tests)
- [Déploiement Docker + Caddy](#déploiement-docker--caddy)
- [Variables d'environnement](#variables-denvironnement)
- [API & Socket.IO](#api--socketio)
- [Structure du projet](#structure-du-projet)

---

## Fonctionnalités

- **Monde généré 100 % masculin** : 10 pays (France, Allemagne, Norvège, Suède, Italie, Tchéquie, États-Unis, Finlande, Suisse et Slovénie) × 3 divisions × 20 clubs = **600 clubs**. La génération suit la hiérarchie masculine IBU 2025–2026 ; les parties existantes reçoivent automatiquement les nations absentes.
- **Choix de club** : notes des titulaires et des biathlètes, effectifs consultables, filtre des qualifiés aux Mondiaux et recommandation du meilleur club libre. Les meilleurs effectifs de D1 représentent leur pays dès la première saison, puis les champions nationaux précédents prennent le relais. Les jeunes d'académie progressent en qualité et en potentiel avec les installations et leur pays d'origine : [équilibrage des nations et de la formation](docs/nations.md).
- **Multijoueur** : connexion avec un mot de passe maître + nom de manager, création d'une partie, partage d'un code à 6 caractères, choix d'un club libre. Tous les clubs non pris sont dirigés par l'IA.
- **Saison complète** : **24 étapes nationales et 8 étapes des Mondiaux sur 16 semaines**, avec 8 étapes de chaque catégorie nationale (points ×1 / ×2 / ×3), inscriptions d'équipe et d'athlètes, classements, montées/descentes et palmarès. Les créneaux des Mondiaux servent au repos pour les clubs non qualifiés.
- **5 formats de course** : sprint, poursuite, individuel, mass start et relais (4 relayeurs), sur des **circuits en boucles fermées** (arrivée à la même altitude que le départ de chaque boucle) avec un pas de tir par boucle et les distances officielles (sprint 10 km / 2 boucles, poursuite 12,5 km / 4 boucles, individuel 20 km / 4 boucles, mass start 15 km / 4 boucles, relais 4 × 7,5 km / 2 boucles par relayeur). Sprint et individuel se courent en **départs échelonnés** (classement au temps total écoulé depuis le départ individuel, temps intermédiaires à chaque pas de tir) ; poursuite, mass start et relais partent en peloton. Chaque étape se termine par un mass start (30 meilleurs de l'étape) ; la poursuite suit un sprint de la même étape avec départs décalés selon les temps du sprint ; le relais est optionnel selon la catégorie. Une cible manquée impose de skier une **boucle de pénalité de 150 m** (sprint, poursuite, mass start, relais), ou **60 s de pénalité** en individuel.
- **Course 3D en direct** : scène Three.js avec circuit en anneaux et relief aux **pentes adoucies** (montées et descentes moins raides, plus courtes), **tous les pas de tir de l'étape matérialisés dans la scène** (2 pour un sprint ou un relais par relayeur, 4 pour poursuite/individuel/mass start, 8 en relais complet) avec **animation de tir** (athlètes installés à leur poste, positions couchée/debout, carabine, recul, flash de bouche et retour visuel sur les cibles touchées/manquées), **portiques d'entrée et de sortie du pas de tir clairement matérialisés** (bande au sol, chevrons, anneau d'impact et libellés), mise en évidence du pas de tir actif et **boucle de pénalité très lisible** (ruban orange bordé, ligne centrale, balises et cadrage caméra dédié, y compris sur mobile), sapins, montagnes, skieurs animés, **rang affiché sur chaque skieur et dans le classement**, caméras poursuite, rapprochée ou vue globale, **fiche athlète de course repliable** (attributs, forme, fatigue et contrôles, sans âge, valeur, salaire, contrat, note, potentiel, moral, statistiques ni traits), **contrôle d'effort** (un curseur, ou deux curseurs min/max en course de peloton), **rapidité de tir manuelle/automatique** avec accès direct `🎯 Tir` sur mobile, **vitesse de diffusion ×1/×2/×4/×8/×16**, **départs échelonnés dans un ordre aléatoire**, chronos au format `hh:mm:ss.d` (**au 1/10 de seconde**) et **écarts au 1/10**, **simulation de tir en temps réel** (cibles progressives de l'athlète suivi et panneau desktop en bas à droite montrant les noms et les cibles de tous les tireurs), temps intermédiaires classés, conditions météo (vent, température, neige), aspiration et **passages de relais clairement signalés en 3D et à l'écran**. Les panneaux (HUD, fiche athlète, caméras, classement, fil de course) sont **ouvrables/fermables**, la fiche mobile compacte garde les curseurs d'effort et de tir visibles, et la scène reste lisible sur mobile. En cas de coupure réseau ou de retour d'arrière-plan, le client se reconnecte, rejoint la room de la partie et resynchronise la course sans la figer ; quitter puis rouvrir la course en direct reprend l'état serveur en cours.
- **Passage automatique à l'étape suivante** dès que toutes les courses des ligues humaines de l'étape sont terminées : les autres ligues sont simulées automatiquement et les athlètes humains sont mis à jour, sans clic supplémentaire (un bouton de secours reste disponible pour le créateur si nécessaire).
- **Gestion complète du club** : effectif détaillé, **fenêtre d'inscription affichant forme, fatigue, confiance courte et longue pour chaque athlète ainsi que la fiche complète de l'athlète sélectionné**, attributs cachés des jeunes, confiance, forme, fatigue, **moral individuel lié au statut (meneur, cadre, rotation, espoir), au temps de jeu et aux sites préférés**, **espace entraînement avec suivi d'évolution** (graphique de progression, deltas de caractéristiques et historique des points de contrôle), **plans d'entraînement individuels** (intensité et axe : équilibré, vitesse, endurance, tir, récupération) séparés des infrastructures (5 bâtiments × 5 niveaux aux **coûts exponentiels ×2**), academy de jeunes (détection, recrutement, promotion), sponsors avec partie fixe + primes, transferts (agents libres, clubs IA et clubs humains) avec **liste des transferts accessible toute la saison**, salaires mensuels, primes de course, conservation de fin de saison.
- **Interface responsive** en thème « nuit alpine » : la barre de menu (en-tête et onglets des sections) reste toujours visible en haut de l'écran.

---

## Règles du jeu

### Clubs et divisions

Chaque pays possède 3 divisions de 20 clubs :

| Division | Effectif pro | Titulaires par course | Relais |
| --- | --- | --- | --- |
| Division 1 | 8 à 10 athlètes | 5 | 4 |
| Division 2 | 6 à 8 athlètes | 4 | 4 |
| Division 3 | 4 à 6 athlètes | 3 | 4 |

- En fin de saison : les **3 premiers** de chaque division montent, les **3 derniers** descendent (sauf D1 en haut et D3 en bas).
- Les athlètes « academy » ne comptent pas dans l'effectif professionnel tant qu'ils ne sont pas promus.
- **Maximum 2 athlètes étrangers** par club (un athlète est étranger s'il ne possède pas la nationalité du pays de votre club).

### Athlètes

Chaque athlète possède 11 caractéristiques : **sprint, endurance, vitesse, puissance, aspiration, mental, récupération, précision couché, précision debout, vitesse de tir couché, vitesse de tir debout**, ainsi que :

- des **potentiels** par caractéristique (visibles pour vos athlètes, partiellement estimés pour les autres) ;
- un **âge d'or** et un **âge de déclin** cachés : la progression ralentit puis s'inverse avec l'âge ;
- une **course préférée** (format de course : +2 dans toutes les caractéristiques pures et +5 de confiance sur ce format) ;
- un **site préféré** (lieu de course, par exemple Annecy) qui apporte un bonus de performance et de confiance sur cette étape ;
- des **traits de personnalité / mentalité** (professionnel, jovial, positif, négatif, morose, gagneur, leader, travailleur, irrégulier, stable) qui influencent le moral, le développement ou le comportement en course et en groupe ;
- un **statut d'équipe** (meneur, cadre, rotation, espoir) qui détermine le nombre de courses attendu et son impact sur le moral ;
- des états fluctuants : **forme**, **fatigue**, **moral** (personnalité, résultats, sites préférés et temps de jeu par rapport au statut), **confiance courte** (course à course), **confiance longue** (saison), **confiance en l'équipe**.

Tous les athlètes générés (clubs, agents libres et prospects de l'academy) sont des hommes.

Les athlètes progressent chaque semaine selon leur **plan d'entraînement individuel** (intensité et axe de travail), les infrastructures du club et le fait d'avoir couru ou non. La caractéristique **récupération** et le repos réduisent la fatigue accumulée ; la confiance et la fatigue évoluent progressivement (impact modéré des résultats course par course) et le moral évolue plus lentement selon les résultats, les sites préférés et le volume de courses par rapport au statut de l'athlète.

La **participation à une étape** est prise en compte pour tout l'effectif professionnel :
- un athlète **amené à l'étape mais laissé au repos** voit son moral baisser, plus fortement pour un cadre ou un meneur que pour un espoir, sans gagner de récupération supplémentaire ;
- un athlète **resté à la maison** bénéficie d'une petite récupération supplémentaire et d'une variation de moral selon son statut (valorisé pour un espoir, déçu pour un meneur) ;
- ces effets sont appliqués une seule fois par étape, après les courses.

### Sponsors

- Les sponsors se signent à la **pré-saison** ou à l'**intersaison** : montant fixe annuel versé à la signature + primes par victoire, podium et point marqué.
- À la création d'une partie, le meilleur sponsor est automatiquement signé pour toutes les équipes.
- En fin de saison, les sponsors sont remis à zéro : les clubs IA signent automatiquement, les managers humains choisissent leur offre (ou reçoivent la meilleure automatiquement au démarrage de la saison suivante).

### Transferts et marché

- En **pré-saison** et à l'**intersaison**, tout le marché est ouvert.
- **Pendant la saison**, un club peut placer ses propres professionnels sur la **liste des transferts** : l'athlète reste dans l'effectif mais **ne compte plus dans l'effectif actif**, ce qui libère immédiatement une place (promotion d'un jeune, signature d'un autre athlète listé). Les clubs IA listent aussi des athlètes et peuvent transmettre des offres dès qu'un athlète humain est listé. Seuls les athlètes listés (ou agents libres hors saison) peuvent être recrutés pendant la saison.
- Chaque athlète a une **valeur d'achat** et un **salaire mensuel** (versés après les étapes 10, 20 et 30).
- Un club ne peut pas vendre en dessous de la valeur de l'athlète. Les clubs IA demandent une prime de 20 % pour leurs deux joueurs les plus précieux et refusent de vendre s'ils passeraient sous l'effectif minimum de leur division.
- Les offres aux clubs humains sont mises en attente ; le vendeur les accepte ou les refuse depuis l'onglet Transferts. En cas de vente, l'effectif du vendeur ne peut pas passer sous le minimum de sa division.
- Les frais de signature et les salaires sont débités du budget ; les primes de course, les revenus de transferts et les sponsors l'alimentent.
- Le **créateur d'une partie** peut la supprimer définitivement depuis le salon (bouton 🗑 Supprimer) : toutes ses équipes, athlètes, courses et historiques sont effacés et les joueurs connectés sont renvoyés au salon.

### Fin de saison et conservation

- À l'intersaison, chaque athlète professionnel doit être **conservé** en payant une prime de **6 % de sa valeur** (paramétrée par `RETENTION_RATE` côté moteur). Les athlètes non conservés sont libérés et rejoignent le marché des agents libres.
- Seuls les athlètes que vous avez les moyens de conserver peuvent être retenus : un budget insuffisant bloque la conservation.
- L'effectif et la limite d'étrangers sont vérifiés avant chaque début de saison ; un effectif non conforme empêche le démarrage de la saison suivante.

### Infrastructures et academy

Cinq infrastructures, jusqu'au niveau 5, avec un coût **exponentiel** (`coût de base × 2^(niveau actuel)`, multiplicateur `FACILITY_COST_MULTIPLIER = 2`) :

- **Centre d'entraînement** : +12 % de progression des caractéristiques par niveau.
- **Pas de tir** : +20 % de progression de la précision et de la vitesse de tir par niveau.
- **Salle de musculation** : +20 % de progression de la vitesse, du sprint et de la puissance par niveau.
- **Centre de récupération** : réduit la fatigue hebdomadaire et améliore la forme.
- **Academy** (niveau 1 à 5) : détecte et forme des jeunes (16-18 ans), capacité `2 + 2 × niveau`. Les meilleurs potentiels du niveau 1 dépassent légèrement les meilleurs professionnels de D3 ; ceux du niveau 5 peuvent atteindre le sommet de la D1. Les jeunes progressent chaque semaine ; à 20 ans ils peuvent être promus en équipe première s'il reste une place, sinon ils quittent le club à 21 ans. Recruter un jeune coûte 30 000 €.

Les **plans d'entraînement individuels** se gèrent dans l'onglet **Entraînement**, séparé des infrastructures : chaque athlète choisit son intensité (léger, normal, intense) et son axe de travail (équilibré, vitesse & puissance, endurance & aspiration, tir, récupération). La progression hebdomadaire combine ce plan, les infrastructures et la participation aux courses ; la fatigue se gère par le repos (plan récupération, intensité légère) et la caractéristique récupération. Le même espace affiche l'**évolution de l'athlète** : courbe de note/forme/fatigue/moral, deltas par caractéristique et historique des points de contrôle (début de saison, courses, développement hebdomadaire, bilan de saison).

### Calendrier et points

- **30 étapes sur 15 semaines** (2 étapes par semaine, sans jamais chevaucher deux semaines), réparties en 3 catégories : 10 étapes de catégorie 1 (4 courses individuelles + relais optionnel, points ×3, sites les plus prestigieux), 10 de catégorie 2 (3 courses individuelles + relais optionnel, points ×2) et 10 de catégorie 3 (2 courses individuelles sans relais, points ×1).
- Chaque étape se déroule sur une date précise et un site ; les équipes s'inscrivent ou non à une étape avec **autant de professionnels éligibles qu'elles le souhaitent**, jusqu'au premier départ de l'étape (liste vide = forfait). Les quotas **D1 5, D2 4, D3 3** s'appliquent aux départs de chaque course individuelle, y compris au mass start ; un relais comporte quatre athlètes. Seuls les athlètes inscrits peuvent courir, avec des compositions différentes d'une course à l'autre.
- Le programme inclut sprint, poursuite (uniquement après un sprint de la même étape, temps du sprint et écarts de départ), individuel, mass start (dernière course individuelle de l'étape, rassemblant les 30 meilleurs de l'étape) et relais (4 relayeurs, catégories 1 et 2 uniquement).
- Les primes et les points dépendent du format, du classement et de la catégorie de l'étape. Les classements individuels détaillés et la fiche athlète déclinent le classement général par **format** : sprint, poursuite, individuel et mass start, toutes catégories d'étape confondues.
- À l'ouverture du calendrier, le focus se place automatiquement sur la **prochaine course** (encadré et badge « Prochaine course ») ; un bouton **🎯 Prochaine course** permet d'y revenir à tout moment.
- **En relais, seules les équipes marquent des points** au classement : les relayeurs ne reçoivent aucun point individuel (`season_points`/`career_points` inchangés), mais la course compte bien pour leur fatigue, leur forme et leur moral.

---

## La course en direct 3D

Depuis le tableau de bord ou le calendrier, lancez **▶ Courir en direct** sur une course de votre ligue (vous devez être le créateur de la partie ou appartenir à la ligue concernée).

- **Vue 3D Three.js** : ruban de piste coloré par type de terrain (montée, plat, descente, pas de tir), relief calculé à partir des pentes du parcours, portiques départ/arrivée, **un pas de tir distinct par tir du programme** (2 en sprint, 4 en poursuite/individuel/mass start, 8 en relais) avec postes, cibles, fanions et libellé propres, le pas de tir actif étant mis en évidence, sapins et montagnes. **Animation de tir** : à l'arrivée au poste, le skieur s'installe couché ou debout, sort sa carabine, vise vers les cibles, tire les 5 balles avec recul et flash de bouche ; chaque cible touchée se couche/verdit et chaque cible manquée reste rougeoyante. Les **entrées et sorties de pas de tir** sont signalées par des portiques colorés (ENTRÉE / SORTIE PAS DE TIR), des chevrons au sol et un anneau d'impact pulsant à chaque franchissement. Sur les formats à boucle, la **boucle de pénalité de 150 m** est matérialisée près du pas de tir par un large ruban orange bordé, une ligne centrale claire, des balises/fanions et un grand libellé ; quand l'athlète suivi est en pénalité, la caméra recadre toute la boucle (élargi en portrait mobile) pour qu'elle reste bien visible.
- **Rangs et temps cohérents** : chaque skieur porte un libellé `#rang · nom` dans la scène 3D, actualisé dès que le rang change, et le classement/HUD utilisent exactement le même rang issu du snapshot serveur (projection adaptée aux départs échelonnés et aux relais). Les temps sont affichés au 1/10 de seconde (`hh:mm:ss.d`) et les écarts au 1/10 près (`+1.4 s` minimum `+0.1 s`, `+m:ss.d`, `+h:mm:ss.d`). En sprint et individuel, l'ordre de départ est tiré au sort de façon déterministe par course ; les temps intermédiaires à chaque pas de tir sont classés avec leur écart.
- **Relais lisibles** : zone d'échange et anneau animé au passage de relais en 3D, bandeau « 🤝 Passage de relais » avec relayeur sortant/entrant, fil de course enrichi et indication du prochain relayeur dans le HUD et le classement ; la position de l'équipe suit son avancement réel sur le parcours (les relayeurs pas encore partis ne sont pas comptés).
- **Sélection et fiche athlète** : l'onglet `Mes athlètes` affiche tous vos engagés sans troncature ; l'onglet `Tous` permet de sélectionner n'importe quel concurrent (même adverse). Le panneau `📊 Caractéristiques` montre ses attributs, son état, ses traits et ses statistiques (les potentiels et le profil caché, dont le site préféré, restent réservés à vos propres athlètes). La sélection pilote la caméra, le HUD et, pour vos athlètes, les contrôles d'effort.
- **Caméras** : `🎥 Poursuite` suit le coureur sélectionné, `🔍 Rapprochée` offre un gros plan dynamique sur lui, `🗺️ Vue globale` montre l'ensemble du parcours.
- **HUD repliable** : classement, distance, tour/boucles, chrono `hh:mm:ss.d` (temps écoulé depuis son départ individuel en sprint/individuel, compte à rebours avant le départ), pente et type de terrain, énergie, vitesse, effort courant, rapidité de tir (manuelle/automatique), fautes, alerte de tir (couché/debout avec temps restant) accompagnée de la **simulation de tir en temps réel** de l'athlète sélectionné (5 cibles progressives touchées/manquées et compte à rebours), alerte de boucle de pénalité et **état d'aspiration** (skieur suivi et pourcentage d'énergie économisé). La barre supérieure propose les boutons de vitesse **×1 / ×2 / ×4 / ×8 / ×16** et, sur ordinateur, un petit **panneau de tirs en direct** en bas à droite affiche les athlètes actuellement au pas de tir avec leur nom et leurs 5 cibles.
- **Météo** : température, qualité de la neige, vent (direction et vitesse). Le vent et la pente influencent la vitesse et le tir.
- **Vitesse de ski** : sur le plat, sans vent, à 80 % d'effort et à état neutre (sans aspiration ni sprint final), une note de 50 donne 19 km/h et une note de 90 donne 27 km/h. L'interpolation est linéaire : `9 + 0,2 × note` en km/h à cet effort de référence. L'effort, la pente et les états de course modulent ensuite cette vitesse ; les écarts de niveau restent réduits en descente.
- **Aspiration** : un skieur qui se trouve à moins de 25 m derrière un autre skieur (d'avancement) bénéficie d'une aspiration d'autant plus forte qu'il est proche. L'aspiration réduit sa dépense d'énergie et le protège partiellement du vent de face ; son efficacité augmente avec la caractéristique **aspiration** de l'athlète. Le mode automatique en tient compte.
- **Curseur d'effort intégré à la fiche athlète** (30 % à 100 %) : pour les formats sans peloton (sprint, individuel), réglez un effort fixe pour l'un de **vos** athlètes. Plus l'effort est élevé, plus l'athlète avance vite… mais plus son énergie chute vite, et une énergie trop basse fait s'effondrer la vitesse.
- **Deux curseurs min/max en course de peloton** (poursuite, mass start, relais) : l'athlète reste dans la plage choisie et cale son effort pour rester dans les skis du skieur devant (gap cible ≈ 5 m, suivi jusqu'à 100 m) afin de profiter de l'aspiration. Sans skieur devant, il tient l'effort minimum. Le mode **Automatique** laisse l'athlète gérer son effort. En relais, effort et fatigue s'adaptent à la longueur totale de l'épreuve (4 × 7,5 km). (Les gestionnaires de l'athlète envoient les consignes en direct via Socket.IO ; les autres spectateurs regardent la course.)
- **Rapidité de tir** : un curseur (0-100) ou le mode **Automatique** permet à chaque athlète de gérer son rythme de tir pendant les passages au pas de tir. Le temps de passage est réaliste et individualisé : installation au poste, puis **4 intervalles entre les 5 balles** (≈ 1,6 à 7,4 s par balle selon la vitesse de tir couché/debout de l'athlète, sa rapidité choisie et sa fatigue), puis sortie du pas de tir. Sur mobile, le bouton `🎯 Tir` du HUD ouvre la fiche et amène directement le curseur de rapidité de tir à l'écran ; la fiche compacte affiche les curseurs d'effort et de tir sans débordement horizontal.
- **Vitesse de diffusion** : ×1, ×2, ×4, ×8 ou ×16. En direct, le pas de simulation de 5 s est subdivisé en **pas de 0,5 s (1/10)** : un tick de 200 ms avance de `0,5 × vitesse` s de course (×1 = 2,5× temps réel, ce qui laisse le temps d'observer le pas de tir ; ×16 = 40× temps réel). Les épreuves instantanées conservent le pas de 5 s (25×).
- **Fiche athlète en course** : seules les informations utiles à la course (nom, drapeau, statut, attributs, forme, fatigue, confiances) sont visibles ; âge, valeur, salaire, contrat, note globale, potentiels, moral, statistiques de saison/carrière, traits et profil caché sont masqués.
- **Temps intermédiaires** : à chaque passage au pas de tir, un temps de passage et un temps de tour sont enregistrés, affichés dans la fiche athlète, dans le fil de course et dans les résultats.
- **Fil de la course repliable** : départs, entrées et sorties du pas de tir, tirs (5 cibles par passage, boucle de pénalité ou +60 s en individuel), temps intermédiaires, boucles de pénalité, passages de relais et arrivées en temps réel.
- **Panneaux repliables** : HUD, fiche athlète/effort, contrôle des caméras, classement et fil de course peuvent être repliés/dépliés individuellement (repliés par défaut sur petit écran) pour dégager la piste. Les inscriptions à une étape affichent pour chaque athlète sa forme, sa fatigue, ses confiances courte et longue, et la fiche détaillée de l'athlète sélectionné (caractéristiques, état/moral, profil caché et traits).
- **Reprise robuste** : après une reconnexion Socket.IO, un passage en arrière-plan ou une sortie/ré-entrée dans la course, le client rejoint à nouveau la room de la partie et resynchronise le snapshot REST sans consommer les événements en attente ; la course et les skieurs continuent d'avancer au lieu de rester figés.
- **Fin de course** : podium et accès direct au résultat complet (classement individuel ou relais, temps intermédiaires, classement par équipe de la course, primes, points).

La course en direct avance par défaut à 2,5× la vitesse réelle (un tick toutes les 200 ms = un pas de course de 0,5 s, soit 1/10 du pas de simulation de 5 s), avec un réglage ×1/×2/×4/×8/×16 côté serveur ; un sprint demande alors plusieurs minutes à ×1 et environ 1 min 30 à 2 min en ×16 selon les départs échelonnés et les boucles de pénalité. Les temps de passage exacts (arrivées, pas de tir, relais) sont calculés à l'instant continu où ils surviennent, pas à la tranche de pas. Les skieurs parcourent réellement le circuit (une boucle = un tir, dernier pas de tir suivi d'une approche plate d'au moins 1 km avant l'arrivée), et les fautes hors individuel se paient en skiant une boucle de 150 m près du pas de tir (temps de parcours réel, aucun temps ajouté).

---

## Stack technique

- **Serveur** : Node.js 22, Express, Socket.IO, better-sqlite3 (SQLite en mode WAL, fichier `DATA_DIR/biathlon.db`).
- **Moteur** : génération de monde déterministe par seed, moteur de course pas-à-pas (RNG sans état partagé), développement des athlètes, sponsoring, transferts, academy.
- **Client** : React 18, Vite 6, TypeScript, Three.js (sans bibliothèque 3D additionnelle).
- **Déploiement** : Docker multi-étapes, docker-compose, Caddy.

---

## Démarrage local

Prérequis : **Node.js ≥ 20** (Node 22 recommandé) et npm.

```bash
# 1) Dépendances serveur + client
npm install
npm --prefix client install

# 2) Variables d'environnement
cp .env.example .env
# éditez .env : MASTER_PASSWORD=..., PORT=4500, DATA_DIR=./data

# 3) Compilation du client
npm run build          # génère client/dist

# 4) Lancement du serveur (sert l'API et le client compilé)
npm start              # http://localhost:4500
```

Le serveur sert automatiquement le client compilé depuis `server/public` (utilisé par Docker) ou `client/dist` (build local). Sans build, la racine renvoie un simple message invitant à lancer `npm run build`.

### Développement avec rechargement à chaud

```bash
# Terminal 1 : serveur API + Socket.IO sur le port 4500
npm run dev:server

# Terminal 2 : client Vite sur le port 5173 (proxy /api et /socket.io vers 4500)
npm run dev:client
```

### Connexion

1. Ouvrez l'application, saisissez un **nom de manager** et le **mot de passe maître** (`MASTER_PASSWORD`).
2. Créez une partie dans le salon, ou rejoignez une partie avec son code à 6 caractères.
3. Choisissez un club libre, préparez votre effectif, votre sponsor et vos infrastructures, puis démarrez la saison (créateur de la partie).

> En l'absence de `MASTER_PASSWORD`, le serveur utilise `biathlon` par défaut (pratique pour un essai local). **Définissez toujours un mot de passe fort en production.**

---

## Tests

Le moteur et l'API disposent de tests de bout en bout :

```bash
npm test
```

Ce test vérifie la génération du monde, les règles d'effectif et d'étrangers, les sponsors, une saison complète (30 étapes sur 15 semaines, 3 catégories, ~900 courses), les inscriptions, les plans d'entraînement individuels, le moral et la récupération, les sites préférés, la poursuite et le mass start, les circuits en boucles avec un tir par boucle et distances officielles, les départs échelonnés et temps intermédiaires, le modèle de tir réaliste et les chronos au 1/10, les boucles de pénalité (et les 60 s en individuel), l'intersaison, la validation des effectifs, la saison 2, les salaires, les primes, les montées/descentes, les résultats de course, les points d'équipe uniquement en relais, la lenteur du moral et les effets de participation à l'étape (amené au repos / resté à la maison), la stabilité de la projection de rang, la cohérence des rangs en relais et les événements de passage de relais enrichis.

Le dépôt est également validé par un test d'API HTTP + Socket.IO couvrant l'authentification, la création/rejoint de partie, le choix d'équipe, l'academy, les infrastructures à coût exponentiel, les inscriptions et l'entraînement individuel, le marché (agents libres, clubs IA, offres entre humains, liste des transferts de mi-saison), les alignements automatiques, une course en direct avec départs échelonnés aléatoires, temps intermédiaires, entrées/sorties de pas de tir, snapshots non destructifs, curseurs d'effort et de rapidité de tir, vitesses ×1/×2/×4/×8/×16, chronos au 1/10 et modèle de tir réaliste, une course instantanée, l'historique d'évolution, l'avancement automatique des étapes, la suppression de partie et l'intersaison ; ainsi que par des tests navigateur (Playwright) couvrant l'interface desktop et mobile : onglet Entraînement et graphique d'évolution, inscription aux étapes avec statistiques et fiche athlète, course 3D en direct avec tous les pas de tir, animation de tir, portiques d'entrée/sortie, boucle de pénalité, rangs, vitesse, fiche de course masquée, toast d'avancement automatique, sélection d'athlètes, panneaux repliables, caméras, temps intermédiaires, curseurs min/max, curseurs de tir mobiles, reconnexion/reprise de course et passages de relais en relais.

---

## Déploiement Docker + Caddy

Le dépôt fournit :

- `Dockerfile` : build multi-étapes (client Vite → dépendances serveur → image d'exécution Node 22, utilisateur non-root, healthcheck, volume `/data`) ;
- `docker-compose.yml` : service `biathlon-academy` attaché au réseau externe `cognixia-games`, volume persistant `biathlon-data` pour `/data` ;
- `Caddyfile` : configuration du virtualhost pour Caddy.

```caddyfile
biathlon-academy.cognixia.fr {
    import cognixia_common
    header -Server
    reverse_proxy biathlon-academy:4500 {
        flush_interval -1
        header_up X-Real-IP {remote_host}
    }
}
```

### Mise en service

```bash
# 1) Mot de passe maître dans un fichier .env à côté du compose
cp .env.example .env
# éditez .env → MASTER_PASSWORD=un-mot-de-passe-solide

# 2) Réseau partagé avec Caddy (s'il n'existe pas déjà)
docker network create cognixia-games

# 3) Construction et démarrage
docker compose up -d --build

# 4) Vérifications
docker compose ps
docker compose logs -f biathlon-academy
curl http://biathlon-academy:4500/api/meta   # depuis un conteneur du réseau
```

Le conteneur n'expose aucun port vers l'hôte : Caddy joint `biathlon-academy:4500` via le réseau `cognixia-games`. Sur le serveur Caddy, ajoutez le bloc `biathlon-academy.cognixia.fr` (fichier `Caddyfile` fourni) dans votre configuration Caddy, puis rechargez Caddy. Caddy doit lui-même être attaché au réseau `cognixia-games`.

Pour un essai local sans Caddy, décommentez la section `ports:` du service dans `docker-compose.yml` :

```yaml
    ports:
      - "4500:4500"
```

### Données et sauvegarde

Toutes les données (utilisateurs, parties, athlètes, résultats, palmarès) sont stockées dans le volume Docker `biathlon-data`, monté sur `/data` (`/data/biathlon.db`). Pour sauvegarder :

```bash
docker run --rm -v biathlon-academy_biathlon-data:/data -v "$PWD":/backup alpine \
  sh -c "cp /data/biathlon.db /backup/biathlon-$(date +%F).db"
```

(adaptez le nom du volume si votre projet Compose porte un autre nom).

---

## Variables d'environnement

| Variable | Défaut | Description |
| --- | --- | --- |
| `MASTER_PASSWORD` | `biathlon` | Mot de passe maître exigé pour se connecter (et créer un compte manager). **Obligatoire via `.env` avec Docker Compose.** |
| `PORT` | `4500` | Port d'écoute HTTP/Socket.IO du serveur. |
| `DATA_DIR` | `./data` (local) / `/data` (Docker) | Dossier du fichier SQLite `biathlon.db`. |
| `NODE_ENV` | `production` dans l'image | Environnement Node. |

---

## API & Socket.IO

Toutes les routes `/api/*` (sauf `/api/meta` et `/api/auth/login`) attendent l'en-tête `Authorization: Bearer <token>`. Les erreurs métier renvoient `{ "error": "message" }` avec un code 400 (ou 401/403/404).

### Authentification et parties

| Méthode | Route | Rôle |
| --- | --- | --- |
| `GET` | `/api/meta` | Données statiques (pays, divisions, attributs, types de course, traits, infrastructures, barème de points…). |
| `POST` | `/api/auth/login` | `{ name, password }` → `{ token, user }`. Crée le manager s'il n'existe pas. |
| `GET` | `/api/games` | Liste des parties avec joueurs, phase, équipe du manager. |
| `POST` | `/api/games` | Crée une partie (génère 600 clubs répartis entre dix nations). |
| `GET` | `/api/games/:id/teams` | Clubs, niveaux des effectifs, trois meilleurs coureurs, qualification mondiale et club libre recommandé. |
| `GET` | `/api/games/:id/teams/:teamId/roster` | Effectif professionnel public avec âge et notes globale, de ski et de tir. |
| `POST` | `/api/games/join` | Rejoint une partie par `{ code }`. |
| `GET` | `/api/games/:id/state` | État complet pour le manager : équipe, effectif, calendrier, classement, sponsors, offres, actualités, academy, palmarès, historique d'entraînement (`trainingHistory`). |
| `DELETE` | `/api/games/:id` | Supprime définitivement la partie (créateur uniquement) et toutes ses données ; diffuse `game:deleted`. |
| `POST` | `/api/games/:id/claim` | `{ teamId }` : prend les rênes d'un club libre. |
| `POST` | `/api/games/:id/ai` | Confie les clubs libres à l'IA (créateur). |

### Gestion du club

| Méthode | Route | Rôle |
| --- | --- | --- |
| `POST` | `/api/games/:id/advance` | `{ action: 'startSeason' \| 'simulateEvent' }` (créateur) : démarre la saison ou simule l'étape en cours. |
| `POST` | `/api/games/:id/lineup` | `{ raceId, athleteIds, tactic }` : enregistre un alignement parmi les athlètes inscrits à l'étape (mass start automatique, poursuite après sprint). |
| `POST` | `/api/games/:id/lineup/auto` | `{ raceId, tactic }` : sélection automatique des titulaires. |
| `POST` | `/api/games/:id/facilities/upgrade` | `{ key }` : améliore une infrastructure. |
| `POST` | `/api/games/:id/academy/recruit` | Recrute un jeune à l'academy (30 000 €). |
| `POST` | `/api/games/:id/academy/promote` | `{ athleteId }` : promeut un jeune en équipe professionnelle. |
| `POST` | `/api/games/:id/training` | `{ athleteId, intensity, focus }` ou `{ athletes: [...] }` : plan d'entraînement individuel (intensité 0/1/2, axe `equilibre`/`vitesse`/`endurance`/`tir`/`recuperation`). |
| `GET` | `/api/games/:id/athletes/:athleteId/history` | Historique d'évolution détaillé d'un athlète de son effectif (160 derniers points de contrôle). |
| `POST` | `/api/games/:id/registration` | `{ eventIndex, athleteIds }` : inscrit l'équipe (tous ses professionnels éligibles, sans quota d'étape) à une étape, jusqu'à son premier départ. |
| `POST` | `/api/games/:id/sponsor` | `{ offerId? }` : signe un sponsor. |
| `POST` | `/api/games/:id/retain` | `{ athleteId }` : conserve un athlète à l'intersaison (6 % de sa valeur). |
| `POST` | `/api/games/:id/release` | `{ athleteId }` : libère un athlète à l'intersaison. |
| `GET` | `/api/games/:id/market` | Marché : filtres `country`, `division`, `q`, `free`, `foreign`, `sort`, `page`. Pendant la saison, seuls les athlètes listés sont renvoyés. |
| `POST` | `/api/games/:id/market/list` | `{ athleteId }` : place un athlète de son effectif sur la liste des transferts (libère une place active ; offre IA possible en saison). |
| `POST` | `/api/games/:id/market/unlist` | `{ athleteId }` : retire un athlète de la liste des transferts (refusé si l'effectif actif est plein). |
| `POST` | `/api/games/:id/market/offer` | `{ athleteId, amount }` : offre de transfert (signature immédiate, offre en attente ou acceptation IA ; en saison, athlète listé uniquement). |
| `POST` | `/api/games/:id/offers/:offerId/respond` | `{ accept }` : réponse du vendeur à une offre. |
| `GET` | `/api/games/:id/standings` | Classement d'une ligue (`country`, `division`). |
| `GET` | `/api/games/:id/scorers` | Classement individuel général ou par `type` (`sprint`, `pursuit`, `individual`, `mass`), avec `competition=classic\|world`, `country`, `division`. |
| `GET` | `/api/games/:id` | Résumé d'une partie. |
| `GET` | `/api/me` | Manager connecté et ses parties. |

### Courses

| Méthode | Route | Rôle |
| --- | --- | --- |
| `GET` | `/api/races/:raceId` | Détail de la course (avec `gameId` pour rejoindre la room). Si elle est en direct : `liveInfo { t, snap, entrants, course, type, speed }`, le snapshot de lecture étant non destructif (les événements en attente restent diffusés au tick suivant). Sinon `rawResults` si terminée. |
| `POST` | `/api/races/:raceId/start` | `{ mode: 'live' \| 'instant' }` : lance la course en direct ou la simule immédiatement (renvoie `advancement` si l'étape a été avancée automatiquement). |
| `POST` | `/api/races/:raceId/speed` | `{ speed: 1 \| 2 \| 4 \| 8 \| 16 }` (ou `multiplier`) : règle la vitesse de diffusion d'une course en direct. |

Le snapshot compact d'une course (`snap.r`) contient un tableau par coureur :
`[key, dist, speed, energy, effort, flags, rangeLeft, misses, rank, finishTime, leg, started, rangeTotal, draft, draftBy]`.
`flags` est un masque binaire : `1` = au pas de tir, `2` = arrivé, `4` = relais terminé pour ce relayeur, `8` = en boucle de pénalité (dans ce cas `rangeLeft` et `rangeTotal` expriment la distance restante/totale de pénalité en mètres, et `dist` reste au pas de tir). Pendant un tir, `rangeLeft`/`rangeTotal` sont le temps restant/total de tir. `finishTime` est le temps total écoulé depuis le départ individuel pour sprint et individuel (temps global pour les autres formats). `draft` (0 à 1) est l'intensité de l'aspiration et `draftBy` la clé du skieur suivi (chaîne vide sinon). En relais, les clés sont `${athleteId}:${leg}`. Le snapshot contient aussi `splits` (par clé de coureur : liste des temps intermédiaires `{ lap, laps, stage, elapsed, lapTime, rank, gap }` à chaque pas de tir), `shootSpeed`, `shooting` (par clé de coureur actuellement au pas de tir : `{ stage, prone, hits, misses, shotsAt, shootDur, dur, startT }`) et `gaps` (écarts par coureur).

Les `entrants` de `liveInfo` contiennent les caractéristiques publiques de chaque athlète (attributs, âge, traits, état, valeur, salaire, statistiques) ; `potentials`, `potentialOverall` et `hidden` ne sont inclus que pour les athlètes de votre équipe (selon `myTeamId`).

### Socket.IO

Authentification via `auth: { token }`. Événements :

- Client → serveur : `game:join { gameId }`, `race:effort { raceId, athleteId, effort, reqId? }` (`effort` : nombre 0-100 ou `'auto'`) ou `race:effort { raceId, athleteId, effortMin, effortMax, reqId? }` pour une plage de peloton (0-100, `min ≤ max`, bornée à 30-100), `race:shootSpeed { raceId, athleteId, speed, reqId? }` (`speed` : 0-100 ou `'auto'`), `race:speed { raceId, speed, reqId? }` (1, 2, 4, 8 ou 16).
- Serveur → client : `game:update { reason, raceId?, advancement? }` (`reason: 'event-auto-advanced'` lors du passage automatique), `game:deleted { gameId }`, `race:started { raceId, gameId }`, `race:tick { raceId, t, r, ev, done, speed, splits, shootSpeed, shooting, gaps }`, `race:finished { raceId, gameId, advancement? }`, `race:speed { raceId, speed }`, `race:error { raceId, message }`, `race:effort:ack { reqId, ok, error? }`, `race:shootSpeed:ack { reqId, ok, error? }`, `race:speed:ack { reqId, ok, error?, speed? }`.

Les ticks de course arrivent toutes les 200 ms (un pas de course de 0,5 s par tick en direct ; ×2/×4/×8/×16 enchaînent 2/4/8/16 pas de 0,5 s par tick, soit 1/2/4/8 s de course). Les événements de course (`ev`) décrivent les départs échelonnés (`{ k, type: 'start', t, startAt }`), les entrées sur le pas de tir (`{ k, type: 'rangeEnter', stage, lap, lapIndex, leg, t }`), les temps intermédiaires (`{ k, type: 'split', lap, laps, stage, elapsed, lapTime, t }`), les tirs (`{ k, type: 'shoot', stage, lap, hits, misses, pen, penMode, dur, shootDur, shotsAt, t }`, où `shotsAt` donne les horaires des 5 balles depuis l'entrée au pas de tir et `shootDur` la durée du tir avant pénalité), les sorties du pas de tir (`{ k, type: 'rangeExit', stage, lap, misses, afterPenalty, leg, t }`), les boucles de pénalité (`{ k, type: 'penalty', misses, loops, distance, loop, t }` et `{ k, type: 'penaltyEnd', t }`), les arrivées (`{ k, type: 'finish', t, time }`) et les passages de relais enrichis (`{ k, type: 'handoff', t, fromKey, toKey, fromName, toName, teamId, teamName, leg, nextLeg, legTime }`).

---

## Structure du projet

```
biathlon-academy/
├── server/
│   ├── index.js              # API REST, auth, Socket.IO, fichiers statiques
│   ├── raceService.js        # Courses en direct (boucle 200 ms), instantanées, inscriptions, étapes, salaires
│   ├── db.js                 # Schéma SQLite (better-sqlite3, WAL)
│   ├── engine/
│   │   ├── data.js           # Constantes : pays, divisions, attributs, traits, infrastructures, barèmes
│   │   ├── rng.js            # RNG déterministe et utilitaires
│   │   ├── course.js         # Génération des parcours, pentes, météo
│   │   ├── athletes.js       # Notes, valeur, salaire, développement, traits
│   │   ├── race.js           # Moteur de course pas-à-pas et classements
│   │   └── world.js          # Création du monde, sponsors, intersaison, academy, montées/descentes
│   ├── test/season.test.js   # Test de bout en bout d'une saison complète
│   └── public/               # Client compilé (généré par Docker)
├── client/
│   └── src/
│       ├── App.tsx, main.tsx, api.ts, socket.ts, util.ts, styles.css, ui.tsx, AthleteDetail.tsx
│       └── pages/            # Login, Lobby, Game, TeamSelect, Dashboard, Roster, Training, Calendar,
│                             # RegistrationModal, Standings, Market, Facilities, Contracts, History,
│                             # LiveRace, RaceActions, LineupModal, ResultModal
├── Dockerfile
├── docker-compose.yml
├── Caddyfile
├── .env.example
└── package.json
```
