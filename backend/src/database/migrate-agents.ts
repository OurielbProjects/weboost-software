import { pool } from './connection';

// Tables de la plateforme d'agents IA (bureau des agents, file de validation, conversations)
export async function migrateAgents() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS agents (
        id SERIAL PRIMARY KEY,
        slug VARCHAR(100) UNIQUE NOT NULL,
        name VARCHAR(255) NOT NULL,
        role VARCHAR(255) NOT NULL,
        type VARCHAR(50) NOT NULL CHECK (type IN ('secretary', 'client', 'accounting', 'marketing')),
        customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE,
        color VARCHAR(20) DEFAULT '#22d3ee',
        instructions TEXT DEFAULT '',
        enabled BOOLEAN DEFAULT true,
        position INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS agent_reports (
        id SERIAL PRIMARY KEY,
        agent_id INTEGER REFERENCES agents(id) ON DELETE CASCADE,
        summary TEXT NOT NULL,
        highlights JSONB DEFAULT '[]',
        metrics JSONB DEFAULT '{}',
        source VARCHAR(20) DEFAULT 'ai',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS agent_queue_items (
        id SERIAL PRIMARY KEY,
        agent_id INTEGER REFERENCES agents(id) ON DELETE CASCADE,
        customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
        title VARCHAR(500) NOT NULL,
        detail TEXT DEFAULT '',
        kind VARCHAR(20) DEFAULT 'task' CHECK (kind IN ('task', 'message', 'info')),
        payload JSONB DEFAULT '{}',
        status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        decided_at TIMESTAMP
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS agent_messages (
        id SERIAL PRIMARY KEY,
        agent_id INTEGER REFERENCES agents(id) ON DELETE CASCADE,
        role VARCHAR(20) NOT NULL CHECK (role IN ('user', 'assistant')),
        content TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS agent_runs (
        id SERIAL PRIMARY KEY,
        trigger VARCHAR(20) DEFAULT 'manual',
        status VARCHAR(20) DEFAULT 'running',
        error TEXT,
        started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        finished_at TIMESTAMP
      )
    `);

    await pool.query(`CREATE INDEX IF NOT EXISTS idx_agent_reports_agent ON agent_reports(agent_id, created_at DESC)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_agent_queue_status ON agent_queue_items(status, created_at DESC)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_agent_messages_agent ON agent_messages(agent_id, created_at)`);

    // Horodatages avec fuseau horaire : l'heure affichée est juste quel que soit le fuseau du serveur
    const cols: [string, string][] = [
      ['agents', 'created_at'], ['agents', 'updated_at'], ['agent_reports', 'created_at'],
      ['agent_queue_items', 'created_at'], ['agent_queue_items', 'decided_at'], ['agent_messages', 'created_at'],
      ['agent_runs', 'started_at'], ['agent_runs', 'finished_at'],
    ];
    for (const [table, col] of cols) {
      const t = await pool.query(
        `SELECT data_type FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`, [table, col]
      );
      if (t.rows[0]?.data_type === 'timestamp without time zone') {
        await pool.query(`ALTER TABLE ${table} ALTER COLUMN ${col} TYPE TIMESTAMPTZ USING ${col} AT TIME ZONE current_setting('TimeZone')`);
      }
    }

    console.log('✅ Migration agents: tables prêtes');
  } catch (error) {
    console.error('Error during agents migration:', error);
    throw error;
  }
}
