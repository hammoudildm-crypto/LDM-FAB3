<script setup>
import { ref, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import { useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import { getEquipements, getCadences } from '../referentiels'

const router = useRouter()
const num = (v, d = 0) => { const n = Number(v); return isFinite(n) ? n : d }
async function fetchAllPaged(make) { const page = 1000; let from = 0, all = []; while (true) { const { data, error } = await make().range(from, from + page - 1); if (error || !data || !data.length) break; all = all.concat(data); if (data.length < page) break; from += page } return all }
async function safe(make) { try { return await fetchAllPaged(make) } catch (e) { return [] } }
const today = new Date().toISOString().slice(0, 10)
const plus = (n) => { const d = new Date(today + 'T00:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
const dans14 = plus(14), dans60 = plus(60), dans90 = plus(90)
function fmtDate(d) { if (!d) return ''; const t = new Date(String(d).slice(0, 10) + 'T00:00:00'); return isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('fr-FR') }
function addJours(d, j) { if (!d || !j) return null; const t = new Date(String(d).slice(0, 10) + 'T00:00:00'); if (isNaN(t.getTime())) return null; t.setDate(t.getDate() + Number(j)); return t.toISOString().slice(0, 10) }
const MOTIFS = ['arret_format_min', 'arret_vdlg_min', 'arret_vdlp_min', 'arret_nettoyage_min', 'arret_maintenance_min', 'arret_panne_min', 'arret_attente_min', 'arret_reglage_min', 'arret_autre_min']

const CATS = {
  trs: ['TRS', '📉', '#dc2626'], qualif: ['Qualification', '✅', '#15803d'], etalonnage: ['Étalonnage', '📐', '#6d28d9'],
  maintenance: ['Maintenance', '🔧', '#b45309'], nettoyage: ['Nettoyage', '🧽', '#0f766e'], stock: ['Stock conso.', '📦', '#b45309'],
  matiere: ['Matières', '🧪', '#92400e'], ged: ['Documents', '📎', '#be123c'], reclamation: ['Réclamation', '📨', '#be123c'],
  rappel: ['Rappel lot', '⚠️', '#b91c1c'], commande: ['Achats', '🧾', '#1d4ed8']
}

const chargement = ref(true)
const equipements = ref([])
const src = ref({})
async function charger() {
  chargement.value = true
  const now = new Date(), pad = (n) => String(n).padStart(2, '0')
  const m1 = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-01'
  const cols = 'equipement_id, produit_id, temps_ouverture_min, production_realisee, rebuts, arret_format_min, arret_vdlg_min, arret_vdlp_min, arret_nettoyage_min, arret_maintenance_min, arret_panne_min, arret_attente_min, arret_reglage_min, arret_autre_min'
  const [eq, cad, postes, qualif, instr, conso, mat, bons, prev, nep, ged, reclam, rappels, cmd] = await Promise.all([
    getEquipements(), getCadences(),
    safe(() => supabase.from('trs_postes').select(cols).eq('actif', true).gte('date', m1).lte('date', today)),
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
    safe(() => supabase.from('commandes_achats').select('numero, fournisseur, statut, date_livraison_prevue').eq('actif', true))
  ])
  equipements.value = eq || []
  src.value = { cad: cad || [], postes: postes || [], qualif, instr, conso, mat, bons, prev, nep, ged, reclam, rappels, cmd }
  chargement.value = false
}
onMounted(charger)
const equipCode = (id) => { const e = equipements.value.find(x => String(x.id) === String(id)); return e ? e.code : '' }
const objectifDe = (e) => { const o = num(e && e.objectif_trs, 0); return o > 0 ? o : 0.75 }

const alertes = computed(() => {
  const S = src.value, out = []
  const push = (sev, cat, titre, detail, date, path) => out.push({ sev, cat, titre, detail, date: date || '', path })
  // TRS sous objectif (mois en cours)
  if (S.postes && S.postes.length) {
    const cadDe = (eq, pr) => { const c = S.cad.find(c => c.equipement_id === eq && c.produit_id === pr); if (!c || c.cadence_nominale == null) return { value: 0, mode: 'debit' }; const v = num(c.cadence_nominale); if (c.mode === 'temps') return { value: v > 0 ? 60 / v : 0, mode: 'debit' }; return { value: v, mode: c.mode || 'debit' } }
    const by = {}
    for (const s of S.postes) { (by[s.equipement_id] = by[s.equipement_id] || []).push(s) }
    for (const id in by) {
      let ouv = 0, fonct = 0, theo = 0, pp = 0, ec = 0, fp = 0, pq = 0, reb = 0, nb = 0
      for (const s of by[id]) { const to = num(s.temps_ouverture_min); let arr = 0; for (const c of MOTIFS) arr += num(s[c]); const tf = Math.max(0, to - arr); ouv += to; fonct += tf; nb++; const cd = cadDe(s.equipement_id, s.produit_id); if (cd.mode === 'cycle') { ec += num(s.production_realisee); fp += tf } else if (cd.value > 0) { theo += (tf / 60) * cd.value; pp += num(s.production_realisee); pq += num(s.production_realisee); reb += num(s.rebuts) } }
      if (!nb) continue
      const dispo = ouv ? fonct / ouv : 0, perf = theo ? Math.min(1, pp / theo) : (fp ? Math.min(1, ec / fp) : 0), qual = pq ? Math.max(0, (pq - reb) / pq) : 1
      const trs = dispo * perf * qual, e = equipements.value.find(x => String(x.id) === String(id)) || {}, obj = objectifDe(e)
      if (trs < obj) push(trs < obj - 0.15 ? 'danger' : 'warn', 'trs', (e.code || '?') + ' — TRS ' + Math.round(trs * 100) + ' %', 'Objectif ' + Math.round(obj * 100) + ' %', '', { path: '/fiche-equipement', query: { id } })
    }
  }
  // Qualifications & étalonnages
  for (const q of (S.qualif || [])) { const d = String(q.date_echeance || '').slice(0, 10); if (d && d <= dans60) push(d < today ? 'danger' : 'warn', 'qualif', equipCode(q.equipement_id) + ' — Qualif ' + (q.type || ''), (d < today ? 'Expirée le ' : 'Échéance ') + fmtDate(d), d, '/parc-equipements') }
  for (const it of (S.instr || [])) { const d = String(it.date_echeance || '').slice(0, 10); if (d && d <= dans60) push(d < today ? 'danger' : 'warn', 'etalonnage', equipCode(it.equipement_id) + ' — Étalonnage ' + (it.nom || ''), (d < today ? 'Dépassé le ' : 'Échéance ') + fmtDate(d), d, '/parc-equipements') }
  // Stock consommables
  for (const c of (S.conso || [])) { const s = num(c.stock_actuel), se = num(c.seuil_alerte); if (s <= 0) push('danger', 'stock', (c.nom || 'Consommable') + ' — rupture', 'Stock épuisé', '', '/consommables'); else if (se > 0 && s <= se) push('warn', 'stock', (c.nom || 'Consommable') + ' — sous seuil', 'Stock ' + s + ' ≤ ' + se, '', '/consommables') }
  // Matières premières
  for (const m of (S.mat || [])) { const p = String(m.peremption || '').slice(0, 10); if (p && p <= dans90 && m.statut_qualite !== 'rejete') push(p < today ? 'danger' : 'warn', 'matiere', (m.designation || 'MP') + ' — péremption', (p < today ? 'Périmé le ' : 'Péremption ') + fmtDate(p), p, '/matieres'); else if (num(m.stock) <= num(m.seuil)) push('warn', 'matiere', (m.designation || 'MP') + ' — sous seuil', 'Stock ' + num(m.stock), '', '/matieres') }
  // Maintenance
  for (const b of (S.bons || [])) { if (b.statut !== 'clos' && b.statut !== 'annule' && b.date_prevue && String(b.date_prevue).slice(0, 10) < today) push('danger', 'maintenance', (b.numero || 'Bon') + ' — ' + (b.titre || ''), 'En retard · ' + (b.equipement_id ? equipCode(b.equipement_id) : ''), b.date_prevue, '/gmao') }
  for (const p of (S.prev || [])) { const pd = addJours(p.derniere_date, p.frequence_jours); if (pd && pd <= dans14) push(pd < today ? 'danger' : 'warn', 'maintenance', equipCode(p.equipement_id) + ' — ' + (p.libelle || 'préventif'), (pd < today ? 'Préventif en retard ' : 'Préventif ') + fmtDate(pd), pd, '/gmao') }
  // Nettoyage
  for (const n of (S.nep || [])) { if (n.apres_chaque_lot) continue; const pd = addJours(n.derniere_date, n.frequence_jours); if (pd && pd <= dans14) push(pd < today ? 'danger' : 'warn', 'nettoyage', equipCode(n.equipement_id) + ' — ' + (n.libelle || 'nettoyage'), (pd < today ? 'En retard ' : 'Échéance ') + fmtDate(pd), pd, '/nettoyage') }
  // GED
  for (const g of (S.ged || [])) { if (g.statut !== 'en_vigueur') continue; const d = String(g.date_revision || '').slice(0, 10); if (d && d <= dans60) push(d < today ? 'danger' : 'warn', 'ged', (g.reference || '') + ' — ' + (g.titre || 'document'), (d < today ? 'Révision dépassée ' : 'Révision ') + fmtDate(d), d, '/ged') }
  // Réclamations critiques
  for (const r of (S.reclam || [])) { if (r.gravite === 'critique' && r.statut !== 'cloturee' && r.statut !== 'rejetee') push('danger', 'reclamation', (r.numero || '') + ' — ' + (r.produit || 'réclamation'), 'Réclamation critique ouverte', '', '/reclamations') }
  // Rappels classe I
  for (const r of (S.rappels || [])) { if (r.classe === 'I' && r.statut === 'en_cours') push('danger', 'rappel', (r.numero || '') + ' — ' + (r.produit || 'lot'), 'Rappel Classe I en cours', '', '/reclamations') }
  // Commandes en retard
  for (const c of (S.cmd || [])) { if ((c.statut === 'en_cours' || c.statut === 'partielle') && c.date_livraison_prevue && String(c.date_livraison_prevue).slice(0, 10) < today) push('warn', 'commande', (c.numero || 'Commande') + ' — ' + (c.fournisseur || ''), 'Livraison en retard (' + fmtDate(c.date_livraison_prevue) + ')', c.date_livraison_prevue, '/matieres') }
  const ordSev = { danger: 0, warn: 1 }
  return out.sort((a, b) => (ordSev[a.sev] - ordSev[b.sev]) || String(a.date || '9').localeCompare(String(b.date || '9')))
})

const fCat = ref(''), fSev = ref('')
const liste = computed(() => alertes.value.filter(a => (!fCat.value || a.cat === fCat.value) && (!fSev.value || a.sev === fSev.value)))
const kpi = computed(() => {
  const l = alertes.value, parCat = {}
  for (const a of l) parCat[a.cat] = (parCat[a.cat] || 0) + 1
  return { total: l.length, danger: l.filter(a => a.sev === 'danger').length, warn: l.filter(a => a.sev === 'warn').length, parCat }
})
const catsActives = computed(() => Object.keys(kpi.value.parCat).sort((a, b) => kpi.value.parCat[b] - kpi.value.parCat[a]))
function aller(a) { router.push(a.path) }
</script>

<template>
  <div class="al">
    <PageHeader title="Centre d'alertes" tone="rose" subtitle="Toutes les alertes du site regroupées : TRS, qualification, étalonnage, maintenance, nettoyage, stocks, documents, réclamations…" />
    <p v-if="chargement" class="muted">Analyse des alertes…</p>
    <template v-else>
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ kpi.total }}</div><div class="tile-l">Alertes au total</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: kpi.danger ? '#dc2626' : '#15803d' }">{{ kpi.danger }}</div><div class="tile-l">Critiques / en retard</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: kpi.warn ? '#b45309' : '#15803d' }">{{ kpi.warn }}</div><div class="tile-l">À surveiller</div></div>
      </div>

      <div v-if="catsActives.length" class="chips-cat">
        <button class="chip-cat" :class="{ on: !fCat }" @click="fCat = ''">Toutes <b>{{ kpi.total }}</b></button>
        <button v-for="c in catsActives" :key="c" class="chip-cat" :class="{ on: fCat === c }" @click="fCat = (fCat === c ? '' : c)"><span>{{ (CATS[c] || [])[1] }}</span>{{ (CATS[c] || [c])[0] }} <b>{{ kpi.parCat[c] }}</b></button>
      </div>

      <section class="card">
        <div class="sec-head">
          <div class="seg"><button :class="{ on: !fSev }" @click="fSev = ''">Tout</button><button :class="{ on: fSev === 'danger' }" @click="fSev = 'danger'">Critiques</button><button :class="{ on: fSev === 'warn' }" @click="fSev = 'warn'">À surveiller</button></div>
        </div>
        <ul v-if="liste.length" class="al-list">
          <li v-for="(a, i) in liste" :key="i" class="al-row" :class="a.sev" @click="aller(a)">
            <span class="al-ico" :style="{ background: (CATS[a.cat] || [])[2] + '22', color: (CATS[a.cat] || [])[2] }">{{ (CATS[a.cat] || [])[1] }}</span>
            <div class="al-main"><div class="al-titre">{{ a.titre }}</div><div class="al-detail">{{ a.detail }}</div></div>
            <span class="al-cat">{{ (CATS[a.cat] || [a.cat])[0] }}</span>
            <span class="al-go">›</span>
          </li>
        </ul>
        <p v-else class="al-ok">✓ Aucune alerte {{ fCat || fSev ? 'pour ce filtre' : '' }} — tout est sous contrôle.</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.al { padding: 2px; }
.muted { color: #94a3b8; font-size: 14px; padding: 16px 2px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 16px; }
.tile { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; }
.tile-v { font-size: 26px; font-weight: 800; color: #0f172a; line-height: 1.05; font-variant-numeric: tabular-nums; }
.tile-l { font-size: 12.5px; color: #64748b; font-weight: 600; margin-top: 4px; }
.chips-cat { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
.chip-cat { border: 1px solid #e2e8f0; background: #fff; font: inherit; font-size: 12.5px; font-weight: 700; color: #475569; padding: 6px 12px; border-radius: 999px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
.chip-cat.on { background: #0f172a; color: #fff; border-color: #0f172a; }
.chip-cat b { font-weight: 800; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 14px 16px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.sec-head { display: flex; justify-content: flex-end; margin-bottom: 10px; }
.seg { display: inline-flex; border: 1px solid #e2e8f0; border-radius: 9px; overflow: hidden; }
.seg button { border: 0; background: #fff; font: inherit; font-size: 12.5px; font-weight: 700; color: #64748b; padding: 7px 13px; cursor: pointer; }
.seg button.on { background: #be123c; color: #fff; }
.al-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 7px; }
.al-row { display: flex; align-items: center; gap: 12px; padding: 11px 13px; border-radius: 10px; cursor: pointer; border: 1px solid #e2e8f0; border-left-width: 3px; }
.al-row.danger { border-left-color: #dc2626; background: #fef2f2; }
.al-row.warn { border-left-color: #f59e0b; background: #fffbeb; }
.al-row:hover { filter: brightness(.98); }
.al-ico { width: 34px; height: 34px; border-radius: 9px; display: flex; align-items: center; justify-content: center; font-size: 16px; flex-shrink: 0; }
.al-main { flex: 1; min-width: 0; }
.al-titre { font-size: 14px; font-weight: 700; color: #0f172a; }
.al-detail { font-size: 12.5px; color: #64748b; font-weight: 500; margin-top: 1px; }
.al-cat { font-size: 11px; font-weight: 700; color: #94a3b8; white-space: nowrap; }
.al-go { color: #cbd5e1; font-size: 20px; font-weight: 700; }
.al-ok { font-size: 15px; color: #15803d; font-weight: 600; padding: 16px 4px; }
@media (max-width: 640px) { .al-cat { display: none; } }
</style>
