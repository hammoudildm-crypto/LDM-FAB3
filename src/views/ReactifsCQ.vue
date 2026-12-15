<script setup>
import { ref, reactive, computed, onMounted, inject } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'

const peutEditer = inject('peutEditer', ref(false))

const reactifs = ref([])
const chargement = ref(true)
const erreur = ref('')
const tableManquante = ref(false)
const filtre = ref('tous')
const rech = ref('')
const solTout = ref(false)
const ongletActif = ref('inventaire')   // inventaire | budget | alertes | solutions

const TYPES = [['reactif', 'Réactif'], ['solvant', 'Solvant'], ['etalon', 'Étalon / référence'], ['solution', 'Solution titrée'], ['indicateur', 'Indicateur / autre']]
const CONS = [['ambiant', 'Ambiant'], ['frigo', '2–8 °C (réfrigéré)'], ['congelateur', 'Congélateur']]
const typeLabel = (t) => (TYPES.find(x => x[0] === t) || [, t])[1]

onMounted(async () => {
  try {
    const { data, error } = await supabase.from('reactifs_cq').select('*').eq('actif', true).order('date_peremption', { ascending: true })
    if (error) {
      if (/relation|does not exist|schema cache|not find/i.test(error.message || '')) tableManquante.value = true
      else erreur.value = error.message
    } else reactifs.value = data || []
  } catch (e) { erreur.value = String(e) }
  chargement.value = false
  chargerBudget()
})

// ---------- helpers dates / péremption ----------
const auj = new Date(); auj.setHours(0, 0, 0, 0)
function jours(d) { if (!d) return null; const x = new Date(d); if (isNaN(x)) return null; x.setHours(0, 0, 0, 0); return Math.round((x - auj) / 86400000) }
function expOuv(r) { if (!r.date_ouverture || !r.validite_ouv_jours) return null; const x = new Date(r.date_ouverture); if (isNaN(x)) return null; x.setDate(x.getDate() + Number(r.validite_ouv_jours)); return x }
// péremption effective = la plus proche entre péremption fabricant et validité après ouverture
function expEff(r) {
  const dates = []
  if (r.date_peremption) { const a = new Date(r.date_peremption); if (!isNaN(a)) dates.push(a) }
  const o = expOuv(r); if (o) dates.push(o)
  if (!dates.length) return null
  return new Date(Math.min(...dates.map(d => d.getTime())))
}
function joursEff(r) { const e = expEff(r); if (!e) return null; e.setHours(0, 0, 0, 0); return Math.round((e - auj) / 86400000) }
const estPerime = (r) => { const j = joursEff(r); return j != null && j < 0 }
const aPerimer = (r) => { const j = joursEff(r); return j != null && j >= 0 && j < 30 }
const sousSeuil = (r) => Number(r.seuil_mini) > 0 && Number(r.quantite) < Number(r.seuil_mini)
const estOuvert = (r) => !!r.date_ouverture
const ouvertDepasse = (r) => { const o = expOuv(r); if (!o) return false; o.setHours(0, 0, 0, 0); return o < auj }
const ouvertSurveiller = (r) => { if (!estOuvert(r)) return false; const o = expOuv(r); if (!o) return false; o.setHours(0, 0, 0, 0); return Math.round((o - auj) / 86400000) <= 15 }
const estSolution = (r) => r.type === 'solution'
const aRetitrer = (r) => { if (!estSolution(r) || !r.date_retitrage) return false; const j = jours(r.date_retitrage); return j != null && j <= 0 }
const retitrageBientot = (r) => { if (!estSolution(r) || !r.date_retitrage) return false; const j = jours(r.date_retitrage); return j != null && j > 0 && j <= 15 }
const coaManquant = (r) => !r.coa && r.type !== 'solution'

function statutDe(r) {
  if (estPerime(r)) return { k: 'exp', label: 'Périmé' }
  if (r.statut === 'quarantaine') return { k: 'quar', label: 'Quarantaine' }
  if (estOuvert(r)) return { k: 'open', label: 'Ouvert' }
  return { k: 'ok', label: r.type === 'solution' ? 'En stock' : 'Scellé' }
}

// ---------- KPI ----------
const kEnStock = computed(() => reactifs.value.length)
const kAPerimer = computed(() => reactifs.value.filter(aPerimer).length)
const kAPerimer15 = computed(() => reactifs.value.filter(r => { const j = joursEff(r); return j != null && j >= 0 && j < 15 }).length)
const kPerimes = computed(() => reactifs.value.filter(estPerime).length)
const kSousSeuil = computed(() => reactifs.value.filter(sousSeuil).length)
const kOuvertsSurv = computed(() => reactifs.value.filter(ouvertSurveiller).length)
const kARetitrer = computed(() => reactifs.value.filter(aRetitrer).length)
const kCoaManq = computed(() => reactifs.value.filter(coaManquant).length)
const kOuvertDepasse = computed(() => reactifs.value.filter(r => estOuvert(r) && ouvertDepasse(r)).length)
const alertesN = computed(() => kPerimes.value + kAPerimer.value + kSousSeuil.value + kOuvertDepasse.value + kARetitrer.value + kCoaManq.value)

// ---------- liste filtrée ----------
const aUneAlerte = (r) => estPerime(r) || aPerimer(r) || sousSeuil(r) || ouvertSurveiller(r) || aRetitrer(r)
const reactifsTries = computed(() => [...reactifs.value].sort((a, b) => {
  const ja = joursEff(a), jb = joursEff(b)
  if (ja == null && jb == null) return String(a.designation).localeCompare(String(b.designation))
  if (ja == null) return 1
  if (jb == null) return -1
  return ja - jb
}))
const liste = computed(() => {
  const q = rech.value.trim().toLowerCase()
  return reactifsTries.value.filter(r => {
    if (filtre.value === 'alertes' && !aUneAlerte(r)) return false
    if (['ambiant', 'frigo', 'congelateur'].includes(filtre.value) && r.conservation !== filtre.value) return false
    if (q && !((r.designation || '') + ' ' + (r.reference || '') + ' ' + (r.lot || '') + ' ' + (r.fournisseur || '') + ' ' + (r.emplacement || '')).toLowerCase().includes(q)) return false
    return true
  })
})
const solutions = computed(() => reactifsTries.value.filter(estSolution))
const solutionsAff = computed(() => solTout.value ? solutions.value : solutions.value.slice(0, 10))

// conservation
const consRepart = computed(() => {
  const m = { frigo: 0, ambiant: 0, congelateur: 0 }
  for (const r of reactifs.value) m[r.conservation] = (m[r.conservation] || 0) + 1
  const max = Math.max(1, m.frigo, m.ambiant, m.congelateur)
  return { ...m, max }
})

// ---------- format ----------
function fmt(n) { const v = Number(n); if (!isFinite(v)) return '0'; return v.toLocaleString('fr-FR', { maximumFractionDigits: 3 }) }
function fmtDate(d) { if (!d) return '—'; const x = new Date(d); return isNaN(x) ? '—' : x.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' }) }
function fmtJMcourt(d) { if (!d) return ''; const x = new Date(d); return isNaN(x) ? '' : x.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) }
function badgePerem(r) {
  const j = joursEff(r)
  if (j == null) return { cls: '', d: '—', s: '' }
  if (j < 0) return { cls: 'bad', d: j, s: 'PÉRIMÉ' }
  return { cls: j < 30 ? (j < 15 ? 'bad' : 'warn') : '', d: 'J-' + j, s: fmtJMcourt(expEff(r)) }
}
function fillStock(r) {
  const s = Number(r.seuil_mini) || 0, q = Number(r.quantite) || 0
  if (s <= 0) return Math.min(100, q > 0 ? 80 : 0)
  return Math.max(4, Math.min(100, (q / (s * 2)) * 100))
}
const consTag = { frigo: ['t-frigo', '❄ 2–8 °C'], ambiant: ['t-amb', '🌡 Ambiant'], congelateur: ['t-cong', '🧊 Congélateur'] }

// ---------- CRUD ----------
const modalOuvert = ref(false)
const enreg = ref(false)
const form = reactive({})
const FORM_VIDE = () => ({ id: null, designation: '', type: 'reactif', reference: '', fournisseur: '', lot: '', coa: '', quantite: 0, unite: '', prix_unitaire: null, seuil_mini: 0, conservation: 'ambiant', emplacement: '', date_reception: '', date_peremption: '', date_ouverture: '', validite_ouv_jours: null, titre: '', facteur: null, date_preparation: '', prepare_par: '', date_retitrage: '', statut: '', commentaire: '' })
// Protection : la consultation se fait dans le panneau détail (lecture seule) ;
// le modal d'édition suit les modifications (indicateur « Modifié » + garde à la fermeture).
const ficheSnap = ref('')
const ficheEtat = computed(() => JSON.stringify(form))
const ficheModifiee = computed(() => modalOuvert.value && ficheEtat.value !== ficheSnap.value)
function snapFiche() { ficheSnap.value = JSON.stringify(form) }
function ouvrirAjout() { Object.assign(form, FORM_VIDE()); modalOuvert.value = true; snapFiche() }
function ouvrirEdit(r) { Object.assign(form, FORM_VIDE(), r); modalOuvert.value = true; snapFiche() }
function fermer() { if (ficheModifiee.value && !confirm('Modifications non enregistrées. Fermer sans enregistrer ?')) return; modalOuvert.value = false }
function payload() {
  const p = {}
  for (const k of ['designation', 'type', 'reference', 'fournisseur', 'lot', 'coa', 'unite', 'conservation', 'emplacement', 'titre', 'prepare_par', 'statut', 'commentaire']) p[k] = form[k] || null
  for (const k of ['quantite', 'seuil_mini', 'facteur', 'validite_ouv_jours', 'prix_unitaire']) p[k] = (form[k] === '' || form[k] == null) ? null : Number(form[k])
  for (const k of ['date_reception', 'date_peremption', 'date_ouverture', 'date_preparation', 'date_retitrage']) p[k] = form[k] || null
  p.quantite = p.quantite || 0; p.seuil_mini = p.seuil_mini || 0
  return p
}
async function sauver() {
  if (!form.designation) { erreur.value = 'La désignation est obligatoire.'; return }
  enreg.value = true; erreur.value = ''
  try {
    if (form.id) {
      const r = await supabase.from('reactifs_cq').update(payload()).eq('id', form.id).select('*').single()
      if (r.error) throw r.error
      const i = reactifs.value.findIndex(x => x.id === form.id); if (i >= 0) reactifs.value[i] = r.data
    } else {
      const r = await supabase.from('reactifs_cq').insert(payload()).select('*').single()
      if (r.error) throw r.error
      reactifs.value.push(r.data)
    }
    modalOuvert.value = false
  } catch (e) { erreur.value = (e && e.message) || String(e) }
  enreg.value = false
}
async function supprimer() {
  if (!form.id || !confirm('Supprimer ce réactif de l\'inventaire ?')) return
  enreg.value = true
  try {
    const r = await supabase.from('reactifs_cq').update({ actif: false }).eq('id', form.id)
    if (r.error) throw r.error
    reactifs.value = reactifs.value.filter(x => x.id !== form.id)
    modalOuvert.value = false
  } catch (e) { erreur.value = (e && e.message) || String(e) }
  enreg.value = false
}

