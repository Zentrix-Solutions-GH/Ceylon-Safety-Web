// L-022: middleware saves the page asked for before the authenticator step.
// A prefetched sidebar link would replace it, so those pages must not prefetch.
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnchorHTMLAttributes } from "react";

let pathname = "/admin";
const prefetchValues: unknown[] = [];

vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ prefetch, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { prefetch?: boolean }) => {
    prefetchValues.push(prefetch);
    return <a {...props} />;
  },
}));

import AdminSidebar from "@/app/admin/AdminSidebar";

function prefetchOn(path: string) {
  pathname = path;
  render(<AdminSidebar role="super_admin" badgeCounts={null} open onClose={() => {}} />);
  return new Set(prefetchValues);
}

describe("sidebar prefetch", () => {
  beforeEach(() => {
    prefetchValues.length = 0;
  });

  it.each(["/admin/mfa", "/admin/security"])("is off on %s", (path) => {
    expect(prefetchOn(path)).toEqual(new Set([false]));
  });

  it("keeps the default elsewhere", () => {
    expect(prefetchOn("/admin/orders")).toEqual(new Set([undefined]));
  });
});
