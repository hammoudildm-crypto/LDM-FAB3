<script setup>
import { ref, computed, onMounted, inject, watch } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'
import MiniChart from '../components/MiniChart.vue'
import { ICONS, TINTS } from '../icons.js'

const peutEditer = inject('peutEditer', ref(false))
const role = inject('role', ref(null))
const estAdmin = computed(() => role.value === 'admin')

const anneeCourante = new Date().getFullYear()
const ANNEES = []
for (let a = anneeCourante - 4; a <= anneeCourante + 1; a++) ANNEES.push(a)
const STATUTS_PRODUITS = ['Terminé', 'Libéré'] // lots produits = sujets à vérification
const LIMITE = 300

const lots = ref([])
const phases = ref([])
const conds = ref([])   // enregistrements de conditionnement (statut produit)
const circuit = ref({})      // ordre_id -> ligne ddl_circuit (étape courante du dossier)
const retours = ref({})      // ordre_id -> dernier retour en rectification (ddl_circuit_log)
const cycles = ref({})       // ordre_id -> [{ retour, emetteur, recepteur, motif, rectifie, par, avant }] : un élément par retour AQ
const msg = ref('')
const anneeSel = ref(anneeCourante) // par défaut : année en cours (0 = toutes)
const verifEnCours = ref(null)
const vForm = ref({ verificateur: '', date: new Date().toISOString().slice(0, 10), avec_reserve: false })
const superviseurChoix = ref('')
const supDispo = ref([])
const CLE_SUP = 'prodtrack-vd-superviseurs'
let supInit = []
try { const raw = JSON.parse(localStorage.getItem(CLE_SUP) || '[]'); if (Array.isArray(raw)) supInit = raw } catch (e) {}
const supSuivis = ref(supInit)      // superviseurs à suivre (vide = tous), mémorisé
watch(supSuivis, (v) => { try { localStorage.setItem(CLE_SUP, JSON.stringify(v)) } catch (e) {} }, { deep: true })
const filtreSupOuvert = ref(false)
const nouveauSuperviseur = ref('')
const supList = ref([])  // superviseurs gérés dans Référentiels (noms)
const supPerim = ref({}) // nom -> périmètre du vérificateur
const hormonalParCode = ref({}) // code_pf -> true si produit hormonal
const planRaw = ref([])  // plan de production (PDP)
const histRecherche = ref('')
const attRecherche = ref('')   // recherche de lot dans « À traiter »
const histDu = ref('')
const histAu = ref('')
const histRetour = ref(false)  // n'afficher que les dossiers passés par un retour AQ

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

async function charger() {
  msg.value = ''
  const r = await fetchAllPaged(() => supabase.from('ordres_fabrication')
    .select('id, numero_lot, statut, en_triage, triage_fin, deviation, date_lancement, date_fin_fabrication, ddl_verifie, ddl_verificateur, ddl_date_verification, ddl_reserve, ddl_aq_verifie, ddl_aq_verificateur, ddl_aq_date_verification, ddl_aq_reserve, produits(designation, code_pf, gamme, forme)')
    .eq('actif', true)
    .order('date_lancement', { ascending: false, nullsFirst: false }).order('id', { ascending: false }))
  if (r.error) { msg.value = r.error.message; return }
  await chargerCircuit()   // avant les lots : évite qu'un dossier à rectifier soit affiché un instant comme vérifié
  lots.value = r.data
  const rp = await fetchAllPaged(() => supabase.from('suivi_phases').select('ordre_id, phase, statut, date_phase, date_debut').eq('actif', true))
  if (!rp.error) phases.value = rp.data
  const rc = await fetchAllPaged(() => supabase.from('conditionnement').select('ordre_id, date_conditionnement, date_fin, statut').eq('actif', true))
  if (!rc.error) conds.value = rc.data
  const rs = await supabase.from('superviseurs').select('*').order('nom')
  if (!rs.error) {
    supList.value = rs.data.map(s => s.nom)
    supDispo.value = rs.data.filter(s => s.disponible !== false).map(s => s.nom)
    const pm = {}; for (const s of rs.data) pm[s.nom] = s.perimetre || ''; supPerim.value = pm
  }
  const rhm = await supabase.from('produits').select('code_pf, hormonal')
  const hmm = {}
  if (!rhm.error && rhm.data) for (const p of rhm.data) if (p.hormonal) hmm[p.code_pf] = true
  hormonalParCode.value = hmm
  const rpp = await fetchAllPaged(() => supabase.from('plan_production').select('annee, mois, quantite_planifiee, produits(taille_lot)'))
  if (!rpp.error) planRaw.value = rpp.data
  autoRepartir()
}
onMounted(charger)

// ===== Retour AQ → Fabrication (à rectifier) =====
// Même source que la page « Circuit du dossier » : étape 'rectif_fab' de ddl_circuit + journal ddl_circuit_log.
// La vérification Fab / AQ d'origine n'est pas effacée au moment du retour.
async function chargerCircuit() {
  const rc = await fetchAllPaged(() => supabase.from('ddl_circuit').select('ordre_id, etape, date_entree_etape, nb_rectifs').order('ordre_id'))
  if (rc.error) return
  const rl = await fetchAllPaged(() => supabase.from('ddl_circuit_log').select('id, ordre_id, action, de_etape, date_evt, agent, note').in('action', ['retour_rectif', 'renvoi_aq']).order('id'))
  const m = {}; for (const c of rc.data) m[c.ordre_id] = c
  circuit.value = m
  if (rl.error) return
  const j = {}, cy = {}
  for (const x of rl.data) {
    if (x.action === 'retour_rectif') {
      j[x.ordre_id] = x
      ;(cy[x.ordre_id] = cy[x.ordre_id] || []).push({ retour: x.date_evt, emetteur: x.agent || '—', ...lireNote(x.note), rectifie: null, par: '', avant: '' })
    } else if (x.de_etape === 'rectif_fab') {   // 'renvoi_aq' sert aussi au passage direct vérif AQ → archivage : ignoré ici
      const c = (cy[x.ordre_id] || []).at(-1)
      if (c && !c.rectifie) { c.rectifie = x.date_evt; c.par = x.agent || ''; c.avant = String(x.note || '').split(PREFIXE_AVANT)[1] || '' }
    }
  }
  retours.value = j; cycles.value = cy
}
const etapeCircuit = (l) => (circuit.value[l.id] || {}).etape || null
function enRectif(l) { return etapeCircuit(l) === 'rectif_fab' }
function estVerifie(l) { return !!l.ddl_verifie && !enRectif(l) }
const PREFIXE_RECEP = 'Récepteur : '
const PREFIXE_AVANT = 'vérification précédente : '
// Retour fait depuis « Circuit du dossier » : la note est un motif libre, sans récepteur
function lireNote(note) {
  const n = note || ''
  return n.startsWith(PREFIXE_RECEP) ? { recepteur: n.slice(PREFIXE_RECEP.length), motif: '' } : { recepteur: '', motif: n }
}
const cyclesLot = (l) => cycles.value[l.id] || []
const premiereVerif = (l) => (cyclesLot(l).find(c => c.avant) || {}).avant || ''
const jourLocal = (d) => d ? fmtDate(isoJour(d)) : '—'
function infoRetour(l) {
  const j = retours.value[l.id] || {}
  return {
    emetteur: j.agent || '—',
    ...lireNote(j.note),
    date: (circuit.value[l.id] || {}).date_entree_etape || j.date_evt || null
  }
}
function isoJour(d) { const x = d ? new Date(d) : new Date(); return new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 10) }
// Date choisie → horodatage : heure réelle si aujourd'hui, midi sinon (pas de décalage de jour)
function horodatage(j) { return j === isoJour() ? new Date().toISOString() : new Date(j + 'T12:00:00').toISOString() }
function erreurCircuit(e) {
  const t = (e && e.message) || 'Erreur inconnue'
  return /relation|does not exist|schema cache|not find/i.test(t) ? 'Tables du circuit absentes — exécute la migration 046_ddl_circuit.sql dans Supabase, puis recharge.' : t
}
const rectifLot = ref(null)
const rForm = ref({ emetteur: '', recepteur: '', date: '' })
const rErreur = ref('')
const rEnvoi = ref(false)
const emetteursAQ = computed(() => [...new Set(lots.value.map(l => (l.ddl_aq_verificateur || '').trim()).filter(Boolean))].sort())
function ouvrirRectif(l) {
  rectifLot.value = l
  rForm.value = { emetteur: l.ddl_aq_verificateur || '', recepteur: l.ddl_verificateur || '', date: isoJour() }
  rErreur.value = ''
}
async function envoyerRectif() {
  const l = rectifLot.value
  if (!l || rEnvoi.value) return
  const emetteur = rForm.value.emetteur.trim(), recepteur = rForm.value.recepteur.trim(), date = rForm.value.date
  if (!emetteur || !recepteur || !date) { rErreur.value = 'Renseigne l\'émetteur, le récepteur et la date.'; return }
  if (date > isoJour()) { rErreur.value = 'La date ne peut pas être dans le futur.'; return }
  const verif = l.ddl_date_verification ? String(l.ddl_date_verification).slice(0, 10) : ''
  if (verif && date < verif) { rErreur.value = 'La date est antérieure à la vérification du dossier (' + fmtDate(verif) + ').'; return }
  rEnvoi.value = true; rErreur.value = ''
  try {
    const quand = horodatage(date), c = circuit.value[l.id]
    const de = c ? c.etape : (l.ddl_aq_verifie ? 'aq_archivage' : 'aq_verif')
    // Journal d'abord : un dossier n'est jamais classé « à rectifier » sans sa trace émetteur / récepteur.
    const j = await supabase.from('ddl_circuit_log').insert({
      ordre_id: l.id, action: 'retour_rectif', de_etape: de, vers_etape: 'rectif_fab',
      date_evt: quand, agent: emetteur, note: PREFIXE_RECEP + recepteur
    }).select('id').single()
    if (j.error) { rErreur.value = erreurCircuit(j.error); return }
    const u = await supabase.from('ddl_circuit').upsert({
      ordre_id: l.id, etape: 'rectif_fab', date_entree_etape: quand,
      nb_rectifs: ((c && c.nb_rectifs) || 0) + 1, updated_at: new Date().toISOString()
    }, { onConflict: 'ordre_id' })
    if (u.error) { await supabase.from('ddl_circuit_log').delete().eq('id', j.data.id); rErreur.value = erreurCircuit(u.error); return }
    rectifLot.value = null
    verifEnCours.value = null
    await charger()
  } finally { rEnvoi.value = false }
}
// Rectification terminée : le dossier repart à l'AQ (archivage si l'AQ l'avait déjà vérifié, sinon vérification AQ).
async function cloturerRectif(l, nom, date) {
  const vers = l.ddl_aq_verifie ? 'aq_archivage' : 'aq_verif'
  const quand = horodatage(date)
  const u = await supabase.from('ddl_circuit').update({ etape: vers, date_entree_etape: quand, updated_at: new Date().toISOString() }).eq('ordre_id', l.id)
  if (u.error) return u.error
  const j = await supabase.from('ddl_circuit_log').insert({
    ordre_id: l.id, action: 'renvoi_aq', de_etape: 'rectif_fab', vers_etape: vers, date_evt: quand, agent: nom,
    note: 'Rectifié — ' + PREFIXE_AVANT + (l.ddl_verificateur || '—') + ' le ' + fmtDate(l.ddl_date_verification)
  })
  return j.error || null
}
let autoRepartiFait = false
async function autoRepartir() {
  if (autoRepartiFait || !peutEditer.value || !lots.value.length) return
  autoRepartiFait = true
  await repartir(true)
}
watch(peutEditer, autoRepartir)

const anYear = (d) => d ? new Date(d).getFullYear() : null
const MOIS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc']

