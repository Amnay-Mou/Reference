"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  ReceiptText,
  CreditCard,
  BookOpen,
  Target,
  Package,
  Settings,
  ChevronDown,
  ChevronRight,
  UserPlus,
  HelpCircle,
  Sparkles,
  Lock,
} from "lucide-react";
import { navigationConfig, NavGroup } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/Badge";

// Icon mapping
const iconMap: Record<string, React.ElementType> = {
  LayoutDashboard,
  Users,
  ReceiptText,
  CreditCard,
  BookOpen,
  Target,
  Package,
  Settings,
};

interface SidebarProps {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export function Sidebar({
  collapsed = false,
  onToggleCollapse,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const pathname = usePathname();

  // Track expanded accordion states
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    navigationConfig.forEach((group) => {
      // expand if active or defaultExpanded
      const isChildActive = group.items?.some((sub) => pathname.startsWith(sub.href));
      initial[group.id] = isChildActive || Boolean(group.defaultExpanded);
    });
    return initial;
  });

  const toggleGroup = (id: string) => {
    setExpandedGroups((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const [businessInfo, setBusinessInfo] = useState<{
    name: string;
    plan: string;
    logoUrl?: string | null;
  }>({
    name: "Amnay all",
    plan: "Basic Plan",
  });

  useEffect(() => {
    fetch("/api/business")
      .then((res) => res.json())
      .then((json) => {
        if (json.success && json.data) {
          setBusinessInfo({
            name: json.data.name || "Amnay all",
            plan: json.data.plan || "Basic Plan",
            logoUrl: json.data.logoUrl || null,
          });
        }
      })
      .catch(() => {});
  }, [pathname]);

  return (
    <>
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={cn(
          "fixed top-14 bottom-0 left-0 z-40 flex flex-col bg-white border-r border-border-neutral transition-all duration-200 select-none",
          collapsed ? "w-16" : "w-64",
          mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        )}
      >
        {/* Workspace Brand Summary Card */}
        <div className="p-3 border-b border-border-light">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-brand-light text-brand-primary font-bold flex items-center justify-center shrink-0 border border-brand-primary/20 overflow-hidden">
              {businessInfo.logoUrl ? (
                <img src={businessInfo.logoUrl} alt="Logo" className="w-full h-full object-contain" />
              ) : (
                (businessInfo.name?.charAt(0) || "A").toUpperCase()
              )}
            </div>
            {!collapsed && (
              <div className="flex flex-col min-w-0">
                <span className="text-sm font-semibold text-text-primary truncate">
                  {businessInfo.name || "Amnay all"}
                </span>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="text-[11px] font-medium text-text-secondary">
                    {businessInfo.plan || "Basic Plan"}
                  </span>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Scrollable Navigation Items */}
        <div className="flex-1 overflow-y-auto py-2 px-2 space-y-1">
          {navigationConfig.map((group) => {
            const Icon = iconMap[group.iconName] || LayoutDashboard;
            const isGroupExpanded = expandedGroups[group.id];
            const isDirectActive = group.href && pathname === group.href;
            const isChildActive = group.items?.some((sub) => pathname.startsWith(sub.href));
            const isActive = isDirectActive || isChildActive;

            // Direct link item (No sub-items)
            if (!group.items || group.items.length === 0) {
              return (
                <Link
                  key={group.id}
                  href={group.href || "#"}
                  onClick={onCloseMobile}
                  className={cn(
                    "flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors",
                    isActive
                      ? "bg-brand-light text-brand-primary font-semibold"
                      : "text-text-primary hover:bg-surface-subtle"
                  )}
                  title={collapsed ? group.name : undefined}
                >
                  <Icon
                    className={cn(
                      "w-4 h-4 shrink-0",
                      isActive ? "text-brand-primary" : "text-text-secondary"
                    )}
                  />
                  {!collapsed && <span className="truncate">{group.name}</span>}
                </Link>
              );
            }

            // Collapsible accordion group
            return (
              <div key={group.id} className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  className={cn(
                    "w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors",
                    isActive
                      ? "text-brand-primary font-semibold bg-brand-light/40"
                      : "text-text-primary hover:bg-surface-subtle"
                  )}
                  title={collapsed ? group.name : undefined}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon
                      className={cn(
                        "w-4 h-4 shrink-0",
                        isActive ? "text-brand-primary" : "text-text-secondary"
                      )}
                    />
                    {!collapsed && (
                      <span className="truncate text-left">{group.name}</span>
                    )}
                  </div>

                  {!collapsed && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {group.badge && (
                        <Badge
                          variant={group.badge === "Trial" ? "trial" : "default"}
                          className="text-[10px] py-0 px-1.5"
                        >
                          {group.badge}
                        </Badge>
                      )}
                      {isGroupExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5 text-text-muted" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-text-muted" />
                      )}
                    </div>
                  )}
                </button>

                {/* Submenu links */}
                {!collapsed && isGroupExpanded && (
                  <div className="ml-7 pl-2 border-l border-border-neutral space-y-0.5 pt-0.5">
                    {group.items.map((sub) => {
                      const isSubActive = pathname === sub.href;
                      return (
                        <Link
                          key={sub.href}
                          href={sub.href}
                          onClick={onCloseMobile}
                          className={cn(
                            "flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs transition-colors",
                            isSubActive
                              ? "bg-brand-light text-brand-primary font-semibold"
                              : "text-text-secondary hover:text-text-primary hover:bg-surface-subtle"
                          )}
                        >
                          <span className="truncate">{sub.name}</span>
                          {sub.isGated && (
                            <Lock className="w-3 h-3 text-amber-500/70 shrink-0 ml-1" />
                          )}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Sidebar Footer Actions */}
        {!collapsed && (
          <div className="p-3 border-t border-border-light space-y-2 bg-surface-subtle/40">
            <Link
              href="/settings"
              onClick={onCloseMobile}
              className="flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-text-primary rounded-lg border border-border-neutral hover:bg-white bg-white transition-all shadow-sm"
            >
              <UserPlus className="w-4 h-4 text-brand-primary" />
              <span>Invite Team Members</span>
            </Link>

            <div className="flex items-center justify-between px-2 pt-1 text-[11px] text-text-muted">
              <span className="flex items-center gap-1">
                <HelpCircle className="w-3.5 h-3.5" />
                <span>Help & Support</span>
              </span>
              <span className="text-[10px] text-brand-primary hover:underline cursor-pointer">
                v1.0 Local
              </span>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
