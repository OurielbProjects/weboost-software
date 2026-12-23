import { pool } from './connection';

// Surveillance des sites en temps réel : historique des vérifications, incidents, réglages (Telegram)
export async function migrateMonitoring() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS monitor_checks (
        id BIGSERIAL PRIMARY KEY,
        project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
        checked_at TIMESTAMPTZ DEFAULT NOW(),
        ok BOOLEAN NOT NULL,
        state VARCHAR(20) NOT NULL DEFAULT 'up',
        status_code INTEGER,
        response_ms INTEGER,
        cause VARCHAR(40),
        detail TEXT
      )
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_monitor_checks_project_time ON monitor_checks(project_id, checked_at DESC)`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS monitor_incidents (
        id SERIAL PRIMARY KEY,
        project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
        kind VARCHAR(20) NOT NULL DEFAULT 'down',
        cause VARCHAR(40) NOT NULL,
        detail TEXT,
        started_at TIMESTAMPTZ DEFAULT NOW(),
        resolved_at TIMESTAMPTZ,
        notified BOOLEAN DEFAULT false
      )
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_monitor_incidents_project ON monitor_incidents(project_id, started_at DESC)`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS app_settings (
        key VARCHAR(100) PRIMARY KEY,
        value JSONB,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    console.log('✅ Migration surveillance: tables prêtes');
  } catch (error) {
    console.error('❌ Migration surveillance:', error);
    throw error;
  }
}

export async function getSetting<T = any>(key: string): Promise<T | null> {
  const r = await pool.query(`SELECT value FROM app_settings WHERE key = $1`, [key]);
  return r.rows[0]?.value ?? null;
}

export async function setSetting(key: string, value: any) {
  await pool.query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, JSON.stringify(value)]
  );
}
