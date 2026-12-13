import type { Curriculum, CurriculumRepository } from "./curriculum.repository.js";

export interface CurriculumService {
  list(): Promise<Curriculum[]>;
}

export function createCurriculumService({
  repository,
}: {
  repository: CurriculumRepository;
}): CurriculumService {
  return {
    list: () => repository.list(),
  };
}
