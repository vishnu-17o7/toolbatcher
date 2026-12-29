import { SHELLS, SOURCES, WAIT_DAYS, getMise, getTools } from '../core/commands.js';
import { Line } from './Step.jsx';

/** The lines that every setup has, each with what it does. */
function explain(system) {
  const [wait, sources, tool] = getTools([{ id: 'node', version: '26' }]);
  return [
    [getMise(system, SHELLS[system][0])[0], 'Gets mise, an open-source installer. You need it once per computer.'],
    [wait, `Makes every new release wait ${WAIT_DAYS}\u00a0days before you get it. Hijacked releases are usually found within days.`],
    [sources, `Allows ${SOURCES.length} sources: what mise lists itself, the projects’ own releases, and conda-forge, where volunteers review each new package. Places where anybody can publish an install script, such as npm, stay off.`],
    [tool, 'Installs one tool. Each has a line of its own, so one that fails does not stop the others.'],
  ];
}

const FACTS = [
  ['What is checked', 'Every hour the page takes in new versions and looks them up in OSV, a public list of known vulnerabilities. “Not checked” means that OSV has nothing about a package, not that it is safe.'],
  ['What it cannot do', 'It installs command-line tools, not apps with windows. On Windows, a program that was already installed for all users keeps running instead of the one from here until you remove it.'],
  ['Which computers', 'The versions shown are for Windows and Linux computers with an Intel or AMD chip, and for Macs with Apple silicon.'],
];

export default function Explained({ system }) {
  return (
    <section id="how" tabIndex={-1} aria-labelledby="how-title" className="gutter pt-16 pb-14 outline-none [grid-area:how]">
      <h2 id="how-title" className="text-4xl leading-[1.05] font-bold tracking-tight">What you paste, line by line</h2>
      <p className="mt-3 max-w-[60ch] text-lg text-dim">Nothing else runs on your computer. ToolBatcher has no script, no account and no server of its own.</p>
      <dl className="mt-8 grid gap-y-7">
        {explain(system).map(([line, text]) => (
          <div key={line} className="grid gap-x-8 gap-y-1.5 xl:grid-cols-2">
            <dt><Line>{line}</Line></dt>
            <dd className="max-w-[60ch] leading-snug">{text}</dd>
          </div>
        ))}
      </dl>
      <dl className="mt-12 grid gap-x-8 gap-y-7 sm:grid-cols-2 xl:grid-cols-3">
        {FACTS.map(([title, text]) => (
          <div key={title}>
            <dt className="text-xl font-bold tracking-tight">{title}</dt>
            <dd className="mt-1.5 leading-snug text-dim">{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
