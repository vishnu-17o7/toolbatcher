import { useMemo, useSyncExternalStore } from 'react';
import { readKept, writeKept } from './core/kept.js';
import { read, write } from './storage.js';

const KEY = 'toolbatcher-setups';
const listeners = new Set();

/** Always starts from what is stored right now, because another tab may have changed it. Gives what is there afterwards. */
export function changeKept(change) {
  const before = read(KEY);
  const kept = change(readKept(before));
  const after = kept.length ? writeKept(kept) : '';
  if (after !== before && write(KEY, after)) for (const listener of listeners) listener();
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
  const text = useSyncExternalStore(subscribe, () => read(KEY));
  return useMemo(() => readKept(text), [text]);
}
