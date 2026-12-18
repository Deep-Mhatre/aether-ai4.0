let cachedPlan: string | null = null;
let inflightRequest: Promise<string> | null = null;

export function getCachedUserPlan(): Promise<string> {
  if (cachedPlan) return Promise.resolve(cachedPlan);
  if (inflightRequest) return inflightRequest;

  inflightRequest = fetch("/api/user")
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      const plan = typeof data?.user?.plan === "string" ? data.user.plan : "free";
      cachedPlan = plan;
      return plan;
    })
    .catch(() => "free")
    .finally(() => {
      inflightRequest = null;
    });

  return inflightRequest;
}

export function clearCachedUserPlan() {
  cachedPlan = null;
}
