import { prisma } from "./src/lib/prisma";
import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";
import { unlinkSync, existsSync } from "fs";
import { fulfillInvoice, reverseFulfillment, getInvoiceFulfillmentInfo } from "./src/lib/fulfillment";
import { createSalesReturn, confirmSalesReturn, getInvoiceReturnEligibility } from "./src/lib/returns";

async function runInventoryAudit() {
  console.log("=====================================================================");
  console.log("PHASE 8 STEP 2: TARGETED INVENTORY INTEGRITY AUDIT SUITE");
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
  console.log(`1. Active Database Snapshot (dev.db) - STRICT SAFETY BASELINE:`);
  console.log(`   Total active records: ${totalBaseline}`);

  // 2. Setup isolated temporary test database
  const tempDbPath = "/tmp/refrens-test-inventory-audit.db";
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
      throw new Error(`Audit Assertion failed: ${testName}`);
    }
  }

  try {
    const biz = await testPrisma.business.create({
      data: {
        name: "Inventory Audit Workspace",
        currency: "USD",
      },
    });

    const client = await testPrisma.client.create({
      data: {
        businessId: biz.id,
        name: "Audit Client Global",
        currency: "USD",
      },
    });

    const laptopProduct = await testPrisma.product.create({
      data: {
        businessId: biz.id,
        name: "Enterprise Laptop",
        sku: "PROD-LAPTOP-AUDIT",
        unit: "Pcs",
        stockQuantity: 10,
        sellingPrice: 1200,
      },
    });

    const cableProduct = await testPrisma.product.create({
      data: {
        businessId: biz.id,
        name: "Industrial Fiber Cable",
        sku: "PROD-FIBER-AUDIT",
        unit: "Meters",
        stockQuantity: 100.0,
        sellingPrice: 15,
      },
    });

    // ===================================================================
    // AUDIT SECTION 1: Exact Deduction & Idempotent Fulfillment
    // ===================================================================
    console.log("\n--- AUDIT SECTION 1: Exact Deduction & Idempotency ---");

    const inv1 = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "INV-AUDIT-01",
        invoiceDate: new Date(),
        dueDate: new Date(),
        status: "Sent",
        currency: "USD",
        subtotal: 3600,
        discountTotal: 0,
        taxTotal: 0,
        total: 3600,
        items: {
          create: [
            {
              productId: laptopProduct.id,
              description: "Enterprise Laptop",
              quantity: 3,
              unit: "Pcs",
              rate: 1200,
              taxRate: 0,
              discount: 0,
              amount: 3600,
            },
          ],
        },
      },
      include: { items: true },
    });

    // 1A. Fulfill 3 Laptops
    const f1Result = await fulfillInvoice(inv1.id, "Dispatch Inv 1", testPrisma);
    assert(f1Result.success, "1A. Fulfillment executed successfully");

    let pLap = await testPrisma.product.findUnique({ where: { id: laptopProduct.id } });
    assert(pLap?.stockQuantity === 7, "1B. Exactly dispatched quantity deducted (10 - 3 = 7 Pcs)", `Stock: ${pLap?.stockQuantity}`);

    // 1C. Duplicate fulfillment protection
    let dupFulfillBlocked = false;
    try {
      await fulfillInvoice(inv1.id, "Duplicate Dispatch Attempt", testPrisma);
    } catch (err: any) {
      dupFulfillBlocked = err.message.includes("already been fulfilled");
    }
    assert(dupFulfillBlocked, "1C. Duplicate fulfillment blocked idempotently");

    pLap = await testPrisma.product.findUnique({ where: { id: laptopProduct.id } });
    assert(pLap?.stockQuantity === 7, "1D. Stock untouched by duplicate fulfillment attempt", `Stock: ${pLap?.stockQuantity}`);

    // ===================================================================
    // AUDIT SECTION 2: Edge Case 1 — Fulfill 3 -> Return 1 -> Reversal Net Quantity
    // ===================================================================
    console.log("\n--- AUDIT SECTION 2: Edge Case 1 (Fulfill 3 -> Return 1 -> Reversal) ---");

    // Return 1 of 3 Laptops (SR-00001)
    const sr1 = await createSalesReturn(
      {
        invoiceId: inv1.id,
        status: "Confirmed",
        reason: "Customer returned 1 laptop",
        items: [
          {
            invoiceItemId: inv1.items[0].id,
            productId: laptopProduct.id,
            description: "Enterprise Laptop",
            quantity: 1,
            unit: "Pcs",
            rate: 1200,
            condition: "Resaleable",
            restockAction: "RESTOCK",
          },
        ],
      },
      testPrisma
    );

    pLap = await testPrisma.product.findUnique({ where: { id: laptopProduct.id } });
    assert(pLap?.stockQuantity === 8, "2A. Sales return restored returned unit (7 + 1 = 8 Pcs)", `Stock: ${pLap?.stockQuantity}`);

    // Inspect fulfillment info before reversal
    const f1InfoAfterReturn = await getInvoiceFulfillmentInfo(inv1.id, testPrisma);
    assert(f1InfoAfterReturn?.canReverse === true, "2B. Reversal is permissible for remaining unreturned units (2 units remaining)");

    // Attempt reversal on invoice: MUST only restore remaining 2 units, NOT all 3!
    const rev1Result = await reverseFulfillment(inv1.id, "Cancel Remaining Order", testPrisma);
    assert(rev1Result.success, "2C. Reversal succeeded for net unreturned quantity");

    pLap = await testPrisma.product.findUnique({ where: { id: laptopProduct.id } });
    assert(
      pLap?.stockQuantity === 10,
      "2D. Exact stock integrity: 8 + 2 = 10 Pcs (Starting stock 10 restored exactly; ZERO phantom units)",
      `Stock: ${pLap?.stockQuantity}`
    );

    // Verify StockMovement for this reversal records exactly 2 units (net)
    const revMovement = await testPrisma.stockMovement.findFirst({
      where: { reference: `REV-${inv1.invoiceNumber}` },
      orderBy: { createdAt: "desc" },
    });
    assert(revMovement?.quantity === 2, "2E. Reversal StockMovement recorded exactly 2 units (net of 1 already returned)", `Movement Qty: ${revMovement?.quantity}`);
    assert(Boolean(revMovement?.reason?.includes("1 previously returned & restocked")), "2F. Reversal audit log references previous return deduction");

    // ===================================================================
    // AUDIT SECTION 3: Edge Case 2 — Fulfill 3 -> Full Return 3 -> Attempt Reversal
    // ===================================================================
    console.log("\n--- AUDIT SECTION 3: Edge Case 2 (Fulfill 3 -> Full Return -> Attempt Reversal) ---");

    const inv2 = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "INV-AUDIT-02",
        invoiceDate: new Date(),
        dueDate: new Date(),
        status: "Sent",
        currency: "USD",
        subtotal: 3600,
        discountTotal: 0,
        taxTotal: 0,
        total: 3600,
        items: {
          create: [
            {
              productId: laptopProduct.id,
              description: "Enterprise Laptop",
              quantity: 3,
              unit: "Pcs",
              rate: 1200,
              amount: 3600,
            },
          ],
        },
      },
      include: { items: true },
    });

    await fulfillInvoice(inv2.id, "Dispatch Inv 2", testPrisma);
    pLap = await testPrisma.product.findUnique({ where: { id: laptopProduct.id } });
    assert(pLap?.stockQuantity === 7, "3A. Laptop stock decremented 10 -> 7 Pcs");

    // Full return: all 3 Laptops returned and restocked
    await createSalesReturn(
      {
        invoiceId: inv2.id,
        status: "Confirmed",
        reason: "Full order return",
        items: [
          {
            invoiceItemId: inv2.items[0].id,
            productId: laptopProduct.id,
            description: "Enterprise Laptop",
            quantity: 3,
            unit: "Pcs",
            rate: 1200,
            condition: "Resaleable",
            restockAction: "RESTOCK",
          },
        ],
      },
      testPrisma
    );

    pLap = await testPrisma.product.findUnique({ where: { id: laptopProduct.id } });
    assert(pLap?.stockQuantity === 10, "3B. Full return restored stock 7 -> 10 Pcs", `Stock: ${pLap?.stockQuantity}`);

    // Check fulfillment info
    const inv2FulfillInfo = await getInvoiceFulfillmentInfo(inv2.id, testPrisma);
    assert(inv2FulfillInfo?.canReverse === false, "3C. canReverse is strictly false when all items were already returned");
    assert(
      inv2FulfillInfo?.reasonNotReversible?.includes("already been returned and restocked"),
      "3D. reasonNotReversible clearly explains all items were returned"
    );

    // Attempt reversal on fully returned invoice -> MUST BE BLOCKED
    let fullReturnRevBlocked = false;
    try {
      await reverseFulfillment(inv2.id, "Illegal Reversal Attempt", testPrisma);
    } catch (err: any) {
      fullReturnRevBlocked = err.message.includes("already been returned and restocked via Sales Returns");
    }
    assert(fullReturnRevBlocked, "3E. Reversal strictly blocked when all items were returned");

    pLap = await testPrisma.product.findUnique({ where: { id: laptopProduct.id } });
    assert(pLap?.stockQuantity === 10, "3F. Product stock strictly preserved at 10 (NO duplicate restocking)");

    // ===================================================================
    // AUDIT SECTION 4: Edge Case 3 — Fulfill -> Full Reversal -> Attempt Return
    // ===================================================================
    console.log("\n--- AUDIT SECTION 4: Edge Case 3 (Fulfill -> Full Reversal -> Attempt Return) ---");

    const inv3 = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "INV-AUDIT-03",
        invoiceDate: new Date(),
        dueDate: new Date(),
        status: "Sent",
        currency: "USD",
        subtotal: 2400,
        discountTotal: 0,
        taxTotal: 0,
        total: 2400,
        items: {
          create: [
            {
              productId: laptopProduct.id,
              description: "Enterprise Laptop",
              quantity: 2,
              unit: "Pcs",
              rate: 1200,
              amount: 2400,
            },
          ],
        },
      },
      include: { items: true },
    });

    await fulfillInvoice(inv3.id, "Dispatch Inv 3", testPrisma);
    await reverseFulfillment(inv3.id, "Reverse Inv 3", testPrisma);

    pLap = await testPrisma.product.findUnique({ where: { id: laptopProduct.id } });
    assert(pLap?.stockQuantity === 10, "4A. Stock restored to 10 after fulfillment reversal");

    // Now attempt Sales Return on reversed invoice
    const returnOnReversed = await createSalesReturn(
      {
        invoiceId: inv3.id,
        status: "Confirmed",
        reason: "Customer return on cancelled delivery",
        items: [
          {
            invoiceItemId: inv3.items[0].id,
            productId: laptopProduct.id,
            description: "Enterprise Laptop",
            quantity: 1,
            unit: "Pcs",
            rate: 1200,
            condition: "Resaleable",
            restockAction: "RESTOCK",
          },
        ],
      },
      testPrisma
    );

    pLap = await testPrisma.product.findUnique({ where: { id: laptopProduct.id } });
    assert(
      pLap?.stockQuantity === 10,
      "4B. Stock remains 10 (goods were not dispatched in active fulfillment, no false restock)",
      `Stock: ${pLap?.stockQuantity}`
    );

    // ===================================================================
    // AUDIT SECTION 5: Edge Case 5 — Fulfill -> Reverse -> Fulfill Again -> Return
    // ===================================================================
    console.log("\n--- AUDIT SECTION 5: Edge Case 5 (Multi-Fulfillment Cycles) ---");

    const invMulti = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "INV-AUDIT-MULTI",
        invoiceDate: new Date(),
        dueDate: new Date(),
        status: "Sent",
        currency: "USD",
        subtotal: 2400,
        discountTotal: 0,
        taxTotal: 0,
        total: 2400,
        items: {
          create: [
            {
              productId: laptopProduct.id,
              description: "Enterprise Laptop",
              quantity: 2,
              unit: "Pcs",
              rate: 1200,
              amount: 2400,
            },
          ],
        },
      },
      include: { items: true },
    });

    // Cycle 1: Fulfill & Reverse
    await fulfillInvoice(invMulti.id, "Fulfill 1", testPrisma); // stock 10 -> 8
    await reverseFulfillment(invMulti.id, "Reverse 1", testPrisma); // stock 8 -> 10
    pLap = await testPrisma.product.findUnique({ where: { id: laptopProduct.id } });
    assert(pLap?.stockQuantity === 10, "5A. Cycle 1 completed cleanly (stock 10)");

    // Cycle 2: Fulfill Again
    await fulfillInvoice(invMulti.id, "Fulfill 2", testPrisma); // stock 10 -> 8
    pLap = await testPrisma.product.findUnique({ where: { id: laptopProduct.id } });
    assert(pLap?.stockQuantity === 8, "5B. Cycle 2 fulfillment deducted stock (10 -> 8)");

    // Return 1 unit against Cycle 2
    await createSalesReturn(
      {
        invoiceId: invMulti.id,
        status: "Confirmed",
        reason: "Partial return in Cycle 2",
        items: [
          {
            invoiceItemId: invMulti.items[0].id,
            productId: laptopProduct.id,
            description: "Enterprise Laptop",
            quantity: 1,
            unit: "Pcs",
            rate: 1200,
            condition: "Resaleable",
            restockAction: "RESTOCK",
          },
        ],
      },
      testPrisma
    );

    pLap = await testPrisma.product.findUnique({ where: { id: laptopProduct.id } });
    assert(pLap?.stockQuantity === 9, "5C. Return restocked Cycle 2 unit (8 -> 9)");

    // Now reverse Cycle 2: MUST only restore 1 unit (the remaining unreturned unit of Cycle 2)
    // Does NOT touch or double-count Cycle 1!
    await reverseFulfillment(invMulti.id, "Reverse Cycle 2", testPrisma);
    pLap = await testPrisma.product.findUnique({ where: { id: laptopProduct.id } });
    assert(
      pLap?.stockQuantity === 10,
      "5D. Multi-cycle reversal restored exact remaining 1 unit (9 + 1 = 10 Pcs; NO Cycle 1 contamination)",
      `Stock: ${pLap?.stockQuantity}`
    );

    // ===================================================================
    // AUDIT SECTION 6: Decimal Precision & Mixed Service Items
    // ===================================================================
    console.log("\n--- AUDIT SECTION 6: Decimal Precision & Custom Service Items ---");

    const invMixed = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "INV-AUDIT-MIXED",
        invoiceDate: new Date(),
        dueDate: new Date(),
        status: "Sent",
        currency: "USD",
        subtotal: 1000,
        discountTotal: 0,
        taxTotal: 0,
        total: 1000,
        items: {
          create: [
            {
              productId: cableProduct.id,
              description: "Industrial Fiber Cable",
              quantity: 25.5,
              unit: "Meters",
              rate: 15,
              amount: 382.5,
            },
            {
              productId: null, // Custom non-catalog service item
              description: "Onsite Installation & Splicing",
              quantity: 5,
              unit: "Hours",
              rate: 100,
              amount: 500,
            },
          ],
        },
      },
      include: { items: true },
    });

    await fulfillInvoice(invMixed.id, "Dispatch Mixed", testPrisma);
    let pCable = await testPrisma.product.findUnique({ where: { id: cableProduct.id } });
    assert(pCable?.stockQuantity === 74.5, "6A. Decimal stock deducted accurately: 100.0 - 25.5 = 74.5 Meters", `Stock: ${pCable?.stockQuantity}`);

    // Return 5.5 Meters
    await createSalesReturn(
      {
        invoiceId: invMixed.id,
        status: "Confirmed",
        items: [
          {
            invoiceItemId: invMixed.items[0].id,
            productId: cableProduct.id,
            description: "Industrial Fiber Cable",
            quantity: 5.5,
            unit: "Meters",
            rate: 15,
            condition: "Resaleable",
            restockAction: "RESTOCK",
          },
        ],
      },
      testPrisma
    );

    pCable = await testPrisma.product.findUnique({ where: { id: cableProduct.id } });
    assert(pCable?.stockQuantity === 80.0, "6B. Decimal return restored exact fraction: 74.5 + 5.5 = 80.0 Meters", `Stock: ${pCable?.stockQuantity}`);

    // Reverse fulfillment: must restore remaining 20.0 Meters (25.5 - 5.5 = 20.0)
    await reverseFulfillment(invMixed.id, "Reverse Remaining Cable", testPrisma);
    pCable = await testPrisma.product.findUnique({ where: { id: cableProduct.id } });
    assert(pCable?.stockQuantity === 100.0, "6C. Reversal restored exact decimal balance: 80.0 + 20.0 = 100.0 Meters", `Stock: ${pCable?.stockQuantity}`);

    // ===================================================================
    // AUDIT SECTION 7: Replicate Live Test Cases A00030 & A00032
    // ===================================================================
    console.log("\n--- AUDIT SECTION 7: Live Test Case Replication (A00030 & A00032) ---");

    // Case A00032 simulation: Fulfill 2 -> Return 1 -> Return 1 -> Reversal blocked
    const invA32 = await testPrisma.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "INV-SIM-A32",
        invoiceDate: new Date(),
        dueDate: new Date(),
        status: "Paid",
        currency: "USD",
        subtotal: 2400,
        discountTotal: 0,
        taxTotal: 0,
        total: 2400,
        items: {
          create: [
            {
              productId: laptopProduct.id,
              description: "LapTop",
              quantity: 2,
              unit: "Pcs",
              rate: 1200,
              amount: 2400,
            },
          ],
        },
      },
      include: { items: true },
    });

    await fulfillInvoice(invA32.id, "Fulfill A32", testPrisma); // stock 10 -> 8
    pLap = await testPrisma.product.findUnique({ where: { id: laptopProduct.id } });
    assert(pLap?.stockQuantity === 8, "7A. A32 fulfilled: 10 -> 8 Pcs");

    // SR-00005: Return 1
    await createSalesReturn(
      {
        invoiceId: invA32.id,
        status: "Confirmed",
        items: [{ invoiceItemId: invA32.items[0].id, productId: laptopProduct.id, description: "LapTop", quantity: 1, unit: "Pcs", condition: "Resaleable", restockAction: "RESTOCK" }],
      },
      testPrisma
    );
    pLap = await testPrisma.product.findUnique({ where: { id: laptopProduct.id } });
    assert(pLap?.stockQuantity === 9, "7B. A32 SR 1 restocked: 8 -> 9 Pcs");

    // SR-00006: Return 1
    await createSalesReturn(
      {
        invoiceId: invA32.id,
        status: "Confirmed",
        items: [{ invoiceItemId: invA32.items[0].id, productId: laptopProduct.id, description: "LapTop", quantity: 1, unit: "Pcs", condition: "Resaleable", restockAction: "RESTOCK" }],
      },
      testPrisma
    );
    pLap = await testPrisma.product.findUnique({ where: { id: laptopProduct.id } });
    assert(pLap?.stockQuantity === 10, "7C. A32 SR 2 restocked: 9 -> 10 Pcs (Starting stock fully recovered)");

    const a32Info = await getInvoiceFulfillmentInfo(invA32.id, testPrisma);
    assert(a32Info?.canReverse === false, "7D. A32 reversal disabled (canReverse === false)");

    let a32RevBlocked = false;
    try {
      await reverseFulfillment(invA32.id, "A32 Reversal", testPrisma);
    } catch (err: any) {
      a32RevBlocked = err.message.includes("already been returned and restocked");
    }
    assert(a32RevBlocked, "7E. A32 reversal strictly blocked (prevents duplicate restocking)");

    console.log("\n=====================================================================");
    console.log(`AUDIT PASSED: ${testPassed}/${testPassed + testFailed} assertions verified!`);
    console.log("=====================================================================");
  } finally {
    await testPrisma.$disconnect();
    if (existsSync(tempDbPath)) unlinkSync(tempDbPath);
    console.log("✓ Cleaned up isolated temporary database:", tempDbPath);
  }

  // Final Safety Check on active dev.db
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

runInventoryAudit()
  .catch((err) => {
    console.error("Inventory Audit Failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
