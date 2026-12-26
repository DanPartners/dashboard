import { describe, expect, it } from "vitest";
import { DanError } from "./errors";
import { cloudMessage, type CopyKey } from "./i18n";

/** Shows which copy was picked, instead of its words. */
const t = (key: CopyKey) => `[${key}]`;

describe("cloudMessage (DAN-51)", () => {
  it("says the cloud could not be reached only when it really could not", () => {
    expect(cloudMessage(new DanError("unreachable", "The Dan cloud could not be reached. Check the internet connection."), t)).toBe("[paymentsCloudDown]");
    expect(cloudMessage(new DanError("timeout", "The Dan cloud took too long to answer."), t)).toBe("[paymentsCloudDown]");
  });

  it("shows the cloud's own message when the cloud answered", () => {
    // A code with words of its own says them in the language on the screen (DAN-211, text 56); one without keeps the cloud's sentence.
    expect(cloudMessage(new DanError("payments_unavailable", "Card payments are not set up on the Dan cloud yet."), t)).toBe("[errPaymentsUnavailable]");
    expect(cloudMessage(new DanError("a_new_code", "The cloud's own sentence."), t)).toBe("The cloud's own sentence.");
    expect(cloudMessage(new DanError("bad_stripe_link", "Stripe’s link was not as expected. Try again."), t)).toBe(
      "Stripe’s link was not as expected. Try again.",
    );
  });

  it("uses the dashboard's own words for a code it knows", () => {
    expect(cloudMessage(new DanError("forbidden", "Only the owner can do that."), t)).toBe("[errForbidden]");
    expect(cloudMessage(new DanError("bad_response", "The server answered in a way Dan could not read."), t)).toBe("[errBadResponse]");
    // A menu too long for one read (DAN-144) is said in the owner's language.
    expect(cloudMessage(new DanError("import_too_long", "That menu is too long to read in one go."), t)).toBe("[importTooLong]");
  });

  it("never blames the connection for something that is not a cloud error", () => {
    expect(cloudMessage(new TypeError("x is undefined"), t)).toBe("[errGeneric]");
    expect(cloudMessage(undefined, t)).toBe("[errGeneric]");
  });
});
