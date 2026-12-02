import { Suspense } from "react";
import { PrintHost } from "@/components/print-ticket";
import { ShopFrame } from "@/components/shop-frame";
import { Splash } from "@/components/ui";

export const instant = false;

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<Splash />}>
      <ShopFrame>{children}</ShopFrame>
      {/* An order's ticket while it prints (DAN-107): nothing on screen. */}
      <PrintHost />
    </Suspense>
  );
}
