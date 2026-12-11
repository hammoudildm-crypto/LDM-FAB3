<script setup>
import { ref, reactive, computed, onMounted, inject, provide, watch } from 'vue'
import { supabase } from '../supabase'
import OrgNode from '../components/OrgNode.vue'
import PageHeader from '../components/PageHeader.vue'
import { ICONS, TINTS } from '../icons.js'

const peutEditer = inject('peutEditer', ref(true))
const peutSupprimer = inject('peutSupprimer', ref(true))

const MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre']
const anneeCourante = new Date().getFullYear()
const ANNEES = [anneeCourante - 1, anneeCourante, anneeCourante + 1]
const PERIMETRES = ['Fabrication forme sèche', 'Fabrication forme semi solide', 'Fabrication forme sèche hormonale', 'Apprentissage']
const PHASES_LISTE = ['Pesée', 'Granulation et Séchage', 'Mélange', 'Compression', 'Remplissage Gélules', 'Pelliculage']
function ordreGammeType(type) {
  const t = (type || '').toLowerCase()
  if (/pes[ée]|balance|bascule/.test(t)) return 1
  if (/granul|s[ée]ch/.test(t)) return 2
  if (/m[ée]lang/.test(t)) return 3
  if (/compress|presse|compri/.test(t)) return 4
  if (/g[ée]lule|remplis|encapsul|capsul/.test(t)) return 5
  if (/pellicul|enrob|coat|drag/.test(t)) return 6
  if (/condition|blister|thermoform|uhlmann|integra|marchesini|emball|[ée]tui|fardel|encart|mise en bo/.test(t)) return 7
  return 99
}

const effectifs = ref([])
const ateliers = ref([])
const filtreAnnee = ref('')
const filtreAtelier = ref('')
const erreur = ref('')
const message = ref('')

const form = reactive({
  id: null, atelier_id: '', annee: anneeCourante, mois: new Date().getMonth() + 1,
  equipe: '', effectif: '', commentaire: ''
})
function resetForm() {
  Object.assign(form, {
    id: null, atelier_id: '', annee: anneeCourante, mois: new Date().getMonth() + 1,
    equipe: '', effectif: '', commentaire: ''
  })
}
function toNum(v) { return v === '' || v === null ? null : Number(v) }
function atelierDe(e) { return ateliers.value.find(a => a.id === e.atelier_id) || null }

async function chargerTout() {
  erreur.value = ''
  const ra = await supabase.from('ateliers').select('id, code, nom').eq('actif', true).order('code')
  if (ra.error) { erreur.value = ra.error.message; return }
  ateliers.value = ra.data
  const req = await supabase.from('equipements').select('id, nom, type').eq('actif', true).order('nom')
  if (!req.error) equipementsListe.value = req.data || []

  const re = await supabase.from('effectifs').select('*').eq('actif', true)
    .order('annee', { ascending: false }).order('mois', { ascending: false }).order('id', { ascending: false })
  if (re.error) { erreur.value = re.error.message; return }
  effectifs.value = re.data
  const ro = await supabase.from('organigramme').select('*').eq('actif', true).order('ordre')
  if (!ro.error) orgNodes.value = ro.data || []
  const rpo = await supabase.from('postes').select('nom').order('nom')
  if (!rpo.error) postes.value = rpo.data || []
}

const effectifsFiltres = computed(() => {
  return effectifs.value.filter(e =>
    (!filtreAnnee.value || e.annee === filtreAnnee.value) &&
    (!filtreAtelier.value || e.atelier_id === filtreAtelier.value)
  )
})
const totalEffectif = computed(() => effectifsFiltres.value.reduce((s, e) => s + Number(e.effectif || 0), 0))

