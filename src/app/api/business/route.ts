import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { readFile } from "fs/promises";
import path from "path";
import { requireApiAuth } from "@/lib/api-auth";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    let business = await prisma.business.findFirst();
    if (!business) {
      business = await prisma.business.create({
        data: {
          name: "Amnay all",
          plan: "Basic Plan",
          currency: "MAD",
        },
      });
    }

    let logoBase64: string | null = null;
    if (business.logoUrl) {
      try {
        const fullLogoPath = path.join(
          process.cwd(),
          "public",
          business.logoUrl.replace(/^\//, "")
        );
        const logoBuffer = await readFile(fullLogoPath);
        const ext = path.extname(fullLogoPath).toLowerCase();
        const mime = ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/png";
        logoBase64 = `data:${mime};base64,${logoBuffer.toString("base64")}`;
      } catch (err) {
        console.warn("Could not load business logo file for base64:", err);
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        ...business,
        logoBase64,
      },
    });
  } catch (error: any) {
    console.error("GET /api/business error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to retrieve business settings." },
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
      name,
      email,
      phone,
      address,
      city,
      country,
      taxId,
      currency,
      plan,
      logoUrl,
      bankDetails,
      taxLabel,
      invoicePrefix,
      quotePrefix,
      defaultTerms,
      defaultNotes,
      paymentDueDays,
    } = body;

    // Server-side validation
    if (!name || typeof name !== "string" || name.trim().length === 0) {
      return NextResponse.json(
        { success: false, error: "Business name is required." },
        { status: 400 }
      );
    }

    if (email && typeof email === "string" && email.trim() !== "") {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        return NextResponse.json(
          { success: false, error: "Invalid email format." },
          { status: 400 }
        );
      }
    }

    if (currency && typeof currency === "string") {
      const cleanCurrency = currency.trim().toUpperCase();
      if (cleanCurrency.length < 2 || cleanCurrency.length > 5) {
        return NextResponse.json(
          { success: false, error: "Currency code must be 2 to 5 characters (e.g. MAD, USD, EUR)." },
          { status: 400 }
        );
      }
    }

    let parsedDueDays: number | undefined = undefined;
    if (paymentDueDays !== undefined && paymentDueDays !== null) {
      const numDays = Number(paymentDueDays);
      if (isNaN(numDays) || numDays < 0 || numDays > 365) {
        return NextResponse.json(
          { success: false, error: "Payment due days must be an integer between 0 and 365." },
          { status: 400 }
        );
      }
      parsedDueDays = Math.round(numDays);
    }

    let business = await prisma.business.findFirst();
    const payload = {
      name: name.trim(),
      email: email && email.trim() !== "" ? email.trim() : null,
      phone: phone?.trim() || null,
      address: address?.trim() || null,
      city: city?.trim() || null,
      country: country?.trim() || "Morocco",
      taxId: taxId?.trim() || null,
      currency: currency ? currency.trim().toUpperCase() : "MAD",
      plan: plan || "Basic Plan",
      logoUrl: logoUrl !== undefined ? logoUrl : business?.logoUrl ?? null,
      bankDetails: bankDetails?.trim() || null,
      taxLabel: taxLabel?.trim() || "VAT",
      invoicePrefix: invoicePrefix?.trim() || "A",
      quotePrefix: quotePrefix?.trim() || "Q",
      defaultTerms: defaultTerms?.trim() || null,
      defaultNotes: defaultNotes?.trim() || null,
      paymentDueDays: parsedDueDays !== undefined ? parsedDueDays : 15,
    };

    if (!business) {
      business = await prisma.business.create({
        data: payload,
      });
    } else {
      business = await prisma.business.update({
        where: { id: business.id },
        data: payload,
      });
    }

    return NextResponse.json({ success: true, data: business });
  } catch (error: any) {
    console.error("PUT /api/business error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update business settings." },
      { status: 500 }
    );
  }
}
