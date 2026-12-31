// Asks the registries of some languages whether they have a program under a name in exactly one version. Only then is
// it sure enough that the vulnerability data means the same program by that name.

const NPM_LIST = 'https://registry.npmjs.org/-/npm/v1/security/advisories/bulk';

/** How a registry says that it does not have something. Anything else that goes wrong says nothing about that. */
const NOT_THERE = new Set([400, 404, 410]);

/** The answer of a registry, or nothing when it does not have what was asked for. */
async function ask(address, options) {
  const { host } = new URL(address);
  const response = await fetch(address, { signal: AbortSignal.timeout(20_000), ...options }).catch(({ message, cause }) => {
    throw new Error(`${host} gave no answer: ${cause?.code ?? message}`);
  });
  if (response.ok) return response;
  await response.body?.cancel();
  if (NOT_THERE.has(response.status)) return undefined;
  throw new Error(`${host} answered with ${response.status}`);
}

const has = async (address) => Boolean(await ask(address, { method: 'HEAD' }));
/** The index of crates.io is sorted into folders by the first letters of the names. */
const folderOf = (name) => (name.length < 4 ? `${name.length}${name.length === 3 ? `/${name[0]}` : ''}` : `${name.slice(0, 2)}/${name.slice(2, 4)}`);

/** For each registry: gives the name that it uses itself for a program in one version, when it has that. */
const REGISTRIES = {
  'PyPI': async (name, version) => await has(`https://pypi.org/pypi/${encodeURIComponent(name)}/${encodeURIComponent(version)}/json`) && name,
  'npm': async (name, version) => await has(`https://registry.npmjs.org/${encodeURIComponent(name)}/${encodeURIComponent(version)}`) && name,
  // Every program there is written in one way only, either as "rattler_index" or as "rattler-bin".
  'crates.io': async (name, version) => {
    for (const written of new Set([name, name.replaceAll('-', '_'), name.replaceAll('_', '-')])) {
      const lines = await (await ask(`https://index.crates.io/${folderOf(written)}/${written}`))?.text();
      if (lines?.split('\n').some((line) => line && JSON.parse(line).vers === version)) return written;
    }
    return undefined;
  },
  // Go has no registry, only a copy of everything that was ever asked for. A program says itself what its name is. When
  // it does not, the copy makes up a file with only that one line, which would prove nothing.
  'Go': async (name, version) => {
    const major = Number.parseInt(version, 10);
    const path = `${name}${major >= 2 ? `/v${major}` : ''}`.replace(/[A-Z]/g, (letter) => `!${letter.toLowerCase()}`);
    const file = await (await ask(`https://proxy.golang.org/${path}/@v/v${encodeURIComponent(version)}.mod`))?.text();
    return /^go \d/m.test(file ?? '') && /^module\s+"?([^\s"]+)/m.exec(file)?.[1];
  },
};

/** Looks for a version of a program under the names that it could have, given as [registry, name]. Gives the first that is right, or nothing. */
export async function findInRegistries({ version, candidates }, registries = REGISTRIES) {
  for (const [registry, name] of candidates) {
    const found = await registries[registry](name, version);
    if (found) return [registry, found];
  }
  return [];
}

/**
 * The known vulnerabilities of packages on npm, by "name version". npm answers this itself for `npm audit`. OSV has the
 * same, but in a file of more than 200 MB, nearly all of it about packages that were only made to do harm.
 */
export async function askNpm(versionsOf, post = (body) => ask(NPM_LIST, { method: 'POST', headers: { 'content-type': 'application/json' }, body }).then((response) => response.json())) {
  const answers = new Map();
  const left = new Map([...versionsOf].map(([name, versions]) => [name, [...versions]]));
  // One version of each name at a time, because the answer does not say which one a report is about.
  while (left.size) {
    const round = [...left].map(([name, versions]) => [name, versions.shift()]);
    for (const [name, versions] of left) if (!versions.length) left.delete(name);
    const reports = await post(JSON.stringify(Object.fromEntries(round.map(([name, version]) => [name, [version]]))));
    for (const [name, version] of round) answers.set(`${name} ${version}`, [...new Set((reports[name] ?? []).map(({ url }) => /GHSA(?:-\w{4}){3}/.exec(url)?.[0]).filter(Boolean))]);
  }
  return answers;
}
