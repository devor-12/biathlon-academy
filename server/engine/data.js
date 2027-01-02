import { WORLD_VENUES } from '../../shared/worldVenues.js';
import { ADDITIONAL_COUNTRIES, NATION_STRENGTH } from './nations.js';
// Données statiques du monde Biathlon Academy : pays, noms, types de courses, points, traits...

export const PURE_ATTRS = [
  'sprint',
  'endurance',
  'speed',
  'power',
  'aspiration',
  'mental',
  'recovery',
  'pronePrecision',
  'standingPrecision',
  'proneSpeed',
  'standingSpeed',
];
export const MAX_ATHLETE_RATING = 95;
export const MIN_SHOOTING_RATING = 45;
export const SHOOTING_ATTRS = ['pronePrecision', 'standingPrecision', 'proneSpeed', 'standingSpeed'];

export const ATTR_LABELS = {
  sprint: 'Sprint',
  endurance: 'Endurance',
  speed: 'Vitesse',
  power: 'Puissance',
  aspiration: 'Aspiration',
  mental: 'Mental',
  recovery: 'Récupération',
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
  recovery: 'Capacité à récupérer de la fatigue entre les courses et à l’entraînement',
  pronePrecision: 'Réussite au tir couché',
  standingPrecision: 'Réussite au tir debout',
  proneSpeed: 'Rapidité d’exécution au tir couché',
  standingSpeed: 'Rapidité d’exécution au tir debout',
};

// Poids des caractéristiques dans la note globale et la valeur marchande
export const ATTR_WEIGHTS = {
  sprint: 0.09,
  endurance: 0.12,
  speed: 0.12,
  power: 0.09,
  aspiration: 0.05,
  mental: 0.07,
  recovery: 0.1,
  pronePrecision: 0.1,
  standingPrecision: 0.11,
  proneSpeed: 0.07,
  standingSpeed: 0.08,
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
    startMode: 'interval',
    startInterval: 10,
    penaltyMode: 'loop',
    penaltyLoop: 150,
    prizeBase: 7000,
    description: '10 km en 2 boucles de 5 km (1 tir par boucle : couché, debout) – départs individuels échelonnés – 1 boucle de pénalité de 150 m par cible manquée.',
  },
  pursuit: {
    key: 'pursuit',
    name: 'Poursuite',
    pack: true,
    distance: 12500,
    laps: 4,
    stages: ['prone', 'prone', 'standing', 'standing'],
    startMode: 'pursuit',
    penaltyMode: 'loop',
    penaltyLoop: 150,
    prizeBase: 8000,
    description: '12,5 km en 4 boucles de 3,125 km (1 tir par boucle : C, C, D, D) – départ en poursuite selon les temps du sprint de l’étape – 1 boucle de pénalité de 150 m par cible manquée.',
  },
  individual: {
    key: 'individual',
    name: 'Individuel',
    pack: false,
    distance: 20000,
    laps: 4,
    stages: ['prone', 'standing', 'prone', 'standing'],
    startMode: 'interval',
    startInterval: 15,
    penaltyMode: 'time',
    penaltySeconds: 60,
    prizeBase: 9000,
    description: '20 km en 4 boucles de 5 km (1 tir par boucle : C, D, C, D) – départs individuels échelonnés – 60 s de pénalité par cible manquée (pas de boucle de pénalité).',
  },
  mass: {
    key: 'mass',
    name: 'Mass Start',
    pack: true,
    distance: 15000,
    laps: 4,
    stages: ['prone', 'prone', 'standing', 'standing'],
    startMode: 'mass',
    penaltyMode: 'loop',
    penaltyLoop: 150,
    prizeBase: 12000,
    description: '15 km en 4 boucles de 3,75 km (1 tir par boucle : C, C, D, D) – 1 boucle de pénalité de 150 m par cible manquée – réservé aux 30 meilleurs coureurs de l’étape.',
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
    startMode: 'relay',
    penaltyMode: 'loop',
    penaltyLoop: 150,
    prizeBase: 18000,
    description: '4 × 7,5 km en 2 boucles de 3,75 km par relayeur (1 tir par boucle : couché, debout) – 3 balles de pioche rechargeables une à une à chaque tir, puis 1 boucle de pénalité de 150 m par cible encore debout.',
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
  1: { min: 8, max: 20, starters: 5, registrationLimit: null, label: 'Division 1' },
  2: { min: 6, max: 10, starters: 4, registrationLimit: null, label: 'Division 2' },
  3: { min: 4, max: 8, starters: 3, registrationLimit: null, label: 'Division 3' },
};

