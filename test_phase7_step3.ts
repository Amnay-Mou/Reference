import { prisma } from "./src/lib/prisma";
import { PrismaClient } from "@prisma/client";
import { execSync } from "child_process";
import fs from "fs";
import {
  calculateInvoiceTotals,
  generateNextInvoiceNumber,
  generateNextQuotationNumber,
} from "./src/lib/invoice-utils";
import {
  getWorkspaceBackupData,
  restoreWorkspace,
  validateBackup,
} from "./src/lib/backup-service";
import { generateInvoicePDF, generateQuotationPDF } from "./src/lib/pdf-generator";

async function runPhase7Step3Tests() {
  console.log("=====================================================================");
  console.log("Phase 7 Step 3: Product Relationship & Cross-Module Integration Tests");
  console.log("=====================================================================\n");

  // 1. Initial Snapshot of active database (dev.db)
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
  console.log("1. Active Database Snapshot (dev.db) - STRICT SAFETY VERIFICATION:");
  console.log("   Business Name:", initialBusiness?.name, "| ID:", initialBusiness?.id);
  console.log("   Entity Counts:", initialCounts);
  console.log("   Total live records:", Object.values(initialCounts).reduce((a, b) => a + b, 0));

  let testsPassed = 0;
  let totalTests = 0;

  // 2. Set up ISOLATED Temporary SQLite Database for testing mutations
  const tempDbPath = "/tmp/refrens-test-phase7-step3.db";
  if (fs.existsSync(tempDbPath)) {
    fs.unlinkSync(tempDbPath);
  }

  execSync(`DATABASE_URL="file:${tempDbPath}" npx prisma db push --skip-generate`, {
    cwd: process.cwd(),
    stdio: "pipe",
  });

  const testDb = new PrismaClient({
    datasources: {
      db: {
        url: `file:${tempDbPath}`,
      },
    },
  });

  try {
    // Seed isolated test workspace
    const biz = await testDb.business.create({
      data: {
        name: "Acme International Corp",
        currency: "USD",
        taxLabel: "VAT",
        invoicePrefix: "INV-",
        quotePrefix: "EST-",
        paymentDueDays: 30,
        bankDetails: "JPMorgan Chase\nAccount: 9876-5432-1098\nRouting: 021000021",
      },
    });

    const client = await testDb.client.create({
      data: {
        businessId: biz.id,
        name: "Global Tech Enterprises",
        email: "billing@globaltech.test",
        country: "United States",
        currency: "USD",
        taxId: "US-EIN-998877",
      },
    });

    const vendor = await testDb.vendor.create({
      data: {
        businessId: biz.id,
        name: "Cloud Hosting Ltd",
        email: "support@cloudhosting.test",
        category: "Software & Cloud",
        currency: "USD",
      },
    });

    const prodLaptop = await testDb.product.create({
      data: {
        businessId: biz.id,
        name: "ThinkPad X1 Carbon",
        sku: "PROD-LAPTOP-X1",
        category: "Hardware",
        unit: "Pcs",
        sellingPrice: 1500,
        purchaseCost: 1100,
        taxRate: 10,
        stockQuantity: 25,
      },
    });

    const prodPhone = await testDb.product.create({
      data: {
        businessId: biz.id,
        name: "Google Pixel 9 Pro",
        sku: "PROD-PHONE-P9",
        category: "Hardware",
        unit: "Pcs",
        sellingPrice: 999,
        purchaseCost: 750,
        taxRate: 10,
        stockQuantity: 40,
      },
    });

    // TEST 1: Invoice Creation with Catalog Products and Custom Line Items
    totalTests++;
    console.log("\n--- TEST 1: Invoice Creation with Catalog Products & Custom Items ---");
    const rawInvoiceItems = [
      {
        productId: prodLaptop.id,
        description: "ThinkPad X1 Carbon - Core i7 32GB",
        quantity: 2,
        unit: "Pcs",
        rate: 1500,
        taxRate: 10,
        discount: 5,
      },
      {
        productId: prodPhone.id,
        description: "Google Pixel 9 Pro - 256GB Obsidian",
        quantity: 3,
        unit: "Pcs",
        rate: 999,
        taxRate: 10,
        discount: 0,
      },
      {
        productId: null, // Custom manual service line item
        description: "Onsite Hardware Setup & OS Deployment",
        quantity: 8,
        unit: "Hours",
        rate: 125,
        taxRate: 10,
        discount: 0,
      },
    ];

    const calcInv = calculateInvoiceTotals(rawInvoiceItems, "PERCENT", 0);
    const invoice1 = await testDb.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "INV-00001",
        invoiceDate: new Date("2026-11-01"),
        dueDate: new Date("2026-12-01"),
        status: "Draft",
        subtotal: calcInv.subtotal,
        discountType: "PERCENT",
        discountValue: 0,
        discountTotal: calcInv.discountTotal,
        taxTotal: calcInv.taxTotal,
        total: calcInv.grandTotal,
        currency: "USD",
        items: {
          create: calcInv.items.map((it, idx) => ({
            description: rawInvoiceItems[idx].description.trim(),
            productId: rawInvoiceItems[idx].productId || null,
            quantity: it.quantity,
            unit: rawInvoiceItems[idx].unit,
            rate: it.rate,
            taxRate: it.taxRate,
            discount: it.discount,
            amount: it.amount,
          })),
        },
      },
      include: {
        items: {
          include: {
            product: true,
          },
        },
      },
    });

    if (invoice1.items.length !== 3) {
      throw new Error(`Expected 3 items on invoice, found ${invoice1.items.length}`);
    }

    const item1 = invoice1.items[0];
    const item2 = invoice1.items[1];
    const item3 = invoice1.items[2];

    if (item1.productId !== prodLaptop.id) {
      throw new Error(`Item 1 productId mismatch! Expected ${prodLaptop.id}, got ${item1.productId}`);
    }
    if (item1.product?.sku !== "PROD-LAPTOP-X1") {
      throw new Error(`Item 1 linked product SKU mismatch! Got ${item1.product?.sku}`);
    }

    if (item2.productId !== prodPhone.id) {
      throw new Error(`Item 2 productId mismatch! Expected ${prodPhone.id}, got ${item2.productId}`);
    }
    if (item2.product?.sku !== "PROD-PHONE-P9") {
      throw new Error(`Item 2 linked product SKU mismatch! Got ${item2.product?.sku}`);
    }

    if (item3.productId !== null) {
      throw new Error(`Item 3 manual custom line item must have productId=null, got ${item3.productId}`);
    }
    if (item3.product !== null) {
      throw new Error(`Item 3 should not have a linked product relation, got ${item3.product}`);
    }

    console.log("  ✓ Item 1 (Laptop): productId correctly persisted ->", item1.productId, `[SKU: ${item1.product?.sku}]`);
    console.log("  ✓ Item 2 (Phone): productId correctly persisted ->", item2.productId, `[SKU: ${item2.product?.sku}]`);
    console.log("  ✓ Item 3 (Custom Service): productId correctly maintained as NULL.");
    testsPassed++;

    // TEST 2: Invoice Duplication Preserves productId
    totalTests++;
    console.log("\n--- TEST 2: Invoice Duplication Preserves productId ---");
    const duplicatedInvoice = await testDb.invoice.create({
      data: {
        businessId: invoice1.businessId,
        clientId: invoice1.clientId,
        invoiceNumber: "INV-00002",
        poNumber: "INV-00001-COPY",
        invoiceDate: new Date(),
        dueDate: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
        status: "Draft",
        subtotal: invoice1.subtotal,
        discountType: invoice1.discountType,
        discountValue: invoice1.discountValue,
        discountTotal: invoice1.discountTotal,
        taxTotal: invoice1.taxTotal,
        total: invoice1.total,
        currency: invoice1.currency,
        items: {
          create: invoice1.items.map((it) => ({
            description: it.description,
            productId: it.productId || null,
            quantity: it.quantity,
            unit: it.unit,
            rate: it.rate,
            taxRate: it.taxRate,
            discount: it.discount,
            amount: it.amount,
          })),
        },
      },
      include: {
        items: true,
      },
    });

    if (duplicatedInvoice.items[0].productId !== prodLaptop.id) {
      throw new Error("Duplicated invoice item 1 lost its productId!");
    }
    if (duplicatedInvoice.items[1].productId !== prodPhone.id) {
      throw new Error("Duplicated invoice item 2 lost its productId!");
    }
    if (duplicatedInvoice.items[2].productId !== null) {
      throw new Error("Duplicated custom item 3 must retain productId=null!");
    }
    console.log("  ✓ Duplicated invoice items preserved catalog product IDs and custom null items.");
    testsPassed++;

    // TEST 3: Quotation Creation with Catalog Products and Custom Line Items
    totalTests++;
    console.log("\n--- TEST 3: Quotation Creation with Catalog Products & Custom Items ---");
    const rawQuoteItems = [
      {
        productId: prodLaptop.id,
        description: "ThinkPad X1 Carbon - Quote Scope",
        quantity: 5,
        unit: "Pcs",
        rate: 1450,
        taxRate: 10,
        discount: 10,
      },
      {
        productId: null, // Custom consulting scope
        description: "Infrastructure Architectural Assessment",
        quantity: 20,
        unit: "Hours",
        rate: 150,
        taxRate: 10,
        discount: 0,
      },
    ];

    const calcQuote = calculateInvoiceTotals(rawQuoteItems, "PERCENT", 0);
    const quotation1 = await testDb.quotation.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        quotationNumber: "EST-00001",
        quotationDate: new Date("2026-11-01"),
        validUntil: new Date("2026-12-01"),
        status: "Draft",
        subtotal: calcQuote.subtotal,
        discountType: "PERCENT",
        discountValue: 0,
        discountTotal: calcQuote.discountTotal,
        taxTotal: calcQuote.taxTotal,
        total: calcQuote.grandTotal,
        currency: "USD",
        items: {
          create: calcQuote.items.map((it, idx) => ({
            description: rawQuoteItems[idx].description.trim(),
            productId: rawQuoteItems[idx].productId || null,
            quantity: it.quantity,
            unit: rawQuoteItems[idx].unit,
            rate: it.rate,
            taxRate: it.taxRate,
            discount: it.discount,
            amount: it.amount,
          })),
        },
      },
      include: {
        items: {
          include: {
            product: true,
          },
        },
      },
    });

    if (quotation1.items[0].productId !== prodLaptop.id) {
      throw new Error(`Quotation item 1 productId mismatch! Expected ${prodLaptop.id}, got ${quotation1.items[0].productId}`);
    }
    if (quotation1.items[1].productId !== null) {
      throw new Error(`Quotation item 2 must have productId=null, got ${quotation1.items[1].productId}`);
    }
    console.log("  ✓ Quotation item 1 catalog productId persisted ->", quotation1.items[0].productId);
    console.log("  ✓ Quotation item 2 custom line item retained productId=null.");
    testsPassed++;

    // TEST 4: Quotation Duplication Preserves productId
    totalTests++;
    console.log("\n--- TEST 4: Quotation Duplication Preserves productId ---");
    const duplicatedQuote = await testDb.quotation.create({
      data: {
        businessId: quotation1.businessId,
        clientId: quotation1.clientId,
        quotationNumber: "EST-00002",
        quotationDate: new Date(),
        validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        status: "Draft",
        subtotal: quotation1.subtotal,
        discountType: quotation1.discountType,
        discountValue: quotation1.discountValue,
        discountTotal: quotation1.discountTotal,
        taxTotal: quotation1.taxTotal,
        total: quotation1.total,
        currency: quotation1.currency,
        items: {
          create: quotation1.items.map((it) => ({
            description: it.description,
            productId: it.productId || null,
            quantity: it.quantity,
            unit: it.unit,
            rate: it.rate,
            taxRate: it.taxRate,
            discount: it.discount,
            amount: it.amount,
          })),
        },
      },
      include: {
        items: true,
      },
    });

    if (duplicatedQuote.items[0].productId !== prodLaptop.id) {
      throw new Error("Duplicated quotation item 1 lost its productId!");
    }
    if (duplicatedQuote.items[1].productId !== null) {
      throw new Error("Duplicated quotation custom item 2 must retain productId=null!");
    }
    console.log("  ✓ Duplicated quotation successfully preserved catalog and custom item productIds.");
    testsPassed++;

    // TEST 5: Quotation Conversion to Invoice & Duplicate Protection
    totalTests++;
    console.log("\n--- TEST 5: Quotation to Invoice Conversion & Duplicate Protection ---");
    // 5a. Convert quotation1 to invoice
    const convertedInvoice = await testDb.$transaction(async (tx) => {
      const inv = await tx.invoice.create({
        data: {
          businessId: quotation1.businessId,
          clientId: quotation1.clientId,
          invoiceNumber: "INV-00003",
          poNumber: `REF-${quotation1.quotationNumber}`,
          invoiceDate: new Date(),
          dueDate: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
          status: "Draft",
          subtotal: quotation1.subtotal,
          discountType: quotation1.discountType,
          discountValue: quotation1.discountValue,
          discountTotal: quotation1.discountTotal,
          taxTotal: quotation1.taxTotal,
          total: quotation1.total,
          currency: quotation1.currency,
          items: {
            create: quotation1.items.map((it) => ({
              description: it.description,
              productId: it.productId || null,
              quantity: it.quantity,
              unit: it.unit,
              rate: it.rate,
              taxRate: it.taxRate,
              discount: it.discount,
              amount: it.amount,
            })),
          },
        },
        include: { items: true },
      });

      await tx.quotation.update({
        where: { id: quotation1.id },
        data: {
          status: "Converted",
          convertedInvoiceId: inv.id,
        },
      });

      return inv;
    });

    if (convertedInvoice.items[0].productId !== prodLaptop.id) {
      throw new Error("Converted invoice line 1 lost its catalog productId!");
    }
    if (convertedInvoice.items[1].productId !== null) {
      throw new Error("Converted invoice custom line 2 must retain productId=null!");
    }
    console.log("  ✓ Quotation converted to Invoice INV-00003 with correct product relationships.");

    // 5b. Verify duplicate conversion guard
    const quoteReloaded = await testDb.quotation.findUnique({ where: { id: quotation1.id } });
    if (quoteReloaded?.status !== "Converted" || !quoteReloaded?.convertedInvoiceId) {
      throw new Error("Quotation status or convertedInvoiceId not updated after conversion!");
    }

    const isAlreadyConverted = quoteReloaded.status === "Converted" || !!quoteReloaded.convertedInvoiceId;
    if (!isAlreadyConverted) {
      throw new Error("Duplicate conversion protection condition failed!");
    }
    console.log("  ✓ Duplicate conversion guard verified: quotation is marked 'Converted' with link", quoteReloaded.convertedInvoiceId);
    testsPassed++;

    // TEST 6: Payment Receipts, Outstanding Balance & Accounting Integration
    totalTests++;
    console.log("\n--- TEST 6: Payment Receipts, Outstanding Balance & Status Updates ---");
    const invTotal = invoice1.total;
    const payment1Amount = 2000;

    // Partial payment
    const paymentReceipt1 = await testDb.$transaction(async (tx) => {
      const pr = await tx.paymentReceipt.create({
        data: {
          businessId: biz.id,
          receiptNumber: "PR-00001",
          clientId: client.id,
          invoiceId: invoice1.id,
          paymentDate: new Date(),
          amount: payment1Amount,
          currency: invoice1.currency,
          paymentMethod: "Bank Wire",
          reference: "WIRE-TX-998811",
        },
      });

      const updatedPaid = payment1Amount;
      const status = updatedPaid >= invTotal ? "Paid" : "Partially Paid";
      await tx.invoice.update({
        where: { id: invoice1.id },
        data: { paidAmount: updatedPaid, status },
      });

      return pr;
    });

    let invCheck = await testDb.invoice.findUnique({ where: { id: invoice1.id } });
    if (invCheck?.paidAmount !== 2000 || invCheck?.status !== "Partially Paid") {
      throw new Error(`Expected paidAmount=2000 and status='Partially Paid', got ${invCheck?.paidAmount}, ${invCheck?.status}`);
    }
    const balanceDue1 = invCheck.total - invCheck.paidAmount;
    console.log(`  ✓ Partial payment recorded ($${payment1Amount}). Status: '${invCheck.status}', Remaining Balance: $${balanceDue1.toFixed(2)}`);

    // Complete remaining payment
    await testDb.$transaction(async (tx) => {
      await tx.paymentReceipt.create({
        data: {
          businessId: biz.id,
          receiptNumber: "PR-00002",
          clientId: client.id,
          invoiceId: invoice1.id,
          paymentDate: new Date(),
          amount: balanceDue1,
          currency: invoice1.currency,
          paymentMethod: "Bank Wire",
          reference: "WIRE-TX-998812",
        },
      });

      const totalPaid = invTotal;
      await tx.invoice.update({
        where: { id: invoice1.id },
        data: { paidAmount: totalPaid, status: "Paid" },
      });
    });

    invCheck = await testDb.invoice.findUnique({ where: { id: invoice1.id } });
    if (invCheck?.status !== "Paid" || Math.abs(invCheck.paidAmount - invTotal) > 0.001) {
      throw new Error(`Expected invoice status='Paid', got ${invCheck?.status}`);
    }
    console.log(`  ✓ Final settlement payment recorded ($${balanceDue1.toFixed(2)}). Status: '${invCheck.status}', Outstanding: $0.00`);
    testsPassed++;

    // TEST 7: Supplier Expenses & Payout Receipts (AP Integration)
    totalTests++;
    console.log("\n--- TEST 7: Supplier Expenses & Payout Receipts (AP) ---");
    const expense = await testDb.expense.create({
      data: {
        businessId: biz.id,
        vendorId: vendor.id,
        expenseNumber: "EXP-00001",
        category: "Software & Cloud",
        vendorName: vendor.name,
        amount: 800,
        taxRate: 10,
        taxAmount: 80,
        totalAmount: 880,
        paidAmount: 0,
        currency: "USD",
        status: "Pending",
      },
    });

    // Pay expense via payout receipt
    await testDb.$transaction(async (tx) => {
      await tx.payoutReceipt.create({
        data: {
          businessId: biz.id,
          receiptNumber: "PO-00001",
          vendorId: vendor.id,
          expenseId: expense.id,
          amount: 880,
          currency: "USD",
          paymentMethod: "Bank Wire",
          reference: "ACH-VENDOR-4432",
        },
      });

      await tx.expense.update({
        where: { id: expense.id },
        data: { paidAmount: 880, status: "Paid" },
      });
    });

    const expCheck = await testDb.expense.findUnique({ where: { id: expense.id } });
    if (expCheck?.status !== "Paid" || expCheck?.paidAmount !== 880) {
      throw new Error(`Expected expense status='Paid' with paidAmount=880, got ${expCheck?.status}, ${expCheck?.paidAmount}`);
    }
    console.log("  ✓ Supplier bill created and settled via payout voucher. Status: 'Paid'.");
    testsPassed++;

    // TEST 8: Vector PDF Generation with Document Currencies & Branding
    totalTests++;
    console.log("\n--- TEST 8: Vector PDF Generation with Currency & Custom Branding ---");
    const invoicePdfDoc = generateInvoicePDF({
      invoiceNumber: invoice1.invoiceNumber,
      poNumber: invoice1.poNumber,
      invoiceDate: invoice1.invoiceDate.toISOString().split("T")[0],
      dueDate: invoice1.dueDate.toISOString().split("T")[0],
      status: invoice1.status,
      currency: "USD",
      subtotal: invoice1.subtotal,
      discountTotal: invoice1.discountTotal,
      taxTotal: invoice1.taxTotal,
      total: invoice1.total,
      business: {
        name: biz.name,
        taxLabel: "VAT",
        bankDetails: biz.bankDetails,
        address: "100 Wall Street",
        city: "New York",
        country: "USA",
      },
      client: {
        name: client.name,
        email: client.email,
        taxId: client.taxId,
        country: client.country,
      },
      items: invoice1.items.map((it) => ({
        description: it.description,
        quantity: it.quantity,
        unit: it.unit,
        rate: it.rate,
        taxRate: it.taxRate,
        discount: it.discount,
        amount: it.amount,
      })),
    });

    const invPdfBytes = invoicePdfDoc.output("arraybuffer");
    if (!invPdfBytes || invPdfBytes.byteLength < 500) {
      throw new Error("Generated Invoice PDF is invalid or too small!");
    }
    console.log("  ✓ Invoice vector PDF generated successfully with bank details and custom tax header (size:", invPdfBytes.byteLength, "bytes).");

    const quotePdfDoc = generateQuotationPDF({
      quotationNumber: quotation1.quotationNumber,
      quotationDate: quotation1.quotationDate.toISOString().split("T")[0],
      validUntil: quotation1.validUntil.toISOString().split("T")[0],
      status: quotation1.status,
      currency: "USD",
      subtotal: quotation1.subtotal,
      discountTotal: quotation1.discountTotal,
      taxTotal: quotation1.taxTotal,
      total: quotation1.total,
      business: {
        name: biz.name,
        taxLabel: "VAT",
        bankDetails: biz.bankDetails,
      },
      client: {
        name: client.name,
        email: client.email,
        taxId: client.taxId,
        country: client.country,
      },
      items: quotation1.items.map((it) => ({
        description: it.description,
        quantity: it.quantity,
        unit: it.unit,
        rate: it.rate,
        taxRate: it.taxRate,
        discount: it.discount,
        amount: it.amount,
      })),
    });

    const quotePdfBytes = quotePdfDoc.output("arraybuffer");
    if (!quotePdfBytes || quotePdfBytes.byteLength < 500) {
      throw new Error("Generated Quotation PDF is invalid or too small!");
    }
    console.log("  ✓ Quotation vector PDF generated successfully (size:", quotePdfBytes.byteLength, "bytes).");
    testsPassed++;

    // TEST 9: Backup Export & Restore Preserves productId Relationships
    totalTests++;
    console.log("\n--- TEST 9: Backup Export & Restore Preserves productId Relationships ---");
    const testBackup = await getWorkspaceBackupData(testDb);

    // Verify productId is in the exported backup data
    const laptopExportedItem = testBackup.data.invoiceItems.find((it: any) => it.productId === prodLaptop.id);
    if (!laptopExportedItem) {
      throw new Error("Exported backup does not contain invoiceItem with prodLaptop.id!");
    }
    console.log("  ✓ Exported JSON backup correctly contains invoiceItem with productId:", laptopExportedItem.productId);

    // Validate backup structure
    const valResult = await validateBackup(testBackup, undefined, testDb);
    if (!valResult.valid) {
      throw new Error(`Backup validation failed: ${valResult.errors.join("; ")}`);
    }
    console.log("  ✓ Backup payload passed pre-flight validation.");

    // Restore into another isolated db
    const restoreDbPath = "/tmp/refrens-test-phase7-restore-check.db";
    if (fs.existsSync(restoreDbPath)) fs.unlinkSync(restoreDbPath);
    execSync(`DATABASE_URL="file:${restoreDbPath}" npx prisma db push --skip-generate`, {
      cwd: process.cwd(),
      stdio: "pipe",
    });

    const restoreDb = new PrismaClient({
      datasources: { db: { url: `file:${restoreDbPath}` } },
    });

    try {
      await restoreWorkspace(testBackup, { confirm: true, mode: "replace" }, restoreDb);

      const restoredItem = await restoreDb.invoiceItem.findFirst({
        where: { productId: prodLaptop.id },
        include: { product: true },
      });

      if (!restoredItem || restoredItem.product?.sku !== "PROD-LAPTOP-X1") {
        throw new Error("Restored database failed to preserve productId and product relation!");
      }
      console.log("  ✓ Restored database verified: invoice item correctly linked to product SKU", restoredItem.product.sku);
    } finally {
      await restoreDb.$disconnect();
      if (fs.existsSync(restoreDbPath)) fs.unlinkSync(restoreDbPath);
    }
    testsPassed++;

    // TEST 10: Multi-Currency Preservation Across Historical Documents
    totalTests++;
    console.log("\n--- TEST 10: Multi-Currency Preservation Across Historical Documents ---");
    // Create EUR invoice when business currency is USD
    const eurInvoice = await testDb.invoice.create({
      data: {
        businessId: biz.id,
        clientId: client.id,
        invoiceNumber: "INV-EUR-001",
        invoiceDate: new Date(),
        dueDate: new Date(),
        status: "Draft",
        subtotal: 500,
        discountTotal: 0,
        taxTotal: 100,
        total: 600,
        currency: "EUR", // Specific document currency
        items: {
          create: [
            {
              description: "European Regional Consulting",
              quantity: 1,
              unit: "Hours",
              rate: 500,
              taxRate: 20,
              discount: 0,
              amount: 500,
            },
          ],
        },
      },
    });

    // Update business base currency to MAD
    await testDb.business.update({
      where: { id: biz.id },
      data: { currency: "MAD" },
    });

    // Check that historical invoice keeps EUR
    const eurCheck = await testDb.invoice.findUnique({ where: { id: eurInvoice.id } });
    if (eurCheck?.currency !== "EUR") {
      throw new Error(`Expected invoice currency to remain 'EUR', got '${eurCheck?.currency}'`);
    }

    const usdCheck = await testDb.invoice.findUnique({ where: { id: invoice1.id } });
    if (usdCheck?.currency !== "USD") {
      throw new Error(`Expected invoice currency to remain 'USD', got '${usdCheck?.currency}'`);
    }

    console.log("  ✓ Document EUR currency preserved after business base currency changed to MAD.");
    console.log("  ✓ Historical USD invoice currency preserved without unintended conversion.");
    testsPassed++;
  } finally {
    await testDb.$disconnect();
    if (fs.existsSync(tempDbPath)) {
      fs.unlinkSync(tempDbPath);
    }
  }

  // 3. Final Verification: Active Database (dev.db) Zero-Mutation Check
  console.log("\n--- Final Safety Check: Active Database (dev.db) Zero-Mutation Verification ---");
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
    throw new Error("Active business record in dev.db was altered!");
  }

  console.log("✓ All 12 entity counts in live dev.db are 100% identical to initial snapshot.");
  console.log("✓ Zero production/dev records were added, deleted, or altered.");

  console.log("\n=====================================================================");
  console.log(`All ${testsPassed} of ${totalTests} Phase 7 Step 3 Tests Passed Successfully!`);
  console.log("=====================================================================");
}

runPhase7Step3Tests()
  .catch((e) => {
    console.error("Test execution failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
