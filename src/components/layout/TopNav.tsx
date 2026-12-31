"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  Bell,
  Menu,
  ChevronDown,
  Sparkles,
  UserCheck,
  CheckCircle2,
  ExternalLink,
  Shield,
  LogOut,
} from "lucide-react";
import { Button } from "@/components/ui/Button";

interface TopNavProps {
  onToggleSidebar?: () => void;
}

export function TopNav({ onToggleSidebar }: TopNavProps) {
  const router = useRouter();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [currentUser, setCurrentUser] = useState<{
    name: string;
    email: string;
    role: string;
  } | null>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success && data.user) {
          setCurrentUser(data.user);
        }
      })
      .catch(() => {});
  }, []);

  const handleLogout = async () => {
    setAccountMenuOpen(false);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.replace("/login");
      router.refresh();
    }
  };

  // Keyboard shortcut listener for Ctrl+K / Cmd+K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        const searchInput = document.getElementById("global-search-input");
        searchInput?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <header className="sticky top-0 z-40 w-full bg-brand-topbar text-white shadow-md">
      <div className="flex h-14 items-center justify-between px-3 md:px-5">
        {/* Left Section: Mobile Menu + Search */}
        <div className="flex items-center gap-3 flex-1 max-w-xl">
          <button
            onClick={onToggleSidebar}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 lg:hidden transition-colors"
            aria-label="Toggle navigation"
          >
            <Menu className="w-5 h-5" />
          </button>

          {/* Search Bar */}
          <div className="relative flex-1 max-w-md">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-white/60">
              <Search className="w-4 h-4" />
            </div>
            <input
              id="global-search-input"
              type="text"
              placeholder="Search… (Ctrl K)"
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              className="w-full h-9 pl-9 pr-14 text-sm bg-white/15 text-white placeholder-white/60 rounded-lg border border-white/15 focus:outline-none focus:bg-white/20 focus:border-white/30 transition-all"
            />
            <div className="absolute inset-y-0 right-0 pr-2.5 flex items-center pointer-events-none">
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-semibold text-white/70 bg-white/10 rounded border border-white/20">
                Ctrl K
              </kbd>
            </div>
          </div>
        </div>

        {/* Right Section: Badges, Actions, Profile */}
        <div className="flex items-center gap-2 md:gap-3">
          {/* Setup Progress */}
          <div className="hidden xl:flex items-center gap-1.5 px-3 py-1 bg-white/10 rounded-pill text-xs font-medium border border-white/15">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>0/5 Set up your business</span>
          </div>

          {/* Account Manager Badge */}
          <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 bg-white/10 hover:bg-white/15 rounded-lg text-xs cursor-pointer transition-colors border border-white/10">
            <UserCheck className="w-3.5 h-3.5 text-amber-300" />
            <div className="flex flex-col text-left leading-tight">
              <span className="font-medium text-[11px]">Meet Vivek</span>
              <span className="text-[9px] text-white/70">Account Manager</span>
            </div>
          </div>

          {/* Notifications / Changelog */}
          <button
            className="relative p-2 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors"
            title="Notifications"
          >
            <Bell className="w-4 h-4" />
            <span className="absolute top-1 right-1 w-4 h-4 bg-brand-accent text-white text-[10px] font-bold rounded-full flex items-center justify-center">
              10
            </span>
          </button>

          {/* Premium Trial CTA */}
          <Link href="/accounts/ledgers">
            <Button
              size="sm"
              variant="primary"
              className="hidden sm:inline-flex bg-brand-primary hover:bg-brand-hover text-white border border-white/20 shadow-sm"
            >
              <Sparkles className="w-3.5 h-3.5 mr-1 text-amber-300" />
              <span>Start Premium Trial</span>
            </Button>
          </Link>

          {/* User Profile / Workspace Dropdown */}
          <div className="relative">
            <button
              onClick={() => setAccountMenuOpen(!accountMenuOpen)}
              className="flex items-center gap-2 p-1.5 rounded-lg hover:bg-white/10 transition-colors text-left"
            >
              <div className="w-8 h-8 rounded-full bg-white text-brand-topbar font-bold text-xs flex items-center justify-center border border-white/30 shadow-sm">
                A
              </div>
              <div className="hidden md:block">
                <div className="text-xs font-semibold leading-none">Amnay all</div>
                <div className="text-[10px] text-white/70 mt-0.5">Basic Plan</div>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-white/70 hidden md:block" />
            </button>

            {/* Account Dropdown Menu */}
            {accountMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setAccountMenuOpen(false)}
                />
                <div className="absolute right-0 mt-2 w-64 rounded-lg bg-white text-text-primary shadow-dropdown border border-border-neutral py-2 z-50">
                  <div className="px-4 py-2 border-b border-border-light">
                    <p className="text-xs text-text-muted">
                      {currentUser ? currentUser.email : "Signed in workspace"}
                    </p>
                    <p className="text-sm font-semibold text-text-primary truncate">
                      {currentUser ? currentUser.name : "Amnay all"}
                    </p>
                    <span className="inline-block mt-1 px-2 py-0.5 text-[10px] font-medium bg-surface-subtle text-text-secondary rounded border border-border-light">
                      {currentUser ? currentUser.role : "Basic Plan"}
                    </span>
                  </div>

                  <div className="py-1">
                    <Link
                      href="/settings"
                      onClick={() => setAccountMenuOpen(false)}
                      className="flex items-center px-4 py-2 text-xs text-text-primary hover:bg-surface-subtle transition-colors"
                    >
                      Business Settings
                    </Link>
                    <Link
                      href="/profile"
                      onClick={() => setAccountMenuOpen(false)}
                      className="flex items-center px-4 py-2 text-xs text-text-primary hover:bg-surface-subtle transition-colors"
                    >
                      Company Profile
                    </Link>
                    <Link
                      href="/settings"
                      onClick={() => setAccountMenuOpen(false)}
                      className="flex items-center justify-between px-4 py-2 text-xs text-text-primary hover:bg-surface-subtle transition-colors"
                    >
                      <span>Manage Team Roles</span>
                      <Shield className="w-3.5 h-3.5 text-text-muted" />
                    </Link>
                  </div>

                  <div className="border-t border-border-light pt-1">
                    <Link
                      href="https://www.refrens.com"
                      target="_blank"
                      className="flex items-center justify-between px-4 py-2 text-xs text-text-secondary hover:bg-surface-subtle transition-colors"
                    >
                      <span>Reference Refrens</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full flex items-center justify-between px-4 py-2 text-xs text-red-600 hover:bg-red-50 transition-colors font-medium"
                    >
                      <span>Sign Out</span>
                      <LogOut className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
