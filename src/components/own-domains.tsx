"use client";

import { useState } from "react";
import { addOwnDomain, canAddDomain, checkOwnDomain, domainInput, foundWords, removeOwnDomain, type DomainRequest, type ShopAddresses } from "@/lib/domain";
import { formatClock } from "@/lib/format";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { Roll } from "@/stageshow/kit/motion/Roll";
import { announce } from "@/lib/announce";
import { Button, Pill, TextField } from "./ui";

const STATUS: Record<string, CopyKey> = {
  waiting: "domainStatusWaiting",
  ready: "domainStatusReady",
  refused: "domainStatusRefused",
};

/**
 * Settings, Domain: the shop's own domains (DAN-52 part B, DAN-123). The
 * owner adds one, adds the record shown at their DNS company, and Dan
 * connects it once the cloud sees the record. At most `maxDomains`, waiting
 * ones included. Dan Pro only: the caller shows it only while unlocked.
 */
export function OwnDomains({ addresses, cloudUrl, cloudToken, onChange }: { addresses: ShopAddresses; cloudUrl: string; cloudToken: string; onChange: (next: ShopAddresses) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  // What is being done: "add", or "check:<domain>", "remove:<domain>", "again:<domain>".
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const requests = addresses.requests ?? [];
  const max = addresses.maxDomains ?? 3;
  const room = canAddDomain(addresses);

  async function run(what: string, act: () => Promise<ShopAddresses>, done?: string) {
    setBusy(what);
    setError(null);
    setNotice(null);
    try {
      onChange(await act());
      setNotice(done ?? null);
      return true;
    } catch (caught) {
      setError(cloudMessage(caught, t));
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    const domain = domainInput(text);
    if (!domain) return;
    if (await run("add", () => addOwnDomain(cloudUrl, cloudToken, domain), t("domainAdded").replace("{domain}", domain))) setText("");
  }

  async function remove(domain: string) {
    setRemoving(null);
    await run(`remove:${domain}`, () => removeOwnDomain(cloudUrl, cloudToken, domain), t("domainRemoved").replace("{domain}", domain));
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      announce(t("domainCopied"));
      setTimeout(() => setCopied((current) => (current === value ? null : current)), 3000);
    } catch {
      setCopied(null);
      // The browser refused, or has no clipboard: said, with what to do (DAN-211, text 36).
      setNotice(null);
      setError(t("domainCopyFailed"));
    }
  }

  /** Remove, in two taps: a live domain stops working at once. */
  const removeControl = (domain: string, live: boolean) =>
    removing === domain ? (
      <div className="w-full space-y-2" data-testid="own-domain-remove-ask">
        <p className="type-hint">{t(live ? "domainRemoveLive" : "domainRemoveWaiting")}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="neutral" onClick={() => setRemoving(null)}>
            {t("cancel")}
          </Button>
          <Button type="button" variant="danger" busy={busy === `remove:${domain}`} disabled={busy !== null && busy !== `remove:${domain}`} onClick={() => void remove(domain)} data-testid="own-domain-remove-confirm">
            {t("domainRemoveConfirm")}
          </Button>
        </div>
      </div>
    ) : (
      <Button type="button" variant="neutral" disabled={busy !== null} onClick={() => setRemoving(domain)} data-testid="own-domain-remove">
        {t("domainRemove")}
      </Button>
    );

  return (
    <section aria-labelledby="domain-own" className="space-y-4 section-card" data-testid="own-domains">
      <h2 id="domain-own" className="type-section">
        {t("domainOwnTitle")}
      </h2>

      {addresses.domains.length > 0 ? (
        <div className="space-y-2">
          <p className="text-ink-soft">{t("domainOwnLede")}</p>
          <ul className="divide-y divide-rule-faint" data-testid="domain-own-list">
            {addresses.domains.map((address) => {
              const domain = domainInput(address);
              return (
                <li key={address} className="flex flex-wrap items-center gap-3 py-3" data-testid="own-domain-live" data-domain={domain}>
                  <span className="min-w-0 flex-1 break-all">{address}</span>
                  <Pill tone="ok">{t("domainLive")}</Pill>
                  {removeControl(domain, true)}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {requests.length > 0 ? (
        <ul className="space-y-3" data-testid="own-domain-requests">
          {requests.map((request) => (
            <li key={request.domain} className="space-y-3 tile p-4 sm:p-5" data-testid="own-domain-request" data-domain={request.domain} data-status={request.status}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="min-w-0 type-sub break-all">{request.domain}</span>
                <Pill tone={request.status === "refused" ? "accent" : "quiet"} data-testid="own-domain-status">
                  {STATUS[request.status] ? t(STATUS[request.status]) : request.status}
                </Pill>
              </div>

              {request.status === "refused" ? (
                <>
                  {request.reason ? (
                    <p data-testid="own-domain-reason">{t("domainRefusedReason").replace("{reason}", request.reason)}</p>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="accent"
                      busy={busy === `again:${request.domain}`}
                      disabled={busy !== null && busy !== `again:${request.domain}`}
                      onClick={() => void run(`again:${request.domain}`, () => addOwnDomain(cloudUrl, cloudToken, request.domain))}
                      data-testid="own-domain-again"
                    >
                      {t("domainAskAgain")}
                    </Button>
                    {removeControl(request.domain, false)}
                  </div>
                </>
              ) : (
                <>
                  <RecordTable request={request} copied={copied} onCopy={(value) => void copy(value)} />
                  {request.status === "ready" ? (
                    <p className="type-hint" data-testid="own-domain-ready">
                      {t("domainReadyNote")}
                    </p>
                  ) : (
                    <p className="type-hint" role="status" data-testid="own-domain-found">
                      {foundWords(request, t)}{" "}
                      {request.checkedAt ? <span className="text-ink-soft">{t("domainCheckedAt").replace("{time}", formatClock(new Date(request.checkedAt)))}</span> : null}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {request.status === "waiting" ? (
                      <Button
                        type="button"
                        variant="accent"
                        busy={busy === `check:${request.domain}`}
                        busyWords={t("domainCheckingNow")}
                        disabled={busy !== null && busy !== `check:${request.domain}`}
                        onClick={() => void run(`check:${request.domain}`, () => checkOwnDomain(cloudUrl, cloudToken, request.domain))}
                        data-testid="own-domain-check"
                      >
                        {t("domainCheckNow")}
                      </Button>
                    ) : null}
                    {removeControl(request.domain, false)}
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      <form onSubmit={add} className="space-y-3 tile p-4 sm:p-5" data-testid="own-domain-add">
        <h3 className="type-sub">{t("domainAddTitle")}</h3>
        <p className="type-hint text-ink-soft">{t("domainAddLede").replace("{max}", String(max))}</p>
        {room ? (
          <>
            <TextField
              label={t("domainAddLabel")}
              hint={t("domainAddHint")}
              name="own-domain"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={t("domainAddPlaceholder")}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              inputMode="url"
              disabled={busy !== null}
              data-testid="own-domain-input"
            />
            <Button type="submit" variant="accent" busy={busy === "add"} busyWords={t("domainAdding")} disabled={busy !== null && busy !== "add"} why={!domainInput(text) && t("whyDomain")} data-testid="own-domain-add-button">
              {t("domainAdd")}
            </Button>
          </>
        ) : (
          <p className="type-hint" data-testid="own-domain-full">
            {t("domainAddFull").replace("{max}", String(max))}
          </p>
        )}
      </form>

      {notice ? (
        <p className="type-hint text-ink-soft" role="status" data-testid="own-domain-notice">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="notice-bad type-hint" role="alert" data-testid="own-domain-error">
          {error}
        </p>
      ) : null}
    </section>
  );
}

/** The one record to add at the DNS company, with each value to copy, and what trips owners up. */
function RecordTable({ request, copied, onCopy }: { request: DomainRequest; copied: string | null; onCopy: (value: string) => void }) {
  const { t } = useI18n();
  const company = request.provider ?? request.nameserver;
  const root = request.recordName === "@";
  const rows: { label: CopyKey; value: string; testId: string }[] = [
    { label: "domainRecordType", value: request.recordType, testId: "own-domain-record-type" },
    { label: "domainRecordName", value: request.recordName, testId: "own-domain-record-name" },
    { label: "domainRecordValue", value: request.recordValue, testId: "own-domain-record-value" },
  ];
  return (
    <div className="space-y-2">
      <p>{company ? t("domainRecordAt").replace("{company}", company) : t("domainRecordAtUnknown")}</p>
      <dl className="rounded-row bg-paper-raised px-4 py-1 *:not-first:border-t *:not-first:border-rule-faint" data-testid="own-domain-record">
        {rows.map((row) => (
          <div key={row.label} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <dt className="w-16 shrink-0 type-hint text-ink-soft">{t(row.label)}</dt>
            <dd className="min-w-0 flex-1 font-mono break-all" data-testid={row.testId}>
              {row.value}
            </dd>
            {row.label === "domainRecordType" ? null : (
              <Button type="button" variant="neutral" className="shrink-0" onClick={() => onCopy(row.value)} aria-label={`${t("domainCopy")} ${row.value}`}>
                <Roll variant="fade">{copied === row.value ? t("domainCopied") : t("domainCopy")}</Roll>
              </Button>
            )}
          </div>
        ))}
      </dl>
      <ul className="list-disc space-y-1 pl-5 type-hint text-ink-soft">
        <li>{root ? t("domainRecordRoot") : t("domainRecordFull").replace("{domain}", request.domain)}</li>
        <li>{t("domainRecordOld")}</li>
        {request.provider === "Cloudflare" ? <li data-testid="own-domain-cloudflare">{t("domainRecordCloudflare")}</li> : null}
      </ul>
    </div>
  );
}
