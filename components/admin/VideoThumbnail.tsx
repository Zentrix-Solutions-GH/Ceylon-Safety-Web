"use client";

import { useEffect, useRef, useState } from "react";
import { publicUrl } from "@/lib/media/publicUrl";

const PLACEHOLDER = "/images/article-placeholder.jpg";

interface Props {
  thumbnailKey: string;
  width: number;
  height: number;
  alt: string;
  "data-testid"?: string;
}

/** A missing CDN base URL must not take the whole admin page down. */
function sourceFor(key: string): string {
  try {
    return publicUrl(key);
  } catch {
    return PLACEHOLDER;
  }
}

export default function VideoThumbnail({ thumbnailKey, width, height, alt, "data-testid": testId }: Props) {
  const [failedKey, setFailedKey] = useState<string | null>(null);

  const ref = useRef<HTMLImageElement>(null);

  // A server-rendered image can fail before hydration, when onError is not attached yet.
  useEffect(() => {
    if (ref.current?.complete && ref.current.naturalWidth === 0) setFailedKey(thumbnailKey);
  }, [thumbnailKey]);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      data-testid={testId}
      src={failedKey === thumbnailKey ? PLACEHOLDER : sourceFor(thumbnailKey)}
      alt={alt}
      width={width}
      height={height}
      onError={() => setFailedKey(thumbnailKey)}
      className="rounded-sm object-cover"
      style={{ width, height }}
    />
  );
}
