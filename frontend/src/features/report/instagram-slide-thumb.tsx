"use client";

import { useEffect, useState } from "react";
import { fetchMediaObjectUrl } from "@/lib/api";
import { cn } from "@/lib/utils";

export function InstagramSlideThumb({
  mediaPath,
  alt,
  className,
  highlighted,
}: {
  mediaPath?: string;
  alt: string;
  className?: string;
  highlighted?: boolean;
}) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!mediaPath) {
      setSrc(null);
      return;
    }
    let cancelled = false;
    let objectUrl: string | undefined;
    void fetchMediaObjectUrl(mediaPath)
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setSrc(url);
      })
      .catch(() => {
        if (!cancelled) setSrc(null);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [mediaPath]);

  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border border-border bg-muted",
        highlighted && "ring-2 ring-ring",
        className,
      )}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} className="aspect-square h-full w-full object-cover" />
      ) : (
        <div className="flex aspect-square items-center justify-center text-[10px] text-muted-foreground">
          Slide
        </div>
      )}
    </div>
  );
}
