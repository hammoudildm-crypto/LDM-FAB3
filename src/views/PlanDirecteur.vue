<script setup>
import { ref, reactive, computed, onMounted, watch, inject } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'
import { ICONS, TINTS } from '../icons'

const peutEditer = inject('peutEditer', ref(true))
const peutSupprimer = inject('peutSupprimer', ref(true))

const MOIS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Jun', 'Jul', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc']
const anneeCourante = new Date().getFullYear()
// Horizon du plan : années au-delà de anneeCourante + 2, ajoutées à la demande et mémorisées.
const CLE_HORIZON = 'pd_horizon_annees'
const horizon = ref(0)
try { horizon.value = Math.max(0, parseInt(localStorage.getItem(CLE_HORIZON) || '0', 10) || 0) } catch (e) { /* ignore */ }
// Année la plus lointaine ayant déjà des données : elle reste toujours proposée,
// même si l'horizon local est plus court (autre poste, autre navigateur).
const anneeMaxPlan = ref(0)
const ANNEES = computed(() => {
  const fin = Math.max(anneeCourante + 2 + horizon.value, anneeMaxPlan.value)
  const out = []
  for (let a = anneeCourante - 1; a <= fin; a++) out.push(a)
  return out
})
function ajouterAnnee() {
  horizon.value++
  try { localStorage.setItem(CLE_HORIZON, String(horizon.value)) } catch (e) { /* ignore */ }
  annee.value = ANNEES.value[ANNEES.value.length - 1]
}
// Ne retire qu'une année vide : celles qui portent des données restent couvertes par anneeMaxPlan.
const peutRetirerAnnee = computed(() => horizon.value > 0 && ANNEES.value[ANNEES.value.length - 1] > anneeMaxPlan.value)
function retirerAnnee() {
  if (!peutRetirerAnnee.value) return
  horizon.value--
  try { localStorage.setItem(CLE_HORIZON, String(horizon.value)) } catch (e) { /* ignore */ }
  if (!ANNEES.value.includes(annee.value)) annee.value = ANNEES.value[ANNEES.value.length - 1]
}
async function chargerAnneeMax() {
  const r = await supabase.from('plan_production').select('annee').order('annee', { ascending: false }).limit(1)
  anneeMaxPlan.value = Number(r.data && r.data[0] ? r.data[0].annee : 0) || 0
}

