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
  "video",
] as const;

export type WorkspaceKind = (typeof WORKSPACE_KINDS)[number];

/**
 * The concrete content type shown to the user. Most kinds map 1:1, while a
 * `resource` row carries its own kind (`worksheet`, `slides`, `rubric`,
 * `simplification`) in `saved_resources.kind`.
 */
export const WORKSPACE_TYPES = [
  "lesson",
  "quiz",
  "assessment",
  "marking-scheme",
  "worksheet",
  "slides",
  "rubric",
  "simplification",
  "video",
  "resource",
] as const;

export type WorkspaceType = (typeof WORKSPACE_TYPES)[number];

export interface WorkspaceCursor {
  createdAt: Date;
  id: string;
}
