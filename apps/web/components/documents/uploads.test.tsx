import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axios, { AxiosError, type AxiosRequestConfig } from "axios";
import { Toaster } from "sonner";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import DashboardPage from "@/app/(app)/(dashboard)/dashboard/page";
import { emptyAnalytics, fakeApi, makeDocument } from "@/test/fakeApi";
import type { DocumentItem } from "@/lib/types";

const DOCX =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const auth = vi.hoisted(() => ({ orgId: "org_a", orgRole: "org:member" }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => auth }));

let routes: ReturnType<typeof fakeApi>;
/** What the server has. `upload/init` adds a document for each file. */
let documents: DocumentItem[];
let inits: { filename: string; contentType: string; sizeBytes: number }[];
/** Transfers to storage that the test moves forward by hand, by file name. */
let transfers: Map<string, Transfer>;
interface Transfer {
  url: string;
  body: unknown;
  config: AxiosRequestConfig;
  finish: () => void;
  fail: (status?: number) => void;
}

const idOf = (filename: string) =>
  documents.find((doc) => doc.filename === filename)!.id;
const setDocument = (filename: string, patch: Partial<DocumentItem>) => {
  documents = documents.map((doc) =>
    doc.filename === filename ? { ...doc, ...patch } : doc,
  );
};

beforeEach(() => {
  Object.assign(auth, { orgId: "org_a" });
  documents = [];
  inits = [];
  transfers = new Map();
  routes = fakeApi({
    "GET /api/analytics": () => ({ data: emptyAnalytics }),
    "GET /api/documents": () => ({ data: { documents } }),
    "POST /api/documents/upload/init": ({ data }) => {
      const body = JSON.parse(data);
      inits.push(body);
      const id = `doc-${inits.length}`;
      documents = [
        ...documents,
        makeDocument({ id, filename: body.filename, status: "PENDING" }),
      ];
      routes[`POST /api/documents/${id}/process`] = () => {
        setDocument(body.filename, { status: "PROCESSING" });
        return { status: 202 };
      };
      return {
        data: { documentId: id, uploadUrl: `https://storage.test/${id}` },
      };
    },
  });
  vi.spyOn(axios, "put").mockImplementation(
    (url, body, config) =>
      new Promise((resolve, reject) => {
        config!.signal!.addEventListener!("abort", () =>
          reject(new AxiosError("canceled", "ERR_CANCELED")),
        );
        transfers.set((body as File).name, {
          url,
          body,
          config: config!,
          finish: () => resolve({}),
          fail: (status) =>
            reject(
              new AxiosError(
                "failed",
                "ERR",
                undefined,
                undefined,
                status ? ({ status, data: "<Error/>" } as never) : undefined,
              ),
            ),
        });
      }),
  );
});
afterEach(() => vi.useRealTimers());

const file = (name: string, type = "application/pdf") =>
  new File(["content"], name, { type });
const files = (count: number) =>
  Array.from({ length: count }, (_, i) => file(`file-${i + 1}.pdf`));

async function openDialog() {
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
  // Tests of rejected files must get past the picker's own filter
  const user = userEvent.setup({ applyAccept: false });
  await user.click(screen.getByRole("button", { name: "Add documents" }));
  return {
    user,
    rerender: () => rerender(ui()),
    add: (...added: File[]) =>
      user.upload(screen.getByLabelText("Files to upload"), added),
  };
}

const row = (name: string) =>
  within(screen.getByRole("region", { name: "Uploads" }))
    .getByText(name)
    .closest("li")!;
const button = (name: string) => screen.getByRole("button", { name });
const transferOf = (name: string) =>
  waitFor(() => {
    const transfer = transfers.get(name);
    expect(transfer).toBeDefined();
    return transfer!;
  });

