// Sportarten und ihre Zusatzfelder. Neue Sportart: hier einen Eintrag ergänzen mit Emoji und Icon (icons.js, für den Kalender).
// fields: 'workout' (Trainingsart, Mehrfachauswahl), 'distance' (km), 'variant' (Einfachauswahl aus variants), 'steps' (Schrittzahl)
// noTime: Sportart ohne Uhrzeit und Dauer, es zählt nur der Tag
export const SPORTS = [
  { id: 'gym', emoji: '🏋️', label: 'Fitnessstudio', fields: ['workout'] },
  { id: 'mobility', emoji: '🤸', label: 'Mobility', fields: [] },
  { id: 'padel', emoji: '🎾', label: 'Padel', fields: ['variant'], variants: ['Match', 'Training'] },
  { id: 'run', emoji: '🏃', label: 'Joggen', fields: ['distance'], pace: true },
  { id: 'bike', emoji: '🚴', label: 'Fahrradfahren', fields: ['distance'], speed: true },
  { id: 'surf', emoji: '🏄', label: 'Surfen', fields: [] },
  { id: 'snow', emoji: '🏂', label: 'Ski & Snowboard', fields: ['variant', 'distance'], variants: ['Ski', 'Snowboard'] },
  { id: 'hiit', emoji: '🔥', label: 'HIIT-Kurs', fields: [] },
  { id: 'pilates', emoji: '🩰', label: 'Pilates', fields: [] },
  { id: 'yoga', emoji: '🧘', label: 'Yoga', fields: [] },
  { id: 'swim', emoji: '🏊', label: 'Schwimmen', fields: ['distance'] },
  { id: 'box', emoji: '🥊', label: 'Boxen', fields: [] },
  { id: 'walk', emoji: '🚶', label: 'Gehen', fields: ['distance'] },
  { id: 'steps', emoji: '👟', label: '20.000 Schritte', fields: ['steps'], noTime: true },
  { id: 'other', emoji: '💪', label: 'Sonstiges', fields: [] },
];

export const MIN_STEPS = 20000; // ab hier zählt der Tag, zugleich Voreinstellung im Scroll-Rad

export const WORKOUTS = ['Push', 'Pull', 'Beine', 'Oberkörper', 'Unterkörper', 'Ganzkörper', 'Core', 'Cardio'];

// Importierte Trainings, deren Sportart nicht erkennbar war (steht nicht zur Auswahl)
const OPEN = { id: 'open', emoji: '🤷', label: 'Sportart offen', fields: [] };
export const sportById = (id) => SPORTS.find((s) => s.id === id) || OPEN;
export const sportName = (id) => sportById(id).label;
// Mit Emoji, für Fließtext wie „Eine Session mit 🤸 Mobility“
export const sportTitle = (id) => `${sportById(id).emoji} ${sportById(id).label}`;
