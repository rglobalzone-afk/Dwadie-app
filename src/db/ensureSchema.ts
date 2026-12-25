import { Pool } from 'pg';

const REQUIRED_COLUMNS: Array<{ table: string; column: string; ddl: string }> = [
  // users (WhatsApp verification columns)
  { table: 'users', column: 'whatsapp_number', ddl: `ALTER TABLE users ADD COLUMN IF NOT EXISTS whatsapp_number text` },
  { table: 'users', column: 'whatsapp_verified', ddl: `ALTER TABLE users ADD COLUMN IF NOT EXISTS whatsapp_verified boolean NOT NULL DEFAULT false` },
  { table: 'users', column: 'whatsapp_verified_at', ddl: `ALTER TABLE users ADD COLUMN IF NOT EXISTS whatsapp_verified_at timestamp` },

  // platform_settings (daily pay-as-you-go, fees, streaming, voice & Premium Live rates)
  { table: 'platform_settings', column: 'trader_daily_rate', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS trader_daily_rate numeric(10, 2) NOT NULL DEFAULT '5.00'` },
  { table: 'platform_settings', column: 'trader_billing_mode', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS trader_billing_mode text NOT NULL DEFAULT 'DAILY'` },
  { table: 'platform_settings', column: 'trader_weekly_rate', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS trader_weekly_rate numeric(10, 2) NOT NULL DEFAULT '25.00'` },
  { table: 'platform_settings', column: 'daily_streaming_hours', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS daily_streaming_hours integer NOT NULL DEFAULT 4` },
  { table: 'platform_settings', column: 'khaya_assistance_fee', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS khaya_assistance_fee numeric(10, 2) NOT NULL DEFAULT '3.00'` },
  { table: 'platform_settings', column: 'products_handling_fee', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS products_handling_fee numeric(10, 2) NOT NULL DEFAULT '2.00'` },
  { table: 'platform_settings', column: 'premium_live_enabled', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS premium_live_enabled boolean NOT NULL DEFAULT true` },
  { table: 'platform_settings', column: 'premium_trader_daily_rate', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS premium_trader_daily_rate numeric(10, 2) NOT NULL DEFAULT '15.00'` },
  { table: 'platform_settings', column: 'premium_streaming_hours', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS premium_streaming_hours integer NOT NULL DEFAULT 6` },
  { table: 'platform_settings', column: 'premium_subscription_days', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS premium_subscription_days integer NOT NULL DEFAULT 30` },
  { table: 'platform_settings', column: 'standard_voice_max_participants', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS standard_voice_max_participants integer NOT NULL DEFAULT 1` },
  { table: 'platform_settings', column: 'premium_voice_max_participants', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS premium_voice_max_participants integer NOT NULL DEFAULT 5` },
  { table: 'platform_settings', column: 'premium_max_concurrent_speakers', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS premium_max_concurrent_speakers integer NOT NULL DEFAULT 3` },
  { table: 'platform_settings', column: 'standard_voice_monthly_minutes', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS standard_voice_monthly_minutes integer NOT NULL DEFAULT 120` },
  { table: 'platform_settings', column: 'premium_voice_monthly_minutes', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS premium_voice_monthly_minutes integer NOT NULL DEFAULT 600` },
  { table: 'platform_settings', column: 'voice_idle_grace_seconds', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS voice_idle_grace_seconds integer NOT NULL DEFAULT 90` },
  { table: 'platform_settings', column: 'livekit_rate_per_participant_min_usd', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS livekit_rate_per_participant_min_usd numeric(10, 5) NOT NULL DEFAULT '0.00400'` },
  { table: 'platform_settings', column: 'cloudflare_stream_rate_per_1k_min_usd', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS cloudflare_stream_rate_per_1k_min_usd numeric(10, 4) NOT NULL DEFAULT '1.0000'` },
  { table: 'platform_settings', column: 'cloudflare_storage_rate_per_1k_min_usd', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS cloudflare_storage_rate_per_1k_min_usd numeric(10, 4) NOT NULL DEFAULT '5.0000'` },
  { table: 'platform_settings', column: 'usd_to_ghs_rate', ddl: `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS usd_to_ghs_rate numeric(10, 4) NOT NULL DEFAULT '15.5000'` },

  // trader_profiles (market location tags + Premium Trader Live entitlement columns)
  { table: 'trader_profiles', column: 'market_location', ddl: `ALTER TABLE trader_profiles ADD COLUMN IF NOT EXISTS market_location text NOT NULL DEFAULT ''` },
  { table: 'trader_profiles', column: 'market_corner', ddl: `ALTER TABLE trader_profiles ADD COLUMN IF NOT EXISTS market_corner text NOT NULL DEFAULT ''` },
  { table: 'trader_profiles', column: 'pickup_tag', ddl: `ALTER TABLE trader_profiles ADD COLUMN IF NOT EXISTS pickup_tag text` },
  { table: 'trader_profiles', column: 'premium_live_enabled', ddl: `ALTER TABLE trader_profiles ADD COLUMN IF NOT EXISTS premium_live_enabled boolean NOT NULL DEFAULT false` },
  { table: 'trader_profiles', column: 'premium_live_suspended', ddl: `ALTER TABLE trader_profiles ADD COLUMN IF NOT EXISTS premium_live_suspended boolean NOT NULL DEFAULT false` },
  { table: 'trader_profiles', column: 'premium_live_expires_at', ddl: `ALTER TABLE trader_profiles ADD COLUMN IF NOT EXISTS premium_live_expires_at timestamp` },
  { table: 'trader_profiles', column: 'premium_voice_capacity_override', ddl: `ALTER TABLE trader_profiles ADD COLUMN IF NOT EXISTS premium_voice_capacity_override integer` },
  { table: 'trader_profiles', column: 'custom_streaming_hours_override', ddl: `ALTER TABLE trader_profiles ADD COLUMN IF NOT EXISTS custom_streaming_hours_override integer` },

  // live_sessions (hybrid Cloudflare Stream + LiveKit voice columns)
  { table: 'live_sessions', column: 'pinned_announcement', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS pinned_announcement text DEFAULT ''` },
  { table: 'live_sessions', column: 'stream_tier', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS stream_tier text NOT NULL DEFAULT 'STANDARD'` },
  { table: 'live_sessions', column: 'registered_viewer_count', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS registered_viewer_count integer NOT NULL DEFAULT 0` },
  { table: 'live_sessions', column: 'guest_viewer_count', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS guest_viewer_count integer NOT NULL DEFAULT 0` },
  { table: 'live_sessions', column: 'cloudflare_live_input_id', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS cloudflare_live_input_id text` },
  { table: 'live_sessions', column: 'cloudflare_whip_url', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS cloudflare_whip_url text` },
  { table: 'live_sessions', column: 'cloudflare_whep_url', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS cloudflare_whep_url text` },
  { table: 'live_sessions', column: 'cloudflare_hls_url', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS cloudflare_hls_url text` },
  { table: 'live_sessions', column: 'cloudflare_rtmps_url', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS cloudflare_rtmps_url text` },
  { table: 'live_sessions', column: 'cloudflare_stream_key_enc', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS cloudflare_stream_key_enc text` },
  { table: 'live_sessions', column: 'recording_enabled', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS recording_enabled boolean NOT NULL DEFAULT false` },
  { table: 'live_sessions', column: 'livekit_egress_id', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS livekit_egress_id text` },
  { table: 'live_sessions', column: 'audio_mix_status', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS audio_mix_status text NOT NULL DEFAULT 'IDLE'` },
  { table: 'live_sessions', column: 'active_voice_mode', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS active_voice_mode text NOT NULL DEFAULT 'PRIVATE'` },
  { table: 'live_sessions', column: 'voice_max_participants', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS voice_max_participants integer NOT NULL DEFAULT 1` },
  { table: 'live_sessions', column: 'stream_duration_seconds', ddl: `ALTER TABLE live_sessions ADD COLUMN IF NOT EXISTS stream_duration_seconds integer NOT NULL DEFAULT 0` },
];

