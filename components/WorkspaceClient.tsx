// WorkspaceClient.tsx
"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { MessageSquare, Code2 } from "lucide-react";
import { ChatPanel } from "./ChatPanel";
import { CodePanel } from "./CodePanel";
import { cn } from "@/lib/utils";
import {
  CREDIT_COSTS,
  type BuildQuality,
  type GenerationMode,
} from "@/lib/constants";
import { toast } from "sonner";
import type {
  Message,
  FileData,
  StatusStep,
  WorkspaceData,
} from "@/types/workspace";

export type {
  MessageRole,
  Message,
  FileData,
  StatusStep,
} from "@/types/workspace";

interface WorkspaceClientProps {
  initialPrompt: string | null;
  workspace: WorkspaceData | null;
  userCredits: number;
  userId: string;
  userPlan: string;
}

function parseMessages(raw: unknown): Message[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (m): m is Message =>
      typeof m === "object" && m !== null && "role" in m && "content" in m
  );
}

function parseFileData(raw: unknown): FileData | null {
  if (!raw || typeof raw !== "object") return null;
  const f = raw as Record<string, unknown>;
  if (!f.files || !f.dependencies) return null;
  return raw as FileData;
}

export function WorkspaceClient({
  initialPrompt,
  workspace,
  userCredits,
  userId,
  userPlan,
}: WorkspaceClientProps) {
  const router = useRouter();
  const [workspaceId, setWorkspaceId] = useState<string | null>(
    workspace?.id ?? null
  );
  const [messages, setMessages] = useState<Message[]>(
    parseMessages(workspace?.messages)
  );
  const [fileData, setFileData] = useState<FileData | null>(
    parseFileData(workspace?.fileData)
  );
  const [credits, setCredits] = useState(userCredits);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isDeepBuild, setIsDeepBuild] = useState(false);
  const [statusLog, setStatusLog] = useState<StatusStep[]>([]);
  const [isImproving, setIsImproving] = useState(false);
  const [mobileTab, setMobileTab] = useState<"chat" | "code">("chat");

  // AbortController refs — used to cancel in-flight streams
  const generateAbortRef = useRef<AbortController | null>(null);
  const improveAbortRef = useRef<AbortController | null>(null);

  // Refs to avoid stale closures in callbacks
  const messagesRef = useRef<Message[]>(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const workspaceIdRef = useRef<string | null>(workspaceId);
  useEffect(() => {
    workspaceIdRef.current = workspaceId;
  }, [workspaceId]);

  // fileData ref — so handleImprove never closes over stale fileData
  // even as file_patch events stream in
  const fileDataRef = useRef<FileData | null>(fileData);
  useEffect(() => {
    fileDataRef.current = fileData;
  }, [fileData]);

  const pushStep = (label: string) => {
    setStatusLog((prev) => [
      ...prev.map((s, i) =>
        i === prev.length - 1 ? { ...s, status: "done" as const } : s
      ),
      { label, status: "running" as const },
    ]);
  };

  const completeSteps = () => {
    setStatusLog((prev) =>
      prev.map((s, i) =>
        i === prev.length - 1 ? { ...s, status: "done" as const } : s
      )
    );
  };

  const handleGenerate = useCallback(
    async (
      prompt: string,
      imageUrl?: string,
      explicitMode?: GenerationMode,
      requestedQuality?: BuildQuality
    ) => {
      if (isGenerating) return;

      const hasExistingFiles = Boolean(
        fileDataRef.current?.files &&
          Object.keys(fileDataRef.current.files).length > 0
      );
      const effectiveMode: GenerationMode =
        explicitMode ?? (hasExistingFiles ? "edit" : "new");
      const effectiveQuality: BuildQuality =
        effectiveMode === "new"
          ? requestedQuality ??
            (credits >= CREDIT_COSTS.deep ? "deep" : "standard")
          : "standard";
      const requiredCredits =
        effectiveMode === "new" && effectiveQuality === "deep"
          ? CREDIT_COSTS.deep
          : CREDIT_COSTS[effectiveMode];

      if (requiredCredits > 0 && credits < requiredCredits) {
        toast.error(
          `Not enough credits. This action requires ${requiredCredits} credits.`
        );
        return;
      }

      const userMessage: Message = {
        role: "user",
        content: prompt,
        ...(imageUrl ? { imageUrl } : {}),
      };

      const currentMessages = messagesRef.current;
      const currentWorkspaceId = workspaceIdRef.current;

      setMessages((prev) => [...prev, userMessage]);
      setIsGenerating(true);
      setIsDeepBuild(effectiveMode === "new" && effectiveQuality === "deep");
      setStatusLog([
        {
          label:
            effectiveMode === "fix"
              ? "Diagnosing error…"
              : effectiveQuality === "deep"
              ? "Planning design architecture…"
              : "Thinking…",
          status: "running",
        },
      ]);

      // Create a fresh AbortController for this request
      const abortController = new AbortController();
      generateAbortRef.current = abortController;

      try {
        // Send lightweight history (strip old fileData snapshots to keep payload small)
        const lightweightHistory = [...currentMessages, userMessage].map(
          ({ role, content, imageUrl: img }) => ({
            role,
            content,
            ...(img ? { imageUrl: img } : {}),
          })
        );

        const res = await fetch("/api/gen-ai-code", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: abortController.signal,
          body: JSON.stringify({
            workspaceId: currentWorkspaceId,
            userId,
            messages: lightweightHistory,
            fileData: fileDataRef.current,
            mode: effectiveMode,
            quality: effectiveQuality,
          }),
        });

        if (res.status === 402) {
          const errData = await res.json().catch(() => null);
          toast.error(errData?.message ?? "Insufficient credits.");
          setMessages((prev) => prev.slice(0, -1));
          return;
        }
        if (res.status === 429) {
          const errData = await res.json().catch(() => null);
          toast.error(
            errData?.message ?? "Too many requests. Please slow down."
          );
          setMessages((prev) => prev.slice(0, -1));
          return;
        }
        if (res.status === 400) {
          const errData = await res.json().catch(() => null);
          toast.error(
            errData?.message ?? "Invalid request. Please rephrase your prompt."
          );
          setMessages((prev) => prev.slice(0, -1));
          return;
        }
        if (!res.ok || !res.body) throw new Error("Generation failed");

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;
            let event: {
              type?: string;
              message?: string;
              workspaceId?: string;
              fileData?: FileData;
              creditsRemaining?: number;
              creditCost?: number;
              mode?: GenerationMode;
              assistantMessage?: string;
            };
            try {
              event = JSON.parse(line.slice(6));
            } catch {
              // skip malformed SSE lines
              continue;
            }

            if (event.type === "status" && event.message) {
              pushStep(event.message);
            } else if (event.type === "done") {
              completeSteps();
              if (event.workspaceId) setWorkspaceId(event.workspaceId);
              if (event.fileData) setFileData(event.fileData);
              if (typeof event.creditsRemaining === "number") {
                setCredits(event.creditsRemaining);
              }
              if (event.mode === "fix" && event.creditCost === 0) {
                toast.success("Preview error fixed (0 credits used).");
              }
              setMessages((prev) => [
                ...prev,
                {
                  role: "assistant",
                  content: event.assistantMessage ?? "",
                  fileData: event.fileData,
                },
              ]);
              if (event.workspaceId) {
                window.history.replaceState(
                  null,
                  "",
                  `/workspace?id=${event.workspaceId}`
                );
              }
              router.refresh();
            } else if (event.type === "error") {
              throw new Error(event.message ?? "Generation failed.");
            }
          }
        }
      } catch (err) {
        // User-initiated stop — silently roll back the user message
        if (err instanceof Error && err.name === "AbortError") {
          setMessages((prev) => prev.slice(0, -1));
          return;
        }
        toast.error(
          err instanceof Error ? err.message : "Something went wrong."
        );
        setMessages((prev) => prev.slice(0, -1));
      } finally {
        generateAbortRef.current = null;
        setIsGenerating(false);
        setIsDeepBuild(false);
        setStatusLog([]);
      }
    },
    [credits, isGenerating, userId, router]
    // fileData intentionally omitted — read via fileDataRef
  );

  const handleImprove = useCallback(
    async (userRequest: string) => {
      if (isGenerating || isImproving) return;
      if (credits < CREDIT_COSTS.improve) {
        toast.error(
          `Not enough credits. Pro Agent requires ${CREDIT_COSTS.improve} credits.`
        );
        return;
      }
      if (!workspaceIdRef.current) return;

      // Read fileData from ref — never stale, never causes recreating this fn
      const currentFileData = fileDataRef.current;
      if (!currentFileData) return;

      setIsImproving(true);

      setMessages((prev) => [
        ...prev,
        { role: "user", content: userRequest },
        { role: "assistant", content: "" }, // placeholder, updated live
      ]);

      // Create a fresh AbortController for this request
      const abortController = new AbortController();
      improveAbortRef.current = abortController;

      try {
        const res = await fetch("/api/improve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: abortController.signal,
          body: JSON.stringify({
            userId,
            workspaceId: workspaceIdRef.current,
            userRequest,
            fileData: currentFileData,
          }),
        });

        if (res.status === 403) {
          toast.error(
            "Upgrade to Pro to use Improve with Aether Pro Agent."
          );
          setMessages((prev) => prev.slice(0, -2));
          return;
        }
        if (res.status === 402) {
          const errData = await res.json().catch(() => null);
          toast.error(errData?.message ?? "Not enough credits.");
          setMessages((prev) => prev.slice(0, -2));
          return;
        }
        if (res.status === 429) {
          toast.error("Too many requests. Please slow down.");
          setMessages((prev) => prev.slice(0, -2));
          return;
        }
        if (!res.ok || !res.body) throw new Error("Improve failed");

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let accumulatedThinking = "";

        // Accumulate patches locally — only apply to state at done.
        // Applying on every file_patch event would update fileData state,
        // which feeds into SandpackProvider and can cause remounts mid-stream.
        const localPatches: Record<string, { code: string }> = {};

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;
            let event: {
              type?: string;
              text?: string;
              path?: string;
              code?: string;
              fileData?: FileData;
              creditsRemaining?: number;
              summary?: string;
              message?: string;
            };
            try {
              event = JSON.parse(line.slice(6));
            } catch {
              // skip malformed SSE lines
              continue;
            }

            if (event.type === "thinking" && event.text) {
              // Stream agent reasoning into the placeholder assistant message
              accumulatedThinking += event.text;
              setMessages((prev) => {
                const updated = [...prev];
                updated[updated.length - 1] = {
                  role: "assistant",
                  content: accumulatedThinking,
                };
                return updated;
              });
            } else if (event.type === "file_patch" && event.path && event.code !== undefined) {
              // Accumulate locally — don't touch state yet
              localPatches[event.path] = { code: event.code };
            } else if (event.type === "done") {
              // Apply all patches at once now that the stream is complete
              if (event.fileData) setFileData(event.fileData);
              if (typeof event.creditsRemaining === "number") {
                setCredits(event.creditsRemaining);
              }
              // Replace thinking text with clean summary
              setMessages((prev) => {
                const updated = [...prev];
                updated[updated.length - 1] = {
                  role: "assistant",
                  content: event.summary ?? "",
                  fileData: event.fileData,
                };
                return updated;
              });
              router.refresh();
            } else if (event.type === "error") {
              throw new Error(event.message ?? "Improve failed.");
            }
          }
        }
      } catch (err) {
        // User-initiated stop — silently roll back the user + placeholder messages
        if (err instanceof Error && err.name === "AbortError") {
          setMessages((prev) => prev.slice(0, -2));
          return;
        }
        toast.error(err instanceof Error ? err.message : "Improve failed.");
        setMessages((prev) => prev.slice(0, -2));
      } finally {
        improveAbortRef.current = null;
        setIsImproving(false);
      }
    },
    // fileData intentionally omitted — read via fileDataRef above
    [credits, isGenerating, isImproving, userId, router]
  );

  // Cancel whichever stream is currently in-flight
  const handleStop = useCallback(() => {
    generateAbortRef.current?.abort();
    improveAbortRef.current?.abort();
  }, []);

  const handleFilePatch = useCallback((patches: FileData) => {
    setFileData(patches);
  }, []);

  const handleRestoreVersion = useCallback((snapshot: FileData) => {
    setFileData(snapshot);
    toast.success("Restored version to preview.");
  }, []);

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col overflow-hidden bg-[#0a0a0a]">
      {/* Mobile tab bar — visible only on small screens */}
      <div className="flex shrink-0 gap-2 border-b border-white/8 bg-[#0d0d0d] px-3 py-2 md:hidden">
        <button
          type="button"
          onClick={() => setMobileTab("chat")}
          className={cn(
            "flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-colors",
            mobileTab === "chat"
              ? "bg-white/10 text-white"
              : "text-white/45 hover:text-white/75"
          )}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          Chat
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("code")}
          className={cn(
            "flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-colors",
            mobileTab === "code"
              ? "bg-white/10 text-white"
              : "text-white/45 hover:text-white/75"
          )}
        >
          <Code2 className="h-3.5 w-3.5" />
          Preview & Code
        </button>
      </div>

      {/* Single-mounted workspace panels — prevents duplicate effects and API calls */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          className={cn(
            "min-h-0",
            mobileTab === "chat" ? "flex flex-1 md:flex-initial" : "hidden md:flex"
          )}
        >
          <ChatPanel
            isImproving={isImproving}
            messages={messages}
            isGenerating={isGenerating}
            statusLog={statusLog}
            credits={credits}
            hasExistingApp={Boolean(
              fileData?.files && Object.keys(fileData.files).length > 0
            )}
            initialPrompt={initialPrompt}
            onGenerate={handleGenerate}
            onStop={handleStop}
            onRestoreVersion={handleRestoreVersion}
            userId={userId}
            workspaceId={workspaceId}
            appTitle={fileData?.title ?? workspace?.title ?? null}
          />
        </div>

        <div className="hidden w-px shrink-0 bg-white/6 md:block" />

        <div
          className={cn(
            "min-h-0 min-w-0 flex-1",
            mobileTab === "code" ? "flex" : "hidden md:flex"
          )}
        >
          <CodePanel
            fileData={fileData}
            isGenerating={isGenerating}
            isDeepBuild={isDeepBuild}
            statusLog={statusLog}
            onImprove={handleImprove}
            onFixError={(error) =>
              handleGenerate(
                `There is an error in the preview:\n\n\`\`\`\n${error}\n\`\`\`\n\nPlease fix it.`,
                undefined,
                "fix"
              )
            }
            onFilePatch={handleFilePatch}
            appTitle={fileData?.title ?? workspace?.title ?? null}
            isImproving={isImproving}
            isProUser={userPlan === "pro"}
          />
        </div>
      </div>
    </div>
  );
}
