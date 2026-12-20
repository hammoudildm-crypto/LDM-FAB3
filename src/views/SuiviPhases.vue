<script setup>
import { ref, reactive, computed, onMounted, watch, inject, nextTick } from 'vue'
import { useRoute } from 'vue-router'
import { supabase } from '../supabase'
import { planPourLot, AQLS, NIVEAUX, verdictClasse } from '../aql'
import PageHeader from '../components/PageHeader.vue'

const peutEditer = inject('peutEditer', ref(true))
const peutSupprimer = inject('peutSupprimer', ref(true))
const lotPartage = inject('lotPartage', null)

const PHASES = ['Pesée', 'Granulation et Séchage', 'Mélange', 'Compression', 'Remplissage Gélules', 'Pelliculage']
const STATUTS = ['À faire', 'En cours', 'Terminé']

const lots = ref([])
const rechercheLot = ref('')
const equipements = ref([])
const lotId = ref('')
const aCompleter = ref([])
const filtreAC = ref('')
const aCompleterFiltre = computed(() => {
  const q = filtreAC.value.trim().toLowerCase()
  const base = !q ? aCompleter.value : aCompleter.value.filter(x => {
    const o = x.ordres_fabrication || {}, pr = o.produits || {}
    return (o.numero_lot || '').toLowerCase().includes(q) || (pr.code_pf || '').toLowerCase().includes(q) || (pr.designation || '').toLowerCase().includes(q)
  })
  // Tri systématique par n° de lot (regroupe les phases d'un même lot).
  return base.slice().sort((a, b) => {
    const la = a.ordres_fabrication ? String(a.ordres_fabrication.numero_lot || '') : ''
    const lb = b.ordres_fabrication ? String(b.ordres_fabrication.numero_lot || '') : ''
    return la.localeCompare(lb, undefined, { numeric: true })
  })
})
// Nombre de lots distincts concernés par les phases à compléter (plusieurs phases peuvent partager un lot)
const nbLotsImpactes = computed(() => new Set(aCompleter.value.map(x => x.ordres_fabrication && x.ordres_fabrication.numero_lot).filter(Boolean)).size)
const ouvertACompleter = ref(false)
const phases = ref([])
const erreur = ref('')
const message = ref('')

const form = reactive({
  id: null, phase: 'Pesée', equipement_id: '', quantite_entree: '',
  quantite_sortie: '', date_debut: '', date_phase: '', statut: 'Terminé', commentaire: '',
  deviation: false, deviation_motif: '',
  en_triage: false, triage_debut: '', triage_fin: ''
})
function resetForm() {
  Object.assign(form, {
    id: null, phase: 'Pesée', equipement_id: '', quantite_entree: '',
    quantite_sortie: '', date_debut: '', date_phase: '', statut: 'Terminé', commentaire: '',
    deviation: false, deviation_motif: '',
    en_triage: false, triage_debut: '', triage_fin: ''
  })
}
function toNum(v) { return v === '' || v === null ? null : Number(v) }
function majTriagePhase() { if (form.en_triage && !form.triage_debut) form.triage_debut = new Date().toISOString().slice(0, 10) }

const lotSelectionne = computed(() => lots.value.find(l => l.id === lotId.value) || null)
watch(lotId, () => {
  if (lotPartage && lotSelectionne.value) lotPartage.value = { produitId: lotSelectionne.value.produit_id || '', numeroLot: lotSelectionne.value.numero_lot || '' }
})
const lotsFiltres = computed(() => {
  const q = rechercheLot.value.trim().toLowerCase()
  if (!q) return lots.value
  return lots.value.filter(l => {
    const p = l.produits
    const code = p ? String(p.code_pf || '') : ''
    const desig = p ? String(p.designation || '') : ''
    return code.toLowerCase().includes(q) || desig.toLowerCase().includes(q) || String(l.numero_lot || '').toLowerCase().includes(q)
  })
})

// Équipements filtrés selon la phase sélectionnée (type = phase)
const equipementsFiltres = computed(() => {
  const f = equipements.value.filter(e => e.type === form.phase)
  if (f.length) {
    if (form.equipement_id && !f.some(e => e.id === form.equipement_id)) {
      const sel = equipements.value.find(e => e.id === form.equipement_id)
      if (sel) return [sel, ...f]
    }
    return f
  }
  return equipements.value
})
function onPhaseChange() {
  if (form.equipement_id && !equipements.value.some(e => e.id === form.equipement_id && e.type === form.phase)) {
    form.equipement_id = ''
  }
  remplirQuantites()
}
// Auto : entrée FIGÉE = sortie de la phase précédente (1re phase = poids vrac théorique).
// Sortie = auto pour Pesée/Granulation, VIDE dès le Séchage (saisie manuelle).
function remplirQuantites() {
  const lot = lotSelectionne.value
  if (!lot) return
  // Remplissage automatique UNIQUEMENT pour la Pesée (poids vrac théorique).
  // Les autres phases : entrée et sortie saisies manuellement.
  if (form.phase !== 'Pesée') {
    if (!form.id) { form.quantite_entree = ''; form.quantite_sortie = '' }
    return
  }
  const mm = lot.produits ? Number(lot.produits.poids_unitaire_mg || 0) : 0
  const upb = lot.produits ? Number(lot.produits.unites_par_boite || 0) : 0
  const qth = Number(lot.quantite_theorique || 0)
  const theoKg = (qth > 0 && mm > 0 && upb > 0) ? Math.round(qth * upb * mm / 1e6 * 100) / 100 : null
  form.quantite_entree = (theoKg != null) ? theoKg : ''
  form.quantite_sortie = (theoKg != null) ? theoKg : ''
}

async function fetchAllPaged(make) {
  const size = 1000
  let from = 0, all = []
  for (;;) {
    const r = await make().range(from, from + size - 1)
    if (r.error) return { error: r.error, data: all }
    all = all.concat(r.data || [])
    if (!r.data || r.data.length < size) break
    from += size
  }
  return { data: all, error: null }
}

async function chargerBase() {
  erreur.value = ''
  const rl = await fetchAllPaged(() => supabase.from('ordres_fabrication')
    .select('id, numero_lot, produit_id, quantite_theorique, statut, deviation, deviation_cond, produits(code_pf, designation, gamme, poids_unitaire_mg, unites_par_boite)')
    .eq('actif', true).order('id', { ascending: false }))
  if (rl.error) { erreur.value = rl.error.message; return }
  lots.value = rl.data

  const re = await supabase.from('equipements').select('id, code, nom, type').eq('actif', true).order('code')
  if (re.error) { erreur.value = re.error.message; return }
  equipements.value = re.data
}

