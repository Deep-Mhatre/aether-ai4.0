import type { GoogleGenAI } from "@google/genai";

export interface AssetSpec {
  key: "heroBg" | "feature1" | "feature2";
  label: string;
  aiPrompt: string;
  stockQuery: string;
  aspect: "16:9" | "4:3";
}

export interface GeneratedAssetBundle {
  assetsFileCode: string;
  manifestForPrompt: string;
  sourceSummary: string;
}

// Circuit breaker so free-tier Gemini keys (429 on image models) don't stall every build
let geminiImageCooldownUntil = 0;
const GEMINI_IMAGE_COOLDOWN_MS = 10 * 60 * 1000;

const GEMINI_IMAGE_MODEL =
  process.env.GEMINI_IMAGE_MODEL?.trim() || "gemini-3.1-flash-image";

// In-memory 30-min cache for Unsplash queries to protect the 50 req/hr demo rate limit
const UNSPLASH_CACHE_TTL_MS = 30 * 60 * 1000;
const unsplashCache = new Map<string, { urls: string[]; expiresAt: number }>();

// ─── Procedural tactile textures (always available, zero gradient slop) ───────

function makeGrainDataUrl(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch"/></filter><rect width="180" height="180" filter="url(#n)" opacity="0.16"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function makeArchitecturalGridDataUrl(isDark: boolean): string {
  const stroke = isDark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.06)";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><path d="M 48 0 L 0 0 0 48" fill="none" stroke="${stroke}" stroke-width="1"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function makeDotMatrixDataUrl(isDark: boolean): string {
  const fill = isDark ? "rgba(255,255,255,0.12)" : "rgba(15,23,42,0.12)";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="2" cy="2" r="1.2" fill="${fill}"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

// ─── Tier 1: Gemini Native Image Generation (when billing/quota is enabled) ───

async function tryGeminiImage(
  ai: GoogleGenAI,
  spec: AssetSpec
): Promise<string | null> {
  // When Unsplash/Pexels is configured, use crisp live photography by default
  // unless ENABLE_GEMINI_IMAGE=true is explicitly set (requires billed Gemini image quota).
  const hasStockKey = Boolean(
    process.env.UNSPLASH_ACCESS_KEY?.trim() || process.env.PEXELS_API_KEY?.trim()
  );
  if (hasStockKey && process.env.ENABLE_GEMINI_IMAGE !== "true") {
    return null;
  }
  if (Date.now() < geminiImageCooldownUntil) return null;

  try {
    const res = await ai.models.generateContent({
      model: GEMINI_IMAGE_MODEL,
      contents: `${spec.aiPrompt}. High-craft editorial photography or clean architectural art direction, natural lighting, crisp composition, NO text, NO letters, NO watermark, NO neon purple gradients.`,
      config: {
        responseModalities: ["IMAGE"],
        imageConfig: { aspectRatio: spec.aspect },
      },
    });

    const parts = res.candidates?.[0]?.content?.parts ?? [];
    const imgPart = parts.find((p) => p.inlineData?.data);
    if (!imgPart?.inlineData?.data) return null;

    const mime = imgPart.inlineData.mimeType || "image/jpeg";
    return `data:${mime};base64,${imgPart.inlineData.data}`;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("429") || msg.includes("quota") || msg.includes("RESOURCE_EXHAUSTED")) {
      geminiImageCooldownUntil = Date.now() + GEMINI_IMAGE_COOLDOWN_MS;
      console.warn(
        "[assets] Gemini image model quota unavailable — falling back to live photography search."
      );
    }
    return null;
  }
}

// ─── Tier 2a: Pexels / Unsplash (if API key configured) ───────────────────────

