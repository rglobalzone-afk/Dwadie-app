-- Auto-generated idempotent PostgreSQL bootstrap schema from src/db/schema.ts
-- Safe to run repeatedly on empty or partially initialized databases.

CREATE TABLE IF NOT EXISTS "admin_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"staff_code" text NOT NULL,
	"admin_role" text NOT NULL,
	"assigned_facility_type" text,
	"assigned_facility_id" uuid,
	"mfa_required" boolean DEFAULT true NOT NULL,
	"mfa_enabled" boolean DEFAULT false NOT NULL,
	"last_login_at" timestamp,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "admin_accounts_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "admin_accounts_staff_code_unique" UNIQUE("staff_code")
);

CREATE TABLE IF NOT EXISTS "areas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"city_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"district" text DEFAULT '' NOT NULL,
	"landmark" text DEFAULT '' NOT NULL,
	"service_zone" text DEFAULT 'ZONE-A' NOT NULL,
	"delivery_point_enabled" boolean DEFAULT true NOT NULL,
	"home_delivery_enabled" boolean DEFAULT true NOT NULL,
	"premium_delivery_enabled" boolean DEFAULT true NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" uuid,
	"actor_email" text,
	"actor_role" text NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text,
	"facility_code" text,
	"previous_value" jsonb,
	"new_value" jsonb,
	"reason" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '',
	"icon_key" text DEFAULT 'package' NOT NULL,
	"image_url" text,
	"subcategories" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "categories_slug_unique" UNIQUE("slug")
);

CREATE TABLE IF NOT EXISTS "cities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"region_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "collection_centres" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"collection_code" text NOT NULL,
	"name" text NOT NULL,
	"country_id" uuid NOT NULL,
	"region_id" uuid NOT NULL,
	"city_id" uuid NOT NULL,
	"area_id" uuid NOT NULL,
	"street_address" text NOT NULL,
	"gps_lat" double precision,
	"gps_lng" double precision,
	"operating_hours" text DEFAULT '07:00 - 19:00' NOT NULL,
	"coverage_area_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"capacity_units" integer DEFAULT 500 NOT NULL,
	"current_load_units" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "collection_centres_collection_code_unique" UNIQUE("collection_code")
);

CREATE TABLE IF NOT EXISTS "countries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"currency_code" text DEFAULT 'GHS' NOT NULL,
	"phone_prefix" text DEFAULT '+233' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "countries_code_unique" UNIQUE("code")
);

CREATE TABLE IF NOT EXISTS "customer_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"market_id" text NOT NULL,
	"country_id" uuid,
	"region_id" uuid,
	"city_id" uuid,
	"area_id" uuid,
	"street_address" text DEFAULT '',
	"gps_lat" double precision,
	"gps_lng" double precision,
	"default_delivery_point_id" uuid,
	"location_covered" boolean DEFAULT true NOT NULL,
	"is_activated" boolean DEFAULT false NOT NULL,
	"activation_paid_at" timestamp,
	"referral_code" text NOT NULL,
	"referred_by_customer_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "customer_profiles_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "customer_profiles_market_id_unique" UNIQUE("market_id"),
	CONSTRAINT "customer_profiles_referral_code_unique" UNIQUE("referral_code")
);

CREATE TABLE IF NOT EXISTS "delivery_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_code" text NOT NULL,
	"batch_id" uuid,
	"sub_order_id" uuid NOT NULL,
	"parent_order_id" uuid NOT NULL,
	"origin_collection_centre_id" uuid,
	"destination_delivery_point_id" uuid,
	"delivery_method" text NOT NULL,
	"service_level" text NOT NULL,
	"driver_id" uuid,
	"vehicle_id" uuid,
	"status" text DEFAULT 'AWAITING_FLEET_COLLECTION' NOT NULL,
	"failure_reason" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_jobs_job_code_unique" UNIQUE("job_code")
);

CREATE TABLE IF NOT EXISTS "delivery_points" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"delivery_code" text NOT NULL,
	"name" text NOT NULL,
	"country_id" uuid NOT NULL,
	"region_id" uuid NOT NULL,
	"city_id" uuid NOT NULL,
	"area_id" uuid NOT NULL,
	"district" text DEFAULT '' NOT NULL,
	"landmark" text DEFAULT '' NOT NULL,
	"street_address" text NOT NULL,
	"pickup_instructions" text DEFAULT 'Present your pickup PIN and Market ID to staff.' NOT NULL,
	"gps_lat" double precision,
	"gps_lng" double precision,
	"operating_hours" text DEFAULT '08:00 - 20:00' NOT NULL,
	"coverage_area_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"capacity_units" integer DEFAULT 400 NOT NULL,
	"current_load_units" integer DEFAULT 0 NOT NULL,
	"cash_collection_enabled" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_points_delivery_code_unique" UNIQUE("delivery_code")
);

CREATE TABLE IF NOT EXISTS "delivery_pricing_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"country_id" uuid NOT NULL,
	"city_id" uuid,
	"area_id" uuid,
	"delivery_method" text NOT NULL,
	"service_level" text NOT NULL,
	"base_fee" numeric(10, 2) NOT NULL,
	"per_kg_fee" numeric(10, 2) DEFAULT '1.50' NOT NULL,
	"size_surcharge" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"promo_free_active" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "dispatch_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_code" text NOT NULL,
	"service_level" text NOT NULL,
	"destination_zone" text NOT NULL,
	"vehicle_id" uuid,
	"driver_id" uuid,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"max_wait_deadline_at" timestamp,
	"dispatched_at" timestamp,
	"completed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "dispatch_batches_batch_code_unique" UNIQUE("batch_code")
);

