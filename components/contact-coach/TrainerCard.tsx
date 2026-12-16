"use client";

import Image from "next/image";
import { t } from "@/messages/en";
import { buildWaLink } from "@/components/contact-coach/links";
import TrainerInitials from "@/components/contact-coach/TrainerInitials";
import { publicConfig } from "@/lib/config.public";
import type { Trainer } from "@/types/trainer";

interface TrainerCardProps {
  trainer: Trainer;
}

const BIO_MAX = 600;

function photoUrl(key: string): string {
  return `${publicConfig.mediaCdnUrl}/${key}`;
}

export default function TrainerCard({ trainer }: TrainerCardProps) {
  const { slug, name, position, bio, qualifications, experience, phone, email, whatsapp_number, photo_key } = trainer;
  const waLink = buildWaLink(whatsapp_number);
  const displayBio = bio ? bio.slice(0, BIO_MAX) : null;

  return (
    <article id={`trainer-${slug}`} className="rounded-lg border border-gray-200 p-6 dark:border-gray-700">
      {/* AC3: Photo or initials circle */}
      <div className="mb-4 h-24 w-24 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
        {photo_key ? (
          <Image
            src={photoUrl(photo_key)}
            alt={t("contact_coach.trainer.photo_alt", { name })}
            width={480}
            height={480}
            className="h-full w-full object-cover object-center"
          />
        ) : (
          <TrainerInitials name={name} />
        )}
      </div>

      <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">{name}</h2>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{position}</p>
      {displayBio && <p className="mt-3 text-gray-700 dark:text-gray-300">{displayBio}</p>}
      {qualifications && (
        <p className="mt-2 text-sm text-gray-700 dark:text-gray-300">
          <span className="font-medium">{t("contact_coach.trainer.qualifications")}{" "}</span>{qualifications}
        </p>
      )}
      {experience && (
        <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">
          <span className="font-medium">{t("contact_coach.trainer.experience")}{" "}</span>{experience}
        </p>
      )}

      {/* AC4: Contact links */}
      <div className="mt-4 flex flex-wrap gap-3">
        {phone && (
          <a
            href={`tel:${phone}`}
            aria-label={t("contact_coach.trainer.call", { name })}
            className="inline-flex min-h-[44px] min-w-[44px] items-center rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600"
          >
            {t("contact_coach.trainer.call", { name })}
          </a>
        )}
        {email && (
          <a
            href={`mailto:${email}`}
            aria-label={t("contact_coach.trainer.email", { name })}
            className="inline-flex min-h-[44px] min-w-[44px] items-center rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800"
          >
            {t("contact_coach.trainer.email", { name })}
          </a>
        )}
        {waLink && (
          <a
            href={waLink}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("contact_coach.trainer.whatsapp", { name })}
            className="inline-flex min-h-[44px] min-w-[44px] items-center rounded-md bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 dark:bg-green-500 dark:hover:bg-green-600"
          >
            {t("contact_coach.trainer.whatsapp", { name })}
          </a>
        )}
      </div>
    </article>
  );
}
