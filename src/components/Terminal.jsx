import CopyButton from './CopyButton.jsx';

/** Lines to paste. They wrap where they are too long, so nobody runs something they could not see. */
export default function Terminal({ lines, label, copyLabel = 'Copy' }) {
  return (
    <div className="overflow-hidden rounded-lg bg-night text-cream">
      <div className="flex items-center justify-between gap-3 border-b border-line py-1.5 pr-1.5 pl-3.5">
        <span className="text-xs text-dim">{label}</span>
        <CopyButton text={lines.join('\n')} label={copyLabel} />
      </div>
      <pre tabIndex={0} role="group" aria-label={label} className="scroll-dark max-h-72 overflow-y-auto px-3.5 py-3 font-mono text-[0.8125rem] leading-relaxed">
        {lines.map((line) => <code key={line} className="block pl-4 -indent-4 break-words whitespace-pre-wrap">{line}</code>)}
      </pre>
    </div>
  );
}
