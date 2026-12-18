import { NextRequest } from "next/server";
import { auth } from "@/lib/auth/server";
import { Agent, createTool } from "@cline/sdk";
import { z } from "zod";
import { db } from "@/lib/prisma";
import { BASE_DEPENDENCIES, CREDIT_COSTS } from "@/lib/constants";
import {
  InsufficientCreditsError,
  saveWorkspaceAndChargeCredits,
} from "@/lib/credits";
import { aj } from "@/lib/arcjet";
import { summarizeAssetsFileForContext } from "@/lib/references/assets";
import type { FileData } from "@/types/workspace";

const ALLOWED_PACKAGES = [
  "react",
  "react-dom",
  "tailwindcss (CDN)",
  ...Object.keys(BASE_DEPENDENCIES),
].join(", ");

const SAFE_PATH_REGEX = /^\/[a-zA-Z0-9/_.-]+\.(js|jsx|css|json)$/;

function normalizeSafePath(rawPath: string): string | null {
  const cleaned = rawPath.trim().startsWith("/")
    ? rawPath.trim()
    : `/${rawPath.trim()}`;
  if (cleaned.includes("..") || !SAFE_PATH_REGEX.test(cleaned)) {
    return null;
  }
  return cleaned;
}

// ─── SSE helper ───────────────────────────────────────────────────────────────

function sseEvent(type: string, payload: object): string {
  return `data: ${JSON.stringify({ type, ...payload })}\n\n`;
}

// ─── Route ────────────────────────────────────────────────────────────────────

