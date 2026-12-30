import { AppError } from "../../core/errors.js";
import type { MeRepository, Profile } from "./me.repository.js";

export type UserRole = "admin" | "user";

/** Verified identity handed from the controller; never taken from the body. */
export interface MeActor {
  userId: string;
  email?: string;
}

export interface MeProfile {
  id: string;
  email: string | null;
  displayName: string | null;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateMeInput {
  displayName?: string;
}

export interface MeService {
  getProfile(actor: MeActor): Promise<MeProfile>;
  updateProfile(actor: MeActor, input: UpdateMeInput): Promise<MeProfile>;
}

/**
 * Business rules for the reference module (README §4): the user id comes from
 * the verified token, the role is the highest granted role, and the email is
 * the one on the token because `auth.users` is only modelled by id.
 */
export function createMeService({ repository }: { repository: MeRepository }): MeService {
  async function toProfile(profile: Profile, actor: MeActor): Promise<MeProfile> {
    const roles = await repository.findRoles(actor.userId);
    const role: UserRole = roles.some((row) => row.role === "admin") ? "admin" : "user";

    return {
      id: profile.id,
      email: actor.email ?? null,
      displayName: profile.displayName,
      role,
      createdAt: profile.createdAt.toISOString(),
      updatedAt: profile.updatedAt.toISOString(),
    };
  }

  return {
    async getProfile(actor) {
      let profile = await repository.findProfile(actor.userId);

      if (profile === undefined) {
        // The Account page reads /me on load; a missing row (signup before
        // the legacy trigger, imported user) should not return a 404.
        profile = await repository.createProfile(actor.userId);
      }

      return toProfile(profile, actor);
    },

    async updateProfile(actor, input) {
      const patch: { displayName?: string } = {};

      if (input.displayName !== undefined) {
        patch.displayName = input.displayName;
      }

      const profile = await repository.updateProfile(actor.userId, patch);

      if (profile === undefined) {
        throw new AppError("NOT_FOUND", { message: "Profile not found." });
      }

      return toProfile(profile, actor);
    },
  };
}
