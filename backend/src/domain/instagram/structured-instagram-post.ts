export type InstagramRegionKind =
  | "person"
  | "product"
  | "logo"
  | "text_overlay"
  | "scene"
  | "object"
  | "background"
  | "other";

export type InstagramRegionPosition = {
  vertical: "top" | "center" | "bottom" | "unknown";
  horizontal: "left" | "center" | "right" | "unknown";
};

/** Observable region inside a media item. IDs are assigned deterministically. */
export type InstagramImageRegion = {
  imageRegionId: string;
  kind: InstagramRegionKind;
  label: string;
  description: string;
  position: InstagramRegionPosition;
};

export type InstagramOverlayDensity = "none" | "light" | "heavy" | "unknown";
export type InstagramSubjectScale = "small" | "fills" | "cropped" | "unknown";

export type InstagramRelationKind = "same" | "related" | "different" | "unknown";

export type InstagramSequenceType =
  | "single"
  | "same_subject"
  | "story"
  | "before_after"
  | "grid"
  | "mixed"
  | "unknown";

/**
 * One piece of media in the post. Carousel slides share this shape;
 * mediaItems[0] is the cover / first slide in upload order.
 */
export type InstagramMediaItem = {
  mediaItemId: string;
  mediaType: "image";
  mimeType?: string;
  orientation?: "portrait" | "landscape" | "square";
  aspectHint?: string;
  visualStyle?: string;
  /** Observable lighting description for this slide only. */
  lighting?: string;
  /** Dominant colors observed on this slide. */
  colorPalette?: string[];
  overlayDensity?: InstagramOverlayDensity;
  subjectScale?: InstagramSubjectScale;
  regions: InstagramImageRegion[];
};

export type InstagramDetectedText = {
  detectedTextId: string;
  text: string;
  imageRegionId: string;
  confidence: number;
};

export type InstagramCaptionSection = {
  sectionId: string;
  kind: "full" | "line";
  text: string;
};

export type InstagramCaption = {
  original: string;
  normalized: string;
  sections: InstagramCaptionSection[];
};

export type InstagramHashtag = {
  hashtagId: string;
  tag: string;
};

/** Observable how slides relate — facts only, no quality judgment. */
export type InstagramCarouselRelation = {
  sequenceType: InstagramSequenceType;
  paletteRelation: InstagramRelationKind;
  lightingRelation: InstagramRelationKind;
  styleRelation: InstagramRelationKind;
  /** True when slide 1 uses a clearly different treatment than the rest. */
  firstSlideDistinct?: boolean;
  /** Short factual note on how slides relate; empty when single-image. */
  notes?: string;
};

export type InstagramCompositionFacts = {
  sectionId: string;
  layout?: string;
  lighting?: string;
  colorPalette: string[];
  focalPointRegionId?: string;
  carouselRelation?: InstagramCarouselRelation;
};

export type InstagramBrandingFacts = {
  sectionId: string;
  brandName?: string;
  logoVisible?: boolean;
  logoRegionId?: string;
  brandCues?: string;
};

/**
 * Extractive Instagram post model: observable facts only.
 * Interpretation (quality, engagement, audience reaction) belongs in persona analysis.
 */
export type StructuredInstagramPost = {
  schemaVersion: "1.0";
  mediaItems: InstagramMediaItem[];
  composition: InstagramCompositionFacts;
  branding: InstagramBrandingFacts;
  detectedText: InstagramDetectedText[];
  caption: InstagramCaption;
  hashtags: InstagramHashtag[];
};
