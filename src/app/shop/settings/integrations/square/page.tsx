import type { Metadata } from "next";
import { SettingsFrame } from "@/components/settings-view";
import { SquareIntegration } from "@/components/square-integration";

export const metadata: Metadata = { title: "Square · Integrations" };

export default function SquarePage() {
  return (
    <SettingsFrame section="integrations" sub={{ label: "squareName", gloss: "squareNameZh" }}>
      <SquareIntegration />
    </SettingsFrame>
  );
}
