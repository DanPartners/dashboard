"use client";

import { useEffect, useRef, useState } from "react";
import { chosenMain, getAddresses, followMainAddress, isValidMain, mainAfterSubdomain, mainChoices, ownAddressUnlocked, saveAddresses, type ShopAddresses } from "@/lib/domain";
import { lostCall } from "@/lib/ask-again";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { FEATURES } from "@/lib/features";
import { useShop } from "@/lib/shop-context";
import { useAskAgain } from "@/lib/use-ask-again";
import { getSnapshot, writePersisted } from "@/lib/storage";
import { CouldNotLoad } from "./could-not-load";
import { MailDan } from "./mail-dan";
import { OwnDomains } from "./own-domains";
import { LockIcon } from "./pro-feature";
import { Button, Switch } from "./ui";

/** Makes the signed-in session follow the cloud's main address: the QR cards and links carry it. */
function adoptMain(addresses: ShopAddresses) {
  const patch = followMainAddress(getSnapshot(), addresses);
  if (patch) writePersisted(patch);
}

/**
 * The choice the page shows: the owner's own, also while that address does
 * not open (DAN-258), so a Save of something else does not lose it.
 */
function shownMain(addresses: ShopAddresses): string {
  const chosen = chosenMain(addresses);
  return isValidMain(chosen, mainChoices(addresses, addresses.subdomain)) ? chosen : "order";
}

/**
 * Settings, Domain (with the Dan cloud): the shop's always-on address, its
 * own <shop>.dan.partners, which address is the main one, and the shop's own
 * domains, which the owner adds and Dan connects (DAN-123). QR codes and links use the main address.
 * Own addresses are part of Dan Pro (RK, 3 Dec 2026, DAN-121): on Basic only
 * the always-on address shows, with the rest locked and nothing to save.
 */
