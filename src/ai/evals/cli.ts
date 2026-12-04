import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compareToBaseline, runFixtureEval, summarise } from "./harness.js";
import type { EvalReport } from "./types.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const baselinePath = path.join(repoRoot, "src/ai/evals/baseline/report.json");

function parseArgs(argv: string[]): { writeBaseline: boolean; ci: boolean } {
  return {
    writeBaseline: argv.includes("--write-baseline"),
    ci: argv.includes("--ci"),
  };
}

function writeOut(line: string): void {
  process.stdout.write(`${line}\n`);
}

function writeErr(line: string): void {
  process.stderr.write(`${line}\n`);
}

function printSummary(report: EvalReport): void {
  const percent = (report.overallScore * 100).toFixed(1);
  writeOut(
    `Fixture eval: ${report.passed}/${report.evaluated} structural checks passed (${percent}%).`,
  );
  for (const task of report.tasks) {
    writeOut(
      `  ${task.task}: ${task.passed}/${task.evaluated} (${(task.score * 100).toFixed(1)}%) across ${task.cases} cases`,
    );
  }
  writeOut(`Fingerprint: ${report.fingerprint}`);
}

const args = parseArgs(process.argv.slice(2));
const report = runFixtureEval(repoRoot);
printSummary(report);

if (args.writeBaseline) {
  writeFileSync(baselinePath, `${JSON.stringify(summarise(report), null, 2)}\n`);
  writeOut(`Wrote ${path.relative(repoRoot, baselinePath)}`);
}

if (args.ci) {
  const baseline = JSON.parse(readFileSync(baselinePath, "utf8")) as EvalReport;
  const comparison = compareToBaseline(summarise(report), baseline);
  if (!comparison.ok) {
    for (const reason of comparison.reasons) writeErr(reason);
    process.exitCode = 1;
  } else {
    writeOut("Eval CI gate passed.");
  }
}
