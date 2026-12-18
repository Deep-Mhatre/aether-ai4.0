export const PLANS = {
  free: {
    label: "Free",
    credits: 100,
    price: 0,
  },
  starter: {
    label: "Starter",
    credits: 500,
    price: 9,
  },
  pro: {
    label: "Pro",
    credits: 1500,
    price: 29,
  },
} as const;

export const CREDIT_COSTS = {
  new: 20,      // Standard new website build
  deep: 40,     // Deep Quality build (21st.dev refs + Design QA polish)
  edit: 10,     // Follow-up modification
  fix: 0,       // Auto-fix preview error (free up to MAX_FREE_FIXES_PER_BUILD)
  improve: 30,  // Aether Pro Agent multi-file improvement
} as const;

export type GenerationMode = "new" | "edit" | "fix";
export type BuildQuality = "standard" | "deep";

export const MAX_FREE_FIXES_PER_BUILD = 2;

export const CREDIT_COST_PER_GENERATION = CREDIT_COSTS.new;

export const MIN_CREDITS_TO_GENERATE = CREDIT_COSTS.edit;

// Single source of truth for pre-installed Sandpack packages
export const BASE_DEPENDENCIES: Record<string, string> = {
  "react-is": "latest",
  "react-router-dom": "latest",
  "lucide-react": "latest",
  recharts: "latest",
  "date-fns": "latest",
  "framer-motion": "latest",
  "react-hook-form": "latest",
  "@hookform/resolvers": "latest",
  zod: "latest",
  "@radix-ui/react-dialog": "latest",
  "@radix-ui/react-dropdown-menu": "latest",
  "@radix-ui/react-tabs": "latest",
  "@radix-ui/react-tooltip": "latest",
  "@radix-ui/react-accordion": "latest",
  "@radix-ui/react-select": "latest",
  axios: "latest",
  clsx: "latest",
  "class-variance-authority": "latest",
  "tailwind-merge": "latest",
};

export const STYLE_PRESETS = [
  {
    key: "minimal",
    label: "Minimal",
    hint: "Use a clean minimalist aesthetic: generous whitespace, crisp typography, monochrome slate palette with one refined accent, subtle hairline borders.",
  },
  {
    key: "saas",
    label: "Modern SaaS",
    hint: "Use a polished modern SaaS aesthetic: dark or crisp light canvas, clear feature bento grid, trust badges, tiered pricing cards, and smooth hover states.",
  },
  {
    key: "bold",
    label: "Bold Editorial",
    hint: "Use a bold editorial aesthetic: oversized display headings, high-contrast typography, asymmetric hero layout, expressive accent color, and strong visual rhythm.",
  },
  {
    key: "dashboard",
    label: "Dashboard",
    hint: "Use a structured SaaS dashboard layout: collapsible sidebar on mobile, top bar with search/actions, KPI metric cards, interactive Recharts visualization, and responsive data table.",
  },
  {
    key: "portfolio",
    label: "Portfolio",
    hint: "Use a creative portfolio aesthetic: striking intro section, filterable project showcase grid with rich cards, about/skills strip, and a clean contact form.",
  },
] as const;

export const PRICING_PLANS = [
  {
    key: "free",
    label: "Free",
    description: "Start building. No credit card required.",
    price: 0,
    featured: false,
    planId: null,
    active: true,
    features: [
      "100 credits / month (refills monthly)",
      "Standard: 20 · Deep + 21st.dev: 40 · Edit: 10",
      "Free preview error auto-fixes",
      "Live responsive preview & export",
    ],
  },
  {
    key: "starter",
    label: "Starter",
    description: "For developers who build regularly.",
    price: 9,
    featured: true,
    planId: "cplan_3DvxGsOeYA5bpJzGWPi8o7wScRD",
    active: false,
    features: [
      "500 credits / month",
      "Standard: 20 · Deep + 21st.dev: 40 · Edit: 10",
      "Design reference image uploads",
      "Live responsive preview & export",
    ],
  },
  {
    key: "pro",
    label: "Pro",
    description: "For power users who ship fast.",
    price: 29,
    featured: false,
    planId: "cplan_3DvxTfywwB0NyQ1iqANclgNqlq8",
    active: false,
    features: [
      "1,500 credits / month",
      "Priority AI models for higher quality",
      "Access to Aether Pro Agent (30 credits)",
      "Free preview error auto-fixes",
      "Design reference image uploads",
      "Live responsive preview & export",
    ],
  },
] as const;
