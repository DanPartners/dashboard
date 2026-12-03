import type { Metadata } from "next";
import { Suspense, ViewTransition } from "react";
import { OrderScreen, OrderWaiting } from "@/components/order-screen";

export const metadata: Metadata = { title: "Order" };

/**
 * One order: its docket, and for the owner its editor and the record of
 * changes. Not async: the id is read inside the boundary, so the page's
 * frame is ready at once (see the Next.js caching guide). While the id is
 * read the page already shows its title and "Loading", never nothing, and
 * the order fades in over it as the page change does (DAN-113).
 */
export default function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense
      fallback={
        <ViewTransition exit="dan-page" default="none">
          <OrderWaiting />
        </ViewTransition>
      }
    >
      <ViewTransition enter="dan-page" default="none">
        {params.then(({ id }) => (
          <OrderScreen id={id} />
        ))}
      </ViewTransition>
    </Suspense>
  );
}
