import type { Metadata } from "next";
import { KitchenScreen } from "@/components/kitchen-screen";

export const metadata: Metadata = { title: "Kitchen" };

/** The kitchen screen (DAN-133): each station's part of every accepted order, with Done, Recall and late tickets in red. */
export default function KitchenPage() {
  return <KitchenScreen />;
}
