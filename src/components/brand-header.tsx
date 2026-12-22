"use client";

import { useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { DanMark } from "./mark";
import { SlowToOpen } from "./slow-to-open";

/** The dashboard's address and its Chinese name (RK, 2 Dec 2026, DAN-97). The same in both languages. */
export const DASHBOARD_ADDRESS = "online.dan.partners";
export const DASHBOARD_NAME_ZH = "網上單拍檔";

/**
 * The dashboard's name, exactly as Ryan set it: `online.dan.partners | 網上單拍檔`,
 * over the wordmark on the sign-in screen and in the side menu. Where it is
 * narrow it breaks only between the address and the Chinese name.
 */
export function DashboardName() {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5" data-testid="dashboard-name">
      <span className="whitespace-nowrap">{DASHBOARD_ADDRESS}</span>
      <span aria-hidden>|</span>
      <span lang="zh-Hant" className="font-zh whitespace-nowrap">
        {DASHBOARD_NAME_ZH}
      </span>
    </span>
  );
}

/** The mark, the wordmark and the name set as its dictionary entry: the top of every signed-out page. */
export function BrandHeader() {
  const { t } = useI18n();
  return (
    <>
      <div className="flex items-end gap-4">
        <DanMark size={76} title="Dan" />
        <div className="min-w-0 pb-1">
          <p className="text-sm tracking-[0.06em] text-accent-ink">
            <DashboardName />
          </p>
          <p className="font-wordmark text-6xl leading-none">Dan</p>
        </div>
      </div>
      <p className="mt-4 border-t border-rule pt-3 text-ink-soft">
        <span className="font-zh text-xl text-ink">單</span>
        <span className="ml-2 italic">
          daan<sup>1</sup>
        </span>
        <span className="mx-2" aria-hidden>
          ·
        </span>
        <span className="italic">{t("dictPart")}</span>
        <span className="mx-2" aria-hidden>
          ·
        </span>
        {t("dictSense")}
      </p>
    </>
  );
}

/**
 * Who Dan is, at the foot of every signed-out page (DAN-71): the registered
 * name, where it is registered, its number and its registered office, as UK
 * company law asks a company to show on its website.
 */
function CompanyLine() {
  const { t } = useI18n();
  return (
    <footer className="mt-10 border-t border-rule pt-4 text-xs leading-relaxed text-ink-soft" data-testid="company-line">
      {t("companyLine")}
    </footer>
  );
}

/** The page frame signed-out pages share: one narrow column, centred. */
export function SignedOutPage({ children }: { children: React.ReactNode }) {
  const { ready } = useShop();
  return (
    <div className="mx-auto flex min-h-[calc(100dvh-0.375rem)] w-full max-w-md flex-col justify-center px-5 py-12">
      <BrandHeader />
      {children}
      <CompanyLine />
      {ready ? null : <SlowToOpen />}
    </div>
  );
}
