import { describe, expect, it } from "vitest";
import {
  afterSignInRoute,
  applyTemplate,
  cardChosen,
  cardStepReady,
  cleanSkipped,
  getSetup,
  leaveStep,
  nextView,
  normalizeProgress,
  previousStep,
  resumeStep,
  saveSetup,
  savedStep,
  SETUP_ROUTE,
  SETUP_STEPS,
  visibleSteps,
} from "./setup";

describe("the setup's steps", () => {
  it("are the cloud's five, in order", () => {
    expect(SETUP_STEPS).toEqual(["type", "details", "ordering", "payments", "items"]);
  });

  it("walks every step in order when card is chosen, ending on done", () => {
    expect(nextView("type", true)).toBe("details");
    expect(nextView("details", true)).toBe("ordering");
    expect(nextView("ordering", true)).toBe("payments");
    expect(nextView("payments", true)).toBe("items");
    expect(nextView("items", true)).toBe("done");
  });

  it("passes over card payments when card is not chosen", () => {
    expect(visibleSteps(false)).toEqual(["type", "details", "ordering", "items"]);
    expect(nextView("ordering", false)).toBe("items");
    expect(nextView("items", false)).toBe("done");
    // Going back from the items does not land on a step that was passed over.
    expect(previousStep("items", false)).toBe("ordering");
    expect(previousStep("items", true)).toBe("payments");
  });

  it("goes back one step, from the closing screen too, and not before the first", () => {
    expect(previousStep("type", true)).toBeNull();
    expect(previousStep("details", true)).toBe("type");
    expect(previousStep("done", true)).toBe("items");
    expect(previousStep("done", false)).toBe("items");
  });

  it("saves the last step for the closing screen, which is not a step the cloud knows", () => {
    expect(savedStep("done")).toBe("items");
    expect(savedStep("ordering")).toBe("ordering");
  });
});

describe("resuming", () => {
  it("opens at the saved step", () => {
    for (const step of SETUP_STEPS) expect(resumeStep(step, true)).toBe(step);
    expect(resumeStep("details", false)).toBe("details");
  });

  it("opens at the first step for a step the dashboard does not know", () => {
    expect(resumeStep("", true)).toBe("type");
    expect(resumeStep("welcome", true)).toBe("type");
  });

  it("passes over a saved card step when card is not chosen", () => {
    expect(resumeStep("payments", false)).toBe("items");
    expect(resumeStep("payments", true)).toBe("payments");
  });
});

describe("whether card was chosen", () => {
  it("is card ticked, unless the ordering step was skipped", () => {
    expect(cardChosen(true, [])).toBe(true);
    expect(cardChosen(false, [])).toBe(false);
    expect(cardChosen(true, ["ordering"])).toBe(false);
    expect(cardChosen(true, ["details"])).toBe(true);
  });
});

describe("leaving a step", () => {
  it("Skip marks the step skipped and moves on", () => {
    expect(leaveStep("details", "skip", [], true)).toEqual({ next: "ordering", skipped: ["details"] });
    expect(leaveStep("items", "skip", ["details"], true)).toEqual({ next: "done", skipped: ["details", "items"] });
  });

  it("Continue takes the step off the skipped list, since it is done now", () => {
    expect(leaveStep("details", "continue", ["details", "items"], true)).toEqual({ next: "ordering", skipped: ["items"] });
  });

  it("skips card payments by itself, unmarked, when card is not ticked", () => {
    expect(leaveStep("ordering", "continue", [], false)).toEqual({ next: "items", skipped: [] });
  });

  it("goes to card payments when card is ticked", () => {
    expect(leaveStep("ordering", "continue", [], true)).toEqual({ next: "payments", skipped: [] });
  });

  it("skipping the ordering step chooses nothing, so card payments are passed over unmarked", () => {
    expect(leaveStep("ordering", "skip", [], true)).toEqual({ next: "items", skipped: ["ordering"] });
  });

  it("Skip on card payments marks them skipped by the owner", () => {
    expect(leaveStep("payments", "skip", [], true)).toEqual({ next: "items", skipped: ["payments"] });
  });

  it("drops an earlier skip of card payments once card is no longer chosen", () => {
    expect(leaveStep("ordering", "continue", ["payments"], false)).toEqual({ next: "items", skipped: [] });
  });

  it("keeps the skipped list in the step order, each once", () => {
    expect(leaveStep("details", "skip", ["items", "type", "details"], true).skipped).toEqual(["type", "details", "items"]);
    expect(cleanSkipped(["items", "bogus", "items", "type"], true)).toEqual(["type", "items"]);
  });
});

describe("what the cloud sent", () => {
  it("is read leniently", () => {
    expect(normalizeProgress({ done: false, step: "ordering", skipped: ["details", "nope"] })).toEqual({ done: false, step: "ordering", skipped: ["details"] });
    expect(normalizeProgress({ done: true, step: "nope", skipped: [] })).toEqual({ done: true, step: "type", skipped: [] });
    expect(normalizeProgress(null)).toEqual({ done: false, step: "type", skipped: [] });
  });
});

