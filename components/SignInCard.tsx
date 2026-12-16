"use client";

import { GoogleSignInButton } from "@/components/AuthButtons";
import { Button } from "@/components/ui/button";

export function SignInCard() {
  return (
    <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#0f0f0f] p-8 text-center">
        <h1 className="font-serif text-2xl text-white">Welcome to Aether AI</h1>
        <p className="mt-2 text-sm text-white/45">
          Sign in with your Google account to start building.
        </p>

        <div className="mt-6">
          <GoogleSignInButton>
            <Button className="w-full rounded-full bg-white text-sm font-semibold text-black hover:bg-white/90">
              Continue with Google
            </Button>
          </GoogleSignInButton>
        </div>
      </div>
    </div>
  );
}
