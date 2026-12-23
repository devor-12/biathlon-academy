// Données statiques du monde Biathlon Academy : pays, noms, types de courses, points, traits...

export const PURE_ATTRS = [
  'sprint',
  'endurance',
  'speed',
  'power',
  'aspiration',
  'mental',
  'pronePrecision',
  'standingPrecision',
  'proneSpeed',
  'standingSpeed',
];

export const ATTR_LABELS = {
  sprint: 'Sprint',
  endurance: 'Endurance',
  speed: 'Vitesse',
  power: 'Puissance',
  aspiration: 'Aspiration',
  mental: 'Mental',
  pronePrecision: 'Précision tir couché',
  standingPrecision: 'Précision tir debout',
  proneSpeed: 'Vitesse tir couché',
  standingSpeed: 'Vitesse tir debout',
};

export const ATTR_FORMULAS = {
  sprint: 'Dernière ligne droite',
  endurance: 'Résistance à la fatigue sur la durée',
  speed: 'Vitesse maximale globale',
  power: 'Relances et montées',
  aspiration: 'Rester dans les skis d’un skieur devant pour moins dépenser d’énergie',
  mental: 'Stabilité face aux coups durs (tir, résultats)',
  pronePrecision: 'Réussite au tir couché',
  standingPrecision: 'Réussite au tir debout',
  proneSpeed: 'Rapidité d’exécution au tir couché',
  standingSpeed: 'Rapidité d’exécution au tir debout',
};

// Poids des caractéristiques dans la note globale et la valeur marchande
export const ATTR_WEIGHTS = {
  sprint: 0.1,
  endurance: 0.13,
  speed: 0.13,
  power: 0.1,
  aspiration: 0.06,
  mental: 0.08,
  pronePrecision: 0.11,
  standingPrecision: 0.12,
  proneSpeed: 0.08,
  standingSpeed: 0.09,
};

export const RACE_TYPE_LABELS = {
  sprint: 'Sprint',
  pursuit: 'Poursuite',
  individual: 'Individuel',
  mass: 'Mass Start',
  relay: 'Relais',
};

// Distance en mètres, tours, séquence de tirs, poids des points, dotation
export const RACE_TYPES = {
  sprint: {
    key: 'sprint',
    name: 'Sprint',
    pack: false,
    distance: 10000,
    laps: 2,
    stages: ['prone', 'standing'],
    weight: 1.0,
    prizeBase: 7000,
    description: '10 km – 2 tirs (couché, debout) – 25 s de pénalité par cible manquée.',
  },
  pursuit: {
    key: 'pursuit',
    name: 'Poursuite',
    pack: true,
    distance: 12500,
    laps: 4,
    stages: ['prone', 'prone', 'standing', 'standing'],
    weight: 1.1,
    prizeBase: 8000,
    description: '12,5 km – 4 tirs (C, C, D, D) – 25 s de pénalité par cible manquée.',
  },
  individual: {
    key: 'individual',
    name: 'Individuel',
    pack: false,
    distance: 20000,
    laps: 4,
    stages: ['prone', 'standing', 'prone', 'standing'],
    weight: 1.2,
    prizeBase: 9000,
    description: '20 km – 4 tirs (C, D, C, D) – 60 s de pénalité par cible manquée.',
  },
  mass: {
    key: 'mass',
    name: 'Mass Start',
    pack: true,
    distance: 15000,
    laps: 4,
    stages: ['prone', 'prone', 'standing', 'standing'],
    weight: 1.5,
    prizeBase: 12000,
    description: '15 km – 4 tirs (C, C, D, D) – 25 s de pénalité par cible manquée.',
  },
  relay: {
    key: 'relay',
    name: 'Relais',
    pack: true,
    distance: 30000,
    legs: 4,
    legDistance: 7500,
    lapsPerLeg: 2,
    stages: ['prone', 'standing'],
    weight: 1.4,
    prizeBase: 18000,
    description: '4 × 7,5 km – 2 tirs par relayeur – 25 s de pénalité par cible manquée.',
  },
};

