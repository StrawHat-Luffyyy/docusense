import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Features } from "./Features";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { Hero } from "./Hero";

let reducedMotion = false;
let reveal: () => void;

beforeEach(() => {
  reducedMotion = false;
  vi.stubGlobal("matchMedia", () => ({
    matches: reducedMotion,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        reveal = () => callback([{ isIntersecting: true }]);
      }
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("every link on the page goes somewhere", () => {
  const { container } = render(
    <>
      <Header />
      <Hero />
      <Features />
      <Footer />
    </>,
  );
  for (const link of screen.getAllByRole("link")) {
    const href = link.getAttribute("href")!;
    expect(href).not.toBe("#");
    if (href.startsWith("#")) {
      expect(container.querySelector(href), href).not.toBeNull();
    }
  }
});

test("reduced motion shows the finished demo at once", () => {
  reducedMotion = true;
  render(<Hero />);
  expect(screen.getByText(/based on 2 sources/)).toBeInTheDocument();
});

test("the demo and pipeline leave no timers behind", () => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  const { unmount } = render(
    <>
      <Hero />
      <Features />
    </>,
  );
  act(() => reveal());
  act(() => vi.advanceTimersByTime(700));
  expect(vi.getTimerCount()).toBeGreaterThan(0);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

test("picking a source shows its passage", async () => {
  render(<Features />);
  await userEvent.click(
    screen.getByRole("button", { name: "Access Control Policy.pdf" }),
  );
  expect(screen.getByText(/removed when a person changes role/)).toBeInTheDocument();
  expect(screen.getByText("Page 3")).toBeInTheDocument();
});
