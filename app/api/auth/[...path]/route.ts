import { getAuth } from "@/lib/auth/server";

type Handlers = ReturnType<ReturnType<typeof getAuth>["handler"]>;
let cachedHandlers: Handlers | null = null;

function getHandlers(): Handlers {
  if (!cachedHandlers) {
    cachedHandlers = getAuth().handler();
  }
  return cachedHandlers;
}

type RouteContext = { params: Promise<{ path: string[] }> };

export function GET(request: Request, context: RouteContext) {
  return getHandlers().GET(request, context);
}

export function POST(request: Request, context: RouteContext) {
  return getHandlers().POST(request, context);
}

export function PUT(request: Request, context: RouteContext) {
  return getHandlers().PUT(request, context);
}

export function PATCH(request: Request, context: RouteContext) {
  return getHandlers().PATCH(request, context);
}

export function DELETE(request: Request, context: RouteContext) {
  return getHandlers().DELETE(request, context);
}
