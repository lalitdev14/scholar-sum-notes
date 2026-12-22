/**
 * Shared class slides: limits, labels and small decisions used by the class page, the admin
 * portal and the server functions. No imports, so it runs anywhere.
 */

/** Same limit as private decks and the storage bucket. */
export const SHARED_SLIDE_MAX_BYTES = 50 * 1024 * 1024;
/** Shared uploads a student may make in 24 hours (admins are exempt). */
export const SHARED_DAILY_LIMIT = 10;
export const SHARED_TITLE_MAX = 120;
export const SHARED_BUCKET = "lecture-slides";

export const PDF_TYPE = "application/pdf";
export const PPTX_TYPE =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";
export type SlideContentType = typeof PDF_TYPE | typeof PPTX_TYPE;

export const RIGHTS_CONFIRMATION =
  "I have the right to share these slides with my class (e.g. they were provided by the professor).";
export const LOW_TEXT_NOTE =
  "Couldn't check the content of this file — only exact copies are detected";

export const REPORT_REASONS = [
  { id: "wrong_class", label: "Wrong class" },
  { id: "inappropriate", label: "Inappropriate" },
  { id: "copyright", label: "Copyright" },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]["id"];

export function reportReasonLabel(reason: string): string {
  return REPORT_REASONS.find((r) => r.id === reason)?.label ?? reason;
}

/** What students see about who shared a deck (classmates stay anonymous). */
export function sharedByLabel(uploaderIsAdmin: boolean): string {
  return uploaderIsAdmin ? "Shared by LectureLoop" : "Shared by a classmate";
}

export type UploadLimitDecision =
  { allowed: true; remaining: number | null } | { allowed: false; remaining: 0; message: string };

/** May this uploader share another deck now? `recentUploads` = shares in the last 24 hours. */
export function uploadLimitDecision(input: {
  isAdmin: boolean;
  recentUploads: number;
  limit?: number;
}): UploadLimitDecision {
  const limit = input.limit ?? SHARED_DAILY_LIMIT;
  if (input.isAdmin) return { allowed: true, remaining: null };
  const remaining = limit - Math.max(0, input.recentUploads);
  if (remaining > 0) return { allowed: true, remaining };
  return {
    allowed: false,
    remaining: 0,
    message: `You can share up to ${limit} slide decks a day. Try again tomorrow.`,
  };
}

/** Title suggested from a file name: extension dropped, at most 120 characters. */
export function titleFromFileName(name: string): string {
  return name
    .replace(/\.(pdf|pptx)$/i, "")
    .replace(/[_]+/g, " ")
    .trim()
    .slice(0, SHARED_TITLE_MAX);
}

/** Storage path of a shared deck: `shared/<classId>/<id>.<pdf|pptx>`. */
export function sharedSlidePath(classId: string, id: string, contentType: SlideContentType) {
  return `shared/${classId}/${id}.${contentType === PDF_TYPE ? "pdf" : "pptx"}`;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** True for a path the server issued for this class and type. */
export function isSharedSlidePath(
  path: string,
  classId: string,
  contentType: SlideContentType,
): boolean {
  const ext = contentType === PDF_TYPE ? "pdf" : "pptx";
  return new RegExp(`^shared/${classId}/${UUID}\\.${ext}$`).test(path);
}

/** True when the first bytes match the type (PDFs start with "%PDF", .pptx files with "PK"). */
export function headerMatchesType(head: Uint8Array, contentType: SlideContentType): boolean {
  const text = String.fromCharCode(...head.slice(0, 4));
  return contentType === PDF_TYPE ? text === "%PDF" : text.startsWith("PK");
}

/**
 * PDF or PowerPoint type of a picked slide file, or null if it is neither. Uses the file name and
 * the first bytes, not the browser's reported type (often empty for .pptx).
 */
export async function slideFileType(file: File): Promise<SlideContentType | null> {
  const name = file.name.toLowerCase();
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (name.endsWith(".pdf") && headerMatchesType(head, PDF_TYPE)) return PDF_TYPE;
  if (name.endsWith(".pptx") && headerMatchesType(head, PPTX_TYPE)) return PPTX_TYPE;
  return null;
}

/** "12 Dec 2026"-style date for a timestamp or YYYY-MM-DD. */
export function shortDate(value: string): string {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
