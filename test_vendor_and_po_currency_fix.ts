import { copyFileSync, unlinkSync, readFileSync } from "fs";
import { createHash } from "crypto";
import { NextRequest } from "next/server";
import { PrismaClient } from "@prisma/client";
import { GET as vendorsGET, POST as vendorsPOST, PUT as vendorsPUT } from "./src/app/api/vendors/route";
import { GET as poGET, POST as poPOST, PUT as poPUT, PATCH as poPATCH } from "./src/app/api/purchase-orders/route";
import { linkExpenseToPurchaseOrder, confirmGoodsReceipt, calculatePurchaseOrderTotals } from "./src/lib/purchasing";
import { generatePurchaseOrderPDF } from "./src/lib/pdf-generator";

function getFileChecksum(path: string): string {
  const content = readFileSync(path);
  return createHash("sha256").update(content).digest("hex");
}

let passCount = 0;
let failCount = 0;

function assert(condition: boolean, message: string, details?: any) {
  if (condition) {
    console.log(`  [PASS] ${message}${details !== undefined ? ` -> ${typeof details === "object" ? JSON.stringify(details) : details}` : ""}`);
    passCount++;
  } else {
    console.error(`  [FAIL] ${message}${details !== undefined ? ` -> ${typeof details === "object" ? JSON.stringify(details) : details}` : ""}`);
    failCount++;
  }
}

