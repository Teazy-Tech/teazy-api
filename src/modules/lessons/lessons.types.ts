/**
 * Monthly generation allowance (README §3: reserve, then commit or release).
 * `reserve` returns null when the allowance is used up. A failed generation
 * releases its reservation, so it never uses up the teacher's quota. API-04's
 * `quota` store implements this interface.
 */
export type GenerationKind = "lesson" | "quiz" | "worksheet" | "slides";

export interface QuotaReservation {
  commit(): Promise<void>;
  release(): Promise<void>;
}

export interface GenerationQuota {
  reserve(userId: string, kind: GenerationKind): Promise<QuotaReservation | null>;
}

/** Allows every request; the default until a quota store is passed in. */
export const unlimitedQuota: GenerationQuota = {
  async reserve() {
    return { commit: async () => undefined, release: async () => undefined };
  },
};
