import { redirect } from "next/navigation";
import type {
  AdminArticleListResponse,
  GetArticleForEditResponse,
  GetArticlePreviewResponse,
} from "@/types/article";

type ArticleErrorCode = Extract<
  AdminArticleListResponse | GetArticleForEditResponse | GetArticlePreviewResponse,
  { ok: false }
>["code"];

/**
 * For the article screens that have no inline error state. "Has access, not
 * right now" codes go to the page that explains them, never to the denial path.
 * Not /sign-in: it is guest-only, so a signed-in user is bounced to "/".
 * /admin renders the "sign in again" message.
 */
export function redirectIfAuthPending(code: ArticleErrorCode): void {
  if (code === "reauth_required") redirect("/admin");
  if (code === "mfa_required") redirect("/admin/mfa");
}
