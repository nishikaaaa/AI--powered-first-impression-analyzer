"use client";

import type {
  EvidenceReference,
  InsightClaim,
  StructuredInstagramPost,
} from "@/lib/types";
import { InstagramSlideThumb } from "./instagram-slide-thumb";
import { cn } from "@/lib/utils";

export type SlideVerdict = "keep" | "tweak" | "swap";

type SlideReview = {
  mediaItemId: string;
  index: number;
  verdict: SlideVerdict;
  reason: string;
  facts: string;
  claims: InsightClaim[];
};

const VERDICT_STYLE: Record<SlideVerdict, string> = {
  keep: "bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
  tweak: "bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-100",
  swap: "bg-rose-50 text-rose-950 dark:bg-rose-950 dark:text-rose-100",
};

function evidenceTouchesSlide(ref: EvidenceReference, mediaItemId: string, index: number): boolean {
  const section = ref.sectionId ?? "";
  const bullet = ref.bulletId ?? "";
  if (section === mediaItemId || bullet === mediaItemId) return true;
  if (section.startsWith(`${mediaItemId}_`) || bullet.startsWith(`${mediaItemId}_`)) return true;
  const alt = `media_${index}`;
  if (section === alt || bullet === alt) return true;
  if (section.startsWith(`${alt}_`) || bullet.startsWith(`${alt}_`)) return true;
  return false;
}

function inferVerdict(claims: InsightClaim[]): { verdict: SlideVerdict; reason: string } {
  const text = claims.map((c) => c.statement).join(" ").toLowerCase();
  const swapClaim = claims.find(
    (c) =>
      (c.kind === "recommendation" || c.kind === "weakness" || c.kind === "concern") &&
      /\b(swap|replace|drop|remove|cut)\b/i.test(c.statement),
  );
  if (swapClaim) {
    return { verdict: "swap", reason: swapClaim.statement };
  }
  const tweakClaim = claims.find(
    (c) =>
      c.kind === "recommendation" ||
      c.kind === "weakness" ||
      c.kind === "concern" ||
      /\btweak\b/i.test(c.statement),
  );
  if (tweakClaim || /\btweak\b/.test(text)) {
    return {
      verdict: "tweak",
      reason: tweakClaim?.statement ?? "Craft could be tightened on this slide.",
    };
  }
  const keepClaim = claims.find(
    (c) => c.kind === "strength" || /\bkeep\b/i.test(c.statement),
  );
  if (keepClaim) {
    return { verdict: "keep", reason: keepClaim.statement };
  }
  return {
    verdict: "keep",
    reason: claims[0]?.statement ?? "No material issues called out for this slide.",
  };
}

function slideFacts(media: StructuredInstagramPost["mediaItems"][number]): string {
  return [
    media.orientation,
    media.aspectHint,
    media.visualStyle,
    media.lighting,
    media.overlayDensity && media.overlayDensity !== "unknown"
      ? `overlay ${media.overlayDensity}`
      : undefined,
    media.subjectScale && media.subjectScale !== "unknown"
      ? `subject ${media.subjectScale}`
      : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}

function cohesionLine(post: StructuredInstagramPost): string | null {
  const rel = post.composition?.carouselRelation;
  const slides = post.mediaItems ?? [];
  if (slides.length <= 1) {
    return rel?.notes ?? null;
  }
  if (rel?.notes) return rel.notes;
  const parts: string[] = [];
  if (rel?.sequenceType && rel.sequenceType !== "unknown" && rel.sequenceType !== "single") {
    parts.push(rel.sequenceType.replace(/_/g, " "));
  }
  const style = rel?.styleRelation;
  const palette = rel?.paletteRelation;
  const lighting = rel?.lightingRelation;
  if (style === "same" && palette === "same") {
    parts.push("matched visual set");
  } else if (style === "different" || palette === "different") {
    parts.push("slides differ in look");
  } else if (style === "related" || palette === "related") {
    parts.push("related but not identical looks");
  }
  if (lighting && lighting !== "unknown" && lighting !== "same") {
    parts.push(`${lighting} lighting across slides`);
  }
  if (rel?.firstSlideDistinct) {
    parts.push("cover treatment differs from the rest");
  }
  return parts.length ? parts.join(" · ") : null;
}

export function buildSlideReviews(
  post: StructuredInstagramPost,
  claims: InsightClaim[],
): SlideReview[] {
  return (post.mediaItems ?? []).map((media, index) => {
    const slideClaims = claims.filter((claim) =>
      claim.evidence.some((ref) => evidenceTouchesSlide(ref, media.mediaItemId, index)),
    );
    const { verdict, reason } = inferVerdict(slideClaims);
    return {
      mediaItemId: media.mediaItemId,
      index,
      verdict,
      reason,
      facts: slideFacts(media),
      claims: slideClaims,
    };
  });
}

export function InstagramVisualReview({
  post,
  mediaUrls,
  claims,
  activeEvidence,
  onSelectSlide,
}: {
  post: StructuredInstagramPost;
  mediaUrls?: string[];
  claims: InsightClaim[];
  activeEvidence: EvidenceReference[];
  onSelectSlide?: (refs: EvidenceReference[]) => void;
}) {
  const reviews = buildSlideReviews(post, claims);
  const cohesion = cohesionLine(post);
  const multi = reviews.length > 1;

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold">
          Visual Review{multi ? ` · ${reviews.length} slides` : ""}
        </h3>
        {cohesion && (
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{cohesion}</p>
        )}
        {!cohesion && multi && (
          <p className="mt-2 text-sm text-muted-foreground">
            Cohesion read will appear once structure includes carousel relation facts.
          </p>
        )}
      </div>

      <ul className={cn("grid gap-3", multi ? "sm:grid-cols-2" : "grid-cols-1")}>
        {reviews.map((slide) => {
          const highlighted = activeEvidence.some((e) =>
            evidenceTouchesSlide(e, slide.mediaItemId, slide.index),
          );
          const regionRefs: EvidenceReference[] = [
            { sectionId: slide.mediaItemId },
            ...(post.mediaItems[slide.index]?.regions.map((r) => ({
              sectionId: r.imageRegionId,
            })) ?? []),
          ];
          return (
            <li key={slide.mediaItemId}>
              <button
                type="button"
                onClick={() => onSelectSlide?.(regionRefs)}
                className={cn(
                  "flex w-full gap-3 rounded-2xl border border-border bg-card p-3 text-left transition-shadow duration-fast hover:shadow-lift",
                  highlighted && "ring-2 ring-ring",
                )}
              >
                <InstagramSlideThumb
                  mediaPath={mediaUrls?.[slide.index]}
                  alt={`Slide ${slide.index + 1}`}
                  className="h-20 w-20 shrink-0"
                  highlighted={highlighted}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
                      Slide {slide.index + 1}
                    </span>
                    <span
                      className={cn(
                        "rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                        VERDICT_STYLE[slide.verdict],
                      )}
                    >
                      {slide.verdict}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm leading-snug">{slide.reason}</p>
                  {slide.facts && (
                    <p className="mt-1 text-[11px] text-muted-foreground">{slide.facts}</p>
                  )}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
