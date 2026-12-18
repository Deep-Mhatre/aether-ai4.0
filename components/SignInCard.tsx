"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth/client";
import { GoogleSignInButton } from "@/components/AuthButtons";
import { Button } from "@/components/ui/button";
import { PLANS } from "@/lib/constants";
import { cn } from "@/lib/utils";

export function SignInCard() {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);

    try {
      if (mode === "signin") {
        const { error } = await authClient.signIn.email({
          email,
          password,
          callbackURL: "/workspace",
        });
        if (error) {
          toast.error(error.message ?? "Sign in failed.");
          return;
        }
      } else {
        const { error } = await authClient.signUp.email({
          name: name.trim() || email.split("@")[0],
          email,
          password,
          callbackURL: "/workspace",
        });
        if (error) {
          toast.error(error.message ?? "Sign up failed.");
          return;
        }
      }

      router.push("/workspace");
      router.refresh();
    } catch {
      toast.error("Authentication failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#0f0f0f] p-7">
        <div className="text-center">
          <h1 className="font-serif text-2xl text-white">
            Welcome to Aether AI
          </h1>
          <p className="mt-1.5 text-sm text-white/45">
            {mode === "signin"
              ? "Sign in to continue building."
              : `Create an account to get ${PLANS.free.credits} free credits.`}
          </p>
        </div>

        <div className="mt-6">
          <GoogleSignInButton>
            <Button className="w-full rounded-full bg-white text-sm font-semibold text-black hover:bg-white/90">
              Continue with Google
            </Button>
          </GoogleSignInButton>
        </div>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-white/10" />
          <span className="text-[11px] uppercase tracking-wider text-white/30">
            or
          </span>
          <div className="h-px flex-1 bg-white/10" />
        </div>

        <div className="mb-4 grid grid-cols-2 rounded-lg border border-white/10 bg-white/4 p-1">
          <button
            type="button"
            onClick={() => setMode("signin")}
            className={cn(
              "rounded-md py-1.5 text-xs font-medium transition-colors",
              mode === "signin"
                ? "bg-white/10 text-white"
                : "text-white/45 hover:text-white/75"
            )}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => setMode("signup")}
            className={cn(
              "rounded-md py-1.5 text-xs font-medium transition-colors",
              mode === "signup"
                ? "bg-white/10 text-white"
                : "text-white/45 hover:text-white/75"
            )}
          >
            Sign up
          </button>
        </div>

        <form onSubmit={handleEmailAuth} className="space-y-3">
          {mode === "signup" && (
            <input
              type="text"
              placeholder="Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-white/25 focus:outline-none"
            />
          )}
          <input
            type="email"
            required
            placeholder="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-white/25 focus:outline-none"
          />
          <input
            type="password"
            required
            minLength={8}
            placeholder="Password (min 8 chars)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-white/25 focus:outline-none"
          />
          <Button
            type="submit"
            disabled={loading}
            className="w-full rounded-full border border-white/15 bg-white/10 text-sm font-medium text-white hover:bg-white/15"
            variant="ghost"
          >
            {loading && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
            {mode === "signin" ? "Sign in with Email" : "Create account"}
          </Button>
        </form>
      </div>
    </div>
  );
}