export const COURSE_KINDS = {
  montagne: { name: 'Montagne', desc: 'Forte pente, la puissance est reine.', bonusAttr: 'power' },
  rouleur: { name: 'Rouleur', desc: 'Profil roulant, l’endurance fait la différence.', bonusAttr: 'endurance' },
  technicien: { name: 'Technicien', desc: 'Descentes rapides, il faut de la vitesse.', bonusAttr: 'speed' },
};

export const POINTS_TABLE = [
  90, 75, 60, 50, 45, 40, 36, 32, 29, 26, 24, 22, 20, 18, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1,
];

export const DIVISION_RULES = {
  1: { min: 8, max: 10, starters: 5, label: 'Division 1' },
  2: { min: 6, max: 8, starters: 4, label: 'Division 2' },
  3: { min: 4, max: 6, starters: 3, label: 'Division 3' },
};

export const DIVISIONS = [1, 2, 3];
export const TEAMS_PER_DIVISION = 20;
export const EVENT_COUNT = 10;
export const MAX_FOREIGN = 2;
export const SALARY_MONTHS_EVENTS = [3, 7, 9]; // événements (0-index) après lesquels les salaires sont versés
export const RETENTION_RATE = 0.06; // prime de conservation = 6 % de la valeur

// Programme de chaque week-end : 2 courses -> 20 courses par saison
export const EVENT_PROGRAM = [
  ['sprint', 'relay'],
  ['individual', 'sprint'],
  ['pursuit', 'mass'],
  ['sprint', 'relay'],
  ['individual', 'pursuit'],
  ['mass', 'sprint'],
  ['individual', 'relay'],
  ['sprint', 'pursuit'],
  ['mass', 'individual'],
  ['pursuit', 'relay'],
];

export const TRAITS = {
  ambitious: {
    name: 'Ambitieux',
    desc: 'Veut courir plus que son niveau réel : sa confiance envers l’équipe chute vite s’il n’est pas aligné.',
    icon: '🔥',
  },
  professional: {
    name: 'Professionnel',
    desc: 'Donne toujours tout, même dans les courses moins importantes. Progresse plus vite.',
    icon: '🎯',
  },
  leader: {
    name: 'Leader',
    desc: 'Tire l’équipe vers le haut : +2 en confiance courte pour tous ses coéquipiers alignés.',
    icon: '👑',
  },
  fragile: {
    name: 'Fragile mentalement',
    desc: 'Les mauvais résultats et les ratés au tir affectent fortement sa confiance courte.',
    icon: '💔',
  },
  clutch: {
    name: 'Tueur de fin de course',
    desc: 'Donne un supplément d’âme dans la dernière ligne droite.',
    icon: '⚡',
  },
  inconsistent: {
    name: 'Irrégulier',
    desc: 'Capable du meilleur comme du pire : sa performance varie beaucoup d’une course à l’autre.',
    icon: '🎲',
  },
  workaholic: {
    name: 'Travailleur',
    desc: 'Progresse plus vite à l’entraînement mais accumule plus de fatigue.',
    icon: '🛠️',
  },
};

export const FACILITIES = {
  training: {
    name: 'Centre d’entraînement',
    desc: 'Accélère la progression de toutes les caractéristiques (+12 % par niveau).',
    baseCost: 110000,
    max: 5,
    icon: '🏋️',
  },
  shooting: {
    name: 'Pas de tir',
    desc: 'Accélère la progression de la précision et de la vitesse de tir (+20 % par niveau).',
    baseCost: 95000,
    max: 5,
    icon: '🎯',
  },
  gym: {
    name: 'Salle de musculation',
    desc: 'Accélère la progression de la vitesse, du sprint et de la puissance (+20 % par niveau).',
    baseCost: 85000,
    max: 5,
    icon: '💪',
  },
  recovery: {
    name: 'Centre de récupération',
    desc: 'Réduit la fatigue chaque semaine (+4 points par niveau) et améliore la forme.',
    baseCost: 75000,
    max: 5,
    icon: '🛌',
  },
  academy: {
    name: 'Academy',
    desc: 'Permet de détecter et former des jeunes. Chaque niveau augmente la qualité des pépites et la capacité d’accueil.',
    baseCost: 150000,
    max: 5,
    icon: '🎓',
  },
};

