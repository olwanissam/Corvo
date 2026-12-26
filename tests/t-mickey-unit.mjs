/* The keyboard's key for the microphone: how a key is read as written, which presses are it, and what the server makes of MIC_KEY. APP names the copy of the app. */
const APP = process.env.APP;
const { parseHotkey, isHotkey, isKeyOf } = await import(APP + '/src/core/hotkey.ts');
const { micKey } = await import(APP + '/server/speech.ts');

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail !== '' ? `  [${(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500)}]` : ''}`);
};
const section = (title) => console.log(`\n== ${title}`);
const press = (key, code, held = '') => ({ key, code, ctrlKey: held.includes('c'), altKey: held.includes('a'), shiftKey: held.includes('s'), metaKey: held.includes('m') });

section('reading a key as written');
const f2 = parseHotkey('F2');
check('a function key is known by its name and types nothing', f2?.key === 'F2' && f2.label === 'F2' && f2.types === false && !f2.ctrl && !f2.alt && !f2.shift && !f2.meta, f2);
check('however it is written', parseHotkey(' f2 ')?.label === 'F2' && parseHotkey('f12')?.label === 'F12' && parseHotkey('F24')?.label === 'F24');
const ctrlSpace = parseHotkey('ctrl + space');
check('a key with Ctrl held', ctrlSpace?.code === 'Space' && ctrlSpace.ctrl && ctrlSpace.label === 'Ctrl+Space' && ctrlSpace.types === false, ctrlSpace);
check('Control, Option, Command and Win are understood', parseHotkey('Control+Option+Command+K')?.label === 'Ctrl+Alt+Cmd+K' && parseHotkey('win+shift+1')?.label === 'Shift+Cmd+1');
const letter = parseHotkey('m');
check('a letter is known by its place on the keyboard, and types when pressed alone', letter?.code === 'KeyM' && letter.label === 'M' && letter.types === true, letter);
check('so does a letter with Shift, but not with Alt', parseHotkey('Shift+M')?.types === true && parseHotkey('Alt+M')?.types === false);
check('a digit, Space and punctuation', parseHotkey('5')?.code === 'Digit5' && parseHotkey('Space')?.code === 'Space' && parseHotkey('`')?.code === 'Backquote' && parseHotkey('backquote')?.label === '`' && parseHotkey('Ctrl+/')?.label === 'Ctrl+/');
check('a named key', parseHotkey('pause')?.key === 'Pause' && parseHotkey('PageDown')?.key === 'PageDown' && parseHotkey('Insert')?.types === false);
check('nothing, or only keys to hold, is no key', parseHotkey('') === null && parseHotkey('   ') === null && parseHotkey('Ctrl') === null && parseHotkey('Ctrl+Shift') === null);
check('two keys are no key', parseHotkey('A+B') === null && parseHotkey('F2+F3') === null);
check('the keys the page needs for itself are refused', ['Enter', 'Tab', 'Escape', 'Esc', 'Backspace', 'Delete', 'ArrowUp', 'Ctrl+Enter'].every((written) => parseHotkey(written) === null));
check('and so is a word that is no key', parseHotkey('microphone') === null && parseHotkey('F25') === null && parseHotkey('F0') === null);

section('which presses are it');
check('the key alone', isHotkey(f2, press('F2', 'F2')));
check('not another key', !isHotkey(f2, press('F3', 'F3')));
check('not the key with something held that was not asked for', !isHotkey(f2, press('F2', 'F2', 'c')) && !isHotkey(f2, press('F2', 'F2', 's')));
check('a combination wants exactly what it names held', isHotkey(ctrlSpace, press(' ', 'Space', 'c')) && !isHotkey(ctrlSpace, press(' ', 'Space')) && !isHotkey(ctrlSpace, press(' ', 'Space', 'ca')) && !isHotkey(ctrlSpace, press(' ', 'Space', 'a')));
const altM = parseHotkey('Alt+M');
check('a letter is found by its place, whatever Alt or the layout makes of it', isHotkey(altM, press('µ', 'KeyM', 'a')) && isHotkey(altM, press('م', 'KeyM', 'a')) && !isHotkey(altM, press('m', 'KeyN', 'a')));
check('letting go is told by the key itself, whatever is still held', isKeyOf(ctrlSpace, press(' ', 'Space')) && isKeyOf(ctrlSpace, press(' ', 'Space', 'c')) && !isKeyOf(ctrlSpace, press('Control', 'ControlLeft')));

section('what the server makes of MIC_KEY');
const warned = [];
const warn = console.warn;
console.warn = (...words) => warned.push(words.join(' '));
const setting = (value) => {
  if (value === undefined) delete process.env.MIC_KEY;
  else process.env.MIC_KEY = value;
  return micKey();
};
check('not set, it is F2', setting(undefined) === 'F2' && setting('') === 'F2' && setting('  ') === 'F2');
check('set, it is that key, written the one way', setting('ctrl+space') === 'Ctrl+Space' && setting('f9') === 'F9' && setting(' alt + m ') === 'Alt+M');
check('"off" is no key at all', setting('off') === null && setting('OFF') === null && setting('none') === null);
check('nothing was said in the log so far', warned.length === 0, warned);
check('a key that cannot be listened for leaves F2 in place', setting('Enter') === 'F2' && setting('Enter') === 'F2');
check('and is said in the log once, not at every asking', warned.length === 1 && /MIC_KEY "Enter"/.test(warned[0]) && /F2 is used/.test(warned[0]), warned);
check('another such key is said too', setting('a+b') === 'F2' && warned.length === 2, warned);
console.warn = warn;
check('what the server sends is read back by the page as the same key', ['F2', 'Ctrl+Space', 'Alt+M', 'Shift+Cmd+1', '`', 'Ctrl+/', 'Pause'].every((label) => parseHotkey(label)?.label === label));

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
