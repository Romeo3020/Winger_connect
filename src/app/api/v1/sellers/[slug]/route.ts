import { withApi } from "@/lib/http";
import { publicSellerPage } from "@/lib/modules/reports";
import { errors } from "@/lib/errors";

export const GET = withApi<{ slug: string }>(async ({ params }) => {
  const page = publicSellerPage(params.slug);
  if (!page || !["APPROVED", "PENDING", "CHANGES_REQUESTED", "REJECTED"].includes(page.seller.status)) {
    throw errors.notFound("That Winger shop was not found.");
  }
  return {
    body: {
      seller: {
        id: page.seller.id,
        shopName: page.seller.shopName,
        slug: page.seller.slug,
        description: page.seller.description,
        region: page.seller.region,
        district: page.seller.district,
        craftFocus: page.seller.craftFocus,
        isDemo: page.seller.isDemo,
        memberSince: page.seller.createdAt,
      },
      verification: page.badge,
      approved: page.approved,
      stats: page.stats,
      products: page.products,
    },
  };
});