// ---------- détail d'un réactif + journal des mouvements ----------
const detailOuvert = ref(false)
const detailR = ref(null)
const mouvements = ref([])
const mvtChargement = ref(false)
const mvtManquante = ref(false)
const mvType = ref('')          // '' = aucun formulaire ouvert ; sinon entree|sortie|ajustement|rebut|ouverture
const mvEnreg = ref(false)
const mvForm = reactive({})
const MV_VIDE = () => ({ quantite: null, prix_unitaire: null, date_mouvement: new Date().toISOString().slice(0, 10), operateur: '', motif: '', lot: '', fournisseur: '', coa: '', date_peremption: '', commentaire: '' })
const MV_TYPES = [['entree', '＋ Entrée'], ['sortie', '－ Sortie'], ['ajustement', '± Ajustement'], ['rebut', '🗑 Rebut'], ['ouverture', '🔓 Ouverture']]
const MV_LABEL = { entree: 'Entrée', sortie: 'Sortie', ajustement: 'Ajustement', rebut: 'Rebut', ouverture: 'Ouverture' }

async function ouvrirDetail(r) {
  detailR.value = r; detailOuvert.value = true; mvType.value = ''
  mouvements.value = []; mvtManquante.value = false; mvtChargement.value = true
  try {
    const { data, error } = await supabase.from('reactifs_mouvements').select('*').eq('reactif_id', r.id).order('date_mouvement', { ascending: false }).order('id', { ascending: false })
    if (error) { if (/relation|does not exist|schema cache|not find/i.test(error.message || '')) mvtManquante.value = true; else erreur.value = error.message }
    else mouvements.value = data || []
  } catch (e) { erreur.value = String(e) }
  mvtChargement.value = false
}
function fermerDetail() { detailOuvert.value = false; detailR.value = null; mvType.value = '' }
function ouvrirMvt(t) { mvType.value = t; Object.assign(mvForm, MV_VIDE()); if (t === 'ajustement') mvForm.quantite = Number(detailR.value && detailR.value.quantite) || 0 }
function annulerMvt() { mvType.value = '' }
function editerFiche() { const r = detailR.value; fermerDetail(); if (r) ouvrirEdit(r) }

const mvStockApres = computed(() => {
  const r = detailR.value; if (!r) return 0
  const old = Number(r.quantite) || 0, q = Number(mvForm.quantite) || 0
  if (mvType.value === 'entree') return old + q
  if (mvType.value === 'sortie' || mvType.value === 'rebut') return old - q
  if (mvType.value === 'ajustement') return q
  return old
})
function mvtQteTxt(m) {
  if (m.type === 'ouverture') return '—'
  const q = Number(m.quantite) || 0
  return (q > 0 ? '+' : '') + fmt(q) + (detailR.value && detailR.value.unite ? ' ' + detailR.value.unite : '')
}

async function sauverMvt() {
  const r = detailR.value; if (!r) return
  const t = mvType.value, q = Number(mvForm.quantite) || 0
  if (t !== 'ouverture' && t !== 'ajustement' && !(q > 0)) { erreur.value = 'Quantité invalide.'; return }
  mvEnreg.value = true; erreur.value = ''
  const old = Number(r.quantite) || 0
  let delta = 0, stockApres = old
  if (t === 'entree') { delta = q; stockApres = old + q }
  else if (t === 'sortie' || t === 'rebut') { delta = -q; stockApres = old - q }
  else if (t === 'ajustement') { stockApres = q; delta = q - old }
  // prix : à l'entrée = prix d'achat saisi ; sinon = prix courant du réactif (fige la valorisation de la sortie)
  const puAchat = Number(mvForm.prix_unitaire) > 0 ? Number(mvForm.prix_unitaire) : null
  const puMvt = t === 'entree' ? puAchat : (Number(r.prix_unitaire) > 0 ? Number(r.prix_unitaire) : null)
  const mvt = {
    reactif_id: r.id, type: t, quantite: delta, stock_apres: stockApres,
    prix_unitaire: puMvt,
    date_mouvement: mvForm.date_mouvement || new Date().toISOString().slice(0, 10),
    motif: mvForm.motif || null, operateur: mvForm.operateur || null,
    lot: t === 'entree' ? (mvForm.lot || null) : null,
    fournisseur: t === 'entree' ? (mvForm.fournisseur || null) : null,
    coa: t === 'entree' ? (mvForm.coa || null) : null,
    date_peremption: t === 'entree' ? (mvForm.date_peremption || null) : null,
    commentaire: mvForm.commentaire || null
  }
  try {
    // 1) journaliser d'abord : si la table n'existe pas, on n'altère pas le stock
    const ins = await supabase.from('reactifs_mouvements').insert(mvt).select('*').single()
    if (ins.error) { if (/relation|does not exist|schema cache|not find/i.test(ins.error.message || '')) mvtManquante.value = true; throw ins.error }
    // 2) répercuter sur la fiche réactif
    const maj = { quantite: stockApres }
    if (t === 'ouverture' && !r.date_ouverture) maj.date_ouverture = mvt.date_mouvement
    if (t === 'entree') { if (mvForm.lot) maj.lot = mvForm.lot; if (mvForm.fournisseur) maj.fournisseur = mvForm.fournisseur; if (mvForm.coa) maj.coa = mvForm.coa; if (mvForm.date_peremption) maj.date_peremption = mvForm.date_peremption; if (puAchat != null) maj.prix_unitaire = puAchat }
    const up = await supabase.from('reactifs_cq').update(maj).eq('id', r.id).select('*').single()
    if (up.error) throw up.error
    const i = reactifs.value.findIndex(x => x.id === r.id); if (i >= 0) reactifs.value[i] = up.data
    detailR.value = up.data
    mouvements.value.unshift(ins.data)
    // mise à jour du cockpit budget en direct
    mvtAnnee.value.push({ reactif_id: r.id, type: t, quantite: delta, prix_unitaire: puMvt, date_mouvement: mvt.date_mouvement })
    mvType.value = ''
  } catch (e) { erreur.value = (e && e.message) || String(e) }
  mvEnreg.value = false
}

