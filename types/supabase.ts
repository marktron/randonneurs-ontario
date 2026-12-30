export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      admins: {
        Row: {
          chapter_id: string | null
          created_at: string | null
          email: string
          id: string
          name: string
          phone: string | null
          role: string | null
          updated_at: string | null
        }
        Insert: {
          chapter_id?: string | null
          created_at?: string | null
          email: string
          id: string
          name: string
          phone?: string | null
          role?: string | null
          updated_at?: string | null
        }
        Update: {
          chapter_id?: string | null
          created_at?: string | null
          email?: string
          id?: string
          name?: string
          phone?: string | null
          role?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'admins_chapter_id_fkey'
            columns: ['chapter_id']
            isOneToOne: false
            referencedRelation: 'chapters'
            referencedColumns: ['id']
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          admin_id: string
          created_at: string | null
          description: string
          entity_id: string | null
          entity_type: string
          id: string
        }
        Insert: {
          action: string
          admin_id: string
          created_at?: string | null
          description: string
          entity_id?: string | null
          entity_type: string
          id?: string
        }
        Update: {
          action?: string
          admin_id?: string
          created_at?: string | null
          description?: string
          entity_id?: string | null
          entity_type?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'audit_logs_admin_id_fkey'
            columns: ['admin_id']
            isOneToOne: false
            referencedRelation: 'admins'
            referencedColumns: ['id']
          },
        ]
      }
      awards: {
        Row: {
          award_type: string
          created_at: string | null
          description: string | null
          id: string
          slug: string
          title: string
          updated_at: string | null
        }
        Insert: {
          award_type?: string
          created_at?: string | null
          description?: string | null
          id?: string
          slug: string
          title: string
          updated_at?: string | null
        }
        Update: {
          award_type?: string
          created_at?: string | null
          description?: string | null
          id?: string
          slug?: string
          title?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      chapters: {
        Row: {
          created_at: string | null
          description: string | null
          founded_year: number | null
          id: string
          name: string
          slug: string
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          founded_year?: number | null
          id?: string
          name: string
          slug: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          founded_year?: number | null
          id?: string
          name?: string
          slug?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      control_checkins: {
        Row: {
          accuracy_m: number | null
          checked_in_at: string
          control_id: string
          created_at: string
          distance_to_control_m: number | null
          id: string
          lat: number | null
          lng: number | null
          location_failure_context: string | null
          location_failure_elapsed_ms: number | null
          location_failure_reason: string | null
          location_failure_stage: string | null
          method: string
          note: string | null
          received_at: string
          registration_id: string
          updated_at: string
        }
        Insert: {
          accuracy_m?: number | null
          checked_in_at: string
          control_id: string
          created_at?: string
          distance_to_control_m?: number | null
          id?: string
          lat?: number | null
          lng?: number | null
          location_failure_context?: string | null
          location_failure_elapsed_ms?: number | null
          location_failure_reason?: string | null
          location_failure_stage?: string | null
          method: string
          note?: string | null
          received_at?: string
          registration_id: string
          updated_at?: string
        }
        Update: {
          accuracy_m?: number | null
          checked_in_at?: string
          control_id?: string
          created_at?: string
          distance_to_control_m?: number | null
          id?: string
          lat?: number | null
          lng?: number | null
          location_failure_context?: string | null
          location_failure_elapsed_ms?: number | null
          location_failure_reason?: string | null
          location_failure_stage?: string | null
          method?: string
          note?: string | null
          received_at?: string
          registration_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'control_checkins_control_id_fkey'
            columns: ['control_id']
            isOneToOne: false
            referencedRelation: 'event_controls'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'control_checkins_registration_id_fkey'
            columns: ['registration_id']
            isOneToOne: false
            referencedRelation: 'public_registrations'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'control_checkins_registration_id_fkey'
            columns: ['registration_id']
            isOneToOne: false
            referencedRelation: 'registrations'
            referencedColumns: ['id']
          },
        ]
      }
      event_controls: {
        Row: {
          created_at: string
          distance_km: number
          event_id: string
          id: string
          lat: number | null
          leg_name: string | null
          leg_rwgps_id: string | null
          lng: number | null
          name: string
          notes: string | null
          position: number
          radius_m: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          distance_km: number
          event_id: string
          id?: string
          lat?: number | null
          leg_name?: string | null
          leg_rwgps_id?: string | null
          lng?: number | null
          name: string
          notes?: string | null
          position: number
          radius_m?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          distance_km?: number
          event_id?: string
          id?: string
          lat?: number | null
          leg_name?: string | null
          leg_rwgps_id?: string | null
          lng?: number | null
          name?: string
          notes?: string | null
          position?: number
          radius_m?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'event_controls_event_id_fkey'
            columns: ['event_id']
            isOneToOne: false
            referencedRelation: 'events'
            referencedColumns: ['id']
          },
        ]
      }
      event_slug_history: {
        Row: {
          created_at: string
          event_id: string
          slug: string
        }
        Insert: {
          created_at?: string
          event_id: string
          slug: string
        }
        Update: {
          created_at?: string
          event_id?: string
          slug?: string
        }
        Relationships: [
          {
            foreignKeyName: 'event_slug_history_event_id_fkey'
            columns: ['event_id']
            isOneToOne: false
            referencedRelation: 'events'
            referencedColumns: ['id']
          },
        ]
      }
      events: {
        Row: {
          chapter_id: string
          collection: string | null
          created_at: string | null
          description: string | null
          direction: string
          distance_km: number
          erw_canonical_url: string | null
          erw_event_id: string | null
          event_date: string
          event_type: string
          external_register_url: string | null
          id: string
          image_url: string | null
          name: string
          organizer_email: string | null
          organizer_name: string | null
          organizer_phone: string | null
          registration_closes_at: string | null
          registration_opens_at: string | null
          route_id: string | null
          season: number | null
          slug: string
          start_lat: number | null
          start_lng: number | null
          start_location: string | null
          start_offset_km: number | null
          start_time: string | null
          status: string
          updated_at: string | null
        }
        Insert: {
          chapter_id: string
          collection?: string | null
          created_at?: string | null
          description?: string | null
          direction?: string
          distance_km: number
          erw_canonical_url?: string | null
          erw_event_id?: string | null
          event_date: string
          event_type: string
          external_register_url?: string | null
          id?: string
          image_url?: string | null
          name: string
          organizer_email?: string | null
          organizer_name?: string | null
          organizer_phone?: string | null
          registration_closes_at?: string | null
          registration_opens_at?: string | null
          route_id?: string | null
          season?: number | null
          slug: string
          start_lat?: number | null
          start_lng?: number | null
          start_location?: string | null
          start_offset_km?: number | null
          start_time?: string | null
          status?: string | null
          updated_at?: string | null
        }
        Update: {
          chapter_id?: string
          collection?: string | null
          created_at?: string | null
          description?: string | null
          direction?: string
          distance_km?: number
          erw_canonical_url?: string | null
          erw_event_id?: string | null
          event_date?: string
          event_type?: string
          external_register_url?: string | null
          id?: string
          image_url?: string | null
          name?: string
          organizer_email?: string | null
          organizer_name?: string | null
          organizer_phone?: string | null
          registration_closes_at?: string | null
          registration_opens_at?: string | null
          route_id?: string | null
          season?: number | null
          slug?: string
          start_lat?: number | null
          start_lng?: number | null
          start_location?: string | null
          start_offset_km?: number | null
          start_time?: string | null
          status?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'events_chapter_id_fkey'
            columns: ['chapter_id']
            isOneToOne: false
            referencedRelation: 'chapters'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'events_route_id_fkey'
            columns: ['route_id']
            isOneToOne: false
            referencedRelation: 'routes'
            referencedColumns: ['id']
          },
        ]
      }
      external_results: {
        Row: {
          created_at: string
          created_by: string | null
          distance_km: number
          event_name: string
          event_type: string
          finish_time: string | null
          homologation_number: string | null
          id: string
          organizer: string
          region: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          ride_date: string
          rider_id: string
          source_url: string | null
          status: 'pending' | 'approved' | 'rejected'
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          distance_km: number
          event_name: string
          event_type: string
          finish_time?: string | null
          homologation_number?: string | null
          id?: string
          organizer: string
          region?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          ride_date: string
          rider_id: string
          source_url?: string | null
          status?: 'pending' | 'approved' | 'rejected'
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          distance_km?: number
          event_name?: string
          event_type?: string
          finish_time?: string | null
          homologation_number?: string | null
          id?: string
          organizer?: string
          region?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          ride_date?: string
          rider_id?: string
          source_url?: string | null
          status?: 'pending' | 'approved' | 'rejected'
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'external_results_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'admins'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'external_results_reviewed_by_fkey'
            columns: ['reviewed_by']
            isOneToOne: false
            referencedRelation: 'admins'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'external_results_rider_id_fkey'
            columns: ['rider_id']
            isOneToOne: false
            referencedRelation: 'public_riders'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'external_results_rider_id_fkey'
            columns: ['rider_id']
            isOneToOne: false
            referencedRelation: 'riders'
            referencedColumns: ['id']
          },
        ]
      }
      images: {
        Row: {
          alt_text: string | null
          content_type: string
          created_at: string
          filename: string
          height: number | null
          id: string
          size_bytes: number
          storage_path: string
          uploaded_by: string | null
          width: number | null
        }
        Insert: {
          alt_text?: string | null
          content_type: string
          created_at?: string
          filename: string
          height?: number | null
          id?: string
          size_bytes: number
          storage_path: string
          uploaded_by?: string | null
          width?: number | null
        }
        Update: {
          alt_text?: string | null
          content_type?: string
          created_at?: string
          filename?: string
          height?: number | null
          id?: string
          size_bytes?: number
          storage_path?: string
          uploaded_by?: string | null
          width?: number | null
        }
        Relationships: []
      }
      news: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          id: string
          is_published: boolean
          teaser: string | null
          title: string
          updated_at: string
        }
        Insert: {
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_published?: boolean
          teaser?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          is_published?: boolean
          teaser?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'news_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'admins'
            referencedColumns: ['id']
          },
        ]
      }
      registrations: {
        Row: {
          brevet_card_type: string
          cancelled_at: string | null
          card_reminder_sent_at: string | null
          event_id: string
          id: string
          is_team_captain: boolean | null
          management_token: string | null
          notes: string | null
          pre_ride_date: string | null
          pre_ride_start_time: string | null
          registered_at: string | null
          rider_id: string
          share_checkins: boolean
          share_registration: boolean | null
          status: string | null
          team_name: string | null
        }
        Insert: {
          brevet_card_type?: string
          cancelled_at?: string | null
          card_reminder_sent_at?: string | null
          event_id: string
          id?: string
          is_team_captain?: boolean | null
          management_token?: string | null
          notes?: string | null
          pre_ride_date?: string | null
          pre_ride_start_time?: string | null
          registered_at?: string | null
          rider_id: string
          share_checkins?: boolean
          share_registration?: boolean | null
          status?: string | null
          team_name?: string | null
        }
        Update: {
          brevet_card_type?: string
          cancelled_at?: string | null
          card_reminder_sent_at?: string | null
          event_id?: string
          id?: string
          is_team_captain?: boolean | null
          management_token?: string | null
          notes?: string | null
          pre_ride_date?: string | null
          pre_ride_start_time?: string | null
          registered_at?: string | null
          rider_id?: string
          share_checkins?: boolean
          share_registration?: boolean | null
          status?: string | null
          team_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'registrations_event_id_fkey'
            columns: ['event_id']
            isOneToOne: false
            referencedRelation: 'events'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'registrations_rider_id_fkey'
            columns: ['rider_id']
            isOneToOne: false
            referencedRelation: 'public_riders'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'registrations_rider_id_fkey'
            columns: ['rider_id']
            isOneToOne: false
            referencedRelation: 'riders'
            referencedColumns: ['id']
          },
        ]
      }
      result_awards: {
        Row: {
          announced_at: string | null
          award_id: string
          result_id: string
        }
        Insert: {
          announced_at?: string | null
          award_id: string
          result_id: string
        }
        Update: {
          announced_at?: string | null
          award_id?: string
          result_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'result_awards_award_id_fkey'
            columns: ['award_id']
            isOneToOne: false
            referencedRelation: 'awards'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'result_awards_result_id_fkey'
            columns: ['result_id']
            isOneToOne: false
            referencedRelation: 'public_results'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'result_awards_result_id_fkey'
            columns: ['result_id']
            isOneToOne: false
            referencedRelation: 'results'
            referencedColumns: ['id']
          },
        ]
      }
      results: {
        Row: {
          control_card_back_path: string | null
          control_card_front_path: string | null
          created_at: string | null
          distance_km: number
          event_id: string
          finish_email_sent_at: string | null
          finish_time: string | null
          gpx_file_path: string | null
          gpx_url: string | null
          id: string
          note: string | null
          organizer_edited_at: string | null
          prefilled_at: string | null
          rider_id: string
          rider_notes: string | null
          season: number
          status: string | null
          submission_email_sent_at: string | null
          submission_token: string | null
          submitted_at: string | null
          team_name: string | null
          updated_at: string | null
        }
        Insert: {
          control_card_back_path?: string | null
          control_card_front_path?: string | null
          created_at?: string | null
          distance_km: number
          event_id: string
          finish_email_sent_at?: string | null
          finish_time?: string | null
          gpx_file_path?: string | null
          gpx_url?: string | null
          id?: string
          note?: string | null
          organizer_edited_at?: string | null
          prefilled_at?: string | null
          rider_id: string
          rider_notes?: string | null
          season: number
          status?: string | null
          submission_email_sent_at?: string | null
          submission_token?: string | null
          submitted_at?: string | null
          team_name?: string | null
          updated_at?: string | null
        }
        Update: {
          control_card_back_path?: string | null
          control_card_front_path?: string | null
          created_at?: string | null
          distance_km?: number
          event_id?: string
          finish_email_sent_at?: string | null
          finish_time?: string | null
          gpx_file_path?: string | null
          gpx_url?: string | null
          id?: string
          note?: string | null
          organizer_edited_at?: string | null
          prefilled_at?: string | null
          rider_id?: string
          rider_notes?: string | null
          season?: number
          status?: string | null
          submission_email_sent_at?: string | null
          submission_token?: string | null
          submitted_at?: string | null
          team_name?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'results_event_id_fkey'
            columns: ['event_id']
            isOneToOne: false
            referencedRelation: 'events'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'results_rider_id_fkey'
            columns: ['rider_id']
            isOneToOne: false
            referencedRelation: 'public_riders'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'results_rider_id_fkey'
            columns: ['rider_id']
            isOneToOne: false
            referencedRelation: 'riders'
            referencedColumns: ['id']
          },
        ]
      }
      rider_awards: {
        Row: {
          announced_at: string | null
          auto_assigned: boolean
          award_id: string
          created_at: string | null
          id: string
          note: string | null
          recipient_name: string | null
          rider_id: string | null
          season: number
          updated_at: string | null
        }
        Insert: {
          announced_at?: string | null
          auto_assigned?: boolean
          award_id: string
          created_at?: string | null
          id?: string
          note?: string | null
          recipient_name?: string | null
          rider_id?: string | null
          season: number
          updated_at?: string | null
        }
        Update: {
          announced_at?: string | null
          auto_assigned?: boolean
          award_id?: string
          created_at?: string | null
          id?: string
          note?: string | null
          recipient_name?: string | null
          rider_id?: string | null
          season?: number
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'rider_awards_award_id_fkey'
            columns: ['award_id']
            isOneToOne: false
            referencedRelation: 'awards'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'rider_awards_rider_id_fkey'
            columns: ['rider_id']
            isOneToOne: false
            referencedRelation: 'public_riders'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'rider_awards_rider_id_fkey'
            columns: ['rider_id']
            isOneToOne: false
            referencedRelation: 'riders'
            referencedColumns: ['id']
          },
        ]
      }
      rider_memberships: {
        Row: {
          ccn_id: number | null
          chapter_id: string | null
          city: string | null
          country: string | null
          created_at: string | null
          id: string
          membership_type: string
          province: string | null
          rider_id: string
          season: number
          updated_at: string | null
        }
        Insert: {
          ccn_id?: number | null
          chapter_id?: string | null
          city?: string | null
          country?: string | null
          created_at?: string | null
          id?: string
          membership_type: string
          province?: string | null
          rider_id: string
          season: number
          updated_at?: string | null
        }
        Update: {
          ccn_id?: number | null
          chapter_id?: string | null
          city?: string | null
          country?: string | null
          created_at?: string | null
          id?: string
          membership_type?: string
          province?: string | null
          rider_id?: string
          season?: number
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'rider_memberships_chapter_id_fkey'
            columns: ['chapter_id']
            isOneToOne: false
            referencedRelation: 'chapters'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'rider_memberships_rider_id_fkey'
            columns: ['rider_id']
            isOneToOne: false
            referencedRelation: 'public_riders'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'rider_memberships_rider_id_fkey'
            columns: ['rider_id']
            isOneToOne: false
            referencedRelation: 'riders'
            referencedColumns: ['id']
          },
        ]
      }
      rider_email_change_requests: {
        Row: {
          confirmed_at: string | null
          created_at: string
          expires_at: string
          id: string
          last_sent_at: string | null
          new_email: string
          previous_email: string
          rider_id: string
          source: string
          token: string
        }
        Insert: {
          confirmed_at?: string | null
          created_at?: string
          expires_at: string
          id?: string
          last_sent_at?: string | null
          new_email: string
          previous_email: string
          rider_id: string
          source?: string
          token?: string
        }
        Update: {
          confirmed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          last_sent_at?: string | null
          new_email?: string
          previous_email?: string
          rider_id?: string
          source?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: 'rider_email_change_requests_rider_id_fkey'
            columns: ['rider_id']
            isOneToOne: false
            referencedRelation: 'public_riders'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'rider_email_change_requests_rider_id_fkey'
            columns: ['rider_id']
            isOneToOne: false
            referencedRelation: 'riders'
            referencedColumns: ['id']
          },
        ]
      }
      rider_merges: {
        Row: {
          id: string
          merge_source: string
          merged_at: string | null
          previous_email: string | null
          previous_first_name: string | null
          previous_last_name: string | null
          rider_id: string
          submitted_email: string
          submitted_first_name: string
          submitted_last_name: string
        }
        Insert: {
          id?: string
          merge_source: string
          merged_at?: string | null
          previous_email?: string | null
          previous_first_name?: string | null
          previous_last_name?: string | null
          rider_id: string
          submitted_email: string
          submitted_first_name: string
          submitted_last_name: string
        }
        Update: {
          id?: string
          merge_source?: string
          merged_at?: string | null
          previous_email?: string | null
          previous_first_name?: string | null
          previous_last_name?: string | null
          rider_id?: string
          submitted_email?: string
          submitted_first_name?: string
          submitted_last_name?: string
        }
        Relationships: [
          {
            foreignKeyName: 'rider_merges_rider_id_fkey'
            columns: ['rider_id']
            isOneToOne: false
            referencedRelation: 'public_riders'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'rider_merges_rider_id_fkey'
            columns: ['rider_id']
            isOneToOne: false
            referencedRelation: 'riders'
            referencedColumns: ['id']
          },
        ]
      }
      riders: {
        Row: {
          birth_year: number | null
          ccn_id: number | null
          created_at: string | null
          email: string | null
          emergency_contact_name: string | null
          emergency_contact_phone: string | null
          first_name: string
          full_name: string | null
          gender: string | null
          hidden: boolean
          id: string
          last_name: string
          member_since: number | null
          phone: string | null
          rider_number: number | null
          slug: string
          updated_at: string | null
        }
        Insert: {
          birth_year?: number | null
          ccn_id?: number | null
          created_at?: string | null
          email?: string | null
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          first_name: string
          full_name?: string | null
          gender?: string | null
          hidden?: boolean
          id?: string
          last_name: string
          member_since?: number | null
          phone?: string | null
          rider_number?: number | null
          slug: string
          updated_at?: string | null
        }
        Update: {
          birth_year?: number | null
          ccn_id?: number | null
          created_at?: string | null
          email?: string | null
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          first_name?: string
          full_name?: string | null
          gender?: string | null
          hidden?: boolean
          id?: string
          last_name?: string
          member_since?: number | null
          phone?: string | null
          rider_number?: number | null
          slug?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      route_geometries: {
        Row: {
          fetched_at: string
          max_lat: number
          max_lng: number
          min_lat: number
          min_lng: number
          route_id: string
          segments: Json
          source_ref: string
          start_lat: number
          start_lng: number
          start_locality: string | null
        }
        Insert: {
          fetched_at?: string
          max_lat: number
          max_lng: number
          min_lat: number
          min_lng: number
          route_id: string
          segments: Json
          source_ref: string
          start_lat: number
          start_lng: number
          start_locality?: string | null
        }
        Update: {
          fetched_at?: string
          max_lat?: number
          max_lng?: number
          min_lat?: number
          min_lng?: number
          route_id?: string
          segments?: Json
          source_ref?: string
          start_lat?: number
          start_lng?: number
          start_locality?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'route_geometries_route_id_fkey'
            columns: ['route_id']
            isOneToOne: true
            referencedRelation: 'routes'
            referencedColumns: ['id']
          },
        ]
      }
      routes: {
        Row: {
          chapter_id: string | null
          collection: string | null
          created_at: string | null
          cue_sheet_url: string | null
          description: string | null
          distance_km: number | null
          id: string
          is_active: boolean
          name: string
          notes: string | null
          rwgps_collection_id: string | null
          rwgps_id: string | null
          slug: string
          updated_at: string | null
        }
        Insert: {
          chapter_id?: string | null
          collection?: string | null
          created_at?: string | null
          cue_sheet_url?: string | null
          description?: string | null
          distance_km?: number | null
          id?: string
          is_active?: boolean
          name: string
          notes?: string | null
          rwgps_collection_id?: string | null
          rwgps_id?: string | null
          slug: string
          updated_at?: string | null
        }
        Update: {
          chapter_id?: string | null
          collection?: string | null
          created_at?: string | null
          cue_sheet_url?: string | null
          description?: string | null
          distance_km?: number | null
          id?: string
          is_active?: boolean
          name?: string
          notes?: string | null
          rwgps_collection_id?: string | null
          rwgps_id?: string | null
          slug?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'routes_chapter_id_fkey'
            columns: ['chapter_id']
            isOneToOne: false
            referencedRelation: 'chapters'
            referencedColumns: ['id']
          },
        ]
      }
    }
    Views: {
      public_external_results: {
        Row: {
          distance_km: number | null
          event_name: string | null
          event_type: string | null
          finish_time: string | null
          id: string | null
          organizer: string | null
          region: string | null
          ride_date: string | null
          rider_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'external_results_rider_id_fkey'
            columns: ['rider_id']
            isOneToOne: false
            referencedRelation: 'public_riders'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'external_results_rider_id_fkey'
            columns: ['rider_id']
            isOneToOne: false
            referencedRelation: 'riders'
            referencedColumns: ['id']
          },
        ]
      }
      public_registrations: {
        Row: {
          cancelled_at: string | null
          event_id: string | null
          id: string | null
          is_team_captain: boolean | null
          registered_at: string | null
          share_registration: boolean | null
          status: string | null
          team_name: string | null
        }
        Insert: {
          cancelled_at?: string | null
          event_id?: string | null
          id?: string | null
          is_team_captain?: boolean | null
          registered_at?: string | null
          share_registration?: boolean | null
          status?: string | null
          team_name?: string | null
        }
        Update: {
          cancelled_at?: string | null
          event_id?: string | null
          id?: string | null
          is_team_captain?: boolean | null
          registered_at?: string | null
          share_registration?: boolean | null
          status?: string | null
          team_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'registrations_event_id_fkey'
            columns: ['event_id']
            isOneToOne: false
            referencedRelation: 'events'
            referencedColumns: ['id']
          },
        ]
      }
      public_results: {
        Row: {
          created_at: string | null
          distance_km: number | null
          event_id: string | null
          finish_time: string | null
          first_name: string | null
          id: string | null
          last_name: string | null
          note: string | null
          rider_slug: string | null
          season: number | null
          status: string | null
          team_name: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'results_event_id_fkey'
            columns: ['event_id']
            isOneToOne: false
            referencedRelation: 'events'
            referencedColumns: ['id']
          },
        ]
      }
      public_riders: {
        Row: {
          created_at: string | null
          first_name: string | null
          gender: string | null
          id: string | null
          last_name: string | null
          rider_number: number | null
          slug: string | null
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          first_name?: string | null
          gender?: string | null
          id?: string | null
          last_name?: string | null
          rider_number?: number | null
          slug?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          first_name?: string | null
          gender?: string | null
          id?: string | null
          last_name?: string | null
          rider_number?: number | null
          slug?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      results_chapter_seasons: {
        Row: {
          chapter_slug: string | null
          collection: string | null
          event_type: string | null
          is_pbp: boolean | null
          seasons: number[] | null
        }
        Relationships: []
      }
    }
    Functions: {
      finish_rider_merge: {
        Args: { p_target: string; p_sources: string[] }
        Returns: undefined
      }
      import_external_results: {
        Args: { p_rider_id: string; p_admin_id: string; p_source_url: string; p_rows: Json }
        Returns: {
          added: number
          updated: number
        }[]
      }
      get_award_recipients: {
        Args: { p_award_slug: string }
        Returns: {
          award_year: number
          rider_name: string
          rider_slug: string | null
        }[]
      }
      get_award_recipients_with_distance: {
        Args: { p_award_slug: string }
        Returns: {
          award_year: number
          rider_name: string
          rider_slug: string
          season_distance: number
        }[]
      }
      get_best_season_distances: {
        Args: { limit_count?: number }
        Returns: {
          rank: number
          rider_name: string
          rider_slug: string
          season: number
          value: number
        }[]
      }
      get_best_season_event_counts: {
        Args: { limit_count?: number }
        Returns: {
          rank: number
          rider_name: string
          rider_slug: string
          season: number
          value: number
        }[]
      }
      get_current_season_distances: {
        Args: { limit_count?: number; p_season: number }
        Returns: {
          rank: number
          rider_name: string
          rider_slug: string
          value: number
        }[]
      }
      get_current_season_event_counts: {
        Args: { limit_count?: number; p_season: number }
        Returns: {
          rank: number
          rider_name: string
          rider_slug: string
          value: number
        }[]
      }
      get_season_club_totals: {
        Args: { p_season: number }
        Returns: {
          distance_km: number
          events: number
          riders: number
          rides: number
          super_randonneurs: number
        }[]
      }
      get_distinct_event_seasons: {
        Args: never
        Returns: {
          season: number
        }[]
      }
      get_distinct_seasons: {
        Args: never
        Returns: {
          season: number
        }[]
      }
      get_event_rider_counts: {
        Args: { event_ids: string[] }
        Returns: {
          event_id: string
          rider_count: number
        }[]
      }
      get_granite_anvil_completion_counts: {
        Args: { limit_count?: number }
        Returns: {
          rank: number
          rider_name: string
          rider_slug: string
          value: number
        }[]
      }
      get_granite_anvil_fastest_times: {
        Args: { limit_count?: number }
        Returns: {
          event_date: string
          finish_time: string
          rank: number
          rider_name: string
          rider_slug: string
        }[]
      }
      get_pbp_completion_counts: {
        Args: { limit_count?: number }
        Returns: {
          rank: number
          rider_name: string
          rider_slug: string
          value: number
        }[]
      }
      get_pbp_fastest_times: {
        Args: { limit_count?: number }
        Returns: {
          event_date: string
          finish_time: string
          rank: number
          rider_name: string
          rider_slug: string
        }[]
      }
      get_registered_riders: {
        Args: { p_event_id: string }
        Returns: {
          first_name: string | null
          last_name: string | null
          share_registration: boolean
          slug: string | null
          team_name: string | null
          is_team_captain: boolean | null
        }[]
      }
      get_report_event_stats: {
        Args: { p_chapter_id?: string; p_season: number }
        Returns: {
          distance_bucket: string
          event_count: number
          total_riders: number
        }[]
      }
      get_report_membership_stats: {
        Args: { p_chapter_id?: string; p_season: number }
        Returns: {
          new_members: number
          prior_year_members: number
          returning_members: number
          total_members: number
        }[]
      }
      get_report_non_renewed_riders: {
        Args: { p_chapter_id?: string; p_season: number }
        Returns: {
          first_name: string
          last_name: string
          rider_id: string
        }[]
      }
      get_report_participation_stats: {
        Args: { p_chapter_id?: string; p_season: number }
        Returns: {
          total_dnf: number
          total_dns: number
          total_finishes: number
          total_km: number
          total_otl: number
          unique_riders: number
        }[]
      }
      get_report_top_riders: {
        Args: { p_chapter_id?: string; p_limit?: number; p_season: number }
        Returns: {
          events_finished: number
          first_name: string
          last_name: string
          rider_id: string
          total_km: number
        }[]
      }
      get_report_yoy_summary: {
        Args: { p_chapter_id?: string; p_season: number }
        Returns: {
          events: number
          members: number
          riders: number
          season: number
          total_km: number
        }[]
      }
      get_rider_active_seasons: {
        Args: { limit_count?: number }
        Returns: {
          rank: number
          rider_name: string
          rider_slug: string
          value: number
        }[]
      }
      get_rider_award_counts: {
        Args: { limit_count?: number; p_award_slug: string }
        Returns: {
          rank: number
          rider_name: string
          rider_slug: string
          value: number
        }[]
      }
      get_rider_completion_counts: {
        Args: { limit_count?: number }
        Returns: {
          rank: number
          rider_name: string
          rider_slug: string
          value: number
        }[]
      }
      get_rider_devil_week_counts: {
        Args: { limit_count?: number }
        Returns: {
          rank: number
          rider_name: string
          rider_slug: string
          value: number
        }[]
      }
      get_rider_distance_totals: {
        Args: { limit_count?: number }
        Returns: {
          rank: number
          rider_name: string
          rider_slug: string
          value: number
        }[]
      }
      get_rider_longest_streaks: {
        Args: { limit_count?: number; p_current_season: number }
        Returns: {
          rank: number
          rider_name: string
          rider_slug: string
          streak_end_season: number
          streak_length: number
          streak_start_season: number
        }[]
      }
      get_rider_permanent_counts: {
        Args: { limit_count?: number }
        Returns: {
          rank: number
          rider_name: string
          rider_slug: string
          value: number
        }[]
      }
      get_rider_sr_streaks: {
        Args: { limit_count?: number; p_current_season: number }
        Returns: {
          rank: number
          rider_name: string
          rider_slug: string
          streak_end_season: number
          streak_length: number
          streak_start_season: number
        }[]
      }
      get_riders_by_latest_chapter: {
        Args: {
          p_chapter_name: string
          p_limit?: number
          p_offset?: number
          p_search?: string
        }
        Returns: {
          rider_id: string
          total_count: number
        }[]
      }
      get_route_frequency_counts: {
        Args: { limit_count?: number }
        Returns: {
          chapter_name: string
          chapter_slug: string
          distance_km: number
          rank: number
          route_name: string
          route_slug: string
          value: number
        }[]
      }
      get_route_participant_counts: {
        Args: { limit_count?: number }
        Returns: {
          chapter_name: string
          chapter_slug: string
          distance_km: number
          rank: number
          route_name: string
          route_slug: string
          value: number
        }[]
      }
      get_season_event_counts: {
        Args: { limit_count?: number }
        Returns: {
          rank: number
          season: number
          value: number
        }[]
      }
      get_season_total_distances: {
        Args: { limit_count?: number }
        Returns: {
          rank: number
          season: number
          value: number
        }[]
      }
      get_season_unique_rider_counts: {
        Args: { limit_count?: number }
        Returns: {
          rank: number
          season: number
          value: number
        }[]
      }
      is_admin: { Args: never; Returns: boolean }
      is_chapter_admin: { Args: { check_chapter_id: string }; Returns: boolean }
      reconcile_devil_week_for_rider_season: {
        Args: { p_rider_id: string; p_season: number }
        Returns: undefined
      }
      reconcile_first_brevet_for_rider: {
        Args: { p_rider_id: string }
        Returns: undefined
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
