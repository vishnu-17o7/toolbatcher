import { memo } from 'react';
import { lookAt } from '../core/catalog.js';
import { entryFor } from '../core/setup.js';
import { COMPUTER_NAMES, problemsText, versionText } from '../text.js';
import { badOf } from './Check.jsx';
import { Alarm, Hint } from './icons.jsx';

/** Tells the page which tool or kit somebody is looking at. A finger does so by tapping, so the last tap stays. */
const pointing = (what, setPointed) => ({
  onPointerEnter: (event) => event.pointerType === 'mouse' && setPointed(what),
  onPointerLeave: () => setPointed(undefined),
  onFocus: (event) => event.target.matches(':focus-visible') && setPointed(what),
  onBlur: () => setPointed(undefined),
});

/** Red is for the tool itself. A vulnerability in something that comes along gets the same sign, but a quiet one. */
export function Version({ version, problems, along }) {
  if (!version) return null;
  const isBad = problems?.length > 0;
  return <>{' '}<small className={isBad ? 'text-alarm' : 'text-dim'}>{isBad ? <Alarm /> : along?.bad.length > 0 && <Hint />}{versionText(version)}</small></>;
}

export const ToolWord = memo(function ToolWord({ tool, entry, hinted, turn, computer, toggle, setPointed }) {
  const get = tool.byHand ? {} : lookAt(tool, entry ? { version: entry.version } : entryFor(tool), computer);
  return (
    <button type="button" aria-pressed={Boolean(entry)} onClick={() => { toggle(tool, !entry); setPointed({ tool }); }} {...pointing({ tool }, setPointed)}
      style={{ '--turn': turn }} className={`word ${entry ? 'on' : ''} ${hinted ? 'hinted' : ''}`}>
      <span translate="no" className={get.missing ? 'text-dim line-through' : ''}>{tool.name}</span>
      <Version {...get} />
      <span className="sr-only">
        {' '}{tool.about}.
        {get.problems?.length > 0 && ` ${problemsText(get.problems)}.`}
        {get.along?.bad.length > 0 && ` Known vulnerabilities in ${badOf(get.along)}.`}
        {get.missing && ` Not made for ${COMPUTER_NAMES[computer]}.`}
      </span>
    </button>
  );
});

export function KitWord({ kit, on, toggle, setPointed }) {
  return (
    <button type="button" aria-pressed={on} onClick={() => { toggle(kit); setPointed({ kit }); }} {...pointing({ kit }, setPointed)} className={`word ${on ? 'on' : ''}`}>
      {kit.name}<span className="sr-only"> {kit.about}.</span>
    </button>
  );
}
