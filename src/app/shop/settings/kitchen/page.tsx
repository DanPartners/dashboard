import type { Metadata } from "next";
import { KitchenSettings } from "@/components/kitchen-settings";
import { SettingsFrame } from "@/components/settings-view";

export const metadata: Metadata = { title: "Kitchen screens · Settings" };

export default function KitchenSettingsPage() {
  return (
    <SettingsFrame section="kitchen">
      <KitchenSettings />
    </SettingsFrame>
  );
}
