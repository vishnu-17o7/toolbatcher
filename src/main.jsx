import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/martian-mono/wdth.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import { getPopular } from './usePackages.js';

// The list of well-known tools usually arrives together with this script, so the page can be complete when it is drawn
// for the first time. Drawn without it, every name would move a moment later, when the versions come in between. On a
// slow connection nobody should look at nothing for long, so there the names do come first.
const LONGEST_WAIT = 500;

const coming = getPopular();
const list = await Promise.race([coming.catch(() => {}), new Promise((resolve) => { setTimeout(resolve, LONGEST_WAIT); })]);
createRoot(document.getElementById('page')).render(<StrictMode><App first={{ coming, list }} /></StrictMode>);
