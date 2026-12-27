<script setup>
import { ref, computed, onMounted, inject, watch } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'
import MiniChart from '../components/MiniChart.vue'
import { ICONS, TINTS } from '../icons.js'
import { LOGO_HTML } from '../logo'
import { getCadences, getEquipements, getAteliers } from '../referentiels'

// Modèles téléchargeables (hébergés dans public/modeles/)
const MODELES_BASE = import.meta.env.BASE_URL + 'modeles/'
const urlModeleXlsx = MODELES_BASE + 'Template_TRS_par_poste_LDM.xlsx'
const urlFicheA4 = MODELES_BASE + 'Fiche_releve_TRS_poste_A4.pdf'

const postes = ref([])
const postesPrec = ref([])              // période précédente de même durée (variance d'évolution)
const periodePrec = ref({ du: '', au: '' })
const cadences = ref([])
const chargement = ref(true)
const msg = ref('')

const now = new Date()
const du = ref(new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10))
const au = ref(now.toISOString().slice(0, 10))

// [cle, colonne, libellé, couleur, groupe] — planifié (organisationnel) vs subi (non planifié)
const MOTIFS = [
  ['format', 'arret_format_min', 'Changement de format', '#f59e0b', 'plan'],
  ['vdlg', 'arret_vdlg_min', 'VDLG', '#6366f1', 'plan'],
  ['vdlp', 'arret_vdlp_min', 'VDLP', '#818cf8', 'plan'],
  ['nettoyage', 'arret_nettoyage_min', 'Nettoyage (hors VDL)', '#0f766e', 'plan'],
  ['maintenance', 'arret_maintenance_min', 'Maintenance préventive', '#0891b2', 'plan'],
  ['panne', 'arret_panne_min', 'Panne', '#ef4444', 'subi'],
  ['attente', 'arret_attente_min', 'Attente', '#94a3b8', 'subi'],
  ['reglage', 'arret_reglage_min', 'Réglage (en cours)', '#8b5cf6', 'subi'],
  ['autre', 'arret_autre_min', 'Autre', '#cbd5e1', 'subi']
]
const CLES_PLAN = MOTIFS.filter(m => m[4] === 'plan').map(m => m[0])

async function fetchAllPaged(make) { const page = 1000; let from = 0, all = []; while (true) { const { data, error } = await make().range(from, from + page - 1); if (error || !data || !data.length) break; all = all.concat(data); if (data.length < page) break; from += page } return all }
async function charger() {
  chargement.value = true; msg.value = ''
  // Chargements paginés : trs_postes (période) ET cadences_produit peuvent dépasser 1000 lignes.
  // Sans pagination -> postes tronqués et/ou cadences manquantes -> Performance/TRS à 0 % à tort.
  postes.value = await fetchAllPaged(() => supabase.from('trs_postes').select('*, equipements(code, nom), produits(code_pf, designation)').eq('actif', true).gte('date', du.value).lte('date', au.value))
  // Période précédente de même durée -> variance d'évolution du TRS
  { const d0 = new Date(du.value), d1 = new Date(au.value)
    const nbJ = Math.round((d1 - d0) / 86400000) + 1
    const pAu = new Date(d0.getTime() - 86400000), pDu = new Date(pAu.getTime() - (nbJ - 1) * 86400000)
    const pDuS = pDu.toISOString().slice(0, 10), pAuS = pAu.toISOString().slice(0, 10)
    periodePrec.value = { du: pDuS, au: pAuS }
    postesPrec.value = await fetchAllPaged(() => supabase.from('trs_postes').select('*, equipements(code, nom), produits(code_pf, designation)').eq('actif', true).gte('date', pDuS).lte('date', pAuS)) }
  cadences.value = await getCadences()
  // Rattachement équipement -> atelier (département) pour le filtre
  try {
    const [eqs, ats] = await Promise.all([getEquipements(), getAteliers()])
    const am = {}; for (const e of eqs || []) am[e.id] = e.atelier_id; equipAtelierId.value = am
    const nm = {}; for (const a of ats || []) nm[a.id] = a.nom || a.code; atelierNomById.value = nm
  } catch (e) { /* référentiels indisponibles -> filtre département vide */ }
  const ro = await supabase.from('equipements').select('id, objectif_trs').eq('actif', true)
  if (!ro.error) { colObjectif.value = true; const m = {}; for (const e of ro.data || []) m[e.id] = e.objectif_trs; objectifs.value = m }
  else colObjectif.value = false
  chargement.value = false
}
onMounted(charger)

// Objectifs / cibles de TRS
const peutEditer = inject('peutEditer', ref(false))
const objectifs = ref({})           // equipId -> objectif_trs (fraction) depuis la base
const colObjectif = ref(false)      // vrai une fois la migration 012 exécutée
const OBJ_DEF_KEY = 'ldmfab-trs-objectif-defaut'
const objectifDefaut = ref(0.75)    // cible par défaut du site (modifiable, mémorisée)
try { const v = localStorage.getItem(OBJ_DEF_KEY); if (v != null && v !== '') objectifDefaut.value = Number(v) } catch (e) { /* ignore */ }
function setObjectifDefaut(pct) {
  const v = Math.max(0, Math.min(100, Number(pct) || 0)) / 100
  objectifDefaut.value = v
  try { localStorage.setItem(OBJ_DEF_KEY, String(v)) } catch (e) { /* ignore */ }
}
const objectifDe = (id) => { const o = objectifs.value[id]; return (o != null && o > 0) ? Number(o) : objectifDefaut.value }
async function majObjectif(id, pct) {
  if (!colObjectif.value) return
  const val = (pct === '' || pct == null) ? null : Math.max(0, Math.min(100, Number(pct))) / 100
  const r = await supabase.from('equipements').update({ objectif_trs: val }).eq('id', id)
  if (!r.error) objectifs.value = { ...objectifs.value, [id]: val }
}

function cadenceDe(eq, pr) {
  const c = cadences.value.find(c => c.equipement_id === eq && c.produit_id === pr)
  if (!c || c.cadence_nominale == null) return { value: 0, mode: 'debit' }
  const v = Number(c.cadence_nominale)
  if (c.mode === 'temps') return { value: v > 0 ? 60 / v : 0, mode: 'debit' }   // min/lot -> lots/h (production = nb de lots)
  return { value: v, mode: c.mode || 'debit' }
}

const equipFiltre = ref('')
const moisVisible = ref(true)
// Filtre par département (= atelier de l'équipement), en amont du filtre équipement
const equipAtelierId = ref({})
const atelierNomById = ref({})
const deptFiltre = ref('')
const deptOf = (equipId) => atelierNomById.value[equipAtelierId.value[equipId]] || ''
const _normA = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
const PROC_ATEL = [['pesee', 'pesage', 'dispensing', 'repartition'], ['granulation', 'granul'], ['sechage', 'sechoir'], ['melange', 'tamisage', 'mixing'], ['compression', 'comprime'], ['gelule', 'gelulage', 'capsul', 'encapsul'], ['pelliculage', 'enrobage', 'drage', 'coating'], ['fabrication', 'creme', 'pommade', 'liquide', 'sirop', 'gel '], ['remplissage', 'tube', 'filling'], ['conditionnement', 'blister', 'etui', 'encartonn', 'suremball', 'fardel', 'palett']]
function rangAtelier(nom) { const n = _normA(nom); for (let i = 0; i < PROC_ATEL.length; i++) if (PROC_ATEL[i].some(k => n.includes(k))) return 100 + i; return 999 }
const equipList = computed(() => {
  const m = {}
  for (const s of postes.value) if (s.equipements && !m[s.equipement_id]) m[s.equipement_id] = { id: s.equipement_id, code: s.equipements.code, nom: s.equipements.nom, dept: deptOf(s.equipement_id) }
  return Object.values(m).sort((a, b) => String(a.code).localeCompare(String(b.code)))
})
const deptList = computed(() => { const set = new Set(); for (const e of equipList.value) if (e.dept) set.add(e.dept); return [...set].sort((a, b) => (rangAtelier(a) - rangAtelier(b)) || a.localeCompare(b, 'fr')) })
const equipListFiltree = computed(() => deptFiltre.value ? equipList.value.filter(e => e.dept === deptFiltre.value) : equipList.value)
watch(deptFiltre, () => { if (equipFiltre.value) { const e = equipList.value.find(x => x.id === equipFiltre.value); if (e && deptFiltre.value && e.dept !== deptFiltre.value) equipFiltre.value = '' } })
const equipFiltreCode = computed(() => { const e = equipList.value.find(e => e.id === equipFiltre.value); return e ? e.code : '' })

// Sélecteur produit recherchable (barre de recherche + liste filtrée) : restreint
// toute l'analyse TRS au produit choisi, pour la démontrer produit par produit.
const produitFiltre = ref('')
const rechercheProd = ref('')
const prodOuvert = ref(false)
const normP = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
const produitList = computed(() => {
  const m = {}
  for (const s of postes.value) if (s.produit_id && !m[s.produit_id]) m[s.produit_id] = { id: s.produit_id, code: s.produits ? s.produits.code_pf : '?', desig: s.produits ? (s.produits.designation || '') : '' }
  return Object.values(m).sort((a, b) => String(a.code).localeCompare(String(b.code)))
})
const produitListFiltree = computed(() => {
  const q = normP(rechercheProd.value).trim()
  if (!q) return produitList.value
  return produitList.value.filter(p => normP(p.code + ' ' + p.desig).includes(q))
})
const produitFiltreLabel = computed(() => { const p = produitList.value.find(p => p.id === produitFiltre.value); return p ? (p.code + (p.desig ? ' — ' + p.desig : '')) : '' })
function selectProduit(p) { produitFiltre.value = p.id; rechercheProd.value = p.code + (p.desig ? ' — ' + p.desig : ''); prodOuvert.value = false }
function clearProduit() { produitFiltre.value = ''; rechercheProd.value = ''; prodOuvert.value = false }

const postesFiltres = computed(() => postes.value.filter(s =>
  (!deptFiltre.value || deptOf(s.equipement_id) === deptFiltre.value) &&
  (!equipFiltre.value || s.equipement_id === equipFiltre.value) &&
  (!produitFiltre.value || s.produit_id === produitFiltre.value)
))
const MOIS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc']
const trsParMois = computed(() => {
  const parM = {}
  for (const s of postesFiltres.value) {
    const mo = new Date(s.date).getMonth()
    if (!parM[mo]) parM[mo] = { ouverture: 0, fonct: 0, theo: 0, prodPerf: 0, ecoule: 0, fonctPerf: 0, prodQual: 0, rebutsQual: 0 }
    const a = parM[mo]
    const to = s.temps_ouverture_min || 0
    let arr = 0
    for (const m of MOTIFS) arr += s[m[1]] || 0
    const tf = Math.max(0, to - arr)
    a.ouverture += to; a.fonct += tf
    const cd = cadenceDe(s.equipement_id, s.produit_id)
    if (cd.mode === 'cycle') { a.ecoule += Number(s.production_realisee) || 0; a.fonctPerf += tf }
    else if (cd.value > 0) { a.theo += (tf / 60) * cd.value; a.prodPerf += Number(s.production_realisee) || 0; a.prodQual += Number(s.production_realisee) || 0; a.rebutsQual += Number(s.rebuts) || 0 }
  }
  const out = Array(12).fill(0)
  for (let mo = 0; mo < 12; mo++) {
    const a = parM[mo]; if (!a) continue
    const dispo = a.ouverture ? a.fonct / a.ouverture : 0
    const perf = a.theo ? Math.min(1, a.prodPerf / a.theo) : (a.fonctPerf ? Math.min(1, a.ecoule / a.fonctPerf) : 0)
    const qualite = a.prodQual ? Math.max(0, (a.prodQual - a.rebutsQual) / a.prodQual) : 1
    out[mo] = +((dispo * perf * qualite) * 100).toFixed(1)
  }
  return out
})
// TRS technique par mois (arrêts planifiés exclus du temps requis)
const trsTechParMois = computed(() => {
  const parM = {}
  for (const s of postesFiltres.value) {
    const mo = new Date(s.date).getMonth()
    if (!parM[mo]) parM[mo] = { ouverture: 0, fonct: 0, arrPlan: 0, theo: 0, prodPerf: 0, ecoule: 0, fonctPerf: 0, prodQual: 0, rebutsQual: 0 }
    const a = parM[mo]
    const to = s.temps_ouverture_min || 0
    let arr = 0, arrP = 0
    for (const m of MOTIFS) { const v = s[m[1]] || 0; arr += v; if (m[4] === 'plan') arrP += v }
    const tf = Math.max(0, to - arr)
    a.ouverture += to; a.fonct += tf; a.arrPlan += arrP
    const cd = cadenceDe(s.equipement_id, s.produit_id)
    if (cd.mode === 'cycle') { a.ecoule += Number(s.production_realisee) || 0; a.fonctPerf += tf }
    else if (cd.value > 0) { a.theo += (tf / 60) * cd.value; a.prodPerf += Number(s.production_realisee) || 0; a.prodQual += Number(s.production_realisee) || 0; a.rebutsQual += Number(s.rebuts) || 0 }
  }
  const out = Array(12).fill(0)
  for (let mo = 0; mo < 12; mo++) {
    const a = parM[mo]; if (!a) continue
    const requis = Math.max(0, a.ouverture - a.arrPlan)
    const dispoTech = requis ? a.fonct / requis : 0
    const perf = a.theo ? Math.min(1, a.prodPerf / a.theo) : (a.fonctPerf ? Math.min(1, a.ecoule / a.fonctPerf) : 0)
    const qualite = a.prodQual ? Math.max(0, (a.prodQual - a.rebutsQual) / a.prodQual) : 1
    out[mo] = +((dispoTech * perf * qualite) * 100).toFixed(1)
  }
  return out
})

