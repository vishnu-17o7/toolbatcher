// Looks versions up in OSV, the open vulnerability database that `mise audit` uses too.
//
// A package can be matched in two ways: by its name on PyPI, or by the GitHub repository it is built from.
// Everything else gets "no data", which is not the same as safe, and the page says so.

import { compareVersions } from './conda-version.mjs';
import { filesInZip } from './zip.mjs';

const pypiName = (name) => name.toLowerCase().replace(/[-_.]+/g, '-');

/** owner/repo in lower case, taken from any GitHub address. */
export function repositoryIn(address) {
  const found = /github\.com[/:]([\w.-]+)\/([\w.-]+)/i.exec(String(address ?? ''));
  if (!found) return undefined;
  return `${found[1]}/${found[2].replace(/\.git$/i, '')}`.toLowerCase();
}

export function pypiNameIn(address) {
  const found = /(?:pypi\.(?:io|org|python\.org)|pythonhosted\.org)\/packages\/(?:source|py2\.py3|py3|cp\d+)\/\w\/([\w.-]+)\//i
    .exec(String(address ?? ''));
  return found ? pypiName(found[1]) : undefined;
}

/** "v2.45.1", "jq-1.7" and "curl-8_5_0" name versions of the program. "chart-2.0" names something else. */
export function versionInTag(tag, repository) {
  const project = repository.split('/')[1];
  let rest = tag.toLowerCase();
  if (rest.startsWith(project)) rest = rest.slice(project.length);
  rest = rest.replace(/^[-_/.]?(version|release|rel|v|r|n)?[-_/.]?(?=\d)/, '');
  return /^\d/.test(rest) ? rest.replaceAll('_', '.') : undefined;
}

/** One name per problem, the CVE number where there is one. */
function idOf(entry) {
  return [entry.id, ...(entry.aliases ?? [])].find((id) => /^CVE-\d/.test(id)) ?? entry.id;
}

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9:._-]{2,60}$/;

function inRange(version, events) {
  let affected = false;
  const sorted = events
    .map((event) => ({ at: event.introduced ?? event.fixed ?? event.last_affected, event }))
    .filter(({ at }) => at !== undefined)
    .sort((a, b) => compareVersions(a.at, b.at));
  for (const { at, event } of sorted) {
    if (event.introduced !== undefined && (at === '0' || compareVersions(version, at) >= 0)) affected = true;
    if (event.fixed !== undefined && compareVersions(version, at) >= 0) affected = false;
    if (event.last_affected !== undefined && compareVersions(version, at) > 0) affected = false;
  }
  return affected;
}

export class Vulnerabilities {
  pypi = new Map();
  repositories = new Map();

  /** Reads OSV's PyPI archive. */
  addPypi(zip) {
    let count = 0;
    for (const file of filesInZip(zip)) {
      const entry = JSON.parse(file.toString('utf8'));
      count++;
      if (entry.withdrawn) continue;
      for (const affected of entry.affected ?? []) {
        if (affected.package?.ecosystem !== 'PyPI') continue;
        const name = pypiName(affected.package.name);
        if (!this.pypi.has(name)) this.pypi.set(name, []);
        this.pypi.get(name).push({
          id: idOf(entry),
          versions: new Set(affected.versions ?? []),
          ranges: (affected.ranges ?? []).filter((range) => range.type === 'ECOSYSTEM').map((range) => range.events),
        });
      }
    }
    return count;
  }

  /** Reads OSV's GIT archive, keeping only the repositories that some package is built from. */
  addRepositories(zip, wanted) {
    let count = 0;
    for (const file of filesInZip(zip)) {
      count++;
      if (!file.includes('github.com')) continue;
      const entry = JSON.parse(file.toString('utf8'));
      for (const affected of entry.affected ?? []) {
        const repositories = new Set((affected.ranges ?? []).map((range) => repositoryIn(range.repo)));
        for (const repository of repositories) {
          if (!repository || !wanted.has(repository)) continue;
          if (!this.repositories.has(repository)) this.repositories.set(repository, []);
          if (entry.withdrawn) continue;
          this.repositories.get(repository).push({
            id: idOf(entry),
            versions: (affected.versions ?? []).map((tag) => versionInTag(tag, repository)).filter(Boolean),
          });
        }
      }
    }
    return count;
  }

  /**
   * undefined when there is no data about this package, otherwise the ids of the known vulnerabilities in
   * this version, which can be an empty list.
   */
  in(version, { pypi, repository }) {
    const ids = new Set();
    let checked = false;
    if (pypi) {
      checked = true;
      for (const problem of this.pypi.get(pypi) ?? []) {
        if (problem.versions.has(version) || problem.ranges.some((events) => inRange(version, events))) ids.add(problem.id);
      }
    }
    if (repository && this.repositories.has(repository)) {
      checked = true;
      for (const problem of this.repositories.get(repository)) {
        if (problem.versions.some((affected) => compareVersions(affected, version) === 0)) ids.add(problem.id);
      }
    }
    return checked ? [...ids].filter((id) => SAFE_ID.test(id)).sort() : undefined;
  }
}