const CANON_FAB = ['Pesée', 'Granulation et Séchage', 'Mélange', 'Compression', 'Remplissage Gélules', 'Pelliculage']
function phaseKey(nom) {
  const t = String(nom || '').trim().toLowerCase()
  if (!t) return null
  if (/pes[ée]|balance/.test(t)) return 'pesee'
  if (/granul|s[ée]ch/.test(t)) return 'granulation'
  if (/m[ée]lang/.test(t)) return 'melange'
  if (/compress|comprim/.test(t)) return 'compression'
  if (/g[ée]lule|remplis|encapsul/.test(t)) return 'remplissage'
  if (/pellicul|enrob/.test(t)) return 'pelliculage'
  if (/condition/.test(t)) return 'conditionnement'
  return t
}
const rangSt = (st) => st === 'Terminé' ? 3 : st === 'En cours' ? 2 : 1
const phasesParLot = computed(() => {
  const m = {}
  for (const sp of phases.value) {
    const k = phaseKey(sp.phase)
    if (!k) continue
    if (!m[sp.ordre_id]) m[sp.ordre_id] = {}
    const cur = m[sp.ordre_id][k]
    // clé fusionnée : garder le MOINS avancé (finie seulement si tout est fini)
    if (!cur || rangSt(sp.statut) < rangSt(cur.statut)) m[sp.ordre_id][k] = { statut: sp.statut, date: sp.date_phase || sp.date_debut }
  }
  return m
})
// Statut de conditionnement par lot : on garde l'enregistrement le plus avancé
// (Libéré > Terminé/date de fin > En cours).
const rangCond = (r) => (r.statut === 'Libéré' ? 3 : (r.date_fin || r.statut === 'Terminé') ? 2 : 1)
const condParLot = computed(() => {
  const m = {}
  for (const c of conds.value) {
    const cur = m[c.ordre_id]
    if (!cur || rangCond(c) > rangCond(cur)) m[c.ordre_id] = c
  }
  return m
})
// Libellé + classe du statut produit affiché dans la liste des DDL en attente.
function statutCond(l) {
  const c = condParLot.value[l.id]
  if (!c) return { label: 'Non conditionné', cls: 'sc-none' }
  if (c.statut === 'Libéré') return { label: 'Libéré', cls: 'sc-ok' }
  if (c.date_fin || c.statut === 'Terminé') return { label: 'Conditionné', cls: 'sc-ok' }
  return { label: 'En cours', cls: 'sc-run' }
}
// Rang d'affichage par statut : conditionné/libéré (0), en cours (1), non conditionné (2)
function condRank(l) { const cls = statutCond(l).cls; return cls === 'sc-ok' ? 0 : cls === 'sc-run' ? 1 : 2 }
// Alarme : lot conditionné/libéré ou en cours de conditionnement alors que le DDL n'est pas vérifié → à traiter en priorité.
function alarmeCond(l) { return statutCond(l).cls !== 'sc-none' }
// Type d'alarme signalétique : 'fini' (conditionnement finalisé : libération bloquée par le DDL) ou 'cours' (conditionnement en cours).
function alarmeCondType(l) { const cls = statutCond(l).cls; return cls === 'sc-ok' ? 'fini' : cls === 'sc-run' ? 'cours' : null }
// Date de fin de fabrication : la date renseignée, sinon la date de la DERNIÈRE phase de gamme si Terminé
function dateFinFab(l) {
  const pl = phasesParLot.value[l.id] || {}
  const gB = (l.produits && Array.isArray(l.produits.gamme) && l.produits.gamme.length) ? l.produits.gamme : CANON_FAB
  const g = []; let pk = null
  for (const ph of gB) { const k = phaseKey(ph); if (k && k === pk) continue; g.push(ph); pk = k }
  if (g.length === 0) return null
  // STRICT : dossier prêt SEULEMENT si CHAQUE phase de la gamme est saisie ET Terminé (étape finale incluse).
  let derniere = null
  for (const ph of g) {
    const rec = pl[phaseKey(ph)]
    if (!rec || rec.statut !== 'Terminé') return null
    if (rec.date) derniere = rec.date
  }
  return derniere || l.date_fin_fabrication || null
}
function dateDDL(l) { return dateFinFab(l) || (l.ddl_verifie ? (l.date_fin_fabrication || l.date_lancement) : null) }
// Dossier à rectifier : l'ancienneté court depuis la date du retour AQ
function joursAttente(l) { const d = enRectif(l) ? infoRetour(l).date : dateDDL(l); if (!d) return null; return Math.floor((Date.now() - new Date(d).getTime()) / 86400000) }
function dureeAttente(l) { const j = joursAttente(l); if (j == null) return '—'; return j <= 0 ? 'Auj.' : j + ' j' }
function clsAttente(l) { const j = joursAttente(l); if (j == null) return ''; if (j >= 15) return 'att-bad'; if (j >= 7) return 'att-warn'; return 'att-ok' }
// Base complète (filtrée seulement par année) — sert à l'attribution automatique
// et à la liste des périmètres disponibles, indépendamment des cases cochées.
const produitsTous = computed(() => lots.value.filter(l => {
  const d = dateDDL(l)
  return d && (anneeSel.value === 0 || anYear(d) === anneeSel.value)
}))
// Filtre de périmètre : toute la page (KPIs, graphes, par vérificateur, taux…)
// suit les cases cochées. Vide = tous les périmètres.
function zoneOk(l) { return !perimSel.value.length || perimSel.value.includes(zoneLot(l)) }
const produits = computed(() => produitsTous.value.filter(zoneOk))
const verifies = computed(() => produits.value.filter(estVerifie))
// Les DDL déjà réservés à un vérificateur passent devant : ce sont ceux qui sont
// affectés et donc actionnables. Les non réservés suivent, toujours par n° de lot.
const parLot = (a, b) => String(a.numero_lot || '').localeCompare(String(b.numero_lot || ''), undefined, { numeric: true })
const triPending = (a, b) => {
  const ra = (a.ddl_verificateur || '').trim() ? 0 : 1
  const rb = (b.ddl_verificateur || '').trim() ? 0 : 1
  if (ra !== rb) return ra - rb
  return parLot(a, b)
}
// Attente filtrée par périmètre (affichage) + attente complète (attribution auto / choix de zone).
const attente = computed(() => produits.value.filter(l => !estVerifie(l)).sort(triPending))
const attenteTous = computed(() => produitsTous.value.filter(l => !estVerifie(l)).sort(triPending))
const kpiQualite = computed(() => {
  const subj = produits.value
  const total = subj.length
  // BRFT : ni triage, ni rejeté, ni déviation (réserve)
  const brftOk = subj.filter(l => {
    const enTriage = !!l.en_triage && !l.triage_fin
    const rejete = /rejet|rebut/i.test(l.statut || '')
    const deviation = !!l.deviation
    return !enTriage && !rejete && !deviation
  }).length
  // BRRFT : DDL vérifiés sans réserve / DDL vérifiés
  const verif = subj.filter(l => l.ddl_verifie)
  const brrftOk = verif.filter(l => !l.ddl_reserve).length
  const nbDeviations = subj.filter(l => !!l.deviation).length
  const nbTriage = subj.filter(l => !!l.en_triage && !l.triage_fin).length
  const nbRejet = subj.filter(l => /rejet|rebut/i.test(l.statut || '')).length
  return {
    total, brftOk, nbVerif: verif.length, brrftOk, nbDeviations, nbTriage, nbRejet,
    brft: total > 0 ? Math.round(brftOk / total * 1000) / 10 : null,
    brrft: verif.length > 0 ? Math.round(brrftOk / verif.length * 1000) / 10 : null
  }
})
function clsKpi(v) { return v == null ? '' : (v >= 95 ? 'ok' : (v >= 85 ? 'warn' : 'bad')) }
const triageIds = computed(() => new Set(lots.value.filter(l => !!l.en_triage && !l.triage_fin).map(l => l.id)))
const attenteParMois = computed(() => {
  const a = Array(12).fill(0)
  for (const l of attente.value) {
    const d = dateDDL(l)
    if (d) a[new Date(d).getMonth()]++
  }
  return a
})
const MOIS_LONG = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre']
const moisSel = ref(null)
function ouvrirMois(i) { moisSel.value = i }
const lotsDuMois = computed(() => {
  if (moisSel.value == null) return []
  return attente.value.filter(l => { const d = dateDDL(l); return d && new Date(d).getMonth() === moisSel.value })
})
const verifParMois = computed(() => {
  const a = Array(12).fill(0)
  for (const l of lots.value) {
    if (!estVerifie(l) || !l.ddl_date_verification) continue
    if (!zoneOk(l)) continue
    const d = new Date(l.ddl_date_verification)
    if (anneeSel.value && d.getFullYear() !== anneeSel.value) continue
    a[d.getMonth()]++
  }
  return a
})

const nbVerifies = computed(() => verifies.value.length)
const nbAttente = computed(() => attente.value.length)
// Répartition des DDL en attente. Mêmes définitions que le BRFT plus haut :
// « en triage » = en_triage sans date de fin, « déviation » = drapeau de l'OF.
function enTriageDdl(l) { return !!l.en_triage && !l.triage_fin }
function enDeviationDdl(l) { return !!l.deviation }
// Groupe de priorité (exclusif) : à rectifier, conditionné/libéré, conditionnement en cours, sinon null
function groupePriorite(l) { return enRectif(l) ? 'rectif' : alarmeCondType(l) }
const repartitionAttente = computed(() => {
  let propres = 0, triage = 0, deviation = 0, deux = 0, rectif = 0, fini = 0, cours = 0
  for (const l of attente.value) {
    const t = enTriageDdl(l), d = enDeviationDdl(l)
    const g = groupePriorite(l)
    if (g === 'rectif') rectif++; else if (g === 'fini') fini++; else if (g === 'cours') cours++
    if (t) triage++
    if (d) deviation++
    if (t && d) deux++
    if (!t && !d) propres++
  }
  return { propres, triage, deviation, deux, rectif, fini, cours }
})
// Répartition des DDL en attente (affichés) par vérificateur, groupée par périmètre.
// Permet de CONFIRMER visuellement que l'attribution auto est équilibrée et dans l'ordre.
const repartitionParVerif = computed(() => {
  const cnt = {}, totCnt = {}
  for (const v of supDispo.value) { cnt[v] = 0; totCnt[v] = 0 }
  let nonAttribue = 0
  for (const l of attente.value) {
    const v = (l.ddl_verificateur || '').trim()
    if (!v) { nonAttribue++; continue }
    cnt[v] = (cnt[v] || 0) + 1
  }
  // Total de tous les dossiers attribués à chaque vérificateur (toutes situations confondues)
  for (const l of lots.value) {
    const v = (l.ddl_verificateur || '').trim()
    if (v) totCnt[v] = (totCnt[v] || 0) + 1
  }
  // Nombre global de dossiers déjà VÉRIFIÉS par chaque vérificateur
  const verifCnt = {}
  for (const l of verifies.value) {
    const v = (l.ddl_verificateur || '').trim()
    if (v) verifCnt[v] = (verifCnt[v] || 0) + 1
  }
  const groupes = {}
  for (const v of Object.keys(cnt)) {
    const p = (supPerim.value[v] || '').trim() || 'Sans périmètre'
    ;(groupes[p] = groupes[p] || []).push({ nom: v, n: cnt[v], tot: totCnt[v] || 0, verifTot: verifCnt[v] || 0, dispo: supDispo.value.includes(v) })
  }
  const out = Object.entries(groupes).map(([perimetre, vs]) => {
    // « au moins chargé » : vérificateurs triés par charge (Attente) croissante — les disponibles
    // d'abord — puis par ordre alphabétique à charge égale. Les périmètres restent alphabétiques.
    vs.sort((a, b) => (Number(b.dispo) - Number(a.dispo)) || (a.n - b.n) || a.nom.localeCompare(b.nom))
    const ns = vs.map(x => x.n)
    const max = Math.max(...ns, 0), min = ns.length ? Math.min(...ns) : 0
    return { perimetre, vs, total: ns.reduce((s, x) => s + x, 0), max, equilibre: (max - min) <= 1 }
  }).sort((a, b) => a.perimetre.localeCompare(b.perimetre))
  return { groupes: out, nonAttribue, total: attente.value.length, nbVerif: supDispo.value.length }
})
// Filtre optionnel : null = tout, sinon 'propres' | 'triage' | 'deviation' | 'rectif' | 'fini' | 'cours'
const filtreAttente = ref(null)
function basculerFiltreAttente(v) { filtreAttente.value = filtreAttente.value === v ? null : v }
const perimSel = ref([])   // périmètres cochés (vide = tous)
const attenteFiltree = computed(() => {
  // attente est déjà filtrée par périmètre ; ne reste que le filtre triage/déviation.
  const f = filtreAttente.value
  const base = !f ? attente.value : attente.value.filter(l => {
    const t = enTriageDdl(l), d = enDeviationDdl(l)
    if (f === 'rectif' || f === 'fini' || f === 'cours') return groupePriorite(l) === f
    if (f === 'triage') return t
    if (f === 'deviation') return d
    return !t && !d
  })
  // Tri par statut de conditionnement : conditionné, puis en cours, puis non conditionné.
  // Tri stable → à statut égal on garde l'ordre existant (réservés d'abord, puis n° de lot).
  return [...base].sort((a, b) => condRank(a) - condRank(b))
})
const taux = computed(() => {
  const tot = nbVerifies.value + nbAttente.value
  return tot > 0 ? (nbVerifies.value / tot) * 100 : null
})
const planDDL = computed(() => {
  const an = anneeSel.value
  let n = 0
  for (const r of planRaw.value) {
    if (an && Number(r.annee) !== an) continue
    const t = Number(r.produits ? r.produits.taille_lot : 0) || 0
    if (t > 0) n += Number(r.quantite_planifiee || 0) / t
  }
  return Math.round(n)
})
const tauxPlanDDL = computed(() => planDDL.value > 0 ? Math.round((nbVerifies.value / planDDL.value) * 100) : null)
const moisCourant = new Date().getMonth() + 1
const objectifMois = computed(() => {
  const an = anneeSel.value || new Date().getFullYear()
  let n = 0
  for (const r of planRaw.value) {
    if (Number(r.annee) !== an || Number(r.mois) !== moisCourant) continue
    const t = Number(r.produits ? r.produits.taille_lot : 0) || 0
    if (t > 0) n += Number(r.quantite_planifiee || 0) / t
  }
  return Math.round(n)
})
const verifMois = computed(() => {
  const an = anneeSel.value || new Date().getFullYear()
  return verifies.value.filter(l => {
    const d = l.ddl_date_verification ? new Date(l.ddl_date_verification) : null
    return d && d.getFullYear() === an && (d.getMonth() + 1) === moisCourant
  }).length
})
const tauxMois = computed(() => objectifMois.value > 0 ? Math.round((verifMois.value / objectifMois.value) * 100) : null)

const parSuperviseur = computed(() => {
  const m = {}
  for (const l of produits.value) {
    const k = l.ddl_verificateur
    if (!k) continue
    if (!m[k]) m[k] = { nom: k, assignes: 0, verifies: 0 }
    m[k].assignes++
    if (estVerifie(l)) m[k].verifies++
  }
  return Object.values(m)
    .map(x => ({ ...x, taux: x.assignes ? (x.verifies / x.assignes) * 100 : 0 }))
    .sort((a, b) => b.assignes - a.assignes)
})

const parSuperviseurFiltre = computed(() => {
  if (!supSuivis.value.length) return parSuperviseur.value
  return parSuperviseur.value.filter(s => supSuivis.value.includes(s.nom))
})

const superviseurs = computed(() => {
  const s = new Set()
  for (const nom of supList.value) if (nom) s.add(nom)
  for (const l of lots.value) if (l.ddl_verificateur) s.add(l.ddl_verificateur)
  return [...s].sort()
})

const nbAvecRetour = computed(() => verifies.value.filter(l => cyclesLot(l).length).length)
const verifiesFiltres = computed(() => {
  const q = histRecherche.value.trim().toLowerCase()
  const du = histDu.value, au = histAu.value
  return verifies.value.filter(l => {
    const d = l.ddl_date_verification ? String(l.ddl_date_verification).slice(0, 10) : ''
    if (histRetour.value && !cyclesLot(l).length) return false
    if (du && (!d || d < du)) return false
    if (au && (!d || d > au)) return false
    if (q) {
      const lot = String(l.numero_lot || '').toLowerCase()
      const sup = String(l.ddl_verificateur || '').toLowerCase()
      const nom = prodNom(l).toLowerCase()
      const code = (l.produits && l.produits.code_pf ? l.produits.code_pf : '').toLowerCase()
      const aq = (String(l.ddl_aq_verificateur || '') + ' ' + cyclesLot(l).map(c => c.emetteur + ' ' + c.recepteur).join(' ')).toLowerCase()
      if (!(lot.includes(q) || sup.includes(q) || nom.includes(q) || code.includes(q) || aq.includes(q))) return false
    }
    return true
  })
})
const HIST_BASE = 10
const histTout = ref(false)
const verifiesTriees = computed(() => [...verifiesFiltres.value]
  .sort((a, b) => String(b.ddl_date_verification || '').localeCompare(String(a.ddl_date_verification || ''))))
const verifiesAffiches = computed(() => verifiesTriees.value.slice(0, histTout.value ? LIMITE : HIST_BASE))

