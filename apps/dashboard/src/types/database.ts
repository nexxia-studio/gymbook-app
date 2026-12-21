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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      activities: {
        Row: {
          active: boolean | null
          color: string | null
          created_at: string | null
          default_capacity: number
          default_level: string | null
          description: string | null
          duration_min: number
          gym_id: string
          hidden_in_planning: boolean
          icon: string | null
          id: string
          image_url: string | null
          is_free: boolean
          max_overbook: number
          name: string
          requires_coach: boolean
          requires_medical_check: boolean | null
          slug: string
          sort_order: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean | null
          color?: string | null
          created_at?: string | null
          default_capacity?: number
          default_level?: string | null
          description?: string | null
          duration_min?: number
          gym_id: string
          hidden_in_planning?: boolean
          icon?: string | null
          id?: string
          image_url?: string | null
          is_free?: boolean
          max_overbook?: number
          name: string
          requires_coach?: boolean
          requires_medical_check?: boolean | null
          slug: string
          sort_order?: number | null
          updated_at?: string | null
        }
        Update: {
          active?: boolean | null
          color?: string | null
          created_at?: string | null
          default_capacity?: number
          default_level?: string | null
          description?: string | null
          duration_min?: number
          gym_id?: string
          hidden_in_planning?: boolean
          icon?: string | null
          id?: string
          image_url?: string | null
          is_free?: boolean
          max_overbook?: number
          name?: string
          requires_coach?: boolean
          requires_medical_check?: boolean | null
          slug?: string
          sort_order?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activities_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_translations: {
        Row: {
          activity_id: string
          created_at: string | null
          description: string | null
          id: string
          language: string
          name: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          activity_id: string
          created_at?: string | null
          description?: string | null
          id?: string
          language: string
          name: string
          updated_at?: string | null
        }
        Update: {
          activity_id?: string
          created_at?: string | null
          description?: string | null
          id?: string
          language?: string
          name?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activity_translations_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_push_claims: {
        Row: {
          body_hash: string
          created_at: string
          gym_id: string
          id: string
          member_id: string
          sender_id: string
        }
        ComputedFields: never
        Insert: {
          body_hash: string
          created_at?: string
          gym_id: string
          id?: string
          member_id: string
          sender_id: string
        }
        Update: {
          body_hash?: string
          created_at?: string
          gym_id?: string
          id?: string
          member_id?: string
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_push_claims_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
        ]
      }
      app_version_policy: {
        Row: {
          bundle_id: string
          min_version: string
          platform: string
          store_url: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bundle_id: string
          min_version?: string
          platform: string
          store_url?: string | null
          updated_at?: string
        }
        Update: {
          bundle_id?: string
          min_version?: string
          platform?: string
          store_url?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string | null
          gym_id: string | null
          id: string
          ip_address: unknown
          new_data: Json | null
          old_data: Json | null
          resource: string
          resource_id: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string | null
          gym_id?: string | null
          id?: string
          ip_address?: unknown
          new_data?: Json | null
          old_data?: Json | null
          resource: string
          resource_id?: string | null
          user_agent?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string | null
          gym_id?: string | null
          id?: string
          ip_address?: unknown
          new_data?: Json | null
          old_data?: Json | null
          resource?: string
          resource_id?: string | null
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_logs_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
        ]
      }
      bookings: {
        Row: {
          booked_at: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          checked_in_at: string | null
          checked_in_method: string | null
          credit_refunded_at: string | null
          debited_credit_id: string | null
          gym_id: string
          id: string
          idempotency_key: string | null
          is_late_cancel: boolean | null
          member_id: string
          promoted_from_waitlist_at: string | null
          reminder_24h_sent_at: string | null
          reminder_2h_sent_at: string | null
          slot_id: string
          status: string | null
          subscription_id: string | null
          updated_at: string | null
          waitlist_confirmation_deadline: string | null
          waitlist_notified_at: string | null
          waitlist_position: number | null
        }
        ComputedFields: never
        Insert: {
          booked_at?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          checked_in_at?: string | null
          checked_in_method?: string | null
          credit_refunded_at?: string | null
          debited_credit_id?: string | null
          gym_id: string
          id?: string
          idempotency_key?: string | null
          is_late_cancel?: boolean | null
          member_id: string
          promoted_from_waitlist_at?: string | null
          reminder_24h_sent_at?: string | null
          reminder_2h_sent_at?: string | null
          slot_id: string
          status?: string | null
          subscription_id?: string | null
          updated_at?: string | null
          waitlist_confirmation_deadline?: string | null
          waitlist_notified_at?: string | null
          waitlist_position?: number | null
        }
        Update: {
          booked_at?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          checked_in_at?: string | null
          checked_in_method?: string | null
          credit_refunded_at?: string | null
          debited_credit_id?: string | null
          gym_id?: string
          id?: string
          idempotency_key?: string | null
          is_late_cancel?: boolean | null
          member_id?: string
          promoted_from_waitlist_at?: string | null
          reminder_24h_sent_at?: string | null
          reminder_2h_sent_at?: string | null
          slot_id?: string
          status?: string | null
          subscription_id?: string | null
          updated_at?: string | null
          waitlist_confirmation_deadline?: string | null
          waitlist_notified_at?: string | null
          waitlist_position?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "bookings_debited_credit_id_fkey"
            columns: ["debited_credit_id"]
            isOneToOne: false
            referencedRelation: "member_credits"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_slot_id_fkey"
            columns: ["slot_id"]
            isOneToOne: false
            referencedRelation: "time_slots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "member_subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      coach_sites: {
        Row: {
          coach_id: string
          site_id: string
        }
        ComputedFields: never
        Insert: {
          coach_id: string
          site_id: string
        }
        Update: {
          coach_id?: string
          site_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coach_sites_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "coaches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_sites_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "gym_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      coaches: {
        Row: {
          active: boolean | null
          bio: string | null
          created_at: string | null
          gym_id: string
          id: string
          name: string
          photo_url: string | null
          profile_id: string | null
          sort_order: number | null
          specialties: string[] | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean | null
          bio?: string | null
          created_at?: string | null
          gym_id: string
          id?: string
          name: string
          photo_url?: string | null
          profile_id?: string | null
          sort_order?: number | null
          specialties?: string[] | null
          updated_at?: string | null
        }
        Update: {
          active?: boolean | null
          bio?: string | null
          created_at?: string | null
          gym_id?: string
          id?: string
          name?: string
          photo_url?: string | null
          profile_id?: string | null
          sort_order?: number | null
          specialties?: string[] | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "coaches_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coaches_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      consent_history: {
        Row: {
          consent_type: string
          created_at: string | null
          granted: boolean
          id: string
          ip_address: unknown
          user_agent: string | null
          user_id: string
          version: string
        }
        ComputedFields: never
        Insert: {
          consent_type: string
          created_at?: string | null
          granted: boolean
          id?: string
          ip_address?: unknown
          user_agent?: string | null
          user_id: string
          version: string
        }
        Update: {
          consent_type?: string
          created_at?: string | null
          granted?: boolean
          id?: string
          ip_address?: unknown
          user_agent?: string | null
          user_id?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "consent_history_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      credit_adjustments: {
        Row: {
          applied_delta: number
          created_at: string | null
          delta: number
          granted_by: string
          gym_id: string
          id: string
          member_id: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          applied_delta: number
          created_at?: string | null
          delta: number
          granted_by: string
          gym_id: string
          id?: string
          member_id: string
          reason: string
        }
        Update: {
          applied_delta?: number
          created_at?: string | null
          delta?: number
          granted_by?: string
          gym_id?: string
          id?: string
          member_id?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "credit_adjustments_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "credit_adjustments_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "credit_adjustments_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      favorites: {
        Row: {
          activity_id: string
          added_at: string
          day_of_week: number
          gym_id: string
          id: string
          local_time: string
          member_id: string
        }
        ComputedFields: never
        Insert: {
          activity_id: string
          added_at?: string
          day_of_week: number
          gym_id: string
          id?: string
          local_time: string
          member_id: string
        }
        Update: {
          activity_id?: string
          added_at?: string
          day_of_week?: number
          gym_id?: string
          id?: string
          local_time?: string
          member_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "favorites_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "favorites_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "favorites_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      gdpr_requests: {
        Row: {
          completed_at: string | null
          created_at: string | null
          export_expires_at: string | null
          export_url: string | null
          gym_id: string | null
          id: string
          must_complete_by: string | null
          reason: string | null
          rejection_reason: string | null
          request_type: string
          status: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string | null
          export_expires_at?: string | null
          export_url?: string | null
          gym_id?: string | null
          id?: string
          must_complete_by?: string | null
          reason?: string | null
          rejection_reason?: string | null
          request_type: string
          status?: string | null
          user_id: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string | null
          export_expires_at?: string | null
          export_url?: string | null
          gym_id?: string | null
          id?: string
          must_complete_by?: string | null
          reason?: string | null
          rejection_reason?: string | null
          request_type?: string
          status?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "gdpr_requests_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gdpr_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      gym_admin_actions: {
        Row: {
          action_type: string
          admin_id: string
          created_at: string | null
          gym_id: string
          id: string
          metadata: Json | null
          reason: string | null
          target_id: string
        }
        ComputedFields: never
        Insert: {
          action_type: string
          admin_id: string
          created_at?: string | null
          gym_id: string
          id?: string
          metadata?: Json | null
          reason?: string | null
          target_id: string
        }
        Update: {
          action_type?: string
          admin_id?: string
          created_at?: string | null
          gym_id?: string
          id?: string
          metadata?: Json | null
          reason?: string | null
          target_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "gym_admin_actions_admin_id_fkey"
            columns: ["admin_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gym_admin_actions_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gym_admin_actions_target_id_fkey"
            columns: ["target_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      gym_communication_recipients: {
        Row: {
          communication_id: string
          email_sent: boolean | null
          id: string
          member_id: string
          push_sent: boolean | null
          sent_at: string | null
        }
        ComputedFields: never
        Insert: {
          communication_id: string
          email_sent?: boolean | null
          id?: string
          member_id: string
          push_sent?: boolean | null
          sent_at?: string | null
        }
        Update: {
          communication_id?: string
          email_sent?: boolean | null
          id?: string
          member_id?: string
          push_sent?: boolean | null
          sent_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gym_communication_recipients_communication_id_fkey"
            columns: ["communication_id"]
            isOneToOne: false
            referencedRelation: "gym_communications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gym_communication_recipients_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      gym_communications: {
        Row: {
          body: string
          created_at: string | null
          created_by: string
          gym_id: string
          id: string
          recipient_count: number | null
          segment: string
          send_email: boolean
          send_push: boolean
          sent_at: string | null
          status: string
          template: string
          title: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string | null
          created_by: string
          gym_id: string
          id?: string
          recipient_count?: number | null
          segment?: string
          send_email?: boolean
          send_push?: boolean
          sent_at?: string | null
          status?: string
          template?: string
          title: string
          updated_at?: string | null
        }
        Update: {
          body?: string
          created_at?: string | null
          created_by?: string
          gym_id?: string
          id?: string
          recipient_count?: number | null
          segment?: string
          send_email?: boolean
          send_push?: boolean
          sent_at?: string | null
          status?: string
          template?: string
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gym_communications_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gym_communications_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
        ]
      }
      gym_mollie_connections: {
        Row: {
          access_token_vault_id: string | null
          connected_at: string | null
          expires_at: string | null
          gym_id: string
          id: string
          last_refreshed_at: string | null
          mollie_account_id: string | null
          mollie_account_name: string | null
          mollie_profile_id: string | null
          refresh_token_vault_id: string | null
          scope: string[] | null
          status: string | null
        }
        ComputedFields: never
        Insert: {
          access_token_vault_id?: string | null
          connected_at?: string | null
          expires_at?: string | null
          gym_id: string
          id?: string
          last_refreshed_at?: string | null
          mollie_account_id?: string | null
          mollie_account_name?: string | null
          mollie_profile_id?: string | null
          refresh_token_vault_id?: string | null
          scope?: string[] | null
          status?: string | null
        }
        Update: {
          access_token_vault_id?: string | null
          connected_at?: string | null
          expires_at?: string | null
          gym_id?: string
          id?: string
          last_refreshed_at?: string | null
          mollie_account_id?: string | null
          mollie_account_name?: string | null
          mollie_profile_id?: string | null
          refresh_token_vault_id?: string | null
          scope?: string[] | null
          status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gym_mollie_connections_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: true
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
        ]
      }
      gym_plan_translations: {
        Row: {
          created_at: string | null
          description: string | null
          features: string[] | null
          id: string
          language: string
          name: string
          plan_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          description?: string | null
          features?: string[] | null
          id?: string
          language: string
          name: string
          plan_id: string
        }
        Update: {
          created_at?: string | null
          description?: string | null
          features?: string[] | null
          id?: string
          language?: string
          name?: string
          plan_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "gym_plan_translations_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "gym_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      gym_plans: {
        Row: {
          active: boolean | null
          billing_type: string | null
          created_at: string | null
          credit_count: number | null
          currency: string | null
          description: string | null
          duration_months: number | null
          features: string[] | null
          gym_id: string
          id: string
          is_popular: boolean | null
          name: string
          once_per_member: boolean
          price_cents: number
          site_access: string | null
          sort_order: number | null
          type: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean | null
          billing_type?: string | null
          created_at?: string | null
          credit_count?: number | null
          currency?: string | null
          description?: string | null
          duration_months?: number | null
          features?: string[] | null
          gym_id: string
          id?: string
          is_popular?: boolean | null
          name: string
          once_per_member?: boolean
          price_cents: number
          site_access?: string | null
          sort_order?: number | null
          type: string
          updated_at?: string | null
        }
        Update: {
          active?: boolean | null
          billing_type?: string | null
          created_at?: string | null
          credit_count?: number | null
          currency?: string | null
          description?: string | null
          duration_months?: number | null
          features?: string[] | null
          gym_id?: string
          id?: string
          is_popular?: boolean | null
          name?: string
          once_per_member?: boolean
          price_cents?: number
          site_access?: string | null
          sort_order?: number | null
          type?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gym_plans_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
        ]
      }
      gym_sites: {
        Row: {
          active: boolean | null
          address: string
          city: string
          country: string | null
          created_at: string | null
          email: string | null
          gym_id: string
          id: string
          is_main_site: boolean | null
          latitude: number | null
          longitude: number | null
          name: string
          phone: string | null
          postal_code: string | null
          slug: string
          sort_order: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean | null
          address: string
          city: string
          country?: string | null
          created_at?: string | null
          email?: string | null
          gym_id: string
          id?: string
          is_main_site?: boolean | null
          latitude?: number | null
          longitude?: number | null
          name: string
          phone?: string | null
          postal_code?: string | null
          slug: string
          sort_order?: number | null
          updated_at?: string | null
        }
        Update: {
          active?: boolean | null
          address?: string
          city?: string
          country?: string | null
          created_at?: string | null
          email?: string | null
          gym_id?: string
          id?: string
          is_main_site?: boolean | null
          latitude?: number | null
          longitude?: number | null
          name?: string
          phone?: string | null
          postal_code?: string | null
          slug?: string
          sort_order?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gym_sites_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
        ]
      }
      gym_staff: {
        Row: {
          created_at: string
          created_by: string | null
          gym_id: string
          id: string
          revoked_at: string | null
          revoked_by: string | null
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          gym_id: string
          id?: string
          revoked_at?: string | null
          revoked_by?: string | null
          role: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          gym_id?: string
          id?: string
          revoked_at?: string | null
          revoked_by?: string | null
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "gym_staff_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gym_staff_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gym_staff_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gym_staff_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      gym_transactions: {
        Row: {
          amount_cents: number
          created_at: string | null
          currency: string | null
          description: string | null
          gym_id: string
          id: string
          idempotency_key: string | null
          invoice_number: string | null
          member_id: string | null
          mollie_order_id: string | null
          mollie_payment_id: string | null
          paid_at: string | null
          payment_method: string | null
          refunded_at: string | null
          status: string | null
          subscription_id: string | null
          total_cents: number
          vat_cents: number | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string | null
          currency?: string | null
          description?: string | null
          gym_id: string
          id?: string
          idempotency_key?: string | null
          invoice_number?: string | null
          member_id?: string | null
          mollie_order_id?: string | null
          mollie_payment_id?: string | null
          paid_at?: string | null
          payment_method?: string | null
          refunded_at?: string | null
          status?: string | null
          subscription_id?: string | null
          total_cents: number
          vat_cents?: number | null
        }
        Update: {
          amount_cents?: number
          created_at?: string | null
          currency?: string | null
          description?: string | null
          gym_id?: string
          id?: string
          idempotency_key?: string | null
          invoice_number?: string | null
          member_id?: string | null
          mollie_order_id?: string | null
          mollie_payment_id?: string | null
          paid_at?: string | null
          payment_method?: string | null
          refunded_at?: string | null
          status?: string | null
          subscription_id?: string | null
          total_cents?: number
          vat_cents?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "gym_transactions_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gym_transactions_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gym_transactions_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "member_subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      impersonation_logs: {
        Row: {
          ended_at: string | null
          id: string
          ip_address: unknown
          reason: string
          started_at: string | null
          super_admin_id: string
          target_gym_id: string | null
          target_user_id: string
        }
        ComputedFields: never
        Insert: {
          ended_at?: string | null
          id?: string
          ip_address?: unknown
          reason: string
          started_at?: string | null
          super_admin_id: string
          target_gym_id?: string | null
          target_user_id: string
        }
        Update: {
          ended_at?: string | null
          id?: string
          ip_address?: unknown
          reason?: string
          started_at?: string | null
          super_admin_id?: string
          target_gym_id?: string | null
          target_user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "impersonation_logs_super_admin_id_fkey"
            columns: ["super_admin_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "impersonation_logs_target_gym_id_fkey"
            columns: ["target_gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "impersonation_logs_target_user_id_fkey"
            columns: ["target_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      login_attempts: {
        Row: {
          created_at: string | null
          email: string | null
          failure_reason: string | null
          id: string
          ip_address: unknown
          success: boolean | null
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          email?: string | null
          failure_reason?: string | null
          id?: string
          ip_address?: unknown
          success?: boolean | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          email?: string | null
          failure_reason?: string | null
          id?: string
          ip_address?: unknown
          success?: boolean | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "login_attempts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      medical_notes: {
        Row: {
          certificate_expires_at: string | null
          certificate_url: string | null
          conditions_encrypted: string | null
          created_at: string | null
          encrypted_at: string | null
          encrypted_by: string | null
          gym_id: string
          has_medical_certificate: boolean | null
          id: string
          member_id: string
          notes_encrypted: string | null
          restricted_activities: string[] | null
          reviewed_at: string | null
          reviewed_by: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          certificate_expires_at?: string | null
          certificate_url?: string | null
          conditions_encrypted?: string | null
          created_at?: string | null
          encrypted_at?: string | null
          encrypted_by?: string | null
          gym_id: string
          has_medical_certificate?: boolean | null
          id?: string
          member_id: string
          notes_encrypted?: string | null
          restricted_activities?: string[] | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          updated_at?: string | null
        }
        Update: {
          certificate_expires_at?: string | null
          certificate_url?: string | null
          conditions_encrypted?: string | null
          created_at?: string | null
          encrypted_at?: string | null
          encrypted_by?: string | null
          gym_id?: string
          has_medical_certificate?: boolean | null
          id?: string
          member_id?: string
          notes_encrypted?: string | null
          restricted_activities?: string[] | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "medical_notes_encrypted_by_fkey"
            columns: ["encrypted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "medical_notes_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "medical_notes_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "medical_notes_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      member_credits: {
        Row: {
          created_at: string | null
          credits_remaining: number | null
          credits_total: number
          credits_used: number
          expires_at: string | null
          gym_id: string
          id: string
          member_id: string
          plan_id: string | null
          updated_at: string | null
          gym_plans: {
            active: boolean | null
            billing_type: string | null
            created_at: string | null
            credit_count: number | null
            currency: string | null
            description: string | null
            duration_months: number | null
            features: string[] | null
            gym_id: string
            id: string
            is_popular: boolean | null
            name: string
            once_per_member: boolean
            price_cents: number
            site_access: string | null
            sort_order: number | null
            type: string
            updated_at: string | null
          } | null
        }
        ComputedFields: "gym_plans"
        Insert: {
          created_at?: string | null
          credits_remaining?: never
          credits_total?: number
          credits_used?: number
          expires_at?: string | null
          gym_id: string
          id?: string
          member_id: string
          plan_id?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          credits_remaining?: never
          credits_total?: number
          credits_used?: number
          expires_at?: string | null
          gym_id?: string
          id?: string
          member_id?: string
          plan_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "member_credits_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_credits_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      member_gyms: {
        Row: {
          gym_id: string
          joined_at: string
          member_id: string
        }
        ComputedFields: never
        Insert: {
          gym_id: string
          joined_at?: string
          member_id: string
        }
        Update: {
          gym_id?: string
          joined_at?: string
          member_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_gyms_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_gyms_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      member_subscriptions: {
        Row: {
          amount: number | null
          auto_renew: boolean | null
          cancellation_reason: string | null
          cancelled_at: string | null
          created_at: string | null
          credits_remaining: number | null
          credits_total: number | null
          ends_at: string | null
          gym_id: string
          id: string
          last_failed_payment_id: string | null
          max_payments: number | null
          member_id: string
          mollie_customer_id: string | null
          mollie_subscription_id: string | null
          next_payment_at: string | null
          pause_resumes_at: string | null
          paused_at: string | null
          payment_failed_at: string | null
          payment_failed_count: number
          payment_suspended_at: string | null
          payments_count: number | null
          plan_code: string | null
          plan_id: string | null
          plan_name: string | null
          prenotification_sent_at: string | null
          reminder_14d_sent_at: string | null
          reminder_3d_sent_at: string | null
          site_id: string | null
          source_payment_id: string | null
          starts_at: string
          status: string | null
          suspended_until: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          auto_renew?: boolean | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          created_at?: string | null
          credits_remaining?: number | null
          credits_total?: number | null
          ends_at?: string | null
          gym_id: string
          id?: string
          last_failed_payment_id?: string | null
          max_payments?: number | null
          member_id: string
          mollie_customer_id?: string | null
          mollie_subscription_id?: string | null
          next_payment_at?: string | null
          pause_resumes_at?: string | null
          paused_at?: string | null
          payment_failed_at?: string | null
          payment_failed_count?: number
          payment_suspended_at?: string | null
          payments_count?: number | null
          plan_code?: string | null
          plan_id?: string | null
          plan_name?: string | null
          prenotification_sent_at?: string | null
          reminder_14d_sent_at?: string | null
          reminder_3d_sent_at?: string | null
          site_id?: string | null
          source_payment_id?: string | null
          starts_at: string
          status?: string | null
          suspended_until?: string | null
          updated_at?: string | null
        }
        Update: {
          amount?: number | null
          auto_renew?: boolean | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          created_at?: string | null
          credits_remaining?: number | null
          credits_total?: number | null
          ends_at?: string | null
          gym_id?: string
          id?: string
          last_failed_payment_id?: string | null
          max_payments?: number | null
          member_id?: string
          mollie_customer_id?: string | null
          mollie_subscription_id?: string | null
          next_payment_at?: string | null
          pause_resumes_at?: string | null
          paused_at?: string | null
          payment_failed_at?: string | null
          payment_failed_count?: number
          payment_suspended_at?: string | null
          payments_count?: number | null
          plan_code?: string | null
          plan_id?: string | null
          plan_name?: string | null
          prenotification_sent_at?: string | null
          reminder_14d_sent_at?: string | null
          reminder_3d_sent_at?: string | null
          site_id?: string | null
          source_payment_id?: string | null
          starts_at?: string
          status?: string | null
          suspended_until?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "member_subscriptions_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_subscriptions_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_subscriptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "gym_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_subscriptions_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "gym_sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_subscriptions_source_payment_id_fkey"
            columns: ["source_payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      mollie_connections: {
        Row: {
          access_token: string
          connected_at: string | null
          expires_at: string | null
          gym_admin_id: string
          gym_id: string
          id: string
          is_test_mode: boolean | null
          mollie_profile_id: string | null
          mollie_profile_name: string | null
          refresh_token: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          access_token: string
          connected_at?: string | null
          expires_at?: string | null
          gym_admin_id: string
          gym_id: string
          id?: string
          is_test_mode?: boolean | null
          mollie_profile_id?: string | null
          mollie_profile_name?: string | null
          refresh_token?: string | null
          updated_at?: string | null
        }
        Update: {
          access_token?: string
          connected_at?: string | null
          expires_at?: string | null
          gym_admin_id?: string
          gym_id?: string
          id?: string
          is_test_mode?: boolean | null
          mollie_profile_id?: string | null
          mollie_profile_name?: string | null
          refresh_token?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mollie_connections_gym_admin_id_fkey"
            columns: ["gym_admin_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mollie_connections_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: true
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
        ]
      }
      mollie_customers: {
        Row: {
          created_at: string | null
          gym_id: string
          has_valid_mandate: boolean | null
          id: string
          member_id: string
          mollie_customer_id: string
          mollie_mandate_id: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          gym_id: string
          has_valid_mandate?: boolean | null
          id?: string
          member_id: string
          mollie_customer_id: string
          mollie_mandate_id?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          gym_id?: string
          has_valid_mandate?: boolean | null
          id?: string
          member_id?: string
          mollie_customer_id?: string
          mollie_mandate_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mollie_customers_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mollie_customers_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      mollie_oauth_states: {
        Row: {
          created_at: string | null
          expires_at: string
          gym_admin_id: string
          id: string
          state: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          expires_at: string
          gym_admin_id: string
          id?: string
          state: string
        }
        Update: {
          created_at?: string | null
          expires_at?: string
          gym_admin_id?: string
          id?: string
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "mollie_oauth_states_gym_admin_id_fkey"
            columns: ["gym_admin_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      nexxia_features: {
        Row: {
          config: Json | null
          enabled: boolean | null
          feature: string
          gym_id: string
          id: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          config?: Json | null
          enabled?: boolean | null
          feature: string
          gym_id: string
          id?: string
          updated_at?: string | null
        }
        Update: {
          config?: Json | null
          enabled?: boolean | null
          feature?: string
          gym_id?: string
          id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexxia_features_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
        ]
      }
      nexxia_gyms: {
        Row: {
          address: string | null
          booking_horizon_days: number
          city: string | null
          commercial_name: string | null
          commission_cb_rate_override: number | null
          commission_sepa_rate_override: number | null
          company_name: string | null
          country: string | null
          created_at: string | null
          currency: string | null
          dedicated_app_gym: boolean
          default_language: string | null
          deleted_at: string | null
          dpo_email: string | null
          dpo_name: string | null
          email: string | null
          id: string
          legal_address: string | null
          legal_city: string | null
          legal_form: string | null
          legal_name: string | null
          legal_postal_code: string | null
          logo_url: string | null
          max_active_bookings: number | null
          mollie_profile_id: string | null
          mollie_vault_secret_id: string | null
          name: string
          onboarding_completed: boolean | null
          onboarding_step: number | null
          opening_hours: Json | null
          phone: string | null
          plan: string | null
          postal_code: string | null
          primary_color: string | null
          secondary_color: string | null
          short_name: string | null
          slug: string
          status: string | null
          subdomain: string | null
          supported_languages: string[] | null
          timezone: string | null
          trial_ends_at: string | null
          trial_reminder_j0_sent_at: string | null
          trial_reminder_j3_sent_at: string | null
          trial_reminder_j7_sent_at: string | null
          trial_started_at: string | null
          updated_at: string | null
          vat_exempt: boolean
          vat_exempt_mention: string | null
          vat_number: string | null
          vat_rate: number
          waitlist_confirmation_minutes: number
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          booking_horizon_days?: number
          city?: string | null
          commercial_name?: string | null
          commission_cb_rate_override?: number | null
          commission_sepa_rate_override?: number | null
          company_name?: string | null
          country?: string | null
          created_at?: string | null
          currency?: string | null
          dedicated_app_gym?: boolean
          default_language?: string | null
          deleted_at?: string | null
          dpo_email?: string | null
          dpo_name?: string | null
          email?: string | null
          id?: string
          legal_address?: string | null
          legal_city?: string | null
          legal_form?: string | null
          legal_name?: string | null
          legal_postal_code?: string | null
          logo_url?: string | null
          max_active_bookings?: number | null
          mollie_profile_id?: string | null
          mollie_vault_secret_id?: string | null
          name: string
          onboarding_completed?: boolean | null
          onboarding_step?: number | null
          opening_hours?: Json | null
          phone?: string | null
          plan?: string | null
          postal_code?: string | null
          primary_color?: string | null
          secondary_color?: string | null
          short_name?: string | null
          slug: string
          status?: string | null
          subdomain?: string | null
          supported_languages?: string[] | null
          timezone?: string | null
          trial_ends_at?: string | null
          trial_reminder_j0_sent_at?: string | null
          trial_reminder_j3_sent_at?: string | null
          trial_reminder_j7_sent_at?: string | null
          trial_started_at?: string | null
          updated_at?: string | null
          vat_exempt?: boolean
          vat_exempt_mention?: string | null
          vat_number?: string | null
          vat_rate?: number
          waitlist_confirmation_minutes?: number
        }
        Update: {
          address?: string | null
          booking_horizon_days?: number
          city?: string | null
          commercial_name?: string | null
          commission_cb_rate_override?: number | null
          commission_sepa_rate_override?: number | null
          company_name?: string | null
          country?: string | null
          created_at?: string | null
          currency?: string | null
          dedicated_app_gym?: boolean
          default_language?: string | null
          deleted_at?: string | null
          dpo_email?: string | null
          dpo_name?: string | null
          email?: string | null
          id?: string
          legal_address?: string | null
          legal_city?: string | null
          legal_form?: string | null
          legal_name?: string | null
          legal_postal_code?: string | null
          logo_url?: string | null
          max_active_bookings?: number | null
          mollie_profile_id?: string | null
          mollie_vault_secret_id?: string | null
          name?: string
          onboarding_completed?: boolean | null
          onboarding_step?: number | null
          opening_hours?: Json | null
          phone?: string | null
          plan?: string | null
          postal_code?: string | null
          primary_color?: string | null
          secondary_color?: string | null
          short_name?: string | null
          slug?: string
          status?: string | null
          subdomain?: string | null
          supported_languages?: string[] | null
          timezone?: string | null
          trial_ends_at?: string | null
          trial_reminder_j0_sent_at?: string | null
          trial_reminder_j3_sent_at?: string | null
          trial_reminder_j7_sent_at?: string | null
          trial_started_at?: string | null
          updated_at?: string | null
          vat_exempt?: boolean
          vat_exempt_mention?: string | null
          vat_number?: string | null
          vat_rate?: number
          waitlist_confirmation_minutes?: number
        }
        Relationships: []
      }
      nexxia_invoices: {
        Row: {
          amount_cents: number
          created_at: string | null
          currency: string | null
          due_at: string | null
          gym_id: string
          id: string
          invoice_number: string
          mollie_payment_id: string | null
          paid_at: string | null
          pdf_url: string | null
          status: string | null
          subscription_id: string | null
          total_cents: number
          vat_cents: number | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string | null
          currency?: string | null
          due_at?: string | null
          gym_id: string
          id?: string
          invoice_number: string
          mollie_payment_id?: string | null
          paid_at?: string | null
          pdf_url?: string | null
          status?: string | null
          subscription_id?: string | null
          total_cents: number
          vat_cents?: number | null
        }
        Update: {
          amount_cents?: number
          created_at?: string | null
          currency?: string | null
          due_at?: string | null
          gym_id?: string
          id?: string
          invoice_number?: string
          mollie_payment_id?: string | null
          paid_at?: string | null
          pdf_url?: string | null
          status?: string | null
          subscription_id?: string | null
          total_cents?: number
          vat_cents?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "nexxia_invoices_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nexxia_invoices_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "nexxia_subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      nexxia_plan_limits: {
        Row: {
          analytics_enabled: boolean | null
          android_app_enabled: boolean | null
          api_access_enabled: boolean | null
          commission_cb_rate: number
          commission_sepa_rate: number
          created_at: string | null
          custom_domain: boolean | null
          export_enabled: boolean | null
          id: string
          ios_app_enabled: boolean | null
          max_admins: number | null
          max_members: number | null
          max_sites: number | null
          max_slots_per_month: number | null
          multi_site_enabled: boolean | null
          notifications_enabled: boolean | null
          payments_enabled: boolean | null
          plan: string
          price_cents: number | null
          price_yearly_cents: number
          qr_checkin_enabled: boolean | null
          trial_days: number | null
        }
        ComputedFields: never
        Insert: {
          analytics_enabled?: boolean | null
          android_app_enabled?: boolean | null
          api_access_enabled?: boolean | null
          commission_cb_rate?: number
          commission_sepa_rate?: number
          created_at?: string | null
          custom_domain?: boolean | null
          export_enabled?: boolean | null
          id?: string
          ios_app_enabled?: boolean | null
          max_admins?: number | null
          max_members?: number | null
          max_sites?: number | null
          max_slots_per_month?: number | null
          multi_site_enabled?: boolean | null
          notifications_enabled?: boolean | null
          payments_enabled?: boolean | null
          plan: string
          price_cents?: number | null
          price_yearly_cents?: number
          qr_checkin_enabled?: boolean | null
          trial_days?: number | null
        }
        Update: {
          analytics_enabled?: boolean | null
          android_app_enabled?: boolean | null
          api_access_enabled?: boolean | null
          commission_cb_rate?: number
          commission_sepa_rate?: number
          created_at?: string | null
          custom_domain?: boolean | null
          export_enabled?: boolean | null
          id?: string
          ios_app_enabled?: boolean | null
          max_admins?: number | null
          max_members?: number | null
          max_sites?: number | null
          max_slots_per_month?: number | null
          multi_site_enabled?: boolean | null
          notifications_enabled?: boolean | null
          payments_enabled?: boolean | null
          plan?: string
          price_cents?: number | null
          price_yearly_cents?: number
          qr_checkin_enabled?: boolean | null
          trial_days?: number | null
        }
        Relationships: []
      }
      nexxia_subscriptions: {
        Row: {
          amount_cents: number
          billing_cycle: string | null
          cancellation_reason: string | null
          cancelled_at: string | null
          commitment_ends_at: string | null
          commitment_months: number | null
          created_at: string | null
          currency: string | null
          current_period_end: string | null
          current_period_start: string | null
          gym_id: string
          id: string
          mollie_customer_id: string | null
          mollie_subscription_id: string | null
          plan: string
          status: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          billing_cycle?: string | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          commitment_ends_at?: string | null
          commitment_months?: number | null
          created_at?: string | null
          currency?: string | null
          current_period_end?: string | null
          current_period_start?: string | null
          gym_id: string
          id?: string
          mollie_customer_id?: string | null
          mollie_subscription_id?: string | null
          plan: string
          status?: string | null
          updated_at?: string | null
        }
        Update: {
          amount_cents?: number
          billing_cycle?: string | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          commitment_ends_at?: string | null
          commitment_months?: number | null
          created_at?: string | null
          currency?: string | null
          current_period_end?: string | null
          current_period_start?: string | null
          gym_id?: string
          id?: string
          mollie_customer_id?: string | null
          mollie_subscription_id?: string | null
          plan?: string
          status?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nexxia_subscriptions_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
        ]
      }
      noshow_rules: {
        Row: {
          active: boolean | null
          created_at: string | null
          escalated_suspension_hours: number | null
          gym_id: string
          id: string
          late_cancel_hours: number | null
          reset_after_days: number | null
          suspension_at: number | null
          suspension_hours: number | null
          updated_at: string | null
          warning_1_at: number | null
          warning_2_at: number | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean | null
          created_at?: string | null
          escalated_suspension_hours?: number | null
          gym_id: string
          id?: string
          late_cancel_hours?: number | null
          reset_after_days?: number | null
          suspension_at?: number | null
          suspension_hours?: number | null
          updated_at?: string | null
          warning_1_at?: number | null
          warning_2_at?: number | null
        }
        Update: {
          active?: boolean | null
          created_at?: string | null
          escalated_suspension_hours?: number | null
          gym_id?: string
          id?: string
          late_cancel_hours?: number | null
          reset_after_days?: number | null
          suspension_at?: number | null
          suspension_hours?: number | null
          updated_at?: string | null
          warning_1_at?: number | null
          warning_2_at?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "noshow_rules_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: true
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string
          created_at: string | null
          data: Json | null
          email_sent: boolean | null
          gym_id: string
          id: string
          member_id: string
          push_sent: boolean | null
          read: boolean | null
          read_at: string | null
          sent_at: string | null
          title: string
          type: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string | null
          data?: Json | null
          email_sent?: boolean | null
          gym_id: string
          id?: string
          member_id: string
          push_sent?: boolean | null
          read?: boolean | null
          read_at?: string | null
          sent_at?: string | null
          title: string
          type: string
        }
        Update: {
          body?: string
          created_at?: string | null
          data?: Json | null
          email_sent?: boolean | null
          gym_id?: string
          id?: string
          member_id?: string
          push_sent?: boolean | null
          read?: boolean | null
          read_at?: string | null
          sent_at?: string | null
          title?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      oauth_states: {
        Row: {
          created_at: string | null
          expires_at: string
          gym_id: string
          id: string
          state: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          expires_at: string
          gym_id: string
          id?: string
          state: string
        }
        Update: {
          created_at?: string | null
          expires_at?: string
          gym_id?: string
          id?: string
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "oauth_states_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          checkout_url: string | null
          created_at: string | null
          credits_granted: number | null
          currency: string
          early_performance_consent_version: string | null
          early_performance_requested_at: string | null
          expires_at: string | null
          gym_id: string
          id: string
          invoice_number: string | null
          member_id: string
          mollie_payment_id: string | null
          nexxia_fee: number | null
          paid_at: string | null
          payment_method: string | null
          plan_id: string
          plan_name: string
          refunded_amount: number
          refunded_at: string | null
          status: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          checkout_url?: string | null
          created_at?: string | null
          credits_granted?: number | null
          currency?: string
          early_performance_consent_version?: string | null
          early_performance_requested_at?: string | null
          expires_at?: string | null
          gym_id: string
          id?: string
          invoice_number?: string | null
          member_id: string
          mollie_payment_id?: string | null
          nexxia_fee?: number | null
          paid_at?: string | null
          payment_method?: string | null
          plan_id: string
          plan_name: string
          refunded_amount?: number
          refunded_at?: string | null
          status?: string
          updated_at?: string | null
        }
        Update: {
          amount?: number
          checkout_url?: string | null
          created_at?: string | null
          credits_granted?: number | null
          currency?: string
          early_performance_consent_version?: string | null
          early_performance_requested_at?: string | null
          expires_at?: string | null
          gym_id?: string
          id?: string
          invoice_number?: string | null
          member_id?: string
          mollie_payment_id?: string | null
          nexxia_fee?: number | null
          paid_at?: string | null
          payment_method?: string | null
          plan_id?: string
          plan_name?: string
          refunded_amount?: number
          refunded_at?: string | null
          status?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      penalties: {
        Row: {
          applied_at: string | null
          booking_id: string | null
          expires_at: string | null
          gym_id: string
          id: string
          member_id: string
          notes: string | null
          type: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string | null
          booking_id?: string | null
          expires_at?: string | null
          gym_id: string
          id?: string
          member_id: string
          notes?: string | null
          type: string
        }
        Update: {
          applied_at?: string | null
          booking_id?: string | null
          expires_at?: string | null
          gym_id?: string
          id?: string
          member_id?: string
          notes?: string | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "penalties_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "penalties_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "penalties_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          access_badge_code: string | null
          address_line: string | null
          avatar_url: string | null
          city: string | null
          contact_email: string | null
          country: string | null
          created_at: string | null
          data_processing_consent: boolean | null
          data_processing_consent_at: string | null
          date_of_birth: string | null
          deleted_at: string | null
          deletion_requested_at: string | null
          email: string
          emergency_contact_name: string | null
          emergency_contact_phone: string | null
          first_name: string | null
          gender: string | null
          gym_id: string | null
          id: string
          last_name: string | null
          last_seen_at: string | null
          marketing_consent: boolean | null
          marketing_consent_at: string | null
          member_since: string | null
          noshow_count: number | null
          notification_preferences: Json | null
          phone: string | null
          postal_code: string | null
          preferred_language: string | null
          privacy_policy_accepted_at: string | null
          privacy_policy_version: string | null
          profile_completion: number | null
          push_token: string | null
          reward_unlocked: boolean | null
          role: string
          street_name: string | null
          street_number: string | null
          suspended_until: string | null
          terms_accepted_at: string | null
          terms_version: string | null
          two_factor_enabled: boolean | null
          two_factor_required: boolean | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          access_badge_code?: string | null
          address_line?: string | null
          avatar_url?: string | null
          city?: string | null
          contact_email?: string | null
          country?: string | null
          created_at?: string | null
          data_processing_consent?: boolean | null
          data_processing_consent_at?: string | null
          date_of_birth?: string | null
          deleted_at?: string | null
          deletion_requested_at?: string | null
          email: string
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          first_name?: string | null
          gender?: string | null
          gym_id?: string | null
          id: string
          last_name?: string | null
          last_seen_at?: string | null
          marketing_consent?: boolean | null
          marketing_consent_at?: string | null
          member_since?: string | null
          noshow_count?: number | null
          notification_preferences?: Json | null
          phone?: string | null
          postal_code?: string | null
          preferred_language?: string | null
          privacy_policy_accepted_at?: string | null
          privacy_policy_version?: string | null
          profile_completion?: number | null
          push_token?: string | null
          reward_unlocked?: boolean | null
          role: string
          street_name?: string | null
          street_number?: string | null
          suspended_until?: string | null
          terms_accepted_at?: string | null
          terms_version?: string | null
          two_factor_enabled?: boolean | null
          two_factor_required?: boolean | null
          updated_at?: string | null
        }
        Update: {
          access_badge_code?: string | null
          address_line?: string | null
          avatar_url?: string | null
          city?: string | null
          contact_email?: string | null
          country?: string | null
          created_at?: string | null
          data_processing_consent?: boolean | null
          data_processing_consent_at?: string | null
          date_of_birth?: string | null
          deleted_at?: string | null
          deletion_requested_at?: string | null
          email?: string
          emergency_contact_name?: string | null
          emergency_contact_phone?: string | null
          first_name?: string | null
          gender?: string | null
          gym_id?: string | null
          id?: string
          last_name?: string | null
          last_seen_at?: string | null
          marketing_consent?: boolean | null
          marketing_consent_at?: string | null
          member_since?: string | null
          noshow_count?: number | null
          notification_preferences?: Json | null
          phone?: string | null
          postal_code?: string | null
          preferred_language?: string | null
          privacy_policy_accepted_at?: string | null
          privacy_policy_version?: string | null
          profile_completion?: number | null
          push_token?: string | null
          reward_unlocked?: boolean | null
          role?: string
          street_name?: string | null
          street_number?: string | null
          suspended_until?: string | null
          terms_accepted_at?: string | null
          terms_version?: string | null
          two_factor_enabled?: boolean | null
          two_factor_required?: boolean | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: {
          action: string
          attempts: number | null
          blocked_until: string | null
          created_at: string | null
          id: string
          identifier: string
          window_start: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          attempts?: number | null
          blocked_until?: string | null
          created_at?: string | null
          id?: string
          identifier: string
          window_start?: string | null
        }
        Update: {
          action?: string
          attempts?: number | null
          blocked_until?: string | null
          created_at?: string | null
          id?: string
          identifier?: string
          window_start?: string | null
        }
        Relationships: []
      }
      slot_series: {
        Row: {
          activity_id: string
          capacity: number
          coach_id: string | null
          created_at: string | null
          created_by: string | null
          duration_min: number
          generated_until: string
          gym_id: string
          id: string
          level: string | null
          notes: string | null
          rrule: string
          starts_local_time: string
          starts_on: string
          timezone: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          activity_id: string
          capacity: number
          coach_id?: string | null
          created_at?: string | null
          created_by?: string | null
          duration_min: number
          generated_until: string
          gym_id: string
          id?: string
          level?: string | null
          notes?: string | null
          rrule: string
          starts_local_time: string
          starts_on: string
          timezone: string
          updated_at?: string | null
        }
        Update: {
          activity_id?: string
          capacity?: number
          coach_id?: string | null
          created_at?: string | null
          created_by?: string | null
          duration_min?: number
          generated_until?: string
          gym_id?: string
          id?: string
          level?: string | null
          notes?: string | null
          rrule?: string
          starts_local_time?: string
          starts_on?: string
          timezone?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "slot_series_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "slot_series_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "coaches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "slot_series_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          created_at: string | null
          ends_at: string | null
          gym_id: string
          id: string
          member_id: string
          mollie_subscription_id: string | null
          next_billing_date: string | null
          plan_id: string
          plan_name: string
          price: number
          price_unit: string
          started_at: string | null
          status: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          ends_at?: string | null
          gym_id: string
          id?: string
          member_id: string
          mollie_subscription_id?: string | null
          next_billing_date?: string | null
          plan_id: string
          plan_name: string
          price: number
          price_unit: string
          started_at?: string | null
          status?: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          ends_at?: string | null
          gym_id?: string
          id?: string
          member_id?: string
          mollie_subscription_id?: string | null
          next_billing_date?: string | null
          plan_id?: string
          plan_name?: string
          price?: number
          price_unit?: string
          started_at?: string | null
          status?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      super_admin_proxy_actions: {
        Row: {
          action_type: string
          created_at: string | null
          id: string
          metadata: Json | null
          reason: string
          super_admin_id: string
          target_admin_id: string | null
          target_gym_id: string
        }
        ComputedFields: never
        Insert: {
          action_type: string
          created_at?: string | null
          id?: string
          metadata?: Json | null
          reason: string
          super_admin_id: string
          target_admin_id?: string | null
          target_gym_id: string
        }
        Update: {
          action_type?: string
          created_at?: string | null
          id?: string
          metadata?: Json | null
          reason?: string
          super_admin_id?: string
          target_admin_id?: string | null
          target_gym_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "super_admin_proxy_actions_super_admin_id_fkey"
            columns: ["super_admin_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "super_admin_proxy_actions_target_admin_id_fkey"
            columns: ["target_admin_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "super_admin_proxy_actions_target_gym_id_fkey"
            columns: ["target_gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
        ]
      }
      time_slots: {
        Row: {
          activity_id: string
          bookings_count: number | null
          cancellation_reason: string | null
          cancelled_at: string | null
          capacity: number
          coach_id: string | null
          created_at: string | null
          ends_at: string
          gym_id: string
          id: string
          is_series_exception: boolean
          level: string | null
          notes: string | null
          series_id: string | null
          site_id: string | null
          starts_at: string
          status: string | null
          updated_at: string | null
          waitlist_count: number | null
        }
        ComputedFields: never
        Insert: {
          activity_id: string
          bookings_count?: number | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          capacity: number
          coach_id?: string | null
          created_at?: string | null
          ends_at: string
          gym_id: string
          id?: string
          is_series_exception?: boolean
          level?: string | null
          notes?: string | null
          series_id?: string | null
          site_id?: string | null
          starts_at: string
          status?: string | null
          updated_at?: string | null
          waitlist_count?: number | null
        }
        Update: {
          activity_id?: string
          bookings_count?: number | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          capacity?: number
          coach_id?: string | null
          created_at?: string | null
          ends_at?: string
          gym_id?: string
          id?: string
          is_series_exception?: boolean
          level?: string | null
          notes?: string | null
          series_id?: string | null
          site_id?: string | null
          starts_at?: string
          status?: string | null
          updated_at?: string | null
          waitlist_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "time_slots_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_slots_coach_id_fkey"
            columns: ["coach_id"]
            isOneToOne: false
            referencedRelation: "coaches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_slots_gym_id_fkey"
            columns: ["gym_id"]
            isOneToOne: false
            referencedRelation: "nexxia_gyms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_slots_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "slot_series"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_slots_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "gym_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      user_devices: {
        Row: {
          active: boolean | null
          app_version: string | null
          created_at: string | null
          device_name: string | null
          device_type: string | null
          id: string
          last_used_at: string | null
          os_version: string | null
          push_provider: string | null
          push_token: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean | null
          app_version?: string | null
          created_at?: string | null
          device_name?: string | null
          device_type?: string | null
          id?: string
          last_used_at?: string | null
          os_version?: string | null
          push_provider?: string | null
          push_token: string
          user_id: string
        }
        Update: {
          active?: boolean | null
          app_version?: string | null
          created_at?: string | null
          device_name?: string | null
          device_type?: string | null
          id?: string
          last_used_at?: string | null
          os_version?: string | null
          push_provider?: string | null
          push_token?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_devices_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_failures: {
        Row: {
          created_at: string
          detail: NonNullable<Json>
          function_name: string
          gym_id: string | null
          id: string
          mollie_id: string | null
          payment_id: string | null
          resolved_at: string | null
          stage: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: NonNullable<Json>
          function_name: string
          gym_id?: string | null
          id?: string
          mollie_id?: string | null
          payment_id?: string | null
          resolved_at?: string | null
          stage: string
        }
        Update: {
          created_at?: string
          detail?: NonNullable<Json>
          function_name?: string
          gym_id?: string | null
          id?: string
          mollie_id?: string | null
          payment_id?: string | null
          resolved_at?: string | null
          stage?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_failures_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_legal_terms: { Args: { p_version: string }; Returns: Json }
      adjust_member_credits_atomic: {
        Args: {
          p_delta: number
          p_granted_by: string
          p_gym_id: string
          p_member_id: string
          p_reason: string
        }
        Returns: Json
      }
      allocate_invoice_number: {
        Args: { p_payment_id: string }
        Returns: string
      }
      apply_noshow_penalty: {
        Args: {
          p_booking_id: string
          p_gym_id: string
          p_incident_label?: string
          p_member_id: string
        }
        Returns: Json
      }
      apply_paid_payment: {
        Args: {
          p_paid_at: string
          p_payment_id: string
          p_payment_method: string
        }
        Returns: Json
      }
      apply_refund_atomic: {
        Args: {
          p_is_chargeback?: boolean
          p_payment_id: string
          p_refunded_amount: number
        }
        Returns: Json
      }
      attach_profile_to_gym: {
        Args: { p_gym_id: string; p_member_id: string; p_role?: string }
        Returns: Json
      }
      autoheal_journal: {
        Args: { p_count: number; p_detail: Json; p_stage: string }
        Returns: undefined
      }
      cancel_booking_atomic: {
        Args: {
          p_booking_id: string
          p_expected_status: string
          p_member_id: string
        }
        Returns: Json
      }
      cancel_slot_atomic: {
        Args: { p_reason?: string; p_slot_id: string }
        Returns: Json
      }
      check_rate_limit: {
        Args: {
          p_action: string
          p_identifier: string
          p_max_attempts?: number
          p_window_minutes?: number
        }
        Returns: boolean
      }
      check_webhook_rate_limit: {
        Args: {
          p_action: string
          p_identifier: string
          p_max_calls?: number
          p_window_seconds?: number
        }
        Returns: boolean
      }
      claim_admin_push: {
        Args: {
          p_body: string
          p_gym_id: string
          p_member_id: string
          p_sender_id: string
        }
        Returns: string
      }
      claim_app_gym: { Args: { p_gym_id: string }; Returns: Json }
      cleanup_oauth_states: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      close_expired_trials: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      cockpit_list_gyms: {
        Args: Record<PropertyKey, never>
        Returns: {
          creee_le: string
          creneaux_a_venir: number
          derniere_activite: string
          essai_actif: boolean
          essai_fin: string
          gym_id: string
          identite_legale_ok: boolean
          membres: number
          mollie_connecte: boolean
          name: string
          plan_colonne: string
          plan_effectif: string
          slug: string
          statut: string
        }[]
      }
      cockpit_set_commission_override: {
        Args: {
          p_cb_rate: number
          p_gym_id: string
          p_reason: string
          p_sepa_rate: number
        }
        Returns: Json
      }
      cockpit_set_plan: {
        Args: { p_gym_id: string; p_plan: string; p_reason: string }
        Returns: Json
      }
      cockpit_set_status: {
        Args: { p_gym_id: string; p_reason: string; p_status: string }
        Returns: Json
      }
      cockpit_set_trial_end: {
        Args: { p_gym_id: string; p_reason: string; p_trial_ends_at: string }
        Returns: Json
      }
      create_booking_atomic: {
        Args: {
          p_allow_overbook?: boolean
          p_existing_booking_id?: string
          p_expect_free?: boolean
          p_gym_id: string
          p_has_subscription: boolean
          p_member_id: string
          p_slot_id: string
        }
        Returns: Json
      }
      create_gym_self_serve: {
        Args: { p_gym_name: string; p_timezone?: string }
        Returns: Json
      }
      create_mollie_vault_tokens: {
        Args: {
          p_access_token: string
          p_gym_id: string
          p_refresh_token?: string
        }
        Returns: {
          access_vault_id: string
          refresh_vault_id: string
        }[]
      }
      debit_credit_fifo: {
        Args: { p_booking_id: string; p_gym_id: string; p_member_id: string }
        Returns: string
      }
      decrypt_medical: {
        Args: { ciphertext: string; secret_id: string }
        Returns: string
      }
      encrypt_medical: {
        Args: { plaintext: string; secret_id: string }
        Returns: string
      }
      expire_subscriptions: {
        Args: Record<PropertyKey, never>
        Returns: {
          ends_at: string
          gym_id: string
          id: string
          member_id: string
          plan_name: string
        }[]
      }
      expire_waitlist_confirmations: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      get_communication_recipients: {
        Args: { p_gym_id: string; p_segment?: string }
        Returns: {
          email: string
          first_name: string
          member_id: string
          push_token: string
        }[]
      }
      get_effective_plan: { Args: { p_gym_id: string }; Returns: Json }
      get_effective_plan_core: { Args: { p_gym_id: string }; Returns: Json }
      get_gym_mollie_tokens: {
        Args: { p_gym_id: string }
        Returns: {
          access_token: string
          expires_at: string
          refresh_token: string
          status: string
        }[]
      }
      get_my_gym_id: { Args: Record<PropertyKey, never>; Returns: string }
      get_my_role: { Args: Record<PropertyKey, never>; Returns: string }
      get_pending_reminders: {
        Args: Record<PropertyKey, never>
        Returns: {
          activity_name: string
          booking_id: string
          coach_name: string
          gym_id: string
          member_email: string
          member_first_name: string
          member_id: string
          push_token: string
          reminder_type: string
          slot_id: string
          slot_starts_at: string
        }[]
      }
      get_pending_sepa_prenotifications: {
        Args: Record<PropertyKey, never>
        Returns: {
          amount: number
          days_remaining: number
          gym_id: string
          is_catchup: boolean
          member_email: string
          member_first_name: string
          member_id: string
          next_payment_at: string
          plan_name: string
          preferred_language: string
          subscription_id: string
        }[]
      }
      get_pending_subscription_reminders: {
        Args: Record<PropertyKey, never>
        Returns: {
          days_remaining: number
          ends_at: string
          gym_id: string
          member_email: string
          member_first_name: string
          member_id: string
          plan_name: string
          preferred_language: string
          push_token: string
          reminder_type: string
          subscription_id: string
        }[]
      }
      get_pending_trial_reminders: {
        Args: Record<PropertyKey, never>
        Returns: {
          admin_email: string
          admin_first_name: string
          admin_id: string
          days_remaining: number
          gym_id: string
          gym_name: string
          gym_slug: string
          langue: string
          stage: string
          trial_ends_at: string
        }[]
      }
      gym_has_feature: {
        Args: { p_feature: string; p_gym_id: string }
        Returns: boolean
      }
      gym_legal_identity_complete: {
        Args: { p_gym_id: string }
        Returns: boolean
      }
      gym_legal_identity_missing: {
        Args: { p_gym_id: string }
        Returns: string[]
      }
      gym_plans: {
        Args: { "": Database["public"]["Tables"]["member_credits"]["Row"] }
        Returns: {
          active: boolean | null
          billing_type: string | null
          created_at: string | null
          credit_count: number | null
          currency: string | null
          description: string | null
          duration_months: number | null
          features: string[] | null
          gym_id: string
          id: string
          is_popular: boolean | null
          name: string
          once_per_member: boolean
          price_cents: number
          site_access: string | null
          sort_order: number | null
          type: string
          updated_at: string | null
        }
        SetofOptions: {
          from: "member_credits"
          to: "gym_plans"
          isOneToOne: true
          isSetofReturn: true
        }
      }
      gym_slugify: { Args: { p_text: string }; Returns: string }
      is_gym_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_super_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      join_gym_self_serve: { Args: { p_slug: string }; Returns: Json }
      mark_attendance_atomic: {
        Args: { p_booking_id: string; p_new_status: string }
        Returns: Json
      }
      mark_reminder_sent: {
        Args: { p_booking_id: string; p_reminder_type: string }
        Returns: undefined
      }
      mark_sepa_prenotification_sent: {
        Args: { p_subscription_id: string }
        Returns: undefined
      }
      mark_subscription_reminder_sent: {
        Args: { p_reminder_type: string; p_subscription_id: string }
        Returns: undefined
      }
      mark_trial_reminder_sent: {
        Args: { p_gym_id: string; p_stage: string }
        Returns: boolean
      }
      member_gyms_autoheal: { Args: Record<PropertyKey, never>; Returns: Json }
      member_gyms_drift: { Args: Record<PropertyKey, never>; Returns: Json }
      my_gym_memberships: {
        Args: Record<PropertyKey, never>
        Returns: {
          gym_id: string
          is_active: boolean
          joined_at: string
          logo_url: string
          name: string
          slug: string
        }[]
      }
      notify_next_in_waitlist: { Args: { p_slot_id: string }; Returns: Json }
      notify_waitlist_for_free_seats: {
        Args: { p_slot_id: string }
        Returns: Json
      }
      payment_alert_mark: {
        Args: { p_action: string; p_detail?: Json; p_gym_id: string }
        Returns: boolean
      }
      payment_alerts_pending: {
        Args: Record<PropertyKey, never>
        Returns: {
          action: string
          detail: Json
          gym_id: string
          gym_name: string
          gym_slug: string
        }[]
      }
      payment_incident_state: { Args: { p_gym_id: string }; Returns: Json }
      process_no_shows: {
        Args: Record<PropertyKey, never>
        Returns: {
          finalized_booking_id: string
          gym_id: string
          member_id: string
        }[]
      }
      promote_waitlist_atomic: {
        Args: { p_booking_id: string; p_expect_free?: boolean }
        Returns: Json
      }
      public_gym_branding: {
        Args: { p_slug: string }
        Returns: {
          logo_url: string
          name: string
          primary_color: string
          secondary_color: string
          short_name: string
          slug: string
        }[]
      }
      public_gym_legal_identity: {
        Args: { p_slug: string }
        Returns: {
          address: string
          city: string
          commercial_name: string
          email: string
          legal_address: string
          legal_city: string
          legal_form: string
          legal_name: string
          legal_postal_code: string
          name: string
          phone: string
          postal_code: string
          vat_number: string
        }[]
      }
      public_gym_schedule: {
        Args: { p_from?: string; p_slug: string; p_to?: string }
        Returns: {
          activity_color: string
          activity_name: string
          capacity: number
          coach_name: string
          ends_at: string
          seats_available: number
          slot_id: string
          starts_at: string
        }[]
      }
      purge_read_notifications: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      refund_booking_credit: { Args: { p_booking_id: string }; Returns: Json }
      renewal_alert_mark: {
        Args: {
          p_action: string
          p_detail?: Json
          p_gym_id?: string
          p_mollie_subscription_id: string
          p_motif: string
        }
        Returns: boolean
      }
      renewal_alerts_pending: {
        Args: Record<PropertyKey, never>
        Returns: {
          action: string
          detail: Json
          gym_id: string
          gym_name: string
          gym_slug: string
          mollie_subscription_id: string
          motif: string
          subscription_id: string
        }[]
      }
      renewal_incident_state: {
        Args: { p_subscription_id: string }
        Returns: Json
      }
      reorder_waitlist: { Args: { p_slot_id: string }; Returns: undefined }
      request_account_deletion: { Args: { p_user_id: string }; Returns: string }
      reset_noshow_counters: {
        Args: Record<PropertyKey, never>
        Returns: {
          gym_id: string
          last_absence_at: string
          member_id: string
          orphan_counter: boolean
          previous_count: number
        }[]
      }
      resolve_plan_for_payment: {
        Args: { p_gym_id: string; p_plan_id: string }
        Returns: {
          billing_type: string
          credit_count: number
          currency: string
          duration_months: number
          gym_id: string
          is_one_time: boolean
          name: string
          plan_id: string
          plan_type: string
          price_cents: number
        }[]
      }
      search_gyms: {
        Args: { p_query: string }
        Returns: {
          city: string
          logo_url: string
          name: string
          primary_color: string
          secondary_color: string
          short_name: string
          slug: string
        }[]
      }
      set_gym_onboarding_progress: {
        Args: { p_completed: boolean; p_gym_id: string; p_step: number }
        Returns: undefined
      }
      show_limit: { Args: Record<PropertyKey, never>; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      suspend_overdue_subscriptions: {
        Args: { p_grace_days?: number }
        Returns: {
          amount: number
          gym_id: string
          id: string
          member_id: string
          payment_failed_at: string
          payment_failed_count: number
          plan_name: string
        }[]
      }
      switch_active_gym: { Args: { p_gym_id: string }; Returns: Json }
      touch_last_seen: { Args: Record<PropertyKey, never>; Returns: undefined }
      update_mollie_vault_token: {
        Args: { p_new_secret: string; p_vault_id: string }
        Returns: undefined
      }
      waitlist_join_atomic: {
        Args: {
          p_existing_booking_id?: string
          p_gym_id: string
          p_member_id: string
          p_slot_id: string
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
    Enums: {},
  },
} as const