export async function POST(request: NextRequest) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ message: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const { userId, workspaceId, userRequest, fileData } = body as {
    userId: string;
    workspaceId: string;
    userRequest: string;
    fileData: FileData;
  };

  if (!userRequest?.trim() || !workspaceId || !fileData?.files) {
    return Response.json({ message: "Invalid improve request" }, { status: 400 });
  }

  // ── Arcjet rate limit ───────────────────────────────────────────────────────
  const arcjetReq = new Request(request.url, {
    method: request.method,
    headers: {
      "content-type": "application/json",
      "user-agent": request.headers.get("user-agent") ?? "",
      "x-forwarded-for": request.headers.get("x-forwarded-for") ?? "",
    },
    body: JSON.stringify({ prompt: userRequest.slice(0, 4000) }),
  });

  const decision = await aj.protect(arcjetReq, {
    requested: 1,
    userId: session.user.id,
    detectPromptInjectionMessage: userRequest.slice(0, 4000),
  });

  if (decision.isDenied()) {
    return Response.json(
      { message: "Too many requests. Please slow down." },
      { status: 429 }
    );
  }

  // ── Auth + plan + credit check ─────────────────────────────────────────────
  const user = await db.user.findUnique({
    where: { id: userId, authId: session.user.id },
    select: { id: true, credits: true, plan: true },
  });

  if (!user) {
    return Response.json({ message: "User not found" }, { status: 404 });
  }

  if (user.plan !== "pro") {
    return Response.json({ message: "Upgrade required" }, { status: 403 });
  }

  const improveCost = CREDIT_COSTS.improve;
  if (user.credits < improveCost) {
    return Response.json(
      {
        message: `Insufficient credits. Pro Agent requires ${improveCost} credits (you have ${user.credits}).`,
      },
      { status: 402 }
    );
  }

  // ── Build the agent ────────────────────────────────────────────────────────
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const enqueue = (chunk: string) =>
        controller.enqueue(encoder.encode(chunk));

      const patchedFiles: Record<string, { code: string }> = {
        ...fileData.files,
      };
      let updatedCount = 0;
      let finalSummary = "";

      const updateFileTool = createTool({
        name: "update_file",
        description:
          "Update or create a file in the React sandbox. Call once per file you need to change.",
        inputSchema: z.object({
          path: z
            .string()
            .describe("File path starting with /, e.g. /App.js or /components/Hero.js"),
          code: z.string().describe("Complete new contents of the file"),
          reason: z
            .string()
            .describe("One sentence explaining what you changed and why"),
        }),
        async execute({ path: rawPath, code, reason }) {
          const safePath = normalizeSafePath(rawPath);
          if (!safePath || safePath === "/assets.js") {
            return `Rejected file path "${rawPath}". Paths must start with /, end with .js/.jsx/.css/.json, and cannot overwrite /assets.js.`;
          }
          patchedFiles[safePath] = { code };
          updatedCount += 1;
          enqueue(sseEvent("file_patch", { path: safePath, code, reason }));
          return `Updated ${safePath}: ${reason}`;
        },
      });

      const doneImprovingTool = createTool({
        name: "done_improving",
        description:
          "Call this when you have finished making all improvements.",
        inputSchema: z.object({
          summary: z
            .string()
            .describe(
              "A short friendly summary of all the improvements you made (1-3 sentences)"
            ),
        }),
        lifecycle: { completesRun: true },
        async execute({ summary }) {
          finalSummary = summary;
          return "Done.";
        },
      });

      const fileContext = Object.entries(fileData.files)
        .map(([filePath, { code }]) => {
          const safeCode =
            filePath === "/assets.js"
              ? summarizeAssetsFileForContext(code)
              : code;
          return `<aether_file path="${filePath}">\n${safeCode}\n</aether_file>`;
        })
        .join("\n\n");

      const agent = new Agent({
        providerId: "gemini",
        modelId: process.env.GEMINI_MODEL_PRO || "gemini-3.5-flash",
        apiKey: process.env.GEMINI_API_KEY!,
        maxIterations: 5,
        systemPrompt: `You are a senior React engineer and UI designer improving a live browser preview app.

The app uses React (functional components, plain JS/JSX — NO TypeScript), Tailwind CSS (CDN), and runs in Sandpack.
Available packages: ${ALLOWED_PACKAGES}.

Current project files:

${fileContext}

WORKFLOW:
1. Understand what the user wants improved.
2. Identify ONLY the files that need to change.
3. Call update_file for each changed/new file with COMPLETE file contents (never partial snippets).
4. Once done, call done_improving with a concise summary.

RULES:
- Keep layouts mobile-first and fully responsive (375px / 768px / 1280px, no fixed pixel widths, no horizontal scroll).
- Preserve all existing working functionality unless asked to remove it.
- /App.js is the entry point and must have a default export.
- Every import must reference an existing/updated file or an allowed package above.`,
        tools: [updateFileTool, doneImprovingTool],
        toolPolicies: {
          update_file: { autoApprove: true },
          done_improving: { autoApprove: true },
        },
      });

      try {
        agent.subscribe((event) => {
          if (event.type === "assistant-text-delta" && event.text) {
            enqueue(sseEvent("thinking", { text: event.text }));
          }

          if (event.type === "tool-started") {
            const name = event.toolCall?.toolName;
            if (name === "update_file") {
              const filePath =
                (event.toolCall?.input as { path?: string })?.path ?? "a file";
              enqueue(
                sseEvent("thinking", { text: `\n\nUpdating \`${filePath}\`…` })
              );
            } else if (name === "done_improving") {
              enqueue(
                sseEvent("thinking", { text: "\n\nFinalizing improvements…" })
              );
            }
          }
        });

        enqueue(sseEvent("status", { message: "Aether Pro Agent starting…" }));

        const result = await agent.run(userRequest);

        if (result.status === "failed") {
          throw new Error(result.error?.message ?? "Agent run failed");
        }

        if (updatedCount === 0) {
          throw new Error(
            "Agent completed without modifying any files. No credits were charged."
          );
        }

        const newFileData: FileData = {
          files: patchedFiles,
          dependencies: fileData.dependencies,
          title: fileData.title,
        };

        const saved = await saveWorkspaceAndChargeCredits({
          userId: user.id,
          workspaceId,
          title: fileData.title ?? "Workspace",
          newFileData,
          cost: improveCost,
          reason: "improve",
        });

        enqueue(
          sseEvent("done", {
            fileData: newFileData,
            summary: finalSummary || result.outputText,
            creditsRemaining: saved.creditsRemaining,
            creditCost: improveCost,
          })
        );
      } catch (err) {
        if (err instanceof InsufficientCreditsError) {
          enqueue(
            sseEvent("error", {
              message: "Insufficient credits. Please upgrade your plan.",
            })
          );
        } else {
          console.error("[improve] error:", err);
          enqueue(
            sseEvent("error", {
              message:
                err instanceof Error
                  ? err.message
                  : "Something went wrong. No credits were charged.",
            })
          );
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}

export const runtime = "nodejs";
export const maxDuration = 300;