// --- Organigramme ---
const orgNodes = ref([])
const postes = ref([])
const equipementsListe = ref([])
const equipementsFiltres = computed(() => {
  if (!orgForm.phases.length) return equipementsListe.value
  const nums = new Set(orgForm.phases.map(ph => ordreGammeType(ph)))
  return equipementsListe.value.filter(eq => nums.has(ordreGammeType(eq.type)))
})
const orgForm = reactive({ id: null, nom: '', fonction: '', diplome: '', atelier_id: '', equipe: '', note: '', parent_id: '', matricule: '', telephone: '', photo_url: '', date_naissance: '', date_recrutement: '', genre: '', contrat: '', fin_cdd: '', fin_essai: '', date_sortie: '', motif_sortie: '', phases: [], machines: [] })
const plusChamps = ref(false)
function orgReset() { Object.assign(orgForm, { id: null, nom: '', fonction: '', diplome: '', atelier_id: '', equipe: '', note: '', parent_id: '', matricule: '', telephone: '', photo_url: '', date_naissance: '', date_recrutement: '', genre: '', contrat: '', fin_cdd: '', fin_essai: '', date_sortie: '', motif_sortie: '', phases: [], machines: [] }) }
function orgAddPhase(e) { const v = e.target.value; if (v && !orgForm.phases.includes(v)) orgForm.phases.push(v); e.target.value = '' }
function orgAddMachine(e) { const v = e.target.value; if (v && !orgForm.machines.includes(v)) orgForm.machines.push(v); e.target.value = '' }
function atelierOrg(id) { const a = ateliers.value.find(x => String(x.id) === String(id)); return a ? a.code : '' }
const RANGS_ORG = ['Pharmacien de production', 'Manager', 'Responsable', 'Superviseur', 'Chef de ligne', 'Opérateur', "Agent d'hygiène"]
const FONCTIONS_SUGG = ['Manager', 'Responsable', 'Superviseur', 'Chef de ligne', 'Opérateur', "Agent d'hygiène", 'Chargé blanchisserie', 'Agent blanchisserie', "Agent d'hygiène vestiaire"]
const postesNoms = computed(() => postes.value.map(x => x.nom).filter(Boolean))
const normOrg = (t) => (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2019\u02bc']/g, "'").replace(/\s+/g, ' ').trim().replace(/ fabrication$/, '')
function rangOrg(f) { const i = RANGS_ORG.findIndex(r => normOrg(r) === normOrg(f)); return i >= 0 ? i : RANGS_ORG.length }
const responsablesPossibles = computed(() => {
  const monRang = rangOrg(orgForm.fonction)
  return orgNodes.value
    .filter(n => n.id !== orgForm.id && rangOrg(n.fonction) < monRang)
    .sort((a, b) => rangOrg(a.fonction) - rangOrg(b.fonction) || (a.nom || '').localeCompare(b.nom || ''))
})
const orgFlat = computed(() => {
  const byParent = {}
  for (const n of orgNodes.value) { const k = n.parent_id || 'root'; (byParent[k] = byParent[k] || []).push(n) }
  for (const k in byParent) byParent[k].sort((a, b) => (a.ordre || 0) - (b.ordre || 0) || a.id - b.id)
  const out = []
  function walk(key, depth) { for (const n of (byParent[key] || [])) { out.push({ ...n, depth }); walk(n.id, depth + 1) } }
  walk('root', 0)
  return out
})
const orgRacines = computed(() => orgNodes.value.filter(n => !n.parent_id).sort((a, b) => (a.ordre || 0) - (b.ordre || 0) || a.id - b.id))
// pliage + compteur (vue repliée par défaut au 1er chargement)
const orgCollapsed = reactive(new Set())
function orgToggle(id) { if (orgCollapsed.has(id)) orgCollapsed.delete(id); else orgCollapsed.add(id) }
provide('orgUI', { collapsed: orgCollapsed, toggle: orgToggle })
let orgInit = false
watch(orgNodes, () => {
  if (orgInit || !orgNodes.value.length) return
  orgInit = true
  for (const n of orgFlat.value) {
    if (n.depth >= 2 && orgNodes.value.some(x => x.parent_id === n.id)) orgCollapsed.add(n.id)
  }
})
// filtre par périmètre (garde les nœuds du périmètre + leurs ancêtres)
const orgPerimFiltre = ref('')
const tab = ref('org')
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
const partis = computed(() => orgPerimRaw.value.filter(n => estParti(n)).slice().sort((a, b) => new Date(b.date_sortie) - new Date(a.date_sortie)))
const orgRacinesAffichees = computed(() => orgNodesAffiches.value
  .filter(n => !n.parent_id || !orgNodesAffiches.value.some(x => x.id === n.parent_id))
  .sort((a, b) => (a.ordre || 0) - (b.ordre || 0) || a.id - b.id))
const persRech = ref('')
const statutFiltre = ref('tous')
const persListe = computed(() => {
  const q = normOrg(persRech.value)
  return orgPerimRaw.value.filter(n => {
    const parti = estParti(n)
    if (statutFiltre.value === 'actif' && parti) return false
    if (statutFiltre.value === 'parti' && !parti) return false
    return !q || normOrg(n.nom).indexOf(q) >= 0 || normOrg(n.fonction).indexOf(q) >= 0
  }).slice().sort((a, b) => (a.nom || '').localeCompare(b.nom || ''))
})
function nomParent(n) { if (!n.parent_id) return ''; const pp = orgNodes.value.find(x => x.id === n.parent_id); return pp ? pp.nom : '' }

const kpiOrg = computed(() => {
  const list = orgNodesAffiches.value
  let h = 0, f = 0, cdi = 0, cdd = 0, ancSum = 0, ancN = 0
  const now = new Date()
  for (const n of list) {
    const g = (n.genre || '').toLowerCase()
    if (g[0] === 'f') f++; else if (g[0] === 'h' || g[0] === 'm') h++
    const c = (n.contrat || '').toUpperCase()
    if (c.indexOf('CDI') >= 0) cdi++; else if (c.indexOf('CDD') >= 0) cdd++
    if (n.date_recrutement) {
      const dt = new Date(n.date_recrutement)
      if (!isNaN(dt)) { let m = (now.getFullYear() - dt.getFullYear()) * 12 + (now.getMonth() - dt.getMonth()); if (now.getDate() < dt.getDate()) m--; if (m >= 0) { ancSum += m; ancN++ } }
    }
  }
  return { total: list.length, h, f, cdi, cdd, ancMoyMois: ancN ? ancSum / ancN : null }
})
const pct = (n) => kpiOrg.value.total ? Math.round(n / kpiOrg.value.total * 100) + '%' : '—'
const ancMoyTxt = computed(() => { const m = kpiOrg.value.ancMoyMois; return m == null ? '—' : ((m / 12).toFixed(1).replace('.0', '').replace('.', ',') + ' ans') })
const joursAvant = (d) => { if (!d) return null; const dt = new Date(d); if (isNaN(dt)) return null; const now = new Date(); now.setHours(0, 0, 0, 0); dt.setHours(0, 0, 0, 0); return Math.round((dt - now) / 86400000) }
const fmtD = (d) => { if (!d) return ''; const dt = new Date(d); return isNaN(dt) ? d : dt.toLocaleDateString('fr-FR') }
const jLabel = (j) => j < 0 ? ('dépassé de ' + (-j) + ' j') : (j === 0 ? "aujourd'hui" : ('dans ' + j + ' j'))
const jClass = (j) => (j < 0 || j <= 15) ? 'u-rouge' : 'u-ambre'
const alertesCdd = computed(() => orgNodesAffiches.value
  .filter(n => { const c = (n.contrat || '').toUpperCase(); return c.indexOf('CDD') >= 0 && n.fin_cdd })
  .map(n => ({ id: n.id, nom: n.nom, fonction: n.fonction, fin: n.fin_cdd, j: joursAvant(n.fin_cdd) }))
  .filter(n => n.j != null && n.j <= 60)
  .sort((a, b) => a.j - b.j))
const alertesEssai = computed(() => orgNodesAffiches.value
  .filter(n => n.fin_essai)
  .map(n => ({ id: n.id, nom: n.nom, fonction: n.fonction, fin: n.fin_essai, j: joursAvant(n.fin_essai) }))
  .filter(n => n.j != null && n.j >= 0 && n.j <= 30)
  .sort((a, b) => a.j - b.j))

const AGE_BRACKETS = [[60, 200, '60 +'], [55, 59, '55-59'], [50, 54, '50-54'], [45, 49, '45-49'], [40, 44, '40-44'], [35, 39, '35-39'], [30, 34, '30-34'], [25, 29, '25-29'], [0, 24, '< 25']]
const ageDe = (d) => { if (!d) return null; const dt = new Date(d); if (isNaN(dt)) return null; const now = new Date(); let a = now.getFullYear() - dt.getFullYear(); const m = now.getMonth() - dt.getMonth(); if (m < 0 || (m === 0 && now.getDate() < dt.getDate())) a--; return (a < 0 || a > 120) ? null : a }
const nbAvecAge = computed(() => orgNodesAffiches.value.filter(n => ageDe(n.date_naissance) != null).length)
const pyramide = computed(() => AGE_BRACKETS.map(([lo, hi, label]) => {
  let h = 0, f = 0
  for (const n of orgNodesAffiches.value) {
    const a = ageDe(n.date_naissance); if (a == null || a < lo || a > hi) continue
    const g = (n.genre || '').toLowerCase()
    if (g[0] === 'f') f++; else if (g[0] === 'h' || g[0] === 'm') h++
  }
  return { label, h, f }
}))
const pyrMax = computed(() => Math.max(1, ...pyramide.value.map(b => Math.max(b.h, b.f))))
const ageMoyTxt = computed(() => { let s = 0, n = 0; for (const x of orgNodesAffiches.value) { const a = ageDe(x.date_naissance); if (a != null) { s += a; n++ } } return n ? (Math.round(s / n) + ' ans') : '—' })
// Pyramide des âges par périmètre (sélecteur propre à la carte, sans impacter le reste)
const pyrPerim = ref('')
const perimListePyr = computed(() => [...new Set(orgNodesAffiches.value.map(n => n.atelier_id).filter(Boolean))].sort())
const basePyr = computed(() => pyrPerim.value ? orgNodesAffiches.value.filter(n => n.atelier_id === pyrPerim.value) : orgNodesAffiches.value)
const pyramidePerim = computed(() => AGE_BRACKETS.map(([lo, hi, label]) => {
  let h = 0, f = 0
  for (const n of basePyr.value) { const a = ageDe(n.date_naissance); if (a == null || a < lo || a > hi) continue; const g = (n.genre || '').toLowerCase(); if (g[0] === 'f') f++; else if (g[0] === 'h' || g[0] === 'm') h++ }
  return { label, h, f }
}))
const pyrMaxPerim = computed(() => Math.max(1, ...pyramidePerim.value.map(b => Math.max(b.h, b.f))))
const nbAvecAgePerim = computed(() => basePyr.value.filter(n => ageDe(n.date_naissance) != null).length)
const ageMoyTxtPerim = computed(() => { let s = 0, n = 0; for (const x of basePyr.value) { const a = ageDe(x.date_naissance); if (a != null) { s += a; n++ } } return n ? (Math.round(s / n) + ' ans') : '—' })
const ageRetraite = ref(60)
const horizonRetraite = 5
const retraites = computed(() => {
  const now = new Date()
  return orgNodesAffiches.value.map(n => {
    const a = ageDe(n.date_naissance); if (a == null) return null
    const reste = ageRetraite.value - a
    return { id: n.id, nom: n.nom, fonction: n.fonction, age: a, reste, annee: now.getFullYear() + reste }
  }).filter(n => n && n.reste <= horizonRetraite).sort((a, b) => a.reste - b.reste)
})

// ===== Synthèse de l'ancienneté =====
const ancMoisDe = (d) => {
  if (!d) return null
  const dt = new Date(d); if (isNaN(dt)) return null
  const now = new Date()
  let m = (now.getFullYear() - dt.getFullYear()) * 12 + (now.getMonth() - dt.getMonth())
  if (now.getDate() < dt.getDate()) m--
  return m >= 0 ? m : null
}
const ancFmt = (mois) => {
  if (mois == null) return '—'
  const a = Math.floor(mois / 12), mo = mois % 12
  if (a <= 0) return (mo || 0) + ' mois'
  if (mo === 0) return a + (a > 1 ? ' ans' : ' an')
  return a + (a > 1 ? ' ans ' : ' an ') + mo + ' mois'
}
const ancData = computed(() => orgNodesAffiches.value
  .map(n => ({ n, mois: ancMoisDe(n.date_recrutement) }))
  .filter(x => x.mois != null))
const nbAvecAnc = computed(() => ancData.value.length)
const ancStats = computed(() => {
  const arr = ancData.value.map(x => x.mois).slice().sort((a, b) => a - b)
  if (!arr.length) return { moy: null, med: null, min: null, max: null }
  const moy = arr.reduce((s, v) => s + v, 0) / arr.length
  const mid = Math.floor(arr.length / 2)
  const med = arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2
  return { moy, med, min: arr[0], max: arr[arr.length - 1] }
})
const doyen = computed(() => { let b = null; for (const x of ancData.value) if (!b || x.mois > b.mois) b = x; return b })
const recrue = computed(() => { let b = null; for (const x of ancData.value) if (!b || x.mois < b.mois) b = x; return b })
const ANC_BRACKETS = [[0, 11, '< 1 an'], [12, 35, '1–3 ans'], [36, 59, '3–5 ans'], [60, 119, '5–10 ans'], [120, 179, '10–15 ans'], [180, 239, '15–20 ans'], [240, 100000, '20 ans +']]
const ancDistribution = computed(() => ANC_BRACKETS.map(([lo, hi, label]) => {
  const c = ancData.value.filter(x => x.mois >= lo && x.mois <= hi).length
  return { label, c, pct: nbAvecAnc.value ? Math.round(c / nbAvecAnc.value * 100) : 0 }
}))
const ancDistMax = computed(() => Math.max(1, ...ancDistribution.value.map(b => b.c)))
// Répartition par tranche d'ancienneté filtrable par périmètre
const ancPerim = ref('')
const perimListeAnc = computed(() => [...new Set(ancData.value.map(x => x.n.atelier_id).filter(Boolean))].sort())
const ancDataPerim = computed(() => ancPerim.value ? ancData.value.filter(x => x.n.atelier_id === ancPerim.value) : ancData.value)
const nbAvecAncPerim = computed(() => ancDataPerim.value.length)
const ancDistributionPerim = computed(() => ANC_BRACKETS.map(([lo, hi, label]) => {
  const c = ancDataPerim.value.filter(x => x.mois >= lo && x.mois <= hi).length
  return { label, c, pct: nbAvecAncPerim.value ? Math.round(c / nbAvecAncPerim.value * 100) : 0 }
}))
const ancDistMaxPerim = computed(() => Math.max(1, ...ancDistributionPerim.value.map(b => b.c)))
const ancParPerim = computed(() => {
  const map = {}
  for (const x of ancData.value) {
    const raw = x.n.atelier_id || '—', k = normOrg(raw)
    if (!map[k]) map[k] = { label: raw, sum: 0, n: 0 }
    map[k].sum += x.mois; map[k].n++
  }
  return Object.values(map).map(v => ({ label: v.label, moyMois: v.sum / v.n, n: v.n })).sort((a, b) => b.moyMois - a.moyMois)
})
const ancPerimMax = computed(() => Math.max(1, ...ancParPerim.value.map(b => b.moyMois)))
const doyens = computed(() => ancData.value.slice().sort((a, b) => b.mois - a.mois).slice(0, 5)
  .map(x => ({ id: x.n.id, nom: x.n.nom, fonction: x.n.fonction, mois: x.mois, date: x.n.date_recrutement })))

const MOIS_COURT = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc']
const mouvAnnee = ref(new Date().getFullYear())
const anneesMouv = computed(() => { const c = new Date().getFullYear(); return [c - 2, c - 1, c] })
const effectifA = (date, list) => list.filter(n => {
  if (!n.date_recrutement) return false
  const r = new Date(n.date_recrutement); if (isNaN(r) || r > date) return false
  if (n.date_sortie) { const sd = new Date(n.date_sortie); if (!isNaN(sd) && sd <= date) return false }
  return true
}).length
const mouvStats = computed(() => {
  const list = orgPerimRaw.value, y = mouvAnnee.value
  const jan1 = new Date(y, 0, 1), dec31 = new Date(y, 11, 31, 23, 59, 59)
  const finRef = (y === new Date().getFullYear()) ? new Date() : dec31
  let entrees = 0, sorties = 0
  for (const n of list) {
    if (n.date_recrutement) { const r = new Date(n.date_recrutement); if (!isNaN(r) && r.getFullYear() === y) entrees++ }
    if (n.date_sortie) { const sd = new Date(n.date_sortie); if (!isNaN(sd) && sd.getFullYear() === y) sorties++ }
  }
  const eDebut = effectifA(jan1, list), eFin = effectifA(finRef, list)
  const eMoy = (eDebut + eFin) / 2
  return { entrees, sorties, eDebut, eFin, turnover: eMoy > 0 ? (sorties / eMoy * 100) : null }
})
const fmtTurnover = computed(() => mouvStats.value.turnover == null ? '—' : (mouvStats.value.turnover.toFixed(1).replace('.', ',') + '%'))
// Mouvements (entrées / sorties / solde) par périmètre pour l'année sélectionnée
const mouvParPerim = computed(() => {
  const list = orgPerimRaw.value, y = mouvAnnee.value
  const finRef = (y === new Date().getFullYear()) ? new Date() : new Date(y, 11, 31, 23, 59, 59)
  const g = {}
  const ensure = (p) => { if (!g[p]) g[p] = { perim: p, entrees: 0, sorties: 0, eff: 0 }; return g[p] }
  for (const n of list) {
    const p = n.atelier_id || 'Non renseigné'
    if (n.date_recrutement) {
      const r = new Date(n.date_recrutement)
      if (!isNaN(r)) {
        if (r.getFullYear() === y) ensure(p).entrees++
        if (r <= finRef) { let present = true; if (n.date_sortie) { const sd = new Date(n.date_sortie); if (!isNaN(sd) && sd <= finRef) present = false } if (present) ensure(p).eff++ }
      }
    }
    if (n.date_sortie) { const sd = new Date(n.date_sortie); if (!isNaN(sd) && sd.getFullYear() === y) ensure(p).sorties++ }
  }
  const order = [...PERIMETRES]
  return Object.values(g)
    .filter(x => x.entrees || x.sorties || x.eff)
    .map(x => ({ ...x, solde: x.entrees - x.sorties }))
    .sort((a, b) => { const ia = order.indexOf(a.perim), ib = order.indexOf(b.perim); if (ia >= 0 && ib >= 0) return ia - ib; if (ia >= 0) return -1; if (ib >= 0) return 1; return a.perim.localeCompare(b.perim) })
})
const mouvPerimTot = computed(() => mouvParPerim.value.reduce((t, x) => ({ eff: t.eff + x.eff, entrees: t.entrees + x.entrees, sorties: t.sorties + x.sorties, solde: t.solde + x.solde }), { eff: 0, entrees: 0, sorties: 0, solde: 0 }))
const fmtSolde = (s) => (s > 0 ? '+' : s < 0 ? '−' : '') + Math.abs(s)

// ===== Synthèse RH filtrable par périmètre (n'impacte ni l'export PDF ni les autres cartes) =====
const synthPerim = ref('')
const perimListeSynth = computed(() => [...new Set(orgNodesAffiches.value.map(n => n.atelier_id).filter(Boolean))].sort())
const synthRH = computed(() => {
  const list = synthPerim.value ? orgNodesAffiches.value.filter(n => n.atelier_id === synthPerim.value) : orgNodesAffiches.value
  const raw = synthPerim.value ? orgPerimRaw.value.filter(n => n.atelier_id === synthPerim.value) : orgPerimRaw.value
  let h = 0, f = 0, cdi = 0, cdd = 0
  for (const n of list) {
    const g = (n.genre || '').toLowerCase()
    if (g[0] === 'f') f++; else if (g[0] === 'h' || g[0] === 'm') h++
    const c = (n.contrat || '').toUpperCase()
    if (c.indexOf('CDI') >= 0) cdi++; else if (c.indexOf('CDD') >= 0) cdd++
  }
  let aS = 0, aN = 0
  for (const x of list) { const a = ageDe(x.date_naissance); if (a != null) { aS += a; aN++ } }
  const retr = list.filter(n => { const a = ageDe(n.date_naissance); return a != null && (ageRetraite.value - a) <= horizonRetraite }).length
  const cddAl = list.filter(n => { const c = (n.contrat || '').toUpperCase(); if (c.indexOf('CDD') < 0 || !n.fin_cdd) return false; const j = joursAvant(n.fin_cdd); return j != null && j <= 60 }).length
  const ancArr = list.map(n => ancMoisDe(n.date_recrutement)).filter(m => m != null).sort((a, b) => a - b)
  let ancMoy = null, ancMed = null
  if (ancArr.length) { ancMoy = ancArr.reduce((s, v) => s + v, 0) / ancArr.length; const mid = Math.floor(ancArr.length / 2); ancMed = ancArr.length % 2 ? ancArr[mid] : (ancArr[mid - 1] + ancArr[mid]) / 2 }
  const y = mouvAnnee.value
  const jan1 = new Date(y, 0, 1), dec31 = new Date(y, 11, 31, 23, 59, 59)
  const finRef = (y === new Date().getFullYear()) ? new Date() : dec31
  let entrees = 0, sorties = 0
  for (const n of raw) {
    if (n.date_recrutement) { const r = new Date(n.date_recrutement); if (!isNaN(r) && r.getFullYear() === y) entrees++ }
    if (n.date_sortie) { const sd = new Date(n.date_sortie); if (!isNaN(sd) && sd.getFullYear() === y) sorties++ }
  }
  const eMoy = (effectifA(jan1, raw) + effectifA(finRef, raw)) / 2
  return { total: list.length, h, f, cdi, cdd, ageMoy: aN ? Math.round(aS / aN) + ' ans' : '—', retr, cddAl, ancMoy, ancMed, entrees, sorties, turnover: eMoy > 0 ? (sorties / eMoy * 100) : null }
})
const synthPct = (n) => synthRH.value.total ? Math.round(n / synthRH.value.total * 100) + '%' : '—'
const synthTurnoverTxt = computed(() => synthRH.value.turnover == null ? '—' : (synthRH.value.turnover.toFixed(1).replace('.', ',') + '%'))
const evoEffectif = computed(() => {
  const list = orgPerimRaw.value, y = mouvAnnee.value, now = new Date()
  const pts = []
  for (let m = 0; m < 12; m++) { const fin = new Date(y, m + 1, 0); if (fin > now) break; pts.push({ mois: m, n: effectifA(fin, list) }) }
  return pts
})
const evoMax = computed(() => Math.max(1, ...evoEffectif.value.map(p => p.n)))
// Entrées / sorties par mois de l'année sélectionnée (pour préciser l'évolution)
const mouvParMois = computed(() => {
  const list = orgPerimRaw.value, y = mouvAnnee.value
  const m = Array.from({ length: 12 }, (_, i) => ({ mois: i, entrees: 0, sorties: 0 }))
  for (const n of list) {
    if (n.date_recrutement) { const r = new Date(n.date_recrutement); if (!isNaN(r) && r.getFullYear() === y) m[r.getMonth()].entrees++ }
    if (n.date_sortie) { const sd = new Date(n.date_sortie); if (!isNaN(sd) && sd.getFullYear() === y) m[sd.getMonth()].sorties++ }
  }
  return m
})
// Entrées nominatives de l'année (symétrique à « partis » pour les sorties)
const entreesAnnee = computed(() => {
  const y = mouvAnnee.value
  return orgPerimRaw.value
    .filter(n => { if (!n.date_recrutement) return false; const r = new Date(n.date_recrutement); return !isNaN(r) && r.getFullYear() === y })
    .map(n => ({ id: n.id, nom: n.nom, fonction: n.fonction, contrat: n.contrat, date: n.date_recrutement }))
    .sort((a, b) => new Date(b.date) - new Date(a.date))
})

// ===== Présentations graphiques (Tableau de bord RH) =====
const CHART_PALETTE = ['#0d9488', '#6366f1', '#f59e0b', '#e11d48', '#3b82f6', '#8b5cf6', '#16a34a', '#64748b', '#0ea5e9', '#d946ef']
// Donut : offset cumulé (cercle calibré pour une circonférence de 100)
function donutSegs(items) {
  let acc = 0
  return items.filter(x => x.n > 0).map(x => { const s = { ...x, before: acc }; acc += x.pct; return s })
}
// Mixité H / F
const chartMixite = computed(() => {
  const h = kpiOrg.value.h, f = kpiOrg.value.f, t = h + f || 1
  return donutSegs([
    { label: 'Hommes', n: h, pct: Math.round(h / t * 100), color: '#3b82f6' },
    { label: 'Femmes', n: f, pct: Math.round(f / t * 100), color: '#e11d48' }
  ])
})
// Mixité H / F par périmètre (barres empilées)
const mixiteParPerim = computed(() => {
  const m = {}
  const ensure = (p) => { if (!m[p]) m[p] = { perim: p, h: 0, f: 0 }; return m[p] }
  for (const n of orgNodesAffiches.value) {
    const g = (n.genre || '').toLowerCase()
    if (g[0] === 'f') ensure(n.atelier_id || 'Non renseigné').f++
    else if (g[0] === 'h' || g[0] === 'm') ensure(n.atelier_id || 'Non renseigné').h++
  }
  const order = [...PERIMETRES]
  return Object.values(m)
    .map(x => ({ ...x, total: x.h + x.f }))
    .filter(x => x.total > 0)
    .sort((a, b) => { const ia = order.indexOf(a.perim), ib = order.indexOf(b.perim); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.perim.localeCompare(b.perim) })
})
// Répartition par type de contrat
const repartContrat = computed(() => {
  const m = {}
  for (const n of orgNodesAffiches.value) {
    const c = (n.contrat || '').toUpperCase()
    let k = 'Non renseigné'
    if (c.indexOf('CDI') >= 0) k = 'CDI'
    else if (c.indexOf('CDD') >= 0) k = 'CDD'
    else if (c.indexOf('STAG') >= 0 || c.indexOf('ANAPEC') >= 0) k = 'Stage'
    else if (c.indexOf('INTER') >= 0) k = 'Intérim'
    else if (n.contrat) k = n.contrat
    m[k] = (m[k] || 0) + 1
  }
  const tot = orgNodesAffiches.value.length || 1
  return donutSegs(Object.entries(m)
    .map(([label, n]) => ({ label, n, pct: Math.round(n / tot * 100) }))
    .sort((a, b) => b.n - a.n)
    .map((x, i) => ({ ...x, color: CHART_PALETTE[i % CHART_PALETTE.length] })))
})
// Catégorie de contrat normalisée + couleurs fixes
const CONTRAT_COULEUR = { 'CDI': '#16a34a', 'CDD': '#f59e0b', 'Stage': '#3b82f6', 'Intérim': '#8b5cf6', 'Non renseigné': '#94a3b8' }
function catContrat(contrat) {
  const c = (contrat || '').toUpperCase()
  if (c.indexOf('CDI') >= 0) return 'CDI'
  if (c.indexOf('CDD') >= 0) return 'CDD'
  if (c.indexOf('STAG') >= 0 || c.indexOf('ANAPEC') >= 0) return 'Stage'
  if (c.indexOf('INTER') >= 0) return 'Intérim'
  return contrat ? contrat : 'Non renseigné'
}
const contratCategories = computed(() => {
  const order = ['CDI', 'CDD', 'Stage', 'Intérim']
  const seen = []
  for (const n of orgNodesAffiches.value) { const k = catContrat(n.contrat); if (!seen.includes(k)) seen.push(k) }
  seen.sort((a, b) => { const ia = order.indexOf(a), ib = order.indexOf(b); return (ia < 0 ? 50 : ia) - (ib < 0 ? 50 : ib) || (a === 'Non renseigné' ? 1 : (b === 'Non renseigné' ? -1 : a.localeCompare(b))) })
  let pi = 0
  return seen.map(k => ({ label: k, color: CONTRAT_COULEUR[k] || CHART_PALETTE[(pi++) % CHART_PALETTE.length] }))
})
// Répartition par contrat, par périmètre (barres empilées)
const contratParPerim = computed(() => {
  const cats = contratCategories.value
  const m = {}
  const ensure = (p) => { if (!m[p]) { m[p] = { perim: p, total: 0, counts: {} } } return m[p] }
  for (const n of orgNodesAffiches.value) { const row = ensure(n.atelier_id || 'Non renseigné'); const k = catContrat(n.contrat); row.counts[k] = (row.counts[k] || 0) + 1; row.total++ }
  const order = [...PERIMETRES]
  return Object.values(m)
    .filter(x => x.total > 0)
    .map(x => ({ perim: x.perim, total: x.total, segs: cats.map(c => ({ label: c.label, color: c.color, n: x.counts[c.label] || 0 })).filter(s => s.n > 0) }))
    .sort((a, b) => { const ia = order.indexOf(a.perim), ib = order.indexOf(b.perim); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.perim.localeCompare(b.perim) })
})
// Effectif par atelier / périmètre
const repartAtelier = computed(() => {
  const m = {}
  for (const n of orgNodesAffiches.value) { const k = n.atelier_id || 'Non renseigné'; m[k] = (m[k] || 0) + 1 }
  return Object.entries(m).map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n).slice(0, 12)
})
const repartAtelierMax = computed(() => Math.max(1, ...repartAtelier.value.map(b => b.n)))
// Entrées / sorties par an (3 dernières années)
const mouvParAn = computed(() => {
  const list = orgPerimRaw.value
  return anneesMouv.value.map(y => {
    let e = 0, s = 0
    for (const n of list) {
      if (n.date_recrutement) { const r = new Date(n.date_recrutement); if (!isNaN(r) && r.getFullYear() === y) e++ }
      if (n.date_sortie) { const sd = new Date(n.date_sortie); if (!isNaN(sd) && sd.getFullYear() === y) s++ }
    }
    return { annee: y, entrees: e, sorties: s }
  })
})
const mouvAnMax = computed(() => Math.max(1, ...mouvParAn.value.flatMap(x => [x.entrees, x.sorties])))
// Entrées / sorties par an ET par périmètre (petits multiples) — sur tout le personnel
const mouvParAnPerim = computed(() => {
  const years = anneesMouv.value
  const perims = {}
  const ensure = (p) => { if (!perims[p]) perims[p] = years.map(y => ({ annee: y, entrees: 0, sorties: 0 })); return perims[p] }
  for (const n of orgNodes.value) {
    const p = n.atelier_id || 'Non renseigné'
    if (n.date_recrutement) { const r = new Date(n.date_recrutement); const yi = years.indexOf(r.getFullYear()); if (!isNaN(r) && yi >= 0) ensure(p)[yi].entrees++ }
    if (n.date_sortie) { const sd = new Date(n.date_sortie); const yi = years.indexOf(sd.getFullYear()); if (!isNaN(sd) && yi >= 0) ensure(p)[yi].sorties++ }
  }
  const order = [...PERIMETRES]
  return Object.keys(perims)
    .map(p => ({ perim: p, data: perims[p], total: perims[p].reduce((s, x) => s + x.entrees + x.sorties, 0) }))
    .filter(x => x.total > 0)
    .sort((a, b) => { const ia = order.indexOf(a.perim), ib = order.indexOf(b.perim); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.perim.localeCompare(b.perim) })
})
const mouvPerimMax = computed(() => Math.max(1, ...mouvParAnPerim.value.flatMap(p => p.data.flatMap(d => [d.entrees, d.sorties]))))

