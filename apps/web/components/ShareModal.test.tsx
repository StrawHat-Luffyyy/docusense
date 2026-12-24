import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import ShareModal from "@/components/ShareModal";
import { fakeApi, makeDocument } from "@/test/fakeApi";

test("turning sharing on reveals the link, and Copy puts it on the clipboard", async () => {
  const share = {
    isPublic: true,
    sharingToken: "abc",
    shareIncludesFile: true,
  };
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

  // It renders outside the dashboard, whose colours are always the dark ones
  expect(screen.getByRole("dialog").closest(".dark")).not.toBeNull();
  const toggle = screen.getByRole("switch", { name: "Public Access" });
  expect(toggle).not.toBeChecked();
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "lets anyone open and download it",
  );
  await user.click(toggle);
  expect(toggle).toBeChecked();
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "Anyone with the link can open and download this document",
  );
  expect(onShareChange).toHaveBeenCalledWith(share);

  const link = `${window.location.origin}/shared/abc`;
  expect(screen.getByLabelText("Public Link")).toHaveValue(link);
  await user.click(screen.getByRole("button", { name: "Copy" }));
  expect(await navigator.clipboard.readText()).toBe(link);
  expect(screen.getByRole("button", { name: "Copied!" })).toBeInTheDocument();
});

test("a link from before files were shared says so, and shares the file only when asked", async () => {
  const sent: unknown[] = [];
  fakeApi({
    "PATCH /api/documents/doc-1/share": ({ data }) => {
      sent.push(JSON.parse(data));
      return {
        data: {
          document: {
            isPublic: true,
            sharingToken: "abc",
            shareIncludesFile: true,
          },
        },
      };
    },
  });
  const user = userEvent.setup();
  render(
    <ShareModal
      document={makeDocument({
        isPublic: true,
        sharingToken: "abc",
        shareIncludesFile: false,
      })}
      onClose={() => {}}
      onShareChange={() => {}}
    />,
  );
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("They can't open the file itself.");
  expect(sent).toEqual([]);

  await user.click(screen.getByRole("button", { name: "Also share the file" }));
  expect(sent).toEqual([{ isPublic: true }]);
  expect(dialog).toHaveTextContent("can open and download this document");
  expect(dialog).toHaveTextContent("up to 5 more minutes");
  expect(screen.queryByRole("button", { name: /Also share/ })).toBeNull();
  expect(screen.getByLabelText("Public Link")).toHaveValue(
    `${window.location.origin}/shared/abc`,
  );
});
