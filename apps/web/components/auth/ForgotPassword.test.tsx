import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { ForgotPassword } from "./ForgotPassword";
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

const complete = signInBecomes({
  status: "complete",
  createdSessionId: "sess_1",
});

async function requestCode() {
  const user = userEvent.setup();
  render(<ForgotPassword />);
  await user.type(screen.getByLabelText("Work email"), "ada@example.com");
  await user.click(screen.getByRole("button", { name: "Send code" }));
  return user;
}

async function reachNewPassword() {
  signIn.create.mockImplementation(
    signInBecomes({ status: "needs_first_factor" }),
  );
  signIn.attemptFirstFactor.mockImplementation(
    signInBecomes({ status: "needs_new_password" }),
  );
  const user = await requestCode();
  await user.type(
    await screen.findByLabelText("Verification code"),
    "123456{Enter}",
  );
  await user.type(
    await screen.findByLabelText("New password"),
    "a-new-password",
  );
  return user;
}

test("resets the password and opens the dashboard", async () => {
  signIn.resetPassword.mockImplementation(complete);
  const user = await reachNewPassword();
  await user.type(
    screen.getByLabelText("Repeat new password"),
    "a-new-password{Enter}",
  );

  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/dashboard"));
  expect(signIn.create).toHaveBeenCalledWith({
    strategy: "reset_password_email_code",
    identifier: "ada@example.com",
  });
  expect(signIn.attemptFirstFactor).toHaveBeenCalledWith({
    strategy: "reset_password_email_code",
    code: "123456",
  });
  expect(signIn.resetPassword).toHaveBeenCalledWith({
    password: "a-new-password",
    signOutOfOtherSessions: true,
  });
  expect(setActive).toHaveBeenCalledWith({ session: "sess_1" });
});

test("does not save passwords that differ", async () => {
  const user = await reachNewPassword();
  await user.type(
    screen.getByLabelText("Repeat new password"),
    "something-else{Enter}",
  );
  expect(await screen.findByText(/do not match/)).toBeVisible();
  expect(signIn.resetPassword).not.toHaveBeenCalled();
});

test("asks for the second factor when the account has one", async () => {
  signIn.resetPassword.mockImplementation(
    signInBecomes({
      status: "needs_second_factor",
      supportedSecondFactors: [{ strategy: "totp" }],
    }),
  );
  signIn.attemptSecondFactor.mockImplementation(complete);
  const user = await reachNewPassword();
  await user.type(
    screen.getByLabelText("Repeat new password"),
    "a-new-password{Enter}",
  );
  await user.type(
    await screen.findByLabelText("Verification code"),
    "654321{Enter}",
  );
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/dashboard"));
});

test("an email without an account looks the same as one with a wrong code", async () => {
  // A real account and a bad code
  signIn.create.mockImplementation(
    signInBecomes({ status: "needs_first_factor" }),
  );
  signIn.attemptFirstFactor.mockRejectedValue(
    clerkError("form_code_incorrect"),
  );
  let user = await requestCode();
  await user.type(
    await screen.findByLabelText("Verification code"),
    "000000{Enter}",
  );
  await screen.findByText(/not right or has expired/);
  const real = document.body.textContent;

  // No account
  document.body.innerHTML = "";
  signIn.create.mockRejectedValue(clerkError("form_identifier_not_found"));
  user = await requestCode();
  await user.type(
    await screen.findByLabelText("Verification code"),
    "000000{Enter}",
  );
  await screen.findByText(/not right or has expired/);

  const withoutTimer = (text: string | null) => text?.replace(/in \d+s/, "");
  expect(withoutTimer(document.body.textContent)).toBe(withoutTimer(real));
});

test("a rate limit is shown instead of the code step", async () => {
  signIn.create.mockRejectedValue(clerkError("too_many_requests", 429));
  await requestCode();
  expect(await screen.findByText(/Too many attempts/)).toBeVisible();
  expect(screen.queryByLabelText("Verification code")).not.toBeInTheDocument();
});
