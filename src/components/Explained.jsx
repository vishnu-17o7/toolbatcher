import { SOURCES, WAIT_DAYS, getMise, getTools } from '../core/commands.js';
import { Line } from './Step.jsx';

/** The lines that every setup has, each with what it does. */
function explain(system) {
  const [wait, sources, tool] = getTools([{ id: 'node', version: '26' }]);
  return [
    [getMise(system)[0], `Gets mise, an open-source installer. You need it once per computer. It waits ${WAIT_DAYS}\u00a0days too: you get a release that is at least that old.`],
    [wait, `Makes every new release wait ${WAIT_DAYS}\u00a0days before you get it. Hijacked releases are usually found within days.`],
    [sources, `Allows ${SOURCES.length} sources: what mise lists itself, the projects’ own releases, and conda-forge, where volunteers review each new package. Places where anybody can publish an install script, such as npm, stay off.`],
    [tool, 'Installs one tool. Each has a line of its own, so one that fails does not stop the others.'],
  ];
}

const FACTS = [
  ['What is checked', 'Every hour, each tool and every package it brings along is looked up in OSV, a public list of known vulnerabilities. What conda-forge has repaired itself is not shown. “Not checked” means that OSV has nothing about it, not that it is safe.'],
  ['What it cannot do', 'It can’t see code that was built into a program, so “no known vulnerabilities” is not a promise. On Windows, a program that was already installed for all users keeps running instead of the one from here until you remove it.'],
  ['Which computers', 'Windows, macOS and Linux, on Intel, AMD and ARM chips, Apple’s included. Some tools are not made for all of them, and versions can differ. Windows on ARM gets the programs for Intel chips, which it can run too.'],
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
