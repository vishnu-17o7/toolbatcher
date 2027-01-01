import CopyButton from './CopyButton.jsx';

/** Browsers start a new line after a dash, which would tear "--yes" and "git-lfs" apart. Only what may not fit on a phone can break. */
const words = (text) => text.split(/(\S*-\S*)/).map((part, i) => (part.includes('-') && part.length <= 22 ? <span key={i} className="min-[20rem]:whitespace-nowrap">{part}</span> : part));

/** What differs from one mise command to the next: the names behind one of these options, or else the last word. */
const OWN_PART = /(?<= (?:-g|--yes|--dry-run) )[^-].*$|\S+(?: -\S+)*$/;

/** Lines wrap where they are too long, so nobody pastes something they could not see. What is special about one stands out. */
export function Line({ children, className = '' }) {
  const at = children.startsWith('mise ') ? children.search(OWN_PART) : 0;
  return <code translate="no" className={`code line ${className}`}><span className="text-dim">{words(children.slice(0, at))}</span>{words(children.slice(at))}</code>;
}

/**
 * Some terminals run each line of a paste as soon as it ends, so the last one needs an end as well. One line alone has
 * none, so that people can look at it before they press Enter.
 */
const toCopy = (lines) => (lines.length > 1 ? `${lines.join('\n')}\n` : lines[0]);

/** A heading, the lines that belong to it and a button that copies all of them. The button stays in reach of a long list. */
export default function Step({ title, lines, children, level: Heading = 'h3' }) {
  return (
    <section aria-label={title}>
      <div className="stays -mt-2 mb-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2 pb-1.5">
        <Heading className="flex-[1_1_6rem] text-lg leading-tight font-semibold">{title}</Heading>
        {lines.length > 0 && <CopyButton text={toCopy(lines)} />}
      </div>
      {children ?? lines.map((line) => <Line key={line}>{line}</Line>)}
    </section>
  );
}
