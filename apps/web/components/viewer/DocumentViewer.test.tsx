import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster } from "sonner";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  DocumentViewerProvider,
  useDocumentViewer,
  type ViewerTarget,
} from "@/components/viewer/DocumentViewer";
import { DOCX_MIME_TYPE } from "@/lib/fileTypes";
import { fakeApi } from "@/test/fakeApi";

const FILE = "GET /api/documents/d1/file";
const cited: ViewerTarget = {
  documentId: "d1",
  filename: "report.pdf",
  page: 4,
  passage: "Revenue grew.",
};

let routes: ReturnType<typeof fakeApi>;
let requests: number;

/** Every request gets a new URL, as from the real server. */
function serveFile(mimeType: string) {
  routes[FILE] = ({ params }) => ({
    data: {
      url: `https://bucket.test/${++requests}${params?.download ? "-download" : ""}`,
      filename: "report.pdf",
      mimeType,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    },
  });
}

function OpenButton({ target }: { target: ViewerTarget }) {
  const viewer = useDocumentViewer();
  return (
    <button type="button" onClick={() => viewer.open(target)}>
      Open
    </button>
  );
}

async function openViewer(target = cited) {
  const user = userEvent.setup();
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
      }
    >
      <DocumentViewerProvider>
        <OpenButton target={target} />
      </DocumentViewerProvider>
      <Toaster />
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Open" }));
  return user;
}

const setScreen = ({ isTouch = false, isWide = false }) =>
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("pointer") ? isTouch : isWide,
    addEventListener() {},
    removeEventListener() {},
  }));

