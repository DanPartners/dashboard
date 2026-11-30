import { DanError } from "./errors";
import { graphql } from "./graphql-client";

/**
 * Dan's terms for shops, and where the owner stands with them (RK, 30 Nov
 * 2026, DAN-73). The owner accepts the terms as they join, and before
 * carrying on whenever the terms in force are ones they have not accepted.
 * The terms alone: the card fee is accepted apart, in Settings, Subscription.
 * Everything here is about the Dan cloud, never a shop's own machine.
 */

/** One version of the terms. */
export type TermsText = { version: string; text: string };

/** Which terms the owner accepted, and when. */
export type TermsAccepted = { termsVersion: string; ownerName: string; ownerEmail: string; acceptedAt: string };

export type DanTerms = {
  /** The terms in force, or null while Dan has published none. */
  terms: TermsText | null;
  /** The owner's latest acceptance, alone or with the card fee. */
  accepted: TermsAccepted | null;
  /** The owner accepts before carrying on. */
  needsAcceptance: boolean;
};

const DAN_TERMS = "needsAcceptance terms { version text } accepted { termsVersion ownerName ownerEmail acceptedAt }";

type Options = { fetchImpl?: typeof fetch };

/**
 * Where the owner stands, or null when this server cannot say: a Dan cloud
 * from before DAN-73 (it does not know the field) or a shop's own machine
 * (`cloud_only`). Null means nobody is asked.
 */
export async function getDanTerms(cloudUrl: string, token: string, options: Options = {}): Promise<DanTerms | null> {
  try {
    return (await graphql<{ danTerms: DanTerms }>(cloudUrl, `query { danTerms { ${DAN_TERMS} } }`, {}, { token, fetchImpl: options.fetchImpl })).danTerms;
  } catch (error) {
    if (error instanceof DanError && (error.code === "bad_response" || error.code === "cloud_only")) return null;
    throw error;
  }
}

/** The owner accepts the terms they were shown, with their full name. */
export async function acceptDanTerms(cloudUrl: string, token: string, termsVersion: string, name: string, options: Options = {}): Promise<DanTerms> {
  const data = await graphql<{ acceptDanTerms: DanTerms }>(
    cloudUrl,
    `mutation($termsVersion: String!, $name: String!) { acceptDanTerms(termsVersion: $termsVersion, name: $name) { ${DAN_TERMS} } }`,
    { termsVersion, name },
    { token, fetchImpl: options.fetchImpl },
  );
  return data.acceptDanTerms;
}

/** Whether what was typed and ticked is enough to accept. */
export function canAccept(name: string, agreed: boolean): boolean {
  return agreed && name.trim().length > 0;
}
