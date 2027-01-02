// Alle Texte der Push-Benachrichtigungen. job: { kind, actor, actor_id, ref, data }
import { SPORTS } from './sports.js';

const sport = (id) => SPORTS.find((s) => s.id === id)?.label;
const duration = (min) => [Math.floor(min / 60) && `${Math.floor(min / 60)}h`, min % 60 && `${min % 60}m`].filter(Boolean).join(' ');
const berlin = (d) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(d);
function dayText(day, now) {
  const age = Math.round((new Date(berlin(now)) - new Date(day)) / 864e5);
  if (age === 0) return 'heute';
  if (age === 1) return 'gestern';
  const opts = age > 1 && age < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' };
  return `am ${new Intl.DateTimeFormat('de-DE', { ...opts, timeZone: 'UTC' }).format(new Date(day))}`;
}

// open: Ziel in der App (app.js, openLink). keep: so viele Sekunden darf die Zustellung warten, wenn das Gerät offline ist
export function textFor({ kind, actor, actor_id, ref, data }, now = new Date()) {
  const s = sport(data.sport);
  const noTime = SPORTS.find((x) => x.id === data.sport)?.noTime;
  const day = 24 * 3600;
  switch (kind) {
    case 'start': return { title: `${actor} trainiert gerade`, body: s || 'Eben eingecheckt', open: `person/${actor_id}`, keep: 2 * 3600 };
    case 'done': return { title: `${actor} hat trainiert`, body: [noTime ? '' : duration(data.minutes || 0), s].filter(Boolean).join(' ') || 'Gerade eingetragen', open: 'feed', keep: day };
    case 'comment': return { title: data.mine ? `${actor} hat kommentiert` : `${actor} hat auch kommentiert`, body: data.body, open: `comments/${data.session}`, keep: day };
    case 'reaction': return { title: `${data.emoji} von ${actor}`, body: `Für ${s || 'dein Training'} ${dayText(data.day, now)}`, open: `session/${ref}`, keep: day };
    case 'request': return { title: `${actor} will in deine Crew`, body: 'Tippe, um zu antworten.', open: 'friends', keep: 7 * day };
    case 'accepted': return { title: `${actor} ist jetzt in deiner Crew`, body: 'Ihr seht ab jetzt eure Trainings.', open: `person/${actor_id}`, keep: day };
    default: return null;
  }
}
