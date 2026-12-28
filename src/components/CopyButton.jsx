import { useEffect, useState } from 'react';

const STYLES = {
  dark: 'border-line text-cream hover:border-amber hover:text-amber',
  paper: 'border-ink bg-ink text-paper hover:bg-night',
};

/** Copies text and says so, also to people who use a screen reader. */
export default function CopyButton({ text, label, done = 'Copied', look = 'dark', className = '' }) {
  const [state, setState] = useState('ready');

  useEffect(() => {
    if (state === 'ready') return undefined;
    const timer = setTimeout(() => setState('ready'), 2500);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
  }

  const words = { ready: label, copied: done, failed: 'Select the text and copy it' };
  return (
    <button type="button" onClick={copy} className={`rounded-md border px-3 py-1.5 text-sm font-medium transition-colors ${STYLES[look]} ${className}`}>
      <span aria-live="polite">{words[state]}</span>
    </button>
  );
}
