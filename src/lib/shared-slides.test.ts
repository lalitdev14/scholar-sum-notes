import { describe, expect, it } from "bun:test";
import {
  PDF_TYPE,
  PPTX_TYPE,
  SHARED_DAILY_LIMIT,
  headerMatchesType,
  isSharedSlidePath,
  reportReasonLabel,
  sharedByLabel,
  sharedSlidePath,
  slideFileType,
  titleFromFileName,
  uploadLimitDecision,
} from "./shared-slides";

const CLASS = "aaaaaaaa-0000-4000-8000-000000000001";
const ID = "bbbbbbbb-0000-4000-8000-000000000002";

describe("uploadLimitDecision", () => {
  it("allows a student up to 10 shares a day", () => {
    expect(SHARED_DAILY_LIMIT).toBe(10);
    expect(uploadLimitDecision({ isAdmin: false, recentUploads: 0 })).toEqual({
      allowed: true,
      remaining: 10,
    });
    expect(uploadLimitDecision({ isAdmin: false, recentUploads: 9 })).toEqual({
      allowed: true,
      remaining: 1,
    });
  });
  it("refuses the 11th share with a clear message", () => {
    const d = uploadLimitDecision({ isAdmin: false, recentUploads: 10 });
    expect(d.allowed).toBe(false);
    if (!d.allowed)
      expect(d.message).toBe("You can share up to 10 slide decks a day. Try again tomorrow.");
    expect(uploadLimitDecision({ isAdmin: false, recentUploads: 25 }).allowed).toBe(false);
  });
  it("never limits admins", () => {
    expect(uploadLimitDecision({ isAdmin: true, recentUploads: 500 })).toEqual({
      allowed: true,
      remaining: null,
    });
  });
});

describe("labels", () => {
  it("keeps classmates anonymous", () => {
    expect(sharedByLabel(false)).toBe("Shared by a classmate");
    expect(sharedByLabel(true)).toBe("Shared by LectureLoop");
  });
  it("names report reasons", () => {
    expect(reportReasonLabel("wrong_class")).toBe("Wrong class");
    expect(reportReasonLabel("copyright")).toBe("Copyright");
  });
  it("suggests a title from the file name", () => {
    expect(titleFromFileName("Week_3 Graphs.pdf")).toBe("Week 3 Graphs");
    expect(titleFromFileName("deck.PPTX")).toBe("deck");
    expect(titleFromFileName(`${"x".repeat(200)}.pdf`)).toHaveLength(120);
  });
});

describe("storage paths", () => {
  it("builds and recognises paths under shared/<class>/", () => {
    expect(sharedSlidePath(CLASS, ID, PDF_TYPE)).toBe(`shared/${CLASS}/${ID}.pdf`);
    expect(isSharedSlidePath(sharedSlidePath(CLASS, ID, PPTX_TYPE), CLASS, PPTX_TYPE)).toBe(true);
  });
  it("rejects other classes, types and folders", () => {
    const other = "cccccccc-0000-4000-8000-000000000003";
    expect(isSharedSlidePath(`shared/${other}/${ID}.pdf`, CLASS, PDF_TYPE)).toBe(false);
    expect(isSharedSlidePath(`shared/${CLASS}/${ID}.pdf`, CLASS, PPTX_TYPE)).toBe(false);
    expect(isSharedSlidePath(`${ID}/${CLASS}/${ID}.pdf`, CLASS, PDF_TYPE)).toBe(false);
    expect(isSharedSlidePath(`shared/${CLASS}/../x/${ID}.pdf`, CLASS, PDF_TYPE)).toBe(false);
  });
});

describe("file types", () => {
  it("checks the first bytes", () => {
    expect(headerMatchesType(new TextEncoder().encode("%PDF-1.7"), PDF_TYPE)).toBe(true);
    expect(headerMatchesType(new TextEncoder().encode("PK\u0003\u0004"), PPTX_TYPE)).toBe(true);
    expect(headerMatchesType(new TextEncoder().encode("PK\u0003\u0004"), PDF_TYPE)).toBe(false);
  });
  it("detects the type from name and content", async () => {
    expect(await slideFileType(new File(["%PDF-1.4"], "a.pdf"))).toBe(PDF_TYPE);
    expect(await slideFileType(new File(["PK\u0003\u0004"], "a.pptx"))).toBe(PPTX_TYPE);
    expect(await slideFileType(new File(["hello"], "a.pdf"))).toBeNull();
    expect(await slideFileType(new File(["%PDF"], "a.key"))).toBeNull();
  });
});
