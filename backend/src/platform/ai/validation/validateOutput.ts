import { z } from "zod";
import type { EvidenceReference } from "../../../domain/shared/evidence.js";
import {
  aggregateReportSchema,
  insightClaimSchema,
  personaAnalysisSchema,
  structuredResumeSchema,
} from "./schemas/structured-resume.schema.js";
import {
  BRANDING_SECTION_ID,
  CAPTION_MAIN_SECTION_ID,
  COMPOSITION_SECTION_ID,
  collectInstagramEvidenceIndex,
} from "../../../domain/instagram/instagram-ids.js";
import { rewriteLlmSchema } from "./schemas/rewrite.schema.js";
import { structuredInstagramPostSchema } from "./schemas/structured-instagram.schema.js";
import { structuredLinkedInProfileSchema } from "./schemas/structured-linkedin.schema.js";

export type ValidationOutcome = {
  valid: boolean;
  errorCount: number;
  repairAttempted: boolean;
  errors: string[];
  data?: unknown;
};

type LinkedInProfile = z.infer<typeof structuredLinkedInProfileSchema>;
type InstagramPost = z.infer<typeof structuredInstagramPostSchema>;
type PersonaAnalysisData = z.infer<typeof personaAnalysisSchema>;
type AggregateReportData = z.infer<typeof aggregateReportSchema>;

function linkedInBlocks(profile: LinkedInProfile) {
  return [
    ...profile.certifications,
    ...profile.projects,
    ...profile.featured,
    ...profile.licenses,
    ...profile.volunteer,
    ...profile.publications,
    ...profile.honors,
  ];
}

function linkedInKnownSectionIds(profile: LinkedInProfile): Set<string> {
  const ids = new Set<string>();
  if (profile.about?.sectionId) ids.add(profile.about.sectionId);
  for (const e of profile.experience) ids.add(e.sectionId);
  for (const e of profile.education) ids.add(e.sectionId);
  for (const b of linkedInBlocks(profile)) ids.add(b.sectionId);
  for (const r of profile.recommendations) ids.add(r.sectionId);
  for (const s of profile.skills) ids.add(s.skillId);
  return ids;
}

function linkedInBulletsForSection(
  profile: LinkedInProfile,
  sectionId: string,
): Set<string> {
  const bullets = new Set<string>();
  if (profile.about?.sectionId === sectionId) {
    for (const b of profile.about.bullets) bullets.add(b.bulletId);
    return bullets;
  }
  const exp = profile.experience.find((e) => e.sectionId === sectionId);
  if (exp) {
    for (const b of exp.descriptionBullets) bullets.add(b.bulletId);
    return bullets;
  }
  const edu = profile.education.find((e) => e.sectionId === sectionId);
  if (edu) {
    for (const b of edu.descriptionBullets) bullets.add(b.bulletId);
    return bullets;
  }
  const block = linkedInBlocks(profile).find((b) => b.sectionId === sectionId);
  if (block) {
    for (const b of block.bullets) bullets.add(b.bulletId);
  }
  return bullets;
}

function resolveLinkedInSectionAlias(
  profile: LinkedInProfile,
  rawSectionId: string,
): string | undefined {
  const known = linkedInKnownSectionIds(profile);
  if (known.has(rawSectionId)) return rawSectionId;

  const id = rawSectionId.trim().toLowerCase().replace(/\s+/g, "_");
  const indexed = (prefix: string, pick: (i: number) => string | undefined) => {
    const match = id.match(new RegExp(`^${prefix}[_-]?(\\d+)$`));
    if (match) return pick(Number(match[1]));
    if (id === prefix || id === `${prefix}s`) return pick(0);
    return undefined;
  };

  if (id === "about" || id === "about_main" || id === "summary") {
    return profile.about?.sectionId;
  }
  if (id === "identity" || id === "headline" || id === "name" || id === "profile") {
    return profile.about?.sectionId ?? profile.experience[0]?.sectionId;
  }

  return (
    indexed("experience", (i) => profile.experience[i]?.sectionId) ??
    indexed("exp", (i) => profile.experience[i]?.sectionId) ??
    indexed("education", (i) => profile.education[i]?.sectionId) ??
    indexed("edu", (i) => profile.education[i]?.sectionId) ??
    indexed("project", (i) => profile.projects[i]?.sectionId) ??
    indexed("featured", (i) => profile.featured[i]?.sectionId) ??
    indexed("recommendation", (i) => profile.recommendations[i]?.sectionId) ??
    indexed("skill", (i) => profile.skills[i]?.skillId) ??
    indexed("certification", (i) => profile.certifications[i]?.sectionId)
  );
}

