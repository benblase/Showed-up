// Sportarten und ihre Zusatzfelder. Neue Sportart: hier in die passende Gruppe eintragen und das Icon in icons.js.
// Die id steht in den Sessions, also nie ändern. Erlaubt sind nur Kleinbuchstaben (Prüfregel sport_id).
// fields: 'workout' (Trainingsart, Mehrfachauswahl), 'distance' (km), 'variant' (Einfachauswahl aus variants), 'steps' (Schrittzahl)
// noTime: Sportart ohne Uhrzeit und Dauer, es zählt nur der Tag
const sport = (id, label, fields = [], more = {}) => ({ id, label, fields, ...more });
const KM = ['distance'];
const PACE = { pace: true }; // Tempo in min/km
const SPEED = { speed: true }; // Tempo in km/h
export const SPORT_GROUPS = [
  { id: 'studio', label: 'Fitnessstudio', sports: [
    sport('gym', 'Fitnessstudio', ['workout']),
    sport('indoorbike', 'Indoor-Rad', KM, SPEED),
    sport('treadmill', 'Laufband', KM, PACE),
    sport('elliptical', 'Crosstrainer', KM),
    sport('ergometer', 'Rudergerät', KM),
    sport('stairmaster', 'Stairmaster'),
    sport('hiit', 'HIIT-Kurs'),
    sport('functional', 'Functional'),
    sport('crossfit', 'CrossFit'),
    sport('calisthenics', 'Calisthenics'),
    sport('jumprope', 'Seilspringen'),
  ] },
  { id: 'foot', label: 'Joggen und Gehen', sports: [
    sport('run', 'Joggen', KM, PACE),
    sport('trail', 'Trailrunning', KM, PACE),
    sport('walk', 'Gehen', KM),
    sport('hike', 'Wandern', KM),
    sport('steps', '20.000 Schritte', ['steps'], { noTime: true }),
  ] },
  { id: 'bikes', label: 'Radfahren', sports: [
    sport('bike', 'Fahrradfahren', KM, SPEED),
    sport('roadbike', 'Rennrad', KM, SPEED),
    sport('mtb', 'Mountainbike', KM, SPEED),
    sport('ebike', 'E-Bike', KM, SPEED),
  ] },
  { id: 'mind', label: 'Yoga und Mobility', sports: [
    sport('mobility', 'Mobility'),
    sport('yoga', 'Yoga'),
    sport('pilates', 'Pilates'),
    sport('stretch', 'Dehnen'),
  ] },
  { id: 'racket', label: 'Schlägersport', sports: [
    sport('padel', 'Padel', ['variant'], { variants: ['Match', 'Training'] }),
    sport('tennis', 'Tennis'),
    sport('tabletennis', 'Tischtennis'),
    sport('badminton', 'Badminton'),
    sport('squash', 'Squash'),
  ] },
  { id: 'team', label: 'Ballsport', sports: [
    sport('soccer', 'Fußball'),
    sport('basketball', 'Basketball'),
    sport('volleyball', 'Volleyball'),
    sport('beachvolleyball', 'Beachvolleyball'),
    sport('handball', 'Handball'),
    sport('football', 'Football'),
    sport('hockey', 'Hockey'),
  ] },
  { id: 'water', label: 'Wassersport', sports: [
    sport('swim', 'Schwimmen', KM),
    sport('surf', 'Surfen'),
    sport('sup', 'Stand-up-Paddling', KM),
    sport('kitesurf', 'Kitesurfen'),
    sport('windsurf', 'Windsurfen'),
    sport('wakeboard', 'Wakeboard'),
    sport('rowing', 'Rudern', KM),
    sport('kayak', 'Kajak', KM),
    sport('sailing', 'Segeln'),
    sport('diving', 'Tauchen'),
  ] },
  { id: 'winter', label: 'Wintersport', sports: [
    sport('snow', 'Ski', KM), // hieß vor 1.17 „Ski & Snowboard“, daher die id
    sport('snowboard', 'Snowboard', KM),
    sport('crosscountry', 'Langlauf', KM),
    sport('skitour', 'Skitour', KM),
    sport('iceskate', 'Schlittschuh'),
    sport('icehockey', 'Eishockey'),
    sport('sled', 'Rodeln'),
  ] },
  { id: 'fight', label: 'Kampfsport', sports: [
    sport('box', 'Boxen'),
    sport('kickbox', 'Kickboxen'),
    sport('mma', 'MMA'),
    sport('karate', 'Karate'),
    sport('judo', 'Judo'),
    sport('fencing', 'Fechten'),
  ] },
  { id: 'more', label: 'Mehr', sports: [
    sport('climb', 'Klettern'),
    sport('boulder', 'Bouldern'),
    sport('dance', 'Tanzen'),
    sport('gymnastics', 'Turnen'),
    sport('golf', 'Golf'),
    sport('riding', 'Reiten'),
    sport('skateboard', 'Skateboard'),
    sport('inline', 'Inlineskaten', KM),
    sport('other', 'Sonstiges'),
  ] },
];
export const SPORTS = SPORT_GROUPS.flatMap((g) => g.sports.map((s) => ({ ...s, group: g.id })));

