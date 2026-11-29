// Logique d'alertes partagée entre le Centre d'alertes (page) et la cloche de la
// barre du haut (compteur). Chargée une seule fois par session (cache), lue de
// façon tolérante (tables non migrées = ignorées). invaliderAlertes() force un
// rechargement.
import { supabase } from './supabase'
import { getEquipements, getCadences } from './referentiels'

const num = (v, d = 0) => { const n = Number(v); return isFinite(n) ? n : d }
async function fetchAllPaged(make) { const page = 1000; let from = 0, all = []; while (true) { const { data, error } = await make().range(from, from + page - 1); if (error || !data || !data.length) break; all = all.concat(data); if (data.length < page) break; from += page } return all }
async function safe(make) { try { return await fetchAllPaged(make) } catch (e) { return [] } }
const MOTIFS = ['arret_format_min', 'arret_vdlg_min', 'arret_vdlp_min', 'arret_nettoyage_min', 'arret_maintenance_min', 'arret_panne_min', 'arret_attente_min', 'arret_reglage_min', 'arret_autre_min']

export const CATS = {
  trs: ['TRS', '📉', '#dc2626'], qualif: ['Qualification', '✅', '#15803d'], etalonnage: ['Étalonnage', '📐', '#6d28d9'],
  maintenance: ['Maintenance', '🔧', '#b45309'], nettoyage: ['Nettoyage', '🧽', '#0f766e'], stock: ['Stock conso.', '📦', '#b45309'],
  matiere: ['Matières', '🧪', '#92400e'], ged: ['Documents', '📎', '#be123c'], reclamation: ['Réclamation', '📨', '#be123c'],
  rappel: ['Rappel lot', '⚠️', '#b91c1c'], commande: ['Achats', '🧾', '#1d4ed8'], validite: ['Validité OF', '⏳', '#ea580c']
}

