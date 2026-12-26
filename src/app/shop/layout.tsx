import { Suspense } from "react";
import { NewOrderSoundEverywhere } from "@/components/new-order-sound";
import { PrintHost } from "@/components/print-ticket";
import { ShopFrame } from "@/components/shop-frame";
import { TermsProvider } from "@/components/terms-provider";
import { TransfersProvider } from "@/components/transfers-provider";
import { Splash } from "@/components/ui";

export const instant = false;

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<Splash />}>
      {/* The bank transfers that wait are known on every page (DAN-272). */}
      <TransfersProvider>
        {/* A new order rings on every page (DAN-267). */}
        <NewOrderSoundEverywhere />
        {/* Dan's terms, still to accept: a band on every page, or the whole page (DAN-270). */}
        <TermsProvider>
          <ShopFrame>{children}</ShopFrame>
        </TermsProvider>
      </TransfersProvider>
      {/* An order's ticket while it prints (DAN-107): nothing on screen. */}
      <PrintHost />
    </Suspense>
  );
}