function linkedInFallbackSection(profile: LinkedInProfile): string | undefined {
  return (
    profile.about?.sectionId ??
    profile.experience[0]?.sectionId ??
    profile.education[0]?.sectionId ??
    profile.skills[0]?.skillId ??
    linkedInBlocks(profile)[0]?.sectionId
  );
}

function repairLinkedInEvidenceRef(
  profile: LinkedInProfile,
  ref: EvidenceReference,
): { ref: EvidenceReference | null; repaired: boolean } {
  let repaired = false;
  let sectionId = resolveLinkedInSectionAlias(profile, ref.sectionId);
  if (!sectionId) {
    if (ref.bulletId) {
      const viaBullet = resolveLinkedInSectionAlias(profile, ref.bulletId);
      if (viaBullet) {
        sectionId = viaBullet;
        repaired = true;
      }
    }
  } else if (sectionId !== ref.sectionId) {
    repaired = true;
  }
  if (!sectionId) return { ref: null, repaired: true };

  const knownBullets = linkedInBulletsForSection(profile, sectionId);
  let bulletId = ref.bulletId?.trim();
  if (bulletId && !knownBullets.has(bulletId)) {
    bulletId = undefined;
    repaired = true;
  }

  const next: EvidenceReference = { sectionId };
  if (bulletId) next.bulletId = bulletId;
  if (ref.fieldPath) next.fieldPath = ref.fieldPath;
  if (ref.excerpt) next.excerpt = ref.excerpt;
  return { ref: next, repaired };
}

function repairEvidenceList(
  refs: EvidenceReference[],
  repairOne: (ref: EvidenceReference) => { ref: EvidenceReference | null; repaired: boolean },
  fallbackSectionId?: string,
): { refs: EvidenceReference[]; repaired: boolean } {
  let repaired = false;
  const out: EvidenceReference[] = [];
  for (const ref of refs) {
    const result = repairOne(ref);
    if (result.repaired) repaired = true;
    if (result.ref) out.push(result.ref);
  }
  if (out.length === 0 && fallbackSectionId) {
    out.push({ sectionId: fallbackSectionId });
    repaired = true;
  }
  return { refs: out, repaired };
}

function resolveInstagramSectionAlias(
  post: InstagramPost,
  rawSectionId: string,
  index: ReturnType<typeof collectInstagramEvidenceIndex>,
): string | undefined {
  if (index.sectionIds.has(rawSectionId)) return rawSectionId;

  const id = rawSectionId.trim().toLowerCase().replace(/\s+/g, "_");
  if (
    id === "caption" ||
    id === "caption_main" ||
    id === "caption_full" ||
    id === "copy"
  ) {
    return (
      post.caption.sections.find((s) => s.sectionId === CAPTION_MAIN_SECTION_ID)?.sectionId ??
      post.caption.sections[0]?.sectionId
    );
  }
  if (id === "branding" || id === "brand" || id === "branding_main" || id === "logo") {
    return post.branding.sectionId || BRANDING_SECTION_ID;
  }
  if (id === "composition" || id === "composition_main" || id === "layout") {
    return post.composition.sectionId || COMPOSITION_SECTION_ID;
  }
  if (id === "hashtags" || id === "hashtag" || id === "tags") {
    return post.hashtags[0]?.hashtagId;
  }
  if (id === "detected_text" || id === "detectedtext" || id === "ocr" || id === "text") {
    return post.detectedText[0]?.detectedTextId;
  }
  if (id === "media" || id === "image" || id === "photo" || id === "visual") {
    return post.mediaItems[0]?.mediaItemId;
  }

  const mediaMatch = id.match(/^media[_-]?(\d+)$/);
  if (mediaMatch) {
    const item = post.mediaItems[Number(mediaMatch[1])];
    return item?.mediaItemId;
  }
  const regionMatch = id.match(/^media[_-]?(\d+)[_-]?region[_-]?(\d+)$/);
  if (regionMatch) {
    return post.mediaItems[Number(regionMatch[1])]?.regions[Number(regionMatch[2])]
      ?.imageRegionId;
  }
  const hashtagMatch = id.match(/^hashtags?[_-]?(\d+)$/);
  if (hashtagMatch) return post.hashtags[Number(hashtagMatch[1])]?.hashtagId;
  const captionLineMatch = id.match(/^caption[_-]?line[_-]?(\d+)$/);
  if (captionLineMatch) {
    const wanted = `caption_line_${captionLineMatch[1]}`;
    return (
      post.caption.sections.find((s) => s.sectionId === wanted)?.sectionId ??
      post.caption.sections[0]?.sectionId
    );
  }
  return undefined;
}

