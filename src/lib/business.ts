/**
 * Who runs the shop (DAN-312): the business that sells what a customer
 * orders. Its owner says it in the guided set-up or in Settings, Shop, and
 * the ordering site and the bill show it, as the law asks. The rules of the
 * form are pure, so they can be tested without a screen; the cloud checks
 * what is typed.
 */

export const BUSINESS_KINDS = ["company", "sole_trader", "partnership", "other"] as const;
export type BusinessKind = (typeof BUSINESS_KINDS)[number];

export const REGISTERED_IN = ["england_and_wales", "scotland", "northern_ireland"] as const;
export type RegisteredIn = (typeof REGISTERED_IN)[number];

/** The business as the cloud keeps it. */
export type Business = {
  kind: BusinessKind;
  /** The company's registered name, a sole trader's own full name, or the names of all partners. */
  legalName: string;
  /** With the two below: always there for a company, never for a sole trader or a partnership. */
  companyNumber: string | null;
  registeredIn: RegisteredIn | null;
  registeredOffice: string | null;
  businessAddress: string;
  /** The address customers write to: what the owner typed, never by itself the one they sign in with. */
  email: string;
  vatNumber: string | null;
};

/** What `saveBusiness` takes. */
export type BusinessInput = Business & {
  /** The owner ticked that they may agree to Dan's terms for this business. */
  allowed: boolean;
};

/** What stands in the form. */
export type BusinessDraft = {
  kind: BusinessKind | null;
  legalName: string;
  companyNumber: string;
  registeredIn: RegisteredIn | "";
  registeredOffice: string;
  businessAddress: string;
  email: string;
  vatNumber: string;
};

/** The form as it opens: what is saved, or nothing chosen and nothing filled in. */
export function draftOf(saved: Business | null): BusinessDraft {
  return {
    kind: saved?.kind ?? null,
    legalName: saved?.legalName ?? "",
    companyNumber: saved?.companyNumber ?? "",
    registeredIn: saved?.registeredIn ?? "",
    registeredOffice: saved?.registeredOffice ?? "",
    businessAddress: saved?.businessAddress ?? "",
    email: saved?.email ?? "",
    vatNumber: saved?.vatNumber ?? "",
  };
}

/** Whether it says where it is registered. A company must; something else may be (an LLP is); one person or a partnership is not. */
export function registers(kind: BusinessKind | null): "must" | "may" | "no" {
  return kind === "company" ? "must" : kind === "other" ? "may" : "no";
}

/** Whether the form asks where it is registered: of a company always, of something else once it has a number. */
export const asksWhere = (draft: Pick<BusinessDraft, "kind" | "companyNumber">): boolean => registers(draft.kind) === "must" || (registers(draft.kind) === "may" && Boolean(draft.companyNumber.trim()));

const filled = (value: string) => value.trim() || null;

/** What is sent to be saved: what this kind of business has, and nothing typed while another was chosen. Null while none is chosen. */
export function inputOf(draft: BusinessDraft, allowed: boolean): BusinessInput | null {
  if (!draft.kind) return null;
  const registered = asksWhere(draft);
  return {
    kind: draft.kind,
    legalName: draft.legalName,
    companyNumber: registered ? filled(draft.companyNumber) : null,
    registeredIn: registered ? draft.registeredIn || null : null,
    registeredOffice: registered ? filled(draft.registeredOffice) : null,
    businessAddress: draft.businessAddress,
    email: draft.email,
    vatNumber: filled(draft.vatNumber),
    allowed,
  };
}

/** Which business it is, as the cloud compares it: spaces aside, a number in capitals and with its first noughts. */
function named(draft: BusinessDraft): string {
  const number = registers(draft.kind) === "no" ? "" : draft.companyNumber.replace(/\s+/g, "").toUpperCase();
  return JSON.stringify([draft.kind, draft.legalName.trim().replace(/\s+/g, " "), /^\d+$/.test(number) ? number.padStart(8, "0") : number]);
}

/** The owner ticks that they may agree to Dan's terms for the business: the first time, and again once it is another business. */
export function needsTick(saved: Business | null, draft: BusinessDraft): boolean {
  return !saved || named(draftOf(saved)) !== named(draft);
}

/** The field each refusal of the cloud is about, by the end of its id. */
export const BUSINESS_PROBLEM_FIELD: Record<string, string> = {
  legal_name: "legal-name",
  company_number: "number",
  registered_in: "registered-in",
  registered_office: "office",
  business_address: "address",
  email: "email",
  vat_number: "vat",
  business_allowed: "allowed",
};
