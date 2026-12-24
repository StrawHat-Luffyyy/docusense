import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster } from "sonner";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import DashboardPage from "@/app/(app)/(dashboard)/dashboard/page";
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

  test("a failed document can be retried by any member", async () => {
    auth.orgRole = "org:member";
    serveDocuments(
      makeDocument({ status: "FAILED", processingError: "Try again." }),
    );
    let accept = () => {};
    routes["POST /api/documents/doc-1/process"] = () =>
      new Promise((resolve) => {
        accept = () => {
          serveDocuments(makeDocument({ status: "PROCESSING" }));
          resolve({ status: 202 });
        };
      });
    const { user } = renderDashboard();
    const button = await screen.findByRole("button", {
      name: "Retry report.pdf",
    });
    await user.click(button);
    expect(button).toBeDisabled();
    await waitFor(() => {
      accept();
      expect(screen.getByText("Reading")).toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: /^Retry/ })).toBeNull();
  });

  test("a stuck upload can be retried, and says when the file is missing", async () => {
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    serveDocuments(makeDocument({ status: "PENDING", createdAt: hourAgo }));
    routes["POST /api/documents/doc-1/process"] = () => ({
      status: 400,
      data: { error: "Please upload it again.", code: "FILE_MISSING" },
    });
    const { user } = renderDashboard();
    await screen.findByText(/The upload did not finish/);
    await user.click(screen.getByRole("button", { name: "Retry report.pdf" }));
    expect(
      await screen.findByText("report.pdf: Please upload it again."),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Retry report.pdf" }),
      ).toBeEnabled(),
    );
  });

  test.each(["PROCESSING", "INDEXED", "PENDING"] as const)(
    "a document that is %s has no retry",
    async (status) => {
      serveDocuments(makeDocument({ status }));
      renderDashboard();
      await screen.findByText("report.pdf");
      expect(screen.queryByRole("button", { name: /^Retry/ })).toBeNull();
    },
  );

  test("a Word file shows its type and no pages", async () => {
    serveDocuments(
      makeDocument({
        filename: "notes.docx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        pageCount: null,
      }),
    );
    renderDashboard();
    const card = (await screen.findByText("notes.docx")).closest("li")!;
    expect(within(card).getByText("Word")).toBeInTheDocument();
    expect(card).not.toHaveTextContent(/null|\dp\b/);
  });

  test("members can open a document, but not one without a file yet", async () => {
    auth.orgRole = "org:member";
    serveDocuments(
      makeDocument(),
      makeDocument({ id: "doc-2", filename: "new.pdf", status: "PENDING" }),
    );
    const { user } = renderDashboard();
    await user.click(
      await screen.findByRole("button", { name: "Open report.pdf" }),
    );
    expect(
      screen.getByRole("dialog", { name: "report.pdf" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open new.pdf" })).toBeNull();
  });

  test.each(["org:admin", "org:owner"])(
    "%s can share and delete",
    async (role) => {
      auth.orgRole = role;
      renderDashboard();
      await screen.findByText("report.pdf");
      expect(
        screen.getByRole("button", { name: "Share report.pdf" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Delete report.pdf" }),
      ).toBeInTheDocument();
    },
  );

  test("members can upload but not share or delete", async () => {
    auth.orgRole = "org:member";
    renderDashboard();
    await screen.findByText("report.pdf");
    expect(screen.queryByRole("button", { name: /^Share/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Delete/ })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Add documents" }),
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
