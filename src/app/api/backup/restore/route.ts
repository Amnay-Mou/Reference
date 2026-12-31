import { NextRequest, NextResponse } from "next/server";
import { validateBackup, restoreWorkspace } from "@/lib/backup-service";
import { requireApiAuth } from "@/lib/api-auth";

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const contentType = req.headers.get("content-type") || "";
    let backupData: any = null;
    let zipBuffer: Buffer | undefined = undefined;
    let confirm = false;
    let mode: "replace" | "merge" = "replace";
    let overwriteFiles = false;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      confirm = formData.get("confirm") === "true";
      mode = (formData.get("mode") as "replace" | "merge") || "replace";
      overwriteFiles = formData.get("overwriteFiles") === "true";

      const file = formData.get("file") as File | null;
      if (!file) {
        return NextResponse.json(
          { success: false, error: "No backup file provided for restore." },
          { status: 400 }
        );
      }

      const fileBuffer = Buffer.from(await file.arrayBuffer());
      const fileName = file.name.toLowerCase();

      if (fileName.endsWith(".zip")) {
        zipBuffer = fileBuffer;
        const validation = await validateBackup(null, zipBuffer);
        if (!validation.valid || !validation.payload) {
          return NextResponse.json(
            {
              success: false,
              error: `Validation failed: ${validation.errors.join("; ")}`,
            },
            { status: 400 }
          );
        }
        backupData = validation.payload;
      } else if (fileName.endsWith(".json")) {
        const jsonText = fileBuffer.toString("utf-8");
        const validation = await validateBackup(jsonText);
        if (!validation.valid || !validation.payload) {
          return NextResponse.json(
            {
              success: false,
              error: `Validation failed: ${validation.errors.join("; ")}`,
            },
            { status: 400 }
          );
        }
        backupData = validation.payload;
      } else {
        return NextResponse.json(
          { success: false, error: "Unsupported file format. Use .json or .zip." },
          { status: 400 }
        );
      }
    } else {
      const body = await req.json();
      confirm = body.confirm === true;
      mode = body.mode === "merge" ? "merge" : "replace";
      overwriteFiles = body.overwriteFiles === true;
      backupData = body.backupData || body.data;

      // Validate structure before executing restore
      const validation = await validateBackup(backupData);
      if (!validation.valid || !validation.payload) {
        return NextResponse.json(
          {
            success: false,
            error: `Validation failed: ${validation.errors.join("; ")}`,
          },
          { status: 400 }
        );
      }
      backupData = validation.payload;
    }

    // Safety gate: Require explicit confirmation
    if (!confirm) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Safety Check Failed: Explicit user confirmation is strictly required to restore workspace data.",
        },
        { status: 400 }
      );
    }

    const result = await restoreWorkspace(backupData, {
      confirm,
      mode,
      zipBuffer,
      overwriteFiles,
    });

    return NextResponse.json({
      message: "Workspace successfully restored from backup snapshot.",
      ...result,
    });
  } catch (error: any) {
    console.error("POST /api/backup/restore error:", error);
    return NextResponse.json(
      { success: false, error: `Restore failed: ${error.message}` },
      { status: 500 }
    );
  }
}
