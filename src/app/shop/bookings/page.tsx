import type { Metadata } from "next";
import { ProFeaturePage } from "@/components/pro-feature";

export const metadata: Metadata = { title: "Bookings" };

/** Bookings are part of Dan Pro, and not built yet (DAN-109). */
export default function BookingsPage() {
  return <ProFeaturePage feature="BOOKINGS" title="navBookings" gloss="navBookingsZh" />;
}
