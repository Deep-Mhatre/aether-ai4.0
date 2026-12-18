"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useSession } from "@/lib/auth/client";
import {
  ArrowUp,
  Paperclip,
  Loader2,
  X,
  Sparkles,
  Wand2,
  Square,
  RotateCcw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import ReactMarkdown from "react-markdown";
import { Button } from "@/components/ui/button";
import { PricingModal } from "@/components/PricingModal";
import {
  CREDIT_COSTS,
  STYLE_PRESETS,
  type BuildQuality,
  type GenerationMode,
} from "@/lib/constants";
import type { FileData, Message, StatusStep } from "@/types/workspace";
import { BlueTitle } from "./reusables";
import Image from "next/image";

async function fileToCompressedDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const maxDim = 896;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.78);
}

interface ChatPanelProps {
  messages: Message[];
  isGenerating: boolean;
  isImproving: boolean;
  statusLog: StatusStep[];
  credits: number;
  hasExistingApp: boolean;
  initialPrompt: string | null;
  onGenerate: (
    prompt: string,
    imageUrl?: string,
    mode?: GenerationMode,
    quality?: BuildQuality
  ) => Promise<void>;
  onStop: () => void;
  onRestoreVersion?: (fileData: FileData) => void;
  userId: string;
  workspaceId: string | null;
  appTitle: string | null;
}

