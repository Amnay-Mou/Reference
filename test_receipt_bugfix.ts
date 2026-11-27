import fs from "fs";
import path from "path";

async function verifyReceiptServing() {
  console.log("==================================================");
  console.log("RECEIPT SERVING & UPLOAD VERIFICATION");
  console.log("==================================================");

  const baseUrl = "http://localhost:3000";

  // 1. Verify existing files return 200 with correct Content-Type
  const existingFiles = [
    { url: "/uploads/receipts/receipt_1793017547725_oquzcgw.png", expectedType: "image/png" },
    { url: "/uploads/receipts/receipt_1793017950457_p2zsv2d.pdf", expectedType: "application/pdf" },
  ];

  for (const item of existingFiles) {
    const res = await fetch(`${baseUrl}${item.url}`);
    console.log(`[CHECK] GET ${item.url} -> Status: ${res.status}, Content-Type: ${res.headers.get("content-type")}`);
    if (res.status !== 200) {
      throw new Error(`Expected 200 for existing file ${item.url}, got ${res.status}`);
    }
    const cType = res.headers.get("content-type");
    if (!cType?.includes(item.expectedType)) {
      throw new Error(`Expected content-type ${item.expectedType}, got ${cType}`);
    }
  }

  // 2. Test uploading and retrieving NEW files (PNG, JPG, PDF) while the server is actively running
  const testCases = [
    {
      name: "test_runtime_upload.png",
      mimeType: "image/png",
      content: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137]),
    },
    {
      name: "test_runtime_upload.jpg",
      mimeType: "image/jpeg",
      content: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00, 0xff, 0xd9]),
    },
    {
      name: "test_runtime_upload.pdf",
      mimeType: "application/pdf",
      content: Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"),
    },
  ];

  const uploadedUrls: string[] = [];

  for (const tc of testCases) {
    console.log(`\n--- Testing upload and immediate serving of ${tc.name} (${tc.mimeType}) ---`);
    const blob = new Blob([tc.content], { type: tc.mimeType });
    const formData = new FormData();
    formData.append("file", blob, tc.name);

    // POST /api/expenses/upload
    const uploadRes = await fetch(`${baseUrl}/api/expenses/upload`, {
      method: "POST",
      body: formData,
    });
    const uploadJson = await uploadRes.json();
    console.log(`[UPLOAD] Status: ${uploadRes.status}, Response:`, uploadJson);

    if (!uploadJson.success || !uploadJson.url) {
      throw new Error(`Upload failed for ${tc.name}: ${JSON.stringify(uploadJson)}`);
    }

    uploadedUrls.push(uploadJson.url);

    // Immediately fetch the uploaded file from the server
    const getRes = await fetch(`${baseUrl}${uploadJson.url}`);
    const contentType = getRes.headers.get("content-type");
    const disposition = getRes.headers.get("content-disposition");
    console.log(`[SERVE] GET ${uploadJson.url} -> Status: ${getRes.status}, Content-Type: ${contentType}, Disposition: ${disposition}`);

    if (getRes.status !== 200) {
      throw new Error(`Failed to retrieve newly uploaded file ${uploadJson.url}: status ${getRes.status}`);
    }

    if (!contentType?.includes(tc.mimeType)) {
      throw new Error(`MIME type mismatch for ${uploadJson.url}: expected ${tc.mimeType}, got ${contentType}`);
    }

    const arrayBuffer = await getRes.arrayBuffer();
    if (arrayBuffer.byteLength !== tc.content.byteLength) {
      throw new Error(`Byte length mismatch: expected ${tc.content.byteLength}, got ${arrayBuffer.byteLength}`);
    }
    console.log(`[PASS] ${tc.name} successfully uploaded and served with HTTP 200!`);
  }

  // 3. Test non-existent file returns 404
  const nonExistent = await fetch(`${baseUrl}/uploads/receipts/non_existent_file_99999.png`);
  console.log(`\n[CHECK] Non-existent file status: ${nonExistent.status}`);
  if (nonExistent.status !== 404) {
    throw new Error(`Expected 404 for non-existent file, got ${nonExistent.status}`);
  }

  // 4. Test directory traversal protection
  const traversal = await fetch(`${baseUrl}/uploads/receipts/../../package.json`);
  console.log(`[CHECK] Traversal attempt status: ${traversal.status}`);
  if (traversal.status !== 400 && traversal.status !== 404 && traversal.status !== 403) {
    throw new Error(`Expected rejection for path traversal, got ${traversal.status}`);
  }

  // Cleanup test uploaded files from disk
  for (const url of uploadedUrls) {
    const filename = path.basename(url);
    const diskPath = path.join(process.cwd(), "public", "uploads", "receipts", filename);
    if (fs.existsSync(diskPath)) {
      fs.unlinkSync(diskPath);
    }
  }
  console.log("\n[PASS] Cleaned up temporary test files from disk.");

  console.log("\n==================================================");
  console.log("ALL RECEIPT SERVING TESTS PASSED!");
  console.log("==================================================");
}

verifyReceiptServing().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});
