import type { Metadata } from "next";
import { AccountView } from "@/components/account-view";
import { SettingsFrame } from "@/components/settings-view";

export const metadata: Metadata = { title: "Account · Settings" };

export default function AccountSettingsPage() {
  return (
    <SettingsFrame section="account">
      <AccountView />
    </SettingsFrame>
  );
}
