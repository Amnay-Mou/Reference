import React from "react";
import Link from "next/link";
import {
  FilePlus,
  Receipt,
  FileSpreadsheet,
  UserPlus,
  ArrowRight,
  Sparkles,
  Video,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

export function QuickActions() {
  const actions = [
    {
      title: "New Invoices",
      description: "Bill your clients in a few clicks with customized templates.",
      cta: "Create an invoice",
      href: "/invoices/new",
      icon: FilePlus,
      color: "bg-purple-100 text-purple-700",
    },
    {
      title: "Quotation & Estimates",
      description: "Send estimates and turn them into invoices when accepted.",
      cta: "Create a quotation",
      href: "/quotations/new",
      icon: FileSpreadsheet,
      color: "bg-blue-100 text-blue-700",
    },
    {
      title: "Spends & Expenses",
      description: "Start tracking what you pay out to vendors and contractors.",
      cta: "Record a spend",
      href: "/expenditures?recordNew=true",
      icon: Receipt,
      color: "bg-emerald-100 text-emerald-700",
    },
    {
      title: "Clients & Leads",
      description: "Manage client accounts, billing addresses, and payment history.",
      cta: "Add a client",
      href: "/clients",
      icon: UserPlus,
      color: "bg-amber-100 text-amber-700",
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-text-primary">
          Quick Actions & Workflows
        </h2>
        <span className="text-xs text-text-secondary">
          Effortlessly create and share documents
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {actions.map((act) => {
          const Icon = act.icon;
          return (
            <Card
              key={act.title}
              hoverEffect
              className="p-4 flex flex-col justify-between group"
            >
              <div>
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center mb-3 ${act.color}`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-semibold text-text-primary group-hover:text-brand-primary transition-colors">
                  {act.title}
                </h3>
                <p className="text-xs text-text-secondary mt-1 leading-relaxed">
                  {act.description}
                </p>
              </div>

              <div className="mt-4 pt-3 border-t border-border-light">
                <Link href={act.href}>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full justify-between text-xs"
                  >
                    <span>{act.cta}</span>
                    <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                  </Button>
                </Link>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Promotional Banner matching Refrens demo & trial */}
      <div className="p-4 rounded-lg bg-gradient-to-r from-brand-primary to-brand-topbar text-white flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5 text-amber-300" />
          </div>
          <div>
            <h4 className="text-sm font-bold">
              Effortlessly scale your business operations
            </h4>
            <p className="text-xs text-white/80 mt-0.5">
              Send invoices via WhatsApp & Email, track payments in real time, and download financial reports.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="ghost"
            className="text-white hover:bg-white/10 text-xs border border-white/20"
          >
            <Video className="w-3.5 h-3.5 mr-1.5" />
            <span>See Demo Video</span>
          </Button>
          <Button
            size="sm"
            variant="accent"
            className="text-xs font-semibold"
          >
            <span>Book A Demo</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
