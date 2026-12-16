import { errors } from "@/lib/errors";
import type { Actor, Role } from "@/lib/auth/session";

export function hasRole(actor: Actor | null | undefined, ...roles: Role[]): boolean {
  if (!actor) return false;
  return roles.some((role) => actor.roles.includes(role));
}

export function requireActor(actor: Actor | null | undefined): Actor {
  if (!actor) throw errors.unauthenticated();
  if (actor.status !== "ACTIVE") throw errors.forbidden("This account is not active.");
  return actor;
}

export function requireRole(actor: Actor | null | undefined, ...roles: Role[]): Actor {
  const resolved = requireActor(actor);
  if (!hasRole(resolved, ...roles)) throw errors.forbidden();
  return resolved;
}

/**
 * Support staff may inspect orders but must never act as the customer or the
 * seller. Admin cannot place marketplace orders with the admin account in V01.
 */
export function requireCustomer(actor: Actor | null | undefined): Actor {
  const resolved = requireActor(actor);
  if (!resolved.roles.includes("CUSTOMER")) {
    throw errors.forbidden("A customer account is required for this action.");
  }
  return resolved;
}

export function requireStaff(actor: Actor | null | undefined): Actor {
  return requireRole(actor, "ADMIN", "SUPPORT");
}

export function requireAdmin(actor: Actor | null | undefined): Actor {
  return requireRole(actor, "ADMIN");
}

/**
 * Privileged mutations require an enrolled second factor. Admins can still sign
 * in without one, but only to reach the enrolment screen.
 */
export function requireAdminTwoFactor(actor: Actor | null | undefined): Actor {
  const resolved = requireAdmin(actor);
  if (!resolved.totpEnabled) {
    throw errors.forbidden(
      "Enable two-factor authentication in Admin > Security before taking privileged actions.",
    );
  }
  return resolved;
}

/** Object-level ownership: admins may inspect, owners may act. */
export function requireOwnerOrAdmin(
  actor: Actor | null | undefined,
  ownerUserId: string,
): Actor {
  const resolved = requireActor(actor);
  if (resolved.id !== ownerUserId && !resolved.roles.includes("ADMIN")) {
    throw errors.forbidden();
  }
  return resolved;
}