export const INFRA_DEFAULT = { training: 1, shooting: 1, gym: 1, recovery: 1, academy: 0 };

export const BUDGET_BY_DIVISION = { 1: 650000, 2: 380000, 3: 220000 };
export const LEVEL_BY_DIVISION = { 1: 0.72, 2: 0.5, 3: 0.3 };

const COUNTRIES_RAW = [
  {
    code: 'FRA',
    name: 'France',
    flag: '🇫🇷',
    cities: [
      'Annecy', 'Chamonix', 'Grenoble', 'Courchevel', 'La Clusaz', 'Les Saisies', 'Autrans', 'Prémanon', 'Bessans',
      'Font-Romeu', 'Les Rousses', 'Méribel', 'Val Thorens', 'Chamrousse', 'Serre-Chevalier', 'L’Alpe d’Huez', 'Aussois',
      'Arvieux', 'Le Grand-Bornand', 'La Féclaz', 'Hauteluce', 'Notre-Dame-de-Bellecombe', 'Crest-Voland', 'Megève',
      'Saint-Gervais', 'Morzine', 'Avoriaz', 'Les Gets', 'Tignes', 'Val d’Isère', 'Pralognan', 'La Plagne',
      'Peisey-Vallandry', 'Sainte-Foy-Tarentaise', 'Villard-de-Lans', 'Gresse-en-Vercors', 'Lus-la-Croix-Haute',
      'Montgenèvre', 'Névache', 'Le Sauze', 'Valberg', 'Isola 2000', 'Auron', 'La Colmiane', 'Le Markstein', 'La Bresse',
      'Gérardmer', 'Xonrupt', 'Ventron', 'Le Mont-Dore', 'Super-Besse', 'Chastreix', 'Puy-Saint-Vincent', 'Réallon',
      'Orcières', 'Valloire', 'Orelle', 'Valmeinier', 'Albiez', 'Les Karellis',
    ],
    patterns: ['BC', 'Ski Club', 'Team', 'Étoile', 'Nordic'],
    eventNames: ['Annecy', 'Chamonix', 'La Clusaz', 'Le Grand-Bornand', 'Les Saisies', 'Méribel', 'Val Thorens', 'Font-Romeu', 'La Féclaz', 'Les Rousses'],
    firstNames: [
      'Lucas', 'Hugo', 'Théo', 'Louis', 'Gabriel', 'Arthur', 'Jules', 'Adam', 'Raphaël', 'Nathan', 'Enzo', 'Léo',
      'Mathis', 'Tom', 'Noah', 'Ethan', 'Maxime', 'Antoine', 'Clément', 'Quentin', 'Baptiste', 'Romain', 'Valentin',
      'Simon', 'Julien', 'Pierre', 'Paul', 'Émile', 'Marius', 'Célestin', 'Timéo', 'Malo', 'Corentin', 'Loïc',
      'Benoît', 'Florian', 'Damien', 'Yann', 'Gaël', 'Mathieu', 'Alexis', 'Ronan', 'Thibault', 'Kévin', 'Sylvain', 'Aurélien',
    ],
    lastNames: [
      'Martin', 'Bernard', 'Dubois', 'Thomas', 'Robert', 'Richard', 'Petit', 'Durand', 'Leroy', 'Moreau', 'Simon',
      'Laurent', 'Lefebvre', 'Michel', 'Garcia', 'David', 'Bertrand', 'Roux', 'Vincent', 'Fournier', 'Morel', 'Girard',
      'André', 'Mercier', 'Dupont', 'Lambert', 'Bonnet', 'François', 'Martinez', 'Legrand', 'Garnier', 'Faure',
      'Rousseau', 'Blanc', 'Guérin', 'Muller', 'Henry', 'Roussel', 'Nicolas', 'Perrin', 'Morin', 'Mathieu', 'Gauthier',
      'Dumont', 'Lopez', 'Fontaine', 'Chevalier', 'Robin', 'Masson', 'Sanchez', 'Gérard', 'Boyer', 'Denis', 'Lemaire',
      'Duval', 'Joly', 'Gautier', 'Roger', 'Roche', 'Roy', 'Noël', 'Meyer', 'Meunier', 'Marchand', 'Dufour', 'Blanchard',
      'Barbier', 'Brun', 'Dumas', 'Brunet', 'Schmitt', 'Colin', 'Humbert', 'Lemoine', 'Dupré', 'Poirier', 'Charpentier',
    ],
    sponsors: [
      'Banque des Alpes', 'Énergie Verte', 'Fromagerie du Mont', 'Caisse du Skieur', 'AeroNord', 'Optique Savoie',
      'Matériel Blanc', 'Mutuelle Sport', 'Grand Large Voyages', 'Pelle à Neige', 'Cristal & Neige', 'La Fabrique du Ski',
    ],
  },
  {
    code: 'GER',
    name: 'Allemagne',
    flag: '🇩🇪',
    cities: [
      'Oberstdorf', 'Ruhpolding', 'Winterberg', 'Willingen', 'Garmisch-Partenkirchen', 'Oberhof', 'Klingenthal',
      'Hinterzarten', 'Titisee-Neustadt', 'Feldberg', 'Braunlage', 'Altenberg', 'Schonach', 'Baiersbronn', 'Todtnau',
      'Furtwangen', 'Eisenbach', 'Lenzkirch', 'St. Blasien', 'Bernau', 'Todtmoos', 'Schönau', 'Zell im Wiesental',
      'Mittenwald', 'Füssen', 'Oberammergau', 'Bad Kohlgrub', 'Unterammergau', 'Ettal', 'Wallgau', 'Krün', 'Lenggries',
      'Bad Tölz', 'Kreuth', 'Rottach-Egern', 'Tegernsee', 'Schliersee', 'Bayrischzell', 'Fischbachau', 'Aschau',
      'Bernau am Chiemsee', 'Inzell', 'Ramsau', 'Berchtesgaden', 'Schönau am Königssee', 'Bischofswiesen',
      'Marktschellenberg', 'Grainau', 'Nesselwang', 'Pfronten', 'Oy-Mittelberg', 'Wertach', 'Rettenberg', 'Immenstadt',
      'Sonthofen', 'Bad Hindelang', 'Oberjoch', 'Balderschwang', 'Bolsterlang', 'Ofterschwang', 'Fischen',
      'Obermaiselstein', 'Burgberg', 'Blaichach',
    ],
    patterns: ['SC', 'Skiclub', 'Team', 'SV', 'WSV'],
    eventNames: ['Oberhof', 'Ruhpolding', 'Oberstdorf', 'Winterberg', 'Garmisch', 'Altenberg', 'Schonach', 'Klingenthal', 'Titisee', 'Willingen'],
    firstNames: [
      'Lukas', 'Jonas', 'Felix', 'Leon', 'Finn', 'Elias', 'Niklas', 'Julian', 'Maximilian', 'Paul', 'Moritz', 'Benedikt',
      'Florian', 'Tobias', 'Sebastian', 'Andreas', 'Stefan', 'Markus', 'Simon', 'Daniel', 'Erik', 'Jan', 'Tim', 'Nico',
      'Marco', 'Fabian', 'Kilian', 'Matthias', 'Lorenz', 'Lennart', 'Jannik', 'Lasse', 'Ole', 'Henrik', 'Luca', 'Jakob',
      'Emil', 'Theo', 'Oskar', 'Anton', 'Leonard', 'Vincent', 'Bastian', 'Christoph', 'Dominik',
    ],
    lastNames: [
      'Müller', 'Schmidt', 'Schneider', 'Fischer', 'Weber', 'Meyer', 'Wagner', 'Becker', 'Schulz', 'Hoffmann', 'Schäfer',
      'Koch', 'Bauer', 'Richter', 'Klein', 'Wolf', 'Schröder', 'Neumann', 'Schwarz', 'Zimmermann', 'Braun', 'Krüger',
      'Hofmann', 'Hartmann', 'Lange', 'Schmitt', 'Werner', 'Krause', 'Meier', 'Lehmann', 'Schubert', 'Schmid', 'Schulte',
      'Köhler', 'König', 'Huber', 'Kaiser', 'Fuchs', 'Peters', 'Lang', 'Scholz', 'Möller', 'Weiß', 'Jung', 'Hahn', 'Vogel',
      'Friedrich', 'Keller', 'Günther', 'Frank', 'Berger', 'Winkler', 'Roth', 'Beck', 'Lorenz', 'Baumann', 'Franke',
      'Albrecht', 'Schuster', 'Ludwig', 'Böhm', 'Winter', 'Kraus', 'Schumacher', 'Krämer', 'Vogt', 'Stein', 'Jäger', 'Otto',
      'Sommer', 'Groß', 'Seidel', 'Heinrich', 'Brandt', 'Haas', 'Schreiber', 'Graf', 'Schulze', 'Dietrich', 'Ziegler',
    ],
    sponsors: [
      'Alpenbank', 'SchneeTechnik GmbH', 'AutoBavaria', 'EnergieWerk', 'SportNahrung', 'KälteTechnik', 'BergVersicherung',
      'Hotellerie Süd', 'Präzision Optik', 'Wald & Holz', 'NordSki AG', 'Stadtwerke Oberhof',
    ],
  },
  {
    code: 'NOR',
    name: 'Norvège',
    flag: '🇳🇴',
    cities: [
      'Oslo', 'Lillehammer', 'Trondheim', 'Beitostølen', 'Sjusjøen', 'Meråker', 'Steinkjer', 'Bardu', 'Målselv', 'Alta',
      'Tromsø', 'Voss', 'Geilo', 'Hovden', 'Sirdal', 'Lysebotn', 'Nesbyen', 'Gol', 'Sigdal', 'Norefjell', 'Eggedal',
      'Trysil', 'Rena', 'Savalen', 'Tynset', 'Røros', 'Oppdal', 'Dombås', 'Otta', 'Vinstra', 'Ringebu', 'Øyer', 'Gjøvik',
      'Hamar', 'Elverum', 'Kongsvinger', 'Lillestrøm', 'Asker', 'Bærum', 'Drammen', 'Kongsberg', 'Notodden', 'Rjukan',
      'Seljord', 'Eidfjord', 'Ullensvang', 'Odda', 'Suldal', 'Sandnes', 'Stavanger', 'Molde', 'Ålesund', 'Kristiansund',
      'Bodø', 'Narvik', 'Harstad', 'Sortland', 'Finnsnes', 'Hammerfest', 'Kirkenes',
    ],
    patterns: ['IL', 'Skiklubb', 'Team', 'BK', 'IF'],
    eventNames: ['Holmenkollen', 'Lillehammer', 'Beitostølen', 'Trondheim', 'Sjusjøen', 'Meråker', 'Geilo', 'Hovden', 'Trysil', 'Røros'],
    firstNames: [
      'Emil', 'Ola', 'Magnus', 'Henrik', 'Sander', 'Mathias', 'Jonas', 'Johannes', 'Lars', 'Even', 'Tarjei', 'Vetle',
      'Filip', 'Sturla', 'Endre', 'Sivert', 'Martin', 'Sigurd', 'Aleksander', 'Erlend', 'Håvard', 'Kristian', 'Anders',
      'Marius', 'Sindre', 'Espen', 'Jørgen', 'Eirik', 'Simen', 'Håkon', 'Oskar', 'Aksel', 'Ivar', 'Torstein', 'Halvard',
      'Vegard', 'Kjetil', 'Øystein', 'Eivind', 'Andreas', 'Jens', 'Bård', 'Stian',
    ],
    lastNames: [
      'Hansen', 'Johansen', 'Olsen', 'Larsen', 'Andersen', 'Pedersen', 'Nilsen', 'Kristiansen', 'Jensen', 'Karlsen',
      'Johnsen', 'Pettersen', 'Eriksen', 'Berg', 'Haugen', 'Hagen', 'Johannessen', 'Andreassen', 'Jacobsen', 'Dahl',
      'Jørgensen', 'Halvorsen', 'Lund', 'Sørensen', 'Jakobsen', 'Moen', 'Gundersen', 'Iversen', 'Strand', 'Solberg',
      'Svendsen', 'Eide', 'Knutsen', 'Bakken', 'Amundsen', 'Lie', 'Mathisen', 'Nygård', 'Aas', 'Aune', 'Bjerke', 'Braathen',
      'Dale', 'Engen', 'Fjeld', 'Fossum', 'Gjerde', 'Haug', 'Holm', 'Hovde', 'Krogh', 'Lunde', 'Moe', 'Myhre', 'Ness',
      'Nyhus', 'Rønning', 'Sandvik', 'Skoglund', 'Sletten', 'Storli', 'Tangen', 'Tveit', 'Ulvang', 'Viken', 'Ødegård',
      'Aamodt', 'Berge', 'Christiansen', 'Danielsen', 'Fredriksen', 'Gjertsen', 'Hauge', 'Isaksen', 'Jansen',
      'Kristoffersen', 'Løken', 'Mikkelsen', 'Nordby', 'Paulsen', 'Ruud', 'Schjølberg', 'Solheim', 'Thoresen', 'Vik',
    ],
    sponsors: [
      'Fjordbank', 'Nordlys Energi', 'SkiUtstyr AS', 'VinterForsikring', 'Havbruk Norge', 'TindeRåd', 'PolarTeknikk',
      'Vestland Kraft', 'Ski Transport', 'Fjellhotell', 'Snøsikker', 'Langrenn & Co',
    ],
  },
];

export const COUNTRIES = COUNTRIES_RAW;
export const COUNTRY_BY_CODE = Object.fromEntries(COUNTRIES_RAW.map((c) => [c.code, c]));
export const COUNTRY_CODES = COUNTRIES_RAW.map((c) => c.code);

// Le monde de Biathlon Academy est actuellement 100 % masculin.
// Cette liste sert à migrer les parties existantes qui auraient été générées avant ce choix.
export const PREVIOUSLY_GENERATED_FEMALE_NAMES = [
  'Léonie', 'Camille', 'Chloé', 'Manon', 'Julie', 'Léa', 'Emma', 'Clara', 'Inès', 'Anaïs', 'Lina', 'Jade', 'Louise', 'Zoé',
  'Lena', 'Anna', 'Marie', 'Sophie', 'Laura', 'Julia', 'Katharina', 'Franziska', 'Johanna', 'Hannah', 'Lea', 'Mia', 'Emilia',
  'Ingrid', 'Marte', 'Tiril', 'Ragnhild', 'Ida', 'Karoline', 'Synnøve', 'Astrid', 'Kari', 'Ingvild', 'Thea', 'Maren', 'Solveig', 'Tuva',
];
