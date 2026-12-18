"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, LogOut, Sparkles } from "lucide-react";
import { signIn, signOut } from "@/lib/auth/client";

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
    imageUrl?: string | null;
    plan?: string;
  };
}

export function UserMenu({ user }: UserMenuProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const handleSignOut = async () => {
    if (loading) return;
    setLoading(true);
    try {
      await signOut({
        fetchOptions: {
          onSuccess: () => {
            setOpen(false);
            router.push("/");
            router.refresh();
          },
        },
      });
    } finally {
      setLoading(false);
    }
  };

  const planLabel = (user.plan ?? "free").toUpperCase();

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 p-1 pr-2 transition-colors hover:bg-white/10"
        aria-expanded={open}
      >
        {user.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={user.imageUrl}
            alt={user.name || "User"}
            className="h-6 w-6 rounded-full object-cover"
          />
        ) : (
          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-[11px] font-medium text-white">
            {(user.name?.[0] ?? user.email?.[0] ?? "U").toUpperCase()}
          </div>
        )}
        <ChevronDown className="h-3 w-3 text-white/50" />
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-56 rounded-xl border border-white/10 bg-[#121212] p-1.5 shadow-xl">
          <div className="border-b border-white/8 px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-xs font-medium text-white">
                {user.name || "User"}
              </p>
              <span className="inline-flex items-center gap-1 rounded-full border border-blue-500/20 bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-medium text-blue-400">
                <Sparkles className="h-2.5 w-2.5" />
                {planLabel}
              </span>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-white/40">
              {user.email}
            </p>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={loading}
            className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-white/65 transition-colors hover:bg-white/8 hover:text-white disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            {loading ? "Signing out..." : "Sign out"}
          </button>
        </div>
      )}
    </div>
  );
}
