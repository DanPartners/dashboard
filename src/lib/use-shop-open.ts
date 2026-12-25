"use client";

import { useShop } from "./shop-context";
import { useFirstDay } from "./use-first-day";

/**
 * Whether customers can order now: the shop is open, and it is set up far
 * enough that open means something (DAN-220).
 */
export function useShopOpen(): boolean {
  const opening = useShop().snapshot?.ordering.opening;
  const day = useFirstDay();
  return opening?.open === true && day?.canOrder !== false;
}
