import React from "react";
import Link from "next/link";
import { ArrowUpRight, TrendingUp } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

interface KPICardProps {
  title: string;
  amount: string;
  currency?: string;
  subtitle?: string;
  actionLabel?: string;
  actionHref?: string;
  trendText?: string;
  icon?: React.ReactNode;
}

export function KPICard({
  title,
  amount,
  currency = "MAD",
  subtitle,
  actionLabel,
  actionHref,
  trendText,
  icon,
}: KPICardProps) {
  return (
    <Card hoverEffect className="p-5 flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-text-secondary">{title}</span>
          {icon && <div className="text-brand-primary/80">{icon}</div>}
        </div>

        <div className="mt-3 flex items-baseline gap-2">
          <span className="text-xs font-semibold text-text-muted">{currency}</span>
          <span className="text-2xl font-bold tracking-tight text-text-primary">
            {amount}
          </span>
        </div>

        {subtitle && (
          <p className="mt-1 text-xs text-text-secondary">{subtitle}</p>
        )}

        {trendText && (
          <div className="mt-2 flex items-center gap-1 text-[11px] text-emerald-600 font-medium">
            <TrendingUp className="w-3.5 h-3.5" />
            <span>{trendText}</span>
          </div>
        )}
      </div>

      {actionLabel && actionHref && (
        <div className="mt-4 pt-3 border-t border-border-light">
          <Link href={actionHref}>
            <Button
              variant="outline"
              size="sm"
              className="w-full justify-between text-xs font-medium"
            >
              <span>{actionLabel}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Button>
          </Link>
        </div>
      )}
    </Card>
  );
}
