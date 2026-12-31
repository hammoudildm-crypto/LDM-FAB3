<script setup>
import { ref, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'
import MiniChart from '../components/MiniChart.vue'
import { ICONS, TINTS } from '../icons.js'

const anneeCourante = new Date().getFullYear()
const moisCourant = new Date().getMonth()   // 0-11
function joursOuvresEntre(d1, d2) { let n = 0; const d = new Date(d1); d.setHours(0, 0, 0, 0); while (d <= d2) { const wd = d.getDay(); if (wd !== 0 && wd !== 6) n++; d.setDate(d.getDate() + 1) } return n }
const joursEcoules = Math.max(1, joursOuvresEntre(new Date(new Date().getFullYear(), 0, 1), new Date()))
const joursRestants = Math.max(1, joursOuvresEntre(new Date(), new Date(new Date().getFullYear(), 11, 31)))

// --- Régime de travail par équipement (défini sur Suivi de capacité, stocké localement) ---
const equipements = ref([])
let regimeEquip = {}, reqEquip = {}
try { regimeEquip = JSON.parse(localStorage.getItem('sc_reg_equip') || '{}') } catch (e) { /* ignore */ }
try { reqEquip = JSON.parse(localStorage.getItem('sc_req_we') || '{}') } catch (e) { /* ignore */ }
// Suivi de capacité enregistre le régime sous la clé du GROUPE (nom de base en minuscules :
// « Granulation COMASA » -> "comasa"), pas sous l'id de l'équipement. Même normalisation ici.
const PREFIXE_OP = /^(granulation|s[ée]chage|s[ée]choir|m[ée]lange|pes[ée]e|compression|remplissage|encapsulation|pelliculage|enrobage|conditionnement)\s+(?!et\s)/i
function baseNom(nom) {
  const n = String(nom || '').trim().replace(PREFIXE_OP, '')
  return n.replace(/\s+(\d{1,2})\s*$/, (m, d) => (Number(d) <= 20 ? '' : m)).trim()
}
function cleRegime(e) { const n = e.nom || e.code || ''; return (baseNom(n) || String(n)).toLowerCase().trim() }
function regimeDe(e) { return regimeEquip[cleRegime(e)] || regimeEquip[e.id] || '' }
function reqWeDe(e) { return !!(reqEquip[cleRegime(e)] || reqEquip[e.id]) }
function phaseDeType(type) {
  const t = (type || '').toLowerCase()
  if (/pes[ée]|balance|bascule/.test(t)) return 'pesee'
  if (/granul/.test(t)) return 'granulation'
  if (/s[ée]ch/.test(t)) return 'sechage'
  if (/mélang|melang/.test(t)) return 'melange'
  if (/gélule|gelule|remplis|encapsul|capsul/.test(t)) return 'remplissage'
  if (/compress|presse|compri/.test(t)) return 'compression'
  if (/pellicul|enrob|coat|dragé|drage/.test(t)) return 'pelliculage'
  if (/condition|blister|thermoform|uhlmann|integra|marchesini|emball|étui|etui|fardel|encart|mise en bo/.test(t)) return 'conditionnement'
  return null
}
const PHASE_TO_KEYS = {
  'Pesée': ['pesee'], 'Granulation et Séchage': ['granulation', 'sechage'], 'Mélange': ['melange'],
  'Compression': ['compression'], 'Remplissage Gélules': ['remplissage'], 'Pelliculage': ['pelliculage'],
  'Livraison Vrac': [], 'Conditionnement': ['conditionnement']
}
// Régime effectif d'une phase = le meilleur régime parmi ses équipements
function regimePhase(ph) {
  const keys = PHASE_TO_KEYS[ph] || []
  if (!keys.length) return { postes: 3, we: false, reg4: false }
  let maxPostes = 0, we = false, reg4 = false, found = false
  for (const e of equipements.value) {
    const k = phaseDeType(e.type) || phaseDeType(e.nom) || phaseDeType(e.code)
    if (!k || !keys.includes(k)) continue
    found = true
    const r = regimeDe(e)
    let postes = 3
    if (r === '4') { postes = 3; we = true; reg4 = true }   // 4×8 = 24/7, week-end plein
    else if (r) postes = Number(r)
    if (reqWeDe(e)) we = true                               // réquisition WE = 2×8 le samedi/dimanche
    if (postes > maxPostes) maxPostes = postes
  }
  return found ? { postes: maxPostes || 3, we, reg4 } : { postes: 3, we: false, reg4: false }
}
// Jours ouvrés selon le régime : 4×8 -> week-end compté 1 j ; réquisition WE -> au prorata (2 postes / n)
function joursOuvresRegime(reg, d1, d2) {
  const facteurWE = reg.reg4 ? 1 : (reg.we ? Math.min(1, 2 / (reg.postes || 3)) : 0)
  let n = 0; const d = new Date(d1); d.setHours(0, 0, 0, 0)
  while (d <= d2) { const wd = d.getDay(); n += (wd === 0 || wd === 6) ? facteurWE : 1; d.setDate(d.getDate() + 1) }
  return n
}
function labelRegime(reg) {
  if (reg.reg4) return '4×8 · 24/7'
  const base = reg.postes >= 3 ? '3×8' : (reg.postes === 2 ? '2×8' : '1×8')
  return reg.we ? base + ' + WE' : base
}
const ANNEES = []
for (let a = anneeCourante - 4; a <= anneeCourante + 1; a++) ANNEES.push(a)
const anneeSel = ref(anneeCourante)

// Ateliers de fabrication (phases) + Conditionnement en dernière ligne
const PHASES = ['Pesée', 'Granulation et Séchage', 'Mélange', 'Compression', 'Remplissage Gélules', 'Pelliculage', 'Livraison Vrac', 'Conditionnement']
const MOIS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc']
const MOIS_LONG = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre']
const moisActuelIdx = computed(() => anneeSel.value === anneeCourante ? new Date().getMonth() : -1)

const phases = ref([])
const conds = ref([])
const hist = ref([])
const ofs = ref([])
const histLots = ref([])   // historique des lots par phase (TDB importé)
const planRows = ref([])    // PDP : quantités planifiées par produit et mois
const produitsMap = ref({}) // code_pf -> { taille, pcsu, forme } pour boîtes & CA
const hormonalParCode = ref({}) // code_pf -> true si produit du périmètre hormonal
const erreur = ref('')
const chargement = ref(true)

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
  erreur.value = ''
  chargement.value = true
  const rp = await fetchAllPaged(() => supabase.from('suivi_phases')
    .select('ordre_id, phase, statut, date_phase').eq('actif', true))
  if (rp.error) { erreur.value = rp.error.message; chargement.value = false; return }
  phases.value = rp.data || []
  const rc = await fetchAllPaged(() => supabase.from('conditionnement')
    .select('ordre_id, date_conditionnement, date_fin').eq('actif', true))
  if (!rc.error) conds.value = rc.data || []
  const rh = await fetchAllPaged(() => supabase.from('production_historique').select('annee, mois, etape, nb_lots'))
  if (!rh.error) hist.value = rh.data || []
  let ro = await fetchAllPaged(() => supabase.from('ordres_fabrication').select('id, numero_lot, date_fin_fabrication, boites_fabriquees, quantite_theorique, produits(code_pf, designation, taille_lot, pcsu, forme, site, donneurs_ordre(nom, code))').eq('actif', true))
  if (ro.error && /site|donneur/i.test(ro.error.message || '')) ro = await fetchAllPaged(() => supabase.from('ordres_fabrication').select('id, numero_lot, date_fin_fabrication, boites_fabriquees, quantite_theorique, produits(code_pf, designation, taille_lot, pcsu, forme, donneurs_ordre(nom, code))').eq('actif', true))
  if (ro.error && /donneur/i.test(ro.error.message || '')) ro = await fetchAllPaged(() => supabase.from('ordres_fabrication').select('id, numero_lot, date_fin_fabrication, boites_fabriquees, quantite_theorique, produits(code_pf, designation, taille_lot, pcsu, forme)').eq('actif', true))
  if (!ro.error) ofs.value = ro.data || []
  const rhl = await fetchAllPaged(() => supabase.from('historique_lots_phases')
    .select('numero_lot, code_pf, designation, phase, date_fin'))
  if (!rhl.error) histLots.value = rhl.data || []
  // Historique réalisé embarqué (journal « SUIVI PAR ATELIER » 2022→2025) — fusionné à l'historique en base.
  // Les boîtes/CA et le partenaire sont calculés ensuite via l'identification en cours (produits actuels).
  try {
    const rj = await fetch(`${import.meta.env.BASE_URL}historique_realise.json`, { cache: 'force-cache' })
    if (rj.ok) {
      const j = await rj.json(), ph = j.p || [], dm = j.d || {}
      const vus = new Set(histLots.value.map(h => (h.numero_lot || '') + '|' + (h.phase || '')))
      const add = []
      for (const a of (j.r || [])) {
        const phase = ph[a[2]] || '', k = String(a[0]) + '|' + phase
        if (!phase || vus.has(k)) continue
        vus.add(k)
        add.push({ numero_lot: String(a[0]), code_pf: a[1], designation: dm[a[1]] || '', phase, date_fin: a[3] })
      }
      if (add.length) histLots.value = histLots.value.concat(add)
    }
  } catch (e) { /* asset indisponible : on garde l'historique en base */ }
  let rpd = await fetchAllPaged(() => supabase.from('produits').select('code_pf, taille_lot, pcsu, forme, donneurs_ordre(nom, code)'))
  if (rpd.error && /donneur/i.test(rpd.error.message || '')) rpd = await fetchAllPaged(() => supabase.from('produits').select('code_pf, taille_lot, pcsu, forme'))
  if (!rpd.error) { const m = {}; for (const p of (rpd.data || [])) m[p.code_pf] = { taille: Number(p.taille_lot || 0), pcsu: Number(p.pcsu || 0), forme: p.forme || '', part: p.donneurs_ordre ? p.donneurs_ordre.nom : '' }; produitsMap.value = m }
  // Drapeau hormonal par code produit (tolérant : si la colonne n'existe pas encore)
  const rhm = await supabase.from('produits').select('code_pf, hormonal')
  const hmm = {}
  if (!rhm.error && rhm.data) for (const p of rhm.data) if (p.hormonal) hmm[p.code_pf] = true
  hormonalParCode.value = hmm
  let rpl = await fetchAllPaged(() => supabase.from('plan_production')
    .select('annee, mois, quantite_planifiee, produits(id, gamme, taille_lot, pcsu, forme, code_pf, designation, site, donneurs_ordre(nom))'))
  if (rpl.error && /site|donneur/i.test(rpl.error.message || '')) rpl = await fetchAllPaged(() => supabase.from('plan_production')
    .select('annee, mois, quantite_planifiee, produits(id, gamme, taille_lot, pcsu, forme, code_pf, designation, donneurs_ordre(nom))'))
  if (rpl.error && /donneur/i.test(rpl.error.message || '')) rpl = await fetchAllPaged(() => supabase.from('plan_production')
    .select('annee, mois, quantite_planifiee, produits(id, gamme, taille_lot, pcsu)'))
  if (!rpl.error) planRows.value = rpl.data || []   // table absente -> on reste sur le temps réel
  const req = await fetchAllPaged(() => supabase.from('equipements').select('id, nom, type, code').eq('actif', true))
  if (!req.error) equipements.value = req.data || []
  chargement.value = false
}

