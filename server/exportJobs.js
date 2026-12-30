import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

/**
 * Runs video exports a few at a time. Each owner can have one in progress.
 * Jobs live in memory: a restart forgets them and people export again.
 */
export class ExportJobs {
  #jobs = new Map();
  #waiting = [];
  #running = 0;

  constructor({ concurrency, maxWaiting, keepMs = 60 * 60 * 1000 }) {
    Object.assign(this, { concurrency, maxWaiting, keepMs });
  }

  /** Reserve a place before receiving the files. Returns null when it is not possible. */
  reserve(owner) {
    const active = [...this.#jobs.values()].filter((job) => job.state !== 'done' && job.state !== 'error');
    if (active.some((job) => job.owner === owner)) return { error: 'busy' };
    if (active.length >= this.concurrency + this.maxWaiting) return { error: 'full' };
    const job = { id: randomUUID(), owner, state: 'uploading' };
    this.#jobs.set(job.id, job);
    return { job };
  }

  cancel(job) {
    this.#jobs.delete(job.id);
  }

  start(job, work) {
    job.state = 'queued';
    this.#waiting.push({ job, work });
    this.#next();
  }

  /** What the owner may see of a job, or null. */
  view(id, owner) {
    const job = this.#jobs.get(id);
    if (!job || job.owner !== owner) return null;
    const { state, result, error } = job;
    const position = this.#waiting.findIndex((entry) => entry.job === job) + 1;
    return { id, state, ...(state === 'queued' && { position }), ...result, ...(error && { error }) };
  }

  #next() {
    if (this.#running >= this.concurrency || !this.#waiting.length) return;
    const { job, work } = this.#waiting.shift();
    this.#running += 1;
    job.state = 'running';
    work()
      .then(
        (result) => Object.assign(job, { state: 'done', result }),
        (err) => Object.assign(job, { state: 'error', error: err.message }),
      )
      .finally(() => {
        this.#running -= 1;
        setTimeout(() => this.#jobs.delete(job.id), this.keepMs).unref();
        this.#next();
      });
  }
}

/** Delete the exports of every account that are older than `maxAgeMs`. */
export function deleteOldExports(root, maxAgeMs, now = Date.now()) {
  for (const owner of fs.readdirSync(root, { withFileTypes: true })) {
    if (!owner.isDirectory()) continue;
    const dir = path.join(root, owner.name);
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name);
      if (now - fs.statSync(file).mtimeMs > maxAgeMs) fs.rmSync(file, { force: true });
    }
    if (!fs.readdirSync(dir).length) fs.rmdirSync(dir);
  }
}