export const DIVISIONS = [1, 2, 3];
export const TEAMS_PER_DIVISION = 20;
export const EVENT_COUNT = 24;
export const CALENDAR_SLOT_COUNT = 32;
export const SEASON_WEEKS = 16;
export const MAX_FOREIGN = 2;
export const SALARY_MONTHS_EVENTS = [7, 15, 23, 31]; // créneaux (0-index), tous les quatre semaines
export const RETENTION_RATE = 0.06; // prime de conservation = 6 % de la valeur

// Catégories d'étape : importance du site, nombre de courses et multiplicateur de points.
export const CATEGORIES = {
  1: {
    key: 1,
    name: 'Catégorie 1',
    shortName: 'Cat. 1',
    pointsMultiplier: 3,
    individualRaces: 4,
    relayOptional: true,
    desc: 'Étape majeure (site le plus prestigieux) : 4 courses individuelles + éventuellement 1 relais, points ×3.',
  },
  2: {
    key: 2,
    name: 'Catégorie 2',
    shortName: 'Cat. 2',
    pointsMultiplier: 2,
    individualRaces: 3,
    relayOptional: true,
    desc: 'Étape intermédiaire : 3 courses individuelles + éventuellement 1 relais, points ×2.',
  },
  3: {
    key: 3,
    name: 'Catégorie 3',
    shortName: 'Cat. 3',
    pointsMultiplier: 1,
    individualRaces: 2,
    relayOptional: false,
    desc: 'Étape secondaire : 2 courses individuelles, sans relais, points ×1.',
  },
};

// Plans d'entraînement individuels des athlètes (hors infrastructures du club).
export const TRAINING_INTENSITIES = [
  { key: 0, name: 'Léger', desc: 'Progresser plus lentement, limiter la fatigue.' },
  { key: 1, name: 'Normal', desc: 'Équilibre entre progression et fatigue.' },
  { key: 2, name: 'Intense', desc: 'Progresser plus vite, accumuler plus de fatigue.' },
];

export const TRAINING_FOCUSES = {
  equilibre: {
    key: 'equilibre',
    name: 'Équilibré',
    icon: '⚖️',
    desc: 'Développement homogène de toutes les caractéristiques.',
    attrs: PURE_ATTRS,
    progression: 1,
    recoveryBonus: 0,
  },
  vitesse: {
    key: 'vitesse',
    name: 'Vitesse & puissance',
    icon: '⚡',
    desc: 'Favorise sprint, vitesse et puissance ; développe moins les autres axes.',
    attrs: ['sprint', 'speed', 'power'],
    progression: 1,
    recoveryBonus: 0,
  },
  endurance: {
    key: 'endurance',
    name: 'Endurance & aspiration',
    icon: '🫁',
    desc: 'Favorise endurance et aspiration, utiles sur les longues distances et en peloton.',
    attrs: ['endurance', 'aspiration'],
    progression: 1,
    recoveryBonus: 0,
  },
  tir: {
    key: 'tir',
    name: 'Tir',
    icon: '🎯',
    desc: 'Favorise précision et vitesse de tir (couché et debout).',
    attrs: ['pronePrecision', 'standingPrecision', 'proneSpeed', 'standingSpeed'],
    progression: 1,
    recoveryBonus: 0,
  },
  recuperation: {
    key: 'recuperation',
    name: 'Récupération & repos',
    icon: '🛌',
    desc: 'Séance allégée : développement réduit, mais récupération de fatigue nettement renforcée et axe Récupération développé.',
    attrs: ['recovery'],
    progression: 0.35,
    recoveryBonus: 9,
  },
};

export const DEFAULT_TRAINING = { intensity: 1, focus: 'equilibre' };

// Statuts d'un athlète dans son équipe : volume de courses attendu et sensibilité au temps de jeu.
export const TEAM_STATUSES = {
  meneur: { key: 'meneur', name: 'Meneur', share: 1.0, desc: 'Attendu sur presque toutes les courses de l’équipe.' },
  cadre: { key: 'cadre', name: 'Cadre', share: 0.75, desc: 'Attendu sur une grande partie des courses.' },
  rotation: { key: 'rotation', name: 'Rotation', share: 0.5, desc: 'Attendu sur environ la moitié des courses.' },
  espoir: { key: 'espoir', name: 'Espoir', share: 0.25, desc: 'Jeune ou remplaçant : peu de courses attendues, il doit saisir sa chance.' },
};