// Matrice : { phase -> [12 compteurs] } = nb de LOTS DISTINCTS ayant terminé la phase ce mois-là
// Données LIVE (suivi fabrication) agrégées : étape -> année -> [12 mois]
const liveParAn = computed(() => {
  const m = {}, vus = {}
  const ajouter = (ph, ordreId, d) => {
    if (/^(granulation|s[ée]chage)$/i.test(String(ph).trim())) ph = 'Granulation et Séchage'
    if (!d || ordreId == null || !PHASES.includes(ph)) return
    if (!zoneMatchLive(ordreId) || !partMatchLive(ordreId)) return
    const dt = new Date(d), y = dt.getFullYear(), mo = dt.getMonth()
    if (!m[ph]) m[ph] = {}
    if (!m[ph][y]) m[ph][y] = Array(12).fill(0)
    const cle = ph + '|' + y + '|' + mo
    if (!vus[cle]) vus[cle] = new Set()
    if (!vus[cle].has(ordreId)) { vus[cle].add(ordreId); m[ph][y][mo]++ }
  }
  for (const sp of phases.value) { if (sp.date_phase) ajouter(sp.phase, sp.ordre_id, sp.date_phase) }
  for (const c of conds.value) ajouter('Conditionnement', c.ordre_id, c.date_fin || c.date_conditionnement)
  for (const o of ofs.value) ajouter('Livraison Vrac', o.id, o.date_fin_fabrication)
  return m
})
// Données HISTORIQUE importées (table production_historique)
const histParAn = computed(() => {
  const m = {}
  const norm = (e) => /^(granulation|s[ée]chage)$/i.test(String(e).trim()) ? 'Granulation et Séchage' : e
  for (const r of hist.value) {
    const etape = norm(r.etape)
    if (!m[etape]) m[etape] = {}
    if (!m[etape][r.annee]) m[etape][r.annee] = Array(12).fill(0)
    if (r.mois >= 1 && r.mois <= 12) m[etape][r.annee][r.mois - 1] = Math.max(m[etape][r.annee][r.mois - 1] || 0, r.nb_lots)
  }
  return m
})
// Type d'analyse de la comparaison mensuelle : 'lots' | 'boites' | 'ca'
const metrique = ref('lots')
const metriqueUnite = computed(() => metrique.value === 'ca' ? "chiffre d'affaires (DA)" : (metrique.value === 'boites' ? 'boîtes' : 'lots'))
const METRIQUES = [
  { id: 'lots', label: 'Lots', court: 'lots' },
  { id: 'boites', label: 'Boîtes', court: 'boîtes' },
  { id: 'ca', label: "Chiffre d'affaires", court: 'CA' }
]
// --- Suivi par périmètre / zone (déduit de la forme du produit) ---
const HORMONAUX_KW = ['levothyrox', 'levothyroxine']
const normZ = (s) => (s || '').toString().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
function zoneForme(forme) {
  const f = normZ(forme); if (!f) return 'autre'
  if (/comprim|gelul|sachet|blister/.test(f)) return 'seche'
  if (/pommade|crem|gel/.test(f)) return 'semi'
  if (/seringue|injectable/.test(f)) return 'seringue'
  return 'autre'
}
function estHormonalCD(code, desig) {
  if (code && hormonalParCode.value[code]) return true
  const s = normZ((desig || '') + ' ' + (code || ''))
  return HORMONAUX_KW.some(k => s.includes(k))
}
function zoneCD(forme, code, desig) { const z = zoneForme(forme); return (estHormonalCD(code, desig) && z === 'seche') ? 'seche_hormonale' : z }
// Variante site (seche / semi / hormonal / otc) à partir des 3 champs forme/code/désignation,
// pour les cas où on n'a pas l'objet produit complet (p.site utilisé en priorité quand présent).
function siteFromCFD(forme, code, desig, siteOverride) {
  if (typeof siteOverride === 'string' && siteOverride) return siteOverride
  const c = String(code || '').toUpperCase()
  const f = String(forme || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const d = String(desig || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  if (/^OTC/.test(c) || /\botc\b/.test(d)) return 'otc'
  if (/^HOR/.test(c) || /hormon|oestradiol|progesteron|estrogen|contracept/.test(d)) return 'hormonal'
  if (/comprime|gelule|capsule|poudre|sachet|granule|effervescent/.test(f)) return 'seche'
  if (/creme|\bgel\b|pommade|lotion|onguent|baume|pate/.test(f)) return 'semi'
  return 'seche'
}
// Filtrage des données qui alimentent les graphes : utilise la sélection Sites (sitesKpi).
// Aucun site sélectionné = pas de filtre. Compatibilité : les anciens appels à zoneMatchLive /
// zoneMatchCode continuent de fonctionner (mêmes noms, nouvelle sémantique).
function zoneMatchLive(ordreId) {
  const sel = sitesKpi.value; if (!sel.size) return true
  const o = ofById.value[ordreId]; const p = o && o.produits; if (!p) return false
  return sel.has(siteFromCFD(p.forme, p.code_pf, p.designation, p.site))
}
function zoneMatchCode(code, desig) {
  const sel = sitesKpi.value; if (!sel.size) return true
  const pm = produitsMap.value[code]
  return sel.has(siteFromCFD(pm ? pm.forme : '', code, desig))
}
// --- Filtre par partenaire (donneur d'ordre), sélection unique ---
const partSel = ref('')
function partMatchLive(ordreId) { if (!partSel.value) return true; const v = ofValMap.value[ordreId]; return !!v && v.part === partSel.value }
function partMatchCode(code) { if (!partSel.value) return true; const pm = produitsMap.value[code]; return !!pm && (pm.part || '') === partSel.value }
const partenairesDispo = computed(() => {
  const s = new Set()
  for (const o of ofs.value) { const p = o.produits; if (p && p.donneurs_ordre && p.donneurs_ordre.nom) s.add(p.donneurs_ordre.nom) }
  for (const h of histLots.value) { const pm = produitsMap.value[h.code_pf]; if (pm && pm.part) s.add(pm.part) }
  return [...s].sort((a, b) => a.localeCompare(b))
})
const ofValMap = computed(() => { const m = {}; for (const o of ofs.value) { const p = o.produits || {}; m[o.id] = { taille: Number(p.taille_lot || 0), pcsu: Number(p.pcsu || 0), zone: zoneCD(p.forme, p.code_pf, p.designation), part: p.donneurs_ordre ? p.donneurs_ordre.nom : '' } } return m })
// Matrices BOÎTES & CA en temps réel (suivi + conditionnement + OF), valeur = taille_lot (boîtes) / taille_lot × pcsu (CA)
const liveValParAn = computed(() => {
  const boites = {}, ca = {}, vus = {}
  const add = (ph, ordreId, d) => {
    if (/^(granulation|s[ée]chage)$/i.test(String(ph).trim())) ph = 'Granulation et Séchage'
    if (!d || ordreId == null || !PHASES.includes(ph)) return
    if (!zoneMatchLive(ordreId) || !partMatchLive(ordreId)) return
    const v = ofValMap.value[ordreId]; if (!v) return
    const dt = new Date(d); if (isNaN(dt)) return
    const y = dt.getFullYear(), mo = dt.getMonth(), cle = ph + '|' + y + '|' + mo
    if (!vus[cle]) vus[cle] = new Set()
    if (vus[cle].has(ordreId)) return
    vus[cle].add(ordreId)
    if (!boites[ph]) boites[ph] = {}; if (!boites[ph][y]) boites[ph][y] = Array(12).fill(0); boites[ph][y][mo] += v.taille
    if (!ca[ph]) ca[ph] = {}; if (!ca[ph][y]) ca[ph][y] = Array(12).fill(0); ca[ph][y][mo] += v.taille * v.pcsu
  }
  for (const sp of phases.value) if (sp.date_phase) add(sp.phase, sp.ordre_id, sp.date_phase)
  for (const c of conds.value) add('Conditionnement', c.ordre_id, c.date_fin || c.date_conditionnement)
  for (const o of ofs.value) add('Livraison Vrac', o.id, o.date_fin_fabrication)
  return { boites, ca }
})
// Matrices BOÎTES & CA historiques (historique_lots_phases a le code_pf -> produit)
const histValParAn = computed(() => {
  const boites = {}, ca = {}, vus = {}
  for (const h of histLots.value) {
    let ph = h.phase; if (/^(granulation|s[ée]chage)$/i.test(String(ph).trim())) ph = 'Granulation et Séchage'
    if (!h.date_fin || !PHASES.includes(ph)) continue
    if (!zoneMatchCode(h.code_pf, h.designation) || !partMatchCode(h.code_pf)) continue
    const prod = produitsMap.value[h.code_pf]; if (!prod) continue
    const dt = new Date(h.date_fin); if (isNaN(dt)) continue
    const y = dt.getFullYear(), mo = dt.getMonth(), cle = ph + '|' + y + '|' + mo, key = h.numero_lot || h.code_pf
    if (!vus[cle]) vus[cle] = new Set()
    if (vus[cle].has(key)) continue
    vus[cle].add(key)
    if (!boites[ph]) boites[ph] = {}; if (!boites[ph][y]) boites[ph][y] = Array(12).fill(0); boites[ph][y][mo] += prod.taille
    if (!ca[ph]) ca[ph] = {}; if (!ca[ph][y]) ca[ph][y] = Array(12).fill(0); ca[ph][y][mo] += prod.taille * prod.pcsu
  }
  return { boites, ca }
})
// Lots par mois depuis l'historique par lot (filtrable par zone), utilisé quand un périmètre est actif
const histLotsParAn = computed(() => {
  const m = {}, vus = {}
  for (const h of histLots.value) {
    let ph = h.phase; if (/^(granulation|s[ée]chage)$/i.test(String(ph).trim())) ph = 'Granulation et Séchage'
    if (!h.date_fin || !PHASES.includes(ph)) continue
    if (!zoneMatchCode(h.code_pf, h.designation) || !partMatchCode(h.code_pf)) continue
    const dt = new Date(h.date_fin); if (isNaN(dt)) continue
    const y = dt.getFullYear(), mo = dt.getMonth(), cle = ph + '|' + y + '|' + mo, key = h.numero_lot || h.code_pf
    if (!m[ph]) m[ph] = {}; if (!m[ph][y]) m[ph][y] = Array(12).fill(0)
    if (!vus[cle]) vus[cle] = new Set()
    if (!vus[cle].has(key)) { vus[cle].add(key); m[ph][y][mo]++ }
  }
  return m
})
// Valeurs mensuelles d'une étape pour une année : historique si année passée, sinon temps réel
function valeurs(stage, year, metric) {
  metric = metric || 'lots'
  let hSrc, lSrc
  if (metric === 'boites') { hSrc = histValParAn.value.boites; lSrc = liveValParAn.value.boites }
  else if (metric === 'ca') { hSrc = histValParAn.value.ca; lSrc = liveValParAn.value.ca }
  else {
    // 'lots' : priorité au détail au lot réel (historique_lots_phases) s'il existe pour ce stage/année,
    // sinon compteurs agrégés (production_historique). Le détail permet la ventilation zone/partenaire.
    const lot = histLotsParAn.value
    const dispo = !!(lot[stage] && lot[stage][year] && lot[stage][year].some(v => v > 0))
    hSrc = (dispo || sitesKpi.value.size || partSel.value) ? lot : histParAn.value
    lSrc = liveParAn.value
  }
  let h = (hSrc[stage] && hSrc[stage][year]) ? hSrc[stage][year] : null
  const l = (lSrc[stage] && lSrc[stage][year]) ? lSrc[stage][year] : null
  // Repli années passées : l'historique « lots » importé est agrégé (production_historique) et n'a pas
  // le détail au lot ventilable par site/partenaire. Si un filtre vide une année passée, on réaffiche
  // l'historique global pour ne pas masquer la tendance pluriannuelle.
  if (metric === 'lots' && (sitesKpi.value.size || partSel.value) && year < anneeCourante && (!h || !h.some(v => v > 0))) {
    const agg = (histParAn.value[stage] && histParAn.value[stage][year]) ? histParAn.value[stage][year] : null
    if (agg && agg.some(v => v > 0)) h = agg
  }
  if (year < anneeCourante) return h || Array(12).fill(0)                 // années passées : historique importé
  const hh = h || Array(12).fill(0), ll = l || Array(12).fill(0)
  return hh.map((v, i) => v > 0 ? v : ll[i])                              // année en cours : historique à ce jour, sinon temps réel
}
const matrice = computed(() => {
  const m = {}
  for (const ph of PHASES) m[ph] = valeurs(ph, anneeSel.value)
  return m
})

function totalLigne(ph) { return (matrice.value[ph] || []).reduce((s, x) => s + x, 0) }
const totalColonne = computed(() => {
  const t = Array(12).fill(0)
  for (const ph of PHASES) for (let i = 0; i < 12; i++) t[i] += matrice.value[ph][i]
  return t
})
const grandTotal = computed(() => totalColonne.value.reduce((s, x) => s + x, 0))
const maxCellule = computed(() => {
  let mx = 0
  for (const ph of PHASES) for (const n of matrice.value[ph]) if (n > mx) mx = n
  return mx
})
function intensite(n) {
  if (!n || !maxCellule.value) return 0
  return n / maxCellule.value
}

// KPIs
const atelierTop = computed(() => {
  let best = null, mx = -1
  for (const ph of PHASES) { const t = totalLigne(ph); if (t > mx) { mx = t; best = ph } }
  return mx > 0 ? { nom: best, n: mx } : null
})
const moisTop = computed(() => {
  let best = -1, mx = -1
  totalColonne.value.forEach((n, i) => { if (n > mx) { mx = n; best = i } })
  return mx > 0 ? { nom: MOIS_LONG[best], n: mx } : null
})

// --- Comparaison multi-années : une courbe par année, par atelier ---
const ANNEES_COMP = []
for (let a = anneeCourante - 3; a <= anneeCourante; a++) ANNEES_COMP.push(a)
const COULEURS_ANNEES = ['#cbd5e1', '#60a5fa', '#2dd4bf', '#0f766e']
const matriceMultiAn = computed(() => {
  const m = {}
  for (const ph of PHASES) { m[ph] = {}; for (const y of ANNEES_COMP) m[ph][y] = valeurs(ph, y) }
  return m
})
// Même matrice, mais selon le type d'analyse choisi (lots / boîtes / CA) — pilote le graphe « Comparaison mensuelle par atelier »
const matriceChart = computed(() => {
  if (metrique.value === 'lots') return matriceMultiAn.value
  const m = {}
  for (const ph of PHASES) { m[ph] = {}; for (const y of ANNEES_COMP) m[ph][y] = valeurs(ph, y, metrique.value) }
  return m
})
function seriesAtelier(ph) {
  return ANNEES_COMP.map((y, i) => ({ label: String(y), color: COULEURS_ANNEES[i] || '#0f766e', data: matriceMultiAn.value[ph][y] }))
}
function totalAtelierAnnee(ph, y) { return ((matriceChart.value[ph] || {})[y] || []).reduce((s, x) => s + x, 0) }

// --- COMPARAISON YTD (cumul à date) -------------------------------
// Un total annuel complet ne se compare pas à une année en cours. Chaque année est
// donc cumulée sur la MÊME fenêtre : janvier au mois en cours inclus.
const moisYtd = moisCourant + 1
function ytd(ph, y) {
  const data = (matriceChart.value[ph] || {})[y] || []
  let t = 0
  for (let m = 0; m < moisYtd; m++) t += Number(data[m]) || 0
  return t
}
const ytdTable = computed(() => {
  const lignes = PHASES.map(ph => {
    const par = {}
    for (const y of ANNEES_COMP) par[y] = ytd(ph, y)
    const cur = par[anneeCourante] || 0, prec = par[anneeCourante - 1] || 0
    return { ph, par, cur, prec, pct: prec > 0 ? Math.round((cur / prec - 1) * 1000) / 10 : null }
  })
  const tot = { ph: 'Total', par: {} }
  for (const y of ANNEES_COMP) tot.par[y] = lignes.reduce((t, l) => t + l.par[y], 0)
  tot.cur = tot.par[anneeCourante] || 0; tot.prec = tot.par[anneeCourante - 1] || 0
  tot.pct = tot.prec > 0 ? Math.round((tot.cur / tot.prec - 1) * 1000) / 10 : null
  // Moyenne des années passées : repère plus stable qu'une seule année de référence
  const passees = ANNEES_COMP.filter(y => y < anneeCourante)
  for (const l of [...lignes, tot]) {
    const v = passees.map(y => l.par[y]).filter(x => x > 0)
    l.moy = v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null
    l.pctMoy = l.moy ? Math.round((l.cur / l.moy - 1) * 1000) / 10 : null
  }
  return { lignes, tot }
})

// --- PRÉVISIONNEL DE FIN D'ANNÉE ---------------------------------
// Méthode : réalisé des mois clôturés, rapporté à l'année entière via le
// profil saisonnier moyen des années passées. Repli linéaire si pas d'historique.
function profilSaisonnier(ph) {
  const prof = Array(12).fill(0); let n = 0
  for (const y of ANNEES_COMP) {
    if (y >= anneeCourante) continue                    // années passées complètes
    const data = matriceMultiAn.value[ph][y]
    const tot = data.reduce((s, x) => s + x, 0)
    if (tot <= 0) continue
    for (let m = 0; m < 12; m++) prof[m] += data[m] / tot
    n++
  }
  return n ? prof.map(x => x / n) : null
}
// Plan (PDP) converti en LOTS par atelier : boîtes planifiées / taille de lot,
// réparties selon la gamme du produit (Vrac & Conditionnement = tous les produits).
const planParAtelier = computed(() => {
  const res = {}
  for (const ph of PHASES) res[ph] = 0
  const parProduit = {}
  for (const r of planRows.value) {
    if (Number(r.annee) !== anneeCourante) continue
    const pr = r.produits
    if (!pr || !pr.id) continue
    if (partSel.value && (!pr.donneurs_ordre || pr.donneurs_ordre.nom !== partSel.value)) continue
    if (!parProduit[pr.id]) parProduit[pr.id] = { boites: 0, gamme: Array.isArray(pr.gamme) ? pr.gamme : [], taille: Number(pr.taille_lot || 0), pcsu: Number(pr.pcsu || 0) }
    parProduit[pr.id].boites += Number(r.quantite_planifiee || 0)
  }
  for (const id in parProduit) {
    const o = parProduit[id]
    if (o.taille <= 0 || o.boites <= 0) continue
    // Contribution du plan selon l'indicateur choisi : lots, boîtes, ou CA (boîtes × prix de cession)
    const contrib = metrique.value === 'boites' ? o.boites : (metrique.value === 'ca' ? o.boites * o.pcsu : o.boites / o.taille)
    const gset = new Set(o.gamme.map(g => String(g).toLowerCase().trim()))
    for (const ph of PHASES) {
      const compte = (ph === 'Livraison Vrac' || ph === 'Conditionnement') ? true : gset.has(ph.toLowerCase())
      if (compte) res[ph] += contrib
    }
  }
  for (const ph of PHASES) res[ph] = Math.round(res[ph])
  return res
})
// Plan (PDP) par atelier ET par mois (même répartition gamme que planParAtelier), année en cours.
const planParAtelierMois = computed(() => {
  const res = {}
  for (const ph of PHASES) res[ph] = Array(12).fill(0)
  const parProduit = {}
  for (const r of planRows.value) {
    if (Number(r.annee) !== anneeCourante) continue
    const pr = r.produits; if (!pr || !pr.id) continue
    if (partSel.value && (!pr.donneurs_ordre || pr.donneurs_ordre.nom !== partSel.value)) continue
    const mi = Number(r.mois) - 1; if (mi < 0 || mi > 11) continue
    if (!parProduit[pr.id]) parProduit[pr.id] = { gamme: Array.isArray(pr.gamme) ? pr.gamme : [], taille: Number(pr.taille_lot || 0), pcsu: Number(pr.pcsu || 0), mois: Array(12).fill(0) }
    parProduit[pr.id].mois[mi] += Number(r.quantite_planifiee || 0)
  }
  for (const id in parProduit) {
    const o = parProduit[id]
    if (o.taille <= 0) continue
    const gset = new Set(o.gamme.map(g => String(g).toLowerCase().trim()))
    for (const ph of PHASES) {
      const compte = (ph === 'Livraison Vrac' || ph === 'Conditionnement') ? true : gset.has(ph.toLowerCase())
      if (!compte) continue
      for (let mi = 0; mi < 12; mi++) {
        const bo = o.mois[mi]; if (bo <= 0) continue
        res[ph][mi] += metrique.value === 'boites' ? bo : (metrique.value === 'ca' ? bo * o.pcsu : bo / o.taille)
      }
    }
  }
  for (const ph of PHASES) res[ph] = res[ph].map(x => Math.round(x))
  return res
})
function projectionAtelier(ph) {
  const data = (matriceChart.value[ph] || {})[anneeCourante] || Array(12).fill(0)
  const mc = moisCourant
  const realiseTotal = data.reduce((s, x) => s + x, 0)      // réalisé (mois courant partiel inclus)
  let realiseClos = 0
  for (let m = 0; m < mc; m++) realiseClos += data[m]        // mois entièrement clôturés
  // A+2 : projection = rythme réalisé/jour ouvré étendu sur les jours ouvrés de l'année selon le régime
  const reg = regimePhase(ph)
  const jEc = Math.max(1, joursOuvresRegime(reg, new Date(anneeCourante, 0, 1), new Date()))
  const jTot = joursOuvresRegime(reg, new Date(anneeCourante, 0, 1), new Date(anneeCourante, 11, 31))
  let methode = 'regime'
  let projTotal = realiseTotal > 0 ? Math.round(realiseTotal / jEc * jTot) : 0
  projTotal = Math.max(projTotal, realiseTotal)  // jamais sous le réalisé
  const totN1 = totalAtelierAnnee(ph, anneeCourante - 1)
  const vsN1 = totN1 > 0 ? Math.round((projTotal / totN1 - 1) * 100) : null
  const plan = planParAtelier.value[ph] || 0
  const pctPlan = plan > 0 ? Math.round((projTotal / plan) * 100) : null
  const reste = plan > 0 ? Math.max(0, plan - realiseTotal) : Math.max(0, projTotal - realiseTotal)
  const moisEcoules = mc + 1
  const moisRestants = Math.max(1, 12 - mc - 1)
  return { ph, realise: realiseTotal, projTotal, reste, methode, vsN1, plan, pctPlan,
    jEc, jTot, regLabel: labelRegime(reg),
    realMens: realiseTotal / moisEcoules, realJour: realiseTotal / jEc,
    resteMens: reste / moisRestants, resteJour: reste / Math.max(1, jTot - jEc) }
}
const projectionsTable = computed(() => {
  return PHASES.map(ph => projectionAtelier(ph))
})
const projTotaux = computed(() => {
  const rows = projectionsTable.value
  const sum = (k) => rows.reduce((s, r) => s + (r[k] || 0), 0)
  const realise = sum('realise'), projTotal = sum('projTotal'), plan = sum('plan'), reste = sum('reste')
  let totN1 = 0
  for (const r of rows) totN1 += totalAtelierAnnee(r.ph, anneeCourante - 1)
  return {
    realise, realMens: sum('realMens'), realJour: sum('realJour'), projTotal, plan,
    pctPlan: plan > 0 ? Math.round(projTotal / plan * 100) : null,
    reste, resteMens: sum('resteMens'), resteJour: sum('resteJour'),
    vsN1: totN1 > 0 ? Math.round((projTotal / totN1 - 1) * 100) : null
  }
})
const projKpis = computed(() => {
  const rows = projectionsTable.value.filter(r => r.plan > 0)
  const atteignent = rows.filter(r => r.pctPlan != null && r.pctPlan >= 100).length
  let pire = null
  for (const r of rows) { if (r.pctPlan == null) continue; if (!pire || r.pctPlan < pire.pctPlan) pire = r }
  return { avancement: projTotaux.value.pctPlan, atteignent, total: rows.length, pire, vsN1: projTotaux.value.vsN1 }
})
const atelierSel = ref('Livraison Vrac')
const anneesActives = ref(new Set(ANNEES_COMP))
function toggleAnnee(y) {
  const s = new Set(anneesActives.value)
  if (s.has(y)) s.delete(y); else s.add(y)
  anneesActives.value = s
}
const montrerTendance = ref(false)
const montrerPlan = ref(false)
// Plan mensuel par atelier pour une année y quelconque (généralisation de
// planParAtelierMois à toutes les années). Utilisé pour superposer le plan
// à la courbe du réalisé dans le graphe « Comparaison mensuelle par atelier ».
function planParAtelierMoisAnnee(y) {
  const res = {}
  for (const ph of PHASES) res[ph] = Array(12).fill(0)
  const parProduit = {}
  for (const r of planRows.value) {
    if (Number(r.annee) !== Number(y)) continue
    const pr = r.produits; if (!pr || !pr.id) continue
    if (partSel.value && (!pr.donneurs_ordre || pr.donneurs_ordre.nom !== partSel.value)) continue
    const mi = Number(r.mois) - 1; if (mi < 0 || mi > 11) continue
    if (!parProduit[pr.id]) parProduit[pr.id] = { gamme: Array.isArray(pr.gamme) ? pr.gamme : [], taille: Number(pr.taille_lot || 0), pcsu: Number(pr.pcsu || 0), mois: Array(12).fill(0) }
    parProduit[pr.id].mois[mi] += Number(r.quantite_planifiee || 0)
  }
  for (const id in parProduit) {
    const o = parProduit[id]; if (o.taille <= 0) continue
    const gset = new Set(o.gamme.map(g => String(g).toLowerCase().trim()))
    for (const ph of PHASES) {
      const compte = (ph === 'Livraison Vrac' || ph === 'Conditionnement') ? true : gset.has(ph.toLowerCase())
      if (!compte) continue
      for (let mi = 0; mi < 12; mi++) {
        const bo = o.mois[mi]; if (bo <= 0) continue
        res[ph][mi] += metrique.value === 'boites' ? bo : (metrique.value === 'ca' ? bo * o.pcsu : bo / o.taille)
      }
    }
  }
  for (const ph of PHASES) res[ph] = res[ph].map(x => Math.round(x))
  return res
}
// Droite de tendance (régression linéaire) sur les nMois premiers mois.
function tendance(data, nMois) {
  const out = Array(12).fill(null)
  const n = Math.max(0, Math.min(12, nMois))
  if (n < 2) return out
  let sx = 0, sy = 0, sxx = 0, sxy = 0
  for (let m = 0; m < n; m++) { const y = Number(data[m] || 0); sx += m; sy += y; sxx += m * m; sxy += m * y }
  const denom = n * sxx - sx * sx
  if (denom === 0) return out
  const b = (n * sxy - sx * sy) / denom
  const a = (sy - b * sx) / n
  for (let m = 0; m < n; m++) out[m] = Math.max(0, Math.round((a + b * m) * 10) / 10)
  return out
}
// Index de la série correspondant à l'année en cours, pour colorer sa barre du mois en cours
const idxSerieAnneeCourante = computed(() => seriesChart.value.findIndex(s => s.label === String(anneeCourante)))
// Séries principales : UNIQUEMENT la Réalisation (barres épaisses en mode Barres,
// trait plein en mode Courbes/Aires).
const seriesChart = computed(() => {
  const ans = ANNEES_COMP.filter(y => anneesActives.value.has(y))
  return ans.map(y => ({
    label: String(y) + ' · Réalisation',
    color: COULEURS_ANNEES[ANNEES_COMP.indexOf(y)] || '#0f766e',
    data: matriceChart.value[atelierSel.value][y],
    width: 3
  }))
})
// Séries « fond » (Plan) : UNIQUEMENT pour l'année courante, pour ne pas saturer le graphe
// quand plusieurs années sont comparées. Appariée à la bonne série de Réalisation par index
// (position = index de l'année courante dans ANNEES_COMP filtrées sur anneesActives).
const bgSeriesChart = computed(() => {
  if (!montrerPlan.value) return []
  const ans = ANNEES_COMP.filter(y => anneesActives.value.has(y))
  const idxCur = ans.indexOf(anneeCourante)
  if (idxCur < 0) return []
  const plan = planParAtelierMoisAnnee(anneeCourante)[atelierSel.value] || Array(12).fill(0)
  // Padding : on met null pour toutes les séries sauf à l'index de l'année courante
  const out = []
  for (let i = 0; i < ans.length; i++) {
    if (i === idxCur) {
      out.push({
        label: String(anneeCourante) + ' · Plan',
        color: COULEURS_ANNEES[ANNEES_COMP.indexOf(anneeCourante)] || '#0f766e',
        data: plan,
        dash: '7,4',
        width: 2.5
      })
    } else {
      // Série fantôme pour garder l'appariement d'index avec `series` (aucune barre dessinée)
      out.push({
        label: '',
        color: 'transparent',
        data: Array(12).fill(null),
        dash: '7,4',
        width: 0
      })
    }
  }
  return out
})
// Séries « lignes superposées » (Tendance) : UNIQUEMENT pour l'année courante aussi.
const lineSeriesChart = computed(() => {
  if (!montrerTendance.value) return []
  const ans = ANNEES_COMP.filter(y => anneesActives.value.has(y))
  if (!ans.includes(anneeCourante)) return []
  return [{
    label: String(anneeCourante) + ' · Tendance',
    color: COULEURS_ANNEES[ANNEES_COMP.indexOf(anneeCourante)] || '#0f766e',
    data: tendance(matriceChart.value[atelierSel.value][anneeCourante], moisCourant),
    dash: '2,3',
    width: 2.5,
    opacity: 0.9
  }]
})
// Mode « Tout afficher » (Plan + Tendance) en un clic.
const toutAfficher = computed(() => montrerPlan.value && montrerTendance.value)
function basculerTout() {
  const on = !toutAfficher.value
  montrerPlan.value = on
  montrerTendance.value = on
}

// --- Clic sur une barre : les lots de ce mois / cette année pour l'atelier ---
const anneesChart = computed(() => ANNEES_COMP.filter(y => anneesActives.value.has(y)))
// Synthèse de l'atelier affiché, par année active : total annuel, moyenne/mois, meilleur & pire mois
const syntheseAtelier = computed(() => {
  const out = []
  for (let i = 0; i < ANNEES_COMP.length; i++) {
    const y = ANNEES_COMP[i]
    if (!anneesActives.value.has(y)) continue
    const serie = valeurs(atelierSel.value, y, metrique.value)
    const nMois = (y === anneeCourante) ? (moisCourant + 1) : 12
    const vals = serie.slice(0, nMois)
    const total = vals.reduce((s, x) => s + x, 0)
    if (total <= 0) continue
    let bi = 0, wi = 0
    vals.forEach((v, idx) => { if (v > vals[bi]) bi = idx; if (v < vals[wi]) wi = idx })
    out.push({ year: y, color: COULEURS_ANNEES[i], total, moy: total / nMois, best: { mois: MOIS_LONG[bi], val: vals[bi] }, worst: { mois: MOIS_LONG[wi], val: vals[wi] } })
  }
  return out
})
// Quand un partenaire est sélectionné : quantités par mois et par année (atelier + mesure courants)
const partMoisTable = computed(() => {
  if (!partSel.value) return null
  const years = ANNEES_COMP.filter(y => anneesActives.value.has(y))
  const data = {}, totaux = {}
  for (const y of years) { const s = valeurs(atelierSel.value, y, metrique.value); data[y] = s; totaux[y] = s.reduce((a, x) => a + x, 0) }
  return { years, data, totaux }
})
const ofById = computed(() => { const m = {}; for (const o of ofs.value) m[o.id] = o; return m })
const modalPA = ref(null)   // { mois, annee }
const paAgrandi = ref(false)
const paModalEl = ref(null)
function basculerTaille() {
  // on efface une taille éventuellement réglée à la main pour que le préréglage s'applique
  if (paModalEl.value) { paModalEl.value.style.width = ''; paModalEl.value.style.height = '' }
  paAgrandi.value = !paAgrandi.value
}
function ouvrirBarrePA(i, si) {
  const ys = anneesChart.value
  if (!ys.length) return
  const y = ys[si == null ? ys.length - 1 : si]
  if (y == null) return
  modalPA.value = { mois: i, annee: y }
}
// Navigation mois précédent / suivant dans le modal (bornée : 4 ans en arrière → mois en cours)
const paIdx = (o) => o.annee * 12 + o.mois
const PA_MIN = paIdx({ annee: anneeCourante - 4, mois: 0 })
const PA_MAX = computed(() => paIdx({ annee: anneeCourante, mois: moisCourant }))
const canPrevPA = computed(() => !!modalPA.value && paIdx(modalPA.value) > PA_MIN)
const canNextPA = computed(() => !!modalPA.value && paIdx(modalPA.value) < PA_MAX.value)
function naviguerMoisPA(delta) {
  const m = modalPA.value; if (!m) return
  const n = paIdx(m) + delta
  if (n < PA_MIN || n > PA_MAX.value) return
  modalPA.value = { mois: ((n % 12) + 12) % 12, annee: Math.floor(n / 12) }
  if (paModalEl.value) { const b = paModalEl.value.querySelector('.pa-md-body'); if (b) b.scrollTop = 0 }
}
// Lots du mois : TEMPS RÉEL (base) + HISTORIQUE importé (TDB), fusionnés par n° de lot.
//  - Livraison Vrac   -> date de fin de FABRICATION (ordres_fabrication)
//  - Conditionnement  -> date de fin de CONDITIONNEMENT
//  - autres phases    -> suivi_phases (temps réel) + historique_lots_phases (TDB)
// Granulation et Séchage sont suivis séparément mais regroupés dans un seul atelier
function normPhase(p) { return /^(granulation|s[ée]chage)$/i.test(String(p).trim()) ? 'Granulation et Séchage' : p }
const lotsMoisPA = computed(() => {
  const m = modalPA.value
  if (!m) return []
  const ph = atelierSel.value, y = m.annee
  const dansMois = (d) => { if (!d) return false; const dt = new Date(d); return dt.getFullYear() === y && dt.getMonth() === m.mois }
  const parLot = new Map()
  const push = (lot, code, desig, src, qte = null, pcsu = 0, part = '', theo = null, fab = null) => {
    if (lot == null) return
    const k = String(lot).trim()
    if (!k || parLot.has(k)) return
    parLot.set(k, { lot: k, code: code || '—', desig: desig || '', src, qte, pcsu, part: part || '', theo, fab })
  }
  const pushOf = (id, src) => {
    const o = ofById.value[id]
    if (!o) return
    const qte = Number(o.produits ? o.produits.taille_lot : 0) || Number(o.boites_fabriquees) || null
    const pcsu = Number(o.produits ? o.produits.pcsu : 0) || 0
    const part = o.produits && o.produits.donneurs_ordre ? o.produits.donneurs_ordre.nom : ''
    if (partSel.value && part !== partSel.value) return
    const theo = Number(o.quantite_theorique) || null
    const fab = Number(o.boites_fabriquees) || null
    push(o.numero_lot, o.produits ? o.produits.code_pf : null, o.produits ? o.produits.designation : null, src, qte, pcsu, part, theo, fab)
  }
  if (ph === 'Conditionnement') {
    for (const c of conds.value) if (dansMois(c.date_fin || c.date_conditionnement)) pushOf(c.ordre_id, 'live')
  } else if (ph === 'Livraison Vrac') {
    for (const o of ofs.value) if (dansMois(o.date_fin_fabrication)) pushOf(o.id, 'live')
  } else {
    for (const sp of phases.value) if (normPhase(sp.phase) === ph && dansMois(sp.date_phase)) pushOf(sp.ordre_id, 'live')
    for (const h of histLots.value) if (normPhase(h.phase) === ph && dansMois(h.date_fin)) { const pr = produitsMap.value[h.code_pf]; if (partSel.value && (!pr || (pr.part || '') !== partSel.value)) continue; push(h.numero_lot, h.code_pf, h.designation, 'hist', pr ? (Number(pr.taille) || null) : null, pr ? (Number(pr.pcsu) || 0) : 0, pr ? (pr.part || '') : '') }
  }
  return [...parLot.values()].sort((a, b) => String(a.lot).localeCompare(String(b.lot), undefined, { numeric: true }))
})
// Analyse globale par produit : regroupe les lots du mois par produit (nb lots, boîtes, CA, part)
// Garde-fou rendement : un lot n'entre dans les agrégats que si son rendement
// reste dans une bande plausible (comme la page Rendement). Hors bande = saisie
// incomplète (trop bas) ou théorique/boîtes erronées (trop haut) → écarté + signalé.
const RDT_LO = 50, RDT_HI = 110
function rdtLot(l) { return (Number(l.theo) > 0 && Number(l.fab) > 0) ? (Number(l.fab) / Number(l.theo) * 100) : null }
function rdtAnomal(l) { const v = rdtLot(l); return v != null && (v < RDT_LO || v > RDT_HI) }
const pctR = (v) => (v == null ? '—' : (Math.round(v * 10) / 10).toFixed(1).replace('.', ',') + ' %')
const produitsMoisPA = computed(() => {
  const map = new Map()
  for (const l of lotsMoisPA.value) {
    const key = (l.code && l.code !== '—') ? l.code : (l.desig || l.lot)
    if (!map.has(key)) map.set(key, { code: l.code, desig: l.desig, lots: 0, lotsReels: 0, qte: 0, ca: 0, reel: 0, fab: 0, theo: 0, rdts: [] })
    const e = map.get(key)
    e.lots += 1
    const q = Number(l.qte) || 0
    e.qte += q
    e.ca += q * (Number(l.pcsu) || 0)
    const fabBt = Number(l.fab) || 0
    e.reel += fabBt
    // Équivalent "Boîtes réelles" en lots : boîtes réellement fabriquées ÷ taille de lot (par lot)
    if (q > 0 && fabBt > 0) e.lotsReels += fabBt / q
    const theo = Number(l.theo) || 0, fab = Number(l.fab) || 0
    if (theo > 0 && fab > 0) { const r = fab / theo * 100; if (r >= RDT_LO && r <= RDT_HI) { e.fab += fab; e.theo += theo; e.rdts.push(r) } }
  }
  const liste = [...map.values()]
  const totQte = liste.reduce((s, e) => s + e.qte, 0)
  for (const e of liste) {
    e.pct = totQte > 0 ? Math.round(e.qte / totQte * 100) : 0
    e.rdtFab = e.theo > 0 ? e.fab / e.theo * 100 : null
    e.rdtMin = e.rdts.length ? Math.min(...e.rdts) : null
    e.rdtMax = e.rdts.length ? Math.max(...e.rdts) : null
  }
  liste.sort((a, b) => b.qte - a.qte || b.lots - a.lots)
  const totFab = liste.reduce((s, e) => s + e.fab, 0), totTheo = liste.reduce((s, e) => s + e.theo, 0)
  const allRdts = [].concat(...liste.map(e => e.rdts))
  return {
    liste, totLots: liste.reduce((s, e) => s + e.lots, 0), totLotsReels: liste.reduce((s, e) => s + e.lotsReels, 0), totQte, totReel: liste.reduce((s, e) => s + e.reel, 0), totCa: liste.reduce((s, e) => s + e.ca, 0),
    totRdtFab: totTheo > 0 ? totFab / totTheo * 100 : null,
    totRdtMin: allRdts.length ? Math.min(...allRdts) : null,
    totRdtMax: allRdts.length ? Math.max(...allRdts) : null
  }
})
// Analyse par partenaire (donneur d'ordre) : regroupe les lots du mois par donneur d'ordre
const partenairesMoisPA = computed(() => {
  const map = new Map()
  for (const l of lotsMoisPA.value) {
    const key = (l.part && l.part.trim()) ? l.part.trim() : '— Sans donneur d\'ordre'
    if (!map.has(key)) map.set(key, { nom: key, sans: !(l.part && l.part.trim()), lots: 0, qte: 0, ca: 0 })
    const e = map.get(key)
    e.lots += 1
    const q = Number(l.qte) || 0
    e.qte += q
    e.ca += q * (Number(l.pcsu) || 0)
  }
  const liste = [...map.values()]
  const totQte = liste.reduce((s, e) => s + e.qte, 0)
  for (const e of liste) e.pct = totQte > 0 ? Math.round(e.qte / totQte * 100) : 0
  liste.sort((a, b) => (a.sans - b.sans) || b.qte - a.qte || b.lots - a.lots)
  return { liste, totLots: liste.reduce((s, e) => s + e.lots, 0), totQte, totCa: liste.reduce((s, e) => s + e.ca, 0) }
})
const valeurBarrePA = computed(() => {
  const m = modalPA.value; if (!m) return 0
  const d = matriceChart.value[atelierSel.value]
  return d && d[m.annee] ? d[m.annee][m.mois] : 0
})
// Récapitulatif plan / réalisé (annuel + mois) de l'atelier affiché dans le modal
const recapPA = computed(() => {
  const m = modalPA.value; if (!m) return null
  const ph = atelierSel.value, y = m.annee
  const serie = valeurs(ph, y, metrique.value)
  const realAn = serie.reduce((s, x) => s + x, 0)
  const realMois = serie[m.mois] || 0
  const courante = y === anneeCourante
  return {
    planAn: courante ? (planParAtelier.value[ph] || 0) : null,
    realAn,
    planMois: courante ? ((planParAtelierMois.value[ph] || [])[m.mois] || 0) : null,
    realMois,
  }
})
// Nombre de lots RÉEL (comptage de lots), indépendant de la mesure affichée (boîtes / CA).
// Mois : lots distincts réellement terminés (détail au lot) ; à défaut compteur de lots importé.
// Année : somme des lots de l'année (temps réel pour l'année en cours, historique sinon).
const lotsReelsPA = computed(() => {
  const m = modalPA.value; if (!m) return { an: 0, mois: 0 }
  const serie = valeurs(atelierSel.value, m.annee, 'lots')
  const an = serie.reduce((s, x) => s + x, 0)
  const mois = lotsMoisPA.value.length || (serie[m.mois] || 0)
  return { an, mois }
})
// La valeur affichée vient-elle de l'historique importé (compteurs seuls, sans lots) ?
const sourceHistPA = computed(() => {
  const m = modalPA.value; if (!m) return false
  if (m.annee < anneeCourante) return true
  const h = (histParAn.value[atelierSel.value] || {})[m.annee]
  return !!(h && h[m.mois] > 0)
})

function fmt(n) { return n == null ? '—' : Number(n).toLocaleString('fr-FR') }
// Pourcentage de réalisation/avancement : "72,8 %" (1 décimale, pas de valeur -> "—")
function fmtPct(num, den) {
  if (!den || den <= 0 || num == null) return '—'
  const v = (Number(num) / Number(den)) * 100
  return (Math.round(v * 10) / 10).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' %'
}
// Classe CSS selon le niveau du taux (couleur discrète) : <50 rouge, 50-80 orange, 80-100 vert, >100 vert foncé
function pctCls(num, den) {
  if (!den || den <= 0 || num == null) return ''
  const v = Number(num) / Number(den) * 100
  if (v < 50) return 'pk-pct-bad'
  if (v < 80) return 'pk-pct-warn'
  return 'pk-pct-ok'
}
// Lots en équivalent production réelle, arrondi à l'entier
function fmtLots(n) { return n == null ? '—' : Math.round(Number(n)).toLocaleString('fr-FR') }
// Valeur complète selon le type d'analyse (lots / boîtes = entier ; CA = montant en DA)
function fmtMetrique(n) {
  if (n == null) return '—'
  if (metrique.value === 'ca') return Number(Math.round(n)).toLocaleString('fr-FR') + ' DA'
  return Number(Math.round(n)).toLocaleString('fr-FR')
}
// Valeur compacte pour les étiquettes du graphe (le CA est abrégé en k / M)
function fmtValChart(n) {
  if (n == null) return ''
  if (metrique.value === 'ca') {
    const v = Number(n)
    if (v >= 1e6) return (Math.round(v / 1e5) / 10).toLocaleString('fr-FR') + ' M'
    if (v >= 1e3) return Math.round(v / 1e3).toLocaleString('fr-FR') + ' k'
    return Math.round(v).toLocaleString('fr-FR')
  }
  return Number(Math.round(n)).toLocaleString('fr-FR')
}
// --- KPIs de production (tous ateliers) : plan & réalisation, annuel & mois en cours, en lots/boîtes/CA ---
// Filtre multi-sites (comme dans Plan directeur). Si vide = tous les sites.
// Sites de fabrication : chargés depuis la table sites_fabrication (migration 052)
// avec fallback sur les 4 sites historiques si la table n'existe pas ou est vide.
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
function toggleSiteKpi(k) {
  const s = new Set(sitesKpi.value)
  if (s.has(k)) s.delete(k); else s.add(k)
  sitesKpi.value = s
}
function tousSitesKpi() { sitesKpi.value = new Set() }
const nbSitesKpiSel = computed(() => sitesKpi.value.size)
// Site d'un produit : champ manuel `site` si renseigné, sinon heuristique (forme + code).
function siteDe(p) {
  if (!p) return 'seche'
  if (typeof p.site === 'string' && p.site) return p.site
  const code = String(p.code_pf || '').toUpperCase()
  const forme = String(p.forme || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const desig = String(p.designation || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  if (/^OTC/.test(code) || /\botc\b/.test(desig)) return 'otc'
  if (/^HOR/.test(code) || /hormon|oestradiol|progesteron|estrogen|contracept/.test(desig)) return 'hormonal'
  if (/comprime|gelule|capsule|poudre|sachet|granule|effervescent/.test(forme)) return 'seche'
  if (/creme|\bgel\b|pommade|lotion|onguent|baume|pate/.test(forme)) return 'semi'
  return 'seche'
}
function matchSiteKpi(p) { const sel = sitesKpi.value; return !sel.size || sel.has(siteDe(p)) }
// Comptes par site, pour les badges des boutons.
const nbProduitsParSite = computed(() => {
  // Initialise avec toutes les clés présentes dans la liste de sites configurée
  const m = {}
  for (const s of SITES_KPI.value) m[s.k] = 0
  const inc = (k) => { if (m[k] == null) m[k] = 0; m[k]++ }
  const vus = new Set()
  for (const r of planRows.value) {
    const p = r.produits; if (!p || !p.id || vus.has(p.id)) continue
    vus.add(p.id); inc(siteDe(p))
  }
  for (const o of ofs.value) { const p = o.produits; if (!p) continue; const id = p.id || p.code_pf; if (!id || vus.has(id)) continue; vus.add(id); inc(siteDe(p)) }
  return m
})
// Plan = PDP (plan_production) ; Réalisation = délivrable fabrication (Livraison Vrac), même calcul que la page.
const planTotals = computed(() => {
  let aL = 0, aB = 0, aC = 0, mL = 0, mB = 0, mC = 0
  for (const r of planRows.value) {
    if (Number(r.annee) !== anneeCourante) continue
    const pr = r.produits; if (!pr) continue
    if (partSel.value && (!pr.donneurs_ordre || pr.donneurs_ordre.nom !== partSel.value)) continue
    if (!matchSiteKpi(pr)) continue
    const b = Number(r.quantite_planifiee || 0)
    const taille = Number(pr.taille_lot || 0), pcsu = Number(pr.pcsu || 0)
    const l = taille > 0 ? b / taille : 0, c = b * pcsu
    aL += l; aB += b; aC += c
    if (Number(r.mois) === moisCourant + 1) { mL += l; mB += b; mC += c }
  }
  return { an: { lots: aL, boites: aB, ca: aC }, mois: { lots: mL, boites: mB, ca: mC } }
})
// Réalisation (année courante) : si sites filtrés, on repasse sur les ordres_fabrication
// pour garantir le filtre par site (sinon l'historique agrégé n'a pas cette dimension).
// Réalisation annuelle + mois courant : reconstruite depuis ordres_fabrication
// (table de référence), avec ou sans filtre site.
// Deux grandeurs par ligne « Boîtes » :
//  - boitesTh = taille_lot × nb lots du mois (plan théorique si tous les lots atteignaient leur taille)
//  - boites   = boites_fabriquees réellement saisies (réalisé effectif)
// Garantit la cohérence : KPI(Tous) = KPI(sèche) + KPI(semi) + KPI(hormonal) + KPI(otc).
const realTotals = computed(() => {
  let aL = 0, aBth = 0, aBfab = 0, aCth = 0, aC = 0
  let mL = 0, mBth = 0, mBfab = 0, mCth = 0, mC = 0
  for (const o of ofs.value) {
    const d = o.date_fin_fabrication; if (!d) continue
    const dt = new Date(d); if (dt.getFullYear() !== anneeCourante) continue
    const p = o.produits; if (!p || !matchSiteKpi(p)) continue
    if (partSel.value && (!p.donneurs_ordre || p.donneurs_ordre.nom !== partSel.value)) continue
    const bth = Number(p.taille_lot || 0) || Number(o.quantite_theorique || 0)
    const bfab = Number(o.boites_fabriquees || 0)
    const pcsu = Number(p.pcsu || 0)
    const l = 1 // 1 ordre = 1 lot
    const cth = bth * pcsu   // CA théorique (si tous les lots atteignaient leur taille cible)
    const c = bfab * pcsu    // CA réel (basé sur les boîtes déclarées)
    aL += l; aBth += bth; aBfab += bfab; aCth += cth; aC += c
    if (dt.getMonth() === moisCourant) { mL += l; mBth += bth; mBfab += bfab; mCth += cth; mC += c }
  }
  return {
    an:   { lots: aL, boitesTh: aBth, boites: aBfab, caTh: aCth, ca: aC },
    mois: { lots: mL, boitesTh: mBth, boites: mBfab, caTh: mCth, ca: mC }
  }
})
// CA compact en DA pour les KPIs
function fmtDA(n) {
  const v = Number(n || 0)
  if (v >= 1e9) return (Math.round(v / 1e8) / 10).toLocaleString('fr-FR') + ' Md DA'
  if (v >= 1e6) return (Math.round(v / 1e5) / 10).toLocaleString('fr-FR') + ' M DA'
  return Math.round(v).toLocaleString('fr-FR') + ' DA'
}
const sousTitreChart = computed(() => {
  if (metrique.value === 'boites') return 'boîtes produites par mois (valeur nominale = taille du lot)'
  if (metrique.value === 'ca') return "chiffre d'affaires nominal par mois (taille du lot × prix de cession)"
  return 'lots terminés par mois'
})

// ===== Génération .xlsx intégrée : aucune dépendance, aucun fichier externe =====
// Écriture d'un vrai fichier .xlsx sans aucune dépendance.
//
// Un .xlsx est une archive ZIP contenant du XML. On construit ici l'archive à la main
// avec des entrées NON compressées (méthode « stored ») : pas besoin de deflate, il suffit
// d'un CRC32. Le fichier obtenu s'ouvre dans Excel, LibreOffice et Google Sheets sans
// avertissement de format, contrairement à un CSV renommé ou à un HTML déguisé en .xls.

const enc = new TextEncoder()

const TABLE_CRC = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(octets) {
  let c = 0xFFFFFFFF
  for (let i = 0; i < octets.length; i++) c = TABLE_CRC[(c ^ octets[i]) & 0xFF] ^ (c >>> 8)
  return (c ^ 0xFFFFFFFF) >>> 0
}

function echapper(v) {
  return String(v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // Excel refuse les caractères de contrôle dans le XML.
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
}

/** Référence de cellule : (0, 0) -> A1, (0, 26) -> AA1 */
function refCellule(ligne, col) {
  let s = ''
  let n = col
  do { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26) - 1 } while (n >= 0)
  return s + (ligne + 1)
}

function estNombre(v) {
  return typeof v === 'number' ? Number.isFinite(v)
    : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v.replace(',', '.')))
}

function feuilleXml(entetes, lignes) {
  const toutes = [entetes, ...lignes]
  const largeurs = entetes.map((h, c) => {
    let max = String(h == null ? '' : h).length
    for (const l of lignes) { const v = l[c]; const n = String(v == null ? '' : v).length; if (n > max) max = n }
    return Math.min(46, Math.max(8, max + 2))
  })
  const cols = '<cols>' + largeurs.map((w, i) =>
    `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>'

  const rows = toutes.map((ligne, r) => {
    const cellules = ligne.map((v, c) => {
      const ref = refCellule(r, c)
      const style = r === 0 ? ' s="1"' : ''
      if (v == null || v === '') return `<c r="${ref}"${style}/>`
      if (r > 0 && estNombre(v)) {
        const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'))
        return `<c r="${ref}"${style}><v>${n}</v></c>`
      }
      return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${echapper(v)}</t></is></c>`
    }).join('')
    return `<row r="${r + 1}">${cellules}</row>`
  }).join('')

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols}<sheetData>${rows}</sheetData></worksheet>`
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`