const REQUIRED_TABLES: Array<{ table: string; statements: string[] }> = [
  {
    table: 'voice_requests',
    statements: [
      `CREATE TABLE IF NOT EXISTS voice_requests (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        session_id uuid NOT NULL REFERENCES live_sessions(id),
        user_id uuid NOT NULL REFERENCES users(id),
        market_id text,
        display_name text NOT NULL,
        status text NOT NULL DEFAULT 'WAITING',
        requested_mode text NOT NULL DEFAULT 'PRIVATE',
        topic text DEFAULT '',
        queue_position integer NOT NULL DEFAULT 1,
        public_consent_confirmed_at timestamp,
        handled_by_user_id uuid REFERENCES users(id),
        decline_reason text,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now(),
        ended_at timestamp
      )`,
      `CREATE INDEX IF NOT EXISTS voice_requests_session_status_idx ON voice_requests (session_id, status)`,
      `CREATE INDEX IF NOT EXISTS voice_requests_session_user_idx ON voice_requests (session_id, user_id)`,
    ],
  },
  {
    table: 'voice_sessions',
    statements: [
      `CREATE TABLE IF NOT EXISTS voice_sessions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        session_id uuid NOT NULL REFERENCES live_sessions(id),
        trader_id uuid NOT NULL REFERENCES trader_profiles(id),
        customer_user_id uuid NOT NULL REFERENCES users(id),
        customer_market_id text,
        customer_name text NOT NULL,
        request_id uuid REFERENCES voice_requests(id),
        mode text NOT NULL DEFAULT 'PRIVATE',
        status text NOT NULL DEFAULT 'ACTIVE',
        is_muted boolean NOT NULL DEFAULT true,
        private_seconds integer NOT NULL DEFAULT 0,
        public_seconds integer NOT NULL DEFAULT 0,
        total_seconds integer NOT NULL DEFAULT 0,
        last_mode_switch_at timestamp NOT NULL DEFAULT now(),
        last_heartbeat_at timestamp NOT NULL DEFAULT now(),
        disconnected_at timestamp,
        ended_reason text,
        reminder_count integer NOT NULL DEFAULT 0,
        last_reminder_at timestamp,
        started_at timestamp NOT NULL DEFAULT now(),
        ended_at timestamp
      )`,
      `CREATE INDEX IF NOT EXISTS voice_sessions_session_status_idx ON voice_sessions (session_id, status)`,
      `CREATE INDEX IF NOT EXISTS voice_sessions_trader_started_idx ON voice_sessions (trader_id, started_at)`,
    ],
  },
  {
    table: 'voice_usage_records',
    statements: [
      `CREATE TABLE IF NOT EXISTS voice_usage_records (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        trader_id uuid NOT NULL REFERENCES trader_profiles(id),
        month_key text NOT NULL,
        private_minutes numeric(12, 2) NOT NULL DEFAULT '0.00',
        public_minutes numeric(12, 2) NOT NULL DEFAULT '0.00',
        total_minutes numeric(12, 2) NOT NULL DEFAULT '0.00',
        session_count integer NOT NULL DEFAULT 0,
        cloudflare_broadcast_minutes numeric(12, 2) NOT NULL DEFAULT '0.00',
        cloudflare_delivery_minutes numeric(12, 2) NOT NULL DEFAULT '0.00',
        estimated_livekit_usd numeric(10, 4) NOT NULL DEFAULT '0.0000',
        estimated_cloudflare_usd numeric(10, 4) NOT NULL DEFAULT '0.0000',
        provider_reported_livekit_usd numeric(10, 4),
        provider_reported_cloudflare_usd numeric(10, 4),
        updated_at timestamp NOT NULL DEFAULT now()
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS voice_usage_trader_month_idx ON voice_usage_records (trader_id, month_key)`,
      `CREATE INDEX IF NOT EXISTS voice_usage_month_idx ON voice_usage_records (month_key)`,
    ],
  },
  {
    table: 'verification_codes',
    statements: [
      `CREATE TABLE IF NOT EXISTS verification_codes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id),
        channel text NOT NULL DEFAULT 'WHATSAPP_NOVU',
        target_phone text NOT NULL,
        target_email text NOT NULL,
        code_hash text NOT NULL,
        attempts integer NOT NULL DEFAULT 0,
        expires_at timestamp NOT NULL,
        used_at timestamp,
        created_at timestamp NOT NULL DEFAULT now()
      )`,
    ],
  },
  {
    table: 'product_reports',
    statements: [
      `CREATE TABLE IF NOT EXISTS product_reports (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        product_id uuid NOT NULL REFERENCES products(id),
        reporter_user_id uuid REFERENCES users(id),
        reason text NOT NULL,
        details text DEFAULT '',
        status text NOT NULL DEFAULT 'OPEN',
        resolution_notes text,
        resolved_by_user_id uuid REFERENCES users(id),
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      )`,
    ],
  },
];

