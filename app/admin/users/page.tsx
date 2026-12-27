import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { listUsers } from "@/lib/admin/list-users";
import { t } from "@/messages/en";
import AdminLoadError from "@/components/admin/AdminLoadError";
import UsersListClient from "@/components/admin/UsersListClient";

export const dynamic = "force-dynamic";
// force-dynamic sets Cache-Control: no-store on the response, preventing
// proxy/CDN caching of user listing pages.
export const fetchCache = "force-no-store";

export const metadata: Metadata = {
  title: `${t("admin.users.page_title")} — CeylonSafety Admin`,
  robots: { index: false, follow: false },
};

type SearchParams = {
  search?: string;
  page?: string;
};

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;

  const rawPage = params.page ? parseInt(params.page, 10) : 1;
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const search = params.search ?? "";

  const result = await listUsers({ search: search || undefined, page });

  if (!result.ok) {
    // requireStaff returns "not_allowed" for missing users.read permission.
    if (result.code === "not_allowed") notFound();
    if (result.code === "mfa_required" || result.code === "reauth_required") {
      return (
        <AdminLoadError
          heading={t("admin.users.heading")}
          code={result.code}
          genericMessage={t("admin.users.error.unknown")}
          retryHref="/admin/users"
        />
      );
    }
    return (
      <div>
        <h1 className="mb-6 text-2xl font-semibold">{t("admin.users.heading")}</h1>
        <UsersListClient
          key={search}
          items={[]}
          total={0}
          page={1}
          search={search}
          error={result.code}
        />
      </div>
    );
  }

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">{t("admin.users.heading")}</h1>
      <UsersListClient
        key={search}
        items={result.items}
        total={result.total}
        page={result.page}
        search={search}
      />
    </div>
  );
}
