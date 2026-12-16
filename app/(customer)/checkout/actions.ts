"use server";

import { z } from "zod";
import { createCheckout, createBankOrder, cancelPendingOrder } from "@/lib/orders/create";
import type { CheckoutInput } from "@/types/order";

export async function createCheckoutAction(input: CheckoutInput) {
  return createCheckout(input);
}

export async function createBankOrderAction(input: CheckoutInput) {
  return createBankOrder(input);
}

export async function cancelPendingOrderAction(orderId: string) {
  if (!z.string().uuid().safeParse(orderId).success) {
    return { ok: false as const, code: "validation_failed" };
  }
  return cancelPendingOrder(orderId);
}
