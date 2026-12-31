import { NextRequest, NextResponse } from "next/server";
import { getWorkspaceBackupData, generateWorkspaceZip } from "@/lib/backup-service";
import { requireApiAuth } from "@/lib/api-auth";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const type = (searchParams.get("type") || "json").toLowerCase();

    const backupData = await getWorkspaceBackupData();

    if (type === "zip") {
      const { buffer, filename } = await generateWorkspaceZip(backupData);

      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Content-Length": buffer.length.toString(),
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      });
    }

    // Default: JSON export
    const jsonString = JSON.stringify(backupData, null, 2);
    const dateStr = new Date().toISOString().slice(0, 10);
    const filename = `refrens-workspace-backup-${dateStr}.json`;

    return new NextResponse(jsonString, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch (error: any) {
    console.error("GET /api/backup/export error:", error);
    return NextResponse.json(
      { success: false, error: `Failed to export workspace backup: ${error.message}` },
      { status: 500 }
    );
  }
}
