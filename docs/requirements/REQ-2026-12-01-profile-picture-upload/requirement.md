# REQ-2026-12-01-profile-picture-upload: Profile picture upload

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-01-profile-picture-upload            |
| Status       | Ready for build   |
| Requested by | Product owner     |
| Created      | 2026-12-01          |
| Branch       | `claude/profile-photo` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> uploading profile picture option

## 2. Problem / goal

The profile page shows an initials circle only. The product owner asked for an option to
**upload a profile picture**.

## 3. Scope

**In scope**

- On `/profile`, the avatar gets "Upload photo" / "Change photo" and "Remove photo".
- Accepts JPEG, PNG, WebP or HEIC/HEIF up to 10 MB. The image is cropped to a centred square
  (simple crop/zoom preview before saving) and resized in the browser to 512×512 WebP or JPEG
  before upload, so stored files are small.
- The photo shows on the profile header and in the header account button (desktop and
  mobile). The initials circle stays as the fallback.
- Private storage: only the student can read or write their own photo (there are no social
  features; nobody else sees it).

**Out of scope**

- Showing photos to other students; Google profile photo import.

## 4. User stories

- As a student, I want to add a photo to my profile so the app feels like mine.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | On `/profile` the avatar offers "Upload photo" (or "Change photo" when one exists) via file picker (and drag-and-drop onto the avatar on desktop); keyboard accessible with a visible label. |
| AC-2 | Only JPEG, PNG, WebP, HEIC/HEIF up to 10 MB are accepted; other files show a clear error and nothing is uploaded. |
| AC-3 | Before saving, a crop preview shows a square crop with zoom/position; "Save photo" uploads a 512×512 compressed image (≤ ~300 KB); "Cancel" discards. |
| AC-4 | After saving, the photo replaces the initials in the profile header and the header account button (desktop + mobile) without a page reload, with a "Photo updated" toast. |
| AC-5 | "Remove photo" (with confirm) deletes the stored file and goes back to initials. |
| AC-6 | Storage is private: a new `avatars` bucket where each student can only read/write/delete files in their own folder; the app shows the photo via a short-lived signed URL; the profile row stores only the path. |
| AC-7 | Errors (upload failure, offline) show a clear message and keep the previous photo/initials. |
| AC-8 | Light/dark, 390 px, reduced motion; typecheck, unit tests (file validation, crop math) and build pass. |

## 6. Design / technical notes

- **Migration** `supabase/migrations/20261201150000_avatars.sql` (additive): storage bucket
  `avatars` (private, 1 MB file limit, image/webp + image/jpeg), storage RLS policy "own folder"
  (`(storage.foldername(name))[1] = auth.uid()::text`) for select/insert/update/delete, and
  `profiles.avatar_path text` (nullable, ≤ 300 chars). Update types.ts.
  **Owner runs it before merge.**
- Path `avatars/<user id>/avatar-<timestamp>.webp`; delete the old file on replace.
- HEIC: decode if the browser can (Safari); otherwise show "This photo format isn't supported
  by your browser — try JPEG or PNG".
- Files: `src/routes/_authenticated/profile.tsx`, `AuthenticatedHeader.tsx`, new
  `src/components/AvatarUploader.tsx`, `src/lib/avatar.ts` (+ tests). No new dependency unless
  needed for cropping.

## 7. Build summary (developer)

What was changed and how each acceptance criterion is met.

## 8. Test summary (tester)

| Total | Pass | Fail | Blocked | Evidence             |
| ----- | ---- | ---- | ------- | -------------------- |
|       |      |      |         | `test-evidence.xlsx` |

## 9. Product manager verification

| Field       | Value                          |
| ----------- | ------------------------------ |
| Decision    | (Approved / Changes requested) |
| Verified by | Product manager agent          |
| Date        |                                |

Notes per acceptance criterion:

| AC   | Met? | Notes |
| ---- | ---- | ----- |
| AC-1 |      |       |

## 10. Audit trail

Append rows with `node scripts/req/audit.mjs <folder> "<Role>" "<Action>" "<Details>"`.

| Time (UTC) | Role | Action | Details |
| ---------- | ---- | ------ | ------- |
| 2026-12-01T05:22:44Z | Requirement analyst | Requirement created | Profile picture upload |
| 2026-12-01T05:22:44Z | Requirement analyst | Requirement ready for build | 8 ACs; private avatars bucket + profiles.avatar_path migration |
| 2026-12-01T05:22:44Z | Product owner | Steps 3-5 waived | Develop and raise PR directly (standing instruction) |
