import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { UsagePanel } from "@/components/documents/UsagePanel";
import { emptyAnalytics } from "@/test/fakeApi";

test("shows what is used of each monthly limit", () => {
  const usage = {
    queryCount: 12,
    queryLimit: 100,
    userQueryCount: 40,
    userQueryLimit: 100,
    processedCount: 3,
    documentLimit: 50,
  };
  render(<UsagePanel analytics={{ ...emptyAnalytics, usage }} />);
  const valueOf = (label: string) => screen.getByText(label).nextSibling;
  expect(valueOf("Workspace questions")).toHaveTextContent("12 / 100");
  expect(valueOf("Your questions, all workspaces")).toHaveTextContent(
    "40 / 100",
  );
  expect(valueOf("Documents processed")).toHaveTextContent("3 / 50");
});
