import { focus } from '../core/focus';
import type { Press } from '../core/items';

/**
 * The assistant's hand, on the page: it finds every control on the screen
 * in front of the user, gives each a name it can be asked for by, and works
 * one the way a finger would. Nothing here is particular to any screen.
 * Whatever a screen draws as a button, a toggle, a picker or a field can be
 * pressed, so a new screen needs nothing added for it.
 *
 * A control's id is the one it was given (`data-control`) or, without one,
 * the id of the part or row it sits in, a slash, and what it is called:
 * "guitar-check/2nd-string-b". The first kind stays put whatever the button
 * says at the moment, which is why a Start button that turns into Stop has one.
 */

export interface Answer {
  ok: boolean;
  text: string;
}

type Kind = 'button' | 'toggle' | 'picker' | 'field';

interface Control {
  id: string;
  /** The part of the screen, or the row, it sits in. */
  scope: string;
  kind: Kind;
  name: string;
  element: HTMLElement;
  /** How it is set: on or off, the choice made, or the words in it. */
  value?: string;
  /** What a picker can be set to, as shown, and beside each what the page calls it. */
  options?: { label: string; value: string; element?: HTMLElement }[];
  disabled: boolean;
  /** Folded away inside something that has to be opened first. */
  folded: boolean;
}

/** Asking for one of these takes the user's yes first. */
const RISKY = /\b(remove|delete|forget|drop|discard|clear|stop tracking|undo|take back|send|sign out|reset)\b/i;
const EVERY = 'button, select, input, textarea, summary, [role="radiogroup"][data-control]';
const ON = /^(on|true|yes|start|open|show|check|checked|enable|enabled|1)$/i;
const OFF = /^(off|false|no|stop|close|closed|hide|uncheck|unchecked|disable|disabled|0)$/i;
/** How long a screen that is just opening has to draw the control. */
const FIND_MS = 4000;
const MOST_LISTED = 90;
/** On a screen with more controls than that, a part with more than this many is given as one line. */
const MOST_OF_A_PART = 8;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const tidy = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

/** The screen in front: the last one opened, or the main page when none is. */
function front(): { root: HTMLElement; name: string } {
  const screen = [...document.querySelectorAll<HTMLElement>('[role="dialog"]:not([data-leaving])')].at(-1);
  return screen ? { root: screen, name: `the ${screen.getAttribute('aria-label') ?? 'open'} screen` } : { root: document.body, name: 'the main page' };
}

