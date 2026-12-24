// Lecture vocale des points des agents avec la voix du navigateur (gratuite, sans clé).
// Chaque agent a sa propre hauteur de voix ; on choisit la meilleure voix française disponible.

export interface VoiceProfile {
  pitch: number;
  rate: number;
  female?: boolean;
}

const FEMALE_HINTS = /amélie|amelie|audrey|aurélie|aurelie|marie|céline|celine|denise|julie|virginie|léa|lea|hortense|google français|female|femme/i;
const MALE_HINTS = /thomas|henri|paul|daniel|nicolas|claude|mathieu|male|homme/i;

let voicesCache: SpeechSynthesisVoice[] = [];
function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!('speechSynthesis' in window)) return Promise.resolve([]);
  const v = window.speechSynthesis.getVoices();
  if (v.length) { voicesCache = v; return Promise.resolve(v); }
  return new Promise((resolve) => {
    const done = () => { voicesCache = window.speechSynthesis.getVoices(); resolve(voicesCache); };
    window.speechSynthesis.onvoiceschanged = done;
    setTimeout(done, 800);
  });
}

function pickVoice(female?: boolean) {
  const fr = voicesCache.filter((v) => /^fr/i.test(v.lang));
  if (!fr.length) return null;
  // voix « naturelles » / en ligne d'abord (meilleure qualité)
  const ranked = [...fr].sort((a, b) => Number(/natural|online|premium|enhanced|google/i.test(b.name)) - Number(/natural|online|premium|enhanced|google/i.test(a.name)));
  const hint = female ? FEMALE_HINTS : MALE_HINTS;
  return ranked.find((v) => hint.test(v.name)) || ranked[0];
}

export function voiceAvailable() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function profileFor(type: string, id: number): VoiceProfile {
  if (type === 'secretary') return { pitch: 1.08, rate: 1.02, female: true };
  if (type === 'accounting') return { pitch: 0.9, rate: 0.98 };
  if (type === 'marketing') return { pitch: 1.0, rate: 1.06 };
  if (type === 'design') return { pitch: 1.15, rate: 1.04, female: true };
  if (type === 'ads') return { pitch: 0.92, rate: 1.05 };
  if (type === 'seo') return { pitch: 1.1, rate: 1.0, female: true };
  if (type === 'social') return { pitch: 1.02, rate: 1.1 };
  const pitches = [0.95, 1.05, 1.12, 0.88, 1.0];
  return { pitch: pitches[id % pitches.length], rate: 1.03, female: id % 2 === 0 };
}

// rend un texte lisible à voix haute (symboles, émojis, abréviations)
export function speakable(text: string) {
  return String(text || '')
    .replace(/₪/g, ' shekels')
    .replace(/€/g, ' euros')
    .replace(/\$/g, ' dollars')
    .replace(/%/g, ' pour cent')
    .replace(/\bCA\b/g, 'chiffre d\'affaires')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/[*_#>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

let cancelled = false;

export function stopSpeaking() {
  cancelled = true;
  if (voiceAvailable()) window.speechSynthesis.cancel();
}

function speakOne(text: string, profile: VoiceProfile): Promise<void> {
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(speakable(text));
    const v = pickVoice(profile.female);
    if (v) u.voice = v;
    u.lang = v?.lang || 'fr-FR';
    u.pitch = profile.pitch;
    u.rate = profile.rate;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
  });
}

// Lit une suite de passages (un par agent) ; onStart permet d'animer l'agent qui parle
export async function speakSequence(items: { id: number; text: string; profile: VoiceProfile }[], onStart?: (id: number | null) => void) {
  if (!voiceAvailable()) return;
  stopSpeaking();
  cancelled = false;
  await loadVoices();
  for (const it of items) {
    if (cancelled) break;
    if (!it.text?.trim()) continue;
    onStart?.(it.id);
    await speakOne(it.text, it.profile);
  }
  onStart?.(null);
}