// Traits de personnalité / mentalité (ils influencent le moral, l'évolution et la course).
export const TRAITS = {
  professionnel: {
    name: 'Professionnel',
    desc: 'Travailleur et régulier : progresse plus vite et garde la tête froide même dans les courses sans enjeu.',
    icon: '🎯',
  },
  jovial: {
    name: 'Jovial',
    desc: 'Bonne humeur contagieuse : améliore le moral de ses coéquipiers présents et récupère mieux de la fatigue.',
    icon: '😄',
  },
  positif: {
    name: 'Positif',
    desc: 'Voit le bon côté des choses : son moral remonte naturellement plus vite et résiste aux mauvais résultats.',
    icon: '🌞',
  },
  negatif: {
    name: 'Négatif',
    desc: 'Doute vite : son moral chute davantage quand il est laissé au repos ou lorsqu’il rate sa course.',
    icon: '🌧️',
  },
  morose: {
    name: 'Morose',
    desc: 'Moral de base bas et enthousiasme qui revient lentement, mais comportement très constant.',
    icon: '😔',
  },
  gagneur: {
    name: 'Gagneur',
    desc: 'Vit pour la victoire : son moral explose sur les podiums, il supporte mal de ne pas courir et se dépasse dans le sprint final.',
    icon: '🔥',
  },
  leader: {
    name: 'Leader',
    desc: 'Tire l’équipe vers le haut : booste le moral et la confiance de ses coéquipiers alignés à ses côtés.',
    icon: '👑',
  },
  travailleur: {
    name: 'Travailleur',
    desc: 'Enchaîne les séances : progresse plus vite à l’entraînement mais accumule plus de fatigue.',
    icon: '🛠️',
  },
  irregulier: {
    name: 'Irrégulier',
    desc: 'Capable du meilleur comme du pire : sa performance varie beaucoup d’une course à l’autre.',
    icon: '🎲',
  },
  stable: {
    name: 'Stable',
    desc: 'Sang-froid à toute épreuve : peu sensible à la pression et aux variations de moral.',
    icon: '🧊',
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
    desc: 'Réduit la fatigue chaque semaine (+4 points par niveau) et renforce l’effet de la caractéristique Récupération.',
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

// Chaque niveau supplémentaire coûte deux fois plus cher que le précédent :
// niveau 0 → 1 : baseCost, 1 → 2 : 2×baseCost, 2 → 3 : 4×baseCost, etc.
export const FACILITY_COST_MULTIPLIER = 2;

export function facilityUpgradeCost(defOrKey, level) {
  const def = typeof defOrKey === 'string' ? FACILITIES[defOrKey] : defOrKey;
  if (!def) return 0;
  return Math.round(def.baseCost * Math.pow(FACILITY_COST_MULTIPLIER, Math.max(0, Math.floor(Number(level) || 0))));
}

export const INFRA_DEFAULT = { training: 1, shooting: 1, gym: 1, recovery: 1, academy: 0 };

export const BUDGET_BY_DIVISION = { 1: 260000, 2: 130000, 3: 65000 };
export const LEVEL_BY_DIVISION = { 1: 0.72, 2: 0.5, 3: 0.3 };

// Niveaux de départ des infrastructures selon la division. Les clubs de D1 et D2
// disposent déjà d'installations partiellement développées, mais jamais du
// niveau maximum, afin de conserver une marge de progression.
export const INITIAL_INFRA_RANGES = {
  1: { training: [3, 4], shooting: [3, 4], gym: [3, 4], recovery: [3, 4], academy: [1, 3] },
  2: { training: [2, 3], shooting: [2, 3], gym: [2, 3], recovery: [2, 3], academy: [1, 2] },
  3: { training: [1, 1], shooting: [1, 1], gym: [1, 1], recovery: [1, 1], academy: [0, 0] },
};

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
    eventNames: ['Le Grand-Bornand', 'Les Rousses'],
    firstNames: [
      'Lucas', 'Hugo', 'Théo', 'Louis', 'Gabriel', 'Arthur', 'Jules', 'Adam', 'Raphaël', 'Nathan', 'Enzo', 'Léo',
      'Mathis', 'Tom', 'Noah', 'Ethan', 'Maxime', 'Antoine', 'Clément', 'Quentin', 'Baptiste', 'Romain', 'Valentin',
      'Simon', 'Julien', 'Pierre', 'Paul', 'Émile', 'Marius', 'Célestin', 'Timéo', 'Malo', 'Corentin', 'Loïc',
      'Benoît', 'Florian', 'Damien', 'Yann', 'Gaël', 'Mathieu', 'Alexis', 'Ronan', 'Thibault', 'Kévin', 'Sylvain', 'Aurélien',
    ],
    lastNames: [
      'Martin', 'Bernard', 'Dubois', 'Thomas', 'Robert', 'Richard', 'Petit', 'Durand', 'Leroy', 'Moreau',
      'Simon', 'Laurent', 'Lefebvre', 'Michel', 'Garcia', 'David', 'Bertrand', 'Roux', 'Vincent',
      'Fournier', 'Morel', 'Girard', 'André', 'Mercier', 'Dupont', 'Lambert', 'Bonnet', 'François',
      'Martinez', 'Legrand', 'Garnier', 'Faure', 'Rousseau', 'Blanc', 'Guérin', 'Muller', 'Henry',
      'Roussel', 'Nicolas', 'Perrin', 'Morin', 'Mathieu', 'Gauthier', 'Dumont', 'Lopez', 'Fontaine',
      'Chevalier', 'Robin', 'Masson', 'Sanchez', 'Gérard', 'Boyer', 'Denis', 'Lemaire', 'Duval', 'Joly',
      'Gautier', 'Roger', 'Roche', 'Roy', 'Noël', 'Meyer', 'Meunier', 'Marchand', 'Dufour', 'Blanchard',
      'Barbier', 'Brun', 'Dumas', 'Brunet', 'Schmitt', 'Colin', 'Humbert', 'Lemoine', 'Dupré', 'Poirier',
      'Charpentier', 'Gaillard', 'Chevallier', 'Bertin', 'Lacroix', 'Boucher', 'Caron', 'Picard',
      'Baron', 'Leroux', 'Vidal', 'Rivière', 'Renard', 'Lucas', 'Brunel', 'Delorme', 'Arnaud', 'Benoit',
      'Chauvin', 'Cordier', 'Delaunay', 'Duhamel', 'Dupuis', 'Ferrand', 'Fouquet', 'Galli', 'Gaudin',
      'Giraud', 'Guerin', 'Hamon', 'Hervé', 'Joubert', 'Lamy', 'Langlois', 'Laporte', 'Leclerc',
      'Lecomte', 'Leduc', 'Lefèvre', 'Lévêque', 'Marchal', 'Marin', 'Marquis', 'Maurin', 'Ménard',
      'Millet', 'Morvan', 'Moulin', 'Nadal', 'Naudin', 'Neveu', 'Olivier', 'Paris', 'Pascal', 'Payet',
      'Pelletier', 'Perez', 'Perrier', 'Perrot', 'Pichon', 'Pons', 'Prévost', 'Raymond', 'Régis',
      'Renaud', 'Rey', 'Rue', 'Sadoul', 'Salmon', 'Samson', 'Sauvage', 'Séguy', 'Tessier', 'Thibault',
      'Thuillier', 'Torres', 'Toussaint', 'Valentin', 'Vasseur', 'Verdier', 'Vernet', 'Vial', 'Vigneron',
      'Villa', 'Weber',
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
    eventNames: ['Oberhof', 'Ruhpolding', 'Altenberg'],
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
      'Adler', 'Bachmann', 'Bayer', 'Berg', 'Bernhardt', 'Binder', 'Breuer', 'Bruckner', 'Buchner', 'Bürger', 'Busch', 'Dörfler', 'Eberhardt', 'Eckert', 'Engel', 'Ernst', 'Fiedler', 'Fink', 'Fleischer', 'Frey', 'Gärtner', 'Geiger', 'Gerber', 'Glaser', 'Götz', 'Hamm', 'Hauser', 'Hein', 'Hellmann', 'Henkel', 'Herrmann', 'Hes', 'Hildebrandt', 'Hiller', 'Horn', 'Hübner', 'Jansen', 'John', 'Kappel', 'Kaufmann', 'Kern', 'Kessler', 'Kirchner', 'Klinger', 'Klose', 'Knoll', 'Kramer', 'Krell', 'Kühn', 'Kuhn', 'Lenz', 'Lutz', 'Maier', 'Mann', 'Marquardt', 'Martin', 'Mayer', 'Meissner', 'Merkel', 'Michael', 'Michel', 'Naumann', 'Neumeier', 'Noll', 'Nowak', 'Ortmann', 'Pabst', 'Pape', 'Pfeiffer', 'Pohl', 'Preuß', 'Rau', 'Reinhardt', 'Riedel', 'Ritter', 'Rupp', 'Sauer', 'Schaller', 'Schenk', 'Scherer', 'Seifert', 'Simon', 'Sonnenschein', 'Specht', 'Stark', 'Steiner', 'Stephan', 'Stoll', 'Strauß', 'Thiele', 'Thomas', 'Ulrich', 'Voigt', 'Walter', 'Wegner', 'Wehner', 'Wendt', 'Westphal', 'Wirth', 'Wolff', 'Zimmer'],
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
    eventNames: ['Holmenkollen', 'Beitostølen'],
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
      'Aalborg', 'Aanstad', 'Aasen', 'Arnesen', 'Bakke', 'Bakker', 'Berntsen', 'Bjerkan', 'Blom', 'Borge', 'Brakstad', 'Brevik', 'Bru', 'Brustad', 'Bye', 'Bøe', 'Carlsen', 'Christensen', 'Eid', 'Ek', 'Eliassen', 'Ellingsen', 'Evensen', 'Fjell', 'Foss', 'Furuseth', 'Gran', 'Gulbrandsen', 'Haga', 'Harestad', 'Haugland', 'Helland', 'Henriksen', 'Hermansen', 'Hildebrand', 'Holmen', 'Holte', 'Hovland', 'Husby', 'Høglund', 'Kaspersen', 'Kildahl', 'Kjær', 'Knutson', 'Kolstad', 'Krag', 'Kristensen', 'Lasse', 'Lind', 'Lydersen', 'Madsen', 'Magnussen', 'Martinsen', 'Myklebust', 'Nordhagen', 'Rasmussen', 'Reiten', 'Riis', 'Rydland', 'Sand', 'Simonsen', 'Sivertsen', 'Skjær', 'Solvang', 'Stensrud', 'Stokke', 'Strøm', 'Sund', 'Sunde', 'Tobiassen', 'Torgersen', 'Vinje', 'Vold', 'Wold', 'Øen', 'Østby'],
    sponsors: [
      'Fjordbank', 'Nordlys Energi', 'SkiUtstyr AS', 'VinterForsikring', 'Havbruk Norge', 'TindeRåd', 'PolarTeknikk',
      'Vestland Kraft', 'Ski Transport', 'Fjellhotell', 'Snøsikker', 'Langrenn & Co',
    ],
  },
];