/** What a control is called, as a screen reader would say it. */
function nameOf(element: HTMLElement): string {
  const given = tidy(element.getAttribute('aria-label'));
  if (given) return given;
  const label = element.closest('label') ?? (element.id ? document.querySelector(`label[for="${CSS.escape(element.id)}"]`) : null);
  if (label && label !== element) {
    /* The label's words without those of the control inside it: a picker's choices are not its name. */
    const copy = label.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('select, input, textarea, button').forEach((inner) => inner.remove());
    if (tidy(copy.textContent)) return tidy(copy.textContent);
  }
  const fromTitle = tidy(element.getAttribute('title'));
  let words = '';
  if (!(element instanceof HTMLSelectElement || element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
    /* A count pinned to a button ("3 new") has a label of its own and is not part of the button's name. */
    const copy = element.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('[aria-label]').forEach((badge) => badge.remove());
    words = tidy(copy.textContent) || tidy(element.textContent);
  }
  /* A button that shows only a mark is named by its tooltip. */
  if (words && /[a-z0-9]/i.test(words)) return words.slice(0, 70);
  return fromTitle || tidy(element.getAttribute('placeholder')) || tidy(element.getAttribute('name')) || words || 'button';
}

const pressedOf = (element: HTMLElement) => element.getAttribute('aria-pressed') ?? element.getAttribute('aria-checked');

/** Every control on the screen in front, in the order it is drawn. */
function controls(): Control[] {
  const { root } = front();
  const found: Control[] = [];
  const used = new Map<string, number>();
  for (const element of root.querySelectorAll<HTMLElement>(EVERY)) {
    if (element.closest('[data-leaving], [hidden], [inert]')) continue;
    /* On the main page, what belongs to a screen that is closing or to nothing shown is left out; the choices of a named group are reached through the group. */
    if (element.getAttribute('role') === 'radio' && element.closest('[role="radiogroup"][data-control]')) continue;
    if (element instanceof HTMLInputElement && ['hidden', 'file'].includes(element.type)) continue;
    const fold = element.closest('details:not([open])');
    /* What was put away to show one part by itself is still there to be used, and comes back when it is. */
    const folded = (Boolean(fold) && !(element.tagName === 'SUMMARY' && element.parentElement === fold)) || focus.hides(element);
    if (!folded && element.getClientRects().length === 0) continue;

    const name = nameOf(element);
    let kind: Kind = 'button';
    let value: string | undefined;
    let options: Control['options'];
    if (element.getAttribute('role') === 'radiogroup') {
      kind = 'picker';
      options = [...element.querySelectorAll<HTMLElement>('[role="radio"]')].map((radio) => ({ label: nameOf(radio), value: nameOf(radio), element: radio }));
      value = options.find((option) => option.element?.getAttribute('aria-checked') === 'true')?.label;
    } else if (element instanceof HTMLSelectElement) {
      kind = 'picker';
      options = [...element.options].map((option) => ({ label: tidy(option.textContent), value: option.value }));
      value = tidy(element.selectedOptions[0]?.textContent);
    } else if (element instanceof HTMLInputElement && (element.type === 'checkbox' || element.type === 'radio')) {
      kind = 'toggle';
      value = element.checked ? 'on' : 'off';
    } else if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      kind = 'field';
      value = element.value;
    } else if (element.tagName === 'SUMMARY') {
      kind = 'toggle';
      value = (element.parentElement as HTMLDetailsElement).open ? 'on' : 'off';
    } else if (pressedOf(element) !== null) {
      kind = 'toggle';
      value = pressedOf(element) === 'true' ? 'on' : 'off';
    }

    const scope = element.closest<HTMLElement>('[data-id]')?.dataset.id ?? (element.closest('header') ? 'top' : element.closest('.composer') ? 'message' : element.closest('.toggles, .menu') ? 'toolbar' : 'screen');
    /* What comes after a colon is how the thing stands today ("Guitar: steady, 54 of 100"), and an id has to outlast that. */
    const steady = name.includes(':') && slug(name.split(':')[0]).length >= 2 ? name.split(':')[0] : name;
    let id = element.dataset.control ?? `${scope}/${slug(steady) || kind}`;
    /* Two alike in one place: the second is told apart by a number. */
    const seen = (used.get(id) ?? 0) + 1;
    used.set(id, seen);
    if (seen > 1) id = `${id}~${seen}`;
    const disabled = (element as HTMLButtonElement).disabled === true || element.getAttribute('aria-disabled') === 'true';
    found.push({ id, scope, kind, name, element, value, options, disabled, folded });
  }
  return found;
}

/** One control as a line of the list. */
function line(control: Control): string {
  const set = control.kind === 'button' ? '' : control.kind === 'field' ? `, holding ${JSON.stringify(control.value ?? '')}` : control.value ? `, set to ${JSON.stringify(control.value)}` : ', nothing chosen';
  const choices = control.options ? ` (can be: ${control.options.slice(0, 16).map((option) => option.label).join(' | ')}${control.options.length > 16 ? ' | …' : ''})` : '';
  const notes = [control.disabled && 'cannot be used just now', control.folded && 'folded away, and unfolded when used', risky(control) && 'needs the user\'s yes'].filter(Boolean).join('; ');
  return `${control.id}: ${control.kind} ${JSON.stringify(control.name)}${set}${choices}${notes ? ` [${notes}]` : ''}`;
}

const risky = (control: Control) => control.element.hasAttribute('data-risky') || (control.kind === 'button' && RISKY.test(control.name));
/** Part of a screen, or a row of it, and what lies inside. */
const inside = (all: Control[], within: string) => all.filter((control) => control.id === within || control.id.startsWith(`${within}/`) || control.id.startsWith(`${within}-`) || control.element.closest(`[data-id="${CSS.escape(within)}"]`));