// TRS par poste 3×8 (Matin / Après-midi / Nuit = postes 1 / 2 / 3)
const POSTE_LIB = { 1: 'Matin', 2: 'Après-midi', 3: 'Nuit' }
const trsParPoste = computed(() => {
  const by = {}
  for (const s of postesFiltres.value) {
    const p = Number(s.poste) || 0
    if (!by[p]) by[p] = { ouverture: 0, fonct: 0, theo: 0, prodPerf: 0, ecoule: 0, fonctPerf: 0, prodQual: 0, rebutsQual: 0, nb: 0 }
    const a = by[p]
    const to = s.temps_ouverture_min || 0
    let arr = 0
    for (const m of MOTIFS) arr += s[m[1]] || 0
    const tf = Math.max(0, to - arr)
    a.ouverture += to; a.fonct += tf; a.nb++
    const cd = cadenceDe(s.equipement_id, s.produit_id)
    if (cd.mode === 'cycle') { a.ecoule += Number(s.production_realisee) || 0; a.fonctPerf += tf }
    else if (cd.value > 0) { a.theo += (tf / 60) * cd.value; a.prodPerf += Number(s.production_realisee) || 0; a.prodQual += Number(s.production_realisee) || 0; a.rebutsQual += Number(s.rebuts) || 0 }
  }
  return [1, 2, 3].map(p => {
    const a = by[p]
    if (!a) return { poste: p, lib: POSTE_LIB[p], nb: 0, dispo: 0, perf: 0, qualite: 0, trs: 0, vide: true }
    const dispo = a.ouverture ? a.fonct / a.ouverture : 0
    const perf = a.theo ? Math.min(1, a.prodPerf / a.theo) : (a.fonctPerf ? Math.min(1, a.ecoule / a.fonctPerf) : 0)
    const qualite = a.prodQual ? Math.max(0, (a.prodQual - a.rebutsQual) / a.prodQual) : 1
    return { poste: p, lib: POSTE_LIB[p], nb: a.nb, dispo, perf, qualite, trs: dispo * perf * qualite, vide: false }
  })
})

// Équipements fusionnés en une seule ligne (mêmes unités physiques d'un même ensemble).
const GROUPES_EQUIP = [{ codes: ['PR034', 'PR035'], code: 'PR034/PR035', nom: 'Granulation & Séchage COMASA' }]
function aggregerEquip(src) {
  const m = {}
  for (const s of src) {
    const code = s.equipements ? s.equipements.code : '?'
    const grp = GROUPES_EQUIP.find(x => x.codes.includes(code))
    const k = grp ? ('grp:' + grp.code) : String(s.equipement_id)
    if (!m[k]) m[k] = {
      id: s.equipement_id, code: grp ? grp.code : code, nom: grp ? grp.nom : (s.equipements ? s.equipements.nom : ''),
      ouverture: 0, fonct: 0, theo: 0, prodPerf: 0, ecoule: 0, fonctPerf: 0, prodQual: 0, rebutsQual: 0, nbPostes: 0,
      arrets: Object.fromEntries(MOTIFS.map(mo => [mo[0], 0]))
    }
    const e = m[k]
    const to = s.temps_ouverture_min || 0
    let arr = 0
    for (const mo of MOTIFS) { const v = s[mo[1]] || 0; e.arrets[mo[0]] += v; arr += v }
    const tf = Math.max(0, to - arr)
    e.ouverture += to; e.fonct += tf; e.nbPostes++
    const cd = cadenceDe(s.equipement_id, s.produit_id)
    if (cd.mode === 'cycle') {
      e.ecoule += Number(s.production_realisee) || 0
      e.fonctPerf += tf
    } else if (cd.value > 0) {
      e.theo += (tf / 60) * cd.value
      e.prodPerf += Number(s.production_realisee) || 0
      e.prodQual += Number(s.production_realisee) || 0
      e.rebutsQual += Number(s.rebuts) || 0
    }
  }
  return Object.values(m).map(e => {
    const dispo = e.ouverture ? e.fonct / e.ouverture : 0
    const perf = e.theo ? Math.min(1, e.prodPerf / e.theo) : (e.fonctPerf ? Math.min(1, e.ecoule / e.fonctPerf) : 0)
    const qualite = e.prodQual ? Math.max(0, (e.prodQual - e.rebutsQual) / e.prodQual) : 1
    const arrPlan = CLES_PLAN.reduce((s, c) => s + (e.arrets[c] || 0), 0)
    const requis = Math.max(0, e.ouverture - arrPlan)
    const dispoTech = requis ? e.fonct / requis : 0
    const trs = dispo * perf * qualite
    const objectif = objectifDe(e.id)
    return { ...e, dispo, perf, qualite, trs, objectif, sousObjectif: trs < objectif, ecartObj: trs - objectif, arrPlan, requis, dispoTech, trsTech: dispoTech * perf * qualite, pctNettoyage: e.ouverture ? e.arrets.nettoyage / e.ouverture : 0 }
  }).sort((a, b) => b.trs - a.trs)
}
const parEquip = computed(() => aggregerEquip(postesFiltres.value))
const postesPrecFiltres = computed(() => postesPrec.value.filter(s =>
  (!deptFiltre.value || deptOf(s.equipement_id) === deptFiltre.value) &&
  (!equipFiltre.value || s.equipement_id === equipFiltre.value) &&
  (!produitFiltre.value || s.produit_id === produitFiltre.value)
))
const parEquipPrec = computed(() => aggregerEquip(postesPrecFiltres.value))

const pertes = computed(() => {
  const t = Object.assign({ ouverture: 0, fonct: 0 }, Object.fromEntries(MOTIFS.map(mo => [mo[0], 0])))
  for (const e of parEquip.value) {
    t.ouverture += e.ouverture; t.fonct += e.fonct
    for (const mo of MOTIFS) t[mo[0]] += e.arrets[mo[0]]
  }
  return t
})
const totalArrets = computed(() => MOTIFS.reduce((s, mo) => s + pertes.value[mo[0]], 0))

// TRS global (pondéré)
function trsGlobalDe(arr) {
  let ouv = 0, sTrs = 0, sDispo = 0, sPerf = 0, sQual = 0, sTrsTech = 0, sDispoTech = 0
  for (const e of arr) { ouv += e.ouverture; sTrs += e.trs * e.ouverture; sDispo += e.dispo * e.ouverture; sPerf += e.perf * e.ouverture; sQual += e.qualite * e.ouverture; sTrsTech += e.trsTech * e.ouverture; sDispoTech += e.dispoTech * e.ouverture }
  return ouv ? { dispo: sDispo / ouv, perf: sPerf / ouv, qualite: sQual / ouv, trs: sTrs / ouv, dispoTech: sDispoTech / ouv, trsTech: sTrsTech / ouv } : { dispo: 0, perf: 0, qualite: 0, trs: 0, dispoTech: 0, trsTech: 0 }
}
const global = computed(() => trsGlobalDe(parEquip.value))
const globalPrec = computed(() => trsGlobalDe(parEquipPrec.value))
const VAR_COL = { up: '#16a34a', down: '#dc2626', flat: '#64748b', na: '#94a3b8' }
// Variance d'évolution : TRS de la période vs période précédente de même durée (en points)
const variance = computed(() => {
  const cur = global.value.trs, prev = globalPrec.value.trs
  const hasPrev = parEquipPrec.value.length > 0
  const delta = (cur - prev) * 100
  const sens = !hasPrev ? 'na' : (delta > 0.05 ? 'up' : (delta < -0.05 ? 'down' : 'flat'))
  return { hasPrev, cur, prev, delta, sens, arrow: sens === 'up' ? '▲' : sens === 'down' ? '▼' : '▬' }
})

const trsParEquipChart = computed(() => [{ label: 'TRS %', color: '#4338ca', data: parEquip.value.map(e => +(e.trs * 100).toFixed(1)) }])
const labelsEquip = computed(() => parEquip.value.map(e => e.nom ? e.code + ' — ' + e.nom : e.code))
const pertesChart = computed(() => [{ label: 'Minutes', color: '#64748b', data: MOTIFS.map(mo => pertes.value[mo[0]]) }])
const labelsMotifs = computed(() => MOTIFS.map(mo => mo[2]))

const pct = (x) => (x * 100).toFixed(1) + ' %'
const fmt = (n) => n == null ? '0' : Math.round(Number(n)).toLocaleString('fr-FR')
const heures = (min) => (min / 60).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' h'
// Logo de type de fichier (page + bandeau coloré + format) pour les boutons d'export compacts.
const fileIco = (txt, col) => '<svg width="22" height="22" viewBox="0 0 28 28" aria-hidden="true"><path d="M6 3h9l7 7v15.5a1.5 1.5 0 0 1-1.5 1.5h-14A1.5 1.5 0 0 1 5 25.5V4.5A1.5 1.5 0 0 1 6 3z" fill="#fff" stroke="#cbd5e1" stroke-width="1.1"/><path d="M15 3l7 7h-5.5A1.5 1.5 0 0 1 15 8.5V3z" fill="#e2e8f0"/><rect x="2.5" y="15" width="23" height="9" rx="2" fill="' + col + '"/><text x="14" y="21.7" text-anchor="middle" font-size="6.6" font-weight="800" fill="#fff" font-family="Arial, sans-serif">' + txt + '</text></svg>'
// Niveau OEE : vert ≥ 85 %, orange 65–85 %, rouge < 65 %
const niv = (x) => x >= 0.85 ? 'ok' : (x >= 0.65 ? 'mid' : 'ko')
const NIV_COL = { ok: '#16a34a', mid: '#d97706', ko: '#dc2626' }
const pctNum = (x) => Math.round((x || 0) * 100)
// Facteur limitant = la plus basse des trois composantes
const facteurLimitant = computed(() => {
  const g = global.value
  const arr = [['Disponibilité', g.dispo], ['Performance', g.perf], ['Qualité', g.qualite]].sort((a, b) => a[1] - b[1])
  return { nom: arr[0][0], val: arr[0][1] }
})
const topPerte = computed(() => {
  let best = null
  for (const mo of MOTIFS) { const v = pertes.value[mo[0]]; if (v > 0 && (!best || v > best.min)) best = { label: mo[2], min: v } }
  return best
})
// Pareto séparé planifié / subi (chaque groupe trié décroissant + % cumulé intra-groupe)
const paretoDe = (groupe) => {
  const list = MOTIFS.filter(m => m[4] === groupe)
  const tot = list.reduce((s, mo) => s + (pertes.value[mo[0]] || 0), 0)
  const rows = list.map(mo => ({ cle: mo[0], label: mo[2], color: mo[3], min: pertes.value[mo[0]] || 0, pct: tot ? (pertes.value[mo[0]] || 0) / tot * 100 : 0 }))
    .filter(r => r.min > 0).sort((a, b) => b.min - a.min)
  let cum = 0; for (const r of rows) { cum += r.pct; r.cum = cum }
  return { rows, total: tot }
}
const paretoPlan = computed(() => paretoDe('plan'))
const paretoSubi = computed(() => paretoDe('subi'))
const aucunArret = computed(() => totalArrets.value === 0)

// TRS journalier du mois en cours (jours 1..aujourd'hui), coloré par niveau. Respecte les filtres.
const MOIS_LONG = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre']
const moisEnCoursLabel = computed(() => { const d = new Date(); return MOIS_LONG[d.getMonth()] + ' ' + d.getFullYear() })
const joursMois = computed(() => {
  const now = new Date(); const y = now.getFullYear(), mo = now.getMonth(), nb = now.getDate()
  const acc = {}
  for (let d = 1; d <= nb; d++) acc[d] = { ouverture: 0, fonct: 0, arrPlan: 0, theo: 0, prodPerf: 0, ecoule: 0, fonctPerf: 0, prodQual: 0, rebutsQual: 0, nb: 0 }
  for (const s of postesFiltres.value) {
    const dt = new Date(s.date)
    if (dt.getFullYear() !== y || dt.getMonth() !== mo) continue
    const a = acc[dt.getDate()]; if (!a) continue
    const to = s.temps_ouverture_min || 0
    let arr = 0, arrP = 0
    for (const m of MOTIFS) { const v = s[m[1]] || 0; arr += v; if (m[4] === 'plan') arrP += v }
    const tf = Math.max(0, to - arr)
    a.ouverture += to; a.fonct += tf; a.arrPlan += arrP; a.nb++
    const cd = cadenceDe(s.equipement_id, s.produit_id)
    if (cd.mode === 'cycle') { a.ecoule += Number(s.production_realisee) || 0; a.fonctPerf += tf }
    else if (cd.value > 0) { a.theo += (tf / 60) * cd.value; a.prodPerf += Number(s.production_realisee) || 0; a.prodQual += Number(s.production_realisee) || 0; a.rebutsQual += Number(s.rebuts) || 0 }
  }
  const out = []
  for (let d = 1; d <= nb; d++) {
    const a = acc[d]
    if (!a.nb) { out.push({ jour: d, trs: 0, trsTech: 0, nb: 0 }); continue }
    const dispo = a.ouverture ? a.fonct / a.ouverture : 0
    const requis = Math.max(0, a.ouverture - a.arrPlan)
    const dispoTech = requis ? a.fonct / requis : 0
    const perf = a.theo ? Math.min(1, a.prodPerf / a.theo) : (a.fonctPerf ? Math.min(1, a.ecoule / a.fonctPerf) : 0)
    const qualite = a.prodQual ? Math.max(0, (a.prodQual - a.rebutsQual) / a.prodQual) : 1
    out.push({ jour: d, trs: dispo * perf * qualite, trsTech: dispoTech * perf * qualite, nb: a.nb })
  }
  return out
})
const joursAvecData = computed(() => joursMois.value.some(j => j.nb > 0))
const trsMoyenMois = computed(() => { const a = joursMois.value.filter(j => j.nb > 0); return a.length ? a.reduce((s, j) => s + j.trs, 0) / a.length : 0 })

