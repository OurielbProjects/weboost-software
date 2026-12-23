/**
 * Routes /api/credentials
 *
 * Principes de sécurité appliqués :
 *  1. Admin-only sur tous les endpoints
 *  2. Les champs sensibles (password, api_key, notes) ne sont JAMAIS renvoyés
 *     dans les listes ni dans GET /:id — uniquement via GET /:id/reveal
 *  3. Chaque révélation est journalisée avec user, IP, date, champ accédé
 *  4. Les mots de passe ne sont JAMAIS loggés (console ou audit)
 *  5. Chaque création/modification/suppression produit une entrée d'audit
 *  6. Les requêtes utilisent des paramètres préparés ($1, $2…) — injection impossible
 */

import express from 'express';
import { pool } from '../database/connection';
import { authenticate, requireAdmin, AuthRequest } from '../middleware/auth';
import { encrypt, decrypt } from '../utils/encryption';

const router = express.Router();

// ─── Constantes ────────────────────────────────────────────────────────────────

/** Champs sensibles stockés chiffrés. Seuls ceux-ci peuvent être révélés. */
const SENSITIVE_FIELDS = ['password', 'api_key', 'notes'] as const;
type SensitiveField = (typeof SENSITIVE_FIELDS)[number];

/**
 * Colonnes renvoyées dans les listes et le détail.
 * Les colonnes sensibles sont EXCLUES — seule leur présence (has_*) est indiquée.
 */
const PUBLIC_SELECT = `
  c.id,
  c.label,
  c.type,
  c.environment,
  c.url,
  c.username,
  c.host,
  c.port,
  c.tags,
  c.is_active,
  c.is_favorite,
  c.expires_at,
  c.created_at,
  c.updated_at,
  c.customer_id,
  cu.name   AS customer_name,
  c.project_id,
  p.domain  AS project_domain,
  (c.password IS NOT NULL AND c.password <> '') AS has_password,
  (c.api_key  IS NOT NULL AND c.api_key  <> '') AS has_api_key,
  (c.notes    IS NOT NULL AND c.notes    <> '') AS has_notes
`;

// ─── Helpers ───────────────────────────────────────────────────────────────────

/** Enregistre une action dans le journal d'audit. Non-bloquant en cas d'erreur. */
async function writeAuditLog(
  credential_id : number,
  user_id       : number | undefined,
  action        : string,
  field_accessed: string | null,
  ip            : string,
  ua            : string,
  meta          : object = {},
): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO credential_audit_logs
         (credential_id, user_id, action, field_accessed, ip_address, user_agent, meta)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [credential_id, user_id ?? null, action, field_accessed,
       ip.replace('::ffff:', ''), ua, JSON.stringify(meta)],
    );
  } catch (err) {
    // Ne jamais crasher le flux principal à cause du log
    console.error('[Credentials audit] Échec écriture log :', err);
  }
}

/** Chiffre les champs sensibles présents dans un objet. */
function encryptFields(data: Record<string, any>): Record<string, any> {
  const result = { ...data };
  for (const field of SENSITIVE_FIELDS) {
    if (result[field] !== undefined && result[field] !== null && result[field] !== '') {
      result[field] = encrypt(String(result[field]));
    } else if (result[field] === '') {
      result[field] = null; // vide → null en base
    }
  }
  return result;
}

// ─── GET / — liste sans données sensibles ─────────────────────────────────────

