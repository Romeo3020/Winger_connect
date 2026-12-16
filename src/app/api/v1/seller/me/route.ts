import { withApi } from "@/lib/http";
import { getSellerByUserId } from "@/lib/modules/sellers";
import { sellerReport } from "@/lib/modules/reports";
import { requireActor } from "@/lib/auth/guards";

export const GET = withApi(async ({ actor }) => {
  const resolved = requireActor(actor);
  const seller = getSellerByUserId(resolved.id);
  return { body: { seller, report: sellerReport(resolved) } };
});
