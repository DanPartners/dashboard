import type { Metadata } from "next";
import { AiSettings } from "@/components/ai-settings";
import { SettingsFrame } from "@/components/settings-view";

export const metadata: Metadata = { title: "AI assistant · Settings" };

export default function AiSettingsPage() {
  return (
    <SettingsFrame section="ai">
      <AiSettings />
    </SettingsFrame>
  );
}
