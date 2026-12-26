"use client";

import { useEffect, useState } from "react";
import { isDanError } from "@/lib/errors";
import { useFormProblem } from "@/lib/form-problem";
import { messageForError, useI18n } from "@/lib/i18n";
import { changedFields } from "@/lib/own-changes";
import { useShop } from "@/lib/shop-context";
import { UnsavedBar } from "./leave-guard";
import { Button, TextField } from "./ui";

type Saving = { busy: boolean; message: string | null; failed: boolean };
const IDLE: Saving = { busy: false, message: null, failed: false };

function Status({ state, testId }: { state: Saving; testId: string }) {
  if (!state.message) return null;
  return (
    <p className={`type-hint ${state.failed ? "text-accent-ink" : "text-ink-soft"}`} role={state.failed ? "alert" : "status"} data-testid={testId}>
      {state.message}
    </p>
  );
}

/**
 * The shop's name, address and phone, as the ordering site shows
 * them. A shop that joined through the Dan cloud starts with only its name.
 * A box shows the shop as it is now until something is typed in it, and Save
 * sends only the boxes that were changed here, so another device's new name
 * or number is not put back (DAN-211, text 35).
 */
export function ShopDetailsSection() {
  const { t } = useI18n();
  const shop = useShop();
  const current = shop.persisted.session?.shop;
  // What was typed here and not saved yet; every other box follows the shop.
  const [typed, setTyped] = useState<{ name?: string; nameZh?: string; address?: string; city?: string; phone?: string }>({});
  const now = { name: current?.name ?? "", nameZh: current?.nameZh ?? "", address: current?.address ?? "", city: current?.city ?? "", phone: current?.phone ?? "" };
  const { name, nameZh, address, city, phone } = { ...now, ...typed };
  const type = (field: keyof typeof now) => (value: string) => setTyped((was) => ({ ...was, [field]: value }));
  const [setName, setNameZh, setAddress, setCity, setPhone] = [type("name"), type("nameZh"), type("address"), type("city"), type("phone")];
  const [state, setState] = useState<Saving>(IDLE);
  const problem = useFormProblem();
  const shown = Boolean(current);
  // Sent here for the phone number (DAN-273): the cursor is in its field, and the field on the screen.
  useEffect(() => {
    if (!shown || window.location.hash !== "#shop-details-phone") return;
    const field = document.getElementById("shop-details-phone");
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: "center" });
  }, [shown]);
  if (!current) return null;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setState(IDLE);
      return problem.say(t("fieldEmpty"), "shop-details-name");
    }
    problem.clear();
    setState({ busy: true, message: null, failed: false });
    try {
      const changed = changedFields(now, { name, nameZh, address, city, phone });
      if (Object.keys(changed).length > 0) await shop.saveShop(changed);
      setTyped({});
      setState({ busy: false, message: t("shopDetailsSaved"), failed: false });
    } catch (caught) {
      const code = isDanError(caught) ? caught.code : undefined;
      setState({ busy: false, message: messageForError(code, t, caught instanceof Error ? caught.message : undefined), failed: true });
    }
  }

  return (
    <section aria-labelledby="shop-details-title" className="no-print section-card" data-testid="shop-details">
      <h2 id="shop-details-title" className="type-section">
        {t("shopDetailsTitle")}
      </h2>
      <p className="mt-1 mb-4 text-ink-soft">{t("shopDetailsLede")}</p>
      <form id="shop-details-form" onSubmit={save} className="@container space-y-stack">
        <div className="grid gap-4 @min-[28rem]:grid-cols-2">
          <TextField name="shop-details-name" label={t("shopDetailsName")} value={name} error={problem.at("shop-details-name")} maxLength={80} onChange={(event) => setName(event.target.value)} required />
          <TextField name="shop-details-name-zh" label={t("shopDetailsNameZh")} value={nameZh} maxLength={40} onChange={(event) => setNameZh(event.target.value)} />
          <TextField name="shop-details-address" label={t("shopDetailsAddress")} value={address} maxLength={200} autoComplete="street-address" onChange={(event) => setAddress(event.target.value)} />
          <TextField name="shop-details-city" label={t("shopDetailsCity")} value={city} maxLength={80} autoComplete="address-level2" onChange={(event) => setCity(event.target.value)} />
          <TextField name="shop-details-phone" label={t("shopDetailsPhone")} hint={t("phoneUse")} value={phone} maxLength={30} inputMode="tel" autoComplete="tel" onChange={(event) => setPhone(event.target.value)} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="accent" busy={state.busy}>
            {t("shopDetailsSave")}
          </Button>
          <Status state={state} testId="shop-details-status" />
        </div>
      </form>
      {/* What waits for Save is said at the foot of the screen, with Save, as soon as it is typed (DAN-211, text 25). */}
      <UnsavedBar dirty={Object.keys(changedFields(now, { name, nameZh, address, city, phone })).length > 0} busy={state.busy} form="shop-details-form" />
    </section>
  );
}
