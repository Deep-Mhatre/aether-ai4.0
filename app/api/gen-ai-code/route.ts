import { NextRequest } from "next/server";
import path from "node:path";
import { auth } from "@/lib/auth/server";
import { GoogleGenAI } from "@google/genai";
import { db } from "@/lib/prisma";
import {
  BASE_DEPENDENCIES,
  CREDIT_COSTS,
  type BuildQuality,
  type GenerationMode,
} from "@/lib/constants";
import {
  canUseFreeFix,
  InsufficientCreditsError,
  saveWorkspaceAndChargeCredits,
  type CreditReason,
} from "@/lib/credits";
import { buildSystemPrompt } from "@/lib/prompt/system";
import {
  buildDefaultAssetSpecs,
  buildPolishInstruction,
  formatDesignBriefForPrompt,
  planDesignBrief,
  type DesignBrief,
} from "@/lib/prompt/architect";
import { selectLocalReferences } from "@/lib/references/library";
import {
  generateProjectAssets,
  summarizeAssetsFileForContext,
} from "@/lib/references/assets";
import {
  fetch21stReferences,
  type VisualReference,
} from "@/lib/references/twentyfirst";
import type { Message, FileData } from "@/types/workspace";
import { aj } from "@/lib/arcjet";

const GEMINI_MODEL_LITE =
  process.env.GEMINI_MODEL_LITE ||
  process.env.GEMINI_MODEL ||
  "gemini-3.5-flash-lite";
const GEMINI_MODEL_STANDARD =
  process.env.GEMINI_MODEL_STANDARD || "gemini-3.5-flash";
const GEMINI_MODEL_PRO = process.env.GEMINI_MODEL_PRO || "gemini-3.5-flash";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

// ─── SSE helper ───────────────────────────────────────────────────────────────

function sseEvent(type: string, payload: unknown): string {
  return `data: ${JSON.stringify({ type, ...(payload as object) })}\n\n`;
}

// ─── Model & thinking budget selection ────────────────────────────────────────

function selectModelConfig(mode: GenerationMode, plan: string) {
  if (mode === "fix") {
    return {
      model: GEMINI_MODEL_LITE,
      thinkingBudget: 2048,
      maxOutputTokens: 32768,
    };
  }
  if (mode === "edit") {
    return {
      model: plan === "pro" ? GEMINI_MODEL_PRO : GEMINI_MODEL_LITE,
      thinkingBudget: 3072,
      maxOutputTokens: 49152,
    };
  }
  // mode === "new"
  return {
    model: plan === "pro" ? GEMINI_MODEL_PRO : GEMINI_MODEL_STANDARD,
    thinkingBudget: 6144,
    maxOutputTokens: 65536,
  };
}

// ─── Extract short label from a Gemini thought chunk ──────────────────────────

function extractThoughtLabel(text: string): string | null {
  const boldMatch = text.match(/\*\*([^*]{4,60})\*\*/);
  if (boldMatch) return boldMatch[1].trim();

  const sentence = text.split(/[.\n]/)[0].trim();
  if (sentence.length >= 8 && sentence.length <= 80) return sentence;

  return null;
}

// ─── npm validation with cache & timeout resilience ───────────────────────────

const IGNORED_PACKAGES = new Set(["react", "react-dom", "tailwindcss"]);
const npmExistsCache = new Map<string, boolean>();

