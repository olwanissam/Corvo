import { createHash } from 'node:crypto';

/**
 * How a visitor's contact details are recognised again. Two spellings of
 * the same address or number must come out the same, so that asking under
 * another name, or with a dot or a plus tag added, is still the same
 * visitor. What is kept and compared is a hash, not the details themselves.
 *
 * Shared by the public door and the private app, which must agree on it.
 */

const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i;

export const isEmail = (text: string) => text.length <= 200 && EMAIL.test(text.trim());

/** An email address or a phone number, tidied into one spelling; null when it is neither. */
export function normalContact(raw: string): string | null {
  const text = raw.trim().toLowerCase();
  if (isEmail(text)) {
    const [local, domain] = text.split('@');
    const host = domain === 'googlemail.com' ? 'gmail.com' : domain;
    const name = local.split('+')[0];
    return `${host === 'gmail.com' ? name.replace(/\./g, '') : name}@${host}`;
  }
  const digits = text.replace(/[^\d]/g, '').replace(/^00/, '');
  return digits.length >= 7 && digits.length <= 15 && /^[+\d\s().-]+$/.test(text) ? digits : null;
}

/** What is compared: the hash of the tidied contact. Null when it is neither an address nor a number. */
export function contactKey(raw: string): string | null {
  const normal = normalContact(raw);
  return normal ? createHash('sha256').update(`visitor|${normal}`).digest('hex').slice(0, 32) : null;
}
