// Remembers answers that never change, so that the next run does not have to ask for them again.

import { setTimeout as pause } from 'node:timers/promises';

import { eachOf } from './mise.mjs';

const AT_ONCE = 24;
/** How many seconds to wait each time before a question is asked again. Whoever gets too many at once needs that. */
const PAUSES = [1, 5, 20];
/** When so many questions in a row get no answer, whoever should give them is out of reach. */
const TOO_MANY = 2 * AT_ONCE;

export class Answers {
  #ask;
  #known;
  #second;
  #used = new Set();
  #trouble = new Map();
  /** How many questions got no answer in this run. They stay open, and the next run asks them again. */
  open = 0;

  /** ask(question) gives the answer to one question. "known" has the answers of an earlier run, by their names. */
  constructor(ask, known = {}, { second = 1000 } = {}) {
    this.#ask = ask;
    this.#known = new Map(Object.entries(known));
    this.#second = second;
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
      for (let attempt = 0; attempt <= PAUSES.length && misses < TOO_MANY; attempt++) {
        if (attempt) await pause(PAUSES[attempt - 1] * this.#second);
        try {
          this.#known.set(name, await this.#ask(question));
          misses = 0;
          return;
        } catch ({ message }) {
          if (attempt < PAUSES.length) continue;
          misses++;
          this.#trouble.set(message, (this.#trouble.get(message) ?? 0) + 1);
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

  /** What went wrong most often, when something did. */
  get trouble() {
    return [...this.#trouble].sort(([, a], [, b]) => b - a)[0]?.[0];
  }

  /** What the next run needs to know. When this one got to its end, that is no more than the answers it used itself. */
  toKeep(gotToItsEnd) {
    const names = gotToItsEnd ? [...this.#used].filter((name) => this.#known.has(name)) : [...this.#known.keys()];
    return Object.fromEntries(names.sort().map((name) => [name, this.#known.get(name)]));
  }
}
