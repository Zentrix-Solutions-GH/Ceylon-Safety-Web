// L-022: middleware saves the page it redirects from. A prefetched link to a
// private page is redirected too, and would replace the page the person asked for.
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnchorHTMLAttributes } from "react";

const prefetchByHref = new Map<string, unknown>();

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/mfa",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: null, isLoading: false, signOut: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ prefetch, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { prefetch?: boolean }) => {
    prefetchByHref.set(props.href ?? "", prefetch);
    return <a {...props} />;
  },
}));

import AdminSidebar from "@/app/admin/AdminSidebar";
import { HeaderPersonal } from "@/components/layout/HeaderPersonal";

describe("links to private pages are not prefetched", () => {
  beforeEach(() => prefetchByHref.clear());

  it("in the admin sidebar", () => {
    render(<AdminSidebar role="super_admin" badgeCounts={null} open onClose={() => {}} />);
    expect(prefetchByHref.size).toBeGreaterThan(5);
    expect(new Set(prefetchByHref.values())).toEqual(new Set([false]));
  });

  it("for the cart in the public header, which signed-out visitors see", () => {
    render(<HeaderPersonal />);
    expect(prefetchByHref.get("/cart")).toBe(false);
  });
});
