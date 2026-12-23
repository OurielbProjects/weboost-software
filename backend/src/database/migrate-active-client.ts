import { pool } from './connection';

export async function migrateActiveClient() {
  try {
    // Ajouter la colonne is_active_client si elle n'existe pas
    await pool.query(`
      ALTER TABLE customers
      ADD COLUMN IF NOT EXISTS is_active_client BOOLEAN DEFAULT true
    `);

    console.log('✅ Migration active client: colonne is_active_client ajoutée');
  } catch (error) {
    console.error('Error during active client migration:', error);
    throw error;
  }
}
