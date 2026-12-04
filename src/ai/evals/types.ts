export interface EvalCase {
  id: string;
  input: Record<string, unknown>;
  checks: string[];
}

export type CheckMethod = "structural" | "unevaluated";

export interface CheckResult {
  check: string;
  passed: boolean;
  method: CheckMethod;
  detail?: string;
}

export interface CaseResult {
  id: string;
  task: string;
  checks: CheckResult[];
  evaluated: number;
  passed: number;
}

export interface TaskScore {
  task: string;
  cases: number;
  evaluated: number;
  passed: number;
  score: number;
}

export interface EvalReport {
  generatedAt: string;
  mode: "fixtures";
  fingerprint: string;
  overallScore: number;
  evaluated: number;
  passed: number;
  tasks: TaskScore[];
  /** Present in the full run, omitted from the committed baseline to keep it short. */
  cases?: CaseResult[];
}
