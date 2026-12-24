import { Suspense } from "react";
import { PrintHost } from "@/components/print-ticket";
import { ShopFrame } from "@/components/shop-frame";
import { TransfersProvider } from "@/components/transfers-provider";
import { Splash } from "@/components/ui";

export const instant = false;

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<Splash />}>
      {/* The bank transfers that wait are known on every page (DAN-272). */}
      <TransfersProvider>
        <ShopFrame>{children}</ShopFrame>
      </TransfersProvider>
      {/* An order's ticket while it prints (DAN-107): nothing on screen. */}
      <PrintHost />
    </Suspense>
  );
}
