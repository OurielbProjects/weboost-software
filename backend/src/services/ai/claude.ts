import axios from 'axios';

// Client minimal pour l'API Claude (Anthropic Messages API).
// La clé reste côté serveur (ANTHROPIC_API_KEY dans backend/.env), jamais dans le navigateur.

export interface ChatTurn {
  role: 'user' | 'assistant';
  // texte, ou blocs (texte + document PDF / image) pour l'analyse de fichiers
  content: string | any[];
}

export function isClaudeConfigured(): boolean {
  return !!process.env.ANTHROPIC_API_KEY;
}

export interface AskOptions {
  // recherche web côté Anthropic (tendances, actualité) : nombre maximum de recherches
  webSearch?: number;
}

export async function askClaude(system: string, messages: ChatTurn[], maxTokens = 1500, opts: AskOptions = {}): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY manquante dans backend/.env');

  const model = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
  const tools = opts.webSearch && process.env.AGENTS_WEB_SEARCH !== '0'
    ? [{ type: 'web_search_20250305', name: 'web_search', max_uses: opts.webSearch }]
    : undefined;
  const convo: any[] = [...messages];
  const texts: string[] = [];
  // une recherche web longue peut être mise en pause par l'API : on relance jusqu'à 3 fois
  for (let i = 0; i < 3; i++) {
    const response = await axios.post(
      process.env.ANTHROPIC_API_URL || 'https://api.anthropic.com/v1/messages',
      { model, max_tokens: maxTokens, system, messages: convo, ...(tools ? { tools } : {}) },
      {
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        timeout: tools ? 240000 : 120000,
      }
    );
    const blocks = response.data?.content || [];
    texts.push(...blocks.filter((b: any) => b.type === 'text').map((b: any) => b.text));
    if (response.data?.stop_reason !== 'pause_turn') break;
    convo.push({ role: 'assistant', content: blocks });
  }
  return texts.join('').trim();
}

// Extrait le premier objet JSON d'une réponse (Claude peut entourer le JSON de texte ou de ```json)
export function extractJson<T = any>(text: string): T | null {
  const cleaned = text.replace(/```(json)?/gi, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    } catch { /* réponse coupée : on récupère ce qui est lisible ci-dessous */ }
  }
  // Réponse tronquée (trop longue) : on sauve le résumé et les constats complets
  const str = (m: RegExpMatchArray | null) => (m ? JSON.parse(`"${m[1]}"`) : null);
  try {
    const summary = str(cleaned.match(/"summary"\s*:\s*"((?:[^"\\]|\\.)*)"/));
    if (!summary) return null;
    const hl = cleaned.match(/"highlights"\s*:\s*\[([\s\S]*?)(\]|$)/);
    const highlights = hl ? Array.from(hl[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)).map((m) => JSON.parse(`"${m[1]}"`)) : [];
    return { summary, highlights, actions: [] } as any;
  } catch {
    return null;
  }
}
