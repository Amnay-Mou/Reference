import { prisma } from "./src/lib/prisma";
import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";
import { unlinkSync, existsSync } from "fs";
import { isCountBasedUnit, validateQuantityForUnit } from "./src/lib/invoice-utils";
import {
  createSalesReturn,
  confirmSalesReturn,
  getInvoiceReturnEligibility,
} from "./src/lib/returns";
import { fulfillInvoice } from "./src/lib/fulfillment";

async function runTestSuite() {
  console.log("=====================================================================");
  console.log("PHASE 8 STEP 2: SALES RETURN QUANTITY INPUT FIX VERIFICATION SUITE");
  console.log("=====================================================================");

  // 1. Snapshot active dev.db baseline
  const activeBaseline = {
    business: await prisma.business.count(),
    clients: await prisma.client.count(),
    products: await prisma.product.count(),
    stockMovements: await prisma.stockMovement.count(),
    invoices: await prisma.invoice.count(),
    invoiceItems: await prisma.invoiceItem.count(),
    salesReturns: await prisma.salesReturn.count(),
    salesReturnItems: await prisma.salesReturnItem.count(),
    creditNotes: await prisma.creditNote.count(),
    creditNoteItems: await prisma.creditNoteItem.count(),
    customerRefunds: await prisma.customerRefund.count(),
  };

  const totalBaseline = Object.values(activeBaseline).reduce((a, b) => a + b, 0);
  console.log(`1. Active Database Snapshot (dev.db) - ZERO-MUTATION BASELINE:`);
  console.log(`   Total active records: ${totalBaseline}`);

  // 2. Setup isolated temporary test database
  const tempDbPath = "/tmp/refrens-test-sales-return-qty-fix.db";
  const tempDbUrl = `file:${tempDbPath}`;
  if (existsSync(tempDbPath)) unlinkSync(tempDbPath);

  process.env.DATABASE_URL = tempDbUrl;
  execSync("npx prisma db push --skip-generate --accept-data-loss", {
    env: { ...process.env, DATABASE_URL: tempDbUrl },
    stdio: "pipe",
  });

  const testPrisma = new PrismaClient({
    datasources: { db: { url: tempDbUrl } },
  });

  let testPassed = 0;
  let testFailed = 0;

  function assert(condition: any, testName: string, details?: string) {
    if (Boolean(condition)) {
      console.log(`  [PASS] ${testName}${details ? ` -> ${details}` : ""}`);
      testPassed++;
    } else {
      console.error(`  [FAIL] ${testName}${details ? ` -> ${details}` : ""}`);
      testFailed++;
      throw new Error(`Assertion failed: ${testName}`);
    }
  }

  try {
    // Setup isolated test entities
    const biz = await testPrisma.business.create({
      data: {
        name: "Test Sales Return Biz",
        currency: "USD",
      },
    });

    const client = await testPrisma.client.create({
      data: {
        businessId: biz.id,
        name: "Return Test Client",
        currency: "USD",
      },
    });

    const countProduct = await testPrisma.product.create({
      data: {
        businessId: biz.id,
        name: "LapTop",
        sku: "PROD-LAPTOP-TEST",
        unit: "Pcs",
        stockQuantity: 20,
        sellingPrice: 1000,
      },
    });

    const measurementProduct = await testPrisma.product.create({
      data: {
        businessId: biz.id,
        name: "Bulk Cable",
        sku: "PROD-CABLE-TEST",
        unit: "Meters",
        stockQuantity: 100.5,
        sellingPrice: 10,
      },
    });

    // --- TEST SUITE 1: UNIT CLASSIFICATION & UI SPINNER STEP / MIN RESOLUTION ---
    console.log("\n--- TEST SUITE 1: Unit Classification & Spinner Step/Min Resolution ---");

    assert(isCountBasedUnit("Pcs"), "1A. 'Pcs' recognized as count-based unit");
    assert(isCountBasedUnit("Units"), "1B. 'Units' recognized as count-based unit");
    assert(isCountBasedUnit("Items"), "1C. 'Items' recognized as count-based unit");
    assert(isCountBasedUnit("Box"), "1D. 'Box' recognized as count-based unit");
    assert(isCountBasedUnit("Set"), "1E. 'Set' recognized as count-based unit");
    assert(!isCountBasedUnit("Kg"), "1F. 'Kg' recognized as measurement-based");
    assert(!isCountBasedUnit("Meters"), "1G. 'Meters' recognized as measurement-based");
    assert(!isCountBasedUnit("Hours"), "1H. 'Hours' recognized as measurement-based");

    // UI Spinner attributes check simulation
    function getSpinnerConfig(unit: string) {
      const isCount = isCountBasedUnit(unit);
      return {
        min: isCount ? "1" : "0.0001",
        step: isCount ? "1" : "any",
      };
    }

    const pcsSpinner = getSpinnerConfig("Pcs");
    assert(pcsSpinner.min === "1", "1I. Count unit 'Pcs' assigns min='1'");
    assert(pcsSpinner.step === "1", "1J. Count unit 'Pcs' assigns step='1'");

    const metersSpinner = getSpinnerConfig("Meters");
    assert(metersSpinner.min === "0.0001", "1K. Measurement unit 'Meters' assigns min='0.0001'");
    assert(metersSpinner.step === "any", "1L. Measurement unit 'Meters' assigns step='any'");

    // Spinner progression simulation from min=1: 1 -> 2 -> 3
    let spinnerVal = Number(pcsSpinner.min);
    const spinnerStep = Number(pcsSpinner.step);
    assert(spinnerVal === 1, "1M. Spinner starts at 1");
    spinnerVal += spinnerStep;
    assert(spinnerVal === 2, "1N. Spinner increments to 2 (1 + 1)");
    spinnerVal += spinnerStep;
    assert(spinnerVal === 3, "1O. Spinner increments to 3 (2 + 1)");

    // --- TEST SUITE 2: QUANTITY VALIDATION RULES ---
    console.log("\n--- TEST SUITE 2: Quantity Validation Rules ---");

    // Positive whole numbers
    assert(validateQuantityForUnit(1, "Pcs").valid, "2A. Whole number 1 is valid for 'Pcs'");
    assert(validateQuantityForUnit(5, "Pcs").valid, "2B. Whole number 5 is valid for 'Pcs'");

    // Fractional count unit rejection
    const check10001 = validateQuantityForUnit(1.0001, "Pcs");
    assert(!check10001.valid, "2C. Fractional quantity 1.0001 rejected for 'Pcs'");
    assert(
      check10001.error?.includes("Fractional values like 1.0001 are not permitted"),
      "2D. Descriptive error message for 1.0001"
    );

    const check101 = validateQuantityForUnit(1.01, "Pcs");
    assert(!check101.valid, "2E. Fractional quantity 1.01 rejected for 'Pcs'");

    const check15 = validateQuantityForUnit(1.5, "Units");
    assert(!check15.valid, "2F. Fractional quantity 1.5 rejected for 'Units'");

    // Measurement unit acceptance
    assert(validateQuantityForUnit(1.25, "Kg").valid, "2G. Decimal 1.25 accepted for 'Kg'");
    assert(validateQuantityForUnit(2.375, "Hours").valid, "2H. Decimal 2.375 accepted for 'Hours'");
    assert(validateQuantityForUnit(0.5, "Meters").valid, "2I. Decimal 0.5 accepted for 'Meters'");

    // Zero and negative rejection
    assert(!validateQuantityForUnit(0, "Pcs").valid, "2J. Zero quantity rejected");
    assert(!validateQuantityForUnit(-1, "Pcs").valid, "2K. Negative quantity rejected");

    // --- TEST SUITE 3: SALES RETURN CREATION WITH VALIDATION ---
    console.log("\n--- TEST SUITE 3: Sales Return Creation & Rejection ---");

    // Create an invoice with LapTop (5 Pcs) and Cable (10.5 Meters)
    const invoice = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "INV-RETURN-01",
        invoiceDate: new Date(),
        dueDate: new Date(),
        status: "Sent",
        currency: "USD",
        subtotal: 5105,
        discountTotal: 0,
        taxTotal: 0,
        total: 5105,
        items: {
          create: [
            {
              productId: countProduct.id,
              description: "LapTop",
              quantity: 5,
              unit: "Pcs",
              rate: 1000,
              taxRate: 0,
              discount: 0,
              amount: 5000,
            },
            {
              productId: measurementProduct.id,
              description: "Bulk Cable",
              quantity: 10.5,
              unit: "Meters",
              rate: 10,
              taxRate: 0,
              discount: 0,
              amount: 105,
            },
          ],
        },
      },
      include: { items: true },
    });

    // Fulfill invoice to deduct inventory
    await fulfillInvoice(invoice.id, undefined, testPrisma);

    const stockAfterFulfillCount = (await testPrisma.product.findUnique({ where: { id: countProduct.id } }))?.stockQuantity;
    const stockAfterFulfillMeters = (await testPrisma.product.findUnique({ where: { id: measurementProduct.id } }))?.stockQuantity;
    assert(stockAfterFulfillCount === 15, "3A. Laptop stock deducted 20 -> 15 Pcs", `Stock: ${stockAfterFulfillCount}`);
    assert(stockAfterFulfillMeters === 90, "3B. Cable stock deducted 100.5 -> 90 Meters", `Stock: ${stockAfterFulfillMeters}`);

    // Attempt return with 1.0001 Pcs -> MUST FAIL
    let rejected10001 = false;
    try {
      await createSalesReturn(
        {
          invoiceId: invoice.id,
          items: [
            {
              productId: countProduct.id,
              description: "LapTop",
              quantity: 1.0001,
              unit: "Pcs",
              rate: 1000,
            },
          ],
        },
        testPrisma
      );
    } catch (err: any) {
      rejected10001 = true;
      assert(err.message.includes("Fractional values like 1.0001 are not permitted"), "3C. createSalesReturn rejected 1.0001 Pcs with exact error");
    }
    assert(rejected10001, "3D. Return creation with 1.0001 was strictly blocked");

    // Attempt return with 1.5 Pcs -> MUST FAIL
    let rejected15 = false;
    try {
      await createSalesReturn(
        {
          invoiceId: invoice.id,
          items: [
            {
              productId: countProduct.id,
              description: "LapTop",
              quantity: 1.5,
              unit: "Pcs",
              rate: 1000,
            },
          ],
        },
        testPrisma
      );
    } catch (err: any) {
      rejected15 = true;
    }
    assert(rejected15, "3E. Return creation with 1.5 Pcs was strictly blocked");

    // --- TEST SUITE 4: VALID PARTIAL RETURNS & REMAINING QUANTITY CEILING ---
    console.log("\n--- TEST SUITE 4: Valid Partial Returns & Stock Restoration ---");

    // Create valid partial return 1: 2 Pcs LapTop + 2.5 Meters Cable
    const validReturn1 = await createSalesReturn(
      {
        invoiceId: invoice.id,
        status: "Draft",
        reason: "Customer partial return",
        items: [
          {
            productId: countProduct.id,
            description: "LapTop",
            quantity: 2,
            unit: "Pcs",
            rate: 1000,
            condition: "Resaleable",
            restockAction: "RESTOCK",
          },
          {
            productId: measurementProduct.id,
            description: "Bulk Cable",
            quantity: 2.5,
            unit: "Meters",
            rate: 10,
            condition: "Resaleable",
            restockAction: "RESTOCK",
          },
        ],
      },
      testPrisma
    );

    assert(Boolean(validReturn1), "4A. Partial return draft created successfully", `Number: ${validReturn1.returnNumber}`);

    // Confirm return and verify restock
    const confirmedReturn1 = await confirmSalesReturn(validReturn1.id, testPrisma);
    assert(confirmedReturn1.status === "Confirmed", "4B. Return status updated to Confirmed");

    const stockAfterReturn1Count = (await testPrisma.product.findUnique({ where: { id: countProduct.id } }))?.stockQuantity;
    const stockAfterReturn1Meters = (await testPrisma.product.findUnique({ where: { id: measurementProduct.id } }))?.stockQuantity;
    assert(stockAfterReturn1Count === 17, "4C. Laptop stock restored 15 -> 17 Pcs (+2)", `Stock: ${stockAfterReturn1Count}`);
    assert(stockAfterReturn1Meters === 92.5, "4D. Cable stock restored 90 -> 92.5 Meters (+2.5)", `Stock: ${stockAfterReturn1Meters}`);

    // Verify StockMovement audit log
    const movements = await testPrisma.stockMovement.findMany({
      where: { reference: `RET-${validReturn1.returnNumber}` },
    });
    assert(movements.length === 2, "4E. Exactly 2 IN StockMovement records created for return");
    assert(movements[0].type === "IN" && movements[1].type === "IN", "4F. All return movements are type IN");

    // Check remaining returnable eligibility:
    // Original: 5 Pcs Laptop, 10.5 Meters Cable
    // Returned: 2 Pcs Laptop, 2.5 Meters Cable
    // Remaining: 3 Pcs Laptop, 8.0 Meters Cable
    const eligibilityAfterR1 = await getInvoiceReturnEligibility(invoice.id, testPrisma);
    const lapItem = eligibilityAfterR1?.items.find((i: any) => i.productId === countProduct.id);
    const cableItem = eligibilityAfterR1?.items.find((i: any) => i.productId === measurementProduct.id);

    assert(lapItem?.remainingReturnableQuantity === 3, "4G. Remaining Laptop returnable quantity is 3 Pcs", `Remaining: ${lapItem?.remainingReturnableQuantity}`);
    assert(cableItem?.remainingReturnableQuantity === 8, "4H. Remaining Cable returnable quantity is 8.0 Meters", `Remaining: ${cableItem?.remainingReturnableQuantity}`);

    // Attempt excess return (4 Pcs when only 3 remaining) -> MUST FAIL
    let rejectedExcess = false;
    try {
      await createSalesReturn(
        {
          invoiceId: invoice.id,
          items: [
            {
              productId: countProduct.id,
              description: "LapTop",
              quantity: 4,
              unit: "Pcs",
              rate: 1000,
            },
          ],
        },
        testPrisma
      );
    } catch (err: any) {
      rejectedExcess = true;
      assert(err.message.includes("Maximum returnable is 3 Pcs"), "4I. Error correctly states maximum returnable limit of 3 Pcs");
    }
    assert(rejectedExcess, "4J. Excess return exceeding remaining ceiling was strictly blocked");

    // --- TEST SUITE 5: DAMAGED GOODS RESTOCK GUARD & DUPLICATE CONFIRMATION ---
    console.log("\n--- TEST SUITE 5: Damaged Goods Guard & Duplicate Confirmation Guard ---");

    // Return 1 LapTop marked Damaged (DISCARD)
    const damagedReturn = await createSalesReturn(
      {
        invoiceId: invoice.id,
        status: "Draft",
        items: [
          {
            productId: countProduct.id,
            description: "LapTop",
            quantity: 1,
            unit: "Pcs",
            rate: 1000,
            condition: "Damaged",
            restockAction: "DISCARD",
          },
        ],
      },
      testPrisma
    );

    await confirmSalesReturn(damagedReturn.id, testPrisma);

    const stockAfterDamaged = (await testPrisma.product.findUnique({ where: { id: countProduct.id } }))?.stockQuantity;
    assert(stockAfterDamaged === 17, "5A. Stock remains 17 (damaged unit was discarded, not restocked)", `Stock: ${stockAfterDamaged}`);

    // Duplicate confirmation guard
    let duplicateRejected = false;
    try {
      await confirmSalesReturn(damagedReturn.id, testPrisma);
    } catch (err: any) {
      duplicateRejected = true;
      assert(err.message.includes("is already confirmed"), "5B. Duplicate confirmation rejected with descriptive error");
    }
    assert(duplicateRejected, "5C. Second confirmation attempt strictly prevented");

    console.log("\n=====================================================================");
    console.log(`ALL TESTS PASSED: ${testPassed}/${testPassed + testFailed} assertions verified!`);
    console.log("=====================================================================");
  } finally {
    await testPrisma.$disconnect();
    if (existsSync(tempDbPath)) unlinkSync(tempDbPath);
    console.log("✓ Cleaned up isolated temporary database:", tempDbPath);
  }

  // Final Safety Check on active database
  const activePostCheck = {
    business: await prisma.business.count(),
    clients: await prisma.client.count(),
    products: await prisma.product.count(),
    stockMovements: await prisma.stockMovement.count(),
    invoices: await prisma.invoice.count(),
    invoiceItems: await prisma.invoiceItem.count(),
    salesReturns: await prisma.salesReturn.count(),
    salesReturnItems: await prisma.salesReturnItem.count(),
    creditNotes: await prisma.creditNote.count(),
    creditNoteItems: await prisma.creditNoteItem.count(),
    customerRefunds: await prisma.customerRefund.count(),
  };

  const totalPostCheck = Object.values(activePostCheck).reduce((a, b) => a + b, 0);

  console.log("\n=====================================================================");
  console.log("FINAL SAFETY VERIFICATION: Active Database (dev.db) Zero-Mutation Check");
  console.log("=====================================================================");

  let mutated = false;
  for (const [key, count] of Object.entries(activeBaseline)) {
    const postCount = (activePostCheck as any)[key];
    if (count !== postCount) {
      console.error(`  [MUTATION ERROR] Table ${key}: before=${count}, after=${postCount}`);
      mutated = true;
    }
  }

  if (mutated) {
    throw new Error("CRITICAL ERROR: Active database dev.db was mutated!");
  } else {
    console.log("  [PASS] 100% Zero Mutations to prisma/dev.db confirmed:");
    console.log(`         Entity counts strictly identical. Total active records: ${totalPostCheck}`);
  }
}

runTestSuite()
  .catch((err) => {
    console.error("Test Suite Failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
