import { createNeonAuth } from "@neon/auth/next/server";

type NeonAuthInstance = ReturnType<typeof createNeonAuth>;

let cachedAuth: NeonAuthInstance | null = null;

export function getAuth(): NeonAuthInstance {
  if (!cachedAuth) {
    cachedAuth = createNeonAuth({
      baseUrl: (process.env.NEON_AUTH_BASE_URL ?? "").trim(),
      cookies: {
        secret: (process.env.NEON_AUTH_COOKIE_SECRET ?? "").trim(),
      },
    });
  }
  return cachedAuth;
}

// Lazy proxy so importing `@/lib/auth/server` during `next build` never fails
// before runtime environment variables are evaluated.
export const auth: NeonAuthInstance = new Proxy({} as NeonAuthInstance, {
  get(_target, prop, receiver) {
    const instance = getAuth();
    const value = Reflect.get(instance, prop, receiver);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
