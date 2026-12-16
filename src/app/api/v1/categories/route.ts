import { withApi } from "@/lib/http";
import { listCategories, listRegions } from "@/lib/modules/catalog";

export const GET = withApi(async () => {
  return { body: { categories: listCategories(), regions: listRegions() } };
});