async function chargerPhases() {
  phases.value = []
  message.value = ''
  if (!lotId.value) return
  erreur.value = ''
  const r = await supabase.from('suivi_phases')
    .select('*, equipements(code, nom)')
    .eq('ordre_id', lotId.value).eq('actif', true)
    .order('date_phase', { ascending: true, nullsFirst: true }).order('id', { ascending: true })
  if (r.error) { erreur.value = r.error.message; return }
  phases.value = r.data
}

const ORDRE_PHASES = ['Pesée', 'Granulation et Séchage', 'Mélange', 'Compression', 'Remplissage Gélules', 'Pelliculage']
// Fusionne les étapes Granulation et Séchage d'une gamme en une seule opération « Granulation et Séchage »
function normGamme(g) {
  if (!Array.isArray(g)) return g
  const out = []
  for (const ph of g) {
    const p = /^(granulation|s[ée]chage)$/i.test(String(ph).trim()) ? 'Granulation et Séchage' : ph
    if (!out.includes(p)) out.push(p)
  }
  return out
}
// Entrée effective : la quantité entrée saisie, sinon la sortie de la phase précédente (repli)
function entreeEffective(p) {
  if (p.quantite_entree != null && p.quantite_entree !== '') return Number(p.quantite_entree)
  const idx = ORDRE_PHASES.indexOf(p.phase)
  for (let i = idx - 1; i >= 0; i--) {
    const prev = phases.value.find(ph => ph.phase === ORDRE_PHASES[i] && ph.quantite_sortie != null && ph.quantite_sortie !== '')
    if (prev) return Number(prev.quantite_sortie)
  }
  return null
}
function rendement(p) {
  const e = entreeEffective(p), s = p.quantite_sortie
  if (e == null || e === 0 || s == null || s === '') return null
  return (Number(s) / Number(e)) * 100
}
const rendementGlobal = computed(() => {
  let r = 1, compte = 0
  for (const p of phases.value) {
    const rp = rendement(p)
    if (rp != null) { r *= rp / 100; compte++ }
  }
  return compte ? r * 100 : null
})

function phaseFinaleGamme(g) {
  if (!Array.isArray(g) || !g.length) return null
  for (let i = PHASES.length - 1; i >= 0; i--) if (g.includes(PHASES[i])) return PHASES[i]
  return null
}

async function enregistrer() {
  erreur.value = ''
  message.value = ''
  if (!lotId.value) { erreur.value = 'Choisis d\'abord un lot.'; return }
  const oid = lotId.value
  // Anti-doublon : empêcher d'enregistrer deux fois la même étape (phase) pour un même lot.
  if (!form.id && phases.value.some(p => p.phase === form.phase)) {
    erreur.value = 'La phase « ' + form.phase + ' » est déjà enregistrée pour ce lot. Modifie la phase existante (bouton « Modifier ») plutôt que d\'en créer une seconde.'
    return
  }
  const statutPhase = form.date_phase ? 'Terminé' : (form.date_debut ? 'En cours' : 'À faire')
  const payload = {
    ordre_id: lotId.value,
    phase: form.phase,
    equipement_id: form.equipement_id || null,
    quantite_entree: toNum(form.quantite_entree),
    quantite_sortie: toNum(form.quantite_sortie),
    date_debut: form.date_debut || null,
    date_phase: form.date_phase || null,
    statut: statutPhase,
    commentaire: form.commentaire.trim() || null,
    deviation: !!form.deviation,
    deviation_motif: form.deviation ? (form.deviation_motif.trim() || null) : null,
    en_triage: !!form.en_triage,
    triage_debut: form.en_triage ? (form.triage_debut || null) : null,
    triage_fin: form.en_triage ? (form.triage_fin || null) : null
  }
  const res = form.id
    ? await supabase.from('suivi_phases').update(payload).eq('id', form.id)
    : await supabase.from('suivi_phases').insert(payload)
  if (res.error) { erreur.value = res.error.message; return }
  // Clôture de la VRAIE phase finale (gamme du produit) -> date fin fab + statut Terminé
  let finDeFab = false
  const gamme = normGamme(lotSelectionne.value && lotSelectionne.value.produits ? lotSelectionne.value.produits.gamme : null)
  const phaseFin = phaseFinaleGamme(gamme)
  const estPhaseFinale = phaseFin
    ? form.phase === phaseFin
    : ['Compression', 'Remplissage Gélules', 'Pelliculage'].includes(form.phase)  // repli si gamme non définie
  if (estPhaseFinale && statutPhase === 'Terminé') {
    const maj = { date_fin_fabrication: form.date_phase || new Date().toISOString().slice(0, 10) }
    const st = lotSelectionne.value ? lotSelectionne.value.statut : null
    if (st !== 'Libéré' && st !== 'Rejeté' && st !== 'Terminé') maj.statut = 'En cours'
    // Tranche « live » : boîtes fabriquées = sortie finale (kg) -> comprimés -> boîtes
    const pr = lotSelectionne.value ? lotSelectionne.value.produits : null
    const mm = pr ? Number(pr.poids_unitaire_mg || 0) : 0
    const upb = pr ? Number(pr.unites_par_boite || 0) : 0
    const kg = toNum(form.quantite_sortie)
    if (kg && mm > 0 && upb > 0) maj.boites_fabriquees = Math.floor(kg * 1e6 / mm / upb)
    const ru = await supabase.from('ordres_fabrication').update(maj).eq('id', lotId.value)
    if (!ru.error) { finDeFab = true; await chargerBase() }
  }
  message.value = (form.id ? 'Phase mise à jour.' : 'Phase ajoutée.') + (finDeFab ? ' Fin de fabrication : lot daté, boîtes fabriquées calculées, vrac prêt à conditionner → il entre dans la file DDL.' : '')
  resetForm()
  await chargerPhases()
  await majDatesLot(oid)
}

