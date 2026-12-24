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
import { Toaster } from "sonner";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ChatPanel } from "@/components/chat/ChatPanel";
import type { SavedConversation } from "@/lib/types";
import { fakeApi, makeConversation, makeDocument } from "@/test/fakeApi";

const auth = vi.hoisted(() => ({ orgId: "org_a" }));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => auth }));

let routes: ReturnType<typeof fakeApi>;
/** Every request to the chat endpoint, with its stream for the test to feed. */
let asked: {
  body: Record<string, unknown>;
  signal: AbortSignal;
  push: (...events: unknown[]) => Promise<void>;
}[];

/** Makes the server know exactly these chats. */
function serveChats(...chats: SavedConversation[]) {
  for (const key of Object.keys(routes)) {
    if (key.startsWith("GET /api/conversations")) delete routes[key];
  }
  routes["GET /api/conversations"] = () => ({
    data: {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      conversations: chats.map(({ messages, ...summary }) => summary),
    },
  });
  for (const conversation of chats) {
    routes[`GET /api/conversations/${conversation.id}`] = () => ({
      data: { conversation },
    });
  }
}

function renderPanel() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const ui = () => (
    <QueryClientProvider client={client}>
      <ChatPanel key={auth.orgId} />
      <Toaster />
    </QueryClientProvider>
  );
  const { rerender, unmount } = render(ui());
  return {
    user: userEvent.setup(),
    unmount,
    rerender: () => rerender(ui()),
  };
}

type User = ReturnType<typeof userEvent.setup>;

const askQuestion = (user: User, question: string) =>
  user.type(screen.getByLabelText("Your question"), `${question}{Enter}`);

async function openList(user: User) {
  await user.click(screen.getByRole("button", { name: "Chats" }));
  return screen.findByRole("dialog", { name: "Saved chats" });
}

async function openChat(user: User, id: string) {
  const list = await openList(user);
  await user.click(
    await within(list).findByRole("button", {
      name: new RegExp(`^Title of ${id}`),
    }),
  );
}

