import type { AppEnv } from "../_lib/env";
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
  type ShippoAddress,
} from "../_lib/shipping";
import { logEvent } from "../_lib/log";

/**
 * Admin: Shippo rates and label purchase. Returns 501 until enabled.
 * Body: { action: "rates", to: {...}, weightLb } or { action: "buy", rateId }.
 */
export const onRequestPost: PagesFunction<AppEnv> = async (context) => {
  const denied = await requireAdmin(context.request, context.env);
  if (denied !== null) return denied;
  let body: Record<string, unknown>;
  try {
    const raw: unknown = await context.request.json();
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      return badRequest("Invalid JSON");
    }
    body = raw as Record<string, unknown>;
  } catch {
    return badRequest("Invalid JSON");
  }
  const buying = body["action"] === "buy";
  try {
    if (buying) {
      const rateId = typeof body["rateId"] === "string" ? body["rateId"] : "";
      if (rateId === "") return badRequest("rateId is required");
      const label = await buyShippoLabel(context.env, { rateId });
      if (!label.enabled)
        return notEnabled(
          "Shippo",
          'Set ENABLE_SHIPPO="true" and SHIPPO_API_TOKEN.',
        );
      return json({
        labelUrl: label.labelUrl,
        trackingNumber: label.trackingNumber,
      });
    }
    const quote = await fetchShippoRates(context.env, {
      to: body["to"] as ShippoAddress,
      weightLb: Number(body["weightLb"] ?? 5),
    });
    if (!quote.enabled) {
      return notEnabled(
        "Shippo",
        'Set ENABLE_SHIPPO="true" and SHIPPO_API_TOKEN in Cloudflare, then redeploy. Until then use the Chit Chats / Pirate Ship links in /admin.',
      );
    }
    return json({ rates: quote.rates });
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
