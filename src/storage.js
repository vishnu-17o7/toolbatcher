// What this browser remembers. Some forbid storing anything: then nothing is remembered, and nothing else changes.

export function read(key) {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

/** Forgets the key again when there is nothing to store. Tells whether it worked. */
export function write(key, text) {
  try {
    if (text) window.localStorage.setItem(key, text);
    else window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