function prodNom(l) { return l.produits?.designation || l.produits?.code_pf || '—' }
function fmt(n) { return (n == null ? '—' : Number(n).toLocaleString('fr-FR')) }
function fmtPct(p) { return (p == null ? '—' : p.toFixed(1) + ' %') }
function fmtDate(d) {
  if (!d) return '—'
  const x = new Date(d); if (isNaN(x)) return '—'
  return (/[T ]\d{2}:/.test(String(d)) ? x.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) + ' ' : '') + x.toLocaleDateString('fr-FR')
}
function exporterHistoriqueCSV() {
  const list = [...verifiesFiltres.value].sort((a, b) =>
    String(b.ddl_date_verification || '').localeCompare(String(a.ddl_date_verification || '')))
  const rows = [['Lot', 'Code produit', 'Produit', 'Vérificateur', 'Date vérification',
    'Vérification précédente', 'Vérificateur AQ', 'Date vérif. AQ', 'Réserve AQ', 'Nb retours AQ', 'Date retour AQ', 'Émetteur', 'Récepteur', 'Motif', 'Rectifié le', 'Rectifié par']]
  const col = (l, f) => cyclesLot(l).map(c => f(c) || '—').join(' | ')   // plusieurs retours : séparés par « | », dans l'ordre
  for (const l of list) rows.push([
    l.numero_lot || '', (l.produits && l.produits.code_pf) || '', prodNom(l),
    l.ddl_verificateur || '', fmtDate(l.ddl_date_verification),
    premiereVerif(l), l.ddl_aq_verifie ? (l.ddl_aq_verificateur || '') : '', l.ddl_aq_verifie ? fmtDate(l.ddl_aq_date_verification) : '',
    l.ddl_aq_verifie ? (l.ddl_aq_reserve ? 'Oui' : 'Non') : '', cyclesLot(l).length,
    col(l, c => jourLocal(c.retour)), col(l, c => c.emetteur), col(l, c => c.recepteur), col(l, c => c.motif), col(l, c => jourLocal(c.rectifie)), col(l, c => c.par)
  ])
  const csv = rows.map(r => r.map(c => {
    const v = String(c == null ? '' : c)
    return /[",;\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v
  }).join(';')).join('\n')
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = 'historique_ddl_' + new Date().toISOString().slice(0, 10) + '.csv'
  a.click(); URL.revokeObjectURL(url)
}

function ouvrir(l) {
  verifEnCours.value = l.id
  const d = (l.ddl_date_verification && !enRectif(l)) ? String(l.ddl_date_verification).slice(0, 10) : new Date().toISOString().slice(0, 10)
  vForm.value = { verificateur: l.ddl_verificateur || '', date: d, avec_reserve: !!l.ddl_reserve }
  superviseurChoix.value = l.ddl_verificateur || ''
  nouveauSuperviseur.value = ''
  msg.value = ''
}

// --- Zone / périmètre (déduit de la forme du produit) ---
const HORMONAUX_KW = ['levothyrox', 'levothyroxine']
const normZ = (s) => (s || '').toString().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
function zoneForme(forme) {
  const f = normZ(forme); if (!f) return 'autre'
  if (/comprim|gelul|sachet|blister/.test(f)) return 'seche'
  if (/pommade|crem|gel/.test(f)) return 'semi'
  if (/seringue|injectable/.test(f)) return 'seringue'
  return 'autre'
}
function estHormonal(p) {
  if (!p) return false
  if (p.code_pf && hormonalParCode.value[p.code_pf]) return true
  const s = normZ((p.designation || '') + ' ' + (p.code_pf || ''))
  return HORMONAUX_KW.some(k => s.includes(k))
}
function zoneLot(l) { const p = l.produits || {}; const z = zoneForme(p.forme); return (estHormonal(p) && z === 'seche') ? 'seche_hormonale' : z }
const ZONE_LABEL = { seche: 'Forme sèche', seche_hormonale: 'Forme sèche hormonale', semi: 'Forme semi solide', seringue: 'Seringue', autre: 'Forme ?' }
function zoneLabelLot(l) { return ZONE_LABEL[zoneLot(l)] || '—' }
const ZONES = [{ key: 'seche', label: 'Forme sèche' }, { key: 'seche_hormonale', label: 'Forme sèche hormonale' }, { key: 'semi', label: 'Forme semi solide' }, { key: 'seringue', label: 'Seringue' }, { key: 'autre', label: 'Forme ?' }]
function toggleZone(k) { const i = perimSel.value.indexOf(k); if (i >= 0) perimSel.value.splice(i, 1); else perimSel.value.push(k) }
function zoneSel(k) { return perimSel.value.includes(k) }
const zonesDispo = computed(() => { const s = new Set(); for (const l of attenteTous.value) s.add(zoneLot(l)); return ZONES.filter(z => s.has(z.key)) })
const PERIM_TO_ZONE = { 'forme seche': 'seche', 'forme seche hormonale': 'seche_hormonale', 'forme semi solide': 'semi', 'seringue': 'seringue' }
function perimZone(label) { return PERIM_TO_ZONE[normZ(label)] || null }

// Attribution automatique : chaque DDL va à un vérificateur de son périmètre (le moins chargé),
// avec repli sur l'ensemble des vérificateurs disponibles si aucun ne couvre ce périmètre.
async function repartir(auto = false) {
  if (!auto) msg.value = ''
  const pool = supDispo.value.slice()
  if (!pool.length) { if (!auto) msg.value = 'Aucun vérificateur disponible — active-les dans Référentiels → Vérificateurs.'; return }
  const parPerim = {}
  for (const v of pool) { const z = perimZone(supPerim.value[v]); if (z) (parPerim[z] = parPerim[z] || []).push(v) }
  // Dossiers à (ré)attribuer : non attribués ; + en mode manuel, ceux dont le vérificateur
  // n'est pas du bon périmètre ALORS qu'un vérificateur de ce périmètre est disponible.
  const aTraiter = attenteTous.value.filter(l => {
    if (enRectif(l)) return false   // déjà vérifié une fois : on garde son vérificateur
    const cur = (l.ddl_verificateur || '').trim()
    if (!cur) return true
    const z = zoneLot(l)
    return !!(z && parPerim[z] && parPerim[z].length && perimZone(supPerim.value[cur]) !== z)
  })
  if (!aTraiter.length) { if (!auto) msg.value = 'Attributions déjà conformes au périmètre (rien à changer).'; return }
  // Charge actuelle, en excluant les dossiers qu'on va réattribuer
  const ids = new Set(aTraiter.map(l => l.id))
  const charge = {}; for (const v of pool) charge[v] = 0
  for (const l of attenteTous.value) { if (ids.has(l.id)) continue; const v = (l.ddl_verificateur || '').trim(); if (v in charge) charge[v]++ }
  const updates = []
  let horsPerim = 0, reassignes = 0
  for (const l of aTraiter) {
    const z = zoneLot(l)
    const couvert = z && parPerim[z] && parPerim[z].length
    const cands = couvert ? parPerim[z] : pool
    if (!couvert) horsPerim++
    let best = cands[0]; for (const v of cands) if (charge[v] < charge[best]) best = v
    if ((l.ddl_verificateur || '').trim()) reassignes++
    charge[best]++; l.ddl_verificateur = best
    updates.push(supabase.from('ordres_fabrication').update({ ddl_verificateur: best }).eq('id', l.id))
  }
  const res = await Promise.all(updates)
  const err = res.find(r => r.error)
  if (err) { msg.value = err.error.message; return }
  msg.value = aTraiter.length + ' dossier(s) attribué(s) par périmètre'
    + (reassignes ? ' (dont ' + reassignes + ' ré-attribué(s) au bon périmètre)' : '')
    + (horsPerim ? ' — ' + horsPerim + ' sans vérificateur de leur périmètre (sur l\'ensemble)' : '')
    + (auto ? ' (auto).' : '.')
}
async function reserverVerif(l, nom) {
  const r = await supabase.from('ordres_fabrication').update({ ddl_verificateur: nom || null }).eq('id', l.id)
  if (r.error) { msg.value = r.error.message; return }
  await charger()
}
async function valider(l) {
  msg.value = ''
  const nom = (superviseurChoix.value === '__autre__' ? nouveauSuperviseur.value : superviseurChoix.value).trim()
  if (!nom) { msg.value = 'Choisis ou saisis le nom du vérificateur.'; return }
  const r = await supabase.from('ordres_fabrication').update({
    ddl_verifie: true,
    ddl_reserve: !!vForm.value.avec_reserve,
    ddl_verificateur: nom,
    ddl_date_verification: vForm.value.date || null
  }).eq('id', l.id)
  if (r.error) { msg.value = r.error.message; return }
  const errC = enRectif(l) ? await cloturerRectif(l, nom, vForm.value.date || isoJour()) : null
  verifEnCours.value = null
  await charger()
  if (errC) msg.value = 'Circuit du dossier : ' + erreurCircuit(errC)
}

async function devalider(l) {
  const disparait = !dateFinFab(l)   // après dévalidation, le lot n'a plus de date "prêt" → il disparaît de la liste
  const avert = disparait ? `\n\n⚠️ Ce lot n'a pas toutes ses phases « Terminé » : après annulation il DISPARAÎTRA de la liste (fabrication non terminée). Tu pourras le retrouver et le re-vérifier via la recherche de « À traiter ».` : ''
  if (!confirm(`Annuler la vérification du lot ${l.numero_lot} ?` + avert)) return
  const r = await supabase.from('ordres_fabrication').update({
    ddl_verifie: false, ddl_verificateur: null, ddl_date_verification: null
  }).eq('id', l.id)
  if (r.error) { msg.value = r.error.message; return }
  await charger()
}

// ===== Cockpit : helpers d'affichage =====
// Répartition des DDL en attente par ancienneté (pour la tuile KPI « En attente »)
const attenteAges = computed(() => {
  let bad = 0, warn = 0, ok = 0
  for (const l of attente.value) { const c = clsAttente(l); if (c === 'att-bad') bad++; else if (c === 'att-warn') warn++; else ok++ }
  return { bad, warn, ok }
})
// Liste « à traiter » : 1) à rectifier (retour AQ), 2) conditionnés/libérés, 3) conditionnement en cours,
// 4) non conditionnés ; dans chaque groupe, du plus ancien au plus récent. Respecte le filtre actif.
const attenteTriee = computed(() => {
  const q = attRecherche.value.trim().toLowerCase()
  let base = attenteFiltree.value
  if (q) base = base.filter(l => String(l.numero_lot || '').toLowerCase().includes(q)
    || prodNom(l).toLowerCase().includes(q)
    || String(l.produits && l.produits.code_pf || '').toLowerCase().includes(q))
  return [...base].sort((a, b) => {
    const ra = enRectif(a) ? 0 : 1, rb = enRectif(b) ? 0 : 1
    if (ra !== rb) return ra - rb
    if (ra === 0) return (joursAttente(b) ?? -1) - (joursAttente(a) ?? -1)
    const fa = condRank(a), fb = condRank(b)   // conditionné/libéré, puis cond. en cours, puis non conditionné
    if (fa !== fb) return fa - fb
    return (joursAttente(b) ?? -1) - (joursAttente(a) ?? -1)
  })
})
// Localisateur : si le lot recherché n'est pas dans la liste affichée, dire où il est.
const localisationLot = computed(() => {
  const q = attRecherche.value.trim().toLowerCase()
  if (!q) return null
  const affiches = new Set(attenteTriee.value.map(l => l.id))
  const match = lots.value.filter(l => String(l.numero_lot || '').toLowerCase().includes(q))
  if (!match.length) return { type: 'aucun' }
  const l = match.find(x => !affiches.has(x.id))
  if (!l) return null // déjà visible dans la liste
  const info = { lot: l.numero_lot, nom: prodNom(l), obj: l }
  if (estVerifie(l)) return { ...info, type: 'verifie', date: l.ddl_date_verification, verif: l.ddl_verificateur }
  const d = dateDDL(l)
  if (!d) return { ...info, type: 'nonfini' }
  if (anneeSel.value && anYear(d) !== anneeSel.value) return { ...info, type: 'annee', annee: anYear(d) }
  if (perimSel.value.length && !perimSel.value.includes(zoneLot(l))) return { ...info, type: 'perimetre', zone: zoneLot(l) }
  return { ...info, type: 'filtre' }
})
// KPI de priorité : nombre de dossiers + plus ancienne attente ; clic = filtre de la liste « À traiter »
const kpiPriorites = computed(() => [
  { k: 'rectif', label: 'À rectifier', cls: 'kp-rec', aide: 'retour AQ' },
  { k: 'fini', label: 'Conditionné — en attente de vérification', cls: 'kp-fini', aide: 'conditionné ou libéré' },
  { k: 'cours', label: 'Cond. en cours — en attente de vérification', cls: 'kp-cours', aide: 'à vérifier en parallèle' }
].map(x => {
  const ages = attente.value.filter(l => groupePriorite(l) === x.k).map(l => joursAttente(l) ?? 0)
  return { ...x, n: repartitionAttente.value[x.k], max: ages.length ? Math.max(0, ...ages) : null }
}))
const sectionTraiter = ref(null)
function filtrerPriorite(k) {
  basculerFiltreAttente(k)
  if (filtreAttente.value && sectionTraiter.value) sectionTraiter.value.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
// Pipeline de vérification
const pipeline = computed(() => {
  const na = repartitionParVerif.value.nonAttribue
  return { aAttribuer: na, enAttente: Math.max(0, nbAttente.value - na), verifies: nbVerifies.value }
})
// Avatars : initiales + couleur stable par nom
function initiales(nom) { const p = String(nom || '').trim().split(/\s+/); if (!p.length || !p[0]) return '?'; return (p[0][0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() }
const AV_COLORS = ['#6d28d9', '#0d9488', '#b45309', '#2563eb', '#db2777', '#0891b2', '#7c3aed', '#15803d']
function avColor(nom) { let h = 0; const s = String(nom || ''); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return AV_COLORS[h % AV_COLORS.length] }
// Suivi mensuel : barres vérifiés / en attente
const verifParMoisMax = computed(() => Math.max(1, ...verifParMois.value))
const attenteParMoisMax = computed(() => Math.max(1, ...attenteParMois.value))
const verifTotalAnnee = computed(() => verifParMois.value.reduce((a, b) => a + (Number(b) || 0), 0))
const attenteTotalAnnee = computed(() => attenteParMois.value.reduce((a, b) => a + (Number(b) || 0), 0))
</script>

<template>
  <div class="vd-page vd-ck">
    <PageHeader title="Vérification des dossiers de lot" tone="violet">
      <label class="annee-sel" title="Année">
        <select v-model.number="anneeSel" aria-label="Année">
          <option :value="0">Toutes</option>
          <option v-for="a in ANNEES" :key="a" :value="a">{{ a }}</option>
        </select>
      </label>
    </PageHeader>

    <p v-if="msg" class="alert">{{ msg }}</p>

    <!-- Barre d'outils : filtres périmètre + répartir -->
    <div class="ck-tools">
      <div v-if="zonesDispo.length" class="ck-chips" title="Filtrer par périmètre (plusieurs choix possibles)">
        <button type="button" class="ck-chip" :class="{ on: !perimSel.length }" @click="perimSel = []">Tous</button>
        <button type="button" v-for="z in zonesDispo" :key="z.key" class="ck-chip" :class="{ on: zoneSel(z.key) }" @click="toggleZone(z.key)">{{ z.label }}</button>
      </div>
      <span class="ck-sp"></span>
      <button v-if="peutEditer" type="button" class="ck-btn ghost" @click="repartir(false)" title="Attribuer automatiquement les dossiers en attente au vérificateur le moins chargé de chaque périmètre">↻ Répartir</button>
    </div>

    <!-- KPI hero -->
    <div class="ck-kpis">
      <div class="ck-kpi accent"><span class="ck-edge e-violet"></span>
        <div class="ck-lab">En attente</div>
        <div class="ck-val">{{ fmt(nbAttente) }}</div>
        <div class="ck-split"><span class="seg" :style="{ flex: attenteAges.bad, background: 'var(--ck-red)' }"></span><span class="seg" :style="{ flex: attenteAges.warn, background: 'var(--ck-amber)' }"></span><span class="seg" :style="{ flex: Math.max(0.2, attenteAges.ok), background: '#dbe2ec' }"></span></div>
        <div class="ck-meta">{{ attenteAges.bad }} &gt;14 j · {{ attenteAges.warn }} en 8-14 j · {{ attenteAges.ok }} récents</div>
      </div>
      <div class="ck-kpi"><span class="ck-edge e-teal"></span>
        <div class="ck-lab">Vérifiés<span v-if="anneeSel"> ({{ anneeSel }})</span></div>
        <div class="ck-val ok">{{ fmt(nbVerifies) }}</div>
        <div class="ck-meta">{{ fmt(verifMois) }} ce mois-ci</div>
      </div>
      <div class="ck-kpi"><span class="ck-edge e-blue"></span>
        <div class="ck-lab">Avancement / plan</div>
        <div class="ck-val">{{ tauxPlanDDL != null ? tauxPlanDDL : '—' }}<span v-if="tauxPlanDDL != null" class="pc">%</span></div>
        <svg v-if="tauxPlanDDL != null" class="ck-ring" width="38" height="38" viewBox="0 0 38 38"><circle cx="19" cy="19" r="15" fill="none" stroke="#e8ecf5" stroke-width="5"/><circle cx="19" cy="19" r="15" fill="none" stroke="var(--ck-blue)" stroke-width="5" stroke-linecap="round" :stroke-dasharray="94.2" :stroke-dashoffset="94.2 * (1 - Math.min(100, tauxPlanDDL) / 100)" transform="rotate(-90 19 19)"/></svg>
        <div class="ck-meta">{{ fmt(nbVerifies) }} / {{ fmt(planDDL) }} prévus</div>
      </div>
      <div class="ck-kpi"><span class="ck-edge" :class="'e-' + clsKpi(kpiQualite.brft)"></span>
        <div class="ck-lab" title="Batch Right First Time : lots sans triage, sans rejet et sans déviation ÷ total lots">BRFT</div>
        <div class="ck-val" :class="clsKpi(kpiQualite.brft)">{{ kpiQualite.brft != null ? kpiQualite.brft : '—' }}<span v-if="kpiQualite.brft != null" class="pc">%</span></div>
        <div class="ck-meta">{{ kpiQualite.brftOk }} / {{ kpiQualite.total }} lots propres</div>
      </div>
      <div class="ck-kpi"><span class="ck-edge" :class="'e-' + clsKpi(kpiQualite.brrft)"></span>
        <div class="ck-lab" title="Batch Record Right First Time : dossiers vérifiés SANS réserve ÷ dossiers vérifiés">BRRFT</div>
        <div class="ck-val" :class="clsKpi(kpiQualite.brrft)">{{ kpiQualite.brrft != null ? kpiQualite.brrft : '—' }}<span v-if="kpiQualite.brrft != null" class="pc">%</span></div>
        <div class="ck-meta">{{ kpiQualite.brrftOk }} / {{ kpiQualite.nbVerif }} sans réserve</div>
      </div>
      <div class="ck-kpi"><span class="ck-edge" :class="kpiQualite.nbDeviations > 0 ? 'e-red' : 'e-teal'"></span>
        <div class="ck-lab">Déviations</div>
        <div class="ck-val" :class="kpiQualite.nbDeviations > 0 ? 'bad' : 'ok'">{{ kpiQualite.nbDeviations }}</div>
        <div class="ck-meta">{{ kpiQualite.nbTriage }} triage · {{ kpiQualite.nbRejet }} rejet</div>
      </div>
    </div>

    <!-- KPI de priorité (clic = filtre « À traiter ») -->
    <div class="ck-prio">
      <button v-for="p in kpiPriorites" :key="p.k" type="button" class="ck-kpi ck-pk" :class="[p.cls, { on: filtreAttente === p.k, zero: !p.n }]" :aria-pressed="filtreAttente === p.k" @click="filtrerPriorite(p.k)">
        <span class="ck-edge"></span>
        <span class="ck-lab">{{ p.label }}</span>
        <span class="ck-val">{{ fmt(p.n) }}</span>
        <span class="ck-meta">{{ p.aide }}<template v-if="p.n"> · plus ancien : {{ p.max === 0 ? "aujourd'hui" : p.max + ' j' }}</template></span>
      </button>
    </div>

    <!-- Pipeline -->
    <div class="ck-pipe">
      <div class="ck-stage"><div class="n amber"><span class="dot" style="background:var(--ck-amber)"></span>{{ pipeline.aAttribuer }}</div><div class="t">À attribuer</div><span class="arw">›</span></div>
      <div class="ck-stage"><div class="n blue"><span class="dot" style="background:var(--ck-blue)"></span>{{ pipeline.enAttente }}</div><div class="t">Attribués · en attente</div><span class="arw">›</span></div>
      <div class="ck-stage"><div class="n teal"><span class="dot" style="background:var(--ck-teal)"></span>{{ pipeline.verifies }}</div><div class="t">Vérifiés</div></div>
    </div>

    <!-- Corps : à traiter (gauche) + charge & suivi (droite) -->
    <div class="ck-grid">

      <!-- À traiter par ancienneté -->
      <section ref="sectionTraiter" class="card ck-card ck-left">
        <div class="ck-ch"><h2>À traiter — par ancienneté</h2><span class="ck-count">{{ nbAttente }}</span><span class="ck-sp"></span>
          <div class="ck-fchips">
            <button type="button" class="ck-fchip" :class="{ on: !filtreAttente }" @click="filtreAttente = null">Tous</button>
            <button v-if="repartitionAttente.rectif || filtreAttente === 'rectif'" type="button" class="ck-fchip t-rec" :class="{ on: filtreAttente === 'rectif' }" @click="basculerFiltreAttente('rectif')">À rectifier {{ repartitionAttente.rectif }}</button>
            <button type="button" class="ck-fchip t-tri" :class="{ on: filtreAttente === 'triage' }" @click="basculerFiltreAttente('triage')">Triage {{ repartitionAttente.triage }}</button>
            <button type="button" class="ck-fchip t-dev" :class="{ on: filtreAttente === 'deviation' }" @click="basculerFiltreAttente('deviation')">Déviation {{ repartitionAttente.deviation }}</button>
          </div>
        </div>
        <div class="ck-searchrow">
          <input v-model="attRecherche" type="search" class="ck-search" placeholder="Rechercher un lot (n°, produit, code)…" />
          <button v-if="attRecherche" type="button" class="ck-searchx" title="Effacer" @click="attRecherche = ''">×</button>
        </div>
        <div v-if="localisationLot" class="ck-locate" :class="'loc-' + localisationLot.type">
          <template v-if="localisationLot.type === 'aucun'">Aucun lot « {{ attRecherche }} » dans les données chargées.</template>
          <template v-else-if="localisationLot.type === 'verifie'"><b>Lot {{ localisationLot.lot }}</b> — {{ localisationLot.nom }} : <b>déjà vérifié</b><span v-if="localisationLot.date"> le {{ fmtDate(localisationLot.date) }}</span><span v-if="localisationLot.verif"> par {{ localisationLot.verif }}</span>. → voir <b>DDL vérifiés</b> (recherche à droite).</template>
          <template v-else-if="localisationLot.type === 'nonfini'"><b>Lot {{ localisationLot.lot }}</b> — {{ localisationLot.nom }} : <b>fabrication non terminée</b> — une phase de la gamme n'est pas encore « Terminé ». Le DDL apparaîtra une fois toutes les phases pointées.</template>
          <template v-else-if="localisationLot.type === 'annee'"><b>Lot {{ localisationLot.lot }}</b> — {{ localisationLot.nom }} : terminé en <b>{{ localisationLot.annee }}</b>. Mets le filtre <b>Année</b> sur « Toutes » (ou {{ localisationLot.annee }}) pour le voir.</template>
          <template v-else-if="localisationLot.type === 'perimetre'"><b>Lot {{ localisationLot.lot }}</b> — {{ localisationLot.nom }} : hors du périmètre sélectionné (zone {{ localisationLot.zone }}). Clique <b>Tous</b> dans les périmètres.</template>
          <template v-else><b>Lot {{ localisationLot.lot }}</b> — {{ localisationLot.nom }} : présent mais masqué par un filtre actif.</template>
          <div v-if="peutEditer && localisationLot.obj && localisationLot.type !== 'verifie'" class="ck-locate-act">
            <button v-if="verifEnCours !== localisationLot.obj.id" class="btn sm" @click="ouvrir(localisationLot.obj)">Vérifier ce lot directement</button>
            <div v-else class="verif-form">
              <select v-model="superviseurChoix" class="sv-sel">
                <option value="">— Choisir un vérificateur —</option>
                <option v-for="s in superviseurs" :key="s" :value="s">{{ s }}</option>
                <option value="__autre__">＋ Autre (saisir un nom)…</option>
              </select>
              <input v-if="superviseurChoix === '__autre__'" list="superv-list" v-model="nouveauSuperviseur" placeholder="Nom du vérificateur" />
              <input type="date" v-model="vForm.date" /><label class="verif-chk"><input type="checkbox" v-model="vForm.avec_reserve" /> Avec réserve</label>
              <button class="btn sm" @click="valider(localisationLot.obj)">Enregistrer</button>
              <button class="link" @click="verifEnCours = null">Annuler</button>
            </div>
          </div>
        </div>
        <div class="ck-plist">
          <div v-if="!attente.length" class="empty">Aucun DDL en attente. 🎉</div>
          <div v-else-if="!attenteTriee.length" class="empty">{{ attRecherche ? 'Aucun lot en attente ne correspond à la recherche.' : 'Aucun DDL dans cette catégorie.' }}</div>
          <template v-for="l in attenteTriee" :key="l.id">
            <div class="ck-prow" :class="{ 'is-open': verifEnCours === l.id, 'is-rectif': enRectif(l) }">
              <div class="ck-age" :class="clsAttente(l)"><span class="d">{{ joursAttente(l) == null ? '—' : joursAttente(l) }}</span><span class="j">{{ joursAttente(l) === 0 ? 'auj.' : 'jours' }}</span></div>
              <div class="ck-pinfo">
                <div class="ck-lot">{{ l.numero_lot }}</div>
                <div class="ck-prod">{{ prodNom(l) }}</div>
                <div v-if="enRectif(l)" class="ck-retour">Retour AQ du <b>{{ fmtDate(isoJour(infoRetour(l).date)) }}</b> · {{ infoRetour(l).emetteur }}<template v-if="infoRetour(l).recepteur"> → {{ infoRetour(l).recepteur }}</template><template v-if="infoRetour(l).motif"> · « {{ infoRetour(l).motif }} »</template></div>
                <div class="ck-tags">
                  <span v-if="enRectif(l)" class="ck-tag t-rec">⟲ À rectifier</span>
                  <span class="ck-tag t-perim">{{ zoneLabelLot(l) }}</span>
                  <span v-if="alarmeCondType(l) === 'fini'" class="ck-alarm al-fini" :title="statutCond(l).label + ' — DDL non vérifié : libération bloquée, priorité maximale'"><span class="al-dot"></span>⚠ {{ statutCond(l).label }} · DDL en attente</span>
                  <span v-else-if="alarmeCondType(l) === 'cours'" class="ck-alarm al-cours" :title="'Conditionnement en cours — DDL à vérifier en parallèle'"><span class="al-dot"></span>Cond. en cours</span>
                  <span v-if="enTriageDdl(l)" class="ck-tag t-tri">Triage</span>
                  <span v-if="enDeviationDdl(l)" class="ck-tag t-dev">Déviation</span>
                </div>
              </div>
              <div class="ck-pverif">
                <template v-if="l.ddl_verificateur">
                  <span class="ck-av" :style="{ background: avColor(l.ddl_verificateur) }">{{ initiales(l.ddl_verificateur) }}</span>
                  <span class="ck-nm">{{ l.ddl_verificateur }}</span>
                </template>
                <select v-else-if="peutEditer" class="ck-resv" :value="''" @change="reserverVerif(l, $event.target.value)">
                  <option value="">À attribuer…</option>
                  <option v-for="sup in superviseurs" :key="sup" :value="sup">{{ sup }}</option>
                </select>
                <span v-else class="ck-na">À attribuer</span>
              </div>
              <button v-if="peutEditer" class="ck-go" @click="ouvrir(l)">{{ enRectif(l) ? 'Rectifié' : 'Vérifier' }}</button>
            </div>
            <div v-if="verifEnCours === l.id" class="ck-form">
              <select v-model="superviseurChoix" class="sv-sel">
                <option value="">— Choisir un vérificateur —</option>
                <option v-for="s in superviseurs" :key="s" :value="s">{{ s }}</option>
                <option value="__autre__">＋ Autre (saisir un nom)…</option>
              </select>
              <input v-if="superviseurChoix === '__autre__'" list="superv-list" v-model="nouveauSuperviseur" placeholder="Nom du vérificateur" />
              <input type="date" v-model="vForm.date" /><label class="verif-chk"><input type="checkbox" v-model="vForm.avec_reserve" /> Avec réserve</label>
              <button class="btn sm" @click="valider(l)">Valider</button>
              <button class="link" @click="verifEnCours = null">Annuler</button>
            </div>
          </template>
        </div>
      </section>

      <!-- Colonne droite : charge (haut, au niveau des bulles « À traiter ») + suivi mensuel (bas) -->
      <div class="ck-side">
        <section v-if="repartitionParVerif.nbVerif" class="card ck-card">
          <div class="ck-ch"><h2>Charge par vérificateur</h2><span class="ck-sp"></span><span class="ck-tool">en attente · vérifiés ✓</span></div>
          <div class="ck-wl">
            <div v-for="g in repartitionParVerif.groupes" :key="g.perimetre" class="ck-wgrp">
              <div class="ck-wgrp-h"><span class="p">{{ g.perimetre }}</span><span class="ck-bal" :class="g.equilibre ? 'ok' : 'warn'">{{ g.equilibre ? '✓ équilibré' : '⚠ écart' }}</span></div>
              <div v-for="v in g.vs" :key="v.nom" class="ck-wrow" :class="{ off: !v.dispo }" :title="v.tot + ' attribués · ' + v.verifTot + ' vérifiés au total' + (v.dispo ? '' : ' · indisponible')">
                <span class="ck-av sm" :style="{ background: v.dispo ? avColor(v.nom) : '#94a3b8' }">{{ initiales(v.nom) }}</span>
                <span class="ck-wnm">{{ v.nom }}</span>
                <span class="ck-bar"><span :style="{ width: (g.max ? v.n / g.max * 100 : 0) + '%' }"></span></span>
                <span class="ck-wnums"><b class="ck-wn" title="En attente">{{ v.n }}</b><span class="ck-wv" title="Dossiers vérifiés au total">{{ v.verifTot }} ✓</span></span>
              </div>
            </div>
            <p v-if="repartitionParVerif.nonAttribue" class="ck-na-note">⚠ {{ repartitionParVerif.nonAttribue }} non attribué(s) — clique « ↻ Répartir ».</p>
          </div>
        </section>

        <section class="card ck-card">
          <div class="ck-ch"><h2>Suivi mensuel<span v-if="anneeSel"> — {{ anneeSel }}</span></h2></div>
          <div class="ck-plan">
            <div class="ck-plan-t">Vérifiés / mois <span class="ck-plan-h">({{ verifTotalAnnee }} au total)</span></div>
            <div class="ck-bars">
              <div class="ck-bcol" v-for="(v, i) in verifParMois" :key="'v' + i">
                <span class="ck-bv" :class="{ z: !v }">{{ v || '' }}</span>
                <div class="ck-btrack"><div class="ck-bfill teal" :style="{ height: (v / verifParMoisMax * 100) + '%' }" :title="v + ' vérifiés en ' + MOIS[i]"></div></div>
                <span class="ck-bl" :class="{ cur: i === moisCourant - 1 }">{{ MOIS[i][0] }}</span>
              </div>
            </div>
            <div class="ck-plan-t">En attente / mois <span class="ck-plan-h">({{ attenteTotalAnnee }} au total · clic = détail)</span></div>
            <div class="ck-bars">
              <div class="ck-bcol" v-for="(v, i) in attenteParMois" :key="'a' + i" @click="v && ouvrirMois(i)" :class="{ clk: v }">
                <span class="ck-bv amb" :class="{ z: !v }">{{ v || '' }}</span>
                <div class="ck-btrack"><div class="ck-bfill amber" :style="{ height: (v / attenteParMoisMax * 100) + '%' }" :title="v + ' en attente en ' + MOIS[i]"></div></div>
                <span class="ck-bl">{{ MOIS[i][0] }}</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>

    <!-- Historique -->
    <section class="card ck-card ck-hist">
      <div class="ck-ch"><h2>DDL vérifiés</h2><span class="ck-count">{{ verifiesFiltres.length }}</span><span class="ck-sp"></span>
        <div class="hist-tools">
          <button type="button" class="ck-fchip t-rec" :class="{ on: histRetour }" :aria-pressed="histRetour" title="N'afficher que les dossiers retournés par l'AQ puis rectifiés" @click="histRetour = !histRetour">⟲ Avec retour AQ {{ nbAvecRetour }}</button>
          <input v-model="histRecherche" type="search" class="hist-search" placeholder="Rechercher (lot, produit, nom)…" />
          <label class="dlab">Du <input type="date" v-model="histDu" /></label>
          <label class="dlab">Au <input type="date" v-model="histAu" /></label>
          <button class="ck-btn ghost" @click="exporterHistoriqueCSV" :disabled="!verifiesFiltres.length">Exporter CSV</button>
        </div>
      </div>
      <div v-if="!verifiesFiltres.length" class="empty">Aucun DDL vérifié pour ces critères.</div>
      <div v-else class="ck-htbl">
        <table class="mini">
          <thead><tr><th>Lot</th><th>Produit</th><th>Périmètre</th><th>Vérificateur</th><th>Statut</th><th>Date d'envoi</th><th>Vérif. AQ</th><th>Retour AQ</th><th>Émetteur</th><th>Récepteur</th><th>Rectifié le</th><th class="ck-hact"></th></tr></thead>
          <tbody>
            <template v-for="l in verifiesAffiches" :key="l.id">
              <tr>
                <td class="mono">{{ l.numero_lot }}</td>
                <td class="desig">{{ prodNom(l) }}</td>
                <td class="nowrap">{{ zoneLabelLot(l) }}</td>
                <td class="nowrap"><span class="vcell"><span class="ck-av xs" :style="{ background: avColor(l.ddl_verificateur) }">{{ initiales(l.ddl_verificateur) }}</span><span class="vnm">{{ l.ddl_verificateur || '—' }}</span></span></td>
                <td>
                  <span v-if="enDeviationDdl(l)" class="ck-st st-dev">Déviation</span>
                  <span v-else-if="l.ddl_reserve" class="ck-st st-res">⚠ Avec réserve</span>
                  <span v-else class="ck-st st-ok">✓ Sans réserve</span>
                </td>
                <td class="nowrap">{{ fmtDate(l.ddl_date_verification) }}<div v-if="premiereVerif(l)" class="ck-avant">1ʳᵉ : {{ premiereVerif(l) }}</div></td>
                <td class="nowrap"><template v-if="l.ddl_aq_verifie">{{ fmtDate(l.ddl_aq_date_verification) }}<div class="ck-avant">{{ l.ddl_aq_verificateur || '—' }}<b v-if="l.ddl_aq_reserve"> · ⚠ réserve</b></div></template><span v-else class="ck-vide">En attente</span></td>
                <template v-if="cyclesLot(l).length">
                  <td class="nowrap ck-cy"><div v-for="(c, i) in cyclesLot(l)" :key="i"><span v-if="cyclesLot(l).length > 1" class="ck-cyn">{{ i + 1 }}</span>{{ jourLocal(c.retour) }}</div></td>
                  <td class="nowrap ck-cy"><div v-for="(c, i) in cyclesLot(l)" :key="i">{{ c.emetteur }}</div></td>
                  <td class="nowrap ck-cy"><div v-for="(c, i) in cyclesLot(l)" :key="i" :title="c.motif ? 'Motif : ' + c.motif : ''">{{ c.recepteur || '—' }}</div></td>
                  <td class="nowrap ck-cy"><div v-for="(c, i) in cyclesLot(l)" :key="i">{{ jourLocal(c.rectifie) }}</div></td>
                </template>
                <template v-else><td class="ck-vide">—</td><td class="ck-vide">—</td><td class="ck-vide">—</td><td class="ck-vide">—</td></template>
                <td class="right nowrap ck-hact">
                  <button v-if="peutEditer && etapeCircuit(l) !== 'archive'" type="button" class="ck-rectif" title="Retour AQ : classer ce dossier dans « À traiter »" @click="ouvrirRectif(l)">⟲ À rectifier</button>
                  <button v-if="estAdmin" class="link" @click="ouvrir(l)">Modifier</button>
                  <button v-if="peutEditer" class="link danger" @click="devalider(l)">Dévalider</button>
                </td>
              </tr>
              <tr v-if="verifEnCours === l.id">
                <td colspan="12">
                  <div class="verif-form">
                    <select v-model="superviseurChoix" class="sv-sel">
                      <option value="">— Choisir un vérificateur —</option>
                      <option v-for="s in superviseurs" :key="s" :value="s">{{ s }}</option>
                      <option value="__autre__">＋ Autre (saisir un nom)…</option>
                    </select>
                    <input v-if="superviseurChoix === '__autre__'" list="superv-list" v-model="nouveauSuperviseur" placeholder="Nom du vérificateur" />
                    <input type="date" v-model="vForm.date" /><label class="verif-chk"><input type="checkbox" v-model="vForm.avec_reserve" /> Avec réserve</label>
                    <button class="btn sm" @click="valider(l)">Enregistrer</button>
                    <button class="link" @click="verifEnCours = null">Annuler</button>
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
      <div v-if="verifiesFiltres.length > HIST_BASE" class="ck-histmore">
        <button class="ck-btn ghost" @click="histTout = !histTout">
          {{ histTout ? '▲ Réduire' : '▼ Afficher les ' + fmt(Math.min(verifiesFiltres.length, LIMITE) - HIST_BASE) + ' autres' }}
        </button>
        <span class="ck-histmeta">{{ verifiesAffiches.length }} / {{ fmt(verifiesFiltres.length) }} affichés</span>
      </div>
      <p v-if="histTout && verifiesFiltres.length > verifiesAffiches.length" class="empty">
        … {{ fmt(verifiesFiltres.length - verifiesAffiches.length) }} autres (affichage limité à {{ LIMITE }} ; affine la recherche ou les dates).
      </p>
    </section>

    <datalist id="superv-list">
      <option v-for="s in superviseurs" :key="s" :value="s"></option>
    </datalist>
    <!-- Retour AQ : dossier à rectifier -->
    <div v-if="rectifLot" class="vd-modal-overlay" @click.self="rectifLot = null">
      <form class="vd-modal ck-rmodal" role="dialog" aria-label="Dossier à rectifier" @submit.prevent="envoyerRectif">
        <div class="vd-modal-head">
          <h3 class="vd-modal-title">Dossier à rectifier — lot {{ rectifLot.numero_lot }}</h3>
          <button type="button" class="vd-modal-close" aria-label="Fermer" @click="rectifLot = null">✕</button>
        </div>
        <div class="ck-rbody">
          <div class="ck-prod">{{ prodNom(rectifLot) }}</div>
          <label>Émetteur (AQ)<input v-model="rForm.emetteur" list="emet-list" placeholder="Nom de l'émetteur" /></label>
          <label>Récepteur (Fabrication)<input v-model="rForm.recepteur" list="superv-list" placeholder="Nom du récepteur" /></label>
          <label>Date<input type="date" v-model="rForm.date" :max="isoJour()" /></label>
          <p v-if="rErreur" class="alert">{{ rErreur }}</p>
          <div class="ck-ract">
            <button type="button" class="ck-btn ghost" @click="rectifLot = null">Annuler</button>
            <button type="submit" class="ck-btn" :disabled="rEnvoi">{{ rEnvoi ? 'Enregistrement…' : 'Classer à traiter' }}</button>
          </div>
        </div>
      </form>
    </div>
    <datalist id="emet-list"><option v-for="s in emetteursAQ" :key="s" :value="s"></option></datalist>
    <div v-if="moisSel != null" class="vd-modal-overlay" @click.self="moisSel = null">
      <div class="vd-modal">
        <div class="vd-modal-head">
          <h3 class="vd-modal-title">En attente de vérification — {{ MOIS_LONG[moisSel] }}<span v-if="anneeSel"> {{ anneeSel }}</span> ({{ lotsDuMois.length }})</h3>
          <button class="vd-modal-close" @click="moisSel = null">✕</button>
        </div>
        <div class="vd-modal-body">
          <div v-if="!lotsDuMois.length" class="empty">Aucun dossier en attente ce mois-là.</div>
          <table v-else class="mini-vd">
            <thead><tr><th>N° lot</th><th>Produit</th><th class="right">Fin fab.</th></tr></thead>
            <tbody>
              <tr v-for="l in lotsDuMois" :key="l.id" :class="{ 'ddl-triage': enTriageDdl(l), 'ddl-deviation': enDeviationDdl(l) }">
                <td class="strong">{{ l.numero_lot }}</td>
                <td>{{ l.produits ? l.produits.designation : '—' }}</td>
                <td class="right nowrap">{{ fmtDate(dateDDL(l)) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.vd-page { color: #1b2733; }

/* ====================== Cockpit QA ====================== */
.vd-ck{
  --ck-bg:#f2f4fb; --ck-ink:#0f172a; --ck-muted:#64748b; --ck-faint:#94a3b8;
  --ck-line:#e7eaf3; --ck-line2:#eef1f8;
  --ck-violet:#6d28d9; --ck-violet-soft:#efe9fe; --ck-violet-ink:#5b21b6;
  --ck-teal:#0d9488; --ck-teal-soft:#d4f5ef;
  --ck-amber:#d97706; --ck-amber-soft:#fdeecb;
  --ck-red:#dc2626; --ck-red-soft:#fde3e3;
  --ck-blue:#2563eb; --ck-blue-soft:#e3ebfe;
}
.vd-ck .card{background:#fff;border:1px solid var(--ck-line);border-radius:14px;overflow:hidden}

/* toolbar */
.ck-tools{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:4px 0 12px}
.ck-chips{display:flex;gap:6px;flex-wrap:wrap}
.ck-chip{font-size:12.5px;font-weight:650;padding:6px 12px;border-radius:999px;background:#fff;border:1px solid var(--ck-line);color:#334155;cursor:pointer}
.ck-chip.on{background:var(--ck-violet);border-color:var(--ck-violet);color:#fff}
.ck-sp{flex:1}
.ck-btn{font-size:13px;font-weight:700;padding:8px 14px;border-radius:10px;border:1px solid var(--ck-violet);background:var(--ck-violet);color:#fff;cursor:pointer}
.ck-btn.ghost{background:#fff;color:var(--ck-violet-ink);border-color:#d8ccf6}
.ck-btn:disabled{opacity:.45;cursor:default}

/* KPI hero */
.ck-kpis{display:grid;grid-template-columns:repeat(6,1fr);gap:12px;margin-bottom:12px}
.ck-kpi{background:#fff;border:1px solid var(--ck-line);border-radius:14px;padding:13px 15px;position:relative;overflow:hidden}
.ck-kpi.accent{background:linear-gradient(180deg,#fbfaff,#fff);border-color:#e4d9fb}
.ck-edge{position:absolute;left:0;top:0;bottom:0;width:4px}
.e-violet{background:var(--ck-violet)} .e-teal,.e-ok{background:var(--ck-teal)} .e-amber,.e-warn{background:var(--ck-amber)} .e-red,.e-bad{background:var(--ck-red)} .e-blue{background:var(--ck-blue)}
.ck-lab{font-size:11.5px;font-weight:700;color:var(--ck-muted);margin-bottom:6px}
.ck-val{font-size:28px;font-weight:820;letter-spacing:-.03em;line-height:1;font-variant-numeric:tabular-nums}
.ck-val .pc{font-size:16px}
.ck-val.ok{color:var(--ck-teal)} .ck-val.warn{color:var(--ck-amber)} .ck-val.bad{color:var(--ck-red)}
.ck-meta{font-size:11px;color:var(--ck-faint);margin-top:6px;font-weight:600}
.ck-split{display:flex;gap:4px;margin-top:8px}
.ck-split .seg{height:6px;border-radius:3px;min-width:4px}
.ck-ring{position:absolute;right:12px;top:12px}

/* KPI de priorité */
.ck-prio{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:12px}
.ck-pk{display:flex;flex-direction:column;text-align:left;font:inherit;color:inherit;cursor:pointer;--kp:#c2410c}
.ck-pk.kp-fini{--kp:var(--ck-red)} .ck-pk.kp-cours{--kp:var(--ck-amber)}
.ck-pk .ck-edge{background:var(--kp)} .ck-pk .ck-val{color:var(--kp)} .ck-pk .ck-meta{margin-top:auto;padding-top:6px}
.ck-pk.zero{--kp:var(--ck-faint)}
.ck-pk:hover{border-color:var(--kp)}
.ck-pk.on{border-color:var(--kp);box-shadow:0 0 0 2px var(--kp)}
.ck-left{scroll-margin-top:130px}
@media (max-width:600px){.ck-prio{gap:8px} .ck-pk{padding:11px 10px 11px 13px} .ck-pk .ck-lab{font-size:11px;line-height:1.3} .ck-pk .ck-val{margin-top:auto}}

/* pipeline */
.ck-pipe{display:flex;background:#fff;border:1px solid var(--ck-line);border-radius:14px;padding:4px;margin-bottom:14px}
.ck-stage{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:11px 8px;position:relative}
.ck-stage .n{font-size:23px;font-weight:820;font-variant-numeric:tabular-nums}
.ck-stage .n.amber{color:var(--ck-amber)} .ck-stage .n.blue{color:var(--ck-blue)} .ck-stage .n.teal{color:var(--ck-teal)}
.ck-stage .t{font-size:11.5px;font-weight:700;color:var(--ck-muted);margin-top:2px;text-align:center}
.ck-stage .dot{width:9px;height:9px;border-radius:50%;display:inline-block;margin-right:6px;vertical-align:1px}
.ck-stage .arw{position:absolute;right:-8px;top:50%;transform:translateY(-50%);color:var(--ck-faint);font-size:16px;z-index:2;background:#fff}

/* grid */
.ck-grid{display:grid;grid-template-columns:1.6fr 1fr;gap:14px;align-items:stretch}
.ck-side{display:flex;flex-direction:column;gap:14px;min-height:0}
/* « À traiter » épouse la hauteur de la colonne droite : la liste défile, même base en bas */
.ck-left{display:flex;flex-direction:column;min-height:0}
.ck-left .ck-plist{flex:1 1 auto;min-height:0;overflow-y:auto}
.ck-ch{display:flex;align-items:center;gap:10px;padding:12px 15px;border-bottom:1px solid var(--ck-line2);flex-wrap:wrap}
.ck-ch h2{font-size:14.5px;font-weight:800;letter-spacing:-.01em}
.ck-count{font-size:12px;font-weight:800;color:var(--ck-violet-ink);background:var(--ck-violet-soft);border-radius:999px;padding:2px 9px}
.ck-ch .ck-sp{flex:1}
.ck-tool{font-size:11.5px;color:var(--ck-muted);font-weight:600}
.ck-fchips{display:flex;gap:5px}
.ck-fchip{font-size:11.5px;font-weight:700;padding:4px 10px;border-radius:999px;border:1px solid var(--ck-line);background:#fff;color:#475569;cursor:pointer}
.ck-fchip.on{background:#334155;border-color:#334155;color:#fff}
.ck-fchip.t-tri.on{background:var(--ck-amber);border-color:var(--ck-amber)}
.ck-fchip.t-dev.on{background:var(--ck-red);border-color:var(--ck-red)}

/* priority list */
.ck-plist{padding:6px 8px}
/* Recherche de lot dans « À traiter » + localisateur */
.ck-searchrow{position:relative;padding:8px 10px 0}
.ck-search{width:100%;font-size:12.5px;padding:7px 28px 7px 11px;border:1px solid var(--ck-line);border-radius:9px;background:#fff;color:var(--ck-ink)}
.ck-search:focus{outline:none;border-color:var(--ck-violet);box-shadow:0 0 0 3px rgba(124,58,237,.12)}
.ck-searchx{position:absolute;right:16px;top:14px;border:none;background:none;color:var(--ck-faint);font-size:17px;line-height:1;cursor:pointer;padding:0 2px}
.ck-searchx:hover{color:var(--ck-ink)}
.ck-locate{margin:8px 10px 0;padding:9px 12px;border-radius:10px;font-size:12px;line-height:1.5;border:1px solid}
.ck-locate b{font-weight:800}
.ck-locate.loc-verifie{background:var(--ck-teal-soft);border-color:#9fe0d6;color:#115e56}
.ck-locate.loc-nonfini{background:var(--ck-blue-soft);border-color:#bcd0fb;color:#1e40af}
.ck-locate.loc-annee,.ck-locate.loc-perimetre,.ck-locate.loc-filtre{background:var(--ck-amber-soft);border-color:#f3d9a3;color:#92400e}
.ck-locate.loc-aucun{background:#f1f5f9;border-color:#e2e8f0;color:#64748b}
.ck-locate-act{margin-top:9px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.ck-prow{display:grid;grid-template-columns:auto 1fr auto auto;gap:12px;align-items:center;padding:9px 10px;border-radius:11px}
.ck-prow:hover{background:#f8f9fe}
.ck-prow.is-open{background:#f5f3fe}
.ck-age{display:flex;flex-direction:column;align-items:center;justify-content:center;width:50px;height:46px;border-radius:10px;font-weight:850;line-height:1;flex:none}
.ck-age .d{font-size:18px} .ck-age .j{font-size:9px;font-weight:700;opacity:.8;margin-top:2px}
.ck-age.att-bad{background:var(--ck-red-soft);color:var(--ck-red)}
.ck-age.att-warn{background:var(--ck-amber-soft);color:var(--ck-amber)}
.ck-age.att-ok,.ck-age{background:#eef2f7;color:#64748b}
.ck-pinfo{min-width:0}
.ck-pinfo .ck-lot{font-weight:800;font-size:14px}
.ck-pinfo .ck-prod{font-size:12.5px;color:var(--ck-muted);font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ck-tags{margin-top:4px;display:flex;gap:5px;flex-wrap:wrap}
.ck-tag{font-size:10px;font-weight:750;padding:2px 7px;border-radius:6px}
.ck-tag.t-perim{background:#eef2ff;color:#3730a3}
.ck-tag.t-cond{background:var(--ck-teal-soft);color:#0f766e}
.ck-tag.t-tri{background:var(--ck-amber-soft);color:#92400e}
.ck-tag.t-dev{background:var(--ck-red-soft);color:#991b1b}
/* Alarme signalétique conditionnement */
.ck-alarm{display:inline-flex;align-items:center;gap:6px;font-size:10px;font-weight:850;padding:2px 9px 2px 7px;border-radius:6px;letter-spacing:.01em;white-space:nowrap}
.ck-alarm .al-dot{width:7px;height:7px;border-radius:50%;flex:none;position:relative}
.ck-alarm .al-dot::after{content:'';position:absolute;inset:-3px;border-radius:50%;border:2px solid currentColor;animation:al-pulse 1.5s ease-out infinite}
.al-fini{background:var(--ck-red-soft);color:#991b1b;box-shadow:inset 0 0 0 1px #f3b3b3}
.al-fini .al-dot{background:var(--ck-red);color:var(--ck-red)}
.al-cours{background:var(--ck-amber-soft);color:#92400e;box-shadow:inset 0 0 0 1px #f0cd86}
.al-cours .al-dot{background:var(--ck-amber);color:var(--ck-amber)}
@keyframes al-pulse{0%{transform:scale(.55);opacity:.75}100%{transform:scale(1.55);opacity:0}}
@media (prefers-reduced-motion:reduce){.ck-alarm .al-dot::after{animation:none;opacity:0}}
.ck-pverif{display:flex;align-items:center;gap:8px;min-width:0}
.ck-av{width:30px;height:30px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;color:#fff;flex:none}
.ck-av.sm{width:26px;height:26px;font-size:10px} .ck-av.xs{width:22px;height:22px;font-size:9px;margin-right:7px}
.ck-nm{font-size:12px;font-weight:650;color:#334155;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:120px}
.ck-na{font-size:11.5px;font-weight:700;color:var(--ck-amber);background:var(--ck-amber-soft);padding:4px 9px;border-radius:7px}
.ck-resv{font-size:12px;padding:5px 8px;border:1px solid #d8ccf6;border-radius:8px;background:#faf8ff;color:#5b21b6;font-weight:600;max-width:150px}
.ck-go{font-size:12.5px;font-weight:750;color:#fff;background:var(--ck-violet);border:none;border-radius:9px;padding:8px 13px;cursor:pointer;white-space:nowrap}
.ck-go:hover{background:#5b21b6}

/* retour AQ : à rectifier */
.ck-prow.is-rectif{background:#fff7ed;box-shadow:inset 3px 0 0 #ea580c}
.ck-tag.t-rec{background:#ffedd5;color:#9a3412}
.ck-fchip.t-rec{color:#9a3412;border-color:#fdba74}
.ck-fchip.t-rec.on{background:#c2410c;border-color:#c2410c;color:#fff}
.ck-retour{font-size:11.5px;color:#9a3412;margin-top:2px}
.ck-rectif{font-size:11.5px;font-weight:700;color:#9a3412;background:#fff7ed;border:1px solid #fdba74;border-radius:8px;padding:5px 10px;cursor:pointer;white-space:nowrap}
.ck-rectif:hover{background:#ffedd5}
.vd-ck .ck-htbl table.mini{table-layout:auto;min-width:1380px}
.vd-ck .ck-htbl table.mini td.desig{max-width:190px}
.ck-avant{font-size:10.5px;color:#64748b;margin-top:1px}
.ck-avant b{color:#92400e}
.ck-vide{color:#94a3b8}
.ck-cy>div{line-height:20px}
.ck-cyn{display:inline-block;min-width:15px;margin-right:5px;text-align:center;font-size:10px;font-weight:800;color:#9a3412;background:#ffedd5;border-radius:5px;line-height:15px}
/* défilement horizontal : n° de lot (et actions sur grand écran) restent visibles */
.vd-ck .ck-htbl tr>:first-child:not([colspan]){position:sticky;left:0;z-index:1;background:#fff}
@media (min-width:900px){.vd-ck .ck-htbl .ck-hact{position:sticky;right:0;z-index:1;background:#fff;box-shadow:-6px 0 8px -8px rgba(15,23,42,.35)}}
.vd-modal.ck-rmodal{width:420px;max-width:100%}
.ck-rbody{padding:14px 18px 18px;display:flex;flex-direction:column;gap:12px}
.ck-rbody label{display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700;color:#475569}
.ck-rbody input{font-size:16px;padding:9px 11px;border:1px solid #cbd5e1;border-radius:9px;background:#fff;color:#0f172a;width:100%;box-sizing:border-box}
.ck-ract{display:flex;justify-content:flex-end;gap:8px}
.ck-form{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 12px;margin:0 8px 8px;background:#f5f3fe;border:1px solid #ddd3f7;border-radius:11px}

/* workload */
.ck-wl{padding:8px 12px 12px}
.ck-wgrp{padding:7px 2px 3px}
.ck-wgrp-h{display:flex;align-items:center;justify-content:space-between;margin-bottom:5px}
.ck-wgrp-h .p{font-size:12px;font-weight:800;color:#0f172a}
.ck-bal{font-size:10px;font-weight:750;padding:2px 7px;border-radius:999px}
.ck-bal.ok{background:var(--ck-teal-soft);color:#0f766e} .ck-bal.warn{background:var(--ck-amber-soft);color:#92400e}
.ck-wrow{display:grid;grid-template-columns:26px minmax(0,1fr) 40px auto;gap:8px;align-items:center;padding:4px 0}
.ck-wrow.off{opacity:.5}
.ck-wnums{display:flex;align-items:baseline;gap:7px;justify-content:flex-end;white-space:nowrap}
.ck-wv{font-size:11px;font-weight:750;color:#0f766e;font-variant-numeric:tabular-nums}
.ck-wnm{font-size:12px;font-weight:600;color:#334155;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ck-bar{height:9px;border-radius:6px;background:#eef1f8;overflow:hidden}
.ck-bar>span{display:block;height:100%;border-radius:6px;background:linear-gradient(90deg,#8b5cf6,#6d28d9)}
.ck-wn{font-size:12.5px;font-weight:800;text-align:right;font-variant-numeric:tabular-nums}
.ck-na-note{font-size:11.5px;color:var(--ck-amber);font-weight:650;margin-top:6px}

/* suivi mensuel */
.ck-plan{padding:10px 14px 14px}
.ck-plan-t{font-size:11.5px;font-weight:750;color:var(--ck-muted);margin:6px 0 4px}
.ck-plan-h{font-weight:600;color:var(--ck-faint)}
.ck-bars{display:flex;align-items:flex-end;gap:5px;height:82px}
.ck-bcol{flex:1;display:flex;flex-direction:column;align-items:center;gap:3px;height:100%}
.ck-bcol.clk{cursor:pointer} .ck-bcol.clk:hover .ck-bfill{filter:brightness(1.08)}
.ck-bv{font-size:10.5px;font-weight:800;color:var(--ck-teal);font-variant-numeric:tabular-nums;line-height:1;min-height:11px}
.ck-bv.amb{color:var(--ck-amber)} .ck-bv.z{color:transparent}
.ck-btrack{flex:1;width:100%;display:flex;align-items:flex-end;justify-content:center}
.ck-bfill{width:70%;max-width:16px;min-height:2px;border-radius:4px 4px 0 0}
.ck-bfill.teal{background:var(--ck-teal)} .ck-bfill.amber{background:var(--ck-amber)}
.ck-bl{font-size:9.5px;color:var(--ck-faint);font-weight:650}
.ck-bl.cur{color:var(--ck-violet);font-weight:850}

/* history */
.ck-hist{margin-top:14px}
.ck-htbl{overflow-x:auto}
.ck-st{font-size:11px;font-weight:750;padding:3px 9px;border-radius:999px;display:inline-block;white-space:nowrap}
.ck-st.st-ok{background:var(--ck-teal-soft);color:#0f766e}
.ck-st.st-res{background:var(--ck-amber-soft);color:#92400e}
.ck-st.st-dev{background:var(--ck-red-soft);color:#991b1b}
.vd-ck .mini td,.vd-ck .mini th{padding:9px 14px}
/* nom vérificateur : avatar + nom sur une seule ligne */
.vd-ck .vcell{display:inline-flex;align-items:center;white-space:nowrap;max-width:100%}
.vd-ck .vnm{white-space:nowrap}
/* bascule afficher 10 / voir le reste */
.ck-histmore{display:flex;align-items:center;gap:12px;padding:12px 15px 2px}
.ck-histmeta{font-size:11.5px;color:var(--ck-faint);font-weight:650}

@media (max-width:1100px){
  .ck-kpis{grid-template-columns:repeat(3,1fr)}
  .ck-grid{grid-template-columns:1fr}
}
/* En 2 colonnes : aligne la 1re barre « Charge par vérificateur » avec le 1er avatar
   de « À traiter » (compense le décalage dû à la barre de recherche). */
@media (min-width:1101px){ .ck-wl{ margin-top:23px } }
@media (max-width:560px){
  .ck-kpis{grid-template-columns:repeat(2,1fr)}
  .ck-pipe{flex-wrap:wrap} .ck-stage{flex-basis:46%}
  .ck-prow{grid-template-columns:auto 1fr;grid-auto-rows:auto}
  .ck-pverif{grid-column:2} .ck-go{grid-column:1 / -1}
}

/* ============ DISPOSITION ============
   Les cartes sont des enfants DIRECTS de .verif-3col, sans colonne intermédiaire.
   Le placement bureau passe par grid-template-areas, l'ordre du DOM étant celui
   voulu sur téléphone. Plus aucun order ni display:contents à maintenir. */
/* Une seule rangée, trois colonnes de hauteur identique. Avec deux rangées, les cartes
   de gauche et de droite se calaient sur des rangées dictées par la liste centrale,
   ce qui creusait un vide entre les deux graphes. */
.verif-3col { display: grid; gap: 8px; grid-template-columns: 1fr 1.7fr; align-items: stretch;
  grid-template-areas: "left att"; }
.z-left { grid-area: left; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.z-left > .card { margin: 0; min-width: 0; }
/* Chaque graphe prend sa hauteur naturelle (pas de découpe). */
.z-graph1, .z-graph2 { flex: 0 0 auto; display: flex; flex-direction: column; }
.z-attente { grid-area: att; min-width: 0; min-height: 0; max-height: min(1040px, calc(100vh - 140px)); }
.z-objtop { flex: 0 0 auto; }
.z-objtop .card-title { margin-bottom: 8px; }
.obj-strip-top { display: flex; align-items: baseline; justify-content: flex-start; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; }
.obj-strip-t { font-size: 12px; font-weight: 800; color: #0f172a; }
.obj-strip-sub { font-weight: 600; color: #94a3b8; font-size: 10.5px; }
.obj-strip-nums { font-size: 12px; font-weight: 700; color: #475569; font-variant-numeric: tabular-nums; }
.obj-strip-nums b.ok { color: #0f766e; }
.obj-strip-pct { margin-left: 8px; font-size: 11px; font-weight: 800; padding: 1px 7px; border-radius: 999px; }
.obj-strip-pct.ok { background: #dcfce7; color: #166534; } .obj-strip-pct.part { background: #fef3c7; color: #92400e; }
/* Objectif et Taux dans une même zone : Taux se place juste sous Objectif,
   sans subir la hauteur de la colonne des graphes. */
.z-side { grid-area: side; display: flex; flex-direction: column; gap: 8px; min-width: 0; min-height: 0; }
.z-side > .card { margin: 0; min-width: 0; }
/* Le tableau des vérificateurs occupe le reste de la colonne et défile chez lui. */
.z-taux { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
.verif-3col > .card { margin: 0; min-width: 0; }
/* La liste centrale défile seule ; les autres cartes suivent la page. */
.z-attente { display: flex; flex-direction: column; overflow: hidden; }
.z-attente .card-title { flex: 0 0 auto; }
.v3-mid-scroll { flex: 1 1 auto; overflow-y: auto; min-height: 0; }
.v3-mid-scroll::-webkit-scrollbar { width: 7px; }
.v3-mid-scroll::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 4px; }
.z-attente table.mini thead th { position: sticky; top: 0; z-index: 2; background: #f6f7fb; }

/* Tablette : deux colonnes, la liste passe pleine largeur. */
@media (max-width: 1200px) {
  .verif-3col { grid-template-columns: 1fr 1fr; grid-template-areas: "att att" "left left"; grid-auto-rows: auto; }
  .z-left { flex-direction: row; }
  .z-left > .card { flex: 1 1 0; }
  .z-side { flex-direction: row; align-items: start; }
  .z-side > .card { flex: 1 1 0; }
}

/* Bureau : on raccourcit la page en bornant les DEUX LISTES longues, chacune dans son
   propre conteneur défilant. Aucune contrainte de hauteur sur la grille ni sur les cartes :
   une hauteur imposée au conteneur fait déborder le contenu et chevaucher la section suivante. */
@media (min-width: 821px) {
  .z-graph1 :deep(.ch), .z-graph2 :deep(.ch) { height: 132px; padding-top: 16px; }
  .z-graph1 :deep(.line-ch), .z-graph2 :deep(.line-ch) { height: 132px; overflow: hidden; }
  .z-graph1 :deep(.lch-svg), .z-graph2 :deep(.lch-svg) { height: 132px; }
  /* Le conteneur défile, la carte garde sa hauteur naturelle. */
  .z-verifies-scroll { max-height: 165px; overflow-y: auto; }
  .z-verifies-scroll::-webkit-scrollbar { width: 7px; }
  .z-verifies-scroll::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 4px; }
}

/* Bureau : compaction d'ensemble. Remplace l'ancien zoom global, qui faussait
   la hauteur de défilement sur mobile et les calculs en vh. */
@media (min-width: 821px) {
  .vd-page { font-size: 13px; }
  .vd-page :deep(h1) { font-size: 19px !important; }
  .prog-nom, .prog-pct { font-size: 11.5px; }
  .hint { margin: -4px 0 8px; font-size: 11px; }
  /* Le sélecteur de style occupe 30 px par graphe : on le resserre. */
  .z-graph1 :deep(.ch-switch), .z-graph2 :deep(.ch-switch) { margin-bottom: 3px; }
  .z-graph1 :deep(.ch-switch button), .z-graph2 :deep(.ch-switch button) { font-size: 10px; padding: 2px 8px; }
  .z-graph1 :deep(.ch-switch-spacer), .z-graph2 :deep(.ch-switch-spacer) { height: 22px; margin-bottom: 3px; }
  .att-rep { margin-bottom: 5px; }
  .z-verifies .hist-head { margin-bottom: 5px; }
}

/* Téléphone : empilement simple, dans l'ordre du DOM. */
@media (max-width: 820px) {
  .verif-3col { display: block; }
  .verif-3col > .card, .z-side > .card, .z-left > .card { width: 100%; margin: 0 0 10px; }
  .z-left { display: block; }
  .z-taux { overflow: visible; }
  .z-side { display: block; }
  .z-attente { display: block; max-height: none; overflow-x: auto; }
  .v3-mid-scroll { overflow: visible; max-height: none; }
  .z-attente table.mini { min-width: 600px; }
  .z-attente table.mini thead th { position: static; }
  .cell-verif, .th-verif { position: static; box-shadow: none; }
  .plan-ddl-top .pddl-top-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px 6px; }
  .plan-ddl-top .pddl-top-bar { grid-column: 1 / -1; min-width: 0; }
  .verif-3col .card, .span2 { padding: 9px 10px; }
  .card-title { font-size: 12px; }
}
.vd-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; margin: 4px 0 18px; }
.vd-head h1 { margin: 0; font-size: 17px; letter-spacing: -0.01em; }
.sub { margin: 4px 0 0; color: #64748b; font-size: 14px; }
.annee-sel { display: flex; align-items: center; }
.annee-sel select { font-size: 13px; padding: 5px 9px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; font-weight: 600; color: #1b2733; min-width: 110px; }

.alert { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; padding: 6px 10px; border-radius: 8px; font-size: 12.5px; margin: 0 0 8px; }

.kpi-grid { display: grid; gap: 14px; margin-bottom: 22px; }
.kpi-grid.k3 { grid-template-columns: repeat(3, 1fr); }
.kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 11px; padding: 9px 11px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.kpi-val { font-size: 16px; font-weight: 700; letter-spacing: -0.02em; }
.kpi-val.accent { color: #0f766e; }
.kpi-val.warn { color: #b45309; }
.kpi-lbl { font-size: 10.5px; color: #64748b; margin-top: 2px; }

.cols { display: grid; grid-template-columns: 1fr 1fr; gap: 22px; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 6px 9px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.card.span2 { grid-column: 1 / -1; }
/* Taille UNIQUE pour tous les titres de carte. Trois redéfinitions successives plus bas
   ramenaient la valeur à 10 px, sauf pour la carte centrale forcée à 12 px en !important :
   d'où des titres de tailles différentes d'une colonne à l'autre. */
.card-title { margin: 0 0 5px; font-size: 12px; line-height: 1.25; }

.prog-row { margin-bottom: 13px; }
.prog-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 5px; }
.prog-nom { font-size: 13px; font-weight: 600; color: #1b2733; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 70%; }
.prog-pct { font-size: 13px; font-weight: 700; color: #0f766e; flex-shrink: 0; }
.bar-track { height: 10px; background: #f1f5f9; border-radius: 999px; overflow: hidden; }
/* Liste des vérificateurs : barre plus fine pour faire tenir les 8 sans défilement. */
.z-taux .bar-track { height: 6px; }
.bar-fill { height: 100%; border-radius: 999px; min-width: 2px; }
.bar-fill.prod { background: #0f766e; }
.bar-fill.ok { background: #16a34a; }
.bar-fill.part { background: #f59e0b; }
.prog-pct.warn { color: #b45309; }
.hint { margin: -8px 0 14px; font-size: 12px; color: #94a3b8; }

.v3-mid-scroll { overflow-x: auto; }
table.mini { width: 100%; border-collapse: collapse; font-size: 11.5px; table-layout: fixed; }
table.mini th { text-align: left; padding: 4px 5px; border-bottom: 2px solid #e2e8f0; font-size: 9.5px; text-transform: uppercase; letter-spacing: .02em; color: #64748b; }
table.mini td { padding: 4px 5px; border-bottom: 1px solid #eef2f6; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 600; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.desig { color: #64748b; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.right { text-align: right; }
.nowrap { white-space: nowrap; }
.empty { color: #94a3b8; font-style: italic; font-size: 13px; }

.btn { display: inline-block; background: #0f766e; color: #fff; border: 0; padding: 6px 14px; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer; }
.btn:hover { background: #0c5f59; }
.btn.sm { padding: 7px 14px; font-size: 13px; }
.link { background: none; border: 0; color: #0f766e; font-size: 13px; font-weight: 600; cursor: pointer; padding: 4px 6px; }
.link:hover { text-decoration: underline; }
.link.danger { color: #b91c1c; }

.verif-form { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 4px 0; }
.verif-form input { font-size: 13px; padding: 5px 9px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #1b2733; }
.verif-form input[list] { min-width: 230px; }

@media (max-width: 900px) {
  .kpi-grid.k3 { grid-template-columns: 1fr; }
  .cols { grid-template-columns: 1fr; }
  .card.span2 { grid-column: auto; }
}
.verif-form select { font-size: 13px; padding: 5px 9px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #1b2733; min-width: 230px; }
.hist-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.hist-head .card-title { margin: 0; }
.hist-count { background: #f1f5f9; color: #475569; font-size: 12px; font-weight: 600; padding: 2px 9px; border-radius: 999px; }
.hist-tools { margin-left: auto; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.hist-search { font-size: 12px; padding: 5px 9px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #1b2733; min-width: 220px; }
.hist-search:focus { outline: 2px solid #0f766e; border-color: #0f766e; }
.dlab { font-size: 12px; color: #64748b; display: inline-flex; align-items: center; gap: 5px; }
.dlab input { font-size: 13px; padding: 6px 8px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #1b2733; }
.hist-exp { font-size: 12px; padding: 5px 10px; border: 1px solid #0f766e; border-radius: 8px; background: #fff; color: #0f766e; font-weight: 600; cursor: pointer; white-space: nowrap; }
.hist-exp:hover { background: #ecfdf5; }
.hist-exp:disabled { opacity: .45; cursor: not-allowed; }
.sup-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.sup-filtre { position: relative; }
.btn-filtre { font-size: 12px; font-weight: 600; color: #475569; background: #fff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 6px 10px; cursor: pointer; white-space: nowrap; }
.btn-filtre:hover { border-color: #0f766e; color: #0f766e; }
.sup-backdrop { position: fixed; inset: 0; z-index: 20; }
.sup-menu { position: absolute; right: 0; top: calc(100% + 4px); z-index: 21; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; box-shadow: 0 10px 28px rgba(16,24,40,.18); padding: 6px; min-width: 210px; max-height: 260px; overflow-y: auto; }
.sup-opt { display: flex; align-items: center; gap: 8px; font-size: 13px; color: #1b2733; padding: 6px 8px; border-radius: 6px; cursor: pointer; white-space: nowrap; }
.sup-opt:hover { background: #f1f5f9; }
.sup-opt input { width: 15px; height: 15px; accent-color: #0f766e; cursor: pointer; }
.chart-hint-vd { font-size: 12px; color: #94a3b8; margin: 8px 0 0; font-style: italic; }
.vd-modal-overlay { position: fixed; inset: 0; background: rgba(15,23,42,.45); display: flex; align-items: center; justify-content: center; z-index: 100; padding: 20px; }
.vd-modal { background: #fff; border-radius: 14px; width: min(640px, 100%); max-height: 82vh; display: flex; flex-direction: column; box-shadow: 0 20px 50px rgba(0,0,0,.3); }
.vd-modal-head { display: flex; align-items: center; gap: 10px; padding: 16px 18px; border-bottom: 1px solid #e2e8f0; }
.vd-modal-title { margin: 0; font-size: 16px; }
.vd-modal-close { margin-left: auto; background: none; border: 0; font-size: 18px; color: #64748b; cursor: pointer; line-height: 1; }
.vd-modal-body { overflow-y: auto; padding: 8px 18px 18px; }
.mini-vd { width: 100%; border-collapse: collapse; font-size: 14px; }
.mini-vd th { text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: .03em; color: #64748b; padding: 8px 10px; border-bottom: 2px solid #e2e8f0; }
.mini-vd td { padding: 8px 10px; border-bottom: 1px solid #eef2f6; }
.mini-vd .right { text-align: right; }
.mini-vd .strong { font-weight: 700; }
.mini-vd .nowrap { white-space: nowrap; }
.verif-chk { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: #b45309; font-weight: 600; white-space: nowrap; cursor: pointer; }
.verif-chk input { width: 15px; height: 15px; cursor: pointer; }
.charts-row { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; align-items: start; }
.charts-row > .card { margin: 0; }
@media (max-width: 900px) { .charts-row { grid-template-columns: 1fr; } }

/* Compact */
.vd-head h1 { font-size: 15px; }
.sub { display: none; }
.vd-head { margin-bottom: 8px; }
.kpi { padding: 8px 11px; }
.kpi-val { font-size: 15px; }
.kpi-lbl { font-size: 9.5px; margin-top: 2px; }
.card { padding: 9px 11px; }
.prog-nom, .prog-pct { font-size: 11px; }
.prog-row { margin-bottom: 8px; }
.hint { font-size: 10px; margin: -4px 0 8px; }
table.mini { font-size: 11px; }
table.mini th { font-size: 9.5px; padding: 4px 5px; }
table.mini td { padding: 3px 5px; }
.btn { padding: 6px 14px; font-size: 12px; }
.btn.sm { padding: 5px 11px; font-size: 11px; }
.verif-form input, .verif-form select { font-size: 12px; padding: 5px 8px; }
.verif-form select { min-width: 180px; }
.btn-filtre { font-size: 11px; padding: 5px 9px; }
.sup-opt { font-size: 11px; padding: 4px 7px; }
.resv-sel { font-size: 10px; padding: 3px 3px; border: 1px solid #cbd5e1; border-radius: 6px; background: #fff; color: #1b2733; width: 74px; max-width: 74px; }
.plan-ddl .pddl-grid { display: flex; flex-direction: column; gap: 4px; margin-bottom: 8px; }
.pddl-row { display: flex; justify-content: space-between; align-items: center; }
.pddl-lbl { font-size: 11px; color: #64748b; }
.pddl-val { font-size: 14px; font-weight: 800; color: #0f172a; }
.pddl-val.ok { color: #0f766e; }
.pddl-val.warn { color: #d97706; }
.pddl-bar-head { display: flex; justify-content: space-between; font-size: 10px; color: #64748b; margin-bottom: 3px; font-weight: 600; }
/* Réduction pour tout visualiser */
.card { padding: 7px 9px; }
.hint { font-size: 9px; margin: -3px 0 6px; }
.pddl-val { font-size: 12px; }
.pddl-lbl { font-size: 10px; }
.pddl-bar-head { font-size: 9px; }
.pddl-grid { gap: 3px !important; margin-bottom: 6px !important; }
.prog-nom, .prog-pct { font-size: 10px; }
.prog-row { margin-bottom: 6px; }
table.mini { font-size: 10px; }
table.mini th { font-size: 8.5px; padding: 3px 4px; }
table.mini td { padding: 2px 4px; }
.bar-track { height: 6px; }
.btn.sm { padding: 4px 9px; font-size: 10px; }
.verif-form input, .verif-form select { font-size: 11px; padding: 4px 7px; }
.resv-sel { font-size: 10px; padding: 2px 5px; }
.chart-hint-vd { font-size: 9px; margin: 4px 0 0; }
.card-title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* Colonnes bornées en hauteur + défilement interne pour tout voir */
.v3-mid .card-title { position: sticky; top: 0; background: #fff; z-index: 2; padding-bottom: 4px; }
/* Réduction forte pour visualiser toutes les cartes */
.card { padding: 5px 7px; }
.hint { font-size: 8px; margin: -2px 0 4px; }
table.mini td { padding: 1px 4px; font-size: 9px; }
table.mini th { font-size: 8px; padding: 2px 4px; }
.prog-row { margin-bottom: 4px; }
.prog-nom, .prog-pct { font-size: 9px; }
.pddl-val { font-size: 11px; }
.pddl-lbl { font-size: 9px; }
.pddl-bar-head { font-size: 8px; }
.chart-hint-vd { font-size: 8px; }
/* Graphes compacts (aires + barres) */
/* Colonne gauche plus étroite + titres minimisés */
/* Colonne centrale : tableau pleine largeur, sans défilement horizontal */
.v3-mid table.mini { table-layout: fixed; width: 100%; }
.v3-mid table.mini th, .v3-mid table.mini td { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.v3-mid table.mini th:nth-child(1), .v3-mid table.mini td:nth-child(1) { width: 12%; }
.v3-mid table.mini th:nth-child(2), .v3-mid table.mini td:nth-child(2) { width: 32%; }
.v3-mid table.mini th:nth-child(3), .v3-mid table.mini td:nth-child(3) { width: 33%; }
.v3-mid table.mini th:nth-child(4), .v3-mid table.mini td:nth-child(4) { width: 13%; }
.v3-mid table.mini th:nth-child(5), .v3-mid table.mini td:nth-child(5) { width: 10%; }
.v3-mid .resv-sel { width: 100%; max-width: 100%; }
.v3-mid .verif-form td { white-space: normal; overflow: visible; }
/* Colonne droite plus étroite */
.plan-ddl-top { margin-bottom: 10px; }
.plan-ddl-top .pddl-top-row { display: flex; align-items: flex-start; gap: 22px; flex-wrap: wrap; }
.plan-ddl-top .pddl-top-item { display: flex; flex-direction: column; gap: 2px; }
.plan-ddl-top .pddl-top-item .pddl-val { font-size: 16px; }
.plan-ddl-top .pddl-top-bar { flex: 1; min-width: 220px; }
.pddl-src { font-size: 9px; color: #94a3b8; font-weight: 500; }
/* 3 colonnes alignées en bas (même hauteur) */
/* Colonne de droite : pas de barre de défilement propre, elle se déroule avec la page.
   Placé APRÈS la règle ci-dessus : même spécificité, c'est l'ordre qui tranche. */

/* Colonnes de même hauteur : bas aligné */
/* Répartition des DDL en attente */
.att-rep { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 7px; margin: 0 0 7px; }
.ar-chip { border: 1px solid #e2e8f0; background: #fff; border-radius: 999px; padding: 2px 9px; font: inherit; font-size: 10.5px; font-weight: 600; color: #475569; cursor: pointer; white-space: nowrap; }
.ar-chip b { font-size: 12px; font-weight: 800; }
.ar-chip:hover { border-color: #cbd5e1; background: #f8fafc; }
.ar-chip.on { box-shadow: inset 0 0 0 1px currentColor; }
.ar-ok { color: #15803d; border-color: #bbf7d0; }
.ar-tri { color: #b45309; border-color: #fde68a; }
.ar-dev { color: #b91c1c; border-color: #fecaca; }
.ar-note { font-size: 10px; color: #94a3b8; font-weight: 600; }

/* Répartition par vérificateur (confirmation de l'équilibre) — carte en haut de page */
.verif-rep-card { border-left: 4px solid #0f766e; }
/* Disposition : contenu principal à gauche, panneau « Répartition » en colonne à droite */
.vd-split { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 12px; align-items: start; }
.vd-main { grid-column: 1; grid-row: 1; min-width: 0; }
.vd-aside { grid-column: 2; grid-row: 1; align-self: start; position: sticky; top: 8px; margin: 0; max-height: calc(100vh - 20px); overflow-y: auto; }
.vd-aside .vr-groups { grid-template-columns: 1fr; }
@media (max-width: 1200px) {
  .vd-split { display: block; }
  .vd-aside { position: static; max-height: none; overflow: visible; margin-bottom: 8px; }
  .vd-aside .vr-groups { grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); }
}
.vr-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.vr-title { font-size: 14px; font-weight: 800; color: #0f172a; }
.vr-count { font-size: 11px; font-weight: 700; color: #94a3b8; }
.vr-sub { font-size: 10.5px; color: #94a3b8; font-weight: 600; flex: 1 1 auto; }
.vr-btn { border: 1px solid #cbd5e1; background: #fff; color: #0f766e; border-radius: 7px; padding: 3px 10px; font: inherit; font-size: 11px; font-weight: 700; cursor: pointer; white-space: nowrap; }
.vr-btn:hover { background: #0f766e; border-color: #0f766e; color: #fff; }
.vr-groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 8px 14px; }
.vr-grp { background: #fff; border: 1px solid #eef2f6; border-radius: 8px; padding: 7px 9px; }
.vr-grp-h { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 5px; }
.vr-perim { font-size: 11px; font-weight: 800; color: #334155; text-transform: capitalize; }
.vr-bal { font-size: 10px; font-weight: 800; padding: 1px 7px; border-radius: 999px; white-space: nowrap; }
.vr-bal.ok { background: #dcfce7; color: #166534; } .vr-bal.warn { background: #fef3c7; color: #92400e; }
.vr-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.vr-list li { display: grid; grid-template-columns: 1fr 46px 46px 40px; align-items: center; gap: 7px; font-size: 11.5px; }
.vr-list li.vr-off { opacity: .55; }
.vr-list li.vr-hd { font-size: 9.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .03em; color: #94a3b8; padding-bottom: 2px; border-bottom: 1px solid #eef2f6; margin-bottom: 2px; }
.vr-hd .vr-col { text-align: right; }
.vr-tot { text-align: right; font-variant-numeric: tabular-nums; color: #334155; }
.vr-nom { font-weight: 700; color: #0f172a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.vr-indispo { font-weight: 600; color: #94a3b8; font-size: 10px; }
.vr-bar { height: 7px; background: #eef2f6; border-radius: 4px; overflow: hidden; }
.vr-bar > span { display: block; height: 100%; background: #0d9488; border-radius: 4px; min-width: 0; }
.vr-n { text-align: right; font-variant-numeric: tabular-nums; color: #0f766e; }
.vr-na { margin: 7px 0 0; font-size: 11px; font-weight: 700; color: #b45309; }
/* Lots en cours de triage (fabrication) */
tr.ddl-triage td { background: #fef3c7; }
tr.ddl-triage:not(.ddl-deviation) .mono::after { content: ' 🔍 triage'; color: #b45309; font-size: .6em; font-weight: 700; white-space: nowrap; }
/* Lot en déviation : rouge clair */
tr.ddl-deviation:not(.ddl-triage) td { background: #fee2e2; }
tr.ddl-deviation:not(.ddl-triage) .mono::after { content: ' ⚠ déviation'; color: #b91c1c; font-size: .6em; font-weight: 700; white-space: nowrap; }
/* Lot en triage ET déviation : ligne coupée en deux (ambre / rouge clair) */
tr.ddl-triage.ddl-deviation { background: linear-gradient(135deg, #fef3c7 0 50%, #fee2e2 50% 100%); }
tr.ddl-triage.ddl-deviation td { background: transparent; }
tr.ddl-triage.ddl-deviation .cell-verif { background: transparent; }
tr.ddl-triage.ddl-deviation .mono::after { content: ' 🔍 ⚠'; color: #b45309; font-size: .6em; font-weight: 700; white-space: nowrap; }

/* ============================================================= *
 * Refonte moderne — couche de surcharge (cohérence violet)
 * ============================================================= */
.vd-page :deep(h1) { font-size: 20px !important; }
.card { border-color: #ece9f6 !important; border-radius: 13px !important; box-shadow: 0 1px 3px rgba(76,29,149,.05) !important; }
.card-title { color: #4c1d95 !important; font-weight: 800 !important; letter-spacing: -.01em !important; border-left: 3px solid #7c3aed; padding-left: 8px; }
.v3-mid .card-title { position: sticky; top: 0; background: #fff; }

/* KPI / valeurs */
.kpi { border-color: #ece9f6 !important; border-radius: 12px !important; background: #fff !important; }
.kpi-val.accent { color: #6d28d9 !important; }
.pddl-val.ok { color: #6d28d9 !important; }

/* Bandeau Plan DDL (en tête) */
.plan-ddl-top { background: linear-gradient(135deg, #faf5ff, #f3f0fd) !important; border-color: #e5d9fb !important; }
.plan-ddl-top .pddl-top-item .pddl-val { color: #1e1b3a; }
.pddl-src { color: #a78bfa !important; }

/* Barres de progression */
.bar-track { background: #efeafb !important; height: 8px !important; border-radius: 999px; }
.bar-fill.prod, .bar-fill.ok { background: linear-gradient(90deg, #8b5cf6, #6d28d9) !important; }
.bar-fill.part { background: linear-gradient(90deg, #fbbf24, #f59e0b) !important; }
.prog-pct { color: #6d28d9 !important; }
.prog-pct.warn { color: #b45309 !important; }

/* Tableaux */
table.mini th, .mini-vd th { color: #6d28d9 !important; }
table.mini tbody tr:hover td { background: #faf9fe; }

/* Boutons */
.btn { background: linear-gradient(135deg, #7c3aed, #6d28d9) !important; border-radius: 9px !important; box-shadow: 0 2px 8px rgba(109,40,217,.25); }
.btn:hover { background: linear-gradient(135deg, #7c3aed, #6d28d9) !important; filter: brightness(1.07); }
.link { color: #6d28d9 !important; }
.link.danger { color: #b91c1c !important; }
.hist-exp { color: #6d28d9 !important; border-color: #ddd6fe !important; }
.hist-exp:hover { background: #f5f3ff !important; }
.btn-filtre:hover { color: #6d28d9 !important; border-color: #c4b5fd !important; }

/* Champs / focus */
.annee-sel select:focus, .verif-form input:focus, .verif-form select:focus, .hist-search:focus { outline: none !important; border-color: #7c3aed !important; box-shadow: 0 0 0 3px rgba(124,58,237,.12) !important; }
.sup-opt input, .verif-chk input { accent-color: #6d28d9; }

/* Modale */
.vd-modal { border-radius: 16px !important; }
.vd-modal-title { color: #4c1d95 !important; }

/* Compteurs / puces */
.hist-count { background: #ede9fe !important; color: #6d28d9 !important; }


/* Mise en page : centrale élargie, latérales équilibrées */

/* Placement explicite des 3 colonnes (robuste, corrige la table centrale) */


/* Titre de la carte centrale : visible en entier (non rogné par le scroll) */
.v3-mid .card-title { position: sticky; top: 0; z-index: 3; background: #fff; margin: 0 0 6px !important; padding: 8px 6px 6px !important; line-height: 1.25 !important; border-bottom: 1px solid #eef0f4; }

/* Empilement titre + en-tête tableau (pas de superposition) */
.v3-mid .card-title { position: sticky !important; top: 0 !important; z-index: 6 !important; background: #fff !important; margin: 0 !important; padding: 5px 6px 4px !important; line-height: 1.25 !important; }
.v3-mid table.mini { border-collapse: separate; border-spacing: 0; }
.v3-mid table.mini thead th { position: sticky !important; top: 30px !important; z-index: 5 !important; background: #f6f7fb !important; }

/* Titre fixe hors défilement + liste scrollable (robuste) */
.v3-mid .card-title { flex: 0 0 auto !important; position: static !important; margin: 0 0 6px !important; }
.v3-mid-scroll { flex: 1 1 auto; overflow-y: auto; min-height: 0; }
.v3-mid-scroll::-webkit-scrollbar { width: 7px; }
.v3-mid-scroll::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 4px; }
.v3-mid table.mini thead th { position: sticky !important; top: 0 !important; z-index: 2; background: #f6f7fb !important; }

/* KPI qualité BRFT / BRRFT */
.pddl-top-item .pddl-mini { font-size: 9px; color: #94a3b8; font-weight: 600; margin-top: 1px; }
.pddl-val.k-ok { color: #16a34a !important; }
.pddl-val.k-warn { color: #d97706 !important; }
.pddl-val.k-bad { color: #dc2626 !important; }
.att-ok { color: #16a34a; }
.att-warn { color: #d97706; }
.att-bad { color: #dc2626; }
.cell-verif, .th-verif { position: sticky; left: 0; z-index: 1; background: #fff; box-shadow: 3px 0 5px -3px rgba(0,0,0,.12); text-align: center; padding-left: 2px; }
tr.ddl-triage .cell-verif { background: #fffbeb; }
.btn-verif { border: 1px solid #0f766e; background: #0f766e; color: #fff; font: inherit; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 6px; cursor: pointer; white-space: nowrap; }
.btn-verif:hover { background: #0d5c55; }


.pool-box { background: #faf5ff; border: 1px solid #e9d5ff; border-radius: 10px; padding: 12px 14px; margin-bottom: 14px; }
.pool-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 8px; }
.pool-title { font-size: 12px; font-weight: 800; color: #6d28d9; text-transform: uppercase; letter-spacing: .03em; }
.z-auto-note { font-size: 11px; font-weight: 600; color: #94a3b8; }
.zperim-filter { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 8px 0 4px; }
.zperim-filter-top { margin: 2px 0 16px; }
.zpf-lbl { font-size: 12px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: .03em; }
.zpf-chip { display: inline-flex; align-items: center; gap: 5px; border: 1px solid #cbd5e1; background: #fff; color: #475569; border-radius: 20px; padding: 4px 11px; font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap; }
.zpf-chip input { accent-color: #7c3aed; width: 14px; height: 14px; cursor: pointer; }
.zpf-chip.on { background: #f5f3ff; border-color: #7c3aed; color: #6d28d9; }
.zpf-reset { border: 0; background: transparent; color: #7c3aed; font-size: 12px; font-weight: 700; cursor: pointer; text-decoration: underline; }
.zperim { display: inline-block; margin-left: 7px; font-size: 10.5px; font-weight: 700; padding: 1px 7px; border-radius: 5px; vertical-align: middle; white-space: nowrap; }
.zperim.z-seche { background: #ecfeff; color: #0e7490; }
.zperim.z-seche_hormonale { background: #f5f3ff; color: #6d28d9; }
.zperim.z-semi { background: #fff7ed; color: #c2410c; }
.zperim.z-seringue { background: #f0fdf4; color: #15803d; }
.zperim.z-autre { background: #fef2f2; color: #b91c1c; }
.scond { display: inline-block; font-size: 10.5px; font-weight: 700; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.scond.sc-ok { background: #ecfdf5; color: #047857; }
.scond.sc-run { background: #fff7ed; color: #c2410c; }
.scond.sc-none { background: #f1f5f9; color: #64748b; }
.alarme-rouge { display: inline-block; width: 9px; height: 9px; border-radius: 50%; background: #ef4444; margin-right: 6px; vertical-align: middle; box-shadow: 0 0 0 0 rgba(239,68,68,.7); animation: alarmePulse 1.1s infinite; }
@keyframes alarmePulse { 0% { box-shadow: 0 0 0 0 rgba(239,68,68,.7); } 70% { box-shadow: 0 0 0 7px rgba(239,68,68,0); } 100% { box-shadow: 0 0 0 0 rgba(239,68,68,0); } }
.btn-repartir { background: #7c3aed; color: #fff; border: 0; border-radius: 8px; padding: 8px 14px; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; }
.btn-repartir:hover:not(:disabled) { background: #6d28d9; }
.btn-repartir:disabled { opacity: .5; cursor: not-allowed; }
.pool-dispo { font-size: 12.5px; color: #475569; }
.pd-chip { background: #ede9fe; color: #6d28d9; font-size: 11px; font-weight: 700; padding: 1px 8px; border-radius: 999px; margin-left: 5px; display: inline-block; }
.pool-vide { font-size: 12px; color: #94a3b8; }
.pool-auto { font-size: 10px; font-weight: 700; color: #94a3b8; text-transform: none; letter-spacing: 0; }
</style>
