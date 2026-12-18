import arcjet, { detectBot, shield } from "@arcjet/next";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/server";

// ─── Global Arcjet client ─────────────────────────────────────────────────────
// Runs on every request. Looser than the route-level client — allows search
// engines and link previews so the landing page gets indexed and
// Slack/Twitter unfurls work.

const aj = arcjet({
  key: process.env.ARCJET_KEY!,
  rules: [
    shield({ mode: "LIVE" }),
    detectBot({
      mode: "LIVE",
      allow: ["CATEGORY:SEARCH_ENGINE", "CATEGORY:PREVIEW"],
    }),
  ],
});

type MiddlewareFn = (req: NextRequest, event: unknown) => Promise<NextResponse>;
let cachedNeonAuthMiddleware: MiddlewareFn | null = null;

function getNeonAuthMiddleware(): MiddlewareFn {
  if (!cachedNeonAuthMiddleware) {
    cachedNeonAuthMiddleware = auth.middleware({
      loginUrl: "/sign-in",
      publicRoutes: [
        "/",
        "/sign-in",
        "/sign-up",
        "/api/gen-ai-code",
        "/api/improve",
        "/api/user",
        "/api/checkout",
        "/api/webhooks/polar",
        "/api/export-github",
      ],
    }) as MiddlewareFn;
  }
  return cachedNeonAuthMiddleware;
}

export default async function proxy(req: NextRequest, event: unknown) {
  const { pathname } = req.nextUrl;

  if (!pathname.startsWith("/api/auth")) {
    const decision = await aj.protect(req);
    if (decision.isDenied()) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  return getNeonAuthMiddleware()(req, event);
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
