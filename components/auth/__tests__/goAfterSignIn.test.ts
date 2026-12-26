import { describe, it, expect, vi } from "vitest";
import { goAfterSignIn } from "../goAfterSignIn";

// The browser keeps the first page's security policy (CSP) until a full page load,
// and only the policy sent with /admin pages allows uploads to R2.
describe("goAfterSignIn", () => {
  it.each(["/admin", "/admin/documents/1/edit", "/admin?tab=1"])("loads %s as a new page", (path) => {
    const router = { replace: vi.fn() };
    const load = vi.fn();
    goAfterSignIn(router, path, load);
    expect(load).toHaveBeenCalledWith(path);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it.each(["/", "/documents/fire?add=1&lang=en", "/administration"])("keeps the fast navigation for %s", (path) => {
    const router = { replace: vi.fn() };
    const load = vi.fn();
    goAfterSignIn(router, path, load);
    expect(router.replace).toHaveBeenCalledWith(path);
    expect(load).not.toHaveBeenCalled();
  });
});
