/**
 * How a time of day is written for the user: on the 24-hour clock, as it is
 * kept everywhere (16:30), or on the 12-hour one (4:30 pm). Picked on the
 * Settings screen and kept by the server, so that the page, the messages on
 * Telegram and what the assistant says all go by the same clock. Times are
 * stored, and given to the model and its tools, on the 24-hour clock whatever
 * is picked; this is only how they are shown.
 */
export const HOURS = [
  { id: '24', name: '24-hour', sample: '16:30' },
  { id: '12', name: '12-hour', sample: '4:30 pm' },
] as const;

export type Hours = (typeof HOURS)[number]['id'];

export const isHours = (value: unknown): value is Hours => HOURS.some((entry) => entry.id === value);

const two = (value: number) => String(value).padStart(2, '0');

/** An hour and a minute of the day, written on the clock picked. */
export function clockText(hour: number, minute: number, hours: Hours): string {
  if (hours === '24') return `${two(hour)}:${two(minute)}`;
  return `${hour % 12 || 12}:${two(minute)} ${hour < 12 ? 'am' : 'pm'}`;
}

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** A stored time, "16:30", on the clock picked. Anything that is not one is given back as it came. */
export function inHours(time: string, hours: Hours): string {
  const parts = TIME.exec(time);
  return parts ? clockText(Number(parts[1]), Number(parts[2]), hours) : time;
}

/** The time of day of a moment, on this machine's clock, written on the clock picked. */
export const timeOf = (moment: Date, hours: Hours): string => clockText(moment.getHours(), moment.getMinutes(), hours);

/* A time inside a sentence: two digits, a colon, two digits, and neither a digit nor a colon on either side, so that 12:30:45 and 2026-12-29T16:30 are left alone. */
const WITHIN = /(?<![\d:T])([01]\d|2[0-3]):([0-5]\d)(?![\d:])/g;

/** A sentence written with 24-hour times, such as a line of the activity log, with each time on the clock picked. */
export const timesIn = (text: string, hours: Hours): string => (hours === '24' ? text : text.replace(WITHIN, (_, hour: string, minute: string) => clockText(Number(hour), Number(minute), hours)));
