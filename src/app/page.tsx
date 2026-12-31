import React from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { SESSION_COOKIE_NAME } from "@/lib/session-cookie";
import {
  FileText,
  DollarSign,
  CreditCard,
  FileCheck2,
  Plus,
  RefreshCw,
  Users,
  Building,
  ArrowRight,
} from "lucide-react";
import { KPICard } from "@/components/dashboard/KPICard";
import { GettingStarted } from "@/components/dashboard/GettingStarted";
import { QuickActions } from "@/components/dashboard/QuickActions";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const user = await getCurrentUser(rawToken);
  if (!user) {
    redirect("/login");
  }

  // Query real data from SQLite
  let business = await prisma.business.findFirst();
  if (!business) {
    business = await prisma.business.create({
      data: { name: "Amnay all", plan: "Basic Plan", currency: "MAD" },
    });
  }

  const [invoices, expenses, quotations, clientsCount] = await Promise.all([
    prisma.invoice.findMany({
      include: { client: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.expense.findMany({
      orderBy: { createdAt: "desc" },
    }),
    prisma.quotation.findMany({
      orderBy: { createdAt: "desc" },
    }),
    prisma.client.count(),
  ]);

  const currency = business.currency || "MAD";

  // Financial calculations
  const receivablesTotal = invoices
    .filter((i) => i.status !== "Paid" && i.status !== "Cancelled")
    .reduce((sum, i) => sum + Math.max(0, i.total - (i.paidAmount || 0)), 0);

  const spendsTotal = expenses.reduce((sum, e) => sum + (e.totalAmount || e.amount), 0);

  const activeInvoicesCount = invoices.filter((i) => i.status !== "Cancelled").length;
  const openQuotesCount = quotations.filter((q) => q.status !== "Converted").length;

  const initialSetupProgress: Record<string, boolean> = {
    profile: Boolean(business.name && business.taxId && business.address),
    bank: true, // configured default
    client: clientsCount > 0,
    invoice: invoices.length > 0,
    spend: expenses.length > 0,
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Welcome Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-text-primary">
              {business.name} — Dashboard
            </h1>
            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              {business.plan} Active
            </span>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Connected to local SQLite database (`dev.db`). Real-time metrics and document tracking.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link href="/clients">
            <Button variant="secondary" size="sm">
              <Users className="w-3.5 h-3.5 mr-1 text-text-secondary" />
              <span>{clientsCount} Clients</span>
            </Button>
          </Link>

          <Link href="/invoices/new">
            <Button size="sm">
              <Plus className="w-4 h-4 mr-1" />
              <span>Create New Invoice</span>
            </Button>
          </Link>
        </div>
      </div>

      {/* Real-time KPI Cards Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KPICard
          title="Total Receivables"
          amount={receivablesTotal.toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
          currency={currency}
          subtitle="Outstanding from client invoices"
          actionLabel="Send an invoice"
          actionHref="/invoices/new"
          trendText="Real database query"
          icon={<DollarSign className="w-4 h-4" />}
        />

        <KPICard
          title="Total Spends & Expenses"
          amount={spendsTotal.toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
          currency={currency}
          subtitle="Recorded vendor expenditures"
          actionLabel="Record a spend"
          actionHref="/expenditures"
          trendText="Real database query"
          icon={<CreditCard className="w-4 h-4" />}
        />

        <KPICard
          title="Active Invoices"
          amount={String(activeInvoicesCount)}
          currency="DOCS"
          subtitle="Invoices in active workflow"
          actionLabel="View all invoices"
          actionHref="/invoices"
          icon={<FileText className="w-4 h-4" />}
        />

        <KPICard
          title="Open Quotations"
          amount={String(openQuotesCount)}
          currency="QUOTES"
          subtitle="Estimates awaiting client approval"
          actionLabel="Create a quotation"
          actionHref="/quotations"
          icon={<FileCheck2 className="w-4 h-4" />}
        />
      </div>

      {/* Getting Started Section */}
      <GettingStarted initialCompleted={initialSetupProgress} />

      {/* Quick Actions & Workflows */}
      <QuickActions />

      {/* Recent Activity Table (Real Database Records) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-text-primary">
            Recent Business Activity
          </h2>
          <span className="text-xs text-text-secondary">
            Latest invoices and recorded expenses from database
          </span>
        </div>

        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-subtle border-b border-border-neutral text-text-secondary font-medium">
                <tr>
                  <th className="p-3">Document Type</th>
                  <th className="p-3">Reference No.</th>
                  <th className="p-3">Client / Vendor</th>
                  <th className="p-3">Date</th>
                  <th className="p-3 text-right">Amount</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-light">
                {invoices.length === 0 && expenses.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-text-muted">
                      No recent transactions recorded.
                    </td>
                  </tr>
                ) : (
                  <>
                    {invoices.slice(0, 3).map((inv) => (
                      <tr key={inv.id} className="hover:bg-surface-subtle/50 transition-colors">
                        <td className="p-3">
                          <span className="inline-flex items-center gap-1 font-medium text-brand-primary">
                            <FileText className="w-3.5 h-3.5" />
                            <span>Invoice</span>
                          </span>
                        </td>
                        <td className="p-3 font-semibold text-text-primary">
                          {inv.invoiceNumber}
                        </td>
                        <td className="p-3 text-text-primary font-medium">
                          {inv.client.name}
                        </td>
                        <td className="p-3 text-text-secondary">
                          {new Date(inv.invoiceDate).toLocaleDateString()}
                        </td>
                        <td className="p-3 text-right font-bold text-text-primary">
                          {inv.currency} {inv.total.toLocaleString()}
                        </td>
                        <td className="p-3">
                          <Badge
                            variant={
                              inv.status === "Paid"
                                ? "success"
                                : inv.status === "Sent"
                                ? "info"
                                : "default"
                            }
                          >
                            {inv.status}
                          </Badge>
                        </td>
                        <td className="p-3 text-right">
                          <Link href="/invoices">
                            <Button variant="ghost" size="sm" className="text-xs">
                              View
                            </Button>
                          </Link>
                        </td>
                      </tr>
                    ))}

                    {expenses.slice(0, 2).map((exp) => (
                      <tr key={exp.id} className="hover:bg-surface-subtle/50 transition-colors">
                        <td className="p-3">
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>Expense</span>
                          </span>
                        </td>
                        <td className="p-3 font-semibold text-text-primary">
                          {exp.expenseNumber || "EXP"}
                        </td>
                        <td className="p-3 text-text-primary">
                          {exp.vendorName || exp.category}
                        </td>
                        <td className="p-3 text-text-secondary">
                          {new Date(exp.expenseDate).toLocaleDateString()}
                        </td>
                        <td className="p-3 text-right font-bold text-text-primary">
                          {exp.currency}{" "}
                          {(exp.totalAmount || exp.amount).toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                          })}
                        </td>
                        <td className="p-3">
                          <Badge variant="neutral">{exp.paymentMode}</Badge>
                        </td>
                        <td className="p-3 text-right">
                          <Link href="/expenditures">
                            <Button variant="ghost" size="sm" className="text-xs">
                              View
                            </Button>
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}
