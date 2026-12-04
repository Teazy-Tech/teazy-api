import path from "node:path";
import { fixtureOutput } from "./fixtures.js";
import { promptRouteFingerprint } from "./fingerprint.js";
import { casesForTask, loadCaseFiles } from "./loadCases.js";
import { scoreChecks } from "./rubric.js";
import type { CaseResult, EvalReport, TaskScore } from "./types.js";

const TASKS = [
  "lesson-classroom",
  "lesson-online",
  "quiz",
  "resource-worksheet",
  "resource-slides",
  "resource-rubric",
  "resource-video",
  "lesson-images",
  "slide-images",
  "assess-writing",
  "assess-script",
  "assess-batch",
] as const;

export function casesDirectory(repoRoot: string): string {
  return path.join(repoRoot, "src/ai/evals/cases");
}

export function runFixtureEval(repoRoot: string): EvalReport {
  const loaded = loadCaseFiles(casesDirectory(repoRoot));
  const cases: CaseResult[] = [];

  for (const task of TASKS) {
    for (const ev of casesForTask(task, loaded)) {
      const output = fixtureOutput(task, ev.input);
      const checks = scoreChecks(task, ev, output);
      const evaluated = checks.filter((item) => item.method === "structural").length;
      const passed = checks.filter((item) => item.method === "structural" && item.passed).length;
      cases.push({ id: ev.id, task, checks, evaluated, passed });
    }
  }

  const taskNames = [...new Set(cases.map((item) => item.task))];
  const tasks: TaskScore[] = taskNames.map((task) => {
    const rows = cases.filter((item) => item.task === task);
    const evaluated = rows.reduce((sum, row) => sum + row.evaluated, 0);
    const passed = rows.reduce((sum, row) => sum + row.passed, 0);
    return {
      task,
      cases: rows.length,
      evaluated,
      passed,
      score: evaluated === 0 ? 1 : passed / evaluated,
    };
  });

  const evaluated = tasks.reduce((sum, task) => sum + task.evaluated, 0);
  const passed = tasks.reduce((sum, task) => sum + task.passed, 0);

  return {
    generatedAt: new Date().toISOString(),
    mode: "fixtures",
    fingerprint: promptRouteFingerprint(repoRoot),
    overallScore: evaluated === 0 ? 1 : passed / evaluated,
    evaluated,
    passed,
    tasks,
    cases,
  };
}

export function summarise(report: EvalReport): EvalReport {
  return {
    generatedAt: report.generatedAt,
    mode: report.mode,
    fingerprint: report.fingerprint,
    overallScore: report.overallScore,
    evaluated: report.evaluated,
    passed: report.passed,
    tasks: report.tasks,
  };
}

export function compareToBaseline(
  current: EvalReport,
  baseline: EvalReport,
): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (current.fingerprint !== baseline.fingerprint) {
    reasons.push(
      "Prompts or model routes changed. Run `pnpm eval:baseline` and commit the report if the score held.",
    );
  }
  const delta = 1e-9;
  if (current.overallScore + delta < baseline.overallScore) {
    reasons.push(
      `Overall eval score fell from ${baseline.overallScore.toFixed(3)} to ${current.overallScore.toFixed(3)}.`,
    );
  }
  for (const before of baseline.tasks) {
    const after = current.tasks.find((task) => task.task === before.task);
    if (!after) {
      reasons.push(`Task ${before.task} is missing from the current report.`);
      continue;
    }
    if (after.score + delta < before.score) {
      reasons.push(
        `Task ${before.task} score fell from ${before.score.toFixed(3)} to ${after.score.toFixed(3)}.`,
      );
    }
  }
  return { ok: reasons.length === 0, reasons };
}
