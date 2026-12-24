import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { existsSync } from "node:fs";
import { expect, test, vi } from "vitest";
import demo from "./demo.json";
import { PASSAGES } from "./demo";
import { Facts } from "./Facts";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { Hero } from "./Hero";
import { HowItWorks } from "./HowItWorks";
import { Product } from "./Product";
import { Sources } from "./Sources";

const page = (
  <>
    <Header />
    <Hero />
    <HowItWorks />
    <Product />
    <Sources />
    <Facts />
    <Footer />
  </>
);

test("every link on the page goes somewhere", () => {
  const { container } = render(page);
  for (const link of screen.getAllByRole("link")) {
    const href = link.getAttribute("href")!;
    expect(href).not.toBe("#");
    if (href.startsWith("#")) {
      expect(container.querySelector(href), href).not.toBeNull();
    }
    if (href.startsWith("/demo/")) {
      expect(existsSync(`public${href.split("#")[0]}`), href).toBe(true);
    }
  }
});

test("every page picture exists", () => {
  for (const [number] of PASSAGES) {
    expect(existsSync(`public/demo/pages/${number}.webp`)).toBe(true);
  }
});

test("the hero shows the finished answer at once", () => {
  render(<Hero />);
  expect(screen.getByText(/works for 10 minutes/)).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Source 1, page 3 (opens the PDF)" }),
  ).toHaveAttribute("href", "/demo/rag-architecture.pdf#page=3");
});

test("the steps are complete without the scroll scene", () => {
  // Small screens and reduced motion get this version. CSS picks one of them.
  const { container } = render(<HowItWorks />);
  const steps = container.querySelector<HTMLElement>("#how-it-works > div")!;
  expect(steps.className).toContain("scene:hidden");
  expect(within(steps).getAllByRole("listitem")).toHaveLength(5);
  expect(within(steps).getByText(demo[0].question)).toBeInTheDocument();
  expect(steps.textContent).toContain("Chunk size: 1,000 characters");
  for (const element of steps.querySelectorAll<HTMLElement>("*")) {
    expect(element.style.opacity).toBe("");
  }
});

test("the page leaves no timers or observers behind", () => {
  const live = new Set<object>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {
        live.add(this);
      }
      unobserve() {}
      disconnect() {
        live.delete(this);
      }
    },
  );
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  try {
    const { unmount } = render(page);
    expect(live.size).toBeGreaterThan(0);
    unmount();
    expect(live.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

test("picking a question shows its answer and page", async () => {
  render(<Sources />);
  expect(screen.getByAltText(/^Page 5 .* marked$/)).toBeInTheDocument();

  await userEvent.click(
    screen.getByRole("button", { name: "How long does an upload link work?" }),
  );
  expect(screen.getByText(/works for 10 minutes/)).toBeInTheDocument();
  expect(screen.getByAltText(/^Page 3 .* marked$/)).toBeInTheDocument();
});

test("a question that the document does not cover marks nothing", async () => {
  render(<Sources />);
  await userEvent.click(
    screen.getByRole("button", { name: "How much does DocuSense cost?" }),
  );
  expect(
    screen.getByText("I cannot answer this based on the provided documents."),
  ).toBeInTheDocument();
  expect(screen.getByAltText(/with nothing marked$/)).toBeInTheDocument();
});