function instagramFallbackSection(post: InstagramPost): string | undefined {
  return (
    post.mediaItems[0]?.regions[0]?.imageRegionId ??
    post.mediaItems[0]?.mediaItemId ??
    post.caption.sections[0]?.sectionId ??
    post.composition.sectionId ??
    post.branding.sectionId
  );
}

function repairInstagramEvidenceRef(
  post: InstagramPost,
  ref: EvidenceReference,
): { ref: EvidenceReference | null; repaired: boolean } {
  const index = collectInstagramEvidenceIndex(post);
  let repaired = false;
  let sectionId = resolveInstagramSectionAlias(post, ref.sectionId, index);
  if (!sectionId && ref.bulletId) {
    sectionId = resolveInstagramSectionAlias(post, ref.bulletId, index);
    if (sectionId) repaired = true;
  } else if (sectionId && sectionId !== ref.sectionId) {
    repaired = true;
  }
  if (!sectionId) return { ref: null, repaired: true };

  let bulletId = ref.bulletId?.trim();
  if (bulletId) {
    const kids = index.bulletsBySection.get(sectionId);
    const ok = Boolean(kids?.has(bulletId) || index.sectionIds.has(bulletId));
    if (!ok) {
      // Models often put a numeric placeholder like "0" on leaf sections.
      bulletId = undefined;
      repaired = true;
    } else if (index.sectionIds.has(bulletId) && !kids?.has(bulletId)) {
      // bulletId is itself a valid section — prefer that target.
      sectionId = bulletId;
      bulletId = undefined;
      repaired = true;
    }
  }

  const next: EvidenceReference = { sectionId };
  if (bulletId) next.bulletId = bulletId;
  if (ref.fieldPath) next.fieldPath = ref.fieldPath;
  if (ref.excerpt) next.excerpt = ref.excerpt;
  return { ref: next, repaired };
}

function repairPersonaEvidence(
  data: PersonaAnalysisData,
  repairOne: (ref: EvidenceReference) => { ref: EvidenceReference | null; repaired: boolean },
  fallbackSectionId?: string,
): { data: PersonaAnalysisData; repaired: boolean } {
  let repaired = false;
  const claims = data.claims.map((claim) => {
    const next = repairEvidenceList(claim.evidence, repairOne, fallbackSectionId);
    if (next.repaired) repaired = true;
    return { ...claim, evidence: next.refs };
  });
  let firstImpressionEvidence = data.firstImpressionEvidence;
  if (firstImpressionEvidence) {
    const next = repairEvidenceList(firstImpressionEvidence, repairOne, fallbackSectionId);
    if (next.repaired) repaired = true;
    firstImpressionEvidence = next.refs.length ? next.refs : undefined;
  }
  return {
    data: {
      ...data,
      claims,
      ...(firstImpressionEvidence ? { firstImpressionEvidence } : {}),
    },
    repaired,
  };
}

function repairAggregateEvidence(
  report: AggregateReportData,
  repairOne: (ref: EvidenceReference) => { ref: EvidenceReference | null; repaired: boolean },
  fallbackSectionId?: string,
): { data: AggregateReportData; repaired: boolean } {
  let repaired = false;
  const synthesisClaims = report.synthesisClaims.map((syn) => {
    const next = repairEvidenceList(syn.evidence, repairOne, fallbackSectionId);
    if (next.repaired) repaired = true;
    return { ...syn, evidence: next.refs };
  });
  return { data: { ...report, synthesisClaims }, repaired };
}

