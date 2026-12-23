import type { Metadata } from "next";
import { SquareIntegration } from "@/components/payments-view";
import { SettingsFrame } from "@/components/settings-view";

export const metadata: Metadata = { title: "Square · Integrations" };

export default function SquarePage() {
  return (
    <SettingsFrame section="integrations" sub={{ label: "squareName", gloss: "squareNameZh" }}>
      <SquareIntegration />
    </SettingsFrame>
  );
}
