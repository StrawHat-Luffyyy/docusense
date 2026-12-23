import { ClerkAPIResponseError } from "@clerk/nextjs/errors";
import { vi } from "vitest";

/** Shared fakes for the auth tests. Nothing here talks to Clerk. */
export const router = { push: vi.fn(), replace: vi.fn() };
export const setActive = vi.fn(async () => {});
export const authState = { isSignedIn: false };

const resource = () => ({
  create: vi.fn(),
  authenticateWithRedirect: vi.fn(),
});

export const signIn = {
  ...resource(),
  status: "needs_identifier" as string | null,
  firstFactorVerification: { error: null as unknown, strategy: null as string | null },
  supportedFirstFactors: [] as unknown[],
  supportedSecondFactors: [] as unknown[],
  createdSessionId: null as string | null,
  prepareFirstFactor: vi.fn(),
  attemptFirstFactor: vi.fn(),
  prepareSecondFactor: vi.fn(),
  attemptSecondFactor: vi.fn(),
  resetPassword: vi.fn(),
};

export const signUp = {
  ...resource(),
  status: null as string | null,
  verifications: { externalAccount: { error: null as unknown } },
  emailAddress: "ada@example.com",
  phoneNumber: null,
  missingFields: [] as string[],
  unverifiedFields: [] as string[],
  createdSessionId: null as string | null,
  prepareVerification: vi.fn(),
  attemptVerification: vi.fn(),
  update: vi.fn(),
};

const initialSignIn = { ...signIn };
const initialSignUp = { ...signUp };

export function resetClerk() {
  vi.resetAllMocks();
  authState.isSignedIn = false;
  Object.assign(signIn, initialSignIn, {
    firstFactorVerification: { error: null, strategy: null },
  });
  Object.assign(signUp, initialSignUp, {
    verifications: { externalAccount: { error: null } },
  });
  window.history.replaceState({}, "", "/");
}

/** Clerk updates its resource in place and returns it, so the fakes do too. */
export function signInBecomes(changes: Partial<typeof signIn>) {
  return async () => Object.assign(signIn, changes);
}

export function signUpBecomes(changes: Partial<typeof signUp>) {
  return async () => Object.assign(signUp, changes);
}

export function clerkError(code: string, status = 422, retryAfter?: number) {
  return new ClerkAPIResponseError(code, {
    data: [{ code, message: `clerk says ${code}` }],
    status,
    retryAfter,
  });
}
