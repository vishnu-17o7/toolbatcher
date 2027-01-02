import { SYSTEMS } from '../core/list.js';
import { SYSTEM_NAMES } from '../text.js';

const ORDER = [...SYSTEMS].reverse();

/** The window under the first tab has no round corner there. */
export const cornerUnder = (system) => (system === ORDER[0] ? 'rounded-ss-none' : '');

/**
 * The tabs of the window below them. The open one has the colours of that system's terminal. They reach a pixel into the
 * window, because where Windows enlarges the page by a half, a thin line of the ground would show between the two. The
 * ring for the keyboard has the colour of the writing, so it lies inside: around the tab it could be white on white.
 */
export default function SystemTabs({ name, label, system, setSystem }) {
  return (
    <fieldset className="flex flex-wrap gap-x-1">
      <legend className="sr-only">{label}</legend>
      {ORDER.map((id) => (
        <label key={id} data-system={id === system ? id : undefined} className="-mb-px rounded-t-md px-4 pt-2.5 pb-[calc(0.625rem+1px)] font-semibold not-data-system:hover:bg-hover has-focus-visible:outline-3 has-focus-visible:-outline-offset-6 has-focus-visible:outline-ink sm:px-5">
          <input type="radio" name={name} value={id} checked={id === system} onChange={() => setSystem(id)} className="sr-only" />
          {SYSTEM_NAMES[id]}
        </label>
      ))}
    </fieldset>
  );
}
