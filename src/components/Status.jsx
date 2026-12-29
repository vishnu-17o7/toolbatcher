import { DAY } from '../core/list.js';
import { whatYouGet } from '../core/versions.js';
import { SYSTEM_NAMES, ago, daysAgo } from '../text.js';
import Check, { SystemsLabel } from './Check.jsx';

/** What the page knows about the tool or kit that somebody is looking at. Screen readers get it with the word itself. */
function About({ pointed: { kit, tool }, packages, chosen, system, now }) {
  const { name, about } = kit ?? tool;
  const get = !tool || tool.byHand ? {} : whatYouGet(tool, chosen.has(tool.id) ? chosen.get(tool.id).version : tool.recommended, system);
  return (
    <>
      <span className="block truncate"><b translate={tool && 'no'} className="font-semibold">{name}</b> {about}</span>
      <span className="block truncate text-dim">
        {kit && kit.tools.map((id) => packages.known.get(id).name).join(', ')}
        {tool && !tool.byHand && !get.missing && <><Check problems={get.problems} />{' \u2003'}</>}
        {get.day !== undefined && <>Released {daysAgo(get.day, now)}{' \u2003'}</>}
        {tool && <SystemsLabel systems={tool.systems} />}
      </span>
    </>
  );
}

/** The bar at the bottom of the window, as editors have one. It says how old the list is until something is pointed at. */
export default function Status({ pointed, packages, chosen, system, now }) {
  const { made, popular } = packages;
  const old = made && now - made > DAY;
  const missing = popular.some((tool) => !tool.byHand && !tool.systems.includes(system));
  return (
    <div className="status mt-auto bg-ground pt-4">
      <div className="min-h-[calc(2lh+1.5rem+1px)] border-t border-line py-3 text-[0.9375rem] leading-snug">
        {pointed && <p aria-hidden="true" className="max-lg:hidden"><About {...{ pointed, packages, chosen, system, now }} /></p>}
        <p className={`text-dim ${pointed ? 'lg:sr-only' : ''}`}>
          {made && <span className={`block ${old ? 'font-semibold text-alarm' : ''}`}>Versions checked {ago(made, now)}.{old && ' Newer ones may be out.'}</span>}
          {' '}Red: known vulnerabilities.{missing && ` Crossed out: not made for ${SYSTEM_NAMES[system]}.`}
        </p>
      </div>
    </div>
  );
}
