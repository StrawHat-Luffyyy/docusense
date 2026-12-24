import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import SharedDocumentPage from "@/app/(app)/shared/[token]/page";

vi.mock("next/navigation", () => ({ useParams: () => ({ token: "abc" }) }));

const DETAILS = "http://localhost:4000/api/public/documents/abc";
const FILE = `${DETAILS}/file`;

const sharedDoc = {
  filename: "report.pdf",
  status: "INDEXED",
  pageCount: 3,
  chunkCount: 9,
  sharedAt: "2026-12-01T10:00:00Z",
  sizeBytes: 2048,
  mimeType: "application/pdf",
  createdAt: "2026-12-01T10:00:00Z",
  updatedAt: "2026-12-01T10:00:00Z",
  indexedAt: null,
  workspaceName: "Acme",
  includesFile: true,
};

const fetchMock = vi.fn();

function serve(replies: Record<string, [number, unknown]>) {
  fetchMock.mockImplementation(async (url: string) => {
    const [status, body] = replies[url];
    return new Response(JSON.stringify(body), { status });
  });
}

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SharedDocumentPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});
afterEach(() => vi.unstubAllGlobals());

test("shows the file to a visitor without an account", async () => {
  serve({
    [DETAILS]: [200, { document: sharedDoc }],
    [FILE]: [
      200,
      { url: "https://bucket.test/1", mimeType: "application/pdf" },
    ],
  });
  renderPage();
  await screen.findByRole("heading", { name: "report.pdf" });
  await waitFor(() =>
    expect(document.querySelector("iframe")).toHaveAttribute(
      "src",
      "https://bucket.test/1#navpanes=0",
    ),
  );
  for (const [, init] of fetchMock.mock.calls) {
    expect(init.headers).toBeUndefined(); // no session is sent
  }
});

test.each([false, undefined])(
  "shows only details when includesFile is %s, and never asks for the file",
  async (includesFile) => {
    serve({ [DETAILS]: [200, { document: { ...sharedDoc, includesFile } }] });
    renderPage();
    expect(await screen.findByText("Acme")).toBeInTheDocument();
    expect(document.querySelector("iframe")).toBeNull();
    expect(screen.queryByRole("button", { name: "Download" })).toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();
  },
);

test("a file that stopped being shared says so and keeps the details", async () => {
  serve({
    [DETAILS]: [200, { document: sharedDoc }],
    [FILE]: [404, { error: "This file is no longer shared" }],
  });
  renderPage();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "This file is no longer shared",
  );
  expect(screen.getByText("Acme")).toBeInTheDocument();
});

test("a link that was turned off shows no document", async () => {
  serve({ [DETAILS]: [404, { error: "Shared document not found" }] });
  renderPage();
  expect(
    await screen.findByText(
      "This link is not valid, or sharing was turned off.",
    ),
  ).toBeInTheDocument();
});

test("a text file is named as such and has no pages", async () => {
  serve({
    [DETAILS]: [
      200,
      {
        document: {
          ...sharedDoc,
          mimeType: "text/plain",
          pageCount: null,
          includesFile: false,
        },
      },
    ],
  });
  renderPage();
  expect(await screen.findByText("Text file")).toBeInTheDocument();
  expect(screen.queryByText("Pages")).not.toBeInTheDocument();
});

test("shows any file name as plain text", async () => {
  const filename = 'Übersicht रिपोर्ट <img src=x onerror="alert(1)">.pdf';
  serve({
    [DETAILS]: [
      200,
      { document: { ...sharedDoc, filename, includesFile: false } },
    ],
  });
  renderPage();
  expect(screen.getByRole("status")).toHaveTextContent("Loading");
  await screen.findByRole("heading", { name: filename });
  expect(document.querySelector("img")).toBeNull();
});
