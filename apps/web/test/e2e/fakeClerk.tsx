"use client";

import React, { useState } from "react";
import { ORGANIZATIONS, USERS, type OrgId } from "./directory";
import { finishRedirect } from "./fakeClerkForms";
import { getToken, setSession, useSession } from "./session";

/** Stands in for "@clerk/nextjs". Only what the app uses. */
export function ClerkProvider({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

export function useAuth() {
  const session = useSession();
  const orgId = session?.orgId;
  return {
    isLoaded: session !== undefined,
    isSignedIn: session === undefined ? undefined : session !== null,
    userId: session?.userId,
    orgId,
    orgRole: orgId ? USERS[session!.userId].roles[orgId] : orgId,
    getToken,
  };
}

const clerk = { handleRedirectCallback: finishRedirect };
export const useClerk = () => clerk;

function Menu({
  label,
  name,
  triggerClass,
  children,
}: {
  label: string;
  name: string;
  triggerClass?: string;
  children: (close: () => void) => React.ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        aria-label={name}
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        className={`truncate text-sm ${triggerClass ?? ""}`}
      >
        {label}
      </button>
      {isOpen && (
        <div className="absolute right-0 top-full z-50 mt-1 flex w-56 flex-col rounded-lg border border-border bg-popover p-1 text-sm text-popover-foreground">
          {children(() => setIsOpen(false))}
        </div>
      )}
    </div>
  );
}

const ITEM = "rounded px-2 py-1.5 text-left hover:bg-muted";

export function OrganizationSwitcher({
  appearance,
}: {
  appearance?: { elements?: { organizationSwitcherTrigger?: string } };
}) {
  const session = useSession();
  if (!session) return null;
  const { userId, orgId } = session;
  return (
    <Menu
      name="Open organization switcher"
      label={orgId ? ORGANIZATIONS[orgId].name : "No organization selected"}
      triggerClass={appearance?.elements?.organizationSwitcherTrigger}
    >
      {(close) =>
        (Object.keys(USERS[userId].roles) as OrgId[]).map((id) => (
          <button
            key={id}
            type="button"
            className={ITEM}
            onClick={() => {
              close();
              setSession({ userId, orgId: id });
            }}
          >
            {ORGANIZATIONS[id].name}
          </button>
        ))
      }
    </Menu>
  );
}

export function UserButton() {
  const session = useSession();
  if (!session) return null;
  return (
    <Menu
      name="Open user menu"
      label={USERS[session.userId].name}
      triggerClass="text-muted-foreground"
    >
      {() => (
        <button
          type="button"
          className={ITEM}
          onClick={() => {
            setSession(null);
            window.location.assign("/");
          }}
        >
          Sign out
        </button>
      )}
    </Menu>
  );
}
