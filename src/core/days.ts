/**
 * How a day is named above a list of things that happened on it, the
 * same on every screen: Today, Yesterday, then the weekday and the date,
 * with the year only when it is not this one.
 */
export function dayName(at: string | Date, now = new Date()): string {
  const day = new Date(at);
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(day).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  /* Put together from its pieces: asked for whole, the year brings a comma with it that the short form does not have. */
  const name = `${day.toLocaleDateString('en-GB', { weekday: 'long' })} ${day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`;
  return day.getFullYear() === now.getFullYear() ? name : `${name} ${day.getFullYear()}`;
}