function exportCSV() {
  const cols = ['designation', 'type', 'reference', 'fournisseur', 'lot', 'coa', 'quantite', 'unite', 'prix_unitaire', 'seuil_mini', 'conservation', 'emplacement', 'date_reception', 'date_peremption', 'date_ouverture', 'validite_ouv_jours', 'titre', 'facteur', 'date_preparation', 'prepare_par', 'date_retitrage', 'statut']
  const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'
  const lignes = [cols.join(';')]
  for (const r of reactifsTries.value) lignes.push(cols.map(c => esc(r[c])).join(';'))
  const blob = new Blob(['﻿' + lignes.join('\n')], { type: 'text/csv;charset=utf-8;' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'reactifs_cq.csv'; a.click()
}

// ---------- Suivi budget réactifs ----------
// Empêche la molette de modifier une valeur saisie au survol du champ
function noWheel(e) { if (document.activeElement === e.target) { e.preventDefault(); e.target.blur() } }

const annee = new Date().getFullYear()
const moisCourant = new Date().getMonth()            // 0–11
const budgetAnnuel = ref(0)                          // montant alloué pour l'année
const budgetTable = ref(true)                        // table reactifs_budget présente
const mvtAnnee = ref([])                             // tous les mouvements de l'année (toutes références)
const editBudget = ref(false)
const budgetSaisie = ref(0)
const budgetEnreg = ref(false)
const MOIS1 = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D']
const MOIS3 = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']

async function chargerBudget() {
  // budget alloué de l'année
  try {
    const { data, error } = await supabase.from('reactifs_budget').select('*').eq('annee', annee).maybeSingle()
    if (error) { if (/relation|does not exist|schema cache|not find/i.test(error.message || '')) budgetTable.value = false }
    else if (data) budgetAnnuel.value = Number(data.montant) || 0
  } catch (e) { /* silencieux */ }
  // mouvements de l'année (toutes références) pour valoriser achats / consommation
  try {
    const { data, error } = await supabase.from('reactifs_mouvements')
      .select('reactif_id,type,quantite,prix_unitaire,date_mouvement').gte('date_mouvement', annee + '-01-01')
    if (!error) mvtAnnee.value = data || []
  } catch (e) { /* silencieux */ }
}

function fmtDA(n) { const v = Number(n); if (!isFinite(v)) return '0'; return v.toLocaleString('fr-FR', { maximumFractionDigits: 0 }) }
const prixDe = (r) => Number(r.prix_unitaire) || 0
const valoStock = computed(() => reactifs.value.reduce((s, r) => s + (Number(r.quantite) || 0) * prixDe(r), 0))
const reactifsSansPrix = computed(() => reactifs.value.filter(r => (Number(r.quantite) || 0) > 0 && !(prixDe(r) > 0)).length)
const prixParId = computed(() => { const m = {}; for (const r of reactifs.value) m[r.id] = prixDe(r); return m })
// valeur d'un mouvement : prix du mouvement si connu, sinon prix courant du réactif
function mvtValeur(m) { const pu = Number(m.prix_unitaire) > 0 ? Number(m.prix_unitaire) : (prixParId.value[m.reactif_id] || 0); return Math.abs(Number(m.quantite) || 0) * pu }
const estAchat = (m) => m.type === 'entree'
const estConso = (m) => m.type === 'sortie' || m.type === 'rebut'
const achatsAnnee = computed(() => mvtAnnee.value.filter(estAchat).reduce((s, m) => s + mvtValeur(m), 0))
const achatsMois = computed(() => mvtAnnee.value.filter(m => estAchat(m) && new Date(m.date_mouvement).getMonth() === moisCourant).reduce((s, m) => s + mvtValeur(m), 0))
const consoMois = computed(() => mvtAnnee.value.filter(m => estConso(m) && new Date(m.date_mouvement).getMonth() === moisCourant).reduce((s, m) => s + mvtValeur(m), 0))
const depense = computed(() => achatsAnnee.value)        // budget suivi sur les achats
const reste = computed(() => budgetAnnuel.value - depense.value)
const pctBudget = computed(() => budgetAnnuel.value > 0 ? Math.min(100, depense.value / budgetAnnuel.value * 100) : 0)
const budgetDepasse = computed(() => budgetAnnuel.value > 0 && depense.value > budgetAnnuel.value)
const serieMois = computed(() => {
  const A = Array(12).fill(0), C = Array(12).fill(0)
  for (const m of mvtAnnee.value) { const d = new Date(m.date_mouvement); if (isNaN(d)) continue; const i = d.getMonth(); if (estAchat(m)) A[i] += mvtValeur(m); else if (estConso(m)) C[i] += mvtValeur(m) }
  return { A, C, max: Math.max(1, ...A, ...C) }
})
const topValeur = computed(() => reactifs.value
  .map(r => ({ id: r.id, nom: r.designation, unite: r.unite, prix: prixDe(r), qte: Number(r.quantite) || 0, val: (Number(r.quantite) || 0) * prixDe(r) }))
  .filter(x => x.val > 0).sort((a, b) => b.val - a.val).slice(0, 6))
const topMax = computed(() => Math.max(1, ...topValeur.value.map(x => x.val)))

function ouvrirEditBudget() { budgetSaisie.value = budgetAnnuel.value; editBudget.value = true }
async function sauverBudget() {
  budgetEnreg.value = true; erreur.value = ''
  try {
    const montant = Number(budgetSaisie.value) || 0
    const { data, error } = await supabase.from('reactifs_budget')
      .upsert({ annee, montant, devise: 'DA', updated_at: new Date().toISOString() }, { onConflict: 'annee' }).select('*').single()
    if (error) { if (/relation|does not exist|schema cache|not find/i.test(error.message || '')) budgetTable.value = false; throw error }
    budgetAnnuel.value = Number(data.montant) || 0
    editBudget.value = false
  } catch (e) { erreur.value = (e && e.message) || String(e) }
  budgetEnreg.value = false
}

// ---------- Import Excel / CSV ----------
const importOuvert = ref(false)
const importLignes = ref([])
const importApercu = ref([])
const importErreurs = ref(0)
const importNom = ref('')
const importEnreg = ref(false)
const importChargement = ref(false)
const fichierInput = ref(null)

const COLS = [
  ['designation', ['designation', 'nom', 'libelle', 'produit', 'reactif']],
  ['type', ['type', 'categorie']],
  ['reference', ['reference', 'ref']],
  ['fournisseur', ['fournisseur', 'supplier', 'marque']],
  ['lot', ['lot', 'n lot', 'numero de lot', 'batch']],
  ['coa', ['coa', 'certificat', 'n coa']],
  ['quantite', ['quantite', 'qte', 'stock', 'quantity']],
  ['unite', ['unite', 'u', 'unit']],
  ['prix_unitaire', ['prix unitaire', 'prix', 'prix u', 'pu', 'cout', 'prix da']],
  ['seuil_mini', ['seuil mini', 'seuil', 'seuil minimum', 'stock mini']],
  ['conservation', ['conservation', 'stockage', 'temperature']],
  ['emplacement', ['emplacement', 'localisation', 'armoire', 'lieu']],
  ['date_reception', ['date reception', 'reception', 'recu le']],
  ['date_peremption', ['date peremption', 'peremption', 'expiration', 'expire']],
]
function norm(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[._\-()]+/g, ' ').replace(/\s+/g, ' ').trim() }
function mapCle(entete) { const n = norm(entete); for (const [champ, alias] of COLS) { if (alias.some(a => norm(a) === n)) return champ } return null }
const CONS_MAP = { frigo: 'frigo', refrigere: 'frigo', '2 8': 'frigo', froid: 'frigo', ambiant: 'ambiant', ambiante: 'ambiant', congelateur: 'congelateur', congele: 'congelateur' }
function toISO(v) {
  if (v == null || v === '') return null
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10)
  const s = String(v).trim()
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/); if (m) { let a = m[3]; if (a.length === 2) a = '20' + a; return `${a}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` }
  const d = new Date(s); return isNaN(d) ? null : d.toISOString().slice(0, 10)
}

let XLSXlib = null
async function ensureXLSX() {
  if (XLSXlib) return XLSXlib
  await new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/package/dist/xlsx.full.min.js'; sc.onload = res; sc.onerror = () => rej(new Error('Chargement de la librairie Excel impossible (vérifie la connexion).')); document.head.appendChild(sc) })
  XLSXlib = window.XLSX; return XLSXlib
}

function ouvrirImport() { importOuvert.value = true; importLignes.value = []; importApercu.value = []; importErreurs.value = 0; importNom.value = ''; erreur.value = ''; if (fichierInput.value) fichierInput.value.value = '' }
function fermerImport() { importOuvert.value = false }
function choisirFichier() { if (fichierInput.value) fichierInput.value.click() }

async function onFichier(e) {
  const f = e.target.files && e.target.files[0]; if (!f) return
  importNom.value = f.name; importChargement.value = true; erreur.value = ''
  try {
    const XLSX = await ensureXLSX()
    const buf = await f.arrayBuffer()
    const wb = XLSX.read(buf, { type: 'array', cellDates: true })
    const ws = wb.Sheets[wb.SheetNames[0]]
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false, raw: true })
    if (!rows.length) { erreur.value = 'Fichier vide.'; importChargement.value = false; return }
    const entetes = (rows[0] || []).map(mapCle)
    if (!entetes.includes('designation')) { erreur.value = 'Colonne « Désignation » introuvable dans la 1re ligne. Utilise le modèle.'; importChargement.value = false; return }
    const lignes = [], apercu = []; let err = 0
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i]; if (!r || !r.length) continue
      const o = {}
      for (let c = 0; c < entetes.length; c++) if (entetes[c]) o[entetes[c]] = r[c]
      if (o.designation == null || String(o.designation).trim() === '') { if (Object.values(o).some(v => v != null && v !== '')) err++; continue }
      let type = o.type ? norm(o.type).split(' ')[0] : 'reactif'
      if (!['reactif', 'solvant', 'etalon', 'solution', 'indicateur'].includes(type)) type = 'reactif'
      const l = {
        designation: String(o.designation).trim(), type,
        reference: o.reference != null && o.reference !== '' ? String(o.reference).trim() : null,
        fournisseur: o.fournisseur != null && o.fournisseur !== '' ? String(o.fournisseur).trim() : null,
        lot: o.lot != null && o.lot !== '' ? String(o.lot).trim() : null,
        coa: o.coa != null && o.coa !== '' ? String(o.coa).trim() : null,
        quantite: Number(o.quantite) || 0,
        unite: o.unite != null && o.unite !== '' ? String(o.unite).trim() : null,
        prix_unitaire: o.prix_unitaire != null && o.prix_unitaire !== '' ? Number(o.prix_unitaire) : null,
        seuil_mini: Number(o.seuil_mini) || 0,
        conservation: o.conservation ? (CONS_MAP[norm(o.conservation)] || 'ambiant') : 'ambiant',
        emplacement: o.emplacement != null && o.emplacement !== '' ? String(o.emplacement).trim() : null,
        date_reception: toISO(o.date_reception),
        date_peremption: toISO(o.date_peremption),
      }
      lignes.push(l)
      apercu.push({ designation: l.designation, fournisseur: l.fournisseur, quantite: l.quantite, unite: l.unite, date_peremption: l.date_peremption })
    }
    importLignes.value = lignes; importApercu.value = apercu; importErreurs.value = err
    if (!lignes.length) erreur.value = 'Aucune ligne valide à importer.'
  } catch (ex) { erreur.value = (ex && ex.message) || String(ex) }
  importChargement.value = false
}

async function lancerImport() {
  if (!importLignes.value.length) return
  importEnreg.value = true; erreur.value = ''
  try {
    const { data, error } = await supabase.from('reactifs_cq').insert(importLignes.value).select('*')
    if (error) throw error
    if (data) reactifs.value.push(...data)
    importOuvert.value = false
  } catch (ex) { erreur.value = (ex && ex.message) || String(ex) }
  importEnreg.value = false
}

