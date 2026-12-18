import type { GoogleGenAI } from "@google/genai";
import type { AppArchetype } from "@/lib/references/library";
import type { AssetSpec } from "@/lib/references/assets";

export type SurfaceStyle =
  | "editorial-light"
  | "tactile-warm"
  | "minimal-mono"
  | "obsidian-studio"
  | "vivid-editorial";

export interface DesignBrief {
  archetype: AppArchetype;
  surfaceStyle: SurfaceStyle;
  isDarkTheme: boolean;
  aestheticDirection: string;
  palette: {
    background: string;
    surface: string;
    border: string;
    primaryAccent: string;
    textPrimary: string;
    textMuted: string;
  };
  sections: string[];
  themeQuery: string;
  componentQueries: string[];
  siteQueries: string[];
  assetSpecs: AssetSpec[];
}

const VALID_ARCHETYPES = new Set<AppArchetype>([
  "saas",
  "dashboard",
  "ecommerce",
  "portfolio",
  "ai",
  "landing",
]);

const VALID_SURFACES = new Set<SurfaceStyle>([
  "editorial-light",
  "tactile-warm",
  "minimal-mono",
  "obsidian-studio",
  "vivid-editorial",
]);

export function buildDefaultAssetSpecs(userPrompt: string): AssetSpec[] {
  const keywords = userPrompt
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(
      (w) =>
        w.length > 3 &&
        ![
          "build",
          "create",
          "make",
          "website",
          "webpage",
          "page",
          "landing",
          "modern",
          "responsive",
          "with",
          "that",
          "this",
          "from",
          "your",
          "design",
          "style",
        ].includes(w)
    );

  const topic = keywords.slice(0, 2).join(" ") || "minimalist architecture";
  const secondary = keywords[2] || "workspace";

  return [
    {
      key: "heroBg",
      label: `Editorial wide hero background for ${topic}`,
      aiPrompt: `Editorial wide architectural photograph representing ${userPrompt.slice(0, 120)}, natural daylight, clean negative space for headline overlay`,
      stockQuery: `${topic} architecture`,
      aspect: "16:9",
    },
    {
      key: "feature1",
      label: `Primary showcase visual for ${topic}`,
      aiPrompt: `Crisp studio editorial photograph illustrating ${topic}, refined composition, warm natural tones`,
      stockQuery: `${topic}`,
      aspect: "4:3",
    },
    {
      key: "feature2",
      label: `Secondary lifestyle or detail visual for ${topic}`,
      aiPrompt: `Minimalist close-up editorial photography for ${topic} ${secondary}, authentic textures, clean lighting`,
      stockQuery: `${secondary} minimal`,
      aspect: "4:3",
    },
  ];
}

function getDefaultBrief(userPrompt: string): DesignBrief {
  const wantsDark = /\b(dark|noir|obsidian|black|night|cyber|gaming)\b/i.test(
    userPrompt
  );
  return {
    archetype: "saas",
    surfaceStyle: wantsDark ? "obsidian-studio" : "editorial-light",
    isDarkTheme: wantsDark,
    aestheticDirection: wantsDark
      ? "Matte charcoal studio surface with crisp 1px hairlines, photography backdrop, tactile grain, and clean high-contrast typography (no neon gradients)"
      : "Crisp porcelain-white editorial layout with warm stone cards, 1px hairline dividers, authentic photography, and deep ink typography",
    palette: wantsDark
      ? {
          background: "bg-neutral-950",
          surface: "bg-neutral-900",
          border: "border-white/10",
          primaryAccent: "amber-400",
          textPrimary: "text-neutral-50",
          textMuted: "text-neutral-400",
        }
      : {
          background: "bg-[#fafaf9]",
          surface: "bg-white",
          border: "border-stone-200",
          primaryAccent: "emerald-700",
          textPrimary: "text-stone-950",
          textMuted: "text-stone-600",
        },
    sections: [
      "Navbar",
      "Editorial Hero with Background Image",
      "Feature Showcase",
      "Interactive Section",
      "Pricing / Offer",
      "Footer",
    ],
    themeQuery: wantsDark ? "minimal monochrome dark" : "clean editorial light",
    componentQueries: ["minimal hero section", "editorial bento grid"],
    siteQueries: ["modern hero section", "clean pricing section"],
    assetSpecs: buildDefaultAssetSpecs(userPrompt),
  };
}

/**
 * Stage 1 (Deep Mode): Fast structured architectural call (~3-5s) that plans
 * domain-authentic art direction (anti-gradient-slop), bespoke image briefs,
 * and targeted 21st.dev catalog search queries.
 */
