import { afterEach, describe, expect, it, vi } from "vitest";
import { changePassword, passwordChangeProblem } from "./account";
import { messageForError, english } from "./i18n";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Settings, Account: the owner changes their password (DAN-161)", () => {
  it("checks the form before asking the cloud", () => {
    const form = { current: "three small words", next: "four brand new words", again: "four brand new words" };
    expect(passwordChangeProblem(form)).toBeNull();
    expect(passwordChangeProblem({ ...form, current: "" })).toBe("accountCurrentNeeded");
    // The cloud's own rule is at least 10 characters (the new-password screen says the same).
    expect(passwordChangeProblem({ ...form, next: "short", again: "short" })).toBe("errPasswordWeak");
    expect(passwordChangeProblem({ ...form, again: "four brand new word" })).toBe("newPasswordMismatch");
    expect(passwordChangeProblem({ ...form, next: form.current, again: form.current })).toBe("accountSamePassword");
  });

  it("sends both passwords to the shop's owner API with the shop's token", async () => {
    const calls: { url: string; body: { query: string; variables: Record<string, unknown> }; auth: string | null }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        calls.push({ url, body, auth: new Headers(init.headers).get("authorization") });
        return new Response(JSON.stringify({ data: { changePassword: true } }), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    await changePassword("https://cloud.test", "tok", "three small words", "four brand new words");
    expect(calls).toHaveLength(1);
    expect(calls[0].auth).toBe("Bearer tok");
    expect(calls[0].body.query).toContain("changePassword(currentPassword: $current, newPassword: $next)");
    expect(calls[0].body.variables).toEqual({ current: "three small words", next: "four brand new words" });
  });

  it("says the cloud's refusals in the owner's words", () => {
    const t = english;
    expect(messageForError("wrong_password", t)).toBe(english("accountWrongPassword"));
    expect(messageForError("same_password", t)).toBe(english("accountSamePassword"));
    expect(messageForError("password", t)).toBe(english("errPasswordWeak"));
    expect(messageForError("locked", t)).toBe(english("errLocked"));
  });
});
