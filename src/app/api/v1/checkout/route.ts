import { z } from "zod";
import { withApi, readJson, assertSameOrigin } from "@/lib/http";
import { checkout } from "@/lib/modules/orders";
import { requireCustomer } from "@/lib/auth/guards";
import { paymentProviderStatus } from "@/lib/providers/payment";
import { expireStaleReservations } from "@/lib/modules/orders";

const schema = z.object({
  addressId: z.string().uuid().optional().nullable(),
  deliveryMethod: z.enum(["DELIVERY", "PICKUP"]),
  customerNote: z.string().max(300).optional(),
  idempotencyKey: z.string().min(8).max(80),
});

export const POST = withApi(async ({ req, actor }) => {
  assertSameOrigin(req);
  const resolved = requireCustomer(actor);
  const body = schema.parse(await readJson(req));
  // Opportunistic housekeeping so abandoned carts cannot hold stock forever.
  expireStaleReservations();
  const result = checkout(resolved, {
    addressId: body.addressId ?? null,
    deliveryMethod: body.deliveryMethod,
    customerNote: body.customerNote,
    idempotencyKey: body.idempotencyKey,
  });
  const payment = paymentProviderStatus();
  return {
    status: 201,
    body: {
      ...result,
      paymentNextStep: payment.configured ? "INITIATE_PROVIDER_CHECKOUT" : "PAYMENT_PROVIDER_UNCONFIGURED",
      paymentProviderConfigured: payment.configured,
      devSimulationAvailable: payment.devSimulation,
    },
  };
});
