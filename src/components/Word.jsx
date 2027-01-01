import { memo } from 'react';
import { lookAt } from '../core/catalog.js';
import { systemOf } from '../core/list.js';
import { isFromStore } from '../core/names.js';
import { entryFor } from '../core/setup.js';
import { COMPUTER_NAMES, SYSTEM_NAMES, problemsText, shortVersion, versionText } from '../text.js';
import { badOf } from './Check.jsx';
import { Alarm, Hint } from './icons.jsx';

/**
 * Tells the page which tool or kit somebody is looking at. A finger does so by tapping, so the last tap stays. After a
 * click it is "done": what the next click would change only shows once the mouse comes back.
 */
const pointing = (what, setPointed) => ({
  onPointerEnter: (event) => event.pointerType === 'mouse' && setPointed(what),
  onPointerLeave: () => setPointed(undefined),
  onFocus: (event) => event.target.matches(':focus-visible') && setPointed(what),
  onBlur: () => setPointed(undefined),
});

/** Red is for the tool itself. A vulnerability in something that comes along gets the same sign, but a quiet one. */
export function Version({ id, version, problems, along }) {
  if (!version) return null;
  const isBad = problems?.length > 0;
  return <>{' '}<small className={isBad ? 'text-alarm' : 'text-dim'}>{isBad ? <Alarm /> : along?.bad.length > 0 && <Hint />}{isFromStore(id) ? shortVersion(version) : versionText(version)}</small></>;
}

export const ToolWord = memo(function ToolWord({ tool, entry, hinted, turn, computer, toggle, setPointed }) {
  const get = lookAt(tool, entry ? { version: entry.version } : entryFor(tool), computer);
  const isOut = get.missing && !get.byHand && !get.isThere;
  return (
    <button type="button" aria-pressed={Boolean(entry)} onClick={() => { toggle(tool, !entry); setPointed({ tool, done: true }); }} {...pointing({ tool }, setPointed)}
      style={{ '--turn': turn }} className={`word ${entry ? 'on' : ''} ${hinted ? 'hinted' : ''}`}>
      <span translate="no" className={isOut ? 'text-dim line-through' : ''}>{tool.name}</span>
      <Version {...get} />
      <span className="sr-only">
        {' '}{tool.about}.
        {get.problems?.length > 0 && ` ${problemsText(get.problems)}.`}
        {get.along?.bad.length > 0 && ` Known vulnerabilities in ${badOf(get.along)}.`}
        {isOut && ` Not available for ${COMPUTER_NAMES[computer]}.`}
        {get.isThere && ` Comes with ${SYSTEM_NAMES[systemOf(computer)]}.`}
      </span>
    </button>
  );
});

export function KitWord({ kit, on, hinted, toggle, setPointed }) {
  return (
    <button type="button" aria-pressed={on} onClick={() => { toggle(kit); setPointed({ kit, done: true }); }} {...pointing({ kit }, setPointed)}
      className={`word ${on ? 'on' : ''} ${hinted ? 'hinted' : ''}`}>
      {kit.name}<span className="sr-only"> {kit.about}.</span>
    </button>
  );
}
