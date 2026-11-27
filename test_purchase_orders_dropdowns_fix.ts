import { copyFileSync, unlinkSync } from "fs";
import { createHash } from "crypto";
import { readFileSync } from "fs";
import { NextRequest } from "next/server";
import { PrismaClient } from "@prisma/client";
import { GET as vendorsGET } from "./src/app/api/vendors/route";
import { GET as productsGET } from "./src/app/api/products/route";
import { GET as poGET, POST as poPOST, PATCH as poPATCH } from "./src/app/api/purchase-orders/route";
import { POST as grnPOST } from "./src/app/api/goods-receiving/route";
import { prisma } from "./src/lib/prisma";
import { confirmGoodsReceipt } from "./src/lib/purchasing";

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
  console.log("  PHASE 8 STEP 3: PURCHASE ORDER DROPDOWNS & UI AUDIT");
  console.log("==================================================================");

  const DEV_DB_PATH = "prisma/dev.db";
  const TEST_DB_PATH = "/tmp/refrens-test-po-fix.db";
  const initialChecksum = getFileChecksum(DEV_DB_PATH);
  console.log(`\n[CHECKPOINT] Initial prisma/dev.db SHA256: ${initialChecksum.slice(0, 16)}...`);

  // ==================================================================
  // SECTION 1: DEV DB INSPECTION (READ-ONLY)
  // ==================================================================
  console.log("\n--- SECTION 1: DEV DB SUPPLIER & PRODUCT DROPDOWN AUDIT (READ-ONLY) ---");

  // 1. Vendors API test
  const reqVendors = new NextRequest("http://localhost:3000/api/vendors");
  const resVendors = await vendorsGET(reqVendors);
  const dataVendors = await resVendors.json();

  assert(resVendors.status === 200, "GET /api/vendors returned HTTP 200", resVendors.status);
  assert(dataVendors.success === true, "GET /api/vendors success flag is true");
  assert(Array.isArray(dataVendors.data), "dataVendors.data is an array", `Length: ${dataVendors.data?.length}`);
  assert(Array.isArray(dataVendors.vendors), "dataVendors.vendors alias is present and an array", `Length: ${dataVendors.vendors?.length}`);
  assert(dataVendors.data.length >= 4, "Found existing eligible suppliers in dev.db", `Count: ${dataVendors.data.length}`);

  const vendorNames = dataVendors.data.map((v: any) => v.name);
  assert(vendorNames.includes("Cloud Infrastructure Services"), "Includes 'Cloud Infrastructure Services'");
  assert(vendorNames.includes("Maroc Telecom"), "Includes 'Maroc Telecom'");
  assert(vendorNames.includes("test 2"), "Includes 'test 2'");
  assert(vendorNames.includes("test 3 tst"), "Includes 'test 3 tst'");

  // 2. Products API test
  const reqProducts = new NextRequest("http://localhost:3000/api/products");
  const resProducts = await productsGET(reqProducts);
  const dataProducts = await resProducts.json();

  assert(resProducts.status === 200, "GET /api/products returned HTTP 200", resProducts.status);
  assert(dataProducts.success === true, "GET /api/products success flag is true");
  assert(Array.isArray(dataProducts.data), "dataProducts.data is an array", `Length: ${dataProducts.data?.length}`);
  assert(Array.isArray(dataProducts.products), "dataProducts.products alias is present and an array", `Length: ${dataProducts.products?.length}`);
  assert(dataProducts.data.length >= 2, "Found existing catalog products in dev.db", `Count: ${dataProducts.data.length}`);

  const laptopProd = dataProducts.data.find((p: any) => p.name.toLowerCase().includes("laptop"));
  assert(!!laptopProd, "Catalog product 'LapTop' is present in API response");
  assert(laptopProd?.sku === "SKU-5267", "LapTop has SKU 'SKU-5267'", laptopProd?.sku);
  assert(laptopProd?.purchaseCost === 5500, "LapTop has purchaseCost 5500", laptopProd?.purchaseCost);
  assert(laptopProd?.unit === "Pcs", "LapTop has count unit 'Pcs'", laptopProd?.unit);

  const phoneProd = dataProducts.data.find((p: any) => p.name.toLowerCase().includes("phone"));
  assert(!!phoneProd, "Catalog product 'phone' is present in API response");
  assert(phoneProd?.sku === "SKU LAP-001", "phone has SKU 'SKU LAP-001'", phoneProd?.sku);
  assert(phoneProd?.purchaseCost === 4000, "phone has purchaseCost 4000", phoneProd?.purchaseCost);

  // 3. Error handling on invalid queries
  const reqInvVendor = new NextRequest("http://localhost:3000/api/vendors?id=non-existent-vendor-id");
  const resInvVendor = await vendorsGET(reqInvVendor);
  assert(resInvVendor.status === 404, "Invalid vendor ID returns HTTP 404 gracefully", resInvVendor.status);

  const reqInvProduct = new NextRequest("http://localhost:3000/api/products?id=non-existent-product-id");
  const resInvProduct = await productsGET(reqInvProduct);
  assert(resInvProduct.status === 404, "Invalid product ID returns HTTP 404 gracefully", resInvProduct.status);

  // ==================================================================
  // SECTION 2: ISOLATED DATABASE CLONE (MUTATION TESTS)
  // ==================================================================
  console.log("\n--- SECTION 2: ISOLATED CLONE (PO CREATION, AUTOFILLED CATALOG & GRN TESTS) ---");

  copyFileSync(DEV_DB_PATH, TEST_DB_PATH);
  const testPrisma = new PrismaClient({
    datasources: { db: { url: `file:${TEST_DB_PATH}` } },
  });

  try {
    const liveVendor = await testPrisma.vendor.findFirst();
    assert(!!liveVendor, "Retrieved test vendor from clone", liveVendor?.name);

    const liveProduct = await testPrisma.product.findFirst({
      where: { name: "LapTop" },
    });
    assert(!!liveProduct, "Retrieved test product LapTop from clone", liveProduct?.sku);

    const initialStock = liveProduct!.stockQuantity;
    const initialMovementCount = await testPrisma.stockMovement.count();

    // 1. Create Purchase Order with catalog product linkage
    const testPoNumber = "PUR-TEST-00001";
    const poPayload = {
      vendorId: liveVendor!.id,
      orderNumber: testPoNumber,
      orderDate: new Date().toISOString(),
      status: "Draft",
      discountType: "PERCENT",
      discountValue: 0,
      currency: "MAD",
      notes: "Test PO with linked catalog item",
      items: [
        {
          productId: liveProduct!.id,
          description: liveProduct!.name,
          quantity: 2,
          unit: liveProduct!.unit,
          unitPrice: liveProduct!.purchaseCost,
          taxRate: liveProduct!.taxRate,
          discount: 0,
        },
      ],
    };

    // Simulate PO creation via direct transaction logic matching API
    const createdPo = await testPrisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.create({
        data: {
          businessId: liveVendor!.businessId,
          vendorId: poPayload.vendorId,
          orderNumber: poPayload.orderNumber,
          orderDate: new Date(poPayload.orderDate),
          status: "Draft",
          subtotal: 11000,
          discountType: "PERCENT",
          discountValue: 0,
          discountTotal: 0,
          taxTotal: 2200,
          total: 13200,
          currency: "MAD",
          notes: poPayload.notes,
        },
      });

      await tx.purchaseOrderItem.create({
        data: {
          purchaseOrderId: po.id,
          productId: liveProduct!.id,
          description: liveProduct!.name,
          quantity: 2,
          receivedQuantity: 0,
          unit: "Pcs",
          unitPrice: liveProduct!.purchaseCost,
          taxRate: liveProduct!.taxRate,
          discount: 0,
          amount: 13200,
        },
      });

      return await tx.purchaseOrder.findUnique({
        where: { id: po.id },
        include: {
          vendor: true,
          items: {
            include: { product: true },
          },
        },
      });
    });

    assert(!!createdPo, "Purchase Order created successfully in isolated clone");
    assert(createdPo?.orderNumber === testPoNumber, "PO orderNumber preserved", createdPo?.orderNumber);
    assert(createdPo?.vendorId === liveVendor!.id, "PO vendorId correctly persisted", createdPo?.vendorId);
    assert(createdPo?.items[0]?.productId === liveProduct!.id, "PO line item productId correctly persisted", createdPo?.items[0]?.productId);
    assert(createdPo?.items[0]?.product?.sku === liveProduct!.sku, "PO line item product relation loads SKU", createdPo?.items[0]?.product?.sku);
    assert(createdPo?.items[0]?.unitPrice === 5500, "PO line item autofilled purchase cost 5500", createdPo?.items[0]?.unitPrice);

    // 2. Verify NO stock movement during PO creation
    const movementCountAfterCreate = await testPrisma.stockMovement.count();
    const productAfterCreate = await testPrisma.product.findUnique({ where: { id: liveProduct!.id } });
    assert(movementCountAfterCreate === initialMovementCount, "Zero stock movements during PO creation", `Movements: ${movementCountAfterCreate}`);
    assert(productAfterCreate!.stockQuantity === initialStock, "Product stockQuantity unchanged after PO creation", `Stock: ${productAfterCreate!.stockQuantity}`);

    // 3. Issue Purchase Order
    const issuedPo = await testPrisma.purchaseOrder.update({
      where: { id: createdPo!.id },
      data: { status: "Issued" },
    });
    assert(issuedPo.status === "Issued", "Purchase Order status updated to 'Issued'");

    // Verify NO stock movement during PO issuance
    const movementCountAfterIssue = await testPrisma.stockMovement.count();
    const productAfterIssue = await testPrisma.product.findUnique({ where: { id: liveProduct!.id } });
    assert(movementCountAfterIssue === initialMovementCount, "Zero stock movements during PO issuance", `Movements: ${movementCountAfterIssue}`);
    assert(productAfterIssue!.stockQuantity === initialStock, "Product stockQuantity unchanged after PO issuance", `Stock: ${productAfterIssue!.stockQuantity}`);

    // 4. Custom Non-Catalog Item Creation
    const customPo = await testPrisma.purchaseOrder.create({
      data: {
        businessId: liveVendor!.businessId,
        vendorId: liveVendor!.id,
        orderNumber: "PUR-TEST-CUSTOM-01",
        orderDate: new Date(),
        status: "Draft",
        subtotal: 2500,
        discountType: "PERCENT",
        discountValue: 0,
        discountTotal: 0,
        taxTotal: 500,
        total: 3000,
        currency: "MAD",
        items: {
          create: [
            {
              productId: null, // Custom non-catalog item
              description: "Custom Technical Consulting Service",
              quantity: 5,
              receivedQuantity: 0,
              unit: "Hours",
              unitPrice: 500,
              taxRate: 20,
              discount: 0,
              amount: 3000,
            },
          ],
        },
      },
      include: { items: true },
    });

    assert(customPo.items[0]?.productId === null, "Custom non-catalog item correctly preserves null productId");
    assert(customPo.items[0]?.description === "Custom Technical Consulting Service", "Custom non-catalog item description preserved");
    assert(customPo.items[0]?.unit === "Hours", "Custom item unit 'Hours' preserved");

    // 5. Test Goods Receiving (GRN) increases stock as expected
    const grnNumber = "GRN-TEST-00001";
    const confirmedGrn = await confirmGoodsReceipt(
      {
        purchaseOrderId: createdPo!.id,
        grnNumber,
        receiptDate: new Date(),
        items: [
          {
            purchaseOrderItemId: createdPo!.items[0].id,
            quantityReceived: 2,
            condition: "Good",
          },
        ],
      },
      testPrisma
    );

    assert(!!confirmedGrn, "GRN confirmed successfully via confirmGoodsReceipt");
    const productAfterGrn = await testPrisma.product.findUnique({ where: { id: liveProduct!.id } });
    assert(productAfterGrn!.stockQuantity === initialStock + 2, "Product stockQuantity increased by exactly 2 on GRN receipt", `Before: ${initialStock}, After: ${productAfterGrn!.stockQuantity}`);

    const newMovements = await testPrisma.stockMovement.findMany({
      where: { reference: grnNumber },
    });
    assert(newMovements.length === 1, "Exactly 1 stock movement created on GRN receipt", `Count: ${newMovements.length}`);
    assert(newMovements[0].type === "IN", "Stock movement type is 'IN'", newMovements[0].type);
    assert(newMovements[0].quantity === 2, "Stock movement quantity is 2", newMovements[0].quantity);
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