function telechargerModele() {
  const cols = ['Désignation', 'Type', 'Référence', 'Fournisseur', 'Lot', 'CoA', 'Quantité', 'Unité', 'Prix unitaire', 'Seuil mini', 'Conservation', 'Emplacement', 'Date réception', 'Péremption']
  const ex = ['Acétonitrile HPLC', 'solvant', 'REF-123', 'Merck', 'AZ1', 'COA-9', '24', 'L', '18500', '5', 'ambiant', 'Armoire A1', '2026-01-10', '2027-08-12']
  const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'
  const blob = new Blob(['﻿' + [cols.map(esc).join(';'), ex.map(esc).join(';')].join('\n')], { type: 'text/csv;charset=utf-8;' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'modele_reactifs.csv'; a.click()
}
</script>

<template>
  <div class="de-page rc">
    <PageHeader title="Réactifs — Contrôle qualité" tone="green" />

    <p v-if="erreur" class="rc-err">{{ erreur }}</p>
    <p v-if="chargement" class="muted">Chargement…</p>

    <div v-else-if="tableManquante" class="rc-empty">
      <h3>Volet prêt — table à créer</h3>
      <p>La table <code>reactifs_cq</code> n'existe pas encore dans Supabase. Exécute la migration <code>040_reactifs_cq.sql</code> (fournie), puis recharge la page.</p>
    </div>

    <template v-else>
      <!-- Barre d'actions -->
      <div class="rc-top">
        <span class="rc-sp"></span>
        <button v-if="peutEditer" class="rc-btn ghost" @click="ouvrirImport">⬆ Importer</button>
        <button class="rc-btn ghost" @click="exportCSV">↧ Export</button>
        <button v-if="peutEditer" class="rc-btn" @click="ouvrirAjout">+ Réactif</button>
        <input ref="fichierInput" type="file" accept=".xlsx,.xls,.csv" style="display:none" @change="onFichier" />
      </div>

      <!-- KPI -->
      <div class="rc-kpis">
        <div class="rc-kpi"><div class="rc-edge e-grn"></div><div class="rc-lab">Réactifs en stock</div><div class="rc-val">{{ kEnStock }}</div><div class="rc-meta">références actives</div></div>
        <div class="rc-kpi"><div class="rc-edge" :class="kAPerimer ? 'e-amber' : 'e-slate'"></div><div class="rc-lab">À périmer &lt; 30 j</div><div class="rc-val" :class="{ amber: kAPerimer }">{{ kAPerimer }}</div><div class="rc-meta">dont {{ kAPerimer15 }} &lt; 15 j</div></div>
        <div class="rc-kpi"><div class="rc-edge" :class="kPerimes ? 'e-red' : 'e-slate'"></div><div class="rc-lab">Périmés</div><div class="rc-val" :class="{ bad: kPerimes }">{{ kPerimes }}</div><div class="rc-meta">à écarter / détruire</div></div>
        <div class="rc-kpi"><div class="rc-edge" :class="kSousSeuil ? 'e-red' : 'e-slate'"></div><div class="rc-lab">Sous le seuil mini</div><div class="rc-val" :class="{ bad: kSousSeuil }">{{ kSousSeuil }}</div><div class="rc-meta">à recommander</div></div>
        <div class="rc-kpi"><div class="rc-edge" :class="kOuvertsSurv ? 'e-amber' : 'e-slate'"></div><div class="rc-lab">Flacons ouverts à surveiller</div><div class="rc-val" :class="{ amber: kOuvertsSurv }">{{ kOuvertsSurv }}</div><div class="rc-meta">validité après ouverture</div></div>
        <div class="rc-kpi"><div class="rc-edge" :class="kARetitrer ? 'e-teal' : 'e-slate'"></div><div class="rc-lab">Solutions à retitrer</div><div class="rc-val">{{ kARetitrer }}</div><div class="rc-meta">titrage &gt; validité</div></div>
      </div>

      <!-- Barre d'onglets -->
      <div class="rc-tabs">
        <button class="rc-tab" :class="{ on: ongletActif === 'inventaire' }" @click="ongletActif = 'inventaire'">
          <span class="ic">📦</span>Inventaire<span class="tb">{{ kEnStock }}</span>
        </button>
        <button class="rc-tab" :class="{ on: ongletActif === 'budget' }" @click="ongletActif = 'budget'">
          <span class="ic">💰</span>Budget réactifs
        </button>
        <button class="rc-tab" :class="{ on: ongletActif === 'alertes' }" @click="ongletActif = 'alertes'">
          <span class="ic">⚠️</span>Alertes<span v-if="alertesN" class="tb red">{{ alertesN }}</span>
        </button>
        <button class="rc-tab" :class="{ on: ongletActif === 'solutions' }" @click="ongletActif = 'solutions'">
          <span class="ic">🧪</span>Solutions titrées<span class="tb">{{ solutions.length }}</span>
        </button>
      </div>

      <!-- Onglet Budget : Suivi budget réactifs -->
      <section v-show="ongletActif === 'budget'" class="card rc-bud">
        <div class="rc-ch">
          <h2>Suivi budget réactifs</h2><span class="rc-cnt">{{ annee }}</span>
        </div>
        <div class="bud-body">
          <p v-if="!budgetTable" class="rc-err">Table <code>reactifs_budget</code> absente — exécute la migration <code>044_reactifs_budget.sql</code> (ajoute aussi le prix unitaire), puis recharge.</p>

          <!-- bandeau budget -->
          <div class="bud-hero">
            <div class="bud-h">
              <div class="bud-lab">Budget alloué {{ annee }}</div>
              <div v-if="!editBudget" class="bud-val">{{ fmtDA(budgetAnnuel) }} <span class="cur">DA</span>
                <button v-if="peutEditer" class="bud-ebtn" @click="ouvrirEditBudget" title="Définir le budget annuel">✎</button>
              </div>
              <div v-else class="bud-erow">
                <input v-model="budgetSaisie" type="number" step="any" min="0" @wheel="noWheel" class="bud-input" placeholder="montant en DA" />
                <button class="rc-btn sm" @click="sauverBudget" :disabled="budgetEnreg">{{ budgetEnreg ? '…' : 'OK' }}</button>
                <button class="rc-btn ghost sm" @click="editBudget = false" :disabled="budgetEnreg">×</button>
              </div>
            </div>
            <div class="bud-sep"></div>
            <div class="bud-h"><div class="bud-lab">Dépensé (achats)</div><div class="bud-val sp">{{ fmtDA(depense) }} <span class="cur">DA</span></div></div>
            <div class="bud-sep"></div>
            <div class="bud-h"><div class="bud-lab">Reste disponible</div><div class="bud-val" :class="reste < 0 ? 'neg' : 're'">{{ fmtDA(reste) }} <span class="cur">DA</span></div></div>
            <div class="bud-gauge">
              <div class="g-bar"><span class="g-fill" :class="{ over: budgetDepasse }" :style="{ width: pctBudget + '%' }"></span></div>
              <div class="g-txt">
                <span class="g-pct" :class="{ over: budgetDepasse }">{{ budgetAnnuel > 0 ? Math.round(depense / budgetAnnuel * 100) + '% consommé' : 'budget non défini' }}</span>
                <span>{{ moisCourant + 1 }}/12 mois</span>
              </div>
            </div>
          </div>

          <!-- KPI budget -->
          <div class="bud-kpis">
            <div class="bud-kpi"><div class="rc-edge e-grn"></div><div class="rc-lab">Valorisation du stock</div><div class="rc-val">{{ fmtDA(valoStock) }} <span class="dac">DA</span></div><div class="rc-meta">quantité × prix unitaire</div></div>
            <div class="bud-kpi"><div class="rc-edge e-teal"></div><div class="rc-lab">Achats du mois</div><div class="rc-val">{{ fmtDA(achatsMois) }} <span class="dac">DA</span></div><div class="rc-meta">entrées valorisées — {{ MOIS3[moisCourant] }}</div></div>
            <div class="bud-kpi"><div class="rc-edge e-grn"></div><div class="rc-lab">Consommation du mois</div><div class="rc-val">{{ fmtDA(consoMois) }} <span class="dac">DA</span></div><div class="rc-meta">sorties valorisées — {{ MOIS3[moisCourant] }}</div></div>
            <div class="bud-kpi"><div class="rc-edge" :class="reactifsSansPrix ? 'e-amber' : 'e-slate'"></div><div class="rc-lab">Réactifs sans prix</div><div class="rc-val" :class="{ amber: reactifsSansPrix }">{{ reactifsSansPrix }}</div><div class="rc-meta">à compléter pour valoriser</div></div>
          </div>

          <!-- graphe mensuel + top -->
          <div class="bud-row">
            <div class="bud-chart">
              <div class="bud-ct">Achats vs consommation — {{ annee }}</div>
              <div class="bud-leg"><span><i class="d ach"></i>Achats (entrées)</span><span><i class="d con"></i>Consommation (sorties)</span></div>
              <div class="bud-bars">
                <div v-for="(m, i) in 12" :key="i" class="bud-mcol">
                  <div class="bud-pair">
                    <div class="bb ach" :style="{ height: (serieMois.A[i] / serieMois.max * 100) + '%' }" :title="'Achats ' + MOIS3[i] + ' : ' + fmtDA(serieMois.A[i]) + ' DA'"></div>
                    <div class="bb con" :style="{ height: (serieMois.C[i] / serieMois.max * 100) + '%' }" :title="'Conso ' + MOIS3[i] + ' : ' + fmtDA(serieMois.C[i]) + ' DA'"></div>
                  </div>
                  <div class="bud-ml" :class="{ now: i === moisCourant }">{{ MOIS1[i] }}</div>
                </div>
              </div>
            </div>
            <div class="bud-top">
              <div class="bud-ct">Top réactifs par valeur en stock</div>
              <div class="bud-cst">Où l'argent est immobilisé</div>
              <p v-if="!topValeur.length" class="rc-vide">Renseigne les prix unitaires (fiche réactif) pour valoriser le stock.</p>
              <div v-for="t in topValeur" :key="t.id" class="bud-trow">
                <div class="tn">{{ t.nom }}</div>
                <div class="tv">{{ fmtDA(t.val) }} DA</div>
                <div class="tsub">{{ fmtDA(t.prix) }} DA/{{ t.unite || 'u' }} · {{ fmt(t.qte) }} {{ t.unite }}</div>
                <div class="tbarw"><span class="tbar" :style="{ width: (t.val / topMax * 100) + '%' }"></span></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Onglet Inventaire -->
      <div v-show="ongletActif === 'inventaire'">
        <section class="card rc-card rc-left rc-full">
          <div class="rc-ch"><h2>Inventaire des réactifs</h2><span class="rc-cnt">{{ liste.length }}</span><span class="rc-sp"></span>
            <input v-model="rech" class="rc-search" placeholder="Rechercher (nom, réf, lot, fournisseur…)" />
          </div>
          <div class="rc-chips">
            <span v-for="f in [['tous','Tous'],['frigo','Réfrigéré'],['ambiant','Ambiant'],['congelateur','Congélateur'],['alertes','⚠ Alertes']]" :key="f[0]" class="rc-chip" :class="{ on: filtre === f[0] }" @click="filtre = f[0]">{{ f[1] }}</span>
          </div>
          <div class="rc-list">
            <p v-if="!liste.length" class="rc-vide">Aucun réactif pour ce filtre.</p>
            <div v-for="r in liste" :key="r.id" class="rc-row" :class="{ exp: estPerime(r), low: sousSeuil(r) && !estPerime(r) }" @click="ouvrirDetail(r)" title="Détail & mouvements">
              <div class="rc-per" :class="badgePerem(r).cls"><span class="d">{{ badgePerem(r).d }}</span><span class="j">{{ badgePerem(r).cls === 'bad' && joursEff(r) < 0 ? 'PÉRIMÉ' : badgePerem(r).s }}</span></div>
              <div class="rc-info">
                <div class="nm">{{ r.designation }}</div>
                <div class="rf">{{ [r.reference, r.fournisseur].filter(Boolean).join(' · ') || '—' }}</div>
                <div class="lo">{{ [r.lot ? 'Lot ' + r.lot : '', r.emplacement].filter(Boolean).join(' · ') }}</div>
                <div class="rc-tags">
                  <span class="rc-tag" :class="consTag[r.conservation] ? consTag[r.conservation][0] : 't-amb'">{{ consTag[r.conservation] ? consTag[r.conservation][1] : r.conservation }}</span>
                  <span v-if="r.type !== 'reactif'" class="rc-tag t-type">{{ typeLabel(r.type) }}</span>
                  <span v-if="estOuvert(r)" class="rc-tag t-open">Ouvert {{ fmtJMcourt(r.date_ouverture) }}</span>
                  <span v-if="aRetitrer(r)" class="rc-tag t-ret">Retitrage dû</span>
                </div>
              </div>
              <div class="rc-stock">
                <div class="q" :class="{ low: sousSeuil(r) }">{{ fmt(r.quantite) }}</div>
                <div class="u">{{ r.unite }}</div>
                <div class="bar"><span :class="{ low: sousSeuil(r) }" :style="{ width: fillStock(r) + '%' }"></span></div>
                <div class="seuil" v-if="Number(r.seuil_mini) > 0">seuil {{ fmt(r.seuil_mini) }}</div>
              </div>
              <div class="rc-stat" :class="'s-' + statutDe(r).k">{{ statutDe(r).label }}</div>
            </div>
          </div>
        </section>
      </div>

      <!-- Onglet Alertes -->
      <div v-show="ongletActif === 'alertes'" class="rc-atab">
          <section class="card rc-card">
            <div class="rc-ch"><h2>Alertes</h2></div>
            <div class="rc-alz">
              <div class="rc-al r"><span class="dot"></span>Réactifs périmés<span class="n">{{ kPerimes }}</span></div>
              <div class="rc-al a"><span class="dot"></span>À périmer sous 30 jours<span class="n">{{ kAPerimer }}</span></div>
              <div class="rc-al r"><span class="dot"></span>Sous le seuil mini<span class="n">{{ kSousSeuil }}</span></div>
              <div class="rc-al a"><span class="dot"></span>Flacons ouverts — validité dépassée<span class="n">{{ kOuvertDepasse }}</span></div>
              <div class="rc-al t"><span class="dot"></span>Solutions à retitrer<span class="n">{{ kARetitrer }}</span></div>
              <div class="rc-al b"><span class="dot"></span>Certificats d'analyse manquants<span class="n">{{ kCoaManq }}</span></div>
            </div>
          </section>
          <section class="card rc-card">
            <div class="rc-ch"><h2>Conservation</h2></div>
            <div class="rc-cons">
              <div class="rc-cons-t">Répartition du stock par condition</div>
              <div class="rc-cons-row"><span class="cl">❄ 2–8 °C</span><div class="rc-cons-bar"><span class="cb-frigo" :style="{ width: (consRepart.frigo / consRepart.max * 100) + '%' }"></span></div><span class="cn">{{ consRepart.frigo }}</span></div>
              <div class="rc-cons-row"><span class="cl">🌡 Ambiant</span><div class="rc-cons-bar"><span class="cb-amb" :style="{ width: (consRepart.ambiant / consRepart.max * 100) + '%' }"></span></div><span class="cn">{{ consRepart.ambiant }}</span></div>
              <div class="rc-cons-row"><span class="cl">🧊 Congélateur</span><div class="rc-cons-bar"><span class="cb-cong" :style="{ width: (consRepart.congelateur / consRepart.max * 100) + '%' }"></span></div><span class="cn">{{ consRepart.congelateur }}</span></div>
            </div>
          </section>
      </div>

      <!-- Onglet Solutions titrées -->
      <div v-show="ongletActif === 'solutions'">
        <section v-if="solutions.length" class="card rc-sec">
          <div class="rc-ch"><h2>Solutions préparées &amp; titrées</h2><span class="rc-cnt">{{ solutions.length }}</span><span class="rc-sp"></span><span class="rc-note">retitrage suivi automatiquement</span></div>
        <div class="rc-tbl-wrap">
          <table class="rc-tbl">
            <thead><tr><th>Solution</th><th class="n">Titre / Facteur</th><th>Préparée le</th><th>Par</th><th>Validité</th><th>Retitrage</th><th>Statut</th></tr></thead>
            <tbody>
              <tr v-for="s in solutionsAff" :key="s.id" @click="ouvrirDetail(s)" class="clk">
                <td class="sol-nm">{{ s.designation }}</td>
                <td class="n">{{ [s.titre, s.facteur != null ? 'F = ' + fmt(s.facteur) : ''].filter(Boolean).join(' · ') || '—' }}</td>
                <td>{{ fmtDate(s.date_preparation) }}</td>
                <td>{{ s.prepare_par || '—' }}</td>
                <td>{{ fmtDate(s.date_peremption) }}</td>
                <td><span v-if="aRetitrer(s)" class="ret-bad">dû{{ jours(s.date_retitrage) != null ? ' (J' + jours(s.date_retitrage) + ')' : '' }}</span><span v-else-if="retitrageBientot(s)" class="ret-warn">bientôt</span><span v-else>{{ fmtDate(s.date_retitrage) }}</span></td>
                <td><span class="mini-b" :class="'s-' + statutDe(s).k">{{ statutDe(s).label }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="solutions.length > 10" class="rc-more">
          <button class="rc-morebtn" @click="solTout = !solTout">{{ solTout ? '▲ Réduire' : '▼ Afficher les ' + (solutions.length - 10) + ' autres' }}</button>
          <span class="rc-moremeta">{{ solutionsAff.length }} / {{ solutions.length }} affichées</span>
        </div>
        </section>
        <section v-else class="card rc-sec rc-emptytab"><p class="rc-vide">Aucune solution titrée enregistrée pour le moment.</p></section>
      </div>
    </template>

    <!-- Panneau détail d'un réactif + mouvements -->
    <div v-if="detailOuvert && detailR" class="rc-modal" @click.self="fermerDetail">
      <div class="rc-detail">
        <div class="rc-modal-h">
          <div style="flex:1;min-width:0">
            <h3>{{ detailR.designation }}</h3>
            <div class="rc-dsub">{{ [detailR.reference, detailR.fournisseur, detailR.lot ? 'Lot ' + detailR.lot : ''].filter(Boolean).join(' · ') || '—' }}</div>
          </div>
          <button class="rc-x" @click="fermerDetail">×</button>
        </div>

        <div class="rc-dstock">
          <div class="rc-dstock-box"><div class="l">Stock actuel</div><div class="v" :class="{ low: sousSeuil(detailR) }">{{ fmt(detailR.quantite) }} <span class="u">{{ detailR.unite }}</span></div><div v-if="Number(detailR.seuil_mini) > 0" class="s">seuil {{ fmt(detailR.seuil_mini) }}</div></div>
          <div class="rc-dstock-box"><div class="l">Péremption</div><div class="v2">{{ fmtDate(expEff(detailR)) }}</div><div class="s">{{ joursEff(detailR) != null ? (joursEff(detailR) < 0 ? 'périmé' : 'J-' + joursEff(detailR)) : '—' }}</div></div>
          <div class="rc-dstock-box"><div class="l">Statut</div><div class="v3"><span class="rc-stat" :class="'s-' + statutDe(detailR).k">{{ statutDe(detailR).label }}</span></div></div>
          <div class="rc-dstock-box"><div class="l">Valeur en stock</div><div class="v2">{{ fmtDA((Number(detailR.quantite) || 0) * (Number(detailR.prix_unitaire) || 0)) }} <span class="u">DA</span></div><div class="s">{{ Number(detailR.prix_unitaire) > 0 ? fmtDA(detailR.prix_unitaire) + ' DA/' + (detailR.unite || 'u') : 'prix non défini' }}</div></div>
        </div>

        <div v-if="peutEditer" class="rc-dacts">
          <button v-for="t in MV_TYPES" :key="t[0]" class="rc-mvbtn" :class="[t[0], { on: mvType === t[0] }]" @click="ouvrirMvt(t[0])" :disabled="t[0] === 'ouverture' && detailR.date_ouverture">{{ t[1] }}</button>
          <span style="flex:1"></span>
          <button class="rc-mvbtn fiche" @click="editerFiche">✎ Modifier la fiche</button>
        </div>
        <p v-else class="rc-dnote">Consultation seule — les mouvements nécessitent un droit d'édition.</p>

        <!-- formulaire de mouvement -->
        <div v-if="mvType" class="rc-mvform">
          <div class="rc-mvform-t">{{ MV_LABEL[mvType] }}</div>
          <div class="rc-mvgrid">
            <label v-if="mvType !== 'ouverture'">{{ mvType === 'ajustement' ? 'Nouveau stock (comptage)' : 'Quantité' }}<input v-model="mvForm.quantite" type="number" step="any" min="0" @wheel="noWheel" /></label>
            <label v-if="mvType === 'entree'">Prix d'achat (DA/{{ detailR.unite || 'unité' }})<input v-model="mvForm.prix_unitaire" type="number" step="any" min="0" @wheel="noWheel" placeholder="met à jour le prix courant" /></label>
            <label>Date<input v-model="mvForm.date_mouvement" type="date" /></label>
            <label>Opérateur<input v-model="mvForm.operateur" /></label>
            <label>Motif / référence<input v-model="mvForm.motif" placeholder="n° BL, analyse, lot…" /></label>
            <template v-if="mvType === 'entree'">
              <label>N° de lot reçu<input v-model="mvForm.lot" /></label>
              <label>Fournisseur<input v-model="mvForm.fournisseur" /></label>
              <label>N° de CoA<input v-model="mvForm.coa" /></label>
              <label>Péremption du lot<input v-model="mvForm.date_peremption" type="date" /></label>
            </template>
          </div>
          <div v-if="mvType !== 'ouverture'" class="rc-mvstock">Stock après : <b>{{ fmt(detailR.quantite) }} {{ detailR.unite }}</b> <span class="arw">→</span> <b class="apres">{{ fmt(mvStockApres) }} {{ detailR.unite }}</b></div>
          <div class="rc-mvfoot">
            <button class="rc-btn ghost" @click="annulerMvt" :disabled="mvEnreg">Annuler</button>
            <span style="flex:1"></span>
            <button class="rc-btn" @click="sauverMvt" :disabled="mvEnreg">{{ mvEnreg ? '…' : 'Enregistrer le mouvement' }}</button>
          </div>
        </div>

        <!-- journal du réactif -->
        <div class="rc-dh">Journal des mouvements <span v-if="mouvements.length" class="rc-cnt">{{ mouvements.length }}</span></div>
        <div class="rc-mvlist">
          <p v-if="mvtManquante" class="rc-err">Table <code>reactifs_mouvements</code> absente — exécute la migration <code>041_reactifs_mouvements.sql</code>.</p>
          <p v-else-if="mvtChargement" class="muted" style="padding:8px 2px">Chargement…</p>
          <p v-else-if="!mouvements.length" class="rc-vide">Aucun mouvement enregistré.</p>
          <table v-else class="rc-tbl">
            <thead><tr><th>Date</th><th>Type</th><th class="n">Quantité</th><th class="n">Stock après</th><th>Motif / réf.</th><th>Opérateur</th></tr></thead>
            <tbody>
              <tr v-for="m in mouvements" :key="m.id">
                <td>{{ fmtDate(m.date_mouvement) }}</td>
                <td><span class="tp" :class="m.type">{{ MV_LABEL[m.type] || m.type }}</span></td>
                <td class="n" :class="Number(m.quantite) > 0 ? 'qpos' : (Number(m.quantite) < 0 ? 'qneg' : '')">{{ mvtQteTxt(m) }}</td>
                <td class="n">{{ m.stock_apres != null ? fmt(m.stock_apres) + ' ' + (detailR.unite || '') : '—' }}</td>
                <td>{{ [m.motif, m.lot ? 'lot ' + m.lot : ''].filter(Boolean).join(' · ') || '—' }}</td>
                <td>{{ m.operateur || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- Modal ajout / édition -->
    <div v-if="modalOuvert" class="rc-modal" @click.self="fermer">
      <div class="rc-modal-in">
        <div class="rc-modal-h">
          <h3>{{ form.id ? 'Modifier le réactif' : 'Nouveau réactif' }}</h3>
          <span v-if="ficheModifiee && form.id" class="rc-badge mod">⚠ Modifié — non enregistré</span>
          <button class="rc-x" @click="fermer">×</button>
        </div>
        <div class="rc-form">
          <label class="f2">Désignation *<input v-model="form.designation" placeholder="ex. Acétonitrile gradient HPLC" /></label>
          <label>Type<select v-model="form.type"><option v-for="t in TYPES" :key="t[0]" :value="t[0]">{{ t[1] }}</option></select></label>
          <label>Conservation<select v-model="form.conservation"><option v-for="c in CONS" :key="c[0]" :value="c[0]">{{ c[1] }}</option></select></label>
          <label>Référence<input v-model="form.reference" /></label>
          <label>Fournisseur<input v-model="form.fournisseur" /></label>
          <label>N° de lot<input v-model="form.lot" /></label>
          <label>N° de CoA<input v-model="form.coa" /></label>
          <label>Quantité<input v-model="form.quantite" type="number" step="any" min="0" @wheel="noWheel" /></label>
          <label>Unité<input v-model="form.unite" placeholder="L, mL, flacon, g…" /></label>
          <label>Prix unitaire (DA)<input v-model="form.prix_unitaire" type="number" step="any" min="0" @wheel="noWheel" placeholder="par unité" /></label>
          <label>Seuil mini<input v-model="form.seuil_mini" type="number" step="any" min="0" @wheel="noWheel" /></label>
          <label>Emplacement<input v-model="form.emplacement" placeholder="Armoire, réfrigérateur…" /></label>
          <label>Date de réception<input v-model="form.date_reception" type="date" /></label>
          <label>Péremption<input v-model="form.date_peremption" type="date" /></label>
          <label>Date d'ouverture<input v-model="form.date_ouverture" type="date" /></label>
          <label>Validité après ouverture (j)<input v-model="form.validite_ouv_jours" type="number" min="0" step="1" /></label>
          <label>Statut (manuel)<select v-model="form.statut"><option value="">Auto</option><option value="quarantaine">Quarantaine</option></select></label>
          <template v-if="form.type === 'solution'">
            <div class="f-sep">Solution titrée</div>
            <label>Titre<input v-model="form.titre" placeholder="ex. 0,1 N" /></label>
            <label>Facteur<input v-model="form.facteur" type="number" step="any" /></label>
            <label>Préparée le<input v-model="form.date_preparation" type="date" /></label>
            <label>Préparée par<input v-model="form.prepare_par" /></label>
            <label>Prochain retitrage<input v-model="form.date_retitrage" type="date" /></label>
          </template>
          <label class="f2">Commentaire<input v-model="form.commentaire" /></label>
        </div>
        <div class="rc-modal-f">
          <button v-if="form.id" class="rc-btn danger" @click="supprimer" :disabled="enreg">Supprimer</button>
          <span class="rc-sp"></span>
          <button class="rc-btn ghost" @click="fermer" :disabled="enreg">Annuler</button>
          <button class="rc-btn" @click="sauver" :disabled="enreg || !ficheModifiee">{{ enreg ? '…' : 'Enregistrer' }}</button>
        </div>
      </div>
    </div>

    <!-- Modal import Excel / CSV -->
    <div v-if="importOuvert" class="rc-modal" @click.self="fermerImport">
      <div class="rc-modal-in rc-import">
        <div class="rc-modal-h">
          <h3>⬆ Importer des réactifs (Excel / CSV)</h3>
          <button class="rc-x" @click="fermerImport">×</button>
        </div>

        <div class="rc-import-body">
          <div class="rc-import-drop" @click="choisirFichier">
            <div class="ic">📄</div>
            <div class="t">{{ importNom || 'Choisir un fichier .xlsx, .xls ou .csv' }}</div>
            <div class="s">clique pour choisir · 1re ligne = en-têtes de colonnes</div>
          </div>
          <div class="rc-import-tools">
            <button class="rc-btn ghost sm" @click="telechargerModele">↧ Modèle Excel/CSV</button>
            <span class="rc-import-map">Colonnes reconnues : <b>Désignation</b>, Type, Référence, Fournisseur, Lot, CoA, <b>Quantité</b>, Unité, Prix unitaire, Seuil mini, Conservation, Emplacement, Réception, Péremption.</span>
          </div>

          <p v-if="importChargement" class="muted" style="padding:6px 2px">Lecture du fichier…</p>

          <div v-if="importApercu.length" class="rc-import-prev">
            <table class="rc-tbl rc-import-tbl">
              <thead><tr><th>Désignation</th><th>Fournisseur</th><th class="n">Qté</th><th>Unité</th><th>Péremption</th></tr></thead>
              <tbody>
                <tr v-for="(l, i) in importApercu.slice(0, 8)" :key="i">
                  <td>{{ l.designation }}</td><td>{{ l.fournisseur || '—' }}</td>
                  <td class="n">{{ fmt(l.quantite) }}</td><td>{{ l.unite || '—' }}</td>
                  <td>{{ l.date_peremption ? fmtDate(l.date_peremption) : '—' }}</td>
                </tr>
              </tbody>
            </table>
            <div v-if="importApercu.length > 8" class="rc-import-more">+ {{ importApercu.length - 8 }} autres lignes</div>
          </div>
        </div>

        <div class="rc-modal-f">
          <span class="rc-import-chk" :class="{ warn: importErreurs }">
            <template v-if="importLignes.length">✓ {{ importLignes.length }} ligne{{ importLignes.length > 1 ? 's' : '' }} prête{{ importLignes.length > 1 ? 's' : '' }}<span v-if="importErreurs"> · {{ importErreurs }} ignorée{{ importErreurs > 1 ? 's' : '' }} (sans désignation)</span></template>
          </span>
          <span class="rc-sp"></span>
          <button class="rc-btn ghost" @click="fermerImport" :disabled="importEnreg">Annuler</button>
          <button class="rc-btn" @click="lancerImport" :disabled="importEnreg || !importLignes.length">{{ importEnreg ? '…' : 'Importer ' + importLignes.length + ' réactif' + (importLignes.length > 1 ? 's' : '') }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.de-page { color: #1b2733; }
.muted { color: #64748b; font-size: 14px; }
.rc-err { background: #fde3e3; color: #991b1b; padding: 9px 13px; border-radius: 9px; font-size: 13px; font-weight: 600; margin: 4px 0; }
.rc-empty { background: #fff; border: 1px solid #e3e9e6; border-radius: 14px; padding: 26px; text-align: center; color: #475569; }
.rc-empty h3 { font-size: 16px; margin: 0 0 6px; color: #0f172a; }
.rc-empty code { background: #eef2f0; padding: 1px 6px; border-radius: 5px; font-size: 12.5px; }

.rc{
  --muted:#64748b;--faint:#94a3b8;--line:#e3e9e6;--line2:#eef2f0;
  --grn:#059669;--grn-soft:#d6f3e7;--grn-ink:#047857;
  --teal:#0d9488;--teal-soft:#d4f5ef;--amber:#d97706;--amber-soft:#fdeecb;
  --red:#dc2626;--red-soft:#fde3e3;--blue:#2563eb;--blue-soft:#e3ebfe;
}
.rc .card{background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden}
.rc-sp{flex:1}

.rc-top{display:flex;align-items:center;gap:10px;margin:2px 0 12px}
.rc-btn{font-size:12.5px;font-weight:750;border:none;border-radius:10px;padding:9px 15px;cursor:pointer;background:var(--grn);color:#fff}
.rc-btn.ghost{background:#fff;color:var(--grn-ink);border:1px solid #bfe6d4}
.rc-btn.danger{background:#fff;color:var(--red);border:1px solid #f3b3b3}
.rc-btn:disabled{opacity:.5;cursor:default}

/* KPI */
.rc-kpis{display:grid;grid-template-columns:repeat(6,1fr);gap:11px;margin-bottom:12px}
.rc-kpi{background:#fff;border:1px solid var(--line);border-radius:13px;padding:12px 14px;position:relative;overflow:hidden}
.rc-edge{position:absolute;left:0;top:0;bottom:0;width:4px}
.e-grn{background:var(--grn)}.e-amber{background:var(--amber)}.e-red{background:var(--red)}.e-blue{background:var(--blue)}.e-teal{background:var(--teal)}.e-slate{background:#cbd5e1}
.rc-lab{font-size:11px;font-weight:700;color:var(--muted);margin-bottom:6px;line-height:1.2}
.rc-val{font-size:26px;font-weight:850;letter-spacing:-.03em;line-height:1;font-variant-numeric:tabular-nums}
.rc-val.amber{color:var(--amber)}.rc-val.bad{color:var(--red)}.rc-val.grn{color:var(--grn)}
.rc-meta{font-size:10.5px;color:var(--faint);margin-top:6px;font-weight:650}

/* onglets */
.rc-tabs{display:flex;gap:2px;border-bottom:2px solid var(--line);margin:2px 0 14px;overflow-x:auto}
.rc-tab{display:flex;align-items:center;gap:7px;padding:10px 16px;font-size:13.5px;font-weight:750;color:var(--muted);cursor:pointer;background:none;border:none;border-bottom:3px solid transparent;margin-bottom:-2px;white-space:nowrap}
.rc-tab .ic{font-size:14px}
.rc-tab .tb{background:var(--line2);color:var(--muted);font-size:11px;font-weight:800;padding:1px 8px;border-radius:20px}
.rc-tab .tb.red{background:#fde3e3;color:var(--red)}
.rc-tab:hover{color:var(--grn-ink)}
.rc-tab.on{color:var(--grn-ink);border-bottom-color:var(--grn)}
.rc-tab.on .tb{background:var(--grn-soft);color:var(--grn-ink)}
.rc-full{width:100%}
.rc-full .rc-list{max-height:66vh}
.rc-atab{display:grid;grid-template-columns:1fr 1fr;gap:14px;align-items:start;margin-bottom:12px}
.rc-emptytab{padding:38px 20px;text-align:center}

/* grid */
.rc-grid{display:grid;grid-template-columns:1.62fr 1fr;gap:12px;align-items:stretch;margin-bottom:12px}
.rc-side{display:flex;flex-direction:column;gap:12px;min-height:0}
.rc-left{display:flex;flex-direction:column;min-height:0}
.rc-ch{display:flex;align-items:center;gap:10px;padding:12px 15px;border-bottom:1px solid var(--line2);flex-wrap:wrap}
.rc-ch h2{font-size:14.5px;font-weight:800;letter-spacing:-.01em;margin:0}
.rc-cnt{font-size:12px;font-weight:800;color:var(--grn-ink);background:var(--grn-soft);border-radius:999px;padding:2px 9px}
.rc-note{font-size:11px;color:var(--muted);font-weight:650}
.rc-search{font-size:12.5px;padding:6px 10px;border:1px solid var(--line);border-radius:9px;min-width:230px;flex:1}
.rc-chips{display:flex;gap:5px;flex-wrap:wrap;padding:10px 12px 2px}
.rc-chip{font-size:11px;font-weight:700;padding:4px 11px;border-radius:999px;border:1px solid var(--line);background:#fff;color:#475569;cursor:pointer}
.rc-chip.on{background:var(--grn);border-color:var(--grn);color:#fff}

/* liste */
.rc-list{flex:1 1 auto;min-height:0;overflow-y:auto;padding:6px 8px;display:flex;flex-direction:column;gap:3px}
.rc-vide{color:var(--faint);font-size:13px;padding:16px;text-align:center}
.rc-row{display:grid;grid-template-columns:auto 1fr auto auto;gap:12px;align-items:center;padding:9px 10px;border-radius:11px;cursor:pointer}
.rc-row:hover{background:#f6faf8}
.rc-row.exp{background:#fef4f4}.rc-row.low{background:#fffaf0}
.rc-per{display:flex;flex-direction:column;align-items:center;justify-content:center;width:54px;height:46px;border-radius:10px;font-weight:850;line-height:1;flex:none;background:#eef2f1;color:#64748b}
.rc-per .d{font-size:15px}.rc-per .j{font-size:8.5px;opacity:.85;margin-top:2px;font-weight:750}
.rc-per.warn{background:var(--amber-soft);color:var(--amber)}.rc-per.bad{background:var(--red-soft);color:var(--red)}
.rc-info{min-width:0}
.rc-info .nm{font-weight:800;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rc-info .rf{font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rc-info .lo{font-size:10.5px;color:var(--faint);font-weight:650;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rc-tags{display:flex;gap:4px;margin-top:4px;flex-wrap:wrap}
.rc-tag{font-size:9.5px;font-weight:750;padding:1px 7px;border-radius:5px}
.t-frigo{background:#e0f2fe;color:#075985}.t-amb{background:#f1f5f9;color:#475569}.t-cong{background:#ede9fe;color:#5b21b6}.t-open{background:var(--amber-soft);color:#92400e}.t-ret{background:var(--red-soft);color:#991b1b}.t-type{background:var(--teal-soft);color:#0f766e}
.rc-stock{width:116px;flex:none;text-align:right}
.rc-stock .q{font-size:13px;font-weight:800;font-variant-numeric:tabular-nums}
.rc-stock .q.low{color:var(--red)}
.rc-stock .u{font-size:10px;color:var(--faint);font-weight:700}
.rc-stock .bar{height:6px;border-radius:4px;background:#eef1f0;overflow:hidden;margin-top:4px}
.rc-stock .bar>span{display:block;height:100%;border-radius:4px;background:var(--grn)}
.rc-stock .bar>span.low{background:var(--red)}
.rc-stock .seuil{font-size:9px;color:var(--faint);font-weight:650;margin-top:2px}
.rc-stat{font-size:10.5px;font-weight:800;padding:4px 9px;border-radius:7px;white-space:nowrap}
.s-ok{background:var(--grn-soft);color:var(--grn-ink)}.s-open{background:var(--amber-soft);color:#92400e}.s-exp{background:var(--red-soft);color:#991b1b}.s-quar{background:#fef9c3;color:#854d0e}

/* alertes */
.rc-alz{padding:8px 12px 12px;display:flex;flex-direction:column;gap:7px}
.rc-al{display:flex;align-items:center;gap:9px;font-size:12px;font-weight:700;padding:9px 11px;border-radius:10px}
.rc-al .n{margin-left:auto;font-weight:850;font-variant-numeric:tabular-nums}
.rc-al .dot{width:8px;height:8px;border-radius:50%;flex:none}
.rc-al.r{background:var(--red-soft);color:#991b1b}.rc-al.r .dot{background:var(--red)}
.rc-al.a{background:var(--amber-soft);color:#92400e}.rc-al.a .dot{background:var(--amber)}
.rc-al.b{background:var(--blue-soft);color:#1e40af}.rc-al.b .dot{background:var(--blue)}
.rc-al.t{background:var(--teal-soft);color:#0f766e}.rc-al.t .dot{background:var(--teal)}

/* conservation */
.rc-cons{padding:10px 14px 14px}
.rc-cons-t{font-size:11.5px;font-weight:750;color:var(--muted);margin-bottom:8px}
.rc-cons-row{display:grid;grid-template-columns:90px 1fr 30px;gap:9px;align-items:center;padding:4px 0}
.rc-cons-row .cl{font-size:11.5px;font-weight:650;color:#334155}
.rc-cons-bar{height:9px;border-radius:5px;background:#eef1f0;overflow:hidden}.rc-cons-bar>span{display:block;height:100%;border-radius:5px}
.cb-frigo{background:#0ea5e9}.cb-amb{background:#94a3b8}.cb-cong{background:#8b5cf6}
.rc-cons-row .cn{font-size:12px;font-weight:800;text-align:right}

/* solutions */
.rc-sec{margin-top:4px}
.rc-tbl-wrap{overflow-x:auto}
.rc-tbl{width:100%;border-collapse:collapse}
.rc-tbl thead th{font-size:10.5px;font-weight:750;color:var(--muted);text-align:left;padding:9px 14px;border-bottom:1px solid var(--line2);background:#fafcfb;white-space:nowrap}
.rc-tbl thead th.n{text-align:right}
.rc-tbl tbody td{font-size:12.5px;padding:10px 14px;border-bottom:1px solid var(--line2)}
.rc-tbl tbody td.n{text-align:right;font-variant-numeric:tabular-nums}
.rc-tbl tbody tr:last-child td{border-bottom:none}
.rc-tbl tbody tr.clk{cursor:pointer}.rc-tbl tbody tr.clk:hover{background:#f6faf8}
.sol-nm{font-weight:750}
.ret-bad{color:var(--red);font-weight:800}.ret-warn{color:var(--amber);font-weight:800}
.mini-b{font-size:10px;font-weight:800;padding:2px 8px;border-radius:6px}
.rc-more{display:flex;align-items:center;gap:12px;padding:12px 15px}
.rc-morebtn{font-size:12.5px;font-weight:700;padding:7px 14px;border-radius:9px;border:1px solid #bfe6d4;background:#f3fbf7;color:var(--grn-ink);cursor:pointer}
.rc-moremeta{font-size:11.5px;color:var(--faint);font-weight:650}

/* modal */
.rc-modal{position:fixed;inset:0;background:rgba(15,23,42,.42);display:flex;align-items:flex-start;justify-content:center;padding:40px 16px;z-index:60;overflow:auto}
.rc-modal-in{background:#fff;border-radius:16px;width:720px;max-width:100%;box-shadow:0 20px 50px rgba(0,0,0,.25)}
.rc-modal-h{display:flex;align-items:center;gap:10px;padding:16px 20px;border-bottom:1px solid var(--line2)}
.rc-badge{font-size:11px;font-weight:800;padding:3px 9px;border-radius:999px;white-space:nowrap}
.rc-badge.mod{background:#fdeecb;color:#92400e}
.rc-btn:disabled{opacity:.5;cursor:default}
.rc-modal-h h3{margin:0;font-size:16px;font-weight:800;flex:1}
.rc-x{border:none;background:none;font-size:24px;line-height:1;color:#94a3b8;cursor:pointer}
.rc-form{padding:16px 20px;display:grid;grid-template-columns:1fr 1fr;gap:12px}
.rc-form label{display:flex;flex-direction:column;gap:4px;font-size:11.5px;font-weight:700;color:#475569}
.rc-form label.f2{grid-column:1 / -1}
.rc-form input,.rc-form select{font-size:13px;padding:7px 9px;border:1px solid var(--line);border-radius:8px;font-weight:500;color:#0f172a}
.f-sep{grid-column:1 / -1;font-size:11px;font-weight:800;color:var(--grn-ink);text-transform:uppercase;letter-spacing:.04em;border-top:1px solid var(--line2);padding-top:12px;margin-top:2px}
.rc-modal-f{display:flex;align-items:center;gap:10px;padding:14px 20px;border-top:1px solid var(--line2)}

/* ----- import Excel / CSV ----- */
.rc-import{width:640px}
.rc-import-body{padding:16px 18px 6px}
.rc-import-drop{border:2px dashed #bfe6d4;border-radius:12px;background:#f0f9f4;padding:22px;text-align:center;color:#166534;cursor:pointer;transition:background .15s}
.rc-import-drop:hover{background:#e6f4ee}
.rc-import-drop .ic{font-size:26px}
.rc-import-drop .t{font-weight:750;margin-top:6px;font-size:13.5px}
.rc-import-drop .s{font-size:11.5px;color:#4b8f6e;margin-top:3px}
.rc-import-tools{display:flex;align-items:center;gap:12px;margin-top:11px;flex-wrap:wrap}
.rc-import-map{font-size:11px;color:var(--muted);line-height:1.5;flex:1;min-width:220px}
.rc-import-map b{color:var(--grn-ink)}
.rc-import-prev{margin-top:12px;border:1px solid var(--line2);border-radius:10px;overflow:hidden}
.rc-import-tbl{font-size:12px}
.rc-import-tbl th{background:#f8fafb;padding:7px 10px;font-size:10px}
.rc-import-tbl td{padding:6px 10px}
.rc-import-more{padding:7px 10px;font-size:11px;color:var(--faint);background:#f8fafb;font-weight:650}
.rc-import-chk{font-size:12px;font-weight:750;color:#166534}
.rc-import-chk.warn{color:var(--amber)}

/* ----- panneau détail + mouvements ----- */
.rc-detail{background:#fff;border-radius:16px;width:780px;max-width:100%;box-shadow:0 20px 50px rgba(0,0,0,.25)}
.rc-detail .rc-modal-h h3{margin:0;font-size:16px;font-weight:850}
.rc-dsub{font-size:12px;color:var(--muted);font-weight:600;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rc-dstock{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:10px;padding:14px 20px 4px}
.rc-dstock-box{border:1px solid var(--line);border-radius:11px;padding:10px 13px}
.rc-dstock-box .l{font-size:10.5px;font-weight:700;color:var(--muted)}
.rc-dstock-box .v{font-size:22px;font-weight:850;letter-spacing:-.03em;margin-top:2px;font-variant-numeric:tabular-nums}
.rc-dstock-box .v.low{color:var(--red)}
.rc-dstock-box .v .u{font-size:12px;color:var(--faint);font-weight:800}
.rc-dstock-box .v2{font-size:15px;font-weight:800;margin-top:4px}
.rc-dstock-box .v3{margin-top:5px}
.rc-dstock-box .s{font-size:10px;color:var(--faint);font-weight:650;margin-top:3px}
.rc-dacts{display:flex;flex-wrap:wrap;gap:7px;padding:14px 20px 6px;align-items:center}
.rc-mvbtn{font-size:12px;font-weight:750;border-radius:9px;padding:7px 12px;cursor:pointer;border:1px solid var(--line);background:#fff;color:#475569}
.rc-mvbtn:disabled{opacity:.4;cursor:default}
.rc-mvbtn.entree{border-color:#a7e3c8;background:var(--grn-soft);color:var(--grn-ink)}
.rc-mvbtn.sortie{border-color:#f3b3b3;background:var(--red-soft);color:#991b1b}
.rc-mvbtn.ajustement{border-color:#bcd2fb;background:var(--blue-soft);color:#1e40af}
.rc-mvbtn.rebut{border-color:var(--line);background:#f1f5f9;color:#475569}
.rc-mvbtn.ouverture{border-color:#f0cd86;background:var(--amber-soft);color:#92400e}
.rc-mvbtn.on{outline:2px solid currentColor;outline-offset:1px}
.rc-mvbtn.fiche{color:var(--grn-ink);border-color:#bfe6d4}
.rc-dnote{font-size:12px;color:var(--muted);padding:10px 20px;font-weight:600}
.rc-mvform{margin:8px 20px 4px;padding:14px;background:#f6faf8;border:1px solid var(--line);border-radius:12px}
.rc-mvform-t{font-size:12px;font-weight:800;color:var(--grn-ink);text-transform:uppercase;letter-spacing:.04em;margin-bottom:10px}
.rc-mvgrid{display:grid;grid-template-columns:1fr 1fr;gap:11px}
.rc-mvgrid label{display:flex;flex-direction:column;gap:4px;font-size:11.5px;font-weight:700;color:#475569}
.rc-mvgrid input{font-size:13px;padding:7px 9px;border:1px solid var(--line);border-radius:8px}
.rc-mvstock{margin-top:11px;font-size:12.5px;font-weight:650;color:#334155;background:#fff;border:1px solid var(--line);border-radius:9px;padding:9px 12px}
.rc-mvstock b{font-weight:850}.rc-mvstock .arw{color:var(--grn);font-weight:850;margin:0 4px}.rc-mvstock .apres{color:var(--grn-ink)}
.rc-mvfoot{display:flex;align-items:center;gap:10px;margin-top:12px}
.rc-dh{font-size:12.5px;font-weight:800;color:#334155;padding:14px 20px 0;display:flex;align-items:center;gap:8px}
.rc-mvlist{padding:8px 20px 18px}
.rc-mvlist .rc-tbl thead th{background:#fff;padding:7px 10px}
.rc-mvlist .rc-tbl tbody td{padding:8px 10px}
.rc-mvlist .tp{font-size:10px;font-weight:800;padding:3px 9px;border-radius:6px;white-space:nowrap}
.rc-mvlist .tp.entree{background:var(--grn-soft);color:var(--grn-ink)}
.rc-mvlist .tp.sortie{background:var(--red-soft);color:#991b1b}
.rc-mvlist .tp.ajustement{background:var(--blue-soft);color:#1e40af}
.rc-mvlist .tp.rebut{background:#f1f5f9;color:#475569}
.rc-mvlist .tp.ouverture{background:var(--amber-soft);color:#92400e}
.rc-mvlist .qpos{color:var(--grn-ink);font-weight:800}
.rc-mvlist .qneg{color:var(--red);font-weight:800}

/* ---- Suivi budget réactifs ---- */
.rc-bud{padding:0;overflow:hidden;margin-bottom:12px}
.bud-ch{cursor:pointer;user-select:none;padding:14px 18px}
.bud-tgl{font-size:11.5px;font-weight:750;color:var(--grn-ink)}
.bud-body{padding:0 18px 18px;border-top:1px solid var(--line2)}
.bud-body>*{margin-top:14px}
.bud-hero{display:grid;grid-template-columns:1.05fr 1px 1fr 1px 1fr minmax(205px,1.1fr);gap:16px;align-items:center;background:linear-gradient(180deg,#f3faf6,#fff);border:1px solid var(--line);border-radius:14px;padding:15px 18px}
.bud-sep{width:1px;height:44px;background:var(--line2)}
.bud-lab{font-size:10.5px;text-transform:uppercase;letter-spacing:.04em;color:var(--faint);font-weight:800}
.bud-val{font-size:24px;font-weight:850;color:#0f3d2e;font-variant-numeric:tabular-nums;margin-top:3px;line-height:1;display:flex;align-items:baseline;gap:5px}
.bud-val.sp{color:#b45309}.bud-val.re{color:var(--grn-ink)}.bud-val.neg{color:var(--red)}
.bud-val .cur{font-size:12px;font-weight:800;color:var(--faint)}
.bud-ebtn{border:1px solid #bfe6d4;background:#fff;color:var(--grn-ink);border-radius:7px;cursor:pointer;font-size:11px;padding:1px 6px;margin-left:4px;align-self:center}
.bud-erow{display:flex;gap:6px;align-items:center;margin-top:5px}
.bud-input{width:135px;padding:6px 9px;border:1px solid #bfe6d4;border-radius:8px;font:inherit;font-size:14px;font-weight:700}
.rc-btn.sm{padding:6px 11px;font-size:12px;border-radius:8px}
.bud-gauge{min-width:195px}
.g-bar{height:13px;border-radius:8px;background:#eef2f0;border:1px solid var(--line);overflow:hidden}
.g-fill{display:block;height:100%;background:linear-gradient(90deg,#34d399,var(--grn-ink));border-radius:8px;transition:width .4s}
.g-fill.over{background:linear-gradient(90deg,#f59e0b,var(--red))}
.g-txt{display:flex;justify-content:space-between;margin-top:6px;font-size:11px;color:var(--muted);font-weight:650}
.g-pct{font-weight:850;color:var(--grn-ink)}.g-pct.over{color:var(--red)}
.bud-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:11px}
.bud-kpi{position:relative;overflow:hidden;background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 14px 12px 15px}
.bud-kpi .rc-lab{font-size:11px;color:var(--muted);font-weight:650}
.bud-kpi .rc-val{font-size:19px;font-weight:850;color:#0f172a;font-variant-numeric:tabular-nums;margin-top:4px}
.bud-kpi .rc-val .dac{font-size:11px;color:var(--faint);font-weight:800}
.bud-kpi .rc-val.amber{color:var(--amber)}
.bud-kpi .rc-meta{font-size:10px;color:var(--faint);margin-top:3px}
.bud-row{display:grid;grid-template-columns:1.4fr 1fr;gap:12px}
.bud-chart,.bud-top{background:#fff;border:1px solid var(--line);border-radius:12px;padding:13px 15px}
.bud-ct{font-size:13px;font-weight:800;color:#0f3d2e}
.bud-cst{font-size:11px;color:var(--faint);margin-top:1px}
.bud-leg{display:flex;gap:15px;margin:7px 0 2px;font-size:11px;color:var(--muted);font-weight:650}
.bud-leg .d{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:5px;vertical-align:middle}
.bud-leg .d.ach{background:var(--teal)}.bud-leg .d.con{background:#34d399}
.bud-bars{display:flex;align-items:flex-end;gap:7px;height:140px;padding-top:10px}
.bud-mcol{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;height:100%;justify-content:flex-end}
.bud-pair{display:flex;gap:2px;align-items:flex-end;height:100%;width:100%;justify-content:center}
.bb{width:10px;border-radius:3px 3px 0 0;min-height:2px}
.bb.ach{background:var(--teal)}.bb.con{background:#34d399}
.bud-ml{font-size:9.5px;color:var(--faint);font-weight:700}
.bud-ml.now{color:var(--grn-ink);font-weight:850}
.bud-trow{display:grid;grid-template-columns:1fr auto;gap:3px 8px;align-items:baseline;padding:8px 0;border-bottom:1px solid var(--line2)}
.bud-trow:last-child{border:0}
.bud-trow .tn{font-size:12px;font-weight:650;color:#334155}
.bud-trow .tv{font-size:13px;font-weight:850;color:#0f3d2e;font-variant-numeric:tabular-nums;white-space:nowrap}
.bud-trow .tsub{font-size:10.5px;color:var(--faint)}
.bud-trow .tbarw{grid-column:1/3;height:6px;border-radius:5px;background:#eef2f0;overflow:hidden;margin-top:3px}
.bud-trow .tbar{display:block;height:100%;background:linear-gradient(90deg,#34d399,var(--grn-ink));border-radius:5px}

/* Champs numériques sans flèches (évite de changer une valeur par erreur) */
.rc input[type="number"]::-webkit-outer-spin-button,
.rc input[type="number"]::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.rc input[type="number"]{-moz-appearance:textfield;appearance:textfield}

@media (max-width:1100px){
  .rc-kpis{grid-template-columns:repeat(3,1fr)}
  .rc-grid{grid-template-columns:1fr}
  .rc-atab{grid-template-columns:1fr}
  .bud-hero{grid-template-columns:1fr 1fr}
  .bud-hero .bud-sep{display:none}
  .bud-gauge{grid-column:1 / -1}
  .bud-kpis{grid-template-columns:repeat(2,1fr)}
  .bud-row{grid-template-columns:1fr}
}
@media (max-width:560px){
  .rc-kpis{grid-template-columns:repeat(2,1fr)}
  .rc-row{grid-template-columns:auto 1fr auto}
  .rc-stat{grid-column:2 / -1;justify-self:start}
  .rc-form{grid-template-columns:1fr}
  .bud-hero{grid-template-columns:1fr}
  .bud-kpis{grid-template-columns:1fr 1fr}
}
</style>
