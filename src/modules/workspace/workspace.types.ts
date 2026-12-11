/**
 * The workspace is a read view over the legacy `saved_*` tables (README §6,
 * API-10). Each kind maps to exactly one table; the unified `generations`
 * table arrives later behind this repository, so the wire names stay stable.
 */
export const WORKSPACE_KINDS = [
  "lesson",
  "quiz",
  "assessment",
  "resource",
  "marking-scheme",
] as const;

export type WorkspaceKind = (typeof WORKSPACE_KINDS)[number];

export interface WorkspaceCursor {
  createdAt: Date;
  id: string;
}
