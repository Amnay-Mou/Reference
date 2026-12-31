import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/api-auth";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const query = searchParams.get("q")?.trim();
    const status = searchParams.get("status")?.trim();

    let business = await prisma.business.findFirst();
    if (!business) {
      business = await prisma.business.create({
        data: { name: "Amnay all", plan: "Basic Plan" },
      });
    }

    // 1. Single vendor by ID
    if (id) {
      const vendor = await prisma.vendor.findUnique({
        where: { id },
        include: {
          expenses: {
            orderBy: { expenseDate: "desc" },
          },
          _count: {
            select: { expenses: true },
          },
        },
      });

      if (!vendor) {
        return NextResponse.json(
          { success: false, error: "Vendor not found." },
          { status: 404 }
        );
      }

      const totalSpent = vendor.expenses.reduce(
        (sum, e) => sum + (e.totalAmount || e.amount),
        0
      );

      return NextResponse.json({
        success: true,
        data: {
          ...vendor,
          totalSpent,
        },
      });
    }

    // 2. List vendors with search & status filter
    const whereClause: any = {
      businessId: business.id,
    };

    if (status && status !== "ALL") {
      whereClause.status = status;
    }

    if (query) {
      whereClause.OR = [
        { name: { contains: query } },
        { contactPerson: { contains: query } },
        { email: { contains: query } },
        { phone: { contains: query } },
        { category: { contains: query } },
        { city: { contains: query } },
        { taxId: { contains: query } },
      ];
    }

    const vendors = await prisma.vendor.findMany({
      where: whereClause,
      include: {
        expenses: {
          select: {
            id: true,
            amount: true,
            totalAmount: true,
            status: true,
          },
        },
        _count: {
          select: { expenses: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    // Compute aggregates per vendor
    const enrichedVendors = vendors.map((v) => {
      const totalSpent = v.expenses.reduce(
        (sum, e) => sum + (e.totalAmount || e.amount),
        0
      );
      return {
        ...v,
        totalSpent,
      };
    });

    return NextResponse.json({
      success: true,
      data: enrichedVendors,
      vendors: enrichedVendors,
    });
  } catch (error: any) {
    console.error("GET /api/vendors error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to fetch vendors." },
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
      category,
      country,
      city,
      address,
      currency,
      taxId,
      bankDetails,
      status,
      notes,
    } = body;

    // Server-side validation
    if (!name || typeof name !== "string" || name.trim().length === 0) {
      return NextResponse.json(
        { success: false, error: "Vendor or Supplier name is required." },
        { status: 400 }
      );
    }

    if (email && typeof email === "string" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return NextResponse.json(
        { success: false, error: "Please enter a valid email address." },
        { status: 400 }
      );
    }

    let business = await prisma.business.findFirst();
    if (!business) {
      business = await prisma.business.create({
        data: { name: "Amnay all", plan: "Basic Plan" },
      });
    }

    const vendor = await prisma.vendor.create({
      data: {
        businessId: business.id,
        name: name.trim(),
        contactPerson: contactPerson?.trim() || null,
        email: email?.trim() || null,
        phone: phone?.trim() || null,
        category: category?.trim() || "Other",
        country: country?.trim() || "Morocco",
        city: city?.trim() || null,
        address: address?.trim() || null,
        currency: currency?.trim() || business.currency || "MAD",
        taxId: taxId?.trim() || null,
        bankDetails: bankDetails?.trim() || null,
        status: status || "Active",
        notes: notes?.trim() || null,
      },
    });

    return NextResponse.json({ success: true, data: vendor }, { status: 201 });
  } catch (error: any) {
    console.error("POST /api/vendors error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to create vendor." },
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
      category,
      country,
      city,
      address,
      currency,
      taxId,
      bankDetails,
      status,
      notes,
    } = body;

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Vendor ID is required for update." },
        { status: 400 }
      );
    }

    if (!name || typeof name !== "string" || name.trim().length === 0) {
      return NextResponse.json(
        { success: false, error: "Vendor name cannot be empty." },
        { status: 400 }
      );
    }

    if (email && typeof email === "string" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return NextResponse.json(
        { success: false, error: "Please enter a valid email address." },
        { status: 400 }
      );
    }

    const existing = await prisma.vendor.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Vendor not found." },
        { status: 404 }
      );
    }

    const updated = await prisma.vendor.update({
      where: { id },
      data: {
        name: name.trim(),
        contactPerson: contactPerson?.trim() || null,
        email: email?.trim() || null,
        phone: phone?.trim() || null,
        category: category?.trim() || existing.category,
        country: country?.trim() || existing.country,
        city: city?.trim() || null,
        address: address?.trim() || null,
        currency: currency?.trim() || existing.currency,
        taxId: taxId?.trim() || null,
        bankDetails: bankDetails?.trim() || null,
        status: status || existing.status,
        notes: notes?.trim() || null,
      },
    });

    // Also update vendorName in linked expenses if name changed
    if (existing.name !== name.trim()) {
      await prisma.expense.updateMany({
        where: { vendorId: id },
        data: { vendorName: name.trim() },
      });
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    console.error("PUT /api/vendors error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to update vendor." },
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
        { success: false, error: "Vendor ID is required." },
        { status: 400 }
      );
    }

    const vendor = await prisma.vendor.findUnique({ where: { id } });
    if (!vendor) {
      return NextResponse.json(
        { success: false, error: "Vendor not found." },
        { status: 404 }
      );
    }

    // Preserve expense history: ensure vendorName is set before detaching
    await prisma.expense.updateMany({
      where: { vendorId: id },
      data: {
        vendorName: vendor.name,
        vendorId: null,
      },
    });

    await prisma.vendor.delete({ where: { id } });

    return NextResponse.json({
      success: true,
      message: `Vendor ${vendor.name} deleted successfully.`,
    });
  } catch (error: any) {
    console.error("DELETE /api/vendors error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to delete vendor." },
      { status: 500 }
    );
  }
}