CREATE TABLE IF NOT EXISTS "disputes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dispute_ref" text NOT NULL,
	"parent_order_id" uuid NOT NULL,
	"sub_order_id" uuid,
	"opened_by_user_id" uuid NOT NULL,
	"category" text NOT NULL,
	"description" text NOT NULL,
	"trader_response" text,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"resolution_notes" text,
	"resolved_by_user_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "disputes_dispute_ref_unique" UNIQUE("dispute_ref")
);

CREATE TABLE IF NOT EXISTS "drivers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"staff_code" text NOT NULL,
	"full_name" text NOT NULL,
	"phone" text NOT NULL,
	"licence_number" text NOT NULL,
	"assigned_vehicle_id" uuid,
	"assigned_zone" text DEFAULT 'ZONE-A' NOT NULL,
	"availability" text DEFAULT 'AVAILABLE' NOT NULL,
	"employment_status" text DEFAULT 'ACTIVE' NOT NULL,
	"completed_deliveries" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "drivers_staff_code_unique" UNIQUE("staff_code")
);

CREATE TABLE IF NOT EXISTS "gps_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"driver_id" uuid,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"speed_kmh" double precision,
	"heading" double precision,
	"consent_verified" boolean DEFAULT true NOT NULL,
	"recorded_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "id_sequences" (
	"key" text PRIMARY KEY NOT NULL,
	"current_value" integer DEFAULT 0 NOT NULL
);

CREATE TABLE IF NOT EXISTS "inspection_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sub_order_id" uuid NOT NULL,
	"collection_centre_id" uuid NOT NULL,
	"inspector_user_id" uuid NOT NULL,
	"declared_qty" integer NOT NULL,
	"actual_qty" integer NOT NULL,
	"declared_weight_kg" numeric(8, 2) NOT NULL,
	"actual_weight_kg" numeric(8, 2) NOT NULL,
	"condition" text DEFAULT 'GOOD' NOT NULL,
	"discrepancy_flagged" boolean DEFAULT false NOT NULL,
	"decision" text NOT NULL,
	"notes" text DEFAULT '',
	"evidence_urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entry_ref" text NOT NULL,
	"category" text NOT NULL,
	"direction" text NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"currency_code" text DEFAULT 'GHS' NOT NULL,
	"parent_order_id" uuid,
	"sub_order_id" uuid,
	"trader_id" uuid,
	"customer_id" uuid,
	"description" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_entries_entry_ref_unique" UNIQUE("entry_ref")
);

CREATE TABLE IF NOT EXISTS "live_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"sender_user_id" uuid NOT NULL,
	"sender_name" text NOT NULL,
	"sender_role" text NOT NULL,
	"sender_market_id" text,
	"kind" text DEFAULT 'CHAT' NOT NULL,
	"body" text NOT NULL,
	"is_private_to_host" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "live_participants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"market_id" text,
	"display_name" text NOT NULL,
	"role" text DEFAULT 'VIEWER' NOT NULL,
	"hand_raised" boolean DEFAULT false NOT NULL,
	"speak_requested" boolean DEFAULT false NOT NULL,
	"video_requested" boolean DEFAULT false NOT NULL,
	"bargain_requested" boolean DEFAULT false NOT NULL,
	"can_speak" boolean DEFAULT false NOT NULL,
	"can_video" boolean DEFAULT false NOT NULL,
	"is_muted" boolean DEFAULT true NOT NULL,
	"is_blocked" boolean DEFAULT false NOT NULL,
	"joined_at" timestamp DEFAULT now() NOT NULL,
	"left_at" timestamp
);

CREATE TABLE IF NOT EXISTS "live_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trader_id" uuid NOT NULL,
	"title" text NOT NULL,
	"announcement" text DEFAULT '',
	"pinned_announcement" text DEFAULT '',
	"provider" text DEFAULT 'SIGNALING_ONLY' NOT NULL,
	"stream_tier" text DEFAULT 'STANDARD' NOT NULL,
	"room_name" text NOT NULL,
	"active_product_id" uuid,
	"status" text DEFAULT 'LIVE' NOT NULL,
	"viewer_count" integer DEFAULT 0 NOT NULL,
	"registered_viewer_count" integer DEFAULT 0 NOT NULL,
	"guest_viewer_count" integer DEFAULT 0 NOT NULL,
	"cloudflare_live_input_id" text,
	"cloudflare_whip_url" text,
	"cloudflare_whep_url" text,
	"cloudflare_hls_url" text,
	"cloudflare_rtmps_url" text,
	"cloudflare_stream_key_enc" text,
	"recording_enabled" boolean DEFAULT false NOT NULL,
	"livekit_egress_id" text,
	"audio_mix_status" text DEFAULT 'IDLE' NOT NULL,
	"active_voice_mode" text DEFAULT 'PRIVATE' NOT NULL,
	"voice_max_participants" integer DEFAULT 1 NOT NULL,
	"stream_duration_seconds" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp DEFAULT now(),
	"ended_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "live_sessions_room_name_unique" UNIQUE("room_name")
);

