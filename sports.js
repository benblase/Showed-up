// Sportarten und ihre Zusatzfelder. Neue Sportart: hier einen Eintrag ergänzen und das Icon in icons.js.
// fields: 'workout' (Trainingsart, Mehrfachauswahl), 'distance' (km), 'variant' (Einfachauswahl aus variants), 'steps' (Schrittzahl)
// noTime: Sportart ohne Uhrzeit und Dauer, es zählt nur der Tag
export const SPORTS = [
  { id: 'gym', label: 'Fitnessstudio', fields: ['workout'] },
  { id: 'mobility', label: 'Mobility', fields: [] },
  { id: 'padel', label: 'Padel', fields: ['variant'], variants: ['Match', 'Training'] },
  { id: 'run', label: 'Joggen', fields: ['distance'], pace: true },
  { id: 'bike', label: 'Fahrradfahren', fields: ['distance'], speed: true },
  { id: 'surf', label: 'Surfen', fields: [] },
  { id: 'snow', label: 'Ski & Snowboard', fields: ['variant', 'distance'], variants: ['Ski', 'Snowboard'] },
  { id: 'hiit', label: 'HIIT-Kurs', fields: [] },
  { id: 'pilates', label: 'Pilates', fields: [] },
  { id: 'yoga', label: 'Yoga', fields: [] },
  { id: 'swim', label: 'Schwimmen', fields: ['distance'] },
  { id: 'box', label: 'Boxen', fields: [] },
  { id: 'walk', label: 'Gehen', fields: ['distance'] },
  { id: 'steps', label: '20.000 Schritte', fields: ['steps'], noTime: true },
  { id: 'other', label: 'Sonstiges', fields: [] },
];

export const MIN_STEPS = 20000; // ab hier zählt der Tag, zugleich Voreinstellung im Scroll-Rad

export const WORKOUTS = ['Push', 'Pull', 'Beine', 'Oberkörper', 'Unterkörper', 'Ganzkörper', 'Core', 'Cardio'];

// Importierte Trainings, deren Sportart nicht erkennbar war (steht nicht zur Auswahl)
const OPEN = { id: 'open', label: 'Sportart offen', fields: [] };
export const sportById = (id) => SPORTS.find((s) => s.id === id) || OPEN;
export const sportName = (id) => sportById(id).label;