function validateEvidenceRefsExistLinkedIn(
  profile: LinkedInProfile,
  refs: EvidenceReference[],
): string[] {
  const known = linkedInKnownSectionIds(profile);
  const errors: string[] = [];
  for (const ref of refs) {
    if (!known.has(ref.sectionId)) {
      errors.push(`Unknown sectionId: ${ref.sectionId}`);
      continue;
    }
    if (ref.bulletId) {
      const bullets = linkedInBulletsForSection(profile, ref.sectionId);
      if (!bullets.has(ref.bulletId)) {
        errors.push(`Unknown bulletId ${ref.bulletId} in ${ref.sectionId}`);
      }
    }
  }
  return errors;
}

function validateEvidenceRefsExist(
  resume: z.infer<typeof structuredResumeSchema>,
  refs: EvidenceReference[],
): string[] {
  const errors: string[] = [];
  for (const ref of refs) {
    const section = resume.sections.find((s) => s.sectionId === ref.sectionId);
    if (!section) {
      errors.push(`Unknown sectionId: ${ref.sectionId}`);
      continue;
    }
    if (ref.bulletId) {
      const bullet = section.bullets.find((b) => b.bulletId === ref.bulletId);
      if (!bullet) errors.push(`Unknown bulletId ${ref.bulletId} in ${ref.sectionId}`);
    }
  }
  return errors;
}

function validateEvidenceRefsExistInstagram(
  post: InstagramPost,
  refs: EvidenceReference[],
): string[] {
  const { sectionIds, bulletsBySection } = collectInstagramEvidenceIndex(post);
  const errors: string[] = [];
  for (const ref of refs) {
    if (!sectionIds.has(ref.sectionId)) {
      errors.push(`Unknown sectionId: ${ref.sectionId}`);
      continue;
    }
    if (ref.bulletId) {
      const kids = bulletsBySection.get(ref.sectionId);
      if (!kids?.has(ref.bulletId) && !sectionIds.has(ref.bulletId)) {
        errors.push(`Unknown bulletId ${ref.bulletId} in ${ref.sectionId}`);
      }
    }
  }
  return errors;
}

function validateInstagramInternalRefs(post: InstagramPost): string[] {
  const errors: string[] = [];
  const regionIds = new Set(
    post.mediaItems.flatMap((item) => item.regions.map((r) => r.imageRegionId)),
  );
  const seen = new Set<string>();
  const claimUnique = (id: string, label: string) => {
    if (seen.has(id)) errors.push(`Duplicate ${label}: ${id}`);
    seen.add(id);
  };
  for (const item of post.mediaItems) {
    claimUnique(item.mediaItemId, "mediaItemId");
    for (const region of item.regions) claimUnique(region.imageRegionId, "imageRegionId");
  }
  claimUnique(post.composition.sectionId, "sectionId");
  claimUnique(post.branding.sectionId, "sectionId");
  for (const section of post.caption.sections) claimUnique(section.sectionId, "captionSectionId");
  for (const tag of post.hashtags) claimUnique(tag.hashtagId, "hashtagId");
  for (const entry of post.detectedText) {
    claimUnique(entry.detectedTextId, "detectedTextId");
    if (!regionIds.has(entry.imageRegionId)) {
      errors.push(`Unknown imageRegionId on detectedText ${entry.detectedTextId}: ${entry.imageRegionId}`);
    }
  }
  if (post.composition.focalPointRegionId && !regionIds.has(post.composition.focalPointRegionId)) {
    errors.push(`Unknown focalPointRegionId: ${post.composition.focalPointRegionId}`);
  }
  if (post.branding.logoRegionId && !regionIds.has(post.branding.logoRegionId)) {
    errors.push(`Unknown logoRegionId: ${post.branding.logoRegionId}`);
  }
  return errors;
}

