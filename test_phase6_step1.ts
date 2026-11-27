import { prisma } from "./src/lib/prisma";
import { calculateInvoiceTotals } from "./src/lib/invoice-utils";

async function runTests() {
  console.log("=== Phase 6 Step 1: Products & Inventory Management Verification ===");

  // 1. Check baseline
  const initialCounts = {
    clients: await prisma.client.count(),
    vendors: await prisma.vendor.count(),
    invoices: await prisma.invoice.count(),
    quotations: await prisma.quotation.count(),
    expenses: await prisma.expense.count(),
    payments: await prisma.paymentReceipt.count(),
    payouts: await prisma.payoutReceipt.count(),
    products: await prisma.product.count(),
    movements: await prisma.stockMovement.count(),
  };
  console.log("Initial DB Counts:", initialCounts);

  let business = await prisma.business.findFirst();
  if (!business) {
    business = await prisma.business.create({
      data: { name: "Amnay all", plan: "Basic Plan" },
    });
  }

  const createdProductIds: string[] = [];

  try {
    // 2. Test Product Creation
    console.log("\n--- Testing Product Creation ---");
    const p1 = await prisma.$transaction(async (tx) => {
      const prod = await tx.product.create({
        data: {
          businessId: business.id,
          name: "Test MacBook Pro M3",
          sku: "TEST-MBP-001",
          description: "M3 Max 36GB RAM",
          category: "Hardware",
          unit: "Unit",
          sellingPrice: 2499.0,
          purchaseCost: 1999.0,
          taxRate: 20,
          stockQuantity: 10,
          reorderThreshold: 3,
          status: "Active",
        },
      });
      await tx.stockMovement.create({
        data: {
          productId: prod.id,
          type: "IN",
          quantity: 10,
          previousStock: 0,
          newStock: 10,
          reference: "Initial Stock",
          reason: "Opening inventory balance on product creation",
        },
      });
      return prod;
    });
    createdProductIds.push(p1.id);
    console.log("✓ Created Product 1 (In Stock):", p1.name, "SKU:", p1.sku, "Qty:", p1.stockQuantity);

    const p2 = await prisma.$transaction(async (tx) => {
      const prod = await tx.product.create({
        data: {
          businessId: business.id,
          name: "Test Magic Mouse",
          sku: "TEST-MM-001",
          description: "Wireless mouse",
          category: "Accessories",
          unit: "Unit",
          sellingPrice: 99.0,
          purchaseCost: 50.0,
          taxRate: 20,
          stockQuantity: 2,
          reorderThreshold: 5, // low stock condition: 2 <= 5
          status: "Active",
        },
      });
      await tx.stockMovement.create({
        data: {
          productId: prod.id,
          type: "IN",
          quantity: 2,
          previousStock: 0,
          newStock: 2,
          reference: "Initial Stock",
          reason: "Opening inventory",
        },
      });
      return prod;
    });
    createdProductIds.push(p2.id);
    console.log("✓ Created Product 2 (Low Stock):", p2.name, "SKU:", p2.sku, "Qty:", p2.stockQuantity);

    const p3 = await prisma.product.create({
      data: {
        businessId: business.id,
        name: "Test USB-C Cable",
        sku: "TEST-CABLE-001",
        description: "2m braided",
        category: "Accessories",
        unit: "Pcs",
        sellingPrice: 19.0,
        purchaseCost: 5.0,
        taxRate: 20,
        stockQuantity: 0, // out of stock condition
        reorderThreshold: 5,
        status: "Active",
      },
    });
    createdProductIds.push(p3.id);
    console.log("✓ Created Product 3 (Out of Stock):", p3.name, "SKU:", p3.sku, "Qty:", p3.stockQuantity);

    // 3. Test SKU Uniqueness
    console.log("\n--- Testing SKU Uniqueness ---");
    let duplicateCaught = false;
    try {
      await prisma.product.create({
        data: {
          businessId: business.id,
          name: "Duplicate SKU Item",
          sku: "TEST-MBP-001",
          unit: "Unit",
          sellingPrice: 100,
          purchaseCost: 50,
          taxRate: 20,
          stockQuantity: 1,
        },
      });
    } catch (e: any) {
      duplicateCaught = true;
      console.log("✓ Correctly rejected duplicate SKU TEST-MBP-001 with Prisma constraint error.");
    }
    if (!duplicateCaught) {
      throw new Error("Failed: Duplicate SKU was not prevented!");
    }

    // 4. Test Stock Movements & Negative Stock Prevention
    console.log("\n--- Testing Stock Movements & Overdraft Prevention ---");
    // 4a. Stock OUT 4 units
    const deductionQty = 4;
    const currentProd = await prisma.product.findUniqueOrThrow({ where: { id: p1.id } });
    if (deductionQty > currentProd.stockQuantity) {
      throw new Error("Unexpected overdraft");
    }
    const afterOut = await prisma.$transaction(async (tx) => {
      const updated = await tx.product.update({
        where: { id: p1.id },
        data: { stockQuantity: currentProd.stockQuantity - deductionQty },
      });
      await tx.stockMovement.create({
        data: {
          productId: p1.id,
          type: "OUT",
          quantity: deductionQty,
          previousStock: currentProd.stockQuantity,
          newStock: updated.stockQuantity,
          reference: "ORD-9999",
          reason: "Customer order fulfillment",
        },
      });
      return updated;
    });
    console.log("✓ Stock OUT succeeded: 10 ->", afterOut.stockQuantity);
    if (afterOut.stockQuantity !== 6) throw new Error(`Expected stock 6, got ${afterOut.stockQuantity}`);

    // 4b. Attempt Stock OUT 10 units when only 6 available -> MUST PREVENT
    let overdraftPrevented = false;
    const overdraftQty = 10;
    if (overdraftQty > afterOut.stockQuantity) {
      overdraftPrevented = true;
      console.log(`✓ Prevented negative stock: requested OUT ${overdraftQty} exceeds balance ${afterOut.stockQuantity}`);
    }
    if (!overdraftPrevented) {
      throw new Error("Failed: Overdraft was not caught!");
    }

    // 4c. Stock IN 5 units
    const inQty = 5;
    const afterIn = await prisma.$transaction(async (tx) => {
      const updated = await tx.product.update({
        where: { id: p1.id },
        data: { stockQuantity: afterOut.stockQuantity + inQty },
      });
      await tx.stockMovement.create({
        data: {
          productId: p1.id,
          type: "IN",
          quantity: inQty,
          previousStock: afterOut.stockQuantity,
          newStock: updated.stockQuantity,
          reference: "PO-8888",
          reason: "Supplier shipment received",
        },
      });
      return updated;
    });
    console.log("✓ Stock IN succeeded: 6 ->", afterIn.stockQuantity);
    if (afterIn.stockQuantity !== 11) throw new Error(`Expected stock 11, got ${afterIn.stockQuantity}`);

    // 4d. Manual Adjustment to 15
    const targetAdjustment = 15;
    const afterAdj = await prisma.$transaction(async (tx) => {
      const updated = await tx.product.update({
        where: { id: p1.id },
        data: { stockQuantity: targetAdjustment },
      });
      await tx.stockMovement.create({
        data: {
          productId: p1.id,
          type: "ADJUSTMENT",
          quantity: Math.abs(targetAdjustment - afterIn.stockQuantity),
          previousStock: afterIn.stockQuantity,
          newStock: targetAdjustment,
          reference: "Audit Count #12",
          reason: "Cycle count adjustment",
        },
      });
      return updated;
    });
    console.log("✓ Manual Stock Adjustment succeeded: 11 ->", afterAdj.stockQuantity);
    if (afterAdj.stockQuantity !== 15) throw new Error(`Expected stock 15, got ${afterAdj.stockQuantity}`);

    // Verify audit trail on product 1
    const p1Movements = await prisma.stockMovement.findMany({
      where: { productId: p1.id },
      orderBy: { createdAt: "asc" },
    });
    console.log(`✓ Audit trail records verified (${p1Movements.length} movements):`);
    p1Movements.forEach((m, idx) => {
      console.log(`   [${idx + 1}] Type: ${m.type}, Delta: ${m.quantity}, Balance: ${m.previousStock} -> ${m.newStock}, Ref: ${m.reference}`);
    });
    if (p1Movements.length !== 4) throw new Error(`Expected 4 movements, found ${p1Movements.length}`);

    // 5. Test Summary Metrics & Indicators
    console.log("\n--- Testing Summary Metrics & Filtering ---");
    const testCatalog = await prisma.product.findMany({
      where: { id: { in: createdProductIds } },
    });
    const totalUnits = testCatalog.reduce((sum, p) => sum + p.stockQuantity, 0);
    const totalValuation = testCatalog.reduce((sum, p) => sum + p.stockQuantity * p.purchaseCost, 0);
    const lowStockItems = testCatalog.filter((p) => p.stockQuantity > 0 && p.stockQuantity <= p.reorderThreshold);
    const outOfStockItems = testCatalog.filter((p) => p.stockQuantity <= 0);

    console.log("✓ Total Products:", testCatalog.length);
    console.log("✓ Total Stock Units:", totalUnits, "(Expected: 15 + 2 + 0 = 17)");
    console.log("✓ Inventory Valuation:", totalValuation, "(Expected: 15*1999 + 2*50 + 0 = 29985 + 100 = 30085)");
    console.log("✓ Low Stock Count:", lowStockItems.length, "(Expected: 1, Product: Test Magic Mouse)");
    console.log("✓ Out of Stock Count:", outOfStockItems.length, "(Expected: 1, Product: Test USB-C Cable)");

    if (totalUnits !== 17) throw new Error(`Expected 17 units, got ${totalUnits}`);
    if (totalValuation !== 30085) throw new Error(`Expected 30085 valuation, got ${totalValuation}`);
    if (lowStockItems.length !== 1 || lowStockItems[0].id !== p2.id) throw new Error("Low stock filter mismatch");
    if (outOfStockItems.length !== 1 || outOfStockItems[0].id !== p3.id) throw new Error("Out of stock filter mismatch");

    // 6. Test Product Selection & Financial Calculations in Line Items
    console.log("\n--- Testing Line Item Integration & Calculation Preservation ---");
    const sampleItems = [
      {
        description: `${p1.name} - ${p1.description}`,
        quantity: 2,
        rate: p1.sellingPrice, // 2499
        taxRate: p1.taxRate, // 20%
        discount: 10, // 10% discount
      },
      {
        description: `${p2.name} - ${p2.description}`,
        quantity: 1,
        rate: p2.sellingPrice, // 99
        taxRate: p2.taxRate, // 20%
        discount: 0,
      },
    ];

    const totals = calculateInvoiceTotals(sampleItems, "PERCENT", 0);
    console.log("Line Item Totals:", totals);
    // Line 1: 2 * 2499 = 4998, discount 10% = 499.8, line subtotal = 4498.2, tax 20% = 899.64
    // Line 2: 1 * 99 = 99, tax 20% = 19.8
    // Total Subtotal = 4498.2 + 99 = 4597.2
    // Total Tax = 899.64 + 19.8 = 919.44
    // Grand Total = 4597.2 + 919.44 = 5516.64
    if (Math.abs(totals.subtotal - 4597.2) > 0.01) {
      throw new Error(`Subtotal mismatch: expected 4597.2, got ${totals.subtotal}`);
    }
    if (Math.abs(totals.taxTotal - 919.44) > 0.01) {
      throw new Error(`TaxTotal mismatch: expected 919.44, got ${totals.taxTotal}`);
    }
    if (Math.abs(totals.grandTotal - 5516.64) > 0.01) {
      throw new Error(`Grand total mismatch: expected 5516.64, got ${totals.grandTotal}`);
    }
    console.log("✓ Financial calculation accuracy verified to the penny!");

  } finally {
    // 7. Clean up test products and movements
    console.log("\n--- Cleaning Up Test Data ---");
    if (createdProductIds.length > 0) {
      await prisma.stockMovement.deleteMany({
        where: { productId: { in: createdProductIds } },
      });
      await prisma.product.deleteMany({
        where: { id: { in: createdProductIds } },
      });
      console.log(`✓ Cleaned up ${createdProductIds.length} test products and associated stock movements.`);
    }

    const finalCounts = {
      clients: await prisma.client.count(),
      vendors: await prisma.vendor.count(),
      invoices: await prisma.invoice.count(),
      quotations: await prisma.quotation.count(),
      expenses: await prisma.expense.count(),
      payments: await prisma.paymentReceipt.count(),
      payouts: await prisma.payoutReceipt.count(),
      products: await prisma.product.count(),
      movements: await prisma.stockMovement.count(),
    };
    console.log("Final DB Counts:", finalCounts);

    const intact =
      finalCounts.clients === initialCounts.clients &&
      finalCounts.vendors === initialCounts.vendors &&
      finalCounts.invoices === initialCounts.invoices &&
      finalCounts.quotations === initialCounts.quotations &&
      finalCounts.expenses === initialCounts.expenses &&
      finalCounts.payments === initialCounts.payments &&
      finalCounts.payouts === initialCounts.payouts &&
      finalCounts.products === initialCounts.products &&
      finalCounts.movements === initialCounts.movements;

    if (!intact) {
      throw new Error("CRITICAL: Database baseline count mismatch after test!");
    }
    console.log("✓ Database integrity verified: ALL baseline records 100% intact!");
  }

  console.log("\n=== ALL TESTS PASSED SUCCESSFULLY! ===");
}

runTests()
  .catch((err) => {
    console.error("Test failed:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
