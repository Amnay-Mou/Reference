import { NextRequest, NextResponse } from "next/server";
import { writeFile, mkdir } from "fs/promises";
import path from "path";
import { requireApiAuth } from "@/lib/api-auth";

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json(
        { success: false, error: "No file provided." },
        { status: 400 }
      );
    }

    // 10MB limit
    const MAX_SIZE = 10 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      return NextResponse.json(
        { success: false, error: "File size exceeds 10MB limit." },
        { status: 400 }
      );
    }

    // Allowed mime types: images and PDF
    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif",
      "image/svg+xml",
      "application/pdf",
    ];

    if (!allowedTypes.includes(file.type)) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid file type. Only JPG, PNG, WEBP, GIF, SVG, and PDF files are supported.",
        },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    // Ensure uploads directory exists
    const uploadDir = path.join(process.cwd(), "public", "uploads", "receipts");
    await mkdir(uploadDir, { recursive: true });

    // Sanitize extension
    const originalExt = path.extname(file.name).toLowerCase() || (file.type === "application/pdf" ? ".pdf" : ".png");
    const safeExt = [".jpg", ".jpeg", ".png", ".webp", ".gif", ".svg", ".pdf"].includes(originalExt)
      ? originalExt
      : ".bin";

    const uniqueName = `receipt_${Date.now()}_${Math.random().toString(36).substring(2, 9)}${safeExt}`;
    const filePath = path.join(uploadDir, uniqueName);

    await writeFile(filePath, buffer);

    const fileUrl = `/uploads/receipts/${uniqueName}`;

    return NextResponse.json({
      success: true,
      url: fileUrl,
      fileName: file.name,
      size: file.size,
      mimeType: file.type,
    });
  } catch (error: any) {
    console.error("POST /api/expenses/upload error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to upload receipt file." },
      { status: 500 }
    );
  }
}