beforeEach(() => {
  requests = 0;
  routes = fakeApi({});
  serveFile("application/pdf");
  setScreen({});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const queryFrame = () => document.querySelector("iframe");
const findFrame = () =>
  waitFor(() => {
    const frame = queryFrame();
    expect(frame).toBeInTheDocument();
    return frame!;
  });
const newTabLink = () => screen.getByRole("link", { name: "Open in new tab" });

test("a PDF opens at the cited page, with the cited passage above it", async () => {
  await openViewer();
  const frame = await findFrame();
  expect(frame).toHaveAttribute(
    "src",
    "https://bucket.test/1#page=4&navpanes=0",
  );
  expect(frame).not.toHaveAttribute("sandbox");
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "Cited passage, page 4Revenue grew.",
  );
  expect(newTabLink()).toHaveAttribute("href", "https://bucket.test/1#page=4");
  expect(newTabLink()).toHaveAttribute("rel", "noopener noreferrer");
});

test("a document opened without a citation shows no passage or page", async () => {
  await openViewer({ documentId: "d1", filename: "report.pdf" });
  expect(await findFrame()).toHaveAttribute(
    "src",
    "https://bucket.test/1#navpanes=0",
  );
  expect(screen.queryByText(/Cited passage/)).not.toBeInTheDocument();
});

test.each([
  ["a touch screen", () => setScreen({ isTouch: true })],
  [
    "a browser without a PDF viewer",
    () => vi.stubGlobal("navigator", { pdfViewerEnabled: false }),
  ],
])("%s gets links instead of an embedded PDF", async (_, setUp) => {
  // Set up after the click helper, which reads navigator itself
  routes[FILE] = ((serve) => (config) => {
    setUp();
    return serve(config);
  })(routes[FILE]);
  await openViewer();
  expect(await screen.findByText(/can't show PDFs/)).toBeInTheDocument();
  expect(queryFrame()).toBeNull();
  expect(screen.getByText("The passage is on page 4.")).toBeInTheDocument();
  expect(screen.getByText("Revenue grew.")).toBeInTheDocument();
  expect(newTabLink()).toHaveAttribute("href", "https://bucket.test/1#page=4");
  expect(screen.getByRole("button", { name: "Download" })).toBeEnabled();
});

test("a text file is shown in a sandbox that allows nothing", async () => {
  serveFile("text/plain");
  await openViewer({ ...cited, page: null });
  const frame = await findFrame();
  expect(frame).toHaveAttribute("sandbox", "");
  expect(frame).toHaveAttribute("src", "https://bucket.test/1");
  expect(screen.getByText("Cited passage")).toBeInTheDocument();
});

test("a Word document offers the passage and a download", async () => {
  serveFile(DOCX_MIME_TYPE);
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  const user = await openViewer({ ...cited, page: null });
  expect(await screen.findByText(/can't show Word/)).toBeInTheDocument();
  expect(queryFrame()).toBeNull();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  expect(screen.getByText("Revenue grew.")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Download" }));
  await waitFor(() => expect(click).toHaveBeenCalledOnce());
  const link = click.mock.contexts[0] as HTMLAnchorElement;
  expect(link.href).toBe("https://bucket.test/2-download");
});

test("the links get a new URL before the old one expires, and the open page stays", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = await openViewer();
  await findFrame();
  await act(() => vi.advanceTimersByTimeAsync(4 * 60 * 1000));
  await waitFor(() =>
    expect(newTabLink()).toHaveAttribute(
      "href",
      "https://bucket.test/2#page=4",
    ),
  );
  expect(queryFrame()).toHaveAttribute(
    "src",
    "https://bucket.test/1#page=4&navpanes=0",
  );

  await user.click(screen.getByRole("button", { name: "Reload" }));
  await waitFor(() =>
    expect(queryFrame()).toHaveAttribute(
      "src",
      "https://bucket.test/3#page=4&navpanes=0",
    ),
  );
});

test("a deleted document says so, keeps the passage, and offers no retry", async () => {
  let calls = 0;
  routes[FILE] = () => {
    calls++;
    return { status: 404, data: { error: "This document is not available." } };
  };
  await openViewer();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "This document is not available.",
  );
  expect(calls).toBe(1);
  expect(screen.getByText("Revenue grew.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

test("a document deleted while it is open is taken away at the next refresh", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await openViewer();
  await findFrame();
  routes[FILE] = () => ({ status: 404, data: { error: "Gone." } });
  await act(() => vi.advanceTimersByTimeAsync(4 * 60 * 1000));
  expect(await screen.findByRole("alert")).toHaveTextContent("Gone.");
  expect(queryFrame()).toBeNull();
});

test("a failed load can be tried again", async () => {
  routes[FILE] = () => ({ status: 500, data: { error: "Storage is down." } });
  const user = await openViewer();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Storage is down.",
  );
  serveFile("application/pdf");
  await user.click(screen.getByRole("button", { name: "Try again" }));
  await findFrame();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("a failed download says why and keeps the document open", async () => {
  const user = await openViewer();
  await findFrame();
  routes[FILE] = () => ({ status: 429, data: { error: "Too many requests." } });
  await user.click(screen.getByRole("button", { name: "Download" }));
  expect(await screen.findByText("Too many requests.")).toBeInTheDocument();
  expect(queryFrame()).toBeInTheDocument();
});

test("Escape closes the viewer and focus returns to what opened it", async () => {
  const user = await openViewer();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Open" })).toHaveFocus(),
  );
});

describe("on a wide screen", () => {
  beforeEach(() => setScreen({ isWide: true }));

  test("the document opens beside the page, which stays usable", async () => {
    const user = await openViewer();
    const column = screen.getByRole("region", { name: "report.pdf" });
    expect(column).toHaveTextContent("Cited passage, page 4Revenue grew.");
    expect(await findFrame()).toHaveAttribute(
      "src",
      "https://bucket.test/1#page=4&navpanes=0",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // A dialog would hide this button from the reader
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(column).toBeInTheDocument();
  });

  test("Close and Escape both give the focus back", async () => {
    const user = await openViewer();
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(
      screen.queryByRole("region", { name: "report.pdf" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open" })).toHaveFocus();

    await user.keyboard("{Enter}");
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(
      screen.queryByRole("region", { name: "report.pdf" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open" })).toHaveFocus();
  });
});