describe("the card step is complete", () => {
  const status = (extra: object) => ({ connected: true, cardPayments: false, accountReady: true, needsAcceptance: false, ...extra });
  it("when the terms are accepted and Stripe is ready", () => {
    expect(cardStepReady(status({}))).toBe(true);
    expect(cardStepReady(status({ needsAcceptance: true }))).toBe(false);
    expect(cardStepReady(status({ connected: false, accountReady: false }))).toBe(false);
    expect(cardStepReady(status({ accountReady: false }))).toBe(false);
    expect(cardStepReady(status({ accountReady: false, cardPayments: true }))).toBe(true);
  });
  it("reads an older cloud, which does not say whether the account is ready, by whether it is connected", () => {
    expect(cardStepReady(status({ accountReady: undefined }))).toBe(true);
    expect(cardStepReady(status({ accountReady: undefined, connected: false }))).toBe(false);
  });
});

type Call = { url: string; query: string; variables: Record<string, unknown>; auth: string | null };

/** A stand-in cloud: answers each request with the next reply, and records what was asked. */
function cloud(...replies: { data?: unknown; errors?: { message: string; extensions?: { code: string } }[] }[]) {
  const calls: Call[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push({ url, query: body.query, variables: body.variables, auth: new Headers(init.headers).get("authorization") });
    const reply = replies[Math.min(calls.length - 1, replies.length - 1)];
    return new Response(JSON.stringify(reply), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = original) };
}

describe("asking the cloud", () => {
  it("reads the setup with the owner's cloud sign-in", async () => {
    const stand = cloud({ data: { setup: { done: false, step: "details", skipped: ["type"] } } });
    try {
      expect(await getSetup("https://cloud.test", "tok")).toEqual({ done: false, step: "details", skipped: ["type"] });
      expect(stand.calls[0].url).toBe("https://cloud.test/graphql");
      expect(stand.calls[0].auth).toBe("Bearer tok");
      expect(stand.calls[0].query).toContain("setup { done step skipped }");
    } finally {
      stand.restore();
    }
  });

  it("saves the step to open next, whether it is finished, and what was skipped", async () => {
    const stand = cloud({ data: { saveSetup: { done: false, step: "ordering", skipped: ["details"] } } });
    try {
      const saved = await saveSetup("https://cloud.test", "tok", { done: false, step: "ordering", skipped: ["details"] });
      expect(saved.step).toBe("ordering");
      expect(stand.calls[0].variables).toEqual({ s: "ordering", d: false, k: ["details"] });
      expect(stand.calls[0].query).toContain("saveSetup(step: $s, done: $d, skipped: $k)");
    } finally {
      stand.restore();
    }
  });

  it("applies a template with the cloud's own names", async () => {
    const stand = cloud({ data: { applyTemplate: "online_shop" } });
    try {
      await applyTemplate("https://cloud.test", "tok", "online_shop");
      expect(stand.calls[0].variables).toEqual({ t: "online_shop" });
    } finally {
      stand.restore();
    }
  });

  it("says template_locked with the cloud's code and message", async () => {
    const stand = cloud({ errors: [{ message: "The shop has an order.", extensions: { code: "template_locked" } }] });
    try {
      await expect(applyTemplate("https://cloud.test", "tok", "restaurant")).rejects.toMatchObject({ code: "template_locked", message: "The shop has an order." });
    } finally {
      stand.restore();
    }
  });
});

describe("where a sign-in goes", () => {
  const owner = { cloudUrl: "https://cloud.test", token: "tok", staff: { role: "owner" } };

  it("goes to the setup while the owner's is not finished", async () => {
    const stand = cloud({ data: { setup: { done: false, step: "type", skipped: [] } } });
    try {
      expect(await afterSignInRoute(owner, "/shop/orders")).toBe(SETUP_ROUTE);
    } finally {
      stand.restore();
    }
  });

  it("goes on to the orders when it is finished, and for a shop from before the setup", async () => {
    const stand = cloud({ data: { setup: { done: true, step: "type", skipped: [] } } });
    try {
      expect(await afterSignInRoute(owner, "/shop/orders")).toBe("/shop/orders");
    } finally {
      stand.restore();
    }
  });

  it("never asks for staff, who have no setup", async () => {
    const stand = cloud({ data: { setup: { done: false, step: "type", skipped: [] } } });
    try {
      expect(await afterSignInRoute({ ...owner, staff: { role: "counter" } }, "/shop/orders")).toBe("/shop/orders");
      expect(stand.calls).toHaveLength(0);
    } finally {
      stand.restore();
    }
  });

  it("does not hold the owner back when the cloud cannot say", async () => {
    const stand = cloud({ errors: [{ message: "nope", extensions: { code: "forbidden" } }] });
    try {
      expect(await afterSignInRoute(owner, "/shop/menu")).toBe("/shop/menu");
    } finally {
      stand.restore();
    }
  });
});
