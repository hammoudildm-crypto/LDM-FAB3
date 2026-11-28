// Contrôle d'accès aux pages par NIVEAU (hiérarchique). Source unique, partagée
// par le routeur (garde), la barre latérale, le hub et la recherche.
//  - 6 niveaux : un niveau supérieur hérite des accès de tous les inférieurs.
//  - Le niveau requis par page est réglable en ligne (table Supabase acces_pages)
//    via l'écran Admin « Accès & niveaux » ; à défaut, defautNiveau() s'applique,
//    donc l'app reste cohérente même avant la migration 027.
import { reactive } from 'vue'
import { supabase } from './supabase'

export const NIVEAUX = [
  { key: 'lecture', label: 'Lecture seule', court: 'Lecture', rang: 1, c: '#64748b' },
  { key: 'operateur', label: 'Opérateur', court: 'Opérateur', rang: 2, c: '#1e40af' },
  { key: 'superviseur', label: 'Superviseur', court: 'Superviseur', rang: 3, c: '#0f766e' },
  { key: 'qualite', label: 'Responsable AQ / Qualité', court: 'Qualité', rang: 4, c: '#be123c' },
  { key: 'direction', label: 'Direction', court: 'Direction', rang: 5, c: '#7c3aed' },
  { key: 'admin', label: 'Administrateur', court: 'Admin', rang: 6, c: '#b45309' }
]
// Anciennes valeurs de rôle encore possibles en base → niveau canonique.
const ALIAS = { lecteur: 'lecture', op: 'operateur', chef: 'superviseur', aq: 'qualite', manager: 'direction' }
const RANG = {}; for (const n of NIVEAUX) RANG[n.key] = n.rang

export function clefNiveau(v) { const r = String(v || '').toLowerCase().trim(); return ALIAS[r] || r }
// null / rôle inconnu → lecture (1) : on ne verrouille pas un utilisateur non
// classé en deçà de la simple consultation (comportement non régressif).
export function rangDeRole(role) { return RANG[clefNiveau(role)] || 1 }
export function labelNiveau(v) { const n = NIVEAUX.find(x => x.key === clefNiveau(v)); return n ? n.label : (v || '—') }

// Pages d'administration : réservées à l'admin par défaut.
const ADMIN_PATHS = new Set(['/referentiels', '/cadences', '/habilitations', '/acces'])
export function defautNiveau(path) { return ADMIN_PATHS.has(path) ? 'admin' : 'lecture' }

// Configuration chargée depuis Supabase (singleton réactif).
export const acces = reactive({ charge: false, chargement: false, parPage: {} })
let _p = null
export function invaliderAcces() { _p = null; acces.charge = false }
export function chargerAcces(force) {
  if (_p && !force) return _p
  acces.chargement = true
  _p = (async () => {
    try {
      const { data, error } = await supabase.from('acces_pages').select('page_path, niveau_min').eq('actif', true)
      const m = {}
      if (!error && data) for (const r of data) if (r.page_path) m[r.page_path] = clefNiveau(r.niveau_min)
      acces.parPage = m
    } catch (e) { acces.parPage = {} }
    acces.charge = true; acces.chargement = false
    return acces.parPage
  })()
  return _p
}
// Niveau requis (clé) pour une page : réglage en base sinon défaut.
export function niveauRequis(path) { return acces.parPage[path] || defautNiveau(path) }
// Un rôle peut-il accéder à une page ? (rang du rôle ≥ rang requis)
export function peutAcceder(path, role) { return rangDeRole(role) >= (RANG[niveauRequis(path)] || 1) }
