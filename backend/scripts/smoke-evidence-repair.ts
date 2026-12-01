import assert from "node:assert/strict";
import {
  validateAggregateReportEvidenceInstagram,
  validatePersonaAnalysisInstagram,
  validatePersonaAnalysisLinkedIn,
} from "../src/platform/ai/validation/validateOutput.js";
import type { StructuredInstagramPost } from "../src/domain/instagram/structured-instagram-post.js";
import type { StructuredLinkedInProfile } from "../src/domain/linkedin/structured-linkedin-profile.js";

const post: StructuredInstagramPost = {
  schemaVersion: "1.0",
  mediaItems: [
    {
      mediaItemId: "media_0",
      mediaType: "image",
      regions: [
        {
          imageRegionId: "media_0_region_0",
          kind: "product",
          label: "Mug",
          description: "White ceramic mug",
          position: { vertical: "center", horizontal: "center" },
        },
      ],
    },
  ],
  composition: {
    sectionId: "composition_main",
    colorPalette: ["#fff"],
    focalPointRegionId: "media_0_region_0",
  },
  branding: { sectionId: "branding_main", logoVisible: false },
  detectedText: [],
  caption: {
    original: "Morning coffee",
    normalized: "Morning coffee",
    sections: [{ sectionId: "caption_main", kind: "full", text: "Morning coffee" }],
  },
  hashtags: [{ hashtagId: "hashtag_0", tag: "slowmorning" }],
};

const personaDraft = {
  analysisRunId: "a1",
  personaId: "new_viewer",
  personaDisplayName: "New Viewer",
  firstImpression: "Clear product photo.",
  snapshotSeconds: "Looked at the mug.",
  lensSummary: "Visual first.",
  claims: [
    {
      claimId: "c1",
      kind: "strength" as const,
      statement: "Product is centered.",
      evidence: [
        { sectionId: "caption_main", bulletId: "0", excerpt: "Morning coffee" },
        { sectionId: "hashtags", bulletId: "0" },
        { sectionId: "branding_main", bulletId: "0" },
        { sectionId: "media_0", bulletId: "0" },
      ],
      confidence: {
        aiConfidence: "high" as const,
        aiConfidenceReason: "Visible in frame",
        evidenceStrength: "strong" as const,
        informationCompleteness: "sufficient" as const,
      },
    },
  ],
};

const persona = validatePersonaAnalysisInstagram(personaDraft, post);
assert.equal(persona.valid, true, persona.errors.join("; "));
assert.equal(persona.repairAttempted, true);
const claim = (persona.data as typeof personaDraft).claims[0]!;
assert.ok(claim.evidence.every((e) => !e.bulletId || e.bulletId !== "0"));
assert.ok(claim.evidence.some((e) => e.sectionId === "caption_main"));
assert.ok(claim.evidence.some((e) => e.sectionId === "hashtag_0"));
assert.ok(claim.evidence.some((e) => e.sectionId === "media_0_region_0" || e.sectionId === "media_0"));

const aggregateDraft = {
  analysisRunId: "a1",
  contentVersionId: "cv1",
  executiveSummary: "Clear product post.",
  overallFirstImpression: "Product-first photo.",
  consensusThemes: ["Clear product"],
  conflictingPerspectives: [],
  personaHeadlines: { new_viewer: "Clear product" },
  synthesisClaims: [
    {
      claimId: "s1",
      statement: "Mug leads the frame.",
      sourceClaimIds: ["c1"],
      sourcePersonaIds: ["new_viewer"],
      evidence: [
        { sectionId: "composition_main", bulletId: "0" },
        { sectionId: "caption_line_0", bulletId: "0" },
        { sectionId: "hashtag_0", bulletId: "1" },
      ],
    },
  ],
  availability: [{ personaId: "new_viewer", displayName: "New Viewer", status: "available" as const }],
};

const aggregate = validateAggregateReportEvidenceInstagram(aggregateDraft, post, [
  { personaId: "new_viewer", claims: [{ claimId: "c1" }] },
]);
assert.equal(aggregate.valid, true, aggregate.errors.join("; "));
assert.equal(aggregate.repairAttempted, true);

const linkedIn: StructuredLinkedInProfile = {
  schemaVersion: "1.0",
  identity: { name: "Jordan Lee", headline: "Intern" },
  about: {
    sectionId: "about_main",
    body: "CS junior.",
    bullets: [],
  },
  experience: [
    {
      sectionId: "exp_0",
      title: "Intern",
      company: "Northwind",
      descriptionBullets: [{ bulletId: "b1", text: "Shipped webhooks." }],
    },
  ],
  education: [],
  skills: [{ skillId: "skill_0", name: "TypeScript" }],
  certifications: [],
  projects: [],
  featured: [],
  recommendations: [],
  licenses: [],
  volunteer: [],
  publications: [],
  honors: [],
  languages: [],
};

const linkedInPersona = validatePersonaAnalysisLinkedIn(
  {
    ...personaDraft,
    personaId: "recruiter",
    personaDisplayName: "Recruiter",
    claims: [
      {
        ...personaDraft.claims[0],
        evidence: [
          { sectionId: "experience", bulletId: "0" },
          { sectionId: "skills" },
          { sectionId: "identity" },
        ],
      },
    ],
  },
  linkedIn,
);
assert.equal(linkedInPersona.valid, true, linkedInPersona.errors.join("; "));
assert.equal(linkedInPersona.repairAttempted, true);

console.log("smoke-evidence-repair: ok");
