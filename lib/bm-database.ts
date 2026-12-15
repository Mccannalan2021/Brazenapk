export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      bm_gui_copy: {
        Row: { user_id: string; relationship_id: string; overrides: Json };
        Insert: { user_id: string; relationship_id: string; overrides?: Json };
        Update: { user_id?: string; relationship_id?: string; overrides?: Json };
        Relationships: [];
      };
      bm_activity: {
        Row: {
          actor_id: string | null;
          created_at: string;
          event_type: string;
          id: number;
          item_id: string | null;
          item_type: string;
          payload: Json;
          relationship_id: string;
        };
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          event_type: string;
          id?: never;
          item_id?: string | null;
          item_type: string;
          payload?: Json;
          relationship_id: string;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          event_type?: string;
          id?: never;
          item_id?: string | null;
          item_type?: string;
          payload?: Json;
          relationship_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_activity_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_alerts: {
        Row: {
          author_id: string | null;
          created_at: string;
          event: string | null;
          id: string;
          message: string | null;
          note_title: string;
          notes: string | null;
          proof_path: string | null;
          relationship_id: string;
          updated_at: string;
          version: number | null;
        };
        Insert: {
          author_id?: string | null;
          created_at?: string;
          event?: string | null;
          id: string;
          message?: string | null;
          note_title?: string;
          notes?: string | null;
          proof_path?: string | null;
          relationship_id: string;
          updated_at?: string;
          version?: number | null;
        };
        Update: {
          author_id?: string | null;
          created_at?: string;
          event?: string | null;
          id?: string;
          message?: string | null;
          note_title?: string;
          notes?: string | null;
          proof_path?: string | null;
          relationship_id?: string;
          updated_at?: string;
          version?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "bm_alerts_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_baby_name_matches: {
        Row: {
          decided_at: string | null;
          details: Json | null;
          details_at: string | null;
          first_matched_at: string;
          matched_at: string | null;
          name_id: string;
          relationship_id: string;
        };
        Insert: {
          decided_at?: string | null;
          details?: Json | null;
          details_at?: string | null;
          first_matched_at?: string;
          matched_at?: string | null;
          name_id: string;
          relationship_id: string;
        };
        Update: {
          decided_at?: string | null;
          details?: Json | null;
          details_at?: string | null;
          first_matched_at?: string;
          matched_at?: string | null;
          name_id?: string;
          relationship_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_baby_name_matches_name_id_fkey";
            columns: ["name_id"];
            isOneToOne: false;
            referencedRelation: "bm_baby_names";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_baby_name_matches_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_baby_name_notes: {
        Row: {
          author_id: string | null;
          body: string;
          created_at: string;
          id: string;
          is_private: boolean;
          name_id: string;
          relationship_id: string;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          body: string;
          created_at?: string;
          id?: string;
          is_private?: boolean;
          name_id: string;
          relationship_id: string;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          body?: string;
          created_at?: string;
          id?: string;
          is_private?: boolean;
          name_id?: string;
          relationship_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_baby_name_notes_name_id_fkey";
            columns: ["name_id"];
            isOneToOne: false;
            referencedRelation: "bm_baby_names";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_baby_name_notes_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_baby_name_prefs: {
        Row: {
          relationship_id: string;
          suggest_boys: boolean;
          suggest_girls: boolean;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          relationship_id: string;
          suggest_boys?: boolean;
          suggest_girls?: boolean;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          relationship_id?: string;
          suggest_boys?: boolean;
          suggest_girls?: boolean;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_baby_name_prefs_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_baby_name_votes: {
        Row: {
          crowned: boolean;
          name_id: string;
          relationship_id: string;
          updated_at: string;
          user_id: string;
          vote: string;
        };
        Insert: {
          crowned?: boolean;
          name_id: string;
          relationship_id: string;
          updated_at?: string;
          user_id: string;
          vote: string;
        };
        Update: {
          crowned?: boolean;
          name_id?: string;
          relationship_id?: string;
          updated_at?: string;
          user_id?: string;
          vote?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_baby_name_votes_name_id_fkey";
            columns: ["name_id"];
            isOneToOne: false;
            referencedRelation: "bm_baby_names";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_baby_name_votes_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_baby_name_duels: {
        ComputedFields: never;
        Row: {
          candidate_count: number;
          candidate_ids: string[];
          champion: Json | null;
          created_at: string;
          created_by: string;
          gender: string;
          id: string;
          pool: NonNullable<Json>;
          relationship_id: string;
          round_number: number;
          source_type: string;
          status: string;
          updated_at: string;
          version: number;
        };
        Insert: {
          candidate_count: number;
          candidate_ids: string[];
          champion?: Json | null;
          created_at?: string;
          created_by?: string;
          gender: string;
          id?: string;
          pool: NonNullable<Json>;
          relationship_id: string;
          round_number?: number;
          source_type: string;
          status?: string;
          updated_at?: string;
          version?: number;
        };
        Update: {
          candidate_count?: number;
          candidate_ids?: string[];
          champion?: Json | null;
          created_at?: string;
          created_by?: string;
          gender?: string;
          id?: string;
          pool?: NonNullable<Json>;
          relationship_id?: string;
          round_number?: number;
          source_type?: string;
          status?: string;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "bm_baby_name_duels_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_baby_names: {
        Row: {
          added_by: string | null;
          created_at: string;
          gender: string;
          id: string;
          meaning: string;
          name: string;
          origin: string;
          relationship_id: string | null;
          seed_key: string | null;
        };
        Insert: {
          added_by?: string | null;
          created_at?: string;
          gender: string;
          id?: string;
          meaning?: string;
          name: string;
          origin?: string;
          relationship_id?: string | null;
          seed_key?: string | null;
        };
        Update: {
          added_by?: string | null;
          created_at?: string;
          gender?: string;
          id?: string;
          meaning?: string;
          name?: string;
          origin?: string;
          relationship_id?: string | null;
          seed_key?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bm_baby_names_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_body_media: {
        Row: {
          body_part: string;
          caption: string;
          created_at: string;
          id: string;
          media_type: string;
          relationship_id: string;
          storage_path: string;
          subject_id: string;
          uploader_id: string;
        };
        Insert: {
          body_part: string;
          caption?: string;
          created_at?: string;
          id?: string;
          media_type: string;
          relationship_id: string;
          storage_path: string;
          subject_id: string;
          uploader_id: string;
        };
        Update: {
          body_part?: string;
          caption?: string;
          created_at?: string;
          id?: string;
          media_type?: string;
          relationship_id?: string;
          storage_path?: string;
          subject_id?: string;
          uploader_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_body_media_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_bug_reports: {
        Row: {
          author_id: string | null;
          bug_key: string | null;
          created_at: string;
          details: string | null;
          diagnostics: Json | null;
          id: string;
          kind: string | null;
          logged_at: string | null;
          note_title: string;
          photo: string | null;
          photo_failed: boolean | null;
          relationship_id: string;
          reporter_role: string | null;
          severity: string | null;
          title: string | null;
          updated_at: string;
          where_breadcrumb: string | null;
          where_path: string | null;
        };
        Insert: {
          author_id?: string | null;
          bug_key?: string | null;
          created_at?: string;
          details?: string | null;
          diagnostics?: Json | null;
          id: string;
          kind?: string | null;
          logged_at?: string | null;
          note_title?: string;
          photo?: string | null;
          photo_failed?: boolean | null;
          relationship_id: string;
          reporter_role?: string | null;
          severity?: string | null;
          title?: string | null;
          updated_at?: string;
          where_breadcrumb?: string | null;
          where_path?: string | null;
        };
        Update: {
          author_id?: string | null;
          bug_key?: string | null;
          created_at?: string;
          details?: string | null;
          diagnostics?: Json | null;
          id?: string;
          kind?: string | null;
          logged_at?: string | null;
          note_title?: string;
          photo?: string | null;
          photo_failed?: boolean | null;
          relationship_id?: string;
          reporter_role?: string | null;
          severity?: string | null;
          title?: string | null;
          updated_at?: string;
          where_breadcrumb?: string | null;
          where_path?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bm_bug_reports_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_bug_status_events: {
        Row: {
          author_id: string | null;
          by_role: string | null;
          created_at: string;
          id: string;
          note_title: string;
          relationship_id: string;
          report_id: string | null;
          status: string | null;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          by_role?: string | null;
          created_at?: string;
          id: string;
          note_title?: string;
          relationship_id: string;
          report_id?: string | null;
          status?: string | null;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          by_role?: string | null;
          created_at?: string;
          id?: string;
          note_title?: string;
          relationship_id?: string;
          report_id?: string | null;
          status?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_bug_status_events_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_check_in_questions: {
        Row: {
          active: boolean;
          created_at: string;
          created_by: string | null;
          id: string;
          question: string;
          relationship_id: string;
          sort: number;
          updated_at: string;
        };
        Insert: {
          active?: boolean;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          question: string;
          relationship_id: string;
          sort?: number;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          question?: string;
          relationship_id?: string;
          sort?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_check_in_questions_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_check_ins: {
        Row: {
          answers: Json;
          author_id: string | null;
          feedback: string;
          happiness: number | null;
          horniness: number | null;
          id: string;
          mood: string;
          photo: string | null;
          relationship_id: string;
          shared_at: string;
          wants: string;
        };
        Insert: {
          answers?: Json;
          author_id?: string | null;
          feedback?: string;
          happiness?: number | null;
          horniness?: number | null;
          id: string;
          mood?: string;
          photo?: string | null;
          relationship_id: string;
          shared_at?: string;
          wants?: string;
        };
        Update: {
          answers?: Json;
          author_id?: string | null;
          feedback?: string;
          happiness?: number | null;
          horniness?: number | null;
          id?: string;
          mood?: string;
          photo?: string | null;
          relationship_id?: string;
          shared_at?: string;
          wants?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_check_ins_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_contraception_adherence: {
        Row: {
          created_at: string;
          day: string;
          id: string;
          logged_by: string | null;
          method_id: string;
          note: string;
          relationship_id: string;
          status: string;
        };
        Insert: {
          created_at?: string;
          day: string;
          id?: string;
          logged_by?: string | null;
          method_id: string;
          note?: string;
          relationship_id: string;
          status: string;
        };
        Update: {
          created_at?: string;
          day?: string;
          id?: string;
          logged_by?: string | null;
          method_id?: string;
          note?: string;
          relationship_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_contraception_adherence_method_id_fkey";
            columns: ["method_id"];
            isOneToOne: false;
            referencedRelation: "bm_contraception_methods";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_contraception_adherence_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_contraception_methods: {
        Row: {
          created_at: string;
          id: string;
          interval_days: number | null;
          method: string;
          next_due: string | null;
          notes: string;
          owner_id: string | null;
          pill_time: string | null;
          relationship_id: string;
          reminder_id: string | null;
          status: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          interval_days?: number | null;
          method: string;
          next_due?: string | null;
          notes?: string;
          owner_id?: string | null;
          pill_time?: string | null;
          relationship_id: string;
          reminder_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          interval_days?: number | null;
          method?: string;
          next_due?: string | null;
          notes?: string;
          owner_id?: string | null;
          pill_time?: string | null;
          relationship_id?: string;
          reminder_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_contraception_methods_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_contraception_methods_reminder_id_fkey";
            columns: ["reminder_id"];
            isOneToOne: false;
            referencedRelation: "bm_reminders";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_contraception_proposals: {
        Row: {
          feedback: string;
          id: string;
          methods: string[];
          note: string;
          proposed_by: string | null;
          relationship_id: string;
          reviewed_at: string | null;
          reviewed_by: string | null;
          revision: number;
          status: string;
          submitted_at: string;
        };
        Insert: {
          feedback?: string;
          id?: string;
          methods: string[];
          note?: string;
          proposed_by?: string | null;
          relationship_id: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          revision?: number;
          status?: string;
          submitted_at?: string;
        };
        Update: {
          feedback?: string;
          id?: string;
          methods?: string[];
          note?: string;
          proposed_by?: string | null;
          relationship_id?: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          revision?: number;
          status?: string;
          submitted_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_contraception_proposals_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: true;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_cycle_day_history: {
        Row: {
          after: Json;
          before: Json | null;
          changed_at: string;
          changed_by: string | null;
          cycle_day_id: string;
          id: number;
          relationship_id: string;
        };
        Insert: {
          after: Json;
          before?: Json | null;
          changed_at?: string;
          changed_by?: string | null;
          cycle_day_id: string;
          id?: never;
          relationship_id: string;
        };
        Update: {
          after?: Json;
          before?: Json | null;
          changed_at?: string;
          changed_by?: string | null;
          cycle_day_id?: string;
          id?: never;
          relationship_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_cycle_day_history_cycle_day_id_fkey";
            columns: ["cycle_day_id"];
            isOneToOne: false;
            referencedRelation: "bm_cycle_days";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_cycle_day_history_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_cycle_days: {
        Row: {
          created_at: string;
          day: string;
          flow: string | null;
          id: string;
          intimacy: boolean | null;
          mucus: string | null;
          notes: string;
          ovulation_test: string | null;
          pain: number | null;
          period_mark: string | null;
          relationship_id: string;
          signs: string[];
          source: string;
          subject_id: string | null;
          symptoms: string[];
          temperature: number | null;
          test_photo: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          created_at?: string;
          day: string;
          flow?: string | null;
          id?: string;
          intimacy?: boolean | null;
          mucus?: string | null;
          notes?: string;
          ovulation_test?: string | null;
          pain?: number | null;
          period_mark?: string | null;
          relationship_id: string;
          signs?: string[];
          source?: string;
          subject_id?: string | null;
          symptoms?: string[];
          temperature?: number | null;
          test_photo?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          day?: string;
          flow?: string | null;
          id?: string;
          intimacy?: boolean | null;
          mucus?: string | null;
          notes?: string;
          ovulation_test?: string | null;
          pain?: number | null;
          period_mark?: string | null;
          relationship_id?: string;
          signs?: string[];
          source?: string;
          subject_id?: string | null;
          symptoms?: string[];
          temperature?: number | null;
          test_photo?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bm_cycle_days_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_developer_flags: {
        Row: {
          enabled: boolean;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          enabled?: boolean;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          enabled?: boolean;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      bm_diary_days: {
        Row: {
          acts: string | null;
          author_id: string | null;
          created_at: string;
          day: string | null;
          disliked: string | null;
          entry_type: string | null;
          id: string;
          liked: string | null;
          loved: number | null;
          note_title: string;
          notes: string | null;
          orgasm: string | null;
          period: string | null;
          photo: string | null;
          positions: string | null;
          relationship_id: string;
          stress: number | null;
          toys: string | null;
          updated_at: string;
        };
        Insert: {
          acts?: string | null;
          author_id?: string | null;
          created_at?: string;
          day?: string | null;
          disliked?: string | null;
          entry_type?: string | null;
          id: string;
          liked?: string | null;
          loved?: number | null;
          note_title?: string;
          notes?: string | null;
          orgasm?: string | null;
          period?: string | null;
          photo?: string | null;
          positions?: string | null;
          relationship_id: string;
          stress?: number | null;
          toys?: string | null;
          updated_at?: string;
        };
        Update: {
          acts?: string | null;
          author_id?: string | null;
          created_at?: string;
          day?: string | null;
          disliked?: string | null;
          entry_type?: string | null;
          id?: string;
          liked?: string | null;
          loved?: number | null;
          note_title?: string;
          notes?: string | null;
          orgasm?: string | null;
          period?: string | null;
          photo?: string | null;
          positions?: string | null;
          relationship_id?: string;
          stress?: number | null;
          toys?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_diary_days_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_entries: {
        Row: {
          author_id: string | null;
          category: string | null;
          created_at: string;
          id: string;
          note_title: string;
          photo: string | null;
          relationship_id: string;
          text: string | null;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          category?: string | null;
          created_at?: string;
          id: string;
          note_title?: string;
          photo?: string | null;
          relationship_id: string;
          text?: string | null;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          category?: string | null;
          created_at?: string;
          id?: string;
          note_title?: string;
          photo?: string | null;
          relationship_id?: string;
          text?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_entries_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_experience_reviews: {
        Row: {
          author_id: string | null;
          created_at: string;
          entry_id: string | null;
          feeling: string | null;
          id: string;
          note_title: string;
          notes: string | null;
          relationship_id: string;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          created_at?: string;
          entry_id?: string | null;
          feeling?: string | null;
          id: string;
          note_title?: string;
          notes?: string | null;
          relationship_id: string;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          created_at?: string;
          entry_id?: string | null;
          feeling?: string | null;
          id?: string;
          note_title?: string;
          notes?: string | null;
          relationship_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_experience_reviews_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_experiences: {
        Row: {
          author_id: string | null;
          category: string | null;
          created_at: string;
          date_text: string | null;
          id: string;
          note_title: string;
          notes: string | null;
          photo: string | null;
          relationship_id: string;
          status: string | null;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          category?: string | null;
          created_at?: string;
          date_text?: string | null;
          id: string;
          note_title?: string;
          notes?: string | null;
          photo?: string | null;
          relationship_id: string;
          status?: string | null;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          category?: string | null;
          created_at?: string;
          date_text?: string | null;
          id?: string;
          note_title?: string;
          notes?: string | null;
          photo?: string | null;
          relationship_id?: string;
          status?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_experiences_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_favour_claims: {
        Row: {
          author_id: string | null;
          cost: number | null;
          created_at: string;
          favour_id: string | null;
          id: string;
          note_title: string;
          relationship_id: string;
          title: string | null;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          cost?: number | null;
          created_at?: string;
          favour_id?: string | null;
          id: string;
          note_title?: string;
          relationship_id: string;
          title?: string | null;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          cost?: number | null;
          created_at?: string;
          favour_id?: string | null;
          id?: string;
          note_title?: string;
          relationship_id?: string;
          title?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_favour_claims_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_favour_given: {
        Row: {
          author_id: string | null;
          claim_id: string | null;
          created_at: string;
          id: string;
          note_title: string;
          relationship_id: string;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          claim_id?: string | null;
          created_at?: string;
          id: string;
          note_title?: string;
          relationship_id: string;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          claim_id?: string | null;
          created_at?: string;
          id?: string;
          note_title?: string;
          relationship_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_favour_given_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_favour_task_done: {
        Row: {
          author_id: string | null;
          created_at: string;
          day: string | null;
          id: string;
          note_title: string;
          points: number | null;
          relationship_id: string;
          task_id: string | null;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          created_at?: string;
          day?: string | null;
          id: string;
          note_title?: string;
          points?: number | null;
          relationship_id: string;
          task_id?: string | null;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          created_at?: string;
          day?: string | null;
          id?: string;
          note_title?: string;
          points?: number | null;
          relationship_id?: string;
          task_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_favour_task_done_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_favour_tasks: {
        Row: {
          author_id: string | null;
          auto: string | null;
          created_at: string;
          details: string | null;
          id: string;
          link: string | null;
          note_title: string;
          points: number | null;
          relationship_id: string;
          repeat: string | null;
          start_date: string | null;
          status: string | null;
          time: string | null;
          title: string | null;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          auto?: string | null;
          created_at?: string;
          details?: string | null;
          id: string;
          link?: string | null;
          note_title?: string;
          points?: number | null;
          relationship_id: string;
          repeat?: string | null;
          start_date?: string | null;
          status?: string | null;
          time?: string | null;
          title?: string | null;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          auto?: string | null;
          created_at?: string;
          details?: string | null;
          id?: string;
          link?: string | null;
          note_title?: string;
          points?: number | null;
          relationship_id?: string;
          repeat?: string | null;
          start_date?: string | null;
          status?: string | null;
          time?: string | null;
          title?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_favour_tasks_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_favours: {
        Row: {
          author_id: string | null;
          cost: number | null;
          created_at: string;
          details: string | null;
          id: string;
          note_title: string;
          relationship_id: string;
          status: string | null;
          title: string | null;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          cost?: number | null;
          created_at?: string;
          details?: string | null;
          id: string;
          note_title?: string;
          relationship_id: string;
          status?: string | null;
          title?: string | null;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          cost?: number | null;
          created_at?: string;
          details?: string | null;
          id?: string;
          note_title?: string;
          relationship_id?: string;
          status?: string | null;
          title?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_favours_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_focus: {
        Row: {
          body: string;
          ended_at: string | null;
          ended_how: string | null;
          id: string;
          relationship_id: string;
          set_at: string;
          set_by: string | null;
        };
        Insert: {
          body: string;
          ended_at?: string | null;
          ended_how?: string | null;
          id?: string;
          relationship_id: string;
          set_at?: string;
          set_by?: string | null;
        };
        Update: {
          body?: string;
          ended_at?: string | null;
          ended_how?: string | null;
          id?: string;
          relationship_id?: string;
          set_at?: string;
          set_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bm_focus_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_good_girl_levels: {
        Row: {
          author_id: string | null;
          created_at: string;
          id: string;
          level: number | null;
          level_updated_at: string | null;
          note_title: string;
          relationship_id: string;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          created_at?: string;
          id: string;
          level?: number | null;
          level_updated_at?: string | null;
          note_title?: string;
          relationship_id: string;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          created_at?: string;
          id?: string;
          level?: number | null;
          level_updated_at?: string | null;
          note_title?: string;
          relationship_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_good_girl_levels_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_habit_occurrences: {
        Row: {
          assigned_to: string | null;
          completed_at: string | null;
          completed_by: string | null;
          deadline_shift: string;
          due_at: string;
          habit_id: string;
          id: string;
          outcome: string | null;
          penance_id: string | null;
          points: number;
          reward_currency: string;
          relationship_id: string;
          review_feedback: string | null;
          review_status: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          state: string;
        };
        Insert: {
          assigned_to?: string | null;
          completed_at?: string | null;
          completed_by?: string | null;
          deadline_shift?: string;
          due_at: string;
          habit_id: string;
          id?: string;
          outcome?: string | null;
          penance_id?: string | null;
          points: number;
          reward_currency?: string;
          relationship_id: string;
          review_feedback?: string | null;
          review_status?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          state?: string;
        };
        Update: {
          assigned_to?: string | null;
          completed_at?: string | null;
          completed_by?: string | null;
          deadline_shift?: string;
          due_at?: string;
          habit_id?: string;
          id?: string;
          outcome?: string | null;
          penance_id?: string | null;
          points?: number;
          reward_currency?: string;
          relationship_id?: string;
          review_feedback?: string | null;
          review_status?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          state?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_habit_occurrences_habit_id_fkey";
            columns: ["habit_id"];
            isOneToOne: false;
            referencedRelation: "bm_habits";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_habit_occurrences_penance_id_fkey";
            columns: ["penance_id"];
            isOneToOne: false;
            referencedRelation: "bm_punishments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_habit_occurrences_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_habits: {
        Row: {
          active: boolean;
          assigned_to: string | null;
          auto_rule: string | null;
          created_at: string;
          created_by: string | null;
          deadline_enabled: boolean;
          description: string;
          due_at: string;
          frequency: string;
          id: string;
          interval_days: number | null;
          library_entry_id: string | null;
          link: string | null;
          penance_instructions: string;
          penance_tier: string | null;
          penance_title: string | null;
          points: number;
          reward_currency: string;
          relationship_id: string;
          reminder_minutes: number | null;
          timezone: string;
          title: string;
          updated_at: string;
        };
        Insert: {
          active?: boolean;
          assigned_to?: string | null;
          auto_rule?: string | null;
          created_at?: string;
          created_by?: string | null;
          deadline_enabled?: boolean;
          description?: string;
          due_at: string;
          frequency?: string;
          id?: string;
          interval_days?: number | null;
          library_entry_id?: string | null;
          link?: string | null;
          penance_instructions?: string;
          penance_tier?: string | null;
          penance_title?: string | null;
          points?: number;
          reward_currency?: string;
          relationship_id: string;
          reminder_minutes?: number | null;
          timezone?: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          assigned_to?: string | null;
          auto_rule?: string | null;
          created_at?: string;
          created_by?: string | null;
          deadline_enabled?: boolean;
          description?: string;
          due_at?: string;
          frequency?: string;
          id?: string;
          interval_days?: number | null;
          library_entry_id?: string | null;
          link?: string | null;
          penance_instructions?: string;
          penance_tier?: string | null;
          penance_title?: string | null;
          points?: number;
          reward_currency?: string;
          relationship_id?: string;
          reminder_minutes?: number | null;
          timezone?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_habits_library_entry_fk";
            columns: ["library_entry_id"];
            isOneToOne: false;
            referencedRelation: "bm_library_entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_habits_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_house_rules: {
        Row: {
          author_id: string | null;
          body: string | null;
          category: string | null;
          created_at: string;
          id: string;
          note_title: string;
          relationship_id: string;
          status: string | null;
          title: string | null;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          body?: string | null;
          category?: string | null;
          created_at?: string;
          id: string;
          note_title?: string;
          relationship_id: string;
          status?: string | null;
          title?: string | null;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          body?: string | null;
          category?: string | null;
          created_at?: string;
          id?: string;
          note_title?: string;
          relationship_id?: string;
          status?: string | null;
          title?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_house_rules_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_house_settings: {
        Row: {
          author_id: string | null;
          base_points: number | null;
          bonus_points: number | null;
          created_at: string;
          id: string;
          multipliers: Json | null;
          note_title: string;
          penance_categories: Json | null;
          penance_overrides: Json | null;
          penance_tiers: Json | null;
          pet_food_value: number | null;
          pet_full_hours: number | null;
          pet_hunger_alert: number | null;
          pet_xp_curve: number | null;
          relationship_id: string;
          removed_ids: Json | null;
          restitution: Json | null;
          reward_streams: Json | null;
          task_difficulty: Json | null;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          base_points?: number | null;
          bonus_points?: number | null;
          created_at?: string;
          id: string;
          multipliers?: Json | null;
          note_title?: string;
          penance_categories?: Json | null;
          penance_overrides?: Json | null;
          penance_tiers?: Json | null;
          pet_food_value?: number | null;
          pet_full_hours?: number | null;
          pet_hunger_alert?: number | null;
          pet_xp_curve?: number | null;
          relationship_id: string;
          removed_ids?: Json | null;
          restitution?: Json | null;
          reward_streams?: Json | null;
          task_difficulty?: Json | null;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          base_points?: number | null;
          bonus_points?: number | null;
          created_at?: string;
          id?: string;
          multipliers?: Json | null;
          note_title?: string;
          penance_categories?: Json | null;
          penance_overrides?: Json | null;
          penance_tiers?: Json | null;
          pet_food_value?: number | null;
          pet_full_hours?: number | null;
          pet_hunger_alert?: number | null;
          pet_xp_curve?: number | null;
          relationship_id?: string;
          removed_ids?: Json | null;
          restitution?: Json | null;
          reward_streams?: Json | null;
          task_difficulty?: Json | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_house_settings_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_initiations: {
        Row: {
          alarm_requested: boolean;
          deadline_notified_at: string | null;
          answer: string | null;
          answered_at: string | null;
          answered_by: string | null;
          author_id: string | null;
          author_role: string;
          created_at: string;
          id: string;
          item_id: string;
          item_title: string;
          item_details: string;
          planned_at: string | null;
          item_type: string;
          relationship_id: string;
        };
        Insert: {
          alarm_requested?: boolean;
          deadline_notified_at?: string | null;
          answer?: string | null;
          answered_at?: string | null;
          answered_by?: string | null;
          author_id?: string | null;
          author_role: string;
          created_at?: string;
          id?: string;
          item_id: string;
          item_title: string;
          item_details?: string;
          planned_at?: string | null;
          item_type: string;
          relationship_id: string;
        };
        Update: {
          answer?: string | null;
          answered_at?: string | null;
          answered_by?: string | null;
          author_id?: string | null;
          author_role?: string;
          created_at?: string;
          id?: string;
          item_id?: string;
          item_title?: string;
          item_details?: string;
          planned_at?: string | null;
          item_type?: string;
          relationship_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_initiations_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_intimacy_profiles: {
        Row: {
          aftercare: string;
          avatar_path: string | null;
          bio: string;
          body_map: Json;
          desire_map: Json;
          favorites: string[];
          hard_limits: string[];
          husband_title: string;
          nonverbal_signal: string;
          pet_name: string;
          pronouns: string;
          role_title: string;
          safeword_slow: string;
          safeword_stop: string;
          soft_limits: string[];
          updated_at: string;
          user_id: string;
          want_to_try: string[];
        };
        Insert: {
          aftercare?: string;
          avatar_path?: string | null;
          bio?: string;
          body_map?: Json;
          desire_map?: Json;
          favorites?: string[];
          hard_limits?: string[];
          husband_title?: string;
          nonverbal_signal?: string;
          pet_name?: string;
          pronouns?: string;
          role_title?: string;
          safeword_slow?: string;
          safeword_stop?: string;
          soft_limits?: string[];
          updated_at?: string;
          user_id: string;
          want_to_try?: string[];
        };
        Update: {
          aftercare?: string;
          avatar_path?: string | null;
          bio?: string;
          body_map?: Json;
          desire_map?: Json;
          favorites?: string[];
          hard_limits?: string[];
          husband_title?: string;
          nonverbal_signal?: string;
          pet_name?: string;
          pronouns?: string;
          role_title?: string;
          safeword_slow?: string;
          safeword_stop?: string;
          soft_limits?: string[];
          updated_at?: string;
          user_id?: string;
          want_to_try?: string[];
        };
        Relationships: [];
      };
      bm_journal_comments: {
        Row: {
          author_id: string | null;
          author_role: string;
          body: string;
          created_at: string;
          entry_id: string | null;
          id: string;
          note_id: string | null;
          recap_id: string | null;
          relationship_id: string;
        };
        Insert: {
          author_id?: string | null;
          author_role: string;
          body: string;
          created_at?: string;
          entry_id?: string | null;
          id?: string;
          note_id?: string | null;
          recap_id?: string | null;
          relationship_id: string;
        };
        Update: {
          author_id?: string | null;
          author_role?: string;
          body?: string;
          created_at?: string;
          entry_id?: string | null;
          id?: string;
          note_id?: string | null;
          recap_id?: string | null;
          relationship_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_journal_comments_entry_id_fkey";
            columns: ["entry_id"];
            isOneToOne: false;
            referencedRelation: "bm_journal_entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_journal_comments_note_id_fkey";
            columns: ["note_id"];
            isOneToOne: false;
            referencedRelation: "bm_journal_notes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_journal_comments_recap_id_fkey";
            columns: ["recap_id"];
            isOneToOne: false;
            referencedRelation: "bm_journal_recaps";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_journal_comments_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_journal_entries: {
        Row: {
          acts: string[];
          author_id: string | null;
          author_role: string;
          body: string;
          created_at: string;
          id: string;
          location: string | null;
          people: string[];
          positions: string[];
          relationship_id: string;
          title: string;
          updated_at: string;
          words: string[];
        };
        Insert: {
          acts?: string[];
          author_id?: string | null;
          author_role: string;
          body?: string;
          created_at?: string;
          id?: string;
          location?: string | null;
          people?: string[];
          positions?: string[];
          relationship_id: string;
          title?: string;
          updated_at?: string;
          words?: string[];
        };
        Update: {
          acts?: string[];
          author_id?: string | null;
          author_role?: string;
          body?: string;
          created_at?: string;
          id?: string;
          location?: string | null;
          people?: string[];
          positions?: string[];
          relationship_id?: string;
          title?: string;
          updated_at?: string;
          words?: string[];
        };
        Relationships: [
          {
            foreignKeyName: "bm_journal_entries_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_journal_notes: {
        Row: {
          author_id: string | null;
          author_role: string;
          body: string;
          created_at: string;
          id: string;
          relationship_id: string;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          author_role: string;
          body: string;
          created_at?: string;
          id?: string;
          relationship_id: string;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          author_role?: string;
          body?: string;
          created_at?: string;
          id?: string;
          relationship_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_journal_notes_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_journal_options: {
        Row: {
          category: string;
          created_at: string;
          created_by: string | null;
          id: string;
          label: string;
          relationship_id: string;
        };
        Insert: {
          category: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          label: string;
          relationship_id: string;
        };
        Update: {
          category?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          label?: string;
          relationship_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_journal_options_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_journal_recaps: {
        Row: {
          acts: string[];
          author_id: string | null;
          author_rating: number | null;
          author_role: string;
          created_at: string;
          duration_minutes: number | null;
          extras: string[];
          happened_on: string;
          id: string;
          location: string | null;
          people: string[];
          positions: string[];
          relationship_id: string;
          reviewed_at: string | null;
          reviewer_feedback: string;
          reviewer_id: string | null;
          reviewer_rating: number | null;
          revision: number;
          status: string;
          story: string;
          title: string;
          toys: string[];
          updated_at: string;
          words: string[];
        };
        Insert: {
          acts?: string[];
          author_id?: string | null;
          author_rating?: number | null;
          author_role: string;
          created_at?: string;
          duration_minutes?: number | null;
          extras?: string[];
          happened_on?: string;
          id?: string;
          location?: string | null;
          people?: string[];
          positions?: string[];
          relationship_id: string;
          reviewed_at?: string | null;
          reviewer_feedback?: string;
          reviewer_id?: string | null;
          reviewer_rating?: number | null;
          revision?: number;
          status?: string;
          story?: string;
          title?: string;
          toys?: string[];
          updated_at?: string;
          words?: string[];
        };
        Update: {
          acts?: string[];
          author_id?: string | null;
          author_rating?: number | null;
          author_role?: string;
          created_at?: string;
          duration_minutes?: number | null;
          extras?: string[];
          happened_on?: string;
          id?: string;
          location?: string | null;
          people?: string[];
          positions?: string[];
          relationship_id?: string;
          reviewed_at?: string | null;
          reviewer_feedback?: string;
          reviewer_id?: string | null;
          reviewer_rating?: number | null;
          revision?: number;
          status?: string;
          story?: string;
          title?: string;
          toys?: string[];
          updated_at?: string;
          words?: string[];
        };
        Relationships: [
          {
            foreignKeyName: "bm_journal_recaps_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_journal_settings: {
        Row: {
          husband_ink: string;
          relationship_id: string;
          updated_at: string;
          wife_ink: string;
        };
        Insert: {
          husband_ink?: string;
          relationship_id: string;
          updated_at?: string;
          wife_ink?: string;
        };
        Update: {
          husband_ink?: string;
          relationship_id?: string;
          updated_at?: string;
          wife_ink?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_journal_settings_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: true;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_library_entries: {
        Row: {
          category: string;
          created_at: string;
          created_by: string | null;
          description: string;
          for_whom: string;
          gear: string[];
          harder: string;
          id: string;
          intensity: number;
          name: string;
          relationship_id: string | null;
          safety: string;
          section: string;
          seed_key: string | null;
          softer: string;
          steps: string[];
          suggested_points: number | null;
          suggested_currency: string;
          suggested_repeat: string | null;
          time_needed: string;
          updated_at: string;
        };
        Insert: {
          category?: string;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          for_whom?: string;
          gear?: string[];
          harder?: string;
          id?: string;
          intensity?: number;
          name: string;
          relationship_id?: string | null;
          safety?: string;
          section: string;
          seed_key?: string | null;
          softer?: string;
          steps?: string[];
          suggested_points?: number | null;
          suggested_currency?: string;
          suggested_repeat?: string | null;
          time_needed?: string;
          updated_at?: string;
        };
        Update: {
          category?: string;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          for_whom?: string;
          gear?: string[];
          harder?: string;
          id?: string;
          intensity?: number;
          name?: string;
          relationship_id?: string | null;
          safety?: string;
          section?: string;
          seed_key?: string | null;
          softer?: string;
          steps?: string[];
          suggested_points?: number | null;
          suggested_currency?: string;
          suggested_repeat?: string | null;
          time_needed?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_library_entries_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_library_favourites: {
        Row: {
          created_at: string;
          entry_id: string;
          relationship_id: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          entry_id: string;
          relationship_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          entry_id?: string;
          relationship_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_library_favourites_entry_id_fkey";
            columns: ["entry_id"];
            isOneToOne: false;
            referencedRelation: "bm_library_entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_library_favourites_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_library_glossary: {
        Row: {
          meaning: string;
          term: string;
        };
        Insert: {
          meaning: string;
          term: string;
        };
        Update: {
          meaning?: string;
          term?: string;
        };
        Relationships: [];
      };
      bm_live_buttons: {
        Row: {
          created_at: string;
          created_by: string | null;
          emoji: string;
          id: string;
          label: string;
          relationship_id: string;
          side: string;
          sort_order: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          emoji?: string;
          id?: string;
          label: string;
          relationship_id: string;
          side: string;
          sort_order?: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          emoji?: string;
          id?: string;
          label?: string;
          relationship_id?: string;
          side?: string;
          sort_order?: number;
        };
        Relationships: [
          {
            foreignKeyName: "bm_live_buttons_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_live_events: {
        Row: {
          button_id: string | null;
          code: string | null;
          created_at: string;
          emoji: string | null;
          id: number;
          kind: string;
          label: string | null;
          level: number | null;
          photo_path: string | null;
          relationship_id: string;
          sender_id: string | null;
          session_id: string;
        };
        Insert: {
          button_id?: string | null;
          code?: string | null;
          created_at?: string;
          emoji?: string | null;
          id?: never;
          kind: string;
          label?: string | null;
          level?: number | null;
          photo_path?: string | null;
          relationship_id: string;
          sender_id?: string | null;
          session_id: string;
        };
        Update: {
          button_id?: string | null;
          code?: string | null;
          created_at?: string;
          emoji?: string | null;
          id?: never;
          kind?: string;
          label?: string | null;
          level?: number | null;
          photo_path?: string | null;
          relationship_id?: string;
          sender_id?: string | null;
          session_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_live_events_button_id_fkey";
            columns: ["button_id"];
            isOneToOne: false;
            referencedRelation: "bm_live_buttons";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_live_events_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_live_events_session_id_fkey";
            columns: ["session_id"];
            isOneToOne: false;
            referencedRelation: "bm_live_sessions";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_live_sessions: {
        Row: {
          controller_id: string | null;
          end_reason: string | null;
          ended_at: string | null;
          ended_by: string | null;
          follower_level: number | null;
          id: string;
          joined_at: string | null;
          last_activity_at: string;
          pending_controller_id: string | null;
          pending_requested_by: string | null;
          relationship_id: string;
          started_at: string;
          started_by: string | null;
          status: string;
          summary: Json | null;
          title: string;
        };
        Insert: {
          controller_id?: string | null;
          end_reason?: string | null;
          ended_at?: string | null;
          ended_by?: string | null;
          follower_level?: number | null;
          id?: string;
          joined_at?: string | null;
          last_activity_at?: string;
          pending_controller_id?: string | null;
          pending_requested_by?: string | null;
          relationship_id: string;
          started_at?: string;
          started_by?: string | null;
          status?: string;
          summary?: Json | null;
          title?: string;
        };
        Update: {
          controller_id?: string | null;
          end_reason?: string | null;
          ended_at?: string | null;
          ended_by?: string | null;
          follower_level?: number | null;
          id?: string;
          joined_at?: string | null;
          last_activity_at?: string;
          pending_controller_id?: string | null;
          pending_requested_by?: string | null;
          relationship_id?: string;
          started_at?: string;
          started_by?: string | null;
          status?: string;
          summary?: Json | null;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_live_sessions_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_media_albums: {
        Row: {
          archived: boolean;
          created_at: string;
          created_by: string | null;
          id: string;
          relationship_id: string;
          title: string;
          updated_at: string;
        };
        Insert: {
          archived?: boolean;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          relationship_id: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          archived?: boolean;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          relationship_id?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_media_albums_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_media_items: {
        Row: {
          album_id: string;
          caption: string;
          created_at: string;
          id: string;
          media_type: string;
          relationship_id: string;
          storage_path: string;
          uploader_id: string | null;
        };
        Insert: {
          album_id: string;
          caption?: string;
          created_at?: string;
          id?: string;
          media_type: string;
          relationship_id: string;
          storage_path: string;
          uploader_id?: string | null;
        };
        Update: {
          album_id?: string;
          caption?: string;
          created_at?: string;
          id?: string;
          media_type?: string;
          relationship_id?: string;
          storage_path?: string;
          uploader_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bm_media_items_album_id_fkey";
            columns: ["album_id"];
            isOneToOne: false;
            referencedRelation: "bm_media_albums";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_media_items_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_members: {
        Row: {
          id: string;
          joined_at: string;
          relationship_id: string;
          role: string;
          user_id: string;
        };
        Insert: {
          id?: string;
          joined_at?: string;
          relationship_id: string;
          role: string;
          user_id: string;
        };
        Update: {
          id?: string;
          joined_at?: string;
          relationship_id?: string;
          role?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_members_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_notes: {
        Row: {
          author_id: string | null;
          body: string;
          created_at: string;
          id: string;
          relationship_id: string;
          title: string;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          body?: string;
          created_at?: string;
          id?: string;
          relationship_id: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          body?: string;
          created_at?: string;
          id?: string;
          relationship_id?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_notes_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_notifications: {
        Row: {
          body: string;
          created_at: string;
          id: string;
          item_id: string;
          item_type: string;
          kind: string;
          read_at: string | null;
          relationship_id: string;
          title: string;
          user_id: string;
        };
        Insert: {
          body?: string;
          created_at?: string;
          id?: string;
          item_id: string;
          item_type: string;
          kind: string;
          read_at?: string | null;
          relationship_id: string;
          title: string;
          user_id: string;
        };
        Update: {
          body?: string;
          created_at?: string;
          id?: string;
          item_id?: string;
          item_type?: string;
          kind?: string;
          read_at?: string | null;
          relationship_id?: string;
          title?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_notifications_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_partner_codes: {
        Row: {
          code_hash: string;
          created_at: string;
          expires_at: string;
          id: string;
          relationship_id: string;
          used_at: string | null;
        };
        Insert: {
          code_hash: string;
          created_at?: string;
          expires_at?: string;
          id?: string;
          relationship_id: string;
          used_at?: string | null;
        };
        Update: {
          code_hash?: string;
          created_at?: string;
          expires_at?: string;
          id?: string;
          relationship_id?: string;
          used_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bm_partner_codes_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: true;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_penance_reviews: {
        Row: {
          author_id: string | null;
          created_at: string;
          feedback: string | null;
          id: string;
          note_title: string;
          punishment_id: string | null;
          relationship_id: string;
          updated_at: string;
          verdict: string | null;
        };
        Insert: {
          author_id?: string | null;
          created_at?: string;
          feedback?: string | null;
          id: string;
          note_title?: string;
          punishment_id?: string | null;
          relationship_id: string;
          updated_at?: string;
          verdict?: string | null;
        };
        Update: {
          author_id?: string | null;
          created_at?: string;
          feedback?: string | null;
          id?: string;
          note_title?: string;
          punishment_id?: string | null;
          relationship_id?: string;
          updated_at?: string;
          verdict?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bm_penance_reviews_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_penance_submissions: {
        Row: {
          author_id: string | null;
          created_at: string;
          id: string;
          note_title: string;
          photo: string | null;
          punishment_id: string | null;
          relationship_id: string;
          text: string | null;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          created_at?: string;
          id: string;
          note_title?: string;
          photo?: string | null;
          punishment_id?: string | null;
          relationship_id: string;
          text?: string | null;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          created_at?: string;
          id?: string;
          note_title?: string;
          photo?: string | null;
          punishment_id?: string | null;
          relationship_id?: string;
          text?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_penance_submissions_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_permission_answers: {
        Row: {
          author_id: string | null;
          created_at: string;
          decision: string | null;
          id: string;
          note: string | null;
          note_title: string;
          relationship_id: string;
          request_id: string | null;
          spot: string | null;
          spot_other: string | null;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          created_at?: string;
          decision?: string | null;
          id: string;
          note?: string | null;
          note_title?: string;
          relationship_id: string;
          request_id?: string | null;
          spot?: string | null;
          spot_other?: string | null;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          created_at?: string;
          decision?: string | null;
          id?: string;
          note?: string | null;
          note_title?: string;
          relationship_id?: string;
          request_id?: string | null;
          spot?: string | null;
          spot_other?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_permission_answers_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_permission_reports: {
        Row: {
          author_id: string | null;
          created_at: string;
          description: string | null;
          id: string;
          note_title: string;
          proof_path: string | null;
          relationship_id: string;
          request_id: string | null;
          spot: string | null;
          spot_other: string | null;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          created_at?: string;
          description?: string | null;
          id: string;
          note_title?: string;
          proof_path?: string | null;
          relationship_id: string;
          request_id?: string | null;
          spot?: string | null;
          spot_other?: string | null;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          created_at?: string;
          description?: string | null;
          id?: string;
          note_title?: string;
          proof_path?: string | null;
          relationship_id?: string;
          request_id?: string | null;
          spot?: string | null;
          spot_other?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_permission_reports_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_permission_requests: {
        Row: {
          act: string | null;
          author_id: string | null;
          created_at: string;
          id: string;
          message: string | null;
          note_title: string;
          relationship_id: string;
          updated_at: string;
        };
        Insert: {
          act?: string | null;
          author_id?: string | null;
          created_at?: string;
          id: string;
          message?: string | null;
          note_title?: string;
          relationship_id: string;
          updated_at?: string;
        };
        Update: {
          act?: string | null;
          author_id?: string | null;
          created_at?: string;
          id?: string;
          message?: string | null;
          note_title?: string;
          relationship_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_permission_requests_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_pet_purchases: {
        Row: {
          author_id: string | null;
          cost: number | null;
          created_at: string;
          id: string;
          item: string | null;
          note_title: string;
          relationship_id: string;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          cost?: number | null;
          created_at?: string;
          id: string;
          item?: string | null;
          note_title?: string;
          relationship_id: string;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          cost?: number | null;
          created_at?: string;
          id?: string;
          item?: string | null;
          note_title?: string;
          relationship_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_pet_purchases_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_pet_settings: {
        Row: {
          dies_after_hours: number;
          food_value: number;
          full_hours: number;
          hunger_alert: number;
          missed_reminder_drain: number;
          relationship_id: string;
          rescue_rule: string;
          updated_at: string;
          updated_by: string | null;
          xp_curve: number;
          zero_state: string;
        };
        Insert: {
          dies_after_hours?: number;
          food_value?: number;
          full_hours?: number;
          hunger_alert?: number;
          missed_reminder_drain?: number;
          relationship_id: string;
          rescue_rule?: string;
          updated_at?: string;
          updated_by?: string | null;
          xp_curve?: number;
          zero_state?: string;
        };
        Update: {
          dies_after_hours?: number;
          food_value?: number;
          full_hours?: number;
          hunger_alert?: number;
          missed_reminder_drain?: number;
          relationship_id?: string;
          rescue_rule?: string;
          updated_at?: string;
          updated_by?: string | null;
          xp_curve?: number;
          zero_state?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_pet_settings_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: true;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_pet_shop_items: {
        Row: {
          emoji: string;
          item: string;
          label: string;
          price_tokens: number;
          slot: string;
          sort: number;
        };
        Insert: {
          emoji: string;
          item: string;
          label: string;
          price_tokens: number;
          slot: string;
          sort: number;
        };
        Update: {
          emoji?: string;
          item?: string;
          label?: string;
          price_tokens?: number;
          slot?: string;
          sort?: number;
        };
        Relationships: [];
      };
      bm_pet_token_ledger: {
        Row: {
          amount: number;
          authorized_by: string | null;
          created_at: string;
          id: number;
          idempotency_key: string;
          note: string | null;
          reason: string;
          relationship_id: string;
          source_ref: string | null;
          user_id: string | null;
        };
        Insert: {
          amount: number;
          authorized_by?: string | null;
          created_at?: string;
          id?: never;
          idempotency_key: string;
          note?: string | null;
          reason: string;
          relationship_id: string;
          source_ref?: string | null;
          user_id?: string | null;
        };
        Update: {
          amount?: number;
          authorized_by?: string | null;
          created_at?: string;
          id?: never;
          idempotency_key?: string;
          note?: string | null;
          reason?: string;
          relationship_id?: string;
          source_ref?: string | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bm_pet_token_ledger_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_petitions: {
        Row: {
          author_id: string | null;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          kind: string;
          note: string;
          occurrence_id: string | null;
          punishment_id: string | null;
          relationship_id: string;
          requested_due: string | null;
          reward_id: string | null;
          status: string;
          verdict: string | null;
          verdict_note: string;
        };
        Insert: {
          author_id?: string | null;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          kind: string;
          note?: string;
          occurrence_id?: string | null;
          punishment_id?: string | null;
          relationship_id: string;
          requested_due?: string | null;
          reward_id?: string | null;
          status?: string;
          verdict?: string | null;
          verdict_note?: string;
        };
        Update: {
          author_id?: string | null;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          kind?: string;
          note?: string;
          occurrence_id?: string | null;
          punishment_id?: string | null;
          relationship_id?: string;
          requested_due?: string | null;
          reward_id?: string | null;
          status?: string;
          verdict?: string | null;
          verdict_note?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_petitions_occurrence_id_fkey";
            columns: ["occurrence_id"];
            isOneToOne: false;
            referencedRelation: "bm_habit_occurrences";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_petitions_punishment_id_fkey";
            columns: ["punishment_id"];
            isOneToOne: false;
            referencedRelation: "bm_punishments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_petitions_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_petitions_reward_id_fkey";
            columns: ["reward_id"];
            isOneToOne: false;
            referencedRelation: "bm_rewards";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_pets: {
        Row: {
          kind: string;
          kind_chosen: boolean;
          look: Json;
          name: string;
          owner_id: string | null;
          relationship_id: string;
          updated_at: string;
        };
        Insert: {
          kind?: string;
          kind_chosen?: boolean;
          look?: Json;
          name?: string;
          owner_id?: string | null;
          relationship_id: string;
          updated_at?: string;
        };
        Update: {
          kind?: string;
          kind_chosen?: boolean;
          look?: Json;
          name?: string;
          owner_id?: string | null;
          relationship_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_pets_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: true;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_points_ledger: {
        Row: {
          amount: number;
          authorized_by: string | null;
          claim_id: string | null;
          created_at: string;
          id: number;
          idempotency_key: string | null;
          note: string | null;
          occurrence_id: string | null;
          reason: string;
          relationship_id: string;
          source_ref: string | null;
          user_id: string | null;
        };
        Insert: {
          amount: number;
          authorized_by?: string | null;
          claim_id?: string | null;
          created_at?: string;
          id?: never;
          idempotency_key?: string | null;
          note?: string | null;
          occurrence_id?: string | null;
          reason: string;
          relationship_id: string;
          source_ref?: string | null;
          user_id?: string | null;
        };
        Update: {
          amount?: number;
          authorized_by?: string | null;
          claim_id?: string | null;
          created_at?: string;
          id?: never;
          idempotency_key?: string | null;
          note?: string | null;
          occurrence_id?: string | null;
          reason?: string;
          relationship_id?: string;
          source_ref?: string | null;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bm_points_ledger_claim_id_fkey";
            columns: ["claim_id"];
            isOneToOne: true;
            referencedRelation: "bm_reward_claims";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_points_ledger_occurrence_id_fkey";
            columns: ["occurrence_id"];
            isOneToOne: true;
            referencedRelation: "bm_habit_occurrences";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_points_ledger_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_position_notes: {
        Row: {
          author_id: string | null;
          author_role: string;
          body: string;
          created_at: string;
          id: string;
          is_private: boolean;
          position_id: string;
          relationship_id: string;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          author_role: string;
          body: string;
          created_at?: string;
          id?: string;
          is_private?: boolean;
          position_id: string;
          relationship_id: string;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          author_role?: string;
          body?: string;
          created_at?: string;
          id?: string;
          is_private?: boolean;
          position_id?: string;
          relationship_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_position_notes_position_id_fkey";
            columns: ["position_id"];
            isOneToOne: false;
            referencedRelation: "bm_positions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_position_notes_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_position_status: {
        Row: {
          position_id: string;
          rating: number | null;
          relationship_id: string;
          status: string;
          tried_on: string | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          position_id: string;
          rating?: number | null;
          relationship_id: string;
          status: string;
          tried_on?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          position_id?: string;
          rating?: number | null;
          relationship_id?: string;
          status?: string;
          tried_on?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_position_status_position_id_fkey";
            columns: ["position_id"];
            isOneToOne: false;
            referencedRelation: "bm_positions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_position_status_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_position_unlocks: {
        Row: {
          author_id: string | null;
          category: string | null;
          created_at: string;
          id: string;
          name: string | null;
          note_title: string;
          position_id: string | null;
          relationship_id: string;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          category?: string | null;
          created_at?: string;
          id: string;
          name?: string | null;
          note_title?: string;
          position_id?: string | null;
          relationship_id: string;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          category?: string | null;
          created_at?: string;
          id?: string;
          name?: string | null;
          note_title?: string;
          position_id?: string | null;
          relationship_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_position_unlocks_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_positions: {
        Row: {
          category: string;
          created_at: string;
          created_by: string | null;
          gear: string[];
          id: string;
          intensity: number;
          name: string;
          rank: number | null;
          relationship_id: string | null;
          safety: string;
          summary: string;
          updated_at: string;
        };
        Insert: {
          category: string;
          created_at?: string;
          created_by?: string | null;
          gear?: string[];
          id?: string;
          intensity: number;
          name: string;
          rank?: number | null;
          relationship_id?: string | null;
          safety?: string;
          summary?: string;
          updated_at?: string;
        };
        Update: {
          category?: string;
          created_at?: string;
          created_by?: string | null;
          gear?: string[];
          id?: string;
          intensity?: number;
          name?: string;
          rank?: number | null;
          relationship_id?: string | null;
          safety?: string;
          summary?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_positions_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_pregnancies: {
        Row: {
          created_at: string;
          due_date: string;
          ended_at: string | null;
          id: string;
          last_period: string;
          relationship_id: string;
          started_by: string | null;
          status: string;
          test_id: string | null;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          due_date: string;
          ended_at?: string | null;
          id?: string;
          last_period: string;
          relationship_id: string;
          started_by?: string | null;
          status?: string;
          test_id?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          due_date?: string;
          ended_at?: string | null;
          id?: string;
          last_period?: string;
          relationship_id?: string;
          started_by?: string | null;
          status?: string;
          test_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_pregnancies_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_pregnancies_test_id_fkey";
            columns: ["test_id"];
            isOneToOne: false;
            referencedRelation: "bm_pregnancy_tests";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_pregnancy_choices: {
        Row: {
          relationship_id: string;
          selected_at: string;
          user_id: string;
        };
        Insert: {
          relationship_id: string;
          selected_at?: string;
          user_id: string;
        };
        Update: {
          relationship_id?: string;
          selected_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_pregnancy_choices_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_pregnancy_items: {
        Row: {
          at: string | null;
          author_id: string | null;
          body: string;
          created_at: string;
          done_at: string | null;
          id: string;
          kind: string;
          label: string;
          pregnancy_id: string;
          provider: string;
          relationship_id: string;
          updated_at: string;
          week: number | null;
        };
        Insert: {
          at?: string | null;
          author_id?: string | null;
          body?: string;
          created_at?: string;
          done_at?: string | null;
          id?: string;
          kind: string;
          label?: string;
          pregnancy_id: string;
          provider?: string;
          relationship_id: string;
          updated_at?: string;
          week?: number | null;
        };
        Update: {
          at?: string | null;
          author_id?: string | null;
          body?: string;
          created_at?: string;
          done_at?: string | null;
          id?: string;
          kind?: string;
          label?: string;
          pregnancy_id?: string;
          provider?: string;
          relationship_id?: string;
          updated_at?: string;
          week?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "bm_pregnancy_items_pregnancy_id_fkey";
            columns: ["pregnancy_id"];
            isOneToOne: false;
            referencedRelation: "bm_pregnancies";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_pregnancy_items_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_pregnancy_plans: {
        Row: {
          closed_at: string | null;
          husband_id: string | null;
          id: string;
          matched_at: string;
          relationship_id: string;
          wife_id: string | null;
        };
        Insert: {
          closed_at?: string | null;
          husband_id?: string | null;
          id?: string;
          matched_at?: string;
          relationship_id: string;
          wife_id?: string | null;
        };
        Update: {
          closed_at?: string | null;
          husband_id?: string | null;
          id?: string;
          matched_at?: string;
          relationship_id?: string;
          wife_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bm_pregnancy_plans_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_pregnancy_tests: {
        Row: {
          created_at: string;
          day: string;
          id: string;
          logged_by: string | null;
          photo: string | null;
          relationship_id: string;
          result: string;
        };
        Insert: {
          created_at?: string;
          day: string;
          id?: string;
          logged_by?: string | null;
          photo?: string | null;
          relationship_id: string;
          result: string;
        };
        Update: {
          created_at?: string;
          day?: string;
          id?: string;
          logged_by?: string | null;
          photo?: string | null;
          relationship_id?: string;
          result?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_pregnancy_tests_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_profiles: {
        Row: {
          ui_mode: string | null;
          display_name: string;
          email_notifications: boolean;
          in_app_notifications: boolean;
          notify_alerts: boolean;
          notify_contraception: boolean;
          notify_journal: boolean;
          notify_live: boolean;
          notify_tasks: boolean;
          push_notifications: boolean;
          reminder_notifications: boolean;
          timezone: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          ui_mode?: string | null;
          display_name?: string;
          email_notifications?: boolean;
          in_app_notifications?: boolean;
          notify_alerts?: boolean;
          notify_contraception?: boolean;
          notify_journal?: boolean;
          notify_live?: boolean;
          notify_tasks?: boolean;
          push_notifications?: boolean;
          reminder_notifications?: boolean;
          timezone?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          ui_mode?: string | null;
          display_name?: string;
          email_notifications?: boolean;
          in_app_notifications?: boolean;
          notify_alerts?: boolean;
          notify_contraception?: boolean;
          notify_journal?: boolean;
          notify_live?: boolean;
          notify_tasks?: boolean;
          push_notifications?: boolean;
          reminder_notifications?: boolean;
          timezone?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      bm_punishment_completions: {
        Row: {
          completed_at: string;
          completed_by: string | null;
          proof_mime: string | null;
          proof_path: string | null;
          proof_type: string | null;
          punishment_id: string;
          relationship_id: string;
        };
        Insert: {
          completed_at?: string;
          completed_by?: string | null;
          proof_mime?: string | null;
          proof_path?: string | null;
          proof_type?: string | null;
          punishment_id: string;
          relationship_id: string;
        };
        Update: {
          completed_at?: string;
          completed_by?: string | null;
          proof_mime?: string | null;
          proof_path?: string | null;
          proof_type?: string | null;
          punishment_id?: string;
          relationship_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_punishment_completions_punishment_id_fkey";
            columns: ["punishment_id"];
            isOneToOne: true;
            referencedRelation: "bm_punishments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_punishment_completions_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_punishments: {
        Row: {
          active: boolean;
          assigned_to: string | null;
          category: string | null;
          cleared_at: string | null;
          created_at: string;
          created_by: string | null;
          description: string;
          due_at: string;
          id: string;
          relationship_id: string;
          reminder_minutes: number | null;
          source_occurrence: string | null;
          tier: string | null;
          title: string;
          updated_at: string;
        };
        Insert: {
          active?: boolean;
          assigned_to?: string | null;
          category?: string | null;
          cleared_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          due_at: string;
          id?: string;
          relationship_id: string;
          reminder_minutes?: number | null;
          source_occurrence?: string | null;
          tier?: string | null;
          title: string;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          assigned_to?: string | null;
          category?: string | null;
          cleared_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          due_at?: string;
          id?: string;
          relationship_id?: string;
          reminder_minutes?: number | null;
          source_occurrence?: string | null;
          tier?: string | null;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_punishments_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_punishments_source_occurrence_fkey";
            columns: ["source_occurrence"];
            isOneToOne: false;
            referencedRelation: "bm_habit_occurrences";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_question_replies: {
        Row: {
          author_id: string | null;
          body: string | null;
          created_at: string;
          id: string;
          note_title: string;
          quote_id: string | null;
          relationship_id: string;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          body?: string | null;
          created_at?: string;
          id: string;
          note_title?: string;
          quote_id?: string | null;
          relationship_id: string;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          body?: string | null;
          created_at?: string;
          id?: string;
          note_title?: string;
          quote_id?: string | null;
          relationship_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_question_replies_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_questions: {
        Row: {
          author_id: string | null;
          created_at: string;
          excerpt: string | null;
          id: string;
          note_title: string;
          question: string | null;
          relationship_id: string;
          updated_at: string;
          where_breadcrumb: string | null;
          where_path: string | null;
        };
        Insert: {
          author_id?: string | null;
          created_at?: string;
          excerpt?: string | null;
          id: string;
          note_title?: string;
          question?: string | null;
          relationship_id: string;
          updated_at?: string;
          where_breadcrumb?: string | null;
          where_path?: string | null;
        };
        Update: {
          author_id?: string | null;
          created_at?: string;
          excerpt?: string | null;
          id?: string;
          note_title?: string;
          question?: string | null;
          relationship_id?: string;
          updated_at?: string;
          where_breadcrumb?: string | null;
          where_path?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bm_questions_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_relationships: {
        Row: {
          closed_at: string | null;
          created_at: string;
          created_by: string | null;
          engine_version: number;
          id: string;
        };
        Insert: {
          closed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          engine_version?: number;
          id?: string;
        };
        Update: {
          closed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          engine_version?: number;
          id?: string;
        };
        Relationships: [];
      };
      bm_reminder_approvals: {
        Row: {
          approved_on: string | null;
          author_id: string | null;
          created_at: string;
          id: string;
          note: string | null;
          note_title: string;
          points: number | null;
          relationship_id: string;
          reminder_id: string | null;
          rev: number | null;
          status: string | null;
          tokens: number | null;
          updated_at: string;
        };
        Insert: {
          approved_on?: string | null;
          author_id?: string | null;
          created_at?: string;
          id: string;
          note?: string | null;
          note_title?: string;
          points?: number | null;
          relationship_id: string;
          reminder_id?: string | null;
          rev?: number | null;
          status?: string | null;
          tokens?: number | null;
          updated_at?: string;
        };
        Update: {
          approved_on?: string | null;
          author_id?: string | null;
          created_at?: string;
          id?: string;
          note?: string | null;
          note_title?: string;
          points?: number | null;
          relationship_id?: string;
          reminder_id?: string | null;
          rev?: number | null;
          status?: string | null;
          tokens?: number | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_reminder_approvals_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_reminder_completions: {
        Row: {
          created_at: string;
          day: string;
          relationship_id: string;
          reminder_id: string;
        };
        Insert: {
          created_at?: string;
          day: string;
          relationship_id: string;
          reminder_id: string;
        };
        Update: {
          created_at?: string;
          day?: string;
          relationship_id?: string;
          reminder_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_reminder_completions_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_reminders: {
        Row: {
          author_id: string | null;
          auto: string | null;
          created_at: string;
          details: string | null;
          id: string;
          link: string | null;
          note_title: string;
          relationship_id: string;
          repeat: string | null;
          rev: number | null;
          start_date: string | null;
          status: string | null;
          time: string | null;
          title: string | null;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          auto?: string | null;
          created_at?: string;
          details?: string | null;
          id: string;
          link?: string | null;
          note_title?: string;
          relationship_id: string;
          repeat?: string | null;
          rev?: number | null;
          start_date?: string | null;
          status?: string | null;
          time?: string | null;
          title?: string | null;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          auto?: string | null;
          created_at?: string;
          details?: string | null;
          id?: string;
          link?: string | null;
          note_title?: string;
          relationship_id?: string;
          repeat?: string | null;
          rev?: number | null;
          start_date?: string | null;
          status?: string | null;
          time?: string | null;
          title?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_reminders_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_reward_claims: {
        Row: {
          claimed_at: string;
          claimed_by: string | null;
          cost: number;
          currency: string;
          decided_at: string | null;
          decision_note: string;
          done_at: string | null;
          done_note: string;
          feedback: string;
          fulfilled_at: string | null;
          id: string;
          redeem_note: string;
          redeemed_at: string | null;
          relationship_id: string;
          request_id: string;
          request_note: string;
          reward_id: string;
          status: string;
        };
        Insert: {
          claimed_at?: string;
          claimed_by?: string | null;
          cost: number;
          currency?: string;
          decided_at?: string | null;
          decision_note?: string;
          done_at?: string | null;
          done_note?: string;
          feedback?: string;
          fulfilled_at?: string | null;
          id?: string;
          redeem_note?: string;
          redeemed_at?: string | null;
          relationship_id: string;
          request_id: string;
          request_note?: string;
          reward_id: string;
          status?: string;
        };
        Update: {
          claimed_at?: string;
          claimed_by?: string | null;
          cost?: number;
          currency?: string;
          decided_at?: string | null;
          decision_note?: string;
          done_at?: string | null;
          done_note?: string;
          feedback?: string;
          fulfilled_at?: string | null;
          id?: string;
          redeem_note?: string;
          redeemed_at?: string | null;
          relationship_id?: string;
          request_id?: string;
          request_note?: string;
          reward_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_reward_claims_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_reward_claims_reward_id_fkey";
            columns: ["reward_id"];
            isOneToOne: false;
            referencedRelation: "bm_rewards";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_reward_proposals: {
        Row: {
          claim_id: string | null;
          cost: number;
          created_at: string;
          currency: string;
          decided_at: string | null;
          decision_note: string;
          description: string;
          giver: string | null;
          id: string;
          note: string;
          original: Json | null;
          relationship_id: string;
          request_id: string;
          requested_by: string | null;
          reward_id: string | null;
          status: string;
          title: string;
          updated_at: string;
        };
        Insert: {
          claim_id?: string | null;
          cost: number;
          created_at?: string;
          currency?: string;
          decided_at?: string | null;
          decision_note?: string;
          description?: string;
          giver?: string | null;
          id?: string;
          note?: string;
          original?: Json | null;
          relationship_id: string;
          request_id: string;
          requested_by?: string | null;
          reward_id?: string | null;
          status?: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          claim_id?: string | null;
          cost?: number;
          created_at?: string;
          currency?: string;
          decided_at?: string | null;
          decision_note?: string;
          description?: string;
          giver?: string | null;
          id?: string;
          note?: string;
          original?: Json | null;
          relationship_id?: string;
          request_id?: string;
          requested_by?: string | null;
          reward_id?: string | null;
          status?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_reward_proposals_claim_id_fkey";
            columns: ["claim_id"];
            isOneToOne: false;
            referencedRelation: "bm_reward_claims";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_reward_proposals_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_reward_proposals_reward_id_fkey";
            columns: ["reward_id"];
            isOneToOne: false;
            referencedRelation: "bm_rewards";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_rewards: {
        Row: {
          active: boolean;
          assigned_to: string | null;
          availability_limit: number | null;
          cost: number;
          created_at: string;
          created_by: string | null;
          currency: string;
          description: string;
          id: string;
          locked: boolean;
          relationship_id: string;
          stream: string;
          title: string;
          updated_at: string;
        };
        Insert: {
          active?: boolean;
          assigned_to?: string | null;
          availability_limit?: number | null;
          cost: number;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          description?: string;
          id?: string;
          locked?: boolean;
          relationship_id: string;
          stream?: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          assigned_to?: string | null;
          availability_limit?: number | null;
          cost?: number;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          description?: string;
          id?: string;
          locked?: boolean;
          relationship_id?: string;
          stream?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_rewards_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_safeword_pauses: {
        Row: {
          ended_at: string | null;
          id: string;
          note: string;
          relationship_id: string;
          started_at: string;
          started_by: string | null;
        };
        Insert: {
          ended_at?: string | null;
          id?: string;
          note?: string;
          relationship_id: string;
          started_at?: string;
          started_by?: string | null;
        };
        Update: {
          ended_at?: string | null;
          id?: string;
          note?: string;
          relationship_id?: string;
          started_at?: string;
          started_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bm_safeword_pauses_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_scott_reports: {
        Row: {
          author_id: string | null;
          created_at: string;
          entry_count: number | null;
          generated_at: string | null;
          id: string;
          note_title: string;
          relationship_id: string;
          report: string | null;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          created_at?: string;
          entry_count?: number | null;
          generated_at?: string | null;
          id: string;
          note_title?: string;
          relationship_id: string;
          report?: string | null;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          created_at?: string;
          entry_count?: number | null;
          generated_at?: string | null;
          id?: string;
          note_title?: string;
          relationship_id?: string;
          report?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_scott_reports_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_stranger_messages: {
        Row: {
          alias: string;
          author_id: string | null;
          author_role: string;
          body: string;
          created_at: string;
          id: string;
          relationship_id: string;
        };
        Insert: {
          alias: string;
          author_id?: string | null;
          author_role: string;
          body: string;
          created_at?: string;
          id?: string;
          relationship_id: string;
        };
        Update: {
          alias?: string;
          author_id?: string | null;
          author_role?: string;
          body?: string;
          created_at?: string;
          id?: string;
          relationship_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_stranger_messages_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_task_submissions: {
        Row: {
          author_id: string | null;
          created_at: string;
          id: string;
          note_title: string;
          occurrence_id: string | null;
          photo: string | null;
          relationship_id: string;
          text: string | null;
          updated_at: string;
        };
        Insert: {
          author_id?: string | null;
          created_at?: string;
          id: string;
          note_title?: string;
          occurrence_id?: string | null;
          photo?: string | null;
          relationship_id: string;
          text?: string | null;
          updated_at?: string;
        };
        Update: {
          author_id?: string | null;
          created_at?: string;
          id?: string;
          note_title?: string;
          occurrence_id?: string | null;
          photo?: string | null;
          relationship_id?: string;
          text?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_task_submissions_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_thread_replies: {
        Row: {
          author_id: string | null;
          body: string;
          created_at: string;
          id: string;
          relationship_id: string;
          thread_id: string;
          thread_kind: string;
        };
        Insert: {
          author_id?: string | null;
          body: string;
          created_at?: string;
          id: string;
          relationship_id: string;
          thread_id: string;
          thread_kind: string;
        };
        Update: {
          author_id?: string | null;
          body?: string;
          created_at?: string;
          id?: string;
          relationship_id?: string;
          thread_id?: string;
          thread_kind?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_thread_replies_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_today_order: {
        Row: {
          item_ids: string[];
          relationship_id: string;
          set_by: string | null;
          updated_at: string;
        };
        Insert: {
          item_ids?: string[];
          relationship_id: string;
          set_by?: string | null;
          updated_at?: string;
        };
        Update: {
          item_ids?: string[];
          relationship_id?: string;
          set_by?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_today_order_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: true;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_toy_box: {
        Row: {
          added_by: string | null;
          created_at: string;
          entry_id: string | null;
          id: string;
          name: string;
          notes: string;
          relationship_id: string;
          updated_at: string;
        };
        Insert: {
          added_by?: string | null;
          created_at?: string;
          entry_id?: string | null;
          id?: string;
          name: string;
          notes?: string;
          relationship_id: string;
          updated_at?: string;
        };
        Update: {
          added_by?: string | null;
          created_at?: string;
          entry_id?: string | null;
          id?: string;
          name?: string;
          notes?: string;
          relationship_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bm_toy_box_entry_id_fkey";
            columns: ["entry_id"];
            isOneToOne: false;
            referencedRelation: "bm_library_entries";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bm_toy_box_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
      bm_trying_mode: {
        Row: {
          active: boolean;
          relationship_id: string;
          switched_at: string;
          switched_by: string | null;
        };
        Insert: {
          active?: boolean;
          relationship_id: string;
          switched_at?: string;
          switched_by?: string | null;
        };
        Update: {
          active?: boolean;
          relationship_id?: string;
          switched_at?: string;
          switched_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bm_trying_mode_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: true;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      bm_love_notes: {
        Row: {
          author_id: string | null;
          body: string | null;
          created_at: string | null;
          id: string | null;
          relationship_id: string | null;
          title: string | null;
          updated_at: string | null;
        };
        Insert: {
          author_id?: string | null;
          body?: string | null;
          created_at?: string | null;
          id?: string | null;
          relationship_id?: string | null;
          title?: string | null;
          updated_at?: string | null;
        };
        Update: {
          author_id?: string | null;
          body?: string | null;
          created_at?: string | null;
          id?: string | null;
          relationship_id?: string | null;
          title?: string | null;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "bm_notes_relationship_id_fkey";
            columns: ["relationship_id"];
            isOneToOne: false;
            referencedRelation: "bm_relationships";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Functions: {
      bm_account_deletable: { Args: { target: string }; Returns: Json };
      bm_ai_memory_forget: { Args: { persona?: string }; Returns: number };
      bm_ai_memory_get: { Args: { persona: string }; Returns: Json };
      bm_ai_memory_save: {
        Args: { new_chat?: boolean; notes?: string; persona: string };
        Returns: Json;
      };
      bm_album_add: {
        Args: {
          album_id: string;
          caption?: string;
          media_type: string;
          storage_path: string;
        };
        Returns: {
          album_id: string;
          caption: string;
          created_at: string;
          id: string;
          media_type: string;
          relationship_id: string;
          storage_path: string;
          uploader_id: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "bm_media_items";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_album_remove: { Args: { item_id: string }; Returns: undefined };
      bm_album_save: {
        Args: { album_id: string; archived?: boolean; title: string };
        Returns: {
          archived: boolean;
          created_at: string;
          created_by: string | null;
          id: string;
          relationship_id: string;
          title: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_media_albums";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_baby_name_add: {
        Args: { gender: string; name: string };
        Returns: Json;
      };
      bm_baby_name_card: { Args: { name_id: string }; Returns: Json };
      bm_baby_name_crown: {
        Args: { crowned: boolean; name_id: string };
        Returns: Json;
      };
      bm_baby_name_duel_abandon: {
        Args: { p_duel_id: string };
        Returns: Json;
      };
      bm_baby_name_duel_choose: {
        Args: { p_duel_id: string; p_name_id: string; p_round_number: number };
        Returns: Json;
      };
      bm_baby_name_duel_start: {
        Args: { p_candidate_ids: string[]; p_gender: string; p_source_type: string };
        Returns: Json;
      };
      bm_baby_name_details_save: {
        Args: { details: Json; name_id: string };
        Returns: Json;
      };
      bm_baby_name_note_delete: {
        Args: { note_id: string };
        Returns: undefined;
      };
      bm_baby_name_note_save: {
        Args: {
          body: string;
          name_id: string;
          note_id: string;
          private_note?: boolean;
        };
        Returns: {
          author_id: string | null;
          body: string;
          created_at: string;
          id: string;
          is_private: boolean;
          name_id: string;
          relationship_id: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_baby_name_notes";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_baby_name_remove: { Args: { name_id: string }; Returns: undefined };
      bm_baby_name_vote: {
        Args: { name_id: string; vote: string };
        Returns: Json;
      };
      bm_baby_names_board: { Args: never; Returns: Json };
      bm_baby_names_suggest: {
        Args: { boys?: boolean; girls?: boolean };
        Returns: Json;
      };
      bm_balances: { Args: never; Returns: Json };
      bm_check_in_questions_set: {
        Args: { questions: string[] };
        Returns: undefined;
      };
      bm_check_in_save: {
        Args: {
          answers?: Json;
          feedback?: string;
          happiness?: number;
          horniness?: number;
          mood?: string;
          photo?: string;
          wants?: string;
        };
        Returns: {
          answers: Json;
          author_id: string | null;
          feedback: string;
          happiness: number | null;
          horniness: number | null;
          id: string;
          mood: string;
          photo: string | null;
          relationship_id: string;
          shared_at: string;
          wants: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_check_ins";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_claim_reward: {
        Args: { request_id: string; reward_id: string };
        Returns: {
          claimed_at: string;
          claimed_by: string | null;
          cost: number;
          currency: string;
          decided_at: string | null;
          decision_note: string;
          done_at: string | null;
          done_note: string;
          feedback: string;
          fulfilled_at: string | null;
          id: string;
          redeem_note: string;
          redeemed_at: string | null;
          relationship_id: string;
          request_id: string;
          request_note: string;
          reward_id: string;
          status: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_reward_claims";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_complete_habit: {
        Args: { occurrence_id: string };
        Returns: {
          assigned_to: string | null;
          completed_at: string | null;
          completed_by: string | null;
          deadline_shift: string;
          due_at: string;
          habit_id: string;
          id: string;
          outcome: string | null;
          penance_id: string | null;
          points: number;
          reward_currency: string;
          relationship_id: string;
          review_feedback: string | null;
          review_status: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          state: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_habit_occurrences";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_complete_punishment: {
        Args: { proof_path: string; proof_type: string; punishment_id: string };
        Returns: {
          completed_at: string;
          completed_by: string | null;
          proof_mime: string | null;
          proof_path: string | null;
          proof_type: string | null;
          punishment_id: string;
          relationship_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_punishment_completions";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_contraception_log: {
        Args: { day: string; method_id: string; note?: string; status: string };
        Returns: {
          created_at: string;
          day: string;
          id: string;
          logged_by: string | null;
          method_id: string;
          note: string;
          relationship_id: string;
          status: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_contraception_adherence";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_contraception_method_save: {
        Args: {
          interval_days?: number;
          method: string;
          method_id: string;
          next_due?: string;
          notes?: string;
          pill_time?: string;
          status?: string;
        };
        Returns: {
          created_at: string;
          id: string;
          interval_days: number | null;
          method: string;
          next_due: string | null;
          notes: string;
          owner_id: string | null;
          pill_time: string | null;
          relationship_id: string;
          reminder_id: string | null;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_contraception_methods";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_contraception_status: {
        Args: { relationship_id: string };
        Returns: Json;
      };
      bm_create_relationship: { Args: never; Returns: Json };
      bm_cycle_log: {
        Args: { changes: Json; day: string; source?: string };
        Returns: {
          created_at: string;
          day: string;
          flow: string | null;
          id: string;
          intimacy: boolean | null;
          mucus: string | null;
          notes: string;
          ovulation_test: string | null;
          pain: number | null;
          period_mark: string | null;
          relationship_id: string;
          signs: string[];
          source: string;
          subject_id: string | null;
          symptoms: string[];
          temperature: number | null;
          test_photo: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "bm_cycle_days";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_cycle_status: { Args: { subject?: string }; Returns: Json };
      bm_dashboard: { Args: never; Returns: Json };
      bm_delete_body_media: { Args: { media_id: string }; Returns: undefined };
      bm_demand_report: {
        Args: { occurrence_id: string; outcome: string };
        Returns: {
          assigned_to: string | null;
          completed_at: string | null;
          completed_by: string | null;
          deadline_shift: string;
          due_at: string;
          habit_id: string;
          id: string;
          outcome: string | null;
          penance_id: string | null;
          points: number;
          reward_currency: string;
          relationship_id: string;
          review_feedback: string | null;
          review_status: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          state: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_habit_occurrences";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_remove_unfinished_occurrence: {
        Args: { occurrence_id: string; feedback?: string };
        Returns: undefined;
      };
      bm_demand_review: {
        Args: {
          approve: boolean;
          feedback?: string;
          occurrence_id: string;
          penance?: Json;
        };
        Returns: {
          assigned_to: string | null;
          completed_at: string | null;
          completed_by: string | null;
          deadline_shift: string;
          due_at: string;
          habit_id: string;
          id: string;
          outcome: string | null;
          penance_id: string | null;
          points: number;
          reward_currency: string;
          relationship_id: string;
          review_feedback: string | null;
          review_status: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          state: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_habit_occurrences";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_desire_patch: { Args: { changes: Json }; Returns: Json };
      bm_dev_inspect: { Args: never; Returns: Json };
      bm_dev_resync: { Args: never; Returns: Json };
      bm_diary_save: {
        Args: { cycle?: Json; day: string; fields: Json };
        Returns: {
          acts: string | null;
          author_id: string | null;
          created_at: string;
          day: string | null;
          disliked: string | null;
          entry_type: string | null;
          id: string;
          liked: string | null;
          loved: number | null;
          note_title: string;
          notes: string | null;
          orgasm: string | null;
          period: string | null;
          photo: string | null;
          positions: string | null;
          relationship_id: string;
          stress: number | null;
          toys: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_diary_days";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_email_finish: {
        Args: {
          message_id?: string;
          note_id: string;
          recipient_id: string;
          sent: boolean;
        };
        Returns: undefined;
      };
      bm_email_journal_claim: {
        Args: { configured: boolean; max_count?: number };
        Returns: {
          email: string;
          recipient_id: string;
        }[];
      };
      bm_email_journal_endpoint: { Args: { url: string }; Returns: undefined };
      bm_email_journal_finish: {
        Args: { message_id?: string; recipient_id: string; sent: boolean };
        Returns: undefined;
      };
      bm_email_journal_token_ok: { Args: { token: string }; Returns: boolean };
      bm_email_prepare: {
        Args: {
          configured: boolean;
          note_id: string;
          requested: boolean;
          sender_id: string;
        };
        Returns: Json;
      };
      bm_engine_status: { Args: never; Returns: Json };
      bm_engine_upgrade: { Args: never; Returns: Json };
      bm_export: { Args: { categories: string[] }; Returns: Json };
      bm_family_planning_opened: { Args: never; Returns: Json };
      bm_flow_status: { Args: never; Returns: Json };
      bm_focus_end: { Args: { done?: boolean }; Returns: undefined };
      bm_focus_set: {
        Args: { body: string };
        Returns: {
          body: string;
          ended_at: string | null;
          ended_how: string | null;
          id: string;
          relationship_id: string;
          set_at: string;
          set_by: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "bm_focus";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_fulfill_reward: {
        Args: { claim_id: string };
        Returns: {
          claimed_at: string;
          claimed_by: string | null;
          cost: number;
          currency: string;
          decided_at: string | null;
          decision_note: string;
          done_at: string | null;
          done_note: string;
          feedback: string;
          fulfilled_at: string | null;
          id: string;
          redeem_note: string;
          redeemed_at: string | null;
          relationship_id: string;
          request_id: string;
          request_note: string;
          reward_id: string;
          status: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_reward_claims";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_initiate: {
        Args: { item_id: string; item_type: string };
        Returns: {
          answer: string | null;
          answered_at: string | null;
          answered_by: string | null;
          author_id: string | null;
          author_role: string;
          created_at: string;
          id: string;
          item_id: string;
          item_title: string;
          item_type: string;
          relationship_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_initiations";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_initiate_custom: {
        Args: { alarm_requested?: boolean; details: string; planned_at?: string | null };
        Returns: {
          alarm_requested: boolean;
          deadline_notified_at: string | null;
          answer: string | null;
          answered_at: string | null;
          answered_by: string | null;
          author_id: string | null;
          author_role: string;
          created_at: string;
          id: string;
          item_id: string;
          item_title: string;
          item_details: string;
          item_type: string;
          planned_at: string | null;
          relationship_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_initiations";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_initiate_answer: {
        Args: { answer: string; initiation_id: string };
        Returns: {
          answer: string | null;
          answered_at: string | null;
          answered_by: string | null;
          author_id: string | null;
          author_role: string;
          created_at: string;
          id: string;
          item_id: string;
          item_title: string;
          item_type: string;
          relationship_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_initiations";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_import_apply: {
        Args: { batch_id: string; overwrite?: string[] };
        Returns: Json;
      };
      bm_import_preview: { Args: { payload: Json }; Returns: Json };
      bm_import_undo: { Args: { batch_id: string }; Returns: Json };
      bm_join_relationship: { Args: { join_code: string }; Returns: Json };
      bm_journal_add_comment: {
        Args: { body: string; target_id: string; target_type: string };
        Returns: {
          author_id: string | null;
          author_role: string;
          body: string;
          created_at: string;
          entry_id: string | null;
          id: string;
          note_id: string | null;
          recap_id: string | null;
          relationship_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_journal_comments";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_journal_add_option: {
        Args: { category: string; label: string };
        Returns: {
          category: string;
          created_at: string;
          created_by: string | null;
          id: string;
          label: string;
          relationship_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_journal_options";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_journal_delete_comment: {
        Args: { comment_id: string };
        Returns: undefined;
      };
      bm_journal_delete_entry: {
        Args: { entry_id: string };
        Returns: undefined;
      };
      bm_journal_delete_note: { Args: { note_id: string }; Returns: undefined };
      bm_journal_delete_option: {
        Args: { option_id: string };
        Returns: undefined;
      };
      bm_journal_delete_recap: {
        Args: { recap_id: string };
        Returns: undefined;
      };
      bm_journal_menu: { Args: never; Returns: Json };
      bm_journal_review_recap: {
        Args: {
          approve: boolean;
          expected_revision?: number;
          feedback?: string;
          rating?: number;
          recap_id: string;
        };
        Returns: {
          acts: string[];
          author_id: string | null;
          author_rating: number | null;
          author_role: string;
          created_at: string;
          duration_minutes: number | null;
          extras: string[];
          happened_on: string;
          id: string;
          location: string | null;
          people: string[];
          positions: string[];
          relationship_id: string;
          reviewed_at: string | null;
          reviewer_feedback: string;
          reviewer_id: string | null;
          reviewer_rating: number | null;
          revision: number;
          status: string;
          story: string;
          title: string;
          toys: string[];
          updated_at: string;
          words: string[];
        };
        SetofOptions: {
          from: "*";
          to: "bm_journal_recaps";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_journal_save_entry: {
        Args: {
          acts?: string[];
          body: string;
          entry_id: string;
          location?: string;
          people?: string[];
          positions?: string[];
          title: string;
          words?: string[];
        };
        Returns: {
          acts: string[];
          author_id: string | null;
          author_role: string;
          body: string;
          created_at: string;
          id: string;
          location: string | null;
          people: string[];
          positions: string[];
          relationship_id: string;
          title: string;
          updated_at: string;
          words: string[];
        };
        SetofOptions: {
          from: "*";
          to: "bm_journal_entries";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_journal_save_note: {
        Args: { body: string; note_id: string };
        Returns: {
          author_id: string | null;
          author_role: string;
          body: string;
          created_at: string;
          id: string;
          relationship_id: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_journal_notes";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_journal_save_recap: {
        Args: {
          acts?: string[];
          duration_minutes?: number;
          extras?: string[];
          happened_on: string;
          location?: string;
          people?: string[];
          positions?: string[];
          rating?: number;
          recap_id: string;
          story: string;
          title: string;
          toys?: string[];
          words?: string[];
        };
        Returns: {
          acts: string[];
          author_id: string | null;
          author_rating: number | null;
          author_role: string;
          created_at: string;
          duration_minutes: number | null;
          extras: string[];
          happened_on: string;
          id: string;
          location: string | null;
          people: string[];
          positions: string[];
          relationship_id: string;
          reviewed_at: string | null;
          reviewer_feedback: string;
          reviewer_id: string | null;
          reviewer_rating: number | null;
          revision: number;
          status: string;
          story: string;
          title: string;
          toys: string[];
          updated_at: string;
          words: string[];
        };
        SetofOptions: {
          from: "*";
          to: "bm_journal_recaps";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_journal_set_ink: {
        Args: { color: string };
        Returns: {
          husband_ink: string;
          relationship_id: string;
          updated_at: string;
          wife_ink: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_journal_settings";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_leave_relationship: { Args: never; Returns: Json };
      bm_library: {
        Args: {
          category?: string;
          for_whom?: string;
          max_intensity?: number;
          max_rows?: number;
          offset_rows?: number;
          search?: string;
          section?: string;
          show?: string;
        };
        Returns: Json;
      };
      bm_library_delete_custom: { Args: { entry_id: string }; Returns: boolean };
      bm_library_entry: { Args: { entry_id: string }; Returns: Json };
      bm_library_favourite: {
        Args: { entry_id: string; favourite?: boolean };
        Returns: boolean;
      };
      bm_library_prefill: {
        Args: { entry_id: string; target: string };
        Returns: Json;
      };
      bm_library_roll: {
        Args: { dice?: string[]; max_intensity?: number };
        Returns: Json;
      };
      bm_library_save_custom: {
        Args: {
          category: string;
          description: string;
          entry_id: string;
          for_whom?: string;
          gear?: string[];
          harder?: string;
          intensity: number;
          name: string;
          safety?: string;
          section: string;
          softer?: string;
          steps?: string[];
          time_needed?: string;
        };
        Returns: Json;
      };
      bm_library_sections: { Args: never; Returns: Json };
      bm_library_send: {
        Args: { entry_id: string; note?: string };
        Returns: boolean;
      };
      bm_live_answer_control: {
        Args: { accept: boolean; session_id: string };
        Returns: {
          controller_id: string | null;
          end_reason: string | null;
          ended_at: string | null;
          ended_by: string | null;
          follower_level: number | null;
          id: string;
          joined_at: string | null;
          last_activity_at: string;
          pending_controller_id: string | null;
          pending_requested_by: string | null;
          relationship_id: string;
          started_at: string;
          started_by: string | null;
          status: string;
          summary: Json | null;
          title: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_live_sessions";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_live_catalog: { Args: never; Returns: Json };
      bm_live_delete_archive: {
        Args: { session_id: string };
        Returns: undefined;
      };
      bm_live_delete_button: { Args: { button_id: string }; Returns: undefined };
      bm_live_end: {
        Args: { session_id: string };
        Returns: {
          controller_id: string | null;
          end_reason: string | null;
          ended_at: string | null;
          ended_by: string | null;
          follower_level: number | null;
          id: string;
          joined_at: string | null;
          last_activity_at: string;
          pending_controller_id: string | null;
          pending_requested_by: string | null;
          relationship_id: string;
          started_at: string;
          started_by: string | null;
          status: string;
          summary: Json | null;
          title: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_live_sessions";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_live_join: {
        Args: { session_id: string };
        Returns: {
          controller_id: string | null;
          end_reason: string | null;
          ended_at: string | null;
          ended_by: string | null;
          follower_level: number | null;
          id: string;
          joined_at: string | null;
          last_activity_at: string;
          pending_controller_id: string | null;
          pending_requested_by: string | null;
          relationship_id: string;
          started_at: string;
          started_by: string | null;
          status: string;
          summary: Json | null;
          title: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_live_sessions";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_live_request_control_switch: {
        Args: { session_id: string };
        Returns: {
          controller_id: string | null;
          end_reason: string | null;
          ended_at: string | null;
          ended_by: string | null;
          follower_level: number | null;
          id: string;
          joined_at: string | null;
          last_activity_at: string;
          pending_controller_id: string | null;
          pending_requested_by: string | null;
          relationship_id: string;
          started_at: string;
          started_by: string | null;
          status: string;
          summary: Json | null;
          title: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_live_sessions";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_live_save_button: {
        Args: {
          button_id?: string;
          emoji?: string;
          label?: string;
          side?: string;
          sort_order?: number;
        };
        Returns: {
          created_at: string;
          created_by: string | null;
          emoji: string;
          id: string;
          label: string;
          relationship_id: string;
          side: string;
          sort_order: number;
        };
        SetofOptions: {
          from: "*";
          to: "bm_live_buttons";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_live_send: {
        Args: {
          button_id?: string;
          code?: string;
          kind: string;
          label?: string;
          level?: number;
          session_id: string;
        };
        Returns: {
          button_id: string | null;
          code: string | null;
          created_at: string;
          emoji: string | null;
          id: number;
          kind: string;
          label: string | null;
          level: number | null;
          photo_path: string | null;
          relationship_id: string;
          sender_id: string | null;
          session_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_live_events";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_live_send_photo: {
        Args: { caption?: string; photo_path: string; session_id: string };
        Returns: {
          button_id: string | null;
          code: string | null;
          created_at: string;
          emoji: string | null;
          id: number;
          kind: string;
          label: string | null;
          level: number | null;
          photo_path: string | null;
          relationship_id: string;
          sender_id: string | null;
          session_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_live_events";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_live_start: {
        Args: { controller: string; title?: string };
        Returns: {
          controller_id: string | null;
          end_reason: string | null;
          ended_at: string | null;
          ended_by: string | null;
          follower_level: number | null;
          id: string;
          joined_at: string | null;
          last_activity_at: string;
          pending_controller_id: string | null;
          pending_requested_by: string | null;
          relationship_id: string;
          started_at: string;
          started_by: string | null;
          status: string;
          summary: Json | null;
          title: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_live_sessions";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_live_stop: {
        Args: { session_id: string };
        Returns: {
          controller_id: string | null;
          end_reason: string | null;
          ended_at: string | null;
          ended_by: string | null;
          follower_level: number | null;
          id: string;
          joined_at: string | null;
          last_activity_at: string;
          pending_controller_id: string | null;
          pending_requested_by: string | null;
          relationship_id: string;
          started_at: string;
          started_by: string | null;
          status: string;
          summary: Json | null;
          title: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_live_sessions";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_mark_notification_read: {
        Args: { notification_id: string };
        Returns: undefined;
      };
      bm_mark_notifications_read: {
        Args: { notification_ids: string[] };
        Returns: undefined;
      };
      bm_needs_approval: { Args: never; Returns: Json };
      bm_notify_partner: { Args: { note_id: string }; Returns: Json };
      bm_obedience_record: { Args: never; Returns: Json };
      bm_owned_storage_objects: {
        Args: { target: string };
        Returns: {
          bucket_id: string;
          name: string;
        }[];
      };
      bm_partner_alert_capabilities: {
        Args: { relationship_id: string };
        Returns: Json;
      };
      bm_partner_patch: {
        Args: { answers?: Json; profile?: Json; target: string };
        Returns: undefined;
      };
      bm_pet_convert: {
        Args: { amount: number; relationship_id: string; request_id: string };
        Returns: {
          amount: number;
          authorized_by: string | null;
          claim_id: string | null;
          created_at: string;
          id: number;
          idempotency_key: string | null;
          note: string | null;
          occurrence_id: string | null;
          reason: string;
          relationship_id: string;
          source_ref: string | null;
          user_id: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "bm_points_ledger";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_pet_world_move: {
        Args: { rid: string; expected: number; op: string; n: number; v: number };
        Returns: Json;
      };
      bm_pet_save: {
        Args: { kind?: string; look?: Json; name?: string };
        Returns: {
          kind: string;
          kind_chosen: boolean;
          look: Json;
          name: string;
          owner_id: string | null;
          relationship_id: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_pets";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_pet_settings_save: {
        Args: { changes: Json };
        Returns: {
          dies_after_hours: number;
          food_value: number;
          full_hours: number;
          hunger_alert: number;
          missed_reminder_drain: number;
          relationship_id: string;
          rescue_rule: string;
          updated_at: string;
          updated_by: string | null;
          xp_curve: number;
          zero_state: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_pet_settings";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_pet_status: { Args: never; Returns: Json };
      bm_petition_ask: {
        Args: {
          kind: string;
          note?: string;
          requested_due?: string;
          target: string;
        };
        Returns: {
          author_id: string | null;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          kind: string;
          note: string;
          occurrence_id: string | null;
          punishment_id: string | null;
          relationship_id: string;
          requested_due: string | null;
          reward_id: string | null;
          status: string;
          verdict: string | null;
          verdict_note: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_petitions";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_petition_decide: {
        Args: { note?: string; petition_id: string; verdict: string };
        Returns: {
          author_id: string | null;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          kind: string;
          note: string;
          occurrence_id: string | null;
          punishment_id: string | null;
          relationship_id: string;
          requested_due: string | null;
          reward_id: string | null;
          status: string;
          verdict: string | null;
          verdict_note: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_petitions";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_points_adjust: {
        Args: {
          amount: number;
          idempotency_key: string;
          kind: string;
          note: string;
          relationship_id: string;
          source_ref?: string;
        };
        Returns: {
          amount: number;
          authorized_by: string | null;
          claim_id: string | null;
          created_at: string;
          id: number;
          idempotency_key: string | null;
          note: string | null;
          occurrence_id: string | null;
          reason: string;
          relationship_id: string;
          source_ref: string | null;
          user_id: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "bm_points_ledger";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_points_balance: { Args: never; Returns: number };
      bm_position_delete_custom: {
        Args: { pos_id: string };
        Returns: undefined;
      };
      bm_position_delete_note: { Args: { note_id: string }; Returns: undefined };
      bm_position_detail: { Args: { pos_id: string }; Returns: Json };
      bm_position_save_custom: {
        Args: {
          category: string;
          gear?: string[];
          intensity: number;
          name: string;
          pos_id: string;
          safety?: string;
          summary?: string;
        };
        Returns: {
          category: string;
          created_at: string;
          created_by: string | null;
          gear: string[];
          id: string;
          intensity: number;
          name: string;
          rank: number | null;
          relationship_id: string | null;
          safety: string;
          summary: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_positions";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_position_save_note: {
        Args: {
          note_id: string;
          note_text: string;
          pos_id: string;
          private_note?: boolean;
        };
        Returns: {
          author_id: string | null;
          author_role: string;
          body: string;
          created_at: string;
          id: string;
          is_private: boolean;
          position_id: string;
          relationship_id: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_position_notes";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_position_set_status: {
        Args: {
          new_status: string;
          pos_id: string;
          rating?: number;
          tried_on?: string;
        };
        Returns: Json;
      };
      bm_positions_library: { Args: never; Returns: Json };
      bm_pregnancy_item_save: {
        Args: {
          at?: string;
          body?: string;
          done?: boolean;
          item_id: string;
          kind: string;
          label?: string;
          pregnancy_id: string;
          provider?: string;
          week?: number;
        };
        Returns: {
          at: string | null;
          author_id: string | null;
          body: string;
          created_at: string;
          done_at: string | null;
          id: string;
          kind: string;
          label: string;
          pregnancy_id: string;
          provider: string;
          relationship_id: string;
          updated_at: string;
          week: number | null;
        };
        SetofOptions: {
          from: "*";
          to: "bm_pregnancy_items";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_pregnancy_start: {
        Args: { due_date?: string; last_period: string; test_id: string };
        Returns: {
          created_at: string;
          due_date: string;
          ended_at: string | null;
          id: string;
          last_period: string;
          relationship_id: string;
          started_by: string | null;
          status: string;
          test_id: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_pregnancies";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_pregnancy_status: { Args: { relationship_id: string }; Returns: Json };
      bm_pregnancy_test_log: {
        Args: { day: string; photo?: string; result: string };
        Returns: {
          created_at: string;
          day: string;
          id: string;
          logged_by: string | null;
          photo: string | null;
          relationship_id: string;
          result: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_pregnancy_tests";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_pregnancy_update: {
        Args: { due_date?: string; pregnancy_id: string; status?: string };
        Returns: {
          created_at: string;
          due_date: string;
          ended_at: string | null;
          id: string;
          last_period: string;
          relationship_id: string;
          started_by: string | null;
          status: string;
          test_id: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_pregnancies";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_propose_contraception: {
        Args: { methods: string[]; note: string; relationship_id: string };
        Returns: Json;
      };
      bm_push_claim: {
        Args: { max_count?: number };
        Returns: {
          badge: number;
          notification_id: string;
          token: string;
        }[];
      };
      bm_push_endpoint: { Args: { url: string }; Returns: undefined };
      bm_push_finish: { Args: { results: Json }; Returns: undefined };
      bm_push_receipts_done: { Args: { receipts: Json }; Returns: undefined };
      bm_push_receipts_due: {
        Args: { max_count?: number };
        Returns: {
          ticket_id: string;
        }[];
      };
      bm_push_status: { Args: never; Returns: Json };
      bm_push_token_ok: { Args: { token: string }; Returns: boolean };
      bm_raw_entries: {
        Args: {
          author_role?: string;
          before?: string;
          category?: string;
          max_rows?: number;
        };
        Returns: Json;
      };
      bm_records_snapshot_v1: { Args: { scope_id: string }; Returns: Json };
      bm_tasks_snapshot_v1: { Args: { scope_id: string }; Returns: Json };
      bm_refresh_habits: { Args: never; Returns: undefined };
      bm_regenerate_partner_code: { Args: never; Returns: Json };
      bm_register_partner_alert: {
        Args: {
          alert_id: string;
          description: string;
          event: string;
          proof_path: string;
          relationship_id: string;
        };
        Returns: Json;
      };
      bm_register_push_token: {
        Args: { platform: string; token: string };
        Returns: undefined;
      };
      bm_relationship_context: { Args: never; Returns: Json };
      bm_review_contraception: {
        Args: {
          approved: boolean;
          feedback: string;
          proposal_id: string;
          relationship_id: string;
          revision: number;
        };
        Returns: Json;
      };
      bm_review_habit: {
        Args: { approve: boolean; feedback: string; occurrence_id: string };
        Returns: {
          assigned_to: string | null;
          completed_at: string | null;
          completed_by: string | null;
          deadline_shift: string;
          due_at: string;
          habit_id: string;
          id: string;
          outcome: string | null;
          penance_id: string | null;
          points: number;
          reward_currency: string;
          relationship_id: string;
          review_feedback: string | null;
          review_status: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          state: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_habit_occurrences";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_reward_claim: {
        Args: { request_id: string; reward_id: string };
        Returns: {
          claimed_at: string;
          claimed_by: string | null;
          cost: number;
          currency: string;
          decided_at: string | null;
          decision_note: string;
          done_at: string | null;
          done_note: string;
          feedback: string;
          fulfilled_at: string | null;
          id: string;
          redeem_note: string;
          redeemed_at: string | null;
          relationship_id: string;
          request_id: string;
          request_note: string;
          reward_id: string;
          status: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_reward_claims";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_reward_complete: {
        Args: { claim_id: string; feedback: string };
        Returns: {
          claimed_at: string;
          claimed_by: string | null;
          cost: number;
          currency: string;
          decided_at: string | null;
          decision_note: string;
          done_at: string | null;
          done_note: string;
          feedback: string;
          fulfilled_at: string | null;
          id: string;
          redeem_note: string;
          redeemed_at: string | null;
          relationship_id: string;
          request_id: string;
          request_note: string;
          reward_id: string;
          status: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_reward_claims";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_reward_decide: {
        Args: { approve: boolean; claim_id: string; note?: string };
        Returns: {
          claimed_at: string;
          claimed_by: string | null;
          cost: number;
          currency: string;
          decided_at: string | null;
          decision_note: string;
          done_at: string | null;
          done_note: string;
          feedback: string;
          fulfilled_at: string | null;
          id: string;
          redeem_note: string;
          redeemed_at: string | null;
          relationship_id: string;
          request_id: string;
          request_note: string;
          reward_id: string;
          status: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_reward_claims";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_reward_deliver: {
        Args: { claim_id: string };
        Returns: {
          claimed_at: string;
          claimed_by: string | null;
          cost: number;
          currency: string;
          decided_at: string | null;
          decision_note: string;
          done_at: string | null;
          done_note: string;
          feedback: string;
          fulfilled_at: string | null;
          id: string;
          redeem_note: string;
          redeemed_at: string | null;
          relationship_id: string;
          request_id: string;
          request_note: string;
          reward_id: string;
          status: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_reward_claims";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_reward_mark_done: {
        Args: { claim_id: string; note?: string };
        Returns: {
          claimed_at: string;
          claimed_by: string | null;
          cost: number;
          currency: string;
          decided_at: string | null;
          decision_note: string;
          done_at: string | null;
          done_note: string;
          feedback: string;
          fulfilled_at: string | null;
          id: string;
          redeem_note: string;
          redeemed_at: string | null;
          relationship_id: string;
          request_id: string;
          request_note: string;
          reward_id: string;
          status: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_reward_claims";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_reward_proposal_decide: {
        Args: {
          action: string;
          cost?: number;
          description?: string;
          note?: string;
          proposal_id: string;
          title?: string;
        };
        Returns: {
          claim_id: string | null;
          cost: number;
          created_at: string;
          currency: string;
          decided_at: string | null;
          decision_note: string;
          description: string;
          giver: string | null;
          id: string;
          note: string;
          original: Json | null;
          relationship_id: string;
          request_id: string;
          requested_by: string | null;
          reward_id: string | null;
          status: string;
          title: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_reward_proposals";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_reward_proposal_respond: {
        Args: { accept: boolean; proposal_id: string };
        Returns: {
          claim_id: string | null;
          cost: number;
          created_at: string;
          currency: string;
          decided_at: string | null;
          decision_note: string;
          description: string;
          giver: string | null;
          id: string;
          note: string;
          original: Json | null;
          relationship_id: string;
          request_id: string;
          requested_by: string | null;
          reward_id: string | null;
          status: string;
          title: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_reward_proposals";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_reward_propose: {
        Args: {
          cost: number;
          currency?: string;
          description?: string;
          note?: string;
          request_id: string;
          title: string;
        };
        Returns: {
          claim_id: string | null;
          cost: number;
          created_at: string;
          currency: string;
          decided_at: string | null;
          decision_note: string;
          description: string;
          giver: string | null;
          id: string;
          note: string;
          original: Json | null;
          relationship_id: string;
          request_id: string;
          requested_by: string | null;
          reward_id: string | null;
          status: string;
          title: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_reward_proposals";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_reward_redeem: {
        Args: { claim_id: string; instructions: string };
        Returns: {
          claimed_at: string;
          claimed_by: string | null;
          cost: number;
          currency: string;
          decided_at: string | null;
          decision_note: string;
          done_at: string | null;
          done_note: string;
          feedback: string;
          fulfilled_at: string | null;
          id: string;
          redeem_note: string;
          redeemed_at: string | null;
          relationship_id: string;
          request_id: string;
          request_note: string;
          reward_id: string;
          status: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_reward_claims";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_reward_request: {
        Args: { note?: string; request_id: string; reward_id: string };
        Returns: {
          claimed_at: string;
          claimed_by: string | null;
          cost: number;
          currency: string;
          decided_at: string | null;
          decision_note: string;
          done_at: string | null;
          done_note: string;
          feedback: string;
          fulfilled_at: string | null;
          id: string;
          redeem_note: string;
          redeemed_at: string | null;
          relationship_id: string;
          request_id: string;
          request_note: string;
          reward_id: string;
          status: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_reward_claims";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_rewards_status: { Args: never; Returns: Json };
      bm_safeword: { Args: { active: boolean; note?: string }; Returns: Json };
      bm_scott_couple_data: { Args: { caller: string }; Returns: Json };
      bm_set_developer: { Args: { enabled: boolean }; Returns: Json };
      bm_set_pregnancy_choice: {
        Args: { relationship_id: string; selected: boolean };
        Returns: Json;
      };
      bm_stranger_chat_ack: { Args: never; Returns: boolean };
      bm_stranger_chat_warning: { Args: never; Returns: boolean };
      bm_stranger_delete: { Args: { message_id: string }; Returns: boolean };
      bm_stranger_send: {
        Args: { message: string; stranger_name?: string };
        Returns: {
          alias: string;
          author_id: string | null;
          author_role: string;
          body: string;
          created_at: string;
          id: string;
          relationship_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_stranger_messages";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_system_log: {
        Args: { before?: string; category?: string; max_rows?: number };
        Returns: Json;
      };
      bm_task_list: { Args: { filter?: string; scope?: string }; Returns: Json };
      bm_task_review: {
        Args: { approve: boolean; feedback: string; occurrence_id: string };
        Returns: {
          assigned_to: string | null;
          completed_at: string | null;
          completed_by: string | null;
          deadline_shift: string;
          due_at: string;
          habit_id: string;
          id: string;
          outcome: string | null;
          penance_id: string | null;
          points: number;
          reward_currency: string;
          relationship_id: string;
          review_feedback: string | null;
          review_status: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          state: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_habit_occurrences";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_task_submit: {
        Args: { occurrence_id: string };
        Returns: {
          assigned_to: string | null;
          completed_at: string | null;
          completed_by: string | null;
          deadline_shift: string;
          due_at: string;
          habit_id: string;
          id: string;
          outcome: string | null;
          penance_id: string | null;
          points: number;
          reward_currency: string;
          relationship_id: string;
          review_feedback: string | null;
          review_status: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          state: string;
        };
        SetofOptions: {
          from: "*";
          to: "bm_habit_occurrences";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_thread: {
        Args: { thread_id: string; thread_kind: string };
        Returns: Json;
      };
      bm_thread_reply: {
        Args: {
          body: string;
          reply_id?: string;
          thread_id: string;
          thread_kind: string;
        };
        Returns: Json;
      };
      bm_thread_seen: {
        Args: { thread_id: string; thread_kind: string };
        Returns: number;
      };
      bm_threads: {
        Args: { before?: string; filter?: string; max_rows?: number };
        Returns: Json;
      };
      bm_today_order_set: { Args: { item_ids: string[] }; Returns: undefined };
      bm_tokens_adjust: {
        Args: { amount: number; idempotency_key: string; note: string };
        Returns: {
          amount: number;
          authorized_by: string | null;
          created_at: string;
          id: number;
          idempotency_key: string;
          note: string | null;
          reason: string;
          relationship_id: string;
          source_ref: string | null;
          user_id: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "bm_pet_token_ledger";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_toy_box_set: {
        Args: {
          entry_id?: string;
          name?: string;
          notes?: string;
          owned?: boolean;
        };
        Returns: Json;
      };
      bm_trying_set: {
        Args: { active: boolean };
        Returns: {
          active: boolean;
          relationship_id: string;
          switched_at: string;
          switched_by: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "bm_trying_mode";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bm_unregister_push_token: { Args: { token: string }; Returns: undefined };
    };
    Enums: {
      [_ in never]: never;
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