function fichiers(nomFeuille, entetes, lignes) {
  const nf = echapper(String(nomFeuille || 'Feuille1').slice(0, 31).replace(/[\\/?*[\]:]/g, ' '))
  return [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${nf}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ['xl/worksheets/sheet1.xml', feuilleXml(entetes, lignes)],
  ]
}

/** Assemble une archive ZIP à entrées non compressées (parts = [[nom, contenu], …]). */
function zipper(parts) {
  const locaux = []
  const centraux = []
  let decalage = 0

  for (const [nom, contenu] of parts) {
    const nomOctets = enc.encode(nom)
    const data = enc.encode(contenu)
    const crc = crc32(data)

    const entete = new DataView(new ArrayBuffer(30))
    entete.setUint32(0, 0x04034b50, true)
    entete.setUint16(4, 20, true)          // version requise
    entete.setUint16(6, 0x0800, true)      // noms de fichiers en UTF-8
    entete.setUint16(8, 0, true)           // méthode 0 = stored
    entete.setUint16(10, 0, true); entete.setUint16(12, 0, true)   // heure / date
    entete.setUint32(14, crc, true)
    entete.setUint32(18, data.length, true)
    entete.setUint32(22, data.length, true)
    entete.setUint16(26, nomOctets.length, true)
    entete.setUint16(28, 0, true)
    locaux.push(new Uint8Array(entete.buffer), nomOctets, data)

    const central = new DataView(new ArrayBuffer(46))
    central.setUint32(0, 0x02014b50, true)
    central.setUint16(4, 20, true); central.setUint16(6, 20, true)
    central.setUint16(8, 0x0800, true)
    central.setUint16(10, 0, true)
    central.setUint16(12, 0, true); central.setUint16(14, 0, true)
    central.setUint32(16, crc, true)
    central.setUint32(20, data.length, true)
    central.setUint32(24, data.length, true)
    central.setUint16(28, nomOctets.length, true)
    central.setUint16(30, 0, true); central.setUint16(32, 0, true)
    central.setUint16(34, 0, true); central.setUint16(36, 0, true)
    central.setUint32(38, 0, true)
    central.setUint32(42, decalage, true)
    centraux.push(new Uint8Array(central.buffer), nomOctets)

    decalage += 30 + nomOctets.length + data.length
  }

  const tailleCentral = centraux.reduce((n, p) => n + p.length, 0)
  const fin = new DataView(new ArrayBuffer(22))
  fin.setUint32(0, 0x06054b50, true)
  fin.setUint16(4, 0, true); fin.setUint16(6, 0, true)
  fin.setUint16(8, parts.length, true); fin.setUint16(10, parts.length, true)
  fin.setUint32(12, tailleCentral, true)
  fin.setUint32(16, decalage, true)
  fin.setUint16(20, 0, true)

  const morceaux = [...locaux, ...centraux, new Uint8Array(fin.buffer)]
  const total = morceaux.reduce((n, p) => n + p.length, 0)
  const sortie = new Uint8Array(total)
  let pos = 0
  for (const p of morceaux) { sortie.set(p, pos); pos += p.length }
  return sortie
}
function construireXlsx(nomFeuille, entetes, lignes) { return zipper(fichiers(nomFeuille, entetes, lignes)) }

