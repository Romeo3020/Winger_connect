import { withApi } from "@/lib/http";
import { requireAdmin } from "@/lib/auth/guards";
import { getAdminMoney } from "@/lib/modules/escrow";

export const GET = withApi(async ({ actor }) => {
  requireAdmin(actor);
  return { body: getAdminMoney() };
});
