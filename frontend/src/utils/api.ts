import axios from 'axios';

// En production, utiliser l'URL de l'API depuis les variables d'environnement
// En développement, utiliser le proxy Vite
const API_URL = import.meta.env.VITE_API_URL 
  ? import.meta.env.VITE_API_URL 
  : import.meta.env.PROD 
    ? '' // Production: même domaine si déployé ensemble
    : ''; // Dev: proxy Vite

axios.defaults.baseURL = API_URL;

// ---------- Session : le jeton d'accès dure 1 h, on le renouvelle tout seul ----------
let refreshing: Promise<string | null> | null = null;

function readAuth(): any {
  try { return JSON.parse(localStorage.getItem('auth-storage') || '{}'); } catch { return {}; }
}

async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = localStorage.getItem('auth-refresh');
  if (!refreshToken) return null;
  try {
    const r = await axios.post('/api/auth/refresh', { refreshToken }, { headers: { Authorization: '' } });
    const stored = readAuth();
    localStorage.setItem('auth-storage', JSON.stringify({ ...stored, token: r.data.token, user: r.data.user || stored.user }));
    axios.defaults.headers.common['Authorization'] = `Bearer ${r.data.token}`;
    return r.data.token as string;
  } catch {
    return null;
  }
}

function endSession() {
  localStorage.setItem('auth-storage', JSON.stringify({ user: null, token: null }));
  localStorage.removeItem('auth-refresh');
  delete axios.defaults.headers.common['Authorization'];
  if (!window.location.pathname.startsWith('/login')) window.location.href = '/login';
}

axios.interceptors.response.use(undefined, async (error) => {
  const cfg = error.config || {};
  const url: string = cfg.url || '';
  if (error.response?.status === 401 && !cfg._retried && !/\/api\/auth\/(login|refresh)/.test(url)) {
    cfg._retried = true;
    refreshing ||= refreshAccessToken().finally(() => { setTimeout(() => { refreshing = null; }, 0); });
    const token = await refreshing;
    if (token) {
      cfg.headers = { ...(cfg.headers || {}), Authorization: `Bearer ${token}` };
      return axios(cfg);
    }
    if (readAuth().token) endSession();
  }
  return Promise.reject(error);
});

// Intercepteur pour afficher les erreurs
axios.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response) {
      // Erreur de réponse du serveur
      console.error('API Error:', {
        status: error.response.status,
        data: error.response.data,
        url: error.config?.url,
      });
    } else if (error.request) {
      // Pas de réponse du serveur
      console.error('❌ API Error: No response from server', {
        url: error.config?.url,
      });
      console.error('💡 Vérifiez que le backend est démarré sur http://localhost:5000');
      console.error('   Exécutez: cd backend && npm run dev');
    } else {
      // Erreur lors de la configuration de la requête
      console.error('API Error:', error.message);
    }
    return Promise.reject(error);
  }
);

export default axios;
