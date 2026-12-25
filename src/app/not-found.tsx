"use client";

import Link from "next/link";
import { DanMark } from "@/components/mark";
import { buttonClass } from "@/components/button-style";
import { useI18n } from "@/lib/i18n";

/** A page that is not there, said in the language of this device (DAN-300). */
export default function NotFound() {
  const { t } = useI18n();
  return (
    <main id="main" className="mx-auto flex min-h-[70dvh] max-w-md flex-col justify-center px-5">
      <DanMark size={56} title="Dan" />
      <h1 className="mt-4 type-page">{t("notFoundTitle")}</h1>
      <p className="mt-3 text-ink-soft">{t("notFoundBody")}</p>
      <Link href="/" className={`${buttonClass("accent")} mt-6 self-start`}>
        {t("notFoundGo")}
      </Link>
    </main>
  );
}
