import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CustomSignUp } from "./CustomSignUp";
import {
  authState,
  clerkError,
  resetClerk,
  router,
  setActive,
  signIn,
  signUp,
  signUpBecomes,
} from "./testClerk";

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => authState }));
vi.mock("@clerk/nextjs/legacy", () => ({
  useSignIn: () => ({ isLoaded: true, signIn, setActive }),
  useSignUp: () => ({ isLoaded: true, signUp, setActive }),
}));

beforeEach(resetClerk);
afterEach(() => vi.useRealTimers());

const needsEmailCode = signUpBecomes({
  status: "missing_requirements",
  unverifiedFields: ["email_address"],
});
const complete = signUpBecomes({
  status: "complete",
  createdSessionId: "sess_1",
});

function submitForm() {
  render(<CustomSignUp />);
  fireEvent.change(screen.getByLabelText("Work email"), {
    target: { value: "ada@example.com" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "secret-password" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

test("the form has the element Clerk's bot check needs", () => {
  render(<CustomSignUp />);
  expect(document.getElementById("clerk-captcha")).toBeInTheDocument();
});

test("verifies the email and opens the dashboard", async () => {
  signUp.create.mockImplementation(needsEmailCode);
  signUp.attemptVerification.mockImplementation(complete);
  submitForm();
  await userEvent.type(
    await screen.findByLabelText("Verification code"),
    "123456{Enter}",
  );

  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/dashboard"));
  expect(signUp.prepareVerification).toHaveBeenCalledExactlyOnceWith({
    strategy: "email_code",
  });
  expect(signUp.attemptVerification).toHaveBeenCalledWith({
    strategy: "email_code",
    code: "123456",
  });
  expect(setActive).toHaveBeenCalledWith({ session: "sess_1" });
});

test("sends a new code only after the cooldown", async () => {
  vi.useFakeTimers();
  signUp.create.mockImplementation(needsEmailCode);
  submitForm();
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(signUp.prepareVerification).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: /Resend code in/ })).toBeDisabled();

  for (let i = 0; i < 30; i++)
    await act(() => vi.advanceTimersByTimeAsync(1000));
  fireEvent.click(screen.getByRole("button", { name: "Resend code" }));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(signUp.prepareVerification).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("status")).toHaveTextContent("Code sent.");
});

test("lets people go back and fix the email", async () => {
  signUp.create.mockImplementation(needsEmailCode);
  submitForm();
  await userEvent.click(
    await screen.findByRole("button", { name: "Change email" }),
  );
  expect(screen.getByLabelText("Work email")).toHaveValue("ada@example.com");
  expect(screen.getByLabelText("Work email")).toHaveFocus();
});

test("collects details that are still missing after verification", async () => {
  signUp.create.mockImplementation(needsEmailCode);
  signUp.attemptVerification.mockImplementation(
    signUpBecomes({
      unverifiedFields: [],
      missingFields: ["first_name", "last_name"],
    }),
  );
  signUp.update.mockImplementation(complete);
  submitForm();
  await userEvent.type(
    await screen.findByLabelText("Verification code"),
    "123456{Enter}",
  );
  await userEvent.type(await screen.findByLabelText("First name"), "Ada");
  await userEvent.type(screen.getByLabelText("Last name"), "Lovelace{Enter}");

  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/dashboard"));
  expect(signUp.update).toHaveBeenCalledWith({
    firstName: "Ada",
    lastName: "Lovelace",
  });
});

test("explains a requirement this page cannot collect", async () => {
  signUp.create.mockImplementation(
    signUpBecomes({
      status: "missing_requirements",
      missingFields: ["legal_accepted"],
    }),
  );
  submitForm();
  expect(
    await screen.findByText(/something this page cannot collect/),
  ).toBeVisible();
});

test("an expired code says so", async () => {
  signUp.create.mockImplementation(needsEmailCode);
  signUp.attemptVerification.mockRejectedValue(
    clerkError("verification_expired"),
  );
  submitForm();
  await userEvent.type(
    await screen.findByLabelText("Verification code"),
    "123456{Enter}",
  );
  expect(await screen.findByText(/That code has expired/)).toBeVisible();
});