/** The controls in front of the user, as text. */
export function see(within?: string): Answer {
  const { name } = front();
  const all = controls();
  const some = within ? inside(all, within) : all;
  if (some.length === 0) return within ? { ok: false, text: `Nothing on ${name} has the id ${within} or sits inside it. The controls there start with: ${[...new Set(all.map((control) => control.id.split('/')[0]))].slice(0, 40).join(', ') || 'none'}.` } : { ok: true, text: `There are no controls on ${name}.` };
  const head = `On ${name}${within ? `, within ${within}` : ''}, ${some.length} ${some.length === 1 ? 'control' : 'controls'}`;
  const parts = new Map<string, Control[]>();
  for (const control of some) parts.set(control.scope, [...(parts.get(control.scope) ?? []), control]);
  /* A long screen is mostly rows that are alike: each such row is one line, and what stands alone is given in full. */
  if (some.length > MOST_LISTED && parts.size > 1) {
    const lines = [...parts].flatMap(([scope, held]) =>
      held.length <= MOST_OF_A_PART ? held.map(line) : [`${scope}: ${held.length} controls, among them ${held.slice(0, 3).map((control) => JSON.stringify(control.name)).join(', ')}. List them with within ${JSON.stringify(scope)}.`],
    );
    return { ok: true, text: `${head}. The parts with many are given as one line each:\n${lines.join('\n')}` };
  }
  const shown = some.slice(0, MOST_LISTED);
  return {
    ok: true,
    text: `${head}:\n${shown.map(line).join('\n')}${some.length > shown.length ? `\n…and ${some.length - shown.length} more. Narrow it with within, to one of: ${[...new Set(some.slice(shown.length).map((control) => control.id.split('/')[0]))].slice(0, 30).join(', ')}.` : ''}`,
  };
}