// Dates automatiques du lot depuis les phases : lancement = 1re date de phase ; fin fab = date de la phase finale terminée
async function majDatesLot(oid) {
  if (!oid) return
  const r = await supabase.from('suivi_phases').select('phase, statut, date_debut, date_phase, deviation, en_triage, triage_debut, triage_fin').eq('ordre_id', oid).eq('actif', true)
  if (r.error) return
  const rows = r.data || []
  let minD = null
  for (const p of rows) { const d = p.date_debut || p.date_phase; if (d && (!minD || d < minD)) minD = d }
  const lot = lots.value.find(l => l.id === oid)
  const gamme = normGamme(lot && lot.produits ? lot.produits.gamme : null)
  const phaseFin = phaseFinaleGamme(gamme)
  const finale = rows.find(p => p.statut === 'Terminé' && (phaseFin ? p.phase === phaseFin : ['Compression', 'Remplissage Gélules', 'Pelliculage'].includes(p.phase)))
  // Report automatique de la déviation au niveau du lot : vrai dès qu'une phase active est en déviation.
  // C'est ce champ que lisent le BRFT, les indicateurs QSE, les pages DDL et le rapport hebdo.
  // Report du triage : « en triage » dès qu'une phase l'est. La date de fin ne remonte que si
  // TOUTES les phases en triage sont closes, pour préserver le test en_triage && !triage_fin
  // utilisé partout ailleurs dans l'application.
  const tri = rows.filter(p => !!p.en_triage)
  const triOuverts = tri.filter(p => !p.triage_fin)
  let triDeb = null, triFin = null
  for (const p of tri) {
    if (p.triage_debut && (!triDeb || p.triage_debut < triDeb)) triDeb = p.triage_debut
    if (p.triage_fin && (!triFin || p.triage_fin > triFin)) triFin = p.triage_fin
  }
  await supabase.from('ordres_fabrication').update({
    date_lancement: minD || null,
    date_fin_fabrication: finale ? (finale.date_phase || finale.date_debut || null) : null,
    deviation: rows.some(p => !!p.deviation),
    en_triage: tri.length > 0,
    triage_debut: triDeb,
    triage_fin: (tri.length && !triOuverts.length) ? triFin : null
  }).eq('id', oid)
}

function modifier(p) {
  Object.assign(form, {
    id: p.id, phase: p.phase, equipement_id: p.equipement_id || '',
    quantite_entree: (p.quantite_entree != null && p.quantite_entree !== '') ? p.quantite_entree : (entreeEffective(p) ?? ''), quantite_sortie: p.quantite_sortie ?? '',
    date_debut: p.date_debut || '', date_phase: p.date_phase || '', statut: p.statut || 'Terminé', commentaire: p.commentaire || '',
    deviation: !!p.deviation, deviation_motif: p.deviation_motif || '',
    en_triage: !!p.en_triage, triage_debut: p.triage_debut || '', triage_fin: p.triage_fin || ''
  })
}
async function desactiver(p) {
  if (!confirm('Supprimer la phase « ' + p.phase + ' » ?')) return
  erreur.value = ''
  const res = await supabase.from('suivi_phases').update({ actif: false }).eq('id', p.id)
  if (res.error) { erreur.value = res.error.message; return }
  await chargerPhases()
  await majDatesLot(p.ordre_id)
}

function classeStatut(s) {
  return { 'À faire': 'st-todo', 'En cours': 'st-cours', 'Terminé': 'st-fini' }[s] || 'st-todo'
}
function fmtDate(d) { if (!d) return '—'; const x = new Date(d); if (isNaN(x)) return String(d); return (/[T ]\\d{2}:/.test(String(d)) ? x.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) + ' ' : '') + x.toLocaleDateString('fr-FR') }
function fmt(n) { return n == null ? '—' : Number(n).toLocaleString('fr-FR') }
function fmtPct(n) { return n == null ? '—' : n.toFixed(1) + ' %' }

