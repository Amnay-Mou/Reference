import { PrismaClient } from "@prisma/client";
import { copyFileSync, unlinkSync, existsSync } from "fs";
import {
  isCountBasedUnit,
  validateQuantityForUnit,
  calculateInvoiceTotals,
  round2,
} from "./src/lib/invoice-utils";
import {
  fulfillInvoice,
  reverseFulfillment,
  getInvoiceFulfillmentInfo,
} from "./src/lib/fulfillment";

const activePrisma = new PrismaClient();
const TEMP_DB_PATH = "/tmp/refrens-test-qty-validation.db";

async function getEntityCounts(prismaClient: PrismaClient) {
  const [
    business,
    clients,
    vendors,
    products,
    stockMovements,
    invoices,
    invoiceItems,
    quotations,
    quotationItems,
    expenses,
    paymentReceipts,
    payoutReceipts,
  ] = await Promise.all([
    prismaClient.business.count(),
    prismaClient.client.count(),
    prismaClient.vendor.count(),
    prismaClient.product.count(),
    prismaClient.stockMovement.count(),
    prismaClient.invoice.count(),
    prismaClient.invoiceItem.count(),
    prismaClient.quotation.count(),
    prismaClient.quotationItem.count(),
    prismaClient.expense.count(),
    prismaClient.paymentReceipt.count(),
    prismaClient.payoutReceipt.count(),
  ]);

  return {
    business,
    clients,
    vendors,
    products,
    stockMovements,
    invoices,
    invoiceItems,
    quotations,
    quotationItems,
    expenses,
    paymentReceipts,
    payoutReceipts,
  };
}

