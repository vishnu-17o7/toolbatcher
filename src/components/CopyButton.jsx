import { useEffect, useState } from 'react';

/** Copies text and says so, also to people who use a screen reader. */
export default function CopyButton({ text, label = 'Copy', done = 'Copied', className = '' }) {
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
    <button type="button" onClick={copy} className={`button shrink-0 ${className}`}>
      <span aria-live="polite">{words[state]}</span>
    </button>
  );
}