async function validateDependencies(
  deps: Record<string, string>
): Promise<Record<string, string>> {
  const valid: Record<string, string> = {};

  await Promise.all(
    Object.entries(deps).map(async ([pkg, version]) => {
      if (!pkg || IGNORED_PACKAGES.has(pkg)) return;

      // Always keep pre-installed base dependencies without a network hop
      if (pkg in BASE_DEPENDENCIES) {
        valid[pkg] = BASE_DEPENDENCIES[pkg];
        return;
      }

      if (npmExistsCache.has(pkg)) {
        if (npmExistsCache.get(pkg)) valid[pkg] = version || "latest";
        return;
      }

      try {
        const res = await fetch(
          `https://registry.npmjs.org/${encodeURIComponent(pkg)}/latest`,
          { signal: AbortSignal.timeout(2500) }
        );
        if (res.ok) {
          npmExistsCache.set(pkg, true);
          valid[pkg] = version || "latest";
        } else if (res.status === 404) {
          npmExistsCache.set(pkg, false);
        } else {
          // Non-404 registry hiccup — keep rather than breaking imports
          valid[pkg] = version || "latest";
        }
      } catch {
        // Timeout or transient network failure — keep rather than silently dropping
        valid[pkg] = version || "latest";
      }
    })
  );

  return valid;
}

// ─── History trimming ─────────────────────────────────────────────────────────

function trimHistory(messages: Message[]): Message[] {
  if (messages.length <= 10) return messages;
  return [messages[0], ...messages.slice(-8)];
}

// ─── Tagged response parser ───────────────────────────────────────────────────

function stripOuterCodeFences(code: string): string {
  const trimmed = code.replace(/^\r?\n/, "").replace(/\r?\n$/, "");
  const fenceMatch = trimmed.match(/^```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```$/);
  return fenceMatch ? fenceMatch[1] : trimmed;
}

interface ParsedResponse {
  assistantMessage: string;
  title?: string;
  files: Record<string, { code: string }>;
  deletedPaths: string[];
  dependencies: Record<string, string>;
  hasUnclosedFileTag: boolean;
}

function parseTaggedResponse(raw: string): ParsedResponse {
  const files: Record<string, { code: string }> = {};
  const deletedPaths: string[] = [];

  const openTagCount = (raw.match(/<aether_file\s+path=/gi) ?? []).length;
  const closeTagCount = (raw.match(/<\/aether_file>/gi) ?? []).length;
  const hasUnclosedFileTag = openTagCount > closeTagCount;

  const fileRegex =
    /<aether_file\s+path=["']([^"']+)["']\s*>([\s\S]*?)<\/aether_file>/gi;
  let match: RegExpExecArray | null;
  while ((match = fileRegex.exec(raw)) !== null) {
    const normalized = match[1].trim().startsWith("/")
      ? match[1].trim()
      : `/${match[1].trim()}`;
    if (normalized.includes("..")) continue;
    files[normalized] = { code: stripOuterCodeFences(match[2]) };
  }

  const deleteRegex = /<aether_delete\s+path=["']([^"']+)["']\s*\/?>/gi;
  while ((match = deleteRegex.exec(raw)) !== null) {
    const normalized = match[1].trim().startsWith("/")
      ? match[1].trim()
      : `/${match[1].trim()}`;
    if (
      normalized !== "/App.js" &&
      normalized !== "/assets.js" &&
      !normalized.includes("..")
    ) {
      deletedPaths.push(normalized);
    }
  }

  let assistantMessage = "I've updated your application.";
  let title: string | undefined;
  let dependencies: Record<string, string> = {};

  const metaMatch = raw.match(/<aether_meta>([\s\S]*?)<\/aether_meta>/i);
  if (metaMatch) {
    const metaText = metaMatch[1]
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "");
    try {
      const meta = JSON.parse(metaText) as {
        assistantMessage?: string;
        title?: string;
        dependencies?: Record<string, string>;
      };
      if (meta.assistantMessage) assistantMessage = meta.assistantMessage;
      if (meta.title) title = meta.title;
      if (meta.dependencies && typeof meta.dependencies === "object") {
        dependencies = meta.dependencies;
      }
    } catch {
      // Fall back to defaults if meta JSON has minor formatting issues
    }
  }

  // Fallback: if the model returned pure JSON instead of tags
  if (Object.keys(files).length === 0 && !hasUnclosedFileTag) {
    const trimmed = raw
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "");
    const firstBrace = trimmed.indexOf("{");
    const lastBrace = trimmed.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const parsed = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as {
        assistantMessage?: string;
        title?: string;
        files?: Record<string, { code: string }>;
        dependencies?: Record<string, string>;
      };
      if (parsed.files && typeof parsed.files === "object") {
        return {
          assistantMessage: parsed.assistantMessage ?? assistantMessage,
          title: parsed.title,
          files: parsed.files,
          deletedPaths: [],
          dependencies: parsed.dependencies ?? {},
          hasUnclosedFileTag: false,
        };
      }
    }
  }

  return {
    assistantMessage,
    title,
    files,
    deletedPaths,
    dependencies,
    hasUnclosedFileTag,
  };
}

