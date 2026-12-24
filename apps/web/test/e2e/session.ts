"use client";

import { useSyncExternalStore } from "react";
import {
  ORGANIZATIONS,
  parseSession,
  SESSION_COOKIE,
  USERS,
  type FakeSession,
} from "./directory";

/** `undefined` while Clerk is loading or switching, null when signed out. */
type State = FakeSession | null | undefined;

/** The control server of the API's test harness. It signs the tokens. */
const TOKEN_URL =
  process.env.NEXT_PUBLIC_E2E_TOKEN_URL ?? "http://127.0.0.1:4110/token";
const LOAD_MS = 200;

let state: State;
let hasStarted = false;
const listeners = new Set<() => void>();

function set(next: State) {
  state = next;
  listeners.forEach((listener) => listener());
}

function readCookie() {
  const entry = document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`));
  return parseSession(entry?.slice(SESSION_COOKIE.length + 1));
}

/**
 * Changes who is signed in and where. With `isInstant` the new organization is
 * there in one step. Otherwise nobody is known for a moment, which is what
 * Clerk does while it navigates.
 */
export function setSession(next: FakeSession | null, isInstant = true) {
  document.cookie = next
    ? `${SESSION_COOKIE}=${encodeURIComponent(JSON.stringify(next))}; path=/; SameSite=Lax`
    : `${SESSION_COOKIE}=; path=/; max-age=0`;
  if (isInstant) return set(next);
  set(undefined);
  setTimeout(() => set(next), LOAD_MS);
}

export const getSession = () => state;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!hasStarted) {
    hasStarted = true;
    // For scripts in the browser console: fakeClerk.setSession(...)
    Object.assign(window, { fakeClerk: { setSession, getSession, getToken } });
    setTimeout(() => set(readCookie()), LOAD_MS);
  }
  return () => listeners.delete(listener);
}

export const useSession = () =>
  useSyncExternalStore(subscribe, getSession, () => undefined);

const tokens = new Map<string, Promise<string>>();

/** A real signed token, but signed with the test harness's own key. */
export async function getToken({ skipCache = false } = {}) {
  const session = getSession();
  if (!session) return null;
  const { userId, orgId } = session;
  const key = `${userId} ${orgId}`;
  if (skipCache || !tokens.has(key)) {
    const token = requestToken(session);
    tokens.set(key, token);
    token.catch(() => tokens.delete(key));
  }
  return tokens.get(key)!;
}

async function requestToken({ userId, orgId }: FakeSession): Promise<string> {
  const { name, email, roles } = USERS[userId];
  const org = orgId && ORGANIZATIONS[orgId];
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      userId,
      name,
      email,
      orgId,
      orgRole: orgId && roles[orgId],
      orgSlug: org?.slug,
      orgName: org?.name,
    }),
  });
  return (await response.json()).token;
}
