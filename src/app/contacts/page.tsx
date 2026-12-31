import React from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { SESSION_COOKIE_NAME } from "@/lib/session-cookie";
import { Users, Plus, Download, Search, Mail, Phone, Building } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function ContactsPage() {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const user = await getCurrentUser(rawToken);
  if (!user) {
    redirect("/login?next=%2Fcontacts");
  }

  const clients = await prisma.client.findMany({
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-text-secondary mb-1">
            <Link href="/" className="hover:text-brand-primary">
              Dashboard
            </Link>
            <span>/</span>
            <span>Contacts</span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl md:text-2xl font-bold text-text-primary tracking-tight">
              Contacts Directory
            </h1>
            <Badge variant="brand">{clients.length} Contacts</Badge>
          </div>
          <p className="text-xs text-text-secondary mt-1">
            Consolidated directory of all clients, prospects, vendor representatives, and stakeholders.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link href="/clients">
            <Button size="sm">
              <Plus className="w-4 h-4 mr-1" />
              <span>Manage & Add Clients</span>
            </Button>
          </Link>
        </div>
      </div>

      {/* Directory Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-subtle border-b border-border-neutral text-text-secondary font-medium">
              <tr>
                <th className="p-3">Organization</th>
                <th className="p-3">Contact Person</th>
                <th className="p-3">Role / Industry</th>
                <th className="p-3">Email</th>
                <th className="p-3">Phone</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {clients.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-12 text-center text-text-muted">
                    No contacts recorded yet.
                  </td>
                </tr>
              ) : (
                clients.map((c) => (
                  <tr key={c.id} className="hover:bg-surface-subtle/50 transition-colors">
                    <td className="p-3">
                      <div className="flex items-center gap-2 font-semibold text-text-primary">
                        <Building className="w-3.5 h-3.5 text-brand-primary" />
                        <span>{c.name}</span>
                      </div>
                    </td>
                    <td className="p-3 text-text-primary font-medium">
                      {c.contactPerson || "Primary Representative"}
                    </td>
                    <td className="p-3 text-text-secondary">
                      {c.industry || "General"}
                    </td>
                    <td className="p-3 text-text-secondary">
                      {c.email || "—"}
                    </td>
                    <td className="p-3 text-text-secondary">
                      {c.phone || "—"}
                    </td>
                    <td className="p-3">
                      <Badge
                        variant={
                          c.status === "Active"
                            ? "success"
                            : c.status === "Lead"
                            ? "warning"
                            : "neutral"
                        }
                      >
                        {c.status}
                      </Badge>
                    </td>
                    <td className="p-3 text-right">
                      <Link href="/clients">
                        <Button variant="ghost" size="sm" className="text-xs">
                          Edit
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
