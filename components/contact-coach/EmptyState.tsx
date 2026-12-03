import { t } from "@/messages/en";
import { buildWaLink } from "@/components/contact-coach/links";

interface CompanyContacts {
  phone: string | null;
  email: string | null;
  whatsapp_number: string | null;
}

interface EmptyStateProps {
  companyContacts: CompanyContacts;
}

export default function EmptyState({ companyContacts }: EmptyStateProps) {
  const { phone, email, whatsapp_number } = companyContacts;
  const waLink = buildWaLink(whatsapp_number);

  return (
    <div className="mx-auto max-w-xl py-12 text-center">
      <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">
        {t("contact_coach.empty.heading")}
      </h1>
      <p className="mt-4 text-gray-700 dark:text-gray-300">
        {t("contact_coach.empty.body")}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {phone && (
          <a
            href={`tel:${phone}`}
            className="inline-flex min-h-[44px] min-w-[44px] items-center rounded-md bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600"
          >
            {t("contact_coach.empty.call")}
          </a>
        )}
        {email && (
          <a
            href={`mailto:${email}`}
            className="inline-flex min-h-[44px] min-w-[44px] items-center rounded-md border border-gray-300 px-5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800"
          >
            {t("contact_coach.empty.email")}
          </a>
        )}
        {waLink && (
          <a
            href={waLink}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] min-w-[44px] items-center rounded-md bg-green-600 px-5 py-2 text-sm font-medium text-white hover:bg-green-700 dark:bg-green-500 dark:hover:bg-green-600"
          >
            {t("contact_coach.empty.whatsapp")}
          </a>
        )}
      </div>
    </div>
  );
}
