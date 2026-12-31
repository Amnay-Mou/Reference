import { NextRequest, NextResponse } from "next/server";
import { validateBackup } from "@/lib/backup-service";
import { requireApiAuth } from "@/lib/api-auth";

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const contentType = req.headers.get("content-type") || "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file") as File | null;

      if (!file) {
        return NextResponse.json(
          { success: false, error: "No backup file uploaded." },
          { status: 400 }
        );
      }

      const fileBuffer = Buffer.from(await file.arrayBuffer());
      const fileName = file.name.toLowerCase();

      if (fileName.endsWith(".zip")) {
        const validation = await validateBackup(null, fileBuffer);
        return NextResponse.json({ success: true, validation });
      } else if (fileName.endsWith(".json")) {
        const jsonText = fileBuffer.toString("utf-8");
        const validation = await validateBackup(jsonText);
        return NextResponse.json({ success: true, validation });
      } else {
        return NextResponse.json(
          {
            success: false,
            error: "Unsupported file type. Please upload a .json or .zip backup file.",
          },
          { status: 400 }
        );
      }
    }

    // JSON payload
    const body = await req.json();
    const payload = body.backupData || body;
    const validation = await validateBackup(payload);

    return NextResponse.json({ success: true, validation });
  } catch (error: any) {
    console.error("POST /api/backup/validate error:", error);
    return NextResponse.json(
      { success: false, error: `Validation error: ${error.message}` },
      { status: 400 }
    );
  }
}