const annee = ref(anneeCourante)
const produits = ref([])
const equipements = ref([])
const condEquip = reactive({})
const cellules = reactive({})   // cellules[produit_id][mois] = '' | nombre
const erreur = ref('')
const message = ref('')
const enCours = ref(false)
const fichierInput = ref(null)
const recherche = ref('')
// Sélection multiple des sites de fabrication (Set). Vide = tous les sites.
const sitesSel = ref(new Set())
const SITES = [
  { k: 'seche', nom: 'Forme sèche', c: '#0d9488', ic: '💊' },
  { k: 'semi', nom: 'Semi-solide', c: '#f59e0b', ic: '🧴' },
  { k: 'hormonal', nom: 'Hormonal', c: '#8b5cf6', ic: '⚛' },
  { k: 'otc', nom: 'OTC', c: '#0ea5e9', ic: '🏪' },
]
// Bascule un site dans la sélection multiple.
function toggleSite(k) {
  const s = new Set(sitesSel.value)
  if (s.has(k)) s.delete(k); else s.add(k)
  sitesSel.value = s
}
function tousLesSites() { sitesSel.value = new Set() }
const nbSitesSel = computed(() => sitesSel.value.size)
// Site d'un produit : si configuré manuellement (Référentiels → champ `site`), on
// l'utilise ; sinon on retombe sur une classification heuristique (code_pf + forme
// + désignation). Configuration manuelle recommandée pour éviter les confusions
// entre forme sèche classique et hormonale (même forme pharmaceutique).
function siteDe(p) {
  if (p && typeof p.site === 'string' && p.site) return p.site
  const code = String(p.code_pf || '').toUpperCase()
  const forme = String(p.forme || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const desig = String(p.designation || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  // 1. OTC : code commence par OTC, ou désignation marquée OTC
  if (/^OTC/.test(code) || /\botc\b/.test(desig)) return 'otc'
  // 2. Hormonal : code HOR, ou désignation / forme mentionnent hormone
  if (/^HOR/.test(code) || /hormon|oestradiol|progesteron|estrogen|contracept/.test(desig)) return 'hormonal'
  // 3. Forme sèche (test AVANT semi pour que « gélule » ne soit pas capté par /gel/)
  if (/comprime|gelule|capsule|poudre|sachet|granule|effervescent/.test(forme)) return 'seche'
  // 4. Semi-solide : forme = crème, gel, pommade, lotion, onguent
  if (/creme|\bgel\b|pommade|lotion|onguent|baume|pate/.test(forme)) return 'semi'
  return 'seche'  // repli
}
// Label et style du site d'un produit (badge).
function siteInfo(p) { const s = SITES.find(x => x.k === siteDe(p)) || SITES[1]; return s }
const nbParSite = computed(() => {
  const m = { tous: produits.value.length, seche: 0, semi: 0, hormonal: 0, otc: 0 }
  for (const p of produits.value) m[siteDe(p)]++
  return m
})
const snapshotPrecedent = ref(null)   // {c, e} capturé avant un import/vidage, pour revenir en arrière
const labelSnap = ref('')
// Produits filtrés par recherche ET sélection multi-sites.
// La sélection vide (0 site coché) = « tous les sites ».
const produitsAffiches = computed(() => {
  const q = recherche.value.trim().toLowerCase()
  const sel = sitesSel.value
  return produits.value.filter(p => {
    if (sel.size > 0 && !sel.has(siteDe(p))) return false
    if (!q) return true
    return (p.code_pf || '').toLowerCase().includes(q) || (p.designation || '').toLowerCase().includes(q)
  })
})
// Produits filtrés par site uniquement (sans recherche) — base pour les KPIs,
// pour qu'ils restent stables quand on tape dans la recherche.
const produitsDuSite = computed(() => {
  const sel = sitesSel.value
  if (!sel.size) return produits.value
  return produits.value.filter(p => sel.has(siteDe(p)))
})

function initCellules() {
  Object.keys(cellules).forEach(k => delete cellules[k])
  for (const p of produits.value) {
    cellules[p.id] = {}
    for (let m = 1; m <= 12; m++) cellules[p.id][m] = ''
  }
}

// Capture / restauration de la grille (annulation d'un import ou d'un vidage)
function snapGrille() {
  const c = {}
  for (const pid in cellules) { c[pid] = {}; for (let m = 1; m <= 12; m++) c[pid][m] = cellules[pid][m] }
  const e = {}
  for (const pid in condEquip) e[pid] = condEquip[pid]
  return { c, e }
}
function capturerSnap(label) { snapshotPrecedent.value = snapGrille(); labelSnap.value = label || '' }
function revenirPrecedent() {
  if (!snapshotPrecedent.value) return
  if (!confirm('Revenir à la version précédente ? Les valeurs actuelles non enregistrées de la grille ' + annee.value + ' seront remplacées.')) return
  const { c, e } = snapshotPrecedent.value
  for (const p of produits.value) {
    if (!cellules[p.id]) cellules[p.id] = {}
    for (let m = 1; m <= 12; m++) cellules[p.id][m] = (c[p.id] && c[p.id][m] != null) ? c[p.id][m] : ''
  }
  Object.keys(condEquip).forEach(k => delete condEquip[k])
  for (const pid in e) condEquip[pid] = e[pid]
  snapshotPrecedent.value = null; labelSnap.value = ''
  erreur.value = ''
  message.value = 'Version précédente restaurée. Clique Enregistrer le plan pour l\'appliquer, ou change d\'année pour annuler.'
}

function viderTout() {
  if (!confirm('Vider toutes les cases de la grille ' + annee.value + ' ? (rien n\'est supprimé tant que tu ne cliques pas sur Enregistrer le plan)')) return
  capturerSnap('grille remplie')
  initCellules()
  erreur.value = ''
  message.value = 'Grille vidée. Clique Enregistrer le plan pour appliquer, ou change d\'année pour annuler.'
}

async function chargerProduits() {
  erreur.value = ''
  const r = await supabase.from('produits')
    .select('id, code_pf, designation, pcsu, forme, site, donneurs_ordre(nom)')
    .eq('actif', true).order('code_pf')
  if (r.error) { erreur.value = r.error.message; return }
  produits.value = r.data
  const re = await supabase.from('equipements').select('id, nom, type').eq('actif', true).order('nom')
  if (!re.error) equipements.value = (re.data || [])
  initCellules()
}

async function chargerPlan() {
  erreur.value = ''
  message.value = ''
  snapshotPrecedent.value = null; labelSnap.value = ''
  initCellules()
  const r = await supabase.from('plan_production')
    .select('produit_id, mois, quantite_planifiee, equipement_id').eq('annee', annee.value)
  if (r.error) { erreur.value = r.error.message; return }
  for (const row of r.data) {
    if (cellules[row.produit_id]) cellules[row.produit_id][row.mois] = row.quantite_planifiee
    if (row.equipement_id) condEquip[row.produit_id] = row.equipement_id
  }
}

function totalLigne(p) {
  let t = 0
  for (let m = 1; m <= 12; m++) {
    const v = cellules[p.id] ? cellules[p.id][m] : ''
    if (v !== '' && v != null) t += Number(v)
  }
  return t
}
function valeurLigne(p) {
  const pcsu = p.pcsu ? Number(p.pcsu) : 0
  return Math.round(totalLigne(p) * pcsu)
}
// Total du mois m (toutes lignes). Un paramètre liste optionnel permet de
// restreindre au périmètre filtré (site ou autre).
function totalMois(m, liste) {
  const L = liste || produits.value
  let t = 0
  for (const p of L) {
    const v = cellules[p.id] ? cellules[p.id][m] : ''
    if (v !== '' && v != null) t += Number(v)
  }
  return t
}
const totalGeneral = computed(() => produits.value.reduce((s, p) => s + totalLigne(p), 0))
const valeurGenerale = computed(() => produits.value.reduce((s, p) => s + valeurLigne(p), 0))
// KPI du plan de l'année — recalculés selon la sélection de sites.
// `produitsDuSite` = produits du périmètre coché (ou tous si rien coché).
const kpisPlan = computed(() => {
  const liste = produitsDuSite.value
  const totSite = liste.reduce((s, p) => s + totalLigne(p), 0)
  const valSite = liste.reduce((s, p) => s + valeurLigne(p), 0)
  const nbPlanifies = liste.filter(p => totalLigne(p) > 0).length
  const nbSansPlan = liste.length - nbPlanifies
  let moisPic = 0, valPic = 0
  for (let m = 1; m <= 12; m++) { const v = totalMois(m, liste); if (v > valPic) { valPic = v; moisPic = m } }
  const moy = totSite / 12
  const M = (n) => n >= 1e6 ? (n / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' M' : fmt(Math.round(n))
  // Suffixe de libellé selon la sélection : « (3 sites) » ou « (Forme sèche) » ou rien.
  const sel = sitesSel.value
  let suffixe = ''
  if (sel.size === 1) { const s = SITES.find(x => sel.has(x.k)); if (s) suffixe = ' · ' + s.ic + ' ' + s.nom }
  else if (sel.size > 1) suffixe = ' · ' + sel.size + ' sites'
  return [
    { v: M(totSite), l: 'Boîtes planifiées ' + annee.value + suffixe, tint: TINTS.indigo, ic: ICONS.box },
    { v: M(valSite) + ' DA', l: 'Valeur du plan' + suffixe, tint: TINTS.emerald, ic: ICONS.money },
    { v: fmt(nbPlanifies) + ' / ' + fmt(liste.length), l: 'Produits planifiés' + suffixe, tint: TINTS.blue, ic: ICONS.pill },
    { v: valPic ? MOIS[moisPic - 1] : '—', l: valPic ? ('Mois le plus chargé (' + M(valPic) + ')') : 'Mois le plus chargé', tint: TINTS.violet, ic: ICONS.calendar },
    { v: M(moy), l: 'Moyenne mensuelle' + suffixe, tint: TINTS.teal, ic: ICONS.activity },
    { v: fmt(nbSansPlan), l: 'Produits sans plan' + suffixe, tint: nbSansPlan ? TINTS.amber : TINTS.slate, ic: ICONS.alert },
  ]
})

async function enregistrer() {
  erreur.value = ''
  message.value = ''
  enCours.value = true
  const rows = []
  for (const p of produits.value) {
    for (let m = 1; m <= 12; m++) {
      const v = cellules[p.id][m]
      if (v !== '' && v != null) rows.push({ produit_id: p.id, annee: annee.value, mois: m, quantite_planifiee: Number(v), equipement_id: condEquip[p.id] || null })
    }
  }
  // Remplace le plan de l'année : suppression puis réinsertion (les cases vidées sont retirées de la base)
  const del = await supabase.from('plan_production').delete().eq('annee', annee.value)
  if (del.error) { erreur.value = del.error.message; enCours.value = false; return }
  if (rows.length) {
    const ins = await supabase.from('plan_production').insert(rows)
    if (ins.error) { erreur.value = ins.error.message; enCours.value = false; return }
  }
  enCours.value = false
  await chargerAnneeMax()
  message.value = rows.length ? ('Plan ' + annee.value + ' enregistré (' + rows.length + ' valeurs).') : ('Plan ' + annee.value + ' vidé — aucune valeur enregistrée.')
}

// --- Import d'un plan depuis un fichier Excel/CSV : colonne 1 = Code PF ou désignation produit ;
//     mois reconnus par l'en-tête de colonnes (noms FR ou 1..12), sinon colonnes 2..13 = Jan..Déc.
//     Les lignes d'en-tête/total d'un tableau croisé dynamique (Somme de…, Étiquettes de…, Total) sont ignorées. ---
let xlsxPromise = null
function chargerXLSX() {
  if (window.XLSX) return Promise.resolve(window.XLSX)
  if (xlsxPromise) return xlsxPromise
  xlsxPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'
    s.onload = () => resolve(window.XLSX)
    s.onerror = () => reject(new Error('Librairie Excel non chargee (verifie la connexion).'))
    document.head.appendChild(s)
  })
  return xlsxPromise
}
function declencherImport() { erreur.value = ''; message.value = ''; if (fichierInput.value) fichierInput.value.click() }
async function importerFichier(e) {
  const file = e.target.files && e.target.files[0]
  e.target.value = ''
  if (!file) return
  erreur.value = ''; message.value = ''; enCours.value = true
  try {
    const XLSX = await chargerXLSX()
    const buf = await file.arrayBuffer()
    const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: true })
    const ws = wb.Sheets[wb.SheetNames[0]]
    const lignes = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false })
    // Normalisation : minuscules, sans accents, sans ®™, espaces compactés
    const norm = (s) => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[®™©]/g, '').replace(/\s+/g, ' ').trim()
    const compact = (s) => norm(s).replace(/[^a-z0-9]/g, '')   // tolère espaces/ponctuation ("10 mg" = "10mg", "B/30" = "b30")
    const parCode = {}, parDesig = {}, parDesigCompact = {}
    for (const p of produits.value) {
      if (p.code_pf) parCode[String(p.code_pf).trim().toLowerCase()] = p.id
      if (p.designation) { parDesig[norm(p.designation)] = p.id; const ck = compact(p.designation); if (ck) parDesigCompact[ck] = p.id }
    }

    // === Mode agrégation : feuilles de détail par lot (colonnes Code, Taille, Début est.) ===
    // Calcule le plan mensuel = somme des « Taille » par produit et par mois (mois = Début est.),
    // pour l'année sélectionnée. Reproduit le tableau croisé « Somme de Taille » mais au mois.
    const toDate = (v) => {
      if (v instanceof Date && !isNaN(v)) return v
      if (typeof v === 'number') { const d = new Date(Math.round((v - 25569) * 86400000)); return isNaN(d) ? null : d }
      if (typeof v === 'string') { const s = v.trim(); const m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/); if (m) { let y = +m[3]; if (y < 100) y += 2000; const d = new Date(y, +m[2] - 1, +m[1]); return isNaN(d) ? null : d } const d = new Date(s); return isNaN(d) ? null : d }
      return null
    }
    const feuillesLot = []
    for (const sn of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, blankrows: false })
      if (!rows.length || !rows[0]) continue
      const head = rows[0].map(h => norm(h))
      const iCode = head.indexOf('code')
      const iTaille = head.indexOf('taille')
      const iDate = head.findIndex(h => h.startsWith('debut est'))
      if (iCode >= 0 && iTaille >= 0 && iDate >= 0) feuillesLot.push({ rows, iCode, iTaille, iDate })
    }
    if (feuillesLot.length) {
      capturerSnap('avant import')
      const agg = {}; let lots = 0; const nonReconnus = new Set()
      for (const F of feuillesLot) {
        for (let i = 1; i < F.rows.length; i++) {
          const r = F.rows[i]; if (!r) continue
          const code = String(r[F.iCode] == null ? '' : r[F.iCode]).trim(); if (!code) continue
          const t = Number(r[F.iTaille]); if (!t || isNaN(t)) continue
          const dt = toDate(r[F.iDate]); if (!dt || dt.getFullYear() !== annee.value) continue
          const pid = parCode[code.toLowerCase()]
          if (!pid) { if (nonReconnus.size < 8) nonReconnus.add(code); continue }
          if (!agg[pid]) agg[pid] = {}
          const m = dt.getMonth() + 1
          agg[pid][m] = (agg[pid][m] || 0) + t
          lots++
        }
      }
      initCellules()
      let maj = 0
      for (const pid in agg) for (let m = 1; m <= 12; m++) { const v = agg[pid][m]; if (v) { cellules[pid][m] = Math.round(v); maj++ } }
      if (!maj) { snapshotPrecedent.value = null; labelSnap.value = ''; erreur.value = 'Aucun lot avec une date de début estimée en ' + annee.value + ' trouvé dans les feuilles de détail.' + (nonReconnus.size ? ' (codes non reconnus au référentiel : ' + [...nonReconnus].join(', ') + ')' : '') }
      else message.value = maj + ' valeur(s) mensuelle(s) calculées depuis ' + lots + ' lot(s) — Taille agrégée par mois de Début est., année ' + annee.value + '. Vérifie puis clique Enregistrer le plan.' + (nonReconnus.size ? ' — codes non trouvés au référentiel : ' + [...nonReconnus].join(', ') : '')
      return
    }

    // Reconnaissance des mois (en-tête de colonnes) — noms FR ou numéros 1..12
    const MOIS = {}
    ;[['janvier', 'jan'], ['fevrier', 'fev'], ['mars', 'mar'], ['avril', 'avr'], ['mai'], ['juin'], ['juillet', 'juil', 'jul'], ['aout', 'aou'], ['septembre', 'sept', 'sep'], ['octobre', 'oct'], ['novembre', 'nov'], ['decembre', 'dec']]
      .forEach((kk, i) => kk.forEach(k => { MOIS[k] = i + 1 }))
    const moisDeCellule = (v) => {
      const n = norm(v); if (!n) return null
      if (/^\d{1,2}$/.test(n)) { const x = parseInt(n, 10); return (x >= 1 && x <= 12) ? x : null }
      const p4 = n.slice(0, 4)
      for (const k in MOIS) if (p4.startsWith(k) || k.startsWith(p4)) return MOIS[k]
      return null
    }
    // Lignes d'en-tête ou de total d'un tableau croisé dynamique : à ignorer
    const estEntete = (lab) => { const n = norm(lab); return !n || n === '(vide)' || n === 'vide' || n.startsWith('somme de') || n.startsWith('etiquettes de') || n.startsWith('total') || n.startsWith('grand total') }
    const nombre = (cell) => { if (cell === undefined || cell === null || cell === '') return null; const x = Number(String(cell).replace(/\s/g, '').replace(/ /g, '').replace(',', '.')); return isNaN(x) ? null : x }
    // Repérer la ligne d'en-tête qui nomme les mois, pour mapper les colonnes
    let colMois = null
    for (const row of lignes) {
      if (!row) continue
      const map = {}; let found = 0
      for (let c = 1; c < row.length; c++) { const mm = moisDeCellule(row[c]); if (mm && !Object.values(map).includes(mm)) { map[c] = mm; found++ } }
      if (found >= 3) { colMois = map; break }
    }
    // Détecter un tableau croisé dont les colonnes sont des ANNÉES (et non des mois)
    let colAnnee = null
    if (!colMois) {
      const estAnnee = (v) => { const n = norm(v); return /^(19|20)\d{2}$/.test(n) ? parseInt(n, 10) : null }
      for (const row of lignes) {
        if (!row) continue
        const map = {}; let found = 0
        for (let c = 1; c < row.length; c++) { const yy = estAnnee(row[c]); if (yy && !Object.values(map).includes(yy)) { map[c] = yy; found++ } }
        if (found >= 2) { colAnnee = map; break }
      }
    }
    if (!colMois && colAnnee) {
      const annees = [...new Set(Object.values(colAnnee))].sort((a, b) => a - b)
      erreur.value = 'Ce fichier donne des totaux ANNUELS par annee (' + annees.join(', ') + '), sans detail par mois : les mois sont dans le filtre du tableau croise, pas en colonnes. '
        + 'Pour importer le plan mensuel, dans Excel : fais glisser le champ « Mois » dans la zone COLONNES du tableau croise (filtre l\'annee sur ' + annee.value + ' si besoin), re-exporte puis reimporte. Les colonnes Jan->Dec seront alors reconnues automatiquement.'
      return
    }
    capturerSnap('avant import')   // pour pouvoir annuler l'import
    let maj = 0, ignores = 0
    const inconnus = []
    for (const row of lignes) {
      if (!row || !row.length) continue
      const lab = String(row[0] == null ? '' : row[0]).trim()
      if (!lab || estEntete(lab)) continue
      const pid = parCode[lab.toLowerCase()] || parDesig[norm(lab)] || parDesigCompact[compact(lab)]
      if (!pid) { ignores++; if (inconnus.length < 6) inconnus.push(lab); continue }
      if (colMois) {
        for (const c in colMois) { const n = nombre(row[c]); if (n != null) { cellules[pid][colMois[c]] = n; maj++ } }
      } else {
        for (let m = 1; m <= 12; m++) { const n = nombre(row[m]); if (n != null) { cellules[pid][m] = n; maj++ } }
      }
    }
    if (!maj) { snapshotPrecedent.value = null; labelSnap.value = ''; erreur.value = 'Aucune donnee reconnue. Attendu : colonne 1 = Code PF ou designation produit, puis les mois (Jan..Dec) en colonnes.' + (inconnus.length ? ' Produits non trouves : ' + inconnus.join(', ') : '') }
    else message.value = maj + ' valeur(s) importee(s) dans la grille ' + annee.value + '. Verifie puis clique Enregistrer le plan.' + (ignores ? ' — ' + ignores + ' ligne(s) ignoree(s)' + (inconnus.length ? ' (non reconnus : ' + inconnus.join(', ') + ')' : '') : '')
  } catch (err) {
    erreur.value = 'Import impossible : ' + (err && err.message ? err.message : err)
  } finally {
    enCours.value = false
  }
}
function fmt(n) { return n == null ? '' : Number(n).toLocaleString('fr-FR') }

