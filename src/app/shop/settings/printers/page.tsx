import type { Metadata } from "next";
import { PrintersSettings } from "@/components/printers-section";
import { SettingsFrame } from "@/components/settings-view";

export const metadata: Metadata = { title: "Printers · Settings" };

export default function PrintersSettingsPage() {
  return (
    <SettingsFrame section="printers">
      <PrintersSettings />
    </SettingsFrame>
  );
}
