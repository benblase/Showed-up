// Sportarten und ihre Zusatzfelder. Neue Sportart: hier einen Eintrag ergänzen.
// fields: 'workout' (Trainingsart, Mehrfachauswahl), 'distance' (km), 'variant' (Einfachauswahl aus variants)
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
];

export const WORKOUTS = ['Push', 'Pull', 'Beine', 'Oberkörper', 'Unterkörper', 'Ganzkörper', 'Core', 'Cardio'];

export const sportById = (id) => SPORTS.find((s) => s.id === id) || SPORTS[0];
export const sportName = (id) => { const s = sportById(id); return `${s.emoji} ${s.label}`; };
