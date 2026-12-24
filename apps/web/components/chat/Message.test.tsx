import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { Message } from "@/components/chat/Message";
import { DocumentViewerProvider } from "@/components/viewer/DocumentViewer";
import { fakeApi } from "@/test/fakeApi";
import type { ChatMessage, Citation } from "@/lib/types";

const citation: Citation = {
  documentId: "d1",
  documentName: "report.pdf",
  pageNumber: 4,
  chunkIndex: 0,
  chunkId: "c1",
  contentPreview: "Revenue grew.",
  score: 0.91,
};

const answer = (patch: Partial<ChatMessage>): ChatMessage => ({
  id: "m1",
  role: "assistant",
  content: "",
  status: "done",
  ...patch,
});

test("numbers with a source become buttons that open the document", async () => {
  fakeApi({ "GET /api/documents/d1/file": () => new Promise(() => {}) });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DocumentViewerProvider>
        <Message
          message={answer({
            content: "It grew [1], see [7].",
            citations: [citation],
          })}
        />
      </DocumentViewerProvider>
    </QueryClientProvider>,
  );
  expect(screen.getByText(/see \[7\]/)).toBeInTheDocument();
  const source = screen.getByRole("button", { name: "Source 1: report.pdf" });
  await userEvent.click(source);
  const dialog = screen.getByRole("dialog", { name: "report.pdf" });
  expect(dialog).toHaveTextContent("Cited passage, page 4");
  expect(dialog).toHaveTextContent("Revenue grew.");
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await waitFor(() => expect(source).toHaveFocus());
});

test("an interrupted answer says so and offers a retry", async () => {
  const onRetry = vi.fn();
  render(
    <Message
      message={answer({ content: "Half", status: "interrupted" })}
      onRetry={onRetry}
    />,
  );
  expect(screen.getByRole("alert")).toHaveTextContent("incomplete");
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(onRetry).toHaveBeenCalled();
});

test("a failed answer shows its error instead of the typing dots", () => {
  render(
    <Message
      message={answer({
        status: "error",
        error: { message: "Limit reached", canRetry: false },
      })}
      onRetry={() => {}}
    />,
  );
  expect(screen.getByRole("alert")).toHaveTextContent("Limit reached");
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

test("a hostile answer stays plain text and loads nothing", () => {
  const hostile = [
    "![x](https://evil.example/?q=secret)",
    '<img src="https://evil.example/a.png" onerror="alert(1)">',
    "<script>alert(1)</script>",
    "[click](javascript:alert(1))",
    "https://evil.example/login",
    "[0] [-1] [99999999999999999999] [1e3] [__proto__] [constructor]",
  ].join("\n");
  const { container } = render(
    <DocumentViewerProvider>
      <Message
        message={answer({
          content: hostile,
          citations: [
            {
              ...citation,
              documentName: '<img src="https://evil.example/b.png">.pdf',
            },
          ],
        })}
      />
    </DocumentViewerProvider>,
  );
  expect(container).toHaveTextContent(hostile.replaceAll("\n", " "));
  expect(container.querySelector("img, script, a, iframe")).toBeNull();
});
