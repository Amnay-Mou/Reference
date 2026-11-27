import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function runTests() {
  console.log("=== STARTING PHASE 3 DATABASE & CRUD VERIFICATION ===");

  // 1. Verify Business query
  console.log("\n1. Testing Business Settings Query...");
  const business = await prisma.business.findFirst();
  if (!business) {
    throw new Error("FAIL: Default business not found");
  }
  console.log(`✓ Business found: ${business.name} (${business.plan}), Currency: ${business.currency}`);

  // 2. Testing Client CRUD
  console.log("\n2. Testing Client CRUD Operations...");
  const initialClientCount = await prisma.client.count();
  console.log(`Initial client count: ${initialClientCount}`);

  // CREATE
  const testClient = await prisma.client.create({
    data: {
      businessId: business.id,
      name: "Test Verification Corp",
      contactPerson: "Dr. Karim Tazi",
      email: "karim@testcorp.ma",
      phone: "+212 600 112233",
      industry: "BioTech",
      country: "Morocco",
      city: "Rabat",
      status: "Active",
      currency: "MAD",
    },
  });
  console.log(`✓ Created test client: ${testClient.id} - ${testClient.name}`);

  // READ
  const fetchedClient = await prisma.client.findUnique({
    where: { id: testClient.id },
  });
  if (!fetchedClient || fetchedClient.contactPerson !== "Dr. Karim Tazi") {
    throw new Error("FAIL: Client read verification mismatch");
  }
  console.log(`✓ Read verified: ${fetchedClient.name} (${fetchedClient.email})`);

  // UPDATE
  const updatedClient = await prisma.client.update({
    where: { id: testClient.id },
    data: {
      industry: "BioTech & Pharmaceuticals",
      status: "Lead",
    },
  });
  if (updatedClient.industry !== "BioTech & Pharmaceuticals" || updatedClient.status !== "Lead") {
    throw new Error("FAIL: Client update verification mismatch");
  }
  console.log(`✓ Update verified: new status is ${updatedClient.status}, industry: ${updatedClient.industry}`);

  // DELETE
  await prisma.client.delete({
    where: { id: testClient.id },
  });
  const deletedCheck = await prisma.client.findUnique({
    where: { id: testClient.id },
  });
  if (deletedCheck !== null) {
    throw new Error("FAIL: Client delete verification failed");
  }
  console.log("✓ Delete verified: client successfully removed");

  const finalClientCount = await prisma.client.count();
  if (finalClientCount !== initialClientCount) {
    throw new Error("FAIL: Client count mismatch after deletion");
  }
  console.log(`✓ Client count restored to ${finalClientCount}`);

  // 3. Testing Dashboard KPI Metrics Query
  console.log("\n3. Testing Dashboard KPI Metrics Calculations...");
  const [invoices, expenses, quotations, clientsCount] = await Promise.all([
    prisma.invoice.findMany({ select: { total: true, status: true } }),
    prisma.expense.findMany({ select: { amount: true } }),
    prisma.quotation.findMany({ select: { status: true } }),
    prisma.client.count(),
  ]);

  const receivables = invoices
    .filter((i) => i.status !== "Paid" && i.status !== "Cancelled")
    .reduce((sum, i) => sum + i.total, 0);

  const spends = expenses.reduce((sum, e) => sum + e.amount, 0);
  const activeInvoices = invoices.filter((i) => i.status !== "Cancelled").length;
  const openQuotes = quotations.filter((q) => q.status !== "Converted").length;

  console.log(`✓ Total Receivables: ${business.currency} ${receivables.toLocaleString()}`);
  console.log(`✓ Total Spends: ${business.currency} ${spends.toLocaleString()}`);
  console.log(`✓ Active Invoices: ${activeInvoices}`);
  console.log(`✓ Open Quotations: ${openQuotes}`);
  console.log(`✓ Total Clients: ${clientsCount}`);

  console.log("\n=== ALL DATABASE AND WORKFLOW TESTS PASSED SUCCESSFULLY ===");
}

runTests()
  .catch((err) => {
    console.error("TEST FAILED:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