async function chargerACompleter() {
  const r = await supabase.from('suivi_phases')
    .select('id, phase, quantite_entree, quantite_sortie, ordre_id, ordres_fabrication!inner(numero_lot, date_fin_fabrication, produits(code_pf, designation))')
    .eq('actif', true)
    .or('quantite_sortie.is.null,quantite_sortie.eq.0')
    .not('ordres_fabrication.date_fin_fabrication', 'is', null)
  if (!r.error) aCompleter.value = r.data || []
}
// Ouvre directement l'étape en triage du lot, curseur sur la date de fin
async function ouvrirPhaseEnTriage() {
  await chargerPhases()
  const ph = phases.value.find(p => p.en_triage && !p.triage_fin)
  if (!ph) {
    message.value = "Ce lot est marqué en triage au niveau du lot, mais aucune étape ne porte le triage. Coche « Triage sur cette étape » sur l'étape concernée."
    return
  }
  modifier(ph)
  await nextTick()
  const el = document.getElementById('fp-triage-fin')
  if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.focus() }
}
async function allerVersLot(x) {
  lotId.value = x.ordre_id
  await chargerPhases()
  const ph = phases.value.find(p => p.id === x.id)
  if (ph) modifier(ph)
  await nextTick()
  const el = document.getElementById('fp-sortie')
  if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.focus() }
}
// ===== Contrôle AQL (ISO 2859-1) =====
const AQL_PHASES_FIXES = ['Compression']
const controlesAql = ref([])
const aqlForm = reactive({ phase: '', tailleLot: '', niveau: 'II', aql: 0.65, defauts: 0, commentaire: '' })
function normPhaseAql(x) { return /^(granulation|s[ée]chage)$/i.test(String(x).trim()) ? 'Granulation et Séchage' : x }
const gammeDefinie = computed(() => {
  const pr = (lotSelectionne.value || {}).produits || {}
  return Array.isArray(pr.gamme) && pr.gamme.length > 0
})
const gammeLot = computed(() => {
  const pr = (lotSelectionne.value || {}).produits || {}
  const g = Array.isArray(pr.gamme) ? pr.gamme : []
  const out = []
  for (const x of g) { const n = normPhaseAql(x); if (PHASES.includes(n) && !out.includes(n)) out.push(n) }
  return out.length ? out : PHASES.slice()
})
// Compression + la DERNIÈRE étape de la gamme du produit
// Seules deux étapes ouvrent droit au contrôle AQL : la Compression, et la DERNIÈRE
// étape de la gamme du produit. Si la Compression est déjà la dernière, il n'y en a qu'une.
const phasesEligibles = computed(() => {
  const g = gammeLot.value
  const out = []
  for (const f of AQL_PHASES_FIXES) if (g.includes(f)) out.push(f)
  const derniere = g[g.length - 1]
  if (derniere && !out.includes(derniere)) out.push(derniere)
  return out
})
// Une étape éligible n'est proposée que si elle est effectivement déclarée sur le lot :
// on ne contrôle pas un prélèvement sur une étape qui n'a pas eu lieu.
const phasesAql = computed(() => {
  const declarees = new Set((phases.value || []).map(x => x.phase))
  return phasesEligibles.value.filter(ph => declarees.has(ph))
})
const statutPhaseAql = computed(() => {
  const rec = (phases.value || []).find(x => x.phase === aqlForm.phase)
  return rec ? (rec.statut || '') : ''
})
const tailleLotDefaut = computed(() => {
  const o = lotSelectionne.value || {}
  const pr = o.produits || {}
  const b = Number(o.quantite_theorique) || 0
  const u = Number(pr.unites_par_boite) || 0
  return b > 0 && u > 0 ? b * u : 0
})
const planAql = computed(() => {
  const taille = Number(aqlForm.tailleLot) || 0
  if (taille < 2) return null
  return planPourLot(taille, aqlForm.aql, aqlForm.niveau)
})
const verdictAql = computed(() => {
  const p = planAql.value
  return p ? verdictClasse(aqlForm.defauts, p.ac) : null
})
async function chargerAql() {
  if (!lotId.value) { controlesAql.value = []; return }
  const r = await supabase.from('controles_aql').select('*').eq('ordre_id', lotId.value).order('controle_le', { ascending: false })
  if (r.error) { controlesAql.value = []; return }
  controlesAql.value = Array.isArray(r.data) ? r.data : []
}
// Dernière étape de fabrication selon la gamme du produit
const phaseFinale = computed(() => { const g = gammeLot.value; return g.length ? g[g.length - 1] : null })
// Dernier contrôle AQL par étape (controlesAql est trié du plus récent au plus ancien)
const aqlParPhase = computed(() => {
  const m = {}
  for (const x of controlesAql.value) if (!m[x.phase]) m[x.phase] = x
  return m
})
function estEligibleAql(ph) { return phasesEligibles.value.includes(ph) }
// Diagnostic : déviation FABRICATION marquée au niveau du lot alors qu'aucune étape
// active ne la porte (indicateur resté actif / ancienne donnée).
const devOrpheline = computed(() => {
  const lot = lotSelectionne.value
  if (!lot || !lot.deviation) return false
  return !(phases.value || []).some(p => !!p.deviation)
})
// Déviation CONDITIONNEMENT marquée sur le lot (indépendante des étapes de fabrication).
const devCondActive = computed(() => !!(lotSelectionne.value && lotSelectionne.value.deviation_cond))
async function resyncDeviation() {
  if (!lotId.value) return
  erreur.value = ''; message.value = ''
  await majDatesLot(lotId.value)
  await chargerBase()
  await chargerPhases()
  message.value = devOrpheline.value
    ? 'Resynchronisation effectuée, mais le lot reste marqué en déviation (vérifie la déviation de conditionnement ci-dessous).'
    : 'Statut de déviation de fabrication resynchronisé depuis les étapes : plus aucune déviation active.'
}
async function leverDeviationCond() {
  if (!lotId.value) return
  if (!confirm('Lever la déviation de conditionnement de ce lot ?')) return
  erreur.value = ''; message.value = ''
  const r = await supabase.from('ordres_fabrication').update({ deviation_cond: false }).eq('id', lotId.value)
  if (r.error) { erreur.value = r.error.message; return }
  await chargerBase()
  message.value = 'Déviation de conditionnement levée.'
}
async function enregistrerAql() {
  erreur.value = ''; message.value = ''
  const p = planAql.value
  if (!aqlForm.phase) { erreur.value = 'Choisis l\'étape contrôlée.'; return }
  if (!phasesEligibles.value.includes(aqlForm.phase)) { erreur.value = 'Le contrôle AQL n\'est prévu que pour la Compression et la dernière étape de fabrication.'; return }
  if (!p) { erreur.value = 'Aucun plan d\'échantillonnage : vérifie la taille du lot et l\'AQL choisie.'; return }
  let email = null
  try { const se = await supabase.auth.getSession(); email = se.data && se.data.session ? se.data.session.user.email : null } catch (e) { /* ignore */ }
  const r = await supabase.from('controles_aql').insert({
    ordre_id: lotId.value, phase: aqlForm.phase,
    taille_lot: Number(aqlForm.tailleLot), niveau: aqlForm.niveau,
    lettre: p.lettreLot, taille_echantillon: p.n, controle_100: !!p.cent,
    aql: aqlForm.aql, ac: p.ac, re: p.re, defauts: Number(aqlForm.defauts) || 0,
    verdict: verdictAql.value, commentaire: aqlForm.commentaire.trim() || null, controle_par: email
  })
  if (r.error) { erreur.value = /controles_aql/.test(r.error.message || '') ? 'La table « controles_aql » n\'existe pas encore dans la base : crée-la dans Supabase pour activer l\'enregistrement des contrôles AQL.' : r.error.message; return }
  message.value = 'Contrôle AQL enregistré : ' + verdictAql.value + '.'
  aqlForm.defauts = 0; aqlForm.commentaire = ''
  await chargerAql()
}
async function supprimerAql(x) {
  if (!confirm('Supprimer ce contrôle AQL ?')) return
  const r = await supabase.from('controles_aql').delete().eq('id', x.id)
  if (r.error) { erreur.value = r.error.message; return }
  await chargerAql()
}
function dateHeureAql(v) {
  if (!v) return '—'
  const d = new Date(v)
  return isNaN(d) ? '—' : d.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}
watch(lotId, async () => {
  await chargerAql()
  aqlForm.phase = phasesAql.value[phasesAql.value.length - 1] || ''
  aqlForm.tailleLot = tailleLotDefaut.value || ''
})
const route = useRoute()
onMounted(async () => {
  await chargerBase()
  await chargerACompleter()
  const q = route.query.lot ?? route.query.ordre
  if (q != null && q !== '') {
    const found = lots.value.find(l => String(l.id) === String(q))
    if (found) {
      lotId.value = found.id
      if (route.query.triage != null) await ouvrirPhaseEnTriage()
    }
  }
})
watch(lotId, async () => { await chargerPhases(); remplirQuantites() })
</script>

