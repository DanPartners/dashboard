"use client";

import { useI18n, type CopyKey } from "@/lib/i18n";
import { byWay, PAY_KINDS, takesAny, usableNow, wayOn, WAYS, type OrderingSettings, type PayKind, type PaymentsByWay, type Way } from "@/lib/ordering";

export const WAY_LABEL: Record<Way, CopyKey> = { table: "wayTable", collection: "wayCollection", delivery: "wayDelivery" };
/** In person is at the counter, paid first (DAN-118); a table's at the end, where the shop has tables pay then (DAN-239). */
function kindLabel(kind: PayKind, way: Way, tablePaysAtEnd: boolean): CopyKey {
  if (kind === "inPerson") return way === "table" && tablePaysAtEnd ? "payKindCounterEnd" : "payKindCounter";
  return kind === "card" ? "payKindCard" : "payKindBank";
}

/** A delivery is paid online: cash on delivery is off (RK, 3 Dec 2026, DAN-118), so it has no in-person tick. */
function kindsFor(way: Way): readonly PayKind[] {
  return way === "delivery" ? PAY_KINDS.filter((kind) => kind !== "inPerson") : PAY_KINDS;
}

/**
 * How each way of ordering is paid (DAN-63): for every way that is switched
 * on, its own ticks for at the counter (paid first, DAN-118, or a table's at
 * the end, DAN-239; not for a delivery), card and bank transfer. A way whose only
 * payments cannot be used yet (card with no Stripe, bank transfer with no
 * bank details) says customers are not offered it until then. Used by
 * Settings, Ordering and by the guided setup.
 */
export function WayPaymentsFields({
  settings,
  onChange,
  cardReady,
  bankReady,
  tablePaysAtEnd,
  idPrefix,
}: {
  settings: OrderingSettings;
  onChange: (payments: PaymentsByWay) => void;
  /** Card payments are connected. */
  cardReady: boolean;
  /** The bank details are filled in (as typed now, before saving). */
  bankReady: boolean;
  /** A table that pays at the counter pays at the end (DAN-239). */
  tablePaysAtEnd: boolean;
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
    <div className="@container divide-y divide-rule-faint *:last:pb-0" data-testid={`${idPrefix}-ways`}>
      {on.map((way) => {
        const takes = payments[way];
        const usable = usableNow(takes, cardReady, bankReady);
        // What is missing, when nothing it takes can be used yet.
        const waiting: CopyKey | null =
          !takesAny(takes) || takesAny(usable) ? null : takes.card && takes.bankTransfer ? "wayNeedsBoth" : takes.card ? "wayNeedsCard" : "wayNeedsBank";
        return (
          // A named group, laid out as a plain grid: the way's name beside its ticks where the card has room for both, above them with less (DAN-190).
          <div key={way} role="group" aria-labelledby={`${idPrefix}-${way}-name`} className="grid gap-x-6 gap-y-1 py-3 @min-[30rem]:grid-cols-[10rem_minmax(0,1fr)]" data-testid={`${idPrefix}-way-${way}`} data-waiting={waiting ? "true" : undefined}>
            <p id={`${idPrefix}-${way}-name`} className="type-sub @min-[30rem]:pt-2">
              {t(WAY_LABEL[way])}
            </p>
            <div className="min-w-0">
              <div className="flex flex-col gap-x-6 @min-[30rem]:flex-row @min-[30rem]:flex-wrap">
                {kindsFor(way).map((kind) => {
                  const id = `${idPrefix}-${way}-${kind}`;
                  return (
                    <label key={kind} htmlFor={id} className="flex min-h-control cursor-pointer items-center gap-2">
                      <input
                        id={id}
                        type="checkbox"
                        className="size-5 shrink-0"
                        checked={takes[kind]}
                        onChange={(event) => onChange({ ...payments, [way]: { ...takes, [kind]: event.target.checked } })}
                        data-testid={id}
                      />
                      <span>{t(kindLabel(kind, way, tablePaysAtEnd))}</span>
                    </label>
                  );
                })}
              </div>
              {!takesAny(takes) ? (
                <p className="pt-1 type-hint text-accent-ink" role="alert">
                  {t("wayNoPayment")}
                </p>
              ) : waiting ? (
                <p className="mt-1 notice type-hint" data-testid={`${idPrefix}-${way}-waiting`}>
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
