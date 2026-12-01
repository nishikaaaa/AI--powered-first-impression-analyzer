"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState, type FormEvent } from "react";
import { FileText, Upload } from "lucide-react";
import { submitLinkedInProfile, uploadLinkedInPdf } from "@/lib/api";
import { upsertHistory } from "@/lib/history";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/shared/page-header";
import { cn } from "@/lib/utils";

const MIN_CHARS = 50;
const PLACEHOLDER = `Alex Chen
Senior Software Engineer · San Francisco Bay Area

About
Backend engineer focused on distributed systems and developer experience.

Experience
Example Co — Senior Software Engineer
Jan 2021 – Present
• Led API platform serving 2M daily users.`;

const STEPS = [
  "Open the LinkedIn profile on desktop. This works for your profile and for other people’s profiles.",
  "Click More, or Resources on your own profile.",
  "Select Save to PDF. LinkedIn downloads a résumé-style PDF of that profile.",
  "Drop that PDF here. We read the headline, About, experience, education, and skills from the file.",
];

export function LinkedInEditor() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = text.trim();
  const charCount = trimmed.length;
  const tooShort = charCount > 0 && charCount < MIN_CHARS;
  const canSubmitText = charCount >= MIN_CHARS && !loading;

  const hint = useMemo(() => {
    if (charCount === 0) return "Paste headline, About, Experience, Education, and Skills.";
    if (tooShort) return `${MIN_CHARS - charCount} more characters to analyze.`;
    return "Looks long enough to structure.";
  }, [charCount, tooShort]);

  const goToAnalysis = useCallback(
    (analysisId: string, contentId: string) => {
      upsertHistory({
        analysisId,
        contentId,
        contentType: "linkedin_profile",
        status: "queued",
      });
      router.push(`/analysis/${analysisId}`);
    },
    [router],
  );

  const submitFile = useCallback(
    async (file: File) => {
      if (file.type !== "application/pdf") {
        setError("Upload the PDF from LinkedIn’s Save to PDF.");
        return;
      }
      setError(null);
      setFileName(file.name);
      setLoading(true);
      try {
        const { analysisId, contentId } = await uploadLinkedInPdf(file);
        goToAnalysis(analysisId, contentId);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not read that PDF.");
        setLoading(false);
      }
    },
    [goToAnalysis],
  );

  async function onSubmitText(e: FormEvent) {
    e.preventDefault();
    if (!canSubmitText) return;
    setError(null);
    setLoading(true);
    try {
      const { analysisId, contentId } = await submitLinkedInProfile(trimmed);
      goToAnalysis(analysisId, contentId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start analysis.");
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <PageHeader
        eyebrow="LinkedIn"
        title="Save the profile to PDF. We’ll read it from there."
        description="LinkedIn’s Save to PDF already collects the profile. Drop that file here and we analyze headline, About, experience, education, and skills. No copying sections by hand."
      />

      <ol className="list-decimal space-y-2 rounded-2xl border border-border bg-card px-5 py-4 pl-9 text-sm leading-relaxed text-muted-foreground">
        {STEPS.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Use LinkedIn on a desktop browser. Save to PDF is not in the mobile app, it works best when the profile language is English, and LinkedIn may hide it on some accounts.
      </p>

      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files[0];
          if (file) void submitFile(file);
        }}
        className={cn(
          "flex cursor-pointer flex-col items-center rounded-2xl border border-dashed px-8 py-16 transition-colors duration-fast",
          dragging ? "border-primary bg-primary/5" : "border-border bg-card hover:border-primary/50",
          loading && "pointer-events-none opacity-60",
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf"
          className="sr-only"
          disabled={loading}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void submitFile(file);
          }}
        />
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted">
          {fileName ? <FileText className="h-5 w-5" aria-hidden /> : <Upload className="h-5 w-5" aria-hidden />}
        </span>
        <p className="mt-4 font-medium">{fileName ?? "Drop the LinkedIn PDF"}</p>
        <p className="mt-1 text-sm text-muted-foreground">Save to PDF · or click to browse · max 10 MB</p>
        {loading && fileName && <p className="mt-4 text-sm text-primary">Reading the profile…</p>}
      </label>
      <Button type="button" variant="outline" onClick={() => inputRef.current?.click()} disabled={loading}>
        Choose PDF
      </Button>

      <details className="rounded-2xl border border-border bg-card px-5 py-4">
        <summary className="cursor-pointer text-sm font-medium">Can’t download the PDF? Paste the profile text</summary>
        <form onSubmit={(e) => void onSubmitText(e)} className="mt-4 space-y-4">
          <label htmlFor="profileText" className="sr-only">
            LinkedIn profile text
          </label>
          <Textarea
            id="profileText"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={PLACEHOLDER}
            rows={12}
            disabled={loading}
            aria-describedby="linkedin-hint"
            className="min-h-[240px] font-mono text-[13px]"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p id="linkedin-hint" className="text-xs text-muted-foreground">
              {charCount} characters · {hint}
            </p>
            <Button type="submit" disabled={!canSubmitText}>
              {loading && !fileName ? "Starting analysis…" : "Analyze pasted text"}
            </Button>
          </div>
        </form>
      </details>

      {error && (
        <p className="rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:bg-rose-950 dark:text-rose-200" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
