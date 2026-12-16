import { withApi, assertSameOrigin } from "@/lib/http";
import { deleteAddress } from "@/lib/modules/identity";
import { requireActor } from "@/lib/auth/guards";

export const DELETE = withApi<{ id: string }>(async ({ req, params, actor }) => {
  assertSameOrigin(req);
  const resolved = requireActor(actor);
  deleteAddress(resolved, params.id);
  return { empty: true, status: 204 };
});
