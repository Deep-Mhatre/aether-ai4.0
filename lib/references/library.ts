// Curated, 100% Sandpack-native (plain JSX + Tailwind CDN + Lucide + Framer Motion + Recharts)
// editorial, photography-first, anti-gradient-slop UI blueprints.

export type AppArchetype =
  | "saas"
  | "dashboard"
  | "ecommerce"
  | "portfolio"
  | "ai"
  | "landing";

interface CuratedBlueprint {
  id: string;
  archetypes: AppArchetype[];
  keywords: string[];
  title: string;
  guidance: string;
  snippet: string;
}

const BLUEPRINTS: CuratedBlueprint[] = [
  {
    id: "editorial-photo-hero",
    archetypes: ["saas", "ai", "landing"],
    keywords: [
      "saas",
      "startup",
      "product",
      "app",
      "software",
      "platform",
      "landing",
      "bento",
      "hero",
    ],
    title: "Editorial Architectural Hero (Background Image + Crisp Grid Texture)",
    guidance:
      "Use a crisp solid surface with ASSETS.architecturalGrid texture and a framed or full-bleed ASSETS.heroBg visual — zero purple neon glows or rainbow gradient headlines. Let photography, negative space, 1px borders, and tight-tracked typography carry the aesthetic.",
    snippet: `<section
  className="relative overflow-hidden border-b border-stone-200 bg-[#fafaf9] pt-16 pb-20 sm:pt-24 sm:pb-28"
  style={{ backgroundImage: \`url("\${ASSETS.architecturalGrid}")\` }}
>
  <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
    <div className="lg:col-span-6">
      <p className="inline-flex items-center gap-2 rounded-full border border-stone-300 bg-white px-3 py-1 text-xs font-medium text-stone-700">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" /> Release 2.4 · Built for clarity
      </p>
      <h1 className="mt-6 text-4xl font-bold tracking-tight text-stone-950 sm:text-5xl lg:text-6xl lg:leading-[1.06]">
        Operations software with architectural precision.
      </h1>
      <p className="mt-5 max-w-xl text-base leading-relaxed text-stone-600 sm:text-lg">
        Real workflow copy explaining the concrete outcome in two clear sentences.
      </p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <button className="rounded-full bg-stone-950 px-6 py-3 text-sm font-semibold text-white transition hover:bg-stone-800">Start free trial</button>
        <button className="rounded-full border border-stone-300 bg-white px-6 py-3 text-sm font-medium text-stone-800 transition hover:bg-stone-100">Book a walkthrough</button>
      </div>
    </div>
    <div className="lg:col-span-6">
      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white p-2 shadow-xl shadow-stone-900/5">
        <div className="relative aspect-[16/10] overflow-hidden rounded-xl bg-stone-100">
          <img src={ASSETS.heroBg} alt="Workspace environment" className="h-full w-full object-cover" />
        </div>
      </div>
    </div>
  </div>
</section>`,
  },
  {
    id: "pricing-editorial",
    archetypes: ["saas", "ai", "landing"],
    keywords: ["pricing", "plan", "subscription", "billing", "tiers", "saas"],
    title: "Crisp Architectural Monthly / Annual Pricing Grid",
    guidance:
      "Use a working Monthly/Annual billing toggle, elevate the recommended tier using high-contrast inverted surfaces (e.g. ink-black card on porcelain light canvas, or crisp white card on charcoal canvas) instead of neon borders, and align CTAs at the bottom via flex-col + mt-auto.",
    snippet: `<div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-3">
  {tiers.map((tier) => (
    <div
      key={tier.name}
      className={\`relative flex flex-col rounded-2xl border p-6 sm:p-8 transition \${
        tier.featured
          ? "border-stone-950 bg-stone-950 text-white shadow-2xl shadow-stone-900/15"
          : "border-stone-200 bg-white text-stone-950"
      }\`}
    >
      {tier.featured && <span className="mb-4 w-fit rounded-full bg-emerald-500/20 px-3 py-0.5 text-[11px] font-semibold text-emerald-300">Most Popular</span>}
      <h3 className="text-lg font-semibold">{tier.name}</h3>
      <p className={\`mt-1 text-sm \${tier.featured ? "text-stone-400" : "text-stone-600"}\`}>{tier.tagline}</p>
      <div className="mt-6 flex items-baseline gap-1">
        <span className="text-4xl font-bold tracking-tight">\${annual ? tier.annual : tier.monthly}</span>
        <span className={\`text-sm \${tier.featured ? "text-stone-400" : "text-stone-500"}\`}>/mo</span>
      </div>
      <ul className="mt-6 flex-1 space-y-3 text-sm">{/* feature rows with Check icon */}</ul>
      <button className={\`mt-8 w-full rounded-xl py-2.5 text-sm font-semibold transition \${tier.featured ? "bg-white text-stone-950 hover:bg-stone-200" : "bg-stone-950 text-white hover:bg-stone-800"}\`}>
        Choose {tier.name}
      </button>
    </div>
  ))}
</div>`,
  },
  {
    id: "dashboard-shell",
    archetypes: ["dashboard"],
    keywords: [
      "dashboard",
      "analytics",
      "admin",
      "crm",
      "metrics",
      "chart",
      "finance",
      "tracker",
      "kpi",
    ],
    title: "Clean Daylight Analytics Dashboard (Sidebar + KPIs + Recharts)",
    guidance:
      "Use a crisp light porcelain/slate surface (Mercury/Stripe-inspired) with a sticky sidebar on lg+ and mobile slide-over drawer, 4-up KPI cards with clear tabular-nums deltas, a Recharts ResponsiveContainer chart, and a filterable table.",
    snippet: `<div className="min-h-screen bg-[#f8f9fa] text-slate-900 flex overflow-x-hidden">
  <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-slate-200 bg-white p-4">{/* BrandMark + nav items */}</aside>
  <div className="flex-1 min-w-0 flex flex-col">
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white/90 px-4 sm:px-6 backdrop-blur">
      <button onClick={() => setMobileNav(true)} className="lg:hidden rounded-lg p-2 hover:bg-slate-100"><Menu className="h-5 w-5" /></button>
      <div className="relative w-full max-w-xs"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" /><input className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 py-1.5 text-sm" placeholder="Search..." /></div>
    </header>
    <main className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl w-full mx-auto">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">{/* KPI cards with tabular-nums */}</div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5"><div className="h-72 w-full">{/* Recharts ResponsiveContainer */}</div></div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">{/* Activity / breakdown */}</div>
      </div>
    </main>
  </div>
</div>`,
  },
  {
    id: "ecommerce-store",
    archetypes: ["ecommerce"],
    keywords: [
      "shop",
      "store",
      "ecommerce",
      "e-commerce",
      "cart",
      "product",
      "sneaker",
      "fashion",
      "clothing",
      "restaurant",
      "menu",
      "coffee",
      "bakery",
    ],
    title: "Editorial Full-Bleed Storefront + Slide-Over Cart Drawer",
    guidance:
      "Lead with a full-bleed ASSETS.heroBg photographic banner with a warm dark scrim, followed by category filter pills, tactile stone/white product cards using ASSETS.feature1 / ASSETS.feature2, and a slide-over cart drawer with live subtotal.",
    snippet: `<section className="relative overflow-hidden bg-stone-900 text-white">
  <img src={ASSETS.heroBg} alt="Flagship collection" className="absolute inset-0 h-full w-full object-cover opacity-55" />
  <div className="relative mx-auto max-w-7xl px-4 py-24 sm:px-6 sm:py-32 lg:px-8">
    <p className="text-xs font-semibold uppercase tracking-[0.2em] text-stone-200">Autumn Collection</p>
    <h1 className="mt-4 max-w-2xl text-4xl font-bold tracking-tight sm:text-6xl">Crafted objects for daily rituals.</h1>
    <button className="mt-8 rounded-full bg-white px-7 py-3 text-sm font-semibold text-stone-950 transition hover:bg-stone-200">Explore catalog</button>
  </div>
</section>`,
  },
  {
    id: "portfolio-editorial",
    archetypes: ["portfolio"],
    keywords: [
      "portfolio",
      "designer",
      "developer",
      "agency",
      "studio",
      "creative",
      "freelance",
      "resume",
      "personal",
    ],
    title: "Editorial Portfolio Showcase + Case Study Modal",
    guidance:
      "Pair generous whitespace, ASSETS.grainOverlay matte paper finish, and bold typographic hierarchy with a filterable 2-column project grid showcasing ASSETS.heroBg / ASSETS.feature1 / ASSETS.feature2 and a detail modal.",
    snippet: `<div className="grid grid-cols-1 gap-8 md:grid-cols-2">
  {projects.map((p) => (
    <button key={p.id} onClick={() => setSelected(p)} className="group text-left rounded-2xl border border-neutral-200 bg-white overflow-hidden transition hover:-translate-y-1 hover:shadow-xl">
      <div className="aspect-[16/10] overflow-hidden bg-neutral-100"><img src={p.cover} alt={p.title} className="h-full w-full object-cover transition duration-500 group-hover:scale-105" /></div>
      <div className="p-6 flex items-start justify-between gap-4">
        <div><p className="text-xs font-medium uppercase tracking-wider text-neutral-500">{p.category} · {p.year}</p><h3 className="mt-1 text-xl font-semibold text-neutral-900">{p.title}</h3></div>
        <span className="rounded-full border border-neutral-200 p-2 text-neutral-600 transition group-hover:bg-neutral-900 group-hover:text-white"><ArrowUpRight className="h-4 w-4" /></span>
      </div>
    </button>
  ))}
</div>`,
  },
];

export function selectLocalReferences(
  prompt: string,
  archetype?: AppArchetype
): string {
  const lower = prompt.toLowerCase();

  const scored = BLUEPRINTS.map((bp) => {
    let score = 0;
    if (archetype && bp.archetypes.includes(archetype)) score += 5;
    for (const kw of bp.keywords) {
      if (lower.includes(kw)) score += 2;
    }
    return { bp, score };
  })
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);

  const selected = scored.map((s) => s.bp);
  if (selected.length === 0) return "";

  return `CURATED SANDPACK-NATIVE PATTERNS (adapt colors & copy to the user's domain):
${selected
  .map(
    (bp) =>
      `### ${bp.title}\nDesign guidance: ${bp.guidance}\n\`\`\`jsx\n${bp.snippet}\n\`\`\``
  )
  .join("\n\n")}`;
}
