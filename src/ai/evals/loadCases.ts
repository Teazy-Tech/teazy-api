import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { EvalCase } from "./types.js";

export interface LoadedCaseFile {
  task: string;
  file: string;
  cases: EvalCase[];
}

export function loadCaseFiles(casesDir: string): LoadedCaseFile[] {
  const files = readdirSync(casesDir)
    .filter((name) => name.endsWith(".jsonl"))
    .sort();
  return files.map((name) => {
    const file = path.join(casesDir, name);
    const cases = readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as EvalCase);
    return { task: name.replace(/\.jsonl$/, ""), file, cases };
  });
}

/** assess-batch reuses the assess-script cases. */
export function casesForTask(task: string, loaded: LoadedCaseFile[]): EvalCase[] {
  if (task === "assess-batch") {
    return loaded.find((item) => item.task === "assess-script")?.cases ?? [];
  }
  return loaded.find((item) => item.task === task)?.cases ?? [];
}
