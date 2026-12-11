import { asc } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { curricula } from "../../db/schema/index.js";

export interface Curriculum {
  id: string;
  name: string;
  classLevels: string[];
  subjects: string[];
}

/**
 * Curriculum reads only (README §6). The table is seeded by migration 0001, so
 * this module never writes; `db` is injected for tests.
 */
export function createCurriculumRepository(db: Database) {
  return {
    async list(): Promise<Curriculum[]> {
      return db
        .select({
          id: curricula.id,
          name: curricula.name,
          classLevels: curricula.classLevels,
          subjects: curricula.subjects,
        })
        .from(curricula)
        .orderBy(asc(curricula.name));
    },
  };
}

export type CurriculumRepository = ReturnType<typeof createCurriculumRepository>;