describe("several files", () => {
  test("three at a time, each with its own progress, status and result", async () => {
    const { add } = await openDialog();
    await add(...files(5));

    await waitFor(() => expect(transfers.size).toBe(3));
    expect(row("file-4.pdf")).toHaveTextContent("Waiting for its turn");
    expect(inits).toHaveLength(3);

    const progress = (name: string, loaded: number) =>
      act(() =>
        transfers.get(name)!.config.onUploadProgress!({
          loaded,
          total: 100,
          bytes: loaded,
          lengthComputable: true,
        }),
      );
    progress("file-1.pdf", 40);
    progress("file-2.pdf", 75);
    for (const [name, value] of [
      ["file-1.pdf", "40"],
      ["file-2.pdf", "75"],
      ["file-3.pdf", "0"],
    ]) {
      expect(
        screen.getByRole("progressbar", { name: `Upload progress of ${name}` }),
      ).toHaveAttribute("aria-valuenow", value);
    }

    // A bad file makes room for the next one, like a good one does
    transfers.get("file-1.pdf")!.fail(403);
    await transferOf("file-4.pdf");
    expect(row("file-1.pdf")).toHaveTextContent("The upload failed");
    transfers.get("file-2.pdf")!.finish();
    await transferOf("file-5.pdf");
    await waitFor(() =>
      expect(row("file-2.pdf")).toHaveTextContent("Reading and indexing"),
    );

    setDocument("file-2.pdf", { status: "INDEXED" });
    await waitFor(
      () => expect(row("file-2.pdf")).toHaveTextContent("Ready for questions"),
      { timeout: 5000 },
    );
    expect(row("file-3.pdf")).toHaveTextContent("Uploading, 0%");
    expect(screen.getByRole("status")).toHaveTextContent(
      "1 of 5 ready, 1 failed",
    );
  }, 15_000);

  test("refuses more than ten at once", async () => {
    const { add } = await openDialog();
    await add(...files(11));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You can add up to 10 files at once. You chose 11.",
    );
    expect(inits).toHaveLength(0);

    await add(...files(10));
    await waitFor(() => expect(transfers.size).toBe(3));
    expect(screen.queryByRole("alert")).toBeNull();
    await add(file("one-more.pdf"));
    expect(await screen.findByRole("alert")).toHaveTextContent("10 still are");
  });

  test("uploads the good files and names the bad ones", async () => {
    const { add } = await openDialog();
    const big = file("big.pdf");
    Object.defineProperty(big, "size", { value: 60 * 1024 * 1024 });
    await add(
      file("good.pdf"),
      file("photo.png", "image/png"),
      file("old.doc", "application/msword"),
      big,
      new File([], "empty.txt", { type: "text/plain" }),
    );
    const alert = await screen.findByRole("alert");
    for (const message of [
      "photo.png is not supported. Choose PDF, Word (.docx) or text (.txt) files.",
      "old.doc is not supported.",
      "big.pdf is 60 MB. The limit is 50 MB.",
      "empty.txt is empty.",
    ]) {
      expect(alert).toHaveTextContent(message);
    }
    await transferOf("good.pdf");
    expect(inits.map((init) => init.filename)).toEqual(["good.pdf"]);
  });

  test("declares the right type, also when the browser knows none", async () => {
    const { add } = await openDialog();
    await add(file("a.DOCX", ""), file("b.txt", ""), file("c.pdf", ""));
    await waitFor(() => expect(transfers.size).toBe(3));
    expect(inits.map((init) => init.contentType)).toEqual([
      DOCX,
      "text/plain",
      "application/pdf",
    ]);
    // Storage only accepts the type that was declared
    expect(transfers.get("a.DOCX")!.config.headers).toEqual({
      "Content-Type": DOCX,
    });
  });
});