// Shifts (postes 3×8) non remplis sur le mois en cours, affichés sous chaque barre du TRS journalier.
// Régime usine : 3×8 du samedi 22:00 au jeudi 22:00 ; week-end (ven–sam) 2×8 06:00–22:00
// Une nuit (22:00 → 06:00) porte la date de sa FIN : la nuit de samedi 22:00 à dimanche 06:00
// est saisie au dimanche → nuits datées dim à jeu ; pas de nuit datée vendredi ni samedi
// (même règle que « Saisie TRS »). Nuit attendue par jour (getDay : 0=dim … 6=sam).
const NUIT_ATTENDUE_JOUR = [true, true, true, true, true, false, false]
const JOURS_SEM = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam']
const SHIFT_ETAT_LIB = { ok: 'rempli', manque: 'NON REMPLI', repos: 'repos', attente: 'pas encore saisi', hors: 'hors période affichée' }
// Un shift est rempli dès qu'une saisie existe, quel que soit le produit : le filtre produit
// est donc ignoré ici (sinon un shift tourné sur un autre produit passerait pour non rempli).
const shiftsMois = computed(() => {
  const now = new Date(), y = now.getFullYear(), mo = now.getMonth(), tdy = now.getDate()
  const pad = (n) => String(n).padStart(2, '0')
  const saisis = {}   // 'AAAA-MM-JJ|poste' -> Set(équipements saisis)
  for (const s of postes.value) {
    if (deptFiltre.value && deptOf(s.equipement_id) !== deptFiltre.value) continue
    if (equipFiltre.value && s.equipement_id !== equipFiltre.value) continue
    const k = String(s.date).slice(0, 10) + '|' + Number(s.poste)
    ;(saisis[k] || (saisis[k] = new Set())).add(s.equipement_id)
  }
  const out = []
  for (let d = 1; d <= tdy; d++) {
    const dow = new Date(y, mo, d).getDay(), ds = y + '-' + pad(mo + 1) + '-' + pad(d)
    const horsPeriode = ds < du.value || ds > au.value   // jours non chargés : ne rien affirmer
    const shifts = [1, 2, 3].map(p => {
      const nb = saisis[ds + '|' + p] ? saisis[ds + '|' + p].size : 0
      const attendu = p !== 3 || NUIT_ATTENDUE_JOUR[dow]
      const etat = nb ? 'ok' : horsPeriode ? 'hors' : !attendu ? 'repos' : d === tdy ? 'attente' : 'manque'
      return { poste: p, lib: POSTE_LIB[p], nb, attendu, etat }
    })
    out.push({ jour: d, date: ds, dow, clos: d < tdy && !horsPeriode, shifts, manquants: shifts.filter(x => x.etat === 'manque') })
  }
  return out
})
const shiftsManquants = computed(() => {
  let manquants = 0, attendus = 0
  for (const j of shiftsMois.value) {
    if (!j.clos) continue        // uniquement les jours déjà terminés
    attendus += j.shifts.filter(x => x.attendu).length
    manquants += j.manquants.length
  }
  return { manquants, attendus, remplis: attendus - manquants }
})
const joursIncomplets = computed(() => shiftsMois.value.filter(j => j.manquants.length))
const listeShiftsOuverte = ref(false)
const titreShifts = (j) => JOURS_SEM[j.dow] + ' ' + j.jour + '\n' + j.shifts.map(x => x.lib + ' : ' + SHIFT_ETAT_LIB[x.etat] + (x.nb && !equipFiltre.value ? ' (' + x.nb + ' équip.)' : '')).join('\n')

