# Économie et compétitions

## Saison

Le calendrier comporte 32 créneaux sur 16 semaines : 24 étapes classiques (8 de chaque catégorie), puis 8 étapes mondiales réservées aux champions nationaux de D1 de la saison précédente. Chaque semaine associe soit les catégories 1 et 2, soit une étape classique de catégorie 3 et les Mondiaux. Les équipes non qualifiées restent au club pendant le créneau mondial et récupèrent davantage. La première saison n'a pas encore de champions nationaux ; les premiers Mondiaux ont donc lieu en saison 2.

Chaque étape mondiale programme sprint, poursuite, individuel, mass start et relais. Les points suivent le barème classique de catégorie 1 mais alimentent des classements mondiaux distincts par équipe et par athlète. Les relais ne distribuent que des points d'équipe. Les deux titres sont archivés à la fin de la saison. Les huit sites et leurs plans sont décrits dans [circuits.md](circuits.md).

Le classement individuel classique est consultable au général et par catégorie d'étape (1, 2 ou 3), dans chaque ligue. Il utilise les points enregistrés des courses terminées, sans limite au top 25 et sans intégrer les relais ni les Mondiaux. À égalité de points, les victoires puis les podiums départagent les athlètes, puis leur nom. La fiche de chaque professionnel affiche ses rangs actuels et ses places finales, avec un sélecteur de saison pour les résultats passés. La place d'un relayeur est celle de son équipe ; les classements historiques restent rattachés à la ligue où les courses ont été disputées.

## Recettes, charges et marché

- À classement et catégorie identiques, les primes de D1 valent deux fois celles de D2, qui valent deux fois celles de D3. Une prime mondiale vaut exactement trois primes classiques de D1.
- Les charges de fonctionnement sont de 14 000 €/semaine en D1, 7 000 € en D2 et 3 500 € en D3, en plus des salaires. Les quatre mensualités sont prélevées après les créneaux 8, 16, 24 et 32.
- Les sponsors apportent un fixe réduit, complété par des bonus de points, podiums et victoires. Les résultats financent les renforcements ; le fixe seul ne garantit pas la couverture d'un effectif coûteux.
- La valeur dépend du niveau, du potentiel et de l'âge. Le palmarès apporte un supplément plafonné, évitant l'inflation sans limite des anciennes valeurs.
- Pour reprendre la saison, une équipe humaine doit disposer d'un effectif valide et d'une réserve couvrant un mois de salaires et quatre semaines de fonctionnement, après les renouvellements et le sponsor.
- Les IA déficitaires vendent en priorité des coureurs de valeur à des clubs disposant d'un excédent réel et cherchant à améliorer leur effectif. Un remplacement moins cher peut être acheté si nécessaire. Les dettes ne sont pas effacées et les recrutements sont payés intégralement.
- Achats, ventes, négociations, listes de transferts et promotions de jeunes sont réservés à l'intersaison (y compris la préparation initiale). Les talents continuent d'arriver et de s'entraîner pendant la saison. Un club peut vendre avant de financer son remplacement ; le minimum d'effectif est vérifié à la reprise.

## Progression

Avant le pic de carrière, la progression hebdomadaire diminue progressivement avec l'âge. Un athlète de 16 ans bénéficie d'un facteur de base de 4, contre 2,72 à 20 ans, 1,44 à 24 ans et un plancher de 0,85 avant son pic. L'academy, les installations, l'entraînement et les traits gardent leurs effets. Les bons classements et les résultats supérieurs aux attentes donnent un bonus d'apprentissage, jusqu'à 60 % pour les plus jeunes. Ce bonus repose sur la qualité moyenne des résultats de la semaine et n'est consommé qu'une fois ; toutes les caractéristiques restent limitées par leur potentiel.

## Sauvegardes

La migration est automatique et idempotente. Elle réévalue les coureurs et les salaires, ferme les offres obsolètes et adapte les offres de sponsors encore non signées. Elle conserve les budgets, sponsors déjà signés, résultats et historiques. Un calendrier déjà commencé est terminé avec ses dates et ses anciennes échéances salariales ; le format de 32 créneaux s'applique à la saison suivante. En pré-saison, les courses encore à venir sont régénérées immédiatement.