function construire(equipements, S) {
  const today = new Date().toISOString().slice(0, 10)
  const plus = (n) => { const d = new Date(today + 'T00:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
  const dans14 = plus(14), dans60 = plus(60), dans90 = plus(90)
  const fmtDate = (d) => { if (!d) return ''; const t = new Date(String(d).slice(0, 10) + 'T00:00:00'); return isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('fr-FR') }
  const addJours = (d, j) => { if (!d || !j) return null; const t = new Date(String(d).slice(0, 10) + 'T00:00:00'); if (isNaN(t.getTime())) return null; t.setDate(t.getDate() + Number(j)); return t.toISOString().slice(0, 10) }
  const equipCode = (id) => { const e = equipements.find(x => String(x.id) === String(id)); return e ? e.code : '' }
  const objectifDe = (e) => { const o = num(e && e.objectif_trs, 0); return o > 0 ? o : 0.75 }
  const out = []
  const push = (sev, cat, titre, detail, date, path) => out.push({ sev, cat, titre, detail, date: date || '', path })
  if (S.postes && S.postes.length) {
    const cadDe = (eq, pr) => { const c = S.cad.find(c => c.equipement_id === eq && c.produit_id === pr); if (!c || c.cadence_nominale == null) return { value: 0, mode: 'debit' }; const v = num(c.cadence_nominale); if (c.mode === 'temps') return { value: v > 0 ? 60 / v : 0, mode: 'debit' }; return { value: v, mode: c.mode || 'debit' } }
    const by = {}
    for (const s of S.postes) { (by[s.equipement_id] = by[s.equipement_id] || []).push(s) }
    for (const id in by) {
      let ouv = 0, fonct = 0, theo = 0, pp = 0, ec = 0, fp = 0, pq = 0, reb = 0, nb = 0
      for (const s of by[id]) { const to = num(s.temps_ouverture_min); let arr = 0; for (const c of MOTIFS) arr += num(s[c]); const tf = Math.max(0, to - arr); ouv += to; fonct += tf; nb++; const cd = cadDe(s.equipement_id, s.produit_id); if (cd.mode === 'cycle') { ec += num(s.production_realisee); fp += tf } else if (cd.value > 0) { theo += (tf / 60) * cd.value; pp += num(s.production_realisee); pq += num(s.production_realisee); reb += num(s.rebuts) } }
      if (!nb) continue
      const dispo = ouv ? fonct / ouv : 0, perf = theo ? Math.min(1, pp / theo) : (fp ? Math.min(1, ec / fp) : 0), qual = pq ? Math.max(0, (pq - reb) / pq) : 1
      const trs = dispo * perf * qual, e = equipements.find(x => String(x.id) === String(id)) || {}, obj = objectifDe(e)
      if (trs < obj) push(trs < obj - 0.15 ? 'danger' : 'warn', 'trs', (e.code || '?') + ' — TRS ' + Math.round(trs * 100) + ' %', 'Objectif ' + Math.round(obj * 100) + ' %', '', { path: '/fiche-equipement', query: { id } })
    }
  }
  for (const q of (S.qualif || [])) { const d = String(q.date_echeance || '').slice(0, 10); if (d && d <= dans60) push(d < today ? 'danger' : 'warn', 'qualif', equipCode(q.equipement_id) + ' — Qualif ' + (q.type || ''), (d < today ? 'Expirée le ' : 'Échéance ') + fmtDate(d), d, '/parc-equipements') }
  for (const it of (S.instr || [])) { const d = String(it.date_echeance || '').slice(0, 10); if (d && d <= dans60) push(d < today ? 'danger' : 'warn', 'etalonnage', equipCode(it.equipement_id) + ' — Étalonnage ' + (it.nom || ''), (d < today ? 'Dépassé le ' : 'Échéance ') + fmtDate(d), d, '/parc-equipements') }
  for (const c of (S.conso || [])) { const s = num(c.stock_actuel), se = num(c.seuil_alerte); if (s <= 0) push('danger', 'stock', (c.nom || 'Consommable') + ' — rupture', 'Stock épuisé', '', '/consommables'); else if (se > 0 && s <= se) push('warn', 'stock', (c.nom || 'Consommable') + ' — sous seuil', 'Stock ' + s + ' ≤ ' + se, '', '/consommables') }
  for (const m of (S.mat || [])) { const p = String(m.peremption || '').slice(0, 10); if (p && p <= dans90 && m.statut_qualite !== 'rejete') push(p < today ? 'danger' : 'warn', 'matiere', (m.designation || 'MP') + ' — péremption', (p < today ? 'Périmé le ' : 'Péremption ') + fmtDate(p), p, '/matieres'); else if (num(m.stock) <= num(m.seuil)) push('warn', 'matiere', (m.designation || 'MP') + ' — sous seuil', 'Stock ' + num(m.stock), '', '/matieres') }
  for (const b of (S.bons || [])) { if (b.statut !== 'clos' && b.statut !== 'annule' && b.date_prevue && String(b.date_prevue).slice(0, 10) < today) push('danger', 'maintenance', (b.numero || 'Bon') + ' — ' + (b.titre || ''), 'En retard · ' + (b.equipement_id ? equipCode(b.equipement_id) : ''), b.date_prevue, '/gmao') }
  for (const p of (S.prev || [])) { const pd = addJours(p.derniere_date, p.frequence_jours); if (pd && pd <= dans14) push(pd < today ? 'danger' : 'warn', 'maintenance', equipCode(p.equipement_id) + ' — ' + (p.libelle || 'préventif'), (pd < today ? 'Préventif en retard ' : 'Préventif ') + fmtDate(pd), pd, '/gmao') }
  for (const n of (S.nep || [])) { if (n.apres_chaque_lot) continue; const pd = addJours(n.derniere_date, n.frequence_jours); if (pd && pd <= dans14) push(pd < today ? 'danger' : 'warn', 'nettoyage', equipCode(n.equipement_id) + ' — ' + (n.libelle || 'nettoyage'), (pd < today ? 'En retard ' : 'Échéance ') + fmtDate(pd), pd, '/nettoyage') }
  for (const g of (S.ged || [])) { if (g.statut !== 'en_vigueur') continue; const d = String(g.date_revision || '').slice(0, 10); if (d && d <= dans60) push(d < today ? 'danger' : 'warn', 'ged', (g.reference || '') + ' — ' + (g.titre || 'document'), (d < today ? 'Révision dépassée ' : 'Révision ') + fmtDate(d), d, '/ged') }
  for (const r of (S.reclam || [])) { if (r.gravite === 'critique' && r.statut !== 'cloturee' && r.statut !== 'rejetee') push('danger', 'reclamation', (r.numero || '') + ' — ' + (r.produit || 'réclamation'), 'Réclamation critique ouverte', '', '/reclamations') }
  for (const r of (S.rappels || [])) { if (r.classe === 'I' && r.statut === 'en_cours') push('danger', 'rappel', (r.numero || '') + ' — ' + (r.produit || 'lot'), 'Rappel Classe I en cours', '', '/reclamations') }
  for (const c of (S.cmd || [])) { if ((c.statut === 'en_cours' || c.statut === 'partielle') && c.date_livraison_prevue && String(c.date_livraison_prevue).slice(0, 10) < today) push('warn', 'commande', (c.numero || 'Commande') + ' — ' + (c.fournisseur || ''), 'Livraison en retard (' + fmtDate(c.date_livraison_prevue) + ')', c.date_livraison_prevue, '/matieres') }
  for (const a of (S.fach || [])) { if ((a.statut === 'commande' || a.statut === 'partielle') && a.date_livraison_prevue && String(a.date_livraison_prevue).slice(0, 10) < today && !a.date_reception) push('warn', 'commande', (a.numero || 'Commande format') + ' — ' + (a.fournisseur || ''), 'Format en retard de livraison (' + fmtDate(a.date_livraison_prevue) + ')', a.date_livraison_prevue, '/formats') }
  for (const o of (S.ofval || [])) { if (/rejet/i.test(String(o.statut || ''))) continue; const d = String(o.date_fin_validite || '').slice(0, 10); if (!d) continue; const code = o.produits ? o.produits.code_pf : ''; const design = o.produits ? o.produits.designation : ''; push(d < today ? 'danger' : 'warn', 'validite', (o.numero_lot || 'OF') + (code ? ' — ' + code : ''), (design ? design + ' · ' : '') + (d < today ? 'Péremption dépassée le ' : 'Validité expire le ') + fmtDate(d), d, { path: '/ordres', query: { edit: o.id } }) }
  const ordSev = { danger: 0, warn: 1 }
  return out.sort((a, b) => (ordSev[a.sev] - ordSev[b.sev]) || String(a.date || '9').localeCompare(String(b.date || '9')))
}

let cache = null
export function invaliderAlertes() { cache = null }
export function getAlertes(force) {
  if (cache && !force) return cache
  cache = (async () => {
    const now = new Date(), pad = (n) => String(n).padStart(2, '0')
    const m1 = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-01'
    const d2 = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate())
    const limiteVal = new Date(now.getTime() + 3 * 86400000).toISOString().slice(0, 10)
    const cols = 'equipement_id, produit_id, temps_ouverture_min, production_realisee, rebuts, arret_format_min, arret_vdlg_min, arret_vdlp_min, arret_nettoyage_min, arret_maintenance_min, arret_panne_min, arret_attente_min, arret_reglage_min, arret_autre_min'
    const [eq, cad, postes, qualif, instr, conso, mat, bons, prev, nep, ged, reclam, rappels, cmd, fach, ofval] = await Promise.all([
      getEquipements(), getCadences(),
      safe(() => supabase.from('trs_postes').select(cols).eq('actif', true).gte('date', m1).lte('date', d2)),
      safe(() => supabase.from('equipement_qualifications').select('equipement_id, type, date_echeance').eq('actif', true)),
      safe(() => supabase.from('equipement_instruments').select('equipement_id, nom, date_echeance').eq('actif', true)),
      safe(() => supabase.from('consommables').select('nom, stock_actuel, seuil_alerte').eq('actif', true)),
      safe(() => supabase.from('matieres').select('designation, stock, seuil, peremption, statut_qualite').eq('actif', true)),
      safe(() => supabase.from('maintenance_bons').select('numero, equipement_id, titre, statut, date_prevue').eq('actif', true)),
      safe(() => supabase.from('maintenance_preventif').select('equipement_id, libelle, derniere_date, frequence_jours').eq('actif', true)),
      safe(() => supabase.from('nettoyage_planning').select('equipement_id, libelle, derniere_date, frequence_jours, apres_chaque_lot').eq('actif', true)),
      safe(() => supabase.from('documents_ged').select('reference, titre, statut, date_revision').eq('actif', true)),
      safe(() => supabase.from('reclamations').select('numero, produit, gravite, statut').eq('actif', true)),
      safe(() => supabase.from('rappels_lots').select('numero, produit, classe, statut').eq('actif', true)),
      safe(() => supabase.from('commandes_achats').select('numero, fournisseur, statut, date_livraison_prevue').eq('actif', true)),
      safe(() => supabase.from('formats_achats').select('numero, fournisseur, statut, date_livraison_prevue, date_reception').eq('actif', true)),
      safe(() => supabase.from('ordres_fabrication').select('id, numero_lot, statut, date_fin_validite, date_fin_fabrication, produits(code_pf, designation)').eq('actif', true).not('date_fin_validite', 'is', null).is('date_fin_fabrication', null).lte('date_fin_validite', limiteVal))
    ])
    try { return construire(eq || [], { cad: cad || [], postes, qualif, instr, conso, mat, bons, prev, nep, ged, reclam, rappels, cmd, fach, ofval }) } catch (e) { return [] }
  })()
  return cache
}
