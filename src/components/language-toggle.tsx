"use client";

import { useI18n } from "@/lib/i18n";
import { Segment, Segmented } from "./ui";

/**
 * English or 繁體中文 for this device. On the Settings page's Language row
 * (RK, 17 Dec 2026, DAN-161), and on the screens before the dashboard opens:
 * the sign-in page, Dan's terms and the guided setup.
 */
export function LanguageToggle({ className = "grid w-full grid-cols-2" }: { className?: string }) {
  const { t, locale, setLocale } = useI18n();
  return (
    <Segmented label="Language" className={className} data-testid="language-toggle">
      <Segment pressed={locale === "en"} className="text-sm" onClick={() => setLocale("en")}>
        {t("langEn")}
      </Segment>
      <Segment pressed={locale === "zh-Hant"} className="font-zh text-sm" onClick={() => setLocale("zh-Hant")}>
        {t("langZh")}
      </Segment>
    </Segmented>
  );
}
