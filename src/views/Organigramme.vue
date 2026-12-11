<script setup>
import { ref, reactive, computed, onMounted, provide, watch, inject } from 'vue'
import { supabase } from '../supabase'
import OrgNode from '../components/OrgNode.vue'
import PageHeader from '../components/PageHeader.vue'

const PERIMETRES = ['Fabrication forme sèche', 'Fabrication forme semi solide', 'Fabrication forme sèche hormonale', 'Partie premix', 'Partie vrac']
const normOrg = (t) => (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2019\u02bc']/g, "'").replace(/\s+/g, ' ').trim().replace(/ fabrication$/, '')

const erreur = ref('')
const orgNodes = ref([])
const orgPerimFiltre = ref('')
const orgCollapsed = reactive(new Set())
function orgToggle(id) { if (orgCollapsed.has(id)) orgCollapsed.delete(id); else orgCollapsed.add(id) }
provide('orgUI', { collapsed: orgCollapsed, toggle: orgToggle })

const orgFlat = computed(() => {
  const byParent = {}
  for (const n of orgNodes.value) { const k = n.parent_id || 'root'; (byParent[k] = byParent[k] || []).push(n) }
  for (const k in byParent) byParent[k].sort((a, b) => (a.ordre || 0) - (b.ordre || 0) || a.id - b.id)
  const out = []
  function walk(key, depth) { for (const n of (byParent[key] || [])) { out.push({ ...n, depth }); walk(n.id, depth + 1) } }
  walk('root', 0)
  return out
})
const estParti = (n) => { if (!n.date_sortie) return false; const dt = new Date(n.date_sortie); return !isNaN(dt) && dt <= new Date() }
const orgPerimRaw = computed(() => {
  const base = orgNodes.value
  if (!orgPerimFiltre.value) return base
  const byId = {}; for (const n of base) byId[n.id] = n
  const keep = new Set()
  for (const n of base) {
    if (normOrg(n.atelier_id) === normOrg(orgPerimFiltre.value)) {
      keep.add(n.id)
      let pp = n.parent_id
      while (pp && byId[pp]) { keep.add(pp); pp = byId[pp].parent_id }
    }
  }
  return base.filter(n => keep.has(n.id))
})
const orgNodesAffiches = computed(() => orgPerimRaw.value.filter(n => !estParti(n)))
const orgRacinesAffichees = computed(() => orgNodesAffiches.value
  .filter(n => !n.parent_id || !orgNodesAffiches.value.some(x => x.id === n.parent_id))
  .sort((a, b) => (a.ordre || 0) - (b.ordre || 0) || a.id - b.id))

let orgInit = false
watch(orgNodes, () => {
  if (orgInit || !orgNodes.value.length) return
  orgInit = true
  for (const n of orgFlat.value) { if (n.depth >= 2 && orgNodes.value.some(x => x.parent_id === n.id)) orgCollapsed.add(n.id) }
})

async function charger() {
  erreur.value = ''
  const ro = await supabase.from('organigramme').select('*').eq('actif', true).order('ordre')
  if (ro.error) erreur.value = ro.error.message; else orgNodes.value = ro.data || []
}
onMounted(charger)

// ================= Onglet « Répartition par shift » =================
const onglet = ref('arbre')
try { const o = localStorage.getItem('ldmfab-org-onglet'); if (o === 'shifts' || o === 'hc') onglet.value = o } catch (e) { /* ignore */ }
watch(onglet, v => { try { localStorage.setItem('ldmfab-org-onglet', v) } catch (e) { /* ignore */ } })
const afficherNoms = ref(false)

const SHIFTS = [
  { k: '1', l: 'Matin', h: '06h–14h' },
  { k: '2', l: 'Après-midi', h: '14h–22h' },
  { k: '3', l: 'Nuit', h: '22h–06h' },
  { k: 'J', l: 'Journée', h: 'horaire normal' },
  { k: '?', l: 'Non affecté', h: 'équipe non renseignée' }
]
const SHIFT_CHOIX = SHIFTS.filter(x => x.k !== '?')
// Lecture automatique du champ « Équipe » de la fiche (Effectifs) → shift
function shiftAuto(raw) {
  const t = normOrg(raw)
  if (!t) return '?'
  if (/nuit|night|\bn\b|\b3\b|poste 3|shift 3|\bs3\b|\bc\b/.test(t)) return '3'
  if (/apres|aprem|soir|\bam\b|\b2\b|poste 2|shift 2|\bs2\b|\bb\b/.test(t)) return '2'
  if (/matin|\bm\b|\b1\b|poste 1|shift 1|\bs1\b|\ba\b/.test(t)) return '1'
  if (/jour|normal|admin|\bj\b/.test(t)) return 'J'
  return '?'
}
// Correspondances corrigées à la main (valeur « Équipe » → shift), gardées sur ce navigateur
const shiftMap = reactive({})
try { Object.assign(shiftMap, JSON.parse(localStorage.getItem('ldmfab-org-shiftmap') || '{}')) } catch (e) { /* ignore */ }
function setShiftMap(raw, k) {
  const key = normOrg(raw)
  if (!k || k === shiftAuto(raw)) delete shiftMap[key]; else shiftMap[key] = k
  try { localStorage.setItem('ldmfab-org-shiftmap', JSON.stringify(shiftMap)) } catch (e) { /* ignore */ }
}
const shiftDe = (raw) => shiftMap[normOrg(raw)] || shiftAuto(raw)
const valeursEquipe = computed(() => {
  const m = new Map()
  for (const n of orgNodesAffiches.value) { const v = (n.equipe || '').trim(); if (v) m.set(v, (m.get(v) || 0) + 1) }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'fr')).map(([v, nb]) => ({ v, nb, auto: shiftAuto(v), k: shiftDe(v) }))
})
const nbNonReconnus = computed(() => valeursEquipe.value.filter(x => x.k === '?').length)
const mapOuverte = ref(false)

