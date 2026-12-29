import { memo } from 'react';
import { whatYouGet } from '../core/versions.js';
import { SYSTEM_NAMES, problemsText, versionText } from '../text.js';
import { Alarm } from './icons.jsx';

/** Tells the page which tool or kit somebody is looking at. A finger does so by tapping, so the last tap stays. */
const pointing = (what, setPointed) => ({
  onPointerEnter: (event) => event.pointerType === 'mouse' && setPointed(what),
  onPointerLeave: () => setPointed(undefined),
  onFocus: (event) => event.target.matches(':focus-visible') && setPointed(what),
  onBlur: () => setPointed(undefined),
});

export function Version({ version, problems }) {
  if (!version) return null;
  const bad = problems?.length > 0;
  return <>{' '}<small className={bad ? 'text-alarm' : 'text-dim'}>{bad && <Alarm />}{versionText(version)}</small></>;
}

export const ToolWord = memo(function ToolWord({ tool, entry, hinted, turn, system, toggle, setPointed }) {
  const get = tool.byHand ? {} : whatYouGet(tool, entry ? entry.version : tool.recommended, system);
  return (
    <button type="button" aria-pressed={Boolean(entry)} onClick={() => { toggle(tool, !entry); setPointed({ tool }); }} {...pointing({ tool }, setPointed)}
      style={{ '--turn': turn }} className={`word ${entry ? 'on' : ''} ${hinted ? 'hinted' : ''}`}>
      <span translate="no" className={get.missing ? 'text-dim line-through' : ''}>{tool.name}</span>
      <Version {...get} />
      <span className="sr-only"> {tool.about}.{get.problems?.length > 0 && ` ${problemsText(get.problems)}.`}{get.missing && ` Not made for ${SYSTEM_NAMES[system]}.`}</span>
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
