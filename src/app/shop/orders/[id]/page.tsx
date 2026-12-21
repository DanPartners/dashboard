import type { Metadata } from "next";
import { OrderByAddress } from "@/components/order-screen";

export const metadata: Metadata = { title: "Order" };

/**
 * One order: its docket, and for the owner its editor and the record of
 * changes. The page itself reads nothing: which order it is comes from the
 * address, read in the browser (`OrderByAddress`), so the whole page is the
 * same for every order and is ready before the tap. Opened from the board it
 * is one page change, straight to the order, never by way of "Loading" (RK,
 * 20 Dec 2026, DAN-179).
 */
export default function OrderPage() {
  return <OrderByAddress />;
}