export function validateStructuredInstagram(data: unknown): ValidationOutcome {
  const parsed = structuredInstagramPostSchema.safeParse(data);
  if (!parsed.success) {
    return {
      valid: false,
      errorCount: parsed.error.errors.length,
      repairAttempted: false,
      errors: parsed.error.errors.map((e) => e.message),
    };
  }
  const refErrors = validateInstagramInternalRefs(parsed.data);
  if (refErrors.length) {
    return {
      valid: false,
      errorCount: refErrors.length,
      repairAttempted: false,
      errors: refErrors,
    };
  }
  return { valid: true, errorCount: 0, repairAttempted: false, errors: [], data: parsed.data };
}

export function validateStructuredLinkedIn(data: unknown): ValidationOutcome {
  const parsed = structuredLinkedInProfileSchema.safeParse(data);
  if (!parsed.success) {
    return {
      valid: false,
      errorCount: parsed.error.errors.length,
      repairAttempted: false,
      errors: parsed.error.errors.map((e) => e.message),
    };
  }
  return { valid: true, errorCount: 0, repairAttempted: false, errors: [], data: parsed.data };
}

export function validateStructuredResume(data: unknown): ValidationOutcome {
  const parsed = structuredResumeSchema.safeParse(data);
  if (!parsed.success) {
    return {
      valid: false,
      errorCount: parsed.error.errors.length,
      repairAttempted: false,
      errors: parsed.error.errors.map((e) => e.message),
    };
  }
  return { valid: true, errorCount: 0, repairAttempted: false, errors: [], data: parsed.data };
}

export function validatePersonaAnalysis(
  data: unknown,
  resume: z.infer<typeof structuredResumeSchema>,
): ValidationOutcome {
  const parsed = personaAnalysisSchema.safeParse(data);
  if (!parsed.success) {
    return {
      valid: false,
      errorCount: parsed.error.errors.length,
      repairAttempted: false,
      errors: parsed.error.errors.map((e) => e.message),
    };
  }
  const evidenceErrors: string[] = [];
  for (const claim of parsed.data.claims) {
    evidenceErrors.push(...validateEvidenceRefsExist(resume, claim.evidence));
  }
  if (parsed.data.firstImpressionEvidence) {
    evidenceErrors.push(
      ...validateEvidenceRefsExist(resume, parsed.data.firstImpressionEvidence),
    );
  }
  if (evidenceErrors.length) {
    return {
      valid: false,
      errorCount: evidenceErrors.length,
      repairAttempted: false,
      errors: evidenceErrors,
    };
  }
  return { valid: true, errorCount: 0, repairAttempted: false, errors: [], data: parsed.data };
}

export function validatePersonaAnalysisLinkedIn(
  data: unknown,
  profile: LinkedInProfile,
): ValidationOutcome {
  const parsed = personaAnalysisSchema.safeParse(data);
  if (!parsed.success) {
    return {
      valid: false,
      errorCount: parsed.error.errors.length,
      repairAttempted: false,
      errors: parsed.error.errors.map((e) => e.message),
    };
  }
  const repaired = repairPersonaEvidence(
    parsed.data,
    (ref) => repairLinkedInEvidenceRef(profile, ref),
    linkedInFallbackSection(profile),
  );
  const evidenceErrors: string[] = [];
  for (const claim of repaired.data.claims) {
    evidenceErrors.push(...validateEvidenceRefsExistLinkedIn(profile, claim.evidence));
  }
  if (repaired.data.firstImpressionEvidence) {
    evidenceErrors.push(
      ...validateEvidenceRefsExistLinkedIn(profile, repaired.data.firstImpressionEvidence),
    );
  }
  if (evidenceErrors.length) {
    return {
      valid: false,
      errorCount: evidenceErrors.length,
      repairAttempted: repaired.repaired,
      errors: evidenceErrors,
    };
  }
  return {
    valid: true,
    errorCount: 0,
    repairAttempted: repaired.repaired,
    errors: [],
    data: repaired.data,
  };
}

