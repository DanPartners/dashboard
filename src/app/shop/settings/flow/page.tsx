import type { Metadata } from "next";
import { BoardView } from "@/components/board-view";
import { SettingsFrame } from "@/components/settings-view";

export const metadata: Metadata = { title: "Order columns · Settings" };

export default function FlowSettingsPage() {
  return (
    <SettingsFrame section="flow">
      <BoardView />
    </SettingsFrame>
  );
}