export function ChatPanel({
  messages,
  isGenerating,
  isImproving,
  statusLog,
  credits,
  hasExistingApp,
  initialPrompt,
  onGenerate,
  onStop,
  onRestoreVersion,
  appTitle,
}: ChatPanelProps) {
  const { data: session } = useSession();
  const user = session?.user;
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [input, setInput] = useState("");
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null);
  const [buildQuality, setBuildQuality] = useState<BuildQuality>(() =>
    credits >= CREDIT_COSTS.deep ? "deep" : "standard"
  );
  const [pendingImageUrl, setPendingImageUrl] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const hasAutoSubmittedRef = useRef(false);
  const nextActionCost = hasExistingApp
    ? CREDIT_COSTS.edit
    : buildQuality === "deep"
    ? CREDIT_COSTS.deep
    : CREDIT_COSTS.new;
  const noCredits = credits < nextActionCost;
  const isLowCredits = !noCredits && credits <= 20;

  // The last message is the live-streaming assistant placeholder during improve
  const lastMsg = messages[messages.length - 1];
  const isStreamingAssistant = isImproving && lastMsg?.role === "assistant";

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }, [input]);

  // Auto-scroll on new messages or streaming updates
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, isGenerating, isImproving]);

  useEffect(() => {
    if (!initialPrompt || hasAutoSubmittedRef.current || messages.length > 0)
      return;
    hasAutoSubmittedRef.current = true;
    onGenerate(initialPrompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async () => {
    const trimmed = input.trim();
    if (!trimmed || isGenerating || isImproving || noCredits) return;
    const presetObj = STYLE_PRESETS.find((p) => p.key === selectedPreset);
    const finalPrompt = presetObj
      ? `${trimmed}\n\n[Design style: ${presetObj.label} — ${presetObj.hint}]`
      : trimmed;
    setInput("");
    setSelectedPreset(null);
    setPendingImageUrl(null);
    await onGenerate(
      finalPrompt,
      pendingImageUrl ?? undefined,
      undefined,
      hasExistingApp ? "standard" : buildQuality
    );
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith("image/")) return;
    setIsUploading(true);
    try {
      const dataUrl = await fileToCompressedDataUrl(file);
      setPendingImageUrl(dataUrl);
    } catch {
      // silent
    } finally {
      setIsUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const canSubmit =
    input.trim().length > 0 && !isGenerating && !isImproving && !noCredits;

  return (
    <div className="flex w-full md:w-[320px] shrink-0 flex-col bg-[#0d0d0d] flex-1 md:flex-initial">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/6 px-3 py-3">
        <BlueTitle>{appTitle || "New Workspace"}</BlueTitle>
        {noCredits ? (
          <PricingModal reason="credits">
            <span className="rounded-full bg-red-500/15 px-2.5 py-0.5 text-[11px] font-medium text-red-400/80 transition-colors hover:bg-red-500/25">
              Low credits ({credits}) · Upgrade
            </span>
          </PricingModal>
        ) : isLowCredits ? (
          <PricingModal reason="upgrade">
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300/80 transition-colors hover:bg-amber-500/25">
              {credits} cr left
            </span>
          </PricingModal>
        ) : null}
      </div>

      {/* Messages */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto px-3 py-4 [&::-webkit-scrollbar]:hidden"
      >
        {messages.length === 0 && !isGenerating && (
          <div className="flex h-full items-center justify-center">
            <p className="text-center text-xs text-white/20">
              Describe what you want to build…
            </p>
          </div>
        )}

        <div className="space-y-4">
          {messages.map((msg, i) => {
            const isLast = i === messages.length - 1;
            // This is the live-streaming assistant bubble during improve
            const isLiveStream = isLast && isStreamingAssistant;

            return (
              <div key={i}>
                {msg.role === "user" ? (
                  <div className="flex items-start justify-end gap-2">
                    <div className="max-w-[85%] space-y-1.5">
                      {msg.imageUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={msg.imageUrl}
                          alt="uploaded"
                          className="max-h-40 w-full rounded-lg object-cover"
                        />
                      )}
                      <div className="rounded-2xl rounded-br-sm bg-white/10 px-3.5 py-2.5">
                        <p className="text-[13px] leading-relaxed text-white/80 wrap-break-word">
                          {msg.content}
                        </p>
                      </div>
                    </div>
                    {user?.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={user.image}
                        alt={user.name ?? "You"}
                        className="mt-0.5 h-6 w-6 shrink-0 rounded-full"
                      />
                    ) : (
                      <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-[10px] font-semibold text-white/50">
                        {user?.name?.[0] ?? "U"}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex items-start gap-2">
                    <Image
                      src="/ai-bot.svg"
                      alt="Aether AI Bot"
                      width={26}
                      height={26}
                      className="mt-0.5 h-6.5 w-6.5 shrink-0 rounded-lg"
                    />
                    <div className="min-w-0 rounded-2xl rounded-tl-sm bg-white/5 px-3.5 py-2.5">
                      {isLiveStream && !msg.content ? (
                        // Empty placeholder — show Cline thinking indicator
                        <div className="flex items-center gap-2">
                          <Wand2 className="h-3 w-3 shrink-0 text-blue-400/60 animate-pulse" />
                          <span className="text-[12px] text-white/30 animate-pulse">
                            Cline is thinking…
                          </span>
                        </div>
                      ) : isLiveStream && msg.content ? (
                        // Streaming thinking text — show raw (not markdown)
                        // with a blinking cursor at the end
                        <div>
                          <div className="mb-1.5 flex items-center gap-1.5">
                            <Wand2 className="h-3 w-3 shrink-0 text-blue-400/60" />
                            <span className="text-[10px] font-medium uppercase tracking-wider text-blue-400/50">
                              Agent reasoning
                            </span>
                          </div>
                          <p className="text-[12px] leading-relaxed text-white/35 wrap-break-word">
                            {msg.content}
                            <span className="ml-0.5 inline-block h-3 w-0.5 animate-[blink_1s_ease-in-out_infinite] bg-blue-400/60 align-middle" />
                          </p>
                        </div>
                      ) : (
                        // Normal completed assistant message
                        <div>
                          <div className="prose prose-sm prose-invert max-w-none wrap-break-word text-[13px] leading-relaxed text-white/70 [&_code]:rounded [&_code]:bg-white/10 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-blue-300/80 [&_code]:text-xs [&_code]:break-all [&_li]:my-0.5 [&_p]:my-1 [&_pre]:overflow-x-auto! [&_pre]:whitespace-pre-wrap! [&_ul]:my-1">
                            <ReactMarkdown>{msg.content}</ReactMarkdown>
                          </div>
                          {msg.fileData && onRestoreVersion && (
                            <button
                              type="button"
                              onClick={() => onRestoreVersion(msg.fileData!)}
                              className="mt-2 inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/4 px-2 py-1 text-[11px] text-white/45 transition-colors hover:bg-white/10 hover:text-white/80"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Restore version
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {/* Live status steps — only shown during normal generation */}
          {isGenerating && (
            <div className="flex items-start gap-2">
              <Image
                src="/ai-bot.svg"
                alt="Aether AI Bot"
                width={26}
                height={26}
                className="mt-0.5 h-6.5 w-6.5 shrink-0 rounded-lg"
              />
              <div className="rounded-2xl rounded-tl-sm bg-white/5 px-3.5 py-3">
                <div className="space-y-2">
                  {statusLog.map((step, i) => (
                    <div key={i} className="flex items-center gap-2.5">
                      <div className="flex h-4 w-4 shrink-0 items-center justify-center">
                        {step.status === "running" ? (
                          <Loader2 className="h-3 w-3 animate-spin text-blue-400/80" />
                        ) : (
                          <svg
                            className="h-3 w-3 text-white/25"
                            viewBox="0 0 12 12"
                            fill="none"
                          >
                            <path
                              d="M2 6l3 3 5-5"
                              stroke="currentColor"
                              strokeWidth="1.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        )}
                      </div>
                      <span
                        className={cn(
                          "text-[12px] transition-colors duration-300",
                          step.status === "running"
                            ? "text-white/75"
                            : "text-white/25"
                        )}
                      >
                        {step.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* No-credits upgrade banner */}
      {noCredits && (
        <div className="mx-3 mb-2 rounded-xl border border-red-500/15 bg-red-950/40 px-4 py-3">
          <p className="mb-2 text-[12px] font-medium text-red-400/80">
            Need {nextActionCost} credits ({credits} remaining)
          </p>
          <PricingModal reason="credits">
            <span className="inline-flex h-8 items-center gap-1.5 rounded-full text-xs active:scale-95 cursor-pointer bg-white text-black px-3">
              <Sparkles className="h-3 w-3" />
              Upgrade plan
            </span>
          </PricingModal>
        </div>
      )}

      {/* Input */}
      <div className="border-t border-white/6 p-3">
        {/* Build quality toggle + style preset chips — shown before the first build */}
        {!hasExistingApp && !isGenerating && (
          <div className="mb-2 space-y-2">
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-white/8 bg-white/3 p-0.5">
              <button
                type="button"
                onClick={() => setBuildQuality("deep")}
                className={cn(
                  "flex items-center justify-center gap-1 rounded-md py-1 text-[11px] font-medium transition-colors",
                  buildQuality === "deep"
                    ? "bg-blue-500/20 text-blue-300 shadow-sm"
                    : "text-white/45 hover:text-white/75"
                )}
              >
                <Sparkles className="h-3 w-3" />
                Deep · 21st.dev ({CREDIT_COSTS.deep}cr)
              </button>
              <button
                type="button"
                onClick={() => setBuildQuality("standard")}
                className={cn(
                  "flex items-center justify-center gap-1 rounded-md py-1 text-[11px] font-medium transition-colors",
                  buildQuality === "standard"
                    ? "bg-white/12 text-white"
                    : "text-white/45 hover:text-white/75"
                )}
              >
                Fast ({CREDIT_COSTS.new}cr)
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {STYLE_PRESETS.map((preset) => {
                const active = selectedPreset === preset.key;
                return (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() =>
                      setSelectedPreset(active ? null : preset.key)
                    }
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-[11px] transition-colors",
                      active
                        ? "border-blue-400/60 bg-blue-500/15 text-blue-300"
                        : "border-white/8 bg-white/3 text-white/45 hover:border-white/15 hover:text-white/75"
                    )}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {pendingImageUrl && (
          <div className="relative mb-2 w-fit">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={pendingImageUrl}
              alt="pending upload"
              className="h-16 w-16 rounded-lg object-cover"
            />
            <button
              onClick={() => setPendingImageUrl(null)}
              className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/80 text-white/60 hover:text-white"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </div>
        )}

        <div
          className={cn(
            "rounded-xl border bg-white/4 transition-colors",
            isGenerating || isImproving
              ? "border-white/4"
              : noCredits
              ? "border-white/4 opacity-60"
              : "border-white/8 hover:border-white/12"
          )}
        >
          <textarea
            id="chat-prompt"
            name="chatPrompt"
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isGenerating || isImproving || noCredits}
            placeholder={
              noCredits
                ? "Upgrade to keep building…"
                : isImproving
                ? "Cline is improving your app…"
                : isGenerating
                ? "Generating…"
                : "Ask AI to modify…"
            }
            rows={1}
            className="w-full resize-none bg-transparent px-3.5 pb-2 pt-3 text-[13px] text-white/80 placeholder:text-white/20 focus:outline-none"
            style={{ maxHeight: 160 }}
          />

          <div className="flex items-center justify-between px-2 pb-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => fileRef.current?.click()}
              disabled={isGenerating || isImproving || isUploading || noCredits}
              className="h-7 w-7 rounded-lg text-white/25 hover:bg-white/6 hover:text-white/50 disabled:opacity-40"
            >
              {isUploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Paperclip className="h-3.5 w-3.5" />
              )}
            </Button>

            <input
              id="chat-image-upload"
              name="chatImage"
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileChange}
            />

            {/* Right side: credit cost badge + send/stop */}
            <div className="flex items-center gap-2">
              {!isGenerating && !isImproving && (
                <span
                  title={
                    hasExistingApp
                      ? `Follow-up edits cost ${nextActionCost} credits`
                      : `New site builds cost ${nextActionCost} credits`
                  }
                  className="text-[10px] font-medium text-white/35"
                >
                  {nextActionCost} cr
                </span>
              )}

              {/* Stop button — shown while generating or improving */}
              {isGenerating || isImproving ? (
                <Button
                  size="icon"
                  onClick={onStop}
                  className="h-7 w-7 rounded-lg bg-white/10 text-white/60 hover:bg-white/20 hover:text-white active:scale-95 transition-all"
                >
                  <Square className="h-3 w-3 fill-current" />
                </Button>
              ) : (
                <Button
                  size="icon"
                  onClick={handleSubmit}
                  disabled={!canSubmit}
                  className={cn(
                    "h-7 w-7 rounded-lg transition-all",
                    canSubmit
                      ? "bg-white text-black hover:bg-white/90 active:scale-95"
                      : "bg-white/8 text-white/20 shadow-none"
                  )}
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
        </div>

        <p className="mt-1.5 pb-1 text-center text-[10px] text-white/25">
          {isGenerating || isImproving
            ? "Click ■ to stop generation"
            : "⏎ to send · Shift+⏎ for new line"}
        </p>
      </div>
    </div>
  );
}
