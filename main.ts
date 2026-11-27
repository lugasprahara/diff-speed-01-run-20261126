// Entry point for the diff-speed-01-run-20261126 bounty (program/v1 harness).
//
// The harness runs `node /bot/main.ts` in a sandbox with the cases at
// /input/cases.json — a JSON array of { id, input } — and expects
// /output/answers.json: one answer per case, in the cases' order, each made
// by run() from ./solve.js on that case alone. Outside the sandbox,
// MAKEFUN_INPUT_DIR and MAKEFUN_OUTPUT_DIR stand in for /input and /output.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';

// The house baseline runs with V8's incremental marking off, and an entry
// may tune the same flags: set it before solve.js is imported, so all of the
// search's allocation runs under it.
setFlagsFromString('--no-incremental-marking');

/** solve.js, imported by its URL (a .js module carries no types) and typed by its contract. */
const { run } = (await import(new URL('./solve.js', import.meta.url).href)) as {
  run: (input: unknown) => unknown;
};

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const cases = JSON.parse(readFileSync(join(inputDir, 'cases.json'), 'utf8')) as { id: string; input: unknown }[];
const answers = cases.map((entry) => run(entry.input));
writeFileSync(join(outputDir, 'answers.json'), JSON.stringify(answers));
