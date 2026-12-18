import arcjet, {
  tokenBucket,
  detectPromptInjection,
} from "@arcjet/next";

// Route-level Arcjet client for AI generation routes (/api/gen-ai-code, /api/improve).
// shield + detectBot are handled globally in proxy.ts.
// Characteristics: "userId" isolates rate limits per authenticated user.

export const aj = arcjet({
  key: process.env.ARCJET_KEY!,
  characteristics: ["userId"],
  rules: [
    // Per-user rate limit: allows bursts up to 10 requests, refilling 6/min
    tokenBucket({
      mode: "LIVE",
      refillRate: 6,
      interval: 60,
      capacity: 10,
    }),

    // DRY_RUN avoids false positives on normal design prompts / pasted code errors
    // while still logging detections for observability.
    detectPromptInjection({
      mode: "DRY_RUN",
    }),
  ],
});
