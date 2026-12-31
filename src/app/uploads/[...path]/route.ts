import { NextRequest, NextResponse } from "next/server";
import { readFile, stat } from "fs/promises";
import path from "path";
import { requireApiAuth } from "@/lib/api-auth";

// MIME types dictionary for static file serving
const MIME_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
};

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { path: pathSegments } = await context.params;

    if (!pathSegments || pathSegments.length === 0) {
      return new NextResponse("File path required", { status: 400 });
    }

    // Security check: reject directory traversal attempts
    if (
      pathSegments.some(
        (segment) =>
          segment.includes("..") ||
          segment.includes("/") ||
          segment.includes("\\") ||
          segment.startsWith(".")
      )
    ) {
      return new NextResponse("Invalid file path", { status: 400 });
    }

    const uploadsBaseDir = path.resolve(process.cwd(), "public", "uploads");
    const filePath = path.resolve(uploadsBaseDir, ...pathSegments);

    // Verify filePath is strictly within uploadsBaseDir
    if (!filePath.startsWith(uploadsBaseDir)) {
      return new NextResponse("Forbidden", { status: 403 });
    }

    // Check if file exists on disk
    try {
      const fileStat = await stat(filePath);
      if (!fileStat.isFile()) {
        return new NextResponse("Not Found", { status: 404 });
      }
    } catch {
      return new NextResponse("Not Found", { status: 404 });
    }

    const fileBuffer = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    const filename = path.basename(filePath);

    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": fileBuffer.length.toString(),
        "Content-Disposition": `inline; filename="${filename}"`,
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      },
    });
  } catch (error: any) {
    console.error("GET /uploads/[...path] error:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
