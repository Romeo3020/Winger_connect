import { withApi } from "@/lib/http";
import { getProductBySlug } from "@/lib/modules/catalog";
import { errors } from "@/lib/errors";

export const GET = withApi<{ slug: string }>(async ({ params }) => {
  const product = getProductBySlug(params.slug);
  if (!product || product.status !== "ACTIVE") throw errors.notFound("That product was not found.");
  return { body: { product } };
});
