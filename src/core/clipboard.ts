/**
 * Put words on the clipboard. Resolves true when they are there.
 *
 * The browser's clipboard interface exists only on a secure page: HTTPS, or
 * localhost. Reached over plain HTTP from another device, as on a home
 * network, it is missing altogether, so the older way of copying, through a
 * selected text box, is tried whenever the newer one is absent or refuses.
 */
export async function copyText(words: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(words);
      return true;
    }
  } catch {
    /* Refused, for instance because the page lacks permission. The older way may still work. */
  }

  const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const area = document.createElement('textarea');
  area.value = words;
  area.readOnly = true;
  area.setAttribute('aria-hidden', 'true');
  Object.assign(area.style, { position: 'fixed', top: '0', left: '0', width: '1px', height: '1px', opacity: '0' });
  document.body.append(area);
  area.select();
  area.setSelectionRange(0, words.length);
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
    focused?.focus();
  }
}
