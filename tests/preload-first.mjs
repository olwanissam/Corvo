/* The pretend model for the checks of speaking first and of waiting for a sentence to end: it has one line to open with, and answers every message with a word. */
import { script, state, text } from './fake.mjs';

state.opener = 'How did the legs session go?';
for (let i = 0; i < 60; i++) script.push(text('Mm.'));