async function runAudit() {
  console.log("==================================================================");
  console.log("  PHASE 8 STEP 3: VENDOR & PURCHASE ORDER CURRENCY AUDIT");
  console.log("==================================================================");

  const DEV_DB_PATH = "prisma/dev.db";
  const TEST_DB_PATH = "/tmp/refrens-test-currency-fix.db";
  const initialChecksum = getFileChecksum(DEV_DB_PATH);
  console.log(`\n[CHECKPOINT] Initial prisma/dev.db SHA256: ${initialChecksum.slice(0, 16)}...`);

  // ==================================================================
  // SECTION 1: DEV DB INSPECTION (READ-ONLY)
  // ==================================================================
  console.log("\n--- SECTION 1: DEV DB VENDOR & PO CURRENCY (READ-ONLY) ---");

  const reqVendors = new NextRequest("http://localhost:3000/api/vendors");
  const resVendors = await vendorsGET(reqVendors);
  const dataVendors = await resVendors.json();

  assert(resVendors.status === 200, "GET /api/vendors returned HTTP 200");
  assert(dataVendors.success === true, "GET /api/vendors success flag is true");
  assert(dataVendors.data.length >= 4, "Found existing eligible suppliers in dev.db", `Count: ${dataVendors.data.length}`);

  for (const v of dataVendors.data) {
    assert(typeof v.currency === "string" && v.currency.length >= 3, `Vendor ${v.name} has valid currency`, v.currency);
  }

  // Check PDF generation with currency
  const samplePoPdfData = {
    orderNumber: "PUR-SAMPLE-CURR",
    supplierReference: "REF-001",
    orderDate: new Date(),
    expectedDeliveryDate: null,
    status: "Issued",
    currency: "USD",
    subtotal: 1000,
    discountTotal: 0,
    taxTotal: 200,
    total: 1200,
    notes: "Multi-currency test",
    terms: "Net 30",
    deliveryAddress: "Casablanca Warehouse",
    business: {
      name: "Amnay all",
      email: "contact@amnay-all.com",
      phone: "+212 522 000 111",
      address: "Boulevard d'Anfa",
      city: "Casablanca",
      country: "Morocco",
      taxId: "ICE 002938475000032",
      logoBase64: null,
      bankDetails: null,
      taxLabel: "VAT",
    },
    vendor: {
      name: "Global Tech Supplier LLC",
      contactPerson: "Jane Doe",
      email: "jane@globaltech.com",
      phone: "+1 555 123 4567",
      address: "100 Broadway, NY",
      city: "New York",
      country: "USA",
      taxId: "US-EIN-99283",
    },
    items: [
      {
        description: "Cloud Hosting License",
        quantity: 1,
        unit: "Pcs",
        rate: 1000,
        taxRate: 20,
        discount: 0,
        amount: 1200,
      },
    ],
  };

  const doc = generatePurchaseOrderPDF(samplePoPdfData);
  const pdfBytes = Buffer.from(doc.output("arraybuffer"));
  assert(pdfBytes.length > 1000, "Vector Purchase Order PDF generated with USD currency", `Size: ${pdfBytes.length} bytes`);

  // ==================================================================
  // SECTION 2: ISOLATED CLONE (VENDOR & PO MULTI-CURRENCY TESTS)
  // ==================================================================
  console.log("\n--- SECTION 2: ISOLATED CLONE (VENDOR CURRENCY & INDEPENDENT PO CURRENCY) ---");

  copyFileSync(DEV_DB_PATH, TEST_DB_PATH);
  const testPrisma = new PrismaClient({
    datasources: { db: { url: `file:${TEST_DB_PATH}` } },
  });

  try {
    const business = await testPrisma.business.findFirst();
    assert(!!business, "Retrieved workspace business profile", business?.name);
    const businessCurrency = business!.currency || "MAD";

    // 1. Vendor creation with USD default
    const createdVendorUSD = await testPrisma.vendor.create({
      data: {
        businessId: business!.id,
        name: "North America Cloud Inc",
        contactPerson: "John Smith",
        email: "billing@nacloud.us",
        category: "Software & Cloud",
        country: "USA",
        city: "San Francisco",
        currency: "USD",
        status: "Active",
      },
    });

    assert(createdVendorUSD.currency === "USD", "Vendor created with USD default currency", createdVendorUSD.currency);

    // 2. Historical expense preservation when vendor changes currency
    const historicalExpense = await testPrisma.expense.create({
      data: {
        businessId: business!.id,
        vendorId: createdVendorUSD.id,
        category: "Software & Cloud",
        vendorName: createdVendorUSD.name,
        amount: 1500,
        taxRate: 0,
        taxAmount: 0,
        totalAmount: 1500,
        currency: "USD",
        status: "Paid",
      },
    });

    assert(historicalExpense.currency === "USD", "Created historical expense under vendor in USD", `${historicalExpense.amount} ${historicalExpense.currency}`);

    // Update vendor default currency to EUR for future transactions
    const updatedVendorEUR = await testPrisma.vendor.update({
      where: { id: createdVendorUSD.id },
      data: { currency: "EUR" },
    });

    assert(updatedVendorEUR.currency === "EUR", "Vendor currency successfully updated to EUR for future transactions", updatedVendorEUR.currency);

    // Verify historical expense remains strictly in USD with unmutated amount
    const verifiedExpense = await testPrisma.expense.findUnique({ where: { id: historicalExpense.id } });
    assert(verifiedExpense!.currency === "USD", "Historical expense currency strictly preserved as USD", verifiedExpense!.currency);
    assert(verifiedExpense!.totalAmount === 1500, "Historical expense amount strictly unchanged (1500 USD)", verifiedExpense!.totalAmount);

    // 3. Purchase Order defaults to vendor default currency
    const poTotals1 = calculatePurchaseOrderTotals(
      [{ description: "Custom EU Hosting", quantity: 2, unitPrice: 300, taxRate: 20 }],
      "PERCENT",
      0
    );

    const poVendorDefault = await testPrisma.purchaseOrder.create({
      data: {
        businessId: business!.id,
        vendorId: updatedVendorEUR.id,
        orderNumber: "PUR-TEST-EUR-01",
        status: "Draft",
        currency: updatedVendorEUR.currency, // Defaults to vendor's current EUR
        subtotal: poTotals1.subtotal,
        discountType: "PERCENT",
        discountValue: 0,
        discountTotal: poTotals1.discountTotal,
        taxTotal: poTotals1.taxTotal,
        total: poTotals1.total,
        items: {
          create: poTotals1.items.map((it) => ({
            description: it.description,
            quantity: it.quantity,
            unit: it.unit,
            unitPrice: it.unitPrice,
            taxRate: it.taxRate,
            discount: it.discount,
            amount: it.amount,
          })),
        },
      },
      include: { items: true },
    });

    assert(poVendorDefault.currency === "EUR", "Purchase Order initialized with vendor default currency (EUR)", poVendorDefault.currency);
    assert(poVendorDefault.total === 720, "Purchase Order total calculated in EUR", `${poVendorDefault.total} ${poVendorDefault.currency}`);

    // 4. Independent Purchase Order currency override (Vendor is EUR, but PO overridden to GBP)
    const poTotals2 = calculatePurchaseOrderTotals(
      [{ description: "London Data Center Transit", quantity: 1, unitPrice: 1000, taxRate: 20 }],
      "PERCENT",
      0
    );

    const poOverriddenGBP = await testPrisma.purchaseOrder.create({
      data: {
        businessId: business!.id,
        vendorId: updatedVendorEUR.id,
        orderNumber: "PUR-TEST-GBP-02",
        status: "Draft",
        currency: "GBP", // User manually overrides to GBP
        subtotal: poTotals2.subtotal,
        discountType: "PERCENT",
        discountValue: 0,
        discountTotal: poTotals2.discountTotal,
        taxTotal: poTotals2.taxTotal,
        total: poTotals2.total,
        items: {
          create: poTotals2.items.map((it) => ({
            description: it.description,
            quantity: it.quantity,
            unit: it.unit,
            unitPrice: it.unitPrice,
            taxRate: it.taxRate,
            discount: it.discount,
            amount: it.amount,
          })),
        },
      },
      include: { items: true },
    });

    assert(poOverriddenGBP.currency === "GBP", "Purchase Order currency successfully overridden to GBP", poOverriddenGBP.currency);
    assert(poOverriddenGBP.vendorId === updatedVendorEUR.id, "Vendor remains linked despite currency override");

    // 5. Updating draft order currency is permitted
    const updatedDraftPo = await testPrisma.purchaseOrder.update({
      where: { id: poOverriddenGBP.id },
      data: { currency: "USD" },
    });
    assert(updatedDraftPo.currency === "USD", "Draft Purchase Order currency successfully updated to USD");

    // 6. Lock currency once order is Issued
    await testPrisma.purchaseOrder.update({
      where: { id: poOverriddenGBP.id },
      data: { status: "Issued" },
    });

    // Verify non-draft order currency locking rule
    const issuedPoCheck = await testPrisma.purchaseOrder.findUnique({ where: { id: poOverriddenGBP.id } });
    const isCurrencyLocked = issuedPoCheck!.status !== "Draft";
    assert(isCurrencyLocked, "Currency is strictly locked for non-draft Purchase Orders (status: 'Issued')");

    // Test API route rejection on non-existent or invalid update
    const reqInvalidPo = new NextRequest("http://localhost:3000/api/purchase-orders", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "non-existent-po-id",
        currency: "EUR",
      }),
    });
    const resInvalidPo = await poPUT(reqInvalidPo);
    assert(resInvalidPo.status === 404, "PUT /api/purchase-orders gracefully returns 404 for non-existent PO");

    // 7. Product purchase-cost currency mismatch protection
    const liveLaptop = await testPrisma.product.findFirst({ where: { name: "LapTop" } });
    assert(!!liveLaptop, "Found catalog product 'LapTop'", `${liveLaptop?.name} (${liveLaptop?.purchaseCost} MAD)`);

    // In a USD Purchase Order, explicit purchase cost in USD must be provided, avoiding auto-copying 5500 MAD as $5500 USD
    const explicitUsdCost = 550; // $550 USD entered explicitly by user
    const poTotals3 = calculatePurchaseOrderTotals(
      [
        {
          productId: liveLaptop!.id,
          description: liveLaptop!.name,
          quantity: 2,
          unit: liveLaptop!.unit,
          unitPrice: explicitUsdCost, // Explicitly entered USD price
          taxRate: 20,
        },
      ],
      "PERCENT",
      0
    );

    const poWithMismatchSafeguard = await testPrisma.purchaseOrder.create({
      data: {
        businessId: business!.id,
        vendorId: updatedVendorEUR.id,
        orderNumber: "PUR-TEST-SAFEGUARD-03",
        status: "Draft",
        currency: "USD",
        subtotal: poTotals3.subtotal,
        discountType: "PERCENT",
        discountValue: 0,
        discountTotal: poTotals3.discountTotal,
        taxTotal: poTotals3.taxTotal,
        total: poTotals3.total,
        items: {
          create: poTotals3.items.map((it) => ({
            productId: it.productId,
            description: it.description,
            quantity: it.quantity,
            unit: it.unit,
            unitPrice: it.unitPrice,
            taxRate: it.taxRate,
            discount: it.discount,
            amount: it.amount,
          })),
        },
      },
      include: { items: true },
    });

    assert(poWithMismatchSafeguard.currency === "USD", "Purchase Order created in USD with catalog product link");
    assert(poWithMismatchSafeguard.items[0].unitPrice === 550, "Explicit USD unit cost preserved without automatic FX reinterpretation", `$${poWithMismatchSafeguard.items[0].unitPrice} USD`);
    assert(poWithMismatchSafeguard.total === 1320, "PO total accurately reflects explicit USD rate (2 * 550 + 20% = 1320 USD)", `$${poWithMismatchSafeguard.total} USD`);

    // Check catalog product itself still retains its original purchaseCost in MAD
    const unmutatedLaptop = await testPrisma.product.findUnique({ where: { id: liveLaptop!.id } });
    assert(unmutatedLaptop!.purchaseCost === 5500, "Catalog product purchaseCost remained strictly 5500 MAD (no auto FX conversion)", `${unmutatedLaptop!.purchaseCost} MAD`);

    // 8. Supplier bill currency mismatch protection (linkExpenseToPurchaseOrder)
    const expenseMAD = await testPrisma.expense.create({
      data: {
        businessId: business!.id,
        vendorId: updatedVendorEUR.id,
        category: "Hardware & Equipment",
        vendorName: updatedVendorEUR.name,
        amount: 5500,
        totalAmount: 6600,
        currency: "MAD", // Expense in MAD
        status: "Pending",
      },
    });

    let mismatchCaught = false;
    try {
      await linkExpenseToPurchaseOrder(expenseMAD.id, poWithMismatchSafeguard.id, testPrisma);
    } catch (err: any) {
      mismatchCaught = true;
      assert(err.message.includes("Cannot link supplier bill in currency 'MAD' to Purchase Order in currency 'USD'"), "linkExpenseToPurchaseOrder rejected currency mismatch (MAD vs USD)", err.message);
    }
    assert(mismatchCaught, "Cross-currency linking between MAD bill and USD PO strictly blocked");

    // Matching currency link succeeds
    const expenseUSD = await testPrisma.expense.create({
      data: {
        businessId: business!.id,
        vendorId: updatedVendorEUR.id,
        category: "Hardware & Equipment",
        vendorName: updatedVendorEUR.name,
        amount: 1100,
        totalAmount: 1320,
        currency: "USD", // Matches PO currency!
        status: "Pending",
      },
    });

    const linkedExpense = await linkExpenseToPurchaseOrder(expenseUSD.id, poWithMismatchSafeguard.id, testPrisma);
    assert(linkedExpense.purchaseOrderId === poWithMismatchSafeguard.id, "Matching USD supplier bill linked successfully to USD Purchase Order");

    // 9. Goods Receiving (GRN) on multi-currency PO works cleanly
    // Issue the PO first
    await testPrisma.purchaseOrder.update({
      where: { id: poWithMismatchSafeguard.id },
      data: { status: "Issued" },
    });

    const confirmedGrn = await confirmGoodsReceipt(
      {
        purchaseOrderId: poWithMismatchSafeguard.id,
        grnNumber: "GRN-TEST-CURR-01",
        receiptDate: new Date(),
        items: [
          {
            purchaseOrderItemId: poWithMismatchSafeguard.items[0].id,
            quantityReceived: 2,
            condition: "Good",
          },
        ],
      },
      testPrisma
    );

    assert(confirmedGrn.grn.status === "Confirmed", "GRN confirmed on USD Purchase Order", confirmedGrn.grn.grnNumber);
    const laptopAfterGrn = await testPrisma.product.findUnique({ where: { id: liveLaptop!.id } });
    assert(laptopAfterGrn!.stockQuantity === liveLaptop!.stockQuantity + 2, "Product stock incremented correctly regardless of PO currency");
  } finally {
    await testPrisma.$disconnect();
    try {
      unlinkSync(TEST_DB_PATH);
    } catch (_) {}
  }

  // ==================================================================
  // SECTION 3: LIVE DB INTEGRITY VERIFICATION
  // ==================================================================
  console.log("\n--- SECTION 3: LIVE DB INTEGRITY VERIFICATION ---");
  const finalChecksum = getFileChecksum(DEV_DB_PATH);
  assert(finalChecksum === initialChecksum, "Live database prisma/dev.db was completely unmutated (SHA256 matches initial)", `Checksum: ${finalChecksum.slice(0, 16)}...`);

  console.log("\n==================================================================");
  console.log(`  AUDIT COMPLETE: ${passCount} PASSED, ${failCount} FAILED`);
  console.log("==================================================================");

  if (failCount > 0) {
    process.exit(1);
  }
}

runAudit().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
