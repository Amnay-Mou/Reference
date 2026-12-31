"use client";

import React, { useState } from "react";
import { usePathname } from "next/navigation";
import { TopNav } from "./TopNav";
import { Sidebar } from "./Sidebar";
import { cn } from "@/lib/utils";

interface AppShellProps {
  children: React.ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const pathname = usePathname();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (pathname === "/login" || pathname.startsWith("/login/")) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen bg-surface-canvas flex flex-col font-sans text-text-primary antialiased">
      {/* Fixed Topbar */}
      <TopNav onToggleSidebar={() => setMobileMenuOpen(!mobileMenuOpen)} />

      {/* Main Layout Area */}
      <div className="flex-1 flex w-full">
        {/* Sidebar */}
        <Sidebar
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        {/* Content Viewport */}
        <main
          className={cn(
            "flex-1 min-w-0 transition-all duration-200",
            sidebarCollapsed ? "lg:pl-16" : "lg:pl-64"
          )}
        >
          <div className="max-w-7xl mx-auto p-4 md:p-6 lg:p-8">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
