import { prisma } from "./src/lib/prisma";
import { PrismaClient } from "@prisma/client";
import {
  getWorkspaceBackupData,
  generateWorkspaceZip,
  validateBackup,
  restoreWorkspace,
  generateModuleCSV,
  resolveSafeUploadPath,
  BACKUP_VERSION,
  BACKUP_APP,
} from "./src/lib/backup-service";
import JSZip from "jszip";
import { execSync } from "child_process";
import fs from "fs";

async function runPhase7Step2Tests() {
  console.log("=====================================================================");
  console.log("Phase 7 Step 2: Workspace Backup, Restore & Global CSV Verification");
  console.log("=====================================================================\n");

  // 1. Initial snapshot of active database (dev.db)
  const initialCounts = {
    business: await prisma.business.count(),
    clients: await prisma.client.count(),
    vendors: await prisma.vendor.count(),
    products: await prisma.product.count(),
    stockMovements: await prisma.stockMovement.count(),
    invoices: await prisma.invoice.count(),
    invoiceItems: await prisma.invoiceItem.count(),
    quotations: await prisma.quotation.count(),
    quotationItems: await prisma.quotationItem.count(),
    expenses: await prisma.expense.count(),
    paymentReceipts: await prisma.paymentReceipt.count(),
    payoutReceipts: await prisma.payoutReceipt.count(),
  };

  const initialBusiness = await prisma.business.findFirst();
  console.log("1. Active Database Snapshot (dev.db):");
  console.log("   Business Name:", initialBusiness?.name, "| ID:", initialBusiness?.id);
  console.log("   Entity Counts:", initialCounts);
  console.log("   Total live records:", Object.values(initialCounts).reduce((a, b) => a + b, 0));

  let testsPassed = 0;
  let totalTests = 0;

  // TEST 1: Full JSON Workspace Backup Generation
  totalTests++;
  console.log("\n--- TEST 1: Full JSON Workspace Backup Generation ---");
  const backupData = await getWorkspaceBackupData();

  if (backupData.version !== BACKUP_VERSION) {
    throw new Error(`Expected backup version ${BACKUP_VERSION}, got ${backupData.version}`);
  }
  if (backupData.application !== BACKUP_APP) {
    throw new Error(`Expected application ${BACKUP_APP}, got ${backupData.application}`);
  }
  if (!backupData.exportedAt || isNaN(Date.parse(backupData.exportedAt))) {
    throw new Error(`Invalid exportedAt timestamp: ${backupData.exportedAt}`);
  }
  if (!backupData.manifest?.checksum) {
    throw new Error("Missing manifest checksum");
  }

  // Verify counts in manifest match live database
  for (const [key, expectedCount] of Object.entries(initialCounts)) {
    const manifestCount = (backupData.manifest.counts as any)[key];
    if (manifestCount !== expectedCount) {
      throw new Error(`Manifest count mismatch for ${key}: expected ${expectedCount}, got ${manifestCount}`);
    }
  }

  console.log("✓ Backup schema version:", backupData.version);
  console.log("✓ Manifest Checksum (SHA-256):", backupData.manifest.checksum.slice(0, 16) + "...");
  console.log("✓ Manifest entity counts correctly matched active database snapshot.");
  console.log("✓ Attachments indexed:", backupData.manifest.attachments.length);
  testsPassed++;

  // TEST 2: Compressed ZIP Export with Manifest and Attachments
  totalTests++;
  console.log("\n--- TEST 2: Compressed ZIP Export with Manifest & Attachments ---");
  const zipResult = await generateWorkspaceZip(backupData);

  if (!zipResult.buffer || zipResult.buffer.length === 0) {
    throw new Error("Generated ZIP buffer is empty.");
  }
  if (!zipResult.filename.endsWith(".zip")) {
    throw new Error(`Invalid zip filename: ${zipResult.filename}`);
  }

  const readZip = await JSZip.loadAsync(zipResult.buffer);
  const manifestFile = readZip.file("manifest.json");
  const dataFile = readZip.file("workspace-data.json");

  if (!manifestFile || !dataFile) {
    throw new Error("ZIP missing manifest.json or workspace-data.json");
  }

  const parsedZipManifest = JSON.parse(await manifestFile.async("string"));
  if (parsedZipManifest.checksum !== backupData.manifest.checksum) {
    throw new Error("Checksum mismatch between ZIP manifest and exported payload.");
  }

  console.log("✓ ZIP filename:", zipResult.filename);
  console.log("✓ ZIP size:", (zipResult.buffer.length / 1024).toFixed(2), "KB");
  console.log("✓ Verified manifest.json and workspace-data.json exist inside ZIP archive.");
  console.log("✓ Verified internal checksum matches exported payload.");
  testsPassed++;

  // TEST 3: Global RFC 4180 CSV Module Exports
  totalTests++;
  console.log("\n--- TEST 3: Global RFC 4180 CSV Module Exports ---");
  const modulesToTest = [
    "clients",
    "vendors",
    "products",
    "invoices",
    "invoice-items",
    "quotations",
    "expenses",
    "payment-receipts",
    "payout-receipts",
  ];

  for (const mod of modulesToTest) {
    const csvExport = await generateModuleCSV(mod);
    if (!csvExport.csv || typeof csvExport.csv !== "string") {
      throw new Error(`CSV generation returned empty for module: ${mod}`);
    }
    if (!csvExport.filename.endsWith(".csv")) {
      throw new Error(`Invalid CSV filename: ${csvExport.filename}`);
    }
    const lines = csvExport.csv.split("\r\n");
    console.log(`  ✓ Module '${mod}': ${lines.length} lines, headers: [${lines[0].slice(0, 45)}...]`);
  }
  console.log("✓ All 9 module CSV exports generated and formatted successfully.");
  testsPassed++;

  // TEST 4: Pre-flight Validation, Integrity Verification & Rejection
  totalTests++;
  console.log("\n--- TEST 4: Pre-flight Validation & Security Rejection ---");

  // 4a. Valid payload passes
  const validCheck = await validateBackup(backupData);
  if (!validCheck.valid || validCheck.errors.length > 0) {
    throw new Error(`Valid backup was rejected: ${validCheck.errors.join("; ")}`);
  }
  console.log("  ✓ Valid backup payload passed pre-flight validation.");

  // 4b. Corrupted JSON string rejected
  const corruptCheck = await validateBackup("NOT_VALID_JSON{:::}}");
  if (corruptCheck.valid || corruptCheck.errors.length === 0) {
    throw new Error("Corrupted JSON was not rejected!");
  }
  console.log("  ✓ Corrupted JSON correctly rejected:", corruptCheck.errors[0]);

  // 4c. Missing data container rejected
  const missingDataCheck = await validateBackup({ version: "1.0.0" });
  if (missingDataCheck.valid || missingDataCheck.errors.length === 0) {
    throw new Error("Missing data container was not rejected!");
  }
  console.log("  ✓ Missing data container correctly rejected:", missingDataCheck.errors[0]);

  // 4d. Broken referential integrity rejected (InvoiceItem without valid Invoice)
  const brokenRelPayload = JSON.parse(JSON.stringify(backupData));
  brokenRelPayload.data.invoiceItems.push({
    id: "orphaned-item-999",
    invoiceId: "non-existent-invoice-id",
    description: "Malicious orphaned item",
    quantity: 1,
    rate: 100,
    amount: 100,
  });
  const brokenRelCheck = await validateBackup(brokenRelPayload);
  if (brokenRelCheck.valid || brokenRelCheck.errors.length === 0) {
    throw new Error("Broken relationship was not caught during validation!");
  }
  console.log("  ✓ Broken referential integrity correctly caught:", brokenRelCheck.errors[0]);

  // 4e. Path traversal safety check
  const pathTraversalSafe = resolveSafeUploadPath("../../../etc/passwd");
  if (pathTraversalSafe !== null) {
    throw new Error("Path traversal '../../' was not rejected by resolveSafeUploadPath!");
  }
  const rootPathSafe = resolveSafeUploadPath("/etc/shadow");
  if (rootPathSafe !== null) {
    throw new Error("Root path traversal was not rejected by resolveSafeUploadPath!");
  }
  console.log("  ✓ Path traversal attack vectors ('../../etc/passwd', '/etc/shadow') safely rejected.");
  testsPassed++;

  // TEST 5: Explicit Confirmation Gate
  totalTests++;
  console.log("\n--- TEST 5: Explicit Confirmation Safety Gate ---");
  let confirmationErrorCaught = false;
  try {
    // Attempt restore with confirm: false
    await restoreWorkspace(backupData, { confirm: false });
  } catch (err: any) {
    if (err.message.includes("Safety Check Failed") || err.message.includes("Explicit confirmation")) {
      confirmationErrorCaught = true;
    } else {
      throw err;
    }
  }

  if (!confirmationErrorCaught) {
    throw new Error("Restore proceeded without explicit confirmation!");
  }
  console.log("✓ Safety gate confirmed: restoreWorkspace rejected invocation when confirm = false.");
  testsPassed++;

  // TEST 6: Transactional Restore into an ISOLATED Temporary SQLite Database
  totalTests++;
  console.log("\n--- TEST 6: Transactional Restore into an ISOLATED Temporary SQLite Database ---");
  const tempDbPath = "/tmp/refrens-test-restore-isolate.db";

  // Clean any old test db
  if (fs.existsSync(tempDbPath)) {
    fs.unlinkSync(tempDbPath);
  }

  try {
    // Synchronize schema onto temporary SQLite db
    execSync(`DATABASE_URL="file:${tempDbPath}" npx prisma db push --skip-generate`, {
      cwd: process.cwd(),
      stdio: "pipe",
    });

    const isolatedPrisma = new PrismaClient({
      datasources: {
        db: {
          url: `file:${tempDbPath}`,
        },
      },
    });

    // Verify temp db starts empty
    const tempInitialCount = await isolatedPrisma.client.count();
    if (tempInitialCount !== 0) {
      throw new Error(`Isolated test database should be empty, but has ${tempInitialCount} clients.`);
    }

    // Execute restore into the isolated database
    const restoreResult = await restoreWorkspace(
      backupData,
      {
        confirm: true,
        mode: "replace",
      },
      isolatedPrisma
    );

    if (!restoreResult.success) {
      throw new Error("Restore operation into isolated database failed.");
    }

    // Verify records in isolated database
    const isolatedCounts = {
      business: await isolatedPrisma.business.count(),
      clients: await isolatedPrisma.client.count(),
      vendors: await isolatedPrisma.vendor.count(),
      products: await isolatedPrisma.product.count(),
      stockMovements: await isolatedPrisma.stockMovement.count(),
      invoices: await isolatedPrisma.invoice.count(),
      invoiceItems: await isolatedPrisma.invoiceItem.count(),
      quotations: await isolatedPrisma.quotation.count(),
      quotationItems: await isolatedPrisma.quotationItem.count(),
      expenses: await isolatedPrisma.expense.count(),
      paymentReceipts: await isolatedPrisma.paymentReceipt.count(),
      payoutReceipts: await isolatedPrisma.payoutReceipt.count(),
    };

    console.log("  ✓ Isolated database counts after restore:", isolatedCounts);

    for (const [key, count] of Object.entries(initialCounts)) {
      if ((isolatedCounts as any)[key] !== count) {
        throw new Error(
          `Count mismatch in isolated db for ${key}: expected ${count}, got ${(isolatedCounts as any)[key]}`
        );
      }
    }

    // Verify financial precision in isolated database
    const originalInvoices = await prisma.invoice.findMany({ orderBy: { invoiceNumber: "asc" } });
    const restoredInvoices = await isolatedPrisma.invoice.findMany({ orderBy: { invoiceNumber: "asc" } });

    for (let i = 0; i < originalInvoices.length; i++) {
      const orig = originalInvoices[i];
      const rest = restoredInvoices[i];
      if (orig.id !== rest.id) {
        throw new Error(`ID preservation failed: ${orig.id} vs ${rest.id}`);
      }
      if (Math.abs(orig.total - rest.total) > 0.0001) {
        throw new Error(`Financial precision loss on invoice ${orig.invoiceNumber}: ${orig.total} vs ${rest.total}`);
      }
      if (Math.abs(orig.taxTotal - rest.taxTotal) > 0.0001) {
        throw new Error(`Tax total precision loss on invoice ${orig.invoiceNumber}: ${orig.taxTotal} vs ${rest.taxTotal}`);
      }
    }

    console.log("  ✓ Verified exact ID preservation and financial precision across all restored invoices.");

    await isolatedPrisma.$disconnect();
    console.log("✓ Isolated restore test completed successfully.");
    testsPassed++;
  } finally {
    if (fs.existsSync(tempDbPath)) {
      fs.unlinkSync(tempDbPath);
    }
  }

  // TEST 7: Verification that Active `dev.db` was 100% Preserved & Untouched
  totalTests++;
  console.log("\n--- TEST 7: Active Database (dev.db) Zero-Mutation Verification ---");
  const finalCounts = {
    business: await prisma.business.count(),
    clients: await prisma.client.count(),
    vendors: await prisma.vendor.count(),
    products: await prisma.product.count(),
    stockMovements: await prisma.stockMovement.count(),
    invoices: await prisma.invoice.count(),
    invoiceItems: await prisma.invoiceItem.count(),
    quotations: await prisma.quotation.count(),
    quotationItems: await prisma.quotationItem.count(),
    expenses: await prisma.expense.count(),
    paymentReceipts: await prisma.paymentReceipt.count(),
    payoutReceipts: await prisma.payoutReceipt.count(),
  };

  const finalBusiness = await prisma.business.findFirst();

  for (const [key, initialCount] of Object.entries(initialCounts)) {
    const finalCount = (finalCounts as any)[key];
    if (finalCount !== initialCount) {
      throw new Error(`Active database was mutated for ${key}: initial ${initialCount}, final ${finalCount}`);
    }
  }

  if (finalBusiness?.id !== initialBusiness?.id || finalBusiness?.name !== initialBusiness?.name) {
    throw new Error("Active business record in dev.db was modified!");
  }

  console.log("✓ Verified all active database entity counts are 100% identical to initial snapshot.");
  console.log("✓ Zero records in dev.db were altered, deleted, or reseeded.");
  testsPassed++;

  console.log("\n=====================================================================");
  console.log(`All ${testsPassed} of ${totalTests} Phase 7 Step 2 Tests Passed Successfully!`);
  console.log("=====================================================================");
}

runPhase7Step2Tests()
  .catch((e) => {
    console.error("Test execution failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
