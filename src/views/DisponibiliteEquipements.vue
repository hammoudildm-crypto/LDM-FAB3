<script setup>
import { ref, reactive, computed, watch, onMounted, onUnmounted, inject } from 'vue'
import { useRouter } from 'vue-router'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'
import { ICONS, TINTS } from '../icons.js'

const router = useRouter()

const equipements = ref([])
const ateliers = ref([])
const ofs = ref([])
const conds = ref([])
const suivi = ref([])
const planRows = ref([])
// Holding time de stockage par produit (jours). Chargé à part : si les colonnes
// n'existent pas encore côté base, les maps restent vides et aucune alerte ne s'affiche.
const holdTimes = ref({})   // produit_id -> holding time par défaut (nombre)
const holdSteps = ref({})   // produit_id -> { cléPhase: jours } (holding time par étape)
const nbTurbinesMap = ref({})   // produit_id -> nombre de turbines (pelliculage)
const hormonalMap = ref({})     // produit_id -> true si produit du périmètre hormonal
const ongletDispo = ref('file')
const erreur = ref('')
const chargement = ref(true)
const recherche = ref('')

const anneeSel = ref(new Date().getFullYear())
const enCoursOnly = ref(true)

// Phases de fabrication -> colonne de rendement dans ordres_fabrication.
// Un lot "passe" par une phase si le rendement de cette phase est renseigné.
// Gamme de fabrication : ordre logique des phases.
const PHASES = [
  { key: 'pesee',           ordre: 1, label: 'Pesée',               ic: ICONS.hash,     tint: TINTS.slate },
  { key: 'granulation',     ordre: 2, label: 'Granulation',         ic: ICONS.flask,    tint: TINTS.teal },
  { key: 'sechage',         ordre: 3, label: 'Séchage',             ic: ICONS.activity, tint: TINTS.cyan },
  { key: 'melange',         ordre: 4, label: 'Mélange',             ic: ICONS.layers,   tint: TINTS.blue },
  { key: 'compression',     ordre: 5, label: 'Compression',         ic: ICONS.pill,     tint: TINTS.violet },
  { key: 'remplissage',     ordre: 6, label: 'Remplissage gélules', ic: ICONS.package,  tint: TINTS.indigo },
  { key: 'pelliculage',     ordre: 7, label: 'Pelliculage',         ic: ICONS.target,   tint: TINTS.amber },
  { key: 'conditionnement', ordre: 8, label: 'Conditionnement',     ic: ICONS.box,      tint: TINTS.green },
]

