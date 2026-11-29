import type { Metadata } from "next";
import { DomainSettings } from "@/components/domain-section";
import { SettingsFrame } from "@/components/settings-view";

export const metadata: Metadata = { title: "Domain · Settings" };

export default function DomainSettingsPage() {
  return (
    <SettingsFrame section="domain">
      <DomainSettings />
    </SettingsFrame>
  );
}
