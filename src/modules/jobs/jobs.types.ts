export type JobState = "created" | "retry" | "active" | "completed" | "cancelled" | "failed";

export interface JobRecord {
  id: string;
  queue: string;
  state: JobState;
  retryCount: number;
  retryLimit: number;
  data: unknown;
  output: unknown;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  deadLettered: boolean;
}

export interface JobView {
  id: string;
  queue: string;
  state: JobState;
  retries: number;
  retryLimit: number;
  reason: string | null;
  deadLettered: boolean;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}
