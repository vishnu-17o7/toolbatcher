import { Fragment } from 'react';
import CopyButton from './CopyButton.jsx';

/**
 * Browsers start a new line after a dash, which would tear "--yes" and "git-lfs" apart. So such a word goes to the next
 * line as a whole. Only one that is longer than a line breaks, and then rather after a dot or a colon than anywhere.
 */
const words = (text) => text.split(/(\S*[-.:/]\S*)/).map((part, i) => (i % 2 === 0 ? part : (
  <span key={i} className="inline-block max-w-full indent-0">{part.split(/(?<=[.:])/).map((piece, at) => <Fragment key={at}>{at > 0 && <wbr />}{piece}</Fragment>)}</span>
)));

/** What differs from one mise command to the next: the names behind one of these options, or else the last word. */
const OWN_PART = /(?<= (?:-g|--yes|--dry-run) )[^-].*$|\S+(?: -\S+)*$/;

const ownPart = (line) => (line.startsWith('mise ') ? line.search(OWN_PART) : 0);

/** Lines wrap where they are too long, so nobody pastes something they could not see. What is special about one stands out. */
export function Line({ children, className = '' }) {
  const at = ownPart(children);
  return <code translate="no" className={`code line ${className}`}><span className="text-dim">{words(children.slice(0, at))}</span>{words(children.slice(at))}</code>;
}

/**
 * The same for a line with something beside it. That stands next to the name, and only goes below it if the two do not
 * fit into one line. What comes before the name can reach over it.
 */
export function SharedLine({ children }) {
  const name = children.slice(ownPart(children));
  return <code translate="no" style={{ '--name': name.length }} className="code line shared py-[0.3125rem]"><span className="text-dim">{words(children.slice(0, -name.length - 1))}</span>{' '}{words(name)}</code>;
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
