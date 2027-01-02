import { useEffect, useState } from 'react';

/** Copies text and says so, also to people who use a screen reader. */
export default function CopyButton({ text, label = 'Copy', done = 'Copied', className = '' }) {
  const [last, setLast] = useState();
  // As soon as there is something else to copy, "Copied" is not true any more.
  const words = last?.text === text ? last.words : label;

  useEffect(() => {
    if (!last) return undefined;
    const timer = setTimeout(() => setLast(undefined), 2500);
    return () => clearTimeout(timer);
  }, [last]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setLast({ text, words: done });
    } catch {
      setLast({ text, words: 'Select the text and copy it' });
    }
  }

  // It is as wide as its longer word from the start. If it grew, it could push the heading beside it onto a second line,
  // and everything below would move.
  return (
    <button type="button" onClick={copy} className={`button grid shrink-0 ${className}`}>
      <span aria-live="polite">{words}</span>
      <span aria-hidden="true" className="invisible h-0">{done}</span>
    </button>
  );
}