// ─── Static post-generation validation ────────────────────────────────────────

function resolveRelativeImport(
  fromFile: string,
  specifier: string,
  allPaths: Set<string>
): boolean {
  const fromDir = path.posix.dirname(fromFile);
  const base = path.posix.normalize(path.posix.join(fromDir, specifier));
  const candidates = [
    base,
    `${base}.js`,
    `${base}.jsx`,
    `${base}/index.js`,
    `${base}/index.jsx`,
  ];
  return candidates.some((c) => allPaths.has(c));
}

function validateProjectFiles(
  mergedFiles: Record<string, { code: string }>
): string | null {
  const appFile = mergedFiles["/App.js"];
  if (!appFile || !appFile.code.trim()) {
    return "Missing /App.js entry point.";
  }
  if (!/export\s+default\b/.test(appFile.code)) {
    return "/App.js is missing a default export.";
  }

  const allPaths = new Set(Object.keys(mergedFiles));
  const importRegex =
    /(?:import\s+(?:[\s\S]*?\s+from\s+)?|export\s+[\s\S]*?\s+from\s+)["'](\.[^"']+)["']/g;

  for (const [filePath, { code }] of Object.entries(mergedFiles)) {
    if (!/\.(js|jsx)$/i.test(filePath)) continue;
    let match: RegExpExecArray | null;
    importRegex.lastIndex = 0;
    while ((match = importRegex.exec(code)) !== null) {
      const specifier = match[1];
      if (!resolveRelativeImport(filePath, specifier, allPaths)) {
        return `File ${filePath} imports "${specifier}", which does not exist in the project.`;
      }
    }
  }

  return null;
}

// ─── Project context formatter (tagged, not escaped JSON) ─────────────────────

function formatProjectFilesContext(fileData: FileData): string {
  const entries = Object.entries(fileData.files)
    .map(([filePath, { code }]) => {
      const safeCode =
        filePath === "/assets.js" ? summarizeAssetsFileForContext(code) : code;
      return `<aether_file path="${filePath}">\n${safeCode}\n</aether_file>`;
    })
    .join("\n\n");

  return `\n\nCurrent project files (only output files you create or modify; never overwrite /assets.js):\n\n${entries}`;
}

// ─── Multimodal Gemini contents builder ───────────────────────────────────────

