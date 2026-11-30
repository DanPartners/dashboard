"use client";

import { useI18n, type CopyKey } from "@/lib/i18n";
import { byWay, PAY_KINDS, takesAny, usableNow, wayOn, WAYS, type OrderingSettings, type PayKind, type PaymentsByWay, type Way } from "@/lib/ordering";

const WAY_LABEL: Record<Way, CopyKey> = { table: "wayTable", collection: "wayCollection", delivery: "wayDelivery" };
/** Paying in person means something different for each way; card and bank transfer read the same. */
const AFTER_LABEL: Record<Way, CopyKey> = { table: "payKindAfterTable", collection: "payKindAfterCollection", delivery: "payKindAfterDelivery" };

function kindLabel(way: Way, kind: PayKind): CopyKey {
  return kind === "inPerson" ? AFTER_LABEL[way] : kind === "card" ? "payKindCard" : "payKindBank";
}

/**
 * How each way of ordering is paid (DAN-63): for every way that is switched
 * on, its own ticks for in person, card and bank transfer. A way whose only
 * payments cannot be used yet (card with no Stripe, bank transfer with no
 * bank details) says customers are not offered it until then. Used by
 * Settings, Ordering and by the guided setup.
 */
export function WayPaymentsFields({
  settings,
  onChange,
  disabled = false,
  cardReady,
  bankReady,
  idPrefix,
}: {
  settings: OrderingSettings;
  onChange: (payments: PaymentsByWay) => void;
  disabled?: boolean;
  /** Card payments are connected. */
  cardReady: boolean;
  /** The bank details are filled in (as typed now, before saving). */
  bankReady: boolean;
  idPrefix: string;
}) {
  const { t } = useI18n();
  const payments = byWay(settings);
  const on = WAYS.filter((way) => wayOn(settings, way));

  if (on.length === 0) {
    return (
      <p className="text-ink-soft" data-testid={`${idPrefix}-ways-none`}>
        {t("waysNoneOn")}
      </p>
    );
  }

  return (
    <div className="divide-y divide-rule border-y border-rule" data-testid={`${idPrefix}-ways`}>
      {on.map((way) => {
        const takes = payments[way];
        const usable = usableNow(takes, cardReady, bankReady);
        // What is missing, when nothing it takes can be used yet.
        const waiting: CopyKey | null =
          !takesAny(takes) || takesAny(usable) ? null : takes.card && takes.bankTransfer ? "wayNeedsBoth" : takes.card ? "wayNeedsCard" : "wayNeedsBank";
        return (
          // A named group, laid out as a plain grid: the way's name beside its ticks on a wide screen, above them on a phone.
          <div key={way} role="group" aria-labelledby={`${idPrefix}-${way}-name`} className="grid gap-x-6 gap-y-1 py-3 sm:grid-cols-[10rem_minmax(0,1fr)]" data-testid={`${idPrefix}-way-${way}`} data-waiting={waiting ? "true" : undefined}>
            <p id={`${idPrefix}-${way}-name`} className="font-display text-lg sm:pt-2">
              {t(WAY_LABEL[way])}
            </p>
            <div className="min-w-0">
              <div className="flex flex-col gap-x-6 sm:flex-row sm:flex-wrap">
                {PAY_KINDS.map((kind) => {
                  const id = `${idPrefix}-${way}-${kind}`;
                  return (
                    <label key={kind} htmlFor={id} className={`flex min-h-11 items-center gap-2 ${disabled ? "" : "cursor-pointer"}`}>
                      <input
                        id={id}
                        type="checkbox"
                        className="size-5 shrink-0"
                        checked={takes[kind]}
                        disabled={disabled}
                        onChange={(event) => onChange({ ...payments, [way]: { ...takes, [kind]: event.target.checked } })}
                        data-testid={id}
                      />
                      <span>{t(kindLabel(way, kind))}</span>
                    </label>
                  );
                })}
              </div>
              {!takesAny(takes) ? (
                <p className="pt-1 text-sm text-accent-ink" role="alert">
                  {t("wayNoPayment")}
                </p>
              ) : waiting ? (
                <p className="mt-1 border-l-2 border-accent pl-3 text-sm" data-testid={`${idPrefix}-${way}-waiting`}>
                  {t(waiting)}
                </p>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
