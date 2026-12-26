"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { primaryName } from "@/lib/format";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { connectSquare, disconnectSquare, getSquareItems, mapSquareItem, setSquareLocation, squareCardsOff, type PaymentsStatus, type SquareItem } from "@/lib/payments";
import { settingsRoute } from "@/lib/settings";
import { useShop } from "@/lib/shop-context";
import { useBusyUntilBack, usePaymentsStatus, type SquareReturned } from "./payments-view";
import { Button, buttonClass, Dialog } from "./ui";

/** Where Square sends the owner back after connecting. The cloud checks only its origin. */
export const SQUARE_RETURN = `${settingsRoute("integrations")}/square`;
/** Where a Square developer opens a test account's dashboard. */
const SQUARE_CONSOLE = "https://developer.squareup.com/apps";

const RETURNED: Record<Exclude<SquareReturned, "connected">, CopyKey> = {
  denied: "squareReturnedDenied",
  expired: "squareReturnedExpired",
  busy: "errSquareBusy",
  failed: "squareReturnedFailed",
};

/** What is wrong with the connection, in words; null when nothing is. */
function problemWords(status: PaymentsStatus): CopyKey | null {
  if (status.squareRevoked) return "squareRevoked";
  if (!status.squareProblem) return null;
  return status.squareProblem === "renewal_refused" ? "squareRenewalRefused" : "squareProblem";
}

