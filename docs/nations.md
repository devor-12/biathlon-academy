# Nations, choix de club et formation

## Référence sportive

Le monde masculin comprend les dix premières nations de la Coupe des nations
IBU 2025–2026, dernière saison complète utilisée pour ce réglage : Norvège, France,
Suède, Allemagne, Italie, Tchéquie, États-Unis, Finlande, Suisse et Slovénie.

Sources consultées le 1er janvier 2027 :

- [Classement complet et lien vers le PDF officiel](https://biathlon.live/en/rankings/2025-26/world-cup/nations-cup-men)
- [PDF IBU](https://ibu.blob.core.windows.net/docs/2526/BT/SWRL/SMNC.pdf)
- [IBU : victoire de la Norvège devant la France](https://www.biathlonworld.com/news/sturla-holm-laegreid-wins-oslo-26-mens-sprint/7fhDn4bPGQAcbHw6NUxMjw)

Les points et les rangs de référence sont enregistrés dans `server/engine/nations.js`.
Les bonus de génération sont un choix d’équilibrage : ils suivent cette hiérarchie
sans empêcher les talents exceptionnels d’un autre pays de réussir. Ils dépendent
de la nationalité de l’athlète, y compris pour les recrues étrangères. Chaque nation
possède trois divisions de vingt clubs, ses propres noms, villes et sponsors.
Les compétitions nationales utilisent le calendrier de circuits documentés existant.

Les nouveaux effectifs de D1 utilisent un profil élite distinct : la majorité des
athlètes dépasse 75 en moyenne sur les skis et 80 au tir. Les meilleurs approchent
90 sur les skis et 90–95 au tir, avec des écarts entre clubs, pays et spécialités.
Les notes et potentiels restent plafonnés à 95. Ce réglage s'applique à la génération,
sans relever automatiquement les caractéristiques des athlètes déjà présents.
Le haut de la distribution des notes globales est resserré à partir de 86 : seuls
quelques athlètes générés dépassent 88, et aucun ne dépasse 90 de moyenne globale.
Les notes individuelles de spécialistes peuvent toujours atteindre 95.

## Choix de club et Mondiaux

La page de sélection donne la moyenne des titulaires (les meilleurs coureurs selon
le nombre de places de la division), la meilleure note et les trois meilleurs
biathlètes. Le détail de l’effectif est chargé à l’ouverture, avec l’âge et les
notes de ski, de tir et globale. Les données privées de fatigue, énergie et
potentiel ne sont pas incluses.

Au lancement d’une partie, la D1 la plus forte de chaque nation représente son
pays aux huit étapes des Mondiaux. Le départage utilise la moyenne des titulaires,
puis la meilleure note et le nom du club. Cette qualification initiale est figée
avant le choix des managers. L’interface recommande le meilleur club encore libre
parmi ces représentants et permet de choisir une autre division ou nation.

Dès la deuxième saison, les vrais champions nationaux de D1 de l’année précédente
prennent le relais. Les représentants initiaux sont enregistrés dans le monde,
sans inventer de résultats ni de saison terminée dans le palmarès.

## Académie

Les jeunes ont de seize à dix-huit ans. Le niveau d’académie améliore leur niveau
actuel et la distribution de leurs potentiels. La nationalité module les deux.
Au niveau 1, les meilleurs débutants restent sous les meilleurs professionnels de
D3, mais les meilleurs potentiels permettent de les dépasser légèrement. Au niveau
5, les meilleurs talents ont un potentiel permettant d’atteindre le sommet de la D1.
Le potentiel reste une limite de progression, pas une note immédiatement acquise.
La précision et la vitesse de tir, actuelles comme potentielles, restent entre 45
et 95. Toutes les autres caractéristiques restent plafonnées à 95.

Les tests comparent les distributions de jeunes aux meilleurs centiles de
professionnels D3/D1 de chaque pays, et vérifient la hiérarchie nationale sur des
profils comparables.

## Sauvegardes

La migration ajoute les nations absentes, leurs clubs et leurs courses encore à
venir. Elle ne modifie pas les notes, la progression, les budgets, les contrats,
les courses ou les résultats déjà présents. Les nouveaux représentants peuvent
participer aux prochains Mondiaux ; un champion déjà enregistré reste prioritaire.
Les événements passés ne reçoivent pas de nouvelles courses. En intersaison, les
courses des nouvelles nations seront créées avec le calendrier de la saison suivante.
La migration est transactionnelle et idempotente.
