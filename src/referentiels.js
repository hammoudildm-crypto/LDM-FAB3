// Cache de référentiels partagé entre les pages.
// Les tables stables (équipements, ateliers, produits) étaient rechargées depuis
// Supabase à CHAQUE page. Ici on les charge une seule fois par session et on
// réutilise la promesse. Appeler invalider('equipements') après une modification
// du référentiel pour forcer un rechargement.
import { supabase } from './supabase'

async function fetchAllPaged(make) {
  const page = 1000; let from = 0, all = []
  while (true) {
    const { data, error } = await make().range(from, from + page - 1)
    if (error || !data || !data.length) break
    all = all.concat(data)
    if (data.length < page) break
    from += page
  }
  return all
}

const cache = {}
function charge(cle, make) {
  if (!cache[cle]) cache[cle] = fetchAllPaged(make).catch(() => [])
  return cache[cle]
}

export function getEquipements() { return charge('equipements', () => supabase.from('equipements').select('*').eq('actif', true)) }
export function getAteliers() { return charge('ateliers', () => supabase.from('ateliers').select('*')) }
export function getProduits() { return charge('produits', () => supabase.from('produits').select('*').eq('actif', true)) }
// Table complète des cadences (toutes lignes, toutes colonnes) — pour les pages
// d'analyse qui chargent l'ensemble des cadences. Ne pas utiliser pour un filtre
// par équipement (requête différente).
export function getCadences() { return charge('cadences', () => supabase.from('cadences_produit').select('*')) }

// Vider le cache (tout, ou une seule clé) après une modification du référentiel.
export function invalider(cle) { if (cle) delete cache[cle]; else for (const k in cache) delete cache[k] }
