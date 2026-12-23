import axios from 'axios';
import { getSetting, setSetting } from '../database/migrate-monitoring';

// Alertes Telegram : TELEGRAM_BOT_TOKEN dans backend/.env,
// l'identifiant de la conversation est détecté depuis le logiciel (Surveillance → Telegram).

const api = (method: string) => `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`;

export function isTelegramConfigured() {
  return !!process.env.TELEGRAM_BOT_TOKEN;
}

export async function getTelegramChatId(): Promise<string | null> {
  if (process.env.TELEGRAM_CHAT_ID) return process.env.TELEGRAM_CHAT_ID;
  const v = await getSetting<{ chatId: string }>('telegram');
  return v?.chatId || null;
}

export function escapeHtml(s: string) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Envoie un message (HTML). Ne lève jamais d'erreur : une alerte ratée ne doit rien casser.
export async function sendTelegram(html: string): Promise<boolean> {
  try {
    if (!isTelegramConfigured()) return false;
    const chatId = await getTelegramChatId();
    if (!chatId) return false;
    await axios.post(api('sendMessage'), {
      chat_id: chatId,
      text: html.slice(0, 4000),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }, { timeout: 15000 });
    return true;
  } catch (e: any) {
    console.error('Telegram error:', e.response?.data?.description || e.message);
    return false;
  }
}

// Cherche la dernière conversation qui a écrit au bot (après /start) et l'enregistre
export async function detectTelegramChat(): Promise<{ chatId: string; name: string } | null> {
  if (!isTelegramConfigured()) throw new Error('TELEGRAM_BOT_TOKEN manquant dans backend/.env');
  const r = await axios.get(api('getUpdates'), { timeout: 15000 });
  const updates: any[] = r.data?.result || [];
  for (let i = updates.length - 1; i >= 0; i--) {
    const chat = updates[i].message?.chat || updates[i].my_chat_member?.chat;
    if (chat?.id) {
      const name = chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || String(chat.id);
      await setSetting('telegram', { chatId: String(chat.id), name });
      return { chatId: String(chat.id), name };
    }
  }
  return null;
}

export async function telegramStatus() {
  const configured = isTelegramConfigured();
  const v = await getSetting<{ chatId: string; name: string }>('telegram');
  let bot: string | null = null;
  if (configured) {
    try {
      const me = await axios.get(api('getMe'), { timeout: 10000 });
      bot = me.data?.result?.username || null;
    } catch {
      bot = null;
    }
  }
  return {
    configured,
    bot,
    chatId: process.env.TELEGRAM_CHAT_ID || v?.chatId || null,
    chatName: v?.name || null,
  };
}
