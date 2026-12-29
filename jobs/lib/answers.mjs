// Remembers answers that never change, so that the next run does not have to ask for them again.

import { eachOf } from './mise.mjs';

const AT_ONCE = 24;
const TRIES = 2;
/** When so many questions in a row get no answer, whoever should give them is out of reach. */
const TOO_MANY = 2 * AT_ONCE;

export class Answers {
  #ask;
  #known;
  #used = new Set();
  /** How many questions got no answer in this run. They stay open, and the next run asks them again. */
  open = 0;

  /** ask(question) gives the answer to one question. "known" has the answers of an earlier run, by their names. */
  constructor(ask, known = {}) {
    this.#ask = ask;
    this.#known = new Map(Object.entries(known));
  }

  /** Asks everything that has no answer yet, given as [name, question], and tells how many questions that were. */
  async look(questions) {
    const news = new Map(questions);
    for (const name of news.keys()) {
      this.#used.add(name);
      if (this.#known.has(name)) news.delete(name);
    }
    let misses = 0;
    await eachOf(news, AT_ONCE, async ([name, question]) => {
      for (let attempt = 1; attempt <= TRIES && misses < TOO_MANY; attempt++) {
        try {
          this.#known.set(name, await this.#ask(question));
          misses = 0;
          return;
        } catch {
          if (attempt === TRIES) misses++;
        }
      }
      this.open++;
    });
    return news.size;
  }

  /** The answer with this name, if there is one. */
  of(name) {
    return this.#known.get(name);
  }

  /** What the next run needs to know. When this one got to its end, that is no more than the answers it used itself. */
  toKeep(gotToItsEnd) {
    const names = gotToItsEnd ? [...this.#used].filter((name) => this.#known.has(name)) : [...this.#known.keys()];
    return Object.fromEntries(names.sort().map((name) => [name, this.#known.get(name)]));
  }
}
