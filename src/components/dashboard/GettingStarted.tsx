"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Circle,
  Building2,
  Landmark,
  UserPlus,
  FileText,
  Receipt,
  ArrowRight,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";

interface Step {
  id: string;
  title: string;
  description: string;
  href: string;
  icon: React.ElementType;
}

const steps: Step[] = [
  {
    id: "profile",
    title: "Set up your business profile",
    description: "Add business name, address, tax details, and company logo for invoices.",
    href: "/profile",
    icon: Building2,
  },
  {
    id: "bank",
    title: "Add your bank account",
    description: "Configure bank or payment accounts to accept client payments.",
    href: "/settings",
    icon: Landmark,
  },
  {
    id: "client",
    title: "Add your first client",
    description: "Create client contacts with billing and shipping address information.",
    href: "/clients",
    icon: UserPlus,
  },
  {
    id: "invoice",
    title: "Create your first invoice",
    description: "Generate professional invoices with line items, tax formulas, and PDF preview.",
    href: "/invoices/new",
    icon: FileText,
  },
  {
    id: "spend",
    title: "Record your first expense",
    description: "Keep track of business spends, vendor bills, and operational expenses.",
    href: "/expenditures",
    icon: Receipt,
  },
];

interface GettingStartedProps {
  initialCompleted?: Record<string, boolean>;
}

export function GettingStarted({ initialCompleted = {} }: GettingStartedProps) {
  const [completedSteps, setCompletedSteps] = useState<Record<string, boolean>>(initialCompleted);

  const toggleStep = (id: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setCompletedSteps((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const completedCount = steps.filter((s) => completedSteps[s.id]).length;
  const progressPercent = Math.round((completedCount / steps.length) * 100);

  return (
    <Card className="overflow-hidden border-brand-primary/20 bg-gradient-to-br from-white via-white to-brand-light/30">
      <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <CardTitle>Getting Started with Amnay all</CardTitle>
            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-brand-light text-brand-primary">
              {completedCount}/{steps.length} completed
            </span>
          </div>
          <CardDescription>
            Complete these 5 initial setup steps to tailor invoices and workflows to your business.
          </CardDescription>
        </div>

        {/* Progress bar */}
        <div className="w-full sm:w-48">
          <div className="flex justify-between text-xs font-medium text-text-secondary mb-1">
            <span>Progress</span>
            <span>{progressPercent}%</span>
          </div>
          <div className="h-2 w-full bg-border-light rounded-full overflow-hidden">
            <div
              className="h-full bg-brand-primary rounded-full transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {steps.map((step, idx) => {
          const isDone = Boolean(completedSteps[step.id]);
          const Icon = step.icon;

          return (
            <Link
              key={step.id}
              href={step.href}
              className={`p-3.5 rounded-lg border transition-all text-left flex flex-col justify-between group ${
                isDone
                  ? "bg-emerald-50/40 border-emerald-200"
                  : "bg-white border-border-neutral hover:border-brand-primary/40 hover:shadow-sm"
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div
                    className={`w-7 h-7 rounded-md flex items-center justify-center ${
                      isDone
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-brand-light text-brand-primary"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>

                  <button
                    type="button"
                    onClick={(e) => toggleStep(step.id, e)}
                    className="text-text-muted hover:text-brand-primary transition-colors"
                    title={isDone ? "Mark as incomplete" : "Mark as done"}
                  >
                    {isDone ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                    ) : (
                      <Circle className="w-5 h-5" />
                    )}
                  </button>
                </div>

                <div className="text-xs font-semibold text-text-primary group-hover:text-brand-primary transition-colors flex items-center gap-1.5">
                  <span>
                    {idx + 1}. {step.title}
                  </span>
                </div>
                <p className="text-[11px] text-text-secondary mt-1 leading-snug">
                  {step.description}
                </p>
              </div>

              <div className="mt-3 pt-2 border-t border-border-light flex items-center justify-between text-[11px] font-medium text-brand-primary">
                <span>Configure</span>
                <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </Link>
          );
        })}
      </CardContent>
    </Card>
  );
}
