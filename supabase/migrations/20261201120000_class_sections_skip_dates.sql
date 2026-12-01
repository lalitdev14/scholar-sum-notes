-- Albert class calendar import (REQ-2026-12-01-import-nyu-albert-class-calendar-file).
-- Additive only (safe for live code): dates without class (Albert EXDATE holidays) per saved
-- class schedule. Imported schedules are saved with section_no = 'Albert' and
-- schedule_type = 'ALBERT', which the existing length checks (1–20 / ≤ 20 characters) already
-- allow, and each meeting's room as an optional "location" in the meetings jsonb items, so no
-- existing constraint changes. Existing rows get an empty list.
ALTER TABLE public.class_sections
  ADD COLUMN IF NOT EXISTS skip_dates date[] NOT NULL DEFAULT '{}';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'class_sections_skip_dates_max'
       AND conrelid = 'public.class_sections'::regclass
  ) THEN
    ALTER TABLE public.class_sections
      ADD CONSTRAINT class_sections_skip_dates_max
      CHECK (cardinality(skip_dates) <= 100);
  END IF;
END
$$;
