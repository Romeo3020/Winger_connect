import { withApi } from "@/lib/http";
import { searchProducts } from "@/lib/modules/catalog";
import { toMinor } from "@/lib/money";

export const GET = withApi(async ({ req }) => {
  const url = new URL(req.url);
  const numberParam = (key: string) => {
    const raw = url.searchParams.get(key);
    if (!raw) return undefined;
    const value = Number(raw);
    return Number.isFinite(value) ? value : undefined;
  };
  const result = searchProducts({
    q: url.searchParams.get("q") ?? undefined,
    category: url.searchParams.get("category") ?? undefined,
    region: url.searchParams.get("region") ?? undefined,
    verifiedOnly: url.searchParams.get("verified") === "true",
    minPriceMinor: numberParam("minPrice") !== undefined ? toMinor(numberParam("minPrice")!) : undefined,
    maxPriceMinor: numberParam("maxPrice") !== undefined ? toMinor(numberParam("maxPrice")!) : undefined,
    sort: (url.searchParams.get("sort") as "newest" | "price_asc" | "price_desc" | "rating") ?? "newest",
    page: numberParam("page") ?? 1,
    pageSize: numberParam("pageSize") ?? 12,
  });
  return { body: result };
});