/** Set a field or a picker the way typing or choosing would, so that the page notices. */
function put(element: HTMLElement, value: string) {
  const kind = element instanceof HTMLSelectElement ? HTMLSelectElement : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(kind.prototype, 'value')!.set!.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

/** The choice meant by what was asked for: by its exact name, or what the page calls it, or the start of either, or the same number. */
function choiceOf(options: NonNullable<Control['options']>, asked: string) {
  const wanted = asked.toLowerCase();
  const same = (text: string) => text.toLowerCase() === wanted;
  return (
    options.find((option) => same(option.value) || same(option.label)) ??
    options.find((option) => option.label.toLowerCase().startsWith(`${wanted} `) || option.value.toLowerCase().startsWith(`${wanted} `)) ??
    (Number.isFinite(Number(asked)) ? options.find((option) => parseFloat(option.label) === Number(asked) || Number(option.value) === Number(asked)) : undefined) ??
    options.find((option) => option.label.toLowerCase().includes(wanted))
  );
}

let lit: HTMLElement | null = null;
/** Show for a moment which control was worked, so the user sees whose hand it was. */
function flash(element: HTMLElement) {
  lit?.removeAttribute('data-pressed');
  lit = element;
  element.setAttribute('data-pressed', '');
  setTimeout(() => {
    element.removeAttribute('data-pressed');
    if (lit === element) lit = null;
  }, 1200);
}

/**
 * Work one control. `afterSpeaking` takes what must wait until the reply
 * has been spoken: a part of the Guitar screen that starts listening would
 * otherwise hear the assistant's own voice.
 */
export async function press({ id, value, confirmed }: Press, afterSpeaking: (act: () => void) => void): Promise<Answer> {
  let all = controls();
  let control = all.find((one) => one.id === id);
  for (const until = performance.now() + FIND_MS; !control && performance.now() < until; ) {
    await sleep(100);
    all = controls();
    control = all.find((one) => one.id === id);
  }
  const { name: where } = front();
  if (!control) {
    /* Asked for by the part it is in, or nearly: say what is there, so that the next try is not a guess. */
    const near = inside(all, id.split('/')[0]);
    return { ok: false, text: `No control with the id ${id} is on ${where}. ${near.length ? `Those in ${id.split('/')[0]} are:\n${near.slice(0, 30).map(line).join('\n')}` : `The ids there start with: ${[...new Set(all.map((one) => one.id.split('/')[0]))].slice(0, 40).join(', ') || 'none'}. see_controls lists them.`}` };
  }
  const { element, kind } = control;
  const called = `${JSON.stringify(control.name)} (${id})`;
  if (control.disabled) return { ok: false, text: `${called} cannot be used just now: the screen has it switched off, usually because something else is running or has to be chosen first. Nothing was done.` };
  if (risky(control) && !confirmed) return { ok: false, text: `${called} removes, sends or undoes something, so it was not pressed. Ask the user whether they want exactly that, and call again with confirmed true once they say yes.` };

  let wanted: boolean | undefined;
  let choice: NonNullable<Control['options']>[number] | undefined;
  if (kind === 'toggle' && value !== undefined) {
    if (!ON.test(value) && !OFF.test(value)) return { ok: false, text: `${called} is a toggle: value must be on or off, or left out to flip it.` };
    wanted = ON.test(value);
    if (wanted === (control.value === 'on')) return { ok: true, text: `${called} was already ${control.value}. Nothing was changed.` };
  }
  if (kind === 'picker') {
    if (value === undefined) return { ok: false, text: `${called} is a picker: give the value to choose. It can be: ${control.options!.map((option) => option.label).join(' | ')}.` };
    choice = choiceOf(control.options!, value);
    if (!choice) return { ok: false, text: `${called} has no choice like ${JSON.stringify(value)}. It can be: ${control.options!.map((option) => option.label).join(' | ')}.` };
    if (choice.label === control.value) return { ok: true, text: `${called} was already set to ${JSON.stringify(choice.label)}. Nothing was changed.` };
  }
  if (kind === 'field' && value === undefined) return { ok: false, text: `${called} is a field: give the words to put in it as value.` };

  for (let node: HTMLElement | null = element; node; node = node.parentElement) if (node instanceof HTMLDetailsElement && node !== element.parentElement) node.open = true;
  if (focus.hides(element)) focus.off();
  element.scrollIntoView({ block: 'center', behavior: 'smooth' });
  flash(element);

  const act = () => {
    if (kind === 'picker') {
      if (choice!.element) choice!.element.click();
      else put(element, choice!.value);
    } else if (kind === 'field') {
      element.focus();
      put(element, value!);
      /* A field outside a form keeps what it is given when it is left. */
      if (!element.closest('form')) element.blur();
    } else element.click();
  };

  /* Something that listens to the guitar starts once the assistant has stopped talking. */
  if (element.hasAttribute('data-listens') && control.value !== 'on') {
    afterSpeaking(act);
    return { ok: true, text: `${called} will start listening the moment you stop speaking, so end your reply now, in one short sentence. Your own microphone is closed while it listens.` };
  }
  act();
  await sleep(350);
  const now = controls();
  const after = now.find((one) => one.element === element) ?? now.find((one) => one.id === id);
  const did = kind === 'picker' ? `Set ${called} to ${JSON.stringify(choice!.label)}` : kind === 'field' ? `Put ${JSON.stringify(value)} into ${called}` : kind === 'toggle' ? `Switched ${called} ${after?.value ?? (wanted === undefined ? 'over' : wanted ? 'on' : 'off')}` : `Pressed ${called}`;
  /* What else stands beside it now, since pressing one thing often changes the others. */
  const part = element.parentElement?.closest<HTMLElement>('form, details, fieldset, [data-region], [data-id]');
  const around = part ? now.filter((one) => one.element !== element && part.contains(one.element)) : [];
  /* Not when it sits among dozens: that list is what see_controls is for. */
  const beside = around.length <= 14 ? around : [];
  return { ok: true, text: `${did}.${after || kind !== 'button' ? '' : ' It is no longer on the screen.'}${beside.length ? ` Beside it now:\n${beside.map(line).join('\n')}` : ''}` };
}
