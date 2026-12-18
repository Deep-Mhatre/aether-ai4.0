import { NextRequest } from "next/server";
import { checkUser } from "@/lib/checkUser";
import { getPolarClient, getPolarProductId } from "@/lib/polar";

export async function POST(request: NextRequest) {
  const user = await checkUser();
  if (!user) {
    return Response.json({ message: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    planKey?: string;
  };
  const planKey = body.planKey;
  if (planKey !== "starter" && planKey !== "pro") {
    return Response.json({ message: "Invalid plan" }, { status: 400 });
  }

  const productId = getPolarProductId(planKey);
  if (!productId || !process.env.POLAR_ACCESS_TOKEN) {
    return Response.json(
      { message: "Polar billing is not configured yet." },
      { status: 503 }
    );
  }

  try {
    const polar = getPolarClient();
    const origin = request.nextUrl.origin;
    const checkout = await polar.checkouts.create({
      products: [productId],
      customerEmail: user.email,
      successUrl: `${origin}/workspace?checkout=success`,
      metadata: {
        userId: user.id,
        planKey,
      },
    });

    return Response.json({ url: checkout.url });
  } catch (error) {
    console.error("Polar checkout error:", error);
    return Response.json(
      { message: "Failed to create checkout session." },
      { status: 500 }
    );
  }
}