router.get('/', authenticate, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { customer_id, project_id, type, environment, is_active, is_favorite, search, tag } = req.query;

    let where = 'WHERE 1=1';
    const params: any[] = [];
    let n = 1;

    if (customer_id) { where += ` AND c.customer_id = $${n++}`;   params.push(Number(customer_id)); }
    if (project_id)  { where += ` AND c.project_id  = $${n++}`;   params.push(Number(project_id)); }
    if (type)        { where += ` AND c.type = $${n++}`;           params.push(type); }
    if (environment) { where += ` AND c.environment = $${n++}`;    params.push(environment); }
    if (is_active !== undefined && is_active !== '') {
                       where += ` AND c.is_active = $${n++}`;      params.push(is_active === 'true'); }
    if (is_favorite === 'true') { where += ` AND c.is_favorite = true`; }
    if (tag) {
      where += ` AND c.tags @> $${n++}`;
      params.push(JSON.stringify([tag]));
    }
    if (search) {
      where += ` AND (
        c.label    ILIKE $${n}   OR
        c.url      ILIKE $${n}   OR
        c.username ILIKE $${n}   OR
        c.host     ILIKE $${n}   OR
        cu.name    ILIKE $${n}
      )`;
      params.push(`%${search}%`);
      n++;
    }

    const result = await pool.query(
      `SELECT ${PUBLIC_SELECT}
       FROM   credentials c
       LEFT JOIN customers cu ON c.customer_id = cu.id
       LEFT JOIN projects   p  ON c.project_id  = p.id
       ${where}
       ORDER BY c.is_favorite DESC, c.is_active DESC, c.updated_at DESC`,
      params,
    );

    return res.json({ credentials: result.rows });
  } catch (error) {
    console.error('GET /credentials error:', error);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ─── GET /:id — détail sans données sensibles ─────────────────────────────────

router.get('/:id', authenticate, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `SELECT ${PUBLIC_SELECT}
       FROM   credentials c
       LEFT JOIN customers cu ON c.customer_id = cu.id
       LEFT JOIN projects   p  ON c.project_id  = p.id
       WHERE c.id = $1`,
      [id],
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Credential non trouvé' });
    return res.json({ credential: result.rows[0] });
  } catch (error) {
    console.error('GET /credentials/:id error:', error);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ─── GET /:id/reveal?field=password|api_key|notes ─────────────────────────────
// Seul endpoint qui déchiffre et renvoie une donnée sensible.
// Audit obligatoire avant la réponse.

router.get('/:id/reveal', authenticate, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { id }   = req.params;
    const field    = (req.query.field as string || '').toLowerCase();

    if (!SENSITIVE_FIELDS.includes(field as SensitiveField)) {
      return res.status(400).json({ error: 'Champ non autorisé. Valeurs : password, api_key, notes' });
    }

    // Récupérer UNIQUEMENT le champ demandé — jamais tous d'un coup
    const result = await pool.query(
      `SELECT ${field}, label FROM credentials WHERE id = $1`,
      [id],
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Credential non trouvé' });

    const encrypted = result.rows[0][field];
    if (!encrypted) return res.json({ value: '' });

    const value = decrypt(encrypted);

    // Audit AVANT de répondre — si le log échoue, on répond quand même
    await writeAuditLog(
      Number(id), req.userId, 'reveal', field,
      req.ip || '', req.get('User-Agent') || '',
      { label: result.rows[0].label },
    );

    // Ne JAMAIS logger la valeur déchiffrée
    return res.json({ value });
  } catch (error) {
    console.error('GET /credentials/:id/reveal error:', error);
    return res.status(500).json({ error: 'Erreur lors du déchiffrement' });
  }
});

// ─── GET /:id/audit — journal d'audit ─────────────────────────────────────────

router.get('/:id/audit', authenticate, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `SELECT al.id, al.action, al.field_accessed, al.ip_address, al.created_at,
              u.name  AS user_name,
              u.email AS user_email
       FROM   credential_audit_logs al
       LEFT JOIN users u ON al.user_id = u.id
       WHERE  al.credential_id = $1
       ORDER BY al.created_at DESC
       LIMIT 200`,
      [id],
    );
    return res.json({ logs: result.rows });
  } catch (error) {
    console.error('GET /credentials/:id/audit error:', error);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ─── POST / — création ────────────────────────────────────────────────────────

router.post('/', authenticate, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const {
      customer_id, project_id, label, type, environment,
      url, username, password, api_key, host, port, notes,
      tags, is_active, is_favorite, expires_at,
    } = req.body;

    if (!label?.trim())    return res.status(400).json({ error: 'Le label est requis' });
    if (!customer_id)      return res.status(400).json({ error: 'Le client est requis' });

    // Chiffrement des champs sensibles
    const enc = encryptFields({ password, api_key, notes });

    const result = await pool.query(
      `INSERT INTO credentials
         (customer_id, project_id, label, type, environment,
          url, username, password, api_key, host, port, notes,
          tags, is_active, is_favorite, expires_at, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       RETURNING id, label`,
      [
        customer_id              || null,
        project_id               || null,
        label.trim(),
        type                     || 'other',
        environment              || 'production',
        url                      || null,
        username                 || null,
        enc.password             || null,
        enc.api_key              || null,
        host                     || null,
        port                     || null,
        enc.notes                || null,
        typeof tags === 'string' ? tags : JSON.stringify(tags ?? []),
        is_active  !== undefined ? Boolean(is_active)  : true,
        is_favorite !== undefined ? Boolean(is_favorite) : false,
        expires_at               || null,
        req.userId,
      ],
    );

    await writeAuditLog(
      result.rows[0].id, req.userId, 'create', null,
      req.ip || '', req.get('User-Agent') || '',
      { label: result.rows[0].label },
    );

    return res.status(201).json({ credential: result.rows[0] });
  } catch (error) {
    console.error('POST /credentials error:', error);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ─── PUT /:id — mise à jour partielle ────────────────────────────────────────
// Seuls les champs fournis dans le body sont mis à jour.
// Un champ sensible vide/absent = on ne touche pas à la valeur existante.

router.put('/:id', authenticate, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const {
      customer_id, project_id, label, type, environment,
      url, username, password, api_key, host, port, notes,
      tags, is_active, is_favorite, expires_at,
    } = req.body;

    const updates: string[] = [];
    const values: any[]     = [];
    let n = 1;

    const set = (col: string, val: any) => { updates.push(`${col} = $${n++}`); values.push(val); };

    if (customer_id  !== undefined) set('customer_id',  customer_id  || null);
    if (project_id   !== undefined) set('project_id',   project_id   || null);
    if (label        !== undefined) set('label',         label?.trim());
    if (type         !== undefined) set('type',          type);
    if (environment  !== undefined) set('environment',   environment);
    if (url          !== undefined) set('url',           url          || null);
    if (username     !== undefined) set('username',      username     || null);
    if (host         !== undefined) set('host',          host         || null);
    if (port         !== undefined) set('port',          port         || null);
    if (tags         !== undefined) set('tags', typeof tags === 'string' ? tags : JSON.stringify(tags));
    if (is_active    !== undefined) set('is_active',     Boolean(is_active));
    if (is_favorite  !== undefined) set('is_favorite',   Boolean(is_favorite));
    if (expires_at   !== undefined) set('expires_at',    expires_at || null);

    // Champs sensibles : mis à jour seulement si une valeur est fournie
    if (password  !== undefined && password  !== '') set('password',  encrypt(password));
    if (api_key   !== undefined && api_key   !== '') set('api_key',   encrypt(api_key));
    if (notes     !== undefined && notes     !== '') set('notes',     encrypt(notes));

    if (updates.length === 0) return res.status(400).json({ error: 'Aucune modification à appliquer' });

    updates.push('updated_at = CURRENT_TIMESTAMP');
    values.push(id);

    const result = await pool.query(
      `UPDATE credentials SET ${updates.join(', ')} WHERE id = $${n} RETURNING id, label`,
      values,
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Credential non trouvé' });

    // Pas de log des valeurs, seulement les noms des champs modifiés
    const modifiedFields = Object.keys(req.body).filter((k) => !SENSITIVE_FIELDS.includes(k as SensitiveField));
    const sensitiveModified = SENSITIVE_FIELDS.filter((f) => req.body[f] !== undefined && req.body[f] !== '');
    await writeAuditLog(
      Number(id), req.userId, 'update', null,
      req.ip || '', req.get('User-Agent') || '',
      { label: result.rows[0].label, fields: modifiedFields, sensitiveUpdated: sensitiveModified },
    );

    return res.json({ credential: result.rows[0] });
  } catch (error) {
    console.error('PUT /credentials/:id error:', error);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ─── DELETE /:id ───────────────────────────────────────────────────────────────

router.delete('/:id', authenticate, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    const existing = await pool.query(
      'SELECT id, label, customer_id FROM credentials WHERE id = $1', [id],
    );
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Credential non trouvé' });

    // Audit AVANT la suppression (les logs sont cascadés à la suppression)
    await writeAuditLog(
      Number(id), req.userId, 'delete', null,
      req.ip || '', req.get('User-Agent') || '',
      { label: existing.rows[0].label },
    );

    await pool.query('DELETE FROM credentials WHERE id = $1', [id]);
    return res.json({ message: 'Credential supprimé' });
  } catch (error) {
    console.error('DELETE /credentials/:id error:', error);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
});

export default router;
