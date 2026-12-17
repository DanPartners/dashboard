import type { Metadata } from "next";
import { BookingSettingsSection } from "@/components/booking-settings";
import { SettingsFrame } from "@/components/settings-view";

export const metadata: Metadata = { title: "Table bookings · Settings" };

export default function BookingSettingsPage() {
  return (
    <SettingsFrame section="bookings">
      <BookingSettingsSection />
    </SettingsFrame>
  );
}
