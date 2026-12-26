import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import DashboardLayout from "@/app/(app)/(dashboard)/layout";
import { fakeApi } from "@/test/fakeApi";

const auth = vi.hoisted(() => ({
  isLoaded: true,
  isSignedIn: true,
  userId: "user_1",
  orgId: "org_a" as string | null,
}));
vi.mock("@clerk/nextjs", () => ({
  useAuth: () => auth,
  UserButton: () => <button>Account</button>,
  OrganizationSwitcher: () => null,
}));

const SYNC = "POST /api/auth/sync";
let routes: ReturnType<typeof fakeApi>;

function renderLayout() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const ui = () => (
    <QueryClientProvider client={client}>
      <DashboardLayout>
        <p>The page</p>
      </DashboardLayout>
    </QueryClientProvider>
  );
  const { rerender } = render(ui());
  return { client, rerender: () => rerender(ui()) };
}

beforeEach(() => {
  auth.orgId = "org_a";
  routes = fakeApi({ [SYNC]: () => ({}) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a failed sync shows an error that can be retried", async () => {
  routes[SYNC] = () => ({ status: 500, data: { error: "Sync failed" } });
  renderLayout();
  expect(await screen.findByRole("alert")).toHaveTextContent("Sync failed");
  expect(screen.queryByText("The page")).not.toBeInTheDocument();

  routes[SYNC] = () => ({});
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("The page")).toBeInTheDocument();
});

test("a background refetch keeps the page, even when it fails", async () => {
  const { client } = renderLayout();
  await screen.findByText("The page");

  let fail = () => {};
  routes[SYNC] = () =>
    new Promise((resolve) => (fail = () => resolve({ status: 500 })));
  act(() => void client.invalidateQueries());
  await waitFor(() => expect(client.isFetching()).toBe(1));
  expect(screen.getByText("The page")).toBeInTheDocument();

  routes[SYNC] = () => ({ status: 500 }); // the retry
  await act(async () => fail());
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.getByText("The page")).toBeInTheDocument();
});

test("each organization is synced", async () => {
  const sync = vi.fn(() => ({}));
  routes[SYNC] = sync;
  const { rerender } = renderLayout();
  await screen.findByText("The page");
  auth.orgId = "org_b";
  rerender();
  expect(screen.getByText("Syncing your workspace...")).toBeInTheDocument();
  await screen.findByText("The page");
  expect(sync).toHaveBeenCalledTimes(2);
});

test("someone without a workspace can still sign out", async () => {
  auth.orgId = null;
  renderLayout();
  expect(await screen.findByText("Welcome to DocuSense")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Account" })).toBeInTheDocument();
});

test("someone whose workspace does not open can still sign out", async () => {
  routes[SYNC] = () => ({ status: 401, data: { error: "Please sign in" } });
  renderLayout();
  await screen.findByRole("alert");
  expect(screen.getByRole("button", { name: "Account" })).toBeInTheDocument();
});

/** The host holds a request to a sleeping API open until the API is up. */
function sleepingApi() {
  const { [SYNC]: awake } = routes;
  delete routes[SYNC]; // unreachable
  let wake = () => {};
  const fetchMock = vi.fn(
    (_url: string, { signal }: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        signal!.addEventListener("abort", () => reject(signal!.reason));
        wake = () => {
          routes[SYNC] = awake;
          resolve(new Response());
        };
      }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, wake: () => wake() };
}

test("a sleeping server is woken with one plain request", async () => {
  vi.useFakeTimers();
  const { fetchMock, wake } = sleepingApi();
  renderLayout();
  await act(() => vi.advanceTimersByTimeAsync(110_000));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("waking it up");
  expect(fetchMock).toHaveBeenCalledOnce();
  // Headers would cause a preflight, which the host may refuse
  expect(fetchMock.mock.calls[0][1]).not.toHaveProperty("headers");

  await act(async () => wake());
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(screen.getByText("The page")).toBeInTheDocument();
});

test("a refused wake-up is repeated after a pause", async () => {
  vi.useFakeTimers();
  const { fetchMock, wake } = sleepingApi();
  fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  renderLayout();
  await act(() => vi.advanceTimersByTimeAsync(14_000));
  expect(fetchMock).toHaveBeenCalledOnce();
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(fetchMock).toHaveBeenCalledTimes(2);

  await act(async () => wake());
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(screen.getByText("The page")).toBeInTheDocument();
});

test("a server that never answers shows an error in the end", async () => {
  vi.useFakeTimers();
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new Error("timeout")), ms);
    return controller.signal;
  });
  sleepingApi();
  renderLayout();
  await act(() => vi.advanceTimersByTimeAsync(320_000));
  expect(screen.getByRole("alert")).toHaveTextContent("Can't reach the server");
});

test("a slow sync says that the server may be waking up", async () => {
  vi.useFakeTimers();
  routes[SYNC] = () => new Promise(() => {});
  renderLayout();
  await act(() => vi.advanceTimersByTimeAsync(4000));
  expect(screen.getByRole("status")).not.toHaveTextContent("a few minutes");
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(screen.getByRole("status")).toHaveTextContent(
    "waking it up can take a few minutes",
  );
});
