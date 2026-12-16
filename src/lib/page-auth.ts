import { redirect } from "next/navigation";
import { getActor } from "@/lib/http";
import { getSellerByUserId } from "@/lib/modules/sellers";
import type { Actor } from "@/lib/auth/session";

/** Server-side guard for pages. Redirects unauthenticated visitors. */
export async function requirePageUser(next?: string): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect(`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  return actor;
}

export async function requirePageStaff(): Promise<Actor> {
  const actor = await requirePageUser("/admin");
  if (!actor.roles.includes("ADMIN") && !actor.roles.includes("SUPPORT")) redirect("/login?denied=admin");
  return actor;
}

export async function requirePageSeller(): Promise<{ actor: Actor; seller: NonNullable<ReturnType<typeof getSellerByUserId>> }> {
  const actor = await requirePageUser("/seller");
  const seller = getSellerByUserId(actor.id);
  if (!seller) redirect("/seller/onboarding");
  return { actor, seller };
}
