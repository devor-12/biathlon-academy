// Référence : Coupe des nations masculine IBU 2025/26 (dernière saison complète).
// Les écarts de niveau sont un réglage de jeu, et non une conversion officielle.
export const NATION_STRENGTH = {
  NOR: { rank: 1, points: 7466, offset: 0.06 },
  FRA: { rank: 2, points: 7027, offset: 0.045 },
  SWE: { rank: 3, points: 6696, offset: 0.025 },
  GER: { rank: 4, points: 6180, offset: 0 },
  ITA: { rank: 5, points: 5724, offset: -0.025 },
  CZE: { rank: 6, points: 5536, offset: -0.04 },
  USA: { rank: 7, points: 5340, offset: -0.05 },
  FIN: { rank: 8, points: 5204, offset: -0.06 },
  SUI: { rank: 9, points: 5051, offset: -0.075 },
  SLO: { rank: 10, points: 4708, offset: -0.09 },
};

export const ADDITIONAL_COUNTRIES = [
  {
    code: 'SWE', name: 'Suède', flag: '🇸🇪',
    cities: ['Östersund', 'Sollefteå', 'Falun', 'Mora', 'Torsby', 'Idre', 'Åre', 'Sveg', 'Lima', 'Boden', 'Kiruna', 'Gällivare', 'Umeå', 'Piteå', 'Skellefteå', 'Luleå', 'Sundsvall', 'Härnösand', 'Örnsköldsvik', 'Sälen'],
    patterns: ['SK', 'IF', 'IK', 'Team', 'Nordic'], eventNames: ['Östersund'],
    firstNames: ['Erik', 'Johan', 'Martin', 'Sebastian', 'Viktor', 'Jesper', 'Emil', 'Anton', 'Oscar', 'Nils', 'Axel', 'Gustav', 'Isak', 'William', 'Arvid'],
    lastNames: ['Andersson', 'Johansson', 'Karlsson', 'Nilsson', 'Eriksson', 'Larsson', 'Olsson', 'Persson', 'Svensson', 'Gustafsson', 'Pettersson', 'Jonsson', 'Lindberg', 'Bergström', 'Lundgren', 'Lindström', 'Sundberg', 'Berglund', 'Holm', 'Nyström'],
    sponsors: ['Nordisk Bank', 'Skog Energi', 'Fjäll Sport', 'Vinter Optik', 'Svensk Teknik', 'Norr Transport'],
  },
  {
    code: 'ITA', name: 'Italie', flag: '🇮🇹',
    cities: ['Anterselva', 'Brunico', 'Dobbiaco', 'Valdidentro', 'Livigno', 'Bormio', 'Tesero', 'Predazzo', 'Cavalese', 'Moena', 'Asiago', 'Forni Avoltri', 'Sappada', 'Tarvisio', 'Cortina', 'Vipiteno', 'Bressanone', 'Val Ridanna', 'Passo Lavazè', 'Clusone'],
    patterns: ['SC', 'ASD', 'Team', 'GS', 'Nordic'], eventNames: [],
    firstNames: ['Luca', 'Marco', 'Matteo', 'Tommaso', 'Davide', 'Andrea', 'Lorenzo', 'Giacomo', 'Pietro', 'Giovanni', 'Lukas', 'Patrick', 'Dominik', 'Simon', 'Thomas'],
    lastNames: ['Rossi', 'Bianchi', 'Conti', 'Romano', 'Ricci', 'Marino', 'Costa', 'Ferrari', 'Gallo', 'Fontana', 'Moretti', 'De Luca', 'Rizzo', 'Lombardi', 'Barbieri', 'Hofer', 'Mair', 'Gruber', 'Leitner', 'Huber'],
    sponsors: ['Banca delle Alpi', 'Energia Dolomiti', 'Ottica Neve', 'Alpine Motori', 'Latte Montagna', 'Trasporti Nord'],
  },
  {
    code: 'CZE', name: 'Tchéquie', flag: '🇨🇿',
    cities: ['Nové Město', 'Jablonec', 'Liberec', 'Vrchlabí', 'Jilemnice', 'Harrachov', 'Trutnov', 'Jeseník', 'Šumperk', 'Vimperk', 'Prachatice', 'Žďár nad Sázavou', 'Letohrad', 'Jablonné', 'Tanvald', 'Desná', 'Jáchymov', 'Boží Dar', 'Karlovy Vary', 'Hlinsko'],
    patterns: ['SK', 'TJ', 'BK', 'Team', 'Nordic'], eventNames: ['Nové Město'],
    firstNames: ['Jakub', 'Michal', 'Tomáš', 'Jan', 'Ondřej', 'Adam', 'Mikuláš', 'Jonáš', 'Matěj', 'David', 'Pavel', 'Lukáš', 'Martin', 'Filip', 'Vojtěch'],
    lastNames: ['Novák', 'Svoboda', 'Novotný', 'Dvořák', 'Černý', 'Procházka', 'Kučera', 'Veselý', 'Horák', 'Němec', 'Marek', 'Pospíšil', 'Hájek', 'Jelínek', 'Král', 'Růžička', 'Beneš', 'Fiala', 'Sedláček', 'Doležal'],
    sponsors: ['Horská Banka', 'Sever Energie', 'Zimní Sport', 'Česká Optika', 'Lesní Technika', 'Morava Transport'],
  },
  {
    code: 'USA', name: 'États-Unis', flag: '🇺🇸',
    cities: ['Lake Placid', 'Fort Kent', 'Presque Isle', 'Craftsbury', 'Jericho', 'Soldier Hollow', 'Park City', 'Bozeman', 'West Yellowstone', 'Anchorage', 'Fairbanks', 'Bend', 'Sun Valley', 'Truckee', 'Tahoe City', 'Duluth', 'Minneapolis', 'Hayward', 'Steamboat Springs', 'Jackson'],
    patterns: ['SC', 'Nordic', 'Team', 'BC', 'Ski Club'], eventNames: [],
    firstNames: ['Jack', 'Ben', 'Jake', 'Campbell', 'Sean', 'Paul', 'Thomas', 'Andrew', 'Matthew', 'Daniel', 'James', 'William', 'Noah', 'Ethan', 'Samuel'],
    lastNames: ['Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Miller', 'Davis', 'Wilson', 'Anderson', 'Taylor', 'Thomas', 'Moore', 'Martin', 'Jackson', 'Thompson', 'White', 'Harris', 'Clark', 'Lewis', 'Walker'],
    sponsors: ['Northern Credit', 'Mountain Energy', 'Snowline Optics', 'Summit Equipment', 'Pine Transport', 'Winter Nutrition'],
  },
  {
    code: 'FIN', name: 'Finlande', flag: '🇫🇮',
    cities: ['Kontiolahti', 'Joensuu', 'Lahti', 'Vuokatti', 'Kuopio', 'Rovaniemi', 'Oulu', 'Kajaani', 'Sotkamo', 'Lieksa', 'Ilomantsi', 'Kuhmo', 'Iisalmi', 'Nurmes', 'Jyväskylä', 'Jämsä', 'Keuruu', 'Hämeenlinna', 'Tampere', 'Imatra'],
    patterns: ['SK', 'HS', 'Team', 'Nordic', 'BC'], eventNames: ['Kontiolahti'],
    firstNames: ['Eero', 'Tero', 'Otto', 'Tuomas', 'Jaakko', 'Lauri', 'Mikko', 'Jussi', 'Antti', 'Juho', 'Ville', 'Aleksi', 'Aapo', 'Matti', 'Samu'],
    lastNames: ['Korhonen', 'Virtanen', 'Mäkinen', 'Nieminen', 'Mäkelä', 'Hämäläinen', 'Laine', 'Heikkinen', 'Koskinen', 'Järvinen', 'Lehtonen', 'Lehtinen', 'Saarinen', 'Salminen', 'Heinonen', 'Niemi', 'Heikkilä', 'Kinnunen', 'Salonen', 'Turunen'],
    sponsors: ['Pohjoinen Pankki', 'Metsä Energia', 'Lumi Sport', 'Sisu Tekniikka', 'Järvi Kuljetus', 'Tunturi Optiikka'],
  },
  {
    code: 'SUI', name: 'Suisse', flag: '🇨🇭',
    cities: ['Lenzerheide', 'Davos', 'St. Moritz', 'Pontresina', 'Samedan', 'Zernez', 'Scuol', 'Andermatt', 'Engelberg', 'Goms', 'Ulrichen', 'Obergoms', 'Einsiedeln', 'Schwyz', 'Gibswil', 'Kandersteg', 'Adelboden', 'Gstaad', 'Le Brassus', 'La Vallée'],
    patterns: ['SC', 'Ski Club', 'Team', 'Nordic', 'BC'], eventNames: [],
    firstNames: ['Niklas', 'Jeremy', 'Sebastian', 'Lukas', 'Joscha', 'Serafin', 'Simon', 'Andrin', 'Roman', 'Florian', 'Luca', 'Noé', 'Julien', 'Nicolas', 'Loïc'],
    lastNames: ['Müller', 'Meier', 'Schmid', 'Keller', 'Weber', 'Huber', 'Meyer', 'Steiner', 'Fischer', 'Brunner', 'Gerber', 'Baumann', 'Frei', 'Moser', 'Furrer', 'Bachmann', 'Wyss', 'Bühler', 'Dubois', 'Favre'],
    sponsors: ['Banque des Cimes', 'Alpen Energie', 'Helvetia Optik', 'Präzision Sport', 'Glacier Transport', 'Lait des Alpes'],
  },
  {
    code: 'SLO', name: 'Slovénie', flag: '🇸🇮',
    cities: ['Pokljuka', 'Bled', 'Bohinj', 'Kranj', 'Tržič', 'Žiri', 'Logatec', 'Ljubljana', 'Maribor', 'Celje', 'Velenje', 'Jesenice', 'Radovljica', 'Kranjska Gora', 'Rateče', 'Medvode', 'Škofja Loka', 'Kamnik', 'Ribnica', 'Cerknica'],
    patterns: ['SK', 'SD', 'Team', 'Nordic', 'BK'], eventNames: [],
    firstNames: ['Jakov', 'Miha', 'Rok', 'Lovro', 'Alex', 'Vid', 'Luka', 'Žiga', 'Matej', 'Jan', 'Tilen', 'Domen', 'Anže', 'Nejc', 'Jure'],
    lastNames: ['Novak', 'Horvat', 'Kovačič', 'Krajnc', 'Zupančič', 'Potočnik', 'Kovač', 'Mlakar', 'Kos', 'Vidmar', 'Golob', 'Turk', 'Božič', 'Kralj', 'Korošec', 'Bizjak', 'Zupan', 'Rozman', 'Kavčič', 'Hribar'],
    sponsors: ['Triglav Banka', 'Gorska Energija', 'Sneg Sport', 'Jezero Optika', 'Sever Transport', 'Alpska Tehnika'],
  },
];
