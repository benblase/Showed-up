// Sweatpoints: Punkte für Anstrengung, Voreinstellung je Sportart. Die Hauptzahl bleiben die aktiven Tage.
// Gerechnet wird immer frisch aus Distanz, Dauer oder Schritten, gespeichert wird nichts.
// Vorgabe: 700 m Joggen = 1 Punkt. Alles andere ist daran nach Anstrengung ausgerichtet.
// KM: [Kilometer, Minuten] für einen Punkt. Die Minuten gelten, wenn keine Distanz eingetragen ist.
const KM = {
  run: [0.7, 4], treadmill: [0.7, 4], trail: [0.6, 4], walk: [1, 12], hike: [0.8, 10],
  bike: [2, 6], indoorbike: [2, 6], roadbike: [2.5, 5], mtb: [1.5, 5], ebike: [4, 10],
  elliptical: [1, 6], ergometer: [1, 5], rowing: [1, 6], swim: [0.2, 5], sup: [0.8, 10], kayak: [0.8, 8],
  crosscountry: [1, 5], skitour: [0.7, 6], inline: [1.5, 6],
};
// MIN: Minuten für einen Punkt. Ski und Snowboard nach Zeit, weil die Distanz oft den Lift enthält
const MIN = {
  gym: 6, stairmaster: 4, hiit: 4, functional: 5, crossfit: 4, calisthenics: 6, jumprope: 4,
  mobility: 15, yoga: 12, pilates: 10, stretch: 20,
  padel: 6, tennis: 6, tabletennis: 10, badminton: 6, squash: 4,
  soccer: 5, basketball: 5, volleyball: 8, beachvolleyball: 5, handball: 5, football: 5, hockey: 5,
  surf: 8, kitesurf: 6, windsurf: 8, wakeboard: 6, sailing: 15, diving: 10,
  snow: 15, snowboard: 15, iceskate: 6, icehockey: 5, sled: 10,
  box: 4, kickbox: 4, mma: 4, karate: 5, judo: 5, fencing: 6,
  climb: 8, boulder: 8, dance: 7, gymnastics: 8, golf: 15, riding: 12, skateboard: 8,
};
const OTHER = 10; // Sonstiges und alles ohne eigenen Wert
const STEPS = 2000;

// Ganze Punkte je Training, damit die Summe zu den einzelnen Karten passt
export function pointsFor({ sport, mins = 0, km = 0, steps = 0 }) {
  if (sport === 'steps') return Math.round(steps / STEPS);
  const rule = KM[sport];
  if (rule && km > 0) return Math.round(km / rule[0]);
  return Math.round(mins / (rule ? rule[1] : MIN[sport] || OTHER));
}
// Wofür es einen Punkt gibt, z. B. „700 m“
export function ruleText(sport) {
  if (sport === 'steps') return '2.000 Schritte';
  const km = KM[sport]?.[0];
  if (!km) return `${MIN[sport] || OTHER} min`;
  return km < 1 ? `${Math.round(km * 1000)} m` : `${String(km).replace('.', ',')} km`;
}
