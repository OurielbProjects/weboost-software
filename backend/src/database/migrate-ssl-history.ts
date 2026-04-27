import { pool } from './connection';

export async function migrateSSLAndHistory() {
  try {
    await pool.query(`
      ALTER TABLE projects
      ADD COLUMN IF NOT EXISTS ssl_data JSONB DEFAULT '{}'
    `);

    await pool.query(`
      ALTER TABLE projects
      ADD COLUMN IF NOT EXISTS last_analyzed_at TIMESTAMP
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS project_snapshots (
        id SERIAL PRIMARY KEY,
        project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
        health_score INTEGER,
        performance_score INTEGER,
        accessibility_score INTEGER,
        seo_score INTEGER,
        best_practices_score INTEGER,
        broken_links_count INTEGER,
        server_status VARCHAR(50),
        response_time INTEGER,
        ssl_valid BOOLEAN,
        ssl_days_until_expiry INTEGER,
        recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_snapshots_project_recorded
      ON project_snapshots(project_id, recorded_at DESC)
    `);

    console.log('✅ SSL and history migration completed');
  } catch (error) {
    console.error('Error in SSL/history migration:', error);
    throw error;
  }
}
