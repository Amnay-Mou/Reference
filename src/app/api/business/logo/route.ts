import { NextRequest, NextResponse } from "next/server";
import { writeFile, mkdir } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";
import { requireApiAuth } from "@/lib/api-auth";

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json(
        { success: false, error: "No logo image provided." },
        { status: 400 }
      );
    }

    // 5MB limit for logos
    const MAX_SIZE = 5 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      return NextResponse.json(
        { success: false, error: "Logo file size exceeds 5MB limit." },
        { status: 400 }
      );
    }

    // Allowed mime types: PNG, JPEG, WEBP, SVG
    const allowedTypes = [
      "image/png",
      "image/jpeg",
      "image/jpg",
      "image/webp",
      "image/svg+xml",
    ];

    if (!allowedTypes.includes(file.type)) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid file format. Please upload a PNG or JPEG logo.",
        },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    // Ensure uploads directory exists
    const uploadDir = path.join(process.cwd(), "public", "uploads", "logos");
    await mkdir(uploadDir, { recursive: true });

    const originalExt = path.extname(file.name).toLowerCase() || (file.type === "image/png" ? ".png" : ".jpg");
    const safeExt = [".jpg", ".jpeg", ".png", ".webp", ".svg"].includes(originalExt)
      ? originalExt
      : ".png";

    const uniqueName = `logo_${Date.now()}_${Math.random().toString(36).substring(2, 9)}${safeExt}`;
    const filePath = path.join(uploadDir, uniqueName);

    await writeFile(filePath, buffer);

    const logoUrl = `/uploads/logos/${uniqueName}`;

    // Update Business profile
    let business = await prisma.business.findFirst();
    if (business) {
      await prisma.business.update({
        where: { id: business.id },
        data: { logoUrl },
      });
    } else {
      business = await prisma.business.create({
        data: {
          name: "Amnay all",
          plan: "Basic Plan",
          logoUrl,
        },
      });
    }

    return NextResponse.json({
      success: true,
      logoUrl,
      fileName: file.name,
      size: file.size,
    });
  } catch (error: any) {
    console.error("POST /api/business/logo error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to upload business logo." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const business = await prisma.business.findFirst();
    if (business) {
      await prisma.business.update({
        where: { id: business.id },
        data: { logoUrl: null },
      });
    }
    return NextResponse.json({ success: true, message: "Logo removed." });
  } catch (error: any) {
    console.error("DELETE /api/business/logo error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to remove logo." },
      { status: 500 }
    );
  }
}