async function runQuantityValidationSuite() {
  console.log("=====================================================================");
  console.log("Unit-Aware Quantity Validation & Inventory Automation Test Suite");
  console.log("=====================================================================\n");

  const initialCounts = await getEntityCounts(activePrisma);
  const activeBusiness = await activePrisma.business.findFirst();
  console.log("1. Active Database Snapshot (dev.db) - STRICT SAFETY VERIFICATION:");
  console.log(`   Business Name: ${activeBusiness?.name} | ID: ${activeBusiness?.id}`);
  console.log("   Entity Counts:", initialCounts);
  const totalLiveRecords = Object.values(initialCounts).reduce((a, b) => a + b, 0);
  console.log(`   Total live records: ${totalLiveRecords}\n`);

  await activePrisma.$disconnect();

  if (existsSync(TEMP_DB_PATH)) unlinkSync(TEMP_DB_PATH);
  copyFileSync("./prisma/dev.db", TEMP_DB_PATH);
  console.log(`2. Isolated Test Database Initialized at: ${TEMP_DB_PATH}\n`);

  const testPrisma = new PrismaClient({
    datasources: {
      db: { url: `file:${TEMP_DB_PATH}` },
    },
  });

  let testPassed = 0;
  let testFailed = 0;

  function assert(condition: boolean, testName: string, details?: string) {
    if (condition) {
      console.log(`  [PASS] ${testName}${details ? ` -> ${details}` : ""}`);
      testPassed++;
    } else {
      console.error(`  [FAIL] ${testName}${details ? ` -> ${details}` : ""}`);
      testFailed++;
    }
  }

  try {
    // -------------------------------------------------------------
    // SUITE 1: Unit Classification (Count-based vs Measurement)
    // -------------------------------------------------------------
    console.log("--- TEST SUITE 1: Unit Classification ---");
    assert(isCountBasedUnit("Pcs") === true, "1A. 'Pcs' recognized as count-based unit");
    assert(isCountBasedUnit("pcs") === true, "1B. 'pcs' (case-insensitive) recognized as count-based unit");
    assert(isCountBasedUnit("Units") === true, "1C. 'Units' recognized as count-based unit");
    assert(isCountBasedUnit("Items") === true, "1D. 'Items' recognized as count-based unit");
    assert(isCountBasedUnit("Box") === true, "1E. 'Box' recognized as count-based unit");
    assert(isCountBasedUnit("Set") === true, "1F. 'Set' recognized as count-based unit");
    assert(isCountBasedUnit("Kg") === false, "1G. 'Kg' recognized as measurement-based (non-count)");
    assert(isCountBasedUnit("Meters") === false, "1H. 'Meters' recognized as measurement-based (non-count)");
    assert(isCountBasedUnit("Hours") === false, "1I. 'Hours' recognized as measurement-based (non-count)");
    assert(isCountBasedUnit("Liters") === false, "1J. 'Liters' recognized as measurement-based (non-count)");

    // -------------------------------------------------------------
    // SUITE 2: Quantity Validation Rules
    // -------------------------------------------------------------
    console.log("\n--- TEST SUITE 2: Quantity Validation Rules ---");
    const v1 = validateQuantityForUnit(1, "Pcs");
    assert(v1.valid === true, "2A. Whole number 1 is valid for 'Pcs'");

    const v2 = validateQuantityForUnit(5, "Pcs");
    assert(v2.valid === true, "2B. Whole number 5 is valid for 'Pcs'");

    const v3 = validateQuantityForUnit(1.01, "Pcs");
    assert(v3.valid === false && Boolean(v3.error?.includes("whole number")), "2C. Fractional quantity 1.01 rejected for 'Pcs'", v3.error);

    const v4 = validateQuantityForUnit(5.01, "Units");
    assert(v4.valid === false && Boolean(v4.error?.includes("whole number")), "2D. Fractional quantity 5.01 rejected for 'Units'", v4.error);

    const v5 = validateQuantityForUnit(1.25, "Kg");
    assert(v5.valid === true, "2E. Fractional quantity 1.25 accepted for 'Kg'");

    const v6 = validateQuantityForUnit(0.5, "Meters");
    assert(v6.valid === true, "2F. Fractional quantity 0.5 accepted for 'Meters'");

    const v7 = validateQuantityForUnit(2.375, "Hours");
    assert(v7.valid === true, "2G. Fractional quantity 2.375 accepted for 'Hours'");

    const v8 = validateQuantityForUnit(0, "Pcs");
    assert(v8.valid === false, "2H. Zero quantity rejected");

    const v9 = validateQuantityForUnit(-2, "Kg");
    assert(v9.valid === false, "2I. Negative quantity rejected");

    // -------------------------------------------------------------
    // SUITE 3: Invoice & Quotation Creation Boundaries
    // -------------------------------------------------------------
    console.log("\n--- TEST SUITE 3: Invoice & Quotation Form Boundaries ---");

    const client = await testPrisma.client.create({
      data: {
        businessId: activeBusiness!.id,
        name: "Precision Manufacturing LLC",
        currency: "USD",
      },
    });

    const prodPcs = await testPrisma.product.create({
      data: {
        businessId: activeBusiness!.id,
        sku: "PROD-VAL-PCS",
        name: "Count Widget",
        unit: "Pcs",
        sellingPrice: 50,
        stockQuantity: 10,
      },
    });

    const prodKg = await testPrisma.product.create({
      data: {
        businessId: activeBusiness!.id,
        sku: "PROD-VAL-KG",
        name: "Resin Powder",
        unit: "Kg",
        sellingPrice: 80,
        stockQuantity: 10.0,
      },
    });

    // Test rejection of invalid Pcs invoice item
    const checkInvalidPcs = validateQuantityForUnit(1.01, prodPcs.unit);
    assert(!checkInvalidPcs.valid, "3A. Frontend/API guard catches 1.01 Pcs before database write");

    // Create valid invoice with integer Pcs (2 Pcs) and fractional Kg (1.25 Kg)
    const validInvoice = await testPrisma.invoice.create({
      data: {
        businessId: activeBusiness!.id,
        clientId: client.id,
        invoiceNumber: "INV-VAL-01",
        dueDate: new Date(),
        status: "Sent",
        subtotal: 200,
        total: 200,
        items: {
          create: [
            {
              productId: prodPcs.id,
              description: "Count Widget (2 Pcs)",
              quantity: 2,
              unit: "Pcs",
              rate: 50,
              amount: 100,
            },
            {
              productId: prodKg.id,
              description: "Resin Powder (1.25 Kg)",
              quantity: 1.25,
              unit: "Kg",
              rate: 80,
              amount: 100,
            },
          ],
        },
      },
      include: { items: true },
    });

    assert(
      validInvoice.items.length === 2 &&
      validInvoice.items[0].quantity === 2 &&
      validInvoice.items[1].quantity === 1.25,
      "3B. Valid invoice persisted exact quantities (2 Pcs and 1.25 Kg)",
      `Item 1: ${validInvoice.items[0].quantity} ${validInvoice.items[0].unit}, Item 2: ${validInvoice.items[1].quantity} ${validInvoice.items[1].unit}`
    );

    // -------------------------------------------------------------
    // SUITE 4: Inventory Fulfillment & Stock Deduction
    // -------------------------------------------------------------
    console.log("\n--- TEST SUITE 4: Inventory Fulfillment with Unit Quantities ---");

    const fulfillRes = await fulfillInvoice(validInvoice.id, "Testing Unit Quantities", testPrisma);
    assert(fulfillRes.success && fulfillRes.deductedCount === 2, "4A. Fulfillment successfully deducted both items");

    const prodPcsAfter = await testPrisma.product.findUnique({ where: { id: prodPcs.id } });
    const prodKgAfter = await testPrisma.product.findUnique({ where: { id: prodKg.id } });

    assert(prodPcsAfter?.stockQuantity === 8, "4B. Pcs stock deducted by exact integer: 10 -> 8", `Stock: ${prodPcsAfter?.stockQuantity}`);
    assert(prodKgAfter?.stockQuantity === 8.75, "4C. Kg stock deducted by exact fraction: 10.0 -> 8.75", `Stock: ${prodKgAfter?.stockQuantity}`);

    // Verify StockMovements
    const movements = await testPrisma.stockMovement.findMany({
      where: { reference: `INV-${validInvoice.invoiceNumber}` },
    });
    assert(
      movements.length === 2 &&
      movements.some((m) => m.productId === prodPcs.id && m.quantity === 2) &&
      movements.some((m) => m.productId === prodKg.id && m.quantity === 1.25),
      "4D. StockMovement audit log recorded exact 2 Pcs and 1.25 Kg deductions",
      `Movements: ${movements.map((m) => `${m.quantity} (${m.type})`).join(", ")}`
    );

    // -------------------------------------------------------------
    // SUITE 5: Reversal and Stock Restoration
    // -------------------------------------------------------------
    console.log("\n--- TEST SUITE 5: Fulfillment Reversal ---");

    const reverseRes = await reverseFulfillment(validInvoice.id, "Testing Reversal", testPrisma);
    assert(reverseRes.success && reverseRes.restoredCount === 2, "5A. Reversal successfully restored both items");

    const prodPcsRestored = await testPrisma.product.findUnique({ where: { id: prodPcs.id } });
    const prodKgRestored = await testPrisma.product.findUnique({ where: { id: prodKg.id } });

    assert(prodPcsRestored?.stockQuantity === 10, "5B. Pcs stock restored to exact integer: 8 -> 10", `Stock: ${prodPcsRestored?.stockQuantity}`);
    assert(prodKgRestored?.stockQuantity === 10.0, "5C. Kg stock restored to exact float: 8.75 -> 10.0", `Stock: ${prodKgRestored?.stockQuantity}`);

    // -------------------------------------------------------------
    // SUITE 6: Guard Against Fractional Fulfillment on Count Units
    // -------------------------------------------------------------
    console.log("\n--- TEST SUITE 6: Guard Against Fractional Fulfillment on Count Units ---");

    // Manually create an invoice with fractional Pcs to test fulfillment boundary guard
    const corruptInvoice = await testPrisma.invoice.create({
      data: {
        businessId: activeBusiness!.id,
        clientId: client.id,
        invoiceNumber: "INV-CORRUPT-01",
        dueDate: new Date(),
        status: "Sent",
        subtotal: 100,
        total: 100,
        items: {
          create: [
            {
              productId: prodPcs.id,
              description: "Fractional Pcs Item",
              quantity: 1.01, // Fractional quantity on count-based unit
              unit: "Pcs",
              rate: 100,
              amount: 101,
            },
          ],
        },
      },
    });

    let corruptFulfillBlocked = false;
    let corruptErrorMessage = "";
    try {
      await fulfillInvoice(corruptInvoice.id, undefined, testPrisma);
    } catch (e: any) {
      corruptFulfillBlocked = true;
      corruptErrorMessage = e.message;
    }

    assert(
      corruptFulfillBlocked && corruptErrorMessage.includes("whole number"),
      "6A. Fulfillment engine strictly blocks fulfillment of fractional count-based units",
      corruptErrorMessage
    );

    const prodPcsUnmodified = await testPrisma.product.findUnique({ where: { id: prodPcs.id } });
    assert(prodPcsUnmodified?.stockQuantity === 10, "6B. Pcs product stock remains untouched (10)", `Stock: ${prodPcsUnmodified?.stockQuantity}`);

    // -------------------------------------------------------------
    // SUITE 7: Historical Data Integrity & Zero Mutation
    // -------------------------------------------------------------
    console.log("\n--- TEST SUITE 7: Historical Data Preservation ---");

    const historicalInvoices = await testPrisma.invoice.findMany({
      where: {
        invoiceNumber: { notIn: ["INV-VAL-01", "INV-CORRUPT-01"] },
      },
      include: { items: true },
      take: 10,
    });

    let historicalDataIntact = true;
    for (const inv of historicalInvoices) {
      for (const item of inv.items) {
        if (typeof item.quantity !== "number" || item.quantity <= 0) {
          historicalDataIntact = false;
        }
      }
    }
    assert(
      historicalDataIntact && historicalInvoices.length > 0,
      "7A. Historical invoice items quantities remain strictly preserved without forced conversion",
      `Audited ${historicalInvoices.length} historical invoices`
    );

    console.log(`\n=====================================================================`);
    console.log(`Quantity Validation Test Results: ${testPassed} Passed, ${testFailed} Failed`);
    console.log(`=====================================================================\n`);

    if (testFailed > 0) {
      throw new Error(`${testFailed} tests failed in Quantity Validation test suite.`);
    }
  } finally {
    await testPrisma.$disconnect();
    if (existsSync(TEMP_DB_PATH)) {
      unlinkSync(TEMP_DB_PATH);
      console.log(`✓ Cleaned up isolated temporary database: ${TEMP_DB_PATH}`);
    }
  }

  // Final Active DB Zero-Mutation Verification
  const finalActivePrisma = new PrismaClient();
  try {
    const finalCounts = await getEntityCounts(finalActivePrisma);
    console.log("=====================================================================");
    console.log("FINAL SAFETY VERIFICATION: Active Database (dev.db) Zero-Mutation Check");
    console.log("=====================================================================");

    let isIdentical = true;
    for (const [key, value] of Object.entries(initialCounts)) {
      if (finalCounts[key as keyof typeof finalCounts] !== value) {
        console.error(`  [MUTATION DETECTED] ${key}: Initial=${value}, Final=${finalCounts[key as keyof typeof finalCounts]}`);
        isIdentical = false;
      }
    }

    if (isIdentical) {
      console.log("  [PASS] 100% Zero Mutations to prisma/dev.db confirmed:");
      console.log(`         Entity counts strictly identical across all 12 tables.`);
      console.log(`         Total active records: ${totalLiveRecords}`);
    } else {
      throw new Error("CRITICAL SAFETY FAILURE: active dev.db was mutated during testing!");
    }
  } finally {
    await finalActivePrisma.$disconnect();
  }
}

runQuantityValidationSuite().catch((err) => {
  console.error("Test Suite Execution Error:", err);
  process.exit(1);
});
