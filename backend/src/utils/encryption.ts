/**
 * Service de chiffrement AES-256-GCM
 *
 * Choix techniques :
 *  - AES-256-GCM : chiffrement authentifié → détecte toute altération des données
 *  - IV aléatoire (16 octets) par opération → deux chiffrements du même texte donnent
 *    des résultats différents (sécurité sémantique)
 *  - Auth tag (16 octets) → intégrité garantie, les données modifiées sont rejetées
 *  - Clé stockée uniquement dans l'env var ENCRYPTION_KEY, jamais en base ou dans le code
 *  - Module crypto natif Node.js → aucune dépendance externe
 *
 * Format de sortie : base64(iv):base64(authTag):base64(ciphertext)
 *
 * Rotation future des clés :
 *  - Ajouter ENCRYPTION_KEY_v2 dans .env
 *  - Déchiffrer avec l'ancienne clé, re-chiffrer avec la nouvelle
 *  - La fonction isEncrypted() permet de détecter les entrées déjà chiffrées
 */

import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

const ALGORITHM  = 'aes-256-gcm';
const IV_LENGTH  = 16;   // 128 bits
const KEY_LENGTH = 32;   // 256 bits

/** Lit et valide la clé depuis l'environnement. Lève une erreur claire si absente. */
function getKey(): Buffer {
  const raw = process.env.ENCRYPTION_KEY;
  if (!raw) {
    throw new Error(
      '[Encryption] ENCRYPTION_KEY est absent. ' +
      'Générez-en un avec : node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))" ' +
      'et ajoutez-le dans votre fichier .env'
    );
  }
  const key = Buffer.from(raw, 'hex');
  if (key.length !== KEY_LENGTH) {
    throw new Error(
      `[Encryption] ENCRYPTION_KEY invalide : doit faire ${KEY_LENGTH * 2} caractères hex (32 octets). ` +
      `Longueur reçue : ${raw.length}`
    );
  }
  return key;
}

/**
 * Chiffre une valeur sensible.
 * @param plaintext  Valeur en clair (mot de passe, clé API, note…)
 * @returns          Chaîne chiffrée au format iv:authTag:ciphertext (tout en base64)
 */
export function encrypt(plaintext: string): string {
  if (!plaintext) return '';
  const key       = getKey();
  const iv        = randomBytes(IV_LENGTH);
  const cipher    = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return [
    iv.toString('base64'),
    authTag.toString('base64'),
    encrypted.toString('base64'),
  ].join(':');
}

/**
 * Déchiffre une valeur produite par encrypt().
 * Lève une erreur si le tag d'authentification est invalide (données altérées).
 */
export function decrypt(ciphertext: string): string {
  if (!ciphertext) return '';
  const key   = getKey();
  const parts = ciphertext.split(':');
  if (parts.length !== 3) {
    throw new Error('[Encryption] Format de ciphertext invalide (attendu : iv:authTag:data)');
  }
  const [ivB64, authTagB64, encryptedB64] = parts;
  const iv        = Buffer.from(ivB64,        'base64');
  const authTag   = Buffer.from(authTagB64,   'base64');
  const encrypted = Buffer.from(encryptedB64, 'base64');
  const decipher  = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]).toString('utf8');
}

/**
 * Vérifie si une valeur est déjà chiffrée (format iv:authTag:data).
 * Utile lors d'une migration ou rotation de clé.
 */
export function isEncrypted(value: string): boolean {
  if (!value) return false;
  const parts = value.split(':');
  return parts.length === 3 && parts.every((p) => p.length > 0);
}
