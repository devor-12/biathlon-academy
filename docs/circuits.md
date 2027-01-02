# Circuits de biathlon

Les tracés de `shared/venues.js` et `shared/worldVenueLayouts.js` sont des relevés manuels simplifiés des plans de compétition ci-dessous. Les branches des relevés d’origine sont conservées. Les aller-retour trop proches sont légèrement écartés localement, sans supprimer de branche ; les véritables croisements sont conservés avec un passage sur pont. Le premier point est choisi au plus près du stade, à hauteur du pas de tir. Le rendu aligne ce point sur les tapis et utilise la longueur réelle de la courbe pour placer les athlètes.

| Site | Plan de référence | Variante retenue |
| --- | --- | --- |
| Le Grand-Bornand | [Programme officiel de la Coupe du monde 2024, page 14](https://www.legrandbornand.com/app/uploads/legrandbornand/2025/05/WC_ALGB24_PROGRAMME-OFFICIEL_FR.pdf) | Boucle bleue, 3,3 km |
| Les Rousses / Les Tuffes | [Programme SAMSE National Tour, janvier 2025, page 7](https://www.skiclubagy.fr/wp-content/uploads/2024/12/BIATHLON-SBNT3-Les-Tuffes.pdf) | Piste 3,3 km |
| Oberhof | [Plans de l’organisateur, Coupe du monde 2027](https://www.biathlon-oberhof.de/programm/streckenplaene/) | 3,3 km, Kulle-Kurve, Hochwald-Abfahrt et Sägespäne |
| Ruhpolding | [Plan officiel de la Chiemgau Arena](https://www.ruhpolding.de/fileadmin/ruhpolding/Veranstaltungen/Biathlon/Weltcup/BMW-IBU-Biathlon-Streckenplan-course-map-3_3km-ruhpolding-chiemgau-arena.pdf) | 3,3 km |
| Altenberg | [Skiverband Sachsen, championnats d’Allemagne 2018, page 7](https://skiverbandsachsen.de/media/Default/Dateien/BIA/Ausschreibungen/Einladung_und_Ausschreibung_BIA-DM_2018.pdf) | Sprint hommes, boucle jaune 3/3,4 km |
| Holmenkollen | [Plans de l’organisateur 2026, page 5](https://holmenkollenskifestival.no/wp-content/uploads/2026/01/Media-biathlon-arena-and-courses-map.pdf) | Sprint hommes, 3,3 km |
| Beitostølen | [Invitation officielle IBU Cup 2016, page 11](https://osil.no/wp-content/uploads/Invitation-IBU-cup-2016.pdf) | 3,3 km |

## Adaptations pour le jeu

- Les points décrivent la forme générale et les virages des plans, sans précision GPS. Les plans et leurs illustrations ne sont pas embarqués dans le jeu.
- Une variante par site est redimensionnée pour chaque format existant. La longueur visuelle représente 90 % de la distance logique par tour. Les distances et séquences de tirs du jeu restent les mêmes.
- Le relief reste un profil de simulation correspondant au type du site ; il ne s’agit pas d’un relevé altimétrique de terrain. Les montées compensent les descentes. Les 150 premiers et derniers mètres de chaque tour restent plats.
- Le stade, les trajets vers les tapis et la boucle de pénalité sont adaptés aux animations existantes. La position, le côté et le gabarit de la boucle de pénalité sont choisis selon l’espace libre autour de la sortie du tir, en évitant les autres passages de piste et les tapis. Le raccord reste commun à la sortie du tir ; les 150 m de pénalité dans la simulation restent identiques pour tous les sites. Les croisements sont détectés sur la spline effectivement affichée. Un pont avec tablier, garde-corps et piles relie la branche haute ; un dégagement d’au moins 6 m sous le tablier permet le passage sur la branche basse. Si nécessaire, une rampe visuelle douce relève localement le pont, en préservant les portions plates du départ, de l’arrivée et du stade. Ces ouvrages adaptent le relief simulé du jeu et ne prétendent pas reproduire les ouvrages réels des sites.
- Dans la scène 3D, un seul massif enneigé plein relie toutes les branches du parcours, le stade et la boucle de pénalité. Le sol reste sous la piste basse des croisements ; les remblais s’interrompent au droit des ponts pour laisser leur passage inférieur ouvert. Les liserés bleus délimitent la piste. Les bannières des cinq intermédiaires peuvent être légèrement décalées pour rester hors des ponts et passages couverts ; les distances de chronométrage restent identiques.
- Les 24 étapes classiques sont réparties en trois catégories (8 chacune). Huit créneaux supplémentaires accueillent les Mondiaux ou du repos. Les sites documentés accueillent plusieurs étapes. Les anciens noms de lieux sont remplacés au démarrage, ainsi que les préférences des athlètes, sans modifier les résultats historiques ni les dates.

Pour ajouter un site, conserver un lien vers un plan de compétition vérifiable, indiquer sa page et sa variante, relever les points dans leur ordre de parcours et mettre à jour le calendrier et les tests. La météo ne doit jamais changer le tracé du site.

## Vent pendant la course

Le vent utilise le repère du rendu : le nord est `-Z`, l'est `+X`. Sa direction indique sa provenance (0° = nord, 90° = est). Ce repère est celui du plan simplifié du jeu. `shared/courseHeading.js` retrouve les tangentes de la spline centripète utilisée par Three.js, avec le même décalage entre le départ et le stade. Le vent est projeté sur la direction locale de déplacement pour calculer son effet de face ou de dos ; l'aspiration protège partiellement du vent de face. Au pas de tir, la projection suit l'axe des cibles, orienté vers l'intérieur du stade.

`shared/wind.js` fait évoluer progressivement la force et la direction à partir des conditions initiales et du temps de simulation. Le champ est commun à tous les athlètes, indépendant du découpage des ticks, et reste stable en pause. Les snapshots transmettent les conditions actuelles ; la météo initiale du parcours enregistré reste intacte. La précision est calculée avec le vent à l'instant de chaque balle. Les IA ralentissent leur cadence lorsque la force du vent augmente, tout en respectant les consignes manuelles de tir. Chaque m/s retire 3 points de pourcentage de réussite, quelle que soit la direction du vent et la position de tir.

Le gain de vitesse et l'économie d'énergie longue dus à l'aspiration sont renforcés de face et diminués de dos ou par vent latéral. La manche à air dans le coin supérieur de la scène prend le biathlète suivi comme référence, orienté vers le haut : elle montre le flux entrant et sa force, indépendamment de la caméra, y compris au tir et dans la boucle de pénalité.

L'énergie courte se recharge sous 70 % d'effort sur le plat. Chaque point de descente relève ce seuil de 4 points, jusqu'à 92 %, et accélère la recharge à effort égal. Au-delà de 70 % en montée, le coût de l'effort est multiplié par `exp(pente × 0,25)`. La recharge reste deux fois plus lente sous 50 % d'énergie ; le tir garde sa récupération propre.

## Tirs et pénalités

Les caractéristiques et potentiels sont plafonnés à 95, y compris les bonus effectifs en course. Les nouveaux athlètes possèdent au moins 35 en précision couchée et debout. Les notes actuelles et potentiels des sauvegardes sont ramenés au plafond au démarrage, sans modifier les résultats passés.

La probabilité de réussite part de la précision effective divisée par 100 : 95 donne 95 % à curseur 5, sans vent et avec l'énergie courte pleine. Chaque m/s de vent enlève 3 points de pourcentage. Chaque cran au-dessus de 5 enlève 3 points ; chaque cran en dessous ajoute 2 points. La pénalité liée à l'énergie courte reste appliquée après prise en compte de sa récupération sur le tapis. La probabilité finale est bornée entre 0 et 100 %, sans bonus supplémentaire de confiance, moral ou fatigue.

Pour une note de vitesse de tir `V`, l'installation dure `8 + (100 − V) × 0,1` secondes, le départ `5 + (100 − V) × 0,1` et chaque intervalle `1 + (100 − V) × 0,15`. Il y a quatre intervalles entre les cinq balles. Le curseur multiplie ces trois durées par 3 à 1, par 1 à 5 et par 0,5 à 10, avec interpolation linéaire de part et d'autre de 5. À vitesse 95 et curseur 5, un passage sans pioche dure donc 21 secondes. Les anciens plafonds de durée de tir et d'animation sont supprimés.

Chaque passage comporte cinq cibles. En relais, jusqu'à trois balles de pioche sont ajoutées après les cinq premières balles, tant qu'une cible reste debout. Chaque pioche impose un rechargement de 3,5 à 6,5 secondes simulées selon la vitesse de tir et la fatigue, puis le temps de visée. Les cibles restantes déterminent les boucles de pénalité ; les pioches utilisées sont comptabilisées séparément.

Les fautes ne sont ajoutées au total qu'à la fin du tir. Le client conserve aussi les anciens totaux tant que son animation n'est pas terminée à vitesse accélérée. La durée prévue et le compte à rebours du tir ne sont pas affichés. Pour l'Individuel, les 60 secondes par faute sont ajoutées au chrono et aux pointages suivants, sans attente supplémentaire au tapis. Le temps d'arrivée physique reste distinct du temps de classement, pénalités incluses.

## Compatibilité des anciens parcours

Le premier générateur pouvait réserver toute la longueur du tour au terrain, puis enregistrer un segment de tir de longueur nulle ou négative après arrondi. La fermeture du parcours supprimait ces segments et les anciennes données ne décrivaient pas encore les boucles de pénalité.

À la lecture et au démarrage du serveur, les zones de tir manquantes sont rétablies en prélevant leur longueur sur le terrain existant, avec 150 m plats à l'arrivée. Les distances, le nombre de tours, les séquences de tir et la météo sont conservés. Les métadonnées de pénalité sont alignées sur les règles du format utilisées par la simulation. La migration enregistre la correction pour les courses à venir ou en direct ; les parcours enregistrés et résultats des courses terminées restent inchangés.

## Sites supplémentaires des Mondiaux

Les huit étapes utilisent Östersund, Hochfilzen, Le Grand-Bornand, Oberhof, Ruhpolding, Nové Město, Kontiolahti et Holmenkollen. Les quatre nouveaux relevés de `shared/worldVenueLayouts.js` complètent ceux ci-dessus :

| Site | Plan de compétition | Variante |
|---|---|---|
| Östersund | [Présentation de la fédération suédoise, p. 13](https://sportta-api.skidskytte.se/api/activities/84d88c0d-8375-4159-3c29-08dd097e78a4/documents/4b6a3b81-8b89-4505-b7c0-08dd1b4f62b7) | Verte, 2,5 km |
| Hochfilzen | [Plan officiel, p. 1](https://www.biathlon-hochfilzen.at/files/content/Pl%C3%A4ne%20Strecke/Course%20Map%20-%207%2C5%20km%20WOMEN%20Sprint.pdf) | Sprint femmes, 2,5 km |
| Kontiolahti | [Instructions officielles GP 2024, p. 9](https://kontiolahtibiathlon.com/dataflow/kontiolahtibiathlon2/files/media/kilpailuohje_gp_2024_final_1311_1868.pdf) | Rouge, 2,5 km |
| Nové Město | [Invitation IBU Cup 2022, p. 10](https://biatlons.lv/wp-content/uploads/2021/11/NMNM-Invitation-IBU-Cup-Biathlon-2022-EN.pdf) | Sprint femmes, 2,5 km |
