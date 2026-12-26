/* The pretend model of the recycle-bin checks, with one thing let through: the app asking the public door on this machine whether it is running. */
const real = globalThis.fetch;
await import('./preload-bin.mjs');
const pretend = globalThis.fetch;
globalThis.fetch = (input, init) => (String(input instanceof Request ? input.url : input).startsWith('http://127.0.0.1:') ? real(input, init) : pretend(input, init));
