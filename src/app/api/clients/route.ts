import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/api-auth";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const query = searchParams.get("q")?.trim();

    let business = await prisma.business.findFirst();
    if (!business) {
      business = await prisma.business.create({
        data: { name: "Amnay all", plan: "Basic Plan" },
      });
    }

    const clients = await prisma.client.findMany({
      where: {
        businessId: business.id,
        ...(query
          ? {
              OR: [
                { name: { contains: query } },
                { contactPerson: { contains: query } },
                { email: { contains: query } },
                { phone: { contains: query } },
                { industry: { contains: query } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: "desc" },
      include: {
        _count: {
          select: { invoices: true, quotations: true },
        },
      },
    });

    return NextResponse.json({ success: true, data: clients });
  } catch (error: any) {
    console.error("GET /api/clients error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to fetch clients." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const {
      name,
      contactPerson,
      email,
      phone,
      industry,
      country,
      city,
      address,
      currency,
      taxId,
      status,
      notes,
    } = body;

    // Server-side validation
    if (!name || typeof name !== "string" || name.trim().length === 0) {
      return NextResponse.json(
        { success: false, error: "Client / Organization name is required." },
        { status: 400 }
      );
    }

    if (email && typeof email === "string" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { success: false, error: "Please provide a valid email address." },
        { status: 400 }
      );
    }

    let business = await prisma.business.findFirst();
    if (!business) {
      business = await prisma.business.create({
        data: { name: "Amnay all", plan: "Basic Plan" },
      });
    }

    const client = await prisma.client.create({
      data: {
        businessId: business.id,
        name: name.trim(),
        contactPerson: contactPerson?.trim() || null,
        email: email?.trim() || null,
        phone: phone?.trim() || null,
        industry: industry?.trim() || null,
        country: country?.trim() || "Morocco",
        city: city?.trim() || null,
        address: address?.trim() || null,
        currency: currency?.trim() || business.currency || "MAD",
        taxId: taxId?.trim() || null,
        status: status || "Active",
        notes: notes?.trim() || null,
      },
    });

    return NextResponse.json({ success: true, data: client }, { status: 201 });
  } catch (error: any) {
    console.error("POST /api/clients error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to create client." },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const {
      id,
      name,
      contactPerson,
      email,
      phone,
      industry,
      country,
      city,
      address,
      currency,
      taxId,
      status,
      notes,
    } = body;

    if (!id || typeof id !== "string") {
      return NextResponse.json(
        { success: false, error: "Client ID is required for updating." },
        { status: 400 }
      );
    }

    if (!name || typeof name !== "string" || name.trim().length === 0) {
      return NextResponse.json(
        { success: false, error: "Client / Organization name is required." },
        { status: 400 }
      );
    }

    if (email && typeof email === "string" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { success: false, error: "Please provide a valid email address." },
        { status: 400 }
      );
    }

    const existing = await prisma.client.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Client not found." },
        { status: 404 }
      );
    }

    const updated = await prisma.client.update({
      where: { id },
      data: {
        name: name.trim(),
        contactPerson: contactPerson?.trim() || null,
        email: email?.trim() || null,
        phone: phone?.trim() || null,
        industry: industry?.trim() || null,
        country: country?.trim() || "Morocco",
        city: city?.trim() || null,
        address: address?.trim() || null,
        currency: currency?.trim() || existing.currency,
        taxId: taxId?.trim() || null,
        status: status || existing.status,
        notes: notes?.trim() || null,
      },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    console.error("PUT /api/clients error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to update client." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Client ID is required." },
        { status: 400 }
      );
    }

    const existing = await prisma.client.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Client not found." },
        { status: 404 }
      );
    }

    await prisma.client.delete({ where: { id } });

    return NextResponse.json({ success: true, message: "Client deleted successfully." });
  } catch (error: any) {
    console.error("DELETE /api/clients error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to delete client." },
      { status: 500 }
    );
  }
}
