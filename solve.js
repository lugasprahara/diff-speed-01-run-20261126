// A fast line diff that speaks makefun-diff/1, written for diff-speed-01.
//
// run({ old, new }) returns the patch the competition's rules define: the
// two texts are cut into lines after every "\n" (a line keeps its newline; a
// last line may not have one), the common prefix of the lines is kept, then
// the common suffix of the lines left; between them, Myers's greedy search
// from the first lines, which keeps on each diagonal the path reaching
// furthest into the old text and, when a deletion and an insertion reach the
// same point, the deletion's, never moves past either text's end, prunes no
// edge diagonal, and follows every run of lines equal in both as far as it
// goes; the first path to reach both ends is the script. The patch prints a
// header line, then each hunk: its "@ os ol ns nl" line and one line per
// line it covers, "=" for kept, "-" for deleted, "+" for inserted, each run
// of changes listing its deletions before its insertions, up to 3 kept lines
// shown before and after a run, two runs at most 6 kept lines apart sharing
// a hunk, and a line that ends its text with no newline written with one and
// followed by a line "%". Identical texts are the header line alone.
//
// Where the speed comes from: every line is interned to a small integer id
// once, so the search compares integers, not strings; and the search keeps,
// per edit count, only the furthest x of each diagonal in an Int32Array row
// — no path objects, no linked lists of components — and walks those rows
// back to read the script off.

const CONTEXT = 3;
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** A text's lines: cut after every "\n"; the last piece counts only when it is not empty. */
function splitLines(text) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const lines = new Array(parts.length);
  let n = 0;
  for (let i = 0; i < last; i++) lines[n++] = parts[i] + '\n';
  if (parts[last] !== '') lines[n++] = parts[last];
  lines.length = n;
  return lines;
}

/** Each line replaced by the id `dict` gives its text, so equal lines carry equal ids. */
function intern(lines, dict) {
  const ids = new Int32Array(lines.length);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let id = dict.get(line);
    if (id === undefined) {
      id = dict.size;
      dict.set(line, id);
    }
    ids[i] = id;
  }
  return ids;
}

/**
 * The edit script of aIds[a0..a1) into bIds[b0..b1), as runs in two parallel
 * arrays (kinds, counts), by the greedy Myers search of the header: furthest
 * x per diagonal, the deletion winning ties, the first arrival at both ends.
 */
function middleRuns(aIds, a0, a1, bIds, b0, b1) {
  const n = a1 - a0;
  const m = b1 - b0;
  const kEnd = n - m;
  // Views of the middle slices, so the search indexes from 0, not from a0/b0.
  const a = aIds.subarray(a0, a1);
  const b = bIds.subarray(b0, b1);

  // trace[d] holds, for every diagonal k of d's parity, the furthest x a
  // path of d edits reaches on k after its run of equal lines; -1 where no
  // path of d edits reaches k without passing either text's end. Every slot
  // of d's parity is written (a reached x, or -1 in the dead branch), so the
  // rows need no clearing pass before use.
  const trace = [];
  let depth = -1;
  {
    let x = 0;
    while (x < n && x < m && a[x] === b[x]) x++;
    const row = new Int32Array(1);
    row[0] = x;
    trace.push(row);
    if (kEnd === 0 && x === n) depth = 0;
  }
  for (let d = 1; depth < 0; d++) {
    const prev = trace[d - 1];
    const row = new Int32Array(2 * d + 1);
    trace.push(row);
    const off = d - 1; // a diagonal k' sits at index k' + off in the row before
    for (let k = -d; k <= d; k += 2) {
      const vDel = k > -d ? prev[k - 1 + off] : -1;
      const vIns = k < d ? prev[k + 1 + off] : -1;
      const canDel = vDel !== -1 && vDel < n;
      const canIns = vIns !== -1 && vIns - 1 - k < m;
      if (!canDel && !canIns) {
        row[k + d] = -1;
        continue;
      }
      const byDel = canDel ? vDel : -2;
      const byIns = canIns ? vIns - 1 : -2;
      let x = byDel >= byIns ? vDel + 1 : vIns;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      row[k + d] = x;
      if (k === kEnd && x === n) {
        depth = d;
        break;
      }
    }
  }

  // Walk back from (n, m): at each depth, re-apply the forward choice on the
  // row before it to find the step that was taken, and count the run of
  // equal lines that followed that step.
  const revKinds = [];
  const revCounts = [];
  const push = (kind, count) => {
    if (count > 0) {
      revKinds.push(kind);
      revCounts.push(count);
    }
  };
  let x = n;
  let y = m;
  for (let d = depth; d >= 1; d--) {
    const prev = trace[d - 1];
    const off = d - 1;
    const k = x - y;
    const vDel = k > -d ? prev[k - 1 + off] : -1;
    const vIns = k < d ? prev[k + 1 + off] : -1;
    const canDel = vDel !== -1 && vDel < n;
    const canIns = vIns !== -1 && vIns - 1 - k < m;
    const byDel = canDel ? vDel : -2;
    const byIns = canIns ? vIns - 1 : -2;
    if (byDel >= byIns) {
      // The step was a deletion out of diagonal k - 1.
      push(KEEP, x - (vDel + 1));
      push(DELETE, 1);
      x = vDel;
      y = vDel - (k - 1);
    } else {
      // The step was an insertion out of diagonal k + 1.
      push(KEEP, x - vIns);
      push(INSERT, 1);
      x = vIns;
      y = vIns - (k + 1);
    }
  }
  push(KEEP, x); // the run of equal lines the search opened with (x === y here)

  // Reverse into forward order, merging neighbours of a kind.
  const kinds = [];
  const counts = [];
  for (let i = revKinds.length - 1; i >= 0; i--) {
    if (kinds.length > 0 && kinds[kinds.length - 1] === revKinds[i]) {
      counts[counts.length - 1] += revCounts[i];
    } else {
      kinds.push(revKinds[i]);
      counts.push(revCounts[i]);
    }
  }
  return [kinds, counts];
}

/** A line as the patch writes it: its op, the line, and a "%" line when it had no newline. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** The patch of the two texts, by the rule in the header. */
function diffPatch(oldText, newText) {
  const aLines = splitLines(oldText);
  const bLines = splitLines(newText);
  const dict = new Map();
  const aIds = intern(aLines, dict);
  const bIds = intern(bLines, dict);
  const n = aLines.length;
  const m = bLines.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;

  // The whole script as runs: the kept prefix, the middle's runs, the kept suffix.
  const kinds = [];
  const counts = [];
  const add = (kind, count) => {
    if (count <= 0) return;
    if (kinds.length > 0 && kinds[kinds.length - 1] === kind) {
      counts[counts.length - 1] += count;
    } else {
      kinds.push(kind);
      counts.push(count);
    }
  };
  add(KEEP, prefix);
  if (prefix + suffix < n || prefix + suffix < m) {
    const [midKinds, midCounts] = middleRuns(aIds, prefix, n - suffix, bIds, prefix, m - suffix);
    for (let i = 0; i < midKinds.length; i++) add(midKinds[i], midCounts[i]);
  }
  add(KEEP, suffix);

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i];
    const count = counts[i];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h === undefined ? undefined : h[h.length - 1];
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', aLines[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', aLines[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', bLines[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', aLines[at]));
  }
  return out.join('');
}

/** The patch of input.old into input.new, for one case's input { old, new }. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('the input is { old, new }, two strings');
  }
  return diffPatch(input.old, input.new);
}