beforeEach(() => {
  auth.orgId = "org_a";
  sessionStorage.clear();
  routes = fakeApi({});
  routes["GET /api/documents"] = () => ({
    data: {
      documents: [
        makeDocument({ id: "d1", filename: "one.pdf" }),
        makeDocument({ id: "d2", filename: "two.pdf" }),
        makeDocument({ id: "d3", filename: "busy.pdf", status: "PROCESSING" }),
      ],
    },
  });
  serveChats();
  asked = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      let stream!: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({
        start: (controller) => void (stream = controller),
      });
      const signal = init.signal!;
      signal.addEventListener("abort", () => stream.error(signal.reason));
      asked.push({
        body: JSON.parse(init.body as string),
        signal,
        push: (...events) =>
          act(async () => {
            for (const event of events) {
              const data =
                typeof event === "string" ? event : JSON.stringify(event);
              stream.enqueue(new TextEncoder().encode(`data: ${data}\n\n`));
            }
          }),
      });
      return new Response(body);
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("saved chats", () => {
  test("opens a chat and sends follow-ups to it", async () => {
    serveChats(makeConversation("c1"), makeConversation("c2"));
    const { user } = renderPanel();
    await openChat(user, "c2");

    expect(await screen.findByText("Answer in c2")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Title of c2" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await askQuestion(user, "More?");
    expect(asked[0].body).toEqual({
      message: "More?",
      conversationId: "c2",
      documentIds: [],
    });
  });

  test("a new chat shows up in the list once answered, and stays open", async () => {
    const { user } = renderPanel();
    await askQuestion(user, "First?");
    await asked[0].push({ conversationId: "c1" }, { text: "Because" });
    serveChats(makeConversation("c1", { title: "First?" }));
    await asked[0].push("[DONE]");

    expect(
      await screen.findByRole("heading", { name: "First?", level: 2 }),
    ).toBeInTheDocument();
    expect(screen.getByText("Because")).toBeInTheDocument();
    await askQuestion(user, "Second?");
    expect(asked[1].body.conversationId).toBe("c1");
  });

  test("New chat starts empty and without the old id", async () => {
    serveChats(makeConversation("c1"));
    const { user } = renderPanel();
    await openChat(user, "c1");
    await screen.findByText("Answer in c1");
    await user.click(screen.getByRole("button", { name: "New chat" }));

    expect(screen.queryByText("Answer in c1")).not.toBeInTheDocument();
    await askQuestion(user, "Fresh?");
    expect(asked[0].body).not.toHaveProperty("conversationId");
  });

  test("a refresh opens the same chat again", async () => {
    serveChats(makeConversation("c1"));
    const first = renderPanel();
    await openChat(first.user, "c1");
    await screen.findByText("Answer in c1");
    first.unmount();

    renderPanel();
    expect(await screen.findByText("Answer in c1")).toBeInTheDocument();
  });

  test("a chat that is gone says so and offers a new one", async () => {
    sessionStorage.setItem("docusense:chat:org_a", "c1");
    routes["GET /api/conversations/c1"] = () => ({
      status: 404,
      data: { error: "Conversation not found", code: "NOT_FOUND" },
    });
    const { user } = renderPanel();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "no longer available",
    );
    await user.click(screen.getByRole("button", { name: "Start a new chat" }));
    expect(screen.getByLabelText("Your question")).toBeInTheDocument();
  });

  test("a failed load can be retried", async () => {
    serveChats(makeConversation("c1"));
    const load = routes["GET /api/conversations/c1"];
    routes["GET /api/conversations/c1"] = () => ({ status: 500 });
    const { user } = renderPanel();
    await openChat(user, "c1");
    const alert = await screen.findByRole("alert");
    routes["GET /api/conversations/c1"] = load;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Answer in c1")).toBeInTheDocument();
  });
});

describe("switching while an answer streams", () => {
  test("to another chat stops the answer and keeps the chats apart", async () => {
    serveChats(makeConversation("c1"));
    const { user } = renderPanel();
    await askQuestion(user, "Slow?");
    await asked[0].push({ conversationId: "new" }, { text: "Half an answer" });
    await openChat(user, "c1");

    expect(await screen.findByText("Answer in c1")).toBeInTheDocument();
    expect(asked[0].signal.aborted).toBe(true);
    expect(screen.queryByText("Half an answer")).not.toBeInTheDocument();
    await askQuestion(user, "More?");
    expect(asked[1].body.conversationId).toBe("c1");
  });

  test("before the server named the chat does not rename the open one", async () => {
    serveChats(makeConversation("c1"));
    // A server that answers although the reader has left
    let answer!: (response: Response) => void;
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise((resolve) => (answer = resolve)),
    );
    const { user } = renderPanel();
    await askQuestion(user, "Slow?");
    await openChat(user, "c1");
    await screen.findByText("Answer in c1");
    await act(async () =>
      answer(
        new Response(
          'data: {"conversationId":"late"}\n\ndata: {"text":"Late"}\n\n',
        ),
      ),
    );

    expect(screen.queryByText("Late")).not.toBeInTheDocument();
    expect(sessionStorage.getItem("docusense:chat:org_a")).toBe("c1");
  });

  test("to another organization shows none of the old chats", async () => {
    serveChats(makeConversation("c1"));
    const { user, rerender } = renderPanel();
    await openChat(user, "c1");
    await screen.findByText("Answer in c1");
    await askQuestion(user, "Slow?");

    serveChats(makeConversation("b1"));
    auth.orgId = "org_b";
    rerender();

    expect(asked[0].signal.aborted).toBe(true);
    expect(screen.queryByText("Answer in c1")).not.toBeInTheDocument();
    const list = await openList(user);
    expect(await within(list).findByText("Title of b1")).toBeInTheDocument();
    expect(within(list).queryByText("Title of c1")).not.toBeInTheDocument();
  });
});

describe("scrolling while an answer streams", () => {
  test("follows the answer until the reader scrolls up", async () => {
    const { user } = renderPanel();
    await askQuestion(user, "Long?");
    await asked[0].push({ conversationId: "c1" }, { text: "One" });

    let scroller = screen.getByText("One").parentElement!;
    while (!scroller.className.includes("overflow-y-auto")) {
      scroller = scroller.parentElement!;
    }
    // jsdom has no layout, so the test supplies the sizes
    let height = 1000;
    Object.defineProperty(scroller, "scrollHeight", { get: () => height });
    Object.defineProperty(scroller, "clientHeight", { value: 400 });
    const scrollTo = (top: number) => {
      scroller.scrollTop = top;
      fireEvent.scroll(scroller);
    };

    await asked[0].push({ text: " two" });
    expect(scroller.scrollTop).toBe(1000);
    scrollTo(600); // where a browser really stops

    scrollTo(200);
    height = 1200;
    await asked[0].push({ text: " three" });
    expect(scroller.scrollTop).toBe(200);

    scrollTo(800);
    height = 1400;
    await asked[0].push({ text: " four" });
    expect(scroller.scrollTop).toBe(1400);
  });
});

describe("managing chats", () => {
  test("renames a chat", async () => {
    serveChats(makeConversation("c1"));
    const rename = vi.fn((config) => {
      serveChats(makeConversation("c1", JSON.parse(config.data)));
      return {};
    });
    routes["PATCH /api/conversations/c1"] = rename;
    const { user } = renderPanel();
    const list = await openList(user);
    await user.click(
      await within(list).findByRole("button", { name: "Rename Title of c1" }),
    );
    const input = within(list).getByLabelText("Chat title");
    await user.clear(input);
    await user.type(input, " Better {Enter}");

    expect(await within(list).findByText("Better")).toBeInTheDocument();
    expect(
      within(list).getByRole("button", { name: "Rename Better" }),
    ).toHaveFocus();
    expect(JSON.parse(rename.mock.calls[0][0].data)).toEqual({
      title: "Better",
    });
  });

  test("Escape ends renaming and keeps the list and the title", async () => {
    serveChats(makeConversation("c1"));
    const { user } = renderPanel();
    const list = await openList(user);
    await user.click(
      await within(list).findByRole("button", { name: "Rename Title of c1" }),
    );
    await user.keyboard("other{Escape}");
    expect(within(list).queryByLabelText("Chat title")).toBeNull();
    expect(within(list).getByText("Title of c1")).toBeInTheDocument();
  });

  test("deletes the open chat after confirming, and starts a new one", async () => {
    serveChats(makeConversation("c1"), makeConversation("c2"));
    routes["DELETE /api/conversations/c1"] = () => {
      serveChats(makeConversation("c2"));
      return {};
    };
    const { user } = renderPanel();
    await openChat(user, "c1");
    await screen.findByText("Answer in c1");
    const list = await openList(user);
    await user.click(
      within(list).getByRole("button", { name: "Delete Title of c1" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Delete chat?" });
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() =>
      expect(screen.queryByText("Answer in c1")).not.toBeInTheDocument(),
    );
    expect(sessionStorage.getItem("docusense:chat:org_a")).toBeNull();
    // The list is still open, without the deleted chat
    expect(screen.getByText("Title of c2")).toBeInTheDocument();
    expect(screen.queryByText("Title of c1")).not.toBeInTheDocument();
  });

  test("a failed delete keeps the chat and says why", async () => {
    serveChats(makeConversation("c1"));
    routes["DELETE /api/conversations/c1"] = () => ({
      status: 429,
      data: { error: "Too many requests." },
    });
    const { user } = renderPanel();
    const list = await openList(user);
    await user.click(
      await within(list).findByRole("button", { name: "Delete Title of c1" }),
    );
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Too many requests.")).toBeInTheDocument();
    expect(screen.getByText("Title of c1")).toBeInTheDocument();
  });

  test("a list that fails to load can be retried", async () => {
    routes["GET /api/conversations"] = () => ({ status: 500 });
    const { user } = renderPanel();
    const list = await openList(user);
    await within(list).findByRole("alert");
    serveChats(makeConversation("c1"));
    await user.click(within(list).getByRole("button", { name: "Try again" }));
    expect(await within(list).findByText("Title of c1")).toBeInTheDocument();
  });
});

describe("choosing documents", () => {
  const scopeButton = () =>
    screen.getByRole("button", { name: /^Documents to search/ });

  test("offers indexed documents only, and sends the choice", async () => {
    const { user } = renderPanel();
    expect(scopeButton()).toHaveTextContent("All documents");
    await user.click(scopeButton());
    await user.click(await screen.findByLabelText("two.pdf"));
    expect(screen.queryByLabelText("busy.pdf")).not.toBeInTheDocument();
    expect(screen.getByLabelText("All documents")).not.toBeChecked();
    await user.keyboard("{Escape}");

    expect(scopeButton()).toHaveTextContent("two.pdf");
    await askQuestion(user, "Why?");
    expect(asked[0].body.documentIds).toEqual(["d2"]);
    // Still visible during the chat
    expect(scopeButton()).toHaveTextContent("two.pdf");
  });

  test("a saved chat keeps its documents until they are changed", async () => {
    serveChats(makeConversation("c1", { documentIds: ["d1", "d2"] }));
    const { user } = renderPanel();
    await openChat(user, "c1");
    await screen.findByText("Answer in c1");
    expect(scopeButton()).toHaveTextContent("2 documents");

    await user.click(scopeButton());
    await user.click(screen.getByLabelText("All documents"));
    await user.keyboard("{Escape}");
    await askQuestion(user, "Everything?");
    expect(asked[0].body.documentIds).toEqual([]);
  });

  test("says when a chosen document is gone, and keeps the rest", async () => {
    serveChats(makeConversation("c1", { documentIds: ["d1", "gone"] }));
    const { user } = renderPanel();
    await openChat(user, "c1");
    expect(
      await screen.findByText(/1 chosen document can't be searched/),
    ).toBeInTheDocument();
    expect(scopeButton()).toHaveTextContent("one.pdf");
    expect(
      screen.queryByRole("button", { name: "Search all documents" }),
    ).toBeNull();
  });

  test("never widens by itself when every chosen document is gone", async () => {
    serveChats(makeConversation("c1", { documentIds: ["gone"] }));
    const { user } = renderPanel();
    await openChat(user, "c1");
    await screen.findByText(/The chosen documents can't be searched/);
    await askQuestion(user, "Why?");
    expect(asked[0].body.documentIds).toEqual(["gone"]);

    await asked[0].push({ text: "x" }, "[DONE]");
    await user.click(
      screen.getByRole("button", { name: "Search all documents" }),
    );
    expect(scopeButton()).toHaveTextContent("All documents");
  });
});
