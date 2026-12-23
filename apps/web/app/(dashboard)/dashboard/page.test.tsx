import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axios from "axios";
import { Toaster } from "sonner";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import DashboardPage from "@/app/(dashboard)/dashboard/page";
import { emptyAnalytics, fakeApi, makeDocument } from "@/test/fakeApi";

const auth = vi.hoisted(() => ({ orgId: "org_a", orgRole: "org:admin" }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => auth }));

let routes: ReturnType<typeof fakeApi>;

function serveDocuments(...documents: ReturnType<typeof makeDocument>[]) {
  routes["GET /api/documents"] = () => ({ data: { documents } });
}

function renderDashboard() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const ui = () => (
    <QueryClientProvider client={client}>
      <DashboardPage />
      <Toaster />
    </QueryClientProvider>
  );
  const { rerender } = render(ui());
  return { user: userEvent.setup(), rerender: () => rerender(ui()) };
}

beforeEach(() => {
  Object.assign(auth, { orgId: "org_a", orgRole: "org:admin" });
  routes = fakeApi({ "GET /api/analytics": () => ({ data: emptyAnalytics }) });
  serveDocuments(makeDocument());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("switching organization drops the old documents, chat and running answer", async () => {
  const fetchMock = vi.fn(() => new Promise(() => {}));
  vi.stubGlobal("fetch", fetchMock);
  serveDocuments(makeDocument({ filename: "secret-a.pdf" }));
  const { user, rerender } = renderDashboard();
  await screen.findByText("secret-a.pdf");
  await user.type(screen.getByLabelText("Your question"), "What is A?{Enter}");
  expect(screen.getByText("What is A?")).toBeInTheDocument();

  // The new workspace's answer is still on its way
  let answer = () => {};
  routes["GET /api/documents"] = () =>
    new Promise((resolve) => {
      answer = () =>
        resolve({
          data: { documents: [makeDocument({ filename: "b.pdf" })] },
        });
    });
  auth.orgId = "org_b";
  rerender();

  expect(screen.queryByText("secret-a.pdf")).not.toBeInTheDocument();
  expect(screen.queryByText("What is A?")).not.toBeInTheDocument();
  const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(init.signal?.aborted).toBe(true);

  await waitFor(() => {
    answer();
    expect(screen.getByText("b.pdf")).toBeInTheDocument();
  });
  expect(screen.queryByText("secret-a.pdf")).not.toBeInTheDocument();

  // Coming back must ask the server again instead of showing kept data
  routes["GET /api/documents"] = () => new Promise(() => {});
  auth.orgId = "org_a";
  rerender();
  expect(screen.queryByText("secret-a.pdf")).not.toBeInTheDocument();
  expect(screen.queryByText("b.pdf")).not.toBeInTheDocument();
});

describe("document list", () => {
  test("a failed load is shown and can be retried", async () => {
    routes["GET /api/documents"] = () => ({
      status: 500,
      data: { error: "Database is down" },
    });
    const { user } = renderDashboard();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Database is down");
    expect(screen.queryByText(/No documents/)).not.toBeInTheDocument();

    serveDocuments(makeDocument());
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    await screen.findByText("report.pdf");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("a failed document shows the reason", async () => {
    serveDocuments(
      makeDocument({ status: "FAILED", processingError: "No text found." }),
    );
    renderDashboard();
    expect(await screen.findByText("No text found.")).toBeInTheDocument();
  });

  test.each(["org:admin", "org:owner"])("%s can share and delete", async (role) => {
    auth.orgRole = role;
    renderDashboard();
    await screen.findByText("report.pdf");
    expect(
      screen.getByRole("button", { name: "Share report.pdf" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Delete report.pdf" }),
    ).toBeInTheDocument();
  });

  test("members can upload but not share or delete", async () => {
    auth.orgRole = "org:member";
    renderDashboard();
    await screen.findByText("report.pdf");
    expect(screen.queryByRole("button", { name: /^Share/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Delete/ })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Add a document" }),
    ).toBeInTheDocument();
  });
});

describe("deleting", () => {
  test("removes the document after confirming", async () => {
    routes["DELETE /api/documents/doc-1"] = () => {
      serveDocuments();
      return {};
    };
    const { user } = renderDashboard();
    await user.click(
      await screen.findByRole("button", { name: "Delete report.pdf" }),
    );
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(screen.queryByText("report.pdf")).not.toBeInTheDocument(),
    );
  });

  test("a failed delete keeps the document and says why", async () => {
    routes["DELETE /api/documents/doc-1"] = () => ({
      status: 403,
      data: { error: "Only admins can delete." },
    });
    const { user } = renderDashboard();
    await user.click(
      await screen.findByRole("button", { name: "Delete report.pdf" }),
    );
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Only admins can delete.")).toBeVisible();
    expect(screen.getByText("report.pdf")).toBeInTheDocument();
  });

  test("Escape closes the dialog and focus returns to the button", async () => {
    const { user } = renderDashboard();
    const button = await screen.findByRole("button", {
      name: "Delete report.pdf",
    });
    await user.click(button);
    expect(
      screen.getByRole("dialog", { name: "Delete document?" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(button).toHaveFocus());
  });
});

describe("uploading", () => {
  const pdf = new File(["%PDF"], "new.pdf", { type: "application/pdf" });

  async function openDialog() {
    const { user } = renderDashboard();
    await user.click(screen.getByRole("button", { name: "Add a document" }));
    return {
      input: screen.getByLabelText<HTMLInputElement>("PDF file"),
      // Tests of rejected files must get past the picker's own filter
      user: userEvent.setup({ applyAccept: false }),
    };
  }

  /** Storage upload that the test moves forward by hand. */
  function holdStorage() {
    let finish = () => {};
    const put = vi
      .spyOn(axios, "put")
      .mockImplementation(
        () => new Promise((resolve) => (finish = () => resolve({}))),
      );
    routes["POST /api/documents/upload/init"] = () => ({
      data: { uploadUrl: "https://storage.test/x", documentId: "doc-2" },
    });
    routes["POST /api/documents/doc-2/process"] = () => ({ status: 202 });
    return { put, finish: () => finish() };
  }

  test("shows the real percentage, then the real status until indexed", async () => {
    const newDoc = { id: "doc-2", filename: "new.pdf" };
    const { put, finish } = holdStorage();
    const { input, user } = await openDialog();
    await user.upload(input, pdf);

    await waitFor(() => expect(put).toHaveBeenCalled());
    const [url, body, config] = put.mock.calls[0];
    expect([url, body]).toEqual(["https://storage.test/x", pdf]);
    act(() =>
      config!.onUploadProgress!({
        loaded: 40,
        total: 100,
        bytes: 40,
        lengthComputable: true,
      }),
    );
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "40",
    );

    serveDocuments(makeDocument({ ...newDoc, status: "PROCESSING" }));
    finish();
    expect(
      await screen.findByText("Processing document..."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Document ready")).not.toBeInTheDocument();

    serveDocuments(makeDocument({ ...newDoc, status: "INDEXED" }));
    expect(
      await screen.findByText("Document ready", {}, { timeout: 5000 }),
    ).toBeInTheDocument();
  }, 10_000);

  test("a document the server could not process ends as a failure", async () => {
    const { finish, put } = holdStorage();
    const { input, user } = await openDialog();
    await user.upload(input, pdf);
    await waitFor(() => expect(put).toHaveBeenCalled());
    serveDocuments(
      makeDocument({
        id: "doc-2",
        filename: "new.pdf",
        status: "FAILED",
        processingError: "The file is password protected.",
      }),
    );
    finish();
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByText("Couldn't add new.pdf");
    expect(dialog).toHaveTextContent("The file is password protected.");
  });

  test("a failed request shows the server's reason", async () => {
    routes["POST /api/documents/upload/init"] = () => ({
      status: 429,
      data: { error: "Too many requests." },
    });
    const { input, user } = await openDialog();
    await user.upload(input, pdf);
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByText("Too many requests.");
  });

  test.each([
    [
      "a wrong type",
      new File(["x"], "notes.txt", { type: "text/plain" }),
      "notes.txt is not a PDF. Only PDF files are supported.",
    ],
    [
      "a file over the limit",
      Object.defineProperty(
        new File(["x"], "big.pdf", { type: "application/pdf" }),
        "size",
        { value: 60 * 1024 * 1024 },
      ),
      "big.pdf is 60 MB. The limit is 50 MB.",
    ],
    [
      "an empty file",
      new File([], "empty.pdf", { type: "application/pdf" }),
      "empty.pdf is empty.",
    ],
  ])("rejects %s with a message", async (_, file, message) => {
    const { input, user } = await openDialog();
    await user.upload(input, file);
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
  });
});
