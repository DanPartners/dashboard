import type { Metadata } from "next";
import { SetupScreen } from "@/components/setup-screen";

export const metadata: Metadata = { title: "Set up your shop" };

export default function SetupPage() {
  return <SetupScreen />;
}