CREATE TABLE IF NOT EXISTS "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"channel" text DEFAULT 'IN_APP' NOT NULL,
	"link_path" text,
	"read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sub_order_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"product_name" text NOT NULL,
	"unit" text NOT NULL,
	"quantity" integer NOT NULL,
	"declared_weight_kg" numeric(8, 2) DEFAULT '1.00' NOT NULL,
	"verified_weight_kg" numeric(8, 2),
	"unit_price" numeric(10, 2) NOT NULL,
	"line_total" numeric(10, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS "order_status_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"parent_order_id" uuid NOT NULL,
	"sub_order_id" uuid,
	"customer_market_id" text NOT NULL,
	"trader_market_id" text,
	"acting_user_id" uuid,
	"acting_role" text NOT NULL,
	"previous_status" text,
	"new_status" text NOT NULL,
	"facility_code" text,
	"notes" text DEFAULT '',
	"evidence_url" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "parent_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_ref" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"customer_market_id" text NOT NULL,
	"delivery_method" text NOT NULL,
	"service_level" text NOT NULL,
	"snapshot_country_name" text NOT NULL,
	"snapshot_region_name" text NOT NULL,
	"snapshot_city_name" text NOT NULL,
	"snapshot_area_name" text NOT NULL,
	"snapshot_street_address" text DEFAULT '' NOT NULL,
	"snapshot_delivery_point_id" uuid,
	"snapshot_delivery_code" text,
	"snapshot_delivery_point_name" text,
	"snapshot_delivery_point_address" text,
	"pickup_pin_hash" text NOT NULL,
	"pickup_pin_preview" text NOT NULL,
	"subtotal_amount" numeric(10, 2) NOT NULL,
	"delivery_fee_amount" numeric(10, 2) NOT NULL,
	"khaya_assistance_fee" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"products_handling_fee" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"service_fee_total" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"activation_fee_amount" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"total_payable_amount" numeric(10, 2) NOT NULL,
	"pricing_rule_snapshot" jsonb,
	"status" text DEFAULT 'AWAITING_PAYMENT' NOT NULL,
	"payment_status" text DEFAULT 'UNPAID' NOT NULL,
	"special_delivery_required" boolean DEFAULT false NOT NULL,
	"special_delivery_note" text,
	"delivery_otp_confirmed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "parent_orders_order_ref_unique" UNIQUE("order_ref")
);

CREATE TABLE IF NOT EXISTS "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_ref" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"parent_order_id" uuid,
	"user_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"provider" text DEFAULT 'PAYSTACK_GH' NOT NULL,
	"provider_transaction_id" text,
	"amount" numeric(10, 2) NOT NULL,
	"currency_code" text DEFAULT 'GHS' NOT NULL,
	"status" text DEFAULT 'AWAITING_PROVIDER_CONFIG' NOT NULL,
	"raw_status_note" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "payments_payment_ref_unique" UNIQUE("payment_ref"),
	CONSTRAINT "payments_idempotency_key_unique" UNIQUE("idempotency_key")
);

