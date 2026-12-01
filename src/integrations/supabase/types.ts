export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      pro_requests: {
        Row: {
          created_at: string;
          handled_at: string | null;
          handled_by: string | null;
          id: string;
          status: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          handled_at?: string | null;
          handled_by?: string | null;
          id?: string;
          status?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          handled_at?: string | null;
          handled_by?: string | null;
          id?: string;
          status?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      user_plans: {
        Row: {
          plan: string;
          updated_at: string;
          updated_by: string | null;
          user_id: string;
        };
        Insert: {
          plan?: string;
          updated_at?: string;
          updated_by?: string | null;
          user_id: string;
        };
        Update: {
          plan?: string;
          updated_at?: string;
          updated_by?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      admin_audit_log: {
        Row: {
          action: string;
          actor_email: string | null;
          actor_id: string | null;
          created_at: string;
          details: Json;
          id: string;
          target: string | null;
        };
        Insert: {
          action: string;
          actor_email?: string | null;
          actor_id?: string | null;
          created_at?: string;
          details?: Json;
          id?: string;
          target?: string | null;
        };
        Update: {
          action?: string;
          actor_email?: string | null;
          actor_id?: string | null;
          created_at?: string;
          details?: Json;
          id?: string;
          target?: string | null;
        };
        Relationships: [];
      };
      ai_usage: {
        Row: {
          count: number;
          day: string;
          feature: string;
          user_id: string;
        };
        Insert: {
          count?: number;
          day?: string;
          feature: string;
          user_id: string;
        };
        Update: {
          count?: number;
          day?: string;
          feature?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      allowed_email_domains: {
        Row: {
          created_at: string;
          domain: string;
          university_id: string | null;
        };
        Insert: {
          created_at?: string;
          domain: string;
          university_id?: string | null;
        };
        Update: {
          created_at?: string;
          domain?: string;
          university_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "allowed_email_domains_university_id_fkey";
            columns: ["university_id"];
            isOneToOne: false;
            referencedRelation: "universities";
            referencedColumns: ["id"];
          },
        ];
      };
      announcement_reads: {
        Row: {
          announcement_id: string;
          read_at: string;
          user_id: string;
        };
        Insert: {
          announcement_id: string;
          read_at?: string;
          user_id: string;
        };
        Update: {
          announcement_id?: string;
          read_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "announcement_reads_announcement_id_fkey";
            columns: ["announcement_id"];
            isOneToOne: false;
            referencedRelation: "announcements";
            referencedColumns: ["id"];
          },
        ];
      };
      announcements: {
        Row: {
          active: boolean;
          body: string;
          created_at: string;
          created_by: string | null;
          id: string;
          title: string;
        };
        Insert: {
          active?: boolean;
          body?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          title: string;
        };
        Update: {
          active?: boolean;
          body?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          title?: string;
        };
        Relationships: [];
      };
      audio_transcripts: {
        Row: {
          class_id: string;
          created_at: string;
          duration_seconds: number;
          id: string;
          title: string;
          transcript: string;
          user_id: string;
        };
        Insert: {
          class_id: string;
          created_at?: string;
          duration_seconds?: number;
          id?: string;
          title?: string;
          transcript?: string;
          user_id: string;
        };
        Update: {
          class_id?: string;
          created_at?: string;
          duration_seconds?: number;
          id?: string;
          title?: string;
          transcript?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "audio_transcripts_class_id_fkey";
            columns: ["class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
        ];
      };
      calendar_events: {
        Row: {
          all_day: boolean;
          ends_at: string | null;
          google_event_id: string;
          html_link: string | null;
          id: string;
          location: string | null;
          starts_at: string;
          title: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          all_day?: boolean;
          ends_at?: string | null;
          google_event_id: string;
          html_link?: string | null;
          id?: string;
          location?: string | null;
          starts_at: string;
          title?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          all_day?: boolean;
          ends_at?: string | null;
          google_event_id?: string;
          html_link?: string | null;
          id?: string;
          location?: string | null;
          starts_at?: string;
          title?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      class_calendar_events: {
        Row: {
          class_id: string;
          created_at: string;
          google_event_id: string;
          slot: string;
          user_id: string;
        };
        Insert: {
          class_id: string;
          created_at?: string;
          google_event_id: string;
          slot?: string;
          user_id: string;
        };
        Update: {
          class_id?: string;
          created_at?: string;
          google_event_id?: string;
          slot?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "class_calendar_events_class_id_fkey";
            columns: ["class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
        ];
      };
      class_calendar_pending: {
        Row: {
          attempts: number;
          class_id: string;
          failed_at: string;
          last_error: string | null;
          user_id: string;
        };
        Insert: {
          attempts?: number;
          class_id: string;
          failed_at?: string;
          last_error?: string | null;
          user_id: string;
        };
        Update: {
          attempts?: number;
          class_id?: string;
          failed_at?: string;
          last_error?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "class_calendar_pending_class_id_fkey";
            columns: ["class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
        ];
      };
      class_sections: {
        Row: {
          class_id: string;
          created_at: string;
          end_date: string | null;
          id: string;
          meetings: Json;
          meets: string;
          schedule_type: string;
          section_no: string;
          skip_dates: string[];
          start_date: string | null;
          term: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          class_id: string;
          created_at?: string;
          end_date?: string | null;
          id?: string;
          meetings?: Json;
          meets?: string;
          schedule_type?: string;
          section_no: string;
          skip_dates?: string[];
          start_date?: string | null;
          term: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          class_id?: string;
          created_at?: string;
          end_date?: string | null;
          id?: string;
          meetings?: Json;
          meets?: string;
          schedule_type?: string;
          section_no?: string;
          skip_dates?: string[];
          start_date?: string | null;
          term?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "class_sections_class_id_fkey";
            columns: ["class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
        ];
      };
      classes: {
        Row: {
          code: string;
          created_at: string;
          created_by: string | null;
          deleted_at: string | null;
          deleted_by: string | null;
          id: string;
          professor: string;
          subject: string;
          term: string;
          university_id: string | null;
        };
        Insert: {
          code: string;
          created_at?: string;
          created_by?: string | null;
          deleted_at?: string | null;
          deleted_by?: string | null;
          id?: string;
          professor: string;
          subject: string;
          term?: string;
          university_id?: string | null;
        };
        Update: {
          code?: string;
          created_at?: string;
          created_by?: string | null;
          deleted_at?: string | null;
          deleted_by?: string | null;
          id?: string;
          professor?: string;
          subject?: string;
          term?: string;
          university_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "classes_university_id_fkey";
            columns: ["university_id"];
            isOneToOne: false;
            referencedRelation: "universities";
            referencedColumns: ["id"];
          },
        ];
      };
      contact_messages: {
        Row: {
          created_at: string;
          email: string;
          id: string;
          message: string;
          name: string;
          resolved_at: string | null;
          status: string;
          topic: string;
          user_id: string | null;
        };
        Insert: {
          created_at?: string;
          email: string;
          id?: string;
          message: string;
          name: string;
          resolved_at?: string | null;
          status?: string;
          topic?: string;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          email?: string;
          id?: string;
          message?: string;
          name?: string;
          resolved_at?: string | null;
          status?: string;
          topic?: string;
          user_id?: string | null;
        };
        Relationships: [];
      };
      enrollments: {
        Row: {
          class_id: string;
          created_at: string;
          id: string;
          user_id: string;
        };
        Insert: {
          class_id: string;
          created_at?: string;
          id?: string;
          user_id: string;
        };
        Update: {
          class_id?: string;
          created_at?: string;
          id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "enrollments_class_id_fkey";
            columns: ["class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
        ];
      };
      faculty_requests: {
        Row: {
          admin_note: string;
          created_at: string;
          department: string;
          id: string;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: string;
          university_id: string | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          admin_note?: string;
          created_at?: string;
          department?: string;
          id?: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          university_id?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          admin_note?: string;
          created_at?: string;
          department?: string;
          id?: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          university_id?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "faculty_requests_university_id_fkey";
            columns: ["university_id"];
            isOneToOne: false;
            referencedRelation: "universities";
            referencedColumns: ["id"];
          },
        ];
      };
      feedback: {
        Row: {
          admin_note: string;
          category: string;
          class_id: string | null;
          created_at: string;
          id: string;
          message: string;
          status: string;
          university_id: string | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          admin_note?: string;
          category?: string;
          class_id?: string | null;
          created_at?: string;
          id?: string;
          message: string;
          status?: string;
          university_id?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          admin_note?: string;
          category?: string;
          class_id?: string | null;
          created_at?: string;
          id?: string;
          message?: string;
          status?: string;
          university_id?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "feedback_class_id_fkey";
            columns: ["class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "feedback_university_id_fkey";
            columns: ["university_id"];
            isOneToOne: false;
            referencedRelation: "universities";
            referencedColumns: ["id"];
          },
        ];
      };
      google_calendar_connections: {
        Row: {
          access_token_expires_at: string | null;
          created_at: string;
          encrypted_access_token: string | null;
          encrypted_refresh_token: string;
          google_email: string;
          last_error: string | null;
          last_synced_at: string | null;
          lc_calendar_id: string | null;
          scopes: string;
          status: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          access_token_expires_at?: string | null;
          created_at?: string;
          encrypted_access_token?: string | null;
          encrypted_refresh_token: string;
          google_email?: string;
          last_error?: string | null;
          last_synced_at?: string | null;
          lc_calendar_id?: string | null;
          scopes?: string;
          status?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          access_token_expires_at?: string | null;
          created_at?: string;
          encrypted_access_token?: string | null;
          encrypted_refresh_token?: string;
          google_email?: string;
          last_error?: string | null;
          last_synced_at?: string | null;
          lc_calendar_id?: string | null;
          scopes?: string;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      handwriting_pages: {
        Row: {
          background_path: string | null;
          class_id: string;
          created_at: string;
          id: string;
          image_path: string;
          notebook_id: string | null;
          notebook_title: string | null;
          page_height: number;
          page_index: number;
          paper: string;
          strokes: Json | null;
          transcript: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          background_path?: string | null;
          class_id: string;
          created_at?: string;
          id?: string;
          image_path: string;
          notebook_id?: string | null;
          notebook_title?: string | null;
          page_height?: number;
          page_index?: number;
          paper?: string;
          strokes?: Json | null;
          transcript?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          background_path?: string | null;
          class_id?: string;
          created_at?: string;
          id?: string;
          image_path?: string;
          notebook_id?: string | null;
          notebook_title?: string | null;
          page_height?: number;
          page_index?: number;
          paper?: string;
          strokes?: Json | null;
          transcript?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "handwriting_pages_class_id_fkey";
            columns: ["class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
        ];
      };
      lecture_slides: {
        Row: {
          class_id: string;
          content_type: string;
          created_at: string;
          file_name: string;
          file_path: string;
          id: string;
          title: string;
          user_id: string;
        };
        Insert: {
          class_id: string;
          content_type: string;
          created_at?: string;
          file_name: string;
          file_path: string;
          id?: string;
          title?: string;
          user_id: string;
        };
        Update: {
          class_id?: string;
          content_type?: string;
          created_at?: string;
          file_name?: string;
          file_path?: string;
          id?: string;
          title?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lecture_slides_class_id_fkey";
            columns: ["class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
        ];
      };
      notes: {
        Row: {
          class_id: string;
          content: string;
          created_at: string;
          id: string;
          key_points: Json;
          summary: string;
          summary_updated_at: string | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          class_id: string;
          content?: string;
          created_at?: string;
          id?: string;
          key_points?: Json;
          summary?: string;
          summary_updated_at?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          class_id?: string;
          content?: string;
          created_at?: string;
          id?: string;
          key_points?: Json;
          summary?: string;
          summary_updated_at?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notes_class_id_fkey";
            columns: ["class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          created_at: string;
          full_name: string;
          id: string;
          university_id: string | null;
        };
        Insert: {
          created_at?: string;
          full_name?: string;
          id: string;
          university_id?: string | null;
        };
        Update: {
          created_at?: string;
          full_name?: string;
          id?: string;
          university_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "profiles_university_id_fkey";
            columns: ["university_id"];
            isOneToOne: false;
            referencedRelation: "universities";
            referencedColumns: ["id"];
          },
        ];
      };
      push_subscriptions: {
        Row: {
          auth: string;
          created_at: string;
          endpoint: string;
          id: string;
          last_used_at: string | null;
          p256dh: string;
          user_agent: string;
          user_id: string;
        };
        Insert: {
          auth: string;
          created_at?: string;
          endpoint: string;
          id?: string;
          last_used_at?: string | null;
          p256dh: string;
          user_agent?: string;
          user_id: string;
        };
        Update: {
          auth?: string;
          created_at?: string;
          endpoint?: string;
          id?: string;
          last_used_at?: string | null;
          p256dh?: string;
          user_agent?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      registration_allowlist: {
        Row: {
          created_at: string;
          email: string;
          note: string;
        };
        Insert: {
          created_at?: string;
          email: string;
          note?: string;
        };
        Update: {
          created_at?: string;
          email?: string;
          note?: string;
        };
        Relationships: [];
      };
      reminder_log: {
        Row: {
          id: number;
          kind: string;
          offset_min: number;
          ref_id: string;
          sent_at: string;
          starts_at: string;
          user_id: string;
        };
        Insert: {
          id?: number;
          kind: string;
          offset_min: number;
          ref_id: string;
          sent_at?: string;
          starts_at: string;
          user_id: string;
        };
        Update: {
          id?: number;
          kind?: string;
          offset_min?: number;
          ref_id?: string;
          sent_at?: string;
          starts_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      reminder_settings: {
        Row: {
          classes: boolean;
          meetings: boolean;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          classes?: boolean;
          meetings?: boolean;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          classes?: boolean;
          meetings?: boolean;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      slide_bookmarks: {
        Row: {
          comment: string;
          created_at: string;
          id: string;
          slide_id: string;
          slide_number: number;
          user_id: string;
        };
        Insert: {
          comment?: string;
          created_at?: string;
          id?: string;
          slide_id: string;
          slide_number: number;
          user_id: string;
        };
        Update: {
          comment?: string;
          created_at?: string;
          id?: string;
          slide_id?: string;
          slide_number?: number;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "slide_bookmarks_slide_id_fkey";
            columns: ["slide_id"];
            isOneToOne: false;
            referencedRelation: "lecture_slides";
            referencedColumns: ["id"];
          },
        ];
      };
      universities: {
        Row: {
          accent_color: string;
          created_at: string;
          email_domain: string;
          id: string;
          name: string;
          primary_color: string;
        };
        Insert: {
          accent_color?: string;
          created_at?: string;
          email_domain: string;
          id?: string;
          name: string;
          primary_color?: string;
        };
        Update: {
          accent_color?: string;
          created_at?: string;
          email_domain?: string;
          id?: string;
          name?: string;
          primary_color?: string;
        };
        Relationships: [];
      };
      user_roles: {
        Row: {
          created_at: string;
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      can_register: { Args: { _email: string }; Returns: boolean };
      consume_ai_quota: { Args: { _feature: string }; Returns: boolean };
      consume_summary_quota: { Args: never; Returns: string };
      my_plan: { Args: never; Returns: Json };
      my_google_calendar_status: {
        Args: never;
        Returns: {
          connected_at: string;
          google_email: string;
          last_synced_at: string | null;
          status: string;
        }[];
      };
      current_university_id: { Args: never; Returns: string };
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"];
          _user_id: string;
        };
        Returns: boolean;
      };
      is_classmate: { Args: { target_class_id: string }; Returns: boolean };
      is_reviewer: { Args: { _user_id: string }; Returns: boolean };
      shares_class_with: { Args: { _user_id: string }; Returns: boolean };
    };
    Enums: {
      app_role: "admin" | "student" | "faculty" | "super_admin";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "student", "faculty", "super_admin"],
    },
  },
} as const;
