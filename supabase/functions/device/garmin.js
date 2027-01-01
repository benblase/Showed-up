// Garmin-Sportart (Nummern aus dem FIT-Profil) -> Sportart in sports.js
const SUB = {
  1: 'treadmill', 45: 'treadmill', 3: 'trail', 5: 'indoorbike', 6: 'indoorbike', 7: 'roadbike', 8: 'mtb', 9: 'mtb', 14: 'ergometer', 15: 'elliptical', 16: 'stairmaster',
  19: 'stretch', 20: 'gym', 26: 'hiit', 28: 'ebike', 37: 'skitour', 43: 'yoga', 44: 'pilates', 47: 'ebike', 68: 'climb', 69: 'boulder', 70: 'hiit',
  85: 'padel', 94: 'squash', 95: 'badminton', 97: 'tabletennis', 127: 'ebike',
};
const SPORT = {
  1: 'run', 2: 'bike', 4: 'gym', 5: 'swim', 6: 'basketball', 7: 'soccer', 8: 'tennis', 9: 'football', 10: 'gym', 11: 'walk', 12: 'crosscountry', 13: 'snow', 14: 'snowboard',
  15: 'rowing', 16: 'hike', 17: 'hike', 19: 'kayak', 21: 'ebike', 25: 'golf', 27: 'riding', 30: 'inline', 31: 'climb', 32: 'sailing', 33: 'iceskate', 37: 'sup', 38: 'surf',
  39: 'wakeboard', 41: 'kayak', 43: 'windsurf', 44: 'kitesurf', 47: 'box', 53: 'diving', 62: 'hiit', 73: 'hockey', 75: 'volleyball', 80: 'mma', 83: 'dance', 84: 'jumprope', 86: 'mobility',
};
export const sportOf = (sport, sub) => SUB[sub] || SPORT[sport] || 'other';