CREATE TABLE IF NOT EXISTS "platform_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"brand_name" text DEFAULT 'Dwadie' NOT NULL,
	"tagline" text DEFAULT 'Trade. Connect. Discover.' NOT NULL,
	"currency_code" text DEFAULT 'GHS' NOT NULL,
	"currency_symbol" text DEFAULT 'GH₵' NOT NULL,
	"customer_activation_fee" numeric(10, 2) DEFAULT '5.00' NOT NULL,
	"trader_subscription_fee" numeric(10, 2) DEFAULT '50.00' NOT NULL,
	"trader_daily_rate" numeric(10, 2) DEFAULT '5.00' NOT NULL,
	"trader_billing_mode" text DEFAULT 'DAILY' NOT NULL,
	"trader_weekly_rate" numeric(10, 2) DEFAULT '25.00' NOT NULL,
	"daily_streaming_hours" integer DEFAULT 4 NOT NULL,
	"trader_trial_days" integer DEFAULT 7 NOT NULL,
	"trader_order_fee" numeric(10, 2) DEFAULT '3.00' NOT NULL,
	"khaya_assistance_fee" numeric(10, 2) DEFAULT '3.00' NOT NULL,
	"products_handling_fee" numeric(10, 2) DEFAULT '2.00' NOT NULL,
	"customer_referral_reward" numeric(10, 2) DEFAULT '2.00' NOT NULL,
	"trader_referral_reward" numeric(10, 2) DEFAULT '10.00' NOT NULL,
	"billing_day_of_month" integer DEFAULT 29 NOT NULL,
	"grace_period_days" integer DEFAULT 3 NOT NULL,
	"weight_discrepancy_tolerance_pct" numeric(5, 2) DEFAULT '5.00' NOT NULL,
	"max_live_speakers" integer DEFAULT 4 NOT NULL,
	"max_live_participants" integer DEFAULT 500 NOT NULL,
	"max_waiting_requests" integer DEFAULT 25 NOT NULL,
	"purchase_request_expiry_minutes" integer DEFAULT 15 NOT NULL,
	"standard_max_wait_minutes" integer DEFAULT 180 NOT NULL,
	"standard_min_load_pct" integer DEFAULT 60 NOT NULL,
	"standard_dispatch_cutoff" text DEFAULT '17:00' NOT NULL,
	"premium_dispatch_target_minutes" integer DEFAULT 45 NOT NULL,
	"premium_live_enabled" boolean DEFAULT true NOT NULL,
	"premium_trader_daily_rate" numeric(10, 2) DEFAULT '15.00' NOT NULL,
	"premium_streaming_hours" integer DEFAULT 6 NOT NULL,
	"premium_subscription_days" integer DEFAULT 30 NOT NULL,
	"standard_voice_max_participants" integer DEFAULT 1 NOT NULL,
	"premium_voice_max_participants" integer DEFAULT 5 NOT NULL,
	"premium_max_concurrent_speakers" integer DEFAULT 3 NOT NULL,
	"standard_voice_monthly_minutes" integer DEFAULT 120 NOT NULL,
	"premium_voice_monthly_minutes" integer DEFAULT 600 NOT NULL,
	"voice_idle_grace_seconds" integer DEFAULT 90 NOT NULL,
	"livekit_rate_per_participant_min_usd" numeric(10, 5) DEFAULT '0.00400' NOT NULL,
	"cloudflare_stream_rate_per_1k_min_usd" numeric(10, 4) DEFAULT '1.0000' NOT NULL,
	"cloudflare_storage_rate_per_1k_min_usd" numeric(10, 4) DEFAULT '5.0000' NOT NULL,
	"usd_to_ghs_rate" numeric(10, 4) DEFAULT '15.5000' NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "product_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"reporter_user_id" uuid,
	"reason" text NOT NULL,
	"details" text DEFAULT '',
	"status" text DEFAULT 'OPEN' NOT NULL,
	"resolution_notes" text,
	"resolved_by_user_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trader_id" uuid NOT NULL,
	"category_id" uuid,
	"subcategory" text,
	"name" text NOT NULL,
	"description" text DEFAULT '',
	"images" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"price" numeric(10, 2) NOT NULL,
	"unit" text DEFAULT 'basket' NOT NULL,
	"weight_kg" numeric(8, 2) DEFAULT '1.00' NOT NULL,
	"package_size" text DEFAULT 'Standard',
	"condition" text DEFAULT 'Fresh',
	"brand" text DEFAULT '',
	"listing_type" text DEFAULT 'RETAIL' NOT NULL,
	"variations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"stock_qty" integer DEFAULT 0 NOT NULL,
	"reserved_qty" integer DEFAULT 0 NOT NULL,
	"available" boolean DEFAULT true NOT NULL,
	"is_popular" boolean DEFAULT false NOT NULL,
	"is_featured" boolean DEFAULT false NOT NULL,
	"moderation_status" text DEFAULT 'APPROVED' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "proof_of_delivery" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"parent_order_id" uuid NOT NULL,
	"sub_order_id" uuid,
	"delivery_point_id" uuid,
	"released_by_user_id" uuid NOT NULL,
	"recipient_name" text NOT NULL,
	"pin_verified" boolean DEFAULT false NOT NULL,
	"signature_text" text,
	"photo_evidence_url" text,
	"cash_collected_amount" numeric(10, 2) DEFAULT '0.00',
	"notes" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "purchase_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_ref" text NOT NULL,
	"session_id" uuid,
	"trader_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"customer_market_id" text NOT NULL,
	"trader_market_id" text NOT NULL,
	"product_id" uuid NOT NULL,
	"product_name" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit" text NOT NULL,
	"declared_weight_kg" numeric(8, 2) DEFAULT '1.00' NOT NULL,
	"agreed_unit_price" numeric(10, 2) NOT NULL,
	"discount_amount" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"notes" text DEFAULT '',
	"status" text DEFAULT 'AWAITING_CUSTOMER_APPROVAL' NOT NULL,
	"idempotency_key" text,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_requests_request_ref_unique" UNIQUE("request_ref"),
	CONSTRAINT "purchase_requests_idempotency_key_unique" UNIQUE("idempotency_key")
);

CREATE TABLE IF NOT EXISTS "referral_rewards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program_type" text NOT NULL,
	"referrer_user_id" uuid NOT NULL,
	"referred_user_id" uuid NOT NULL,
	"reward_amount" numeric(10, 2) NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"qualifying_payment_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "regions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"country_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trader_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"parent_order_id" uuid,
	"rating" integer NOT NULL,
	"comment" text DEFAULT '',
	"verified_purchase" boolean DEFAULT true NOT NULL,
	"trader_response" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "trader_follows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"trader_id" uuid NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "trader_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"market_id" text NOT NULL,
	"business_name" text NOT NULL,
	"description" text DEFAULT '',
	"logo_url" text,
	"banner_url" text,
	"category_id" uuid,
	"country_id" uuid,
	"region_id" uuid,
	"city_id" uuid,
	"area_id" uuid,
	"market_location" text DEFAULT '' NOT NULL,
	"market_corner" text DEFAULT '' NOT NULL,
	"pickup_tag" text,
	"business_address" text DEFAULT '' NOT NULL,
	"operating_hours" text DEFAULT '07:00 - 18:00' NOT NULL,
	"id_document_ref" text,
	"business_reg_ref" text,
	"verification_status" text DEFAULT 'PENDING_VERIFICATION' NOT NULL,
	"rejection_reason" text,
	"subscription_status" text DEFAULT 'PENDING' NOT NULL,
	"trial_ends_at" timestamp,
	"subscription_renews_at" timestamp,
	"rating_avg" numeric(3, 2) DEFAULT '0.00' NOT NULL,
	"completed_sales_count" integer DEFAULT 0 NOT NULL,
	"is_online" boolean DEFAULT false NOT NULL,
	"is_live" boolean DEFAULT false NOT NULL,
	"premium_live_enabled" boolean DEFAULT false NOT NULL,
	"premium_live_suspended" boolean DEFAULT false NOT NULL,
	"premium_live_expires_at" timestamp,
	"premium_voice_capacity_override" integer,
	"custom_streaming_hours_override" integer,
	"referral_code" text NOT NULL,
	"referred_by_trader_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "trader_profiles_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "trader_profiles_market_id_unique" UNIQUE("market_id"),
	CONSTRAINT "trader_profiles_referral_code_unique" UNIQUE("referral_code")
);