describe("cancel", () => {
  test("stops one file, starts the next and can be undone with the keyboard", async () => {
    const { add, user } = await openDialog();
    await add(...files(4));
    await waitFor(() => expect(transfers.size).toBe(3));
    const first = transfers.get("file-1.pdf")!;

    button("Cancel file-1.pdf").focus();
    await user.keyboard("{Enter}");
    expect(first.config.signal!.aborted).toBe(true);
    expect(row("file-1.pdf")).toHaveTextContent("Cancelled");
    expect(transfers.get("file-2.pdf")!.config.signal!.aborted).toBe(false);
    await transferOf("file-4.pdf");

    transfers.delete("file-1.pdf");
    expect(button("Retry file-1.pdf")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(row("file-1.pdf")).toHaveTextContent("Waiting for its turn");
    transfers.get("file-2.pdf")!.finish();
    // The same document and link, so nothing is left behind
    expect((await transferOf("file-1.pdf")).url).toBe(first.url);
    expect(inits).toHaveLength(4);
  });

  test("a waiting file never starts", async () => {
    const { add, user } = await openDialog();
    await add(...files(4));
    await waitFor(() => expect(transfers.size).toBe(3));
    await user.click(button("Cancel file-4.pdf"));
    transfers.get("file-1.pdf")!.finish();
    await waitFor(() =>
      expect(row("file-1.pdf")).toHaveTextContent("Reading and indexing"),
    );
    expect(inits).toHaveLength(3);
  });
});

describe("retry", () => {
  test("asks for a new link when storage refused the old one", async () => {
    const { add, user } = await openDialog();
    await add(file("a.pdf"));
    (await transferOf("a.pdf")).fail(403);
    await waitFor(() =>
      expect(row("a.pdf")).toHaveTextContent("The upload failed"),
    );
    transfers.clear();
    await user.click(button("Retry a.pdf"));
    expect((await transferOf("a.pdf")).url).toBe("https://storage.test/doc-2");
  });

  test("does not send the file again when only the start failed", async () => {
    const { add, user } = await openDialog();
    await add(file("a.pdf"));
    const transfer = await transferOf("a.pdf");
    const path = `POST /api/documents/${idOf("a.pdf")}/process`;
    const accept = routes[path];
    routes[path] = () => ({ status: 503, data: { error: "Service is busy." } });
    transfer.finish();
    await waitFor(() =>
      expect(row("a.pdf")).toHaveTextContent("Service is busy."),
    );

    routes[path] = accept;
    await user.click(button("Retry a.pdf"));
    await waitFor(() =>
      expect(row("a.pdf")).toHaveTextContent("Reading and indexing"),
    );
    expect(axios.put).toHaveBeenCalledTimes(1);
    expect(inits).toHaveLength(1);
  });

  test("starts processing again, and forgets the old failure at once", async () => {
    const { add, user } = await openDialog();
    await add(file("a.pdf"));
    const transfer = await transferOf("a.pdf");
    const path = `POST /api/documents/${idOf("a.pdf")}/process`;
    const accept = routes[path];
    routes[path] = () => {
      setDocument("a.pdf", {
        status: "FAILED",
        processingError: "The file is password protected.",
      });
      return { status: 202 };
    };
    transfer.finish();
    await waitFor(() =>
      expect(row("a.pdf")).toHaveTextContent("The file is password protected."),
    );
    // Closed or not, the result is announced once
    expect(
      await screen.findByText("a.pdf: The file is password protected."),
    ).toBeInTheDocument();

    routes[path] = accept;
    const dialog = screen.getByRole("dialog", { name: "Upload documents" });
    await user.click(
      within(dialog).getByRole("button", { name: "Retry a.pdf" }),
    );
    await waitFor(() =>
      expect(row("a.pdf")).toHaveTextContent("Reading and indexing"),
    );
    expect(axios.put).toHaveBeenCalledTimes(1);
  });

  test("uploads the file again when the server does not have it", async () => {
    const { add, user } = await openDialog();
    await add(file("a.pdf"));
    const transfer = await transferOf("a.pdf");
    routes[`POST /api/documents/${idOf("a.pdf")}/process`] = () => ({
      status: 400,
      data: { error: "Please upload it again.", code: "FILE_MISSING" },
    });
    transfer.finish();
    await waitFor(() =>
      expect(row("a.pdf")).toHaveTextContent("Please upload it again."),
    );
    transfers.clear();
    await user.click(button("Retry a.pdf"));
    await transferOf("a.pdf");
  });

  test("starts over when the document was deleted", async () => {
    const { add, user } = await openDialog();
    await add(file("a.pdf"));
    const transfer = await transferOf("a.pdf");
    const id = idOf("a.pdf");
    const path = `POST /api/documents/${id}/process`;
    routes[path] = () => {
      documents = [];
      return { status: 202 };
    };
    transfer.finish();
    await waitFor(() =>
      expect(row("a.pdf")).toHaveTextContent("This document was deleted."),
    );
    routes[path] = () => ({
      status: 404,
      data: { error: "Document not found", code: "NOT_FOUND" },
    });
    transfers.clear();
    await user.click(button("Retry a.pdf"));
    expect((await transferOf("a.pdf")).url).toBe("https://storage.test/doc-2");
  });
});

test("waits as long as the server asks after a 429", async () => {
  await openDialog();
  const init = routes["POST /api/documents/upload/init"];
  let calls = 0;
  routes["POST /api/documents/upload/init"] = () => {
    calls++;
    return {
      status: 429,
      data: { error: "Slow down", code: "RATE_LIMITED", retryAfter: 20 },
    };
  };
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fireEvent.change(screen.getByLabelText("Files to upload"), {
    target: { files: [file("a.pdf")] },
  });
  await waitFor(() =>
    expect(row("a.pdf")).toHaveTextContent("after 20 seconds"),
  );
  routes["POST /api/documents/upload/init"] = init;
  await act(() => vi.advanceTimersByTimeAsync(17_000));
  expect(calls).toBe(1);
  expect(inits).toHaveLength(0);
  await act(() => vi.advanceTimersByTimeAsync(4_000));
  await transferOf("a.pdf");
  expect(inits).toHaveLength(1);
});

test("says so at once when the monthly document limit is reached", async () => {
  await openDialog();
  let calls = 0;
  routes["POST /api/documents/upload/init"] = () => {
    calls++;
    return {
      status: 429,
      data: { error: "All 50 documents are used", code: "DOCUMENT_LIMIT" },
    };
  };
  fireEvent.change(screen.getByLabelText("Files to upload"), {
    target: { files: [file("a.pdf")] },
  });
  await waitFor(() =>
    expect(row("a.pdf")).toHaveTextContent("All 50 documents are used"),
  );
  expect(calls).toBe(1);
});

describe("leaving", () => {
  test("closing the dialog keeps uploading and shows one summary", async () => {
    const { add, user } = await openDialog();
    await add(file("a.pdf"), file("b.pdf"));
    await waitFor(() => expect(transfers.size).toBe(2));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(transfers.get("a.pdf")!.config.signal!.aborted).toBe(false);

    for (const name of ["a.pdf", "b.pdf"]) {
      routes[`POST /api/documents/${idOf(name)}/process`] = () => {
        setDocument(name, { status: "INDEXED" });
        return { status: 202 };
      };
      transfers.get(name)!.finish();
    }
    expect(
      await screen.findByText("2 files are ready for questions."),
    ).toBeInTheDocument();

    await user.click(button("Add documents"));
    expect(row("a.pdf")).toHaveTextContent("Ready for questions");
    await user.click(button("Clear finished"));
    expect(screen.queryByRole("region", { name: "Uploads" })).toBeNull();
  });

  test("switching organization cancels everything", async () => {
    const { add, rerender } = await openDialog();
    await add(...files(5));
    await waitFor(() => expect(transfers.size).toBe(3));
    auth.orgId = "org_b";
    documents = [];
    rerender();
    for (const { config } of transfers.values()) {
      expect(config.signal!.aborted).toBe(true);
    }
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(inits).toHaveLength(3);
    expect(screen.queryByText("file-1.pdf")).toBeNull();
  });
});
