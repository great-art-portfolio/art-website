import { flag, type AppEnv } from "../_lib/env";
import {
  badRequest,
  json,
  notEnabled,
  requireAdmin,
  serverError,
} from "../_lib/http";
import {
  buyShippoLabel,
  fetchShippoRates,
  shipmentRequest,
} from "../_lib/shipping";
import { logEvent } from "../_lib/log";

/**
 * Admin: Shippo rates and label purchase. Returns 501 until enabled.
 * Body: { action: "rates", to: {...}, weightLb } or { action: "buy", rateId }.
 */
export const onRequestPost: PagesFunction<AppEnv> = async (context) => {
  const denied = await requireAdmin(context.request, context.env);
  if (denied !== null) return denied;
  if (!flag(context.env.ENABLE_SHIPPO)) {
    return notEnabled(
      "Shippo",
      'Set ENABLE_SHIPPO="true" and SHIPPO_API_TOKEN in Cloudflare, then redeploy.',
    );
  }
  const body = shipmentRequest.safeParse(
    await context.request.json().catch(() => null),
  );
  if (!body.success)
    return badRequest(
      "Choose a shipping rate, or provide a complete address and package weight.",
    );
  const shipment = body.data;
  const buying = shipment.action === "buy";
  try {
    return json(
      buying
        ? await buyShippoLabel(context.env, shipment.rateId)
        : await fetchShippoRates(context.env, shipment),
    );
  } catch (err) {
    await logEvent(context.env, {
      event: "shipping.threw",
      message: buying
        ? "Couldn't confirm the shipping label"
        : "Couldn't get shipping rates",
      err,
      request: context.request,
    });
    return serverError(
      buying
        ? "Couldn't confirm the label. Check Shippo before buying another one."
        : "Couldn't load shipping rates. Try again later.",
    );
  }
};
