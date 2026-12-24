"use client";

import { ClerkAPIResponseError } from "@clerk/nextjs/errors";
import { USERS } from "./directory";
import { setSession } from "./session";

/**
 * Stands in for "@clerk/nextjs/legacy". Everyone's password is "password" and
 * every right code is 424242. Special emails on both forms:
 * - 2fa@example.com     signs in as Ada, with a second step
 * - busy@example.com    gets the rate limit
 * - broken@example.com  gets an outage
 * - details@example.com needs a name to sign up
 */
const CODE = "424242";

const wait = () => new Promise<void>((resolve) => setTimeout(resolve, 300));

function fail(code: string, status = 422): never {
  throw new ClerkAPIResponseError(code, {
    data: [{ code, message: `Clerk says ${code}` }],
    status,
    retryAfter: status === 429 ? 30 : undefined,
  });
}

function failForSpecialEmails(email = "") {
  if (email.startsWith("busy@")) fail("too_many_requests", 429);
  if (email.startsWith("broken@")) fail("internal_error", 500);
}

const findUserId = (email = "") =>
  email === "2fa@example.com"
    ? "user_ada"
    : Object.keys(USERS).find((id) => USERS[id].email === email);

/** Comes straight back, like a user who agrees at once. */
async function authenticateWithRedirect({ redirectUrl }: { redirectUrl: string }) {
  await wait();
  window.location.assign(redirectUrl);
}

/** Add ?fail=1 to /sso-callback to see a callback that Clerk cannot finish. */
export async function finishRedirect({
  signInForceRedirectUrl,
}: {
  signInForceRedirectUrl: string;
}) {
  await wait();
  if (new URLSearchParams(window.location.search).has("fail")) {
    fail("oauth_access_denied");
  }
  setSession({ userId: "user_ada", orgId: "org_acme" });
  window.location.assign(signInForceRedirectUrl);
}

const signIn = {
  status: "needs_identifier",
  userId: undefined as string | undefined,
  createdSessionId: null as string | null,
  firstFactorVerification: { error: null, strategy: null },
  supportedFirstFactors: [],
  supportedSecondFactors: [
    { strategy: "totp" },
    { strategy: "phone_code", phoneNumberId: "phone_1", safeIdentifier: "+1 *** 0100" },
    { strategy: "backup_code" },
  ],
  authenticateWithRedirect,

  async create(params: { strategy?: string; identifier?: string; password?: string }) {
    await wait();
    const { strategy, identifier, password } = params;
    failForSpecialEmails(identifier);
    this.userId = findUserId(identifier);
    if (!this.userId) fail("form_identifier_not_found");
    if (strategy === "reset_password_email_code") {
      this.status = "needs_first_factor";
      return this;
    }
    if (password !== "password") fail("form_password_incorrect");
    return this.finish(
      identifier === "2fa@example.com" ? "needs_second_factor" : "complete",
    );
  },
  finish(status = "complete") {
    this.status = status;
    this.createdSessionId = status === "complete" ? this.userId! : null;
    return this;
  },
  async attemptFirstFactor({ code }: { code: string }) {
    await wait();
    if (code !== CODE) fail("form_code_incorrect");
    return this.finish("needs_new_password");
  },
  prepareSecondFactor: wait,
  async attemptSecondFactor({ code }: { code: string }) {
    await wait();
    if (code !== CODE) fail("form_code_incorrect");
    return this.finish();
  },
  async resetPassword() {
    await wait();
    return this.finish();
  },
};

const signUp = {
  status: null as string | null,
  verifications: { externalAccount: { error: null } },
  emailAddress: "",
  phoneNumber: null,
  missingFields: [] as string[],
  unverifiedFields: [] as string[],
  createdSessionId: null as string | null,
  authenticateWithRedirect,
  prepareVerification: wait,

  async create({ emailAddress = "" }: { emailAddress?: string }) {
    await wait();
    failForSpecialEmails(emailAddress);
    if (findUserId(emailAddress)) fail("form_identifier_exists");
    this.emailAddress = emailAddress;
    this.status = "missing_requirements";
    this.unverifiedFields = ["email_address"];
    this.missingFields = emailAddress.startsWith("details@")
      ? ["first_name", "last_name"]
      : [];
    return this;
  },
  async attemptVerification({ code }: { code: string }) {
    await wait();
    if (code !== CODE) fail("form_code_incorrect");
    this.unverifiedFields = [];
    return this.finishIfReady();
  },
  async update() {
    await wait();
    this.missingFields = [];
    return this.finishIfReady();
  },
  finishIfReady() {
    if (this.missingFields.length === 0) {
      this.status = "complete";
      this.createdSessionId = "user_new";
    }
    return this;
  },
};

/** The fake session id is the user's id. A new session has no organization yet. */
const setActive = async ({ session }: { session: string }) => {
  await wait();
  setSession({ userId: session, orgId: null });
};

export const useSignIn = () => ({ isLoaded: true, signIn, setActive });
export const useSignUp = () => ({ isLoaded: true, signUp, setActive });
