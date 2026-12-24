import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SSOCallback } from "./SSOCallback";

const clerk = vi.hoisted(() => ({ handleRedirectCallback: vi.fn() }));
vi.mock("@clerk/nextjs", () => ({ useClerk: () => clerk, useAuth: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: vi.fn() }));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test("shows a way back when the callback fails", async () => {
  clerk.handleRedirectCallback.mockRejectedValue(new Error("no attempt"));
  render(<SSOCallback />);
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByRole("link", { name: "Back to sign in" })).toHaveAttribute(
    "href",
    "/sign-in",
  );
  expect(screen.queryByText("Signing you in...")).not.toBeInTheDocument();
});

test("stops waiting when nothing happens", async () => {
  clerk.handleRedirectCallback.mockReturnValue(new Promise(() => {}));
  render(<SSOCallback />);
  expect(screen.getByText("Signing you in...")).toBeInTheDocument();
  await act(() => vi.advanceTimersByTimeAsync(20_000));
  expect(
    screen.getByText("We could not finish signing you in"),
  ).toBeInTheDocument();
});
