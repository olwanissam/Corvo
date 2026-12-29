import { board } from '../core/board';
import { calendar, startOf } from '../core/calendar';
import { moments } from '../core/items';
import { clockKey, dayKey, isDone, isLater, knowledge } from '../core/knowledge';
import type { AssistantModule } from '../core/modules';
import { shown } from '../core/clockface';

const CHECK_EVERY_MS = 20_000;
/** Something that came due while the page was closed is left to the briefing instead. */
const LATE_LIMIT_MIN = 10;

/** How long before a calendar event to speak up. */
const EVENT_NOTICE_MIN = 10;
const TOLD_KEY = 'companion.eventsAnnounced';

/** Calendar events already announced, kept across reloads so each is mentioned once. */
function told(): string[] {
  try {
    return JSON.parse(localStorage.getItem(TOLD_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}

const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

/** Speaks up, and looks at the card, when a medication or reminder comes due or a calendar event is about to start. */
export const reminders: AssistantModule = {
  id: 'reminders',
  start({ assistant }) {
    const check = async () => {
      const { mood } = assistant.getState();
      if (mood === 'speaking' || mood === 'thinking' || mood === 'listening') return;

      const now = minutes(clockKey());
      const due = knowledge.getItems().flatMap(moments).find((item) => {
        if (item.kind === 'task' || !item.time || isDone(item) || isLater(item) || item.announcedOn === dayKey()) return false;
        const late = now - minutes(item.time);
        return late >= 0 && late <= LATE_LIMIT_MIN;
      });
      if (!due) {
        const already = told();
        const soon = calendar.getState().events.find((event) => {
          const away = (startOf(event).getTime() - Date.now()) / 60_000;
          return !event.allDay && away > 0 && away <= EVENT_NOTICE_MIN && !already.includes(event.id);
        });
        if (!soon) return;
        localStorage.setItem(TOLD_KEY, JSON.stringify([...already.slice(-30), soon.id]));
        const away = Math.max(1, Math.round((startOf(soon).getTime() - Date.now()) / 60_000));
        const done = board.peek('calendar');
        assistant.react('surprised', 600);
        await assistant.say(`In ${away} minute${away === 1 ? '' : 's'}: ${soon.title}${soon.location ? `, at ${soon.location}` : ''}.`);
        done();
        return;
      }

      knowledge.markAnnounced(due.id, due.dose);
      const done = board.peek(due.kind);
      assistant.react('surprised', 600);
      await assistant.say(
        due.kind === 'medication'
          ? `It's ${shown(due.time ?? '')}. Time to take your ${due.text}.`
          : `It's ${shown(due.time ?? '')}. Reminder: ${due.text}.`,
      );
      done();
    };

    const timer = setInterval(() => void check(), CHECK_EVERY_MS);
    return () => clearInterval(timer);
  },
};
