"use client";

import { useState, useCallback, useRef } from "react";
import Image from "next/image";
import { t } from "@/messages/en";
import { publicConfig } from "@/lib/config.public";
import type { ActivityImage } from "@/types/trainer";

interface ActivitySlideshowProps {
  images: ActivityImage[];
}

function imageUrl(key: string): string {
  return `${publicConfig.mediaCdnUrl}/${key}`;
}

export default function ActivitySlideshow({ images }: ActivitySlideshowProps) {
  const [current, setCurrent] = useState(0);
  const touchStartX = useRef<number | null>(null);

  // Hooks must be called unconditionally before any early return.
  const total = images.length;

  const goNext = useCallback(() => {
    setCurrent((c) => (c + 1) % total);
  }, [total]);

  const goPrev = useCallback(() => {
    setCurrent((c) => (c - 1 + total) % total);
  }, [total]);

  if (!images || images.length === 0) return null;

  const hasControls = total > 1;

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const delta = e.changedTouches[0].clientX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 50) return;
    if (delta < 0) goNext();
    else goPrev();
  };

  return (
    <div className="w-full" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
      {/* AC2: 16:9 fixed box */}
      <div className="relative w-full" style={{ aspectRatio: "16 / 9" }}>
        {images.map((img, i) => (
          <div
            key={img.id}
            aria-hidden={i !== current ? true : undefined}
            className={`absolute inset-0 ${i === current ? "block" : "hidden"}`}
          >
            <Image
              src={imageUrl(img.image_key)}
              alt={img.alt_text}
              fill
              className="object-cover object-center"
              loading={i === 0 ? "eager" : "lazy"}
            />
            {img.caption && (
              <p className="absolute bottom-0 left-0 right-0 bg-black/40 px-3 py-1 text-center text-sm text-white">
                {img.caption}
              </p>
            )}
          </div>
        ))}
      </div>

      {/* AC2: Slide label and controls */}
      <div className="mt-2 flex items-center justify-between">
        <span
          className="text-sm text-gray-600 dark:text-gray-400"
          aria-live="polite"
          aria-atomic="true"
        >
          {t("contact_coach.slide_label", { current: String(current + 1), total: String(total) })}
        </span>
        {hasControls && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={goPrev}
              aria-label={t("contact_coach.prev")}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label={t("contact_coach.next")}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800"
            >
              ›
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
