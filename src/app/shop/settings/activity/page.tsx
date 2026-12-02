import type { Metadata } from "next";
import { ActivityView } from "@/components/activity-section";
import { SettingsFrame } from "@/components/settings-view";

export const metadata: Metadata = { title: "Activity · Settings" };

export default function ActivitySettingsPage() {
  return (
    <SettingsFrame section="activity">
      <ActivityView />
    </SettingsFrame>
  );
}