<template>
  <div class="ph-page">
    <PageHeader title="Suivi de fabrication" tone="blue"
      subtitle="Détail des phases d'un lot — quantités entrée / sortie et rendements." />

    <p v-if="erreur" class="alert">{{ erreur }}</p>
    <p v-if="message" class="ok">{{ message }}</p>

    <div v-if="!lots.length" class="empty-card">
      Aucun lot. Va d'abord dans <strong>Ordres de fabrication</strong> créer un lot — tu pourras ensuite suivre ses phases ici.
    </div>

    <template v-else>
      <section class="card" v-if="aCompleter.length">
        <div class="ac-head" @click="ouvertACompleter = !ouvertACompleter">
          <h2 class="card-title">Phases à compléter <span class="ac-badge" title="Nombre de phases à compléter">{{ aCompleter.length }}</span><span class="ac-kpi" title="Nombre de lots distincts concernés">{{ nbLotsImpactes }} lot{{ nbLotsImpactes > 1 ? 's' : '' }} impacté{{ nbLotsImpactes > 1 ? 's' : '' }}</span></h2>
          <span class="ac-chev">{{ ouvertACompleter ? '▾' : '▸' }}</span>
        </div>
        <div v-show="ouvertACompleter">
          <p class="ac-hint">Lots terminés en fabrication dont une phase n'a pas de quantité sortie. Clique « Corriger » pour ouvrir le lot.</p>
          <div class="ac-filtre">
            <input v-model="filtreAC" type="search" placeholder="Filtrer par n° de lot, code ou désignation…" />
            <span v-if="filtreAC" class="ac-count">{{ aCompleterFiltre.length }} / {{ aCompleter.length }} phase(s)</span>
          </div>
          <div class="ac-scroll">
            <table class="ac-table">
              <thead><tr><th>Lot</th><th>Produit</th><th>Phase</th><th class="ac-r">Entrée (kg)</th><th>Fin fab.</th><th></th></tr></thead>
              <tbody>
                <tr v-for="x in aCompleterFiltre" :key="x.id">
                  <td class="ac-mono">{{ x.ordres_fabrication.numero_lot }}</td>
                  <td><span v-if="x.ordres_fabrication.produits"><strong>{{ x.ordres_fabrication.produits.code_pf }}</strong><span class="ac-desig">{{ x.ordres_fabrication.produits.designation }}</span></span><span v-else>—</span></td>
                  <td>{{ x.phase }}</td>
                  <td class="ac-r">{{ x.quantite_entree != null ? fmt(x.quantite_entree) : '—' }}</td>
                  <td class="ac-nowrap">{{ x.ordres_fabrication.date_fin_fabrication }}</td>
                  <td class="ac-r"><button class="ac-link" @click="allerVersLot(x)">Corriger ›</button></td>
                </tr>
                <tr v-if="filtreAC && !aCompleterFiltre.length"><td colspan="6" class="ac-vide">Aucune phase ne correspond au filtre.</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section class="card">
        <label class="lot-select">Recherche produit / lot
          <input v-model="rechercheLot" type="search" class="lot-search" placeholder="Code produit, désignation ou n° de lot…" />
        </label>
        <label class="lot-select">Lot <span class="lot-count">{{ lotsFiltres.length }}</span>
          <select v-model="lotId">
            <option value="">— Choisir un lot —</option>
            <option v-for="l in lotsFiltres" :key="l.id" :value="l.id">
              {{ l.numero_lot }} · {{ l.produits ? l.produits.code_pf + ' ' + l.produits.designation : '' }}
            </option>
          </select>
          <span v-if="rechercheLot && !lotsFiltres.length" class="lot-vide">Aucun lot ne correspond à « {{ rechercheLot }} ».</span>
        </label>

        <div v-if="lotSelectionne" class="lot-info">
          <div><span class="lbl">Produit</span>{{ lotSelectionne.produits ? lotSelectionne.produits.designation : '—' }}</div>
          <div><span class="lbl">Qté théorique</span>{{ fmt(lotSelectionne.quantite_theorique) }}</div>
          <div><span class="lbl">Statut lot</span>{{ lotSelectionne.statut }}</div>
          <div v-if="rendementGlobal != null" class="rdt-global">
            <span class="lbl">Rendement cumulé</span><strong>{{ fmtPct(rendementGlobal) }}</strong>
          </div>
        </div>
      </section>

      <template v-if="lotId">
        <p v-if="devOrpheline" class="dev-orph">
          ⚠ Ce lot est marqué <strong>en déviation de fabrication</strong>, mais aucune étape active ne porte de déviation (indicateur resté actif / ancienne donnée).
          <button v-if="peutEditer" class="dev-orph-btn" @click="resyncDeviation">Resynchroniser depuis les étapes</button>
        </p>
        <p v-if="devCondActive" class="dev-orph">
          ⚠ Ce lot porte une <strong>déviation de conditionnement</strong> (déclarée sur « Ordres de fabrication »), indépendante des étapes de fabrication.
          <button v-if="peutEditer" class="dev-orph-btn" @click="leverDeviationCond">Lever la déviation conditionnement</button>
        </p>
        <section class="card" v-if="peutEditer">
          <h2 class="card-title">{{ form.id ? 'Modifier la phase' : 'Ajouter une phase' }}</h2>
          <div class="form-grid">
            <label>Phase
              <select v-model="form.phase" @change="onPhaseChange">
                <option v-for="ph in PHASES" :key="ph" :value="ph">{{ ph }}</option>
              </select>
            </label>
            <label>Ligne / équipement — {{ form.phase }}
              <select v-model="form.equipement_id">
                <option value="">—</option>
                <option v-for="e in equipementsFiltres" :key="e.id" :value="e.id">{{ e.code }} — {{ e.nom }}</option>
              </select>
            </label>
            <label>Quantité entrée (kg)<input v-model="form.quantite_entree" type="number" step="any" placeholder="250" :disabled="form.phase === 'Pesée'" :title="form.phase === 'Pesée' ? 'Automatique (poids vrac théorique).' : 'À saisir : poids réel entrant.'" /></label>
            <label>Quantité sortie (kg)<input id="fp-sortie" v-model="form.quantite_sortie" type="number" step="any" placeholder="245" :disabled="form.phase === 'Pesée'" :title="form.phase === 'Pesée' ? 'Automatique.' : 'À saisir : poids réel après pertes.'" /></label>
            <label>Date début<input v-model="form.date_debut" type="date" /></label>
            <label>Date fin<input v-model="form.date_phase" type="date" /></label>
            <label>Statut (automatique)<input :value="form.date_phase ? 'Terminé' : (form.date_debut ? 'En cours' : 'À faire')" disabled title="À faire → En cours (date début) → Terminé (date fin)." /></label>
            <label class="wide">Commentaire<input v-model="form.commentaire" placeholder="Remarque éventuelle" /></label>
            <div class="qa-row">
              <label class="qa-chk qa-dev"><input type="checkbox" v-model="form.deviation" /> Déviation sur cette étape</label>
              <label class="qa-chk qa-tri"><input type="checkbox" v-model="form.en_triage" @change="majTriagePhase" /> Triage sur cette étape</label>
            </div>
            <label v-if="form.deviation" :class="{ wide: !form.en_triage }">Motif de la déviation<input v-model="form.deviation_motif" placeholder="Ex. : arrêt émulseur en cours de lot" /></label>
            <label v-if="form.en_triage">Triage — début<input v-model="form.triage_debut" type="date" /></label>
            <label v-if="form.en_triage">Triage — fin<input id="fp-triage-fin" v-model="form.triage_fin" type="date" title="Tant qu'elle est vide, le lot reste compté « en triage »." /></label>
            <div class="form-actions">
              <button class="btn" @click="enregistrer">{{ form.id ? 'Mettre à jour' : 'Ajouter la phase' }}</button>
              <button v-if="form.id" class="btn ghost" @click="resetForm">Annuler</button>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="card-head">
            <h2 class="card-title">Phases du lot</h2>
            <span class="count">{{ phases.length }}</span>
          </div>
          <div class="table-scroll">
            <table class="grid">
              <thead>
                <tr>
                  <th>Phase</th><th>Ligne</th><th class="right">Entrée (kg)</th><th class="right">Sortie (kg)</th>
                  <th class="right">Rendement</th><th>Début</th><th>Fin</th><th>Statut</th><th>AQL</th><th class="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="p in phases" :key="p.id">
                  <td class="strong">{{ p.phase }}<span v-if="p.deviation" class="dev-tag" :title="p.deviation_motif || 'Déviation déclarée sur cette étape'">déviation</span><span v-if="p.en_triage" class="tri-tag" :class="{ clos: p.triage_fin }" :title="p.triage_fin ? 'Triage clos le ' + p.triage_fin : 'Triage en cours sur cette étape'">triage</span></td>
                  <td>{{ p.equipements ? p.equipements.code : '—' }}</td>
                  <td class="right">{{ fmt(entreeEffective(p)) }}</td>
                  <td class="right">{{ fmt(p.quantite_sortie) }}</td>
                  <td class="right" :class="rendement(p) != null && rendement(p) < 95 ? 'rdt-bas' : ''">{{ fmtPct(rendement(p)) }}</td>
                  <td>{{ fmtDate(p.date_debut) }}</td>
                  <td>{{ fmtDate(p.date_phase) }}</td>
                  <td><span class="badge" :class="classeStatut(p.statut)">{{ p.statut }}</span></td>
                  <td class="aql-cell">
                    <span v-if="aqlParPhase[p.phase]" class="aql-badge" :class="aqlParPhase[p.phase].verdict === 'Refusé' ? 'av-ko' : 'av-ok'" :title="'AQL ' + aqlParPhase[p.phase].verdict + ' — ' + aqlParPhase[p.phase].defauts + ' défaut(s) · Ac ' + aqlParPhase[p.phase].ac + ' / Re ' + aqlParPhase[p.phase].re + (p.phase === phaseFinale ? ' · dernière étape de fabrication' : '')">{{ aqlParPhase[p.phase].verdict }}<span v-if="p.phase === phaseFinale" class="aql-fin-dot" title="Dernière étape de fabrication">★</span></span>
                    <span v-else-if="estEligibleAql(p.phase)" class="aql-attente" title="Contrôle AQL attendu sur cette étape (non encore saisi)">à saisir<span v-if="p.phase === phaseFinale" class="aql-fin-dot" title="Dernière étape de fabrication">★</span></span>
                    <span v-else class="aql-na">—</span>
                  </td>
                  <td class="right nowrap">
                    <template v-if="peutEditer">
                      <button class="link" @click="modifier(p)">Modifier</button>
                      <button v-if="peutSupprimer" class="link danger" @click="desactiver(p)">Supprimer</button>
                    </template>
                  </td>
                </tr>
                <tr v-if="!phases.length"><td colspan="10" class="empty">Aucune phase. Ajoute-en une ci-dessus.</td></tr>
              </tbody>
            </table>
          </div>
        </section>
        <section class="card aql-card" v-if="phasesEligibles.length">
          <h2 class="card-title">Contrôle AQL — ISO 2859-1, échantillonnage simple, contrôle normal</h2>
          <p class="aql-regle">Réservé à la <strong>Compression</strong> et à la <strong>dernière étape de fabrication</strong>. Pour ce produit : {{ phasesEligibles.join(" et ") }}.<span v-if="!gammeDefinie" class="aql-warn"> Gamme non renseignée sur le produit : ces étapes sont déduites de la gamme standard.</span></p>
          <p v-if="!phasesAql.length" class="aql-vide">Aucune de ces étapes n'est encore déclarée sur ce lot. Saisis l'étape dans le tableau ci-dessus, puis reviens ici.</p>
          <div class="form-grid" v-if="peutEditer && phasesAql.length">
            <label>Étape contrôlée<select v-model="aqlForm.phase"><option v-for="ph in phasesAql" :key="ph" :value="ph">{{ ph }}</option></select></label>
            <label>Taille du lot (unités)<input v-model.number="aqlForm.tailleLot" type="number" min="2" /></label>
            <label>Niveau de contrôle<select v-model="aqlForm.niveau"><option v-for="n in NIVEAUX" :key="n" :value="n">{{ n }}</option></select></label>
            <label>AQL<select v-model.number="aqlForm.aql"><option v-for="a in AQLS" :key="a" :value="a">{{ a }}</option></select></label>
          </div>
          <p v-if="phasesAql.length && statutPhaseAql && statutPhaseAql !== 'Terminé'" class="aql-warn-l">Étape « {{ aqlForm.phase }} » au statut « {{ statutPhaseAql }} » : le contrôle sera enregistré, mais l'étape n'est pas close.</p>
          <div v-if="planAql && phasesAql.length" class="aql-plan">
            <span class="aql-pill">Lettre-code <strong>{{ planAql.lettreLot }}</strong></span>
            <span class="aql-pill">Échantillon <strong>{{ planAql.n }}</strong> unités</span>
            <span class="aql-pill">Acceptation <strong>Ac {{ planAql.ac }}</strong> / Rejet <strong>Re {{ planAql.re }}</strong></span>
            <span v-if="planAql.cent" class="aql-pill warn">Échantillon ≥ lot : contrôle à 100 %</span>
            <span v-if="planAql.deplacement" class="aql-pill warn" :title="planAql.deplacement > 0 ? 'La norme renvoie au premier plan en dessous : échantillon plus grand.' : 'La norme renvoie au premier plan au-dessus : échantillon plus petit.'">Plan décalé par la norme ({{ planAql.deplacement > 0 ? "↓" : "↑" }} lettre {{ planAql.lettre }})</span>
          </div>
          <p v-else-if="phasesAql.length" class="aql-vide">Renseigne une taille de lot d'au moins 2 unités pour obtenir un plan.</p>
          <div v-if="planAql && peutEditer" class="aql-pied">
            <label class="aql-def">Défauts trouvés<input v-model.number="aqlForm.defauts" type="number" min="0" class="adef" /></label>
            <input v-model="aqlForm.commentaire" class="aql-com" placeholder="Commentaire (nature des défauts, remarques)" />
            <span class="aql-verdict" :class="verdictAql === 'Refusé' ? 'av-ko' : 'av-ok'">{{ verdictAql }}</span>
            <button class="btn" @click="enregistrerAql">Enregistrer le contrôle</button>
          </div>
          <table v-if="controlesAql.length" class="aql-hist">
            <thead><tr><th>Date</th><th>Étape</th><th class="anum">Lot</th><th class="anum">Éch.</th><th class="anum">AQL</th><th class="anum">Ac / Re</th><th class="anum">Défauts</th><th>Verdict</th><th>Par</th><th></th></tr></thead>
            <tbody>
              <tr v-for="x in controlesAql" :key="x.id">
                <td>{{ dateHeureAql(x.controle_le) }}</td>
                <td>{{ x.phase }}</td>
                <td class="anum">{{ x.taille_lot }}</td>
                <td class="anum">{{ x.taille_echantillon }}<span v-if="x.controle_100" class="a100"> (100 %)</span></td>
                <td class="anum">{{ x.aql }}</td>
                <td class="anum">{{ x.ac }} / {{ x.re }}</td>
                <td class="anum">{{ x.defauts }}</td>
                <td :class="x.verdict === 'Refusé' ? 'av-ko' : 'av-ok'">{{ x.verdict }}</td>
                <td class="apar">{{ x.controle_par || "—" }}</td>
                <td><button v-if="peutSupprimer" class="asup" @click="supprimerAql(x)" title="Supprimer">🗑</button></td>
              </tr>
            </tbody>
          </table>
        </section>
      </template>

      <div v-else class="hint-select">Choisis un lot ci-dessus pour saisir et voir ses phases.</div>
    </template>
  </div>