export function validatePersonaAnalysisInstagram(
  data: unknown,
  post: InstagramPost,
): ValidationOutcome {
  const parsed = personaAnalysisSchema.safeParse(data);
  if (!parsed.success) {
    return {
      valid: false,
      errorCount: parsed.error.errors.length,
      repairAttempted: false,
      errors: parsed.error.errors.map((e) => e.message),
    };
  }
  const repaired = repairPersonaEvidence(
    parsed.data,
    (ref) => repairInstagramEvidenceRef(post, ref),
    instagramFallbackSection(post),
  );
  const evidenceErrors: string[] = [];
  for (const claim of repaired.data.claims) {
    evidenceErrors.push(...validateEvidenceRefsExistInstagram(post, claim.evidence));
  }
  if (repaired.data.firstImpressionEvidence) {
    evidenceErrors.push(
      ...validateEvidenceRefsExistInstagram(post, repaired.data.firstImpressionEvidence),
    );
  }
  if (evidenceErrors.length) {
    return {
      valid: false,
      errorCount: evidenceErrors.length,
      repairAttempted: repaired.repaired,
      errors: evidenceErrors,
    };
  }
  return {
    valid: true,
    errorCount: 0,
    repairAttempted: repaired.repaired,
    errors: [],
    data: repaired.data,
  };
}

export function validateAggregateReport(data: unknown): ValidationOutcome {
  const parsed = aggregateReportSchema.safeParse(data);
  if (!parsed.success) {
    return {
      valid: false,
      errorCount: parsed.error.errors.length,
      repairAttempted: false,
      errors: parsed.error.errors.map((e) => e.message),
    };
  }
  return { valid: true, errorCount: 0, repairAttempted: false, errors: [], data: parsed.data };
}

/** #11 — synthesis evidence must exist on resume; sourceClaimIds must exist on persona outputs. */
export function validateAggregateReportEvidence(
  data: unknown,
  resume: z.infer<typeof structuredResumeSchema>,
  personaAnalyses: { personaId: string; claims: { claimId: string }[] }[],
): ValidationOutcome {
  const base = validateAggregateReport(data);
  if (!base.valid || !base.data) return base;

  const report = base.data as z.infer<typeof aggregateReportSchema>;
  const errors: string[] = [];
  const claimIndex = new Map<string, string>();
  for (const p of personaAnalyses) {
    for (const c of p.claims) {
      claimIndex.set(c.claimId, p.personaId);
    }
  }

  for (const syn of report.synthesisClaims) {
    errors.push(...validateEvidenceRefsExist(resume, syn.evidence));
    for (const cid of syn.sourceClaimIds) {
      if (!claimIndex.has(cid)) {
        errors.push(`Unknown sourceClaimId in synthesis: ${cid}`);
      }
    }
    for (const pid of syn.sourcePersonaIds) {
      if (!personaAnalyses.some((p) => p.personaId === pid)) {
        errors.push(`Unknown sourcePersonaId in synthesis: ${pid}`);
      }
    }
  }

  if (errors.length) {
    return {
      valid: false,
      errorCount: errors.length,
      repairAttempted: false,
      errors,
    };
  }
  return base;
}

export function validateAggregateReportEvidenceLinkedIn(
  data: unknown,
  profile: LinkedInProfile,
  personaAnalyses: { personaId: string; claims: { claimId: string }[] }[],
): ValidationOutcome {
  const base = validateAggregateReport(data);
  if (!base.valid || !base.data) return base;

  const repaired = repairAggregateEvidence(
    base.data as AggregateReportData,
    (ref) => repairLinkedInEvidenceRef(profile, ref),
    linkedInFallbackSection(profile),
  );
  const report = repaired.data;
  const errors: string[] = [];
  const claimIndex = new Map<string, string>();
  for (const p of personaAnalyses) {
    for (const c of p.claims) {
      claimIndex.set(c.claimId, p.personaId);
    }
  }

  for (const syn of report.synthesisClaims) {
    errors.push(...validateEvidenceRefsExistLinkedIn(profile, syn.evidence));
    for (const cid of syn.sourceClaimIds) {
      if (!claimIndex.has(cid)) {
        errors.push(`Unknown sourceClaimId in synthesis: ${cid}`);
      }
    }
    for (const pid of syn.sourcePersonaIds) {
      if (!personaAnalyses.some((p) => p.personaId === pid)) {
        errors.push(`Unknown sourcePersonaId in synthesis: ${pid}`);
      }
    }
  }

  if (errors.length) {
    return {
      valid: false,
      errorCount: errors.length,
      repairAttempted: repaired.repaired,
      errors,
    };
  }
  return {
    valid: true,
    errorCount: 0,
    repairAttempted: repaired.repaired,
    errors: [],
    data: report,
  };
}

