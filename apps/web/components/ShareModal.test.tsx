import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import ShareModal from "@/components/ShareModal";
import { fakeApi, makeDocument } from "@/test/fakeApi";

test("turning sharing on reveals the link, and Copy puts it on the clipboard", async () => {
  const share = { isPublic: true, sharingToken: "abc" };
  fakeApi({
    "PATCH /api/documents/doc-1/share": () => ({ data: { document: share } }),
  });
  const onShareChange = vi.fn();
  const user = userEvent.setup();
  render(
    <ShareModal
      document={makeDocument()}
      onClose={() => {}}
      onShareChange={onShareChange}
    />,
  );

  const toggle = screen.getByRole("switch", { name: "Public Access" });
  expect(toggle).not.toBeChecked();
  await user.click(toggle);
  expect(toggle).toBeChecked();
  expect(onShareChange).toHaveBeenCalledWith(share);

  const link = `${window.location.origin}/shared/abc`;
  expect(screen.getByLabelText("Public Link")).toHaveValue(link);
  await user.click(screen.getByRole("button", { name: "Copy" }));
  expect(await navigator.clipboard.readText()).toBe(link);
  expect(screen.getByRole("button", { name: "Copied!" })).toBeInTheDocument();
});
