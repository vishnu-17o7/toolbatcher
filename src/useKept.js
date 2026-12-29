import { useMemo, useSyncExternalStore } from 'react';
import { readKept, writeKept } from './core/kept.js';

const KEY = 'toolbatcher-setups';
const listeners = new Set();

/** Some browsers forbid storing anything. Then nothing is remembered, and nothing else changes. */
function read() {
  try {
    return window.localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

/** Always starts from what is stored right now, because another tab may have changed it. Gives what is there afterwards. */
export function changeKept(change) {
  const before = read();
  const kept = change(readKept(before));
  const after = kept.length ? writeKept(kept) : '';
  if (after === before) return kept;
  try {
    if (after) window.localStorage.setItem(KEY, after);
    else window.localStorage.removeItem(KEY);
  } catch {
    return kept;
  }
  for (const listener of listeners) listener();
  return kept;
}

function subscribe(listener) {
  const inAnotherTab = ({ key }) => (key === KEY || key === null) && listener();
  listeners.add(listener);
  window.addEventListener('storage', inAnotherTab);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', inAnotherTab);
  };
}

export function useKept() {
  const text = useSyncExternalStore(subscribe, read);
  return useMemo(() => readKept(text), [text]);
}
