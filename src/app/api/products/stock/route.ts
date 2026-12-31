import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { validateQuantityForUnit } from "@/lib/invoice-utils";
import { requireApiAuth } from "@/lib/api-auth";

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, { csrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const { productId, type, quantity, reference, reason } = body;

    if (!productId || typeof productId !== "string") {
      return NextResponse.json(
        { success: false, error: "Product ID is required." },
        { status: 400 }
      );
    }

    const cleanType = String(type || "").toUpperCase();
    if (!["IN", "OUT", "ADJUSTMENT"].includes(cleanType)) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid stock movement type. Must be 'IN', 'OUT', or 'ADJUSTMENT'.",
        },
        { status: 400 }
      );
    }

    const numQty = Number(quantity);
    if (isNaN(numQty) || numQty < 0) {
      return NextResponse.json(
        { success: false, error: "Quantity must be a non-negative number." },
        { status: 400 }
      );
    }

    if ((cleanType === "IN" || cleanType === "OUT") && numQty <= 0) {
      return NextResponse.json(
        { success: false, error: "Quantity for stock IN and OUT must be greater than zero." },
        { status: 400 }
      );
    }

    const product = await prisma.product.findUnique({
      where: { id: productId },
    });

    if (!product) {
      return NextResponse.json(
        { success: false, error: "Product not found." },
        { status: 404 }
      );
    }

    if (numQty > 0) {
      const qtyCheck = validateQuantityForUnit(numQty, product.unit);
      if (!qtyCheck.valid) {
        return NextResponse.json(
          {
            success: false,
            error: `Product "${product.name}" has count-based unit "${product.unit}". ${qtyCheck.error}`,
          },
          { status: 400 }
        );
      }
    }

    const previousStock = product.stockQuantity;
    let newStock = previousStock;
    let deltaQty = numQty;

    if (cleanType === "IN") {
      newStock = previousStock + numQty;
    } else if (cleanType === "OUT") {
      // Prevent negative stock
      if (numQty > previousStock) {
        return NextResponse.json(
          {
            success: false,
            error: `Insufficient stock! Cannot deduct ${numQty} ${product.unit}. Current stock is only ${previousStock} ${product.unit}. Negative inventory is prevented.`,
          },
          { status: 400 }
        );
      }
      newStock = previousStock - numQty;
    } else if (cleanType === "ADJUSTMENT") {
      // In adjustment, quantity is the new target stock
      newStock = numQty;
      deltaQty = Math.abs(newStock - previousStock);
    }

    // Round to 2 decimals to prevent floating-point inaccuracies
    newStock = Math.round(newStock * 100) / 100;

    const result = await prisma.$transaction(async (tx) => {
      const updatedProduct = await tx.product.update({
        where: { id: productId },
        data: { stockQuantity: newStock },
      });

      const movement = await tx.stockMovement.create({
        data: {
          productId,
          type: cleanType,
          quantity: deltaQty,
          previousStock,
          newStock,
          reference: reference?.trim() || (cleanType === "ADJUSTMENT" ? "Stock Count Audit" : null),
          reason: reason?.trim() || null,
        },
      });

      return { product: updatedProduct, movement };
    });

    return NextResponse.json({
      success: true,
      data: result,
      message: `Stock successfully updated to ${newStock} ${product.unit}.`,
    });
  } catch (error: any) {
    console.error("POST /api/products/stock error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to record stock movement." },
      { status: 500 }
    );
  }
}
