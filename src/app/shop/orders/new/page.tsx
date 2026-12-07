import type { Metadata } from "next";
import { Suspense } from "react";
import { CreateOrder } from "@/components/create-order";

export const metadata: Metadata = { title: "Create order" };

/**
 * Create order: by picking from the menu, or with the till's keypad. The
 * floor plan opens it for a table (`?table=5`), read in the browser.
 */
export default function CreateOrderPage() {
  return (
    <Suspense fallback={null}>
      <CreateOrder />
    </Suspense>
  );
}