COUNTRIES_RAW.push(...ADDITIONAL_COUNTRIES);
for (const country of COUNTRIES_RAW) country.strength = NATION_STRENGTH[country.code];
export const COUNTRIES = COUNTRIES_RAW;
export const COUNTRY_BY_CODE = Object.fromEntries(COUNTRIES_RAW.map((c) => [c.code, c]));
export const COUNTRY_CODES = COUNTRIES_RAW.map((c) => c.code);

// Liste de tous les sites de course (les « parcours préférés » référencent désormais ces lieux).
export const VENUE_NAMES = [...new Set([...COUNTRIES_RAW.flatMap((c) => c.eventNames), ...WORLD_VENUES.map((v) => v.name)])];

// Hiérarchie des sites : catégorie 1 = sites les plus prestigieux, catégorie 2 = intermédiaires,
// catégorie 3 = sites secondaires. Chaque saison comporte 8 étapes classiques de chaque catégorie.
export const VENUE_TIERS = {
  1: ['Le Grand-Bornand', 'Oberhof', 'Holmenkollen'],
  2: ['Ruhpolding', 'Beitostølen'],
  3: ['Les Rousses', 'Altenberg'],
};

export const VENUE_INFO = {};
for (const c of COUNTRIES_RAW) {
  for (const name of c.eventNames) {
    let category = WORLD_VENUES.some((site) => site.name === name) ? 1 : 3;
    if (VENUE_TIERS[1].includes(name)) category = 1;
    else if (VENUE_TIERS[2].includes(name)) category = 2;
    VENUE_INFO[name] = { name, country: c.code, countryName: c.name, flag: c.flag, category };
  }
}

for (const site of WORLD_VENUES) {
  VENUE_INFO[site.name] ||= { ...site, category: 1, countryName: COUNTRY_BY_CODE[site.country]?.name || { AUT: 'Autriche' }[site.country] || site.country };
}

// Le monde de Biathlon Academy est actuellement 100 % masculin.
// Cette liste sert à migrer les parties existantes qui auraient été générées avant ce choix.
export const PREVIOUSLY_GENERATED_FEMALE_NAMES = [
  'Léonie', 'Camille', 'Chloé', 'Manon', 'Julie', 'Léa', 'Emma', 'Clara', 'Inès', 'Anaïs', 'Lina', 'Jade', 'Louise', 'Zoé',
  'Lena', 'Anna', 'Marie', 'Sophie', 'Laura', 'Julia', 'Katharina', 'Franziska', 'Johanna', 'Hannah', 'Lea', 'Mia', 'Emilia',
  'Ingrid', 'Marte', 'Tiril', 'Ragnhild', 'Ida', 'Karoline', 'Synnøve', 'Astrid', 'Kari', 'Ingvild', 'Thea', 'Maren', 'Solveig', 'Tuva',
];