// Drill-down du Pareto : cliquer un motif déplie les postes qui l'ont généré
const detailMotif = ref('')
function toggleDetail(cle) { detailMotif.value = detailMotif.value === cle ? '' : cle }
const dateFr = (d) => { try { return new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' }) } catch (e) { return d } }
const detailLabel = computed(() => { const mo = MOTIFS.find(m => m[0] === detailMotif.value); return mo ? mo[2] : '' })
const detailRows = computed(() => {
  const mo = MOTIFS.find(m => m[0] === detailMotif.value)
  if (!mo) return []
  const col = mo[1]
  return postesFiltres.value.map(s => ({
    date: s.date, lib: POSTE_LIB[Number(s.poste)] || ('P' + (s.poste || '?')),
    code: s.equipements ? s.equipements.code : '?', nom: s.equipements ? s.equipements.nom : '',
    prod: s.produits ? (s.produits.code_pf || '') : '', min: Number(s[col]) || 0
  })).filter(r => r.min > 0).sort((a, b) => b.min - a.min || (a.date < b.date ? 1 : -1))
})
const detailTotal = computed(() => detailRows.value.reduce((s, r) => s + r.min, 0))
// Répartition planifié / subi des arrêts (part organisationnelle vs fiabilité)
const ratioPlanifie = computed(() => {
  const p = paretoPlan.value.total, s = paretoSubi.value.total, tot = p + s
  return { plan: p, subi: s, total: tot, pctPlan: tot ? Math.round(p / tot * 100) : 0, pctSubi: tot ? Math.round(s / tot * 100) : 0 }
})
const sousObjectifCount = computed(() => parEquip.value.filter(e => e.sousObjectif).length)
const globalSousObjectif = computed(() => global.value.trs < objectifDefaut.value)

// Export PDF (fenêtre d'impression, logo ProdTrack) — reflète les filtres actifs.
function exporterPDF() {
  if (!parEquip.value.length) { msg.value = 'Rien à exporter sur cette période.'; return }
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const dFr = (d) => { try { return new Date(d).toLocaleDateString('fr-FR') } catch (e) { return d } }
  const g = global.value
  const eqSel = equipList.value.find(e => e.id === equipFiltre.value)
  const equipTxt = equipFiltre.value ? (equipFiltreCode.value + (eqSel && eqSel.nom ? ' — ' + eqSel.nom : '')) : 'Tous'
  const prodTxt = produitFiltre.value ? produitFiltreLabel.value : 'Tous'
  const deptTxt = deptFiltre.value || 'Tous'

  // Anneau TRS + chaîne D×P×Q (couleurs par niveau OEE), comme l'écran
  const nivC = (x) => NIV_COL[niv(x)]
  const p0 = (x) => Math.round((x || 0) * 100)
  const ce = ';-webkit-print-color-adjust:exact;print-color-adjust:exact'
  const donut = '<svg viewBox="0 0 42 42" width="104" height="104"><circle cx="21" cy="21" r="15.915" fill="none" stroke="#eef2f6" stroke-width="3.6"/><circle cx="21" cy="21" r="15.915" fill="none" stroke="' + nivC(g.trs) + '" stroke-width="3.6" stroke-linecap="round" stroke-dasharray="' + p0(g.trs) + ' ' + (100 - p0(g.trs)) + '" stroke-dashoffset="25" style="' + ce + '"/><text x="21" y="20.5" text-anchor="middle" font-size="9" font-weight="800" fill="' + nivC(g.trs) + '">' + p0(g.trs) + '%</text><text x="21" y="27" text-anchor="middle" font-size="3.4" font-weight="700" fill="#94a3b8" letter-spacing="0.15em">TRS</text></svg>'
  const chainRow = (lbl, v) => '<div class="hcr"><span class="hcl">' + lbl + '</span><span class="hct"><span class="hcf" style="width:' + p0(v) + '%;background:' + nivC(v) + ce + '"></span></span><span class="hcv" style="color:' + nivC(v) + '">' + p0(v) + ' %</span></div>'
  const heroTech = '<div class="herotech">TRS technique<br><b style="color:' + nivC(g.trsTech) + '">' + p0(g.trsTech) + ' %</b><br><small>arrêts planifiés exclus</small></div>'
  const hero = '<div class="hero"><div style="text-align:center">' + donut + heroTech + '</div><div class="chain">' + chainRow('Disponibilité', g.dispo) + chainRow('Performance', g.perf) + chainRow('Qualité', g.qualite) + '<div class="formula">Disponibilité × Performance × Qualité = <b>TRS global</b></div></div></div>'
  const fl = facteurLimitant.value, tp = topPerte.value
  const interpret = '<div class="interp">💡 TRS global <b style="color:' + nivC(g.trs) + '">' + p0(g.trs) + ' %</b> · TRS technique <b style="color:' + nivC(g.trsTech) + '">' + p0(g.trsTech) + ' %</b> (arrêts planifiés exclus) — facteur limitant : <b>' + esc(fl.nom) + '</b> (' + p0(fl.val) + ' %)' + (tp ? '. Principal poste d\'arrêt : <b>' + esc(tp.label) + '</b> (' + heures(tp.min) + ').' : '') + '</div>'

  // TRS par poste (3×8) — mini-anneaux Matin / Après-midi / Nuit
  const posteDonut = (trs, vide) => '<svg viewBox="0 0 42 42" width="62" height="62"><circle cx="21" cy="21" r="15.915" fill="none" stroke="#eef2f6" stroke-width="4"/>' + (vide ? '' : '<circle cx="21" cy="21" r="15.915" fill="none" stroke="' + nivC(trs) + '" stroke-width="4" stroke-linecap="round" stroke-dasharray="' + p0(trs) + ' ' + (100 - p0(trs)) + '" stroke-dashoffset="25" style="' + ce + '"/>') + '<text x="21" y="24" text-anchor="middle" font-size="10" font-weight="800" fill="' + (vide ? '#cbd5e1' : nivC(trs)) + '">' + (vide ? '—' : p0(trs) + '%') + '</text></svg>'
  const posteCells = trsParPoste.value.map(p => '<div class="pcell"><div>' + posteDonut(p.trs, p.vide) + '</div><div class="pm"><div class="plib">' + esc(p.lib) + ' <span class="pn">Poste ' + p.poste + '</span></div>' + (p.vide ? '<div class="pv">Aucune saisie</div>' : '<div class="pdpq"><b style="color:' + nivC(p.dispo) + '">D ' + p0(p.dispo) + '%</b> · <b style="color:' + nivC(p.perf) + '">P ' + p0(p.perf) + '%</b> · <b style="color:' + nivC(p.qualite) + '">Q ' + p0(p.qualite) + '%</b></div><div class="pnp">' + p.nb + ' poste' + (p.nb > 1 ? 's' : '') + ' saisi' + (p.nb > 1 ? 's' : '') + '</div>') + '</div></div>').join('')
  const posteBlock = '<h2>TRS par poste (3×8)</h2><div class="pgrid">' + posteCells + '</div>'

  const maxTrs = Math.max(1, ...parEquip.value.map(e => e.trs * 100))
  const bars = parEquip.value.map(e => {
    const v = e.trs * 100
    return '<div class="bar"><span class="bl">' + esc(e.code) + (e.nom ? ' <i>' + esc(e.nom) + '</i>' : '') + '</span><span class="bt"><span class="bf" style="width:' + (v / maxTrs * 100).toFixed(1) + '%;background:' + nivC(e.trs) + ce + '"></span></span><span class="bv" style="color:' + nivC(e.trs) + '">' + v.toFixed(1) + ' %</span></div>'
  }).join('')

  const eqRows = parEquip.value.map(e => '<tr><td><b>' + esc(e.code) + '</b> ' + esc(e.nom || '') + '</td><td class="r">' + heures(e.ouverture) + '</td><td class="r">' + heures(e.fonct) + '</td><td class="r" style="color:' + nivC(e.dispo) + '">' + pct(e.dispo) + '</td><td class="r" style="color:' + nivC(e.perf) + '">' + pct(e.perf) + '</td><td class="r" style="color:' + nivC(e.qualite) + '">' + pct(e.qualite) + '</td><td class="r"><b style="color:' + nivC(e.trs) + '">' + pct(e.trs) + '</b></td><td class="r" style="color:' + nivC(e.trsTech) + '">' + pct(e.trsTech) + '</td><td class="r"' + (e.sousObjectif ? ' style="color:#b91c1c;font-weight:800"' : '') + '>' + p0(e.objectif) + ' %' + (e.sousObjectif ? ' ▼' : '') + '</td><td class="r">' + heures(e.arrets.nettoyage) + '</td></tr>').join('')

  const ta = totalArrets.value, ouv = pertes.value.ouverture
  const paretoP = paretoPlan.value, paretoS = paretoSubi.value
  const barsGrp = (par) => { const mx = Math.max(1, ...par.rows.map(r => r.min)); return par.rows.map(r => '<div class="bar"><span class="bl">' + esc(r.label) + '</span><span class="bt"><span class="bf" style="width:' + (r.min / mx * 100).toFixed(1) + '%;background:' + r.color + ce + '"></span></span><span class="bv">' + heures(r.min) + ' · ' + r.cum.toFixed(0) + ' %</span></div>').join('') }
  const rowsGrp = (par) => par.rows.map(r => '<tr><td><span class="dot" style="background:' + r.color + '"></span>' + esc(r.label) + '</td><td class="r">' + heures(r.min) + '</td><td class="r">' + (ta ? (r.min / ta * 100).toFixed(1) : 0) + ' %</td><td class="r">' + (ouv ? (r.min / ouv * 100).toFixed(1) : 0) + ' %</td></tr>').join('')

  const moisData = {}
  for (const s of postesFiltres.value) moisData[new Date(s.date).getMonth()] = true
  const moisRows = MOIS.map((lbl, mo) => moisData[mo] ? '<tr><td>' + lbl + '</td><td class="r"><b>' + trsParMois.value[mo].toFixed(1) + ' %</b></td><td class="r">' + trsTechParMois.value[mo].toFixed(1) + ' %</td></tr>' : '').join('')
  const rp = ratioPlanifie.value

  const html = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Suivi TRS ' + esc(dFr(du.value)) + '</title>' +
    '<style>*{box-sizing:border-box}body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1b2733;margin:24px;font-size:12px}' +
    'h1{font-size:18px;margin:0 0 2px}h2{font-size:13px;color:#4338ca;border-bottom:2px solid #eee;padding-bottom:4px;margin:18px 0 10px}' +
    '.sub{color:#64748b;margin:0 0 10px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:3px 24px;margin:0 0 12px;font-size:12px}.meta b{color:#475569}' +
    '.interp{background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #4338ca;border-radius:8px;padding:9px 12px;margin:0 0 12px;font-size:12px}' +
    '.hero{display:flex;align-items:center;gap:20px;border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px;margin:0 0 6px}' +
    '.chain{flex:1}.hcr{display:grid;grid-template-columns:90px 1fr 46px;align-items:center;gap:8px;margin:4px 0}.hcl{font-size:11px;font-weight:600;color:#475569}' +
    '.hct{height:9px;background:#eef2f6;border-radius:5px;overflow:hidden}.hcf{display:block;height:100%;border-radius:5px}.hcv{font-size:12px;font-weight:800;text-align:right}' +
    '.formula{margin-top:5px;font-size:10px;color:#94a3b8;font-weight:600}.formula b{color:#4338ca}' +
    '.pgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:6px}.pcell{display:flex;align-items:center;gap:10px;border:1px solid #e2e8f0;border-radius:9px;padding:9px 11px}.plib{font-size:12px;font-weight:800}.pn{font-size:9.5px;font-weight:600;color:#94a3b8}.pdpq{font-size:10.5px;color:#475569;margin-top:2px}.pdpq b{font-weight:800}.pnp{font-size:9px;color:#94a3b8;margin-top:1px}.pv{font-size:10.5px;color:#94a3b8;margin-top:2px}' +
    'table{width:100%;border-collapse:collapse;margin-bottom:6px}th,td{text-align:left;padding:4px 8px;border-bottom:1px solid #eef2f6}' +
    'th{background:#eef2ff;color:#3730a3;font-size:10px;text-transform:uppercase}td.r,th.r{text-align:right;font-variant-numeric:tabular-nums}' +
    '.bar{display:grid;grid-template-columns:172px 1fr 60px;align-items:center;gap:8px;margin:3px 0}.bl{font-size:11px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bl i{font-weight:400;color:#94a3b8}' +
    '.bt{background:#eef2f6;border-radius:5px;height:14px;overflow:hidden}.bf{display:block;height:100%;background:#4338ca;-webkit-print-color-adjust:exact;print-color-adjust:exact}.bv{font-size:11px;font-weight:700;text-align:right;font-variant-numeric:tabular-nums}' +
    '.dot{display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:6px;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    '.herotech{font-size:9px;font-weight:600;color:#94a3b8;margin-top:3px;line-height:1.3}.herotech b{font-size:12px}.herotech small{font-size:7.5px}' +
    '.grptag{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.03em;margin:12px 0 5px;padding:3px 9px;border-radius:5px;border-left:3px solid;-webkit-print-color-adjust:exact;print-color-adjust:exact}.grptag.plan{color:#4338ca;background:#eef2ff;border-color:#6366f1}.grptag.subi{color:#b45309;background:#fff7ed;border-color:#f59e0b}' +
    '.grprow td{background:#f1f5f9;font-weight:800;font-size:9px;text-transform:uppercase;color:#475569}' +
    '.ratio{font-size:11px;font-weight:600;color:#475569;margin:0 0 8px}' +
    '.objnote{font-size:11px;font-weight:600;color:#475569;background:#f8fafc;border:1px solid #e2e8f0;border-radius:7px;padding:6px 10px;margin:0 0 8px}' +
    '.foot{margin-top:22px;color:#94a3b8;font-size:10px;border-top:1px solid #eee;padding-top:6px}@media print{body{margin:12mm}}</style></head><body>' + LOGO_HTML +
    '<h1>Suivi TRS</h1>' +
    '<p class="sub">Rendement global des équipements · Disponibilité × Performance × Qualité</p>' +
    '<div class="meta"><div><b>Période :</b> ' + esc(dFr(du.value)) + ' → ' + esc(dFr(au.value)) + '</div><div><b>Département :</b> ' + esc(deptTxt) + '</div><div><b>Équipement :</b> ' + esc(equipTxt) + '</div><div><b>Produit :</b> ' + esc(prodTxt) + '</div><div><b>Postes analysés :</b> ' + postesFiltres.value.length + '</div></div>' +
    interpret + hero + posteBlock +
    '<h2>TRS par équipement</h2>' + bars +
    '<div class="objnote">🎯 Objectif par défaut : <b>' + p0(objectifDefaut.value) + ' %</b> · ' + (sousObjectifCount.value ? '<b style="color:#b91c1c">' + sousObjectifCount.value + ' équipement(s) sous objectif ▼</b>' : '<b style="color:#047857">tous au-dessus de l\'objectif ✓</b>') + '</div>' +
    '<h2>Détail par équipement</h2>' +
    '<table><thead><tr><th>Équipement</th><th class="r">Ouverture</th><th class="r">Fonct.</th><th class="r">Dispo.</th><th class="r">Perf.</th><th class="r">Qualité</th><th class="r">TRS</th><th class="r">TRS tech.</th><th class="r">Objectif</th><th class="r">Nettoyage</th></tr></thead><tbody>' + eqRows + '</tbody></table>' +
    '<h2>Pertes de temps — planifiés vs subis</h2>' +
    '<div class="ratio">Répartition des arrêts : <b style="color:#4338ca">Planifiés ' + rp.pctPlan + ' %</b> · <b style="color:#b45309">Subis ' + rp.pctSubi + ' %</b> — ' + heures(rp.total) + ' au total</div>' +
    '<div class="grptag plan">Planifiés (organisationnels) — ' + heures(paretoP.total) + '</div>' + (barsGrp(paretoP) || '<div class="muted">Aucun</div>') +
    '<div class="grptag subi">Subis (non planifiés) — ' + heures(paretoS.total) + '</div>' + (barsGrp(paretoS) || '<div class="muted">Aucun</div>') +
    '<table style="margin-top:10px"><thead><tr><th>Motif d\'arrêt</th><th class="r">Durée</th><th class="r">% des arrêts</th><th class="r">% ouverture</th></tr></thead><tbody><tr class="grprow"><td colspan="4">Planifiés</td></tr>' + rowsGrp(paretoP) + '<tr class="grprow"><td colspan="4">Subis</td></tr>' + rowsGrp(paretoS) + '</tbody></table>' +
    (moisRows ? '<h2>TRS par mois — global vs technique</h2><table><thead><tr><th>Mois</th><th class="r">TRS global</th><th class="r">TRS technique</th></tr></thead><tbody>' + moisRows + '</tbody></table>' : '') +
    '<p class="foot">ProdTrack — LDM Groupe · Document généré le ' + esc(new Date().toLocaleDateString('fr-FR')) + '</p>' +
    '</body></html>'
  const w = window.open('', '_blank')
  if (!w) { msg.value = 'Autorise les pop-ups pour générer le PDF.'; return }
  w.document.write(html); w.document.close(); w.focus()
  setTimeout(() => { try { w.print() } catch (e) {} }, 350)
}

// ===== Export PowerPoint : analyse TRS par jour / semaine / mois =====
const busyPPT = ref(false)
function isoWeekKey(dateStr) {
  const d = new Date(dateStr)
  const dt = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const dayNum = (dt.getUTCDay() + 6) % 7
  dt.setUTCDate(dt.getUTCDate() - dayNum + 3)
  const firstThu = new Date(Date.UTC(dt.getUTCFullYear(), 0, 4))
  const week = 1 + Math.round(((dt - firstThu) / 86400000 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7)
  return dt.getUTCFullYear() + '-W' + String(week).padStart(2, '0')
}
// Agrège le TRS (global + technique + D/P/Q) sur des buckets définis par keyFn, même math que l'écran.
function statsParBucket(keyFn) {
  const by = {}
  for (const s of postesFiltres.value) {
    const k = keyFn(s); if (k == null) continue
    if (!by[k]) by[k] = { key: k, min: s.date, ouverture: 0, fonct: 0, arrPlan: 0, theo: 0, prodPerf: 0, ecoule: 0, fonctPerf: 0, prodQual: 0, rebutsQual: 0, nb: 0 }
    const a = by[k]
    if (s.date < a.min) a.min = s.date
    const to = s.temps_ouverture_min || 0
    let arr = 0, arrP = 0
    for (const m of MOTIFS) { const v = s[m[1]] || 0; arr += v; if (m[4] === 'plan') arrP += v }
    const tf = Math.max(0, to - arr)
    a.ouverture += to; a.fonct += tf; a.arrPlan += arrP; a.nb++
    const cd = cadenceDe(s.equipement_id, s.produit_id)
    if (cd.mode === 'cycle') { a.ecoule += Number(s.production_realisee) || 0; a.fonctPerf += tf }
    else if (cd.value > 0) { a.theo += (tf / 60) * cd.value; a.prodPerf += Number(s.production_realisee) || 0; a.prodQual += Number(s.production_realisee) || 0; a.rebutsQual += Number(s.rebuts) || 0 }
  }
  return Object.values(by).map(a => {
    const dispo = a.ouverture ? a.fonct / a.ouverture : 0
    const requis = Math.max(0, a.ouverture - a.arrPlan)
    const dispoTech = requis ? a.fonct / requis : 0
    const perf = a.theo ? Math.min(1, a.prodPerf / a.theo) : (a.fonctPerf ? Math.min(1, a.ecoule / a.fonctPerf) : 0)
    const qualite = a.prodQual ? Math.max(0, (a.prodQual - a.rebutsQual) / a.prodQual) : 1
    return { key: a.key, min: a.min, nb: a.nb, dispo, dispoTech, perf, qualite, trs: dispo * perf * qualite, trsTech: dispoTech * perf * qualite }
  }).sort((x, y) => x.key < y.key ? -1 : 1)
}

async function exporterPPTX() {
  if (!parEquip.value.length) { msg.value = 'Rien à exporter sur cette période.'; return }
  if (busyPPT.value) return
  busyPPT.value = true; msg.value = 'Génération du PowerPoint…'
  try {
    const PptxGenJS = (await import('pptxgenjs')).default
    const pptx = new PptxGenJS()
    pptx.defineLayout({ name: 'LDMWIDE', width: 13.333, height: 7.5 })
    pptx.layout = 'LDMWIDE'
    pptx.author = 'ProdTrack — LDM'; pptx.company = 'LDM Groupe'; pptx.title = 'Analyse TRS'

    const TEAL = '0F766E', INDIGO = '4338CA', INK = '1B2733', MUT = '64748B', GRID = 'E2E8F0', BG = 'F8FAFC'
    const nivHex = (x) => x >= 0.85 ? '16A34A' : (x >= 0.65 ? 'D97706' : 'DC2626')
    const p0 = (x) => Math.round((x || 0) * 100)
    const dFr = (d) => { try { return new Date(d).toLocaleDateString('fr-FR') } catch (e) { return d } }
    const ddmm = (d) => { const x = new Date(d); return String(x.getDate()).padStart(2, '0') + '/' + String(x.getMonth() + 1).padStart(2, '0') }
    const g = global.value
    const eqSel = equipList.value.find(e => e.id === equipFiltre.value)
    const equipTxt = equipFiltre.value ? (equipFiltreCode.value + (eqSel && eqSel.nom ? ' — ' + eqSel.nom : '')) : 'Tous les équipements'
    const prodTxt = produitFiltre.value ? produitFiltreLabel.value : 'Tous les produits'
    const deptTxt = deptFiltre.value || 'Tous les départements'
    const periode = dFr(du.value) + ' → ' + dFr(au.value)

    // Slide 1 — Couverture / synthèse
    const s1 = pptx.addSlide(); s1.background = { color: 'FFFFFF' }
    s1.addShape('rect', { x: 0, y: 0, w: '100%', h: 1.6, fill: { color: TEAL } })
    s1.addText('Analyse TRS', { x: 0.6, y: 0.4, w: 11, h: 0.7, color: 'FFFFFF', fontSize: 36, bold: true })
    s1.addText('ProdTrack · LDM Groupe — Site El Khroub', { x: 0.6, y: 1.08, w: 11, h: 0.4, color: 'CCFBF1', fontSize: 14 })
    s1.addText([
      { text: 'Période   ', options: { bold: true, color: MUT } }, { text: periode, options: { color: INK } }, { text: '\n' },
      { text: 'Département   ', options: { bold: true, color: MUT } }, { text: deptTxt, options: { color: INK } }, { text: '\n' },
      { text: 'Équipement   ', options: { bold: true, color: MUT } }, { text: equipTxt, options: { color: INK } }, { text: '\n' },
      { text: 'Produit   ', options: { bold: true, color: MUT } }, { text: prodTxt, options: { color: INK } }
    ], { x: 0.6, y: 1.95, w: 12, h: 1.0, fontSize: 14, lineSpacingMultiple: 1.35 })

    const kpis = [['TRS global', g.trs], ['TRS technique', g.trsTech], ['Disponibilité', g.dispo], ['Performance', g.perf], ['Qualité', g.qualite]]
    kpis.forEach((k, i) => {
      const x = 0.6 + i * 2.45
      s1.addShape('roundRect', { x, y: 3.35, w: 2.25, h: 1.6, fill: { color: BG }, line: { color: GRID, width: 1 }, rectRadius: 0.12 })
      s1.addText(p0(k[1]) + ' %', { x, y: 3.55, w: 2.25, h: 0.75, align: 'center', fontSize: 30, bold: true, color: nivHex(k[1]) })
      s1.addText(k[0], { x, y: 4.35, w: 2.25, h: 0.4, align: 'center', fontSize: 12, color: MUT })
    })
    const fl = facteurLimitant.value, tp = topPerte.value
    s1.addText('Facteur limitant : ' + fl.nom + ' (' + p0(fl.val) + ' %)' + (tp ? '    ·    Principal arrêt : ' + tp.label + ' (' + heures(tp.min) + ')' : ''), { x: 0.6, y: 5.4, w: 12, h: 0.4, fontSize: 14, bold: true, color: INK })
    s1.addText('TRS = Disponibilité × Performance × Qualité.   TRS technique : arrêts planifiés (format, VDL, nettoyage, maintenance) exclus du temps requis.', { x: 0.6, y: 5.9, w: 12, h: 0.5, fontSize: 11, italic: true, color: MUT })
    s1.addText('Généré le ' + new Date().toLocaleDateString('fr-FR') + ' · ProdTrack', { x: 0.6, y: 6.95, w: 12, h: 0.3, fontSize: 10, color: MUT })

    // Slide — Analyse sur l'ensemble des équipements (classement TRS)
    {
      const rows = parEquip.value   // déjà trié par TRS décroissant
      const se = pptx.addSlide(); se.background = { color: 'FFFFFF' }
      se.addShape('rect', { x: 0, y: 0, w: '100%', h: 0.14, fill: { color: TEAL } })
      se.addText('TRS par équipement', { x: 0.5, y: 0.32, w: 12.3, h: 0.5, fontSize: 24, bold: true, color: INK })
      se.addText('Ensemble des équipements — ' + periode + (equipFiltre.value ? '  ·  filtre : ' + equipTxt : '') + (produitFiltre.value ? '  ·  ' + prodTxt : ''), { x: 0.5, y: 0.86, w: 12.3, h: 0.35, fontSize: 12, color: MUT })
      if (!rows.length) { se.addText('Aucune donnée sur la période.', { x: 0.5, y: 3, w: 12.3, h: 1, align: 'center', color: MUT, fontSize: 16 }) }
      else {
        const labels = rows.map(e => e.code)
        const data = [
          { name: 'TRS global', labels, values: rows.map(e => p0(e.trs)) },
          { name: 'TRS technique', labels, values: rows.map(e => p0(e.trsTech)) }
        ]
        const withTable = rows.length <= 12
        se.addChart('bar', data, {
          x: 0.4, y: 1.3, w: 12.5, h: withTable ? 2.75 : 5.6,
          barDir: 'col', barGrouping: 'clustered', chartColors: [TEAL, INDIGO],
          valAxisMinVal: 0, valAxisMaxVal: 100, valAxisMajorUnit: 20,
          showLegend: true, legendPos: 'b', legendFontSize: 11,
          showValue: withTable, dataLabelFontSize: 8, dataLabelColor: '334155', dataLabelPosition: 'outEnd',
          catAxisLabelFontSize: rows.length > 14 ? 7 : 9, valAxisLabelFontSize: 9, showTitle: false
        })
        if (withTable) {
          const head = ['Équipement', 'Postes', 'Dispo', 'Perf', 'Qualité', 'TRS', 'TRS tech.', 'Objectif'].map(t => ({ text: t, options: { bold: true, color: 'FFFFFF', fill: { color: TEAL }, align: 'center', fontSize: 10, valign: 'middle' } }))
          const body = rows.map(e => ([
            { text: e.nom ? e.code + ' — ' + e.nom : e.code, options: { align: 'left', fontSize: 10, color: INK } },
            { text: String(e.nbPostes), options: { align: 'center', fontSize: 10, color: MUT } },
            { text: p0(e.dispo) + '%', options: { align: 'center', fontSize: 10, color: INK } },
            { text: p0(e.perf) + '%', options: { align: 'center', fontSize: 10, color: INK } },
            { text: p0(e.qualite) + '%', options: { align: 'center', fontSize: 10, color: INK } },
            { text: p0(e.trs) + '%', options: { align: 'center', fontSize: 10, bold: true, color: nivHex(e.trs) } },
            { text: p0(e.trsTech) + '%', options: { align: 'center', fontSize: 10, bold: true, color: nivHex(e.trsTech) } },
            { text: p0(e.objectif) + '%', options: { align: 'center', fontSize: 10, color: e.sousObjectif ? 'DC2626' : MUT } }
          ]))
          se.addTable([head, ...body], { x: 0.5, y: 4.25, w: 12.3, colW: [3.5, 1.0, 1.3, 1.3, 1.3, 1.3, 1.3, 1.3], border: { type: 'solid', color: GRID, pt: 0.5 }, valign: 'middle', autoPage: false })
        }
      }
    }

    // Slides de décomposition (jour / semaine / mois)
    const addBreakdown = (titre, sstitre, rows) => {
      const sl = pptx.addSlide(); sl.background = { color: 'FFFFFF' }
      sl.addShape('rect', { x: 0, y: 0, w: '100%', h: 0.14, fill: { color: TEAL } })
      sl.addText(titre, { x: 0.5, y: 0.32, w: 12.3, h: 0.5, fontSize: 24, bold: true, color: INK })
      sl.addText(sstitre, { x: 0.5, y: 0.86, w: 12.3, h: 0.35, fontSize: 12, color: MUT })
      if (!rows.length) { sl.addText('Aucune donnée sur la période.', { x: 0.5, y: 3, w: 12.3, h: 1, align: 'center', color: MUT, fontSize: 16 }); return }
      const labels = rows.map(r => r.label)
      const data = [
        { name: 'TRS global', labels, values: rows.map(r => p0(r.trs)) },
        { name: 'TRS technique', labels, values: rows.map(r => p0(r.trsTech)) }
      ]
      const withTable = rows.length <= 12
      sl.addChart('bar', data, {
        x: 0.4, y: 1.3, w: 12.5, h: withTable ? 2.75 : 5.6,
        barDir: 'col', barGrouping: 'clustered', chartColors: [TEAL, INDIGO],
        valAxisMinVal: 0, valAxisMaxVal: 100, valAxisMajorUnit: 20,
        showLegend: true, legendPos: 'b', legendFontSize: 11,
        showValue: withTable, dataLabelFontSize: 8, dataLabelColor: '334155', dataLabelPosition: 'outEnd',
        catAxisLabelFontSize: rows.length > 18 ? 7 : 9, valAxisLabelFontSize: 9, showTitle: false
      })
      if (withTable) {
        const head = ['Période', 'Postes', 'Dispo', 'Perf', 'Qualité', 'TRS', 'TRS tech.'].map(t => ({ text: t, options: { bold: true, color: 'FFFFFF', fill: { color: TEAL }, align: 'center', fontSize: 10, valign: 'middle' } }))
        const body = rows.map(r => ([
          { text: r.label, options: { align: 'left', fontSize: 10, color: INK } },
          { text: String(r.nb), options: { align: 'center', fontSize: 10, color: MUT } },
          { text: p0(r.dispo) + '%', options: { align: 'center', fontSize: 10, color: INK } },
          { text: p0(r.perf) + '%', options: { align: 'center', fontSize: 10, color: INK } },
          { text: p0(r.qualite) + '%', options: { align: 'center', fontSize: 10, color: INK } },
          { text: p0(r.trs) + '%', options: { align: 'center', fontSize: 10, bold: true, color: nivHex(r.trs) } },
          { text: p0(r.trsTech) + '%', options: { align: 'center', fontSize: 10, bold: true, color: nivHex(r.trsTech) } }
        ]))
        sl.addTable([head, ...body], { x: 0.5, y: 4.25, w: 12.3, colW: [3.3, 1.2, 1.56, 1.56, 1.56, 1.56, 1.56], border: { type: 'solid', color: GRID, pt: 0.5 }, valign: 'middle', autoPage: false })
      }
    }

    const jours = statsParBucket(s => s.date); jours.forEach(r => { r.label = ddmm(r.min) })
    const semaines = statsParBucket(s => isoWeekKey(s.date)); semaines.forEach(r => { r.label = 'S' + r.key.split('-W')[1] + ' · ' + ddmm(r.min) })
    const moisB = statsParBucket(s => s.date.slice(0, 7)); moisB.forEach(r => { r.label = MOIS[+r.key.slice(5, 7) - 1] + ' ' + r.key.slice(0, 4) })

    addBreakdown('TRS par jour', 'Évolution quotidienne — ' + equipTxt + ' · ' + periode, jours)
    addBreakdown('TRS par semaine', 'Agrégation hebdomadaire (semaines ISO) — ' + equipTxt, semaines)
    addBreakdown('TRS par mois', 'Agrégation mensuelle — ' + equipTxt, moisB)

    // Slide Pareto des pertes
    const sP = pptx.addSlide(); sP.background = { color: 'FFFFFF' }
    sP.addShape('rect', { x: 0, y: 0, w: '100%', h: 0.14, fill: { color: TEAL } })
    sP.addText('Pertes de temps — Pareto des arrêts', { x: 0.5, y: 0.32, w: 12.3, h: 0.5, fontSize: 24, bold: true, color: INK })
    const rP = ratioPlanifie.value
    sP.addText('Planifiés ' + rP.pctPlan + ' %  ·  Subis ' + rP.pctSubi + ' %  —  total ' + heures(rP.total), { x: 0.5, y: 0.86, w: 12.3, h: 0.35, fontSize: 12, color: MUT })
    const motifs = MOTIFS.map(mo => ({ lib: mo[2], min: pertes.value[mo[0]] || 0 })).filter(m => m.min > 0).sort((a, b) => b.min - a.min)
    const motifsCh = motifs.slice().reverse()   // barres horizontales : le plus gros en haut
    if (motifs.length) {
      sP.addChart('bar', [{ name: 'Minutes d\'arrêt', labels: motifsCh.map(m => m.lib), values: motifsCh.map(m => m.min) }], {
        x: 0.4, y: 1.35, w: 12.5, h: 5.6, barDir: 'bar', chartColors: [INDIGO],
        showValue: true, dataLabelFontSize: 10, dataLabelPosition: 'outEnd', dataLabelColor: '334155',
        catAxisLabelFontSize: 11, valAxisLabelFontSize: 9, showLegend: false, showTitle: false
      })
    } else {
      sP.addText('Aucun arrêt enregistré sur la période.', { x: 0.5, y: 3, w: 12.3, h: 1, align: 'center', color: MUT, fontSize: 16 })
    }

    const safe = (du.value + '_' + au.value).replace(/[^0-9_-]/g, '')
    await pptx.writeFile({ fileName: 'Analyse_TRS_' + safe + '.pptx' })
    msg.value = ''
  } catch (e) {
    msg.value = 'Erreur export PowerPoint : ' + (e && e.message ? e.message : e)
  } finally {
    busyPPT.value = false
  }
}
</script>

<template>
  <div class="strs-page">
    <PageHeader title="Suivi TRS" tone="indigo">
      <div class="periode">
        <label>Département <select v-model="deptFiltre"><option value="">Tous</option><option v-for="d in deptList" :key="d" :value="d">{{ d }}</option></select></label>
        <label>Équipement <select v-model="equipFiltre"><option value="">Tous</option><option v-for="e in equipListFiltree" :key="e.id" :value="e.id">{{ e.code }} — {{ e.nom }}</option></select></label>
        <label class="prod-pick">Produit
          <div class="combo">
            <input type="text" v-model="rechercheProd" placeholder="Tous — rechercher un produit…" @focus="prodOuvert = true" @input="prodOuvert = true" @blur="prodOuvert = false" />
            <button v-if="produitFiltre || rechercheProd" type="button" class="combo-x" @mousedown.prevent="clearProduit" title="Effacer le filtre produit">×</button>
            <ul v-if="prodOuvert && produitListFiltree.length" class="combo-list">
              <li class="combo-all" @mousedown.prevent="clearProduit">Tous les produits</li>
              <li v-for="p in produitListFiltree" :key="p.id" :class="{ sel: p.id === produitFiltre }" @mousedown.prevent="selectProduit(p)"><strong>{{ p.code }}</strong><span v-if="p.desig"> — {{ p.desig }}</span></li>
            </ul>
          </div>
        </label>
        <label>Du <input type="date" v-model="du" @change="charger" /></label>
        <label>Au <input type="date" v-model="au" @change="charger" /></label>
      </div>
      <div class="dl-group">
        <a class="xbtn" :href="urlFicheA4" download target="_blank" rel="noopener" title="Fiche de relevé vierge A4 (PDF)" v-html="fileIco('PDF', '#dc2626')"></a>
        <a class="xbtn" :href="urlModeleXlsx" download title="Modèle Excel (fiche, registre, référentiel, guide)" v-html="fileIco('XLS', '#217346')"></a>
      </div>
    </PageHeader>

    <p v-if="msg" class="alert">{{ msg }}</p>
    <p v-if="chargement" class="muted">Chargement…</p>

    <template v-if="!chargement">
      <div v-if="!parEquip.length" class="empty">Aucune saisie TRS sur cette période<span v-if="produitFiltre || equipFiltre || deptFiltre"> avec les filtres actuels</span>. Renseigne des postes dans « Saisie TRS ».</div>

      <template v-else>
        <div class="toolbar">
          <span class="tb-sub">TRS par équipement, décomposé Disponibilité / Performance / Qualité, sur la période.</span>
          <span v-if="equipFiltre || produitFiltre || deptFiltre" class="flt-chip">Filtre :<b v-if="deptFiltre">{{ deptFiltre }}</b><b v-if="equipFiltre">{{ equipFiltreCode }}</b><b v-if="produitFiltre">{{ produitFiltreLabel }}</b></span>
          <label class="obj-ctl" title="Cible de TRS par défaut (mémorisée sur ce poste de travail)">🎯 Objectif TRS <input type="number" min="0" max="100" step="1" :value="Math.round(objectifDefaut * 100)" @change="setObjectifDefaut($event.target.value)" /> %</label>
          <span v-if="sousObjectifCount" class="obj-chip">⚠ {{ sousObjectifCount }} équip. sous objectif</span>
          <span v-else class="obj-chip ok">✓ Tous au-dessus de l'objectif</span>
          <button type="button" class="xbtn" @click="exporterPDF" title="Télécharger l'analyse TRS en PDF" v-html="fileIco('PDF', '#dc2626')"></button>
          <button type="button" class="xbtn" :class="{ busy: busyPPT }" @click="exporterPPTX" :disabled="busyPPT" :title="busyPPT ? 'Génération du PowerPoint…' : 'Télécharger l\'analyse TRS (jour / semaine / mois) en PowerPoint'" v-html="fileIco('PPT', '#c43e1c')"></button>
        </div>

        <!-- TRS journalier du mois en cours -->
        <section class="jour-card">
          <div class="jour-head">
            <h3 class="card-title">TRS journalier — {{ moisEnCoursLabel }}<span v-if="equipFiltre" class="flt"> — {{ equipFiltreCode }}</span><span v-if="produitFiltre" class="flt"> — {{ produitFiltreLabel }}</span></h3>
            <div class="jour-meta">
              <button v-if="shiftsManquants.manquants" type="button" class="jour-miss jm-warn" :aria-expanded="listeShiftsOuverte" @click="listeShiftsOuverte = !listeShiftsOuverte"
                :title="shiftsManquants.manquants + ' shift(s) sans saisie TRS sur ' + shiftsManquants.attendus + ' attendus (jours déjà terminés). Cliquer pour voir la liste.'">⚠ {{ shiftsManquants.manquants }} shift{{ shiftsManquants.manquants > 1 ? 's' : '' }} non rempli{{ shiftsManquants.manquants > 1 ? 's' : '' }} / {{ shiftsManquants.attendus }} {{ listeShiftsOuverte ? '▾' : '▸' }}</button>
              <span v-else-if="shiftsManquants.attendus" class="jour-miss jm-ok">✓ tous les shifts remplis</span>
              <span v-if="joursAvecData" class="jour-moy">moyenne {{ Math.round(trsMoyenMois * 100) }} %</span>
            </div>
          </div>
          <div v-if="listeShiftsOuverte && joursIncomplets.length" class="sh-liste">
            <span v-for="j in joursIncomplets" :key="j.jour" class="sh-item"><b>{{ JOURS_SEM[j.dow] }} {{ j.jour }}</b> — {{ j.manquants.map(x => x.lib).join(', ') }}</span>
          </div>
          <div v-if="joursAvecData" class="jour-chart">
            <div class="jc-axe" aria-hidden="true"><span>M</span><span>A</span><span>N</span></div>
            <div v-for="j in joursMois" :key="j.jour" class="jc-col" :title="j.nb ? ('Jour ' + j.jour + ' — TRS ' + Math.round(j.trs * 100) + '% · TRS tech. ' + Math.round(j.trsTech * 100) + '% · ' + j.nb + ' poste' + (j.nb > 1 ? 's' : '')) : ('Jour ' + j.jour + ' — aucune saisie')">
              <div class="jc-val" :style="j.nb ? { color: NIV_COL[niv(j.trs)] } : null">{{ j.nb ? Math.round(j.trs * 100) : '' }}</div>
              <div class="jc-bar-wrap"><div class="jc-bar" :style="{ height: (j.nb ? Math.max(3, j.trs * 100) : 0) + '%', background: j.nb ? NIV_COL[niv(j.trs)] : 'transparent' }"></div></div>
              <div class="jc-shifts" role="img" :title="titreShifts(shiftsMois[j.jour - 1])" :aria-label="titreShifts(shiftsMois[j.jour - 1])">
                <span v-for="x in shiftsMois[j.jour - 1].shifts" :key="x.poste" class="sh" :class="'sh-' + x.etat"></span>
              </div>
              <div class="jc-lbl" :class="{ 'jc-lbl-miss': shiftsMois[j.jour - 1].manquants.length }">{{ j.jour }}</div>
            </div>
          </div>
          <div v-if="joursAvecData" class="sh-leg">
            <span><i class="sh sh-ok"></i>Rempli</span><span><i class="sh sh-manque"></i>Non rempli</span><span><i class="sh sh-attente"></i>Aujourd'hui, à saisir</span><span><i class="sh sh-repos"></i>Repos</span>
            <span class="sh-leg-n">M matin · A après-midi · N nuit (datée du jour où elle se termine)<template v-if="!equipFiltre"> — rempli = au moins un équipement saisi</template></span>
          </div>
          <div v-else class="jour-empty">Aucune saisie en {{ moisEnCoursLabel }} sur cette sélection.</div>
        </section>

        <!-- Interprétation automatique -->
        <div class="interpret" :class="'in-' + niv(global.trs)">
          <span class="int-ic">💡</span>
          <span class="int-tx">TRS global <b :style="{ color: NIV_COL[niv(global.trs)] }">{{ pctNum(global.trs) }} %</b> · TRS technique <b :style="{ color: NIV_COL[niv(global.trsTech)] }">{{ pctNum(global.trsTech) }} %</b> <span class="int-note">(arrêts planifiés exclus)</span> — facteur limitant : <b>{{ facteurLimitant.nom }}</b> ({{ pctNum(facteurLimitant.val) }} %)<template v-if="variance.hasPrev"> · évolution <b :style="{ color: VAR_COL[variance.sens] }">{{ variance.arrow }} {{ variance.delta > 0 ? '+' : '' }}{{ variance.delta.toFixed(1) }} pts</b> vs période préc</template><template v-if="topPerte">. Principal poste d'arrêt : <b>{{ topPerte.label }}</b> ({{ heures(topPerte.min) }}).</template></span>
        </div>

        <div class="strs-grid">
          <!-- Héro : anneau TRS + chaîne Disponibilité × Performance × Qualité -->
          <section class="card hero">
            <div class="hero-gauge">
              <svg viewBox="0 0 42 42" class="donut" role="img" :aria-label="'TRS ' + pctNum(global.trs) + ' %'">
                <circle class="donut-bg" cx="21" cy="21" r="15.915" />
                <circle class="donut-seg" cx="21" cy="21" r="15.915" :stroke="NIV_COL[niv(global.trs)]" :stroke-dasharray="pctNum(global.trs) + ' ' + (100 - pctNum(global.trs))" stroke-dashoffset="25" />
                <text x="21" y="20.5" class="donut-val" :style="{ fill: NIV_COL[niv(global.trs)] }">{{ pctNum(global.trs) }}%</text>
                <text x="21" y="27" class="donut-sub">TRS</text>
              </svg>
              <div class="hero-tech">TRS technique<br><b :style="{ color: NIV_COL[niv(global.trsTech)] }">{{ pctNum(global.trsTech) }} %</b></div>
              <div v-if="variance.hasPrev" class="trs-var" :class="'tv-' + variance.sens" :title="'TRS période précédente (' + dateFr(periodePrec.du) + ' → ' + dateFr(periodePrec.au) + ') : ' + pctNum(globalPrec.trs) + ' %'">
                <span class="tv-arrow">{{ variance.arrow }}</span>
                <span class="tv-val">{{ variance.delta > 0 ? '+' : '' }}{{ variance.delta.toFixed(1) }} pts</span>
                <span class="tv-sub">vs période préc.</span>
              </div>
            </div>
            <div class="hero-chain">
              <div class="hc-row" v-for="f in [['Disponibilité', global.dispo], ['Performance', global.perf], ['Qualité', global.qualite]]" :key="f[0]">
                <span class="hc-lbl">{{ f[0] }}</span>
                <span class="hc-bar"><span class="hc-bar-f" :style="{ width: pctNum(f[1]) + '%', background: NIV_COL[niv(f[1])] }"></span></span>
                <span class="hc-val" :style="{ color: NIV_COL[niv(f[1])] }">{{ pctNum(f[1]) }} %</span>
              </div>
              <div class="hc-formula">Disponibilité <span>×</span> Performance <span>×</span> Qualité <span>=</span> <b>TRS</b></div>
            </div>
          </section>

          <!-- Pertes de temps en Pareto -->
          <section class="card">
            <h3 class="card-title">Pertes de temps — Pareto <span class="ct-sub">planifiés / subis</span></h3>
            <div v-if="aucunArret" class="muted">Aucun arrêt enregistré sur la période.</div>
            <template v-else>
              <div class="ratio-bar">
                <div class="ratio-head"><span>Répartition des arrêts</span><span class="ratio-tot">{{ heures(ratioPlanifie.total) }}</span></div>
                <div class="ratio-track">
                  <span class="ratio-plan" :style="{ width: ratioPlanifie.pctPlan + '%' }"></span>
                  <span class="ratio-subi" :style="{ width: ratioPlanifie.pctSubi + '%' }"></span>
                </div>
                <div class="ratio-lbl"><span class="rl plan">Planifiés {{ ratioPlanifie.pctPlan }} %</span><span class="rl subi">Subis {{ ratioPlanifie.pctSubi }} %</span></div>
              </div>
              <div class="par-grp"><span class="par-grp-tag plan">Planifiés (organisationnels)</span><span class="par-grp-tot">{{ heures(paretoPlan.total) }}</span></div>
              <div class="pareto">
                <template v-for="r in paretoPlan.rows" :key="r.cle">
                  <div class="par-row clk" :class="{ open: detailMotif === r.cle }" @click="toggleDetail(r.cle)" :title="'Voir le détail — ' + r.label">
                    <span class="par-nom"><span class="par-caret">{{ detailMotif === r.cle ? '▾' : '▸' }}</span><span class="par-dot" :style="{ background: r.color }"></span>{{ r.label }}</span>
                    <span class="par-track"><span class="par-f" :style="{ width: r.pct + '%', background: r.color }"></span></span>
                    <span class="par-min">{{ heures(r.min) }}</span>
                    <span class="par-cum">cumul {{ r.cum.toFixed(0) }} %</span>
                  </div>
                  <div v-if="detailMotif === r.cle" class="par-detail">
                    <div class="pd-head"><b>{{ detailLabel }}</b> · {{ detailRows.length }} poste{{ detailRows.length > 1 ? 's' : '' }} · {{ heures(detailTotal) }}</div>
                    <div v-if="!detailRows.length" class="muted sm">Aucun poste sur la sélection courante.</div>
                    <table v-else class="pd-table">
                      <thead><tr><th>Date</th><th>Poste</th><th>Équipement</th><th>Produit</th><th class="r">Durée</th></tr></thead>
                      <tbody>
                        <tr v-for="(d, i) in detailRows" :key="i">
                          <td>{{ dateFr(d.date) }}</td><td>{{ d.lib }}</td>
                          <td><b>{{ d.code }}</b><span v-if="d.nom" class="pd-nom"> {{ d.nom }}</span></td>
                          <td>{{ d.prod || '—' }}</td><td class="r">{{ fmt(d.min) }} min</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </template>
                <div v-if="!paretoPlan.rows.length" class="muted sm">Aucun arrêt planifié.</div>
              </div>
              <div class="par-grp"><span class="par-grp-tag subi">Subis (non planifiés)</span><span class="par-grp-tot">{{ heures(paretoSubi.total) }}</span></div>
              <div class="pareto">
                <template v-for="r in paretoSubi.rows" :key="r.cle">
                  <div class="par-row clk" :class="{ open: detailMotif === r.cle }" @click="toggleDetail(r.cle)" :title="'Voir le détail — ' + r.label">
                    <span class="par-nom"><span class="par-caret">{{ detailMotif === r.cle ? '▾' : '▸' }}</span><span class="par-dot" :style="{ background: r.color }"></span>{{ r.label }}</span>
                    <span class="par-track"><span class="par-f" :style="{ width: r.pct + '%', background: r.color }"></span></span>
                    <span class="par-min">{{ heures(r.min) }}</span>
                    <span class="par-cum">cumul {{ r.cum.toFixed(0) }} %</span>
                  </div>
                  <div v-if="detailMotif === r.cle" class="par-detail">
                    <div class="pd-head"><b>{{ detailLabel }}</b> · {{ detailRows.length }} poste{{ detailRows.length > 1 ? 's' : '' }} · {{ heures(detailTotal) }}</div>
                    <div v-if="!detailRows.length" class="muted sm">Aucun poste sur la sélection courante.</div>
                    <table v-else class="pd-table">
                      <thead><tr><th>Date</th><th>Poste</th><th>Équipement</th><th>Produit</th><th class="r">Durée</th></tr></thead>
                      <tbody>
                        <tr v-for="(d, i) in detailRows" :key="i">
                          <td>{{ dateFr(d.date) }}</td><td>{{ d.lib }}</td>
                          <td><b>{{ d.code }}</b><span v-if="d.nom" class="pd-nom"> {{ d.nom }}</span></td>
                          <td>{{ d.prod || '—' }}</td><td class="r">{{ fmt(d.min) }} min</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </template>
                <div v-if="!paretoSubi.rows.length" class="muted sm">Aucun arrêt subi.</div>
              </div>
            </template>
          </section>

          <!-- TRS par poste (3×8) côte à côte avec TRS par mois -->
          <section class="card">
            <h3 class="card-title">TRS par poste <span class="ct-sub">(3×8)</span></h3>
            <div class="poste-grid">
              <div v-for="p in trsParPoste" :key="p.poste" class="poste-cell" :class="{ vide: p.vide }">
                <svg class="poste-ring" viewBox="0 0 42 42" :aria-label="p.lib + ' ' + pctNum(p.trs) + ' %'">
                  <circle cx="21" cy="21" r="15.915" fill="none" stroke="#eef2f6" stroke-width="4" />
                  <circle v-if="!p.vide" cx="21" cy="21" r="15.915" fill="none" :stroke="NIV_COL[niv(p.trs)]" stroke-width="4" stroke-linecap="round" :stroke-dasharray="pctNum(p.trs) + ' ' + (100 - pctNum(p.trs))" stroke-dashoffset="25" />
                  <text x="21" y="23.5" text-anchor="middle" font-size="10" font-weight="800" :fill="p.vide ? '#cbd5e1' : NIV_COL[niv(p.trs)]">{{ p.vide ? '—' : pctNum(p.trs) + '%' }}</text>
                </svg>
                <div class="poste-info">
                  <div class="poste-lib">{{ p.lib }} <span class="poste-n">Poste {{ p.poste }}</span></div>
                  <div v-if="!p.vide" class="poste-dpq"><b :style="{ color: NIV_COL[niv(p.dispo)] }">D {{ pctNum(p.dispo) }}%</b> · <b :style="{ color: NIV_COL[niv(p.perf)] }">P {{ pctNum(p.perf) }}%</b> · <b :style="{ color: NIV_COL[niv(p.qualite)] }">Q {{ pctNum(p.qualite) }}%</b></div>
                  <div v-else class="poste-vide-tx">Aucune saisie sur la période</div>
                  <div v-if="!p.vide" class="poste-np">{{ p.nb }} poste{{ p.nb > 1 ? 's' : '' }} saisi{{ p.nb > 1 ? 's' : '' }}</div>
                </div>
              </div>
            </div>
          </section>

          <section class="card mois-card">
            <h3 class="card-title clickable-title" @click="moisVisible = !moisVisible">TRS global vs technique — par mois<span v-if="equipFiltre" class="flt"> — {{ equipFiltreCode }}</span><span v-if="produitFiltre" class="flt"> — {{ produitFiltreLabel }}</span> <span class="toggle-caret">{{ moisVisible ? '▾ masquer' : '▸ afficher' }}</span></h3>
            <MiniChart v-if="moisVisible" :labels="MOIS" :format="v => v + ' %'" show-values :value-format="v => v ? Math.round(v) + '%' : ''" :series="[{ label: 'TRS global', color: '#0f766e', data: trsParMois }, { label: 'TRS technique', color: '#6366f1', data: trsTechParMois }]" />
          </section>
        </div>

        <!-- TRS par équipement en pleine largeur (classement) -->
        <section class="card">
          <h3 class="card-title">TRS par équipement<span v-if="produitFiltre" class="flt"> — {{ produitFiltreLabel }}</span></h3>
          <div class="eqrank eqrank-full">
            <div v-for="e in parEquip" :key="e.id" class="eqbar" :class="{ 'sous-obj': e.sousObjectif }">
              <span class="eqbar-code" :title="e.code + (e.nom ? ' ' + e.nom : '')">{{ e.code }} <span class="eqbar-nom">{{ e.nom }}</span></span>
              <span class="eqbar-track"><span class="eqbar-f" :style="{ width: pctNum(e.trs) + '%', background: NIV_COL[niv(e.trs)] }"></span><span class="eqbar-obj" :style="{ left: pctNum(e.objectif) + '%' }" :title="'Objectif ' + pctNum(e.objectif) + ' %'"></span></span>
              <span class="eqbar-val" :style="{ color: NIV_COL[niv(e.trs)] }">{{ pctNum(e.trs) }} %<span v-if="e.sousObjectif" class="obj-flag" :title="'Sous objectif (' + pctNum(e.objectif) + ' %)'">▼</span></span>
            </div>
          </div>
        </section>

        <!-- Détail par équipement -->
        <section class="card">
          <h3 class="card-title">Détail par équipement</h3>
          <div class="table-scroll">
            <table class="mini">
              <thead><tr><th>Équipement</th><th class="right">Ouverture</th><th class="right">Fonct.</th><th class="right">Dispo.</th><th class="right">Perf.</th><th class="right">Qualité</th><th class="right">TRS</th><th class="right">TRS tech.</th><th class="right">Objectif</th><th class="right">Nettoyage</th></tr></thead>
              <tbody>
                <tr v-for="e in parEquip" :key="e.id">
                  <td class="strong">{{ e.code }} <span class="nom">{{ e.nom }}</span></td>
                  <td class="right nowrap" data-label="Ouverture">{{ heures(e.ouverture) }}</td>
                  <td class="right nowrap" data-label="Fonctionnement">{{ heures(e.fonct) }}</td>
                  <td class="right niv-cell" data-label="Disponibilité" :style="{ color: NIV_COL[niv(e.dispo)] }">{{ pctNum(e.dispo) }} %</td>
                  <td class="right niv-cell" data-label="Performance" :style="{ color: NIV_COL[niv(e.perf)] }">{{ pctNum(e.perf) }} %</td>
                  <td class="right niv-cell" data-label="Qualité" :style="{ color: NIV_COL[niv(e.qualite)] }">{{ pctNum(e.qualite) }} %</td>
                  <td class="right trs-cell" data-label="TRS" :style="{ color: NIV_COL[niv(e.trs)] }">{{ pctNum(e.trs) }} %</td>
                  <td class="right niv-cell" data-label="TRS technique" :style="{ color: NIV_COL[niv(e.trsTech)] }">{{ pctNum(e.trsTech) }} %</td>
                  <td class="right obj-cell" data-label="Objectif" :class="{ 'sous-obj-cell': e.sousObjectif }">
                    <input v-if="peutEditer && colObjectif" class="obj-in" type="number" min="0" max="100" :value="objectifs[e.id] != null ? Math.round(objectifs[e.id] * 100) : ''" :placeholder="Math.round(objectifDefaut * 100)" @change="majObjectif(e.id, $event.target.value)" /><template v-else>{{ pctNum(e.objectif) }}</template> %<span v-if="e.sousObjectif" class="obj-flag" title="Sous objectif">▼</span>
                  </td>
                  <td class="right nettoyage-cell" data-label="Nettoyage">{{ heures(e.arrets.nettoyage) }} <span class="pcm">({{ pct(e.pctNettoyage) }})</span></td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </template>
    </template>
  </div>
</template>

<style scoped>
.strs-page { color: #1b2733; }
.periode { display: flex; gap: 12px; flex-wrap: wrap; align-items: flex-start; }
.periode label { display: flex; flex-direction: column; font-size: 12px; font-weight: 600; color: #475569; gap: 4px; }
.periode input, .periode select { font-size: 14px; padding: 7px 9px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #1b2733; font-weight: 600; }
/* Combobox produit recherchable */
.combo { position: relative; }
.combo input { min-width: 240px; width: 240px; padding-right: 28px; }
.combo-x { position: absolute; right: 7px; top: 50%; transform: translateY(-50%); border: none; background: #e2e8f0; color: #475569; width: 18px; height: 18px; border-radius: 50%; cursor: pointer; font-size: 14px; line-height: 1; display: flex; align-items: center; justify-content: center; padding: 0; }
.combo-x:hover { background: #cbd5e1; }
.combo-list { position: absolute; z-index: 50; top: calc(100% + 4px); left: 0; margin: 0; padding: 4px; list-style: none; background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; box-shadow: 0 10px 24px rgba(16,24,40,.14); min-width: 280px; max-width: 420px; max-height: 280px; overflow-y: auto; }
.combo-list li { padding: 7px 10px; border-radius: 7px; cursor: pointer; font-size: 13px; font-weight: 600; white-space: nowrap; color: #1b2733; }
.combo-list li:hover { background: #eef2ff; }
.combo-list li.sel { background: #e0e7ff; }
.combo-list li.combo-all { color: #64748b; font-style: italic; border-radius: 0; border-bottom: 1px solid #f1f5f9; margin-bottom: 2px; }
.combo-list li span { font-weight: 400; color: #64748b; }
.flt-banner { background: #eef2ff; border: 1px solid #c7d2fe; color: #3730a3; padding: 10px 14px; border-radius: 10px; margin-bottom: 16px; font-size: 14px; }
.card-title .flt { color: #4338ca; font-weight: 700; }
.alert { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; padding: 10px 12px; border-radius: 8px; font-size: 14px; margin: 0 0 12px; }
.muted { color: #94a3b8; }
.empty { color: #94a3b8; text-align: center; padding: 30px; font-style: italic; }
.toolbar { display: flex; justify-content: flex-end; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.tb-sub { margin-right: auto; font-size: 13px; color: #64748b; font-weight: 500; max-width: 48%; line-height: 1.3; }
.obj-ctl { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; color: #475569; }
.obj-ctl input { width: 56px; font-size: 13px; font-weight: 700; padding: 6px 8px; border: 1px solid #cbd5e1; border-radius: 8px; text-align: right; color: #1b2733; background: #fff; }
.obj-chip { font-size: 12.5px; font-weight: 700; padding: 6px 11px; border-radius: 8px; background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
.obj-chip.ok { background: #ecfdf5; color: #047857; border-color: #a7f3d0; }
.btn-pdf { display: inline-flex; align-items: center; gap: 6px; background: #4338ca; color: #fff; border: none; border-radius: 9px; padding: 9px 16px; font-size: 14px; font-weight: 700; cursor: pointer; box-shadow: 0 1px 2px rgba(16,24,40,.08); }
.btn-pdf:hover { background: #3730a3; }
.btn-ppt { display: inline-flex; align-items: center; gap: 6px; background: #c43e1c; color: #fff; border: none; border-radius: 9px; padding: 9px 16px; font-size: 14px; font-weight: 700; cursor: pointer; box-shadow: 0 1px 2px rgba(16,24,40,.08); }
.btn-ppt:hover { background: #a3330f; }
.btn-ppt:disabled { opacity: .6; cursor: default; }
.xbtn { height: 34px; width: 36px; display: inline-flex; align-items: center; justify-content: center; padding: 0; background: #fff; border: 1px solid #e2e8f0; border-radius: 9px; cursor: pointer; text-decoration: none; transition: background .15s, border-color .15s, box-shadow .15s; }
.xbtn:hover { background: #f8fafc; border-color: #cbd5e1; box-shadow: 0 1px 3px rgba(16,24,40,.08); }
.xbtn:disabled { cursor: default; }
.xbtn :deep(svg) { display: block; }
.xbtn.busy { opacity: .55; animation: xpulse 1s ease-in-out infinite; }
@keyframes xpulse { 50% { opacity: .9; } }
.jour-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 12px 15px; margin-bottom: 10px; }
.jour-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; }
.jour-moy { font-size: 12.5px; font-weight: 700; color: #475569; background: #f1f5f9; border-radius: 8px; padding: 4px 11px; white-space: nowrap; }
.jour-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.jour-miss { font-size: 12.5px; font-weight: 700; border-radius: 8px; padding: 4px 11px; white-space: nowrap; cursor: default; }
.jm-warn { color: #b45309; background: #fff7ed; border: 1px solid #fed7aa; }
.jm-ok { color: #15803d; background: #f0fdf4; border: 1px solid #bbf7d0; }
.jour-chart { display: flex; align-items: flex-end; gap: 3px; }
.jc-col { flex: 1; display: flex; flex-direction: column; align-items: center; min-width: 0; }
.jc-val { font-size: 9.5px; font-weight: 800; height: 13px; line-height: 13px; font-variant-numeric: tabular-nums; }
.jc-bar-wrap { height: 70px; width: 100%; display: flex; align-items: flex-end; justify-content: center; }
.jc-bar { width: 70%; max-width: 20px; border-radius: 3px 3px 0 0; min-height: 0; transition: height .2s; }
.jc-col:hover .jc-bar { filter: brightness(1.08); }
.jc-lbl { font-size: 9px; color: #94a3b8; margin-top: 4px; font-variant-numeric: tabular-nums; }
/* Shifts remplis / non remplis : 3 cases (Matin, Après-midi, Nuit) sous chaque barre */
button.jour-miss { font-family: inherit; cursor: pointer; }
button.jour-miss:hover { background: #ffedd5; }
.jc-axe { flex: 0 0 11px; display: flex; flex-direction: column; gap: 2px; margin-bottom: 17px; position: sticky; left: 0; background: #fff; z-index: 1; }
.jc-axe span { height: 9px; line-height: 9px; font-size: 8.5px; font-weight: 700; color: #64748b; text-align: center; }
.jc-shifts { width: 70%; max-width: 20px; display: flex; flex-direction: column; gap: 2px; margin-top: 4px; }
.sh { display: block; box-sizing: border-box; height: 9px; border-radius: 2px; border: 1px solid transparent; }
.sh-ok { background: #94a3b8; }
.sh-manque { border-color: #ea580c; background: repeating-linear-gradient(135deg, #fb923c 0 2px, #fff7ed 2px 4px); }
.sh-attente { border: 1px dashed #94a3b8; }
.sh-repos { background: linear-gradient(#cbd5e1, #cbd5e1) center / 6px 1px no-repeat; }
.jc-lbl { line-height: 13px; height: 13px; }
.jc-lbl-miss { color: #c2410c; font-weight: 800; }
.sh-leg { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 8px; font-size: 11px; color: #64748b; }
.sh-leg > span { display: inline-flex; align-items: center; gap: 5px; }
.sh-leg .sh { width: 14px; flex: none; }
.sh-liste { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.sh-item { font-size: 12px; color: #7c2d12; background: #fff7ed; border: 1px solid #fed7aa; border-radius: 7px; padding: 3px 9px; }
.jour-empty { font-size: 13px; color: #94a3b8; padding: 14px 0; text-align: center; }
.dl-group { display: flex; gap: 8px; align-items: flex-end; flex-wrap: wrap; }
.dl-btn { height: 34px; display: inline-flex; align-items: center; gap: 6px; padding: 0 12px; background: #eef2ff; color: #4338ca; border: 1px solid #c7d2fe; border-radius: 9px; font-size: 13px; font-weight: 700; text-decoration: none; cursor: pointer; white-space: nowrap; transition: background .15s, color .15s, border-color .15s; }
.dl-btn:hover { background: #4338ca; border-color: #4338ca; color: #fff; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .dl-btn { background: #1e293b; color: #a5b4fc; border-color: #334155; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .dl-btn:hover { background: #4338ca; color: #fff; border-color: #4338ca; }
.kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-bottom: 18px; }
.kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.kpi-top { display: flex; align-items: center; gap: 10px; }
.kpi-ic { width: 34px; height: 34px; border-radius: 9px; display: inline-flex; align-items: center; justify-content: center; flex: none; }
.kpi-ic svg { width: 19px; height: 19px; }
.kpi-val { font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
.kpi-val.big { font-size: 26px; color: #4338ca; }
.kpi-lbl { font-size: 12px; color: #64748b; margin-top: 6px; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 13px 15px; margin-bottom: 10px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.card-title { margin: 0 0 8px; font-size: 15px; }
.clickable-title { cursor: pointer; user-select: none; }
.toggle-caret { font-size: 13px; color: #94a3b8; font-weight: 500; }
.table-scroll { overflow-x: auto; }
table.mini { width: 100%; border-collapse: collapse; font-size: 14px; }
table.mini th { text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: .03em; color: #64748b; padding: 8px 10px; border-bottom: 2px solid #e2e8f0; white-space: nowrap; }
table.mini td { padding: 8px 10px; border-bottom: 1px solid #eef2f6; }
.right { text-align: right; }
.nowrap { white-space: nowrap; }
.strong { font-weight: 700; }
.nom { font-weight: 400; color: #94a3b8; font-size: 12px; }
.trs-cell { font-weight: 800; color: #4338ca; }
.nettoyage-cell { color: #0f766e; font-weight: 600; }
.pcm { color: #94a3b8; font-weight: 400; font-size: 12px; }
.pertes-list { margin-top: 14px; }
.perte-row { display: grid; grid-template-columns: 16px 130px 90px 1fr 1fr; align-items: center; gap: 10px; padding: 7px 0; border-bottom: 1px solid #f1f5f9; font-size: 14px; }
.perte-row.hl { background: #f0fdfa; border-radius: 6px; }
.perte-dot { width: 13px; height: 13px; border-radius: 4px; }
.perte-nom { font-weight: 600; }
.perte-min { font-weight: 700; text-align: right; }
.perte-pct, .perte-pct2 { color: #64748b; font-size: 12.5px; }
/* ---- Refonte Suivi TRS ---- */
.flt-chip { font-size: 12px; color: #64748b; font-weight: 600; }
.flt-chip b { color: #4338ca; background: #eef2ff; border-radius: 999px; padding: 2px 9px; margin-left: 6px; }
.interpret { display: flex; align-items: flex-start; gap: 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #4338ca; border-radius: 10px; padding: 8px 12px; margin-bottom: 10px; font-size: 13.5px; color: #334155; }
.interpret.in-ok { border-left-color: #16a34a; } .interpret.in-mid { border-left-color: #d97706; } .interpret.in-ko { border-left-color: #dc2626; }
.int-ic { font-size: 16px; line-height: 1.3; }
/* Grille 2×2 homogène : 4 cartes de même largeur et même hauteur */
.strs-grid { display: grid; grid-template-columns: 1fr 1fr; grid-auto-rows: 1fr; gap: 10px; margin-bottom: 10px; align-items: stretch; }
.strs-grid > .card { margin-bottom: 0; }
.strs-grid > .card:not(.hero) { display: flex; flex-direction: column; }
.strs-grid .poste-grid { flex: 1; grid-template-rows: repeat(3, 1fr); }
.strs-grid > .mois-card > .mc { margin: auto 0; width: 100%; }
.ct-sub { font-size: 12px; font-weight: 600; color: #94a3b8; }
.poste-grid { display: grid; grid-template-columns: 1fr; gap: 7px; }
.poste-cell { display: flex; align-items: center; gap: 13px; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; }
.poste-cell.vide { background: #fafbfc; }
.poste-ring { width: 60px; height: 60px; flex: none; }
.poste-info { min-width: 0; }
.poste-lib { font-size: 15px; font-weight: 800; color: #0f172a; }
.poste-n { font-size: 11px; font-weight: 600; color: #94a3b8; }
.poste-dpq { font-size: 12px; color: #475569; margin-top: 3px; } .poste-dpq b { font-weight: 800; }
.poste-np { font-size: 10.5px; color: #94a3b8; margin-top: 2px; }
.poste-vide-tx { font-size: 12px; color: #94a3b8; margin-top: 3px; }
@media (max-width: 860px) { .poste-grid { grid-template-columns: 1fr; } }
.hero { display: flex; align-items: center; gap: 16px; }
.hero-gauge { flex: 0 0 auto; display: flex; flex-direction: column; align-items: center; }
.hero-tech { margin-top: 2px; font-size: 11px; font-weight: 600; color: #94a3b8; text-align: center; line-height: 1.3; }
.hero-tech b { font-size: 15px; }
.int-note { color: #94a3b8; font-weight: 400; font-size: 12px; }
.par-grp { display: flex; align-items: center; justify-content: space-between; margin: 12px 0 7px; }
.par-grp:first-child { margin-top: 2px; }
.par-grp-tag { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: .03em; padding: 3px 9px; border-radius: 6px; border-left: 3px solid; }
.par-grp-tag.plan { color: #4338ca; background: #eef2ff; border-color: #6366f1; }
.par-grp-tag.subi { color: #b45309; background: #fff7ed; border-color: #f59e0b; }
.par-grp-tot { font-size: 12.5px; font-weight: 800; color: #475569; font-variant-numeric: tabular-nums; }
.muted.sm { font-size: 12px; padding: 2px 0; }
.ratio-bar { margin: 0 0 12px; padding: 0 0 12px; border-bottom: 1px solid #eef2f6; }
.ratio-head { display: flex; justify-content: space-between; font-size: 12px; font-weight: 700; color: #475569; margin-bottom: 6px; }
.ratio-tot { color: #94a3b8; font-variant-numeric: tabular-nums; }
.ratio-track { display: flex; height: 16px; border-radius: 8px; overflow: hidden; background: #f1f5f9; }
.ratio-plan { background: #6366f1; transition: width .4s; }
.ratio-subi { background: #f59e0b; transition: width .4s; }
.ratio-lbl { display: flex; justify-content: space-between; margin-top: 5px; font-size: 11.5px; font-weight: 800; }
.rl.plan { color: #4338ca; } .rl.subi { color: #b45309; }
.donut { width: 150px; height: 150px; }
.donut-bg { fill: none; stroke: #eef2f6; stroke-width: 3.6; }
.donut-seg { fill: none; stroke-width: 3.6; stroke-linecap: round; transition: stroke-dasharray .5s ease; }
.donut-val { font-size: 9px; font-weight: 800; text-anchor: middle; }
.donut-sub { font-size: 3.4px; font-weight: 700; fill: #94a3b8; text-anchor: middle; letter-spacing: .15em; }
.trs-var { display: inline-flex; align-items: center; gap: 6px; margin-top: 10px; padding: 5px 12px; border-radius: 999px; font-size: 12.5px; font-weight: 800; }
.trs-var .tv-arrow { font-size: 13px; }
.trs-var .tv-sub { font-weight: 600; opacity: .8; font-size: 11px; }
.tv-up { background: #dcfce7; color: #15803d; }
.tv-down { background: #fee2e2; color: #b91c1c; }
.tv-flat { background: #f1f5f9; color: #475569; }
.hero-chain { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.hc-row { display: grid; grid-template-columns: 96px 1fr 46px; align-items: center; gap: 10px; }
.hc-lbl { font-size: 12.5px; font-weight: 600; color: #475569; }
.hc-bar { height: 10px; background: #eef2f6; border-radius: 5px; overflow: hidden; }
.hc-bar-f { display: block; height: 100%; border-radius: 5px; transition: width .4s; }
.hc-val { font-size: 14px; font-weight: 800; text-align: right; font-variant-numeric: tabular-nums; }
.hc-formula { margin-top: 4px; font-size: 11.5px; color: #94a3b8; font-weight: 600; }
.hc-formula span { color: #cbd5e1; margin: 0 2px; } .hc-formula b { color: #4338ca; }
.pareto { display: flex; flex-direction: column; gap: 5px; }
.par-row { display: grid; grid-template-columns: 168px 1fr auto auto; align-items: center; gap: 10px; }
.par-nom { font-size: 12.5px; font-weight: 600; color: #1b2733; display: flex; align-items: center; gap: 6px; line-height: 1.2; min-width: 0; overflow-wrap: anywhere; }
.par-dot { width: 9px; height: 9px; border-radius: 3px; flex: none; }
.par-track { height: 11px; background: #f1f5f9; border-radius: 5px; overflow: hidden; }
.par-f { display: block; height: 100%; border-radius: 5px; }
.par-min { font-size: 12.5px; font-weight: 700; color: #334155; font-variant-numeric: tabular-nums; white-space: nowrap; }
.par-cum { font-size: 11px; color: #94a3b8; font-weight: 600; white-space: nowrap; }
.par-row.clk { cursor: pointer; border-radius: 7px; padding: 3px 5px; margin: 0 -5px; transition: background .12s; }
.par-row.clk:hover { background: #f8fafc; }
.par-row.clk.open { background: #f1f5f9; }
.par-caret { display: inline-block; width: 11px; color: #94a3b8; font-size: 10px; flex: none; }
.par-detail { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 9px; padding: 10px 12px; margin: 1px 0 3px; }
.pd-head { font-size: 12px; color: #475569; margin-bottom: 7px; }
.pd-head b { color: #1b2733; }
.pd-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.pd-table th { text-align: left; color: #94a3b8; font-weight: 600; padding: 3px 8px; border-bottom: 1px solid #e2e8f0; white-space: nowrap; }
.pd-table td { padding: 4px 8px; border-bottom: 1px solid #eef2f6; color: #334155; }
.pd-table td.r, .pd-table th.r { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.pd-table tr:last-child td { border-bottom: none; }
.pd-nom { color: #94a3b8; font-weight: 400; }
.eqrank { display: flex; flex-direction: column; gap: 5px; }
.eqbar { display: grid; grid-template-columns: 330px 1fr 54px; align-items: center; gap: 12px; }
.eqbar-code { font-size: 13px; font-weight: 700; color: #1b2733; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.eqbar-nom { font-weight: 400; color: #94a3b8; }
.eqbar-track { position: relative; height: 14px; background: #f1f5f9; border-radius: 7px; overflow: hidden; }
.eqbar-obj { position: absolute; top: 0; bottom: 0; width: 2px; background: #0f172a; z-index: 2; }
.eqbar.sous-obj .eqbar-code { color: #b91c1c; }
.obj-flag { color: #dc2626; font-size: 11px; margin-left: 3px; }
.obj-cell { white-space: nowrap; }
.obj-in { width: 46px; font-size: 13px; font-weight: 700; padding: 3px 5px; border: 1px solid #cbd5e1; border-radius: 6px; text-align: right; color: #1b2733; }
.sous-obj-cell { background: #fef2f2; }
.eqbar-f { display: block; height: 100%; border-radius: 7px; transition: width .4s; }
.eqbar-val { font-size: 14px; font-weight: 800; text-align: right; font-variant-numeric: tabular-nums; }
.niv-cell { font-weight: 700; font-variant-numeric: tabular-nums; }
.trs-cell { font-weight: 800; font-variant-numeric: tabular-nums; }
@media (max-width: 860px) { .strs-grid { grid-template-columns: 1fr; grid-auto-rows: auto; } .hero { flex-direction: column; text-align: center; } .eqbar { grid-template-columns: 150px 1fr 48px; } .par-row { grid-template-columns: 132px 1fr auto; } .par-cum { display: none; } }

/* ====================== iPhone / mobile (≤ 480 px) ====================== */
@media (max-width: 480px) {
  /* Filtres de période : chaque champ sur toute la largeur */
  .periode { gap: 9px; width: 100%; }
  .periode label { width: 100%; }
  .periode input, .periode select { width: 100%; }
  .combo, .combo input { width: 100%; min-width: 0; }
  .combo-list { min-width: 0; max-width: 100%; width: 100%; }
  /* Du / Au côte à côte */
  .periode label:nth-last-child(1), .periode label:nth-last-child(2) { width: calc(50% - 5px); }

  /* Barre d'outils : sous-texte pleine largeur, puis actions alignées à gauche */
  .toolbar { justify-content: flex-start; gap: 8px; }
  .tb-sub { max-width: 100%; margin-right: 0; flex: 1 1 100%; }
  .obj-ctl { flex: 1 1 100%; }

  .card-title { font-size: 14px; }
  .jour-head { gap: 6px; }

  /* Graphe TRS journalier : défilement horizontal pour garder les 31 jours lisibles */
  .jour-chart { overflow-x: auto; -webkit-overflow-scrolling: touch; gap: 2px; padding-bottom: 4px; }
  .jc-col { flex: 0 0 18px; }
  .jc-val { font-size: 9px; }
  .jc-lbl { font-size: 8.5px; }

  .interpret { font-size: 12.5px; padding: 8px 10px; }

  /* Pareto : le sous-tableau de détail peut défiler si besoin */
  .par-detail { overflow-x: auto; -webkit-overflow-scrolling: touch; }
  .pd-table { min-width: 420px; }
  .par-row { grid-template-columns: 112px 1fr auto; gap: 7px; }
  .par-nom { font-size: 12px; }

  /* Classement par équipement : étiquette plus courte */
  .eqbar { grid-template-columns: 112px 1fr 44px; gap: 8px; }
  .eqbar-code { font-size: 12px; }

  /* « Détail par équipement » : tableau 10 colonnes → une fiche par équipement */
  .table-scroll { overflow-x: visible; }
  table.mini { display: block; font-size: 13px; }
  table.mini thead { display: none; }
  table.mini tbody { display: block; }
  table.mini tbody tr { display: block; background: #fff; border: 1px solid #e2e8f0; border-radius: 11px; padding: 9px 12px; margin-bottom: 9px; }
  table.mini tbody tr td { display: flex; align-items: baseline; gap: 12px; padding: 3px 0; border: 0; text-align: right; white-space: normal; }
  table.mini tbody tr td::before { content: attr(data-label); flex: 0 0 auto; margin-right: auto; text-align: left; font-size: 10.5px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: .02em; }
  /* en-tête de fiche = code + nom de l'équipement (sans libellé) */
  table.mini tbody tr td.strong { display: block; text-align: left; font-size: 14px; font-weight: 800; color: #0f172a; padding-bottom: 7px; margin-bottom: 5px; border-bottom: 1px solid #f1f5f9; }
  table.mini tbody tr td.strong::before { content: none; }
  table.mini tbody tr td.strong .nom { font-size: 12px; }
  table.mini tbody tr td.obj-cell { justify-content: flex-end; }
  table.mini tbody tr td.sous-obj-cell { background: transparent; }
}
</style>
