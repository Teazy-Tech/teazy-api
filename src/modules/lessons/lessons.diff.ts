/** One run of a line diff: unchanged lines are stored as a count only. */
export type LessonDiffOp =
  | { op: "equal"; count: number }
  | { op: "insert"; lines: string[] }
  | { op: "delete"; lines: string[] };

function splitLines(text: string): string[] {
  return text.length === 0 ? [] : text.split("\n");
}

/**
 * Line diff with Myers' O(ND) algorithm. Runs of equal lines are stored as a
 * count, inserted and deleted lines are stored in full.
 */
export function diffLines(before: string, after: string): LessonDiffOp[] {
  const a = splitLines(before);
  const b = splitLines(after);
  const n = a.length;
  const m = b.length;
  const max = n + m;
  const offset = max;
  const v = new Array<number>(2 * max + 2).fill(0);
  const trace: number[][] = [];

  outer: for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!)
          ? v[offset + k + 1]!
          : v[offset + k - 1]! + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) break outer;
    }
  }

  // Walk the trace backwards into single-line edits.
  const edits: Array<{ op: "equal" | "insert" | "delete"; line: string }> = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const vd = trace[d]!;
    const k = x - y;
    const prevK =
      k === -d || (k !== d && vd[offset + k - 1]! < vd[offset + k + 1]!) ? k + 1 : k - 1;
    const prevX = d === 0 ? 0 : vd[offset + prevK]!;
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      edits.push({ op: "equal", line: a[x - 1]! });
      x--;
      y--;
    }
    if (d > 0) {
      if (x === prevX) edits.push({ op: "insert", line: b[y - 1]! });
      else edits.push({ op: "delete", line: a[x - 1]! });
    }
    x = prevX;
    y = prevY;
  }
  edits.reverse();

  const ops: LessonDiffOp[] = [];
  for (const edit of edits) {
    const last = ops[ops.length - 1];
    if (edit.op === "equal") {
      if (last?.op === "equal") last.count++;
      else ops.push({ op: "equal", count: 1 });
    } else if (last?.op === edit.op) {
      last.lines.push(edit.line);
    } else {
      ops.push({ op: edit.op, lines: [edit.line] });
    }
  }
  return ops;
}

/** Rebuilds the "after" text from the "before" text and a diff. */
export function applyDiff(before: string, ops: readonly LessonDiffOp[]): string {
  const a = splitLines(before);
  const out: string[] = [];
  let i = 0;
  for (const op of ops) {
    if (op.op === "equal") {
      out.push(...a.slice(i, i + op.count));
      i += op.count;
    } else if (op.op === "delete") {
      i += op.lines.length;
    } else {
      out.push(...op.lines);
    }
  }
  return out.join("\n");
}

export function diffStats(ops: readonly LessonDiffOp[]): { inserted: number; deleted: number } {
  let inserted = 0;
  let deleted = 0;
  for (const op of ops) {
    if (op.op === "insert") inserted += op.lines.length;
    if (op.op === "delete") deleted += op.lines.length;
  }
  return { inserted, deleted };
}
