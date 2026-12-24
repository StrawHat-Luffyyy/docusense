import { Providers } from "@/components/providers";

/**
 * Sign-in, dashboard and shared pages. The landing page stays outside, so that
 * its visitors do not load Clerk.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <Providers>{children}</Providers>;
}