CREATE TABLE IF NOT EXISTS "trader_settlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"settlement_ref" text NOT NULL,
	"trader_id" uuid NOT NULL,
	"amount" numeric(10, 2) NOT NULL,
	"method" text DEFAULT 'MOMO' NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"authorised_by_user_id" uuid,
	"receipt_ref" text,
	"notes" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "trader_settlements_settlement_ref_unique" UNIQUE("settlement_ref")
);

CREATE TABLE IF NOT EXISTS "trader_sub_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sub_order_ref" text NOT NULL,
	"parent_order_id" uuid NOT NULL,
	"trader_id" uuid NOT NULL,
	"trader_market_id" text NOT NULL,
	"customer_market_id" text NOT NULL,
	"purchase_request_id" uuid,
	"assigned_collection_centre_id" uuid,
	"snapshot_collection_code" text,
	"snapshot_collection_name" text,
	"snapshot_collection_address" text,
	"needs_admin_intervention" boolean DEFAULT false NOT NULL,
	"gross_amount" numeric(10, 2) NOT NULL,
	"platform_order_fee" numeric(10, 2) DEFAULT '3.00' NOT NULL,
	"net_trader_earnings" numeric(10, 2) NOT NULL,
	"earnings_status" text DEFAULT 'SALE_RECORDED' NOT NULL,
	"status" text DEFAULT 'AWAITING_PAYMENT' NOT NULL,
	"trader_handover_confirmed" boolean DEFAULT false NOT NULL,
	"trader_handover_confirmed_at" timestamp,
	"trader_payment_confirmed" boolean DEFAULT false NOT NULL,
	"trader_payment_confirmed_at" timestamp,
	"trader_confirmation_note" text,
	"collection_status" text DEFAULT 'PENDING' NOT NULL,
	"collection_confirmed_at" timestamp,
	"collection_evidence_url" text,
	"collection_notes" text,
	"collection_confirmed_by_user_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "trader_sub_orders_sub_order_ref_unique" UNIQUE("sub_order_ref")
);

CREATE TABLE IF NOT EXISTS "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"firebase_uid" text,
	"email" text NOT NULL,
	"phone" text,
	"whatsapp_number" text,
	"whatsapp_verified" boolean DEFAULT false NOT NULL,
	"whatsapp_verified_at" timestamp,
	"full_name" text NOT NULL,
	"avatar_url" text,
	"role" text DEFAULT 'CUSTOMER' NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"password_hash" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_firebase_uid_unique" UNIQUE("firebase_uid"),
	CONSTRAINT "users_email_unique" UNIQUE("email")
);

CREATE TABLE IF NOT EXISTS "vehicles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vehicle_code" text NOT NULL,
	"plate_number" text NOT NULL,
	"vehicle_type" text NOT NULL,
	"carrying_capacity_packages" integer DEFAULT 15 NOT NULL,
	"weight_capacity_kg" numeric(8, 2) DEFAULT '40.00' NOT NULL,
	"assigned_zone" text DEFAULT 'ZONE-A' NOT NULL,
	"status" text DEFAULT 'AVAILABLE' NOT NULL,
	"fuel_cost_total" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"maintenance_notes" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "vehicles_vehicle_code_unique" UNIQUE("vehicle_code"),
	CONSTRAINT "vehicles_plate_number_unique" UNIQUE("plate_number")
);

CREATE TABLE IF NOT EXISTS "verification_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"channel" text DEFAULT 'WHATSAPP_NOVU' NOT NULL,
	"target_phone" text NOT NULL,
	"target_email" text NOT NULL,
	"code_hash" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp NOT NULL,
	"used_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "voice_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"market_id" text,
	"display_name" text NOT NULL,
	"status" text DEFAULT 'WAITING' NOT NULL,
	"requested_mode" text DEFAULT 'PRIVATE' NOT NULL,
	"topic" text DEFAULT '',
	"queue_position" integer DEFAULT 1 NOT NULL,
	"public_consent_confirmed_at" timestamp,
	"handled_by_user_id" uuid,
	"decline_reason" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"ended_at" timestamp
);

CREATE TABLE IF NOT EXISTS "voice_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"trader_id" uuid NOT NULL,
	"customer_user_id" uuid NOT NULL,
	"customer_market_id" text,
	"customer_name" text NOT NULL,
	"request_id" uuid,
	"mode" text DEFAULT 'PRIVATE' NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"is_muted" boolean DEFAULT true NOT NULL,
	"private_seconds" integer DEFAULT 0 NOT NULL,
	"public_seconds" integer DEFAULT 0 NOT NULL,
	"total_seconds" integer DEFAULT 0 NOT NULL,
	"last_mode_switch_at" timestamp DEFAULT now() NOT NULL,
	"last_heartbeat_at" timestamp DEFAULT now() NOT NULL,
	"disconnected_at" timestamp,
	"ended_reason" text,
	"reminder_count" integer DEFAULT 0 NOT NULL,
	"last_reminder_at" timestamp,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"ended_at" timestamp
);

