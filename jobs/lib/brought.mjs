// Sums up what a package brings along: how many others, how much there is to download, and which of them have known
// vulnerabilities.
//
// The same bad packages come along with thousands of others, so they are kept in two tables. "parts" has every
// version with known vulnerabilities once, and "sets" has every combination of them that comes along with something.

const MB = 1e6;

/** Small downloads get one digit behind the point. */
const inMB = (bytes) => (bytes < 10 * MB ? Math.round(bytes / MB * 10) / 10 : Math.round(bytes / MB));

export class Brought {
  parts = [];
  /** Number 0 is the empty set, which nearly everything has. */
  sets = [[]];
  #partNumbers = new Map();
  #setNumbers = new Map([['', 0]]);
  #problemsOf;

  /** problemsOf(name, version, file) gives the known vulnerabilities of a build, or undefined when there is no data. */
  constructor(problemsOf) {
    this.#problemsOf = problemsOf;
  }

  /** All packages of a list, given as [name, version, bytes, file], as [others, MB, others without data, number of the set]. */
  sum(name, list) {
    let size = 0;
    let unchecked = 0;
    const bad = [];
    for (const [other, version, bytes, file] of list) {
      size += bytes;
      if (other === name) continue;
      const problems = this.#problemsOf(other, version, file);
      if (problems === undefined) unchecked++;
      else if (problems.length) bad.push(this.#numberOfPart(other, version, problems));
    }
    return trim([list.length - 1, inMB(size), unchecked, this.#numberOfSet(bad)]);
  }

  /** Two builds of one version can differ in this, when only the newer one has a repair in it. */
  #numberOfPart(name, version, problems) {
    const id = `${name} ${version} ${problems}`;
    if (!this.#partNumbers.has(id)) this.#partNumbers.set(id, this.parts.push([name, version, problems]) - 1);
    return this.#partNumbers.get(id);
  }

  #numberOfSet(numbers) {
    const id = numbers.sort((a, b) => a - b).join(' ');
    if (!this.#setNumbers.has(id)) this.#setNumbers.set(id, this.sets.push(numbers) - 1);
    return this.#setNumbers.get(id);
  }
}

function trim(row) {
  while (row.at(-1) === 0) row.pop();
  return row.length ? row : [0];
}
