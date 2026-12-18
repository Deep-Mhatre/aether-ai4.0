import { Polar } from "@polar-sh/sdk";

export function getPolarClient() {
  const accessToken = process.env.POLAR_ACCESS_TOKEN;
  if (!accessToken) {
    throw new Error("POLAR_ACCESS_TOKEN is not configured.");
  }

  return new Polar({
    accessToken,
    server:
      process.env.POLAR_SERVER === "production" ? "production" : "sandbox",
  });
}

export function getPolarProductId(planKey: "starter" | "pro"): string | null {
  if (planKey === "starter") {
    return process.env.POLAR_STARTER_PRODUCT_ID || null;
  }
  if (planKey === "pro") {
    return process.env.POLAR_PRO_PRODUCT_ID || null;
  }
  return null;
}