let inFlightSync: Promise<boolean> | null = null;
let lastSuccessAt = 0;

/**
 * Checks information_schema first (read-only) so databases that are already up to date
 * never execute unnecessary DDL (avoiding PostgreSQL 15+ code 42501 permission errors).
 * Only runs missing ALTER TABLE / CREATE TABLE statements when drift is actually detected.
 */
export async function ensureRuntimeSchema(options?: { force?: boolean }): Promise<boolean> {
  if (!options?.force && lastSuccessAt > 0 && Date.now() - lastSuccessAt < 5 * 60_000) {
    return true;
  }
  if (inFlightSync) {
    return inFlightSync;
  }

  const host = process.env['SQL_HOST'];
  const database = process.env['SQL_DB_NAME'];
  const user = process.env['SQL_ADMIN_USER'] || process.env['SQL_USER'];
  const password = process.env['SQL_ADMIN_USER']
    ? process.env['SQL_ADMIN_PASSWORD'] || process.env['SQL_PASSWORD']
    : process.env['SQL_PASSWORD'];

  if (!host || !database || !user) {
    return false;
  }

  inFlightSync = (async () => {
    const adminPool = new Pool({
      host,
      database,
      user,
      password,
      max: 1,
      connectionTimeoutMillis: 15_000,
      idleTimeoutMillis: 10_000,
    });
    adminPool.on('error', (err: Error & { code?: string }) => {
      console.warn(`Runtime schema sync pool reset (${err?.code || 'CLOSED'}): ${err?.message || 'idle close'}`);
    });

    try {
      // Step 1: Read-only check against information_schema — avoids DDL entirely when synced
      const colResult = await adminPool.query<{ table_name: string; column_name: string }>(
        `SELECT table_name, column_name
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = ANY($1::text[])`,
        [['users', 'platform_settings', 'trader_profiles', 'live_sessions', 'voice_requests', 'voice_sessions', 'voice_usage_records', 'verification_codes', 'product_reports']],
      );

      const existingTables = new Set<string>();
      const existingCols = new Set<string>();
      for (const row of colResult.rows) {
        existingTables.add(row.table_name);
        existingCols.add(`${row.table_name}.${row.column_name}`);
      }

      const missingColumnDdls = REQUIRED_COLUMNS.filter(
        (c) => existingTables.has(c.table) && !existingCols.has(`${c.table}.${c.column}`),
      ).map((c) => c.ddl);

      const missingTableDdls = REQUIRED_TABLES.filter(
        (t) => !existingTables.has(t.table),
      ).flatMap((t) => t.statements);

      const pendingStatements = [...missingColumnDdls, ...missingTableDdls];
      if (pendingStatements.length === 0) {
        lastSuccessAt = Date.now();
        console.log('Runtime schema sync verified (all required tables & columns already present; no DDL needed).');
        return true;
      }

      // Step 2: Apply ONLY genuinely missing statements
      let applied = 0;
      let permissionDenied = false;
      for (const stmt of pendingStatements) {
        try {
          await adminPool.query(stmt);
          applied++;
        } catch (err) {
          const pgCode = (err as { code?: string })?.code || 'unknown';
          const pgMsg = (err as { message?: string })?.message || 'DDL skipped';
          if (pgCode === '42501') {
            permissionDenied = true;
            break;
          }
          console.warn(`Runtime schema sync skipped statement (code=${pgCode}): ${pgMsg}`);
        }
      }

      if (permissionDenied) {
        console.warn(
          `Runtime schema sync needs schema migration privileges (42501) to apply ${pendingStatements.length - applied} missing schema update(s).`,
        );
        return false;
      }

      lastSuccessAt = Date.now();
      console.log(`Runtime schema sync applied ${applied} missing schema update(s).`);
      return true;
    } catch (err) {
      const pgCode = (err as { code?: string })?.code || 'unknown';
      console.warn(`Runtime schema sync check deferred (code=${pgCode}).`);
      return false;
    } finally {
      await adminPool.end().catch(() => {});
      inFlightSync = null;
    }
  })();

  return inFlightSync;
}
