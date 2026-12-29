import CopyButton from './CopyButton.jsx';

/**
 * Lines wrap where they are too long, so nobody pastes something they could not see. In a mise command the last
 * word is the one that differs, so it stands out.
 */
export function Line({ children, className = '' }) {
  const at = children.startsWith('mise ') ? children.lastIndexOf(' ') + 1 : 0;
  return <code translate="no" className={`code line ${className}`}><span className="text-dim">{children.slice(0, at)}</span>{children.slice(at)}</code>;
}

/** A heading, the lines that belong to it and a button that copies all of them. The button stays in reach of a long list. */
export default function Step({ title, lines, children, level: Heading = 'h3' }) {
  return (
    <section aria-label={title}>
      <div className="sticky top-0 z-1 -mx-5 -mt-2 flex items-center justify-between gap-4 bg-ground px-5 pt-2 pb-3">
        <Heading className="text-lg leading-tight font-semibold">{title}</Heading>
        {lines.length > 0 && <CopyButton text={lines.join('\n')} />}
      </div>
      {children ?? lines.map((line) => <Line key={line}>{line}</Line>)}
    </section>
  );
}