CREATE TABLE IF NOT EXISTS "voice_usage_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trader_id" uuid NOT NULL,
	"month_key" text NOT NULL,
	"private_minutes" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"public_minutes" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"total_minutes" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"session_count" integer DEFAULT 0 NOT NULL,
	"cloudflare_broadcast_minutes" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"cloudflare_delivery_minutes" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"estimated_livekit_usd" numeric(10, 4) DEFAULT '0.0000' NOT NULL,
	"estimated_cloudflare_usd" numeric(10, 4) DEFAULT '0.0000' NOT NULL,
	"provider_reported_livekit_usd" numeric(10, 4),
	"provider_reported_cloudflare_usd" numeric(10, 4),
	"updated_at" timestamp DEFAULT now() NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "admin_accounts" ADD CONSTRAINT "admin_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "areas" ADD CONSTRAINT "areas_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "cities" ADD CONSTRAINT "cities_region_id_regions_id_fk" FOREIGN KEY ("region_id") REFERENCES "public"."regions"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "collection_centres" ADD CONSTRAINT "collection_centres_country_id_countries_id_fk" FOREIGN KEY ("country_id") REFERENCES "public"."countries"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "collection_centres" ADD CONSTRAINT "collection_centres_region_id_regions_id_fk" FOREIGN KEY ("region_id") REFERENCES "public"."regions"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "collection_centres" ADD CONSTRAINT "collection_centres_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "collection_centres" ADD CONSTRAINT "collection_centres_area_id_areas_id_fk" FOREIGN KEY ("area_id") REFERENCES "public"."areas"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_country_id_countries_id_fk" FOREIGN KEY ("country_id") REFERENCES "public"."countries"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_region_id_regions_id_fk" FOREIGN KEY ("region_id") REFERENCES "public"."regions"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_area_id_areas_id_fk" FOREIGN KEY ("area_id") REFERENCES "public"."areas"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_default_delivery_point_id_delivery_points_id_fk" FOREIGN KEY ("default_delivery_point_id") REFERENCES "public"."delivery_points"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_jobs" ADD CONSTRAINT "delivery_jobs_batch_id_dispatch_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."dispatch_batches"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_jobs" ADD CONSTRAINT "delivery_jobs_sub_order_id_trader_sub_orders_id_fk" FOREIGN KEY ("sub_order_id") REFERENCES "public"."trader_sub_orders"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_jobs" ADD CONSTRAINT "delivery_jobs_parent_order_id_parent_orders_id_fk" FOREIGN KEY ("parent_order_id") REFERENCES "public"."parent_orders"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_jobs" ADD CONSTRAINT "delivery_jobs_origin_collection_centre_id_collection_centres_id_fk" FOREIGN KEY ("origin_collection_centre_id") REFERENCES "public"."collection_centres"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_jobs" ADD CONSTRAINT "delivery_jobs_destination_delivery_point_id_delivery_points_id_fk" FOREIGN KEY ("destination_delivery_point_id") REFERENCES "public"."delivery_points"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_jobs" ADD CONSTRAINT "delivery_jobs_driver_id_drivers_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."drivers"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_jobs" ADD CONSTRAINT "delivery_jobs_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_points" ADD CONSTRAINT "delivery_points_country_id_countries_id_fk" FOREIGN KEY ("country_id") REFERENCES "public"."countries"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_points" ADD CONSTRAINT "delivery_points_region_id_regions_id_fk" FOREIGN KEY ("region_id") REFERENCES "public"."regions"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_points" ADD CONSTRAINT "delivery_points_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_points" ADD CONSTRAINT "delivery_points_area_id_areas_id_fk" FOREIGN KEY ("area_id") REFERENCES "public"."areas"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_pricing_rules" ADD CONSTRAINT "delivery_pricing_rules_country_id_countries_id_fk" FOREIGN KEY ("country_id") REFERENCES "public"."countries"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_pricing_rules" ADD CONSTRAINT "delivery_pricing_rules_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "delivery_pricing_rules" ADD CONSTRAINT "delivery_pricing_rules_area_id_areas_id_fk" FOREIGN KEY ("area_id") REFERENCES "public"."areas"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "dispatch_batches" ADD CONSTRAINT "dispatch_batches_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "dispatch_batches" ADD CONSTRAINT "dispatch_batches_driver_id_drivers_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."drivers"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "disputes" ADD CONSTRAINT "disputes_parent_order_id_parent_orders_id_fk" FOREIGN KEY ("parent_order_id") REFERENCES "public"."parent_orders"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "disputes" ADD CONSTRAINT "disputes_sub_order_id_trader_sub_orders_id_fk" FOREIGN KEY ("sub_order_id") REFERENCES "public"."trader_sub_orders"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "disputes" ADD CONSTRAINT "disputes_opened_by_user_id_users_id_fk" FOREIGN KEY ("opened_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "disputes" ADD CONSTRAINT "disputes_resolved_by_user_id_users_id_fk" FOREIGN KEY ("resolved_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "drivers" ADD CONSTRAINT "drivers_assigned_vehicle_id_vehicles_id_fk" FOREIGN KEY ("assigned_vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "gps_events" ADD CONSTRAINT "gps_events_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "gps_events" ADD CONSTRAINT "gps_events_driver_id_drivers_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."drivers"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "inspection_records" ADD CONSTRAINT "inspection_records_sub_order_id_trader_sub_orders_id_fk" FOREIGN KEY ("sub_order_id") REFERENCES "public"."trader_sub_orders"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "inspection_records" ADD CONSTRAINT "inspection_records_collection_centre_id_collection_centres_id_fk" FOREIGN KEY ("collection_centre_id") REFERENCES "public"."collection_centres"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "inspection_records" ADD CONSTRAINT "inspection_records_inspector_user_id_users_id_fk" FOREIGN KEY ("inspector_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_parent_order_id_parent_orders_id_fk" FOREIGN KEY ("parent_order_id") REFERENCES "public"."parent_orders"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_sub_order_id_trader_sub_orders_id_fk" FOREIGN KEY ("sub_order_id") REFERENCES "public"."trader_sub_orders"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_trader_id_trader_profiles_id_fk" FOREIGN KEY ("trader_id") REFERENCES "public"."trader_profiles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_customer_id_customer_profiles_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer_profiles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "live_messages" ADD CONSTRAINT "live_messages_session_id_live_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."live_sessions"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "live_messages" ADD CONSTRAINT "live_messages_sender_user_id_users_id_fk" FOREIGN KEY ("sender_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "live_participants" ADD CONSTRAINT "live_participants_session_id_live_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."live_sessions"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "live_participants" ADD CONSTRAINT "live_participants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_trader_id_trader_profiles_id_fk" FOREIGN KEY ("trader_id") REFERENCES "public"."trader_profiles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_active_product_id_products_id_fk" FOREIGN KEY ("active_product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "order_items" ADD CONSTRAINT "order_items_sub_order_id_trader_sub_orders_id_fk" FOREIGN KEY ("sub_order_id") REFERENCES "public"."trader_sub_orders"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "order_status_events" ADD CONSTRAINT "order_status_events_parent_order_id_parent_orders_id_fk" FOREIGN KEY ("parent_order_id") REFERENCES "public"."parent_orders"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "order_status_events" ADD CONSTRAINT "order_status_events_sub_order_id_trader_sub_orders_id_fk" FOREIGN KEY ("sub_order_id") REFERENCES "public"."trader_sub_orders"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "parent_orders" ADD CONSTRAINT "parent_orders_customer_id_customer_profiles_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer_profiles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "parent_orders" ADD CONSTRAINT "parent_orders_snapshot_delivery_point_id_delivery_points_id_fk" FOREIGN KEY ("snapshot_delivery_point_id") REFERENCES "public"."delivery_points"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "payments" ADD CONSTRAINT "payments_parent_order_id_parent_orders_id_fk" FOREIGN KEY ("parent_order_id") REFERENCES "public"."parent_orders"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "payments" ADD CONSTRAINT "payments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "product_reports" ADD CONSTRAINT "product_reports_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "product_reports" ADD CONSTRAINT "product_reports_reporter_user_id_users_id_fk" FOREIGN KEY ("reporter_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "product_reports" ADD CONSTRAINT "product_reports_resolved_by_user_id_users_id_fk" FOREIGN KEY ("resolved_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "products" ADD CONSTRAINT "products_trader_id_trader_profiles_id_fk" FOREIGN KEY ("trader_id") REFERENCES "public"."trader_profiles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "products" ADD CONSTRAINT "products_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "proof_of_delivery" ADD CONSTRAINT "proof_of_delivery_parent_order_id_parent_orders_id_fk" FOREIGN KEY ("parent_order_id") REFERENCES "public"."parent_orders"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "proof_of_delivery" ADD CONSTRAINT "proof_of_delivery_sub_order_id_trader_sub_orders_id_fk" FOREIGN KEY ("sub_order_id") REFERENCES "public"."trader_sub_orders"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "proof_of_delivery" ADD CONSTRAINT "proof_of_delivery_delivery_point_id_delivery_points_id_fk" FOREIGN KEY ("delivery_point_id") REFERENCES "public"."delivery_points"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "proof_of_delivery" ADD CONSTRAINT "proof_of_delivery_released_by_user_id_users_id_fk" FOREIGN KEY ("released_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_session_id_live_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."live_sessions"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_trader_id_trader_profiles_id_fk" FOREIGN KEY ("trader_id") REFERENCES "public"."trader_profiles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_customer_id_customer_profiles_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer_profiles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "referral_rewards" ADD CONSTRAINT "referral_rewards_referrer_user_id_users_id_fk" FOREIGN KEY ("referrer_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "referral_rewards" ADD CONSTRAINT "referral_rewards_referred_user_id_users_id_fk" FOREIGN KEY ("referred_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "referral_rewards" ADD CONSTRAINT "referral_rewards_qualifying_payment_id_payments_id_fk" FOREIGN KEY ("qualifying_payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "regions" ADD CONSTRAINT "regions_country_id_countries_id_fk" FOREIGN KEY ("country_id") REFERENCES "public"."countries"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "reviews" ADD CONSTRAINT "reviews_trader_id_trader_profiles_id_fk" FOREIGN KEY ("trader_id") REFERENCES "public"."trader_profiles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "reviews" ADD CONSTRAINT "reviews_customer_id_customer_profiles_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer_profiles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "reviews" ADD CONSTRAINT "reviews_parent_order_id_parent_orders_id_fk" FOREIGN KEY ("parent_order_id") REFERENCES "public"."parent_orders"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "trader_follows" ADD CONSTRAINT "trader_follows_customer_id_customer_profiles_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer_profiles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "trader_follows" ADD CONSTRAINT "trader_follows_trader_id_trader_profiles_id_fk" FOREIGN KEY ("trader_id") REFERENCES "public"."trader_profiles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "trader_profiles" ADD CONSTRAINT "trader_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "trader_profiles" ADD CONSTRAINT "trader_profiles_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "trader_profiles" ADD CONSTRAINT "trader_profiles_country_id_countries_id_fk" FOREIGN KEY ("country_id") REFERENCES "public"."countries"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "trader_profiles" ADD CONSTRAINT "trader_profiles_region_id_regions_id_fk" FOREIGN KEY ("region_id") REFERENCES "public"."regions"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "trader_profiles" ADD CONSTRAINT "trader_profiles_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "trader_profiles" ADD CONSTRAINT "trader_profiles_area_id_areas_id_fk" FOREIGN KEY ("area_id") REFERENCES "public"."areas"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "trader_settlements" ADD CONSTRAINT "trader_settlements_trader_id_trader_profiles_id_fk" FOREIGN KEY ("trader_id") REFERENCES "public"."trader_profiles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "trader_settlements" ADD CONSTRAINT "trader_settlements_authorised_by_user_id_users_id_fk" FOREIGN KEY ("authorised_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "trader_sub_orders" ADD CONSTRAINT "trader_sub_orders_parent_order_id_parent_orders_id_fk" FOREIGN KEY ("parent_order_id") REFERENCES "public"."parent_orders"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "trader_sub_orders" ADD CONSTRAINT "trader_sub_orders_trader_id_trader_profiles_id_fk" FOREIGN KEY ("trader_id") REFERENCES "public"."trader_profiles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "trader_sub_orders" ADD CONSTRAINT "trader_sub_orders_purchase_request_id_purchase_requests_id_fk" FOREIGN KEY ("purchase_request_id") REFERENCES "public"."purchase_requests"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "trader_sub_orders" ADD CONSTRAINT "trader_sub_orders_assigned_collection_centre_id_collection_centres_id_fk" FOREIGN KEY ("assigned_collection_centre_id") REFERENCES "public"."collection_centres"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "verification_codes" ADD CONSTRAINT "verification_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "voice_requests" ADD CONSTRAINT "voice_requests_session_id_live_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."live_sessions"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "voice_requests" ADD CONSTRAINT "voice_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "voice_requests" ADD CONSTRAINT "voice_requests_handled_by_user_id_users_id_fk" FOREIGN KEY ("handled_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "voice_sessions" ADD CONSTRAINT "voice_sessions_session_id_live_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."live_sessions"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "voice_sessions" ADD CONSTRAINT "voice_sessions_trader_id_trader_profiles_id_fk" FOREIGN KEY ("trader_id") REFERENCES "public"."trader_profiles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "voice_sessions" ADD CONSTRAINT "voice_sessions_customer_user_id_users_id_fk" FOREIGN KEY ("customer_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "voice_sessions" ADD CONSTRAINT "voice_sessions_request_id_voice_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."voice_requests"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "voice_usage_records" ADD CONSTRAINT "voice_usage_records_trader_id_trader_profiles_id_fk" FOREIGN KEY ("trader_id") REFERENCES "public"."trader_profiles"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN duplicate_table THEN NULL;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "areas_city_code_idx" ON "areas" USING btree ("city_id","code");

CREATE UNIQUE INDEX IF NOT EXISTS "cities_region_code_idx" ON "cities" USING btree ("region_id","code");

CREATE UNIQUE INDEX IF NOT EXISTS "live_participants_session_user_idx" ON "live_participants" USING btree ("session_id","user_id");

CREATE INDEX IF NOT EXISTS "live_sessions_trader_status_idx" ON "live_sessions" USING btree ("trader_id","status");

CREATE UNIQUE INDEX IF NOT EXISTS "regions_country_code_idx" ON "regions" USING btree ("country_id","code");

CREATE UNIQUE INDEX IF NOT EXISTS "trader_follows_unique_idx" ON "trader_follows" USING btree ("customer_id","trader_id");

CREATE INDEX IF NOT EXISTS "trader_sub_orders_parent_idx" ON "trader_sub_orders" USING btree ("parent_order_id");

CREATE INDEX IF NOT EXISTS "trader_sub_orders_trader_idx" ON "trader_sub_orders" USING btree ("trader_id");

CREATE INDEX IF NOT EXISTS "voice_requests_session_status_idx" ON "voice_requests" USING btree ("session_id","status");

CREATE INDEX IF NOT EXISTS "voice_requests_session_user_idx" ON "voice_requests" USING btree ("session_id","user_id");

CREATE INDEX IF NOT EXISTS "voice_sessions_session_status_idx" ON "voice_sessions" USING btree ("session_id","status");

CREATE INDEX IF NOT EXISTS "voice_sessions_trader_started_idx" ON "voice_sessions" USING btree ("trader_id","started_at");

CREATE UNIQUE INDEX IF NOT EXISTS "voice_usage_trader_month_idx" ON "voice_usage_records" USING btree ("trader_id","month_key");

CREATE INDEX IF NOT EXISTS "voice_usage_month_idx" ON "voice_usage_records" USING btree ("month_key");
