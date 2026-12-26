import { afterEach, describe, expect, it, vi } from "vitest";
import { asksWhere, BUSINESS_PROBLEM_FIELD, draftOf, inputOf, needsTick, registers, type Business, type BusinessDraft } from "./business";
import { GraphQLDanClient } from "./graphql-client";
import { copyFor, english, messageForError, type CopyKey } from "./i18n";

const company: Business = {
  kind: "company",
  legalName: "Golden Dragon Ltd",
  companyNumber: "01234567",
  registeredIn: "england_and_wales",
  registeredOffice: "1 High Street, Reading, RG1 2AB",
  businessAddress: "12 High Street, Reading, RG1 2AB",
  email: "hello@dragon.example",
  vatNumber: null,
};
const soleTrader: Business = { ...company, kind: "sole_trader", legalName: "Mei Chan", companyNumber: null, registeredIn: null, registeredOffice: null };

const typed = (patch: Partial<BusinessDraft>, over: Business | null = null): BusinessDraft => ({ ...draftOf(over), ...patch });

describe("who runs the shop (DAN-312)", () => {
  it("starts with nothing chosen and nothing filled in, and opens with what is saved", () => {
    expect(draftOf(null)).toEqual({ kind: null, legalName: "", companyNumber: "", registeredIn: "", registeredOffice: "", businessAddress: "", email: "", vatNumber: "" });
    expect(draftOf(company)).toMatchObject({ kind: "company", companyNumber: "01234567", registeredIn: "england_and_wales", vatNumber: "" });
    expect(draftOf(soleTrader)).toMatchObject({ kind: "sole_trader", companyNumber: "", registeredIn: "", registeredOffice: "" });
  });

  it("asks a company where it is registered, lets something else say so, and asks nobody else", () => {
    expect((["company", "sole_trader", "partnership", "other"] as const).map(registers)).toEqual(["must", "no", "no", "may"]);
  });

  it("asks something else where it is registered once it has a number, and sends nothing of a register without one", () => {
    const drafts = [typed({ kind: "company" }), typed({ kind: "other" }), typed({ kind: "other", companyNumber: " " }), typed({ kind: "other", companyNumber: "OC123456" }), typed({ kind: "sole_trader", companyNumber: "OC123456" }), typed({})];
    expect(drafts.map(asksWhere)).toEqual([true, false, false, true, false, false]);
    expect(inputOf(typed({ kind: "other", companyNumber: " " }, company), true)).toMatchObject({ companyNumber: null, registeredIn: null, registeredOffice: null });
    expect(inputOf(typed({ kind: "other", companyNumber: "OC123456" }, company), true)).toMatchObject({ companyNumber: "OC123456", registeredIn: "england_and_wales", registeredOffice: company.registeredOffice });
  });

  it("sends what the kind of business has, and nothing typed for another kind", () => {
    expect(inputOf(typed({}), true)).toBeNull();
    expect(inputOf(typed({ kind: "company" }, company), false)).toEqual({ ...company, vatNumber: null, allowed: false });
    // A number typed for a company stays out once it is a sole trader.
    expect(inputOf(typed({ kind: "sole_trader", legalName: "Mei Chan" }, company), true)).toEqual({ ...soleTrader, allowed: true });
    // Something else that is registered nowhere sends no empty words as a place.
    expect(inputOf(typed({ kind: "other", companyNumber: "", registeredIn: "", registeredOffice: "" }, company), true)).toMatchObject({ companyNumber: null, registeredIn: null, registeredOffice: null });
    expect(inputOf(typed({ kind: "company", registeredIn: "", vatNumber: "GB 123 4567 89" }, company), true)).toMatchObject({ registeredIn: null, vatNumber: "GB 123 4567 89" });
  });

  it("asks for the tick the first time, and again when the kind, the name or the number is another", () => {
    expect(needsTick(null, typed({ kind: "company" }))).toBe(true);
    expect(needsTick(company, draftOf(company))).toBe(false);
    // The same business, typed another way.
    expect(needsTick(company, typed({ legalName: "  Golden  Dragon Ltd ", companyNumber: "1234567" }, company))).toBe(false);
    expect(needsTick(company, typed({ businessAddress: "20 High Street", email: "new@dragon.example", vatNumber: "GB123456789", registeredOffice: "2 High Street" }, company))).toBe(false);
    expect(needsTick(company, typed({ legalName: "Golden Dragon Two Ltd" }, company))).toBe(true);
    expect(needsTick(company, typed({ companyNumber: "07654321" }, company))).toBe(true);
    expect(needsTick(company, typed({ kind: "other" }, company))).toBe(true);
    // A number left over from before does not count for who has none.
    expect(needsTick(soleTrader, typed({ companyNumber: "07654321" }, soleTrader))).toBe(false);
  });

  it("says each refusal of the cloud at the field it is about, in both languages", () => {
    const codes = ["legal_name", "company_number", "registered_in", "registered_office", "business_address", "email", "vat_number", "business_allowed"];
    expect(Object.keys(BUSINESS_PROBLEM_FIELD).sort()).toEqual([...codes].sort());
    const [en, zh] = [(key: CopyKey) => english(key), (key: CopyKey) => copyFor("zh-Hant", key)];
    for (const code of [...codes, "business_needed", "label_text"]) {
      expect(messageForError(code, en, "from the cloud"), code).not.toMatch(/from the cloud/);
      expect(messageForError(code, en, "from the cloud"), code).not.toBe(english("errGeneric"));
      expect(messageForError(code, zh, "from the cloud"), code).not.toBe(copyFor("zh-Hant", "errGeneric"));
    }
  });
});

describe("asking the cloud who runs the shop", () => {
  const asked: { query: string; variables: Record<string, unknown>; auth: string | null }[] = [];
  const answers = (data: unknown) => {
    asked.length = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { query, variables } = JSON.parse(String(init.body)) as { query: string; variables: Record<string, unknown> };
        asked.push({ query, variables, auth: new Headers(init.headers).get("authorization") });
        return new Response(JSON.stringify({ data }), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
  };
  const client = () => new GraphQLDanClient("https://cloud.test", "tok");

  afterEach(() => vi.unstubAllGlobals());

  it("reads it with the owner's sign-in, and nothing until the owner has said", async () => {
    answers({ business: company });
    expect(await client().getBusiness()).toEqual(company);
    expect(asked[0].auth).toBe("Bearer tok");
    expect(asked[0].query).toContain("business { kind legalName companyNumber registeredIn registeredOffice businessAddress email vatNumber }");
    answers({ business: null });
    expect(await client().getBusiness()).toBeNull();
  });

  it("saves all of it at once, with the tick as it stands", async () => {
    answers({ saveBusiness: company });
    expect(await client().saveBusiness(inputOf(draftOf(company), true)!)).toEqual(company);
    expect(asked).toHaveLength(1);
    expect(asked[0].query).toContain("saveBusiness(input: $input)");
    expect(asked[0].variables).toEqual({ input: { ...company, allowed: true } });
  });
});
