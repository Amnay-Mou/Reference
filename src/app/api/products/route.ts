import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isCountBasedUnit } from "@/lib/invoice-utils";
import { setProductTrackingMode } from "@/lib/tracking";
import { requireApiAuth } from "@/lib/api-auth";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const query = searchParams.get("q")?.trim();
    const category = searchParams.get("category")?.trim();
    const status = searchParams.get("status")?.trim()?.toUpperCase();

    let business = await prisma.business.findFirst();
    if (!business) {
      business = await prisma.business.create({
        data: { name: "Amnay all", plan: "Basic Plan" },
      });
    }

    // 1. Single product by ID (including full stock movements history)
    if (id) {
      const product = await prisma.product.findUnique({
        where: { id },
        include: {
          stockMovements: {
            include: { warehouse: true },
            orderBy: { createdAt: "desc" },
          },
        },
      });

      if (!product) {
        return NextResponse.json(
          { success: false, error: "Product not found." },
          { status: 404 }
        );
      }

      return NextResponse.json({
        success: true,
        data: product,
      });
    }

    // 2. Fetch all products for summary and filtering
    const allProducts = await prisma.product.findMany({
      where: { businessId: business.id },
      include: {
        stockMovements: {
          include: { warehouse: true },
          take: 3,
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    // Summary metrics across full catalog
    const totalProducts = allProducts.length;
    const totalStockUnits = allProducts.reduce((sum, p) => sum + (p.stockQuantity || 0), 0);
    const totalInventoryValue = allProducts.reduce(
      (sum, p) => sum + (p.stockQuantity || 0) * (p.purchaseCost || 0),
      0
    );
    const lowStockCount = allProducts.filter(
      (p) => p.stockQuantity > 0 && p.stockQuantity <= p.reorderThreshold
    ).length;
    const outOfStockCount = allProducts.filter((p) => p.stockQuantity <= 0).length;

    // Filter products
    let filtered = allProducts;

    if (query) {
      const q = query.toLowerCase();
      filtered = filtered.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.description && p.description.toLowerCase().includes(q))
      );
    }

    if (category && category !== "ALL") {
      filtered = filtered.filter(
        (p) => p.category.toLowerCase() === category.toLowerCase()
      );
    }

    if (status && status !== "ALL") {
      if (status === "OUT_OF_STOCK") {
        filtered = filtered.filter((p) => p.stockQuantity <= 0);
      } else if (status === "LOW_STOCK") {
        filtered = filtered.filter(
          (p) => p.stockQuantity > 0 && p.stockQuantity <= p.reorderThreshold
        );
      } else if (status === "IN_STOCK") {
        filtered = filtered.filter((p) => p.stockQuantity > p.reorderThreshold);
      } else if (status === "ACTIVE" || status === "ARCHIVED") {
        filtered = filtered.filter(
          (p) => p.status.toUpperCase() === status
        );
      }
    }

    return NextResponse.json({
      success: true,
      data: filtered,
      products: filtered,
      summary: {
        totalProducts,
        totalStockUnits: Math.round(totalStockUnits * 100) / 100,
        totalInventoryValue: Math.round(totalInventoryValue * 100) / 100,
        lowStockCount,
        outOfStockCount,
      },
    });
  } catch (error: any) {
    console.error("GET /api/products error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to retrieve products." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const {
      name,
      sku,
      description,
      category,
      unit,
      sellingPrice,
      purchaseCost,
      taxRate,
      stockQuantity,
      reorderThreshold,
      trackingMode = "NONE",
    } = body;

    // Validation
    if (!name || typeof name !== "string" || name.trim().length === 0) {
      return NextResponse.json(
        { success: false, error: "Product name is required." },
        { status: 400 }
      );
    }

    if (!sku || typeof sku !== "string" || sku.trim().length === 0) {
      return NextResponse.json(
        { success: false, error: "Product SKU is required." },
        { status: 400 }
      );
    }

    if (trackingMode === "SERIAL" && !isCountBasedUnit(unit)) {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot set SERIAL tracking mode: Unit "${unit}" is a continuous measurement unit. SERIAL tracking requires discrete count-based units (e.g. Pcs, Units).`,
        },
        { status: 400 }
      );
    }

    const cleanStockQty = Math.max(0, Number(stockQuantity) || 0);
    if (trackingMode && trackingMode !== "NONE" && cleanStockQty > 0) {
      return NextResponse.json(
        {
          success: false,
          error: `Tracked products (${trackingMode}) cannot be created with non-zero initial stock directly. Please create with 0 initial stock and record inventory through Goods Receiving (GRN) or Stock Adjustments with lot/serial identification.`,
        },
        { status: 400 }
      );
    }

    let business = await prisma.business.findFirst();
    if (!business) {
      business = await prisma.business.create({
        data: { name: "Amnay all", plan: "Basic Plan" },
      });
    }

    const cleanSku = sku.trim().toUpperCase();

    // Check SKU uniqueness
    const existingSku = await prisma.product.findUnique({
      where: {
        businessId_sku: {
          businessId: business.id,
          sku: cleanSku,
        },
      },
    });

    if (existingSku) {
      return NextResponse.json(
        {
          success: false,
          error: `A product with SKU "${cleanSku}" already exists. SKU must be unique.`,
        },
        { status: 409 }
      );
    }

    const cleanSellingPrice = Math.max(0, Number(sellingPrice) || 0);
    const cleanPurchaseCost = Math.max(0, Number(purchaseCost) || 0);
    const cleanTaxRate = Math.max(0, Number(taxRate) ?? 20);
    const cleanReorderThreshold = Math.max(0, Number(reorderThreshold) ?? 5);

    const product = await prisma.$transaction(async (tx) => {
      const newProduct = await tx.product.create({
        data: {
          businessId: business.id,
          name: name.trim(),
          sku: cleanSku,
          description: description?.trim() || null,
          category: category?.trim() || "General",
          unit: unit?.trim() || "Pcs",
          sellingPrice: cleanSellingPrice,
          purchaseCost: cleanPurchaseCost,
          taxRate: cleanTaxRate,
          stockQuantity: cleanStockQty,
          reorderThreshold: cleanReorderThreshold,
          status: "Active",
          trackingMode: trackingMode || "NONE",
          trackingAllocated: trackingMode === "NONE" ? false : cleanStockQty === 0,
        },
      });

      // If initial stock is greater than 0, create initial movement
      if (cleanStockQty > 0) {
        await tx.stockMovement.create({
          data: {
            productId: newProduct.id,
            type: "IN",
            quantity: cleanStockQty,
            previousStock: 0,
            newStock: cleanStockQty,
            reference: "Initial Stock",
            reason: "Opening inventory balance on product creation",
          },
        });
      }

      return newProduct;
    });

    return NextResponse.json(
      { success: true, data: product },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("POST /api/products error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to create product." },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const {
      id,
      name,
      sku,
      description,
      category,
      unit,
      sellingPrice,
      purchaseCost,
      taxRate,
      reorderThreshold,
      status,
      trackingMode,
    } = body;

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Product ID is required for update." },
        { status: 400 }
      );
    }

    if (!name || typeof name !== "string" || name.trim().length === 0) {
      return NextResponse.json(
        { success: false, error: "Product name is required." },
        { status: 400 }
      );
    }

    if (!sku || typeof sku !== "string" || sku.trim().length === 0) {
      return NextResponse.json(
        { success: false, error: "Product SKU is required." },
        { status: 400 }
      );
    }

    const existingProduct = await prisma.product.findUnique({
      where: { id },
    });

    if (!existingProduct) {
      return NextResponse.json(
        { success: false, error: "Product not found." },
        { status: 404 }
      );
    }

    const cleanSku = sku.trim().toUpperCase();

    // Check SKU conflict with another product
    if (cleanSku !== existingProduct.sku) {
      const skuConflict = await prisma.product.findUnique({
        where: {
          businessId_sku: {
            businessId: existingProduct.businessId,
            sku: cleanSku,
          },
        },
      });

      if (skuConflict && skuConflict.id !== id) {
        return NextResponse.json(
          {
            success: false,
            error: `Another product already uses SKU "${cleanSku}". SKU must be unique.`,
          },
          { status: 409 }
        );
      }
    }

    if (trackingMode && trackingMode !== existingProduct.trackingMode) {
      await setProductTrackingMode(
        existingProduct.id,
        existingProduct.businessId,
        trackingMode,
        prisma
      );
    }

    const updated = await prisma.product.update({
      where: { id },
      data: {
        name: name.trim(),
        sku: cleanSku,
        description: description?.trim() || null,
        category: category?.trim() || existingProduct.category,
        unit: unit?.trim() || existingProduct.unit,
        sellingPrice: Math.max(0, Number(sellingPrice) || 0),
        purchaseCost: Math.max(0, Number(purchaseCost) || 0),
        taxRate: Math.max(0, Number(taxRate) ?? existingProduct.taxRate),
        reorderThreshold: Math.max(0, Number(reorderThreshold) ?? existingProduct.reorderThreshold),
        status: status || existingProduct.status,
      },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    console.error("PUT /api/products error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to update product." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Product ID is required." },
        { status: 400 }
      );
    }

    const existingProduct = await prisma.product.findUnique({
      where: { id },
    });

    if (!existingProduct) {
      return NextResponse.json(
        { success: false, error: "Product not found." },
        { status: 404 }
      );
    }

    const [hasMovements, hasBatches, hasSerials] = await Promise.all([
      prisma.stockMovement.findFirst({ where: { productId: id } }),
      prisma.inventoryBatch.findFirst({ where: { productId: id } }),
      prisma.inventorySerial.findFirst({ where: { productId: id } }),
    ]);

    if (hasMovements || hasBatches || hasSerials) {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot delete product "${existingProduct.name}": Product has linked inventory movements or traceability records. Please archive the product instead.`,
        },
        { status: 400 }
      );
    }

    await prisma.product.delete({
      where: { id },
    });

    return NextResponse.json({
      success: true,
      message: `Product ${existingProduct.name} (${existingProduct.sku}) was successfully deleted.`,
    });
  } catch (error: any) {
    console.error("DELETE /api/products error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to delete product." },
      { status: 500 }
    );
  }
}
