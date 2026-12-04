"use client";

/**
 * Returns up to 2 grapheme clusters from a trainer's name as initials (AC3).
 * Uses Intl.Segmenter for Unicode-safe splitting (Sinhala, Tamil support).
 */
export function getInitials(name: string): string {
  if (!name) return "";

  const words = name.trim().split(/\s+/);
  const result: string[] = [];

  for (const word of words) {
    if (result.length >= 2) break;
    if (typeof Intl !== "undefined" && Intl.Segmenter) {
      try {
        const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
        const segments = [...segmenter.segment(word)];
        if (segments.length > 0) {
          result.push(segments[0].segment);
        }
      } catch {
        // fallback to first char
        if (word.length > 0) result.push(word[0]);
      }
    } else {
      // fallback to first char
      if (word.length > 0) result.push(word[0]);
    }
  }

  return result.join("");
}

interface TrainerInitialsProps {
  name: string;
}

export default function TrainerInitials({ name }: TrainerInitialsProps) {
  const initials = getInitials(name);
  return (
    <div
      aria-hidden="true"
      className="flex h-full w-full items-center justify-center rounded-full bg-gray-200 text-2xl font-semibold text-gray-600 dark:bg-gray-700 dark:text-gray-300"
    >
      {initials}
    </div>
  );
}