export function DomainSettings() {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const [addresses, setAddresses] = useState<ShopAddresses | null>(null);
  const [subdomain, setSubdomain] = useState(false);
  const [main, setMain] = useState("order");
  const [busy, setBusy] = useState(false);
  // Save would switch off the shop's own dan.partners address: asked first (DAN-258).
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The first call was lost (DAN-211, text 72): asked again by itself, while there is nothing typed to wipe.
  const [lost, setLost] = useState<object | null>(null);
  const again = useAskAgain(lost);
  const [saved, setSaved] = useState<string | null>(null);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The latest wording, for a load that fails. Not a reason to load again:
  // reloading would wipe what the owner has changed but not yet saved.
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  useEffect(() => {
    if (!cloudUrl || !cloudToken) return;
    let cancelled = false;
    getAddresses(cloudUrl, cloudToken)
      .then((next) => {
        if (cancelled) return;
        setAddresses(next);
        setSubdomain(next.subdomain);
        setMain(shownMain(next));
        // The cloud is the truth: the counter's links follow it from here on.
        adoptMain(next);
        setLost(null);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setError(cloudMessage(caught, tRef.current));
        setLost(lostCall(caught) ? {} : null);
      });
    return () => {
      cancelled = true;
    };
  }, [cloudUrl, cloudToken, again.turn]);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  // Only the demo has no cloud.
  const why: CopyKey | null = !cloudUrl || !cloudToken ? "domainNeedCloud" : null;
  if (why) {
    return (
      <div className="max-w-read" data-testid="domain-settings">
        <p className="text-ink-soft">{t(why)}</p>
      </div>
    );
  }
  if (!addresses) {
    return (
      <div className="max-w-read space-y-stack" data-testid="domain-settings">
        {error && lost ? (
          <CouldNotLoad message={error} again={again.again} testId="domain-error" />
        ) : error ? (
          <p className="notice-bad type-hint" role="alert" data-testid="domain-error">
            {error}
          </p>
        ) : (
          <p className="text-ink-soft">{t("domainChecking")}</p>
        )}
      </div>
    );
  }

  const choices = mainChoices(addresses, subdomain);
  const unlocked = ownAddressUnlocked(addresses);

  function toggleSubdomain() {
    if (!addresses) return;
    const next = !subdomain;
    setSubdomain(next);
    // Off while it is the main one: the main goes back to the path address, so the request is valid.
    setMain((current) => mainAfterSubdomain(current, next, mainChoices(addresses, next)));
    setSaved(null);
    setAsking(false);
  }

  async function copyPath() {
    if (!addresses) return;
    try {
      await navigator.clipboard.writeText(addresses.pathAddress);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(null), 3000);
  }

  /**
   * After the owner adds, checks or removes an own domain: the cloud's
   * addresses, keeping what the owner changed but has not saved. A main
   * address that is no longer there (a removed domain) is the cloud's again.
   */
  function ownDomainsChanged(next: ShopAddresses) {
    setAddresses(next);
    setMain((current) => (isValidMain(current, mainChoices(next, subdomain)) ? current : isValidMain(chosenMain(next), mainChoices(next, subdomain)) ? chosenMain(next) : "order"));
    adoptMain(next);
  }

  /** Save. Switching the shop's own address off stops every card printed with it, so that is asked first (DAN-258). */
  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !addresses) return;
    if (addresses.subdomain && !subdomain && !asking) {
      setAsking(true);
      setSaved(null);
      return;
    }
    void save();
  }

  /** Cancel leaves the address on, with the main address the shop has. */
  function keepSubdomain() {
    if (!addresses) return;
    setAsking(false);
    setSubdomain(true);
    setMain(shownMain(addresses));
  }

  // The cloud looks an own address up before it becomes the main one: this can take 8 seconds, and the button waits (DAN-258).
  async function save() {
    if (!cloudUrl || !cloudToken || !addresses || busy) return;
    setAsking(false);
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const next = await saveAddresses(cloudUrl, cloudToken, subdomain, mainAfterSubdomain(main, subdomain, choices));
      setAddresses(next);
      setSubdomain(next.subdomain);
      setMain(shownMain(next));
      adoptMain(next);
      setSaved(t("domainSaved").replace("{address}", next.mainAddress));
    } catch (caught) {
      setError(cloudMessage(caught, t));
    } finally {
      setBusy(false);
    }
  }

  const always = (
    <section aria-labelledby="domain-always" className="space-y-2 section-card">
      <h2 id="domain-always" className="type-section">
        {t("domainAlwaysTitle")}
      </h2>
      <div className="flex flex-wrap items-center gap-3">
        <code className="min-w-0 break-all text-lg" data-testid="domain-path">
          {addresses.pathAddress}
        </code>
        <Button type="button" variant="neutral" onClick={() => void copyPath()} disabled={busy} data-testid="domain-copy">
          {t("domainCopy")}
        </Button>
        {copied ? (
          <span className="type-hint text-ink-soft" role="status" data-testid="domain-copied">
            {copied === "yes" ? t("domainCopied") : t("domainCopyFailed")}
          </span>
        ) : null}
      </div>
    </section>
  );

  if (!unlocked) {
    // Dan Basic: the always-on address, and the shop's own address locked. QR codes and links use the always-on one.
    const kept = addresses.subdomain || addresses.domains.length > 0;
    return (
      <div className="max-w-read space-y-4" data-testid="domain-settings" data-unlocked="false">
        <p className="max-w-form text-ink-soft">{t("domainLede")}</p>
        {always}
        <section aria-labelledby="domain-pro-title" className="space-y-2 tile p-5" data-testid="domain-pro" data-state="locked">
          <h2 id="domain-pro-title" className="flex items-center gap-2 type-sub">
            <LockIcon className="text-ink-soft" />
            {t("proOwnAddress")}
            <span className="sr-only">{t("proLocked")}</span>
          </h2>
          {/* A shop's long address may break to stay inside the tile on a narrow phone. */}
          <p className="type-hint break-words text-ink-soft">{t("proOwnAddressBody").replace("{address}", addresses.subdomainAddress)}</p>
          <p className="type-hint" data-testid="domain-pro-note">
            <MailDan words={t("domainProNote")} subject="Dan Pro" />
          </p>
          {kept ? (
            <p className="type-hint text-ink-soft" data-testid="domain-pro-kept">
              {t("domainProKept")}
            </p>
          ) : null}
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-read space-y-4" data-testid="domain-settings" data-unlocked="true">
    <form onSubmit={submit} className="space-y-4" aria-busy={busy}>
      <p className="max-w-form text-ink-soft">{t("domainLede")}</p>

      {always}

      {addresses.mainStopped ? (
        <p className="notice-bad type-hint break-words" role="status" data-testid="domain-stopped">
          {t("domainStopped").replace("{address}", addresses.mainStopped)}
        </p>
      ) : null}

      {/* Hidden until such an address opens (DAN-258). A shop that has it on sees the switch, to switch it off. */}
      {FEATURES.ownDanAddress || addresses.subdomain ? (
      <section className="flex items-center gap-4 section-card">
        <div className="min-w-0 flex-1">
          <p id="domain-subdomain-label" className="type-sub leading-tight break-words">
            {t("domainSubdomainSwitch").replace("{address}", addresses.subdomainAddress)}
          </p>
          <p className="type-hint text-ink-soft">{t("domainSubdomainHint")}</p>
        </div>
        <Switch
          on={subdomain}
          aria-labelledby="domain-subdomain-label"
          busy={busy}
          data-testid="domain-subdomain"
          onClick={toggleSubdomain}
        />
      </section>
      ) : null}

      <div className="space-y-4 section-card">
      <fieldset disabled={busy} className="m-0 min-w-0 space-y-2 border-0 p-0" data-testid="domain-main">
        <legend className="type-section">{t("domainMainTitle")}</legend>
        <p className="text-ink-soft">{t("domainMainLede")}</p>
        <ul className="divide-y divide-rule-faint">
          {choices.map((choice) => (
            <li key={choice.value}>
              <label className="flex min-h-control cursor-pointer items-center gap-3 py-2">
                <input
                  type="radio"
                  name="domain-main"
                  className="size-5 shrink-0"
                  value={choice.value}
                  checked={choice.value.toLowerCase() === main.toLowerCase()}
                  onChange={() => {
                    setMain(choice.value);
                    setSaved(null);
                  }}
                  data-testid={`domain-main-${choice.kind}`}
                />
                <span className="break-all">{choice.address}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>

      {asking ? (
        <div className="space-y-2" role="alertdialog" aria-labelledby="domain-off-ask" aria-describedby="domain-off-words" data-testid="domain-off-ask">
          <p id="domain-off-ask" className="type-sub break-words">
            {t("domainOffAsk").replace("{address}", addresses.subdomainAddress)}
          </p>
          <p id="domain-off-words" className="type-hint">
            {t("domainRemoveLive")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="neutral" onClick={keepSubdomain} data-testid="domain-off-cancel">
              {t("cancel")}
            </Button>
            <Button type="submit" variant="danger" data-testid="domain-off-confirm">
              {t("domainOffConfirm")}
            </Button>
          </div>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        {asking ? null : (
        <Button type="submit" variant="accent" busy={busy} busyWords={t("domainSaving")} data-testid="domain-save">
          {t("domainSave")}
        </Button>
        )}
        {saved ? (
          <p className="type-hint text-ink-soft" role="status" data-testid="domain-saved">
            {saved}
          </p>
        ) : null}
      </div>
      {error ? (
        <p className="notice-bad type-hint" role="alert" data-testid="domain-error">
          {error}
        </p>
      ) : null}
      </div>
    </form>
    <OwnDomains addresses={addresses} cloudUrl={cloudUrl!} cloudToken={cloudToken!} onChange={ownDomainsChanged} />
    </div>
  );
}