function parseDataUrl(
  url: string
): { mimeType: string; data: string } | null {
  const match = url.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

function buildContents(
  messages: Message[],
  fileData: FileData | null,
  referenceVisuals: VisualReference[] = []
) {
  const trimmed = trimHistory(messages);

  return trimmed.map((msg, idx) => {
    const role = msg.role === "assistant" ? "model" : "user";
    const isLast = idx === trimmed.length - 1;
    const isRecent = idx >= trimmed.length - 2;

    if (msg.role === "user") {
      const parts: object[] = [];
      let text = msg.content;

      if (msg.imageUrl) {
        const inline = parseDataUrl(msg.imageUrl);
        if (inline && isRecent) {
          // Pass actual image bytes to Gemini vision — never paste base64 in text
          parts.push({
            inlineData: {
              mimeType: inline.mimeType,
              data: inline.data,
            },
          });
          text = `[Design reference image attached. Match its visual layout, color palette, typography, and spacing closely. Use Unsplash/Picsum URLs for imagery inside the generated app — NEVER embed base64 strings in code.]\n\n${text}`;
        } else if (!inline) {
          text = `[The user attached a design/image URL: ${msg.imageUrl}]\n\n${text}`;
        }
      }

      if (isLast && referenceVisuals.length > 0) {
        for (const vis of referenceVisuals) {
          parts.push({
            inlineData: {
              mimeType: vis.mimeType,
              data: vis.data,
            },
          });
        }
        const labels = referenceVisuals.map((v) => v.label).join(", ");
        text = `[Attached ${referenceVisuals.length} visual UI reference screenshot(s) from 21st.dev (${labels}). Use their visual polish, whitespace, typography hierarchy, and polish as inspiration while tailoring 100% of copy, branding, and layout to the user's request.]\n\n${text}`;
      }

      if (isLast && fileData && Object.keys(fileData.files).length > 0) {
        text += formatProjectFilesContext(fileData);
      }

      parts.push({ text });
      return { role, parts };
    }

    return { role, parts: [{ text: msg.content }] };
  });
}

// ─── Route ────────────────────────────────────────────────────────────────────

export async function POST(request: NextRequest) {
  const { data: session } = await auth.getSession();
  if (!session?.user) {
    return Response.json({ message: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const {
    workspaceId,
    userId,
    messages,
    fileData: clientFileData,
    mode: requestedMode,
    quality: requestedQuality,
  } = body as {
    workspaceId: string | null;
    userId: string;
    messages: Message[];
    fileData: FileData | null;
    mode?: GenerationMode;
    quality?: BuildQuality;
  };

  if (!messages?.length) {
    return Response.json({ message: "No messages provided" }, { status: 400 });
  }

  const lastUserMessageText =
    [...messages].reverse().find((m) => m.role === "user")?.content ?? "";

  // ── Arcjet: inspect ONLY the user's prompt text (never project source code) ─
  const arcjetReq = new Request(request.url, {
    method: request.method,
    headers: {
      "content-type": "application/json",
      "user-agent": request.headers.get("user-agent") ?? "",
      "x-forwarded-for": request.headers.get("x-forwarded-for") ?? "",
    },
    body: JSON.stringify({ prompt: lastUserMessageText.slice(0, 4000) }),
  });

  const decision = await aj.protect(arcjetReq, {
    requested: 1,
    userId: session.user.id,
    detectPromptInjectionMessage: lastUserMessageText.slice(0, 4000),
  });

  for (const res of decision.results) {
    if (res.conclusion === "DENY" && res.reason.isPromptInjection()) {
      console.warn(
        "[gen-ai-code] Arcjet prompt-injection detection (dry-run):",
        { userId: session.user.id, reason: res.reason }
      );
    }
  }

  if (decision.isDenied()) {
    if (decision.reason.isRateLimit()) {
      return Response.json(
        {
          message: "Too many requests. Please wait a few seconds and try again.",
          code: "RATE_LIMIT",
        },
        { status: 429 }
      );
    }
    return Response.json(
      {
        message: "Request blocked by security policy. Please rephrase your prompt.",
        code: "BLOCKED",
      },
      { status: 400 }
    );
  }

  // ── User + workspace lookup ─────────────────────────────────────────────────
  const user = await db.user.findUnique({
    where: { id: userId, authId: session.user.id },
    select: { id: true, credits: true, plan: true },
  });

  if (!user) {
    return Response.json({ message: "User not found" }, { status: 404 });
  }

  // Prefer server-stored workspace state when available (lighter & trustworthy)
  let existingFileData: FileData | null = clientFileData;
  let existingDbMessages: Message[] | null = null;
  if (workspaceId) {
    const existingWs = await db.workspace.findUnique({
      where: { id: workspaceId, userId: user.id },
      select: { fileData: true, messages: true },
    });
    if (existingWs?.fileData && typeof existingWs.fileData === "object") {
      existingFileData = existingWs.fileData as unknown as FileData;
    }
    if (Array.isArray(existingWs?.messages)) {
      existingDbMessages = existingWs.messages as unknown as Message[];
    }
  }

  const hasExistingFiles = Boolean(
    existingFileData?.files && Object.keys(existingFileData.files).length > 0
  );

  // Server-authoritative mode, quality & credit cost resolution
  let effectiveMode: GenerationMode;
  let effectiveQuality: BuildQuality = "standard";
  let creditCost: number;
  let creditReason: CreditReason;

  if (!hasExistingFiles) {
    effectiveMode = "new";
    effectiveQuality = requestedQuality === "deep" ? "deep" : "standard";
    creditCost =
      effectiveQuality === "deep" ? CREDIT_COSTS.deep : CREDIT_COSTS.new;
    creditReason = "generate";
  } else if (requestedMode === "fix") {
    const freeFixAllowed = await canUseFreeFix(user.id, workspaceId);
    if (freeFixAllowed) {
      effectiveMode = "fix";
      creditCost = CREDIT_COSTS.fix;
      creditReason = "fix";
    } else {
      effectiveMode = "edit";
      creditCost = CREDIT_COSTS.edit;
      creditReason = "edit";
    }
  } else {
    effectiveMode = "edit";
    creditCost = CREDIT_COSTS.edit;
    creditReason = "edit";
  }

  if (creditCost > 0 && user.credits < creditCost) {
    return Response.json(
      {
        message: `Insufficient credits. This action requires ${creditCost} credits (you have ${user.credits}).`,
        requiredCredits: creditCost,
      },
      { status: 402 }
    );
  }

  const modelConfig = selectModelConfig(effectiveMode, user.plan);

  // Build authoritative history: if DB has stored messages, append the new user message to them
  const latestUserMessage = messages[messages.length - 1];
  const conversationForPersistence: Message[] = existingDbMessages
    ? [...existingDbMessages, latestUserMessage]
    : messages;

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const enqueue = (chunk: string) =>
        controller.enqueue(encoder.encode(chunk));

      try {
        let designBrief: DesignBrief | null = null;
        let referenceVisuals: VisualReference[] = [];
        let extraReferenceContext = "";
        let generatedAssetsFileCode: string | null = null;

        if (effectiveMode === "new" && effectiveQuality === "deep") {
          // ── Stage 1: Design Architect ──────────────────────────────────────
          enqueue(
            sseEvent("status", { message: "Planning design architecture…" })
          );
          designBrief = await planDesignBrief(
            ai,
            lastUserMessageText,
            GEMINI_MODEL_LITE
          );

          // ── Stage 2: Live 21st.dev + Bespoke Visual Assets + Curated Refs ──
          enqueue(
            sseEvent("status", {
              message: "Fetching 21st.dev references & generating visual assets…",
            })
          );

          const [twentyFirstBundle, assetsBundle, localRefs] = await Promise.all([
            fetch21stReferences({
              themeQuery: designBrief.themeQuery,
              componentQueries: designBrief.componentQueries,
              siteQueries: designBrief.siteQueries,
            }),
            generateProjectAssets({
              ai,
              specs: designBrief.assetSpecs,
              isDarkTheme: designBrief.isDarkTheme,
            }),
            Promise.resolve(
              selectLocalReferences(lastUserMessageText, designBrief.archetype)
            ),
          ]);

          referenceVisuals = twentyFirstBundle.visualRefs;
          generatedAssetsFileCode = assetsBundle.assetsFileCode;

          const statusBits: string[] = [];
          if (twentyFirstBundle.summary.length > 0) {
            statusBits.push(`${twentyFirstBundle.summary.length} 21st.dev refs`);
          }
          statusBits.push(assetsBundle.sourceSummary);
          enqueue(
            sseEvent("status", { message: `${statusBits.join(" · ")}…` })
          );

          extraReferenceContext = [
            formatDesignBriefForPrompt(designBrief),
            assetsBundle.manifestForPrompt,
            twentyFirstBundle.textContext,
            localRefs,
          ]
            .filter(Boolean)
            .join("\n\n");

          enqueue(
            sseEvent("status", {
              message: "Building components from design brief…",
            })
          );
        } else if (effectiveMode === "new") {
          // Standard build: fast visual assets + curated local patterns
          enqueue(
            sseEvent("status", {
              message: "Preparing visual assets & architecture…",
            })
          );
          const wantsDark = /\b(dark|noir|obsidian|black|night)\b/i.test(
            lastUserMessageText
          );
          const assetsBundle = await generateProjectAssets({
            ai,
            specs: buildDefaultAssetSpecs(lastUserMessageText),
            isDarkTheme: wantsDark,
          });
          generatedAssetsFileCode = assetsBundle.assetsFileCode;
          extraReferenceContext = [
            assetsBundle.manifestForPrompt,
            selectLocalReferences(lastUserMessageText),
          ]
            .filter(Boolean)
            .join("\n\n");
        } else {
          enqueue(
            sseEvent("status", {
              message:
                effectiveMode === "fix"
                  ? "Diagnosing preview error…"
                  : "Planning changes…",
            })
          );
        }

        const systemPrompt = buildSystemPrompt(
          effectiveMode,
          extraReferenceContext
        );

        const baseContents = buildContents(
          conversationForPersistence,
          existingFileData,
          referenceVisuals
        );

        let parsed: ParsedResponse | null = null;
        let mergedFiles: Record<string, { code: string }> | null = null;
        let totalTokens: number | null = null;
        let lastValidationError: string | null = null;

        const maxAttempts = 2;

        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          let accumulated = "";
          let finishReason: string | undefined;
          let lastEmitTime = 0;
          let emittedWriting = false;

          const attemptContents =
            attempt === 1
              ? baseContents
              : [
                  ...baseContents,
                  {
                    role: "user",
                    parts: [
                      {
                        text: `Your previous output could not be used (${lastValidationError ?? "truncated or invalid format"}). Please regenerate cleanly: close every <aether_file> tag, keep each component concise, and ensure /App.js and all relative imports exist.`,
                      },
                    ],
                  },
                ];

          try {
            const geminiStream = await ai.models.generateContentStream({
              model: modelConfig.model,
              contents: attemptContents,
              config: {
                systemInstruction: systemPrompt,
                temperature: 0.4,
                maxOutputTokens: modelConfig.maxOutputTokens,
                thinkingConfig: {
                  includeThoughts: true,
                  thinkingBudget: modelConfig.thinkingBudget,
                },
              },
            });

            for await (const chunk of geminiStream) {
              const candidate = chunk.candidates?.[0];
              if (candidate?.finishReason) {
                finishReason = candidate.finishReason;
              }
              if (chunk.usageMetadata?.totalTokenCount) {
                totalTokens = chunk.usageMetadata.totalTokenCount;
              }

              const parts = candidate?.content?.parts ?? [];
              for (const part of parts) {
                if (!part.text) continue;

                if (part.thought) {
                  const now = Date.now();
                  if (now - lastEmitTime > 600) {
                    const label = extractThoughtLabel(part.text);
                    if (label) {
                      enqueue(sseEvent("status", { message: label }));
                      lastEmitTime = now;
                    }
                  }
                } else {
                  if (!emittedWriting) {
                    emittedWriting = true;
                    enqueue(sseEvent("status", { message: "Writing code…" }));
                  }
                  accumulated += part.text;
                }
              }
            }
          } catch (streamErr) {
            console.error(
              `[gen-ai-code] stream error (attempt ${attempt}):`,
              streamErr
            );
            lastValidationError = "stream interrupted";
            if (attempt < maxAttempts) {
              enqueue(sseEvent("status", { message: "Retrying generation…" }));
              continue;
            }
            throw streamErr;
          }

          // Parse & validate this attempt
          let candidateParsed: ParsedResponse;
          try {
            candidateParsed = parseTaggedResponse(accumulated);
          } catch (parseErr) {
            console.error(
              `[gen-ai-code] parse failed (attempt ${attempt}):`,
              parseErr,
              "finishReason:",
              finishReason,
              "length:",
              accumulated.length
            );
            lastValidationError = "invalid tagged response format";
            if (attempt < maxAttempts) {
              enqueue(
                sseEvent("status", {
                  message: "Output format issue — retrying…",
                })
              );
              continue;
            }
            break;
          }

          if (finishReason === "MAX_TOKENS" || candidateParsed.hasUnclosedFileTag) {
            console.warn(
              `[gen-ai-code] truncated output (attempt ${attempt}):`,
              { finishReason, hasUnclosed: candidateParsed.hasUnclosedFileTag, length: accumulated.length }
            );
            lastValidationError = "response was truncated before closing all files";
            if (attempt < maxAttempts) {
              enqueue(
                sseEvent("status", {
                  message: "Output truncated — regenerating concisely…",
                })
              );
              continue;
            }
          }

          if (Object.keys(candidateParsed.files).length === 0) {
            lastValidationError = "no files were returned";
            if (attempt < maxAttempts) {
              enqueue(sseEvent("status", { message: "Retrying generation…" }));
              continue;
            }
            break;
          }

          // Merge diff-only output with existing files when editing/fixing
          const nextFiles: Record<string, { code: string }> =
            effectiveMode === "new"
              ? { ...candidateParsed.files }
              : {
                  ...(existingFileData?.files ?? {}),
                  ...candidateParsed.files,
                };

          for (const delPath of candidateParsed.deletedPaths) {
            delete nextFiles[delPath];
          }

          // Always inject/preserve the server-managed /assets.js module
          if (generatedAssetsFileCode) {
            nextFiles["/assets.js"] = { code: generatedAssetsFileCode };
          } else if (existingFileData?.files?.["/assets.js"]) {
            nextFiles["/assets.js"] = existingFileData.files["/assets.js"];
          }

          const validationErr = validateProjectFiles(nextFiles);
          if (validationErr) {
            console.warn(
              `[gen-ai-code] validation failed (attempt ${attempt}):`,
              validationErr
            );
            lastValidationError = validationErr;
            if (attempt < maxAttempts) {
              enqueue(
                sseEvent("status", {
                  message: "Fixing missing imports — retrying…",
                })
              );
              continue;
            }
            // On final attempt, only abort if /App.js itself is missing
            if (!nextFiles["/App.js"]) {
              break;
            }
          }

          parsed = candidateParsed;
          mergedFiles = nextFiles;
          break;
        }

        if (!parsed || !mergedFiles || Object.keys(mergedFiles).length === 0) {
          enqueue(
            sseEvent("error", {
              message:
                lastValidationError
                  ? `Generation failed: ${lastValidationError}. No credits were charged — please try again.`
                  : "AI could not produce a valid app. No credits were charged — please try again.",
            })
          );
          controller.close();
          return;
        }

        // ── Stage 4 (Deep Mode): Design QA & Responsive Polish Pass ──────────
        if (effectiveMode === "new" && effectiveQuality === "deep" && designBrief) {
          enqueue(
            sseEvent("status", {
              message: "Reviewing & polishing UI and responsiveness…",
            })
          );

          try {
            const draftFilesContext = formatProjectFilesContext({
              files: mergedFiles,
              dependencies: parsed.dependencies ?? {},
              title: parsed.title,
            });

            const polishStream = await ai.models.generateContentStream({
              model: modelConfig.model,
              contents: [
                {
                  role: "user",
                  parts: [
                    {
                      text: `${buildPolishInstruction(designBrief, lastUserMessageText)}\n${draftFilesContext}`,
                    },
                  ],
                },
              ],
              config: {
                systemInstruction: buildSystemPrompt("edit"),
                temperature: 0.35,
                maxOutputTokens: 49152,
                thinkingConfig: {
                  includeThoughts: true,
                  thinkingBudget: 3072,
                },
              },
            });

            let polishRaw = "";
            let polishFinishReason: string | undefined;
            let polishTokens = 0;
            let lastPolishEmit = 0;

            for await (const chunk of polishStream) {
              const candidate = chunk.candidates?.[0];
              if (candidate?.finishReason) {
                polishFinishReason = candidate.finishReason;
              }
              if (chunk.usageMetadata?.totalTokenCount) {
                polishTokens = chunk.usageMetadata.totalTokenCount;
              }
              const parts = candidate?.content?.parts ?? [];
              for (const part of parts) {
                if (!part.text) continue;
                if (part.thought) {
                  const now = Date.now();
                  if (now - lastPolishEmit > 700) {
                    const label = extractThoughtLabel(part.text);
                    if (label) {
                      enqueue(sseEvent("status", { message: label }));
                      lastPolishEmit = now;
                    }
                  }
                } else {
                  polishRaw += part.text;
                }
              }
            }

            if (polishTokens > 0) {
              totalTokens = (totalTokens ?? 0) + polishTokens;
            }

            if (polishFinishReason !== "MAX_TOKENS" && polishRaw.trim()) {
              const polishParsed = parseTaggedResponse(polishRaw);
              if (
                !polishParsed.hasUnclosedFileTag &&
                Object.keys(polishParsed.files).length > 0
              ) {
                const candidatePolished = {
                  ...mergedFiles,
                  ...polishParsed.files,
                };
                for (const delPath of polishParsed.deletedPaths) {
                  delete candidatePolished[delPath];
                }
                if (mergedFiles["/assets.js"]) {
                  candidatePolished["/assets.js"] = mergedFiles["/assets.js"];
                }
                const polishErr = validateProjectFiles(candidatePolished);
                if (!polishErr) {
                  mergedFiles = candidatePolished;
                  parsed = {
                    ...parsed,
                    assistantMessage:
                      polishParsed.assistantMessage || parsed.assistantMessage,
                    dependencies: {
                      ...(parsed.dependencies ?? {}),
                      ...(polishParsed.dependencies ?? {}),
                    },
                  };
                } else {
                  console.warn(
                    "[gen-ai-code] polish pass failed validation, keeping Stage 3 build:",
                    polishErr
                  );
                }
              }
            }
          } catch (polishErr) {
            // Polish pass is additive — never fail a working Stage 3 build
            console.warn("[gen-ai-code] polish pass skipped:", polishErr);
          }
        }

        // ── Validate npm packages ────────────────────────────────────────────
        enqueue(sseEvent("status", { message: "Validating packages…" }));
        const rawDeps = {
          ...(effectiveMode === "new" ? {} : existingFileData?.dependencies ?? {}),
          ...(parsed.dependencies ?? {}),
        };
        const validatedDeps = await validateDependencies(rawDeps);

        const resolvedTitle =
          parsed.title ||
          existingFileData?.title ||
          latestUserMessage.content.slice(0, 80);

        const newFileData: FileData = {
          files: mergedFiles,
          dependencies: validatedDeps,
          title: resolvedTitle,
        };

        // ── Atomically save workspace + charge credits + log ledger ──────────
        enqueue(sseEvent("status", { message: "Saving…" }));

        const updatedMessages: Message[] = [
          ...conversationForPersistence,
          {
            role: "assistant",
            content: parsed.assistantMessage,
            fileData: newFileData,
          },
        ];

        const saved = await saveWorkspaceAndChargeCredits({
          userId: user.id,
          workspaceId,
          title: resolvedTitle,
          updatedMessages,
          newFileData,
          cost: creditCost,
          reason: creditReason,
          tokens: totalTokens,
        });

        // ── Emit final result ────────────────────────────────────────────────
        enqueue(
          sseEvent("done", {
            workspaceId: saved.workspaceId,
            assistantMessage: parsed.assistantMessage,
            fileData: newFileData,
            creditsRemaining: saved.creditsRemaining,
            creditCost,
            mode: effectiveMode,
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
          console.error("[gen-ai-code] stream error:", err);
          enqueue(
            sseEvent("error", {
              message:
                "Something went wrong. No credits were charged — please try again.",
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
export const maxDuration = 300; // for vercel - 300s on Fluid
