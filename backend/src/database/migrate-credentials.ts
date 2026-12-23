import { pool } from './connection';

export async function migrateCredentials() {
  try {
    // ── Table principale ──────────────────────────────────────────────────────
    // Colonnes sensibles (password, api_key, notes) : stockées chiffrées AES-256-GCM
    // via le service encryption.ts. Jamais en clair en base.
    await pool.query(`
      CREATE TABLE IF NOT EXISTS credentials (
        id            SERIAL       PRIMARY KEY,
        customer_id   INTEGER      REFERENCES customers(id) ON DELETE CASCADE,
        project_id    INTEGER      REFERENCES projects(id)  ON DELETE SET NULL,
        label         VARCHAR(255) NOT NULL,
        type          VARCHAR(100) NOT NULL DEFAULT 'other',
        environment   VARCHAR(50)  DEFAULT 'production',

        -- Données non-sensibles (lisibles, filtrables)
        url           TEXT,
        username      TEXT,
        host          TEXT,
        port          VARCHAR(20),

        -- Données sensibles (chiffrées AES-256-GCM)
        password      TEXT,
        api_key       TEXT,
        notes         TEXT,

        tags          JSONB        DEFAULT '[]',
        is_active     BOOLEAN      DEFAULT true,
        is_favorite   BOOLEAN      DEFAULT false,
        expires_at    DATE,

        created_by    INTEGER      REFERENCES users(id) ON DELETE SET NULL,
        created_at    TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
        updated_at    TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // ── Journal d'audit ───────────────────────────────────────────────────────
    // Enregistre toute action sensible : reveal, create, update, delete.
    // Conservé même après suppression du credential (ON DELETE CASCADE supprime
    // les logs avec le credential — à adapter si audit long terme requis).
    await pool.query(`
      CREATE TABLE IF NOT EXISTS credential_audit_logs (
        id              SERIAL      PRIMARY KEY,
        credential_id   INTEGER     REFERENCES credentials(id) ON DELETE CASCADE,
        user_id         INTEGER     REFERENCES users(id)       ON DELETE SET NULL,
        action          VARCHAR(50) NOT NULL,       -- create | update | delete | reveal
        field_accessed  VARCHAR(100),               -- password | api_key | notes (pour reveal)
        meta            JSONB       DEFAULT '{}',   -- context additionnel (label, champs modifiés…)
        ip_address      VARCHAR(45),
        user_agent      TEXT,
        created_at      TIMESTAMP   DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // ── Index de performance ──────────────────────────────────────────────────
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_cred_customer  ON credentials(customer_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_cred_project   ON credentials(project_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_cred_type      ON credentials(type)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_cred_active    ON credentials(is_active)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_cred_favorite  ON credentials(is_favorite)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_audit_cred     ON credential_audit_logs(credential_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_audit_user     ON credential_audit_logs(user_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_audit_action   ON credential_audit_logs(action)`);

    console.log('✅ Migration credentials terminée');
  } catch (error) {
    console.error('Error during credentials migration:', error);
    throw error;
  }
}