export async function planDesignBrief(
  ai: GoogleGenAI,
  userPrompt: string,
  model: string
): Promise<DesignBrief> {
  const fallback = getDefaultBrief(userPrompt);
  try {
    const res = await ai.models.generateContent({
      model,
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `You are a Creative Director planning a bespoke website for this request:
"${userPrompt.slice(0, 1500)}"

ART DIRECTION RULES:
- NEVER default to cliché dark purple/indigo/cyan neon gradients or glowing orbs!
- Match the surface & palette authentically to the industry:
  * Food/Coffee/Wellness/Travel/Hospitality -> warm linen/cream/stone ("tactile-warm") with espresso/forest/terracotta accents.
  * Architecture/Portfolio/Editorial/Fashion/E-commerce -> crisp white/off-white ("editorial-light" or "minimal-mono") with ink black + one sharp accent.
  * Productivity/SaaS/Education/Healthcare -> clean daylight porcelain/slate ("editorial-light" or "vivid-editorial") unless the user specifically asks for dark mode.
  * Developer Tools/Audio/Luxury/Gaming/Dark Mode requests -> matte charcoal/graphite ("obsidian-studio") with crisp hairlines and warm amber/white/emerald accent (still NO purple neon gradients!).
- Plan 3 concrete photographic/visual assets (heroBg, feature1, feature2) tailored to this exact domain.

Return ONLY valid JSON matching this exact shape:
{
  "archetype": "saas" | "dashboard" | "ecommerce" | "portfolio" | "ai" | "landing",
  "surfaceStyle": "editorial-light" | "tactile-warm" | "minimal-mono" | "obsidian-studio" | "vivid-editorial",
  "isDarkTheme": true | false,
  "aestheticDirection": "<1 sentence art direction emphasizing solid surfaces, photography, textures, and typography — NO cliché gradients>",
  "palette": {
    "background": "<Tailwind bg class e.g. bg-[#faf8f5] or bg-white or bg-neutral-950>",
    "surface": "<Tailwind card bg class e.g. bg-white or bg-stone-100 or bg-neutral-900>",
    "border": "<Tailwind border class e.g. border-stone-200 or border-white/10>",
    "primaryAccent": "<ONE refined accent color e.g. emerald-700, orange-600, slate-900, amber-500>",
    "textPrimary": "<Tailwind text class>",
    "textMuted": "<Tailwind muted text class>"
  },
  "sections": ["<5-7 concrete sections/views>"],
  "themeQuery": "<2-4 word query for 21st.dev theme search>",
  "componentQueries": ["<2 distinct short 21st.dev React component queries>"],
  "siteQueries": ["<2 distinct short 21st.dev real site section queries>"],
  "assetSpecs": [
    {
      "key": "heroBg",
      "label": "<what this hero background image depicts>",
      "aiPrompt": "<detailed editorial photography / background scene prompt, natural lighting, no text>",
      "stockQuery": "<2 simple concrete photo search nouns, e.g. 'espresso cafe' or 'modern office'>",
      "aspect": "16:9"
    },
    {
      "key": "feature1",
      "label": "<what feature image 1 depicts>",
      "aiPrompt": "<detailed crisp editorial photo prompt, no text>",
      "stockQuery": "<2 simple concrete photo search nouns>",
      "aspect": "4:3"
    },
    {
      "key": "feature2",
      "label": "<what feature image 2 depicts>",
      "aiPrompt": "<detailed crisp editorial photo prompt, no text>",
      "stockQuery": "<2 simple concrete photo search nouns>",
      "aspect": "4:3"
    }
  ]
}`,
            },
          ],
        },
      ],
      config: {
        temperature: 0.4,
        maxOutputTokens: 1280,
        responseMimeType: "application/json",
      },
    });

    const text = res.text?.trim();
    if (!text) return fallback;

    const parsed = JSON.parse(text) as Partial<DesignBrief>;
    const archetype: AppArchetype =
      parsed.archetype && VALID_ARCHETYPES.has(parsed.archetype)
        ? parsed.archetype
        : fallback.archetype;
    const surfaceStyle: SurfaceStyle =
      parsed.surfaceStyle && VALID_SURFACES.has(parsed.surfaceStyle)
        ? parsed.surfaceStyle
        : fallback.surfaceStyle;
    const isDarkTheme =
      typeof parsed.isDarkTheme === "boolean"
        ? parsed.isDarkTheme
        : surfaceStyle === "obsidian-studio";

    const keys: Array<AssetSpec["key"]> = ["heroBg", "feature1", "feature2"];
    const validSpecs: AssetSpec[] = keys.map((key, idx) => {
      const raw = parsed.assetSpecs?.[idx];
      const fb = fallback.assetSpecs[idx];
      return {
        key,
        label: raw?.label || fb.label,
        aiPrompt: raw?.aiPrompt || fb.aiPrompt,
        stockQuery: raw?.stockQuery || fb.stockQuery,
        aspect: key === "heroBg" ? "16:9" : "4:3",
      };
    });

    return {
      archetype,
      surfaceStyle,
      isDarkTheme,
      aestheticDirection:
        parsed.aestheticDirection || fallback.aestheticDirection,
      palette: {
        background: parsed.palette?.background || fallback.palette.background,
        surface: parsed.palette?.surface || fallback.palette.surface,
        border: parsed.palette?.border || fallback.palette.border,
        primaryAccent:
          parsed.palette?.primaryAccent || fallback.palette.primaryAccent,
        textPrimary:
          parsed.palette?.textPrimary || fallback.palette.textPrimary,
        textMuted: parsed.palette?.textMuted || fallback.palette.textMuted,
      },
      sections:
        Array.isArray(parsed.sections) && parsed.sections.length > 0
          ? parsed.sections.slice(0, 8)
          : fallback.sections,
      themeQuery: parsed.themeQuery || fallback.themeQuery,
      componentQueries:
        Array.isArray(parsed.componentQueries) &&
        parsed.componentQueries.length > 0
          ? parsed.componentQueries.slice(0, 2)
          : fallback.componentQueries,
      siteQueries:
        Array.isArray(parsed.siteQueries) && parsed.siteQueries.length > 0
          ? parsed.siteQueries.slice(0, 2)
          : fallback.siteQueries,
      assetSpecs: validSpecs,
    };
  } catch (err) {
    console.warn(
      "[architect] design brief fallback:",
      err instanceof Error ? err.message : err
    );
    return fallback;
  }
}

