import { getActor } from "@/lib/http";
import { cartItemCount } from "@/lib/modules/cart";
import { getSellerByUserId } from "@/lib/modules/sellers";
import { MobileTabLinks } from "@/components/site/MobileTabLinks";

/** Bottom tab bar shown on phones, the way buyers expect an installed app to work. */
export async function MobileTabBar() {
  const actor = await getActor();
  const cartCount = actor ? cartItemCount(actor.id) : 0;
  const seller = actor ? getSellerByUserId(actor.id) : null;
  const sellHref =
    seller?.status === "APPROVED" ? "/seller" : seller ? "/seller/verification" : "/seller/onboarding";
  return (
    <MobileTabLinks
      cartCount={cartCount}
      signedIn={Boolean(actor)}
      sellHref={sellHref}
      sellLabel={seller ? "Workspace" : "Sell"}
    />
  );
}
