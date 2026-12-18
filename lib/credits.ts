import { db } from "@/lib/prisma";
import { CREDIT_COSTS, MAX_FREE_FIXES_PER_BUILD } from "@/lib/constants";
import type { FileData, Message } from "@/types/workspace";

export class InsufficientCreditsError extends Error {
  constructor(message = "Insufficient credits") {
    super(message);
    this.name = "InsufficientCreditsError";
  }
}

export type CreditReason =
  | "generate"
  | "edit"
  | "fix"
  | "improve"
  | "plan_grant"
  | "plan_reset"
  | "refund";

/**
 * Counts how many free "fix" transactions this user has made on this workspace
 * since the most recent paid build/edit/improve (or in the last 30 minutes).
 * Prevents abusing `mode: "fix"` to bypass credit charges.
 */
export async function canUseFreeFix(
  userId: string,
  workspaceId: string | null
): Promise<boolean> {
  if (!workspaceId) return false;

  const lastPaid = await db.creditTransaction.findFirst({
    where: {
      userId,
      workspaceId,
      reason: { in: ["generate", "edit", "improve"] },
    },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });

  const since =
    lastPaid?.createdAt ?? new Date(Date.now() - 30 * 60 * 1000);

  const fixCount = await db.creditTransaction.count({
    where: {
      userId,
      workspaceId,
      reason: "fix",
      createdAt: { gte: since },
    },
  });

  return fixCount < MAX_FREE_FIXES_PER_BUILD;
}

/**
 * Atomically deducts credits (if cost > 0), logs a CreditTransaction, and
 * upserts the workspace inside a single database transaction.
 * Throws InsufficientCreditsError if a concurrent request drained the balance.
 */
export async function saveWorkspaceAndChargeCredits(params: {
  userId: string;
  workspaceId: string | null;
  title: string;
  updatedMessages?: Message[];
  newFileData: FileData;
  cost: number;
  reason: CreditReason;
  tokens?: number | null;
}): Promise<{ workspaceId: string; creditsRemaining: number }> {
  const {
    userId,
    workspaceId,
    title,
    updatedMessages,
    newFileData,
    cost,
    reason,
    tokens,
  } = params;

  return db.$transaction(async (tx) => {
    if (cost > 0) {
      const deducted = await tx.user.updateMany({
        where: { id: userId, credits: { gte: cost } },
        data: { credits: { decrement: cost } },
      });

      if (deducted.count === 0) {
        throw new InsufficientCreditsError();
      }
    }

    const workspace = workspaceId
      ? await tx.workspace.update({
          where: { id: workspaceId, userId },
          data: {
            ...(updatedMessages ? { messages: updatedMessages as never } : {}),
            fileData: newFileData as never,
          },
          select: { id: true },
        })
      : await tx.workspace.create({
          data: {
            userId,
            title,
            messages: (updatedMessages ?? []) as never,
            fileData: newFileData as never,
          },
          select: { id: true },
        });

    await tx.creditTransaction.create({
      data: {
        userId,
        amount: cost > 0 ? -cost : 0,
        reason,
        workspaceId: workspace.id,
        tokens: tokens ?? null,
      },
    });

    const updatedUser = await tx.user.findUnique({
      where: { id: userId },
      select: { credits: true },
    });

    return {
      workspaceId: workspace.id,
      creditsRemaining: updatedUser?.credits ?? 0,
    };
  });
}

export function getEstimatedCost(mode: "new" | "edit" | "fix" | "improve"): number {
  return CREDIT_COSTS[mode];
}
