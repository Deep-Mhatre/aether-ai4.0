"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { signIn, signOut } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";

interface GoogleSignInButtonProps {
  children: React.ReactNode;
  callbackURL?: string;
}

export function GoogleSignInButton({
  children,
  callbackURL = "/workspace",
}: GoogleSignInButtonProps) {
  const [loading, setLoading] = useState(false);

  const handleClick = async () => {
    if (loading) return;
    setLoading(true);
    try {
      await signIn.social({
        provider: "google",
        callbackURL,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <span
      onClick={handleClick}
      className="inline-flex cursor-pointer"
      aria-disabled={loading}
    >
      {children}
    </span>
  );
}

interface UserMenuProps {
  user: {
    name: string;
    email: string;
    image?: string | null;
  };
}

export function UserMenu({ user }: UserMenuProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const handleSignOut = async () => {
    if (loading) return;
    setLoading(true);
    try {
      await signOut({
        fetchOptions: {
          onSuccess: () => {
            router.push("/");
            router.refresh();
          },
        },
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex items-center gap-2.5">
      {user.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={user.image}
          alt={user.name || "User"}
          className="h-7 w-7 rounded-full border border-white/15 object-cover"
        />
      ) : (
        <div className="flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-white/10 text-xs font-medium text-white">
          {(user.name?.[0] ?? user.email?.[0] ?? "U").toUpperCase()}
        </div>
      )}
      <Button
        variant="ghost"
        size="sm"
        onClick={handleSignOut}
        disabled={loading}
        className="h-7 gap-1.5 rounded-full px-2.5 text-xs text-white/50 hover:bg-white/10 hover:text-white/90"
        title="Sign out"
      >
        <LogOut className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Sign out</span>
      </Button>
    </div>
  );
}
