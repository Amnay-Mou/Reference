import React from "react";
import Link from "next/link";
import {
  FileText,
  Plus,
  Download,
  Filter,
  Search,
  Lock,
  ArrowRight,
  Layers,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";

interface PlaceholderPageProps {
  title: string;
  category: string;
  description: string;
  primaryActionLabel?: string;
  primaryActionHref?: string;
  tableHeaders?: string[];
  roadmapPhase: string;
  isGated?: boolean;
}

export function PlaceholderPage({
  title,
  category,
  description,
  primaryActionLabel,
  primaryActionHref,
  tableHeaders = ["Document No.", "Date", "Party Name", "Amount", "Currency", "Status"],
  roadmapPhase,
  isGated = false,
}: PlaceholderPageProps) {
  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-text-secondary mb-1">
            <Link href="/" className="hover:text-brand-primary">
              Dashboard
            </Link>
            <span>/</span>
            <span>{category}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl md:text-2xl font-bold text-text-primary tracking-tight">
              {title}
            </h1>
            {isGated && (
              <Badge variant="trial" className="flex items-center gap-1">
                <Lock className="w-3 h-3 text-amber-600" />
                <span>Premium Tier</span>
              </Badge>
            )}
          </div>
          <p className="text-xs text-text-secondary mt-1">{description}</p>
        </div>

        {/* Primary Action Button */}
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm">
            <Download className="w-3.5 h-3.5 mr-1 text-text-secondary" />
            <span>Download CSV</span>
          </Button>

          {primaryActionLabel && (
            primaryActionHref ? (
              <Link href={primaryActionHref}>
                <Button size="sm">
                  <Plus className="w-4 h-4 mr-1" />
                  <span>{primaryActionLabel}</span>
                </Button>
              </Link>
            ) : (
              <Button size="sm">
                <Plus className="w-4 h-4 mr-1" />
                <span>{primaryActionLabel}</span>
              </Button>
            )
          )}
        </div>
      </div>

      {/* Filter and Search Bar */}
      <Card className="p-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-text-muted absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder={`Search ${title.toLowerCase()}...`}
              className="w-full h-9 pl-9 pr-3 text-xs bg-surface-subtle border border-border-neutral rounded-lg focus:outline-none focus:border-brand-primary"
            />
          </div>

          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" className="text-xs">
              <Filter className="w-3.5 h-3.5 mr-1" />
              <span>Filters</span>
            </Button>
            <div className="flex items-center gap-1 text-xs text-text-muted px-2 py-1 bg-surface-subtle rounded-md border border-border-light">
              <span>Status:</span>
              <span className="font-medium text-text-primary">All</span>
            </div>
          </div>
        </div>
      </Card>

      {/* Table Mockup / State */}
      <Card className="overflow-hidden">
        {/* Table Header */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-subtle border-b border-border-neutral text-text-secondary font-medium">
              <tr>
                <th className="p-3 w-8">
                  <input type="checkbox" className="rounded border-border-neutral text-brand-primary" />
                </th>
                {tableHeaders.map((head, idx) => (
                  <th key={idx} className="p-3 whitespace-nowrap">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {/* Empty state informative row */}
              <tr>
                <td colSpan={tableHeaders.length + 1} className="p-12 text-center">
                  <div className="max-w-md mx-auto space-y-3">
                    <div className="w-12 h-12 rounded-full bg-brand-light text-brand-primary flex items-center justify-center mx-auto">
                      <Layers className="w-6 h-6" />
                    </div>
                    <h3 className="text-sm font-bold text-text-primary">
                      {isGated ? "Feature Gated by Plan" : `No ${title} Records Found`}
                    </h3>
                    <p className="text-xs text-text-secondary leading-relaxed">
                      {isGated
                        ? "This module was observed as gated behind the Premium trial paywall in the reference workspace. Full architecture support will be implemented in future phases."
                        : `This view is part of ${roadmapPhase}. Interactive data management and local storage integration will be activated in upcoming phases.`}
                    </p>
                    <div className="pt-2 flex items-center justify-center gap-2">
                      <Badge variant="brand">{roadmapPhase}</Badge>
                      <Link href="/">
                        <Button variant="outline" size="sm" className="text-xs">
                          <span>Return to Dashboard</span>
                          <ArrowRight className="w-3.5 h-3.5 ml-1" />
                        </Button>
                      </Link>
                    </div>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