// Favoriten (profiles.favorites): Sport-ids in Reihenfolge, null = nichts selbst gewählt.
// Dann gelten die meistgenutzten Sportarten der Person, aufgefüllt mit diesen gängigen.
export const DEFAULT_FAVORITES = ['gym', 'run', 'bike', 'swim', 'yoga', 'walk'];
export const MAX_FAVORITES = 12; // wie die Prüfregel favorites_shape in der Datenbank

export const MIN_STEPS = 20000; // ab hier zählt der Tag, zugleich Voreinstellung im Scroll-Rad

export const WORKOUTS = ['Push', 'Pull', 'Beine', 'Oberkörper', 'Unterkörper', 'Ganzkörper', 'Core', 'Cardio'];

// Importierte Trainings, deren Sportart nicht erkennbar war (steht nicht zur Auswahl)
const OPEN = { id: 'open', label: 'Sportart offen', fields: [] };
const BY_ID = new Map(SPORTS.map((s) => [s.id, s]));
export const sportById = (id) => BY_ID.get(id) || OPEN;
export const sportName = (id) => sportById(id).label;

// Suche: Name zuerst, dann andere Namen, dann die Gruppe („Schläger“ zeigt alle Schlägersportarten)
const ALIASES = {
  gym: 'Gym Krafttraining Kraftsport Gewichte Bodybuilding Workout McFit', indoorbike: 'Spinning Cycling Ergometer Heimtrainer Peloton', treadmill: 'Treadmill Laufen', elliptical: 'Ellipsentrainer Stepper',
  ergometer: 'Rudermaschine Rower Rudern', stairmaster: 'Treppe Treppensteigen Stepper', hiit: 'Intervall Zirkeltraining Bootcamp Tabata Kurs', functional: 'Kettlebell Zirkeltraining Hyrox', crossfit: 'Hyrox WOD',
  calisthenics: 'Klimmzüge Liegestütze Eigengewicht', jumprope: 'Springseil', run: 'Laufen Rennen Running Jogging Dauerlauf Marathon', trail: 'Geländelauf Berglauf Laufen', walk: 'Spazieren Spaziergang Walking', hike: 'Hiking Bergsteigen Trekking',
  steps: 'Schrittzähler 20000', bike: 'Radfahren Rad Cycling', roadbike: 'Radfahren Gravel', mtb: 'MTB Radfahren Downhill', ebike: 'Elektrorad Pedelec', mobility: 'Beweglichkeit Faszien Blackroll', pilates: 'Reformer', stretch: 'Stretching',
  padel: 'Paddle', tabletennis: 'Ping Pong', badminton: 'Federball', soccer: 'Soccer Fussball Kicken', football: 'American', beachvolleyball: 'Beach', hockey: 'Feldhockey', swim: 'Bahnen Kraulen', surf: 'Wellenreiten Surfing',
  sup: 'SUP Paddeln', kitesurf: 'Kiten Kitesurfing', wakeboard: 'Wasserski', kayak: 'Kanu Paddeln', diving: 'Schnorcheln', snow: 'Skifahren Alpin', snowboard: 'Snowboarden', crosscountry: 'Skilanglauf', skitour: 'Tourengehen', iceskate: 'Eislaufen', sled: 'Schlitten',
  box: 'Boxing', kickbox: 'Muay Thai Thaiboxen', mma: 'Mixed Martial Arts Grappling', karate: 'Taekwondo', judo: 'Jiu Jitsu BJJ Ringen', climb: 'Climbing', boulder: 'Klettern Bouldering', dance: 'Dance Zumba Ballett', gymnastics: 'Gymnastik', riding: 'Pferd',
  skateboard: 'Skaten', inline: 'Rollschuh Skaten Inliner',
};
const plain = (t) => t.toLowerCase().replaceAll('ß', 'ss').normalize('NFD').replace(/[^a-z0-9 ]/g, '');
const INDEX = SPORT_GROUPS.flatMap((g) => g.sports.map((s) => [s.id, plain(s.label), plain(ALIASES[s.id] || ''), plain(g.label)]));
export function searchSports(text) {
  const q = plain(text).trim();
  if (!q) return [];
  const starts = (t) => t.startsWith(q) || t.includes(` ${q}`);
  const rank = ([, label, alias, group]) => [starts(label), alias.startsWith(q), starts(alias), label.includes(q), starts(group)].indexOf(true);
  return INDEX.map((x) => [rank(x), x[0]]).filter(([n]) => n >= 0).sort((a, b) => a[0] - b[0]).map(([, id]) => sportById(id));
}
