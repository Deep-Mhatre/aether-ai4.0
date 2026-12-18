import { NextRequest } from "next/server";
import {
  validateEvent,
  WebhookVerificationError,
} from "@polar-sh/sdk/webhooks";
import { db } from "@/lib/prisma";
import { PLANS } from "@/lib/constants";

function resolvePlanKey(
  metadata?: Record<string, unknown> | null,
  productId?: string | null
): "starter" | "pro" | null {
  const metaPlan = metadata?.planKey;
  if (metaPlan === "starter" || metaPlan === "pro") return metaPlan;
  if (productId && productId === process.env.POLAR_PRO_PRODUCT_ID) return "pro";
  if (productId && productId === process.env.POLAR_STARTER_PRODUCT_ID)
    return "starter";
  return null;
}

async function findTargetUser(
  metadata?: Record<string, unknown> | null,
  email?: string | null
) {
  const userId =
    typeof metadata?.userId === "string" ? metadata.userId : null;
  if (userId) {
    const byId = await db.user.findUnique({
      where: { id: userId },
      select: { id: true, credits: true, plan: true },
    });
    if (byId) return byId;
  }
  if (email) {
    return db.user.findUnique({
      where: { email },
      select: { id: true, credits: true, plan: true },
    });
  }
  return null;
}

export async function POST(request: NextRequest) {
  const webhookSecret = process.env.POLAR_WEBHOOK_SECRET;
  if (!webhookSecret) {
    return Response.json(
      { message: "POLAR_WEBHOOK_SECRET is not configured." },
      { status: 503 }
    );
  }

  const rawBody = await request.text();
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    headers[key] = value;
  });

  let event: ReturnType<typeof validateEvent>;
  try {
    event = validateEvent(rawBody, headers, webhookSecret);
  } catch (err) {
    if (err instanceof WebhookVerificationError) {
      return Response.json({ message: "Invalid signature" }, { status: 403 });
    }
    return Response.json({ message: "Invalid webhook payload" }, { status: 400 });
  }

  try {
    switch (event.type) {
      case "order.paid": {
        const data = event.data as {
          id?: string;
          metadata?: Record<string, unknown>;
          productId?: string;
          customer?: { email?: string };
        };

        const planKey = resolvePlanKey(data.metadata, data.productId);
        if (!planKey) break;

        const targetUser = await findTargetUser(
          data.metadata,
          data.customer?.email ?? null
        );
        if (!targetUser) break;

        const externalId = data.id ? `polar_order:${data.id}` : null;
        const planCredits = PLANS[planKey].credits;

        await db.$transaction(async (tx) => {
          // Idempotency: ignore duplicate deliveries of the same paid order
          if (externalId) {
            const alreadyProcessed = await tx.creditTransaction.findUnique({
              where: { externalId },
              select: { id: true },
            });
            if (alreadyProcessed) return;
          }

          await tx.user.update({
            where: { id: targetUser.id },
            data: {
              plan: planKey,
              credits: planCredits,
              creditsResetAt: new Date(),
            },
          });

          await tx.creditTransaction.create({
            data: {
              userId: targetUser.id,
              amount: planCredits,
              reason: "plan_reset",
              externalId,
            },
          });
        });

        break;
      }

      case "subscription.active": {
        // Only activate plan tier here — credits are granted strictly on `order.paid`
        // so initial checkout does not double-grant credits.
        const data = event.data as {
          metadata?: Record<string, unknown>;
          productId?: string;
          customer?: { email?: string };
        };

        const planKey = resolvePlanKey(data.metadata, data.productId);
        if (!planKey) break;

        const targetUser = await findTargetUser(
          data.metadata,
          data.customer?.email ?? null
        );
        if (!targetUser) break;

        await db.user.update({
          where: { id: targetUser.id },
          data: { plan: planKey },
        });
        break;
      }

      case "subscription.revoked": {
        const data = event.data as {
          metadata?: Record<string, unknown>;
          customer?: { email?: string };
        };

        const targetUser = await findTargetUser(
          data.metadata,
          data.customer?.email ?? null
        );
        if (!targetUser) break;

        const cappedCredits = Math.min(targetUser.credits, PLANS.free.credits);
        await db.user.update({
          where: { id: targetUser.id },
          data: {
            plan: "free",
            credits: cappedCredits,
            creditsResetAt: new Date(),
          },
        });
        break;
      }
    }
  } catch (error) {
    console.error("Polar webhook processing error:", error);
    return Response.json({ message: "Webhook handler error" }, { status: 500 });
  }

  return Response.json({ received: true });
}