onMounted(async () => { await chargerAnneeMax(); await chargerProduits(); await chargerPlan() })
watch(annee, chargerPlan)
</script>

<template>
  <div class="pdp-page">
    <PageHeader title="Plan directeur de production" tone="indigo"
      subtitle="Plan de fabrication par produit et par mois (quantités en unités / boîtes).">
      <div class="controls">
        <label class="annee">Année
          <div class="annee-row">
            <select v-model.number="annee">
              <option v-for="a in ANNEES" :key="a" :value="a">{{ a }}</option>
            </select>
            <button v-if="peutEditer" type="button" class="an-btn" title="Ajouter l'année suivante au plan" @click="ajouterAnnee">+</button>
            <button v-if="peutEditer" type="button" class="an-btn" :disabled="!peutRetirerAnnee" title="Retirer la dernière année (seulement si elle ne contient aucune donnée)" @click="retirerAnnee">−</button>
          </div>
        </label>
        <button v-if="peutEditer" class="btn ghost" :disabled="enCours || !produits.length" @click="declencherImport">
          Importer un fichier
        </button>
        <input ref="fichierInput" type="file" accept=".xlsx,.xls,.csv" style="display:none" @change="importerFichier" />
        <button v-if="peutEditer && snapshotPrecedent" type="button" class="btn ghost" :disabled="enCours" title="Annuler le dernier import / vidage et revenir aux valeurs précédentes de la grille (non enregistrées)" @click="revenirPrecedent">
          ↩ Version précédente
        </button>
        <button v-if="peutSupprimer" class="btn ghost danger" :disabled="enCours || !produits.length" @click="viderTout">
          Vider la grille
        </button>
        <button v-if="peutEditer" class="btn" :disabled="enCours || !produits.length" @click="enregistrer">
          {{ enCours ? 'Enregistrement…' : 'Enregistrer le plan' }}
        </button>
      </div>
    </PageHeader>

    <div v-if="produits.length" class="kpi-grid pdp-kpis">
      <div class="kpi" v-for="(k, i) in kpisPlan" :key="i">
        <div class="kpi-top"><span class="kpi-ic" :style="k.tint"><svg viewBox="0 0 24 24" v-html="k.ic"></svg></span><div class="kpi-val">{{ k.v }}</div></div>
        <div class="kpi-lbl">{{ k.l }}</div>
      </div>
    </div>
    <p v-if="erreur" class="alert">{{ erreur }}</p>
    <p v-if="message" class="ok">{{ message }}</p>

    <!-- Boutons de sélection des sites (multi-sélection). Aucune coche = tous les sites. -->
    <div v-if="produits.length" class="site-row">
      <span class="site-lbl">Sites :</span>
      <button type="button" class="site-btn"
        :class="{ on: !nbSitesSel }"
        :style="!nbSitesSel ? { background: '#64748b', borderColor: '#64748b', color: '#fff' } : { color: '#64748b', borderColor: '#cbd5e1' }"
        @click="tousLesSites">
        Tous les sites
        <span class="site-ct">{{ nbParSite.tous }}</span>
      </button>
      <button v-for="s in SITES" :key="s.k" type="button" class="site-btn"
        :class="{ on: sitesSel.has(s.k) }"
        :style="sitesSel.has(s.k) ? { background: s.c, borderColor: s.c, color: '#fff' } : { color: s.c, borderColor: s.c }"
        @click="toggleSite(s.k)">
        <span v-if="s.ic" class="site-ic">{{ s.ic }}</span>{{ s.nom }}
        <span class="site-ct">{{ nbParSite[s.k] }}</span>
        <span v-if="sitesSel.has(s.k)" class="site-chk">✓</span>
      </button>
      <span v-if="nbSitesSel" class="site-info">{{ nbSitesSel }} site(s) sélectionné(s) · {{ produitsDuSite.length }} produits</span>
    </div>

    <div v-if="produits.length" class="search-row">
      <input type="search" v-model="recherche" class="search-input" placeholder="Rechercher un produit (code ou désignation)…" />
      <span v-if="recherche || nbSitesSel" class="search-count">{{ produitsAffiches.length }} produit(s) sur {{ produits.length }}</span>
    </div>

    <div v-if="!produits.length" class="empty-card">
      Aucun produit dans le référentiel. Va d'abord dans <strong>Référentiels</strong> créer tes produits — ils apparaîtront ici en lignes.
    </div>

    <div v-else class="table-scroll">
      <table class="grid">
        <thead>
          <tr>
            <th class="sticky">Produit</th>
            <th>Donneur d'ordre</th>
            <th>Ligne cond.</th>
            <th v-for="(lib, i) in MOIS" :key="i" class="right">{{ lib }}</th>
            <th class="right total-col">Total</th>
            <th class="right">Valeur (DA)</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in produitsAffiches" :key="p.id">
            <td class="sticky">
              <div class="mono">{{ p.code_pf }}</div>
              <div class="desig">{{ p.designation }}</div>
            </td>
            <td class="do">{{ p.donneurs_ordre ? p.donneurs_ordre.nom : '—' }}</td>
            <td class="cond-cell"><select v-model.number="condEquip[p.id]" :disabled="!peutEditer"><option :value="undefined">—</option><option v-for="e in equipements" :key="e.id" :value="e.id">{{ e.nom }}</option></select></td>
            <td v-for="m in 12" :key="m" class="cell">
              <input v-model="cellules[p.id][m]" type="number" min="0" inputmode="numeric" :disabled="!peutEditer" />
            </td>
            <td class="right total-col strong">{{ fmt(totalLigne(p)) }}</td>
            <td class="right">{{ fmt(valeurLigne(p)) }}</td>
          </tr>
          <tr v-if="!produitsAffiches.length"><td :colspan="17" class="no-result">Aucun produit ne correspond à « {{ recherche }} ».</td></tr>
        </tbody>
        <tfoot>
          <tr>
            <td class="sticky strong">Total</td>
            <td></td>
            <td></td>
            <td v-for="m in 12" :key="m" class="right strong">{{ fmt(totalMois(m)) }}</td>
            <td class="right strong total-col">{{ fmt(totalGeneral) }}</td>
            <td class="right strong">{{ fmt(valeurGenerale) }}</td>
          </tr>
        </tfoot>
      </table>
    </div>

    <details class="hint"><summary>Aide à la saisie et à l'import</summary><p>Astuce : laisse une case vide ou mets <strong>0</strong> s'il n'y a pas de production planifiée. Clique <strong>Enregistrer le plan</strong> pour sauvegarder toute la grille. La valeur est calculée à partir du PCSU de chaque produit.<br><strong>Importer un fichier</strong> : Excel/CSV avec en colonne 1 le <strong>Code PF</strong> ou la <strong>désignation</strong> du produit, et les mois <strong>Jan → Déc</strong> en colonnes (reconnus par l'en-tête : noms de mois ou numéros 1→12, sinon colonnes 2 à 13). Les tableaux croisés dynamiques sont acceptés : les lignes « Somme de… », « Étiquettes de… » et « Total » sont ignorées. Les valeurs remplissent la grille de l'année choisie (clique ensuite Enregistrer).<br><strong>Export SAP détaillé par lot</strong> : si le fichier contient une feuille avec les colonnes <strong>Code</strong>, <strong>Taille</strong> et <strong>Début est.</strong> (feuilles Conditionnement / OTC), le plan mensuel est calculé automatiquement — somme des « Taille » par produit et par mois (mois = Début estimé), pour l'année sélectionnée.</p></details>
  </div>
