export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      pro_requests: {
        Row: {
          created_at: string
          handled_at: string | null
          handled_by: string | null
          id: string
          plan: string
          status: string
          user_id: string
        }
        Insert: {
          created_at?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          plan?: string
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          plan?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      user_plans: {
        Row: {
          plan: string
          tier: string | null
          updated_at: string
          updated_by: string | null
          user_id: string
        }
        Insert: {
          plan?: string
          tier?: string | null
          updated_at?: string
          updated_by?: string | null
          user_id: string
        }
        Update: {
          plan?: string
          tier?: string | null
          updated_at?: string
          updated_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      admin_audit_log: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          created_at: string
          details: Json
          id: string
          target: string | null
          ip_hash: string | null
          user_agent: string | null
          aal: string | null
        }
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          details?: Json
          id?: string
          target?: string | null
          ip_hash?: string | null
          user_agent?: string | null
          aal?: string | null
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          details?: Json
          id?: string
          target?: string | null
          ip_hash?: string | null
          user_agent?: string | null
          aal?: string | null
        }
        Relationships: []
      }
      admin_sign_in_attempts: {
        Row: {
          id: number
          created_at: string
          email_hash: string
          success: boolean
          reason: string
          ip_hash: string | null
          user_agent: string | null
        }
        Insert: {
          id?: never
          created_at?: string
          email_hash: string
          success: boolean
          reason: string
          ip_hash?: string | null
          user_agent?: string | null
        }
        Update: {
          id?: never
          created_at?: string
          email_hash?: string
          success?: boolean
          reason?: string
          ip_hash?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      admin_security_settings: {
        Row: {
          id: boolean
          require_mfa: boolean
          updated_at: string
        }
        Insert: {
          id?: boolean
          require_mfa?: boolean
          updated_at?: string
        }
        Update: {
          id?: boolean
          require_mfa?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      ai_usage: {
        Row: {
          count: number
          day: string
          feature: string
          user_id: string
        }
        Insert: {
          count?: number
          day?: string
          feature: string
          user_id: string
        }
        Update: {
          count?: number
          day?: string
          feature?: string
          user_id?: string
        }
        Relationships: []
      }
      allowed_email_domains: {
        Row: {
          created_at: string
          domain: string
          university_id: string | null
        }
        Insert: {
          created_at?: string
          domain: string
          university_id?: string | null
        }
        Update: {
          created_at?: string
          domain?: string
          university_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "allowed_email_domains_university_id_fkey"
            columns: ["university_id"]
            isOneToOne: false
            referencedRelation: "universities"
            referencedColumns: ["id"]
          },
        ]
      }
      announcement_reads: {
        Row: {
          announcement_id: string
          read_at: string
          user_id: string
        }
        Insert: {
          announcement_id: string
          read_at?: string
          user_id: string
        }
        Update: {
          announcement_id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "announcement_reads_announcement_id_fkey"
            columns: ["announcement_id"]
            isOneToOne: false
            referencedRelation: "announcements"
            referencedColumns: ["id"]
          },
        ]
      }
      announcements: {
        Row: {
          active: boolean
          body: string
          created_at: string
          created_by: string | null
          id: string
          title: string
        }
        Insert: {
          active?: boolean
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          title: string
        }
        Update: {
          active?: boolean
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          title?: string
        }
        Relationships: []
      }
      audio_transcripts: {
        Row: {
          class_id: string
          created_at: string
          duration_seconds: number
          id: string
          title: string
          transcript: string
          user_id: string
        }
        Insert: {
          class_id: string
          created_at?: string
          duration_seconds?: number
          id?: string
          title?: string
          transcript?: string
          user_id: string
        }
        Update: {
          class_id?: string
          created_at?: string
          duration_seconds?: number
          id?: string
          title?: string
          transcript?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audio_transcripts_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
        ]
      }
      class_completion: {
        Row: {
          class_id: string
          completed_on: string
          created_at: string
          updated_at: string
          user_id: string
        }
        Insert: {
          class_id: string
          completed_on: string
          created_at?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          class_id?: string
          completed_on?: string
          created_at?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "class_completion_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
        ]
      }
      class_sections: {
        Row: {
          class_id: string
          created_at: string
          end_date: string | null
          id: string
          meetings: Json
          meets: string
          schedule_type: string
          section_no: string
          skip_dates: string[]
          start_date: string | null
          term: string
          updated_at: string
          user_id: string
        }
        Insert: {
          class_id: string
          created_at?: string
          end_date?: string | null
          id?: string
          meetings?: Json
          meets?: string
          schedule_type?: string
          section_no: string
          skip_dates?: string[]
          start_date?: string | null
          term: string
          updated_at?: string
          user_id: string
        }
        Update: {
          class_id?: string
          created_at?: string
          end_date?: string | null
          id?: string
          meetings?: Json
          meets?: string
          schedule_type?: string
          section_no?: string
          skip_dates?: string[]
          start_date?: string | null
          term?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "class_sections_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
        ]
      }
      class_shared_slide_reports: {
        Row: {
          class_id: string
          created_at: string
          details: string
          id: string
          reason: string
          reported_by: string
          resolved_at: string | null
          resolved_by: string | null
          slide_id: string
          status: string
        }
        Insert: {
          class_id: string
          created_at?: string
          details?: string
          id?: string
          reason: string
          reported_by?: string
          resolved_at?: string | null
          resolved_by?: string | null
          slide_id: string
          status?: string
        }
        Update: {
          class_id?: string
          created_at?: string
          details?: string
          id?: string
          reason?: string
          reported_by?: string
          resolved_at?: string | null
          resolved_by?: string | null
          slide_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "class_shared_slide_reports_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_shared_slide_reports_slide_id_fkey"
            columns: ["slide_id"]
            isOneToOne: false
            referencedRelation: "class_shared_slides"
            referencedColumns: ["id"]
          },
        ]
      }
      class_shared_slides: {
        Row: {
          class_id: string
          content_sha256: string
          content_type: string
          created_at: string
          file_name: string
          file_path: string
          id: string
          lecture_date: string | null
          page_count: number | null
          size_bytes: number
          text_fingerprint: Json | null
          title: string
          uploaded_by: string | null
          uploader_is_admin: boolean
          word_count: number
        }
        Insert: {
          class_id: string
          content_sha256: string
          content_type: string
          created_at?: string
          file_name: string
          file_path: string
          id?: string
          lecture_date?: string | null
          page_count?: number | null
          size_bytes: number
          text_fingerprint?: Json | null
          title: string
          uploaded_by?: string | null
          uploader_is_admin?: boolean
          word_count?: number
        }
        Update: {
          class_id?: string
          content_sha256?: string
          content_type?: string
          created_at?: string
          file_name?: string
          file_path?: string
          id?: string
          lecture_date?: string | null
          page_count?: number | null
          size_bytes?: number
          text_fingerprint?: Json | null
          title?: string
          uploaded_by?: string | null
          uploader_is_admin?: boolean
          word_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "class_shared_slides_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
        ]
      }
      classes: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          id: string
          professor: string
          subject: string
          term: string
          university_id: string | null
        }
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          professor: string
          subject: string
          term?: string
          university_id?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          professor?: string
          subject?: string
          term?: string
          university_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "classes_university_id_fkey"
            columns: ["university_id"]
            isOneToOne: false
            referencedRelation: "universities"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_messages: {
        Row: {
          created_at: string
          email: string
          id: string
          message: string
          name: string
          resolved_at: string | null
          status: string
          topic: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          message: string
          name: string
          resolved_at?: string | null
          status?: string
          topic?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          message?: string
          name?: string
          resolved_at?: string | null
          status?: string
          topic?: string
          user_id?: string | null
        }
        Relationships: []
      }
      enrollments: {
        Row: {
          class_id: string
          created_at: string
          id: string
          user_id: string
        }
        Insert: {
          class_id: string
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          class_id?: string
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "enrollments_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
        ]
      }
      faculty_requests: {
        Row: {
          admin_note: string
          created_at: string
          department: string
          id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          university_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          admin_note?: string
          created_at?: string
          department?: string
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          university_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_note?: string
          created_at?: string
          department?: string
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          university_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "faculty_requests_university_id_fkey"
            columns: ["university_id"]
            isOneToOne: false
            referencedRelation: "universities"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback: {
        Row: {
          admin_note: string
          category: string
          class_id: string | null
          created_at: string
          id: string
          message: string
          status: string
          university_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          admin_note?: string
          category?: string
          class_id?: string | null
          created_at?: string
          id?: string
          message: string
          status?: string
          university_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_note?: string
          category?: string
          class_id?: string | null
          created_at?: string
          id?: string
          message?: string
          status?: string
          university_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "feedback_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_university_id_fkey"
            columns: ["university_id"]
            isOneToOne: false
            referencedRelation: "universities"
            referencedColumns: ["id"]
          },
        ]
      }
      handwriting_pages: {
        Row: {
          background_path: string | null
          class_id: string
          created_at: string
          id: string
          image_path: string
          notebook_id: string | null
          notebook_title: string | null
          page_height: number
          page_index: number
          paper: string
          strokes: Json | null
          transcript: string
          updated_at: string
          user_id: string
        }
        Insert: {
          background_path?: string | null
          class_id: string
          created_at?: string
          id?: string
          image_path: string
          notebook_id?: string | null
          notebook_title?: string | null
          page_height?: number
          page_index?: number
          paper?: string
          strokes?: Json | null
          transcript?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          background_path?: string | null
          class_id?: string
          created_at?: string
          id?: string
          image_path?: string
          notebook_id?: string | null
          notebook_title?: string | null
          page_height?: number
          page_index?: number
          paper?: string
          strokes?: Json | null
          transcript?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "handwriting_pages_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
        ]
      }
      lecture_slides: {
        Row: {
          class_id: string
          content_type: string
          created_at: string
          file_name: string
          file_path: string
          id: string
          title: string
          user_id: string
        }
        Insert: {
          class_id: string
          content_type: string
          created_at?: string
          file_name: string
          file_path: string
          id?: string
          title?: string
          user_id: string
        }
        Update: {
          class_id?: string
          content_type?: string
          created_at?: string
          file_name?: string
          file_path?: string
          id?: string
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lecture_slides_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
        ]
      }
      note_versions: {
        Row: {
          content: string
          created_at: string
          id: string
          note_id: string
          saved_at: string
          user_id: string
          words: number
        }
        Insert: {
          content: string
          created_at?: string
          id?: string
          note_id: string
          saved_at: string
          user_id: string
          words?: number
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          note_id?: string
          saved_at?: string
          user_id?: string
          words?: number
        }
        Relationships: [
          {
            foreignKeyName: "note_versions_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "notes"
            referencedColumns: ["id"]
          },
        ]
      }
      notes: {
        Row: {
          class_id: string
          content: string
          created_at: string
          id: string
          key_points: Json
          summary: string
          summary_updated_at: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          class_id: string
          content?: string
          created_at?: string
          id?: string
          key_points?: Json
          summary?: string
          summary_updated_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          class_id?: string
          content?: string
          created_at?: string
          id?: string
          key_points?: Json
          summary?: string
          summary_updated_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notes_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_path: string | null
          created_at: string
          full_name: string
          id: string
          university_id: string | null
        }
        Insert: {
          avatar_path?: string | null
          created_at?: string
          full_name?: string
          id: string
          university_id?: string | null
        }
        Update: {
          avatar_path?: string | null
          created_at?: string
          full_name?: string
          id?: string
          university_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_university_id_fkey"
            columns: ["university_id"]
            isOneToOne: false
            referencedRelation: "universities"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          last_used_at: string | null
          p256dh: string
          user_agent: string
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          last_used_at?: string | null
          p256dh: string
          user_agent?: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          last_used_at?: string | null
          p256dh?: string
          user_agent?: string
          user_id?: string
        }
        Relationships: []
      }
      registration_allowlist: {
        Row: {
          created_at: string
          email: string
          note: string
        }
        Insert: {
          created_at?: string
          email: string
          note?: string
        }
        Update: {
          created_at?: string
          email?: string
          note?: string
        }
        Relationships: []
      }
      reminder_log: {
        Row: {
          id: number
          kind: string
          offset_min: number
          ref_id: string
          sent_at: string
          starts_at: string
          user_id: string
        }
        Insert: {
          id?: number
          kind: string
          offset_min: number
          ref_id: string
          sent_at?: string
          starts_at: string
          user_id: string
        }
        Update: {
          id?: number
          kind?: string
          offset_min?: number
          ref_id?: string
          sent_at?: string
          starts_at?: string
          user_id?: string
        }
        Relationships: []
      }
      reminder_settings: {
        Row: {
          classes: boolean
          meetings: boolean
          updated_at: string
          user_id: string
        }
        Insert: {
          classes?: boolean
          meetings?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          classes?: boolean
          meetings?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      slide_bookmarks: {
        Row: {
          comment: string
          created_at: string
          id: string
          slide_id: string
          slide_number: number
          user_id: string
        }
        Insert: {
          comment?: string
          created_at?: string
          id?: string
          slide_id: string
          slide_number: number
          user_id: string
        }
        Update: {
          comment?: string
          created_at?: string
          id?: string
          slide_id?: string
          slide_number?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "slide_bookmarks_slide_id_fkey"
            columns: ["slide_id"]
            isOneToOne: false
            referencedRelation: "lecture_slides"
            referencedColumns: ["id"]
          },
        ]
      }
      study_cards: {
        Row: {
          back: string
          class_id: string
          created_at: string
          deleted_at: string | null
          due_on: string | null
          ease: number
          front: string
          id: string
          interval_days: number
          lapses: number
          last_reviewed_at: string | null
          reps: number
          source: string
          user_id: string
        }
        Insert: {
          back: string
          class_id: string
          created_at?: string
          deleted_at?: string | null
          due_on?: string | null
          ease?: number
          front: string
          id?: string
          interval_days?: number
          lapses?: number
          last_reviewed_at?: string | null
          reps?: number
          source?: string
          user_id?: string
        }
        Update: {
          back?: string
          class_id?: string
          created_at?: string
          deleted_at?: string | null
          due_on?: string | null
          ease?: number
          front?: string
          id?: string
          interval_days?: number
          lapses?: number
          last_reviewed_at?: string | null
          reps?: number
          source?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "study_cards_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: false
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
        ]
      }
      study_reviews: {
        Row: {
          card_id: string
          created_at: string
          id: string
          rating: number
          review_day: string
          reviewed_at: string
          user_id: string
        }
        Insert: {
          card_id: string
          created_at?: string
          id: string
          rating: number
          review_day: string
          reviewed_at: string
          user_id?: string
        }
        Update: {
          card_id?: string
          created_at?: string
          id?: string
          rating?: number
          review_day?: string
          reviewed_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "study_reviews_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "study_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      study_settings: {
        Row: {
          daily_free: number
          daily_pro: number
          daily_pro_plus: number
          enabled: boolean
          id: boolean
          site_daily: number
          site_unlimited: boolean
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          daily_free?: number
          daily_pro?: number
          daily_pro_plus?: number
          enabled?: boolean
          id?: boolean
          site_daily?: number
          site_unlimited?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          daily_free?: number
          daily_pro?: number
          daily_pro_plus?: number
          enabled?: boolean
          id?: boolean
          site_daily?: number
          site_unlimited?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      pro_trial_settings: {
        Row: {
          id: boolean
          starts_at: string
        }
        Insert: {
          id?: boolean
          starts_at?: string
        }
        Update: {
          id?: boolean
          starts_at?: string
        }
        Relationships: []
      }
      study_usage: {
        Row: {
          cards: number
          day: string
          refunded: number
          used: number
          user_id: string
        }
        Insert: {
          cards?: number
          day: string
          refunded?: number
          used?: number
          user_id: string
        }
        Update: {
          cards?: number
          day?: string
          refunded?: number
          used?: number
          user_id?: string
        }
        Relationships: []
      }
      study_usage_days: {
        Row: {
          calls: number
          day: string
          failed: number
        }
        Insert: {
          calls?: number
          day: string
          failed?: number
        }
        Update: {
          calls?: number
          day?: string
          failed?: number
        }
        Relationships: []
      }
      tutor_class_settings: {
        Row: {
          class_id: string
          enabled: boolean
          extra_rules: string
          subject_context: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          class_id: string
          enabled?: boolean
          extra_rules?: string
          subject_context?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          class_id?: string
          enabled?: boolean
          extra_rules?: string
          subject_context?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tutor_class_settings_class_id_fkey"
            columns: ["class_id"]
            isOneToOne: true
            referencedRelation: "classes"
            referencedColumns: ["id"]
          },
        ]
      }
      tutor_settings: {
        Row: {
          blocked_topics: string[]
          daily_messages_free: number | null
          daily_messages_pro: number | null
          daily_messages_pro_plus: number | null
          daily_tokens_free: number | null
          daily_tokens_pro: number | null
          daily_tokens_pro_plus: number | null
          enabled: boolean
          global_daily_tokens: number | null
          global_instructions: string
          id: boolean
          max_output_tokens_deep: number | null
          max_output_tokens_simple: number | null
          max_output_tokens_standard: number | null
          per_minute: number | null
          strictness: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          blocked_topics?: string[]
          daily_messages_free?: number | null
          daily_messages_pro?: number | null
          daily_messages_pro_plus?: number | null
          daily_tokens_free?: number | null
          daily_tokens_pro?: number | null
          daily_tokens_pro_plus?: number | null
          enabled?: boolean
          global_daily_tokens?: number | null
          global_instructions?: string
          id?: boolean
          max_output_tokens_deep?: number | null
          max_output_tokens_simple?: number | null
          max_output_tokens_standard?: number | null
          per_minute?: number | null
          strictness?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          blocked_topics?: string[]
          daily_messages_free?: number | null
          daily_messages_pro?: number | null
          daily_messages_pro_plus?: number | null
          daily_tokens_free?: number | null
          daily_tokens_pro?: number | null
          daily_tokens_pro_plus?: number | null
          enabled?: boolean
          global_daily_tokens?: number | null
          global_instructions?: string
          id?: boolean
          max_output_tokens_deep?: number | null
          max_output_tokens_simple?: number | null
          max_output_tokens_standard?: number | null
          per_minute?: number | null
          strictness?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      universities: {
        Row: {
          accent_color: string
          created_at: string
          email_domain: string
          id: string
          name: string
          primary_color: string
        }
        Insert: {
          accent_color?: string
          created_at?: string
          email_domain: string
          id?: string
          name: string
          primary_color?: string
        }
        Update: {
          accent_color?: string
          created_at?: string
          email_domain?: string
          id?: string
          name?: string
          primary_color?: string
        }
        Relationships: []
      }
      university_calendar_events: {
        Row: {
          created_at: string
          end_date: string | null
          follows_weekday: number | null
          id: string
          kind: string
          label: string
          source_url: string | null
          start_date: string
          term: string
          university_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          end_date?: string | null
          follows_weekday?: number | null
          id?: string
          kind: string
          label?: string
          source_url?: string | null
          start_date: string
          term: string
          university_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          end_date?: string | null
          follows_weekday?: number | null
          id?: string
          kind?: string
          label?: string
          source_url?: string | null
          start_date?: string
          term?: string
          university_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "university_calendar_events_university_id_fkey"
            columns: ["university_id"]
            isOneToOne: false
            referencedRelation: "universities"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_activity_days: {
        Row: {
          day: string
          first_seen: string
          last_seen: string
          signed_in_at: string | null
          user_id: string
        }
        Insert: {
          day: string
          first_seen?: string
          last_seen?: string
          signed_in_at?: string | null
          user_id: string
        }
        Update: {
          day?: string
          first_seen?: string
          last_seen?: string
          signed_in_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      record_activity: { Args: never; Returns: undefined }
      admin_set_role: {
        Args: {
          _target: string
          _role: Database["public"]["Enums"]["app_role"]
          _grant: boolean
          _ip_hash?: string | null
          _user_agent?: string | null
        }
        Returns: boolean
      }
      purge_admin_audit_log: { Args: never; Returns: number }
      can_view_class_shared_slides: {
        Args: { _class_id: string }
        Returns: boolean
      }
      can_register: { Args: { _email: string }; Returns: boolean }
      consume_ai_quota: { Args: { _feature: string }; Returns: boolean }
      consume_summary_quota: { Args: never; Returns: string }
      record_study_review: {
        Args: {
          _id: string
          _card_id: string
          _rating: number
          _reviewed_at: string
          _review_day: string
        }
        Returns: Database["public"]["Tables"]["study_cards"]["Row"][]
      }
      study_access: { Args: { _user_id: string }; Returns: Json }
      study_charge: { Args: { _user_id: string }; Returns: Json }
      study_open: { Args: never; Returns: boolean }
      study_refund: { Args: { _day: string; _user_id: string }; Returns: boolean }
      study_reserve: { Args: { _kind: string; _user_id: string }; Returns: Json }
      study_settle: {
        Args: {
          _user_id: string
          _day: string
          _unit: string
          _reserved: number
          _delivered: number
        }
        Returns: boolean
      }
      plan_info: { Args: { _user_id: string }; Returns: Json }
      running_trials: { Args: never; Returns: Json }
      my_plan: { Args: never; Returns: Json }
      current_university_id: { Args: never; Returns: string }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_classmate: { Args: { target_class_id: string }; Returns: boolean }
      is_reviewer: { Args: { _user_id: string }; Returns: boolean }
      shares_class_with: { Args: { _user_id: string }; Returns: boolean }
    }
    Enums: {
      app_role: "admin" | "student" | "faculty" | "super_admin"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "student", "faculty", "super_admin"],
    },
  },
} as const