/** Parts d'un classeur multi-feuilles. feuilles = [{ nom, entetes, lignes }, …] */
function fichiersMulti(feuilles) {
  const n = feuilles.length
  const noms = feuilles.map((f, i) => echapper(String(f.nom || ('Feuille' + (i + 1))).slice(0, 31).replace(/[\\/?*[\]:]/g, ' ')))
  const overrides = feuilles.map((f, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
  const sheets = feuilles.map((f, i) => `<sheet name="${noms[i]}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')
  const wsRels = feuilles.map((f, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
  return [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${overrides}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wsRels}<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ...feuilles.map((f, i) => [`xl/worksheets/sheet${i + 1}.xml`, feuilleXml(f.entetes, f.lignes)]),
  ]
}
function construireXlsxMulti(feuilles) { return zipper(fichiersMulti(feuilles)) }
function telechargerXlsxMulti(nomFichier, feuilles) {
  const blob = new Blob([construireXlsxMulti(feuilles)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url
  a.download = nomFichier.endsWith('.xlsx') ? nomFichier : nomFichier + '.xlsx'
  a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Déclenche le téléchargement d'un .xlsx d'une seule feuille. */
function telechargerXlsx(nomFichier, nomFeuille, entetes, lignes) {
  const octets = construireXlsx(nomFeuille, entetes, lignes)
  const blob = new Blob([octets], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nomFichier.endsWith('.xlsx') ? nomFichier : nomFichier + '.xlsx'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function exporterExcel() {
  const entetes = ['Atelier', ...MOIS, 'Total']
  const lignes = PHASES.map(ph => [ph, ...matrice.value[ph], totalLigne(ph)])
  lignes.push(['Total', ...totalColonne.value, grandTotal.value])
  telechargerXlsx('lots_fabriques_par_atelier_' + anneeSel.value, 'Lots par atelier ' + anneeSel.value, entetes, lignes)
}

/** Export Excel de la fenêtre (atelier × mois) : 3 feuilles — détail des lots,
 *  analyse par produit, analyse par partenaire. */
function exporterLotsPA() {
  const m = modalPA.value
  if (!m || !lotsMoisPA.value.length) return
  const r1 = (v) => v == null ? '' : Math.round(v * 10) / 10
  // Feuille 1 — détail des lots
  const f1 = {
    nom: 'Détail des lots',
    entetes: ['Lot', 'Code produit', 'Désignation', "Donneur d'ordre", 'Boîtes (taille lot)', 'Boîtes théoriques', 'Boîtes réelles', 'Rendement %', 'CA nominal (DA)'],
    lignes: lotsMoisPA.value.map(l => [l.lot || '', l.code || '', l.desig || '', l.part || '', Number(l.qte) || 0, Number(l.theo) || 0, Number(l.fab) || 0, r1(rdtLot(l)), Math.round((Number(l.qte) || 0) * (Number(l.pcsu) || 0))])
  }
  // Feuille 2 — analyse par produit
  const pm = produitsMoisPA.value
  const f2 = {
    nom: 'Par produit',
    entetes: ['Code', 'Désignation', 'Lots', 'Boîtes', 'Boîtes réelles', 'CA (DA)', 'Rdt fab. %', 'Rdt min %', 'Rdt max %', 'Part %'],
    lignes: [
      ...pm.liste.map(p => [p.code || '', p.desig || '', p.lots || 0, Number(p.qte) || 0, Number(p.reel) || 0, Math.round(Number(p.ca) || 0), r1(p.rdtFab), r1(p.rdtMin), r1(p.rdtMax), Number(p.pct) || 0]),
      ['Total', '', pm.totLots, Math.round(pm.totQte), Math.round(pm.totReel), Math.round(pm.totCa), r1(pm.totRdtFab), r1(pm.totRdtMin), r1(pm.totRdtMax), 100]
    ]
  }
  // Feuille 3 — analyse par partenaire
  const am = partenairesMoisPA.value
  const f3 = {
    nom: 'Par partenaire',
    entetes: ["Donneur d'ordre", 'Lots', 'Boîtes', 'CA (DA)', 'Part %'],
    lignes: [
      ...am.liste.map(p => [p.nom || '', p.lots || 0, Number(p.qte) || 0, Math.round(Number(p.ca) || 0), Number(p.pct) || 0]),
      ['Total', am.totLots, Math.round(am.totQte), Math.round(am.totCa), 100]
    ]
  }
  const slug = atelierSel.value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
  const nomFichier = 'livraison_vrac_' + slug + '_' + m.annee + '_' + String(m.mois + 1).padStart(2, '0')
  telechargerXlsxMulti(nomFichier, [f1, f2, f3])
}

onMounted(async () => { await chargerSitesKpi(); await charger() })
</script>

<template>
  <div class="pa-page">
    <PageHeader title="Production par atelier" tone="teal" />

    <p v-if="erreur" class="alert">{{ erreur }}</p>
    <p v-if="chargement" class="muted">Chargement…</p>

    <template v-if="!chargement">

      <!-- Barre de sélection des sites (multi) — pilote les 4 KPIs ci-dessous -->
      <div class="pk-sites">
        <span class="pk-sites-lbl">Sites :</span>
        <button type="button" class="pk-sbtn" :class="{ on: !nbSitesKpiSel }"
          :style="!nbSitesKpiSel ? { background: '#64748b', borderColor: '#64748b', color: '#fff' } : { color: '#64748b', borderColor: '#cbd5e1' }"
          @click="tousSitesKpi">Tous</button>
        <button v-for="s in SITES_KPI" :key="s.k" type="button" class="pk-sbtn"
          :class="{ on: sitesKpi.has(s.k) }"
          :style="sitesKpi.has(s.k) ? { background: s.c, borderColor: s.c, color: '#fff' } : { color: s.c, borderColor: s.c }"
          @click="toggleSiteKpi(s.k)">
          {{ s.ic }} {{ s.nom }}
          <span class="pk-sbtn-ct">{{ nbProduitsParSite[s.k] }}</span>
          <span v-if="sitesKpi.has(s.k)" style="margin-left:4px;font-weight:900">✓</span>
        </button>
        <span v-if="nbSitesKpiSel" class="pk-sites-info">— {{ nbSitesKpiSel }} site(s) sélectionné(s)</span>
      </div>

      <section class="prod-kpis">
        <div class="pk-card pk-plan">
          <div class="pk-h">Plan annuel <span class="pk-sub">· {{ anneeCourante }}</span></div>
          <div class="pk-row"><span class="pk-l">Lots</span><span class="pk-v">{{ fmt(Math.round(planTotals.an.lots)) }}</span></div>
          <div class="pk-row"><span class="pk-l">Boîtes</span><span class="pk-v">{{ fmt(Math.round(planTotals.an.boites)) }}</span></div>
          <div class="pk-row"><span class="pk-l">CA</span><span class="pk-v">{{ fmtDA(planTotals.an.ca) }}</span></div>
          <div class="pk-row pk-row-pct"><span class="pk-l">Taux réalisation</span><span class="pk-v pk-pct" :class="pctCls(realTotals.an.boitesTh, planTotals.an.boites)" :title="'Boîtes théorique ÷ Boîtes plan'">{{ fmtPct(realTotals.an.boitesTh, planTotals.an.boites) }}</span></div>
          <div class="pk-row"><span class="pk-l">Avancement CA</span><span class="pk-v pk-pct" :class="pctCls(realTotals.an.caTh, planTotals.an.ca)" :title="'CA théorique ÷ CA plan'">{{ fmtPct(realTotals.an.caTh, planTotals.an.ca) }}</span></div>
        </div>
        <div class="pk-card pk-plan">
          <div class="pk-h">Plan du mois <span class="pk-sub">· {{ MOIS_LONG[moisCourant] }}</span></div>
          <div class="pk-row"><span class="pk-l">Lots</span><span class="pk-v">{{ fmt(Math.round(planTotals.mois.lots)) }}</span></div>
          <div class="pk-row"><span class="pk-l">Boîtes</span><span class="pk-v">{{ fmt(Math.round(planTotals.mois.boites)) }}</span></div>
          <div class="pk-row"><span class="pk-l">CA</span><span class="pk-v">{{ fmtDA(planTotals.mois.ca) }}</span></div>
          <div class="pk-row pk-row-pct"><span class="pk-l">Taux réalisation</span><span class="pk-v pk-pct" :class="pctCls(realTotals.mois.boitesTh, planTotals.mois.boites)" :title="'Boîtes théorique ÷ Boîtes plan mois'">{{ fmtPct(realTotals.mois.boitesTh, planTotals.mois.boites) }}</span></div>
          <div class="pk-row"><span class="pk-l">Avancement CA</span><span class="pk-v pk-pct" :class="pctCls(realTotals.mois.caTh, planTotals.mois.ca)" :title="'CA théorique ÷ CA plan mois'">{{ fmtPct(realTotals.mois.caTh, planTotals.mois.ca) }}</span></div>
        </div>
        <div class="pk-card pk-real">
          <div class="pk-h">Réalisation annuelle <span class="pk-sub">· {{ anneeCourante }}</span></div>
          <div class="pk-row"><span class="pk-l">Lots</span><span class="pk-v">{{ fmt(Math.round(realTotals.an.lots)) }}</span></div>
          <div class="pk-row"><span class="pk-l">Boîtes théorique</span><span class="pk-v pk-th">{{ fmt(Math.round(realTotals.an.boitesTh)) }}</span></div>
          <div class="pk-row"><span class="pk-l">Boîtes réelles déclarés</span><span class="pk-v">{{ fmt(Math.round(realTotals.an.boites)) }}</span></div>
          <div class="pk-row"><span class="pk-l">CA théorique</span><span class="pk-v pk-th">{{ fmtDA(realTotals.an.caTh) }}</span></div>
          <div class="pk-row"><span class="pk-l">CA réel</span><span class="pk-v">{{ fmtDA(realTotals.an.ca) }}</span></div>
        </div>
        <div class="pk-card pk-real">
          <div class="pk-h">Réalisation du mois <span class="pk-sub">· {{ MOIS_LONG[moisCourant] }}</span></div>
          <div class="pk-row"><span class="pk-l">Lots</span><span class="pk-v">{{ fmt(Math.round(realTotals.mois.lots)) }}</span></div>
          <div class="pk-row"><span class="pk-l">Boîtes théorique</span><span class="pk-v pk-th">{{ fmt(Math.round(realTotals.mois.boitesTh)) }}</span></div>
          <div class="pk-row"><span class="pk-l">Boîtes réelles déclarés</span><span class="pk-v">{{ fmt(Math.round(realTotals.mois.boites)) }}</span></div>
          <div class="pk-row"><span class="pk-l">CA théorique</span><span class="pk-v pk-th">{{ fmtDA(realTotals.mois.caTh) }}</span></div>
          <div class="pk-row"><span class="pk-l">CA réel</span><span class="pk-v">{{ fmtDA(realTotals.mois.ca) }}</span></div>
        </div>
      </section>
      <p class="prod-kpis-note">Plan = PDP · Réalisation = délivrable fabrication (Livraison Vrac). CA nominal (boîtes × prix de cession).</p>

      <div class="pa-layout">
      <aside class="pa-side">
        <div class="side-sec">
          <div class="side-lbl">Année</div>
          <select class="side-select" v-model.number="anneeSel">
            <option v-for="a in ANNEES" :key="a" :value="a">{{ a }}</option>
          </select>
        </div>
        <div class="side-sec">
          <div class="side-lbl">Mesure</div>
          <div class="side-metric-tg" role="group" aria-label="Type d'analyse">
            <button v-for="m in METRIQUES" :key="m.id" type="button" :class="{ on: metrique === m.id }" @click="metrique = m.id">{{ m.label }}</button>
          </div>
        </div>
        <div class="side-sec">
          <div class="side-lbl">Atelier</div>
          <div class="pa-atelier-tg">
            <button v-for="ph in PHASES" :key="ph" type="button" :class="{ on: atelierSel === ph }" @click="atelierSel = ph">{{ ph }}</button>
          </div>
        </div>
        <div class="side-sec" v-if="partenairesDispo.length">
          <div class="side-lbl">Partenaire <span v-if="partSel" class="side-reset" @click="partSel = ''">↺ tous</span></div>
          <div class="pa-atelier-tg pa-part-tg">
            <button type="button" class="pa-part-all" :class="{ on: !partSel }" @click="partSel = ''">Tous les partenaires</button>
            <button v-for="p in partenairesDispo" :key="p" type="button" :class="{ on: partSel === p }" @click="partSel = (partSel === p ? '' : p)">{{ p }}</button>
          </div>
        </div>
        <div class="side-sec">
          <div class="side-lbl">Années (comparaison)</div>
          <div class="side-annees2">
            <button v-for="(y, i) in ANNEES_COMP" :key="y" type="button" class="an-btn" :class="{ on: anneesActives.has(y) }" @click="toggleAnnee(y)"><span class="an-dot" :style="{ background: COULEURS_ANNEES[i] }"></span>{{ y }}</button>
          </div>
        </div>
      </aside>
        <div class="pa-content">
      <section class="card">
        <div class="card-head">
          <h2 class="card-title">Comparaison mensuelle par atelier</h2>
        </div>
        <div class="chart-titre">{{ atelierSel }} — {{ sousTitreChart }}
          <span class="chart-toggles">
            <button type="button" class="ct-btn" :class="{ on: montrerPlan }" @click="montrerPlan = !montrerPlan" title="Superposer le plan mensuel (PDP) de chaque année active">📋 Plan</button>
            <button type="button" class="ct-btn" :class="{ on: montrerTendance }" @click="montrerTendance = !montrerTendance" title="Superposer la droite de tendance de chaque année active">📈 Tendance</button>
            <button type="button" class="ct-btn ct-all" :class="{ on: toutAfficher }" @click="basculerTout" title="Afficher plan + tendance + réalisation ensemble pour toutes les années actives">★ Tout afficher</button>
          </span>
        </div>
        <!-- Légende compacte : positionnée en haut à droite, ne réduit pas la hauteur du graphe -->
        <div class="chart-wrap">
          <div v-if="montrerPlan || montrerTendance" class="chart-legend chart-legend-inline">
            <span v-if="montrerPlan" class="cl-item"><svg width="20" height="10"><rect x="0" y="0" width="20" height="10" fill="#0f172a" opacity="0.28"/></svg> Plan {{ anneeCourante }}</span>
            <span v-if="montrerTendance" class="cl-item"><svg width="20" height="8"><line x1="0" y1="4" x2="20" y2="4" stroke="#0f172a" stroke-width="2" stroke-dasharray="2 3" opacity="0.9"/></svg> Tendance {{ anneeCourante }}</span>
          </div>
          <template v-if="seriesChart.length">
            <MiniChart :series="seriesChart" :bg-series="bgSeriesChart" :line-series="lineSeriesChart" :labels="MOIS" :show-switch="true" :show-values="true" :value-format="fmtValChart" :current-index="moisCourant" :current-serie="idxSerieAnneeCourante" clickable @pick="ouvrirBarrePA" />
          </template>
          <p v-else class="empty">Sélectionne au moins une année pour afficher le graphe.</p>
        </div>
        <p v-if="partSel" class="pa-filter-note">Filtre partenaire : <b>{{ partSel }}</b> · les années passées sans détail au lot conservent l'historique global (non ventilable par partenaire).</p>
        <div v-if="syntheseAtelier.length" class="synth-box">
          <div class="synth-h">Synthèse — {{ atelierSel }} · {{ metriqueUnite }}</div>
          <div class="synth-grid">
            <div v-for="s in syntheseAtelier" :key="s.year" class="synth-card">
              <div class="synth-an"><span class="synth-dot" :style="{ background: s.color }"></span>{{ s.year }}</div>
              <div class="synth-stat"><span class="synth-lbl">Quantité annuelle</span><span class="synth-val">{{ fmtMetrique(s.total) }}</span></div>
              <div class="synth-stat"><span class="synth-lbl">Moyenne / mois</span><span class="synth-val">{{ fmtMetrique(Math.round(s.moy)) }}</span></div>
              <div class="synth-stat"><span class="synth-lbl synth-up">▲ Meilleur mois</span><span class="synth-val">{{ s.best.mois }}<em>{{ fmtMetrique(s.best.val) }}</em></span></div>
              <div class="synth-stat"><span class="synth-lbl synth-dn">▼ Mois le plus faible</span><span class="synth-val">{{ s.worst.mois }}<em>{{ fmtMetrique(s.worst.val) }}</em></span></div>
            </div>
          </div>
        </div>
      </section>
      <section v-if="partMoisTable" class="card">
        <div class="card-head">
          <h2 class="card-title">{{ partSel }} — {{ atelierSel }} par mois · {{ metriqueUnite }}</h2>
        </div>
        <div class="table-scroll">
          <table class="ytd-tbl">
            <thead><tr><th>Mois</th><th v-for="y in partMoisTable.years" :key="y" class="ta-r" :class="{ cur: y === anneeCourante }">{{ y }}</th></tr></thead>
            <tbody>
              <tr v-for="(m, i) in MOIS_LONG" :key="m">
                <td class="ytd-at">{{ m }}</td>
                <td v-for="y in partMoisTable.years" :key="y" class="ta-r" :class="{ cur: y === anneeCourante }">{{ partMoisTable.data[y][i] ? fmtMetrique(partMoisTable.data[y][i]) : '—' }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr class="ytd-tot"><td class="ytd-at">Total</td><td v-for="y in partMoisTable.years" :key="y" class="ta-r" :class="{ cur: y === anneeCourante }">{{ fmtMetrique(partMoisTable.totaux[y]) }}</td></tr>
            </tfoot>
          </table>
        </div>
      </section>
        </div>
      </div>

      <section class="card ytd-card">
        <div class="card-head">
          <h2 class="card-title">Cumul à date — janvier à {{ MOIS_LONG[moisCourant].toLowerCase() }}</h2>
          <span class="ytd-note">Chaque année cumulée sur les {{ moisYtd }} mêmes mois · {{ metriqueUnite }}</span>
        </div>
        <div class="table-scroll">
          <table class="ytd-tbl">
            <thead><tr><th>Atelier</th><th v-for="y in ANNEES_COMP" :key="y" class="ta-r" :class="{ cur: y === anneeCourante }">{{ y }}</th><th class="ta-r">vs {{ anneeCourante - 1 }}</th><th class="ta-r">vs moy. passée</th></tr></thead>
            <tbody>
              <tr v-for="l in ytdTable.lignes" :key="l.ph">
                <td class="ytd-at">{{ l.ph }}</td>
                <td v-for="y in ANNEES_COMP" :key="y" class="ta-r" :class="{ cur: y === anneeCourante }">{{ fmtMetrique(l.par[y]) }}</td>
                <td class="ta-r" :class="l.pct == null ? '' : (l.pct < 0 ? 'ytd-ko' : 'ytd-ok')">{{ l.pct == null ? "—" : (l.pct > 0 ? "+" : "") + l.pct + " %" }}</td>
                <td class="ta-r" :class="l.pctMoy == null ? '' : (l.pctMoy < 0 ? 'ytd-ko' : 'ytd-ok')">{{ l.pctMoy == null ? "—" : (l.pctMoy > 0 ? "+" : "") + l.pctMoy + " %" }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr class="ytd-tot">
                <td class="ytd-at">Total</td>
                <td v-for="y in ANNEES_COMP" :key="y" class="ta-r" :class="{ cur: y === anneeCourante }">{{ fmtMetrique(ytdTable.tot.par[y]) }}</td>
                <td class="ta-r" :class="ytdTable.tot.pct == null ? '' : (ytdTable.tot.pct < 0 ? 'ytd-ko' : 'ytd-ok')">{{ ytdTable.tot.pct == null ? "—" : (ytdTable.tot.pct > 0 ? "+" : "") + ytdTable.tot.pct + " %" }}</td>
                <td class="ta-r" :class="ytdTable.tot.pctMoy == null ? '' : (ytdTable.tot.pctMoy < 0 ? 'ytd-ko' : 'ytd-ok')">{{ ytdTable.tot.pctMoy == null ? "—" : (ytdTable.tot.pctMoy > 0 ? "+" : "") + ytdTable.tot.pctMoy + " %" }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <div class="pa-row2">
      <section class="card">
        <div class="card-head">
          <h2 class="card-title">Lots fabriqués par atelier — {{ anneeSel }}</h2>
          <button class="btn-exp" @click="exporterExcel" :disabled="!grandTotal" title="Télécharger un fichier Excel (.xlsx)">Exporter Excel</button>
        </div>
        <div class="table-scroll">
          <table class="grid">
            <thead>
              <tr>
                <th class="at-col">Atelier</th>
                <th v-for="(m, i) in MOIS" :key="m" class="mois-col" :class="{ 'mois-actuel-col': i === moisActuelIdx }" :title="m">{{ m.charAt(0) }}</th>
                <th class="tot-col">Total</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="ph in PHASES" :key="ph" :class="{ cond: ph === 'Conditionnement', 'at-row-active': atelierSel === ph }" @click="atelierSel = ph" :title="'Afficher ' + ph + ' dans le graphe'">
                <td class="at-name">{{ ph }}</td>
                <td v-for="(n, i) in matrice[ph]" :key="i" class="num" :class="{ 'mois-actuel-col': i === moisActuelIdx }"
                    :style="n ? { background: 'rgba(15,118,110,' + (0.08 + intensite(n) * 0.55) + ')', color: intensite(n) > 0.6 ? '#fff' : '#0f5c54' } : null">
                  {{ n || '·' }}
                </td>
                <td class="num strong">{{ totalLigne(ph) }}</td>
              </tr>
              <tr v-if="!grandTotal"><td :colspan="14" class="empty">Aucune étape terminée en {{ anneeSel }}. Les lots apparaissent ici dès qu'une phase est saisie « Terminé » (avec sa date) dans Suivi des phases.</td></tr>
            </tbody>
            <tfoot v-if="grandTotal">
              <tr>
                <td class="strong">Total</td>
                <td v-for="(n, i) in totalColonne" :key="i" class="num strong" :class="{ 'mois-actuel-col': i === moisActuelIdx }">{{ n || '·' }}</td>
                <td class="num strong accent">{{ grandTotal }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    <section v-if="projectionsTable.length" class="proj-card">
      <div class="proj-head">
        <h2 class="proj-title">Prévisionnel de fin d'année — {{ anneeCourante }}</h2>
        <span class="proj-sub">réalisé à ce jour, projeté au 31/12 · {{ metriqueUnite }}</span>
      </div>
      <div class="proj-scroll">
        <table class="proj-table">
          <thead>
            <tr>
              <th>Atelier</th>
              <th class="ta-r">Réalisé à ce jour</th>
              <th class="ta-r">Réal. /mois</th>
              <th class="ta-r">Réal. /jour</th>
              <th class="ta-r">Projection {{ anneeCourante }}</th>
              <th class="ta-r">Plan {{ anneeCourante }}</th>
              <th class="ta-r">% du plan</th>
              <th class="ta-r">Reste / plan</th>
              <th class="ta-r">Reste /mois</th>
              <th class="ta-r">Reste /jour</th>
              <th class="ta-r">vs {{ anneeCourante - 1 }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in projectionsTable" :key="r.ph" :class="{ 'proj-on': r.ph === atelierSel }">
              <td class="proj-at">{{ r.ph }}<span v-if="r.methode === 'lineaire'" class="proj-star" title="Sans historique saisonnier : projection linéaire">*</span></td>
              <td class="ta-r">{{ fmt(r.realise) }}</td>
              <td class="ta-r">{{ fmt(Math.round(r.realMens)) }}</td>
              <td class="ta-r" :title="'Régime ' + r.regLabel + ' — ' + fmt(Math.round(r.jEc)) + ' j écoulés / ' + fmt(Math.round(r.jTot)) + ' j sur l\'année'">{{ fmt(Math.round(r.realJour)) }}</td>
              <td class="ta-r proj-val">{{ fmt(r.projTotal) }}</td>
              <td class="ta-r">{{ r.plan ? fmt(r.plan) : '—' }}</td>
              <td class="ta-r" :class="r.pctPlan == null ? '' : (r.pctPlan >= 100 ? 'proj-up' : (r.pctPlan >= 80 ? 'proj-warn' : 'proj-down'))">{{ r.pctPlan != null ? r.pctPlan + ' %' : '—' }}</td>
              <td class="ta-r proj-reste">{{ fmt(r.reste) }}</td>
              <td class="ta-r">{{ fmt(Math.round(r.resteMens)) }}</td>
              <td class="ta-r">{{ fmt(Math.round(r.resteJour)) }}</td>
              <td class="ta-r" :class="r.vsN1 == null ? '' : (r.vsN1 >= 0 ? 'proj-up' : 'proj-down')">
                <template v-if="r.vsN1 != null">{{ r.vsN1 >= 0 ? '+' : '' }}{{ r.vsN1 }} %</template>
                <template v-else>—</template>
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="proj-total">
              <td class="proj-at">Total</td>
              <td class="ta-r">{{ fmt(projTotaux.realise) }}</td>
              <td class="ta-r">{{ fmt(Math.round(projTotaux.realMens)) }}</td>
              <td class="ta-r">{{ fmt(Math.round(projTotaux.realJour)) }}</td>
              <td class="ta-r proj-val">{{ fmt(projTotaux.projTotal) }}</td>
              <td class="ta-r">{{ projTotaux.plan ? fmt(projTotaux.plan) : '—' }}</td>
              <td class="ta-r" :class="projTotaux.pctPlan == null ? '' : (projTotaux.pctPlan >= 100 ? 'proj-up' : (projTotaux.pctPlan >= 80 ? 'proj-warn' : 'proj-down'))">{{ projTotaux.pctPlan != null ? projTotaux.pctPlan + ' %' : '—' }}</td>
              <td class="ta-r proj-reste">{{ fmt(projTotaux.reste) }}</td>
              <td class="ta-r">{{ fmt(Math.round(projTotaux.resteMens)) }}</td>
              <td class="ta-r">{{ fmt(Math.round(projTotaux.resteJour)) }}</td>
              <td class="ta-r" :class="projTotaux.vsN1 == null ? '' : (projTotaux.vsN1 >= 0 ? 'proj-up' : 'proj-down')"><template v-if="projTotaux.vsN1 != null">{{ projTotaux.vsN1 >= 0 ? '+' : '' }}{{ projTotaux.vsN1 }} %</template><template v-else>—</template></td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div class="proj-kpis">
        <div class="proj-kpi"><div class="proj-kpi-v" :class="projKpis.avancement == null ? '' : (projKpis.avancement >= 100 ? 'pk-up' : (projKpis.avancement >= 80 ? 'pk-warn' : 'pk-down'))">{{ projKpis.avancement != null ? projKpis.avancement + ' %' : '—' }}</div><div class="proj-kpi-l">Avancement du plan · projeté fin {{ anneeCourante }}</div></div>
        <div class="proj-kpi"><div class="proj-kpi-v">{{ projKpis.atteignent }}/{{ projKpis.total }}</div><div class="proj-kpi-l">Ateliers atteignant leur plan</div></div>
        <div class="proj-kpi"><div class="proj-kpi-v" :class="projKpis.pire && projKpis.pire.pctPlan < 100 ? 'pk-down' : 'pk-up'">{{ projKpis.pire ? projKpis.pire.pctPlan + ' %' : '—' }}</div><div class="proj-kpi-l">Plus en retard : {{ projKpis.pire ? projKpis.pire.ph : '—' }}</div></div>
        <div class="proj-kpi"><div class="proj-kpi-v" :class="projKpis.vsN1 == null ? '' : (projKpis.vsN1 >= 0 ? 'pk-up' : 'pk-down')">{{ projKpis.vsN1 != null ? (projKpis.vsN1 >= 0 ? '+' : '') + projKpis.vsN1 + ' %' : '—' }}</div><div class="proj-kpi-l">Projection vs {{ anneeCourante - 1 }}</div></div>
      </div>
    </section>
      </div>

            <p class="hint">Chaque cellule = nombre de <strong>lots distincts</strong> ayant <strong>terminé</strong> l'étape ce mois-là. Les <strong>années passées</strong> proviennent de l'<strong>historique importé</strong> (TDB PROD) ; l'<strong>année en cours</strong> est calculée en <strong>temps réel</strong> depuis Suivi des phases. Un même lot compte une fois par atelier.</p>
    </template>

    <div v-if="modalPA" class="modal-overlay" @click="modalPA = null">
      <div class="pa-modal" :class="{ 'pa-modal-xl': paAgrandi }" ref="paModalEl" @click.stop>
        <div class="pa-md-head">
          <div class="pa-md-nav">
            <button class="pa-md-arw" :disabled="!canPrevPA" @click="naviguerMoisPA(-1)" title="Mois précédent">‹</button>
            <h3>{{ atelierSel }} — {{ MOIS_LONG[modalPA.mois] }} {{ modalPA.annee }}</h3>
            <button class="pa-md-arw" :disabled="!canNextPA" @click="naviguerMoisPA(1)" title="Mois suivant">›</button>
          </div>
          <div class="pa-md-actions">
            <button v-if="lotsMoisPA.length" class="pa-md-ico" title="Télécharger le détail des lots en Excel (.xlsx)" @click="exporterLotsPA()"><span class="pa-md-ico-g">⬇</span>Excel</button>
            <button class="pa-md-ico" :title="paAgrandi ? 'Réduire la fenêtre' : 'Agrandir la fenêtre'" @click="basculerTaille()"><span class="pa-md-ico-g">{{ paAgrandi ? '⤡' : '⤢' }}</span>{{ paAgrandi ? 'Réduire' : 'Agrandir' }}</button>
            <button class="pa-md-x" @click="modalPA = null">✕</button>
          </div>
        </div>
        <div class="pa-md-sub"><template v-if="metrique === 'lots'">{{ fmtMetrique(valeurBarrePA) }} lot(s) terminé(s)</template><template v-else-if="metrique === 'boites'">{{ fmtMetrique(valeurBarrePA) }} boîte(s) · valeur nominale</template><template v-else>{{ fmtMetrique(valeurBarrePA) }} · CA nominal</template><span v-if="lotsMoisPA.length"> · {{ lotsMoisPA.length }} lot(s) détaillé(s)</span></div>
        <div v-if="recapPA" class="pa-recap" :class="{ 'pa-recap-3': metrique !== 'lots' }">
          <div class="pa-rc"><div class="pa-rc-l">Plan annuel</div><div class="pa-rc-v">{{ recapPA.planAn == null ? '—' : fmtMetrique(recapPA.planAn) }}</div></div>
          <div class="pa-rc"><div class="pa-rc-l">Réalisé annuel</div><div class="pa-rc-v pa-rc-real">{{ fmtMetrique(recapPA.realAn) }}</div></div>
          <div v-if="metrique !== 'lots'" class="pa-rc"><div class="pa-rc-l">Nombre de lots · année</div><div class="pa-rc-v pa-rc-lots">{{ fmt(lotsReelsPA.an) }}</div></div>
          <div class="pa-rc"><div class="pa-rc-l">Plan du mois</div><div class="pa-rc-v">{{ recapPA.planMois == null ? '—' : fmtMetrique(recapPA.planMois) }}</div></div>
          <div class="pa-rc"><div class="pa-rc-l">Réalisé du mois</div><div class="pa-rc-v pa-rc-real">{{ fmtMetrique(recapPA.realMois) }}</div></div>
          <div v-if="metrique !== 'lots'" class="pa-rc"><div class="pa-rc-l">Nombre de lots · mois</div><div class="pa-rc-v pa-rc-lots">{{ fmt(lotsReelsPA.mois) }}</div></div>
        </div>
        <div class="pa-md-body">
          <p v-if="sourceHistPA && !lotsMoisPA.length" class="pa-note">Valeur issue de l'<strong>historique importé</strong> — le détail des lots n'est pas disponible pour ce mois.</p>
          <div v-else-if="!lotsMoisPA.length" class="empty">Aucun lot pour ce mois.</div>
          <template v-else>
            <div class="pa-sub-h">Analyse par produit <span class="pa-sub-n">{{ produitsMoisPA.liste.length }}</span></div>
            <table class="pa-prodtbl">
              <thead><tr><th>Produit</th><th class="r">Lots</th><th class="r" title="Équivalent des boîtes réelles en lots (boîtes réelles ÷ taille de lot)">Lots réels</th><th class="r">Boîtes</th><th class="r">Boîtes réelles</th><th class="r">CA</th><th class="r">Rdt fab.</th><th class="r">Rdt min</th><th class="r">Rdt max</th><th class="r">Part</th></tr></thead>
              <tbody>
                <tr v-for="(p, i) in produitsMoisPA.liste" :key="'pp' + i">
                  <td class="pp-prod"><b>{{ p.code || '—' }}</b><span class="pp-des">{{ p.desig }}</span></td>
                  <td class="r">{{ p.lots }}</td>
                  <td class="r pp-reel" title="Boîtes réelles ÷ taille de lot">{{ p.lotsReels ? fmtLots(p.lotsReels) : '—' }}</td>
                  <td class="r">{{ p.qte ? fmt(p.qte) : '—' }}</td>
                  <td class="r pp-reel">{{ p.reel ? fmt(p.reel) : '—' }}</td>
                  <td class="r">{{ p.ca ? fmtDA(p.ca) : '—' }}</td>
                  <td class="r pp-rdt">{{ pctR(p.rdtFab) }}</td>
                  <td class="r">{{ pctR(p.rdtMin) }}</td>
                  <td class="r">{{ pctR(p.rdtMax) }}</td>
                  <td class="r pp-part"><span class="pp-bar"><span :style="{ width: p.pct + '%' }"></span></span>{{ p.pct }}%</td>
                </tr>
              </tbody>
              <tfoot><tr><td>Total</td><td class="r">{{ produitsMoisPA.totLots }}</td><td class="r pp-reel">{{ produitsMoisPA.totLotsReels ? fmtLots(produitsMoisPA.totLotsReels) : '—' }}</td><td class="r">{{ fmt(produitsMoisPA.totQte) }}</td><td class="r pp-reel">{{ fmt(produitsMoisPA.totReel) }}</td><td class="r">{{ fmtDA(produitsMoisPA.totCa) }}</td><td class="r pp-rdt">{{ pctR(produitsMoisPA.totRdtFab) }}</td><td class="r">{{ pctR(produitsMoisPA.totRdtMin) }}</td><td class="r">{{ pctR(produitsMoisPA.totRdtMax) }}</td><td class="r">100%</td></tr></tfoot>
            </table>

            <div class="pa-sub-h">Analyse par partenaire <span class="pa-sub-n">{{ partenairesMoisPA.liste.length }}</span></div>
            <table class="pa-prodtbl">
              <thead><tr><th>Donneur d'ordre</th><th class="r">Lots</th><th class="r">Boîtes</th><th class="r">CA</th><th class="r">Part</th></tr></thead>
              <tbody>
                <tr v-for="(p, i) in partenairesMoisPA.liste" :key="'part' + i">
                  <td class="pp-prod"><b :class="{ 'pp-sans': p.sans }">{{ p.nom }}</b></td>
                  <td class="r">{{ p.lots }}</td>
                  <td class="r">{{ p.qte ? fmt(p.qte) : '—' }}</td>
                  <td class="r">{{ p.ca ? fmtDA(p.ca) : '—' }}</td>
                  <td class="r pp-part"><span class="pp-bar pp-bar-part"><span :style="{ width: p.pct + '%' }"></span></span>{{ p.pct }}%</td>
                </tr>
              </tbody>
              <tfoot><tr><td>Total</td><td class="r">{{ partenairesMoisPA.totLots }}</td><td class="r">{{ fmt(partenairesMoisPA.totQte) }}</td><td class="r">{{ fmtDA(partenairesMoisPA.totCa) }}</td><td class="r">100%</td></tr></tfoot>
            </table>

            <div class="pa-sub-h">Détail des lots <span class="pa-sub-n">{{ lotsMoisPA.length }}</span></div>
            <table class="pa-table">
              <tbody>
                <tr v-for="(l, i) in lotsMoisPA" :key="'l' + i">
                  <td class="pa-lot">{{ l.lot }}</td>
                  <td class="pa-code">{{ l.code }}</td>
                  <td class="pa-des">{{ l.desig }}</td>
                  <td class="pa-part-c">{{ l.part || '—' }}</td>
                  <td class="pa-qte">{{ l.qte != null ? fmt(l.qte) + ' bts' : '—' }}</td>
                  <td class="pa-reel-c">{{ l.fab ? fmt(l.fab) + ' bts' : '—' }}</td>
                  <td class="pa-rdt-c" :class="{ 'pa-rdt-ko': rdtAnomal(l) }" :title="rdtAnomal(l) ? 'Rendement hors bande plausible (50–110 %) — vérifier la quantité théorique et les boîtes fabriquées de l\'OF' : ''">{{ pctR(rdtLot(l)) }}</td>
                </tr>
              </tbody>
            </table>
          </template>
          <p v-if="sourceHistPA && lotsMoisPA.length" class="pa-note">Note : la valeur du graphe vient de l'<strong>historique importé</strong> ; la liste ci-dessus est le détail <strong>temps réel</strong> — les deux peuvent différer.</p>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pa-page { color: #1b2733; }
.pa-layout { display: flex; gap: 8px; align-items: stretch; margin-bottom: 5px; }
.pa-side { flex: 0 0 275px; border: 1px solid #e2e8f0; border-radius: 12px; background: #fff; align-self: stretch; overflow: hidden; }
.pa-content { flex: 1; min-width: 0; }
.zone-bar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 0 0 10px; }
.zone-bar .zone-lbl { font-size: 12px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: .03em; }
.zone-bar .zone-chip { border: 1px solid #cbd5e1; background: #fff; color: #475569; border-radius: 20px; padding: 5px 12px; font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap; }
.zone-bar .zone-chip:hover { border-color: #0f766e; }
.zone-bar .zone-chip.on { background: #f0fdfa; border-color: #0f766e; color: #0f766e; }
.zone-bar .zone-reset { border: 0; background: transparent; color: #0f766e; font-size: 12px; font-weight: 700; cursor: pointer; text-decoration: underline; }
.pa-row2 { display: flex; gap: 10px; align-items: stretch; margin-bottom: 8px; }
.pa-row2 > .card, .pa-row2 > .proj-card { flex: 1 1 0; min-width: 0; margin-bottom: 0; display: flex; flex-direction: column; }
@media (max-width: 1100px) { .pa-row2 { flex-direction: column; } .pa-row2 > .card, .pa-row2 > .proj-card { width: 100%; } }
.side-sec { padding: 10px 12px; border-bottom: 1px solid #eef2f6; }
.side-sec:last-child { border-bottom: none; }
.side-lbl { font-size: 10px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: #94a3b8; margin-bottom: 7px; }
.side-tg { display: flex; flex-direction: column; gap: 5px; }
.side-tg button { background: #f8fafc; border: 1.5px solid #e2e8f0; border-radius: 8px; font: inherit; font-size: 12px; font-weight: 600; color: #64748b; padding: 6px 10px; cursor: pointer; text-align: left; }
.side-tg button:hover { background: #eef2f7; }
.side-tg button.on { background: #0f766e; border-color: #0f766e; color: #fff; }
.side-2col { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
.side-2col button { font-size: 10.5px; padding: 6px 6px; text-align: center; white-space: normal; line-height: 1.15; }
.side-select { width: 100%; padding: 7px 9px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; font-weight: 600; color: #1b2733; background: #fff; box-sizing: border-box; cursor: pointer; }
.side-annees2 { display: flex; flex-wrap: nowrap; gap: 3px; }
.side-annees2 .an-btn { display: inline-flex; align-items: center; justify-content: center; gap: 3px; font: inherit; font-size: 10px; font-weight: 600; padding: 5px 3px; border: 1px solid #cbd5e1; border-radius: 7px; background: #fff; color: #475569; cursor: pointer; flex: 1; min-width: 0; }
.side-annees2 .an-btn.on { border-color: #0f766e; background: #f0fdfa; color: #0f766e; }
.side-annees2 .an-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }
.side-annees { flex-direction: row; flex-wrap: wrap; }
.side-annees button { flex: 1; min-width: 44px; text-align: center; padding: 7px 4px; }
@media (max-width: 820px) { .pa-layout { flex-direction: column; } .pa-side { flex-basis: auto; width: 100%; position: static; } .side-tg { flex-direction: row; flex-wrap: wrap; } .side-tg button { flex: 1; } }
.annee { display: flex; flex-direction: column; font-size: 12px; font-weight: 600; color: #475569; gap: 5px; }
.annee select { font-size: 14px; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; font-weight: 600; color: #1b2733; }
.alert { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; padding: 10px 12px; border-radius: 8px; font-size: 14px; margin: 0 0 12px; }
.muted { color: #94a3b8; }

.kpi-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 8px; }
.kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 9px; padding: 6px 10px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.pk-sites { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 5px 8px; margin: 0 0 5px; }
.pk-sites-lbl { font-size: 9.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .05em; color: #64748b; }
.pk-sbtn { font: inherit; font-size: 11.5px; font-weight: 700; padding: 3px 8px; border: 1.5px solid; border-radius: 6px; background: #fff; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; }
.pk-sbtn:hover:not(.on) { background: #f8fafc; }
.pk-sbtn-ct { font-size: 9.5px; font-weight: 800; padding: 0 5px; border-radius: 8px; min-width: 18px; text-align: center; background: rgba(255,255,255,.25); }
.pk-sbtn:not(.on) .pk-sbtn-ct { background: #f1f5f9; color: inherit; }
.pk-sites-info { font-size: 10.5px; color: #64748b; font-weight: 600; margin-left: 3px; }
.prod-kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 7px; margin-bottom: 3px; }
.pk-card { border: 1px solid #e2e8f0; border-radius: 9px; padding: 7px 10px; background: #fff; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.pk-plan { border-top: 2px solid #94a3b8; }
.pk-real { border-top: 2px solid #0f766e; background: #f6fdfb; }
.pk-h { font-size: 11.5px; font-weight: 800; color: #334155; margin-bottom: 4px; }
.pk-sub { font-weight: 600; color: #94a3b8; font-size: 10px; }
.pk-row { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; padding: 1px 0; border-top: 1px dashed #eef2f6; }
.pk-row:first-of-type { border-top: 0; }
.pk-l { font-size: 9.5px; color: #94a3b8; font-weight: 700; text-transform: uppercase; letter-spacing: .02em; }
.pk-v { font-size: 13.5px; font-weight: 800; color: #1e293b; font-variant-numeric: tabular-nums; text-align: right; }
.pk-real .pk-v { color: #0f766e; }
.pk-real .pk-v.pk-th { color: #64748b; font-weight: 700; font-size: 12.5px; }
.pk-row-pct { border-top: 1px solid #e2e8f0; margin-top: 2px; padding-top: 3px; }
.pk-v.pk-pct { font-size: 13px; }
.pk-v.pk-pct-bad { color: #b91c1c; }
.pk-v.pk-pct-warn { color: #b45309; }
.pk-v.pk-pct-ok { color: #047857; }
.prod-kpis-note { font-size: 10px; color: #94a3b8; margin: 0 0 8px; }
@media (max-width: 900px) { .prod-kpis { grid-template-columns: repeat(2, 1fr); } }
@media (max-width: 520px) { .prod-kpis { grid-template-columns: 1fr; } }
.kpi-top { display: flex; align-items: center; gap: 10px; }
.kpi-ic { width: 26px; height: 26px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; flex: none; }
.kpi-ic svg { width: 15px; height: 15px; }
.kpi-val { font-size: 14px; font-weight: 700; letter-spacing: -0.02em; }
.kpi-val.accent { color: #0f766e; }
.kpi-lbl { font-size: 10.5px; color: #64748b; margin-top: 3px; }

.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 9px; padding: 6px 9px; margin-bottom: 6px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.card-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.card-title { margin: 0; font-size: 12.5px; }
.pa-metric-tg { margin-left: auto; display: inline-flex; gap: 0; border: 1px solid #cbd5e1; border-radius: 9px; overflow: hidden; background: #f8fafc; flex-wrap: nowrap; }
.pa-metric-tg button { font: inherit; font-size: 11px; font-weight: 600; padding: 6px 12px; border: 0; border-left: 1px solid #e2e8f0; background: transparent; color: #64748b; cursor: pointer; white-space: nowrap; transition: all .12s; }
.pa-metric-tg button:first-child { border-left: 0; }
.pa-metric-tg button:hover { background: #f0fdfa; color: #0f766e; }
.pa-metric-tg button.on { background: #0f766e; color: #fff; }
.btn-exp { margin-left: auto; font-size: 13px; padding: 7px 12px; border: 1px solid #0f766e; border-radius: 8px; background: #fff; color: #0f766e; font-weight: 600; cursor: pointer; white-space: nowrap; }
.btn-exp:hover { background: #ecfdf5; }
.btn-exp:disabled { opacity: .45; cursor: not-allowed; }

.table-scroll { overflow-x: auto; }
table.grid { width: 100%; border-collapse: collapse; font-size: 8.5px; table-layout: fixed; }
table.grid th { text-align: center; font-size: 7px; text-transform: uppercase; letter-spacing: .02em; color: #64748b; padding: 1px 2px; border-bottom: 2px solid #e2e8f0; white-space: nowrap; }
table.grid th.at-col { text-align: left; }
table.grid td { padding: 1px 2px; border-bottom: 1px solid #eef2f6; white-space: nowrap; }
.at-col { min-width: 60px; width: 60px; }
.mois-col { width: 12px; }
.tot-col { width: 32px; }
.at-name { font-weight: 600; color: #1b2733; font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: block; }
.num { text-align: center; font-variant-numeric: tabular-nums; border-radius: 6px; }
.num.strong { font-weight: 700; }
.accent { color: #0f766e; }
tr.cond .at-name { color: #0f766e; }
tr.cond td { border-top: 1px solid #cbd5e1; }
table.grid tfoot td { border-top: 2px solid #e2e8f0; border-bottom: 0; background: #f8fafc; }
.empty { color: #94a3b8; text-align: center; padding: 18px; font-style: italic; white-space: normal; }
.hint { color: #64748b; font-size: 10px; margin-top: 4px; }
.filtres { display: flex; flex-direction: column; gap: 12px; margin-bottom: 10px; }
.filtre-groupe { display: flex; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
.filtre-lbl { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .03em; color: #64748b; padding-top: 8px; min-width: 58px; }
.btn-row { display: flex; flex-wrap: wrap; gap: 7px; }
.btn-row button { font-size: 13px; font-weight: 600; padding: 6px 12px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #475569; cursor: pointer; transition: all .15s ease; display: inline-flex; align-items: center; gap: 6px; }
.btn-row button:hover { border-color: #0f766e; color: #0f766e; }
.btn-row button.on { background: #0f766e; border-color: #0f766e; color: #fff; }
.an-dot { width: 12px; height: 3px; border-radius: 2px; display: inline-block; }
.btn-row button.an-btn.on .an-dot { background: #fff; }
.chart-titre { font-size: 11.5px; font-weight: 700; color: #0f766e; margin: 1px 0; display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.chart-toggles { display: inline-flex; gap: 4px; }
.ct-btn { font: inherit; font-size: 11px; font-weight: 700; color: #475569; background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 7px; padding: 4px 9px; cursor: pointer; }
.ct-btn:hover { background: #e2e8f0; }
.ct-btn.on { background: #0f766e; border-color: #0f766e; color: #fff; }
.ct-btn.ct-all { border-color: #c7d2fe; color: #4338ca; background: #eef2ff; }
.ct-btn.ct-all.on { background: #4338ca; border-color: #4338ca; color: #fff; }
.chart-legend { display: flex; flex-wrap: wrap; gap: 14px; align-items: center; margin: 4px 0 2px; padding: 6px 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 11px; color: #334155; }
.cl-item { display: inline-flex; align-items: center; gap: 6px; }
.cl-item b { font-weight: 700; }
.cl-item.cl-note { color: #94a3b8; font-weight: 500; }
.chart-mode-note { font-size: 10.5px; color: #94a3b8; margin: 4px 0 0; font-style: italic; }
.chart-wrap { margin-top: 2px; position: relative; }
.chart-legend-inline { position: absolute; top: 2px; right: 6px; z-index: 2; margin: 0; padding: 4px 8px; background: rgba(255,255,255,0.92); border: 1px solid #e2e8f0; border-radius: 6px; font-size: 10.5px; color: #475569; gap: 10px; flex-wrap: nowrap; }
.chart-legend-inline .cl-item { display: inline-flex; align-items: center; gap: 4px; }

@media (max-width: 700px) {
  .kpi-grid { grid-template-columns: 1fr; }
}
.modal-overlay { position: fixed; inset: 0; background: rgba(15,23,42,.45); display: flex; align-items: center; justify-content: center; z-index: 100; padding: 20px; }
.pa-modal { background: #fff; border-radius: 14px; width: min(600px, 100%); max-width: 100%; max-height: 88vh; min-width: 340px; min-height: 220px; display: flex; flex-direction: column; box-shadow: 0 20px 50px rgba(0,0,0,.3); resize: both; overflow: hidden; }
.pa-modal.pa-modal-xl { width: min(1100px, 100%); max-height: 94vh; }
.pa-md-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 14px 18px 10px; }
.pa-md-head h3 { margin: 0; font-size: 15.5px; }
.pa-md-nav { display: flex; align-items: center; gap: 10px; min-width: 0; }
.pa-md-arw { flex: none; width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center; background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 18px; line-height: 1; color: #0f766e; cursor: pointer; transition: all .12s; }
.pa-md-arw:hover:not(:disabled) { background: #0f766e; border-color: #0f766e; color: #fff; }
.pa-md-arw:disabled { color: #cbd5e1; cursor: default; }
.pa-md-actions { display: flex; align-items: center; gap: 6px; flex: none; }
.pa-md-ico { display: inline-flex; align-items: center; gap: 5px; background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 8px; padding: 4px 10px; font: inherit; font-size: 11.5px; font-weight: 700; color: #475569; cursor: pointer; white-space: nowrap; transition: all .12s; }
.pa-md-ico:hover { background: #e2e8f0; color: #0f766e; }
.pa-md-ico-g { font-size: 14px; line-height: 1; }
.pa-md-x { background: none; border: 0; font-size: 17px; color: #94a3b8; cursor: pointer; }
.pa-md-sub { padding: 8px 18px; font-size: 12.5px; color: #64748b; border-top: 1px solid #f1f5f9; border-bottom: 1px solid #f1f5f9; }
.pa-recap { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; padding: 12px 18px 2px; }
.pa-recap.pa-recap-3 { grid-template-columns: repeat(3, 1fr); }
.pa-rc { border: 1px solid #e2e8f0; border-radius: 10px; padding: 8px 10px; background: #f8fafc; text-align: center; }
.pa-rc-l { font-size: 10px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: .02em; }
.pa-rc-v { font-size: 18px; font-weight: 800; color: #334155; margin-top: 2px; font-variant-numeric: tabular-nums; }
.pa-rc-v.pa-rc-real { color: #0f766e; }
.pa-rc-v.pa-rc-lots { color: #4338ca; }
@media (max-width: 520px) { .pa-recap, .pa-recap.pa-recap-3 { grid-template-columns: repeat(2, 1fr); } }
.pa-md-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 6px 18px 16px; }
.pa-table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
.pa-table td { padding: 7px 8px; border-bottom: 1px solid #f1f5f9; }
.pa-qte { text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; color: #0f766e; white-space: nowrap; }
.pa-reel-c { text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; color: #0369a1; white-space: nowrap; }
.pa-rdt-c { text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; color: #0f172a; white-space: nowrap; }
.pa-rdt-c.pa-rdt-ko { color: #b91c1c; }
.pa-sub-h { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: .04em; color: #94a3b8; margin: 12px 0 6px; }
.pa-sub-n { background: #f1f5f9; color: #475569; border-radius: 999px; padding: 1px 7px; font-size: 10px; font-weight: 700; margin-left: 4px; }
.pa-prodtbl { width: 100%; border-collapse: collapse; font-size: 12.5px; margin-bottom: 2px; }
.pa-prodtbl th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .03em; color: #94a3b8; font-weight: 800; padding: 4px 8px; border-bottom: 1px solid #e2e8f0; }
.pa-prodtbl th.r, .pa-prodtbl td.r { text-align: right; }
.pa-prodtbl td { padding: 6px 8px; border-bottom: 1px solid #f1f5f9; font-variant-numeric: tabular-nums; }
.pa-prodtbl tfoot td { font-weight: 800; border-top: 1px solid #cbd5e1; border-bottom: 0; color: #334155; }
.pp-prod b { color: #0f172a; }
.pp-des { color: #94a3b8; margin-left: 6px; font-size: 11.5px; }
.pp-part { white-space: nowrap; color: #475569; font-weight: 700; }
.pa-prodtbl td.pp-rdt { font-weight: 800; color: #0f172a; }
.pa-prodtbl td.pp-reel { font-weight: 700; color: #0f766e; }
.pp-bar { display: inline-block; width: 42px; height: 6px; background: #eef2f6; border-radius: 3px; overflow: hidden; vertical-align: middle; margin-right: 6px; }
.pp-bar > span { display: block; height: 100%; background: #0f766e; border-radius: 3px; }
.pa-lot { font-family: ui-monospace, monospace; font-weight: 700; white-space: nowrap; }
.pa-code { font-family: ui-monospace, monospace; font-weight: 600; color: #0f766e; white-space: nowrap; }
.pa-des { color: #475569; }
.pa-part-c { color: #7c3aed; font-weight: 600; white-space: nowrap; }
.pp-bar-part > span { background: #7c3aed; }
.pp-sans { color: #94a3b8; font-weight: 600; }
.pa-note { font-size: 12.5px; color: #92400e; background: #fffbeb; border: 1px solid #fde68a; padding: 8px 10px; border-radius: 7px; margin: 10px 0 0; }
.proj-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 7px 10px; margin-top: 0; box-shadow: 0 1px 3px rgba(0,0,0,.04); }
.proj-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
.proj-title { margin: 0; font-size: 13px; color: #161c2e; }
.proj-sub { font-size: 12.5px; color: #64748b; }
.proj-scroll { overflow-x: auto; }
.proj-table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
.proj-table th { text-align: left; font-size: 8.5px; text-transform: uppercase; letter-spacing: .02em; color: #64748b; padding: 3px 5px; border-bottom: 2px solid #e2e8f0; white-space: nowrap; }
.proj-table td { padding: 2px 5px; border-bottom: 1px solid #f1f5f9; }
.proj-table .ta-r { text-align: right; font-variant-numeric: tabular-nums; }
.proj-at { font-weight: 600; color: #1a2233; font-size: 11px; white-space: nowrap; }
.proj-val { font-weight: 800; color: #0f766e; }
.proj-reste { color: #475569; }
.proj-on { background: #f0fdfa; }
.proj-on .proj-at { color: #0f766e; }
.proj-up { color: #047857; font-weight: 700; }
.proj-down { color: #b91c1c; font-weight: 700; }
.proj-warn { color: #b45309; font-weight: 700; }
.proj-star { color: #b45309; font-weight: 800; cursor: help; }
.proj-note { font-size: 12px; color: #64748b; line-height: 1.5; margin: 12px 0 0; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 9px; padding: 9px 12px; }
.pa-atelier-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; }
.pa-atelier-lbl { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .08em; color: #64748b; white-space: nowrap; }
.side-metric-tg { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; }
.side-metric-tg button { border: 1px solid #e2e8f0; background: #fff; border-radius: 8px; padding: 7px 4px; font: inherit; font-size: 10.5px; font-weight: 600; color: #64748b; cursor: pointer; white-space: normal; text-align: center; line-height: 1.2; transition: all .12s; }
.side-metric-tg button:hover { border-color: #99f6e4; background: #f0fdfa; }
.side-metric-tg button.on { background: #0f766e; border-color: #0f766e; color: #fff; box-shadow: 0 2px 6px rgba(15,118,110,.28); }
.pa-atelier-tg { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; }
.pa-atelier-tg button { border: 1px solid #e2e8f0; background: #fff; border-radius: 8px; padding: 6px 4px; font: inherit; font-size: 10px; font-weight: 600; color: #64748b; cursor: pointer; white-space: normal; text-align: center; line-height: 1.2; transition: all .12s; }
.pa-atelier-tg button:hover { border-color: #99f6e4; background: #f0fdfa; }
.pa-atelier-tg button.on { background: #0f766e; border-color: #0f766e; color: #fff; box-shadow: 0 2px 6px rgba(15,118,110,.28); }
.pa-part-tg { grid-template-columns: repeat(3, 1fr); }
.pa-part-tg button { text-align: center; font-size: 10px; padding: 6px 4px; }
.pa-part-tg .pa-part-all { grid-column: 1 / -1; }
.pa-filter-note { margin: 8px 2px 0; font-size: 11.5px; color: #7c3aed; background: #faf5ff; border: 1px solid #ede9fe; border-radius: 8px; padding: 7px 11px; }
.synth-box { margin-top: 10px; border-top: 1px dashed #e2e8f0; padding-top: 8px; }
.synth-h { font-size: 11.5px; font-weight: 800; color: #0f766e; margin-bottom: 6px; }
.synth-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 7px; }
.synth-card { border: 1px solid #e8edf3; border-radius: 9px; padding: 7px 10px; background: #fff; }
.synth-an { display: flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 800; color: #0f172a; margin-bottom: 5px; }
.synth-dot { width: 9px; height: 9px; border-radius: 2px; flex: none; }
.synth-stat { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; padding: 1px 0; border-top: 1px solid #f1f5f9; }
.synth-stat:first-of-type { border-top: 0; }
.synth-lbl { font-size: 10px; color: #64748b; font-weight: 600; white-space: nowrap; }
.synth-up { color: #15803d; }
.synth-dn { color: #b45309; }
.synth-val { font-size: 11.5px; font-weight: 700; color: #0f172a; text-align: right; }
.synth-val em { font-style: normal; color: #0f766e; font-weight: 800; margin-left: 5px; }
.pa-part-tg button:hover { border-color: #ddd6fe; background: #faf5ff; }
.pa-part-tg button.on { background: #7c3aed; border-color: #7c3aed; color: #fff; box-shadow: 0 2px 6px rgba(124,58,237,.28); }
.side-reset { float: right; color: #7c3aed; cursor: pointer; font-size: 9.5px; font-weight: 800; letter-spacing: 0; text-transform: none; }
.side-reset:hover { text-decoration: underline; }

/* ===== Design moderne ===== */
.kpi { border-radius: 13px; border-top: 3px solid #14b8a6; box-shadow: 0 4px 14px rgba(16,24,40,.06), 0 1px 3px rgba(16,24,40,.04); background: linear-gradient(158deg, #ffffff, #fbfcff); transition: box-shadow .2s ease, transform .2s ease; padding: 10px 13px; }
.kpi:hover { box-shadow: 0 12px 26px rgba(16,24,40,.12); transform: translateY(-2px); }
.kpi-val { font-size: 18px; font-variant-numeric: tabular-nums; }
.kpi-ic { border-radius: 11px !important; box-shadow: 0 4px 10px rgba(16,24,40,.14) !important; }
.card { border-radius: 14px; box-shadow: 0 4px 14px rgba(16,24,40,.05), 0 1px 3px rgba(16,24,40,.04); }
.card-title { position: relative; padding-left: 13px; font-weight: 800; }
.card-title::before { content: ''; position: absolute; left: 0; top: 2px; bottom: 2px; width: 4px; border-radius: 2px; background: linear-gradient(180deg, #2dd4bf, #0d9488); }
.pa-side { border-radius: 14px; box-shadow: 0 4px 14px rgba(16,24,40,.05); }
table.grid tbody tr:nth-child(even) td { background: #fafbfe; }
table.grid tbody tr:hover td { background: #eef6f5; }
.pa-atelier-tg button.on, .side-sec button.on { box-shadow: 0 2px 8px rgba(15,118,110,.25); }
.pa-page { zoom: 0.65; }
.pa-row2 > .card { flex: 1 1 0; }
.pa-row2 > .proj-card { flex: 1.3 1 0; }
.pa-row2 > .card table.grid tbody tr { cursor: pointer; }
.at-row-active .at-name { color: #0f766e; font-weight: 800; box-shadow: inset 3px 0 0 #0f766e; }
.at-row-active td { background: #f0fdfa !important; color: #0f172a !important; }

/* ===== Alignement parfait des deux tableaux ===== */
.pa-row2 .card-head, .pa-row2 .proj-head { height: 34px; min-height: 34px; max-height: 34px; box-sizing: border-box; margin-bottom: 10px; align-items: center; overflow: hidden; flex-wrap: nowrap; }
.pa-row2 table.grid thead, .pa-row2 .proj-table thead { display: table-header-group; }
.pa-row2 table.grid thead th, .pa-row2 .proj-table thead th { height: 34px; box-sizing: border-box; vertical-align: bottom; padding-top: 0; padding-bottom: 5px; line-height: 1.1; }
.pa-row2 table.grid tbody tr, .pa-row2 .proj-table tbody tr { height: 23px; }
.pa-row2 table.grid tbody td, .pa-row2 .proj-table tbody td { height: 23px; max-height: 23px; box-sizing: border-box; padding-top: 0; padding-bottom: 0; line-height: 23px; vertical-align: middle; white-space: nowrap; overflow: hidden; }
.pa-row2 table.grid tfoot td, .pa-row2 .proj-table tfoot td { height: 23px; box-sizing: border-box; padding-top: 0; padding-bottom: 0; line-height: 23px; }
th.mois-actuel-col { background: #fef3c7; color: #b45309; font-weight: 800; }
td.mois-actuel-col { box-shadow: inset 2px 0 0 #f59e0b, inset -2px 0 0 #f59e0b; }
tbody tr:first-child td.mois-actuel-col { box-shadow: inset 2px 0 0 #f59e0b, inset -2px 0 0 #f59e0b, inset 0 2px 0 #f59e0b; }

/* ===== Alignement forcé des lignes (identiques dans les 2 tableaux) ===== */
.pa-row2 table.grid tbody tr, .pa-row2 .proj-table tbody tr { height: 22px !important; }
.pa-row2 table.grid tbody td, .pa-row2 .proj-table tbody td { height: 22px !important; line-height: 22px !important; padding-top: 0 !important; padding-bottom: 0 !important; vertical-align: middle !important; }
.pa-row2 .at-name { display: inline-block !important; vertical-align: middle !important; line-height: 22px !important; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pa-row2 .num, .pa-row2 .proj-at, .pa-row2 table.grid tbody td *, .pa-row2 .proj-table tbody td * { line-height: 22px !important; }
.proj-total td { font-weight: 800; border-top: 2px solid #cbd5e1; background: #f1f5f9; }
.proj-total .proj-val { color: #0f766e; }
.proj-kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 10px; }
.proj-kpi { background: linear-gradient(158deg, #ffffff, #f8fafc); border: 1px solid #eef1f6; border-radius: 11px; padding: 9px 11px; box-shadow: 0 2px 8px rgba(16,24,40,.05); }
.proj-kpi-v { font-size: 19px; font-weight: 800; color: #1e293b; font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
.proj-kpi-l { font-size: 10px; color: #64748b; font-weight: 600; margin-top: 2px; }
.pk-up { color: #15803d; } .pk-warn { color: #b45309; } .pk-down { color: #dc2626; }
/* Comparaison YTD */
.ytd-card { margin-bottom: 14px; }
.ytd-note { font-size: 11px; color: #94a3b8; font-weight: 600; }
.ytd-tbl { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.ytd-tbl th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .02em; color: #64748b; font-weight: 800; padding: 5px 8px; border-bottom: 2px solid #e2e8f0; white-space: nowrap; }
.ytd-tbl td { padding: 4px 8px; border-bottom: 1px solid #eef2f6; color: #1e293b; white-space: nowrap; }
.ytd-tbl .ta-r { text-align: right; }
.ytd-tbl .ytd-at { font-weight: 600; }
.ytd-tbl .cur { background: #f0fdfa; font-weight: 800; color: #0f766e; }
.ytd-tbl .ytd-ok { color: #15803d; font-weight: 800; }
.ytd-tbl .ytd-ko { color: #dc2626; font-weight: 800; }
.ytd-tbl .ytd-tot td { border-top: 2px solid #e2e8f0; border-bottom: none; font-weight: 800; background: #f8fafc; }
</style>