// Déduit la phase à partir du type d'équipement (robuste aux variantes de libellé).
function phaseDeType(type) {
  const t = (type || '').toLowerCase()
  if (/pes[ée]|balance|bascule/.test(t)) return 'pesee'
  if (/granul/.test(t)) return 'granulation'
  if (/séch|sech/.test(t)) return 'sechage'
  if (/mélang|melang/.test(t)) return 'melange'
  if (/gélule|gelule|remplis|encapsul|capsul/.test(t)) return 'remplissage'
  if (/compress|presse|compri/.test(t)) return 'compression'
  if (/pellicul|enrob|coat|dragé|drage/.test(t)) return 'pelliculage'
  if (/condition|blister|thermoform|uhlmann|integra|marchesini|emball|étui|etui|fardel|encart|mise en bo/.test(t)) return 'conditionnement'
  return null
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

async function charger() {
  chargement.value = true
  erreur.value = ''

  const ra = await supabase.from('ateliers').select('id, code, nom').eq('actif', true).order('code')
  if (ra.error) { erreur.value = ra.error.message; chargement.value = false; return }
  ateliers.value = ra.data || []

  const re = await supabase.from('equipements').select('id, code, nom, type, atelier_id').eq('actif', true).order('code')
  if (re.error) { erreur.value = re.error.message; chargement.value = false; return }
  equipements.value = re.data || []

  const rof = await fetchAllPaged(() => supabase.from('ordres_fabrication')
    .select('id, numero_lot, statut, produit_id, deviation, deviation_cond, en_triage, triage_debut, triage_fin, qte_a_trier, qte_triee, en_triage_cond, triage_cond_debut, triage_cond_fin, quantite_theorique, boites_fabriquees, date_reception, date_fin_validite, date_lancement, date_fin_fabrication, equipement_id, rdt_granulation, rdt_melange, rdt_compression, rdt_pelliculage, produits(code_pf, designation, forme, gamme, unites_par_boite, taille_lot, pcsu, poids_unitaire_mg, poids_sac_kg), equipements(code, nom)')
    .eq('actif', true))
  if (rof.error) { erreur.value = rof.error.message; chargement.value = false; return }
  ofs.value = rof.data || []

  // Holding time par produit (requêtes tolérantes : si une colonne manque, on continue sans elle)
  const rhj = await supabase.from('produits').select('id, holding_time_jours')
  const hm = {}
  if (!rhj.error && rhj.data) for (const p of rhj.data) if (p.holding_time_jours != null) hm[p.id] = Number(p.holding_time_jours)
  holdTimes.value = hm
  const rhs = await supabase.from('produits').select('id, holding_times')
  const hs = {}
  if (!rhs.error && rhs.data) for (const p of rhs.data) if (p.holding_times && typeof p.holding_times === 'object') hs[p.id] = p.holding_times
  holdSteps.value = hs
  const rnt = await supabase.from('produits').select('id, nb_turbines')
  const nt = {}
  if (!rnt.error && rnt.data) for (const p of rnt.data) if (p.nb_turbines != null) nt[p.id] = Number(p.nb_turbines)
  nbTurbinesMap.value = nt
  const rhm = await supabase.from('produits').select('id, hormonal')
  const hmm = {}
  if (!rhm.error && rhm.data) for (const p of rhm.data) if (p.hormonal) hmm[p.id] = true
  hormonalMap.value = hmm
  const rtt = await supabase.from('ordres_fabrication').select('id, turbines_a_trier').not('turbines_a_trier', 'is', null)
  const ttm = {}
  if (!rtt.error && rtt.data) for (const o of rtt.data) if (Array.isArray(o.turbines_a_trier)) ttm[o.id] = o.turbines_a_trier
  turbinesChargees.value = ttm

  const rc = await fetchAllPaged(() => supabase.from('conditionnement')
    .select('ordre_id, equipement_id, statut, quantite_conditionnee').eq('actif', true))
  if (rc.error) { erreur.value = rc.error.message; chargement.value = false; return }
  conds.value = rc.data || []

  const rs = await fetchAllPaged(() => supabase.from('suivi_phases')
    .select('ordre_id, phase, statut, date_phase, date_debut, equipement_id, en_triage, triage_debut, triage_fin').eq('actif', true))
  if (rs.error) { erreur.value = rs.error.message; chargement.value = false; return }
  suivi.value = rs.data || []

  await chargerSacs()
  await chargerControlesAql()
  const rpl = await fetchAllPaged(() => supabase.from('plan_production').select('annee, mois, quantite_planifiee, produits(gamme, taille_lot, pcsu)'))
  if (!rpl.error) planRows.value = rpl.data || []

  chargement.value = false
}

function anneeDe(o) {
  return o.date_fin_fabrication ? new Date(o.date_fin_fabrication).getFullYear() : null
}

const anneesDispo = computed(() => {
  const s = new Set()
  for (const o of ofs.value) { const a = anneeDe(o); if (a) s.add(a) }
  s.add(new Date().getFullYear())
  return Array.from(s).sort((a, b) => b - a)
})

// Lots retenus selon l'année de fabrication (0 = toutes).
const lotsAnnee = computed(() => {
  if (anneeSel.value === 0) return ofs.value
  return ofs.value.filter(o => anneeDe(o) === anneeSel.value)
})

// Produits en cours : au moins un lot lancé mais non terminé (état courant, toutes années).
const produitsEnCours = computed(() => {
  const s = new Set()
  for (const o of ofs.value) {
    if (o.produits && o.date_lancement && !o.date_fin_fabrication) s.add(o.produits.code_pf)
  }
  return s
})

// Lots conditionnés (au moins un enregistrement de conditionnement).
const ordresConditionnes = computed(() => {
  const s = new Set()
  for (const c of conds.value) s.add(c.ordre_id)
  return s
})
// Lots dont le conditionnement est DÉFINITIF (au moins un enregistrement Terminé/Libéré)
const condTermine = computed(() => {
  const s = new Set()
  for (const c of conds.value) if (c.statut === 'Terminé' || c.statut === 'Libéré') s.add(c.ordre_id)
  return s
})
// Boîtes conditionnées cumulées par lot
const condBoxParLot = computed(() => {
  const upb = {}
  for (const o of ofs.value) upb[o.id] = o.produits ? Number(o.produits.unites_par_boite || 0) : 0
  const m = {}
  for (const c of conds.value) {
    const u = upb[c.ordre_id] || 0
    if (u <= 0) continue
    m[c.ordre_id] = (m[c.ordre_id] || 0) + Math.floor(Number(c.quantite_conditionnee || 0) / u)
  }
  return m
})
// Conditionnement complet : statut Terminé/Libéré OU quantité conditionnée >= 85 % du fabriqué
// (couvre l'historique conditionné sans statut de clôture)
const condComplet = computed(() => {
  const s = new Set(condTermine.value)
  const cb = condBoxParLot.value
  for (const o of ofs.value) {
    if (s.has(o.id)) continue
    const avail = Number(o.boites_fabriquees || 0) || Number(o.quantite_theorique || 0)
    if (avail > 0 && (cb[o.id] || 0) >= avail * 0.85) s.add(o.id)
  }
  return s
})

// Équipements utilisés dans le module conditionnement -> considérés atelier de conditionnement
const condEquipIds = computed(() => {
  const s = new Set()
  for (const c of conds.value) if (c.equipement_id) s.add(c.equipement_id)
  return s
})
// Code et désignation d'un équipement par son id
const equipCodeMap = computed(() => { const m = {}; for (const e of equipements.value) m[e.id] = e.code || e.nom || ('#' + e.id); return m })
const equipNomMap = computed(() => { const m = {}; for (const e of equipements.value) m[e.id] = e.nom || ''; return m })
// Équipements actuellement OCCUPÉS : au moins une phase « En cours » dessus, ou un
// conditionnement en cours (enregistrement non Terminé/Libéré) sur la ligne.
const equipOccupeSet = computed(() => {
  const s = new Set()
  for (const sp of suivi.value) if (sp.statut === 'En cours' && sp.equipement_id != null) s.add(sp.equipement_id)
  for (const c of conds.value) if (c.equipement_id != null && c.statut !== 'Terminé' && c.statut !== 'Libéré') s.add(c.equipement_id)
  return s
})
function equipCode(id) { return id != null ? (equipCodeMap.value[id] || ('#' + id)) : '' }
function equipNom(id) { return id != null ? (equipNomMap.value[id] || '') : '' }
function equipEtat(id) { return id == null ? null : (equipOccupeSet.value.has(id) ? 'occupé' : 'libre') }
// Phase d'un équipement : par son type, sinon 'conditionnement' s'il sert au conditionnement
function phaseEquip(e) {
  const k = phaseDeType(e.type)
  if (k) return k
  if (condEquipIds.value.has(e.id)) return 'conditionnement'
  return null
}

// ============ FILE D'ATTENTE PAR ATELIER (temps réel) ============
const PHASE_NOM = { pesee: 'Pesée', granulation: 'Granulation', sechage: 'Séchage', melange: 'Mélange', compression: 'Compression', remplissage: 'Remplissage Gélules', pelliculage: 'Pelliculage', conditionnement: 'Conditionnement' }
const NOM_KEY = {}
for (const [k, v] of Object.entries(PHASE_NOM)) NOM_KEY[v.toLowerCase()] = k
// Nom de phase (gamme ou suivi) -> clé canonique. Granulation / Séchage / « Granulation et Séchage » -> 'granulation' (fusionnés).
function phaseKey(nom) {
  const t = String(nom || '').trim().toLowerCase()
  if (!t) return null
  if (/granul|s[ée]ch/.test(t)) return 'granulation'
  return NOM_KEY[t] || null
}
const CANON_FAB = ['Pesée', 'Granulation', 'Séchage', 'Mélange', 'Compression', 'Remplissage Gélules', 'Pelliculage']

// Statut de chaque phase par lot (depuis suivi_phases)
const phasesLot = computed(() => {
  const m = {}
  const sechEtat = {}
  for (const sp of suivi.value) {
    const id = sp.ordre_id, k = phaseKey(sp.phase)
    if (!k) continue
    if (!m[id]) m[id] = {}
    const rec = { statut: sp.statut, date: sp.date_phase || sp.date_debut || null, equip: sp.equipement_id ?? null }
    const cur = m[id][k]
    if (!cur || sp.statut === 'Terminé') m[id][k] = rec
    const nl = String(sp.phase || '').toLowerCase()
    if (/s[ée]ch/.test(nl) && !/granul/.test(nl)) {
      if (!sechEtat[id]) sechEtat[id] = { present: false, termine: false }
      sechEtat[id].present = true
      if (sp.statut === 'Terminé') sechEtat[id].termine = true
    }
  }
  // Fusion : « Granulation et Séchage » terminé SEULEMENT si le séchage (saisi à part) est terminé
  for (const id in m) {
    const g = m[id].granulation
    if (g && g.statut === 'Terminé') {
      const se = sechEtat[id]
      const apres = m[id].compression || m[id].remplissage || m[id].pelliculage || m[id].conditionnement
      if (se && se.present && !se.termine && !apres) m[id].granulation = { statut: 'En cours', date: g.date, equip: g.equip }
    }
  }
  return m
})

// Lots en cours de triage (ordres_fabrication.en_triage === 'Triage')
// Ancienneté du triage en nombre (le joursDepuis() existant renvoie une chaîne, inutilisable pour trier).
function joursOuvertTriage(d) {
  if (!d) return null
  const n = Math.floor((Date.now() - new Date(d).getTime()) / 86400000)
  return n >= 0 ? n : null
}
const lotsTriage = computed(() => {
  const pl = phasesLot.value
  return ofs.value.filter(o => !!o.en_triage && !o.triage_fin).map(o => {
    const prod = o.produits || {}
    const eq = o.equipements || {}
    let phaseAct = ''
    const ph = pl[o.id] || {}
    for (const P of PHASES) { const rec = ph[P.key]; if (rec && rec.statut !== 'Terminé') { phaseAct = P.label; break } }
    const upbT = Number(prod.unites_par_boite) || 0, pmgT = Number(prod.poids_unitaire_mg) || 0
    const boitesT = Number(o.boites_fabriquees) || Number(prod.taille_lot) || 0
    const kgLot = Math.round((boitesT * upbT * pmgT) / 1e6 * 100) / 100
    const aTrierDef = o.qte_a_trier != null ? o.qte_a_trier : kgLot
    return { id: o.id, produitId: o.produit_id, poidsSacProd: prod.poids_sac_kg, jours: joursOuvertTriage(o.triage_debut), lot: o.numero_lot || '—', code: prod.code_pf || '—', desig: prod.designation || '', equip: eq.nom || eq.code || '', phase: phaseAct, debut: o.triage_debut || '', fin: o.triage_fin || '', qteATrier: aTrierDef, qteTriee: o.qte_triee != null ? o.qte_triee : 0, nbTurbines: Math.max(1, Number(nbTurbinesMap.value[o.produit_id]) || 1), kgLot }
  }).sort((a, b) => (b.jours == null ? -1 : b.jours) - (a.jours == null ? -1 : a.jours))   // les plus anciens en tête
})

const triageIds = computed(() => new Set(lotsTriage.value.map(l => l.id)))
const triageCondIds = computed(() => new Set(ofs.value.filter(o => !!o.en_triage_cond && !o.triage_cond_fin).map(o => o.id)))
// Déviations déclarées sur l'OF (page Ordres de fabrication)
const deviationIds = computed(() => new Set(ofs.value.filter(o => !!o.deviation).map(o => o.id)))
const deviationCondIds = computed(() => new Set(ofs.value.filter(o => !!o.deviation_cond).map(o => o.id)))
// File par phase : lots à l'étape courante (en attente = étape précédente finie ; en cours = démarrée)
const anneeCourante = new Date().getFullYear()
const moisCourant = new Date().getMonth() + 1
const moisNomCourant = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'][new Date().getMonth()]
const planParPhase = computed(() => {
  const acc = {}
  for (const r of planRows.value) {
    if (Number(r.annee) !== anneeCourante) continue
    const p = r.produits; if (!p) continue
    const g = (Array.isArray(p.gamme) && p.gamme.length) ? p.gamme : CANON_FAB
    const vus = new Set(); for (const ph of g) { const k = phaseKey(ph); if (k) vus.add(k) }
    for (const k of vus) acc[k] = (acc[k] || 0) + Number(r.quantite_planifiee || 0)
  }
  return acc
})
const realiseParPhase = computed(() => {
  const acc = {}
  for (const o of ofs.value) {
    const d = o.date_lancement
    if (!d || new Date(d).getFullYear() !== anneeCourante) continue
    const pl = phasesLot.value[o.id] || {}
    const b = Number(o.quantite_theorique || 0)
    for (const k in pl) { const st = pl[k].statut; if (st === 'Terminé' || st === 'En cours') acc[k] = (acc[k] || 0) + b }
  }
  return acc
})
function infoPhase(k) {
  const plan = planParPhase.value[k] || 0, realise = realiseParPhase.value[k] || 0
  return { plan, realise, taux: plan > 0 ? Math.round(realise / plan * 100) : null }
}
// ===== Capacité par atelier (en boîtes) : plan annuel, plan du mois, réalisé année, réalisé mois =====
// Plan du mois en cours, réparti sur chaque phase de la gamme du produit.
const planMoisParPhase = computed(() => {
  const acc = {}
  for (const r of planRows.value) {
    if (Number(r.annee) !== anneeCourante || Number(r.mois) !== moisCourant) continue
    const p = r.produits; if (!p) continue
    const g = (Array.isArray(p.gamme) && p.gamme.length) ? p.gamme : CANON_FAB
    const vus = new Set(); for (const ph of g) { const k = phaseKey(ph); if (k) vus.add(k) }
    for (const k of vus) acc[k] = (acc[k] || 0) + Number(r.quantite_planifiee || 0)
  }
  return acc
})
// Réalisé = boîtes fabriquées (date de fin de fabrication), réparties sur chaque phase de la gamme.
const realiseBtParPhase = computed(() => {
  const an = {}, mois = {}
  for (const o of ofs.value) {
    const d = o.date_fin_fabrication; if (!d) continue
    const dt = new Date(d); if (dt.getFullYear() !== anneeCourante) continue
    const p = o.produits || {}
    const g = (Array.isArray(p.gamme) && p.gamme.length) ? p.gamme : CANON_FAB
    const b = Number(o.boites_fabriquees) || Number(o.quantite_theorique) || 0
    const estMois = (dt.getMonth() + 1) === moisCourant
    const vus = new Set(); for (const ph of g) { const k = phaseKey(ph); if (k) vus.add(k) }
    for (const k of vus) { an[k] = (an[k] || 0) + b; if (estMois) mois[k] = (mois[k] || 0) + b }
  }
  return { an, mois }
})
// Granulation + séchage sont fusionnés dans le tableau (clé 'gran_sech') → clé canonique 'granulation'.
function capAtelier(pk) {
  const k = pk === 'gran_sech' ? 'granulation' : pk
  return {
    annuel: planParPhase.value[k] || 0,
    planMois: planMoisParPhase.value[k] || 0,
    realAn: realiseBtParPhase.value.an[k] || 0,
    realMois: realiseBtParPhase.value.mois[k] || 0,
  }
}
// Totaux usine (distincts, sans double compte entre phases)
const capaTotaux = computed(() => {
  let planAn = 0, planMois = 0
  for (const r of planRows.value) {
    if (Number(r.annee) !== anneeCourante) continue
    const q = Number(r.quantite_planifiee || 0)
    planAn += q
    if (Number(r.mois) === moisCourant) planMois += q
  }
  let realAn = 0, realMois = 0
  for (const o of ofs.value) {
    const d = o.date_fin_fabrication; if (!d) continue
    const dt = new Date(d); if (dt.getFullYear() !== anneeCourante) continue
    const b = Number(o.boites_fabriquees) || Number(o.quantite_theorique) || 0
    realAn += b
    if ((dt.getMonth() + 1) === moisCourant) realMois += b
  }
  return { planAn, planMois, realAn, realMois }
})
// KPIs de production (usine) : plan & réalisation, annuel & mois en cours, en lots/boîtes/CA.
// Plan = PDP (plan_production) ; Réalisation = boîtes fabriquées (date de fin de fabrication).
const kpiProdQ = computed(() => {
  // Filtre site actif ? Garde la cohérence KPI(Tous) = Σ KPI(site)
  const matchProduit = (pr) => {
    const sel = sitesKpi.value; if (!sel.size) return true
    if (!pr) return false
    return sel.has(siteDuLot({ site: pr.site || '', code: pr.code_pf || '', desig: pr.designation || '', forme: pr.forme || '' }))
  }
  let pAnB = 0, pAnL = 0, pAnC = 0, pMoB = 0, pMoL = 0, pMoC = 0
  for (const r of planRows.value) {
    if (Number(r.annee) !== anneeCourante) continue
    const pr = r.produits; if (!pr) continue
    if (!matchProduit(pr)) continue
    const b = Number(r.quantite_planifiee || 0)
    const taille = Number(pr.taille_lot || 0), pcsu = Number(pr.pcsu || 0)
    const l = taille > 0 ? b / taille : 0, c = b * pcsu
    pAnB += b; pAnL += l; pAnC += c
    if (Number(r.mois) === moisCourant) { pMoB += b; pMoL += l; pMoC += c }
  }
  // Réalisation (délivrable Livraison Vrac, comme la page Production par atelier) :
  //  - Théorique : taille_lot × nb lots, CA théorique = taille × pcsu
  //  - Réel      : Σ boites_fabriquees saisies, CA réel = Σ boites_fabriquees × pcsu
  let rAnL = 0, rAnBth = 0, rAnBfab = 0, rAnCth = 0, rAnC = 0
  let rMoL = 0, rMoBth = 0, rMoBfab = 0, rMoCth = 0, rMoC = 0
  for (const o of ofs.value) {
    const d = o.date_fin_fabrication; if (!d) continue
    const dt = new Date(d); if (dt.getFullYear() !== anneeCourante) continue
    const pr = o.produits || {}
    if (!matchProduit(pr)) continue
    const taille = Number(pr.taille_lot || 0)
    const pcsu = Number(pr.pcsu || 0)
    const bth = taille || Number(o.quantite_theorique || 0)
    if (bth <= 0) continue
    const bfab = Number(o.boites_fabriquees || 0)
    const cth = bth * pcsu
    const c = bfab * pcsu
    rAnL += 1; rAnBth += bth; rAnBfab += bfab; rAnCth += cth; rAnC += c
    if ((dt.getMonth() + 1) === moisCourant) { rMoL += 1; rMoBth += bth; rMoBfab += bfab; rMoCth += cth; rMoC += c }
  }
  return {
    plan: { an: { lots: pAnL, boites: pAnB, ca: pAnC }, mois: { lots: pMoL, boites: pMoB, ca: pMoC } },
    real: {
      an:   { lots: rAnL, boitesTh: rAnBth, boites: rAnBfab, caTh: rAnCth, ca: rAnC },
      mois: { lots: rMoL, boitesTh: rMoBth, boites: rMoBfab, caTh: rMoCth, ca: rMoC }
    },
  }
})
function fmtDAq(n) {
  const v = Number(n || 0)
  if (v >= 1e9) return (Math.round(v / 1e8) / 10).toLocaleString('fr-FR') + ' Md DA'
  if (v >= 1e6) return (Math.round(v / 1e5) / 10).toLocaleString('fr-FR') + ' M DA'
  return Math.round(v).toLocaleString('fr-FR') + ' DA'
}
function fmtPctQ(num, den) {
  if (!den || den <= 0 || num == null) return '—'
  const v = (Number(num) / Number(den)) * 100
  return (Math.round(v * 10) / 10).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' %'
}
function pctClsQ(num, den) {
  if (!den || den <= 0 || num == null) return ''
  const v = Number(num) / Number(den) * 100
  if (v < 50) return 'pqk-pct-bad'
  if (v < 80) return 'pqk-pct-warn'
  return 'pqk-pct-ok'
}
// Produit « direct conditionnement » (ex. seringues importées type Rebif) : pas d'étape de fabrication
function estDirectCond(p) { return !!(p && String(p.forme || '').toLowerCase() === 'seringue') }
const queuePhase = computed(() => {
  const q = {}
  for (const ph of PHASES) q[ph.key] = { attente: [], cours: [] }
  const condFini = condComplet.value
  const condAny = ordresConditionnes.value
  // Holding time applicable à un lot : temps de l'ÉTAPE PRÉCÉDENTE (celle qui a produit
  // l'intermédiaire stocké) ; repli sur le holding time par défaut du produit.
  const holdFor = (pid, prevKey) => {
    const steps = holdSteps.value[pid]
    if (steps && prevKey && steps[prevKey] != null) return Number(steps[prevKey])
    return holdTimes.value[pid] != null ? holdTimes.value[pid] : null
  }
  for (const o of ofs.value) {
    const directCond = estDirectCond(o.produits)
    if (condFini.has(o.id)) continue
    if (!directCond && !o.date_lancement && !o.date_fin_fabrication) continue
    if (o.statut === 'Libéré' || o.statut === 'Rejeté') continue
    const pl = phasesLot.value[o.id] || {}
    const stat = (nom) => (pl[phaseKey(nom)] || {}).statut
    const gammeB = (o.produits && Array.isArray(o.produits.gamme) && o.produits.gamme.length) ? o.produits.gamme : CANON_FAB
    const gamme = []; let _pk = null
    for (const _ph of gammeB) { const _k = phaseKey(_ph); if (_k && _k === _pk) continue; gamme.push(_ph); _pk = _k }
    gamme.sort((a, b) => ((PHASES.find(x => x.key === phaseKey(a)) || {}).ordre || 99) - ((PHASES.find(x => x.key === phaseKey(b)) || {}).ordre || 99))
    const p = o.produits || {}
    // Fabrication finie = dernière phase de la gamme du produit terminée (critère fiable, pas la date).
    const kDern = gamme.length ? phaseKey(gamme[gamme.length - 1]) : null
    const fabTerminee = !!o.date_fin_fabrication || !!(kDern && pl[kDern] && pl[kDern].statut === 'Terminé')
    // Statut AQL du vrac = verdict du contrôle AQL sur la dernière étape de fabrication
    const aqlVrac = (kDern && aqlParOrdrePhase.value[o.id]) ? (aqlParOrdrePhase.value[o.id][kDern] ?? null) : null
    const base = { id: o.id, triage: triageIds.value.has(o.id), triageCond: triageCondIds.value.has(o.id), deviation: deviationIds.value.has(o.id), deviationCond: deviationCondIds.value.has(o.id), lot: o.numero_lot || '—', code: p.code_pf || '—', desig: p.designation || '', forme: p.forme || '', site: p.site || '', hormonal: estHormonal(p, o.produit_id), boites: Number(o.quantite_theorique || 0), lancement: o.date_lancement || null,
      validite: o.date_fin_validite || null, perime: (o.date_fin_validite && !fabTerminee) ? (new Date(o.date_fin_validite) < new Date()) : false,
      reserveId: o.equipement_id || null, reserveLabel: o.equipements ? (o.equipements.code + (o.equipements.nom ? ' — ' + o.equipements.nom : '')) : null, equipId: o.equipement_id || null, aqlVrac }
    if (directCond) {
      (condAny.has(o.id) ? q.conditionnement.cours : q.conditionnement.attente).push({ ...base, datePrec: o.date_reception || o.date_lancement, date: o.date_lancement || o.date_reception || o.date_fin_fabrication, holdJ: holdFor(o.produit_id, null) })
      continue
    }
    // Règle : le lot est à sa PREMIÈRE phase de gamme NON terminée.
    //   Conditionnement uniquement si TOUTES les phases de la gamme sont terminées.
    if (Object.keys(pl).length === 0) {
      if (o.date_fin_fabrication) {
        (condAny.has(o.id) ? q.conditionnement.cours : q.conditionnement.attente).push({ ...base, datePrec: o.date_fin_fabrication, date: o.date_fin_fabrication, holdJ: holdFor(o.produit_id, kDern) })
      } else {
        const k0 = phaseKey(gamme[0])
        if (k0 && q[k0]) q[k0].attente.push({ ...base, datePrec: o.date_lancement || o.date_reception, date: o.date_lancement, holdJ: holdFor(o.produit_id, k0) })
      }
      continue
    }
    let curIdx = -1
    for (let i = 0; i < gamme.length; i++) {
      const kk = phaseKey(gamme[i]); const rr = kk ? pl[kk] : null
      if (!rr || rr.statut !== 'Terminé') { curIdx = i; break }
    }
    if (curIdx < 0) {
      (condAny.has(o.id) ? q.conditionnement.cours : q.conditionnement.attente).push({ ...base, datePrec: o.date_fin_fabrication || o.date_lancement, date: o.date_fin_fabrication || o.date_lancement, holdJ: holdFor(o.produit_id, kDern) })
    } else {
      const kCur = phaseKey(gamme[curIdx]); const rCur = kCur ? pl[kCur] : null
      const kPrev = curIdx > 0 ? phaseKey(gamme[curIdx - 1]) : null
      const datePrec = (kPrev && pl[kPrev] && pl[kPrev].date) || o.date_lancement
      const hj = holdFor(o.produit_id, kCur)   // HT de l'étape de l'atelier lui-même (ex. granulation → HT granulation)
      const eqCur = (rCur && rCur.equip) || null   // strictement l'équipement de la phase en cours
      if (kCur && q[kCur]) {
        if (rCur && rCur.statut === 'En cours') q[kCur].cours.push({ ...base, datePrec, date: (rCur && rCur.date) || o.date_lancement, holdJ: hj, equipId: eqCur })
        else q[kCur].attente.push({ ...base, datePrec, date: (rCur && rCur.date) || o.date_lancement, holdJ: hj, equipId: eqCur })
      }
    }
  }
  const byDate = (a, b) => String(a.lot || '').localeCompare(String(b.lot || ''), undefined, { numeric: true })
  for (const k in q) { q[k].attente.sort(byDate); q[k].cours.sort(byDate) }
  return q
})

// Phases couvertes par chaque atelier (via ses équipements)
const phasesParAtelier = computed(() => {
  const m = {}
  for (const e of equipements.value) { const k = phaseEquip(e); if (!k) continue; (m[e.atelier_id] = m[e.atelier_id] || new Set()).add(k) }
  return m
})

// --- Filtres + priorité ---
const filtrePerime = ref(false)
const filtreUrgent = ref(false)
const SEUIL_URGENT = 15
// Filtre par site de fabrication (seche / semi / hormonal / otc / biologique / ...)
// Liste chargée depuis sites_fabrication (migration 052) avec fallback sur les 4 historiques.
const SITES_KPI_DEFAULT = [
  { k: 'seche', nom: 'Forme sèche', c: '#0d9488', ic: '💊' },
  { k: 'semi', nom: 'Semi-solide', c: '#f59e0b', ic: '🧴' },
  { k: 'hormonal', nom: 'Hormonal', c: '#8b5cf6', ic: '⚛' },
  { k: 'otc', nom: 'OTC', c: '#0ea5e9', ic: '🏪' },
]
const SITES_KPI = ref([...SITES_KPI_DEFAULT])
async function chargerSitesKpi() {
  const r = await supabase.from('sites_fabrication').select('code, nom, icone, couleur, ordre, actif').order('ordre', { ascending: true })
  if (r.error) { SITES_KPI.value = [...SITES_KPI_DEFAULT]; return }
  const liste = (r.data || []).filter(x => x.actif !== false).map(x => ({ k: x.code, nom: x.nom, ic: x.icone || '', c: x.couleur || '#64748b' }))
  SITES_KPI.value = liste.length ? liste : [...SITES_KPI_DEFAULT]
}
const sitesKpi = ref(new Set())
function toggleSiteKpi(k) { const s = new Set(sitesKpi.value); if (s.has(k)) s.delete(k); else s.add(k); sitesKpi.value = s }
function tousSitesKpi() { sitesKpi.value = new Set() }
const nbSitesKpiSel = computed(() => sitesKpi.value.size)
// Mots-clés hormonaux pour l'heuristique
const HORMONAUX_KW = ['levothyrox', 'levothyroxine', 'hormon', 'oestradiol', 'progesteron', 'estrogen', 'contracept']
function estHormonal(p, pid) {
  if (pid != null && hormonalMap.value[pid]) return true
  if (!p) return false
  const s = ((p.designation || '') + ' ' + (p.code_pf || '')).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  return HORMONAUX_KW.some(k => s.includes(k))
}
// Détermine le site d'un lot à partir de son produit (champ p.site manuel prioritaire,
// sinon heuristique code_pf + forme + désignation).
function siteDuLot(l) {
  if (l && typeof l.site === 'string' && l.site) return l.site
  const c = String(l && l.code || '').toUpperCase()
  const f = String(l && l.forme || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const d = String(l && l.desig || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  if (/^OTC/.test(c) || /\botc\b/.test(d)) return 'otc'
  if (/^HOR/.test(c) || HORMONAUX_KW.some(k => d.includes(k) || c.toLowerCase().includes(k))) return 'hormonal'
  if (l && l.hormonal) return 'hormonal'
  if (/comprim|gelul|capsule|poudre|sachet|granule|effervescent|blister/.test(f)) return 'seche'
  if (/creme|\bgel\b|pommade|lotion|onguent|baume|pate/.test(f)) return 'semi'
  return 'seche'
}
function matchSiteKpi(l) { const sel = sitesKpi.value; return !sel.size || sel.has(siteDuLot(l)) }
function estUrgent(l) {
  if (l && l.perime) return true
  if (!l || !l.date) return false
  return Math.floor((Date.now() - new Date(l.date)) / 86400000) >= SEUIL_URGENT
}
function lotMatch(l) {
  const rq = recherche.value.trim().toLowerCase()
  if (rq && !((l.lot || "").toLowerCase().includes(rq) || (l.code || "").toLowerCase().includes(rq) || (l.desig || "").toLowerCase().includes(rq))) return false
  if (filtrePerime.value && !l.perime) return false
  if (filtreUrgent.value && !estUrgent(l)) return false
  if (sitesKpi.value.size && !matchSiteKpi(l)) return false
  return true
}

// Vue file FABRICATION : une colonne par PHASE (dédupliquée, hors pesée/conditionnement)
const vueFile = computed(() => {
  const q = queuePhase.value
  const rq = recherche.value.trim().toLowerCase()
  const mL = lotMatch
  const presentes = new Set()
  for (const a of ateliers.value) {
    const keys = phasesParAtelier.value[a.id]
    if (keys) for (const k of keys) if (k !== 'conditionnement' && k !== 'pesee') presentes.add(k)
  }
  const liste = [...presentes].map(k => {
    const ph = PHASES.find(p => p.key === k)
    const attente = (q[k] ? q[k].attente : []).filter(mL)
    const cours = (q[k] ? q[k].cours : []).filter(mL)
    return { key: k, phase: ph, attente, cours, volAttente: attente.reduce((s, l) => s + l.boites, 0), volCours: cours.reduce((s, l) => s + l.boites, 0), ...infoPhase(k) }
  }).filter(x => x.phase)
  // Fusionner Granulation + Séchage en une seule colonne (même opération)
  const gran = liste.find(x => x.key === 'granulation')
  const sech = liste.find(x => x.key === 'sechage')
  if (gran || sech) {
    const byDate = (a, b) => String(a.lot || '').localeCompare(String(b.lot || ''), undefined, { numeric: true })
    const ref = gran || sech
    const attente = [...(gran ? gran.attente : []), ...(sech ? sech.attente : [])].sort(byDate)
    const cours = [...(gran ? gran.cours : []), ...(sech ? sech.cours : [])].sort(byDate)
    const merged = {
      key: 'gran_sech',
      phase: { key: 'gran_sech', label: 'Granulation et séchage', ordre: ref.phase.ordre, ic: ref.phase.ic, tint: ref.phase.tint },
      attente, cours,
      volAttente: attente.reduce((s, l) => s + l.boites, 0), volCours: cours.reduce((s, l) => s + l.boites, 0), ...infoPhase('granulation')
    }
    const rest = liste.filter(x => x.key !== 'granulation' && x.key !== 'sechage')
    rest.push(merged)
    return rest.sort((a, b) => a.phase.ordre - b.phase.ordre)
  }
  return liste.sort((a, b) => a.phase.ordre - b.phase.ordre)
})

// Planning CONDITIONNEMENT : lots regroupés par LIGNE RÉSERVÉE (equipement_id de l'ordre)
// Ordre d'affichage des lignes de conditionnement, imposé par la production.
// Une ligne absente de cette liste se place après les autres, jamais masquée.
const ORDRE_COND = ['PR051', 'PR014', 'PR001', 'PR063', 'PR100', 'PR206', 'OTC002', 'PR281', 'PR249', 'PR302', 'PR384']
function codeDeLigne(label) { return String(label || '').split('—')[0].trim().toUpperCase() }
function rangCond(g) {
  const i = ORDRE_COND.indexOf(g.code)
  return i >= 0 ? i : ORDRE_COND.length
}
const vueCondLignes = computed(() => {
  const qc = queuePhase.value.conditionnement
  const rq = recherche.value.trim().toLowerCase()
  const mL = lotMatch
  const groups = {}
  // Toutes les lignes de conditionnement, MÊME SANS LOT (pour visualiser l'utilisation).
  // Exception : pendant une recherche, on ne garde que les lignes concernées.
  if (!rq) {
    for (const e of equipements.value) {
      if (phaseEquip(e) !== 'conditionnement') continue
      groups[e.id] = { id: e.id, code: String(e.code || '').trim().toUpperCase(), label: e.code + (e.nom ? ' — ' + e.nom : ''), reserve: true, attente: [], cours: [] }
    }
  }
  const add = (l, type) => {
    if (!mL(l)) return
    const key = l.reserveId || '__none__'
    if (!groups[key]) groups[key] = { id: key, code: codeDeLigne(l.reserveLabel), label: l.reserveLabel || 'Non réservé', reserve: !!l.reserveId, attente: [], cours: [] }
    groups[key][type].push(l)
  }
  for (const l of qc.cours) add(l, 'cours')
  for (const l of qc.attente) add(l, 'attente')
  return Object.values(groups).map(g => ({ ...g,
    volAttente: g.attente.reduce((s, l) => s + l.boites, 0), volCours: g.cours.reduce((s, l) => s + l.boites, 0),
    tot: g.attente.length + g.cours.length }))
    .sort((a, b) => {
      if (a.reserve !== b.reserve) return a.reserve ? -1 : 1   // « Non réservé » en dernier
      const ra = rangCond(a), rb = rangCond(b)
      if (ra !== rb) return ra - rb
      return b.tot - a.tot                                      // hors liste : les plus chargées d'abord
    })
})

const kpisFile = computed(() => {
  let attFab = 0, coursFab = 0, secs = 0, maxCharge = 0, atelierMax = "—"
  for (const ph of vueFile.value) {
    attFab += ph.attente.length; coursFab += ph.cours.length
    if (ph.attente.length === 0 && ph.cours.length === 0) secs++
    const ch = ph.attente.length + ph.cours.length
    if (ch > maxCharge) { maxCharge = ch; atelierMax = ph.phase.label }
  }
  let attCond = 0, coursCond = 0
  for (const g of vueCondLignes.value) { attCond += g.attente.length; coursCond += g.cours.length; if (g.reserve && g.tot === 0) secs++ }
  const peseeTot = attentePeseeList.value.length
  const peseeCours = attentePeseeList.value.filter(l => l.enPesee).length
  const peseeAtt = peseeTot - peseeCours
  let perimes = 0, sommeJ = 0, nbJ = 0
  const scan = (l, att) => { if (l.perime) perimes++; if (att && l.date) { sommeJ += Math.max(0, Math.floor((Date.now() - new Date(l.date)) / 86400000)); nbJ++ } }
  for (const l of attentePeseeList.value) scan(l, !l.enPesee)
  for (const ph of vueFile.value) { ph.attente.forEach(l => scan(l, true)); ph.cours.forEach(l => scan(l, false)) }
  for (const g of vueCondLignes.value) { g.attente.forEach(l => scan(l, true)); g.cours.forEach(l => scan(l, false)) }
  const delai = nbJ ? Math.round(sommeJ / nbJ) : 0
  const totalProd = peseeTot + attFab + attCond + coursFab + coursCond
  return [
    { v: fmt(totalProd), l: "Lots en production", tint: TINTS.cyan, ic: ICONS.layers, to: '/encours' },
    { v: fmt(peseeAtt + attFab + attCond), l: "Lots en attente", tint: TINTS.amber, ic: ICONS.hourglass, to: '/encours' },
    { v: fmt(peseeCours + coursFab + coursCond), l: "Lots en cours", tint: TINTS.blue, ic: ICONS.activity, to: '/encours' },
    { v: fmt(secs), l: "Ateliers à sec (risque)", tint: TINTS.rose, ic: ICONS.alert, to: '/production-atelier' },
    { v: atelierMax, l: "Atelier le plus chargé" + (maxCharge ? " (" + maxCharge + ")" : ""), tint: TINTS.indigo, ic: ICONS.factory, small: true, to: '/production-atelier' },
    { v: delai + " j", l: "Délai moyen d'attente", tint: TINTS.violet, ic: ICONS.gauge, to: '/encours' },
    { v: fmt(perimes), l: "OF périmés", tint: perimes > 0 ? TINTS.rose : TINTS.slate, ic: ICONS.alert, to: '/ordres' },
  ]
})
// ===== Qualité : suivi du triage et des déviations =====
// Population annuelle : lots dont la fabrication est terminée dans l'année (même base que le rapport hebdo).
const qualiteAnnee = computed(() => {
  const finis = ofs.value.filter(o => o.date_fin_fabrication
    && new Date(o.date_fin_fabrication).getFullYear() === anneeCourante
    && ['Terminé', 'Libéré', 'Rejeté'].includes(o.statut))
  const brft = (k) => finis.length ? Math.round(finis.filter(o => o.statut !== 'Rejeté' && !o[k]).length / finis.length * 1000) / 10 : null
  return {
    finis: finis.length,
    devFab: finis.filter(o => !!o.deviation).length,
    devCond: finis.filter(o => !!o.deviation_cond).length,
    brftFab: brft('deviation'), brftCond: brft('deviation_cond')
  }
})
// Répartition par atelier sur les lots actuellement en file (attente + en cours)
const qualiteParAtelier = computed(() => {
  const lotMini = (l, statut, pk) => ({
    id: l.id, lot: l.lot, code: l.code, desig: l.desig, boites: l.boites, statut, pk,
    triage: !!(l.triage || l.triageCond), deviation: !!l.deviation, deviationCond: !!l.deviationCond,
    perime: !!l.perime, validite: l.validite, date: l.date, datePrec: l.datePrec || l.date || null, holdJ: l.holdJ ?? null, equipId: l.equipId ?? null, aqlVrac: l.aqlVrac ?? null
  })
  const compte = (attente, cours, pk) => {
    let tri = 0
    const devLots = []
    for (const l of [...attente, ...cours]) {
      if (l.triage || l.triageCond) tri++
      if (l.deviation || l.deviationCond) devLots.push({ id: l.id, lot: l.lot, code: l.code, desig: l.desig, deviation: !!l.deviation, deviationCond: !!l.deviationCond, pk })
    }
    const allLots = [...cours.map(l => lotMini(l, 'en cours', pk)), ...attente.map(l => lotMini(l, 'attente', pk))]
    const holdOver = allLots.filter(l => { const j = joursNum(l.datePrec); return l.holdJ && j != null && j > l.holdJ }).length
    const bts = (arr) => arr.reduce((n, l) => n + (Number(l.boites) || 0), 0)
    return { tot: attente.length + cours.length, att: attente.length, enc: cours.length,
      bts: bts(attente) + bts(cours), btsAtt: bts(attente), btsEnc: bts(cours),
      tri, dev: devLots.length, devLots, allLots, holdOver }
  }
  const rows = []
  const pes = attentePeseeList.value.map(l => ({
    id: l.id, lot: l.lot, code: l.code, desig: l.desig, boites: l.boites,
    date: l.date, datePrec: l.date, validite: l.validite, perime: l.perime, holdJ: null, // pesée = gestion des OF, pas de produit stocké → pas de holding time
    triage: triageIds.value.has(l.id), triageCond: triageCondIds.value.has(l.id),
    deviation: deviationIds.value.has(l.id), deviationCond: deviationCondIds.value.has(l.id),
    enPesee: !!l.enPesee, equipId: l.equipId ?? null
  }))
  const pesAtt = pes.filter(l => !l.enPesee)
  const pesCours = pes.filter(l => l.enPesee)
  const p = compte(pesAtt, pesCours, 'pesee')
  if (p.tot) rows.push({ label: 'Pesée', pk: 'pesee', ...p })
  for (const ph of vueFile.value) rows.push({ label: ph.phase.label, pk: ph.key, ...compte(ph.attente, ph.cours, ph.key) })
  let cAtt = [], cCours = []
  for (const g of vueCondLignes.value) { cAtt = cAtt.concat(g.attente); cCours = cCours.concat(g.cours) }
  const c = compte(cAtt, cCours, 'conditionnement')
  if (c.tot) rows.push({ label: 'Conditionnement', pk: 'conditionnement', ...c })
  // Charge relative : barre proportionnelle à l'atelier le plus chargé (reprend « Charge par atelier »)
  const max = Math.max(1, ...rows.map(r => r.tot))
  return rows.map(r => ({ ...r, pct: Math.round(r.tot / max * 100), pctDev: r.tot ? Math.round(r.dev / r.tot * 100) : 0, cap: capAtelier(r.pk) }))
})
// Dépliage du détail des lots en déviation (clic sur la colonne « Avec déviation »)
const devOuvert = ref(null)
function toggleDev(label, n) { if (!n) return; atelierOuvert.value = null; devOuvert.value = devOuvert.value === label ? null : label }
// Dépliage de TOUS les lots d'un atelier (clic sur la ligne de l'atelier)
const atelierOuvert = ref(null)
function toggleAtelier(label, n) { if (!n) return; devOuvert.value = null; atelierOuvert.value = atelierOuvert.value === label ? null : label }
// Pliage des bandeaux d'indicateurs (File de production + Qualité) pour optimiser l'affichage ;
// le choix est mémorisé localement. Le « Détail par atelier » reste toujours visible.
const kpisOuvert = ref((() => { try { return localStorage.getItem('dispo-kpis-plies') !== '1' } catch (e) { return true } })())
function toggleKpis() { kpisOuvert.value = !kpisOuvert.value; try { localStorage.setItem('dispo-kpis-plies', kpisOuvert.value ? '0' : '1') } catch (e) {} }
const devLotsTous = computed(() => {
  const out = []
  for (const r of qualiteParAtelier.value) for (const l of r.devLots) out.push({ ...l, atelier: r.label })
  return out
})
const qualiteTotaux = computed(() => {
  const t = qualiteParAtelier.value.reduce((a, r) => ({ tot: a.tot + r.tot, att: a.att + r.att, enc: a.enc + r.enc, bts: a.bts + r.bts, tri: a.tri + r.tri, dev: a.dev + r.dev }), { tot: 0, att: 0, enc: 0, bts: 0, tri: 0, dev: 0 })
  return { ...t, pctDev: t.tot ? Math.round(t.dev / t.tot * 100) : 0 }
})
const kpisQualite = computed(() => {
  const q = qualiteAnnee.value
  const a = aqlStats.value
  const enTriFab = lotsTriage.value.length
  let aTrier = 0, triee = 0
  for (const l of lotsTriage.value) { const e = qteEdit[l.id] || {}; aTrier += Number(e.aTrier) || 0; triee += Number(e.triee) || 0 }
  const pctTri = aTrier > 0 ? Math.min(100, Math.round(triee / aTrier * 100)) : null
  const devProd = qualiteTotaux.value.dev
  return [
    { v: fmt(enTriFab), l: 'Lots en triage — fabrication', tint: enTriFab ? TINTS.amber : TINTS.slate, ic: ICONS.hourglass, to: '/suivi-triage' },
    { v: pctTri == null ? '—' : pctTri + ' %', l: 'Avancement du triage (Kg triés / à trier)', tint: TINTS.blue, ic: ICONS.percent, to: '/suivi-triage' },
    { v: fmt(devProd), l: 'Lots en file avec déviation', tint: devProd ? TINTS.rose : TINTS.slate, ic: ICONS.alert, to: '/qualite' },
    { v: fmt(q.devFab), l: 'Déviations fabrication ' + anneeCourante, tint: q.devFab ? TINTS.rose : TINTS.slate, ic: ICONS.flask, to: '/qualite' },
    { v: q.brftFab == null ? '—' : q.brftFab + ' %', l: 'BRFT fabrication ' + anneeCourante + ' (' + q.finis + ' lots)', tint: TINTS.emerald, ic: ICONS.check, to: '/qualite' },
    { v: fmt(a.n), l: 'Contrôles AQL ' + anneeCourante, tint: TINTS.indigo, ic: ICONS.clipboard, to: '/suivi-triage' },
    { v: a.taux == null ? '—' : a.taux + ' %', l: 'Taux d\'acceptation AQL', tint: a.taux != null && a.taux < 100 ? TINTS.amber : TINTS.emerald, ic: ICONS.target, to: '/suivi-triage' },
    { v: fmt(a.refuses), l: 'Contrôles AQL refusés ' + anneeCourante, tint: a.refuses ? TINTS.rose : TINTS.slate, ic: ICONS.xCircle, to: '/suivi-triage' },
    { v: fmt(a.aControler), l: 'Lots à contrôler (compression close, sans AQL)', tint: a.aControler ? TINTS.amber : TINTS.slate, ic: ICONS.hourglass, to: '/suivi-triage' },
  ]
})

// Lots planifiés EN ATTENTE DE PESÉE : réception OF faite, pesée pas encore terminée
const attentePeseeList = computed(() => {
  const rq = recherche.value.trim().toLowerCase()
  const mL = lotMatch
  const cc = condComplet.value
  const now = new Date()
  const res = []
  for (const o of ofs.value) {
    if (!o.date_reception && !o.date_lancement) continue
    if (o.date_fin_fabrication) continue
    if (cc.has(o.id)) continue
    if (o.statut === 'Libéré' || o.statut === 'Rejeté') continue
    const pl = phasesLot.value[o.id] || {}
    if ((pl['pesee'] || {}).statut === 'Terminé') continue // pesée effectuée -> le lot disparaît
    if (Object.keys(pl).some(k => k !== 'pesee')) continue // a une phase au-delà de la pesée -> plus en attente de pesée
    const p = o.produits || {}
    res.push({
      id: o.id, lot: o.numero_lot || '—', code: p.code_pf || '—', desig: p.designation || '', forme: p.forme || '',
      boites: Number(o.quantite_theorique || 0), date: o.date_reception || o.date_lancement, holdJ: holdTimes.value[o.produit_id] ?? null,
      validite: o.date_fin_validite || null, perime: (o.date_fin_validite && !o.date_fin_fabrication) ? (new Date(o.date_fin_validite) < now) : false,
      enPesee: (pl['pesee'] || {}).statut === 'En cours', equipId: (pl['pesee'] || {}).equip ?? null
    })
  }
  return res.filter(mL).sort((a, b) => String(a.lot || '').localeCompare(String(b.lot || ''), undefined, { numeric: true }))
})

// OF planifiés, pas encore reçus (ni démarrés) -> en attente de réception
const attenteReceptionList = computed(() => {
  const rq = recherche.value.trim().toLowerCase()
  const mL = lotMatch
  const cc = condComplet.value
  const res = []
  for (const o of ofs.value) {
    if (o.date_reception || o.date_lancement || o.date_fin_fabrication) continue
    if (cc.has(o.id)) continue
    if (o.statut === 'Libéré' || o.statut === 'Rejeté' || o.statut === 'Terminé') continue
    const p = o.produits || {}
    if (estDirectCond(p)) continue
    res.push({ id: o.id, lot: o.numero_lot || '—', code: p.code_pf || '—', desig: p.designation || '', forme: p.forme || '', boites: Number(o.quantite_theorique || 0), validite: o.date_fin_validite || null })
  }
  return res.filter(mL).sort((a, b) => String(a.lot || '').localeCompare(String(b.lot || ''), undefined, { numeric: true }))
})

function joursDepuis(d) { if (!d) return '—'; const j = Math.floor((Date.now() - new Date(d)) / 86400000); return j <= 0 ? 'auj.' : j + ' j' }
function joursNum(d) { if (!d) return null; const j = Math.floor((Date.now() - new Date(d)) / 86400000); return j < 0 ? 0 : j }
// Lot dont la durée de stockage dépasse le holding time du produit
function depasseHold(l) { if (!l || !l.holdJ) return false; const j = joursNum(l.datePrec); return j != null && j > l.holdJ }
function ageClass(d) {
  if (!d) return ''
  const j = Math.floor((Date.now() - new Date(d)) / 86400000)
  if (j >= 7) return 'age-danger'
  if (j >= 3) return 'age-warn'
  return ''
}
function fmtDate(d) { if (!d) return '—'; const x = new Date(d); if (isNaN(x)) return String(d); return (/[T ]\\d{2}:/.test(String(d)) ? x.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) + ' ' : '') + x.toLocaleDateString('fr-FR') }
function moisAnCourt(d) { const x = new Date(d); return isNaN(x) ? '' : x.toLocaleDateString('fr-FR', { month: 'short', year: 'numeric' }) }
function ouvrirLot(l, phaseKey) {
  if (phaseKey === 'conditionnement') router.push({ path: '/conditionnement', query: { lot: l.id } })
  else router.push({ path: '/suivi', query: { lot: l.id } })
}
// La fin de triage se saisit sur l'étape, dans Suivi des phases
function ouvrirTriageFin(id) { router.push({ path: '/suivi', query: { lot: id, triage: 1 } }) }
// ===== Triage sac par sac =====
// Nombre de sacs = ceil(Kg à trier / poids du sac du produit). Un sac coché = trié et conforme.
const CLE_POIDS_SAC = 'dispo_poids_sac'   // défaut, pour les produits sans poids de sac renseigné
const poidsProd = reactive({})            // surcharges locales après enregistrement, par produit
const poidsSac = ref(25)
try { const v = Number(localStorage.getItem(CLE_POIDS_SAC)); if (v > 0) poidsSac.value = v } catch (e) { /* ignore */ }
watch(poidsSac, (v) => { try { localStorage.setItem(CLE_POIDS_SAC, String(Number(v) > 0 ? v : 25)) } catch (e) { /* ignore */ } })
const sacs = ref([])
const sacsOuvert = ref(null)
const majSac = ref('')
// ===== Contrôles AQL =====
const controlesAql = ref([])
async function chargerControlesAql() {
  const r = await fetchAllPaged(() => supabase.from('controles_aql').select('ordre_id, phase, verdict, controle_le'))
  // Table absente (migration 006 non passée) : on n'affiche rien plutôt que de casser la page.
  controlesAql.value = r.error || !Array.isArray(r.data) ? [] : r.data
}
// Verdict AQL le plus récent par (ordre, clé de phase) — sert au « statut AQL vrac »
const aqlParOrdrePhase = computed(() => {
  const rows = [...controlesAql.value].sort((a, b) => String(b.controle_le || '').localeCompare(String(a.controle_le || '')))
  const m = {}
  for (const c of rows) { const k = phaseKey(c.phase); if (!k) continue; if (!m[c.ordre_id]) m[c.ordre_id] = {}; if (!(k in m[c.ordre_id])) m[c.ordre_id][k] = c.verdict }
  return m
})
const aqlStats = computed(() => {
  const liste = Array.isArray(controlesAql.value) ? controlesAql.value : []
  const annee = liste.filter(x => x.controle_le && new Date(x.controle_le).getFullYear() === anneeCourante)
  const refuses = annee.filter(x => x.verdict === 'Refusé').length
  const controles = new Set(liste.map(x => x.ordre_id))
  // Lots encore en production dont la compression est terminée mais sans aucun contrôle AQL
  let aControler = 0
  const pl = phasesLot.value
  for (const o of ofs.value) {
    if (o.statut === 'Libéré' || o.statut === 'Rejeté') continue
    const c = (pl[o.id] || {}).compression
    if (!c || c.statut !== 'Terminé') continue
    if (!controles.has(o.id)) aControler++
  }
  return {
    n: annee.length, refuses,
    taux: annee.length ? Math.round((annee.length - refuses) / annee.length * 1000) / 10 : null,
    aControler
  }
})
async function chargerSacs() {
  const r = await fetchAllPaged(() => supabase.from('triage_sacs').select('id, ordre_id, numero_sac, coche_par, coche_le'))
  // fetchAllPaged renvoie { data, error } : si la table n'existe pas encore, on reste sur une liste vide.
  if (r.error) { sacs.value = []; majSac.value = 'Suivi par sac indisponible : ' + r.error.message; return }
  sacs.value = Array.isArray(r.data) ? r.data : []
}
const sacsParLot = computed(() => {
  const m = {}
  const liste = Array.isArray(sacs.value) ? sacs.value : []
  for (const x of liste) { if (!m[x.ordre_id]) m[x.ordre_id] = new Set(); m[x.ordre_id].add(x.numero_sac) }
  return m
})
// Poids du sac : celui du produit s'il est renseigné, sinon le défaut de la page.
function poidsSacDe(l) {
  const loc = poidsProd[l.produitId]
  const v = Number(loc !== undefined ? loc : l.poidsSacProd) || 0
  return v > 0 ? v : (Number(poidsSac.value) || 0)
}
async function sauverPoidsSac(l, val) {
  majSac.value = ''
  if (!l.produitId) { majSac.value = 'Produit inconnu pour ce lot : poids de sac non enregistrable.'; return }
  const n = Number(val) || 0
  const r = await supabase.from('produits').update({ poids_sac_kg: n > 0 ? n : null }).eq('id', l.produitId)
  if (r.error) { majSac.value = 'Erreur : ' + r.error.message; return }
  poidsProd[l.produitId] = n > 0 ? n : null
  await syncKgTries(l)
}
function nbSacs(l) {
  const q = Number((qteEdit[l.id] || {}).aTrier) || 0
  const ps = poidsSacDe(l)
  return ps > 0 ? Math.ceil(q / ps) : 0
}
// Quantité triée par jour : chaque sac coché (triage_sacs.coche_le) pèse le poids de sac du produit
const triageJournalier = computed(() => {
  const ofById = {}; for (const o of ofs.value) ofById[o.id] = o
  const poidsOrdre = (ordreId) => {
    const o = ofById[ordreId]; const pid = o ? o.produit_id : null
    const loc = pid != null ? poidsProd[pid] : undefined
    const base = (o && o.produits && o.produits.poids_sac_kg != null) ? o.produits.poids_sac_kg : null
    const v = Number(loc !== undefined ? loc : base) || 0
    return v > 0 ? v : (Number(poidsSac.value) || 0)
  }
  const m = {}
  for (const x of (Array.isArray(sacs.value) ? sacs.value : [])) {
    if (!x.coche_le) continue
    const d = String(x.coche_le).slice(0, 10)
    const o = ofById[x.ordre_id]
    const kg = poidsOrdre(x.ordre_id)
    if (!m[d]) m[d] = { date: d, sacs: 0, kg: 0, prods: {} }
    m[d].sacs++; m[d].kg += kg
    const code = (o && o.produits && o.produits.code_pf) ? o.produits.code_pf : '—'
    const desig = (o && o.produits && o.produits.designation) ? o.produits.designation : ''
    if (!m[d].prods[code]) m[d].prods[code] = { code, desig, sacs: 0, kg: 0 }
    m[d].prods[code].sacs++; m[d].prods[code].kg += kg
  }
  return Object.values(m).map(r => ({
    date: r.date, sacs: r.sacs, kg: Math.round(r.kg * 100) / 100,
    prods: Object.values(r.prods).map(p => ({ ...p, kg: Math.round(p.kg * 100) / 100 })).sort((a, b) => b.kg - a.kg)
  })).sort((a, b) => b.date.localeCompare(a.date))
})
const triageJourMax = computed(() => Math.max(1, ...triageJournalier.value.map(r => r.kg)))
const triageJourTotal = computed(() => triageJournalier.value.reduce((s, r) => ({ sacs: s.sacs + r.sacs, kg: Math.round((s.kg + r.kg) * 100) / 100 }), { sacs: 0, kg: 0 }))
const ymdLocal = (dt) => { const y = dt.getFullYear(); const m = String(dt.getMonth() + 1).padStart(2, '0'); const d = String(dt.getDate()).padStart(2, '0'); return y + '-' + m + '-' + d }
const triageAujourdhui = computed(() => { const k = ymdLocal(new Date()); return triageJournalier.value.find(r => r.date === k) || { date: k, sacs: 0, kg: 0 } })
const triageHier = computed(() => { const k = ymdLocal(new Date(Date.now() - 86400000)); return triageJournalier.value.find(r => r.date === k) || { date: k, sacs: 0, kg: 0 } })
// Évolution du triage sur 30 jours (du plus ancien au plus récent, zéros compris)
const triageEvo = computed(() => {
  const m = {}; for (const r of triageJournalier.value) m[r.date] = r.kg
  const out = []
  for (let i = 29; i >= 0; i--) { const dt = new Date(Date.now() - i * 86400000); const k = ymdLocal(dt); out.push({ date: k, kg: m[k] || 0, jour: dt.getDate() }) }
  return out
})
const triageEvoMax = computed(() => Math.max(1, ...triageEvo.value.map(d => d.kg)))
const triageEvo30Total = computed(() => Math.round(triageEvo.value.reduce((s, d) => s + d.kg, 0) * 100) / 100)
function sacCoche(l, n) { const s = sacsParLot.value[l.id]; return !!(s && s.has(n)) }
function nbSacsCoches(l) {
  const s = sacsParLot.value[l.id]; if (!s) return 0
  const tot = nbSacs(l)
  let n = 0; for (const v of s) if (v <= tot) n++
  return n
}
function pctSacs(l) { const t = nbSacs(l); return t > 0 ? Math.round(nbSacsCoches(l) / t * 100) : 0 }
// Kg réellement triés : les sacs pleins valent poidsSac, le DERNIER ne vaut que le reliquat.
function kgSacs(l) {
  const q = Number((qteEdit[l.id] || {}).aTrier) || 0
  const ps = poidsSacDe(l)
  const tot = nbSacs(l)
  if (tot <= 0 || ps <= 0) return 0
  const reste = q - (tot - 1) * ps
  let kg = 0, nb = 0
  for (let n = 1; n <= tot; n++) if (sacCoche(l, n)) { kg += (n === tot ? reste : ps); nb++ }
  // Tous les sacs conformes : on renvoie la quantité à trier telle quelle, pour que le
  // taux tombe exactement sur 100 % sans dérive de virgule flottante.
  if (nb >= tot) return q
  return Math.round(kg * 100) / 100
}
// --- Clôture automatique du triage quand tous les sacs sont conformes ---------
// La date retenue est celle du DERNIER sac coché, pas la date du jour : si les sacs
// ont été saisis après coup, la clôture doit refléter la fin réelle du triage.
function dateDernierSac(l) {
  const tot = nbSacs(l)
  const liste = (Array.isArray(sacs.value) ? sacs.value : []).filter(x => x.ordre_id === l.id && x.numero_sac <= tot)
  let d = null
  for (const x of liste) if (x.coche_le && (!d || x.coche_le > d)) d = x.coche_le
  const dt = d ? new Date(d) : new Date()
  return isNaN(dt) ? new Date().toISOString().slice(0, 10) : dt.toISOString().slice(0, 10)
}
// Report sur l'OF, même règle que majDatesLot() : la date de fin ne remonte que si
// TOUTES les phases en triage sont closes.
async function reporterTriageSurOf(id, finSiAucunePhase) {
  const r = await supabase.from('suivi_phases').select('en_triage, triage_debut, triage_fin').eq('ordre_id', id).eq('actif', true)
  const rows = (r.error || !Array.isArray(r.data)) ? [] : r.data
  const tri = rows.filter(p => !!p.en_triage)
  const maj = {}
  if (tri.length) {
    const ouverts = tri.filter(p => !p.triage_fin)
    let deb = null, fin = null
    for (const p of tri) {
      if (p.triage_debut && (!deb || p.triage_debut < deb)) deb = p.triage_debut
      if (p.triage_fin && (!fin || p.triage_fin > fin)) fin = p.triage_fin
    }
    maj.en_triage = true; maj.triage_debut = deb
    maj.triage_fin = ouverts.length ? null : fin
  } else {
    // Lot marqué en triage au niveau de l'OF seulement (antérieur à la saisie par étape)
    maj.triage_fin = finSiAucunePhase
  }
  const u = await supabase.from('ordres_fabrication').update(maj).eq('id', id)
  if (u.error) { majSac.value = 'Erreur : ' + u.error.message; return null }
  const o = ofs.value.find(x => x.id === id)
  if (o) Object.assign(o, maj)
  return maj.triage_fin
}
async function majClotureTriage(l) {
  const tot = nbSacs(l)
  if (tot <= 0) return
  const complet = nbSacsCoches(l) >= tot
  const dateFin = complet ? dateDernierSac(l) : null
  const rp = await supabase.from('suivi_phases').select('id').eq('ordre_id', l.id).eq('actif', true).eq('en_triage', true)
  if (!rp.error && Array.isArray(rp.data) && rp.data.length) {
    for (const ph of rp.data) {
      const u = await supabase.from('suivi_phases').update({ triage_fin: dateFin }).eq('id', ph.id)
      if (u.error) { majSac.value = 'Erreur : ' + u.error.message; return }
    }
  }
  const fin = await reporterTriageSurOf(l.id, dateFin)
  if (complet && fin) majSac.value = 'Triage du lot ' + l.lot + ' clôturé au ' + fin + ' (dernier sac conforme).'
  else if (!complet) majSac.value = 'Sac décoché : le triage du lot ' + l.lot + ' est rouvert.'
}
async function syncKgTries(l) {
  if (!qteEdit[l.id]) return
  const kg = kgSacs(l)
  const aTrier = Number(qteEdit[l.id].aTrier) || 0
  qteEdit[l.id].triee = kg
  // La quantité à trier est enregistrée en même temps : les sacs en découlent, et sans elle
  // l'historique affichait « Triée 102,99 » face à « À trier 0 », donc un taux de 0 %.
  const r = await supabase.from('ordres_fabrication').update({ qte_a_trier: aTrier, qte_triee: kg }).eq('id', l.id)
  if (r.error) { majSac.value = 'Erreur : ' + r.error.message; return }
  const o = ofs.value.find(x => x.id === l.id)   // sinon la ligne resterait marquée « à enregistrer »
  if (o) { o.qte_a_trier = aTrier; o.qte_triee = kg }
  await majClotureTriage(l)   // clôture ou réouverture selon l'état des sacs
}
async function basculerSac(l, n, sync) {
  majSac.value = ''
  if (sacCoche(l, n)) {
    const r = await supabase.from('triage_sacs').delete().eq('ordre_id', l.id).eq('numero_sac', n)
    if (r.error) { majSac.value = 'Erreur : ' + r.error.message; return }
    sacs.value = sacs.value.filter(x => !(x.ordre_id === l.id && x.numero_sac === n))
  } else {
    let email = null
    try { const se = await supabase.auth.getSession(); email = se.data && se.data.session ? se.data.session.user.email : null } catch (e) { /* ignore */ }
    const r = await supabase.from('triage_sacs').insert({ ordre_id: l.id, numero_sac: n, conforme: true, coche_par: email }).select('id, ordre_id, numero_sac, coche_par, coche_le').single()
    if (r.error) { majSac.value = 'Erreur : ' + r.error.message; return }
    sacs.value = sacs.value.concat([r.data || { ordre_id: l.id, numero_sac: n }])
  }
  if (sync !== false) await syncKgTries(l)
}
async function cocherTousSacs(l) {
  const tot = nbSacs(l)
  for (let n = 1; n <= tot; n++) if (!sacCoche(l, n)) await basculerSac(l, n, false)
  await syncKgTries(l)
}
async function decocherTousSacs(l) {
  const tot = nbSacs(l)
  for (let n = 1; n <= tot; n++) if (sacCoche(l, n)) await basculerSac(l, n, false)
  await syncKgTries(l)
}
function toggleSacs(l) { sacsOuvert.value = sacsOuvert.value === l.id ? null : l.id }

// ===== Historique des triages clos =====
const histOuvert = ref(null)
function toggleHist(id) { histOuvert.value = histOuvert.value === id ? null : id }
function joursEntre(a, b) {
  if (!a || !b) return null
  const d = Math.round((new Date(b) - new Date(a)) / 86400000)
  return d >= 0 ? d : null
}
function dateHeure(v) {
  if (!v) return '—'
  const d = new Date(v)
  return isNaN(d) ? '—' : d.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}
function sacsDuLot(id) {
  const liste = Array.isArray(sacs.value) ? sacs.value : []
  return liste.filter(x => x.ordre_id === id).sort((a, b) => a.numero_sac - b.numero_sac)
}
// Étape réellement déclarée en triage, lue sur suivi_phases et non devinée
const etapeTriage = computed(() => {
  const m = {}
  for (const sp of suivi.value) if (sp.en_triage) m[sp.ordre_id] = sp.phase
  return m
})
const triagesClos = computed(() => {
  const parLot = sacsParLot.value
  return ofs.value.filter(o => !!o.en_triage && !!o.triage_fin).map(o => {
    const prod = o.produits || {}
    const aTrier = Number(o.qte_a_trier) || 0
    const triee = Number(o.qte_triee) || 0
    // Taux fondé sur les SACS dès qu'il y en a d'enregistrés : tous conformes = 100 %,
    // quel que soit l'arrondi des kilos. Repli sur les Kg pour les triages antérieurs.
    const ps = Number(poidsProd[o.produit_id] !== undefined ? poidsProd[o.produit_id] : prod.poids_sac_kg) || Number(poidsSac.value) || 0
    const ens = parLot[o.id]
    // Quantité à trier absente (triage enregistré avant cette correction) : le plus grand
    // numéro de sac enregistré sert de total, un sac n'existant que s'il a été coché.
    let maxSac = 0
    if (ens) for (const v of ens) if (v > maxSac) maxSac = v
    const sacsTot = ps > 0 && aTrier > 0 ? Math.ceil(aTrier / ps) : maxSac
    let sacsOk = 0
    if (ens) for (const v of ens) if (v <= sacsTot) sacsOk++
    return {
      id: o.id, lot: o.numero_lot || '—', code: prod.code_pf || '—', desig: prod.designation || '',
      phase: etapeTriage.value[o.id] || '', debut: o.triage_debut || '', fin: o.triage_fin,
      duree: joursEntre(o.triage_debut, o.triage_fin), aTrier, triee, sacsTot, sacsOk,
      // Quantité de référence : celle saisie, ou à défaut celle déduite des sacs
      qte: aTrier > 0 ? aTrier : (sacsTot > 0 && ps > 0 ? Math.round(sacsTot * ps * 100) / 100 : 0),
      pct: sacsTot > 0 && sacsOk > 0
        ? Math.min(100, Math.round(sacsOk / sacsTot * 100))
        : (aTrier > 0 ? Math.min(100, Math.round(triee / aTrier * 100)) : 0)
    }
  }).sort((a, b) => String(b.fin).localeCompare(String(a.fin)))
})
// ===== Synthèse du triage par produit =====
// Population : les OF dont la fabrication s'est terminée dans l'année (hors Rejeté),
// qu'ils aient été triés ou non. C'est le dénominateur qui donne un sens au taux.
const vueSynthese = ref(false)
const anneeSynth = ref(anneeCourante)
const anneesTriage = computed(() => {
  const set = new Set([anneeCourante])
  for (const o of ofs.value) if (o.date_fin_fabrication) set.add(new Date(o.date_fin_fabrication).getFullYear())
  return [...set].sort((a, b) => b - a)
})
const syntheseProduits = computed(() => {
  const an = anneeSynth.value
  const m = {}
  for (const o of ofs.value) {
    if (o.statut === 'Rejeté') continue
    if (!o.date_fin_fabrication) continue
    if (new Date(o.date_fin_fabrication).getFullYear() !== an) continue
    const pr = o.produits || {}
    const k = pr.code_pf || '—'
    if (!m[k]) m[k] = { code: k, desig: pr.designation || '', lots: 0, boites: 0, lotsTri: 0, boitesTri: 0, kg: 0, durees: [] }
    const e = m[k]
    const b = Number(o.boites_fabriquees) || Number(o.quantite_theorique) || 0
    e.lots++; e.boites += b
    if (o.en_triage) {
      e.lotsTri++; e.boitesTri += b
      e.kg += Number(o.qte_triee) || 0
      const d = joursEntre(o.triage_debut, o.triage_fin)
      if (d != null) e.durees.push(d)
    }
  }
  return Object.values(m).filter(e => e.lotsTri > 0).map(e => ({
    ...e,
    kg: Math.round(e.kg * 100) / 100,
    tauxLots: e.lots ? Math.round(e.lotsTri / e.lots * 1000) / 10 : 0,
    tauxBoites: e.boites ? Math.round(e.boitesTri / e.boites * 1000) / 10 : 0,
    duree: e.durees.length ? Math.round(e.durees.reduce((a, b) => a + b, 0) / e.durees.length * 10) / 10 : null
  })).sort((a, b) => b.lotsTri - a.lotsTri || b.tauxLots - a.tauxLots)
})
const syntheseTotaux = computed(() => {
  const r = syntheseProduits.value
  const t = r.reduce((a, e) => ({
    lots: a.lots + e.lots, boites: a.boites + e.boites,
    lotsTri: a.lotsTri + e.lotsTri, boitesTri: a.boitesTri + e.boitesTri, kg: a.kg + e.kg
  }), { lots: 0, boites: 0, lotsTri: 0, boitesTri: 0, kg: 0 })
  return {
    ...t, kg: Math.round(t.kg * 100) / 100, produits: r.length,
    tauxLots: t.lots ? Math.round(t.lotsTri / t.lots * 1000) / 10 : 0,
    tauxBoites: t.boites ? Math.round(t.boitesTri / t.boites * 1000) / 10 : 0
  }
})
// --- Estimation de la durée de triage ---------------------------------------
// Cadence déduite des triages déjà clos : Kg triés par jour. On prend la MÉDIANE,
// pas la moyenne : un seul triage anormalement long fausserait durablement le repère.
function mediane(v) {
  if (!v.length) return null
  const a = [...v].sort((x, y) => x - y)
  const m = Math.floor(a.length / 2)
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2
}
const cadenceTriage = computed(() => {
  const glob = [], parProd = {}
  for (const h of triagesClos.value) {
    if (!h.duree || h.duree <= 0 || h.qte <= 0) continue   // un triage clos le jour même ne mesure rien
    const kgj = h.qte / h.duree
    glob.push(kgj)
    if (!parProd[h.code]) parProd[h.code] = []
    parProd[h.code].push(kgj)
  }
  const med = {}
  for (const k in parProd) if (parProd[k].length >= 2) med[k] = mediane(parProd[k])
  return { globale: mediane(glob), n: glob.length, parProduit: med }
})
// Estimation pour un lot : sa quantité divisée par la cadence de son produit
// quand elle existe (au moins 2 mesures), sinon par la cadence globale.
function estimerDuree(h) {
  const c = cadenceTriage.value
  const taux = c.parProduit[h.code] || c.globale
  if (!taux || taux <= 0 || !h.qte) return null
  return Math.max(1, Math.round(h.qte / taux))
}
// Comparaison réel / estimé : au-delà de 1,5 fois, le triage est anormalement long.
function ecartEstim(h) {
  const e = estimerDuree(h)
  if (!e || h.duree == null) return ''
  if (h.duree > e * 1.5) return 'est-long'
  if (h.duree <= e) return 'est-court'
  return ''
}
function sourceEstimation(h) {
  return cadenceTriage.value.parProduit[h.code] ? 'cadence du produit ' + h.code : 'cadence globale'
}

// --- Édition d'une ligne d'historique ---------------------------------------
// Sert notamment à réparer les triages clôturés avant l'enregistrement de la
// quantité à trier, qui affichaient « À trier 0 » et un taux faussé.
const histEdit = ref(null)
const histMsg = ref('')
function modifierHist(h) {
  histMsg.value = ''
  histEdit.value = { id: h.id, lot: h.lot, aTrier: h.aTrier, triee: h.triee, debut: h.debut || '', fin: h.fin || '' }
}
function annulerHist() { histEdit.value = null; histMsg.value = '' }
async function enregistrerHist() {
  const e = histEdit.value
  if (!e) return
  histMsg.value = ''
  const aTrier = Number(e.aTrier) || 0
  const triee = Number(e.triee) || 0
  if (e.debut && e.fin && e.fin < e.debut) { histMsg.value = 'La date de fin précède la date de début.'; return }
  const maj = {
    qte_a_trier: aTrier, qte_triee: triee,
    triage_debut: e.debut || null, triage_fin: e.fin || null
  }
  const r = await supabase.from('ordres_fabrication').update(maj).eq('id', e.id)
  if (r.error) { histMsg.value = 'Erreur : ' + r.error.message; return }
  // Les dates sont aussi portées sur l'étape : sinon majDatesLot(), dans Suivi des
  // phases, les recalculerait depuis suivi_phases et écraserait la correction.
  const rp = await supabase.from('suivi_phases').select('id').eq('ordre_id', e.id).eq('actif', true).eq('en_triage', true)
  if (!rp.error && Array.isArray(rp.data)) {
    for (const ph of rp.data) {
      await supabase.from('suivi_phases').update({ triage_debut: e.debut || null, triage_fin: e.fin || null }).eq('id', ph.id)
    }
  }
  const o = ofs.value.find(x => x.id === e.id)
  if (o) Object.assign(o, maj)
  if (qteEdit[e.id]) { qteEdit[e.id].aTrier = aTrier; qteEdit[e.id].triee = triee }
  histMsg.value = e.fin ? 'Lot ' + e.lot + ' mis à jour.' : 'Lot ' + e.lot + ' rouvert : il revient dans les triages en cours.'
  histEdit.value = null
}
const histoTotaux = computed(() => {
  const r = triagesClos.value
  const durees = r.map(x => x.duree).filter(d => d != null)
  return {
    n: r.length,
    kg: Math.round(r.reduce((s, x) => s + x.triee, 0) * 100) / 100,
    duree: durees.length ? Math.round(durees.reduce((s, d) => s + d, 0) / durees.length * 10) / 10 : null
  }
})
const qteEdit = reactive({})
const turbinesSel = reactive({})        // ordre_id -> [n° de turbines à trier]
const turbinesChargees = ref({})        // ordre_id -> [n°] chargés depuis la base
const triageTouche = reactive({})       // ordre_id -> true si la sélection de turbines a été modifiée
const colTurbineManquante = ref(false)  // true si la colonne turbines_a_trier n'existe pas encore en base
// Verrou anti-rechargement : tant qu'une saisie n'est pas enregistrée, App.vue ne recharge pas.
const verrouEdition = inject('verrouEdition', null)
let verrouPose = false
const aDesModifs = computed(() => {
  for (const l of lotsTriage.value) {
    const q = qteEdit[l.id]
    if (!q) continue
    if ((Number(q.aTrier) || 0) !== (Number(l.qteATrier) || 0)) return true
    if ((Number(q.triee) || 0) !== (Number(l.qteTriee) || 0)) return true
    if (triageTouche[l.id]) return true
  }
  return sacsOuvert.value != null || devOuvert.value != null || histOuvert.value != null
})
watch(aDesModifs, (v) => {
  if (!verrouEdition) return
  if (v && !verrouPose) { verrouEdition.poser(); verrouPose = true }
  else if (!v && verrouPose) { verrouEdition.liberer(); verrouPose = false }
})
onUnmounted(() => { if (verrouEdition && verrouPose) { verrouEdition.liberer(); verrouPose = false } })
watch(lotsTriage, (lots) => {
  for (const l of lots) {
    if (!qteEdit[l.id]) qteEdit[l.id] = { aTrier: l.qteATrier || 0, triee: l.qteTriee || 0 }
    if (turbinesSel[l.id] === undefined) {
      const loaded = turbinesChargees.value[l.id]
      if (Array.isArray(loaded) && loaded.length) turbinesSel[l.id] = loaded.map(Number)
      else { const pt = perTurbine(l); const k = pt > 0 ? Math.min(l.nbTurbines, Math.max(0, Math.round((l.qteATrier || 0) / pt))) : 0; const a = []; for (let i = 1; i <= k; i++) a.push(i); turbinesSel[l.id] = a }
    }
  }
}, { immediate: true })
// La sélection enregistrée arrive après les lots (requête séparée) : l'appliquer
// par-dessus le défaut calculé, sauf pour un lot en cours de modification.
watch(turbinesChargees, (ttm) => {
  for (const id in ttm) {
    if (triageTouche[id]) continue
    const loaded = ttm[id]
    if (Array.isArray(loaded) && loaded.length) turbinesSel[id] = loaded.map(Number)
  }
})
function pctTriage(id) { const q = qteEdit[id] || {}; const t = Number(q.aTrier) || 0; return t > 0 ? Math.min(100, Math.round((Number(q.triee) || 0) / t * 100)) : 0 }
// Triage par turbine : quantité d'une turbine = taille de lot ÷ nb turbines
function perTurbine(l) { const n = l.nbTurbines || 1; return n > 0 ? Math.round((l.kgLot || 0) / n * 100) / 100 : 0 }
function turbineOn(l, n) { const s = turbinesSel[l.id]; return Array.isArray(s) && s.includes(n) }
function nbTurbinesATrier(l) { const s = turbinesSel[l.id]; return Array.isArray(s) ? s.length : 0 }
function turbinesSelListe(l) { const s = turbinesSel[l.id]; return Array.isArray(s) ? [...s].sort((a, b) => a - b) : [] }
function turbinesDispo(l) { const s = new Set(Array.isArray(turbinesSel[l.id]) ? turbinesSel[l.id] : []); const out = []; for (let n = 1; n <= l.nbTurbines; n++) if (!s.has(n)) out.push(n); return out }
function ajouterTurbine(l, e) { const n = Number(e.target.value); e.target.value = ''; if (n) basculerTurbine(l, n) }
async function basculerTurbine(l, n) {
  let s = turbinesSel[l.id]; if (!Array.isArray(s)) s = turbinesSel[l.id] = []
  const i = s.indexOf(n); if (i >= 0) s.splice(i, 1); else s.push(n)
  if (!qteEdit[l.id]) qteEdit[l.id] = { aTrier: 0, triee: 0 }
  qteEdit[l.id].aTrier = Math.round(perTurbine(l) * s.length * 100) / 100
  triageTouche[l.id] = true
  await persistTurbines(l)
}
// Enregistrement immédiat de la sélection de turbines (sans recharger toute la page)
async function persistTurbines(l) {
  const sel = Array.isArray(turbinesSel[l.id]) ? [...turbinesSel[l.id]].sort((a, b) => a - b) : []
  const aTrier = Number((qteEdit[l.id] || {}).aTrier) || 0
  let r = await supabase.from('ordres_fabrication').update({ qte_a_trier: aTrier, turbines_a_trier: sel }).eq('id', l.id)
  if (r.error && /turbines_a_trier/.test(r.error.message || '')) {
    colTurbineManquante.value = true
    r = await supabase.from('ordres_fabrication').update({ qte_a_trier: aTrier }).eq('id', l.id)
  } else if (!r.error) {
    colTurbineManquante.value = false
    turbinesChargees.value = { ...turbinesChargees.value, [l.id]: sel }
  }
  if (r.error) return
  const o = ofs.value.find(x => x.id === l.id); if (o) o.qte_a_trier = aTrier
  delete triageTouche[l.id]
}
// Une ligne est « à enregistrer » tant que la saisie diffère de ce qui est en base.
function estModifie(l) {
  const q = qteEdit[l.id]
  if (!q) return false
  if (triageTouche[l.id]) return true
  return (Number(q.aTrier) || 0) !== (Number(l.qteATrier) || 0) || (Number(q.triee) || 0) !== (Number(l.qteTriee) || 0)
}
const resumeTriage = computed(() => {
  let aTrier = 0, triee = 0, prets = 0, vieux = 0
  for (const l of lotsTriage.value) {
    const q = qteEdit[l.id] || {}
    aTrier += Number(q.aTrier) || 0
    triee += Number(q.triee) || 0
    if (pctTriage(l.id) >= 100) prets++
    if (l.jours != null && l.jours > 14) vieux++
  }
  return {
    aTrier: Math.round(aTrier * 100) / 100, triee: Math.round(triee * 100) / 100,
    pct: aTrier > 0 ? Math.min(100, Math.round(triee / aTrier * 100)) : 0, prets, vieux
  }
})
async function sauverTriage(l) {
  const q = qteEdit[l.id] || {}
  const base = { qte_a_trier: Number(q.aTrier) || 0, qte_triee: Number(q.triee) || 0 }
  const sel = Array.isArray(turbinesSel[l.id]) ? [...turbinesSel[l.id]].sort((a, b) => a - b) : []
  let r = await supabase.from('ordres_fabrication').update({ ...base, turbines_a_trier: sel }).eq('id', l.id)
  if (r.error && /turbines_a_trier/.test(r.error.message || '')) {
    colTurbineManquante.value = true
    r = await supabase.from('ordres_fabrication').update(base).eq('id', l.id)
  } else if (!r.error) {
    colTurbineManquante.value = false
  }
  if (r.error) { alert('Enregistrement échoué : ' + r.error.message + ' — as-tu ajouté les colonnes qte_a_trier / qte_triee ?'); return }
  delete triageTouche[l.id]
  await charger()
}

// Pour chaque phase : { code_pf -> { code, desig, lots, boites } }
const produitsParPhase = computed(() => {
  const res = {}
  for (const ph of PHASES) res[ph.key] = {}
  const add = (key, o, p) => {
    const m = res[key]
    if (!m[p.code_pf]) m[p.code_pf] = { code: p.code_pf, desig: p.designation || '', lots: 0, boites: 0 }
    m[p.code_pf].lots++
    m[p.code_pf].boites += Number(o.quantite_theorique || 0)
  }
  const estGelule = (p) => /gélule|gelule|capsule/.test((p.forme || '').toLowerCase())
  for (const o of lotsAnnee.value) {
    const p = o.produits
    if (!p) continue
    add('pesee', o, p)                                                   // tout lot fabriqué est pesé
    if (o.rdt_granulation != null) { add('granulation', o, p); add('sechage', o, p) }
    if (o.rdt_melange != null) add('melange', o, p)
    if (o.rdt_compression != null) add(estGelule(p) ? 'remplissage' : 'compression', o, p)
    if (o.rdt_pelliculage != null) add('pelliculage', o, p)
    if (ordresConditionnes.value.has(o.id)) add('conditionnement', o, p)
  }
  return res
})

// Ateliers -> équipements enrichis (phase + produits + totaux), filtrés par recherche.
const vue = computed(() => {
  const q = recherche.value.trim().toLowerCase()
  const match = (e, prods) => {
    if (!q) return true
    if ((e.code || '').toLowerCase().includes(q)) return true
    if ((e.nom || '').toLowerCase().includes(q)) return true
    if ((e.type || '').toLowerCase().includes(q)) return true
    return prods.some(p => p.code.toLowerCase().includes(q) || p.desig.toLowerCase().includes(q))
  }
  return ateliers.value.map(a => {
    const eqs = equipements.value
      .filter(e => e.atelier_id === a.id)
      .map(e => {
        const ph = PHASES.find(x => x.key === phaseEquip(e)) || null
        let prods = ph ? Object.values(produitsParPhase.value[ph.key]).sort((x, y) => y.boites - x.boites) : []
        if (enCoursOnly.value) prods = prods.filter(p => produitsEnCours.value.has(p.code))
        return {
          ...e, phase: ph, prods,
          totalLots: prods.reduce((s, p) => s + p.lots, 0),
          totalBoites: prods.reduce((s, p) => s + p.boites, 0),
        }
      })
      .filter(e => match(e, e.prods))
    eqs.sort((x, y) => (x.phase ? x.phase.ordre : 99) - (y.phase ? y.phase.ordre : 99))
    const minOrdre = eqs.reduce((m, e) => Math.min(m, e.phase ? e.phase.ordre : 99), 99)
    return { ...a, eqs, minOrdre }
  }).filter(a => a.eqs.length > 0).sort((a, b) => a.minOrdre - b.minOrdre)
})

// KPIs globaux
const nbAteliers = computed(() => vue.value.length)
const nbEquipements = computed(() => equipements.value.length)
const nbProduitsDistincts = computed(() => {
  const s = new Set()
  for (const ph of PHASES) for (const c of Object.keys(produitsParPhase.value[ph.key])) {
    if (!enCoursOnly.value || produitsEnCours.value.has(c)) s.add(c)
  }
  return s.size
})

function fmt(n) { return n == null ? '—' : Number(n).toLocaleString('fr-FR') }
function fmtC(n) {
  if (n == null || isNaN(n)) return '—'
  if (Math.abs(n) >= 1000) return Number(n).toLocaleString('fr-FR', { notation: 'compact', maximumSignificantDigits: 2 })
  return Number(n).toLocaleString('fr-FR')
}

const kpis = computed(() => [
  { v: fmt(nbAteliers.value),         l: 'Ateliers',              tint: TINTS.indigo, ic: ICONS.factory },
  { v: fmt(nbEquipements.value),      l: 'Équipements',           tint: TINTS.blue,   ic: ICONS.gauge },
  { v: fmt(nbProduitsDistincts.value),l: enCoursOnly.value ? 'Produits en cours' : 'Produits fabriqués', tint: TINTS.teal, ic: ICONS.pill },
])

onMounted(async () => {
  const r = await supabase.auth.getSession()
  if (r.data && r.data.session) { await chargerSitesKpi(); await charger() }
  else chargement.value = false
})
</script>

<template>
  <div class="de-page">
    <PageHeader title="Disponibilité des produits par atelier" tone="cyan">
      <label class="annee-sel">Année de fabrication
        <select v-model.number="anneeSel">
          <option :value="0">Toutes années</option>
          <option v-for="a in anneesDispo" :key="a" :value="a">{{ a }}</option>
        </select>
      </label>
    </PageHeader>

    <p v-if="erreur" class="err">{{ erreur }}</p>
    <p v-if="chargement" class="muted">Chargement…</p>

    <template v-if="!chargement">
      <div class="flow">
        <template v-for="(ph, i) in PHASES" :key="ph.key">
          <span class="flow-step" :style="ph.tint"><span class="flow-ic"><svg viewBox="0 0 24 24" v-html="ph.ic"></svg></span>{{ ph.label }}</span>
          <span v-if="i < PHASES.length - 1" class="flow-arrow">→</span>
        </template>
      </div>

      <!-- Onglet « Fabriqués par équipement » supprimé : vue File d'attente uniquement -->

      <!-- ===================== FILE D'ATTENTE ===================== -->
      <div v-show="ongletDispo === 'file'">
        <div class="searchbar searchbar-top">
          <input v-model="recherche" type="text" placeholder="Rechercher un lot ou un produit…" />
          <div class="pk-sites" title="Filtrer par site de fabrication (plusieurs choix possibles)">
            <span class="pk-sites-lbl">Sites :</span>
            <button type="button" class="pk-sbtn" :class="{ on: nbSitesKpiSel === 0 }" :style="nbSitesKpiSel === 0 ? { background: '#334155', borderColor: '#334155', color: '#fff' } : { color: '#334155', borderColor: '#cbd5e1' }" @click="tousSitesKpi">Tous</button>
            <button
              v-for="s in SITES_KPI" :key="s.k" type="button" class="pk-sbtn"
              :class="{ on: sitesKpi.has(s.k) }"
              :style="sitesKpi.has(s.k) ? { background: s.c, borderColor: s.c, color: '#fff' } : { color: s.c, borderColor: s.c }"
              @click="toggleSiteKpi(s.k)"
            >
              <span style="font-size:14px">{{ s.ic }}</span> {{ s.nom }}
              <span v-if="sitesKpi.has(s.k)" style="margin-left:4px;font-weight:900">✓</span>
            </button>
          </div>
          <label class="filtre-chk"><input type="checkbox" v-model="filtreUrgent" /> Urgents (&gt;{{ SEUIL_URGENT }} j)</label>
          <label class="filtre-chk"><input type="checkbox" v-model="filtrePerime" /> OF périmés</label>
        </div>
        <section class="qual-box">
          <h3 class="qual-h">Production — plan vs réalisation</h3>
          <section class="prodq-kpis">
            <div class="pqk-card pqk-plan">
              <div class="pqk-h">Plan annuel <span class="pqk-sub">· {{ anneeCourante }}</span></div>
              <div class="pqk-row"><span class="pqk-l">Lots</span><span class="pqk-v">{{ fmt(Math.round(kpiProdQ.plan.an.lots)) }}</span></div>
              <div class="pqk-row"><span class="pqk-l">Boîtes</span><span class="pqk-v">{{ fmt(Math.round(kpiProdQ.plan.an.boites)) }}</span></div>
              <div class="pqk-row"><span class="pqk-l">CA</span><span class="pqk-v">{{ fmtDAq(kpiProdQ.plan.an.ca) }}</span></div>
              <div class="pqk-row pqk-row-pct"><span class="pqk-l">Taux réalisation</span><span class="pqk-v pqk-pct" :class="pctClsQ(kpiProdQ.real.an.boitesTh, kpiProdQ.plan.an.boites)" :title="'Boîtes théorique ÷ Boîtes plan'">{{ fmtPctQ(kpiProdQ.real.an.boitesTh, kpiProdQ.plan.an.boites) }}</span></div>
              <div class="pqk-row"><span class="pqk-l">Avancement CA</span><span class="pqk-v pqk-pct" :class="pctClsQ(kpiProdQ.real.an.caTh, kpiProdQ.plan.an.ca)" :title="'CA théorique ÷ CA plan'">{{ fmtPctQ(kpiProdQ.real.an.caTh, kpiProdQ.plan.an.ca) }}</span></div>
            </div>
            <div class="pqk-card pqk-plan">
              <div class="pqk-h">Plan du mois <span class="pqk-sub">· {{ moisNomCourant }}</span></div>
              <div class="pqk-row"><span class="pqk-l">Lots</span><span class="pqk-v">{{ fmt(Math.round(kpiProdQ.plan.mois.lots)) }}</span></div>
              <div class="pqk-row"><span class="pqk-l">Boîtes</span><span class="pqk-v">{{ fmt(Math.round(kpiProdQ.plan.mois.boites)) }}</span></div>
              <div class="pqk-row"><span class="pqk-l">CA</span><span class="pqk-v">{{ fmtDAq(kpiProdQ.plan.mois.ca) }}</span></div>
              <div class="pqk-row pqk-row-pct"><span class="pqk-l">Taux réalisation</span><span class="pqk-v pqk-pct" :class="pctClsQ(kpiProdQ.real.mois.boitesTh, kpiProdQ.plan.mois.boites)" :title="'Boîtes théorique ÷ Boîtes plan mois'">{{ fmtPctQ(kpiProdQ.real.mois.boitesTh, kpiProdQ.plan.mois.boites) }}</span></div>
              <div class="pqk-row"><span class="pqk-l">Avancement CA</span><span class="pqk-v pqk-pct" :class="pctClsQ(kpiProdQ.real.mois.caTh, kpiProdQ.plan.mois.ca)" :title="'CA théorique ÷ CA plan mois'">{{ fmtPctQ(kpiProdQ.real.mois.caTh, kpiProdQ.plan.mois.ca) }}</span></div>
            </div>
            <div class="pqk-card pqk-real">
              <div class="pqk-h">Réalisation annuelle <span class="pqk-sub">· {{ anneeCourante }}</span></div>
              <div class="pqk-row"><span class="pqk-l">Lots</span><span class="pqk-v">{{ fmt(Math.round(kpiProdQ.real.an.lots)) }}</span></div>
              <div class="pqk-row"><span class="pqk-l">Boîtes théorique</span><span class="pqk-v pqk-th">{{ fmt(Math.round(kpiProdQ.real.an.boitesTh)) }}</span></div>
              <div class="pqk-row"><span class="pqk-l">Boîtes réelles déclarés</span><span class="pqk-v">{{ fmt(Math.round(kpiProdQ.real.an.boites)) }}</span></div>
              <div class="pqk-row"><span class="pqk-l">CA théorique</span><span class="pqk-v pqk-th">{{ fmtDAq(kpiProdQ.real.an.caTh) }}</span></div>
              <div class="pqk-row"><span class="pqk-l">CA réel</span><span class="pqk-v">{{ fmtDAq(kpiProdQ.real.an.ca) }}</span></div>
            </div>
            <div class="pqk-card pqk-real">
              <div class="pqk-h">Réalisation du mois <span class="pqk-sub">· {{ moisNomCourant }}</span></div>
              <div class="pqk-row"><span class="pqk-l">Lots</span><span class="pqk-v">{{ fmt(Math.round(kpiProdQ.real.mois.lots)) }}</span></div>
              <div class="pqk-row"><span class="pqk-l">Boîtes théorique</span><span class="pqk-v pqk-th">{{ fmt(Math.round(kpiProdQ.real.mois.boitesTh)) }}</span></div>
              <div class="pqk-row"><span class="pqk-l">Boîtes réelles déclarés</span><span class="pqk-v">{{ fmt(Math.round(kpiProdQ.real.mois.boites)) }}</span></div>
              <div class="pqk-row"><span class="pqk-l">CA théorique</span><span class="pqk-v pqk-th">{{ fmtDAq(kpiProdQ.real.mois.caTh) }}</span></div>
              <div class="pqk-row"><span class="pqk-l">CA réel</span><span class="pqk-v">{{ fmtDAq(kpiProdQ.real.mois.ca) }}</span></div>
            </div>
          </section>
          <p class="prodq-note">Plan = PDP · Réalisation = boîtes fabriquées (date de fin de fabrication). CA nominal (boîtes × prix de cession).</p>
        </section>
        <section class="qual-box">
          <h3 class="qual-h qual-h-clic" @click="toggleKpis" :title="kpisOuvert ? 'Masquer les indicateurs' : 'Afficher les indicateurs'">
            <span class="qual-caret">{{ kpisOuvert ? '▾' : '▸' }}</span>Charge, triage et déviations par atelier
            <span class="qual-fold">{{ kpisOuvert ? 'Masquer les indicateurs' : 'Afficher les indicateurs' }}</span>
          </h3>
          <div v-show="kpisOuvert">
          <p class="qual-sub">File de production</p>
          <div class="kpi-grid qual-kpis">
            <div class="kpi" :class="{ 'kpi-clic': k.to }" v-for="(k, i) in kpisFile" :key="'f' + i" @click="k.to && router.push({ path: k.to })" @keydown.enter="k.to && router.push({ path: k.to })" :role="k.to ? 'button' : null" :tabindex="k.to ? 0 : null" :title="k.to ? 'Ouvrir le détail' : ''">
              <div class="kpi-top"><span class="kpi-ic" :style="k.tint"><svg viewBox="0 0 24 24" v-html="k.ic"></svg></span><div class="kpi-val" :class="{ 'kpi-val-sm': k.small }">{{ k.v }}</div></div>
              <div class="kpi-lbl">{{ k.l }}<span v-if="k.to" class="kpi-arrow">→</span></div>
            </div>
          </div>
          <p class="qual-sub">Qualité</p>
          <div class="kpi-grid qual-kpis">
            <div class="kpi" :class="{ 'kpi-clic': k.to }" v-for="(k, i) in kpisQualite" :key="'q' + i" @click="k.to && router.push({ path: k.to })" @keydown.enter="k.to && router.push({ path: k.to })" :role="k.to ? 'button' : null" :tabindex="k.to ? 0 : null" :title="k.to ? 'Ouvrir le détail' : ''">
              <div class="kpi-top"><span class="kpi-ic" :style="k.tint"><svg viewBox="0 0 24 24" v-html="k.ic"></svg></span><div class="kpi-val" :class="{ 'kpi-val-sm': k.small }">{{ k.v }}</div></div>
              <div class="kpi-lbl">{{ k.l }}<span v-if="k.to" class="kpi-arrow">→</span></div>
            </div>
          </div>
          </div>
            <p class="qual-sub">Détail par atelier</p>
            <div class="qtbl-wrap">
            <table v-if="qualiteParAtelier.length" class="qual-tbl">
              <thead><tr><th>Atelier</th><th class="qcharge-h">Charge — lots en file</th><th class="qnum">Boîtes</th><th class="qnum">En triage</th><th class="qnum">Avec déviation</th><th class="qnum">Part dév.</th><th class="qnum qcap" title="Capacité annuelle de l'atelier = total planifié de l'année (boîtes)">Cap. annuelle</th><th class="qnum" title="Planifié du mois en cours (boîtes)">Plan du mois</th><th class="qnum" title="Boîtes fabriquées cette année (date de fin de fabrication)">Réalisé année</th><th class="qnum" title="Boîtes fabriquées ce mois">Réalisé mois</th></tr></thead>
              <tbody>
                <template v-for="r in qualiteParAtelier" :key="r.label">
                  <tr :class="{ 'q-row-open': atelierOuvert === r.label, 'q-row-clic': r.tot > 0 }" @click="toggleAtelier(r.label, r.tot)" :title="r.tot ? 'Voir les lots de cet atelier' : ''">
                    <td class="q-at">
                      <span v-if="r.tot" class="q-caret">{{ atelierOuvert === r.label ? '▾' : '▸' }}</span>{{ r.label }}<span v-if="r.holdOver" class="hold-pill" title="Lots dépassant le holding time de stockage">⚠ {{ r.holdOver }} dépass.</span>
                    </td>
                    <td data-label="Charge">
                      <div class="q-charge">
                        <div class="qc-bar"><div class="qc-fill" :style="{ width: r.pct + '%' }"></div></div>
                        <span class="qc-val">{{ fmt(r.tot) }}<span v-if="r.att" class="qc-att"> · {{ r.att }} att.</span><span v-if="r.enc" class="qc-enc"> · {{ r.enc }} en cours</span></span>
                      </div>
                    </td>
                    <td data-label="Boîtes" class="qnum q-bts" :title="fmt(r.btsAtt) + ' bts en attente · ' + fmt(r.btsEnc) + ' bts en cours'">{{ fmt(r.bts) }} <span class="unit">bts</span></td>
                    <td data-label="En triage" class="qnum" :class="{ 'q-warn': r.tri > 0 }">{{ r.tri || '—' }}</td>
                    <td data-label="Avec déviation" class="qnum" :class="{ 'q-bad': r.dev > 0, 'q-clic': r.dev > 0 }" @click.stop="toggleDev(r.label, r.dev)" :title="r.dev ? 'Voir les lots en déviation' : ''">
                      {{ r.dev || '—' }}<span v-if="r.dev" class="q-caret">{{ devOuvert === r.label ? '▾' : '▸' }}</span>
                    </td>
                    <td data-label="Part dév." class="qnum" :class="{ 'q-bad': r.pctDev >= 20 }">{{ r.pctDev }}%</td>
                    <td data-label="Cap. annuelle" class="qnum qcap qcap-v">{{ r.cap.annuel ? fmt(r.cap.annuel) : '—' }}</td>
                    <td data-label="Plan du mois" class="qnum">{{ r.cap.planMois ? fmt(r.cap.planMois) : '—' }}</td>
                    <td data-label="Réalisé année" class="qnum">{{ r.cap.realAn ? fmt(r.cap.realAn) : '—' }}</td>
                    <td data-label="Réalisé mois" class="qnum">{{ r.cap.realMois ? fmt(r.cap.realMois) : '—' }}</td>
                  </tr>
                  <tr v-if="atelierOuvert === r.label" class="q-detail q-detail-at">
                    <td colspan="10">
                      <div class="qd-head">Lots de l'atelier « {{ r.label }} » — {{ r.allLots.length }} lot(s)</div>
                      <table class="qd-tbl">
                        <thead><tr><th>N° lot</th><th>Produit</th><th>Statut</th><th class="qnum">Boîtes</th><th>Fin étape préc.</th><th class="qnum">Durée stockage</th><th class="qnum">Holding time</th><th>Validité OF</th><th>État</th><th>Équipement</th><th v-if="r.label === 'Conditionnement'">Statut AQL vrac</th></tr></thead>
                        <tbody>
                          <tr v-for="l in r.allLots" :key="l.id" @click="ouvrirLot(l, l.pk)" title="Ouvrir le suivi de fabrication de ce lot">
                            <td class="qd-lot">{{ l.lot }}<span v-if="l.perime" class="perime-tag">OF périmé</span></td>
                            <td data-label="Produit">{{ l.code }}<span v-if="l.desig"> — {{ l.desig }}</span></td>
                            <td data-label="Statut"><span class="qd-st" :class="l.statut === 'en cours' ? 'st-enc' : 'st-att'">{{ l.statut }}</span></td>
                            <td class="qnum" data-label="Boîtes">{{ fmt(l.boites) }}</td>
                            <td class="qd-date" data-label="Fin étape préc." :title="l.datePrec ? 'Étape précédente terminée le ' + fmtDate(l.datePrec) : 'Date non renseignée'">{{ fmtDate(l.datePrec) }}</td>
                            <td class="qnum qd-dur" data-label="Durée stockage" :class="[ageClass(l.datePrec), { 'hold-over': depasseHold(l) }]" :title="l.datePrec ? 'En stock depuis le ' + fmtDate(l.datePrec) : ''">{{ joursDepuis(l.datePrec) }}<span v-if="depasseHold(l)" class="hold-tag">⚠ dépassé</span></td>
                            <td class="qnum qd-hold" data-label="Holding time" :class="{ 'hold-over': depasseHold(l) }" :title="l.holdJ ? 'Holding time de stockage du produit : ' + l.holdJ + ' j' : 'Holding time non renseigné pour ce produit'">{{ l.holdJ ? l.holdJ + ' j' : '—' }}</td>
                            <td class="qd-date" data-label="Validité OF" :class="{ 'qd-perime-txt': l.perime }" :title="l.validite ? 'Fin de validité de l\'OF' : 'Pas de date de validité d\'OF'">
                              <template v-if="l.validite">{{ fmtDate(l.validite) }}<span v-if="l.perime" class="perime-tag">périmé</span></template>
                              <span v-else class="qd-eqnone">—</span>
                            </td>
                            <td data-label="État">
                              <span v-if="l.triage" class="qd-tag qd-tri">Triage</span>
                              <span v-if="l.deviation" class="qd-tag qd-fab">Déviation fab.</span>
                              <span v-if="l.deviationCond" class="qd-tag qd-cond">Déviation cond.</span>
                            </td>
                            <td class="qd-eq" data-label="Équipement">
                              <template v-if="l.equipId">
                                <div class="qd-eqline"><span class="qd-eqcode">{{ equipCode(l.equipId) }}</span><span class="qd-eqet" :class="equipEtat(l.equipId) === 'occupé' ? 'eq-occ' : 'eq-lib'">{{ equipEtat(l.equipId) }}</span></div>
                                <div v-if="equipNom(l.equipId)" class="qd-eqnom">{{ equipNom(l.equipId) }}</div>
                              </template>
                              <span v-else class="qd-eqnone">—</span>
                            </td>
                            <td v-if="r.label === 'Conditionnement'" class="qd-aqlv" data-label="Statut AQL vrac">
                              <span v-if="l.aqlVrac" class="qd-aqlv-badge" :class="l.aqlVrac === 'Refusé' ? 'av-ko' : 'av-ok'">{{ l.aqlVrac }}</span>
                              <span v-else class="qd-aqlv-none" title="Aucun contrôle AQL sur la dernière étape de fabrication">non contrôlé</span>
                            </td>
                          </tr>
                          <tr v-if="!r.allLots.length"><td :colspan="r.label === 'Conditionnement' ? 11 : 10" class="qd-empty">Aucun lot dans cet atelier.</td></tr>
                        </tbody>
                      </table>
                    </td>
                  </tr>
                  <tr v-if="devOuvert === r.label" class="q-detail">
                    <td colspan="10">
                      <table class="qd-tbl">
                        <thead><tr><th>N° lot</th><th>Produit</th><th>Déviation</th></tr></thead>
                        <tbody>
                          <tr v-for="l in r.devLots" :key="l.id" @click="ouvrirLot(l, l.pk)" title="Ouvrir le suivi de ce lot">
                            <td class="qd-lot">{{ l.lot }}</td>
                            <td data-label="Produit">{{ l.code }}<span v-if="l.desig"> — {{ l.desig }}</span></td>
                            <td data-label="Déviation">
                              <span v-if="l.deviation" class="qd-tag qd-fab">Fabrication</span>
                              <span v-if="l.deviationCond" class="qd-tag qd-cond">Conditionnement</span>
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </td>
                  </tr>
                </template>
              </tbody>
              <tfoot>
                <tr class="q-tot">
                  <td class="q-at">Total</td>
                  <td data-label="Charge" class="qc-tot">{{ fmt(qualiteTotaux.tot) }}<span v-if="qualiteTotaux.att" class="qc-att"> · {{ qualiteTotaux.att }} att.</span><span v-if="qualiteTotaux.enc" class="qc-enc"> · {{ qualiteTotaux.enc }} en cours</span></td>
                  <td data-label="Boîtes" class="qnum q-bts">{{ fmt(qualiteTotaux.bts) }} <span class="unit">bts</span></td>
                  <td data-label="En triage" class="qnum">{{ qualiteTotaux.tri || '—' }}</td>
                  <td data-label="Avec déviation" class="qnum" :class="{ 'q-clic': qualiteTotaux.dev > 0 }" @click="toggleDev('__tous__', qualiteTotaux.dev)" :title="qualiteTotaux.dev ? 'Voir tous les lots en déviation' : ''">
                    {{ qualiteTotaux.dev || '—' }}<span v-if="qualiteTotaux.dev" class="q-caret">{{ devOuvert === '__tous__' ? '▾' : '▸' }}</span>
                  </td>
                  <td data-label="Part dév." class="qnum">{{ qualiteTotaux.pctDev }}%</td>
                  <td data-label="Cap. annuelle" class="qnum qcap qcap-v" title="Total usine — plan annuel (sans double compte entre phases)">{{ fmt(capaTotaux.planAn) }}</td>
                  <td data-label="Plan du mois" class="qnum" title="Total usine — plan du mois">{{ fmt(capaTotaux.planMois) }}</td>
                  <td data-label="Réalisé année" class="qnum" title="Total usine — réalisé année">{{ fmt(capaTotaux.realAn) }}</td>
                  <td data-label="Réalisé mois" class="qnum" title="Total usine — réalisé mois">{{ fmt(capaTotaux.realMois) }}</td>
                </tr>
                <tr v-if="devOuvert === '__tous__'" class="q-detail">
                  <td colspan="10">
                    <table class="qd-tbl">
                      <thead><tr><th>N° lot</th><th>Produit</th><th>Atelier</th><th>Déviation</th></tr></thead>
                      <tbody>
                        <tr v-for="l in devLotsTous" :key="l.atelier + '-' + l.id" @click="ouvrirLot(l, l.pk)" title="Ouvrir le suivi de ce lot">
                          <td class="qd-lot">{{ l.lot }}</td>
                          <td data-label="Produit">{{ l.code }}<span v-if="l.desig"> — {{ l.desig }}</span></td>
                          <td data-label="Atelier">{{ l.atelier }}</td>
                          <td data-label="Déviation">
                            <span v-if="l.deviation" class="qd-tag qd-fab">Fabrication</span>
                            <span v-if="l.deviationCond" class="qd-tag qd-cond">Conditionnement</span>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </td>
                </tr>
              </tfoot>
            </table>
            </div>
        </section>
        <h3 class="board-h">Fabrication — files par atelier</h3>
        <p class="note">
          Chaque lot apparaît dans l'atelier de son <strong>étape courante</strong> : « en cours » s'il y est démarré, « en attente » si l'étape précédente est terminée.
          Une file <strong>vide</strong> = atelier à sec (risque de rupture). Les lots les plus anciens sont en haut.
        </p>
        <p v-if="vueFile.length === 0" class="muted">Aucun lot en production actuellement (un lot apparaît dès qu'il est lancé et suivi phase par phase).</p>

        <div class="file-board">
        <section class="atelier">
          <h2 class="atelier-titre"><span class="at-name">OF planifiés</span>
            <span class="at-sum">{{ attenteReceptionList.length }} en attente de réception</span>
          </h2>
          <div class="eq-grid">
            <div class="card phase-card reception" :class="{ rupture: !attenteReceptionList.length }">
              <div class="eq-head">
                <div class="eq-ident">
                  <span class="eq-ic" :style="TINTS.slate"><svg viewBox="0 0 24 24" v-html="ICONS.clipboard"></svg></span>
                  <div><div class="eq-code">En attente de réception</div><div class="eq-nom">OF planifiés, non reçus</div></div>
                </div>
              </div>
              <div class="q-block">
                <div class="q-title attente">À recevoir — {{ attenteReceptionList.length }} OF</div>
                <div v-if="attenteReceptionList.length" class="prod-scroll">
                  <table class="grid"><tbody>
                    <tr v-for="l in attenteReceptionList" :key="l.id" class="lot-row" :class="{ 'en-deviation': l.deviation || l.deviationCond }" @click="ouvrirLot(l, 'pesee')" title="Ouvrir le suivi de fabrication de ce lot">
                      <td><span class="pf">{{ l.lot }}</span> <span class="pd">{{ l.desig }}</span><span v-if="l.validite" class="lot-sub">Validité : {{ fmtDate(l.validite) }}</span></td>
                      <td class="num">{{ fmt(l.boites) }} <span class="unit">bts</span></td>
                    </tr>
                  </tbody></table>
                </div>
                <p v-else class="empty">Aucun OF planifié en attente de réception.</p>
              </div>
            </div>
          </div>
        </section>
        <section class="atelier">
          <h2 class="atelier-titre"><span class="at-name">Réception OF</span>
            <span class="at-sum">{{ attentePeseeList.length }} en attente de pesée</span>
          </h2>
          <div class="eq-grid">
            <div class="card phase-card reception" :class="{ rupture: !attentePeseeList.length }">
              <div class="eq-head">
                <div class="eq-ident">
                  <span class="eq-ic" :style="TINTS.amber"><svg viewBox="0 0 24 24" v-html="ICONS.hourglass"></svg></span>
                  <div><div class="eq-code">En attente de pesée</div><div class="eq-nom">Reçus, avant pesée</div></div>
                </div>
              </div>
              <div class="q-block">
                <div class="q-title attente">À peser — {{ attentePeseeList.length }} lot(s)</div>
                <div v-if="attentePeseeList.length" class="prod-scroll">
                  <table class="grid"><tbody>
                    <tr v-for="l in attentePeseeList" :key="l.id" class="lot-row" :class="{ 'row-perime': l.perime, 'en-deviation': l.deviation || l.deviationCond }" @click="ouvrirLot(l, 'pesee')" title="Ouvrir le suivi de fabrication de ce lot">
                      <td><span class="pf">{{ l.lot }}</span> <span class="pd">{{ l.desig }}</span><span v-if="l.perime" class="perime-tag">OF périmé</span><span v-if="l.validite" class="lot-sub">Validité : {{ fmtDate(l.validite) }}</span></td>
                      <td class="num">{{ fmt(l.boites) }} <span class="unit">bts</span></td>
                      <td class="num age" :class="ageClass(l.date)" :title="l.date ? 'En stock depuis le ' + fmtDate(l.date) : ''">{{ joursDepuis(l.date) }}</td>
                    </tr>
                  </tbody></table>
                </div>
                <p v-else class="empty">Aucun lot en attente de pesée.</p>
              </div>
            </div>
          </div>
        </section>
        <section v-for="ph in vueFile" :key="ph.key" class="atelier">
          <h2 class="atelier-titre"><span class="at-name">Atelier de {{ ph.phase.label }}</span><span v-if="ph.plan" class="at-plan">Plan {{ fmtC(ph.plan) }} · Réalisé {{ fmtC(ph.realise) }} · <span :class="ph.taux >= 100 ? 'tx-ok' : 'tx-bas'">{{ ph.taux }}%</span></span>
            <span class="at-sum">{{ ph.attente.length }} en attente · {{ ph.cours.length }} en cours</span>
          </h2>
          <div class="eq-grid">
            <div class="card phase-card" :class="{ rupture: !ph.attente.length && !ph.cours.length }">
              <div class="eq-head">
                <div class="eq-ident">
                  <span class="eq-ic" :style="ph.phase.tint"><svg viewBox="0 0 24 24" v-html="ph.phase.ic"></svg></span>
                  <div><div class="eq-code">{{ ph.phase.label }}</div><div class="eq-nom">File de l'atelier</div></div>
                </div>
                <span v-if="!ph.attente.length && !ph.cours.length" class="phase-badge rupt-badge">À sec ⚠</span>
              </div>

              <div class="q-block">
                <div class="q-title cours">En cours — {{ ph.cours.length }} lot(s) · {{ fmtC(ph.volCours) }} bts</div>
                <div v-if="ph.cours.length" class="prod-scroll">
                  <table class="grid"><tbody>
                    <tr v-for="l in ph.cours" :key="l.id" class="lot-row" :class="{ 'en-triage': l.triage, 'en-deviation': l.deviation || l.deviationCond }" @click="ouvrirLot(l, ph.phase.key)" title="Ouvrir le suivi de fabrication de ce lot">
                      <td><span class="pf">{{ l.lot }}</span> <span class="pd">{{ l.desig }}</span><span v-if="l.perime" class="perime-tag">OF périmé</span><span v-if="l.validite" class="lot-sub">Validité : {{ fmtDate(l.validite) }}</span></td>
                      <td class="num">{{ fmt(l.boites) }} <span class="unit">bts</span></td>
                      <td class="num age" :class="ageClass(l.date)" :title="l.date ? 'En stock depuis le ' + fmtDate(l.date) : ''">{{ joursDepuis(l.date) }}</td>
                    </tr>
                  </tbody></table>
                </div>
                <p v-else class="empty">Aucun lot en cours.</p>
              </div>

              <div class="q-block">
                <div class="q-title attente">En attente — {{ ph.attente.length }} lot(s) · {{ fmtC(ph.volAttente) }} bts</div>
                <div v-if="ph.attente.length" class="prod-scroll">
                  <table class="grid"><tbody>
                    <tr v-for="l in ph.attente" :key="l.id" class="lot-row" :class="{ 'en-triage': l.triage, 'en-deviation': l.deviation || l.deviationCond }" @click="ouvrirLot(l, ph.phase.key)" title="Ouvrir le suivi de fabrication de ce lot">
                      <td><span class="pf">{{ l.lot }}</span> <span class="pd">{{ l.desig }}</span><span v-if="l.perime" class="perime-tag">OF périmé</span><span v-if="l.validite" class="lot-sub">Validité : {{ fmtDate(l.validite) }}</span></td>
                      <td class="num">{{ fmt(l.boites) }} <span class="unit">bts</span></td>
                      <td class="num age" :class="ageClass(l.date)" :title="l.date ? 'En stock depuis le ' + fmtDate(l.date) : ''">{{ joursDepuis(l.date) }}</td>
                    </tr>
                  </tbody></table>
                </div>
                <p v-else class="empty">Rien en attente.</p>
              </div>
            </div>
          </div>
        </section>
        </div>

        <h3 class="board-h">Conditionnement — planning par ligne réservée</h3>
        <p class="note">Chaque colonne = une <strong>ligne de conditionnement réservée</strong> (champ « Ligne / équipement » de l'ordre de fabrication). Les lots fabriqués non encore conditionnés y sont regroupés. « Non réservé » = lots sans ligne assignée.</p>
        <p v-if="!vueCondLignes.length" class="muted">Aucun lot à conditionner pour le moment.</p>
        <div class="file-board">
          <section v-for="g in vueCondLignes" :key="g.id" class="atelier">
            <h2 class="atelier-titre"><span class="at-name">{{ g.label }}</span>
              <span class="at-sum">{{ g.attente.length }} en attente · {{ g.cours.length }} en cours</span>
            </h2>
            <div class="eq-grid">
              <div class="card phase-card" :class="{ rupture: !g.reserve || !g.tot }">
                <div class="eq-head">
                  <div class="eq-ident">
                    <span class="eq-ic" :style="TINTS.green"><svg viewBox="0 0 24 24" v-html="ICONS.box"></svg></span>
                    <div><div class="eq-code">Conditionnement</div><div class="eq-nom">{{ g.reserve ? 'Ligne réservée' : 'Sans réservation' }}</div></div>
                  </div>
                  <span v-if="!g.reserve" class="phase-badge rupt-badge">à affecter</span>
                  <span v-else-if="!g.tot" class="phase-badge rupt-badge">Libre</span>
                </div>
                <div class="q-block">
                  <div class="q-title cours">En cours — {{ g.cours.length }} lot(s) · {{ fmtC(g.volCours) }} bts</div>
                  <div v-if="g.cours.length" class="prod-scroll">
                    <table class="grid"><tbody>
                      <tr v-for="l in g.cours" :key="l.id" class="lot-row" :class="{ 'en-triage': l.triage, 'en-deviation': l.deviation || l.deviationCond }" @click="ouvrirLot(l, 'conditionnement')" title="Ouvrir ce lot dans le conditionnement">
                        <td><span class="pf">{{ l.lot }}</span> <span class="pd">{{ l.desig }}</span><span v-if="l.perime" class="perime-tag">OF périmé</span><span v-if="l.validite" class="lot-sub">Validité : {{ fmtDate(l.validite) }}</span></td>
                        <td class="num">{{ fmt(l.boites) }} <span class="unit">bts</span></td>
                        <td class="num age" :class="ageClass(l.date)" :title="l.date ? 'En stock depuis le ' + fmtDate(l.date) : ''">{{ joursDepuis(l.date) }}</td>
                      </tr>
                    </tbody></table>
                  </div>
                  <p v-else class="empty">Aucun lot en cours.</p>
                </div>
                <div class="q-block">
                  <div class="q-title attente">En attente — {{ g.attente.length }} lot(s) · {{ fmtC(g.volAttente) }} bts</div>
                  <div v-if="g.attente.length" class="prod-scroll">
                    <table class="grid"><tbody>
                      <tr v-for="l in g.attente" :key="l.id" class="lot-row" :class="{ 'en-triage': l.triage, 'en-deviation': l.deviation || l.deviationCond }" @click="ouvrirLot(l, 'conditionnement')" title="Ouvrir ce lot dans le conditionnement">
                        <td><span class="pf">{{ l.lot }}</span> <span class="pd">{{ l.desig }}</span><span v-if="l.perime" class="perime-tag">OF périmé</span><span v-if="l.validite" class="lot-sub">Validité : {{ fmtDate(l.validite) }}</span></td>
                        <td class="num">{{ fmt(l.boites) }} <span class="unit">bts</span></td>
                        <td class="num age" :class="ageClass(l.date)" :title="l.date ? 'En stock depuis le ' + fmtDate(l.date) : ''">{{ joursDepuis(l.date) }}</td>
                      </tr>
                    </tbody></table>
                  </div>
                  <p v-else class="empty">Rien en attente.</p>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>

      <!-- ===================== RÉTROSPECTIVE ===================== -->
      <div v-show="ongletDispo === 'retro'">
      <div class="kpi-grid k3">
        <div class="kpi" v-for="(k, i) in kpis" :key="i">
          <div class="kpi-top">
            <span class="kpi-ic" :style="k.tint"><svg viewBox="0 0 24 24" v-html="k.ic"></svg></span>
            <div class="kpi-val" :class="{ 'kpi-val-sm': k.small }">{{ k.v }}</div>
          </div>
          <div class="kpi-lbl">{{ k.l }}</div>
        </div>
      </div>

      <div class="searchbar">
        <input v-model="recherche" type="text" placeholder="Rechercher un équipement, un type ou un produit…" />
        <label class="chk"><input type="checkbox" v-model="enCoursOnly" /> Uniquement les produits en cours</label>
      </div>

      <p class="note">
        Un produit apparaît sous un équipement dès qu'un de ses lots passe par la phase correspondante.
        Les équipements d'un même type partagent la même liste (la machine exacte n'est pas tracée par lot).
        Un produit est « en cours » s'il a au moins un lot lancé et non terminé.
      </p>

      <p v-if="vue.length === 0" class="muted">Aucun équipement ne correspond.</p>

      <section v-for="a in vue" :key="a.id" class="atelier">
        <h2 class="atelier-titre">{{ a.code }} — {{ a.nom }}</h2>
        <div class="eq-grid">
          <div v-for="e in a.eqs" :key="e.id" class="card eq-card">
            <div class="eq-head">
              <div class="eq-ident">
                <span class="eq-ic" :style="e.phase ? e.phase.tint : { background: '#f1f5f9', color: '#94a3b8' }">
                  <svg viewBox="0 0 24 24" v-html="e.phase ? e.phase.ic : ICONS.gauge"></svg>
                </span>
                <div>
                  <div class="eq-code">{{ e.code }}</div>
                  <div class="eq-nom">{{ e.nom }}</div>
                </div>
              </div>
              <span v-if="e.phase" class="phase-badge" :style="e.phase.tint">{{ e.phase.label }}</span>
              <span v-else class="phase-badge muted-badge">type non reconnu</span>
            </div>

            <div class="eq-stats">
              <span><strong>{{ fmt(e.prods.length) }}</strong> produits</span>
              <span><strong>{{ fmt(e.totalLots) }}</strong> lots</span>
              <span><strong>{{ fmtC(e.totalBoites) }}</strong> boîtes</span>
            </div>

            <div v-if="e.prods.length" class="prod-scroll">
              <table class="grid">
                <thead>
                  <tr><th>Produit</th><th class="num">Lots</th><th class="num">Boîtes</th></tr>
                </thead>
                <tbody>
                  <tr v-for="p in e.prods" :key="p.code">
                    <td><span class="pf">{{ p.code }}</span> <span class="pd">{{ p.desig }}</span></td>
                    <td class="num">{{ fmt(p.lots) }}</td>
                    <td class="num">{{ fmt(p.boites) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-else class="empty">
              {{ e.phase ? (enCoursOnly ? 'Aucun produit en cours sur cette phase.' : 'Aucun produit sur cette phase pour l\'année sélectionnée.') : 'Type non associé à une phase (Granulation, Mélange, Compression, Pelliculage, Conditionnement).' }}
            </p>
          </div>
        </div>
      </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.de-page { color: #1b2733; }
.de-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; margin: 4px 0 18px; }
.de-head h1 { margin: 0; font-size: 24px; letter-spacing: -0.01em; }
.sub { margin: 4px 0 0; color: #64748b; font-size: 14px; }
.annee-sel { font-size: 13px; color: #475569; display: flex; flex-direction: row; align-items: center; gap: 8px; white-space: nowrap; }
.annee-sel select { padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 14px; background: #fff; }
.err { color: #b91c1c; background: #fef2f2; border: 1px solid #fecaca; padding: 10px 12px; border-radius: 8px; }
.muted { color: #94a3b8; }
.note { color: #64748b; font-size: 11px; background: #f8fafc; border: 1px solid #eef2f6; border-radius: 7px; padding: 6px 10px; margin: 0 0 10px; }

.kpi-grid { display: grid; gap: 14px; margin-bottom: 14px; }
.k3 { grid-template-columns: repeat(3, 1fr); }
.kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.kpi-val { font-size: 24px; font-weight: 700; letter-spacing: -0.02em; }
.kpi-lbl { font-size: 12px; color: #64748b; margin-top: 4px; }
.kpi-clic { cursor: pointer; transition: border-color .12s, box-shadow .12s, transform .12s; }
.kpi-clic:hover { border-color: #94a3b8; box-shadow: 0 4px 12px rgba(16,24,40,.10); transform: translateY(-1px); }
.kpi-clic:focus-visible { outline: 2px solid #6366f1; outline-offset: 2px; }
.kpi-arrow { margin-left: 5px; color: #94a3b8; font-weight: 700; opacity: 0; transition: opacity .12s; }
.kpi-clic:hover .kpi-arrow { opacity: 1; }

.searchbar { margin-bottom: 14px; }
.flow { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 12px 14px; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; box-shadow: 0 1px 2px rgba(16,24,40,.04); margin-bottom: 16px; }
.flow-step { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; padding: 5px 11px; border-radius: 999px; }
.flow-ic { display: inline-flex; }
.flow-ic svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.flow-arrow { color: #cbd5e1; font-weight: 700; }
.searchbar { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
.searchbar input[type=text] { flex: 1; min-width: 240px; max-width: 460px; padding: 9px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 14px; }
.chk { display: inline-flex; align-items: center; gap: 7px; font-size: 13px; color: #475569; cursor: pointer; white-space: nowrap; }
.chk input { width: 15px; height: 15px; cursor: pointer; }

.atelier { margin-bottom: 26px; }
.atelier-titre { font-size: 11px; font-weight: 700; margin: 0 0 7px; color: #0f172a; border-left: 3px solid #0f766e; padding-left: 8px; line-height: 1.2; }
.at-plan { display: block; font-size: 11px; font-weight: 600; color: #64748b; margin-top: 3px; }
.tx-ok { color: #15803d; font-weight: 800; }
.tx-bas { color: #dc2626; font-weight: 800; }
/* Réserve 2 lignes pour le nom -> titres 1 ligne alignés sur les titres 2 lignes (cartes homogènes) */
.at-name { display: block; min-height: 2.5em; }
.at-sum { display: block; font-size: 10.5px; font-weight: 500; color: #64748b; margin: 2px 0 0 11px; }
/* File d'attente en colonnes (façon Kanban) */
.file-board { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; align-items: stretch; }
.board-h { font-size: 15px; font-weight: 800; letter-spacing: -0.01em; color: #0f172a; margin: 26px 0 10px; padding-bottom: 6px; border-bottom: 2px solid #e2e8f0; }
.board-h:first-of-type { margin-top: 6px; }
.cond-plan-h { font-size: 17px; font-weight: 700; margin: 26px 0 6px; color: #0f172a; }
.file-board .atelier { margin-bottom: 0; }
.file-board .eq-grid { grid-template-columns: 1fr; flex: 1; }
.file-board .phase-card { height: 100%; }
.file-board .atelier { min-width: 0; display: flex; flex-direction: column; }
.file-board .prod-scroll { overflow-x: hidden; height: 180px; }
/* Hauteur fixe des boites internes -> toutes les cartes a la meme hauteur */
.file-board .q-block .empty { height: 180px; display: flex; align-items: center; justify-content: center; }
/* Réception OF (1 seul bloc) : son bloc remplit la carte -> meme hauteur que les cartes a 2 blocs */
.file-board .reception .q-block { display: flex; flex-direction: column; flex: 1; min-height: 0; }
.file-board .reception .prod-scroll { flex: 1; height: auto; min-height: 0; max-height: 282px; }
.file-board .reception .q-block .empty { flex: 1; height: auto; min-height: 0; }
/* Bloc En cours = souvent 1 seul lot -> plus court (En attente garde 180px pour plusieurs lots) */
.file-board .q-block:has(.q-title.cours) .prod-scroll { height: 72px; }
.file-board .q-block:has(.q-title.cours) .empty { height: 72px; }
.pf, .pd { overflow-wrap: anywhere; }
.lot-row { cursor: pointer; }
.lot-row:hover td { background: #f0f9ff; }
.lot-row:hover .pf { color: #0891b2; text-decoration: underline; }
.perime-tag { display: inline-block; margin-left: 6px; font-size: 10px; font-weight: 700; color: #b91c1c; background: #fee2e2; padding: 1px 6px; border-radius: 999px; }
.qd-perime-txt { color: #b91c1c; font-weight: 700; }
.lot-sub { display: block; font-size: 10.5px; color: #64748b; margin-top: 2px; }
.unit { font-size: 10px; color: #94a3b8; font-weight: 500; }
.row-perime td { background: #fff5f6; }
/* Onglets */
.de-tabs { display: flex; gap: 4px; background: #fff; border: 1px solid #e9edf2; border-radius: 12px; padding: 5px; margin: 0 0 16px; box-shadow: 0 1px 2px rgba(16,24,40,.04); width: fit-content; }
.de-tabs button { background: none; border: 0; padding: 9px 16px; font-size: 14px; font-weight: 600; color: #64748b; cursor: pointer; border-radius: 8px; font-family: inherit; transition: color .15s ease, background .15s ease; }
.de-tabs button:hover { color: #0891b2; }
.de-tabs button.on { color: #0891b2; background: #ecfeff; }
/* Cartes de file */
.phase-card { display: flex; flex-direction: column; gap: 7px; padding: 11px 12px !important; border-radius: 11px !important; }
.phase-card.rupture { border-color: #fecdd3; background: #fff5f6; }
.rupt-badge { background: #fee2e2; color: #b91c1c; }
.q-block { border-top: 1px solid #f1f5f9; padding-top: 6px; }
.q-title { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .03em; margin-bottom: 4px; }
.q-title.cours { color: #2563eb; }
.q-title.attente { color: #b45309; }
.age { color: #64748b; font-variant-numeric: tabular-nums; white-space: nowrap; }
.age.age-warn { color: #b45309; font-weight: 700; }
.age.age-danger { color: #b91c1c; font-weight: 700; }
.eq-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 16px; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.eq-card { display: flex; flex-direction: column; }
.eq-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; margin-bottom: 6px; }
.eq-ident { display: flex; align-items: center; gap: 10px; min-width: 0; }
.eq-ic { width: 27px; height: 27px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
.eq-ic svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.eq-code { font-weight: 700; font-size: 13px; }
.eq-nom { font-size: 10.5px; color: #64748b; }
.phase-badge { font-size: 11px; font-weight: 600; padding: 3px 9px; border-radius: 999px; white-space: nowrap; }
.muted-badge { background: #f1f5f9; color: #94a3b8; }

.eq-stats { display: flex; gap: 14px; flex-wrap: wrap; font-size: 12px; color: #64748b; padding: 8px 0 10px; border-top: 1px solid #f1f5f9; }
.eq-stats strong { color: #0f172a; font-size: 14px; }

.prod-scroll { max-height: 230px; overflow-y: auto; border: 1px solid #eef2f6; border-radius: 7px; }
.grid { width: 100%; border-collapse: collapse; }
.grid th { position: sticky; top: 0; background: #f8fafc; text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: .03em; color: #64748b; padding: 6px 8px; border-bottom: 1px solid #e2e8f0; }
.grid td { padding: 4px 7px; border-bottom: 1px solid #f1f5f9; font-size: 11.5px; }
.grid tr:last-child td { border-bottom: none; }
.num { text-align: right; white-space: nowrap; }
.pf { font-weight: 600; color: #0f766e; }
.pd { color: #475569; }
.empty { font-size: 11px; color: #94a3b8; margin: 3px 0 0; }
/* Cadre interne harmonisé : le bloc vide a le même encadré que le tableau (.prod-scroll) */
.q-block .empty { border: 1px solid #eef2f6; border-radius: 7px; background: #f8fafc; padding: 12px 10px; text-align: center; margin: 0; }
/* redeploy 2026-08-06 */
/* Ultra compact */
.de-head h1 { font-size: 15px; }
.sub { font-size: 10px; margin-top: 2px; }
.de-head { margin-bottom: 6px; }
.annee-sel select { padding: 5px 8px; font-size: 12px; }
.err { padding: 6px 10px; font-size: 12px; }
.note { padding: 4px 8px; margin: 0 0 6px; font-size: 10px; }
.kpi { padding: 8px 11px; border-radius: 10px; }
.kpi-val { font-size: 16px; }
.kpi-lbl { font-size: 9.5px; margin-top: 2px; }
.flow { padding: 7px 10px; gap: 4px; margin-bottom: 8px; }
.flow-step { font-size: 10.5px; padding: 3px 8px; }
.searchbar input[type=text] { padding: 6px 10px; font-size: 12px; }
.chk { font-size: 11.5px; }
.atelier-titre { font-size: 10.5px; margin: 0 0 5px; }
.at-plan { font-size: 10px; }
.at-sum { font-size: 9.5px; }
.board-h { font-size: 13px; margin: 12px 0 7px; }
.cond-plan-h { font-size: 14px; margin: 12px 0 5px; }
.de-tabs { margin: 0 0 8px; padding: 3px; }
.de-tabs button { font-size: 12px; padding: 6px 12px; }
.phase-card { padding: 7px 9px !important; gap: 4px; }
.q-title { font-size: 9.5px; margin-bottom: 3px; }
.card { padding: 9px 11px; }
.eq-code { font-size: 12px; }
.eq-nom { font-size: 9.5px; }
.eq-stats { font-size: 11px; padding: 5px 0 6px; gap: 10px; }
.eq-stats strong { font-size: 12px; }
.phase-badge { font-size: 10px; padding: 2px 8px; }
.grid th { font-size: 10px; padding: 4px 6px; }
.grid td { padding: 2px 6px; font-size: 10.5px; }
.lot-sub { font-size: 9.5px; }
.q-block .empty { padding: 8px; }
/* Encore plus compact */
.de-head h1 { font-size: 13px; }
.sub { display: none; }
.de-head { margin-bottom: 5px; }
.kpi { padding: 6px 9px; }
.kpi-val { font-size: 14px; }
.kpi-lbl { font-size: 9px; }
.flow { padding: 5px 8px; margin-bottom: 6px; gap: 3px; }
.flow-step { font-size: 9.5px; padding: 2px 6px; }
.searchbar input[type=text] { padding: 5px 8px; font-size: 11px; }
.atelier-titre { font-size: 11px; margin: 0 0 4px; }
.at-plan { font-size: 9.5px; }
.at-sum { font-size: 9px; }
.board-h { font-size: 12px; margin: 9px 0 5px; }
.cond-plan-h { font-size: 12px; margin: 9px 0 4px; }
.de-tabs button { font-size: 11px; padding: 5px 10px; }
.phase-card { padding: 5px 7px !important; gap: 3px; }
.card { padding: 6px 9px; }
.eq-code { font-size: 11px; }
.eq-nom { font-size: 9px; }
.eq-stats { font-size: 10px; padding: 4px 0 5px; gap: 8px; }
.eq-stats strong { font-size: 11px; }
.phase-badge { font-size: 9.5px; padding: 2px 7px; }
.grid th { font-size: 9.5px; padding: 3px 5px; }
.grid td { padding: 2px 5px; font-size: 10px; }
.lot-sub { font-size: 9px; }
/* Réduction maximale */
.flow { display: none; }
.note { display: none; }
.de-head h1 { font-size: 12px; }
.de-head { margin-bottom: 4px; }
.kpi { padding: 5px 8px; }
.kpi-val { font-size: 13px; }
.board-h { font-size: 11px; margin: 6px 0 4px; padding-bottom: 4px; }
.cond-plan-h { font-size: 11px; margin: 6px 0 4px; }
.de-tabs { margin: 0 0 6px; padding: 2px; }
.de-tabs button { font-size: 10.5px; padding: 4px 9px; }
.card { padding: 5px 8px; }
.phase-card { padding: 4px 6px !important; gap: 3px; }
.eq-stats { padding: 3px 0 4px; gap: 7px; font-size: 9.5px; }
.eq-stats strong { font-size: 10.5px; }
.grid th { font-size: 9px; padding: 2px 5px; }
.grid td { padding: 1px 5px; font-size: 9.5px; }
.atelier-titre { font-size: 10.5px; margin: 0 0 3px; }
.searchbar input[type=text] { padding: 4px 8px; font-size: 10.5px; }
/* Réduction supplémentaire de résolution */
.de-head h1 { font-size: 12px; }
.sub { display: none; }
.flow { display: none; }
.note { display: none; }
.de-head { margin-bottom: 4px; }
.kpi { padding: 5px 8px; }
.kpi-val { font-size: 13px; }
.kpi-lbl { font-size: 9px; }
.board-h { font-size: 11px; margin: 6px 0 4px; padding-bottom: 4px; }
.cond-plan-h { font-size: 11px; margin: 6px 0 4px; }
.card { padding: 5px 8px; }
.phase-card { padding: 4px 6px !important; gap: 3px; }
.eq-stats { padding: 3px 0 4px; gap: 7px; font-size: 9.5px; }
.eq-stats strong { font-size: 10.5px; }
.grid th { font-size: 9px; padding: 2px 5px; }
.grid td { padding: 1px 5px; font-size: 9.5px; }
.atelier-titre { font-size: 10.5px; margin: 0 0 3px; }
.at-plan { font-size: 9px; }
.searchbar input[type=text] { padding: 4px 8px; font-size: 10.5px; }
/* Qualité — triage et déviations */
.qual-box { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; margin-bottom: 18px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.qual-h { margin: 0 0 12px; font-size: 15px; font-weight: 800; color: #0f172a; }
.qual-h-clic { display: flex; align-items: center; gap: 9px; cursor: pointer; user-select: none; }
.qual-h-clic:hover { color: #0e7490; }
.qual-caret { display: inline-flex; width: 18px; justify-content: center; color: #0e7490; font-size: 12px; }
.qual-fold { margin-left: auto; font-size: 11.5px; font-weight: 700; color: #64748b; background: #f1f5f9; border-radius: 999px; padding: 3px 11px; white-space: nowrap; }
.qual-h-clic:hover .qual-fold { background: #e0f2fe; color: #0e7490; }
.prodq-kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 6px; }
.pqk-card { border: 1px solid #e2e8f0; border-radius: 12px; padding: 11px 14px; background: #fff; }
.pqk-plan { border-top: 3px solid #94a3b8; }
.pqk-real { border-top: 3px solid #0f766e; background: #f6fdfb; }
.pqk-h { font-size: 12.5px; font-weight: 800; color: #334155; margin-bottom: 6px; }
.pqk-sub { font-weight: 600; color: #94a3b8; font-size: 11px; }
.pqk-row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 3px 0; border-top: 1px dashed #eef2f6; }
.pqk-row:first-of-type { border-top: 0; }
.pqk-l { font-size: 10.5px; color: #94a3b8; font-weight: 700; text-transform: uppercase; letter-spacing: .02em; }
.pqk-v { font-size: 15px; font-weight: 800; color: #1e293b; font-variant-numeric: tabular-nums; text-align: right; }
.pqk-real .pqk-v { color: #0f766e; }
.pqk-real .pqk-v.pqk-th { color: #64748b; font-weight: 700; font-size: 14px; }
.pqk-row-pct { border-top: 1px solid #e2e8f0; margin-top: 2px; padding-top: 3px; }
.pqk-v.pqk-pct { font-size: 14px; }
.pqk-v.pqk-pct-bad { color: #b91c1c; }
.pqk-v.pqk-pct-warn { color: #b45309; }
.pqk-v.pqk-pct-ok { color: #047857; }
.prodq-note { font-size: 10.5px; color: #94a3b8; margin: 0 0 14px; }
@media (max-width: 900px) { .prodq-kpis { grid-template-columns: repeat(2, 1fr); } }
@media (max-width: 520px) { .prodq-kpis { grid-template-columns: 1fr; } }
/* 7 colonnes fixes : les deux bandeaux (File de production et Qualité) s'alignent colonne par
   colonne. En auto-fit, un bandeau de 7 tuiles et un de 11 ne donnaient pas la même largeur. */
.qual-kpis { grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 9px; margin-bottom: 12px; }
.qual-kpis .kpi { padding: 10px 12px; border-radius: 10px; box-shadow: none; }
.qual-kpis .kpi-val { font-size: 19px; }
.qual-kpis .kpi-val-sm { font-size: 13px; }
.qual-kpis .kpi-lbl { font-size: 10.5px; margin-top: 2px; line-height: 1.25; }
@media (max-width: 1200px) { .qual-kpis { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
@media (max-width: 900px)  { .qual-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 640px)  { .qual-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.qual-sub { margin: 0 0 6px; font-size: 10px; font-weight: 800; letter-spacing: .07em; text-transform: uppercase; color: #94a3b8; }
.qual-tbl { width: 100%; border-collapse: collapse; font-size: 13px; }
.qual-tbl th { text-align: left; font-size: 11px; color: #64748b; font-weight: 700; padding: 6px 8px; border-bottom: 1px solid #e2e8f0; }
.qual-tbl td { padding: 6px 8px; border-bottom: 1px solid #f1f5f9; color: #1e293b; }
.qual-tbl .qnum { text-align: right; white-space: nowrap; }
.qual-tbl .q-at { font-weight: 600; }
.qual-tbl .q-warn { color: #b45309; font-weight: 700; }
.qual-tbl .q-bad { color: #dc2626; font-weight: 700; }
.qual-tbl .q-bts { color: #0f766e; font-weight: 700; }
.qual-tbl .q-bts .unit { font-size: 10px; font-weight: 600; color: #94a3b8; }
.qual-tbl .q-tot td { border-top: 2px solid #e2e8f0; border-bottom: none; font-weight: 800; background: #f8fafc; }
.qual-tbl .qcharge-h { min-width: 190px; }
.qual-tbl .qcap { border-left: 2px solid #e2e8f0; }
.qual-tbl .qcap-v { color: #6d28d9; font-weight: 700; }
.q-charge { display: flex; align-items: center; gap: 9px; }
.qc-bar { flex: 1; min-width: 60px; height: 13px; background: #ecfeff; border-radius: 999px; overflow: hidden; }
.qc-fill { height: 100%; background: linear-gradient(90deg, #22d3ee, #0891b2); border-radius: 999px; min-width: 2px; transition: width .3s ease; }
.qc-val { font-size: 12px; font-weight: 800; color: #0891b2; white-space: nowrap; }
.qc-att { font-weight: 600; color: #94a3b8; font-size: 10px; }
.qc-enc { font-weight: 600; color: #64748b; font-size: 10px; }
.qc-tot { font-size: 13px; font-weight: 800; color: #0891b2; white-space: nowrap; }
.qual-tbl .q-clic { cursor: pointer; user-select: none; }
.qual-tbl .q-clic:hover { text-decoration: underline; }
.q-caret { font-size: 9px; margin-left: 4px; color: #94a3b8; }
.q-detail > td { background: #fff7f7; padding: 8px 10px; }
.qd-tbl { width: 100%; border-collapse: collapse; font-size: 12px; }
.qd-tbl th { text-align: left; font-size: 10px; color: #94a3b8; font-weight: 700; padding: 3px 6px; }
.qd-tbl td { padding: 4px 6px; border-top: 1px solid #fee2e2; color: #1e293b; }
.qd-tbl tbody tr { cursor: pointer; transition: background .12s; }
.qd-tbl tbody tr:hover { background: #fee2e2; }
.qd-lot { font-weight: 700; }
.qd-tag { display: inline-block; font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 999px; margin-right: 4px; }
.qd-fab { background: #fee2e2; color: #b91c1c; }
.qd-cond { background: #ffe4e6; color: #9f1239; }
.qd-tri { background: #fef3c7; color: #92400e; }
/* Drill-down « lots de l'atelier » (teinte cyan, distincte des déviations) */
.qual-tbl tbody tr.q-row-clic { cursor: pointer; }
.qual-tbl tbody tr.q-row-clic:hover > td { background: #ecfeff; }
.q-row-open > td { background: #ecfeff; }
.q-row-open .q-at { color: #0e7490; font-weight: 700; }
.q-detail-at .qd-tbl .qd-date { white-space: nowrap; color: #334155; font-variant-numeric: tabular-nums; }
.q-detail-at .qd-tbl .qd-dur { white-space: nowrap; color: #64748b; font-variant-numeric: tabular-nums; }
.q-detail-at .qd-tbl .qd-dur.age-warn { color: #b45309; font-weight: 700; }
.q-detail-at .qd-tbl .qd-dur.age-danger { color: #b91c1c; font-weight: 700; }
.q-detail-at .qd-tbl .qd-hold { white-space: nowrap; color: #475569; font-variant-numeric: tabular-nums; }
.q-detail-at .qd-tbl .qd-dur.hold-over, .q-detail-at .qd-tbl .qd-hold.hold-over { color: #b91c1c; font-weight: 800; background: #fef2f2; }
.q-detail-at .qd-tbl .qd-dur .hold-tag { display: inline-block; margin-left: 6px; font-size: 9px; font-weight: 800; color: #991b1b; background: #fee2e2; border: 1px solid #fca5a5; border-radius: 3px; padding: 1px 5px; }
.hold-pill { display: inline-block; margin-left: 8px; font-size: 9.5px; font-weight: 800; color: #991b1b; background: #fee2e2; border: 1px solid #fca5a5; border-radius: 10px; padding: 1px 7px; vertical-align: middle; }
.q-detail-at .qd-tbl .qd-eq { white-space: nowrap; }
.q-detail-at .qd-tbl .qd-eqline { display: flex; align-items: center; gap: 6px; }
.q-detail-at .qd-tbl .qd-eqnom { font-size: 10px; color: #64748b; margin-top: 1px; }
.q-detail-at .qd-tbl .qd-eqcode { font-weight: 700; color: #0f172a; font-variant-numeric: tabular-nums; }
.q-detail-at .qd-tbl .qd-eqet { display: inline-block; margin-left: 6px; font-size: 9px; font-weight: 800; border-radius: 3px; padding: 1px 5px; }
.q-detail-at .qd-tbl .qd-eqet.eq-occ { color: #9a3412; background: #ffedd5; border: 1px solid #fdba74; }
.q-detail-at .qd-tbl .qd-eqet.eq-lib { color: #166534; background: #dcfce7; border: 1px solid #86efac; }
.q-detail-at .qd-tbl .qd-eqnone { color: #94a3b8; }
.q-detail-at .qd-tbl .qd-aqlv { white-space: nowrap; }
.q-detail-at .qd-tbl .qd-aqlv-badge { display: inline-block; font-size: 9px; font-weight: 800; border-radius: 11px; padding: 2px 8px; }
.q-detail-at .qd-tbl .qd-aqlv-badge.av-ok { color: #15803d; background: #dcfce7; border: 1px solid #86efac; }
.q-detail-at .qd-tbl .qd-aqlv-badge.av-ko { color: #b91c1c; background: #fee2e2; border: 1px solid #fca5a5; }
.q-detail-at .qd-tbl .qd-aqlv-none { font-size: 10px; color: #94a3b8; font-style: italic; }
.q-detail-at > td { background: #f0f9ff; }
.q-detail-at .qd-tbl td { border-top-color: #bae6fd; }
.q-detail-at .qd-tbl tbody tr:hover { background: #e0f2fe; }
.q-detail-at .qd-tbl .qnum { text-align: right; }
.qd-head { font-size: 11px; font-weight: 700; color: #0e7490; margin-bottom: 6px; }
.qd-st { display: inline-block; font-size: 10px; font-weight: 700; padding: 1px 7px; border-radius: 999px; }
.st-enc { background: #dcfce7; color: #166534; }
.st-att { background: #e2e8f0; color: #475569; }
.qd-empty { text-align: center; color: #94a3b8; font-style: italic; }
/* Lots en cours de triage */
.triage-box { background: #fef3c7; border: 1px solid #fde68a; border-radius: 12px; padding: 14px 16px; margin-bottom: 18px; }
.triage-h { margin: 0 0 10px; font-size: 15px; font-weight: 800; color: #92400e; }
.hint-tj { font-size: 12px; color: #64748b; margin: 0 0 10px; }
.tj-today { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px; position: sticky; top: 0; z-index: 2; }
.tj-tile { border-radius: 10px; padding: 12px 14px; border: 1px solid #e2e8f0; }
.tj-tile.today { background: #fffbeb; border-color: #fcd34d; }
.tj-tile.hier { background: #f8fafc; }
.tj-tile-lbl { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: .03em; color: #92400e; }
.tj-tile.hier .tj-tile-lbl { color: #64748b; }
.tj-tile-kg { font-size: 24px; font-weight: 800; color: #0f172a; line-height: 1.1; margin-top: 4px; }
.tj-tile-kg .tj-u { font-size: 13px; font-weight: 700; color: #94a3b8; }
.tj-tile-sacs { font-size: 12px; font-weight: 700; color: #64748b; margin-top: 2px; }
.tj-evo { border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; margin-bottom: 14px; background: #fff; }
.tj-evo-top { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.tj-evo-h { font-size: 12.5px; font-weight: 800; color: #334155; }
.tj-evo-tot { font-size: 11.5px; color: #94a3b8; font-weight: 700; }
.tj-evo-bars { display: flex; align-items: flex-end; gap: 3px; height: 128px; }
.tj-evo-col { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; height: 100%; }
.tj-evo-v { font-size: 8.5px; font-weight: 800; color: #b45309; writing-mode: vertical-rl; transform: rotate(180deg); margin-bottom: 2px; line-height: 1; font-variant-numeric: tabular-nums; }
.tj-evo-bar { width: 100%; max-width: 16px; background: linear-gradient(180deg, #f59e0b, #d97706); border-radius: 3px 3px 0 0; transition: height .2s; }
.tj-evo-bar.z { background: #eef2f6; }
.tj-evo-days { display: flex; gap: 3px; margin-top: 4px; }
.tj-evo-day { flex: 1; text-align: center; font-size: 8.5px; color: #94a3b8; font-weight: 700; font-variant-numeric: tabular-nums; }
.tj-evo-axis { display: flex; justify-content: space-between; font-size: 10.5px; color: #94a3b8; font-weight: 700; margin-top: 4px; }
.tj-scroll { max-height: 360px; overflow: auto; }
.tj-tbl .tj-vol { width: 30%; min-width: 120px; }
.tj-prod-row { white-space: nowrap; }
.tj-prod-code { font-weight: 700; color: #0f172a; }
.tj-prod-desig { color: #475569; }
.tj-prod-kg { color: #94a3b8; font-weight: 700; margin-left: 6px; font-size: 11px; }
.tq-line { display: inline-flex; align-items: center; gap: 8px; flex-wrap: nowrap; justify-content: flex-end; }
.turb-sel { display: inline-flex; flex-direction: row; align-items: center; gap: 5px; flex-wrap: nowrap; }
.turb-chips { display: flex; flex-wrap: wrap; gap: 3px; justify-content: flex-end; }
.turb-chip { border: 1px solid #cbd5e1; background: #f1f5f9; color: #64748b; border-radius: 6px; padding: 2px 7px; font-size: 10.5px; font-weight: 800; cursor: pointer; line-height: 1.3; }
.turb-chip:hover { border-color: #f59e0b; }
.turb-chip.on { background: #fef3c7; border-color: #f59e0b; color: #92400e; display: inline-flex; align-items: center; gap: 2px; cursor: default; }
.turb-x { border: 0; background: transparent; color: #b45309; font-size: 13px; line-height: 1; cursor: pointer; padding: 0 0 0 1px; font-weight: 800; }
.turb-x:hover { color: #92400e; }
.turb-add { border: 1px dashed #cbd5e1; background: #fff; color: #64748b; border-radius: 6px; padding: 2px 5px; font-size: 10.5px; font-weight: 700; cursor: pointer; }
.turb-add:hover { border-color: #f59e0b; }
.turb-empty { font-size: 10px; color: #cbd5e1; font-style: italic; }
.turb-info { font-size: 9.5px; color: #94a3b8; font-weight: 600; white-space: nowrap; }
.tj-bar { display: block; height: 12px; background: #eef2f6; border-radius: 999px; overflow: hidden; }
.tj-fill { display: block; height: 100%; background: linear-gradient(90deg, #f59e0b, #d97706); border-radius: 999px; }
/* En-tête de l'encadré : titre et poids par défaut sur UNE seule ligne */
.triage-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: nowrap; margin-bottom: 10px; }
.triage-head .triage-h { margin: 0; flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sac-poids { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; font-size: 11px; font-weight: 700; color: #92400e; white-space: nowrap; }
.sac-poids input { width: 62px; padding: 3px 6px; border: 1px solid #fcd34d; border-radius: 6px; font: inherit; font-size: 12px; text-align: right; }
.sac-pp { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 700; color: #92400e; white-space: nowrap; }
.sac-pp input { width: 62px; padding: 3px 6px; border: 1px solid #fcd34d; border-radius: 6px; font: inherit; font-size: 12px; text-align: right; }
.sac-err { margin: 6px 0 0; font-size: 12px; font-weight: 700; color: #b91c1c; }
.sac-btn { background: none; border: 1px solid #fcd34d; border-radius: 7px; padding: 2px 8px; font: inherit; font-size: 12px; font-weight: 800; color: #b45309; cursor: pointer; white-space: nowrap; }
.sac-btn:hover:not(:disabled) { background: #fffbeb; }
.sac-btn:disabled { opacity: .45; cursor: default; color: #a16207; }
.sac-btn.ok { color: #15803d; border-color: #86efac; background: #f0fdf4; }
.sac-caret { font-size: 9px; margin-left: 4px; opacity: .65; }
.sac-detail > td { background: #fffdf5; padding: 10px 12px; }
.sac-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; }
.sac-tit { font-size: 11px; font-weight: 700; color: #92400e; }
.sac-act { background: #fff; border: 1px solid #fcd34d; border-radius: 999px; padding: 2px 10px; font: inherit; font-size: 11px; font-weight: 700; color: #b45309; cursor: pointer; }
.sac-act:hover { background: #fef3c7; }
.sac-grid { display: flex; flex-wrap: wrap; gap: 6px; }
.sac-chip { display: inline-flex; align-items: center; gap: 3px; min-width: 46px; justify-content: center; padding: 5px 8px; border: 1px solid #fcd34d; border-radius: 8px; background: #fff; font: inherit; font-size: 12px; font-weight: 700; color: #92400e; cursor: pointer; transition: background .12s, border-color .12s, color .12s; }
.sac-chip:hover { background: #fffbeb; }
.sac-chip.on { background: #dcfce7; border-color: #86efac; color: #15803d; }
.sac-tick { font-size: 11px; }
.sac-pied { margin-top: 8px; font-size: 11px; font-weight: 700; color: #a16207; }
.triage-scroll { overflow-x: auto; }
.triage-tbl { width: 100%; border-collapse: collapse; font-size: 13px; }
.triage-tbl th { text-align: left; font-size: 11px; color: #a16207; padding: 4px 8px; border-bottom: 1px solid #fde68a; }
.triage-tbl td { padding: 5px 8px; border-bottom: 1px solid #fde68a55; color: #451a03; }
.triage-tbl .t-lot { font-weight: 700; cursor: pointer; }
.triage-tbl .tnum { text-align: right; white-space: nowrap; }
.triage-tbl .tq { width: 72px; text-align: right; font: inherit; padding: 3px 6px; border: 1px solid #fcd34d; border-radius: 6px; background: #fffef7; }
.t-prog { display: flex; align-items: center; gap: 8px; min-width: 150px; }
.tp-bar { flex: 1; height: 9px; background: #fde68a; border-radius: 6px; overflow: hidden; }
.tp-fill { height: 100%; background: #f59e0b; border-radius: 6px; transition: width .2s; }
.tp-fill.full { background: #16a34a; }
.tp-pct { font-size: 11.5px; font-weight: 800; color: #92400e; min-width: 34px; text-align: right; }
.tq-save { background: #f59e0b; color: #fff; border: none; border-radius: 6px; padding: 3px 8px; cursor: pointer; font-size: 13px; }
.tq-save:hover { background: #d97706; }
.triage-row { cursor: pointer; transition: background .12s; }
.triage-row:hover { background: #fde68a; }
.triage-row:hover .t-lot { text-decoration: underline; }
.lot-row.en-triage { background: #fef3c7; }
.lot-row.en-triage > td:first-child { box-shadow: inset 3px 0 0 #f59e0b; }
.lot-row.en-triage:not(.en-deviation) .pf::after { content: ' 🔍 triage'; color: #b45309; font-size: .78em; font-weight: 700; }
/* Lot en déviation : rouge clair */
.lot-row.en-deviation { background: #fee2e2; }
.lot-row.en-deviation > td:first-child { box-shadow: inset 3px 0 0 #dc2626; }
.lot-row.en-deviation:not(.en-triage) .pf::after { content: ' ⚠ déviation'; color: #b91c1c; font-size: .78em; font-weight: 700; }
/* Lot en triage ET déviation : case coupée en deux (ambre / rouge clair) */
.lot-row.en-triage.en-deviation { background: linear-gradient(135deg, #fef3c7 0 50%, #fee2e2 50% 100%); }
.lot-row.en-triage.en-deviation > td:first-child { box-shadow: inset 3px 0 0 #f59e0b; }
.lot-row.en-triage.en-deviation .pf::after { content: ' 🔍 triage · ⚠ déviation'; color: #b45309; font-size: .78em; font-weight: 700; }
.lot-row.en-triage-cond { background: #fef3c7; }
.lot-row.en-triage-cond > td:first-child { box-shadow: inset 3px 0 0 #f59e0b; }
.lot-row.en-triage-cond .pf::after { content: ' 🔍 triage cond.'; color: #b45309; font-size: .78em; font-weight: 700; }
.tr-resume { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin: 8px 0 4px; font-size: 11px; color: #92400e; }
.trr { white-space: nowrap; }
.trr b { font-size: 13px; font-weight: 800; }
.trr-bar { display: flex; align-items: center; gap: 7px; }
.trrb { width: 110px; height: 7px; background: #fde68a; border-radius: 999px; overflow: hidden; }
.trrf { display: block; height: 100%; background: #b45309; border-radius: 999px; transition: width .3s ease; }
.trr.ok { color: #15803d; font-weight: 800; }
.trr.ko { color: #b91c1c; font-weight: 800; }
.t-prod { line-height: 1.2; }
.t-code { display: block; font-weight: 700; }
.t-desig { display: block; font-size: 10px; color: #a16207; max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.t-etape { font-size: 11px; }
.t-age { font-weight: 700; }
.t-age.warn { color: #b45309; }
.t-age.ko { color: #b91c1c; }
.triage-row.pret { background: rgba(34, 197, 94, .09); }
.triage-row.vieux td:first-child { box-shadow: inset 3px 0 0 #dc2626; }
.tp-pct.full { color: #15803d; }
.t-act { white-space: nowrap; }
.tq-save.dirty { background: #b45309; color: #fff; border: 0; border-radius: 7px; padding: 3px 10px; font-size: 11px; font-weight: 800; cursor: pointer; }
.tq-save.dirty:hover { background: #92400e; }
.tq-clore { background: #dcfce7; color: #15803d; border: 1px solid #86efac; border-radius: 7px; padding: 3px 10px; font-size: 11px; font-weight: 800; cursor: pointer; }
.tq-clore:hover { background: #bbf7d0; }
.tq-ok { color: #86efac; font-weight: 800; font-size: 13px; }
.triage-vide { font-size: 12px; color: #92400e; margin: 0; }
/* Historique des triages */
.histo-box { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px 14px; margin: 14px 0 18px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.histo-h { margin: 0; font-size: 14px; font-weight: 800; color: #0f172a; }
.histo-res { font-size: 11px; font-weight: 700; color: #64748b; white-space: nowrap; }
.histo-act { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
.histo-an { font-size: 11px; font-weight: 700; padding: 2px 6px; border: 1px solid #e2e8f0; border-radius: 7px; background: #fff; color: #334155; }
.histo-bascule { border: 1px solid #c7d2fe; background: #eef2ff; color: #4338ca; border-radius: 999px; padding: 3px 12px; font: inherit; font-size: 11px; font-weight: 800; cursor: pointer; white-space: nowrap; }
.histo-bascule:hover { background: #e0e7ff; }
.synth-tbl .strong { font-weight: 800; }
.synth-tbl .ko { color: #b91c1c; font-weight: 800; }
.synth-rec { margin-left: 4px; font-size: 11px; color: #b45309; }
.histo-tbl { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 10px; }
.histo-tbl th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .02em; color: #94a3b8; font-weight: 800; padding: 4px 7px; border-bottom: 1px solid #e2e8f0; }
.histo-tbl td { padding: 4px 7px; border-bottom: 1px solid #f1f5f9; color: #1e293b; white-space: nowrap; }
.histo-tbl .tnum { text-align: right; }
.histo-tbl .strong { font-weight: 700; }
.hdesig { color: #94a3b8; }
.hpct { font-size: 10px; color: #94a3b8; font-weight: 600; }
.hpct.plein { color: #15803d; font-weight: 800; }
.he-in, .he-num { font: inherit; font-size: 11px; padding: 2px 5px; border: 1px solid #cbd5e1; border-radius: 6px; background: #fff; color: #1b2733; }
.he-num { width: 78px; text-align: right; }
.he-in { width: 122px; }
.he-act { white-space: nowrap; text-align: right; }
.he-mod { border: 0; background: none; cursor: pointer; font-size: 13px; opacity: .55; }
.he-mod:hover { opacity: 1; }
.he-ok { background: #0f766e; color: #fff; border: 0; border-radius: 6px; padding: 2px 9px; font: inherit; font-size: 11px; font-weight: 700; cursor: pointer; }
.he-no { background: #fff; color: #64748b; border: 1px solid #e2e8f0; border-radius: 6px; padding: 2px 9px; font: inherit; font-size: 11px; font-weight: 700; cursor: pointer; margin-left: 4px; }
.he-msg { font-size: 11px; font-weight: 700; color: #0f766e; }
.est-col { color: #6d28d9; font-weight: 700; }
.est-long { color: #b91c1c; font-weight: 800; }
.est-court { color: #15803d; font-weight: 800; }
.est-base { font-size: 10.5px; font-weight: 700; color: #6d28d9; white-space: nowrap; }
.histo-row { cursor: pointer; transition: background .12s; }
.histo-row:hover, .histo-row.ouvert { background: #f8fafc; }
.histo-detail > td { background: #f8fafc; padding: 8px 10px; }
.hd-liste { display: flex; flex-wrap: wrap; gap: 6px; }
.hd-sac { display: flex; align-items: center; gap: 8px; background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 4px 9px; font-size: 11px; }
.hd-num { font-weight: 800; color: #15803d; }
.hd-qui { color: #475569; font-weight: 600; }
.hd-quand { color: #94a3b8; }
.hd-vide { margin: 0; font-size: 11px; color: #94a3b8; font-style: italic; }
.triage-vide code { background: #fde68a; padding: 1px 5px; border-radius: 4px; font-size: 11px; }

/* ============================================================= *
 * Refonte moderne — couche de surcharge (cohérence cyan)
 * ============================================================= */
.de-page :deep(h1) { font-size: 20px !important; }
.card, .kpi { border-color: #e0edf1 !important; border-radius: 13px !important; box-shadow: 0 1px 3px rgba(8,145,178,.05) !important; }
.kpi-val { color: #0891b2 !important; }
.atelier-titre { color: #0e7490 !important; font-weight: 800 !important; letter-spacing: -.01em; border-left: 3px solid #06b6d4; padding-left: 8px; }
.q-title, .card-title { color: #0e7490 !important; font-weight: 800 !important; letter-spacing: -.01em; }
.q-title { border-left: 3px solid #22d3ee; padding-left: 7px; }

/* Bloc atelier / équipement */
.atelier { border-color: #e0edf1 !important; border-radius: 13px !important; }
.eq-head { border-bottom-color: #e6f4f7 !important; }
.eq-ic { color: #0891b2 !important; background: #ecfeff !important; }
.phase-card { border-color: #e6f4f7 !important; border-radius: 11px !important; }

/* Tableaux */
.grid th { color: #0891b2 !important; background: #ecfeff !important; }
.lot-row:hover td, .lot-row:hover { background: #f2fdff; }

/* Onglets */
.de-tabs button.on { color: #0891b2 !important; background: #ecfeff !important; box-shadow: inset 0 -2px 0 #06b6d4; }

/* Badges / puces */
.phase-badge { background: #ecfeff !important; color: #0e7490 !important; border-color: #a5f0fc !important; }
.attente { color: #0891b2; }

/* Champs / focus */
select:focus, input:focus { outline: none !important; border-color: #06b6d4 !important; box-shadow: 0 0 0 3px rgba(6,182,212,.12) !important; }


/* Développements : KPI auto-fit + filtres + graphe de charge + urgence */
.kpi-grid.k3 { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)) !important; }
.searchbar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.zone-filtre { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.zone-lbl { font-size: 12px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: .03em; }
.zone-chip { border: 1px solid #cbd5e1; background: #fff; color: #475569; border-radius: 20px; padding: 5px 12px; font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap; }
.zone-chip:hover { border-color: #0891b2; }
.zone-chip.on { background: #ecfeff; border-color: #0891b2; color: #0e7490; }
/* Barre de filtre par site de fabrication (réplique du style de la page Production par atelier) */
.pk-sites { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 5px 8px; }
.pk-sites-lbl { font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .05em; color: #64748b; margin-right: 2px; }
.pk-sbtn { font: inherit; font-size: 12px; font-weight: 700; padding: 4px 10px; border: 1.5px solid; border-radius: 7px; background: #fff; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.pk-sbtn:hover:not(.on) { background: #f8fafc; }
.zone-reset { border: 0; background: transparent; color: #0891b2; font-size: 12px; font-weight: 700; cursor: pointer; text-decoration: underline; }
.filtre-chk { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: #475569; cursor: pointer; white-space: nowrap; padding: 4px 10px; border: 1px solid #e2e8f0; border-radius: 20px; background: #fff; }
.filtre-chk input { accent-color: #0891b2; width: 15px; height: 15px; }

/* Tuile KPI à valeur texte (ex. atelier le plus chargé) : police réduite */
.kpi-val.kpi-val-sm { font-size: 12px !important; line-height: 1.2; word-break: break-word; }
.de-page { zoom: 0.8; }

/* ================= Adaptation mobile / iPhone ================= */
/* Le grand tableau « Détail par atelier » défile latéralement au lieu de déborder la page. */
.qtbl-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }
.qtbl-wrap .qual-tbl { min-width: 720px; }

@media (max-width: 480px) {
  /* Taille réelle sur mobile (le zoom 0.8 rendait le texte illisible sur iPhone) */
  .de-page { zoom: 1; }
  .qual-box { padding: 11px 10px; margin-bottom: 12px; }
  .qual-h { font-size: 14px; margin-bottom: 10px; }
  .qual-sub { font-size: 11px; }

  /* Recherche et filtres sur toute la largeur, empilés */
  .searchbar { gap: 8px; }
  .searchbar input[type=text] { flex: 1 1 100%; min-width: 0; width: 100%; max-width: none; font-size: 13px; padding: 8px 11px; }
  .filtre-chk { font-size: 12px; }
  .zone-filtre { flex-wrap: wrap; }

  /* Grilles de tuiles et de cartes en une colonne */
  .prodq-kpis { grid-template-columns: 1fr; }
  .qual-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
  .tj-today { grid-template-columns: 1fr; }
  .file-board { grid-template-columns: 1fr; }
  .eq-grid { grid-template-columns: 1fr; }

  /* Tableau « Détail par atelier » → fiches empilées (une carte par atelier) */
  .qtbl-wrap { overflow-x: visible; border: 0; }
  .qtbl-wrap .qual-tbl { min-width: 0; display: block; font-size: 13px; }
  /* NB : combinateurs enfant direct (>) pour ne PAS toucher les sous-tableaux .qd-tbl imbriqués */
  .qual-tbl > thead { display: none; }
  .qual-tbl > tbody, .qual-tbl > tfoot { display: block; }

  /* chaque ligne atelier (et la ligne Total) = une carte ; les lignes de détail restent pleine largeur */
  .qual-tbl > tbody > tr:not(.q-detail), .qual-tbl > tfoot > tr.q-tot { display: block; background: #fff; border: 1px solid #e2e8f0; border-radius: 11px; padding: 10px 13px; margin-bottom: 10px; }
  .qual-tbl > tfoot > tr.q-tot { background: #f8fafc; border-color: #cbd5e1; }
  .qual-tbl > tbody > tr.q-row-open { border-color: #67e8f9; box-shadow: 0 0 0 3px #cffafe; }

  /* cellules : libellé de colonne à gauche, valeur à droite */
  .qual-tbl > tbody > tr:not(.q-detail) > td, .qual-tbl > tfoot > tr.q-tot > td { display: flex; align-items: baseline; gap: 6px; padding: 4px 0; border: 0 !important; text-align: right; white-space: normal; }
  .qual-tbl > tbody > tr:not(.q-detail) > td::before, .qual-tbl > tfoot > tr.q-tot > td::before { content: attr(data-label); flex: 0 0 auto; margin-right: auto; text-align: left; font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: .02em; }
  /* en-tête de carte = nom de l'atelier */
  .qual-tbl > tbody > tr:not(.q-detail) > td.q-at, .qual-tbl > tfoot > tr.q-tot > td.q-at { display: flex; justify-content: flex-start; align-items: center; gap: 6px; font-size: 15px; font-weight: 800; color: #0f172a; padding: 0 0 8px; margin-bottom: 6px; border-bottom: 1px solid #f1f5f9 !important; }
  .qual-tbl > tbody > tr:not(.q-detail) > td.q-at::before, .qual-tbl > tfoot > tr.q-tot > td.q-at::before { content: none; }
  /* cellule charge (barre) : libellé au-dessus, barre + valeur dessous */
  .qual-tbl > tbody > tr:not(.q-detail) > td[data-label="Charge"] { flex-direction: column; align-items: stretch; text-align: left; }
  .qual-tbl > tbody > tr:not(.q-detail) > td[data-label="Charge"] .q-charge { margin-top: 4px; }

  /* lignes de détail (lots / déviations) : bloc pleine largeur */
  .qual-tbl > tbody > tr.q-detail, .qual-tbl > tfoot > tr.q-detail { display: block; margin: -2px 0 12px; }
  .qual-tbl > tbody > tr.q-detail > td, .qual-tbl > tfoot > tr.q-detail > td { display: block; padding: 0; border: 0; }
  .qd-head { font-size: 12.5px; }

  /* sous-tableau des lots → une fiche complète par lot (tout visible, rien de coupé) */
  .qd-tbl { display: block; min-width: 0 !important; width: 100%; }
  .qd-tbl > thead { display: none; }
  .qd-tbl > tbody { display: block; }
  .qd-tbl > tbody > tr { display: block; background: #fff; border: 1px solid #bae6fd; border-radius: 10px; padding: 7px 11px 8px; margin-bottom: 8px; }
  .qd-tbl > tbody > tr > td { display: flex; align-items: baseline; gap: 10px; padding: 2px 0 !important; border: 0 !important; text-align: right; white-space: normal; word-break: break-word; }
  .qd-tbl > tbody > tr > td::before { content: attr(data-label); flex: 0 0 auto; margin-right: auto; text-align: left; font-size: 10px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: .02em; }
  /* N° lot = en-tête de la fiche (sans libellé) */
  .qd-tbl > tbody > tr > td.qd-lot { font-size: 13.5px; font-weight: 800; color: #0f172a; padding-bottom: 6px !important; margin-bottom: 4px; border-bottom: 1px solid #f1f5f9 !important; }
  .qd-tbl > tbody > tr > td.qd-lot::before { content: none; }
  /* équipement : code / état / nom empilés à droite */
  .qd-tbl > tbody > tr > td.qd-eq { flex-direction: column; align-items: flex-end; }
  .qd-tbl > tbody > tr > td.qd-eq::before { align-self: flex-start; }
  .qd-tbl .qd-empty { display: block; text-align: center; color: #94a3b8; padding: 10px 0; }

  /* En-tête de page : l'année passe sous le titre si besoin */
  .annee-sel { font-size: 12px; }
}
</style>