function exportPDF() {
  const now = new Date().toLocaleString('fr-FR')
  const filt = orgPerimFiltre.value || 'Tout le personnel'
  const pyrRows = pyramide.value.filter(b => b.h || b.f).map(b => `<tr><td>${b.label}</td><td style="text-align:right">${b.h}</td><td style="text-align:right">${b.f}</td><td style="text-align:right">${b.h + b.f}</td></tr>`).join('') || '<tr><td colspan="4" style="text-align:center;color:#94a3b8">—</td></tr>'
  const alCdd = alertesCdd.value.map(n => `<tr><td>${n.nom}</td><td>${n.fonction || ''}</td><td>${fmtD(n.fin)}</td><td>${jLabel(n.j)}</td></tr>`).join('') || '<tr><td colspan="4" style="text-align:center;color:#16a34a">Aucun</td></tr>'
  const alEss = alertesEssai.value.map(n => `<tr><td>${n.nom}</td><td>${n.fonction || ''}</td><td>${fmtD(n.fin)}</td><td>${jLabel(n.j)}</td></tr>`).join('') || '<tr><td colspan="4" style="text-align:center;color:#16a34a">Aucun</td></tr>'
  const ret = retraites.value.map(n => `<tr><td>${n.nom}</td><td>${n.fonction || ''}</td><td style="text-align:right">${n.age}</td><td style="text-align:right">${n.annee}</td></tr>`).join('') || '<tr><td colspan="4" style="text-align:center;color:#94a3b8">Aucun</td></tr>'
  const sor = partis.value.map(n => `<tr><td>${n.nom}</td><td>${n.fonction || ''}</td><td>${n.motif_sortie || ''}</td><td>${fmtD(n.date_sortie)}</td></tr>`).join('') || '<tr><td colspan="4" style="text-align:center;color:#94a3b8">Aucune</td></tr>'
  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Tableau de bord RH</title>
<style>
*{box-sizing:border-box} body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1b2733;margin:24px;font-size:11px}
h1{font-size:19px;margin:0 0 2px;color:#0d9488} .sub{color:#64748b;font-size:12px;margin:0 0 14px}
.meta{display:flex;gap:20px;flex-wrap:wrap;font-size:11px;color:#475569;border-top:2px solid #0d9488;border-bottom:1px solid #e2e8f0;padding:8px 0;margin-bottom:16px} .meta b{color:#0f172a}
.kp{display:flex;gap:10px;margin:0 0 14px;flex-wrap:wrap} .k{flex:1;min-width:88px;border:1px solid #e2e8f0;border-radius:8px;padding:8px;text-align:center} .k .v{font-size:16px;font-weight:800} .k .l{font-size:9px;text-transform:uppercase;color:#94a3b8;font-weight:700}
h2{font-size:13px;margin:16px 0 6px;border-left:4px solid #0d9488;padding-left:8px}
table{border-collapse:collapse;font-size:10px;margin-bottom:10px;width:100%}
th{background:#f0fdfa;color:#0f766e;padding:5px 6px;border:1px solid #e2e8f0;font-size:9px;text-transform:uppercase;text-align:left}
td{padding:4px 6px;border:1px solid #f1f5f9}
.foot{margin-top:18px;font-size:9px;color:#94a3b8;border-top:1px solid #e2e8f0;padding-top:8px}
@media print{body{margin:10mm}}
</style></head><body>
<h1>Tableau de bord RH</h1><p class="sub">Périmètre : ${filt}</p>
<div class="meta"><span>Effectif : <b>${kpiOrg.value.total}</b></span><span>Hommes : <b>${kpiOrg.value.h}</b></span><span>Femmes : <b>${kpiOrg.value.f}</b></span><span>CDI : <b>${kpiOrg.value.cdi}</b></span><span>CDD : <b>${kpiOrg.value.cdd}</b></span><span>Édité le <b>${now}</b></span></div>
<div class="kp"><div class="k"><div class="v">${kpiOrg.value.total}</div><div class="l">Effectif</div></div><div class="k"><div class="v">${pct(kpiOrg.value.h)}</div><div class="l">Hommes</div></div><div class="k"><div class="v">${pct(kpiOrg.value.f)}</div><div class="l">Femmes</div></div><div class="k"><div class="v">${pct(kpiOrg.value.cdi)}</div><div class="l">CDI</div></div><div class="k"><div class="v">${ageMoyTxt.value}</div><div class="l">Âge moyen</div></div><div class="k"><div class="v">${fmtTurnover.value}</div><div class="l">Turnover ${mouvAnnee.value}</div></div></div>
<h2>Mouvements ${mouvAnnee.value}</h2>
<div class="kp"><div class="k"><div class="v">${mouvStats.value.entrees}</div><div class="l">Entrées</div></div><div class="k"><div class="v">${mouvStats.value.sorties}</div><div class="l">Sorties</div></div><div class="k"><div class="v">${mouvStats.value.eDebut} &rarr; ${mouvStats.value.eFin}</div><div class="l">Effectif début &rarr; fin</div></div></div>
<h2>Pyramide des âges</h2>
<table><thead><tr><th>Tranche</th><th style="text-align:right">Hommes</th><th style="text-align:right">Femmes</th><th style="text-align:right">Total</th></tr></thead><tbody>${pyrRows}</tbody></table>
<h2>CDD à échéance (&lt; 60 j)</h2>
<table><thead><tr><th>Nom</th><th>Fonction</th><th>Fin</th><th>Échéance</th></tr></thead><tbody>${alCdd}</tbody></table>
<h2>Périodes d'essai à confirmer (&lt; 30 j)</h2>
<table><thead><tr><th>Nom</th><th>Fonction</th><th>Fin</th><th>Échéance</th></tr></thead><tbody>${alEss}</tbody></table>
<h2>Départs en retraite prévisibles (&lt; 5 ans)</h2>
<table><thead><tr><th>Nom</th><th>Fonction</th><th style="text-align:right">Âge</th><th style="text-align:right">Année</th></tr></thead><tbody>${ret}</tbody></table>
<h2>Sorties enregistrées</h2>
<table><thead><tr><th>Nom</th><th>Fonction</th><th>Motif</th><th>Date</th></tr></thead><tbody>${sor}</tbody></table>
<div class="foot">Document généré par ProdTrack — Tableau de bord RH. Le taux de formation est disponible dans le module Formation & Qualification.</div>
</body></html>`
  const w = window.open('', '_blank')
  if (!w) { erreur.value = 'Autorise les pop-ups pour exporter en PDF.'; return }
  w.document.write(html); w.document.close(); w.focus()
  setTimeout(() => { try { w.print() } catch (e) {} }, 350)
}

async function orgEnregistrer() {
  erreur.value = ''
  if (!orgForm.nom.trim()) { erreur.value = 'Le nom du poste est requis.'; return }
  const payload = { nom: orgForm.nom.trim(), fonction: orgForm.fonction || null, diplome: orgForm.diplome || null, atelier_id: orgForm.atelier_id || null, equipe: orgForm.equipe || null, note: orgForm.note || null, parent_id: orgForm.parent_id || null, matricule: orgForm.matricule || null, telephone: orgForm.telephone || null, photo_url: orgForm.photo_url || null, date_naissance: orgForm.date_naissance || null, date_recrutement: orgForm.date_recrutement || null, genre: orgForm.genre || null, contrat: orgForm.contrat || null, fin_cdd: orgForm.fin_cdd || null, fin_essai: orgForm.fin_essai || null, date_sortie: orgForm.date_sortie || null, motif_sortie: orgForm.motif_sortie || null, equipement: orgForm.phases.length ? orgForm.phases.join(', ') : null, machine: orgForm.machines.length ? orgForm.machines.join(', ') : null }
  const faireMaj = (pl) => orgForm.id ? supabase.from('organigramme').update(pl).eq('id', orgForm.id) : supabase.from('organigramme').insert(pl)
  let r = await faireMaj(payload)
  // Repli si la colonne diplome n'existe pas encore dans la table organigramme
  if (r.error && /diplome/.test(r.error.message || '')) {
    const { diplome, ...sansDiplome } = payload
    r = await faireMaj(sansDiplome)
    if (!r.error) { erreur.value = 'Enregistré, mais le diplôme n\'a pas pu être sauvegardé : ajoutez la colonne « diplome » (text) à la table organigramme dans Supabase.'; orgReset(); await chargerTout(); return }
  }
  if (r.error) { erreur.value = r.error.message; return }
  message.value = orgForm.id ? 'Poste mis a jour.' : 'Poste ajoute.'
  orgReset(); await chargerTout()
}

// --- Import liste -> organigramme ---
const impTexte = ref('')
const impRemplacer = ref(false)
const impActifsSeuls = ref(true)
const impOuvert = ref(false)
const impBusy = ref(false)
const impApercu = ref(null)
function impDate(v) {
  if (v == null || v === '') return ''
  const s = String(v).trim(); if (!s) return ''
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10)
  let m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/)
  if (m) { let y = m[3]; if (y.length === 2) y = '20' + y; return y + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[1]).padStart(2, '0') }
  if (/^\d{4,6}$/.test(s)) { const n = parseInt(s, 10); const dt = new Date(Date.UTC(1899, 11, 30) + n * 86400000); if (!isNaN(dt)) return dt.toISOString().slice(0, 10) }
  const dt = new Date(s); if (!isNaN(dt)) return dt.toISOString().slice(0, 10)
  return ''
}
function impColonne(h) { for (let a = 1; a < arguments.length; a++) { const i = h.indexOf(normOrg(arguments[a])); if (i >= 0) return i } return -1 }
function impParse() {
  const lignes = [], erreurs = []
  const raw = impTexte.value.split(/\r?\n/).filter(l => l.trim())
  if (!raw.length) return { lignes, racines: 0, orphelins: 0, ignores: 0, erreurs: ['Liste vide.'], mode: '' }
  const sep = raw[0].indexOf('\t') >= 0 ? '\t' : (raw[0].indexOf(';') >= 0 ? ';' : ',')
  const rows = raw.map(l => l.split(sep).map(c => c.trim()))
  const h = rows[0].map(c => normOrg(c))
  const ci = {
    nom: impColonne(h, 'nom prenom', 'nom et prenom', 'nom', 'name'),
    superieur: impColonne(h, 'responsable 1', 'responsable', 'superieur', 'manager', 'n+1', 'responsable hierarchique'),
    fonction: impColonne(h, 'fonction', 'poste', 'intitule poste', 'emploi'),
    diplome: impColonne(h, 'diplome', 'diplôme', 'niveau', 'niveau etude', 'niveau d etude', 'formation initiale', 'qualification'),
    perimetre: impColonne(h, 'departement', 'pole', 'perimetre', 'atelier', 'service', 'unite'),
    equipe: impColonne(h, 'equipe', 'shift'),
    matricule: impColonne(h, 'matricule', 'mle', 'num matricule'),
    contrat: impColonne(h, 'type contrat', 'contrat', 'type de contrat'),
    genre: impColonne(h, 'sexe', 'genre'),
    telephone: impColonne(h, 'telephone', 'tel', 'tel pro', 'mobile'),
    recrutement: impColonne(h, 'date debut', 'date recrutement', 'date embauche', 'date d embauche'),
    naissance: impColonne(h, 'date naissance', 'naissance', 'date de naissance'),
    motif: impColonne(h, 'raison de depart', 'raison depart', 'motif', 'motif depart', 'motif de depart'),
    sortie: impColonne(h, 'date fin', 'date sortie', 'date depart', 'date de depart'),
    essai: impColonne(h, 'date fin periode essai', 'fin periode essai', 'fin essai', 'fin periode d essai'),
    actif: impColonne(h, 'actif', 'statut', 'etat')
  }
  const parEntete = ci.nom >= 0
  let data, mode
  if (parEntete) { data = rows.slice(1); mode = 'entete' }
  else {
    mode = 'position'
    const h0 = h[0]
    data = (h0 === 'nom' || h0 === 'name' || h.indexOf('fonction') >= 0 || h.indexOf('superieur') >= 0) ? rows.slice(1) : rows
    ci.nom = 0; ci.fonction = 1; ci.superieur = 2; ci.perimetre = 3; ci.equipe = 4
    ci.matricule = ci.contrat = ci.genre = ci.telephone = ci.recrutement = ci.naissance = ci.motif = ci.sortie = ci.essai = ci.actif = -1
  }
  const val = (r, i) => (i >= 0 && i < r.length) ? (r[i] || '').trim() : ''
  const estFaux = (s) => { const n = normOrg(s); return n === 'false' || n === 'faux' || n === 'non' || n === '0' || n === 'inactif' }
  let ignores = 0
  for (const r of data) {
    const nom = val(r, ci.nom); if (!nom) continue
    const sortieRaw = impDate(val(r, ci.sortie))
    const actifTxt = val(r, ci.actif)
    const inactif = (ci.actif >= 0 && actifTxt && estFaux(actifTxt)) || (!!sortieRaw && new Date(sortieRaw) <= new Date())
    if (impActifsSeuls.value && inactif) { ignores++; continue }
    let genre = ''; const g = normOrg(val(r, ci.genre))
    if (g === 'm' || g === 'masculin' || g === 'homme' || g === 'h') genre = 'Homme'
    else if (g === 'f' || g === 'feminin' || g === 'femme') genre = 'Femme'
    const ctRaw = val(r, ci.contrat).toUpperCase()
    const contrat = ctRaw.indexOf('CDI') >= 0 ? 'CDI' : (ctRaw.indexOf('CDD') >= 0 ? 'CDD' : '')
    lignes.push({
      nom, fonction: val(r, ci.fonction), diplome: ci.diplome >= 0 ? val(r, ci.diplome) : '', superieur: val(r, ci.superieur),
      perimetre: val(r, ci.perimetre), equipe: val(r, ci.equipe),
      matricule: val(r, ci.matricule), contrat, genre, telephone: val(r, ci.telephone),
      date_recrutement: impDate(val(r, ci.recrutement)), date_naissance: impDate(val(r, ci.naissance)),
      motif_sortie: val(r, ci.motif), date_sortie: sortieRaw, fin_essai: impDate(val(r, ci.essai)),
      inactif, supIntrouvable: false
    })
  }
  const noms = new Set()
  if (!impRemplacer.value) for (const n of orgNodes.value) noms.add(normOrg(n.nom))
  for (const l of lignes) noms.add(normOrg(l.nom))
  let racines = 0, orphelins = 0
  for (const l of lignes) {
    if (!l.superieur) { racines++; continue }
    if (!noms.has(normOrg(l.superieur))) { l.supIntrouvable = true; orphelins++; racines++ }
  }
  const vus = new Set(), dups = new Set()
  for (const l of lignes) { const k = normOrg(l.nom); if (vus.has(k)) dups.add(l.nom); vus.add(k) }
  if (dups.size) erreurs.push(dups.size + ' doublon(s) : ' + [...dups].slice(0, 3).join(', '))
  return { lignes, racines, orphelins, ignores, erreurs, mode }
}
function impPreview() { impApercu.value = impParse() }
async function impImporter() {
  erreur.value = ''; message.value = ''
  const ap = impParse()
  if (!ap.lignes.length) { erreur.value = (ap.erreurs[0] || 'Rien a importer.'); return }
  if (impRemplacer.value && !confirm('Remplacer tout l\'organigramme (' + orgNodes.value.length + ' postes) par cette liste ?')) return
  impBusy.value = true
  try {
    if (impRemplacer.value) {
      const rd = await supabase.from('organigramme').update({ actif: false }).eq('actif', true)
      if (rd.error) { erreur.value = rd.error.message; impBusy.value = false; return }
    }
    const payloads = ap.lignes.map((l, i) => ({
      nom: l.nom, fonction: l.fonction || null, diplome: l.diplome || null,
      atelier_id: (PERIMETRES.find(pe => normOrg(pe) === normOrg(l.perimetre)) || l.perimetre) || null,
      equipe: l.equipe || null, matricule: l.matricule || null, telephone: l.telephone || null,
      contrat: l.contrat || null, genre: l.genre || null,
      date_recrutement: l.date_recrutement || null, date_naissance: l.date_naissance || null,
      fin_essai: l.fin_essai || null, date_sortie: l.date_sortie || null, motif_sortie: l.motif_sortie || null,
      ordre: i
    }))
    let ins = await supabase.from('organigramme').insert(payloads).select('id, nom')
    // Repli si la colonne diplome n'existe pas encore : on importe sans le diplôme
    if (ins.error && /diplome/.test(ins.error.message || '')) {
      ins = await supabase.from('organigramme').insert(payloads.map(({ diplome, ...p }) => p)).select('id, nom')
    }
    if (ins.error) { erreur.value = ins.error.message; impBusy.value = false; return }
    const inseres = (ins.data || []).slice().sort((a, b) => a.id - b.id)
    const nomId = new Map()
    if (!impRemplacer.value) for (const n of orgNodes.value) { const k = normOrg(n.nom); if (!nomId.has(k)) nomId.set(k, n.id) }
    for (const n of inseres) { const k = normOrg(n.nom); if (!nomId.has(k)) nomId.set(k, n.id) }
    const maj = []
    ap.lignes.forEach((l, i) => {
      const self = inseres[i]; if (!self || !l.superieur) return
      const pid = nomId.get(normOrg(l.superieur))
      if (pid && pid !== self.id) maj.push(supabase.from('organigramme').update({ parent_id: pid }).eq('id', self.id))
    })
    if (maj.length) { const res = await Promise.all(maj); const er = res.find(r => r.error); if (er) { erreur.value = er.error.message; impBusy.value = false; return } }
    message.value = inseres.length + ' poste(s) importe(s)' + (ap.ignores ? (' - ' + ap.ignores + ' inactif(s) ignore(s)') : '') + '.'
    impTexte.value = ''; impApercu.value = null; impOuvert.value = false
    await chargerTout()
  } catch (e) { erreur.value = 'Erreur import : ' + (e.message || e) }
  impBusy.value = false
}
let xlsxPromise = null
function chargerXLSX() {
  if (window.XLSX) return Promise.resolve(window.XLSX)
  if (xlsxPromise) return xlsxPromise
  xlsxPromise = new Promise((resolve, reject) => {
    const sc = document.createElement('script')
    sc.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js'
    sc.onload = () => resolve(window.XLSX)
    sc.onerror = () => reject(new Error('Echec du chargement du lecteur Excel. Enregistre le fichier en CSV et reessaie.'))
    document.head.appendChild(sc)
  })
  return xlsxPromise
}
async function impFichier(e) {
  const f = e.target.files && e.target.files[0]
  if (!f) return
  erreur.value = ''; message.value = ''
  const nom = f.name.toLowerCase()
  try {
    if (nom.endsWith('.csv') || nom.endsWith('.txt') || nom.endsWith('.tsv')) {
      impTexte.value = await f.text()
    } else if (nom.endsWith('.xlsx') || nom.endsWith('.xls')) {
      const XLSX = await chargerXLSX()
      const buf = await f.arrayBuffer()
      const wb = XLSX.read(buf, { type: 'array', cellDates: true })
      const ws = wb.Sheets[wb.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false, defval: '', raw: true })
      impTexte.value = rows.map(r => r.map(c => (c instanceof Date) ? c.toISOString().slice(0, 10) : String(c == null ? '' : c)).join('\t')).join('\n')
    } else {
      erreur.value = 'Format non reconnu. Utilise .xlsx, .xls ou .csv.'; e.target.value = ''; return
    }
    impOuvert.value = true
    impApercu.value = impParse()
    message.value = 'Fichier charge : ' + f.name + '. Verifie l\'apercu puis clique Importer.'
  } catch (err) {
    erreur.value = err.message || ('Erreur lecture fichier : ' + err)
  }
  e.target.value = ''
}

function orgModifier(n) { Object.assign(orgForm, { id: n.id, nom: n.nom, fonction: n.fonction || '', diplome: n.diplome || '', atelier_id: n.atelier_id || '', equipe: n.equipe || '', note: n.note || '', parent_id: n.parent_id || '', matricule: n.matricule || '', telephone: n.telephone || '', photo_url: n.photo_url || '', date_naissance: n.date_naissance || '', date_recrutement: n.date_recrutement || '', genre: n.genre || '', contrat: n.contrat || '', fin_cdd: n.fin_cdd || '', fin_essai: n.fin_essai || '', date_sortie: n.date_sortie || '', motif_sortie: n.motif_sortie || '', phases: (n.equipement || '').split(',').map(x => x.trim()).filter(Boolean), machines: (n.machine || '').split(',').map(x => x.trim()).filter(Boolean) }) }
async function orgSupprimer(n) {
  if (!confirm('Supprimer le poste ' + n.nom + ' ? Ses subordonnes remonteront d un niveau.')) return
  await supabase.from('organigramme').update({ parent_id: n.parent_id || null }).eq('parent_id', n.id)
  const r = await supabase.from('organigramme').update({ actif: false }).eq('id', n.id)
  if (r.error) { erreur.value = r.error.message; return }
  await chargerTout()
}

async function enregistrer() {
  erreur.value = ''
  message.value = ''
  if (!form.atelier_id) { erreur.value = 'Choisis un atelier.'; return }
  if (form.effectif === '' || form.effectif === null) { erreur.value = 'Saisis un effectif.'; return }
  const payload = {
    atelier_id: form.atelier_id,
    annee: Number(form.annee),
    mois: form.mois ? Number(form.mois) : null,
    equipe: form.equipe.trim() || null,
    effectif: toNum(form.effectif),
    commentaire: form.commentaire.trim() || null
  }
  const res = form.id
    ? await supabase.from('effectifs').update(payload).eq('id', form.id)
    : await supabase.from('effectifs').insert(payload)
  if (res.error) { erreur.value = res.error.message; return }
  message.value = form.id ? 'Effectif mis à jour.' : 'Effectif enregistré.'
  resetForm()
  await chargerTout()
}
function modifier(e) {
  Object.assign(form, {
    id: e.id, atelier_id: e.atelier_id || '', annee: e.annee, mois: e.mois || '',
    equipe: e.equipe || '', effectif: e.effectif ?? '', commentaire: e.commentaire || ''
  })
}
async function desactiver(e) {
  if (!confirm('Supprimer cette ligne d\'effectif ?')) return
  erreur.value = ''
  const res = await supabase.from('effectifs').update({ actif: false }).eq('id', e.id)
  if (res.error) { erreur.value = res.error.message; return }
  await chargerTout()
}

function periode(e) { return (e.mois ? MOIS[e.mois - 1] + ' ' : '') + e.annee }
function fmt(n) { return n == null ? '—' : Number(n).toLocaleString('fr-FR') }

function telechargerCSV(nom, entetes, lignes) {
  const esc = (c) => { const s = c == null ? '' : String(c); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s }
  const csv = [entetes, ...lignes].map(r => r.map(esc).join(';')).join('\n')
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = nom; a.click()
}
function exporterCSV() {
  const entetes = ['Atelier', 'Nom atelier', 'Période', 'Équipe', 'Effectif']
  const lignes = effectifsFiltres.value.map(e => {
    const a = atelierDe(e)
    return [a ? a.code : '', a ? a.nom : '', periode(e), e.equipe || '', e.effectif ?? '']
  })
  telechargerCSV('effectifs.csv', entetes, lignes)
}

onMounted(chargerTout)
</script>

<template>
  <div class="ef-page">
    <PageHeader title="Effectifs" tone="teal"
      subtitle="Suivi des effectifs par atelier, par mois et par équipe." />

    <p v-if="erreur" class="alert">{{ erreur }}</p>
    <p v-if="message" class="ok">{{ message }}</p>

    <div v-if="!ateliers.length" class="empty-card">
      Aucun atelier. Va d'abord dans <strong>Référentiels</strong> créer tes ateliers — il en faut pour saisir des effectifs.
    </div>

    <template v-else>
      <div class="rh-tabs">
        <button :class="{ on: tab === 'org' }" @click="tab = 'org'">Personnel</button>
        <button :class="{ on: tab === 'demo' }" @click="tab = 'demo'">Démographie</button>
        <button :class="{ on: tab === 'anc' }" @click="tab = 'anc'">Ancienneté</button>
        <button :class="{ on: tab === 'contrats' }" @click="tab = 'contrats'">Contrats<span v-if="alertesCdd.length + alertesEssai.length" class="tb">{{ alertesCdd.length + alertesEssai.length }}</span></button>
        <button :class="{ on: tab === 'mouv' }" @click="tab = 'mouv'">Mouvements</button>
        <button :class="{ on: tab === 'dash' }" @click="tab = 'dash'">Tableau de bord RH</button>
      </div>

      <div v-if="tab === 'dash'">
      <div class="kpi-grid">
        <div class="kpi"><div class="kpi-top"><span class="kpi-ic" :style="TINTS.indigo"><svg viewBox="0 0 24 24" v-html="ICONS.users"></svg></span><div class="kpi-val accent">{{ kpiOrg.total }}</div></div><div class="kpi-lbl">Effectif total</div></div>
        <div class="kpi"><div class="kpi-top"><span class="kpi-ic" :style="{ ...TINTS.blue, fontSize: '16px', fontWeight: '900' }">♂</span><div class="kpi-val">{{ kpiOrg.h }}</div></div><div class="kpi-lbl">Hommes · {{ pct(kpiOrg.h) }}</div></div>
        <div class="kpi"><div class="kpi-top"><span class="kpi-ic" :style="{ ...TINTS.rose, fontSize: '16px', fontWeight: '900' }">♀</span><div class="kpi-val">{{ kpiOrg.f }}</div></div><div class="kpi-lbl">Femmes · {{ pct(kpiOrg.f) }}</div></div>
        <div class="kpi"><div class="kpi-top"><span class="kpi-ic" :style="TINTS.green"><svg viewBox="0 0 24 24" v-html="ICONS.check"></svg></span><div class="kpi-val">{{ kpiOrg.cdi }}</div></div><div class="kpi-lbl">CDI · {{ pct(kpiOrg.cdi) }}</div></div>
        <div class="kpi"><div class="kpi-top"><span class="kpi-ic" :style="TINTS.amber"><svg viewBox="0 0 24 24" v-html="ICONS.clock"></svg></span><div class="kpi-val">{{ kpiOrg.cdd }}</div></div><div class="kpi-lbl">CDD · {{ pct(kpiOrg.cdd) }}</div></div>
        <div class="kpi"><div class="kpi-top"><span class="kpi-ic" :style="TINTS.teal"><svg viewBox="0 0 24 24" v-html="ICONS.hourglass"></svg></span><div class="kpi-val">{{ ancMoyTxt }}</div></div><div class="kpi-lbl">Ancienneté moyenne</div></div>
      </div>

      <div class="dash-head">
        <h2 class="card-title">Synthèse RH</h2>
        <div class="dash-head-r">
          <select v-model="synthPerim" class="synth-perim" title="Filtrer la synthèse par périmètre">
            <option value="">Tous les périmètres</option>
            <option v-for="p in perimListeSynth" :key="p" :value="p">{{ p }}</option>
          </select>
          <button class="btn-pdf" @click="exportPDF">⬇ Export PDF</button>
        </div>
      </div>
      <p v-if="synthPerim" class="synth-filtre-note">Synthèse filtrée · <b>{{ synthPerim }}</b> · {{ synthRH.total }} personne(s)</p>
      <div class="dash-grid">
        <div class="dash-card" @click="tab = 'demo'">
          <div class="dc-t">Mixité</div>
          <div class="dc-bar"><div class="dc-seg h" :style="{ width: (synthRH.total ? synthRH.h / synthRH.total * 100 : 0) + '%' }"></div><div class="dc-seg f" :style="{ width: (synthRH.total ? synthRH.f / synthRH.total * 100 : 0) + '%' }"></div></div>
          <div class="dc-sub">{{ synthRH.h }} H · {{ synthRH.f }} F</div>
        </div>
        <div class="dash-card" @click="tab = 'contrats'">
          <div class="dc-t">Contrats</div>
          <div class="dc-big">{{ synthPct(synthRH.cdi) }} CDI</div>
          <div class="dc-sub"><span v-if="synthRH.cddAl" class="dc-warn">⚠ {{ synthRH.cddAl }} CDD à échéance</span><span v-else>{{ synthRH.cdd }} CDD · aucune alerte</span></div>
        </div>
        <div class="dash-card" @click="tab = 'demo'">
          <div class="dc-t">Âge</div>
          <div class="dc-big">{{ synthRH.ageMoy }}</div>
          <div class="dc-sub">{{ synthRH.retr }} départ(s) retraite &lt; 5 ans</div>
        </div>
        <div class="dash-card" @click="tab = 'anc'">
          <div class="dc-t">Ancienneté</div>
          <div class="dc-big">{{ synthRH.ancMoy != null ? ancFmt(Math.round(synthRH.ancMoy)) : '—' }}</div>
          <div class="dc-sub">médiane {{ synthRH.ancMed != null ? ancFmt(Math.round(synthRH.ancMed)) : '—' }}</div>
        </div>
        <div class="dash-card" @click="tab = 'mouv'">
          <div class="dc-t">Turnover {{ mouvAnnee }}</div>
          <div class="dc-big">{{ synthTurnoverTxt }}</div>
          <div class="dc-sub">{{ synthRH.entrees }} entrées · {{ synthRH.sorties }} sorties</div>
        </div>
        <a class="dash-card dc-link" href="#/formations-matrice">
          <div class="dc-t">Formation</div>
          <div class="dc-big">Matrice →</div>
          <div class="dc-sub">Voir le taux de formation</div>
        </a>
      </div>

      <section class="card charts-card">
        <h2 class="card-title">Présentations graphiques</h2>
        <div class="charts-grid">
          <div class="chart-box">
            <div class="chart-t">Mixité H / F par périmètre</div>
            <div class="mixp-list">
              <div v-for="p in mixiteParPerim" :key="p.perim" class="mixp-row">
                <div class="mixp-top">
                  <span class="mixp-lbl" :title="p.perim">{{ p.perim }}</span>
                  <span class="mixp-cnt"><b class="mx-h">{{ p.h }} H</b> · <b class="mx-f">{{ p.f }} F</b></span>
                </div>
                <div class="mixp-bar">
                  <div class="mixp-h" :style="{ width: (p.h / p.total * 100) + '%' }" :title="p.h + ' hommes'"></div>
                  <div class="mixp-f" :style="{ width: (p.f / p.total * 100) + '%' }" :title="p.f + ' femmes'"></div>
                </div>
              </div>
              <div v-if="!mixiteParPerim.length" class="empty-sm">Genre non renseigné sur le personnel.</div>
            </div>
            <div class="chart-leg-row"><span class="leg-dot" style="background:#3b82f6"></span>Hommes<span class="leg-dot" style="background:#e11d48;margin-left:10px"></span>Femmes</div>
          </div>

          <div class="chart-box">
            <div class="chart-t">Répartition par contrat par périmètre</div>
            <div class="mixp-list">
              <div v-for="p in contratParPerim" :key="p.perim" class="mixp-row">
                <div class="mixp-top">
                  <span class="mixp-lbl" :title="p.perim">{{ p.perim }}</span>
                  <span class="mixp-cnt">{{ p.total }} pers.</span>
                </div>
                <div class="mixp-bar">
                  <div v-for="s in p.segs" :key="s.label" :style="{ width: (s.n / p.total * 100) + '%', background: s.color }" :title="s.label + ' : ' + s.n"></div>
                </div>
              </div>
              <div v-if="!contratParPerim.length" class="empty-sm">Type de contrat non renseigné.</div>
            </div>
            <div class="chart-leg-row cat-leg">
              <span v-for="c in contratCategories" :key="c.label" class="leg-inline"><span class="leg-dot" :style="{ background: c.color }"></span>{{ c.label }}</span>
            </div>
          </div>

          <div class="chart-box wide">
            <div class="chart-t">Effectif par atelier</div>
            <div class="hbars">
              <div v-for="b in repartAtelier" :key="b.label" class="hbar-row">
                <span class="hbar-lbl" :title="b.label">{{ b.label }}</span>
                <span class="hbar-track"><span class="hbar-fill" :style="{ width: (b.n / repartAtelierMax * 100) + '%' }"></span></span>
                <span class="hbar-val">{{ b.n }}</span>
              </div>
              <div v-if="!repartAtelier.length" class="empty-sm">Renseigne l'atelier / périmètre du personnel.</div>
            </div>
          </div>

          <div class="mouv-row">
          <div class="chart-box mouv-global">
            <div class="chart-t">Entrées / sorties par an</div>
            <div class="grp-bars">
              <div v-for="a in mouvParAn" :key="a.annee" class="grp-col">
                <div class="grp-pair">
                  <div class="grp-b in" :style="{ height: Math.max(2, a.entrees / mouvAnMax * 108) + 'px' }" :title="a.entrees + ' entrées'"><span class="grp-v">{{ a.entrees }}</span></div>
                  <div class="grp-b out" :style="{ height: Math.max(2, a.sorties / mouvAnMax * 108) + 'px' }" :title="a.sorties + ' sorties'"><span class="grp-v">{{ a.sorties }}</span></div>
                </div>
                <div class="grp-lbl">{{ a.annee }}</div>
              </div>
            </div>
            <div class="chart-leg-row"><span class="leg-dot" style="background:#16a34a"></span>Entrées<span class="leg-dot" style="background:#dc2626;margin-left:10px"></span>Sorties</div>
          </div>

          <div class="chart-box mouv-perim">
            <div class="chart-t">Entrées / sorties par an, par périmètre</div>
            <div class="sm-mult">
              <div v-for="p in mouvParAnPerim" :key="p.perim" class="sm-box">
                <div class="sm-title" :title="p.perim">{{ p.perim }}</div>
                <div class="grp-bars sm">
                  <div v-for="a in p.data" :key="a.annee" class="grp-col">
                    <div class="grp-pair">
                      <div class="grp-b in" :style="{ height: Math.max(2, a.entrees / mouvPerimMax * 76) + 'px' }" :title="a.entrees + ' entrées en ' + a.annee"><span class="grp-v">{{ a.entrees }}</span></div>
                      <div class="grp-b out" :style="{ height: Math.max(2, a.sorties / mouvPerimMax * 76) + 'px' }" :title="a.sorties + ' sorties en ' + a.annee"><span class="grp-v">{{ a.sorties }}</span></div>
                    </div>
                    <div class="grp-lbl">{{ a.annee }}</div>
                  </div>
                </div>
              </div>
              <div v-if="!mouvParAnPerim.length" class="empty-sm">Renseigne le périmètre et les dates de recrutement / sortie du personnel.</div>
            </div>
            <div class="chart-leg-row"><span class="leg-dot" style="background:#16a34a"></span>Entrées<span class="leg-dot" style="background:#dc2626;margin-left:10px"></span>Sorties</div>
          </div>
          </div>
        </div>
      </section>
      </div>

      <div v-if="tab === 'contrats'">
      <section class="card alert-contrats" v-if="alertesCdd.length || alertesEssai.length">
        <h2 class="card-title">⚠ Alertes contrats</h2>
        <div class="alert-cols">
          <div v-if="alertesCdd.length" class="alert-col">
            <div class="alert-h">CDD à échéance · {{ alertesCdd.length }}</div>
            <div v-for="n in alertesCdd" :key="n.id" class="alert-row">
              <span class="ar-nom">{{ n.nom }}</span>
              <span class="ar-fct" v-if="n.fonction">· {{ n.fonction }}</span>
              <span class="ar-date">{{ fmtD(n.fin) }}</span>
              <span class="ar-badge" :class="jClass(n.j)">{{ jLabel(n.j) }}</span>
            </div>
          </div>
          <div v-if="alertesEssai.length" class="alert-col">
            <div class="alert-h">Périodes d'essai à confirmer · {{ alertesEssai.length }}</div>
            <div v-for="n in alertesEssai" :key="n.id" class="alert-row">
              <span class="ar-nom">{{ n.nom }}</span>
              <span class="ar-fct" v-if="n.fonction">· {{ n.fonction }}</span>
              <span class="ar-date">{{ fmtD(n.fin) }}</span>
              <span class="ar-badge" :class="jClass(n.j)">{{ jLabel(n.j) }}</span>
            </div>
          </div>
        </div>
      </section>
      <div v-if="!alertesCdd.length && !alertesEssai.length" class="empty-sm">Aucune alerte contrat pour l'instant 🎉 — les CDD à échéance (&lt; 60 j) et les périodes d'essai à confirmer (&lt; 30 j) s'afficheront ici.</div>
      </div>

      <div v-if="tab === 'demo'">
      <section class="card" v-if="nbAvecAge">
        <div class="card-head">
          <h2 class="card-title">Pyramide des âges</h2>
          <span class="count">Âge moyen · {{ ageMoyTxtPerim }}</span>
          <label class="ret-age pyr-perim">Périmètre
            <select v-model="pyrPerim"><option value="">Tous</option><option v-for="p in perimListePyr" :key="p" :value="p">{{ p }}</option></select>
          </label>
        </div>
        <div v-if="!nbAvecAgePerim" class="empty-sm">Aucune date de naissance renseignée pour ce périmètre.</div>
        <template v-else>
          <div class="pyr">
            <div v-for="b in pyramidePerim" :key="b.label" class="pyr-row">
              <div class="pyr-h"><span class="pyr-n">{{ b.h || '' }}</span><div class="pyr-bar hb" :style="{ width: (b.h / pyrMaxPerim * 100) + '%' }"></div></div>
              <div class="pyr-lbl">{{ b.label }}</div>
              <div class="pyr-f"><div class="pyr-bar fb" :style="{ width: (b.f / pyrMaxPerim * 100) + '%' }"></div><span class="pyr-n">{{ b.f || '' }}</span></div>
            </div>
          </div>
          <div class="pyr-leg"><span class="pl-h">♂ Hommes</span><span class="pl-f">♀ Femmes</span><span v-if="pyrPerim" class="pl-p">· {{ pyrPerim }} ({{ nbAvecAgePerim }} pers.)</span></div>
        </template>
      </section>

      <section class="card" v-if="nbAvecAge">
        <div class="card-head"><h2 class="card-title">Départs en retraite prévisibles</h2><span class="count">{{ retraites.length }}</span><label class="ret-age">Âge de départ<input v-model.number="ageRetraite" type="number" min="50" max="70" /></label></div>
        <div v-if="!retraites.length" class="empty-sm">Aucun départ prévu dans les {{ horizonRetraite }} ans.</div>
        <div v-else class="ret-list">
          <div v-for="n in retraites" :key="n.id" class="ret-row">
            <span class="rr-nom">{{ n.nom }}</span>
            <span class="rr-fct" v-if="n.fonction">· {{ n.fonction }}</span>
            <span class="rr-age">{{ n.age }} ans</span>
            <span class="rr-an">→ {{ n.annee }}</span>
            <span class="rr-badge" :class="n.reste <= 1 ? 'u-rouge' : 'u-ambre'">{{ n.reste <= 0 ? 'éligible' : ('dans ' + n.reste + ' an' + (n.reste > 1 ? 's' : '')) }}</span>
          </div>
        </div>
      </section>
      <div v-if="!nbAvecAge" class="empty-sm">Renseigne les dates de naissance pour afficher la pyramide des âges et les départs en retraite.</div>
      </div>

      <div v-if="tab === 'anc'">
      <div v-if="!nbAvecAnc" class="empty-sm">Renseigne les dates de recrutement du personnel pour afficher la synthèse de l'ancienneté.</div>
      <template v-else>
      <div class="kpi-grid">
        <div class="kpi"><div class="kpi-top"><span class="kpi-ic" :style="TINTS.teal"><svg viewBox="0 0 24 24" v-html="ICONS.hourglass"></svg></span><div class="kpi-val accent">{{ ancFmt(Math.round(ancStats.moy)) }}</div></div><div class="kpi-lbl">Ancienneté moyenne</div></div>
        <div class="kpi"><div class="kpi-top"><span class="kpi-ic" :style="TINTS.indigo"><svg viewBox="0 0 24 24" v-html="ICONS.hourglass"></svg></span><div class="kpi-val">{{ ancFmt(Math.round(ancStats.med)) }}</div></div><div class="kpi-lbl">Ancienneté médiane</div></div>
        <div class="kpi"><div class="kpi-top"><span class="kpi-ic" :style="TINTS.amber"><svg viewBox="0 0 24 24" v-html="ICONS.users"></svg></span><div class="kpi-val">{{ nbAvecAnc }}</div></div><div class="kpi-lbl">Effectif avec date connue</div></div>
        <div class="kpi" v-if="doyen"><div class="kpi-top"><span class="kpi-ic" :style="TINTS.green"><svg viewBox="0 0 24 24" v-html="ICONS.check"></svg></span><div class="kpi-val" style="font-size:15px">{{ ancFmt(doyen.mois) }}</div></div><div class="kpi-lbl">Doyen · {{ doyen.n.nom }}</div></div>
        <div class="kpi" v-if="recrue"><div class="kpi-top"><span class="kpi-ic" :style="TINTS.rose"><svg viewBox="0 0 24 24" v-html="ICONS.clock"></svg></span><div class="kpi-val" style="font-size:15px">{{ ancFmt(recrue.mois) }}</div></div><div class="kpi-lbl">Dernière recrue · {{ recrue.n.nom }}</div></div>
      </div>

      <div class="anc-2col">
      <section class="card">
        <div class="card-head">
          <h2 class="card-title">Répartition par tranche d'ancienneté</h2>
          <span class="count">{{ nbAvecAncPerim }} pers.</span>
          <label class="ret-age pyr-perim">Périmètre
            <select v-model="ancPerim"><option value="">Tous</option><option v-for="p in perimListeAnc" :key="p" :value="p">{{ p }}</option></select>
          </label>
        </div>
        <div v-if="!nbAvecAncPerim" class="empty-sm">Aucune ancienneté renseignée pour ce périmètre.</div>
        <div v-else class="anc-dist">
          <div v-for="b in ancDistributionPerim" :key="b.label" class="anc-row">
            <div class="anc-lbl">{{ b.label }}</div>
            <div class="anc-track"><div class="anc-fill" :style="{ width: (b.c / ancDistMaxPerim * 100) + '%' }"></div></div>
            <div class="anc-val">{{ b.c }} <span class="anc-pct">· {{ b.pct }}%</span></div>
          </div>
        </div>
      </section>

      <section class="card" v-if="ancParPerim.length > 1">
        <div class="card-head"><h2 class="card-title">Ancienneté moyenne par périmètre</h2></div>
        <div class="anc-dist">
          <div v-for="b in ancParPerim" :key="b.label" class="anc-row">
            <div class="anc-lbl" :title="b.label">{{ b.label }} <span class="anc-sub">({{ b.n }})</span></div>
            <div class="anc-track"><div class="anc-fill alt" :style="{ width: (b.moyMois / ancPerimMax * 100) + '%' }"></div></div>
            <div class="anc-val">{{ ancFmt(Math.round(b.moyMois)) }}</div>
          </div>
        </div>
      </section>
      </div>

      <section class="card">
        <div class="card-head"><h2 class="card-title">Les plus anciens</h2><span class="count">Top {{ doyens.length }}</span></div>
        <div class="ret-list">
          <div v-for="n in doyens" :key="n.id" class="ret-row">
            <span class="rr-nom">{{ n.nom }}</span>
            <span class="rr-fct" v-if="n.fonction">· {{ n.fonction }}</span>
            <span class="rr-age">recruté {{ fmtD(n.date) }}</span>
            <span class="rr-badge u-anc">{{ ancFmt(n.mois) }}</span>
          </div>
        </div>
      </section>
      </template>
      </div>

      <div v-if="tab === 'mouv'">
      <section class="card">
        <div class="card-head"><h2 class="card-title">Mouvements du personnel</h2><label class="ret-age">Année<select v-model.number="mouvAnnee"><option v-for="a in anneesMouv" :key="a" :value="a">{{ a }}</option></select></label></div>
        <div class="mouv-kpis">
          <div class="mk mk-in"><div class="mk-v">{{ mouvStats.entrees }}</div><div class="mk-l">Entrées {{ mouvAnnee }}</div></div>
          <div class="mk mk-out"><div class="mk-v">{{ mouvStats.sorties }}</div><div class="mk-l">Sorties {{ mouvAnnee }}</div></div>
          <div class="mk"><div class="mk-v">{{ fmtTurnover }}</div><div class="mk-l">Taux de turnover</div></div>
          <div class="mk"><div class="mk-v">{{ mouvStats.eDebut }} → {{ mouvStats.eFin }}</div><div class="mk-l">Effectif (début → fin)</div></div>
        </div>
        <div v-if="mouvParPerim.length" class="mpp-wrap">
          <div class="evo-title">Mouvements du personnel par périmètre · {{ mouvAnnee }}</div>
          <table class="mpp-tbl">
            <thead><tr><th>Périmètre</th><th class="c">Effectif</th><th class="c">Entrées</th><th class="c">Sorties</th><th class="c">Solde</th></tr></thead>
            <tbody>
              <tr v-for="g in mouvParPerim" :key="g.perim">
                <td class="mpp-nom">{{ g.perim }}</td>
                <td class="c">{{ g.eff }}</td>
                <td class="c"><span v-if="g.entrees" class="evo-in">+{{ g.entrees }}</span><span v-else class="mpp-z">—</span></td>
                <td class="c"><span v-if="g.sorties" class="evo-out">−{{ g.sorties }}</span><span v-else class="mpp-z">—</span></td>
                <td class="c"><span class="mpp-solde" :class="g.solde > 0 ? 'pos' : (g.solde < 0 ? 'neg' : 'nul')">{{ fmtSolde(g.solde) }}</span></td>
              </tr>
            </tbody>
            <tfoot>
              <tr><td class="mpp-nom">Total</td><td class="c">{{ mouvPerimTot.eff }}</td><td class="c"><span class="evo-in">+{{ mouvPerimTot.entrees }}</span></td><td class="c"><span class="evo-out">−{{ mouvPerimTot.sorties }}</span></td><td class="c"><span class="mpp-solde" :class="mouvPerimTot.solde > 0 ? 'pos' : (mouvPerimTot.solde < 0 ? 'neg' : 'nul')">{{ fmtSolde(mouvPerimTot.solde) }}</span></td></tr>
            </tfoot>
          </table>
        </div>
        <div v-if="evoEffectif.length > 1" class="evo-wrap">
          <div class="evo-title">Évolution de l'effectif · {{ mouvAnnee }}</div>
          <div class="evo-bars">
            <div v-for="p in evoEffectif" :key="p.mois" class="evo-b">
              <div class="evo-b-val">{{ p.n }}</div>
              <div class="evo-b-bar" :style="{ height: Math.max(3, p.n / evoMax * 72) + 'px' }"></div>
              <div class="evo-b-lbl">{{ MOIS_COURT[p.mois] }}</div>
              <div class="evo-b-mv">
                <span v-if="mouvParMois[p.mois].entrees" class="evo-in" :title="mouvParMois[p.mois].entrees + ' entrée(s) en ' + MOIS_COURT[p.mois]">+{{ mouvParMois[p.mois].entrees }}</span>
                <span v-if="mouvParMois[p.mois].sorties" class="evo-out" :title="mouvParMois[p.mois].sorties + ' sortie(s) en ' + MOIS_COURT[p.mois]">−{{ mouvParMois[p.mois].sorties }}</span>
                <span v-if="!mouvParMois[p.mois].entrees && !mouvParMois[p.mois].sorties" class="evo-nil">·</span>
              </div>
            </div>
          </div>
          <div class="evo-legende"><span class="evo-in">+ entrées</span> · <span class="evo-out">− sorties</span> par mois</div>
        </div>
        <div v-if="entreesAnnee.length" class="partis-wrap">
          <div class="evo-title">Entrées enregistrées · {{ mouvAnnee }} <span class="count">{{ entreesAnnee.length }}</span></div>
          <div class="ret-list">
            <div v-for="n in entreesAnnee" :key="n.id" class="parti-row">
              <span class="rr-nom">{{ n.nom }}</span>
              <span class="rr-fct" v-if="n.fonction">· {{ n.fonction }}</span>
              <span class="parti-right">
                <span class="rr-motif" v-if="n.contrat">{{ n.contrat }}</span>
                <span class="parti-date entree-date">{{ fmtD(n.date) }}</span>
                <button v-if="peutEditer" class="lien-edit" @click="orgModifier(orgPerimRaw.find(x => x.id === n.id))">Modifier</button>
              </span>
            </div>
          </div>
        </div>
        <div v-if="partis.length" class="partis-wrap">
          <div class="evo-title">Sorties enregistrées <span class="count">{{ partis.length }}</span></div>
          <div class="ret-list">
            <div v-for="n in partis" :key="n.id" class="parti-row">
              <span class="rr-nom">{{ n.nom }}</span>
              <span class="rr-fct" v-if="n.fonction">· {{ n.fonction }}</span>
              <span class="parti-right">
                <span class="rr-motif" v-if="n.motif_sortie">{{ n.motif_sortie }}</span>
                <span class="parti-date">{{ fmtD(n.date_sortie) }}</span>
                <button v-if="peutEditer" class="lien-edit" @click="orgModifier(n)">Modifier</button>
              </span>
            </div>
          </div>
        </div>
        <div v-if="!evoEffectif.length && !partis.length && !mouvStats.entrees" class="empty-sm">Renseigne les dates de recrutement et de sortie pour suivre les mouvements et le turnover.</div>
      </section>
      </div>

      <div v-if="tab === 'org'">
      <section class="card">
        <div class="card-head pers-head"><h2 class="card-title">Personnel</h2><span class="count">{{ orgNodesAffiches.length }}</span></div>
        <div v-if="peutEditer" class="org-import">
          <button class="imp-toggle" @click="impOuvert = !impOuvert">📋 Importer / coller une liste <span class="imp-ch">{{ impOuvert ? '▲' : '▼' }}</span></button>
          <div v-if="impOuvert" class="imp-body">
            <p class="imp-hint">Charge l'export Excel de <b>Mirilla</b> — les colonnes (Nom, Responsable 1, Type contrat, Matricule, Téléphone, Date début, Date naissance, Date fin, Fin période essai…) sont <b>reconnues automatiquement</b> par leur nom. La hiérarchie est reconstruite via <b>Responsable 1</b>. Tu peux aussi coller une liste simple : <b>Nom · Fonction · Supérieur · Périmètre · Équipe</b>.</p>
            <div class="imp-file">
              <label class="imp-upload">📁 Charger un fichier Excel / CSV<input type="file" accept=".xlsx,.xls,.csv,.txt,.tsv" @change="impFichier" hidden /></label>
              <span class="imp-ou">— ou colle les lignes ci-dessous —</span>
            </div>
            <textarea v-model="impTexte" class="imp-ta" rows="7" placeholder="Nom, Fonction, Supérieur, Périmètre, Équipe — une ligne par personne"></textarea>
            <div class="imp-row">
              <div class="imp-opts">
                <label class="imp-rep"><input type="checkbox" v-model="impActifsSeuls" @change="impApercu && impPreview()" /> N'importer que les collaborateurs actifs</label>
                <label class="imp-rep"><input type="checkbox" v-model="impRemplacer" @change="impApercu && impPreview()" /> Remplacer l'organigramme existant ({{ orgNodes.length }} postes)</label>
              </div>
              <div class="imp-actions">
                <button class="btn-ghost" @click="impPreview">Prévisualiser</button>
                <button class="btn" :disabled="impBusy" @click="impImporter">{{ impBusy ? 'Import…' : 'Importer' }}</button>
              </div>
            </div>
            <div v-if="impApercu" class="imp-apercu">
              <div class="imp-stat"><b>{{ impApercu.lignes.length }}</b> personne(s) · <b>{{ impApercu.racines }}</b> au sommet<span v-if="impApercu.ignores"> · {{ impApercu.ignores }} inactif(s) ignoré(s)</span><span v-if="impApercu.orphelins"> · <b class="imp-no">{{ impApercu.orphelins }}</b> supérieur(s) introuvable(s) → placé(s) au sommet</span><span v-if="impApercu.mode === 'entete'" class="imp-detect"> · colonnes Mirilla détectées ✓</span></div>
              <div v-if="impApercu.erreurs.length" class="imp-err">⚠ {{ impApercu.erreurs.join(' · ') }}</div>
              <div class="imp-tablewrap" v-if="impApercu.lignes.length">
                <table class="imp-table">
                  <thead><tr><th>Nom</th><th>Supérieur</th><th>Contrat</th><th>Recrut.</th><th>Naiss.</th><th>Matricule</th></tr></thead>
                  <tbody><tr v-for="(l, i) in impApercu.lignes.slice(0, 40)" :key="i"><td>{{ l.nom }}</td><td :class="{ 'imp-no': l.supIntrouvable }">{{ l.superieur || '—' }}</td><td>{{ l.contrat || '—' }}</td><td>{{ l.date_recrutement || '—' }}</td><td>{{ l.date_naissance || '—' }}</td><td>{{ l.matricule || '—' }}</td></tr></tbody>
                </table>
              </div>
              <div v-if="impApercu.lignes.length > 40" class="imp-more">… et {{ impApercu.lignes.length - 40 }} de plus</div>
            </div>
          </div>
        </div>
        <div v-if="peutEditer" class="org-form2">
          <div class="of-grid">
            <label class="of-col"><span class="of-lbl">Nom *</span><input v-model="orgForm.nom" placeholder="Nom & prénom" /></label>
            <label class="of-col"><span class="of-lbl">Fonction</span><select v-model="orgForm.fonction"><option value="">—</option><option v-for="po in postesNoms" :key="po" :value="po">{{ po }}</option><option v-if="orgForm.fonction && !postesNoms.includes(orgForm.fonction)" :value="orgForm.fonction">{{ orgForm.fonction }} (hors référentiel)</option></select></label>
            <label class="of-col"><span class="of-lbl">Diplôme</span><input v-model="orgForm.diplome" placeholder="Ex. Ingénieur, Licence, BTS…" /></label>
            <label class="of-col"><span class="of-lbl">Supérieur</span><select v-model="orgForm.parent_id"><option value="">— (sommet)</option><option v-for="n in responsablesPossibles" :key="n.id" :value="n.id">{{ n.nom }}</option></select></label>
            <label class="of-col"><span class="of-lbl">Contrat</span><select v-model="orgForm.contrat"><option value="">—</option><option value="CDI">CDI</option><option value="CDD">CDD</option></select></label>
            <label class="of-col"><span class="of-lbl">Recrutement</span><input v-model="orgForm.date_recrutement" type="date" /></label>
            <label class="of-col"><span class="of-lbl">Naissance</span><input v-model="orgForm.date_naissance" type="date" /></label>
            <label class="of-col"><span class="of-lbl">Périmètre</span><select v-model="orgForm.atelier_id"><option value="">—</option><option v-for="pe in PERIMETRES" :key="pe" :value="pe">{{ pe }}</option></select></label>
            <label class="of-col"><span class="of-lbl">Équipe</span><input v-model="orgForm.equipe" placeholder="Équipe" /></label>
            <label class="of-col"><span class="of-lbl">Matricule</span><input v-model="orgForm.matricule" placeholder="Matricule" /></label>
            <label class="of-col"><span class="of-lbl">Téléphone</span><input v-model="orgForm.telephone" placeholder="Téléphone" /></label>
            <label class="of-col"><span class="of-lbl">Genre</span><select v-model="orgForm.genre"><option value="">—</option><option value="Homme">Homme</option><option value="Femme">Femme</option></select></label>
            <label v-if="orgForm.contrat === 'CDD'" class="of-col"><span class="of-lbl">Fin CDD</span><input v-model="orgForm.fin_cdd" type="date" /></label>
            <label class="of-col"><span class="of-lbl">Fin essai</span><input v-model="orgForm.fin_essai" type="date" /></label>
            <label class="of-col"><span class="of-lbl">Date sortie</span><input v-model="orgForm.date_sortie" type="date" /></label>
            <label v-if="orgForm.date_sortie" class="of-col"><span class="of-lbl">Motif sortie</span><select v-model="orgForm.motif_sortie"><option value="">—</option><option>Démission</option><option>Fin de contrat</option><option>Licenciement</option><option>Retraite</option><option>Mutation</option><option>Décès</option><option>Autre</option></select></label>
            <div class="of-col"><span class="of-lbl">Phase</span><div class="multi">
              <div v-if="orgForm.phases.length" class="chips"><span v-for="(ph, i) in orgForm.phases" :key="i" class="chip">{{ ph }}<button type="button" @click="orgForm.phases.splice(i, 1)">×</button></span></div>
              <select @change="orgAddPhase" class="add-sel"><option value="">+ Phase</option><option v-for="ph in PHASES_LISTE" :key="ph" :value="ph" :disabled="orgForm.phases.includes(ph)">{{ ph }}</option></select>
            </div></div>
            <div class="of-col"><span class="of-lbl">Équipement</span><div class="multi">
              <div v-if="orgForm.machines.length" class="chips"><span v-for="(m, i) in orgForm.machines" :key="i" class="chip mach">{{ m }}<button type="button" @click="orgForm.machines.splice(i, 1)">×</button></span></div>
              <select @change="orgAddMachine" class="add-sel"><option value="">+ Équipement</option><option v-for="eq in equipementsFiltres" :key="eq.id" :value="eq.nom" :disabled="orgForm.machines.includes(eq.nom)">{{ eq.nom }}</option></select>
            </div></div>
            <label class="of-col"><span class="of-lbl">Photo (URL)</span><input v-model="orgForm.photo_url" placeholder="URL photo" /></label>
            <label class="of-col"><span class="of-lbl">Note</span><input v-model="orgForm.note" placeholder="Note" /></label>
          </div>
          <div class="org-actions">
            <button class="btn" @click="orgEnregistrer">{{ orgForm.id ? 'Mettre à jour' : 'Ajouter' }}</button>
            <button v-if="orgForm.id" class="btn ghost" @click="orgReset">Annuler</button>
          </div>
        </div>
        <div v-if="!orgNodes.length" class="empty-card">Aucun poste. Ajoute le premier (ex. Manager Fabrication) ci-dessus.</div>
        <template v-else>
          <div class="pers-bar">
            <input v-model="persRech" class="pers-search" placeholder="Rechercher un nom, une fonction…" />
            <select v-model="orgPerimFiltre" class="org-filtre"><option value="">Tous les périmètres</option><option v-for="pe in PERIMETRES" :key="pe" :value="pe">{{ pe }}</option></select>
            <select v-model="statutFiltre" class="org-filtre"><option value="tous">Tous les statuts</option><option value="actif">Actifs</option><option value="parti">Non actifs</option></select>
            <span class="pers-count">{{ persListe.length }} personne(s)</span>
          </div>
          <div v-if="!persListe.length" class="empty-sm">Aucun collaborateur ne correspond.</div>
          <div v-else class="pers-tablewrap">
            <table class="pers-table">
              <thead><tr>
                <th>Nom</th><th>Statut</th><th>Matricule</th><th>Fonction</th><th>Diplôme</th><th>Supérieur</th><th>Périmètre</th><th>Équipe</th><th>Phase</th><th>Équipement</th><th>Contrat</th><th>Recrutement</th><th>Fin essai</th><th>Naissance</th><th>Genre</th><th>Téléphone</th><th>Sortie</th><th>Motif</th><th></th>
              </tr></thead>
              <tbody>
                <tr v-for="n in persListe" :key="n.id">
                  <td class="pt-nom">{{ n.nom }}</td>
                  <td data-label="Statut"><span class="pt-st" :class="estParti(n) ? 'st-off' : 'st-on'" :title="n.date_sortie ? ((estParti(n) ? 'Parti le ' : 'Départ prévu le ') + fmtD(n.date_sortie) + (n.motif_sortie ? ' — ' + n.motif_sortie : '')) : ''">{{ estParti(n) ? 'Non actif' : 'Actif' }}</span></td>
                  <td data-label="Matricule">{{ n.matricule || '—' }}</td>
                  <td data-label="Fonction">{{ n.fonction || '—' }}</td>
                  <td data-label="Diplôme">{{ n.diplome || '—' }}</td>
                  <td data-label="Supérieur">{{ nomParent(n) || '—' }}</td>
                  <td data-label="Périmètre">{{ n.atelier_id || '—' }}</td>
                  <td data-label="Équipe">{{ n.equipe || '—' }}</td>
                  <td data-label="Phase">{{ n.equipement || '—' }}</td>
                  <td data-label="Équipement">{{ n.machine || '—' }}</td>
                  <td data-label="Contrat"><span v-if="n.contrat" class="pt-ct" :class="'ct-' + (n.contrat === 'CDI' ? 'cdi' : 'cdd')">{{ n.contrat }}</span><span v-else class="pt-muted">—</span></td>
                  <td data-label="Recrutement">{{ fmtD(n.date_recrutement) || '—' }}</td>
                  <td data-label="Fin essai">{{ fmtD(n.fin_essai) || '—' }}</td>
                  <td data-label="Naissance">{{ fmtD(n.date_naissance) || '—' }}</td>
                  <td data-label="Genre">{{ n.genre || '—' }}</td>
                  <td data-label="Téléphone">{{ n.telephone || '—' }}</td>
                  <td data-label="Sortie">{{ fmtD(n.date_sortie) || '—' }}</td>
                  <td data-label="Motif">{{ n.motif_sortie || '—' }}</td>
                  <td class="pt-act"><button v-if="peutEditer" @click="orgModifier(n)" title="Modifier">✎</button><button v-if="peutSupprimer" @click="orgSupprimer(n)" title="Supprimer">🗑</button></td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.ef-page { color: #1b2733; zoom: 0.7; }
.ef-head { margin: 4px 0 18px; }
.ef-head h1 { margin: 0; font-size: 24px; letter-spacing: -0.01em; }
.ef-head .sub { margin: 4px 0 0; color: #64748b; font-size: 14px; }

.alert { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; padding: 10px 12px; border-radius: 8px; font-size: 14px; margin: 0 0 12px; }
.ok { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; padding: 10px 12px; border-radius: 8px; font-size: 14px; margin: 0 0 12px; }
.empty-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px; color: #475569; text-align: center; font-size: 15px; }

.kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(168px, 1fr)); gap: 14px; margin-bottom: 22px; }
.kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.kpi-val { font-size: 24px; font-weight: 700; letter-spacing: -0.02em; }
.kpi-val.accent { color: #0f766e; }
.kpi-lbl { font-size: 12px; color: #64748b; margin-top: 4px; }

.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; margin-bottom: 22px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.card-title { margin: 0 0 14px; font-size: 17px; }
.card-head { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
.card-head .card-title { margin: 0; }
.count { background: #f1f5f9; color: #475569; font-size: 12px; font-weight: 600; padding: 2px 9px; border-radius: 999px; }
.filtre { font-size: 13px; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #1b2733; }
.card-head .filtre:first-of-type { margin-left: auto; }
.pers-head { position: sticky; top: 0; z-index: 6; background: #fff; margin: -18px -18px 10px; padding: 14px 18px; border-bottom: 1px solid #e2e8f0; border-radius: 12px 12px 0 0; box-shadow: 0 2px 6px rgba(16,24,40,.05); }
.btn-exp { font-size: 13px; padding: 7px 12px; border: 1px solid #0f766e; border-radius: 8px; background: #fff; color: #0f766e; font-weight: 600; cursor: pointer; white-space: nowrap; }
.btn-exp:hover { background: #ecfdf5; }
.btn-exp:disabled { opacity: .45; cursor: not-allowed; }

.form-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; align-items: end; }
.form-grid label { display: flex; flex-direction: column; font-size: 12px; font-weight: 600; color: #475569; gap: 5px; }
.form-grid .wide { grid-column: span 2; }
.form-grid input, .form-grid select { font-size: 14px; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #1b2733; font-weight: 400; }
.form-grid input:focus, .form-grid select:focus { outline: 2px solid #0f766e; border-color: #0f766e; }
.form-actions { display: flex; gap: 8px; align-items: end; grid-column: 1 / -1; }

.btn { background: #0f766e; color: #fff; border: 0; padding: 9px 16px; border-radius: 8px; font-size: 14px; font-weight: 600; cursor: pointer; white-space: nowrap; }
.btn:hover { background: #0c5f59; }
.btn.ghost { background: #fff; color: #475569; border: 1px solid #cbd5e1; }

.org-form { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
.org-form input, .org-form select { padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; background: #fff; color: #1b2733; }
.org-form .org-note { flex: 1; min-width: 150px; }
.org-datef { display: inline-flex; flex-direction: column; gap: 2px; font-size: 9.5px; font-weight: 800; color: #94a3b8; text-transform: uppercase; letter-spacing: .03em; }
.org-import { margin-bottom: 14px; }
.src-switch { display: inline-flex; gap: 4px; background: #eef2ff; border-radius: 10px; padding: 4px; margin-bottom: 16px; }
.src-switch button { border: 0; background: transparent; padding: 8px 16px; border-radius: 8px; font: inherit; font-size: 13px; font-weight: 700; color: #6366f1; cursor: pointer; display: inline-flex; align-items: center; gap: 7px; }
.src-switch button.on { background: #fff; color: #4338ca; box-shadow: 0 1px 3px rgba(99,102,241,.2); }
.src-n { background: rgba(99,102,241,.15); color: #4338ca; border-radius: 999px; font-size: 10px; padding: 1px 7px; font-weight: 800; }
.imp-cible { font-size: 12px; color: #0f766e; background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 8px; padding: 7px 10px; margin-bottom: 10px; font-weight: 600; }
.imp-toggle { background: #eef2ff; color: #4338ca; border: 1px solid #c7d2fe; border-radius: 9px; padding: 8px 14px; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; }
.imp-toggle:hover { background: #e0e7ff; }
.imp-ch { font-size: 10px; }
.imp-body { margin-top: 12px; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; background: #f8fafc; }
.imp-hint { font-size: 12px; color: #64748b; line-height: 1.5; margin: 0 0 10px; }
.imp-file { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
.imp-upload { background: #0d9488; color: #fff; border-radius: 8px; padding: 8px 14px; font-size: 13px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; }
.imp-upload:hover { background: #0f766e; }
.imp-ou { font-size: 11.5px; color: #94a3b8; font-weight: 600; }
.imp-ta { width: 100%; box-sizing: border-box; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px; font-size: 12.5px; font-family: ui-monospace, Menlo, Consolas, monospace; resize: vertical; }
.imp-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-top: 10px; }
.imp-rep { font-size: 12.5px; color: #475569; font-weight: 600; display: inline-flex; align-items: center; gap: 7px; cursor: pointer; }
.imp-actions { display: inline-flex; gap: 8px; }
.btn-ghost { border: 1px solid #cbd5e1; background: #fff; border-radius: 8px; padding: 8px 14px; font: inherit; font-size: 13px; font-weight: 600; color: #475569; cursor: pointer; }
.btn-ghost:hover { background: #f1f5f9; }
.imp-apercu { margin-top: 14px; }
.imp-stat { font-size: 12.5px; color: #475569; }
.imp-opts { display: flex; flex-direction: column; gap: 6px; }
.imp-detect { color: #16a34a; font-weight: 700; }
.imp-err { font-size: 12px; color: #b45309; background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 6px 10px; margin-top: 8px; }
.imp-tablewrap { max-height: 320px; overflow: auto; margin-top: 10px; border: 1px solid #e2e8f0; border-radius: 8px; }
.imp-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.imp-table th { background: #f1f5f9; color: #475569; padding: 6px 8px; text-align: left; font-size: 11px; position: sticky; top: 0; }
.imp-table td { padding: 5px 8px; border-top: 1px solid #f1f5f9; }
.imp-no { color: #dc2626; font-weight: 700; }
.imp-more { font-size: 11.5px; color: #94a3b8; margin-top: 6px; }
.rh-tabs { display: flex; flex-wrap: wrap; gap: 4px; background: #f1f5f9; border-radius: 10px; padding: 4px; margin-bottom: 20px; }
.rh-tabs button { border: 0; background: transparent; padding: 8px 16px; border-radius: 8px; font: inherit; font-size: 13px; font-weight: 700; color: #64748b; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
.rh-tabs button.on { background: #fff; color: #0d9488; box-shadow: 0 1px 2px rgba(16,24,40,.08); }
.rh-tabs .tb { background: #dc2626; color: #fff; border-radius: 999px; font-size: 10px; padding: 1px 6px; font-weight: 800; }
.dash-head { display: flex; align-items: center; justify-content: space-between; margin: 4px 0 14px; }
.dash-head .card-title { margin: 0; }
.dash-head-r { display: flex; align-items: center; gap: 10px; }
.synth-perim { padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; font-weight: 600; background: #fff; color: #1b2733; cursor: pointer; }
.synth-perim:focus { outline: none; border-color: #0d9488; box-shadow: 0 0 0 3px rgba(13,148,136,.15); }
.synth-filtre-note { margin: -8px 0 12px; font-size: 12px; color: #64748b; font-weight: 600; }
.synth-filtre-note b { color: #0d9488; }
.btn-pdf { background: #0d9488; color: #fff; border: 0; padding: 8px 15px; border-radius: 8px; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; }
.btn-pdf:hover { background: #0f766e; }
.dash-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 14px; }
.dash-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; box-shadow: 0 1px 2px rgba(16,24,40,.04); cursor: pointer; text-decoration: none; color: inherit; transition: border-color .15s, box-shadow .15s, transform .15s; }
.dash-card:hover { border-color: #cbd5e1; box-shadow: 0 6px 16px rgba(16,24,40,.08); transform: translateY(-2px); }
.dc-t { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: .04em; color: #94a3b8; margin-bottom: 8px; }
.dc-big { font-size: 22px; font-weight: 800; color: #0f172a; letter-spacing: -.02em; }
.dc-sub { font-size: 11.5px; color: #64748b; margin-top: 6px; font-weight: 600; }
.dc-warn { color: #dc2626; font-weight: 800; }
.dc-bar { display: flex; height: 18px; border-radius: 6px; overflow: hidden; background: #f1f5f9; margin-bottom: 6px; }
.dc-seg { height: 100%; }
.dc-seg.h { background: #3b82f6; }
.dc-seg.f { background: #ec4899; }
.dc-link .dc-big { color: #0d9488; }
/* Présentations graphiques */
.charts-card { margin-top: 16px; }
.charts-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; }
.chart-box { border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px 18px; background: #fff; display: flex; flex-direction: column; }
.chart-box.wide { grid-column: 1 / -1; }
.chart-t { font-size: 13px; font-weight: 800; color: #334155; margin-bottom: 14px; }
.chart-donut-wrap { display: flex; align-items: center; justify-content: center; gap: 28px; flex: 1; flex-wrap: wrap; }
.donut { width: 168px; height: 168px; flex: none; }
.donut-bg { stroke: #eef2f6; }
.donut-c { font-size: 8.5px; font-weight: 800; fill: #0f172a; text-anchor: middle; }
.donut-s { font-size: 3.2px; fill: #94a3b8; text-anchor: middle; font-weight: 700; }
.chart-leg { display: flex; flex-direction: column; gap: 8px; font-size: 13px; color: #475569; }
.leg-row { display: flex; align-items: center; gap: 8px; }
.leg-row b { color: #0f172a; }
.leg-dot { width: 12px; height: 12px; border-radius: 3px; flex: none; display: inline-block; }
.hbars { display: flex; flex-direction: column; gap: 9px; }
.hbar-row { display: grid; grid-template-columns: 190px 1fr 40px; align-items: center; gap: 10px; font-size: 13px; }
.hbar-lbl { color: #334155; white-space: normal; overflow-wrap: anywhere; line-height: 1.2; }
.hbar-track { background: #eef2f6; border-radius: 7px; height: 20px; overflow: hidden; }
.hbar-fill { display: block; height: 100%; background: linear-gradient(90deg, #14b8a6, #0d9488); border-radius: 7px; }
.hbar-val { text-align: right; font-weight: 800; color: #0f172a; font-variant-numeric: tabular-nums; font-size: 13.5px; }
.grp-bars { display: flex; align-items: flex-end; justify-content: center; gap: 48px; min-height: 160px; padding-top: 6px; }
.grp-col { display: flex; flex-direction: column; align-items: center; gap: 6px; }
.grp-pair { display: flex; align-items: flex-end; gap: 7px; height: 128px; }
.grp-b { width: 34px; border-radius: 5px 5px 0 0; display: flex; justify-content: center; align-items: flex-start; }
.grp-b.in { background: #16a34a; }
.grp-b.out { background: #dc2626; }
.grp-v { font-size: 11px; font-weight: 800; color: #fff; margin-top: 3px; }
.grp-lbl { font-size: 12.5px; font-weight: 800; color: #475569; }
.chart-leg-row { display: flex; align-items: center; gap: 6px; font-size: 12px; color: #64748b; font-weight: 700; margin-top: 12px; justify-content: center; }
.sm-mult { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; }
.sm-box { border: 1px solid #eef2f6; border-radius: 10px; padding: 12px 12px 8px; background: #fbfdfe; }
.sm-title { font-size: 12px; font-weight: 800; color: #475569; margin-bottom: 10px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.grp-bars.sm { min-height: 118px; gap: 20px; }
.grp-bars.sm .grp-pair { height: 92px; }
.grp-bars.sm .grp-b { width: 24px; }
.mouv-row { grid-column: 1 / -1; display: grid; grid-template-columns: minmax(260px, 320px) 1fr; gap: 18px; align-items: start; }
.mouv-global .grp-bars { gap: 26px; }
.mixp-list { display: flex; flex-direction: column; gap: 12px; }
.mixp-top { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-size: 12.5px; margin-bottom: 5px; }
.mixp-lbl { color: #334155; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mixp-cnt { white-space: nowrap; font-size: 12px; color: #64748b; }
.mixp-cnt .mx-h { color: #3b82f6; }
.mixp-cnt .mx-f { color: #e11d48; }
.mixp-bar { display: flex; height: 20px; border-radius: 6px; overflow: hidden; background: #eef2f6; }
.mixp-h { background: #3b82f6; }
.mixp-f { background: #e11d48; }
.cat-leg { flex-wrap: wrap; gap: 4px 12px; }
.leg-inline { display: inline-flex; align-items: center; gap: 5px; }
@media (max-width: 760px) { .charts-grid { grid-template-columns: 1fr; } .mouv-row { grid-template-columns: 1fr; } }
.alert-contrats { border-left: 4px solid #f59e0b; }
.alert-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 20px; margin-top: 12px; }
.alert-h { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: .04em; color: #92400e; margin-bottom: 7px; }
.alert-row { display: flex; align-items: center; gap: 6px; padding: 6px 2px; border-top: 1px solid #f1f5f9; font-size: 13px; }
.ar-nom { font-weight: 700; color: #0f172a; }
.ar-fct { color: #94a3b8; font-size: 11.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ar-date { margin-left: auto; color: #64748b; font-size: 11.5px; white-space: nowrap; }
.ar-badge { font-size: 10.5px; font-weight: 800; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.ar-badge.u-rouge { background: #fee2e2; color: #dc2626; }
.ar-badge.u-ambre { background: #fef3c7; color: #b45309; }
.empty-sm { color: #94a3b8; font-size: 13px; padding: 10px 2px; }
.pyr { display: flex; flex-direction: column; gap: 4px; margin-top: 10px; }
.pyr-row { display: grid; grid-template-columns: 1fr 58px 1fr; align-items: center; gap: 6px; }
.pyr-h { display: flex; align-items: center; justify-content: flex-end; gap: 6px; }
.pyr-f { display: flex; align-items: center; justify-content: flex-start; gap: 6px; }
.pyr-bar { height: 16px; border-radius: 4px; min-width: 0; transition: width .3s ease; }
.pyr-bar.hb { background: #3b82f6; }
.pyr-bar.fb { background: #ec4899; }
.pyr-n { font-size: 11px; font-weight: 800; color: #475569; min-width: 14px; }
.pyr-h .pyr-n { text-align: right; }
.pyr-lbl { text-align: center; font-size: 11px; font-weight: 800; color: #64748b; }
.pyr-leg { display: flex; justify-content: center; gap: 22px; margin-top: 12px; font-size: 11.5px; font-weight: 700; }
.pl-h { color: #3b82f6; }
.pl-f { color: #ec4899; }
.ret-age { margin-left: auto; font-size: 11px; font-weight: 700; color: #64748b; display: inline-flex; align-items: center; gap: 6px; }
.ret-age input { width: 56px; padding: 5px 8px; border: 1px solid #cbd5e1; border-radius: 7px; font: inherit; font-size: 13px; }
.pyr-perim select { padding: 5px 8px; border: 1px solid #cbd5e1; border-radius: 7px; font: inherit; font-size: 13px; background: #fff; color: #1b2733; font-weight: 600; }
.pl-p { color: #64748b; }
.anc-2col { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 22px; align-items: start; margin-bottom: 22px; }
.anc-2col > .card { margin-bottom: 0; }
.ret-list { display: flex; flex-direction: column; margin-top: 6px; }
.ret-row { display: flex; align-items: center; gap: 6px; padding: 7px 2px; border-top: 1px solid #f1f5f9; font-size: 13px; }
.rr-nom { font-weight: 700; color: #0f172a; }
.rr-fct { color: #94a3b8; font-size: 11.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rr-age { margin-left: auto; color: #475569; font-size: 11.5px; font-weight: 700; white-space: nowrap; }
.rr-an { color: #94a3b8; font-size: 11px; white-space: nowrap; }
.rr-badge { font-size: 10.5px; font-weight: 800; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.rr-badge.u-rouge { background: #fee2e2; color: #dc2626; }
.rr-badge.u-ambre { background: #fef3c7; color: #b45309; }
.rr-badge.u-anc { background: #ccfbf1; color: #0f766e; }
.anc-dist { display: flex; flex-direction: column; gap: 9px; margin-top: 4px; }
.anc-row { display: flex; align-items: center; gap: 10px; }
.anc-lbl { flex: 0 1 auto; max-width: 55%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 12.5px; color: #475569; font-weight: 600; }
.anc-track { flex: 1 1 auto; min-width: 36px; }
.anc-val { flex: 0 0 auto; }
.anc-lbl .anc-sub { color: #94a3b8; font-weight: 500; }
.anc-track { background: #f1f5f9; border-radius: 5px; height: 16px; overflow: hidden; }
.anc-fill { height: 100%; border-radius: 5px; background: #0d9488; min-width: 2px; transition: width .3s ease; }
.anc-fill.alt { background: #6366f1; }
.anc-val { font-size: 12.5px; font-weight: 700; color: #0f172a; white-space: nowrap; }
.anc-val .anc-pct { color: #94a3b8; font-weight: 500; }
.mouv-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin-top: 12px; }
.mk { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; }
.mk-v { font-size: 20px; font-weight: 800; color: #0f172a; letter-spacing: -.02em; }
.mk-l { font-size: 11px; color: #64748b; margin-top: 3px; font-weight: 600; }
.mk-in .mk-v { color: #16a34a; }
.mk-out .mk-v { color: #dc2626; }
.evo-wrap, .partis-wrap { margin-top: 20px; }
.evo-title { font-size: 12px; font-weight: 800; color: #475569; margin-bottom: 12px; }
.evo-bars { display: flex; align-items: flex-end; gap: 6px; min-height: 116px; }
.evo-b { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 3px; }
.evo-b-val { font-size: 10px; font-weight: 800; color: #475569; }
.evo-b-bar { width: 100%; max-width: 34px; background: linear-gradient(180deg, #14b8a6, #0d9488); border-radius: 4px 4px 0 0; transition: height .3s ease; }
.evo-b-lbl { font-size: 9.5px; color: #94a3b8; font-weight: 700; }
.evo-b-mv { display: flex; gap: 4px; align-items: center; min-height: 13px; font-size: 9px; font-weight: 800; }
.evo-in { color: #15803d; }
.evo-out { color: #dc2626; }
.mpp-wrap { margin-top: 20px; }
.mpp-tbl { width: 100%; border-collapse: collapse; font-size: 13px; }
.mpp-tbl th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: #94a3b8; font-weight: 700; padding: 7px 12px; border-bottom: 2px solid #eef2f6; }
.mpp-tbl td { padding: 8px 12px; border-bottom: 1px solid #f1f5f9; }
.mpp-tbl th.c, .mpp-tbl td.c { text-align: center; white-space: nowrap; }
.mpp-tbl td.mpp-nom { font-weight: 700; color: #0f172a; }
.mpp-tbl tfoot td { border-top: 2px solid #e2e8f0; border-bottom: 0; font-weight: 800; background: #f8fafc; }
.mpp-tbl .evo-in, .mpp-tbl .evo-out { font-weight: 800; }
.mpp-z { color: #cbd5e1; }
.mpp-solde { font-weight: 800; padding: 1px 9px; border-radius: 999px; font-size: 12.5px; }
.mpp-solde.pos { background: #dcfce7; color: #166534; }
.mpp-solde.neg { background: #fee2e2; color: #b91c1c; }
.mpp-solde.nul { background: #f1f5f9; color: #64748b; }
.evo-nil { color: #d1d5db; font-weight: 700; }
.evo-legende { margin-top: 10px; font-size: 10px; color: #94a3b8; font-weight: 700; }
.entree-date { color: #15803d; font-weight: 700; }
.parti-row { display: flex; align-items: center; gap: 6px; padding: 7px 2px; border-top: 1px solid #f1f5f9; font-size: 13px; }
.parti-right { margin-left: auto; display: inline-flex; align-items: center; gap: 8px; white-space: nowrap; }
.parti-date { color: #64748b; font-size: 11.5px; }
.rr-motif { color: #7c3aed; font-size: 10.5px; font-weight: 700; background: #f5f3ff; padding: 1px 8px; border-radius: 999px; }
.lien-edit { border: 1px solid #e2e8f0; background: #fff; border-radius: 7px; padding: 3px 10px; font: inherit; font-size: 12px; font-weight: 600; color: #475569; cursor: pointer; }
.lien-edit:hover { background: #f8fafc; border-color: #cbd5e1; }
.org-actions { display: flex; gap: 8px; }
.org-tree { display: flex; flex-direction: column; gap: 6px; }
.org-chart { overflow-x: auto; padding: 12px 0 4px; zoom: 1; }
.pers-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
.pers-search { flex: 1; min-width: 180px; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; }
.pers-count { font-size: 12px; color: #94a3b8; font-weight: 700; }
.pers-tablewrap { overflow: auto; max-height: calc(100vh - 280px); min-height: 300px; border: 1px solid #e2e8f0; border-radius: 10px; }
.pers-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13px; }
.pers-table th { background: #f8fafc; color: #475569; padding: 9px 12px; text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: .03em; white-space: nowrap; position: sticky; top: 0; z-index: 3; box-shadow: 0 1px 0 #e2e8f0; }
.pers-table td { padding: 9px 12px; border-top: 1px solid #f1f5f9; white-space: nowrap; }
.pt-nom { font-weight: 700; color: #0f172a; }
.pers-table th:first-child, .pers-table td:first-child { position: sticky; left: 0; z-index: 1; }
.pers-table thead th:first-child { background: #e0e7ff; z-index: 4; }
.pers-table tbody td:first-child { background: #eef2ff; box-shadow: 1px 0 0 #e2e8f0; }
.pers-table tbody tr:hover td { background: #eff6ff; }
.pers-table tbody tr:hover td:first-child { background: #c7d2fe; }
.pt-muted { color: #cbd5e1; }
.pt-ct { font-size: 10.5px; font-weight: 900; padding: 2px 8px; border-radius: 999px; }
.pt-ct.ct-cdi { background: #dcfce7; color: #16a34a; }
.pt-ct.ct-cdd { background: #ffedd5; color: #ea580c; }
.pt-st { font-size: 10.5px; font-weight: 800; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.pt-st.st-on { background: #dcfce7; color: #16a34a; }
.pt-st.st-off { background: #fee2e2; color: #dc2626; }
.pt-act { text-align: right; }
.pt-act button { border: 1px solid #e2e8f0; background: #fff; border-radius: 6px; padding: 3px 7px; cursor: pointer; font-size: 12px; margin-left: 4px; }
.pt-act button:hover { background: #f1f5f9; }
.org-form2 { margin-bottom: 18px; }
.of-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px 12px; align-items: start; }
.of-col .multi { width: 100%; } .of-col .add-sel { width: 100%; }
.of-col { display: flex; flex-direction: column; gap: 4px; }
.of-lbl { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .03em; color: #94a3b8; }
.of-col input, .of-col select { padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; background: #fff; color: #1b2733; width: 100%; box-sizing: border-box; }
.of-plus { margin-top: 12px; border: 1px dashed #cbd5e1; background: #f8fafc; border-radius: 8px; padding: 7px 14px; font: inherit; font-size: 12.5px; font-weight: 700; color: #64748b; cursor: pointer; }
.of-plus:hover { background: #f1f5f9; }
.of-extra { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; padding-top: 12px; border-top: 1px solid #f1f5f9; }
.of-extra input, .of-extra select { padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; background: #fff; color: #1b2733; }
.org-toolbar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; margin-bottom: 10px; }
.org-filtre { padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; background: #fff; color: #1b2733; font-weight: 600; }
.org-legende { display: flex; flex-wrap: wrap; gap: 10px; }
.lg-item { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 700; color: #475569; }
.lg-item i { width: 11px; height: 11px; border-radius: 3px; display: inline-block; }
.multi { display: inline-flex; flex-direction: column; gap: 4px; vertical-align: top; }
.multi .chips { display: flex; flex-wrap: wrap; gap: 4px; }
.multi .chip { display: inline-flex; align-items: center; gap: 3px; background: #eef2ff; color: #4338ca; border-radius: 999px; padding: 2px 4px 2px 9px; font-size: 11px; font-weight: 700; }
.multi .chip.mach { background: #ecfeff; color: #0891b2; }
.multi .chip button { border: 0; background: transparent; color: inherit; cursor: pointer; font-size: 14px; line-height: 1; padding: 0 2px; }
.multi .add-sel { padding: 7px 9px; border: 1px dashed #cbd5e1; border-radius: 8px; font: inherit; font-size: 12px; background: #fff; color: #64748b; }
.org-root { display: flex; justify-content: center; list-style: none; padding: 0; margin: 0; min-width: min-content; }
.org-row { display: flex; align-items: center; gap: 8px; }
.org-connect { width: 18px; height: 2px; background: #cbd5e1; flex-shrink: 0; }
.org-box { background: linear-gradient(158deg, #ffffff, #f8fafc); border: 1px solid #e2e8f0; border-left: 3px solid #0f766e; border-radius: 10px; padding: 7px 14px; box-shadow: 0 2px 6px rgba(16,24,40,.05); min-width: 170px; }
.org-nom { font-weight: 800; font-size: 14px; color: #0f172a; }
.org-meta { font-size: 11px; color: #64748b; font-weight: 600; margin-top: 1px; }
.org-note-txt { font-size: 10px; color: #94a3b8; margin-top: 1px; }
.org-btns { display: flex; gap: 4px; }
.org-edit, .org-del { border: 1px solid #e2e8f0; background: #fff; border-radius: 7px; padding: 4px 8px; cursor: pointer; font-size: 12px; }
.org-del:hover { background: #fee2e2; border-color: #fecaca; }
.org-edit:hover { background: #f0fdfa; border-color: #99f6e4; }
.btn.ghost:hover { background: #f8fafc; }

.table-scroll { overflow-x: auto; }
table.grid { width: 100%; border-collapse: collapse; font-size: 14px; }
table.grid th { text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: .03em; color: #64748b; padding: 8px 10px; border-bottom: 2px solid #e2e8f0; white-space: nowrap; }
table.grid td { padding: 9px 10px; border-bottom: 1px solid #eef2f6; white-space: nowrap; }
table.grid tr:hover td { background: #f8fafc; }
.right { text-align: right; }
.nowrap { white-space: nowrap; }
.strong { font-weight: 700; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 600; }
.desig { color: #64748b; font-size: 13px; }
.empty { color: #94a3b8; text-align: center; padding: 18px; font-style: italic; }

button.link { background: none; border: 0; color: #0f766e; font-size: 13px; font-weight: 600; cursor: pointer; padding: 2px 6px; }
button.link:hover { text-decoration: underline; }
button.link.danger { color: #b91c1c; }

@media (max-width: 820px) {
  .form-grid { grid-template-columns: 1fr 1fr; }
  .form-grid .wide { grid-column: span 2; }
  .kpi-grid { grid-template-columns: 1fr 1fr; }
}

/* ===== iPhone / téléphone ===== */
@media (max-width: 560px) {
  /* Formulaire : 2 colonnes régulières, dates qui ne débordent plus (largeur propre iOS) */
  .of-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .of-col { min-width: 0; }
  .of-col input, .of-col select { font-size: 16px; min-height: 42px; min-width: 0; max-width: 100%; }
  .of-col input[type=date] { -webkit-appearance: none; appearance: none; text-align: left; display: block; }
  .org-actions { display: flex; flex-direction: column; gap: 8px; }
  .org-actions .btn { width: 100%; padding: 12px; }

  /* Recherche et filtres */
  .pers-bar { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .pers-search { grid-column: 1 / -1; min-width: 0; font-size: 16px; }
  .pers-bar .org-filtre { width: 100%; min-width: 0; font-size: 16px; }
  .pers-count { grid-column: 1 / -1; }

  /* Liste du personnel → une fiche par personne (seuls les champs renseignés comptent) */
  .pers-tablewrap { max-height: none; min-height: 0; overflow: visible; border: 0; }
  .pers-table, .pers-table tbody { display: block; width: 100%; }
  .pers-table thead { display: none; }
  .pers-table tbody tr { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 10px; padding: 10px 12px; margin-bottom: 10px; border: 1px solid #e2e8f0; border-radius: 12px; background: #fff; }
  .pers-table tbody td, .pers-table tbody td:first-child { position: static; display: flex; flex-direction: column; padding: 0; border: 0; background: transparent !important; box-shadow: none; white-space: normal; min-width: 0; font-size: 13.5px; }
  .pers-table tbody td { align-items: flex-start; }
  .of-col .add-sel { font-size: 16px; }
  .pers-table td[data-label]::before { content: attr(data-label); font-size: 10px; font-weight: 800; color: #94a3b8; text-transform: uppercase; letter-spacing: .03em; }
  .pers-table td.pt-nom { grid-column: 1 / -1; font-size: 15px; font-weight: 800; color: #0f172a; padding-right: 64px; }
  .pers-table td[data-label="Statut"] { grid-row: 2; }
  .pers-table td.pt-act { position: absolute; display: flex; flex-direction: row; gap: 4px; }
  .pers-table tbody tr { position: relative; }
  /* Fiche compacte : l'essentiel visible ; le détail complet s'ouvre avec ✎ */
  .pers-table td[data-label="Diplôme"], .pers-table td[data-label="Supérieur"], .pers-table td[data-label="Phase"], .pers-table td[data-label="Équipement"], .pers-table td[data-label="Fin essai"], .pers-table td[data-label="Naissance"], .pers-table td[data-label="Genre"], .pers-table td[data-label="Sortie"], .pers-table td[data-label="Motif"] { display: none; }
  .pers-table td.pt-act { top: 8px; right: 8px; }
  .pers-table td.pt-act button { font-size: 18px; padding: 4px 8px; }
}
</style>