/** Settings, Integrations, Square: the shop's Square account, once Square is its POS. */
export function SquareIntegration() {
  const { t } = useI18n();
  const payments = usePaymentsStatus(true);
  const { status, error, why } = payments;

  let body: React.ReactNode;
  if (why) body = <p className="text-ink-soft">{t(why)}</p>;
  else if (!status) body = error ? null : <p className="text-ink-soft">{t("squareChecking")}</p>;
  else if (!status.squareAvailable) body = <p className="text-ink-soft">{t("squareNotAvailable")}</p>;
  else if (status.till !== "square") {
    body = (
      <p className="text-ink-soft" data-testid="square-choose-first">
        {t("squareChooseFirst")}
      </p>
    );
  } else body = <SquarePanel payments={payments} returnTo={SQUARE_RETURN} />;

  return (
    <div className="max-w-read space-y-stack" data-testid="square-integration">
      {body}
      {error ? (
        <p className="notice-bad type-hint" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Connecting the shop's Square account, its location, matching its items, and
 * disconnecting. The page above holds the status, so the guided setup and
 * Settings both see each change at once (DAN-243).
 */
export function SquarePanel({ payments, returnTo }: { payments: ReturnType<typeof usePaymentsStatus>; returnTo: string }) {
  const { t } = useI18n();
  const { status, setStatus, setError, squareReturned, cloudUrl, cloudToken } = payments;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!status || !cloudUrl || !cloudToken) return null;
  const problem = problemWords(status);
  const cardsOff = squareCardsOff(status);

  /** One change to the connection: the answer is how it stands now. */
  async function change(ask: () => Promise<PaymentsStatus>) {
    setBusy(true);
    setError(null);
    try {
      setStatus(await ask());
    } catch (error) {
      setError(cloudMessage(error, t));
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  return (
    <div className="space-y-stack">
      {squareReturned && squareReturned !== "connected" && (!status.squareConnected || problem) ? (
        <p className="notice-strong" role="alert" data-testid="square-returned" data-returned={squareReturned}>
          {t(RETURNED[squareReturned])}
        </p>
      ) : null}
      {problem ? (
        <p className="notice-bad" role="alert" data-testid="square-problem">
          {t(problem)}
        </p>
      ) : null}
      {!status.squareConnected || problem ? <ConnectSquare payments={payments} returnTo={returnTo} again={Boolean(problem)} /> : null}
      {cardsOff ? (
        <p className="notice-bad" role="alert" data-testid="square-cards-off">
          {t("squareCardsOff")}
        </p>
      ) : status.squareReady ? (
        <p className="notice-ok" data-testid="square-on">
          {t("squareOn")}
        </p>
      ) : null}
      {status.squareConnected ? (
        <>
          <SquareLocation status={status} busy={busy} onPick={(id) => void change(() => setSquareLocation(cloudUrl, cloudToken, id))} />
          {status.squareReady ? <SquareMatching status={status} busy={busy} cloudUrl={cloudUrl} cloudToken={cloudToken} onMatch={(item, square) => change(() => mapSquareItem(cloudUrl, cloudToken, item, square))} /> : null}
          <Button variant="neutral" disabled={busy} onClick={() => setAsking(true)} data-testid="square-disconnect">
            {t("squareDisconnect")}
          </Button>
          <Dialog
            open={asking}
            title={t("squareDisconnectTitle")}
            onClose={() => {
              if (!busy) setAsking(false);
            }}
            data-testid="square-disconnect-dialog"
          >
            <p className="text-ink-soft">{t("squareDisconnectBody")}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="accent" busy={busy} onClick={() => void change(() => disconnectSquare(cloudUrl, cloudToken))} data-testid="square-disconnect-confirm">
                {t("squareDisconnect")}
              </Button>
              <Button variant="neutral" disabled={busy} onClick={() => setAsking(false)}>
                {t("cancel")}
              </Button>
            </div>
          </Dialog>
        </>
      ) : null}
    </div>
  );
}

/**
 * Sends the owner to Square. While Dan is on Square's test system (Sandbox),
 * Square's page refuses unless a test account's dashboard is open in the
 * same browser. So the steps come first, and Square opens in a tab of its own:
 * whatever it shows, this page and what to do are still there (DAN-243).
 */
function ConnectSquare({ payments, returnTo, again }: { payments: ReturnType<typeof usePaymentsStatus>; returnTo: string; again: boolean }) {
  const { t } = useI18n();
  const { status, setError, reload, cloudUrl, cloudToken } = payments;
  const [busy, setBusy, sentOn] = useBusyUntilBack();
  const [opened, setOpened] = useState(false);
  const sandbox = status?.squareEnvironment === "sandbox";

  // Finished in the other tab: this page follows as soon as the owner is back on it.
  useEffect(() => {
    if (!opened) return;
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [opened, reload]);

  async function connect() {
    if (!cloudUrl || !cloudToken) return;
    // Opened in the tap itself: a browser blocks a tab that opens later.
    const tab = sandbox ? window.open("", "_blank") : null;
    // Square's page has no way back into this one.
    if (tab) tab.opener = null;
    setBusy(true);
    setError(null);
    try {
      const url = await connectSquare(cloudUrl, cloudToken, `${window.location.origin}${returnTo}`);
      if (!tab) {
        // Still here a few seconds later (the owner stayed at the browser's "Leave site?"): the button works again.
        sentOn();
        window.location.assign(url);
        return;
      }
      tab.location.href = url;
      setOpened(true);
    } catch (error) {
      tab?.close();
      setError(cloudMessage(error, t));
    }
    setBusy(false);
  }

  return (
    <div className="space-y-stack">
      {again ? null : <p>{t("squareIntro")}</p>}
      {sandbox ? (
        <div className="notice-warn space-y-2" data-testid="square-sandbox">
          <p className="type-sub">{t("squareTestTitle")}</p>
          <p>{t("squareTestBody")}</p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <a href={SQUARE_CONSOLE} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
                {t("squareTestConsole")}
                <ArrowUpRight className="ml-0.5 inline size-4" aria-hidden />
              </a>
            </li>
            <li>{t("squareTestAccounts")}</li>
            <li>{t("squareTestThen")}</li>
          </ol>
          <p>{t("squareTestError")}</p>
        </div>
      ) : null}
      <Button variant="accent" busy={busy} onClick={() => void connect()} data-testid="square-connect">
        {t(again ? "squareReconnect" : "squareConnect")}
        {sandbox ? <ArrowUpRight className="size-4" aria-hidden /> : null}
      </Button>
      {opened ? (
        <p className="notice" role="status" data-testid="square-opened">
          {t("squareOpened")}
        </p>
      ) : (
        <p className="type-hint text-ink-soft">{t("squareHow")}</p>
      )}
    </div>
  );
}

/**
 * The Square location that takes the shop's orders. The owner may change it at
 * any time. One Square has not switched on card payments for is shown, so the
 * owner sees what to finish in Square, but cannot be chosen (DAN-254).
 */
function SquareLocation({ status, busy, onPick }: { status: PaymentsStatus; busy: boolean; onPick: (id: string) => void }) {
  const { t } = useI18n();
  const current = status.squareLocationId ?? "";
  const [picked, setPicked] = useState<string | null>(null);
  const value = picked ?? current;
  const locations = status.squareLocations ?? [];
  if (locations.length === 0) {
    // One is picked and Square is slow to answer: nothing to say.
    return current ? null : (
      <p className="notice-warn" data-testid="square-no-locations">
        {t("squareNoLocations")}
      </p>
    );
  }
  return (
    <div className="space-y-2" data-testid="square-locations">
      <label className="block">
        <span className="type-sub">{t("squareLocation")}</span>
        <span className="block type-hint text-ink-soft">{t("squarePickLocation")}</span>
        <select className="mt-1 field" value={value} onChange={(event) => setPicked(event.target.value)} data-testid="square-location">
          {current ? null : <option value="">{t("squareChoose")}</option>}
          {locations.map((row) => (
            <option key={row.id} value={row.id} disabled={row.takesCards === false}>
              {row.takesCards === false ? t("squareLocationNoCards").replace("{name}", row.name) : row.name}
            </option>
          ))}
        </select>
      </label>
      {locations.some((row) => row.takesCards === false && row.id !== current) ? (
        <p className="notice-warn" data-testid="square-location-no-cards">
          {t("squareFinishCards")}
        </p>
      ) : null}
      {value && value !== current ? (
        <Button variant="accent" busy={busy} onClick={() => onPick(value)} data-testid="square-save-location">
          {t("squareSaveLocation")}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Which menu item is which on Square, for Square's own reports. Optional: an
 * item that is not matched is sent by its name. Square's list is asked for
 * once this is opened.
 */
function SquareMatching({
  status,
  busy,
  cloudUrl,
  cloudToken,
  onMatch,
}: {
  status: PaymentsStatus;
  busy: boolean;
  cloudUrl: string;
  cloudToken: string;
  onMatch: (itemId: string, squareId: string | null) => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const items = useShop().snapshot?.items ?? [];
  const [square, setSquare] = useState<SquareItem[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [item, setItem] = useState("");
  const [target, setTarget] = useState("");
  const matches = (status.squareMappings ?? []).filter((row) => row.squareId);
  const matched = new Set(matches.map((row) => row.itemId));
  const nameOf = (id: string) => {
    const found = items.find((entry) => entry.id === id);
    return found ? `${found.number}. ${primaryName(found.nameEn, found.nameZh, locale)}` : null;
  };

  function load() {
    if (square) return;
    setFailed(null);
    getSquareItems(cloudUrl, cloudToken)
      .then(setSquare)
      .catch((error: unknown) => setFailed(cloudMessage(error, t)));
  }

  return (
    <details
      data-testid="square-map"
      onToggle={(event) => {
        if (event.currentTarget.open) load();
      }}
    >
      <summary className="min-h-control cursor-pointer py-2 underline underline-offset-4">{t("squareMapTitle")}</summary>
      <div className="space-y-stack">
        <p className="type-hint text-ink-soft">{t("squareMapLede")}</p>
        {failed ? (
          <p className="notice-bad type-hint" role="alert">
            {failed}
          </p>
        ) : !square ? (
          <p className="text-ink-soft">{t("squareChecking")}</p>
        ) : square.length === 0 ? (
          <p className="text-ink-soft">{t("squareMapNone")}</p>
        ) : (
          <div className="space-y-2">
            <label className="block">
              <span className="type-sub">{t("squareMapItem")}</span>
              <select className="mt-1 field" value={item} onChange={(event) => setItem(event.target.value)} data-testid="square-map-item">
                <option value="">{t("squareChoose")}</option>
                {items
                  .filter((entry) => !matched.has(entry.id))
                  .map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {nameOf(entry.id)}
                    </option>
                  ))}
              </select>
            </label>
            <label className="block">
              <span className="type-sub">{t("squareMapSquare")}</span>
              <select className="mt-1 field" value={target} onChange={(event) => setTarget(event.target.value)} data-testid="square-map-square">
                <option value="">{t("squareChoose")}</option>
                {square.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
            </label>
            <Button
              variant="neutral"
              busy={busy} why={(!item || !target) && t("whyBoth")}
              onClick={() =>
                void onMatch(item, target).then(() => {
                  setItem("");
                  setTarget("");
                })
              }
              data-testid="square-map-add"
            >
              {t("squareMapAdd")}
            </Button>
          </div>
        )}
        {square && matches.length > 0 ? (
          <ul className="list-card" data-testid="square-map-list">
            {matches.map((row) => (
              <li key={row.itemId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                <span className="min-w-0">
                  <span className="block">{nameOf(row.itemId) ?? t("squareMapGone")}</span>
                  <span className="block type-hint text-ink-soft">Square: {square.find((entry) => entry.id === row.squareId)?.name ?? t("squareMapGone")}</span>
                </span>
                <Button variant="neutral" disabled={busy} onClick={() => void onMatch(row.itemId, null)}>
                  {t("squareMapRemove")}
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </details>
  );
}

/** From a Stripe page that is off because the shop is on Square, to Square's own. */
export function SquareLink({ children }: { children: React.ReactNode }) {
  return (
    <Link href={SQUARE_RETURN} className={`${buttonClass("neutral")} self-start`} data-testid="connect-square">
      {children}
    </Link>
  );
}