export function formatDesignBriefForPrompt(brief: DesignBrief): string {
  return `ARCHITECTURAL DESIGN BRIEF (follow consistently across every component):
- Archetype: ${brief.archetype}
- Surface Style: ${brief.surfaceStyle} (${brief.isDarkTheme ? "Dark" : "Light"} theme — NO cliché purple/cyan neon gradients!)
- Aesthetic Direction: ${brief.aestheticDirection}
- Palette: background=${brief.palette.background}, surface=${brief.palette.surface}, border=${brief.palette.border}, accent=${brief.palette.primaryAccent}, text=${brief.palette.textPrimary}, muted=${brief.palette.textMuted}
- Required Sections / Views: ${brief.sections.join(" → ")}`;
}

/**
 * Stage 4 (Deep Mode): Design QA & Responsive Polish review prompt.
 * Emits diff-only <aether_file> upgrades so the final output reaches studio quality.
 */
export function buildPolishInstruction(
  brief: DesignBrief,
  originalUserPrompt: string
): string {
  return `You are a Principal Design Engineer performing a final UI/UX & Responsive QA polish pass on the React application you just generated for: "${originalUserPrompt.slice(0, 600)}".

Design brief target: ${brief.surfaceStyle} — ${brief.aestheticDirection} (palette: ${brief.palette.background} / ${brief.palette.surface} / accent ${brief.palette.primaryAccent}).

Critically inspect every file below and upgrade anything that feels generic, flat, cramped, or fragile:
1. ANTI-GRADIENT-SLOP & BESPOKE VISUALS: Remove any generic purple/cyan gradient text, glowing orbs, or plastic dark-gradient backgrounds unless explicitly requested. Ensure \`ASSETS.heroBg\`, \`ASSETS.feature1\`, \`ASSETS.feature2\`, and subtle textures (\`ASSETS.grainOverlay\` / \`ASSETS.architecturalGrid\`) from \`./assets\` are prominently and tastefully integrated with clean readability scrims, and ensure a bespoke inline SVG \`BrandMark\` logo exists.
2. VISUAL CRAFT & HIERARCHY: Upgrade hero composition, typographic scale/tracking, crisp 1px borders, card balance, and WCAG AA contrast.
3. RESPONSIVE PERFECTION (375px / 768px / 1280px): Fix any fixed widths, overflowing flex rows, missing mobile nav drawer, cramped padding, or broken grid collapses. Ensure root has \`overflow-x-hidden\`.
4. INTERACTIVITY & SANDPACK SAFETY: Ensure tabs, toggles, filters, drawers, and modals work smoothly. Confirm zero TypeScript syntax, zero invalid imports, and NEVER modify or overwrite \`/assets.js\`.

OUTPUT RULES:
- Emit ONLY the files you meaningfully improved using <aether_meta> + <aether_file path="..."> tags (complete contents of each modified file). Do NOT emit \`/assets.js\`.
- Keep the existing app title and write a brief assistantMessage describing the finished app.`;
}
