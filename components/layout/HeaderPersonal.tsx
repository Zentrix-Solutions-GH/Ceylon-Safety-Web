"use client";

import Link from "next/link";
import { useState, useRef, useEffect } from "react";
import { ShoppingCart } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { t, errorMessage } from "@/messages/en";

// AC2: personal parts are a client component; Header never reads the session on the server.
export function HeaderPersonal({ cartCount }: { cartCount?: number } = {}) {
  const { user, isLoading, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const isSigningOut = useRef(false);
  const isMounted = useRef(true);

  useEffect(() => {
    return () => { isMounted.current = false; };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        closeMenu();
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [menuOpen]);

  // Auto-focus first menuitem when dropdown opens (WAI-ARIA menu keyboard pattern).
  useEffect(() => {
    if (!menuOpen) return;
    const first = dropdownRef.current?.querySelector<HTMLElement>('[role="menuitem"]');
    first?.focus();
  }, [menuOpen]);

  // Returns true when the menu actually closes; false when sign-out is in-flight.
  function closeMenu(): boolean {
    if (isSigningOut.current) return false;
    setMenuOpen(false);
    return true;
  }

  function handleMenuKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      dropdownRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []
    );
    const idx = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      items[(idx + 1) % items.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      items[(idx - 1 + items.length) % items.length]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (closeMenu()) menuButtonRef.current?.focus();
    } else if (e.key === "Tab") {
      e.preventDefault();
      if (closeMenu()) menuButtonRef.current?.focus();
    }
  }

  function handleMenuToggle() {
    if (isSigningOut.current) return;
    if (!menuOpen) setSignOutError(null);
    setMenuOpen((prev) => !prev);
  }

  async function handleSignOut() {
    if (isSigningOut.current) return;
    setSignOutError(null);
    isSigningOut.current = true;
    try {
      await signOut();
      if (isMounted.current) setMenuOpen(false);
    } catch {
      // EC5: sign out fails — show error inside open menu; user stays signed in.
      if (isMounted.current) setSignOutError(errorMessage("unknown"));
    } finally {
      isSigningOut.current = false;
    }
  }

  return (
    <div className="flex items-center gap-1">
      {/* AC4: cart link — middleware redirects unsigned-in visitors from /cart to /sign-in. */}
      <Link
        href="/cart"
        // Middleware saves the page it redirects from. A prefetch by a signed-out
        // visitor would make every later sign-in end at the cart.
        prefetch={false}
        aria-label={t("nav.cart")}
        className="flex items-center justify-center w-9 h-9 rounded-full hover:bg-gray-100 text-gray-600 transition-colors relative"
      >
        <ShoppingCart className="h-4 w-4" aria-hidden="true" />
        {/* AC8 (S-091): cart count badge — count passed from server component parent. */}
        {cartCount != null && cartCount > 0 && (
          <span
            className="absolute -top-1 -right-1 min-w-4 h-4 px-0.5 text-[10px] font-bold leading-4 text-center bg-primary text-white rounded-full"
            aria-label={cartCount === 1 ? t("cart.header.count_one") : t("cart.header.count", { count: String(cartCount) })}
          >
            {cartCount > 99 ? "99+" : cartCount}
          </span>
        )}
      </Link>

      {/* AC2: fixed-size placeholder while the session is not yet known. */}
      {isLoading && (
        <div
          aria-busy="true"
          aria-label={t("nav.loading_account")}
          className="w-20 h-9 rounded-md bg-muted animate-pulse"
        />
      )}

      {/* AC3: signed-out state */}
      {!isLoading && !user && (
        <div className="flex items-center gap-2">
          <Link
            href="/sign-in"
            className="text-sm font-semibold px-4 py-1.5 rounded-full border border-gray-400 text-gray-700 hover:border-primary hover:text-primary transition-colors"
          >
            {t("nav.sign_in")}
          </Link>
          <Link
            href="/sign-up"
            className="text-sm font-semibold px-4 py-1.5 rounded-full bg-primary text-white hover:bg-primary-dark transition-colors"
          >
            {t("nav.sign_up")}
          </Link>
        </div>
      )}

      {/* AC3: signed-in state with account dropdown */}
      {!isLoading && user && (
        <div className="relative" ref={menuRef}>
          <button
            ref={menuButtonRef}
            type="button"
            onClick={handleMenuToggle}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-controls="account-menu"
            className="flex items-center gap-1 px-3 py-2 rounded-md text-sm font-medium hover:bg-accent"
          >
            {/* EC3: truncate long names so they never break the header layout at 375 px. */}
            <span className="truncate max-w-[8rem]">{user.name ?? t("nav.account")}</span>
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-1 z-50">
              <div
                id="account-menu"
                ref={dropdownRef}
                role="menu"
                aria-label={t("nav.account")}
                onKeyDown={handleMenuKeyDown}
                className="w-44 rounded-md border bg-popover shadow-md py-1"
              >
                <Link
                  href="/profile"
                  role="menuitem"
                  tabIndex={-1}
                  onClick={closeMenu}
                  className="block px-4 py-2 text-sm hover:bg-accent"
                >
                  {t("nav.profile")}
                </Link>
                <Link
                  href="/purchases"
                  role="menuitem"
                  tabIndex={-1}
                  onClick={closeMenu}
                  className="block px-4 py-2 text-sm hover:bg-accent"
                >
                  {t("nav.my_purchases")}
                </Link>
                <hr className="my-1" />
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  onClick={handleSignOut}
                  className="w-full text-left px-4 py-2 text-sm hover:bg-accent"
                >
                  {t("nav.sign_out")}
                </button>
              </div>
              {signOutError && (
                <p role="alert" className="mt-1 text-xs text-destructive whitespace-nowrap px-1">
                  {signOutError}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
