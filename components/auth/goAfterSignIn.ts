const isAdminPath = (path: string) => /^\/admin(?:[/?#]|$)/.test(path);

/**
 * Continue to `path` after signing in. Admin pages need a full page load: the browser keeps
 * the security policy (CSP) of the page it loaded last, and only the admin one allows uploads to R2.
 */
export function goAfterSignIn(
  router: { replace: (path: string) => void },
  path: string,
  load: (path: string) => void = (to) => window.location.replace(to),
): void {
  if (isAdminPath(path)) load(path);
  else router.replace(path);
}
