import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding database...");

  // 1. Ensure Default Business exists
  let business = await prisma.business.findFirst();
  if (!business) {
    business = await prisma.business.create({
      data: {
        name: "Amnay all",
        plan: "Basic Plan",
        email: "contact@amnay-all.com",
        phone: "+212 522 000 111",
        address: "Boulevard d'Anfa, Suite 402",
        city: "Casablanca",
        country: "Morocco",
        taxId: "ICE 002938475000032",
        currency: "MAD",
      },
    });
    console.log("Created default business:", business.name);
  } else {
    console.log("Found existing business:", business.name);
  }

  // 2. Clear old test clients if any, or seed clients
  const existingClients = await prisma.client.count();
  if (existingClients === 0) {
    const client1 = await prisma.client.create({
      data: {
        businessId: business.id,
        name: "Acme Global SARL",
        contactPerson: "Youssef Bennani",
        email: "finance@acmeglobal.ma",
        phone: "+212 661 223344",
        industry: "Information Technology",
        country: "Morocco",
        city: "Casablanca",
        address: "Technopark, Route de Nouaceur",
        currency: "MAD",
        taxId: "ICE 001882991000054",
        status: "Active",
        notes: "Key enterprise client with net-30 terms.",
      },
    });

    const client2 = await prisma.client.create({
      data: {
        businessId: business.id,
        name: "TechVision Solutions",
        contactPerson: "Sara Alami",
        email: "sara@techvision.ma",
        phone: "+212 662 998877",
        industry: "Consulting & SaaS",
        country: "Morocco",
        city: "Rabat",
        address: "Avenue Mohammed VI, Agdal",
        currency: "MAD",
        taxId: "ICE 003928174000088",
        status: "Active",
        notes: "Monthly retainer contract.",
      },
    });

    const client3 = await prisma.client.create({
      data: {
        businessId: business.id,
        name: "Atlas Media Agency",
        contactPerson: "Mehdi Mansour",
        email: "accounting@atlasmedia.ma",
        phone: "+212 524 445566",
        industry: "Advertising & Media",
        country: "Morocco",
        city: "Marrakech",
        address: "Gueliz, Rue de la Liberte",
        currency: "MAD",
        taxId: "ICE 004112233000012",
        status: "Lead",
        notes: "Prospective rebranding project.",
      },
    });

    console.log("Created 3 initial clients.");

    // 3. Create sample invoices
    const inv1 = await prisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client1.id,
        invoiceNumber: "A00001",
        poNumber: "PO-2026-901",
        invoiceDate: new Date("2026-10-15"),
        dueDate: new Date("2026-10-30"),
        status: "Sent",
        subtotal: 15000,
        taxTotal: 3000,
        total: 18000,
        currency: "MAD",
        notes: "Thanks for your business!",
        terms: "Payment due within 15 days of invoice date.",
        items: {
          create: [
            {
              description: "Web Application Architecture & Next.js Implementation",
              quantity: 20,
              unit: "Hours",
              rate: 750,
              taxRate: 20,
              amount: 15000,
            },
          ],
        },
      },
    });

    const inv2 = await prisma.invoice.create({
      data: {
        businessId: business.id,
        clientId: client2.id,
        invoiceNumber: "A00002",
        poNumber: "PO-2026-904",
        invoiceDate: new Date("2026-10-18"),
        dueDate: new Date("2026-11-02"),
        status: "Paid",
        subtotal: 8000,
        taxTotal: 1600,
        total: 9600,
        currency: "MAD",
        notes: "Monthly SaaS consultation.",
        terms: "Net 15 days.",
        items: {
          create: [
            {
              description: "Software Architecture Consulting",
              quantity: 10,
              unit: "Hours",
              rate: 800,
              taxRate: 20,
              amount: 8000,
            },
          ],
        },
      },
    });

    console.log("Created 2 sample invoices:", inv1.invoiceNumber, inv2.invoiceNumber);

    // 4. Create sample expenses
    await prisma.expense.create({
      data: {
        businessId: business.id,
        expenseNumber: "EXP-001",
        category: "Software & Cloud Hosting",
        vendorName: "Cloud Infrastructure Services",
        expenseDate: new Date("2026-10-10"),
        amount: 2400,
        currency: "MAD",
        paymentMode: "Credit Card",
        status: "Paid",
        notes: "Monthly cloud database & computing cluster.",
      },
    });

    await prisma.expense.create({
      data: {
        businessId: business.id,
        expenseNumber: "EXP-002",
        category: "Office Supplies & Internet",
        vendorName: "Maroc Telecom",
        expenseDate: new Date("2026-10-12"),
        amount: 850,
        currency: "MAD",
        paymentMode: "Bank Transfer",
        status: "Paid",
        notes: "High-speed business fiber connection.",
      },
    });

    console.log("Created 2 sample expenses.");

    // 5. Create sample quotation
    await prisma.quotation.create({
      data: {
        businessId: business.id,
        clientId: client3.id,
        quotationNumber: "Q00001",
        quotationDate: new Date("2026-10-19"),
        validUntil: new Date("2026-11-19"),
        status: "Draft",
        subtotal: 22000,
        taxTotal: 4400,
        total: 26400,
        currency: "MAD",
        notes: "Proposal for digital brand portal reconstruction.",
      },
    });

    console.log("Created 1 sample quotation.");
  } else {
    console.log("Database already contains clients. Skipping sample client insertion.");
  }

  console.log("Seeding finished successfully.");
}

main()
  .catch((e) => {
    console.error("Error seeding database:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