// Ordre hiérarchique des postes : reconnu par le début de l'intitulé
// (« Opérateur de Pesée », « Chef de ligne Compression »… sont classés comme Opérateur, Chef de ligne…).
const NIVEAUX_POSTE = [
  [/^(directeur|directrice|dg\b)/, 0],
  [/^manager/, 1],
  [/^responsable/, 2],
  [/^(adjoint|assistant)/, 3],
  [/^superviseu/, 4],
  [/^chef d'?equipe/, 5],
  [/^chef de ligne/, 6],
  [/^chef/, 6.5],
  [/^(technicien|regleur|conducteur|pilote)/, 7],
  [/^operat/, 8],
  [/^(aide|magasinier|manutentionnaire)/, 9],
  [/^(apprenti|stagiaire)/, 10],
  [/^(agent|charge)/, 11]
]
// À défaut, le niveau moyen dans l'organigramme des personnes qui occupent ce poste
const profondeurPoste = computed(() => {
  const acc = {}
  for (const n of orgFlat.value) { const k = normOrg(n.fonction); if (!k) continue; (acc[k] = acc[k] || []).push(n.depth) }
  const out = {}; for (const k in acc) out[k] = acc[k].reduce((a, b) => a + b, 0) / acc[k].length
  return out
})
function rangPoste(f) {
  const t = normOrg(f)
  for (const [re, r] of NIVEAUX_POSTE) if (re.test(t)) return r
  const d = profondeurPoste.value[t]
  return d != null ? 4 + d * 1.5 : 99
}
const SANS_EQ = 'Sans équipement affecté'

const repartition = computed(() => {
  const eqs = new Map()   // équipement → Map(poste → { cells: {shift: [noms]} })
  for (const n of orgNodesAffiches.value) {
    const machines = (n.machine || '').split(',').map(x => x.trim()).filter(Boolean)
    const sh = shiftDe(n.equipe)
    const poste = (n.fonction || '').trim() || 'Fonction non renseignée'
    for (const m of (machines.length ? machines : [SANS_EQ])) {
      if (!eqs.has(m)) eqs.set(m, new Map())
      const postes = eqs.get(m)
      if (!postes.has(poste)) postes.set(poste, {})
      const c = postes.get(poste); (c[sh] = c[sh] || []).push(n.nom)
    }
  }
  const lignes = [...eqs.entries()].map(([eq, postes]) => {
    const rows = [...postes.entries()]
      .sort((a, b) => rangPoste(a[0]) - rangPoste(b[0]) || a[0].localeCompare(b[0], 'fr'))
      .map(([poste, cells]) => ({ poste, cells, total: Object.values(cells).reduce((s, l) => s + l.length, 0) }))
    const sous = {}; for (const r of rows) for (const k in r.cells) sous[k] = (sous[k] || 0) + r.cells[k].length
    return { eq, rows, sous, total: rows.reduce((s, r) => s + r.total, 0) }
  }).sort((a, b) => (a.eq === SANS_EQ) - (b.eq === SANS_EQ) || a.eq.localeCompare(b.eq, 'fr'))
  return lignes
})
// Colonnes affichées : les 3 shifts toujours, Journée / Non affecté seulement s'ils servent
const colonnes = computed(() => SHIFTS.filter(c => ['1', '2', '3'].includes(c.k) || orgNodesAffiches.value.some(n => shiftDe(n.equipe) === c.k)))
// Totaux par shift en personnes uniques (une personne sur 2 équipements n'est comptée qu'une fois)
const totauxShift = computed(() => { const t = {}; for (const n of orgNodesAffiches.value) { const k = shiftDe(n.equipe); t[k] = (t[k] || 0) + 1 } return t })
const nbMulti = computed(() => orgNodesAffiches.value.filter(n => (n.machine || '').split(',').filter(x => x.trim()).length > 1).length)
const eqOuverts = reactive(new Set())
const toutReplie = ref(false)
function basculerEq(eq) { if (eqOuverts.has(eq)) eqOuverts.delete(eq); else eqOuverts.add(eq) }
const eqVisible = (eq) => toutReplie.value ? eqOuverts.has(eq) : !eqOuverts.has(eq)
function toutBasculer(replier) { toutReplie.value = replier; eqOuverts.clear() }


// ---- Vue nominative : qui est sur quel équipement, à quel shift ----
const vueRs = ref('chiffres')
try { if (localStorage.getItem('ldmfab-org-vuers') === 'nominative') vueRs.value = 'nominative' } catch (e) { /* ignore */ }
watch(vueRs, v => { try { localStorage.setItem('ldmfab-org-vuers', v) } catch (e) { /* ignore */ } })
const rechNom = ref('')
const COUL_POSTE = { manager: '#6366f1', responsable: '#7c3aed', superviseur: '#0d9488', 'chef de ligne': '#0284c7', operateur: '#475569', "agent d'hygiene": '#d97706' }
const coulPoste = (f) => { const t = normOrg(f); for (const k in COUL_POSTE) if (t.startsWith(k)) return COUL_POSTE[k]; return '#0f766e' }
const nominative = computed(() => {
  const q = normOrg(rechNom.value)
  const eqs = new Map()
  for (const n of orgNodesAffiches.value) {
    const machines = (n.machine || '').split(',').map(x => x.trim()).filter(Boolean)
    const sh = shiftDe(n.equipe)
    const pers = { id: n.id, nom: n.nom, fonction: (n.fonction || '').trim(), matricule: n.matricule || '', equipe: (n.equipe || '').trim(), telephone: n.telephone || '',
      trouve: !!q && (normOrg(n.nom).includes(q) || normOrg(n.matricule).includes(q) || normOrg(n.fonction).includes(q)) }
    for (const m of (machines.length ? machines : [SANS_EQ])) {
      if (!eqs.has(m)) eqs.set(m, {})
      const g = eqs.get(m); (g[sh] = g[sh] || []).push(pers)
    }
  }
  const tri = (a, b) => rangPoste(a.fonction) - rangPoste(b.fonction) || (a.nom || '').localeCompare(b.nom || '', 'fr')
  return [...eqs.entries()]
    .map(([eq, parShift]) => { for (const k in parShift) parShift[k].sort(tri); return { eq, parShift, total: Object.values(parShift).reduce((t, l) => t + l.length, 0), trouve: Object.values(parShift).some(l => l.some(x => x.trouve)) } })
    .filter(g => !q || g.trouve)
    .sort((a, b) => (a.eq === SANS_EQ) - (b.eq === SANS_EQ) || a.eq.localeCompare(b.eq, 'fr'))
})
function exporterNominatifCSV() {
  const lignesCsv = [['Équipement', 'Shift', 'Horaire', 'Poste', 'Nom', 'Matricule', 'Équipe (fiche)', 'Téléphone']]
  for (const g of nominative.value) for (const c of colonnes.value) for (const x of (g.parShift[c.k] || [])) {
    lignesCsv.push([g.eq, c.l, c.h, x.fonction, x.nom, x.matricule, x.equipe, x.telephone])
  }
  const csv = lignesCsv.map(l => l.map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(';')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
  a.download = 'repartition_nominative_' + new Date().toISOString().slice(0, 10) + '.csv'
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

const rnEl = ref(null)
function imprimerNominatif() {
  if (!rnEl.value) return
  const w = window.open('', '_blank'); if (!w) return
  const perim = orgPerimFiltre.value || 'Tous les périmètres'
  const cols = colonnes.value
  let html = ''
  for (const g of nominative.value) {
    html += '<h2>' + g.eq + ' <small>(' + g.total + ' pers.)</small></h2><table><thead><tr>' + cols.map(c => '<th>' + c.l + '<br><small>' + c.h + '</small></th>').join('') + '</tr></thead><tbody><tr>'
    html += cols.map(c => '<td>' + ((g.parShift[c.k] || []).map(x => '<div class="p"><b>' + x.nom + '</b><br><small>' + (x.fonction || '') + (x.matricule ? ' · ' + x.matricule : '') + '</small></div>').join('') || '—') + '</td>').join('')
    html += '</tr></tbody></table>'
  }
  w.document.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Répartition nominative par shift</title><style>body{font-family:Arial,sans-serif;font-size:11px;margin:14px;color:#0f172a}h1{font-size:17px;color:#0f766e;margin:0}.sub{color:#64748b;margin:2px 0 12px}h2{font-size:12.5px;margin:14px 0 4px;border-left:4px solid #0f766e;padding-left:7px}h2 small{color:#64748b;font-weight:400}table{width:100%;border-collapse:collapse;table-layout:fixed;page-break-inside:avoid}th{background:#f0fdfa;color:#0f766e;font-size:10.5px;padding:4px;border:1px solid #cbd5e1}td{vertical-align:top;border:1px solid #e2e8f0;padding:4px}.p{padding:2px 0;border-bottom:1px dotted #e2e8f0}small{color:#64748b}@page{size:A4 landscape;margin:10mm}</style></head><body><h1>Répartition nominative du personnel par shift</h1><div class="sub">' + perim + ' — édité le ' + new Date().toLocaleString('fr-FR') + '</div>' + html + '</body></html>')
  w.document.close(); setTimeout(() => w.print(), 300)
}

// ================= Onglet « HC : budget / disponible / vacant » =================
const peutEditer = inject('peutEditer', ref(true))
const SQL_HC = `create table if not exists public.hc_budget (
  id bigint generated by default as identity primary key,
  annee int not null,
  perimetre text not null default '',
  poste text not null,
  shift text not null default '',
  budget numeric not null default 0,
  commentaire text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists hc_budget_uq on public.hc_budget (annee, perimetre, poste, shift);
alter table public.hc_budget enable row level security;
create policy "hcb_select" on public.hc_budget for select to authenticated using (true);
create policy "hcb_insert" on public.hc_budget for insert to authenticated with check (true);
create policy "hcb_update" on public.hc_budget for update to authenticated using (true) with check (true);
create policy "hcb_delete" on public.hc_budget for delete to authenticated using (true);`
const anneeCour = new Date().getFullYear()
const hcAnnee = ref(anneeCour)
const hcAnnees = [anneeCour - 1, anneeCour, anneeCour + 1]
const hcLignes = ref([])
const hcMigration = ref(false)
const hcMsg = ref('')
const hcErr = ref('')
const hcCharge = ref(false)
async function chargerHC() {
  hcErr.value = ''
  const r = await supabase.from('hc_budget').select('*').eq('annee', hcAnnee.value).order('perimetre').order('poste')
  if (r.error) {
    const m = (r.error.message || '').toLowerCase()
    if (m.includes('hc_budget') || m.includes('does not exist') || m.includes('schema cache') || m.includes('relation')) hcMigration.value = true
    else hcErr.value = r.error.message
    hcLignes.value = []
  } else { hcMigration.value = false; hcLignes.value = r.data || [] }
  hcCharge.value = true
}
watch([onglet, hcAnnee], () => { if (onglet.value === 'hc') chargerHC() }, { immediate: true })

// Personnel actif à la date du jour ; « départ prévu » = date de sortie future dans l'année budgétée
const actifs = computed(() => orgNodes.value.filter(n => !estParti(n)))
const finAnnee = computed(() => new Date(hcAnnee.value, 11, 31, 23, 59))
const departPrevu = (n) => { if (!n.date_sortie) return false; const d = new Date(n.date_sortie); return !isNaN(d) && d > new Date() && d <= finAnnee.value }
const correspond = (n, l) => (!l.perimetre || normOrg(n.atelier_id) === normOrg(l.perimetre)) && normOrg(n.fonction) === normOrg(l.poste) && (!l.shift || shiftDe(n.equipe) === l.shift)
const SHIFT_LBL = { '': 'Tous shifts', '1': 'Matin', '2': 'Après-midi', '3': 'Nuit', J: 'Journée' }

const hcCalc = computed(() => {
  const lignes = hcLignes.value
    .filter(l => !orgPerimFiltre.value || !l.perimetre || normOrg(l.perimetre) === normOrg(orgPerimFiltre.value))
    .map(l => {
      const pers = actifs.value.filter(n => correspond(n, l))
      const budget = Number(l.budget) || 0
      const dispo = pers.length
      const departs = pers.filter(departPrevu)
      return { ...l, budget, pers, dispo, vacant: Math.max(0, budget - dispo), sur: Math.max(0, dispo - budget),
        departs, vacantFin: Math.max(0, budget - (dispo - departs.length)), couv: budget ? dispo / budget : (dispo ? 1 : 0) }
    })
    .sort((a, b) => (a.perimetre || '~').localeCompare(b.perimetre || '~', 'fr') || rangPoste(a.poste) - rangPoste(b.poste) || a.poste.localeCompare(b.poste, 'fr') || a.shift.localeCompare(b.shift))
  const groupes = []
  for (const l of lignes) {
    const k = l.perimetre || 'Tous périmètres'
    let g = groupes.find(x => x.k === k); if (!g) { g = { k, lignes: [], budget: 0, dispo: 0, vacant: 0, sur: 0, departs: 0 }; groupes.push(g) }
    g.lignes.push(l); g.budget += l.budget; g.dispo += l.dispo; g.vacant += l.vacant; g.sur += l.sur; g.departs += l.departs.length
  }
  const tot = groupes.reduce((t, g) => ({ budget: t.budget + g.budget, dispo: t.dispo + g.dispo, vacant: t.vacant + g.vacant, sur: t.sur + g.sur, departs: t.departs + g.departs }), { budget: 0, dispo: 0, vacant: 0, sur: 0, departs: 0 })
  // Personnel actif qui n'entre dans aucune ligne de budget
  const couverts = new Set(); for (const l of lignes) for (const n of l.pers) couverts.add(n.id)
  const horsBudget = actifs.value.filter(n => !couverts.has(n.id) && (!orgPerimFiltre.value || normOrg(n.atelier_id) === normOrg(orgPerimFiltre.value)))
  return { groupes, tot, horsBudget }
})
const couvCol = (c) => c >= 1 ? '#16a34a' : (c >= 0.85 ? '#d97706' : '#dc2626')
const hcOuvert = ref(null)   // id de la ligne dont on affiche les noms
const horsOuvert = ref(false)

// Formulaire d'ajout
const hcForm = reactive({ perimetre: '', poste: '', shift: '', budget: '' })
const postesConnus = computed(() => [...new Set(orgNodes.value.map(n => (n.fonction || '').trim()).filter(Boolean))].sort((a, b) => rangPoste(a) - rangPoste(b) || a.localeCompare(b, 'fr')))
function conflitShift(perim, poste, shift) {
  // une ligne « tous shifts » et des lignes par shift pour le même poste compteraient 2 fois les mêmes personnes
  return hcLignes.value.some(l => normOrg(l.perimetre) === normOrg(perim) && normOrg(l.poste) === normOrg(poste) && ((shift === '') !== (l.shift === '')))
}
async function ajouterHC() {
  hcMsg.value = ''; hcErr.value = ''
  const poste = hcForm.poste.trim(); const budget = Number(hcForm.budget)
  if (!poste || hcForm.budget === '' || isNaN(budget) || budget < 0) { hcErr.value = 'Renseigne le poste et un budget (nombre ≥ 0).'; return }
  if (conflitShift(hcForm.perimetre, poste, hcForm.shift)) { hcErr.value = 'Ce poste a déjà un budget ' + (hcForm.shift ? '« tous shifts »' : 'par shift') + ' sur ce périmètre : garde un seul mode (global OU par shift) pour ne pas compter 2 fois.'; return }
  const r = await supabase.from('hc_budget').upsert({ annee: hcAnnee.value, perimetre: hcForm.perimetre, poste, shift: hcForm.shift, budget, updated_at: new Date().toISOString() }, { onConflict: 'annee,perimetre,poste,shift' })
  if (r.error) { hcErr.value = r.error.message; return }
  hcForm.poste = ''; hcForm.budget = ''; hcMsg.value = 'Ligne de budget enregistrée.'
  await chargerHC()
}
async function majBudget(l, v) {
  const b = Number(v); if (isNaN(b) || b < 0) return
  const r = await supabase.from('hc_budget').update({ budget: b, updated_at: new Date().toISOString() }).eq('id', l.id)
  if (r.error) hcErr.value = r.error.message; else { const x = hcLignes.value.find(y => y.id === l.id); if (x) x.budget = b }
}
async function supprimerHC(l) {
  if (!confirm('Supprimer la ligne de budget « ' + l.poste + ' » (' + (l.perimetre || 'tous périmètres') + ', ' + SHIFT_LBL[l.shift] + ') ?')) return
  const r = await supabase.from('hc_budget').delete().eq('id', l.id)
  if (r.error) hcErr.value = r.error.message; else hcLignes.value = hcLignes.value.filter(x => x.id !== l.id)
}
// Pré-remplissage : une ligne par périmètre × poste (× shift si demandé), budget = effectif actuel
const prefShift = ref(false)
async function preRemplirHC() {
  hcMsg.value = ''; hcErr.value = ''
  const cle = new Map()
  for (const n of actifs.value) {
    if (!n.fonction) continue
    if (orgPerimFiltre.value && normOrg(n.atelier_id) !== normOrg(orgPerimFiltre.value)) continue
    const perim = (n.atelier_id || '').trim(); const poste = n.fonction.trim(); const sh = prefShift.value ? shiftDe(n.equipe) : ''
    const k = perim + '|' + poste + '|' + sh
    cle.set(k, { annee: hcAnnee.value, perimetre: perim, poste, shift: sh === '?' ? '' : sh, budget: (cle.get(k)?.budget || 0) + 1 })
  }
  const lignes = [...cle.values()].filter(l => !hcLignes.value.some(x => normOrg(x.perimetre) === normOrg(l.perimetre) && normOrg(x.poste) === normOrg(l.poste)))
  if (!lignes.length) { hcMsg.value = 'Rien à ajouter : chaque poste existant a déjà une ligne de budget.'; return }
  // fusion des éventuels doublons (shift « ? » ramené à « tous shifts »)
  const fus = new Map(); for (const l of lignes) { const k = l.perimetre + '|' + l.poste + '|' + l.shift; if (fus.has(k)) fus.get(k).budget += l.budget; else fus.set(k, { ...l }) }
  const r = await supabase.from('hc_budget').upsert([...fus.values()], { onConflict: 'annee,perimetre,poste,shift' })
  if (r.error) { hcErr.value = r.error.message; return }
  hcMsg.value = fus.size + ' ligne(s) créée(s) avec le budget = effectif actuel. Ajuste ensuite les budgets.'
  await chargerHC()
}
async function copierAnneePrec() {
  hcMsg.value = ''; hcErr.value = ''
  const r = await supabase.from('hc_budget').select('perimetre, poste, shift, budget, commentaire').eq('annee', hcAnnee.value - 1)
  if (r.error) { hcErr.value = r.error.message; return }
  const src = (r.data || []).filter(l => !hcLignes.value.some(x => normOrg(x.perimetre) === normOrg(l.perimetre) && normOrg(x.poste) === normOrg(l.poste) && x.shift === l.shift))
  if (!src.length) { hcMsg.value = 'Aucune ligne à copier depuis ' + (hcAnnee.value - 1) + '.'; return }
  const w = await supabase.from('hc_budget').insert(src.map(l => ({ ...l, annee: hcAnnee.value })))
  if (w.error) { hcErr.value = w.error.message; return }
  hcMsg.value = src.length + ' ligne(s) copiée(s) depuis ' + (hcAnnee.value - 1) + '.'
  await chargerHC()
}
function exporterHCcsv() {
  const L = [['Année', 'Périmètre', 'Poste', 'Shift', 'Budget HC', 'Disponible', 'Vacant', 'Sureffectif', 'Couverture %', 'Départs prévus ' + hcAnnee.value, 'Vacant fin d\'année', 'Personnes']]
  for (const g of hcCalc.value.groupes) for (const l of g.lignes) L.push([hcAnnee.value, l.perimetre || 'Tous', l.poste, SHIFT_LBL[l.shift], l.budget, l.dispo, l.vacant, l.sur, Math.round(l.couv * 100), l.departs.length, l.vacantFin, l.pers.map(n => n.nom).join(' / ')])
  const t = hcCalc.value.tot; L.push([hcAnnee.value, 'TOTAL', '', '', t.budget, t.dispo, t.vacant, t.sur, t.budget ? Math.round(t.dispo / t.budget * 100) : '', t.departs, '', ''])
  const csv = L.map(l => l.map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(';')).join('\r\n')
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
  a.download = 'HC_budget_' + hcAnnee.value + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
function exporterShiftsCSV() {
  const cols = colonnes.value
  const lignesCsv = [['Équipement', 'Poste', ...cols.map(c => c.l + ' (' + c.h + ')'), 'Total', ...cols.map(c => 'Noms ' + c.l)]]
  for (const g of repartition.value) for (const r of g.rows) {
    lignesCsv.push([g.eq, r.poste, ...cols.map(c => (r.cells[c.k] || []).length), r.total, ...cols.map(c => (r.cells[c.k] || []).join(' / '))])
  }
  const csv = lignesCsv.map(l => l.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(';')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
  a.download = 'repartition_shifts_' + new Date().toISOString().slice(0, 10) + '.csv'
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
</script>

<template>
  <div class="org-page">
    <PageHeader title="Organigramme" tone="teal" subtitle="Schéma hiérarchique du personnel." />
    <p v-if="erreur" class="alert">{{ erreur }}</p>
    <div class="org-onglets">
      <button type="button" :class="{ on: onglet === 'arbre' }" @click="onglet = 'arbre'">🌳 Organigramme</button>
      <button type="button" :class="{ on: onglet === 'shifts' }" @click="onglet = 'shifts'">🕐 Répartition par shift</button>
      <button type="button" :class="{ on: onglet === 'hc' }" @click="onglet = 'hc'">📊 HC budget</button>
    </div>
    <section v-if="onglet === 'arbre'" class="card">
      <div class="org-toolbar">
        <select v-model="orgPerimFiltre" class="org-filtre"><option value="">Tous les périmètres</option><option v-for="pe in PERIMETRES" :key="pe" :value="pe">{{ pe }}</option></select>
        <div class="org-legende">
          <span class="lg-item"><i style="background:#6366f1"></i>Manager</span>
          <span class="lg-item"><i style="background:#7c3aed"></i>Responsable</span>
          <span class="lg-item"><i style="background:#0d9488"></i>Superviseur</span>
          <span class="lg-item"><i style="background:#0284c7"></i>Chef de ligne</span>
          <span class="lg-item"><i style="background:#475569"></i>Opérateur</span>
          <span class="lg-item"><i style="background:#d97706"></i>Agent d'hygiène</span>
        </div>
      </div>
      <div v-if="!orgRacinesAffichees.length" class="empty-card">Aucun poste à afficher. Ajoute ou importe du personnel depuis la page <strong>Effectifs</strong>.</div>
      <div v-else class="org-chart">
        <ul class="org-root">
          <OrgNode v-for="n in orgRacinesAffichees" :key="n.id" :node="n" :all="orgNodesAffiches" :ateliers="[]" :peutEditer="false" :depth="0" />
        </ul>
      </div>
    </section>

    <!-- ===== Répartition du personnel sur les 3 shifts, par équipement et par poste ===== -->
    <section v-else-if="onglet === 'shifts'" class="card">
      <div class="rs-toolbar">
        <select v-model="orgPerimFiltre" class="org-filtre"><option value="">Tous les périmètres</option><option v-for="pe in PERIMETRES" :key="pe" :value="pe">{{ pe }}</option></select>
        <div class="rs-vue">
          <button type="button" :class="{ on: vueRs === 'chiffres' }" @click="vueRs = 'chiffres'">🔢 Effectifs</button>
          <button type="button" :class="{ on: vueRs === 'nominative' }" @click="vueRs = 'nominative'">👤 Nominative</button>
        </div>
        <label v-if="vueRs === 'chiffres'" class="rs-chk"><input type="checkbox" v-model="afficherNoms" /> Afficher les noms</label>
        <input v-else v-model="rechNom" type="search" class="rs-rech" placeholder="Chercher une personne, un matricule, un poste…" />
        <span class="rs-sp"></span>
        <template v-if="vueRs === 'chiffres'">
          <button type="button" class="rs-btn" @click="toutBasculer(false)">Tout déplier</button>
          <button type="button" class="rs-btn" @click="toutBasculer(true)">Tout replier</button>
          <button type="button" class="rs-btn rs-exp" @click="exporterShiftsCSV" :disabled="!repartition.length">Exporter CSV</button>
        </template>
        <template v-else>
          <button type="button" class="rs-btn" @click="imprimerNominatif">🖨 Imprimer</button>
          <button type="button" class="rs-btn rs-exp" @click="exporterNominatifCSV" :disabled="!nominative.length">Exporter CSV</button>
        </template>
      </div>

      <div class="rs-kpis">
        <div v-for="c in colonnes" :key="c.k" class="rs-kpi" :class="'sh-' + c.k">
          <div class="rs-kpi-v">{{ totauxShift[c.k] || 0 }}</div>
          <div class="rs-kpi-l">{{ c.l }}<small>{{ c.h }}</small></div>
        </div>
        <div class="rs-kpi rs-kpi-tot"><div class="rs-kpi-v">{{ orgNodesAffiches.length }}</div><div class="rs-kpi-l">Total<small>personnes actives</small></div></div>
      </div>

      <div class="rs-map" :class="{ warn: nbNonReconnus }">
        <button type="button" class="rs-map-t" @click="mapOuverte = !mapOuverte">
          {{ mapOuverte ? '▾' : '▸' }} Lecture du champ « Équipe » → shift
          <span v-if="nbNonReconnus" class="rs-map-w">⚠ {{ nbNonReconnus }} valeur(s) non reconnue(s) — à affecter</span>
          <span v-else class="rs-map-ok">✓ {{ valeursEquipe.length }} valeur(s) reconnue(s)</span>
        </button>
        <div v-if="mapOuverte" class="rs-map-body">
          <p class="rs-note">Le shift est lu dans le champ <b>Équipe</b> de chaque fiche (page Effectifs). Corrige ici une correspondance si besoin (ex. équipe A = Matin) ; le choix est gardé sur cet appareil.</p>
          <div v-if="!valeursEquipe.length" class="rs-note">Aucun champ « Équipe » renseigné pour l'instant.</div>
          <div v-for="x in valeursEquipe" :key="x.v" class="rs-map-row">
            <span class="rs-map-v">{{ x.v }} <small>({{ x.nb }})</small></span>
            <select :value="x.k" @change="setShiftMap(x.v, $event.target.value)" :class="{ inconnu: x.k === '?' }">
              <option value="?">— non affecté —</option>
              <option v-for="c in SHIFT_CHOIX" :key="c.k" :value="c.k">{{ c.l }} · {{ c.h }}</option>
            </select>
          </div>
        </div>
      </div>

      <!-- Vue nominative : une carte par équipement, une colonne par shift -->
      <div v-if="vueRs === 'nominative'" class="rn-wrap" ref="rnEl">
        <div v-if="!nominative.length" class="empty-card">{{ rechNom ? 'Aucune personne ne correspond à « ' + rechNom + ' ».' : 'Aucune personne à répartir.' }}</div>
        <div v-for="g in nominative" :key="g.eq" class="rn-eq" :class="{ sans: g.eq === SANS_EQ }">
          <div class="rn-eq-h">🔧 {{ g.eq }}<span class="rn-eq-n">{{ g.total }} pers.</span></div>
          <div class="rn-cols" :style="{ '--n': colonnes.length }">
            <div v-for="c in colonnes" :key="c.k" class="rn-col" :class="['sh-' + c.k, { 'rn-col-vide': !(g.parShift[c.k] || []).length }]">
              <div class="rn-col-h">{{ c.l }} <small>{{ c.h }}</small><span class="rn-col-n">{{ (g.parShift[c.k] || []).length }}</span></div>
              <div v-if="!(g.parShift[c.k] || []).length" class="rn-vide">—</div>
              <div v-for="x in (g.parShift[c.k] || [])" :key="x.id" class="rn-p" :class="{ trouve: x.trouve }" :style="{ '--c': coulPoste(x.fonction) }">
                <span class="rn-nom">{{ x.nom }}</span>
                <span class="rn-meta"><b>{{ x.fonction || 'Fonction ?' }}</b><template v-if="x.matricule"> · {{ x.matricule }}</template></span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div v-else-if="!repartition.length" class="empty-card">Aucune personne à répartir. Renseigne la fonction, l'équipe et l'équipement des personnes depuis la page <strong>Effectifs</strong>.</div>
      <div v-else-if="vueRs === 'chiffres'" class="rs-scroll">
        <table class="rs-tbl">
          <thead>
            <tr>
              <th class="rs-c1">Équipement / Poste</th>
              <th v-for="c in colonnes" :key="c.k" class="rs-sh" :class="'sh-' + c.k">{{ c.l }}<small>{{ c.h }}</small></th>
              <th class="rs-tot">Total</th>
            </tr>
          </thead>
          <tbody v-for="g in repartition" :key="g.eq">
            <tr class="rs-eq" :class="{ sans: g.eq === SANS_EQ }" @click="basculerEq(g.eq)">
              <td class="rs-c1"><span class="rs-caret">{{ eqVisible(g.eq) ? '▾' : '▸' }}</span>🔧 {{ g.eq }}</td>
              <td v-for="c in colonnes" :key="c.k" class="rs-n" :class="{ zero: !g.sous[c.k] }">{{ g.sous[c.k] || '·' }}</td>
              <td class="rs-n rs-tot">{{ g.total }}</td>
            </tr>
            <template v-if="eqVisible(g.eq)">
              <tr v-for="r in g.rows" :key="r.poste" class="rs-poste">
                <td class="rs-c1">{{ r.poste }}</td>
                <td v-for="c in colonnes" :key="c.k" class="rs-n" :class="{ zero: !(r.cells[c.k] || []).length }">
                  <b>{{ (r.cells[c.k] || []).length || '·' }}</b>
                  <div v-if="afficherNoms && (r.cells[c.k] || []).length" class="rs-noms"><span v-for="nm in r.cells[c.k]" :key="nm">{{ nm }}</span></div>
                </td>
                <td class="rs-n rs-tot">{{ r.total }}</td>
              </tr>
            </template>
          </tbody>
          <tfoot>
            <tr>
              <td class="rs-c1">Total personnes (uniques)</td>
              <td v-for="c in colonnes" :key="c.k" class="rs-n">{{ totauxShift[c.k] || 0 }}</td>
              <td class="rs-n rs-tot">{{ orgNodesAffiches.length }}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p class="rs-note">Personnes actives uniquement. Une personne affectée à plusieurs équipements apparaît sous chacun d'eux<span v-if="nbMulti"> ({{ nbMulti }} personne(s) concernée(s))</span> ; le total du bas compte chaque personne une seule fois.</p>
    </section>

    <!-- ===== HC : budget / disponible / vacant ===== -->
    <section v-if="onglet === 'hc'" class="card">
      <div v-if="hcMigration" class="hc-setup">
        <b>Table à créer dans Supabase</b> — exécute ce SQL dans l'éditeur SQL (ou la migration <code>039_hc_budget.sql</code>), puis recharge la page :
        <pre>{{ SQL_HC }}</pre>
      </div>
      <template v-else>
        <div class="rs-toolbar hc-toolbar">
          <select v-model.number="hcAnnee" class="org-filtre hc-annee"><option v-for="a in hcAnnees" :key="a" :value="a">Budget {{ a }}</option></select>
          <select v-model="orgPerimFiltre" class="org-filtre"><option value="">Tous les périmètres</option><option v-for="pe in PERIMETRES" :key="pe" :value="pe">{{ pe }}</option></select>
          <span class="rs-sp"></span>
          <button type="button" class="rs-btn rs-exp" @click="exporterHCcsv" :disabled="!hcCalc.groupes.length">Exporter CSV</button>
        </div>

        <div class="hc-kpis">
          <div class="hc-kpi"><div class="hc-v">{{ hcCalc.tot.budget }}</div><div class="hc-l">HC budget {{ hcAnnee }}</div></div>
          <div class="hc-kpi k-dispo"><div class="hc-v">{{ hcCalc.tot.dispo }}</div><div class="hc-l">Disponible</div></div>
          <div class="hc-kpi k-vac" :class="{ on: hcCalc.tot.vacant }"><div class="hc-v">{{ hcCalc.tot.vacant }}</div><div class="hc-l">Postes vacants</div></div>
          <div class="hc-kpi k-sur" :class="{ on: hcCalc.tot.sur }"><div class="hc-v">{{ hcCalc.tot.sur }}</div><div class="hc-l">Sureffectif</div></div>
          <div class="hc-kpi"><div class="hc-v" :style="{ color: couvCol(hcCalc.tot.budget ? hcCalc.tot.dispo / hcCalc.tot.budget : 0) }">{{ hcCalc.tot.budget ? Math.round(hcCalc.tot.dispo / hcCalc.tot.budget * 100) : 0 }} %</div><div class="hc-l">Couverture</div></div>
          <div class="hc-kpi k-dep" :class="{ on: hcCalc.tot.departs }"><div class="hc-v">{{ hcCalc.tot.departs }}</div><div class="hc-l">Départs prévus {{ hcAnnee }}</div></div>
        </div>

        <p v-if="hcErr" class="alert">{{ hcErr }}</p>
        <p v-if="hcMsg" class="hc-ok">{{ hcMsg }}</p>

        <div v-if="peutEditer" class="hc-form">
          <div class="hc-form-t">Ajouter / mettre à jour une ligne de budget</div>
          <div class="hc-form-g">
            <label>Périmètre<select v-model="hcForm.perimetre"><option value="">Tous périmètres</option><option v-for="pe in PERIMETRES" :key="pe" :value="pe">{{ pe }}</option></select></label>
            <label>Poste<input v-model="hcForm.poste" list="hc-postes" placeholder="Ex. Opérateur" /><datalist id="hc-postes"><option v-for="po in postesConnus" :key="po" :value="po" /></datalist></label>
            <label>Shift<select v-model="hcForm.shift"><option value="">Tous shifts</option><option v-for="c in SHIFT_CHOIX" :key="c.k" :value="c.k">{{ c.l }} · {{ c.h }}</option></select></label>
            <label>HC budget<input v-model="hcForm.budget" type="number" min="0" step="1" placeholder="0" @keyup.enter="ajouterHC" /></label>
            <button type="button" class="hc-btn" @click="ajouterHC">Enregistrer</button>
          </div>
          <div class="hc-form-x">
            <button type="button" class="rs-btn" @click="preRemplirHC" title="Crée une ligne par périmètre × poste encore sans budget, avec budget = effectif actuel">⚡ Pré-remplir avec l'effectif actuel</button>
            <label class="rs-chk"><input type="checkbox" v-model="prefShift" /> par shift</label>
            <button type="button" class="rs-btn" @click="copierAnneePrec">⧉ Copier le budget {{ hcAnnee - 1 }}</button>
          </div>
        </div>

        <div v-if="hcCharge && !hcCalc.groupes.length" class="empty-card">Aucun budget HC pour {{ hcAnnee }}{{ orgPerimFiltre ? ' sur ' + orgPerimFiltre : '' }}. Ajoute une ligne ou utilise « Pré-remplir avec l'effectif actuel ».</div>
        <div v-else-if="hcCalc.groupes.length" class="rs-scroll hc-scroll">
          <table class="rs-tbl hc-tbl">
            <thead>
              <tr><th class="rs-c1">Poste</th><th>Shift</th><th>Budget</th><th>Disponible</th><th>Vacant</th><th>Sureffectif</th><th>Couverture</th><th>Départs prévus</th><th>Vacant fin {{ hcAnnee }}</th><th v-if="peutEditer"></th></tr>
            </thead>
            <tbody v-for="g in hcCalc.groupes" :key="g.k">
              <tr class="rs-eq hc-g">
                <td class="rs-c1">{{ g.k }}</td><td></td>
                <td class="rs-n">{{ g.budget }}</td><td class="rs-n">{{ g.dispo }}</td>
                <td class="rs-n" :class="{ 'hc-rouge': g.vacant }">{{ g.vacant || '·' }}</td>
                <td class="rs-n" :class="{ 'hc-bleu': g.sur }">{{ g.sur || '·' }}</td>
                <td class="rs-n">{{ g.budget ? Math.round(g.dispo / g.budget * 100) + ' %' : '—' }}</td>
                <td class="rs-n">{{ g.departs || '·' }}</td><td></td><td v-if="peutEditer"></td>
              </tr>
              <template v-for="l in g.lignes" :key="l.id">
                <tr class="rs-poste hc-l" @click="hcOuvert = hcOuvert === l.id ? null : l.id">
                  <td class="rs-c1"><span class="rs-caret">{{ hcOuvert === l.id ? '▾' : '▸' }}</span>{{ l.poste }}</td>
                  <td class="hc-sh">{{ SHIFT_LBL[l.shift] }}</td>
                  <td class="rs-n" @click.stop><input v-if="peutEditer" type="number" min="0" step="1" class="hc-in" :value="l.budget" @change="majBudget(l, $event.target.value)" @keyup.enter="$event.target.blur()" /><b v-else>{{ l.budget }}</b></td>
                  <td class="rs-n"><b>{{ l.dispo }}</b></td>
                  <td class="rs-n" :class="{ 'hc-rouge': l.vacant }">{{ l.vacant || '·' }}</td>
                  <td class="rs-n" :class="{ 'hc-bleu': l.sur }">{{ l.sur || '·' }}</td>
                  <td class="rs-n"><div class="hc-couv"><div class="hc-bar"><span :style="{ width: Math.min(100, Math.round(l.couv * 100)) + '%', background: couvCol(l.couv) }"></span></div><b :style="{ color: couvCol(l.couv) }">{{ l.budget ? Math.round(l.couv * 100) + ' %' : '—' }}</b></div></td>
                  <td class="rs-n" :class="{ 'hc-orange': l.departs.length }">{{ l.departs.length || '·' }}</td>
                  <td class="rs-n" :class="{ 'hc-rouge': l.vacantFin }">{{ l.vacantFin || '·' }}</td>
                  <td v-if="peutEditer" class="rs-n" @click.stop><button type="button" class="hc-del" @click="supprimerHC(l)" title="Supprimer la ligne">🗑</button></td>
                </tr>
                <tr v-if="hcOuvert === l.id" class="hc-det">
                  <td :colspan="peutEditer ? 10 : 9">
                    <span v-if="!l.pers.length" class="hc-vide">Aucune personne active sur ce poste.</span>
                    <span v-for="n in l.pers" :key="n.id" class="hc-p" :class="{ dep: departPrevu(n) }">{{ n.nom }}<small v-if="n.matricule"> · {{ n.matricule }}</small><small v-if="departPrevu(n)"> · départ {{ new Date(n.date_sortie).toLocaleDateString('fr-FR') }}</small></span>
                    <span v-for="i in l.vacant" :key="'v' + i" class="hc-p vac">Poste vacant</span>
                  </td>
                </tr>
              </template>
            </tbody>
            <tfoot>
              <tr><td class="rs-c1">Total</td><td></td><td class="rs-n">{{ hcCalc.tot.budget }}</td><td class="rs-n">{{ hcCalc.tot.dispo }}</td><td class="rs-n">{{ hcCalc.tot.vacant }}</td><td class="rs-n">{{ hcCalc.tot.sur }}</td><td class="rs-n">{{ hcCalc.tot.budget ? Math.round(hcCalc.tot.dispo / hcCalc.tot.budget * 100) + ' %' : '—' }}</td><td class="rs-n">{{ hcCalc.tot.departs }}</td><td></td><td v-if="peutEditer"></td></tr>
            </tfoot>
          </table>
        </div>

        <div v-if="hcCalc.horsBudget.length" class="hc-hors">
          <button type="button" class="rs-map-t" @click="horsOuvert = !horsOuvert">{{ horsOuvert ? '▾' : '▸' }} <span class="rs-map-w">{{ hcCalc.horsBudget.length }} personne(s) active(s) hors budget</span> <small>(poste / périmètre / shift sans ligne de budget)</small></button>
          <div v-if="horsOuvert" class="hc-hors-l"><span v-for="n in hcCalc.horsBudget" :key="n.id" class="hc-p">{{ n.nom }}<small> · {{ n.fonction || 'fonction ?' }}{{ n.atelier_id ? ' · ' + n.atelier_id : '' }}</small></span></div>
        </div>
        <p class="rs-note">Disponible = personnes actives de l'organigramme (date de sortie non atteinte) ayant ce poste, ce périmètre et ce shift (champ Équipe). Vacant = budget − disponible. Départs prévus = date de sortie à venir d'ici fin {{ hcAnnee }} ; vacant fin d'année = budget − (disponible − départs). Clique une ligne pour voir les noms.</p>
      </template>
    </section>
  </div>
</template>

<style scoped>
.org-page { color: #1b2733; }
.alert { background: #fef2f2; color: #dc2626; border: 1px solid #fecaca; border-radius: 10px; padding: 10px 14px; font-size: 14px; margin-bottom: 14px; }
.card { background: #fff; border: 1px solid #eef1f6; border-radius: 16px; padding: 20px; box-shadow: 0 1px 3px rgba(16,24,40,.04); }
.org-toolbar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
.org-filtre { padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; background: #fff; color: #1b2733; font-weight: 600; }
.org-legende { display: flex; flex-wrap: wrap; gap: 10px; }
.lg-item { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 700; color: #475569; }
.lg-item i { width: 11px; height: 11px; border-radius: 3px; display: inline-block; }
.empty-card { background: #fff; border: 1px dashed #cbd5e1; border-radius: 12px; padding: 28px; color: #475569; text-align: center; font-size: 15px; }
.org-chart { overflow-x: auto; padding: 12px 0 4px; zoom: 0.6; }
.org-root { display: flex; justify-content: safe center; list-style: none; padding: 0; margin: 0; min-width: min-content; }
/* Téléphone : arbre vertical (voir OrgNode), pleine largeur, sans défilement latéral */
@media (max-width: 560px) {
  .card { padding: 12px 10px; }
  .org-toolbar { flex-direction: column; align-items: stretch; }
  .org-filtre { width: 100%; font-size: 16px; padding: 9px 10px; }
  .org-legende { gap: 6px 12px; }
  .org-chart { overflow-x: visible; padding: 4px 0; zoom: 1; }
  .org-root { display: block; min-width: 0; margin: 0; padding: 0; border-left: 0; }
  .org-root > :deep(.on-li) { padding-left: 0; }
  .org-root > :deep(.on-li)::before { display: none !important; }
}

/* ===== Onglets ===== */
.org-onglets { display: inline-flex; gap: 3px; background: #e6f4f1; border-radius: 11px; padding: 4px; margin: 0 0 12px; }
.org-onglets button { border: 0; background: none; font: inherit; font-size: 13.5px; font-weight: 700; color: #475569; padding: 8px 16px; border-radius: 8px; cursor: pointer; }
.org-onglets button.on { background: #fff; color: #0f766e; box-shadow: 0 1px 3px rgba(16,24,40,.12); }

/* ===== Répartition par shift ===== */
.rs-toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
.rs-sp { flex: 1; }
.rs-chk { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; color: #475569; cursor: pointer; }
.rs-btn { border: 1px solid #cbd5e1; background: #fff; color: #475569; border-radius: 8px; padding: 6px 12px; font: inherit; font-size: 12.5px; font-weight: 700; cursor: pointer; }
.rs-btn:hover { background: #f8fafc; }
.rs-exp { border-color: #0f766e; color: #0f766e; }
.rs-btn:disabled { opacity: .45; cursor: not-allowed; }
.rs-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; margin-bottom: 12px; }
.rs-kpi { border: 1px solid #e2e8f0; border-left: 4px solid #94a3b8; border-radius: 11px; padding: 10px 12px; background: #fff; }
.rs-kpi-v { font-size: 24px; font-weight: 800; color: #0f172a; line-height: 1; }
.rs-kpi-l { margin-top: 4px; font-size: 12px; font-weight: 700; color: #334155; }
.rs-kpi-l small { display: block; font-size: 10.5px; font-weight: 600; color: #94a3b8; }
.rs-kpi.sh-1 { border-left-color: #f59e0b; background: #fffbeb; }
.rs-kpi.sh-2 { border-left-color: #0284c7; background: #f0f9ff; }
.rs-kpi.sh-3 { border-left-color: #4f46e5; background: #eef2ff; }
.rs-kpi.sh-J { border-left-color: #0d9488; background: #f0fdfa; }
.rs-kpi.sh-\? { border-left-color: #dc2626; background: #fef2f2; }
.rs-kpi-tot { border-left-color: #0f172a; }

.rs-map { border: 1px solid #e2e8f0; border-radius: 10px; margin-bottom: 12px; background: #f8fafc; }
.rs-map.warn { border-color: #fdba74; background: #fff7ed; }
.rs-map-t { width: 100%; text-align: left; background: none; border: 0; font: inherit; font-size: 13px; font-weight: 700; color: #334155; padding: 9px 12px; cursor: pointer; display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; }
.rs-map-w { color: #c2410c; font-weight: 700; }
.rs-map-ok { color: #15803d; font-weight: 600; }
.rs-map-body { padding: 0 12px 12px; }
.rs-map-row { display: flex; align-items: center; gap: 10px; padding: 5px 0; border-top: 1px dashed #e2e8f0; }
.rs-map-v { flex: 1; min-width: 0; font-weight: 700; color: #0f172a; font-size: 13px; }
.rs-map-v small { color: #94a3b8; font-weight: 600; }
.rs-map-row select { padding: 6px 9px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; background: #fff; }
.rs-map-row select.inconnu { border-color: #f97316; color: #c2410c; }
.rs-note { font-size: 12px; color: #64748b; margin: 8px 0 0; line-height: 1.45; }

.rs-scroll { overflow: auto; max-height: 70vh; border: 1px solid #e2e8f0; border-radius: 10px; -webkit-overflow-scrolling: touch; }
.rs-tbl { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13px; }
.rs-tbl th { position: sticky; top: 0; z-index: 2; background: #f1f5f9; color: #334155; font-size: 12px; font-weight: 800; padding: 8px 10px; text-align: center; border-bottom: 2px solid #e2e8f0; white-space: nowrap; }
.rs-tbl th small { display: block; font-size: 10px; font-weight: 600; color: #94a3b8; }
.rs-tbl th.rs-sh.sh-1 { box-shadow: inset 0 3px 0 #f59e0b; }
.rs-tbl th.rs-sh.sh-2 { box-shadow: inset 0 3px 0 #0284c7; }
.rs-tbl th.rs-sh.sh-3 { box-shadow: inset 0 3px 0 #4f46e5; }
.rs-tbl th.rs-sh.sh-J { box-shadow: inset 0 3px 0 #0d9488; }
.rs-tbl td { padding: 7px 10px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
.rs-c1 { position: sticky; left: 0; z-index: 1; background: #fff; text-align: left !important; min-width: 170px; }
.rs-tbl th.rs-c1 { z-index: 3; background: #f1f5f9; }
.rs-n { text-align: center; font-variant-numeric: tabular-nums; min-width: 74px; }
.rs-n.zero { color: #cbd5e1; }
.rs-tot { font-weight: 800; background: #f8fafc; }
.rs-eq td { background: #f0fdfa; font-weight: 800; color: #0f172a; cursor: pointer; border-top: 1px solid #ccfbf1; }
.rs-eq td.rs-c1 { background: #f0fdfa; }
.rs-eq.sans td, .rs-eq.sans td.rs-c1 { background: #f8fafc; color: #64748b; }
.rs-caret { display: inline-block; width: 14px; color: #0f766e; }
.rs-poste td.rs-c1 { padding-left: 30px; color: #334155; font-weight: 600; }
.rs-noms { display: flex; flex-direction: column; gap: 1px; margin-top: 3px; font-size: 10.5px; font-weight: 500; color: #64748b; line-height: 1.25; }
.rs-tbl tfoot td { position: sticky; bottom: 0; background: #0f766e; color: #fff; font-weight: 800; border: 0; }
.rs-tbl tfoot td.rs-c1 { background: #0f766e; }
.rs-tbl tfoot td.rs-tot { background: #0c5f59; }

@media (max-width: 560px) {
  .org-onglets { display: flex; width: 100%; box-sizing: border-box; }
  .org-onglets button { flex: 1; padding: 9px 6px; font-size: 13px; }
  .rs-toolbar { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
  .rs-toolbar .org-filtre, .rs-chk { grid-column: 1 / -1; }
  .rs-sp { display: none; }
  .rs-btn { padding: 8px 4px; font-size: 12px; }
  .rs-kpis { grid-template-columns: repeat(2, 1fr); gap: 8px; }
  .rs-kpi-v { font-size: 20px; }
  .rs-map-row select { font-size: 16px; max-width: 58%; }
  .rs-tbl { font-size: 12.5px; }
  .rs-tbl th, .rs-tbl td { padding: 6px 6px; }
  .rs-c1 { min-width: 118px; max-width: 132px; white-space: normal; }
  .rs-poste td.rs-c1 { padding-left: 14px; }
  .rs-n { min-width: 52px; }
}

/* ===== Vue nominative ===== */
.rs-vue { display: inline-flex; gap: 3px; background: #f1f5f9; border-radius: 9px; padding: 3px; }
.rs-vue button { border: 0; background: none; font: inherit; font-size: 12.5px; font-weight: 700; color: #64748b; padding: 6px 12px; border-radius: 7px; cursor: pointer; }
.rs-vue button.on { background: #fff; color: #0f766e; box-shadow: 0 1px 2px rgba(16,24,40,.12); }
.rs-rech { padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; min-width: 240px; background: #fff; }
.rn-wrap { display: flex; flex-direction: column; gap: 12px; }
.rn-eq { border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #fff; }
.rn-eq-h { display: flex; align-items: center; gap: 8px; padding: 9px 12px; background: #f0fdfa; font-weight: 800; color: #0f172a; font-size: 14px; border-bottom: 1px solid #ccfbf1; }
.rn-eq.sans .rn-eq-h { background: #f8fafc; color: #64748b; border-bottom-color: #e2e8f0; }
.rn-eq-n { margin-left: auto; font-size: 11.5px; font-weight: 700; color: #0f766e; background: #fff; border: 1px solid #99f6e4; border-radius: 999px; padding: 1px 9px; }
.rn-cols { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); }
.rn-col { padding: 8px 10px 10px; border-right: 1px solid #f1f5f9; min-width: 0; }
.rn-col:last-child { border-right: 0; }
.rn-col-h { display: flex; align-items: baseline; gap: 5px; font-size: 12px; font-weight: 800; color: #334155; padding-bottom: 6px; margin-bottom: 6px; border-bottom: 3px solid #94a3b8; }
.rn-col-h small { font-size: 10px; font-weight: 600; color: #94a3b8; }
.rn-col-n { margin-left: auto; font-size: 11px; background: #f1f5f9; color: #475569; border-radius: 999px; padding: 0 7px; }
.rn-col.sh-1 .rn-col-h { border-bottom-color: #f59e0b; }
.rn-col.sh-2 .rn-col-h { border-bottom-color: #0284c7; }
.rn-col.sh-3 .rn-col-h { border-bottom-color: #4f46e5; }
.rn-col.sh-J .rn-col-h { border-bottom-color: #0d9488; }
.rn-col.sh-\? .rn-col-h { border-bottom-color: #dc2626; }
.rn-vide { color: #cbd5e1; font-size: 13px; padding: 4px 2px; }
.rn-p { display: flex; flex-direction: column; padding: 5px 8px; margin-bottom: 5px; border-radius: 7px; background: #f8fafc; border-left: 3px solid var(--c); }
.rn-p.trouve { background: #fef9c3; box-shadow: 0 0 0 2px #facc15; }
.rn-nom { font-weight: 700; font-size: 12.5px; color: #0f172a; line-height: 1.2; overflow-wrap: anywhere; }
.rn-meta { font-size: 10.5px; color: #64748b; }
.rn-meta b { color: var(--c); font-weight: 700; }
@media (max-width: 900px) { .rn-cols { grid-template-columns: repeat(2, minmax(0, 1fr)); } .rn-col { border-bottom: 1px solid #f1f5f9; } }
@media (max-width: 560px) {
  .rs-vue { grid-column: 1 / -1; display: flex; }
  .rs-vue button { flex: 1; padding: 8px 6px; font-size: 13px; }
  .rs-rech { grid-column: 1 / -1; min-width: 0; width: 100%; box-sizing: border-box; font-size: 16px; }
  .rn-cols { grid-template-columns: 1fr; }
  .rn-col { border-right: 0; }
  .rn-col-vide.sh-J, .rn-col-vide.sh-\? { display: none; }
  .rn-col-vide { padding-bottom: 4px; }
  .rn-col-vide .rn-col-h { margin-bottom: 0; }
  .rn-col-vide .rn-vide { display: none; }
  .rn-nom { font-size: 14px; }
  .rn-meta { font-size: 11.5px; }
}

/* ===== HC budget ===== */
.hc-setup { background: #fffbeb; border: 1px solid #fde68a; border-radius: 10px; padding: 12px 14px; font-size: 13px; color: #92400e; }
.hc-setup pre { background: #0f172a; color: #e2e8f0; border-radius: 8px; padding: 10px; font-size: 11.5px; overflow-x: auto; margin: 8px 0 0; white-space: pre; }
.hc-kpis { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; margin-bottom: 12px; }
.hc-kpi { border: 1px solid #e2e8f0; border-radius: 11px; padding: 10px 12px; background: #fff; }
.hc-v { font-size: 24px; font-weight: 800; color: #0f172a; line-height: 1; font-variant-numeric: tabular-nums; }
.hc-l { margin-top: 5px; font-size: 11.5px; font-weight: 700; color: #64748b; }
.hc-kpi.k-dispo { background: #f0fdfa; border-color: #99f6e4; } .hc-kpi.k-dispo .hc-v { color: #0f766e; }
.hc-kpi.k-vac.on { background: #fef2f2; border-color: #fecaca; } .hc-kpi.k-vac.on .hc-v { color: #dc2626; }
.hc-kpi.k-sur.on { background: #eff6ff; border-color: #bfdbfe; } .hc-kpi.k-sur.on .hc-v { color: #1d4ed8; }
.hc-kpi.k-dep.on { background: #fff7ed; border-color: #fed7aa; } .hc-kpi.k-dep.on .hc-v { color: #c2410c; }
.hc-ok { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; border-radius: 10px; padding: 8px 12px; font-size: 13px; margin: 0 0 12px; }
.hc-form { border: 1px solid #e2e8f0; border-radius: 11px; padding: 10px 12px; margin-bottom: 12px; background: #f8fafc; }
.hc-form-t { font-size: 12.5px; font-weight: 800; color: #334155; margin-bottom: 8px; }
.hc-form-g { display: grid; grid-template-columns: 1.4fr 1.4fr 1fr .7fr auto; gap: 8px; align-items: end; }
.hc-form-g label { display: flex; flex-direction: column; gap: 4px; font-size: 11px; font-weight: 700; color: #64748b; min-width: 0; }
.hc-form-g input, .hc-form-g select { padding: 7px 9px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; background: #fff; color: #0f172a; min-width: 0; width: 100%; box-sizing: border-box; }
.hc-btn { background: #0f766e; color: #fff; border: 0; border-radius: 8px; padding: 8px 16px; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; }
.hc-form-x { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; margin-top: 10px; }
.hc-tbl th { white-space: nowrap; }
.hc-g td { font-size: 13px; }
.hc-l { cursor: pointer; }
.hc-l:hover td { background: #f8fafc; }
.hc-sh { font-size: 12px; color: #64748b; white-space: nowrap; }
.hc-in { width: 62px; padding: 4px 6px; border: 1px solid #cbd5e1; border-radius: 6px; font: inherit; font-size: 13px; font-weight: 700; text-align: center; background: #fff; }
.hc-rouge { color: #dc2626 !important; font-weight: 800; }
.hc-bleu { color: #1d4ed8 !important; font-weight: 800; }
.hc-orange { color: #c2410c !important; font-weight: 800; }
.hc-couv { display: flex; align-items: center; gap: 6px; justify-content: center; }
.hc-bar { width: 60px; height: 8px; background: #e2e8f0; border-radius: 5px; overflow: hidden; }
.hc-bar span { display: block; height: 100%; border-radius: 5px; }
.hc-del { border: 1px solid #fecaca; background: #fff; border-radius: 6px; padding: 2px 6px; cursor: pointer; }
.hc-det td { background: #fcfcfd; padding: 8px 12px 10px 30px; }
.hc-p { display: inline-block; margin: 2px 6px 2px 0; padding: 3px 9px; border-radius: 999px; background: #f0fdfa; border: 1px solid #ccfbf1; color: #0f172a; font-size: 12px; font-weight: 600; }
.hc-p small { color: #64748b; font-weight: 500; }
.hc-p.dep { background: #fff7ed; border-color: #fed7aa; }
.hc-p.vac { background: #fef2f2; border: 1px dashed #f87171; color: #dc2626; }
.hc-vide { color: #94a3b8; font-size: 12px; }
.hc-hors { border: 1px solid #fdba74; background: #fff7ed; border-radius: 10px; margin-top: 12px; }
.hc-hors small { color: #94a3b8; font-weight: 500; }
.hc-hors-l { padding: 0 12px 10px; }
@media (max-width: 900px) { .hc-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } .hc-form-g { grid-template-columns: 1fr 1fr; } .hc-btn { grid-column: 1 / -1; } }
@media (max-width: 560px) {
  .org-onglets button { font-size: 12px; padding: 9px 4px; }
  .hc-toolbar { grid-template-columns: 1fr 1fr; }
  .hc-toolbar .org-filtre { grid-column: auto; font-size: 16px; }
  .hc-toolbar .rs-exp { grid-column: 1 / -1; }
  .hc-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .hc-v { font-size: 20px; }
  .hc-form-g input, .hc-form-g select { font-size: 16px; }
  .hc-btn { padding: 11px; }
  .hc-form-x .rs-btn { flex: 1 1 100%; padding: 9px; }
  .hc-in { font-size: 16px; width: 54px; }
  .hc-bar { width: 36px; }
}
</style>