</template>

<style scoped>
.pdp-page { color: #1b2733; }
.controls { display: flex; align-items: flex-end; gap: 12px; }
.annee { display: flex; flex-direction: column; font-size: 12px; font-weight: 600; color: #475569; gap: 5px; }
.annee select { font-size: 13px; padding: 5px 8px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; font-weight: 600; color: #1b2733; }
.annee-row { display: flex; align-items: stretch; gap: 5px; }
.an-btn { width: 27px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #475569; font-size: 17px; font-weight: 700; line-height: 1; cursor: pointer; transition: background .15s ease, color .15s ease; }
.an-btn:hover:not(:disabled) { background: #eef2ff; color: #4338ca; border-color: #a5b4fc; }
.an-btn:disabled { opacity: .4; cursor: not-allowed; }

.alert { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; padding: 7px 11px; border-radius: 8px; font-size: 13px; margin: 0 0 9px; }
.ok { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; padding: 7px 11px; border-radius: 8px; font-size: 13px; margin: 0 0 9px; }

.btn { background: #0f766e; color: #fff; border: 0; padding: 7px 14px; border-radius: 8px; font-size: 14px; font-weight: 600; cursor: pointer; }
.btn:hover:not(:disabled) { background: #0c5f59; }
.btn:disabled { opacity: .5; cursor: default; }
.btn.ghost { background: #fff; color: #0f766e; border: 1px solid #0f766e; }
.btn.ghost:hover:not(:disabled) { background: #f0fdfa; }
.btn.ghost.danger { color: #b91c1c; border-color: #fca5a5; }
.btn.ghost.danger:hover:not(:disabled) { background: #fef2f2; }

.empty-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px; color: #475569; text-align: center; font-size: 15px; }
.site-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 4px 0 10px; }
.site-lbl { font-size: 11.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .05em; color: #64748b; margin-right: 2px; }
.site-btn { font: inherit; font-size: 13px; font-weight: 700; padding: 7px 13px; border: 1.5px solid; border-radius: 9px; background: #fff; cursor: pointer; display: inline-flex; align-items: center; gap: 7px; transition: background .12s, color .12s; }
.site-btn:hover:not(.on) { background: #f8fafc; }
.site-btn.on { box-shadow: 0 2px 8px rgba(2,6,23,.12); }
.site-ic { font-size: 14px; line-height: 1; }
.site-ct { background: rgba(255,255,255,.25); font-size: 11px; font-weight: 800; padding: 2px 7px; border-radius: 10px; min-width: 22px; text-align: center; }
.site-btn:not(.on) .site-ct { background: #f1f5f9; color: inherit; }
.site-chk { font-size: 12px; font-weight: 900; }
.site-info { margin-left: 8px; font-size: 12px; color: #64748b; font-weight: 600; }
.search-row { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.search-input { flex: 1; max-width: 360px; padding: 6px 11px; border: 1px solid #cbd5e1; border-radius: 9px; font-size: 14px; }
.search-input:focus { outline: 2px solid #0f766e; border-color: #0f766e; }
.search-count { font-size: 13px; color: #64748b; font-weight: 600; }
.no-result { text-align: center; color: #94a3b8; padding: 20px; font-size: 14px; }

.table-scroll { overflow: auto; max-height: calc(100vh - 248px); background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; }
table.grid { border-collapse: collapse; font-size: 12px; width: 100%; }
table.grid th { background: #f8fafc; text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .02em; color: #64748b; padding: 5px 6px; border-bottom: 2px solid #e2e8f0; white-space: nowrap; }
table.grid td { padding: 2px 6px; border-bottom: 1px solid #eef2f6; white-space: nowrap; }
.right { text-align: right; }
.cell { padding: 2px 3px; }
.cell input { width: 66px; font-size: 12px; padding: 3px 5px; border: 1px solid #d8dee6; border-radius: 6px; text-align: right; color: #1b2733; }
.cell input::-webkit-outer-spin-button, .cell input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
.cell input[type=number] { -moz-appearance: textfield; appearance: textfield; }
.cell input:focus { outline: 2px solid #0f766e; border-color: #0f766e; }
.cell input:disabled { background: #f8fafc; color: #475569; cursor: default; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 600; }
.desig { color: #64748b; font-size: 10.5px; max-width: 230px; overflow: hidden; text-overflow: ellipsis; }
.do { color: #475569; }
.strong { font-weight: 700; }
.total-col { background: #f8fafc; }

.sticky { position: sticky; left: 0; background: #fff; z-index: 1; box-shadow: 1px 0 0 #eef2f6; }
thead .sticky { background: #f8fafc; }
table.grid thead th { position: sticky; top: 0; z-index: 2; }
table.grid thead th.sticky { z-index: 3; }
tfoot td { border-top: 2px solid #e2e8f0; background: #f8fafc; }
tfoot .sticky { background: #f8fafc; }

.hint { color: #64748b; font-size: 12px; margin-top: 8px; }
.hint summary { cursor: pointer; font-weight: 700; color: #475569; list-style: none; }
.hint summary::-webkit-details-marker { display: none; }
.hint summary::before { content: "▸ "; color: #94a3b8; }
.hint[open] summary::before { content: "▾ "; }
.hint p { margin: 6px 0 0; }
/* Bandeau KPI compact, en tête de page */
.kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(152px, 1fr)); gap: 8px; margin: 0 0 10px; }
.kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 8px 11px; }
.kpi-top { display: flex; align-items: center; gap: 8px; }
.kpi-ic { width: 24px; height: 24px; border-radius: 7px; display: inline-flex; align-items: center; justify-content: center; flex: none; }
.kpi-ic svg { width: 14px; height: 14px; }
.kpi-val { font-size: 17px; font-weight: 800; letter-spacing: -0.02em; color: #0f172a; }
.kpi-lbl { font-size: 10px; color: #64748b; margin-top: 2px; line-height: 1.25; }
.cond-cell select { padding: 2px 5px; border: 1px solid #cbd5e1; border-radius: 6px; font: inherit; font-size: 11px; max-width: 118px; }
/* build 2026-08-07 : colonne ligne cond. */
</style>
