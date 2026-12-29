import { z } from "zod";
import { flag, type AppEnv } from "./env";

/** Shippo integration, disabled by default. Enable with ENABLE_SHIPPO and
 * SHIPPO_API_TOKEN. Until then the portal links to Chit Chats and Pirate
 * Ship. */

export interface ShippoAddress {
  name: string;
  street1: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  email?: string;
}

export type ShippoQuote =
  { enabled: false } | { enabled: true; rates: unknown[] };

export type ShippoLabel =
  | { enabled: false }
  | { enabled: true; labelUrl: string; trackingNumber: string };

const quoteSchema = z.object({
  status: z.string().optional(),
  rates: z.array(z.unknown()),
});

// A 201 acknowledges creation of a transaction. It can still be pending
// or failed, and a buyer's address can appear in the provider's errors.
const labelSchema = z.object({
  status: z.literal("SUCCESS"),
  label_url: z.url({ protocol: /^https$/ }),
  tracking_number: z.string().trim().min(1),
});

function auth(env: AppEnv): string {
  if (env.SHIPPO_API_TOKEN === undefined || env.SHIPPO_API_TOKEN === "") {
    throw new Error("ENABLE_SHIPPO is true but SHIPPO_API_TOKEN is missing");
  }
  return `ShippoToken ${env.SHIPPO_API_TOKEN}`;
}

export async function fetchShippoRates(
  env: AppEnv,
  input: { to: ShippoAddress; weightLb: number },
): Promise<ShippoQuote> {
  if (!flag(env.ENABLE_SHIPPO)) return { enabled: false };
  const res = await fetch("https://api.goshippo.com/shipments/", {
    method: "POST",
    headers: { Authorization: auth(env), "Content-Type": "application/json" },
    body: JSON.stringify({
      address_to: input.to,
      // Uses the Shippo test "from" address until a sender profile is added.
      address_from: {
        name: "Gallery",
        street1: "Calgary AB",
        city: "Calgary",
        state: "AB",
        zip: "T2P 0A1",
        country: "CA",
      },
      parcels: [
        {
          length: "18",
          width: "14",
          height: "4",
          distance_unit: "in",
          weight: String(input.weightLb),
          mass_unit: "lb",
        },
      ],
      async: false,
    }),
  });
  if (!res.ok) throw new Error(`Shippo rates HTTP ${res.status}`);
  const quote = quoteSchema.safeParse(await res.json());
  if (!quote.success || quote.data.status === "ERROR")
    throw new Error("Shippo didn't return shipping rates");
  return { enabled: true, rates: quote.data.rates };
}

export async function buyShippoLabel(
  env: AppEnv,
  input: { rateId: string },
): Promise<ShippoLabel> {
  if (!flag(env.ENABLE_SHIPPO)) return { enabled: false };
  const res = await fetch("https://api.goshippo.com/transactions/", {
    method: "POST",
    headers: { Authorization: auth(env), "Content-Type": "application/json" },
    body: JSON.stringify({
      rate: input.rateId,
      label_file_type: "PDF",
      async: false,
    }),
  });
  if (!res.ok) throw new Error(`Shippo transaction HTTP ${res.status}`);
  const label = labelSchema.safeParse(await res.json());
  if (!label.success) throw new Error("Shippo didn't confirm the label");
  return {
    enabled: true,
    labelUrl: label.data.label_url,
    trackingNumber: label.data.tracking_number,
  };
}
