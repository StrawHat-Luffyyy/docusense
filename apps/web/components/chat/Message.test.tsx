import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { Message } from "@/components/chat/Message";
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

test("numbers with a source become buttons that open its details", async () => {
  render(
    <Message
      message={answer({ content: "It grew [1], see [7].", citations: [citation] })}
    />,
  );
  expect(screen.getByText(/see \[7\]/)).toBeInTheDocument();
  await userEvent.click(
    screen.getByRole("button", { name: "Source 1: report.pdf" }),
  );
  expect(screen.getByRole("dialog")).toHaveTextContent("Revenue grew.");
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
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
