import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { assistant, type Mood } from './core/assistant';
import { look } from './core/look';
import './styles.css';

/* Before anything is drawn, so that the page never shows in another theme than the one picked. */
look.start();

/* Development aid: `window.assistant` in the console, and ?react=happy to hold an expression. */
if (import.meta.env.DEV) {
  Object.assign(window, { assistant });
  const held = new URLSearchParams(location.search).get('react');
  if (held) setTimeout(() => assistant.react(held as Mood, 3_600_000), 2600);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