async function tryPexelsSearch(
  query: string,
  usedUrls: Set<string>
): Promise<string | null> {
  const key = process.env.PEXELS_API_KEY?.trim();
  if (!key) return null;

  try {
    const res = await fetch(
      `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&orientation=landscape&per_page=5`,
      {
        headers: { Authorization: key },
        signal: AbortSignal.timeout(4500),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      photos?: Array<{ src?: { large2x?: string; large?: string } }>;
    };
    for (const p of data.photos ?? []) {
      const url = p.src?.large2x || p.src?.large;
      if (url && !usedUrls.has(url)) return url;
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchUnsplashUrls(query: string): Promise<string[]> {
  const key = process.env.UNSPLASH_ACCESS_KEY?.trim();
  if (!key) return [];

  const cacheKey = query.toLowerCase().trim();
  const cached = unsplashCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.urls;
  }

  try {
    const res = await fetch(
      `https://api.unsplash.com/search/photos?query=${encodeURIComponent(
        query
      )}&orientation=landscape&content_filter=high&per_page=8`,
      {
        headers: { Authorization: `Client-ID ${key}` },
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{ urls?: { regular?: string } }>;
    };
    const urls = (data.results ?? [])
      .map((p) => p.urls?.regular)
      .filter((u): u is string => Boolean(u));

    if (unsplashCache.size > 200) {
      const oldest = unsplashCache.keys().next().value;
      if (oldest) unsplashCache.delete(oldest);
    }
    unsplashCache.set(cacheKey, {
      urls,
      expiresAt: Date.now() + UNSPLASH_CACHE_TTL_MS,
    });
    return urls;
  } catch {
    return [];
  }
}

async function tryUnsplashSearch(
  query: string,
  usedUrls: Set<string>
): Promise<string | null> {
  if (!process.env.UNSPLASH_ACCESS_KEY?.trim()) return null;

  const words = query
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const attempts = [
    words.slice(0, 3).join(" "),
    words.slice(0, 2).join(" "),
    words[words.length - 1] ?? "architecture",
  ].filter((q, idx, arr) => q.length > 1 && arr.indexOf(q) === idx);

  for (const attempt of attempts) {
    const urls = await fetchUnsplashUrls(attempt);
    const pick = urls.find((u) => !usedUrls.has(u));
    if (pick) return pick;
  }
  return null;
}

// ─── Tier 2b: Openverse (free commercial photography, zero API key) ───────────

async function isImageReachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: "HEAD",
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return false;
    const ct = res.headers.get("content-type") ?? "";
    return ct === "" || ct.startsWith("image/");
  } catch {
    return false;
  }
}

async function queryOpenverseOnce(
  query: string,
  usedUrls: Set<string>
): Promise<string | null> {
  try {
    const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(
      query
    )}&page_size=8&license_type=commercial&extension=jpg`;
    const res = await fetch(url, {
      headers: { "User-Agent": "AetherAI/1.0" },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      results?: Array<{
        url?: string;
        width?: number;
        height?: number;
        source?: string;
      }>;
    };

    const candidates = (json.results ?? [])
      .filter(
        (item) =>
          item.url &&
          item.url.startsWith("https://") &&
          !usedUrls.has(item.url) &&
          (item.width ?? 0) >= 800 &&
          (item.width ?? 1) >= (item.height ?? 1) * 0.85
      )
      // Prefer StockSnap and Flickr clean photography over raw wiki diagrams
      .sort((a, b) => {
        const score = (s?: string) =>
          s === "stocksnap" ? 3 : s === "flickr" ? 2 : 1;
        return score(b.source) - score(a.source);
      });

    for (const item of candidates.slice(0, 3)) {
      if (item.url && (await isImageReachable(item.url))) {
        return item.url;
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function tryOpenverseSearch(
  query: string,
  usedUrls: Set<string>
): Promise<string | null> {
  const words = query
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  // Try 2-3 word query first, then simplify to core noun if empty
  const attempts = [
    words.slice(0, 3).join(" "),
    words.slice(0, 2).join(" "),
    words[words.length - 1] ?? "architecture",
  ].filter((q, idx, arr) => q.length > 1 && arr.indexOf(q) === idx);

  for (const attempt of attempts) {
    const found = await queryOpenverseOnce(attempt, usedUrls);
    if (found) return found;
  }
  return null;
}

// ─── Tier 3: Deterministic editorial photo fallback ───────────────────────────

function makeSeededFallbackUrl(spec: AssetSpec): string {
  const slug = spec.stockQuery
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32) || spec.key;
  const dims = spec.aspect === "16:9" ? "1440/810" : "960/720";
  return `https://picsum.photos/seed/${slug}-${spec.key}/${dims}`;
}

// ─── Main entry point ─────────────────────────────────────────────────────────

export async function generateProjectAssets(params: {
  ai: GoogleGenAI;
  specs: AssetSpec[];
  isDarkTheme: boolean;
}): Promise<GeneratedAssetBundle> {
  const { ai, specs, isDarkTheme } = params;
  const usedUrls = new Set<string>();
  const resolved: Record<string, string> = {};
  const sourceLabels: string[] = [];

  // Resolve in sequence only for deduplication across slots, or parallel with dedup
  const results = await Promise.all(
    specs.slice(0, 3).map(async (spec) => {
      // 1. Bespoke AI image via Gemini (if key has image quota)
      const aiDataUrl = await tryGeminiImage(ai, spec);
      if (aiDataUrl) {
        return { key: spec.key, label: spec.label, value: aiDataUrl, source: "ai" };
      }

      // 2. Real stock photography (Pexels -> Unsplash -> Openverse)
      const pexels = await tryPexelsSearch(spec.stockQuery, usedUrls);
      if (pexels) {
        usedUrls.add(pexels);
        return { key: spec.key, label: spec.label, value: pexels, source: "pexels" };
      }

      const unsplash = await tryUnsplashSearch(spec.stockQuery, usedUrls);
      if (unsplash) {
        usedUrls.add(unsplash);
        return { key: spec.key, label: spec.label, value: unsplash, source: "unsplash" };
      }

      const openverse = await tryOpenverseSearch(spec.stockQuery, usedUrls);
      if (openverse) {
        usedUrls.add(openverse);
        return { key: spec.key, label: spec.label, value: openverse, source: "photo" };
      }

      // 3. Reliable seeded fallback
      return {
        key: spec.key,
        label: spec.label,
        value: makeSeededFallbackUrl(spec),
        source: "fallback",
      };
    })
  );

  const manifestLines: string[] = [];
  for (const item of results) {
    resolved[item.key] = item.value;
    sourceLabels.push(item.source);
    manifestLines.push(`- ASSETS.${item.key}: ${item.label}`);
  }

  // Always include crisp tactile surface textures
  resolved.grainOverlay = makeGrainDataUrl();
  resolved.architecturalGrid = makeArchitecturalGridDataUrl(isDarkTheme);
  resolved.dotMatrix = makeDotMatrixDataUrl(isDarkTheme);

  manifestLines.push(
    "- ASSETS.grainOverlay: Subtle tactile film/paper noise texture for matte editorial surfaces",
    "- ASSETS.architecturalGrid: Crisp 48px architectural hairline grid background pattern",
    "- ASSETS.dotMatrix: Minimal geometric dot-matrix background pattern"
  );

  const assetsFileCode = `// Auto-generated project visual assets (managed by Aether AI)
// Import via: import { ASSETS } from "./assets"; (or "../assets" from /components/*)
export const ASSETS = ${JSON.stringify(resolved, null, 2)};
`;

  const manifestForPrompt = `PROJECT VISUAL ASSETS (ALREADY CREATED AT /assets.js — DO NOT RECREATE /assets.js):
Import them directly with \`import { ASSETS } from "./assets";\` (from /App.js) or \`import { ASSETS } from "../assets";\` (from /components/*.js):
${manifestLines.join("\n")}

HOW TO USE THESE ASSETS:
- Use \`ASSETS.heroBg\` for a full-bleed hero background image (with a clean dark or light readability scrim like \`bg-black/45\` or \`bg-stone-50/80\`) OR an editorial split-screen hero visual.
- Use \`ASSETS.feature1\` and \`ASSETS.feature2\` in feature showcases, editorial cards, or product displays with \`object-cover\`.
- Use \`ASSETS.grainOverlay\`, \`ASSETS.architecturalGrid\`, or \`ASSETS.dotMatrix\` as subtle background textures (\`style={{ backgroundImage: \`url("\${ASSETS.architecturalGrid}")\` }}\`) instead of generic CSS gradients.`;

  const aiCount = sourceLabels.filter((s) => s === "ai").length;
  const photoCount = sourceLabels.filter(
    (s) => s === "pexels" || s === "unsplash" || s === "photo"
  ).length;

  const unsplashCount = sourceLabels.filter((s) => s === "unsplash").length;
  const sourceSummary =
    aiCount > 0
      ? `Generated ${aiCount} bespoke AI images & textures`
      : unsplashCount > 0
      ? `Loaded ${unsplashCount} Unsplash editorial photos & textures`
      : photoCount > 0
      ? `Loaded ${photoCount} verified photography assets & textures`
      : `Prepared visual assets & tactile surface textures`;

  return { assetsFileCode, manifestForPrompt, sourceSummary };
}

/**
 * Produces a lightweight summary stub of /assets.js for follow-up edit prompts
 * so base64 data URLs are never resent to Gemini.
 */
export function summarizeAssetsFileForContext(code: string): string {
  const keys = Array.from(code.matchAll(/"([a-zA-Z0-9_]+)"\s*:/g)).map(
    (m) => m[1]
  );
  const uniqueKeys = [...new Set(keys)];
  return `// Auto-managed visual assets module (do NOT overwrite or delete /assets.js)\n// Available exports on ASSETS: ${uniqueKeys.join(", ") || "heroBg, feature1, feature2, grainOverlay, architecturalGrid, dotMatrix"}`;
}
