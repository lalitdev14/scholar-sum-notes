# REQ-2026-12-08-separate-admin-portal: Separate admin portal

| Field        | Value             |
| ------------ | ----------------- |
| ID           | REQ-2026-12-08-separate-admin-portal            |
| Status       | In build          |
| Requested by | Product owner     |
| Created      | 2026-12-08          |
| Branch       | `claude/admin-portal` |
| PR           | (added in step 6) |

Status values: Draft → Ready for build → In build → In test → In PM review → Changes requested
→ Approved → PR raised → Merged to preprod → Released.

## 1. Request (user's words)

> make a seprate portal for admin  instead of login along with all users it should be a seprate lectureloop/admin page

## 2. Problem / goal

Today admins sign in on the same student sign-in page (`/auth`). The admin panel is just another page inside the student app: `/admin` under `_authenticated`, using the student header, with an "Admin" link in the student nav. Admin and student experiences are mixed. Afterwards, `lectureloop.org/admin` should be a self-contained admin portal: its own sign-in screen, its own layout and navigation, and no admin entry points inside the student app.

## 3. Scope

**In scope**

- New admin portal route tree at `/admin` that is not under `_authenticated`.
- **Signed out:** an admin sign-in screen (email + password, plus "Forgot password?" reusing the existing reset flow). It is clearly branded "LectureLoop Admin", has no student sign-up, no Google button and no student marketing.
- **Signed in as admin or super admin:** the existing admin panel content (overview, users, classes, subjects upload, registration settings, plans, announcements, contact messages, deleted classes, audit log), inside a dedicated admin shell. The shell has its own header with "LectureLoop Admin", the admin's name/role, theme toggle and sign out, and a section nav (sidebar on desktop, menu on phones). It does not use the student `AuthenticatedHeader` or the student footer.
- **Signed in as a non-admin:** the admin portal shows "This account doesn't have admin access" with a sign-out / "go to LectureLoop" option. It never shows admin data. Server functions already enforce admin; keep that.
- Remove the "Admin" link from the student header/menu.
- The old `/_authenticated/admin` route is removed so `/admin` resolves only to the portal. Existing bookmarks to `/admin` keep working.
- `noindex` for every admin route, and admin routes excluded from the sitemap.

**Out of scope**

- A separate Supabase project or a separate admin user table. Admins stay ordinary auth users with an `admin`/`super_admin` role in `user_roles`.
- Changing what admins can do (admin features and server functions stay as they are).
- MFA / 2FA (possible follow-up).
- A subdomain such as admin.lectureloop.org.

## 4. User stories

- As an admin, I want to go to lectureloop.org/admin and sign in there, so that I manage the site from a dedicated portal rather than the student app.
- As an admin, I want a clear admin layout with section navigation, so that I can move between users, classes, plans and messages quickly.
- As a student, I want no admin links or admin screens in my app, so that the app stays focused on my classes.
- As the site owner, I want non-admin accounts that reach /admin to see no admin data, so that the portal stays secure.

## 5. Acceptance criteria

| ID   | Criterion |
| ---- | --------- |
| AC-1 | Visiting `/admin` while signed out shows the admin sign-in screen titled "LectureLoop Admin". It has email, password and "Forgot password?", with no sign-up, Google sign-in or student marketing content. |
| AC-2 | Signing in there with an admin or super-admin account opens the admin portal at `/admin` without passing through the student sign-in page or student dashboard. |
| AC-3 | Signing in there with a non-admin account does not show any admin data. The portal shows "This account doesn't have admin access" with options to sign out or go to the student app. |
| AC-4 | Wrong email/password shows a clear error on the admin sign-in screen. Unconfirmed or NYU-domain rules give the same messages the student sign-in uses. |
| AC-5 | The admin portal uses its own shell: "LectureLoop Admin" header with the admin's name and role, theme toggle, sign out, and a section nav (sidebar ≥1024 px, menu on phones). The student `AuthenticatedHeader` and `SiteFooter` are not rendered. |
| AC-6 | Every existing admin feature still works from the portal: overview, users (role, password, delete), classes (edit/delete/restore), subject upload, registration settings, pro plans, announcements, contact messages, deleted classes and audit log. |
| AC-7 | The student header and mobile menu no longer contain an "Admin" link for any user. |
| AC-8 | Signing out from the portal returns to the admin sign-in screen at `/admin`, not the student `/auth`. |
| AC-9 | Admin routes send `noindex, nofollow` and are absent from `sitemap.xml`. |
| AC-10 | The portal works at 390 px and 1280 px in light and dark, with no horizontal scroll. |
| AC-11 | Typecheck, unit tests and build pass. |

## 6. Design / technical notes

- Create a pathless or path layout such as `src/routes/admin.tsx` (layout with the auth gate) plus children, or `src/routes/admin/route.tsx` + `index.tsx`. Remove `src/routes/_authenticated/admin.tsx`. `routeTree.gen.ts` regenerates via the router plugin (run dev/build); don't hand-edit it.
- Reuse the Supabase browser client and `useRoles()`. The admin sign-in calls `supabase.auth.signInWithPassword`, then checks roles. Keep the existing `admin.functions.ts` server checks (`assertAdmin`) unchanged.
- The session is shared with the student app on the same origin, so signing in at /admin also signs into the student app. Signing out from either signs out of both. That's acceptable; note it in the build summary.
- Reuse the existing reset-password route for "Forgot password?", returning to `/admin` after reset if simple. Otherwise `/reset-password` is fine.
- Keep the offline engine, inactivity sign-out and push wiring out of the admin portal unless trivially needed. The admin portal is online-only.
- Split the current large admin page into sections for the nav (anchors or child routes). Keep the component logic; this is a re-layout, not a rewrite.
- No database or env changes.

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
| 2026-12-08T00:38:40Z | Requirement analyst | Requirement created | Separate admin portal |
| 2026-12-08T00:39:05Z | Requirement analyst | Requirement written | 11 acceptance criteria |
| 2026-12-08T00:39:05Z | Product owner | Steps 3-5 waived | Develop-and-PR workflow per user instruction |