</template>

<style scoped>
.ph-page { color: #1b2733; }
.ph-head { margin: 4px 0 18px; }
.ph-head h1 { margin: 0; font-size: 24px; letter-spacing: -0.01em; }
.ph-head .sub { margin: 4px 0 0; color: #64748b; font-size: 14px; }

.alert { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; padding: 10px 12px; border-radius: 8px; font-size: 14px; margin: 0 0 12px; }
.ok { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; padding: 10px 12px; border-radius: 8px; font-size: 14px; margin: 0 0 12px; }
.empty-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px; color: #475569; text-align: center; font-size: 15px; }

.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; margin-bottom: 22px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.card-title { margin: 0 0 14px; font-size: 17px; }
.card-head { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
.card-head .card-title { margin: 0; }
.count { background: #f1f5f9; color: #475569; font-size: 12px; font-weight: 600; padding: 2px 9px; border-radius: 999px; }

.lot-select { display: flex; flex-direction: column; font-size: 12px; font-weight: 600; color: #475569; gap: 5px; max-width: 520px; }
.lot-select select { font-size: 14px; padding: 9px 11px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; font-weight: 500; color: #1b2733; }
.lot-select select:focus { outline: 2px solid #0f766e; border-color: #0f766e; }
.lot-select { margin-bottom: 12px; }
.lot-search { font-size: 14px; padding: 9px 11px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; font-weight: 500; color: #1b2733; }
.lot-search:focus { outline: 2px solid #0f766e; border-color: #0f766e; }
.lot-count { display: inline-block; background: #f1f5f9; color: #475569; font-size: 11px; font-weight: 700; padding: 1px 8px; border-radius: 999px; margin-left: 6px; }
.lot-vide { font-size: 12px; color: #b45309; font-weight: 500; }

.lot-info { display: flex; flex-wrap: wrap; gap: 24px; margin-top: 14px; padding-top: 14px; border-top: 1px solid #eef2f6; font-size: 14px; }
.lot-info .lbl { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: .03em; color: #94a3b8; margin-bottom: 2px; }
.rdt-global strong { color: #0f766e; font-size: 16px; }

.form-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; align-items: end; }
.form-grid label { display: flex; flex-direction: column; font-size: 12px; font-weight: 600; color: #475569; gap: 5px; }
.form-grid .wide { grid-column: span 2; }
.form-grid input, .form-grid select { font-size: 14px; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #1b2733; font-weight: 400; }
.form-grid input:focus, .form-grid select:focus { outline: 2px solid #0f766e; border-color: #0f766e; }
.form-grid input:disabled { background: #f1f5f9; color: #64748b; cursor: not-allowed; }
.hint-q { font-weight: 500; font-size: 11px; color: #94a3b8; }
.form-actions { display: flex; gap: 8px; align-items: end; grid-column: 1 / -1; }

.btn { background: #0f766e; color: #fff; border: 0; padding: 9px 16px; border-radius: 8px; font-size: 14px; font-weight: 600; cursor: pointer; white-space: nowrap; }
.btn:hover { background: #0c5f59; }
.btn.ghost { background: #fff; color: #475569; border: 1px solid #cbd5e1; }
.btn.ghost:hover { background: #f8fafc; }

.table-scroll { overflow-x: auto; }
table.grid { width: 100%; border-collapse: collapse; font-size: 14px; }
table.grid th { text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: .03em; color: #64748b; padding: 8px 10px; border-bottom: 2px solid #e2e8f0; white-space: nowrap; }
table.grid td { padding: 9px 10px; border-bottom: 1px solid #eef2f6; white-space: nowrap; }
table.grid tr:hover td { background: #f8fafc; }
.right { text-align: right; }
.nowrap { white-space: nowrap; }
.strong { font-weight: 700; }
.empty { color: #94a3b8; text-align: center; padding: 18px; font-style: italic; }
.rdt-bas { color: #b91c1c; font-weight: 700; }

.badge { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; }
.st-todo { background: #f1f5f9; color: #475569; }
.st-cours { background: #dbeafe; color: #1e40af; }
.st-fini { background: #dcfce7; color: #166534; }

button.link { background: none; border: 0; color: #0f766e; font-size: 13px; font-weight: 600; cursor: pointer; padding: 2px 6px; }
button.link:hover { text-decoration: underline; }
button.link.danger { color: #b91c1c; }

.hint-select { color: #64748b; font-size: 14px; padding: 8px 2px; }

@media (max-width: 820px) {
  .form-grid { grid-template-columns: 1fr 1fr; }
  .form-grid .wide { grid-column: span 2; }
}
.ac-head { display: flex; align-items: center; justify-content: space-between; cursor: pointer; user-select: none; }
.ac-badge { display: inline-block; background: #f59e0b; color: #fff; font-size: 12px; font-weight: 700; padding: 1px 8px; border-radius: 10px; margin-left: 6px; }
.ac-kpi { display: inline-block; background: #e0f2fe; color: #075985; font-size: 12px; font-weight: 700; padding: 1px 8px; border-radius: 10px; margin-left: 6px; border: 1px solid #bae6fd; }
.ac-chev { color: #94a3b8; }
.ac-hint { color: #64748b; font-size: 13px; margin: 8px 0 12px; }
.ac-scroll { overflow-x: auto; }
.ac-table { width: 100%; border-collapse: collapse; font-size: 14px; }
.ac-table th { text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: .03em; color: #64748b; padding: 8px 10px; border-bottom: 2px solid #e2e8f0; white-space: nowrap; }
.ac-table td { padding: 8px 10px; border-bottom: 1px solid #eef2f6; }
.ac-r { text-align: right; }
.ac-mono { font-family: ui-monospace, monospace; font-weight: 600; }
.ac-nowrap { white-space: nowrap; }
.ac-link { background: none; border: 0; color: #2563eb; font-weight: 600; cursor: pointer; font-size: 13px; }
.ac-link:hover { text-decoration: underline; }
.ac-desig { display: block; font-size: 12px; color: #64748b; margin-top: 2px; }
.ac-filtre { display: flex; align-items: center; gap: 12px; margin: 0 0 11px; flex-wrap: wrap; }
.ac-filtre input { flex: 1; min-width: 220px; max-width: 380px; padding: 7px 11px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; }
.ac-count { font-size: 12.5px; color: #64748b; font-weight: 600; }
.ac-vide { text-align: center; color: #94a3b8; padding: 14px; font-style: italic; }
/* Contrôle AQL */
.aql-card { margin-top: 14px; }
.aql-plan { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0; }
.aql-pill { background: #eef2ff; color: #4338ca; border-radius: 999px; padding: 3px 11px; font-size: 12px; font-weight: 700; }
.aql-pill.warn { background: #fef3c7; color: #b45309; }
.aql-vide { font-size: 12px; color: #94a3b8; font-style: italic; margin: 10px 0; }
.aql-regle { font-size: 12px; color: #475569; margin: 0 0 10px; }
.aql-warn { color: #b45309; font-weight: 700; }
.aql-warn-l { font-size: 12px; font-weight: 700; color: #b45309; background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 6px 10px; margin: 10px 0 0; }
.aql-hist { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 16px; }
.aql-hist th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .02em; color: #94a3b8; font-weight: 800; padding: 5px 7px; border-bottom: 1px solid #e2e8f0; }
.aql-hist td { padding: 5px 7px; border-bottom: 1px solid #f1f5f9; color: #1e293b; white-space: nowrap; }
.aql-hist .anum { text-align: right; }
.adef { width: 74px; padding: 3px 6px; border: 1px solid #cbd5e1; border-radius: 6px; font: inherit; font-size: 12px; text-align: right; }
.av-ok { color: #15803d; font-weight: 800; }
.av-ko { color: #dc2626; font-weight: 800; }
.aql-cell { white-space: nowrap; }
.aql-badge { display: inline-flex; align-items: center; gap: 3px; font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 11px; }
.aql-badge.av-ok { background: #dcfce7; border: 1px solid #86efac; }
.aql-badge.av-ko { background: #fee2e2; border: 1px solid #fca5a5; }
.aql-attente { display: inline-flex; align-items: center; gap: 3px; font-size: 10px; font-weight: 700; color: #b45309; background: #fef3c7; border: 1px solid #fde68a; border-radius: 11px; padding: 2px 7px; }
.aql-na { color: #cbd5e1; }
.aql-fin-dot { color: #0ea5e9; font-size: 10px; }
.dev-orph { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; background: #fffbeb; border: 1px solid #fde68a; color: #92400e; border-radius: 8px; padding: 9px 12px; font-size: 12.5px; margin: 0 0 12px; }
.dev-orph-btn { border: 1px solid #d97706; background: #fff; color: #92400e; font-weight: 700; font-size: 12px; border-radius: 6px; padding: 4px 10px; cursor: pointer; white-space: nowrap; }
.dev-orph-btn:hover { background: #fef3c7; }
.aql-pied { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 12px; }
.aql-com { flex: 1; min-width: 220px; padding: 7px 11px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; }
.aql-verdict { font-size: 14px; }
.aql-def { display: flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 700; color: #334155; white-space: nowrap; }
.a100 { font-size: 10px; color: #b45309; font-weight: 700; }
.apar { color: #64748b; }
.asup { background: none; border: 0; cursor: pointer; font-size: 13px; opacity: .6; }
.asup:hover { opacity: 1; }
/* Déviation et triage déclarés à l'étape — les deux cases sur une seule ligne */
.form-grid .qa-row { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 22px; margin: 2px 0 -4px; }
.form-grid .qa-chk { flex-direction: row; align-items: center; gap: 7px; font-size: 13px; font-weight: 700; cursor: pointer; white-space: nowrap; }
.form-grid .qa-chk input[type="checkbox"] { width: 15px; height: 15px; margin: 0; accent-color: currentColor; }
.form-grid .qa-dev { color: #b91c1c; }
.form-grid .qa-tri { color: #b45309; }
.dev-tag { display: inline-block; margin-left: 6px; font-size: 10px; font-weight: 800; padding: 1px 6px; border-radius: 999px; background: #fee2e2; color: #b91c1c; vertical-align: middle; }
.tri-tag { display: inline-block; margin-left: 6px; font-size: 10px; font-weight: 800; padding: 1px 6px; border-radius: 999px; background: #fef3c7; color: #b45309; vertical-align: middle; }
.tri-tag.clos { background: #dcfce7; color: #15803d; }
</style>
