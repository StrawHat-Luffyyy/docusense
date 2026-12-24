import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { CustomSignIn } from "./CustomSignIn";
import {
  authState,
  clerkError,
  resetClerk,
  router,
  setActive,
  signIn,
  signInBecomes,
  signUp,
} from "./testClerk";

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => authState }));
vi.mock("@clerk/nextjs/legacy", () => ({
  useSignIn: () => ({ isLoaded: true, signIn, setActive }),
  useSignUp: () => ({ isLoaded: true, signUp, setActive }),
}));

beforeEach(resetClerk);

async function submitPassword() {
  const user = userEvent.setup();
  render(<CustomSignIn />);
  await user.type(screen.getByLabelText("Work email"), "ada@example.com");
  await user.type(screen.getByLabelText("Password"), "secret-password");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  return user;
}

async function expectSignedIn(session: string) {
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/dashboard"));
  expect(setActive).toHaveBeenCalledWith({ session });
}

const complete = signInBecomes({
  status: "complete",
  createdSessionId: "sess_1",
});

describe("password", () => {
  test("signs in and opens the dashboard", async () => {
    signIn.create.mockImplementation(complete);
    await submitPassword();
    await expectSignedIn("sess_1");
    expect(signIn.create).toHaveBeenCalledWith({
      strategy: "password",
      identifier: "ada@example.com",
      password: "secret-password",
    });
  });

  test("a wrong password and an unknown email get the same message", async () => {
    signIn.create.mockRejectedValueOnce(clerkError("form_password_incorrect"));
    const user = await submitPassword();
    const first = (await screen.findByText(/do not match/)).textContent;
    expect(screen.getByRole("alert")).toHaveTextContent(first!);

    signIn.create.mockRejectedValueOnce(
      clerkError("form_identifier_not_found"),
    );
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(signIn.create).toHaveBeenCalledTimes(2));
    expect((await screen.findByText(/do not match/)).textContent).toBe(first);
    expect(setActive).not.toHaveBeenCalled();
  });

  test("explains a rate limit", async () => {
    signIn.create.mockRejectedValue(clerkError("too_many_requests", 429, 20));
    await submitPassword();
    expect(await screen.findByText(/Try again in 20 seconds/)).toBeVisible();
  });

  test("password managers can fill the fields", () => {
    render(<CustomSignIn />);
    expect(screen.getByLabelText("Work email")).toHaveAttribute(
      "autocomplete",
      "email",
    );
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "autocomplete",
      "current-password",
    );
  });
});

