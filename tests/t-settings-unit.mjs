/* The settings kept by the server (the theme): what is there before anything is picked, what may be picked, where it is kept, and what the assistant is told of it. */
import './fake.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const APP = process.env.APP;
mkdirSync(APP + '/data', { recursive: true });
const { settings, changeSettings } = await import(APP + '/server/settings.ts');
const { THEMES, isTheme } = await import(APP + '/src/core/look.ts');
const { runTool, TOOLS } = await import(APP + '/server/tools.ts');
const { PARTS } = await import(APP + '/src/core/sections.ts');
const { store } = await import(APP + '/server/store.ts');
await store.ready;

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 420) + ']' : ''));
};
const FILE = APP + '/data/settings.json';
const turn = { origin: 'assistant', heard: '', pages: [], control: () => {}, page: { voice: true, hears: true, wake: 'off' } };

console.log('== the themes');
check('there are three, each with a name and a line about it, and Night comes first', THEMES.map((t) => t.id).join() === 'night,genz,millennial' && THEMES.every((t) => t.name && t.hint.length > 20), THEMES.map((t) => t.name));
check('nothing else is a theme', isTheme('genz') && !isTheme('sepia') && !isTheme(undefined) && !isTheme(3));

console.log('== what the server keeps');
check('before anything is picked it is Night, and no file is written', settings().theme === 'night' && !existsSync(FILE));
let out = changeSettings({ theme: 'millennial' });
check('a theme can be picked', out.ok && out.settings.theme === 'millennial' && settings().theme === 'millennial', out);
check('and is kept in data/settings.json', JSON.parse(readFileSync(FILE, 'utf8')).theme === 'millennial');
out = changeSettings({ theme: 'sepia' });
check('one there is none of is refused, in words that name the three, and nothing changes', !out.ok && /night, genz, millennial/.test(out.problem) && settings().theme === 'millennial', out);
check('so is a change that names no setting, or is not a set of settings at all', !changeSettings({}).ok && !changeSettings({ colour: 'red' }).ok && !changeSettings(null).ok && !changeSettings('genz').ok && !changeSettings(['genz']).ok && settings().theme === 'millennial');
const got = settings();
got.theme = 'genz';
check('what is handed out is a copy: changing it changes nothing kept', settings().theme === 'millennial');

console.log('== what the assistant is told');
check('the Settings screen has two parts to point at, the look and the models', PARTS.settings.map((p) => p.id).join() === 'settings-look,settings-models' && JSON.stringify(TOOLS.find((t) => t.name === 'show_screen')).includes('settings-look, settings-models'));
let controls = [];
out = await runTool('show_screen', { screen: 'settings', id: 'settings-look', asked: true }, { ...turn, control: (change) => controls.push(change) });
check('he can open it at the look', controls[0]?.open === 'settings' && controls[0]?.id === 'settings-look', out.content);
out = await runTool('show_screen', { screen: 'settings', tour: 'all', asked: true }, { ...turn, control: () => {} });
check('and is told which theme is worn and which there are', /Millennial is worn now/.test(out.content) && /Night \(/.test(out.content) && /Gen Z \(/.test(out.content), out.content.slice(0, 500));

console.log('== a file that was spoiled');
writeFileSync(FILE, '{"theme":"sepia"}\n');
const again = await import(APP + '/server/settings.ts?again');
check('a theme in the file that there is none of is read as Night', again.settings().theme === 'night');

console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASS');
process.exit(failed ? 1 : 0);
