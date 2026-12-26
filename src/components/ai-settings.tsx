"use client";

import { useEffect, useState } from "react";
import {
  clearAiKey,
  isAiProvider,
  loadMcpConnections,
  mcpShopUrl,
  probeAi,
  readAiSettings,
  revokeMcpConnection,
  saveAiKey,
  testAiKey,
  AI_PROVIDERS,
  type AiProviderId,
  type AiSettings,
  type McpConnection,
} from "@/lib/ai";
import { lostCall } from "@/lib/ask-again";
import { formatStamp } from "@/lib/format";
import { cloudMessage, messageForError, useI18n, type CopyKey } from "@/lib/i18n";
import { featureState } from "@/lib/plans";
import { settingsRoute } from "@/lib/settings";
import { useShop } from "@/lib/shop-context";
import { useAskAgain } from "@/lib/use-ask-again";
import { Roll } from "@/stageshow/kit/motion/Roll";
import { announce } from "@/lib/announce";
import Link from "next/link";
import { CouldNotLoad } from "./could-not-load";
import { MailDan } from "./mail-dan";
import { usePlan } from "./pro-feature";
import { Button, buttonClass, Hint, Notice, SelectField, TextField } from "./ui";

const PROVIDER_LABEL: Record<AiProviderId, CopyKey> = {
  openai: "aiProviderOpenAI",
  anthropic: "aiProviderAnthropic",
  google: "aiProviderGoogle",
};

/**
 * Settings, AI assistant (Dan Pro). Two ways: the owner's own key and model,
 * or Dan's MCP address for Claude and ChatGPT. The model is required: Dan has
 * no default model. Choosing Google warns about its free tier (RK, 7 Dec
 * 2026). On Dan Basic, the same upsell as the chat, with no price. A cloud
 * without the field says so, and does not error.
 */
