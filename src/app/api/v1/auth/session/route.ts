import { withApi, clearSessionCookie, assertSameOrigin } from "@/lib/http";
import { revokeSession } from "@/lib/auth/session";
import { getSellerByUserId } from "@/lib/modules/sellers";

export const GET = withApi(async ({ actor }) => {
  if (!actor) return { body: { authenticated: false } };
  const seller = actor.roles.includes("WINGER") ? getSellerByUserId(actor.id) : null;
  return {
    body: {
      authenticated: true,
      user: {
        id: actor.id,
        fullName: actor.fullName,
        email: actor.email,
        phone: actor.phone,
        roles: actor.roles,
        phoneVerified: actor.phoneVerified,
        totpEnabled: actor.totpEnabled,
      },
      sellerStatus: seller?.status ?? null,
      sellerApproved: seller ? seller.verification.status === "APPROVED" && seller.status === "APPROVED" : false,
    },
  };
});

export const DELETE = withApi(async ({ req, actor }) => {
  assertSameOrigin(req);
  if (actor) revokeSession(actor.sessionId);
  await clearSessionCookie();
  return { body: { status: "SIGNED_OUT" } };
});
