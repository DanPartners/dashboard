import type { Metadata } from "next";
import { BookingsScreen } from "@/components/bookings-view";

export const metadata: Metadata = { title: "Bookings" };

/** Table bookings (DAN-157): the day's bookings on Dan Pro; on Basic, locked unless bookings are still to come. */
export default function BookingsPage() {
  return <BookingsScreen />;
}