export function AiSettings() {
  const { t } = useI18n();
  const shop = useShop();
  const plan = usePlan();
  const session = shop.persisted.session;
  const cloudUrl = session?.serverUrl ?? "";
  const token = session?.token ?? "";
  const [mode, setMode] = useState<"pending" | "off" | "live" | "mock">("pending");
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [connections, setConnections] = useState<McpConnection[] | "unsupported" | null>(null);
  const [provider, setProvider] = useState<AiProviderId | "">("");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState<"" | "test" | "save" | "remove" | "revoke">("");
  const [note, setNote] = useState<{ tone: "ok" | "problem"; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  // A refusal, in the cloud's own words; a call that was lost is asked again (DAN-211, text 72). Never a bare code.
  const [loadError, setLoadError] = useState<{ error: unknown; lost: object | null } | null>(null);
  const asking = useAskAgain(loadError?.lost ?? null);
  const pro = featureState(plan, "SHOP_ASSISTANT") === "open";

  useEffect(() => {
    if (!cloudUrl || !token) return;
    let current = true;
    probeAi(cloudUrl, token)
      .then((next) => {
        if (!current) return;
        if (next === "unknown") return setLoadError({ error: null, lost: {} });
        setMode(next);
        if (next === "off") return setLoadError(null);
        return Promise.all([readAiSettings(cloudUrl, token), loadMcpConnections(cloudUrl, token)]).then(([found, apps]) => {
          if (!current) return;
          setSettings(found);
          setProvider(found.provider ?? "");
          setModel(found.model);
          setConnections(apps);
          setLoadError(null);
        });
      })
      .catch((error: unknown) => {
        if (current) setLoadError({ error, lost: lostCall(error) ? {} : null });
      });
    return () => {
      current = false;
    };
  }, [cloudUrl, token, asking.turn]);

  const url = cloudUrl ? mcpShopUrl(cloudUrl) : "";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      announce(t("domainCopied"));
    } catch {
      setCopied(false);
      setNote({ tone: "problem", text: t("domainCopyFailed") });
    }
  };

  const run = async (kind: "test" | "save" | "remove") => {
    setNote(null);
    if (kind !== "remove" && !isAiProvider(provider)) {
      setNote({ tone: "problem", text: t("aiNeedProvider") });
      return;
    }
    if (kind === "save" && !apiKey.trim()) {
      setNote({ tone: "problem", text: t("aiNeedKey") });
      return;
    }
    if (kind === "save" && !model.trim()) {
      setNote({ tone: "problem", text: t("aiNeedModel") });
      return;
    }
    // A typed key is tried as typed, with its model. With none typed, the saved one is tried.
    const typed = apiKey.trim().length > 0;
    if (kind === "test" && !typed && !settings?.configured) {
      setNote({ tone: "problem", text: t("aiNeedKey") });
      return;
    }
    if (kind === "test" && typed && !model.trim()) {
      setNote({ tone: "problem", text: t("aiNeedModel") });
      return;
    }
    setBusy(kind);
    try {
      if (kind === "remove") {
        const next = await clearAiKey(cloudUrl, token);
        setSettings(next);
        setApiKey("");
        setModel("");
        setProvider("");
        setNote({ tone: "ok", text: t("aiRemoved") });
        return;
      }
      const input = { provider: provider as AiProviderId, apiKey, model };
      if (kind === "test") {
        const result = await testAiKey(cloudUrl, token, typed ? input : null);
        // Why, by the refusal's code, in the language on the screen (DAN-211, text 56).
        const why = result.code || result.message ? messageForError(result.code ?? undefined, t, result.message || undefined) : "";
        const text = result.ok ? t("aiTestOk") : [t("aiTestFail"), why].filter(Boolean).join(" ");
        setNote({ tone: result.ok ? "ok" : "problem", text });
        return;
      }
      const next = await saveAiKey(cloudUrl, token, input);
      setSettings(next);
      setApiKey("");
      setModel(next.model);
      setNote({ tone: "ok", text: t("aiSaved") });
    } catch (error) {
      setNote({ tone: "problem", text: cloudMessage(error, t) });
    } finally {
      setBusy("");
    }
  };

  const revoke = async (id: string) => {
    setNote(null);
    setBusy("revoke");
    try {
      await revokeMcpConnection(cloudUrl, token, id);
      setConnections((current) => (Array.isArray(current) ? current.filter((row) => row.id !== id) : current));
      setNote({ tone: "ok", text: t("aiMcpRevoked") });
    } catch (error) {
      setNote({ tone: "problem", text: cloudMessage(error, t) });
    } finally {
      setBusy("");
    }
  };

  if (loadError?.lost) return <CouldNotLoad className="max-w-form" again={asking.again} testId="ai-load-failed" />;
  if (loadError) {
    return (
      <p className="max-w-form notice-bad" role="alert">
        {cloudMessage(loadError.error, t)}
      </p>
    );
  }
  if (mode === "pending") {
    return <p className="text-ink-soft">{t("aiChecking")}</p>;
  }
  if (mode === "off") {
    return (
      <p className="max-w-form notice" data-testid="ai-not-ready">
        {t("aiNotReady")}
      </p>
    );
  }
  if (!pro) {
    return (
      <div className="max-w-form space-y-4 section-card" data-testid="ai-pro">
        <p className="type-section">{t("aiProTitle")}</p>
        <p className="text-ink-soft">
          <MailDan words={t("aiProBody")} subject="Dan Pro" />
        </p>
        <Link
          href={settingsRoute("account")}
          className={buttonClass("accent")}
          data-testid="ai-pro-link"
        >
          {t("aiProAction")}
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-read space-y-4" data-testid="ai-settings">
      <p className="text-ink-soft">{t("aiSettingsLede")}</p>
      {note ? (
        <Notice tone={note.tone === "ok" ? "ok" : "problem"} data-testid="ai-note">
          {note.text}
        </Notice>
      ) : null}

      <section className="space-y-4 section-card" data-testid="ai-key-form">
        <h2 className="type-section">{t("aiKeyTitle")}</h2>
        <p className="type-hint text-ink-soft">{t("aiKeyBilling")}</p>
        {settings?.last4 ? (
          <p data-testid="ai-key-last4">{t("aiKeySaved").replace("{last4}", settings.last4)}</p>
        ) : null}
        <SelectField
          id="ai-provider"
          label={t("aiProvider")}
          value={provider}
          onChange={(event) => setProvider(isAiProvider(event.target.value) ? event.target.value : "")}
          data-testid="ai-provider"
        >
          <option value="">{t("aiNeedProvider")}</option>
          {AI_PROVIDERS.map((id) => (
            <option key={id} value={id}>
              {t(PROVIDER_LABEL[id])}
            </option>
          ))}
        </SelectField>
        {provider === "google" ? (
          <Notice tone="strong" data-testid="ai-google-warning">
            {t("aiGoogleWarning")}
          </Notice>
        ) : null}
        <TextField
          id="ai-key"
          name="ai-key"
          type="password"
          autoComplete="off"
          spellCheck={false}
          label={t("aiKeyLabel")}
          hint={t("aiKeyHint")}
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
          data-testid="ai-key"
        />
        <TextField
          id="ai-model"
          name="ai-model"
          label={t("aiModel")}
          hint={t("aiModelHint")}
          required
          autoComplete="off"
          spellCheck={false}
          value={model}
          onChange={(event) => setModel(event.target.value)}
          data-testid="ai-model"
        />
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="neutral" busy={busy === "test"} busyWords={t("aiTesting")} disabled={busy !== "" && busy !== "test"} onClick={() => void run("test")} data-testid="ai-test">
            {t("aiTest")}
          </Button>
          <Button type="button" busy={busy === "save"} busyWords={t("aiSaving")} disabled={busy !== "" && busy !== "save"} onClick={() => void run("save")} data-testid="ai-save">
            {t("aiSave")}
          </Button>
          {settings?.last4 ? (
            <Button type="button" variant="danger" busy={busy === "remove"} busyWords={t("aiRemoving")} disabled={busy !== "" && busy !== "remove"} onClick={() => void run("remove")} data-testid="ai-remove">
              {t("aiRemove")}
            </Button>
          ) : null}
        </div>
      </section>

      <section className="space-y-4 section-card" data-testid="ai-mcp">
        <h2 className="type-section">{t("aiMcpTitle")}</h2>
        <p className="text-ink-soft">{t("aiMcpLede")}</p>
        <div>
          <p className="type-label text-ink-soft">{t("aiMcpUrl")}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-field bg-tint-1 px-3.5 py-2.5" data-testid="ai-mcp-url">
              {url}
            </code>
            <Button type="button" variant="neutral" onClick={() => void copy()} data-testid="ai-mcp-copy">
              <Roll variant="fade">{copied ? t("domainCopied") : t("domainCopy")}</Roll>
            </Button>
          </div>
        </div>
        <div>
          <h3 className="type-sub">{t("aiMcpClaude")}</h3>
          <Hint className="mt-1">{t("aiMcpClaudeSteps")}</Hint>
        </div>
        <div>
          <h3 className="type-sub">{t("aiMcpChatGpt")}</h3>
          <Hint className="mt-1">{t("aiMcpChatGptSteps")}</Hint>
        </div>
        <div>
          <h3 className="type-sub">{t("aiMcpApps")}</h3>
          {connections == null ? (
            <p className="mt-2 text-ink-soft">{t("aiChecking")}</p>
          ) : connections === "unsupported" ? (
            <p className="mt-2 type-hint text-ink-soft" data-testid="ai-mcp-unsupported">
              {t("aiMcpUnsupported")}
            </p>
          ) : connections.length === 0 ? (
            <p className="mt-2 text-ink-soft" data-testid="ai-mcp-none">
              {t("aiMcpNone")}
            </p>
          ) : (
            <ul className="mt-1 divide-y divide-rule-faint *:last:pb-0">
              {connections.map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-3 py-3" data-testid="ai-mcp-connection">
                  <span className="min-w-0">
                    <span className="block type-sub">{row.clientName}</span>
                    <span className="block type-hint text-ink-soft">
                      {row.lastUsedAt ? t("aiMcpLastUsed").replace("{when}", formatStamp(new Date(row.lastUsedAt))) : t("aiMcpNever")}
                    </span>
                  </span>
                  <Button type="button" variant="danger" disabled={busy !== ""} onClick={() => void revoke(row.id)} data-testid="ai-mcp-revoke">
                    {t("aiMcpRevoke")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
