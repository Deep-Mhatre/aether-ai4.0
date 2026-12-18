import { auth } from "@/lib/auth/server";
import { db } from "./prisma";
import { PLANS } from "./constants";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export const checkUser = async () => {
  try {
    const { data: session } = await auth.getSession();
    const sessionUser = session?.user;
    if (!sessionUser) return null;

    const existing = await db.user.findUnique({
      where: { authId: sessionUser.id },
    });

    if (existing) {
      // Monthly credit reset for free-tier users
      const resetAge = Date.now() - existing.creditsResetAt.getTime();
      if (existing.plan === "free" && resetAge >= THIRTY_DAYS_MS) {
        const freeAllocation = PLANS.free.credits;
        const delta = Math.max(0, freeAllocation - existing.credits);

        return await db.$transaction(async (tx) => {
          const updated = await tx.user.update({
            where: { id: existing.id },
            data: {
              credits: freeAllocation,
              creditsResetAt: new Date(),
            },
          });

          if (delta > 0) {
            await tx.creditTransaction.create({
              data: {
                userId: existing.id,
                amount: delta,
                reason: "plan_reset",
              },
            });
          }

          return updated;
        });
      }

      return existing;
    }

    // New user — create with free plan credits
    const now = new Date();
    return await db.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          authId: sessionUser.id,
          name: sessionUser.name || sessionUser.email.split("@")[0] || "User",
          email: sessionUser.email,
          imageUrl: sessionUser.image ?? "",
          credits: PLANS.free.credits,
          creditsResetAt: now,
          plan: "free",
        },
      });

      await tx.creditTransaction.create({
        data: {
          userId: created.id,
          amount: PLANS.free.credits,
          reason: "plan_grant",
        },
      });

      return created;
    });
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "digest" in error &&
      (error as { digest?: string }).digest === "DYNAMIC_SERVER_USAGE"
    ) {
      throw error;
    }
    console.error("checkUser error:", error);
    return null;
  }
};
