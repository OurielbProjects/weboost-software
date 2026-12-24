import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { pool } from '../database/connection';
import { authenticate, requireAdmin, AuthRequest } from '../middleware/auth';

const router = express.Router();

// Configuration multer pour upload de fichiers
const upload = multer({
  dest: 'uploads/contracts/',
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    const allowedTypes = /pdf|doc|docx/;
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);
    
    if (mimetype && extname) {
      return cb(null, true);
    }
    cb(new Error('Seuls les fichiers PDF, DOC et DOCX sont autorisés'));
  }
});

// Ensure uploads directory exists
if (!fs.existsSync('uploads/contracts/')) {
  fs.mkdirSync('uploads/contracts/', { recursive: true });
}

import { ensureSiteForCustomer } from '../services/sites';

const truthy = (v: any) => v === true || v === 'true' || v === '1' || v === 1 || v === 'on';
const money = (v: any) => (v === '' || v === null || v === undefined || isNaN(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
function cleanExtras(v: any) {
  let arr: any[] = [];
  try { arr = typeof v === 'string' ? JSON.parse(v) : Array.isArray(v) ? v : []; } catch { arr = []; }
  return arr
    .filter((e) => e && String(e.label || '').trim())
    .slice(0, 50)
    .map((e) => ({
      id: String(e.id || Math.random().toString(36).slice(2, 10)),
      label: String(e.label).trim().slice(0, 120),
      amount: money(e.amount) || 0,
      recurring: truthy(e.recurring),
      month: !truthy(e.recurring) && /^\d{4}-\d{2}$/.test(String(e.month || '')) ? String(e.month) : null,
      note: e.note ? String(e.note).slice(0, 300) : undefined,
    }));
}
const ACCOUNT_TYPES = ['client', 'internal'];
const vatRate = (v: any) => (v === '' || v === null || v === undefined || isNaN(Number(v)) || Number(v) < 0 || Number(v) > 50 ? null : Math.round(Number(v) * 100) / 100);
const CURRENCIES = ['ILS', 'EUR', 'USD', 'GBP'];

// Get all customers
router.get('/', authenticate, async (req: AuthRequest, res) => {
  try {
    let query = 'SELECT * FROM customers';
    const params: any[] = [];

    // Les clients ne voient que leurs propres données
    if (req.userRole === 'client') {
      query += ' WHERE user_id = $1';
      params.push(req.userId);
    }

    query += ' ORDER BY created_at DESC';

    const result = await pool.query(query, params);
    res.json({ customers: result.rows });
  } catch (error) {
    console.error('Get customers error:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Get customer by ID
router.get('/:id', authenticate, async (req: AuthRequest, res) => {
  try {
    const { id } = req.params;
    
    let query = 'SELECT * FROM customers WHERE id = $1';
    const params: any[] = [id];

    // Les clients ne voient que leurs propres données
    if (req.userRole === 'client') {
      query += ' AND user_id = $2';
      params.push(req.userId);
    }

    const result = await pool.query(query, params);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Client non trouvé' });
    }

    res.json({ customer: result.rows[0] });
  } catch (error) {
    console.error('Get customer error:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Create customer
router.post('/', authenticate, requireAdmin, upload.single('contract'), async (req, res) => {
  try {
    const {
      name,
      email,
      phone,
      address,
      company_number,
      website_url,
      custom_fields = '{}',
      collaboration_start_date,
      services = '[]',
      api_keys = '[]',
      user_id,
      account_type,
      monthly_fee,
      billing_currency,
      extra_services,
      price_basis,
      vat_rate,
    } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'Le nom est requis' });
    }

    let contract_file_path = null;
    if (req.file) {
      contract_file_path = req.file.path;
    }

        const result = await pool.query(
          `INSERT INTO customers (
            name, email, phone, address, company_number, website_url, contract_file_path,
            custom_fields, collaboration_start_date, services, api_keys, user_id, created_by,
            account_type, monthly_fee, billing_currency, extra_services, price_basis, vat_rate
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
          RETURNING *`,
          [
            name, email, phone, address, company_number || null, website_url, contract_file_path,
            typeof custom_fields === 'string' ? custom_fields : JSON.stringify(custom_fields),
            collaboration_start_date || null,
            typeof services === 'string' ? services : JSON.stringify(services),
            typeof api_keys === 'string' ? api_keys : JSON.stringify(api_keys),
            user_id ? parseInt(user_id) : null,
            (req as AuthRequest).userId,
            ACCOUNT_TYPES.includes(account_type) ? account_type : 'client',
            money(monthly_fee),
            CURRENCIES.includes(billing_currency) ? billing_currency : 'ILS',
            JSON.stringify(cleanExtras(extra_services)),
            price_basis === 'TTC' ? 'TTC' : 'HT',
            vatRate(vat_rate) ?? (CURRENCIES.includes(billing_currency) && billing_currency !== 'ILS' ? 0 : 18),
          ]
        );

    await ensureSiteForCustomer(result.rows[0].id).catch((e) => console.warn('Site:', e.message));
    res.status(201).json({ customer: result.rows[0] });
  } catch (error) {
    console.error('Create customer error:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Update customer
router.put('/:id', authenticate, requireAdmin, upload.single('contract'), async (req, res) => {
  try {
    const { id } = req.params;
    const {
      name,
      email,
      phone,
      address,
      company_number,
      website_url,
      custom_fields,
      collaboration_start_date,
      services,
      api_keys,
      user_id,
      is_active_client,
      account_type,
      monthly_fee,
      billing_currency,
      extra_services,
      price_basis,
      vat_rate,
    } = req.body;

    const updates: string[] = [];
    const values: any[] = [];
    let paramCount = 1;

    if (name !== undefined) {
      updates.push(`name = $${paramCount++}`);
      values.push(name);
    }
    if (email !== undefined) {
      updates.push(`email = $${paramCount++}`);
      values.push(email);
    }
    if (phone !== undefined) {
      updates.push(`phone = $${paramCount++}`);
      values.push(phone);
    }
    if (address !== undefined) {
      updates.push(`address = $${paramCount++}`);
      values.push(address);
    }
    if (company_number !== undefined) {
      updates.push(`company_number = $${paramCount++}`);
      values.push(company_number);
    }
    if (website_url !== undefined) {
      updates.push(`website_url = $${paramCount++}`);
      values.push(website_url);
    }
    if (req.file) {
      // Supprimer l'ancien fichier si existe
      const oldCustomer = await pool.query('SELECT contract_file_path FROM customers WHERE id = $1', [id]);
      if (oldCustomer.rows[0]?.contract_file_path && fs.existsSync(oldCustomer.rows[0].contract_file_path)) {
        fs.unlinkSync(oldCustomer.rows[0].contract_file_path);
      }
      updates.push(`contract_file_path = $${paramCount++}`);
      values.push(req.file.path);
    }
    if (custom_fields !== undefined) {
      updates.push(`custom_fields = $${paramCount++}`);
      values.push(typeof custom_fields === 'string' ? custom_fields : JSON.stringify(custom_fields));
    }
    if (collaboration_start_date !== undefined) {
      updates.push(`collaboration_start_date = $${paramCount++}`);
      values.push(collaboration_start_date || null);
    }
    if (services !== undefined) {
      updates.push(`services = $${paramCount++}`);
      values.push(typeof services === 'string' ? services : JSON.stringify(services));
    }
    if (api_keys !== undefined) {
      updates.push(`api_keys = $${paramCount++}`);
      values.push(typeof api_keys === 'string' ? api_keys : JSON.stringify(api_keys));
    }
    if (user_id !== undefined) {
      updates.push(`user_id = $${paramCount++}`);
      values.push(user_id ? parseInt(user_id) : null);
    }
    if (is_active_client !== undefined) {
      updates.push(`is_active_client = $${paramCount++}`);
      values.push(truthy(is_active_client));
    }
    if (account_type !== undefined && ACCOUNT_TYPES.includes(account_type)) {
      updates.push(`account_type = $${paramCount++}`);
      values.push(account_type);
    }
    if (monthly_fee !== undefined) {
      updates.push(`monthly_fee = $${paramCount++}`);
      values.push(money(monthly_fee));
    }
    if (billing_currency !== undefined && CURRENCIES.includes(billing_currency)) {
      updates.push(`billing_currency = $${paramCount++}`);
      values.push(billing_currency);
    }
    if (price_basis === 'HT' || price_basis === 'TTC') {
      updates.push(`price_basis = $${paramCount++}`);
      values.push(price_basis);
    }
    if (vat_rate !== undefined && vatRate(vat_rate) !== null) {
      updates.push(`vat_rate = $${paramCount++}`);
      values.push(vatRate(vat_rate));
    }
    if (extra_services !== undefined) {
      updates.push(`extra_services = $${paramCount++}`);
      values.push(JSON.stringify(cleanExtras(extra_services)));
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'Aucune modification à apporter' });
    }

    updates.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(id);

    const result = await pool.query(
      `UPDATE customers SET ${updates.join(', ')} WHERE id = $${paramCount} RETURNING *`,
      values
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Client non trouvé' });
    }

    if (website_url !== undefined || is_active_client !== undefined) await ensureSiteForCustomer(result.rows[0].id).catch((e) => console.warn('Site:', e.message));
    res.json({ customer: result.rows[0] });
  } catch (error) {
    console.error('Update customer error:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Delete customer (admin only)
router.delete('/:id', authenticate, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    
    // Supprimer le fichier de contrat si existe
    const customer = await pool.query('SELECT contract_file_path FROM customers WHERE id = $1', [id]);
    if (customer.rows[0]?.contract_file_path && fs.existsSync(customer.rows[0].contract_file_path)) {
      fs.unlinkSync(customer.rows[0].contract_file_path);
    }

    const result = await pool.query('DELETE FROM customers WHERE id = $1 RETURNING id', [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Client non trouvé' });
    }

    res.json({ message: 'Client supprimé' });
  } catch (error) {
    console.error('Delete customer error:', error);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

export default router;