export function validateAggregateReportEvidenceInstagram(
  data: unknown,
  post: InstagramPost,
  personaAnalyses: { personaId: string; claims: { claimId: string }[] }[],
): ValidationOutcome {
  const base = validateAggregateReport(data);
  if (!base.valid || !base.data) return base;

  const repaired = repairAggregateEvidence(
    base.data as AggregateReportData,
    (ref) => repairInstagramEvidenceRef(post, ref),
    instagramFallbackSection(post),
  );
  const report = repaired.data;
  const errors: string[] = [];
  const claimIndex = new Map<string, string>();
  for (const p of personaAnalyses) {
    for (const c of p.claims) {
      claimIndex.set(c.claimId, p.personaId);
    }
  }

  for (const syn of report.synthesisClaims) {
    errors.push(...validateEvidenceRefsExistInstagram(post, syn.evidence));
    for (const cid of syn.sourceClaimIds) {
      if (!claimIndex.has(cid)) {
        errors.push(`Unknown sourceClaimId in synthesis: ${cid}`);
      }
    }
    for (const pid of syn.sourcePersonaIds) {
      if (!personaAnalyses.some((p) => p.personaId === pid)) {
        errors.push(`Unknown sourcePersonaId in synthesis: ${pid}`);
      }
    }
  }

  if (errors.length) {
    return {
      valid: false,
      errorCount: errors.length,
      repairAttempted: repaired.repaired,
      errors,
    };
  }
  return {
    valid: true,
    errorCount: 0,
    repairAttempted: repaired.repaired,
    errors: [],
    data: report,
  };
}

const METRIC_RE = /\d+(?:[.,]\d+)?%?|\b\d+[kmb]\b/gi;

export function unsupportedFactWarnings(originalText: string, rewrittenText: string, structuredJson: string): string[] {
  const context = `${originalText}\n${structuredJson}`.toLowerCase();
  const warnings: string[] = [];
  const seen = new Set<string>();
  for (const match of rewrittenText.match(METRIC_RE) ?? []) {
    const token = match.toLowerCase();
    if (seen.has(token)) continue;
    seen.add(token);
    if (!context.includes(token)) {
      warnings.push(
        `Rewritten text introduces "${match}", which was not in the original. Confirm this is accurate before using it.`,
      );
    }
  }
  return warnings;
}

export function validateRewriteOutput(
  data: unknown,
  originalText: string,
  structured: unknown,
): ValidationOutcome {
  const parsed = rewriteLlmSchema.safeParse(data);
  if (!parsed.success) {
    return {
      valid: false,
      errorCount: parsed.error.errors.length,
      repairAttempted: false,
      errors: parsed.error.errors.map((e) => e.message),
    };
  }
  if (!parsed.data.rewrittenText.trim()) {
    return {
      valid: false,
      errorCount: 1,
      repairAttempted: false,
      errors: ["rewrittenText is empty"],
    };
  }
  const factWarnings = unsupportedFactWarnings(
    originalText,
    parsed.data.rewrittenText,
    JSON.stringify(structured ?? {}),
  );
  const missing = parsed.data.missingInformation.map(
    (m) => `Stronger results would need additional detail: ${m}`,
  );
  const warnings = [
    ...parsed.data.warnings,
    ...missing,
    ...factWarnings,
  ];
  return {
    valid: true,
    errorCount: 0,
    repairAttempted: false,
    errors: [],
    data: {
      rewrittenText: parsed.data.rewrittenText,
      explanation: parsed.data.explanation,
      warnings,
    },
  };
}

export function validateClaimsEvidence(
  claims: z.infer<typeof insightClaimSchema>[],
  resume: z.infer<typeof structuredResumeSchema>,
): string[] {
  const errors: string[] = [];
  for (const claim of claims) {
    if (!claim.evidence.length) errors.push(`Claim ${claim.claimId} missing evidence`);
    errors.push(...validateEvidenceRefsExist(resume, claim.evidence));
  }
  return errors;
}
