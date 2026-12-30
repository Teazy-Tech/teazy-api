import { asc } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { curricula } from "../../db/schema/index.js";

export interface Curriculum {
  id: string;
  name: string;
  country: string;
  flag: string;
  terminology: {
    exam: string;
    class: string;
  };
  classLevels: string[];
  subjects: string[];
  subjectsByClassLevel: Record<string, string[]>;
}

/**
 * Curriculum reads only (README §6). The table is seeded by migrations 0001
 * and 0005, so this module never writes; `db` is injected for tests.
 */
export function createCurriculumRepository(db: Database) {
  return {
    async list(): Promise<Curriculum[]> {
      return db
        .select({
          id: curricula.id,
          name: curricula.name,
          country: curricula.country,
          flag: curricula.flag,
          terminology: curricula.terminology,
          classLevels: curricula.classLevels,
          subjects: curricula.subjects,
          subjectsByClassLevel: curricula.subjectsByClassLevel,
        })
        .from(curricula)
        .orderBy(asc(curricula.name));
    },
  };
}

export type CurriculumRepository = ReturnType<typeof createCurriculumRepository>;