describe("second factor", () => {
  const phone = {
    strategy: "phone_code",
    phoneNumberId: "idn_p",
    safeIdentifier: "+1 ***42",
  };
  const email = {
    strategy: "email_code",
    emailAddressId: "idn_e",
    safeIdentifier: "a***@example.com",
  };

  test.each([
    { factor: { strategy: "totp" }, label: "Verification code", prepare: null },
    {
      factor: { strategy: "backup_code" },
      label: "Backup code",
      prepare: null,
    },
    {
      factor: phone,
      label: "Verification code",
      prepare: { strategy: "phone_code", phoneNumberId: "idn_p" },
    },
    {
      factor: email,
      label: "Verification code",
      prepare: { strategy: "email_code", emailAddressId: "idn_e" },
    },
  ])("$factor.strategy", async ({ factor, label, prepare }) => {
    signIn.create.mockImplementation(
      signInBecomes({
        status: "needs_second_factor",
        supportedSecondFactors: [factor],
      }),
    );
    signIn.attemptSecondFactor.mockImplementation(complete);
    const user = await submitPassword();

    const input = await screen.findByLabelText(label);
    expect(input).toHaveFocus();
    if (prepare) {
      expect(signIn.prepareSecondFactor).toHaveBeenCalledExactlyOnceWith(
        prepare,
      );
    } else {
      expect(signIn.prepareSecondFactor).not.toHaveBeenCalled();
    }

    await user.type(input, "123 456{Enter}");
    await expectSignedIn("sess_1");
    expect(signIn.attemptSecondFactor).toHaveBeenCalledWith({
      strategy: factor.strategy,
      code: "123456",
    });
  });

  test("a wrong code can be tried again, and another method can be picked", async () => {
    signIn.create.mockImplementation(
      signInBecomes({
        status: "needs_second_factor",
        supportedSecondFactors: [
          { strategy: "backup_code" },
          { strategy: "totp" },
        ],
      }),
    );
    signIn.attemptSecondFactor.mockRejectedValueOnce(
      clerkError("form_code_incorrect"),
    );
    const user = await submitPassword();
    await user.type(
      await screen.findByLabelText("Verification code"),
      "000000{Enter}",
    );
    expect(await screen.findByText(/That code is not right/)).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Use a backup code" }));
    expect(screen.getByLabelText("Backup code")).toHaveFocus();
  });

  test("a new device is confirmed by email", async () => {
    signIn.create.mockImplementation(
      signInBecomes({
        status: "needs_client_trust",
        supportedSecondFactors: [email],
      }),
    );
    signIn.attemptSecondFactor.mockImplementation(complete);
    const user = await submitPassword();
    expect(
      await screen.findByRole("heading", { name: "Confirm this device" }),
    ).toBeVisible();
    await user.type(
      screen.getByLabelText("Verification code"),
      "123456{Enter}",
    );
    await expectSignedIn("sess_1");
  });

  test("a first factor code uses the first factor calls", async () => {
    signIn.create.mockImplementation(
      signInBecomes({
        status: "needs_first_factor",
        supportedFirstFactors: [{ strategy: "password" }, email],
      }),
    );
    signIn.attemptFirstFactor.mockImplementation(complete);
    const user = await submitPassword();
    await user.type(
      await screen.findByLabelText("Verification code"),
      "123456{Enter}",
    );
    await expectSignedIn("sess_1");
    expect(signIn.prepareFirstFactor).toHaveBeenCalledOnce();
  });

  test("an unsupported method gets help and a way back", async () => {
    signIn.create.mockImplementation(
      signInBecomes({
        status: "needs_second_factor",
        supportedSecondFactors: [{ strategy: "passkey" }],
      }),
    );
    const user = await submitPassword();
    expect(await screen.findByText(/ask your workspace admin/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Start again" }));
    expect(screen.getByLabelText("Work email")).toHaveFocus();
  });
});

describe("coming back from Google or GitHub", () => {
  test("shows why it failed", () => {
    signIn.create.mockResolvedValue(signIn);
    signIn.firstFactorVerification = {
      strategy: "oauth_google",
      error: { code: "oauth_access_denied", message: "raw" },
    };
    render(<CustomSignIn />);
    expect(screen.getByText(/Sign-in was cancelled/)).toBeVisible();
  });

  test("carries on with the second factor", () => {
    window.history.replaceState({}, "", "/sign-in?continue=1");
    signIn.status = "needs_second_factor";
    signIn.supportedSecondFactors = [{ strategy: "totp" }];
    render(<CustomSignIn />);
    expect(
      screen.getByRole("heading", { name: "Two-step verification" }),
    ).toBeVisible();
  });

  test("reports a redirect that cannot start", async () => {
    signIn.authenticateWithRedirect.mockRejectedValue(
      new TypeError("Failed to fetch"),
    );
    render(<CustomSignIn />);
    const button = screen.getByRole("button", { name: "Continue with Google" });
    await userEvent.click(button);
    expect(
      await screen.findByText(/could not reach the sign-in service/),
    ).toBeVisible();
    expect(button).toBeEnabled();
  });
});

test("someone already signed in goes to the dashboard", () => {
  authState.isSignedIn = true;
  render(<CustomSignIn />);
  expect(router.replace).toHaveBeenCalledWith("/dashboard");
});
