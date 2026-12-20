import { describe, expect, it } from "vitest";
import {
  FLAG_KIND_VALUES,
  FLAG_SOURCE_VALUES,
  SCRIPT_STATE_VALUES,
} from "../../src/db/schema/index.js";
import { SUBJECT_PROFILE_IDS } from "../../src/ai/assess.js";
import { FLAG_KINDS, FLAG_SOURCES } from "../../src/modules/assessments/assessments.flags.js";
import { SUBJECT_PROFILES } from "../../src/modules/assessments/assessments.schemas.js";
import { SCRIPT_STATES } from "../../src/modules/assessments/assessments.state.js";

// The database CHECK constraints, the module's state machine and flags, and
// the marking prompt's subject profiles use the same lists. The db layer can't import modules, so this test keeps them in step.
// It needs no database, so it also runs without Docker.
describe("AI-14 schema lists match the module", () => {
  it("has the same script states", () => {
    expect([...SCRIPT_STATE_VALUES]).toEqual([...SCRIPT_STATES]);
  });

  it("has the same flag kinds and sources", () => {
    expect([...FLAG_KIND_VALUES]).toEqual([...FLAG_KINDS]);
    expect([...FLAG_SOURCE_VALUES]).toEqual([...FLAG_SOURCES]);
  });

  it("has the same subject profiles in the contract and the marking prompt", () => {
    expect([...SUBJECT_PROFILES]).toEqual([...SUBJECT_PROFILE_IDS]);
  });
});
