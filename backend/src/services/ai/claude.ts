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

export async function askClaude(system: string, messages: ChatTurn[], maxTokens = 1500): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY manquante dans backend/.env');

  const model = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
  const response = await axios.post(
    'https://api.anthropic.com/v1/messages',
    { model, max_tokens: maxTokens, system, messages },
    {
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      timeout: 120000,
    }
  );

  const blocks = response.data?.content || [];
  return blocks
    .filter((b: any) => b.type === 'text')
    .map((b: any) => b.text)
    .join('\n')
    .trim();
}

// Extrait le premier objet JSON d'une réponse (Claude peut entourer le JSON de texte ou de ```json)
export function extractJson<T = any>(text: string): T | null {
  const cleaned = text.replace(/```json|```/g, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}
