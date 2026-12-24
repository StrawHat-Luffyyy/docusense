import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { Citation } from "@/components/chat/Citation";
import type { Citation as CitationData } from "@/lib/types";

const viewer = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("@/components/viewer/DocumentViewer", () => ({
  useDocumentViewer: () => viewer,
}));

const citation: CitationData = {
  documentId: "d1",
  documentName: "report.pdf",
  pageNumber: 4,
  chunkIndex: 0,
  chunkId: "c1",
  contentPreview: "Revenue grew.",
  score: 0.91,
};

test("hovering shows the preview, and a click opens the cited page", async () => {
  render(<Citation citation={citation} number={1} variant="row" />);
  const button = screen.getByRole("button", { name: /report\.pdf/ });
  await userEvent.hover(button);
  expect(await screen.findByText("Revenue grew.")).toBeInTheDocument();
  expect(screen.getByText("91% match")).toBeInTheDocument();

  await userEvent.click(button);
  expect(viewer.open).toHaveBeenCalledExactlyOnceWith({
    documentId: "d1",
    filename: "report.pdf",
    page: 4,
    passage: "Revenue grew.",
  });
  expect(screen.queryByText("Revenue grew.")).not.toBeInTheDocument();
});

test("a preview that was on its way does not open after the click", async () => {
  render(<Citation citation={citation} number={1} variant="inline" />);
  await userEvent.click(screen.getByRole("button"));
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(screen.queryByText("Revenue grew.")).not.toBeInTheDocument();
});

test("the keyboard reaches the preview and the document", async () => {
  viewer.open.mockClear();
  render(<Citation citation={citation} number={1} variant="inline" />);
  await userEvent.tab();
  expect(await screen.findByText("Revenue grew.")).toBeInTheDocument();
  await userEvent.keyboard("{Enter}");
  expect(viewer.open).toHaveBeenCalledOnce();
});

test("a source without pages shows no page", () => {
  render(
    <Citation
      citation={{ ...citation, documentName: "notes.txt", pageNumber: null }}
      number={2}
      variant="row"
    />,
  );
  expect(screen.getByRole("button")).toHaveTextContent(/^2notes\.txt$/);
});

test.each(["inline", "row"] as const)(
  "a deleted document is named but cannot be opened (%s)",
  (variant) => {
    render(
      <Citation
        citation={{ ...citation, contentPreview: "", isDeleted: true }}
        number={1}
        variant={variant}
      />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByTitle("report.pdf was deleted")).toHaveTextContent(
      /deleted/,
    );
  },
);
