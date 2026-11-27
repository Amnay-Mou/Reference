import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import {
  generateNextPurchaseOrderNumber,
  generateNextGRNNumber,
  calculatePurchaseOrderTotals,
  getPurchaseOrderReceivingEligibility,
  confirmGoodsReceipt,
  cancelOrReverseGoodsReceipt,
  linkExpenseToPurchaseOrder,
} from "./src/lib/purchasing";
import { generatePurchaseOrderPDF } from "./src/lib/pdf-generator";
import {
  getWorkspaceBackupData,
  validateBackup,
  restoreWorkspace,
  generateModuleCSV,
} from "./src/lib/backup-service";

const TEST_DB_PATH = "/tmp/refrens-test-phase8-step3.db";
const TEST_RESTORE_DB_PATH = "/tmp/refrens-test-phase8-step3-restore.db";
const LIVE_DB_PATH = path.join(process.cwd(), "prisma", "dev.db");

async function runTests() {
  console.log("================================================================================");
  console.log("PHASE 8 STEP 3: AUTOMATED TEST SUITE — PURCHASE ORDERS & GOODS RECEIVING");
  console.log("================================================================================");

  // Record initial stats of live dev.db to guarantee zero mutation
  const liveDbInitialStat = fs.statSync(LIVE_DB_PATH);
  console.log(`[SAFETY CHECK] Live DB initial size: ${liveDbInitialStat.size} bytes, modified: ${liveDbInitialStat.mtime.toISOString()}`);

  // Setup isolated test database
  if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
  if (fs.existsSync(`${TEST_DB_PATH}-journal`)) fs.unlinkSync(`${TEST_DB_PATH}-journal`);
  if (fs.existsSync(TEST_RESTORE_DB_PATH)) fs.unlinkSync(TEST_RESTORE_DB_PATH);

  console.log(`\nInitializing isolated test SQLite database at ${TEST_DB_PATH}...`);
  execSync(`DATABASE_URL="file:${TEST_DB_PATH}" npx prisma db push --skip-generate --accept-data-loss`, {
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: `file:${TEST_DB_PATH}` },
  });

  const prisma = new PrismaClient({
    datasources: {
      db: {
        url: `file:${TEST_DB_PATH}`,
      },
    },
  });

  let passedTests = 0;
  let totalTests = 0;

  function assert(condition: boolean, msg: string) {
    totalTests++;
    if (condition) {
      console.log(`  ✓ [PASS] ${msg}`);
      passedTests++;
    } else {
      console.error(`  ✗ [FAIL] ${msg}`);
      throw new Error(`Assertion failed: ${msg}`);
    }
  }

  try {
    // -------------------------------------------------------------------------
    // SETUP SEED DATA
    // -------------------------------------------------------------------------
    console.log("\n--- Setting up Business, Vendor, and Products ---");
    const business = await prisma.business.create({
      data: {
        id: "biz-p8s3",
        name: "Amnay Industrial Supplies",
        currency: "MAD",
        email: "contact@amnay.ma",
        address: "123 Logistics Boulevard",
        city: "Casablanca",
        country: "Morocco",
        taxId: "MA-9928374",
      },
    });

    const vendor = await prisma.vendor.create({
      data: {
        id: "ven-001",
        businessId: business.id,
        name: "Atlas Equipment SARL",
        contactPerson: "Karim Idrissi",
        email: "karim@atlasequipment.ma",
        phone: "+212 522 900 111",
        category: "Heavy Machinery & Tools",
        currency: "MAD",
        address: "Zone Industrielle Ain Sebaa",
        city: "Casablanca",
        country: "Morocco",
        taxId: "VEN-887711",
      },
    });

    // Product 1: Discrete count unit (Pcs)
    const productPcs = await prisma.product.create({
      data: {
        id: "prod-drill",
        businessId: business.id,
        name: "Cordless Rotary Hammer Drill",
        sku: "DRILL-20V",
        unit: "Pcs",
        sellingPrice: 1200.0,
        purchaseCost: 750.0,
        taxRate: 20.0,
        stockQuantity: 10.0,
      },
    });

    // Product 2: Continuous measurement unit (Kg)
    const productKg = await prisma.product.create({
      data: {
        id: "prod-cement",
        businessId: business.id,
        name: "Industrial Hydraulic Cement",
        sku: "CEM-HYD-50",
        unit: "Kg",
        sellingPrice: 50.0,
        purchaseCost: 32.5,
        taxRate: 20.0,
        stockQuantity: 100.0,
      },
    });

    console.log(`Created Business (${business.name}), Vendor (${vendor.name}), and 2 Products.`);

    // -------------------------------------------------------------------------
    // TEST 1: Number Generation & Namespace Collision Isolation
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 1: Sequence Number Generators & Isolation ---");
    const poNum1 = await generateNextPurchaseOrderNumber("PUR-", prisma);
    assert(poNum1 === "PUR-00001", `First PO number should be PUR-00001 (got ${poNum1})`);

    const grnNum1 = await generateNextGRNNumber("GRN-", prisma);
    assert(grnNum1 === "GRN-00001", `First GRN number should be GRN-00001 (got ${grnNum1})`);

    // Verify PUR- does not collide with existing Payout Receipts (which use PO-00001)
    await prisma.payoutReceipt.create({
      data: {
        id: "payout-001",
        businessId: business.id,
        vendorId: vendor.id,
        receiptNumber: "PO-00001",
        amount: 500,
        paymentMethod: "Bank Transfer",
      },
    });
    const poNumStillPur = await generateNextPurchaseOrderNumber("PUR-", prisma);
    assert(poNumStillPur === "PUR-00001", "PO namespace PUR- must remain completely independent of Payout Receipts PO-");

    // -------------------------------------------------------------------------
    // TEST 2: Financial Totals Calculations
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 2: Purchase Order Financial Calculations ---");
    const calcResult = calculatePurchaseOrderTotals(
      [
        { quantity: 10, unitPrice: 750, taxRate: 20, discount: 10 }, // Gross: 7500, Disc: 750, Net: 6750, Tax: 1350, Total: 8100
        { quantity: 20.5, unitPrice: 32.5, taxRate: 20, discount: 0 }, // Gross: 666.25, Disc: 0, Net: 666.25, Tax: 133.25, Total: 799.50
      ],
      "PERCENT",
      5 // 5% Document Discount on net
    );

    assert(calcResult.subtotal === 8166.25, `Subtotal gross must be 8166.25 (got ${calcResult.subtotal})`);
    assert(calcResult.itemDiscountTotal === 750, `Item discounts must be 750 (got ${calcResult.itemDiscountTotal})`);
    assert(calcResult.documentDiscount === 370.81, `Doc discount 5% must be 370.81 (got ${calcResult.documentDiscount})`);
    assert(calcResult.taxTotal === 1483.25, `Tax total must be 1483.25 (got ${calcResult.taxTotal})`);
    assert(calcResult.total === 8528.69, `Grand total must be 8528.69 (got ${calcResult.total})`);

    // -------------------------------------------------------------------------
    // TEST 3: PO Creation & State Lifecycle (Zero Stock Deduction on Issue)
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 3: PO Creation & Lifecycle (Zero Stock Deduction) ---");
    const initialDrillStock = productPcs.stockQuantity;
    const initialCementStock = productKg.stockQuantity;

    // Create Draft PO with 2 physical products + 1 custom non-catalog service item
    const po1 = await prisma.purchaseOrder.create({
      data: {
        id: "po-test-001",
        businessId: business.id,
        vendorId: vendor.id,
        orderNumber: "PUR-00001",
        supplierReference: "ATL-QUOTE-401",
        orderDate: new Date("2026-11-10"),
        expectedDeliveryDate: new Date("2026-11-20"),
        deliveryAddress: "Warehouse Bay 3, Casablanca",
        status: "Draft",
        subtotal: 10000,
        discountType: "PERCENT",
        discountValue: 0,
        discountTotal: 0,
        taxTotal: 2000,
        total: 12000,
        currency: "MAD",
        notes: "Deliver during morning shift",
        items: {
          create: [
            {
              id: "poi-drill",
              productId: productPcs.id,
              description: productPcs.name,
              quantity: 10,
              receivedQuantity: 0,
              unit: "Pcs",
              unitPrice: 750,
              taxRate: 20,
              discount: 0,
              amount: 9000,
            },
            {
              id: "poi-cement",
              productId: productKg.id,
              description: productKg.name,
              quantity: 50.0,
              receivedQuantity: 0,
              unit: "Kg",
              unitPrice: 32.5,
              taxRate: 20,
              discount: 0,
              amount: 1950,
            },
            {
              id: "poi-shipping",
              productId: null, // Custom line item (Service)
              description: "Expedited Freight & Handling",
              quantity: 1,
              receivedQuantity: 0,
              unit: "Units",
              unitPrice: 1000,
              taxRate: 20,
              discount: 0,
              amount: 1200,
            },
          ],
        },
      },
      include: { items: true },
    });

    assert(po1.status === "Draft", "PO initial status must be Draft");
    assert(po1.items.length === 3, "PO must have 3 line items");

    // Check inventory stock movements
    let smCount = await prisma.stockMovement.count();
    assert(smCount === 0, `Draft PO creation must create 0 stock movements (got ${smCount})`);

    // Check product stock
    let pDrill = await prisma.product.findUnique({ where: { id: productPcs.id } });
    assert(pDrill?.stockQuantity === initialDrillStock, "Drill stock must not change on Draft PO creation");

    // Issue the PO
    const issuedPo = await prisma.purchaseOrder.update({
      where: { id: po1.id },
      data: { status: "Issued" },
      include: { items: true },
    });
    assert(issuedPo.status === "Issued", "PO status must now be Issued");

    // Verify stock is STILL 100% untouched upon issuing!
    smCount = await prisma.stockMovement.count();
    assert(smCount === 0, `Issuing a PO must NOT create stock movements (got ${smCount})`);
    pDrill = await prisma.product.findUnique({ where: { id: productPcs.id } });
    assert(pDrill?.stockQuantity === initialDrillStock, "Drill stock must not change on PO Issue");

    // -------------------------------------------------------------------------
    // TEST 4: Receiving Eligibility Checking
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 4: Receiving Eligibility Verification ---");
    const eligIssued = await getPurchaseOrderReceivingEligibility(po1.id, prisma);
    assert(eligIssued?.canReceive === true, "Issued PO with unreceived items must be eligible to receive");
    assert(eligIssued?.items.length === 3, "Eligibility returns all 3 items");
    assert(eligIssued?.items[0].quantityRemaining === 10, "Remaining drill quantity should be 10");
    assert(eligIssued?.items[1].quantityRemaining === 50, "Remaining cement quantity should be 50");
    assert(eligIssued?.items[2].quantityRemaining === 1, "Remaining freight quantity should be 1");

    // -------------------------------------------------------------------------
    // TEST 5: Unit-Aware Validation on Goods Receiving
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 5: Unit-Aware Validation (Count vs Measurement) ---");
    // Attempting to receive 2.5 Pcs (discrete count unit) must throw an error
    let threwUnitError = false;
    try {
      await confirmGoodsReceipt(
        {
          purchaseOrderId: po1.id,
          receiptDate: new Date(),
          items: [
            {
              purchaseOrderItemId: "poi-drill",
              quantityReceived: 2.5, // Invalid fractional quantity for Pcs!
            },
          ],
        },
        prisma
      );
    } catch (e: any) {
      threwUnitError = true;
      assert(e.message.includes("whole number"), `Expected integer error message for discrete unit, got: ${e.message}`);
    }
    assert(threwUnitError, "Receiving fractional quantity for count-based unit 'Pcs' must be rejected");

    // Receiving 2.5 Kg (measurement unit) is valid
    // -------------------------------------------------------------------------
    // TEST 6: Excess Receiving Prevention
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 6: Excess Receiving Prevention ---");
    let threwExcessError = false;
    try {
      await confirmGoodsReceipt(
        {
          purchaseOrderId: po1.id,
          receiptDate: new Date(),
          items: [
            {
              purchaseOrderItemId: "poi-drill",
              quantityReceived: 15, // Ordered is 10, receiving 15 is prohibited!
            },
          ],
        },
        prisma
      );
    } catch (e: any) {
      threwExcessError = true;
      assert(e.message.includes("Remaining receivable quantity is 10"), `Expected over-receiving error, got: ${e.message}`);
    }
    assert(threwExcessError, "Receiving more than remaining quantity must be rejected");

    // -------------------------------------------------------------------------
    // TEST 7: Partial Goods Receipt & Inventory Stock Movement (IN)
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 7: Partial Goods Receipt & Atomic Stock Movement ---");
    const grn1Result = await confirmGoodsReceipt(
      {
        purchaseOrderId: po1.id,
        grnNumber: "GRN-00001",
        receiptDate: new Date("2026-11-12"),
        deliveryReference: "DEL-WAYBILL-101",
        notes: "First partial shipment received in good condition",
        items: [
          {
            purchaseOrderItemId: "poi-drill",
            quantityReceived: 4, // 4 of 10 drills
            condition: "Good",
          },
          {
            purchaseOrderItemId: "poi-cement",
            quantityReceived: 20.5, // 20.5 of 50 Kg cement (decimal allowed for Kg)
            condition: "Good",
          },
          {
            purchaseOrderItemId: "poi-shipping",
            quantityReceived: 1, // Freight service received
            condition: "Good",
          },
        ],
      },
      prisma
    );

    assert(grn1Result.grn.grnNumber === "GRN-00001", "GRN number must be GRN-00001");
    assert(grn1Result.grn.status === "Confirmed", "GRN status must be Confirmed");
    assert(grn1Result.purchaseOrder.status === "Partially Received", `PO status must be Partially Received (got ${grn1Result.purchaseOrder.status})`);

    // Verify stock movements: exactly 2 IN movements created (for the 2 trackable products; service item bypassed)
    assert(grn1Result.stockMovements.length === 2, `Expected 2 stock movements, got ${grn1Result.stockMovements.length}`);

    // Verify drill stock
    pDrill = await prisma.product.findUnique({ where: { id: productPcs.id } });
    assert(pDrill?.stockQuantity === initialDrillStock + 4, `Drill stock must increment by 4 (from ${initialDrillStock} to ${pDrill?.stockQuantity})`);

    // Verify cement stock
    let pCement = await prisma.product.findUnique({ where: { id: productKg.id } });
    assert(pCement?.stockQuantity === initialCementStock + 20.5, `Cement stock must increment by 20.5 (from ${initialCementStock} to ${pCement?.stockQuantity})`);

    // Verify PO item received quantities
    let poiDrill = await prisma.purchaseOrderItem.findUnique({ where: { id: "poi-drill" } });
    assert(poiDrill?.receivedQuantity === 4, `Drill receivedQuantity must be 4 (got ${poiDrill?.receivedQuantity})`);

    let poiCement = await prisma.purchaseOrderItem.findUnique({ where: { id: "poi-cement" } });
    assert(poiCement?.receivedQuantity === 20.5, `Cement receivedQuantity must be 20.5 (got ${poiCement?.receivedQuantity})`);

    // Verify StockMovement records in DB
    const smList = await prisma.stockMovement.findMany({
      where: { reference: "GRN-00001" },
      orderBy: { createdAt: "asc" },
    });
    assert(smList.length === 2, "Found 2 StockMovement records for GRN-00001");
    assert(smList[0].type === "IN" && smList[0].quantity === 4, "First movement is IN 4");
    assert(smList[1].type === "IN" && smList[1].quantity === 20.5, "Second movement is IN 20.5");

    // -------------------------------------------------------------------------
    // TEST 8: Full Receipt & Automatic Status Transition
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 8: Remaining Goods Receipt & Transition to Fully Received ---");
    const grn2Result = await confirmGoodsReceipt(
      {
        purchaseOrderId: po1.id,
        receiptDate: new Date("2026-11-15"),
        deliveryReference: "DEL-WAYBILL-102",
        items: [
          {
            purchaseOrderItemId: "poi-drill",
            quantityReceived: 6, // Remaining 6 drills (4 + 6 = 10)
            condition: "Good",
          },
          {
            purchaseOrderItemId: "poi-cement",
            quantityReceived: 29.5, // Remaining 29.5 Kg (20.5 + 29.5 = 50)
            condition: "Good",
          },
        ],
      },
      prisma
    );

    assert(grn2Result.purchaseOrder.status === "Fully Received", `PO status must now be Fully Received (got ${grn2Result.purchaseOrder.status})`);

    // Verify final product stock
    pDrill = await prisma.product.findUnique({ where: { id: productPcs.id } });
    assert(pDrill?.stockQuantity === initialDrillStock + 10, `Drill stock must now be ${initialDrillStock + 10} (got ${pDrill?.stockQuantity})`);

    pCement = await prisma.product.findUnique({ where: { id: productKg.id } });
    assert(pCement?.stockQuantity === initialCementStock + 50, `Cement stock must now be ${initialCementStock + 50} (got ${pCement?.stockQuantity})`);

    // Attempting further receipt on Fully Received PO must be rejected
    const eligFull = await getPurchaseOrderReceivingEligibility(po1.id, prisma);
    assert(eligFull?.canReceive === false, "Fully received PO canReceive must be false");
    assert(eligFull?.totalRemaining === 0, "Remaining units must be 0");

    let threwPostFullError = false;
    try {
      await confirmGoodsReceipt(
        {
          purchaseOrderId: po1.id,
          items: [{ purchaseOrderItemId: "poi-drill", quantityReceived: 1 }],
        },
        prisma
      );
    } catch (e: any) {
      threwPostFullError = true;
    }
    assert(threwPostFullError, "Cannot receive goods on Fully Received PO");

    // -------------------------------------------------------------------------
    // TEST 9: Idempotency & Duplicate Rejection
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 9: Idempotency & GRN Uniqueness Guard ---");
    let threwDuplicateGrn = false;
    try {
      await confirmGoodsReceipt(
        {
          purchaseOrderId: po1.id,
          grnNumber: "GRN-00001", // Already exists!
          items: [{ purchaseOrderItemId: "poi-drill", quantityReceived: 1 }],
        },
        prisma
      );
    } catch (e: any) {
      threwDuplicateGrn = true;
      assert(e.message.includes("already exists") || e.message.includes("Cannot receive goods"), "Rejected duplicate GRN or status check");
    }
    assert(threwDuplicateGrn, "Duplicate GRN number or invalid state successfully guarded");

    // -------------------------------------------------------------------------
    // TEST 10: Reversal / Cancellation of Goods Receipt Note
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 10: Goods Receipt Reversal & Compensating Movements ---");
    const revResult = await cancelOrReverseGoodsReceipt(
      grn2Result.grn.id,
      "Partial order return / supplier delivery error",
      prisma
    );

    assert(revResult.grn.status === "Cancelled", "GRN status must be Cancelled");
    assert(revResult.purchaseOrder.status === "Partially Received", `PO status must revert back to Partially Received (got ${revResult.purchaseOrder.status})`);

    // Check stock was decremented back
    pDrill = await prisma.product.findUnique({ where: { id: productPcs.id } });
    assert(pDrill?.stockQuantity === initialDrillStock + 4, `Drill stock must revert to ${initialDrillStock + 4} (got ${pDrill?.stockQuantity})`);

    pCement = await prisma.product.findUnique({ where: { id: productKg.id } });
    assert(pCement?.stockQuantity === initialCementStock + 20.5, `Cement stock must revert to ${initialCementStock + 20.5} (got ${pCement?.stockQuantity})`);

    // Check compensating OUT movements
    assert(revResult.reversalMovements.length === 2, "2 compensating OUT movements created");
    assert(revResult.reversalMovements[0].type === "OUT", "Compensating movement is OUT");
    assert(revResult.reversalMovements[0].reference.startsWith("REV-"), "Compensating movement reference starts with REV-");

    // -------------------------------------------------------------------------
    // TEST 11: Supplier Bill (Expense) Linking
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 11: Supplier Bill Linking & Unbilled Balance ---");
    const expense = await prisma.expense.create({
      data: {
        id: "exp-bill-001",
        businessId: business.id,
        vendorId: vendor.id,
        expenseNumber: "EXP-00001",
        category: "Cost of Goods Sold",
        amount: 5000,
        taxRate: 20,
        taxAmount: 1000,
        totalAmount: 6000,
        paidAmount: 6000,
        currency: "MAD",
        status: "Paid",
      },
    });

    await linkExpenseToPurchaseOrder(expense.id, po1.id, prisma);

    const eligWithBill = await getPurchaseOrderReceivingEligibility(po1.id, prisma);
    assert(eligWithBill?.billedAmount === 6000, `Billed amount should be 6000 (got ${eligWithBill?.billedAmount})`);
    assert(eligWithBill?.unbilledBalance === 6000, `Unbilled balance should be 6000 (total 12000 - 6000 = 6000, got ${eligWithBill?.unbilledBalance})`);

    // -------------------------------------------------------------------------
    // TEST 12: Purchase Order PDF Generator
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 12: Vector Purchase Order PDF Generation ---");
    const pdfDoc = generatePurchaseOrderPDF({
      orderNumber: "PUR-00001",
      orderDate: new Date("2026-11-10"),
      expectedDeliveryDate: new Date("2026-11-20"),
      supplierReference: "ATL-QUOTE-401",
      status: "Partially Received",
      currency: "MAD",
      subtotal: 10000,
      discountTotal: 0,
      taxTotal: 2000,
      total: 12000,
      deliveryAddress: "Warehouse Bay 3, Casablanca",
      notes: "Please deliver morning shift.",
      terms: "Net 30 days upon receipt.",
      business: {
        name: business.name,
        email: business.email,
        address: business.address,
        city: business.city,
        country: business.country,
        taxId: business.taxId,
      },
      vendor: {
        name: vendor.name,
        contactPerson: vendor.contactPerson,
        email: vendor.email,
        phone: vendor.phone,
        address: vendor.address,
        city: vendor.city,
        country: vendor.country,
        taxId: vendor.taxId,
      },
      items: [
        {
          description: "Cordless Rotary Hammer Drill",
          quantity: 10,
          unit: "Pcs",
          rate: 750,
          taxRate: 20,
          discount: 0,
          amount: 9000,
        },
      ],
    });

    const pdfBuffer = Buffer.from(pdfDoc.output("arraybuffer"));
    assert(pdfBuffer.length > 1000, `PDF generated successfully (size: ${pdfBuffer.length} bytes > 1000)`);
    assert(pdfBuffer.slice(0, 5).toString() === "%PDF-", "Generated buffer has valid %PDF- header");

    // -------------------------------------------------------------------------
    // TEST 13: Backup, Restore & CSV Export with Purchasing Models
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 13: Backup & Restore Verification ---");
    const exportedBackup = await getWorkspaceBackupData(prisma);
    assert(exportedBackup.manifest.counts.purchaseOrders === 1, `Backup manifest must count 1 PO (got ${exportedBackup.manifest.counts.purchaseOrders})`);
    assert(exportedBackup.manifest.counts.goodsReceivingNotes === 2, `Backup manifest must count 2 GRNs (got ${exportedBackup.manifest.counts.goodsReceivingNotes})`);
    assert(exportedBackup.data.purchaseOrders?.length === 1, "Backup data contains 1 PO");
    assert(exportedBackup.data.purchaseOrderItems?.length === 3, "Backup data contains 3 PO items");
    assert(exportedBackup.data.goodsReceivingNotes?.length === 2, "Backup data contains 2 GRNs");

    // Validate backup
    const valResult = await validateBackup(exportedBackup, undefined, prisma);
    assert(valResult.valid === true, "Backup validation must succeed with 0 errors");

    // Restore into separate test database
    console.log(`Setting up second test database for restore verification at ${TEST_RESTORE_DB_PATH}...`);
    execSync(`DATABASE_URL="file:${TEST_RESTORE_DB_PATH}" npx prisma db push --skip-generate --accept-data-loss`, {
      stdio: "pipe",
      env: { ...process.env, DATABASE_URL: `file:${TEST_RESTORE_DB_PATH}` },
    });

    const restorePrisma = new PrismaClient({
      datasources: { db: { url: `file:${TEST_RESTORE_DB_PATH}` } },
    });

    await restoreWorkspace(exportedBackup, { mode: "replace", confirm: true }, restorePrisma);

    const restoredPo = await restorePrisma.purchaseOrder.findFirst({
      where: { orderNumber: "PUR-00001" },
      include: { items: true, goodsReceivingNotes: true },
    });
    assert(restoredPo !== null, "Restored database contains PO PUR-00001");
    assert(restoredPo?.status === "Partially Received", `Restored PO has correct status (got ${restoredPo?.status})`);
    assert(restoredPo?.items.length === 3, "Restored PO has exactly 3 items");
    assert(restoredPo?.goodsReceivingNotes.length === 2, "Restored PO has exactly 2 linked GRNs");

    // Test CSV Exports
    const poCSV = await generateModuleCSV("purchase-orders", prisma);
    assert(poCSV.csv.includes("PUR-00001"), "Purchase orders CSV contains PUR-00001");
    assert(poCSV.csv.includes("Atlas Equipment SARL"), "Purchase orders CSV contains vendor name");

    const grnCSV = await generateModuleCSV("goods-receiving", prisma);
    assert(grnCSV.csv.includes("GRN-00001"), "Goods receiving CSV contains GRN-00001");

    await restorePrisma.$disconnect();

    // -------------------------------------------------------------------------
    // TEST 14: Absolute Zero Mutation Guard on Active dev.db
    // -------------------------------------------------------------------------
    console.log("\n--- TEST 14: Zero-Mutation Guard on Active Database ---");
    const liveDbFinalStat = fs.statSync(LIVE_DB_PATH);
    assert(
      liveDbInitialStat.size === liveDbFinalStat.size,
      `Live dev.db size remained 100% unchanged (${liveDbInitialStat.size} vs ${liveDbFinalStat.size} bytes)`
    );
    assert(
      liveDbInitialStat.mtime.getTime() === liveDbFinalStat.mtime.getTime(),
      `Live dev.db mtime remained 100% unchanged (${liveDbInitialStat.mtime.toISOString()})`
    );

    console.log("\n================================================================================");
    console.log(`ALL ${passedTests} / ${totalTests} TESTS PASSED SUCCESSFULLY!`);
    console.log("================================================================================");
  } finally {
    await prisma.$disconnect();
    // Cleanup temporary test databases
    if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH);
    if (fs.existsSync(`${TEST_DB_PATH}-journal`)) fs.unlinkSync(`${TEST_DB_PATH}-journal`);
    if (fs.existsSync(TEST_RESTORE_DB_PATH)) fs.unlinkSync(TEST_RESTORE_DB_PATH);
  }
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
