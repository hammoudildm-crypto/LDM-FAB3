<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'

// ===================================================================
//  Relevé des paramètres en cours de process — type dossier de lot
//  Phases pilotées par la GAMME du produit (produits.gamme).
// ===================================================================

// Catalogue des phases de fabrication. La gamme d'un produit (produits.gamme)
// peut stocker soit la clé, soit le nom de la phase (selon la fiche) : on
// reconnaît les deux, accents et granulation/séchage fusionnés compris.
const PHASE_DEF = [
  { k: 'pesee', nom: 'Pesée', alias: ['pesee'] },
  { k: 'granulation_sechage', nom: 'Granulation & Séchage', alias: ['granulation et sechage', 'granulation & sechage', 'granulation sechage', 'granulation', 'sechage'] },
  { k: 'tamisage_melange', nom: 'Tamisage & Mélange', alias: ['tamisage et melange', 'tamisage & melange', 'tamisage melange', 'melange', 'tamisage'] },
  { k: 'compression', nom: 'Compression', alias: ['compression'] },
  { k: 'remplissage_gelules', nom: 'Remplissage des gélules', alias: ['remplissage des gelules', 'remplissage gelules', 'remplissage', 'gelules', 'gelule'] },
  { k: 'pelliculage', nom: 'Pelliculage', alias: ['pelliculage'] },
  { k: 'melange_creme_pommade', nom: 'Mélange crème & pommade', alias: ['melange creme pommade', 'melange creme & pommade', 'creme', 'pommade'] },
  { k: 'conditionnement', nom: 'Conditionnement', alias: ['conditionnement'] },
]
const GAMME_DEFAUT = ['pesee', 'tamisage_melange', 'compression', 'pelliculage']
const OP_SUP = ['Opérateur', 'Superviseur']

function slug(s) { return String(s).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ') }
// une entrée de gamme (clé, nom ou objet) -> { k, nom }
function matchPhase(entry) {
  const s = slug(typeof entry === 'object' && entry ? (entry.k || entry.key || entry.nom || entry.name || '') : entry)
  if (!s) return null
  for (const d of PHASE_DEF) if (d.k === s || d.alias.includes(s)) return { k: d.k, nom: d.nom }
  return { k: 'autre:' + s, nom: (typeof entry === 'string' ? entry : s) }  // phase hors catalogue : affichée telle quelle
}
// gamme (array de clés/noms, string séparée, ou vide) -> [{k, nom}] sans doublon
function gammeToPhases(g) {
  let arr = Array.isArray(g) ? g : (typeof g === 'string' && g.trim() ? g.split(/[,;|]/) : [])
  const seen = new Set(), out = []
  for (const e of arr) { const d = matchPhase(e); if (d && !seen.has(d.k)) { seen.add(d.k); out.push(d) } }
  return out
}
function resoudreGamme(opsG, refG) { let ph = gammeToPhases(opsG); if (!ph.length) ph = gammeToPhases(refG); return ph.length ? ph : gammeToPhases(GAMME_DEFAUT) }
// Référence d'instruction par phase (affichée si présente)
const PHASE_REF = { granulation_sechage: 'IF PFSER14 · v04 · AQ-SOP-108-02/FRM3' }

// -------------------------------------------------------------------
//  TEMPLATES : modèle de paramètres par clé de phase.
//  Une phase sans entrée ici s'affiche « modèle à définir ».
//   type 'checklist' = items Oui/Non ; 'ponctuel' = valeurs uniques ;
//   'periodique' = relevés horodatés (grille). Param : min/max (plage jugée),
//   bool (Oui/Non), eq (valeur attendue), heure (HH:MM), consigne (texte).
// -------------------------------------------------------------------
const TEMPLATES = {
  granulation_sechage: [
    { nom: 'Mélange à sec — Matières', code: '12.1.1', type: 'checklist', visas: OP_SUP, source: 'formule', phase: 'granulation_sechage',
      col: 'Matières introduites dans le granulateur (depuis la formule du produit)', items: [] },
    { nom: 'Mélange à sec — Paramètres', code: '12.1', type: 'ponctuel', visas: OP_SUP, params: [
      { nom: 'Fermeture du granulateur mélangeur vérifiée', bool: true, consigne: 'Oui' },
      { nom: 'Mélange démarré avec les paramètres ci-dessous', bool: true, consigne: 'Oui' },
      { nom: 'Vitesse impulseur', unite: 'RPM', min: 70, max: 90, consigne: '80 ± 10' },
      { nom: 'Hachoir', unite: 'On/Off', eq: 'Off', consigne: 'Off' },
      { nom: 'Température produit à la fin de phase', unite: '°C', min: 23, max: 26, consigne: '23,0 – 26,0' },
      { nom: 'Début du mélange', heure: true, consigne: 'À noter' },
      { nom: 'Fin du mélange', heure: true, consigne: 'À noter' },
      { nom: 'Durée du mélange', unite: 'min', consigne: '15' }] },
    { nom: 'Mouillage (pulvérisation)', code: '12.2', type: 'ponctuel', visas: OP_SUP, params: [
      { nom: 'Quantité d\'eau purifiée', unite: 'kg', consigne: '7,2' },
      { nom: 'Vitesse impulseur', unite: 'tr/min', min: 70, max: 90, consigne: '80 ± 10 (cible 80)' },
      { nom: 'Hachoir', unite: 'On/Off', eq: 'Off', consigne: 'Off' },
      { nom: 'Référence buse de pulvérisation', eq: 'UNIJET 8003', consigne: 'UNIJET 8003' },
      { nom: 'Pression de pulvérisation', unite: 'bar', consigne: '2,0' },
      { nom: 'Débit du fluide de granulation', unite: 'kg/min', consigne: '0,88' },
      { nom: 'Durée d\'introduction de l\'eau', unite: 'min', consigne: '8' },
      { nom: 'Durée de phase', unite: 'min', consigne: '8' },
      { nom: 'Température produit fin de phase', unite: '°C', min: 25, max: 27, consigne: '25 – 27' }] },
    { nom: 'Granulation', code: '12.3', type: 'ponctuel', visas: OP_SUP, params: [
      { nom: 'Vitesse impulseur', unite: 'tr/min', min: 70, max: 90, consigne: '80 ± 10 (cible 80)' },
      { nom: 'Hachoir', unite: 'On/Off', eq: 'Off', consigne: 'Off' },
      { nom: 'Durée de granulation', unite: 'min', min: 17, max: 22, consigne: '17 – 22' },
      { nom: 'Début de granulation', heure: true, consigne: 'À noter' },
      { nom: 'Fin de granulation', heure: true, consigne: 'À noter' },
      { nom: 'Température produit fin de phase', unite: '°C', min: 26, max: 30.5, consigne: '26 – 30,5' }] },
    { nom: 'Mouillage & granulation additionnelle', code: '12.4', type: 'ponctuel', optionnel: true, visas: OP_SUP,
      note: 'Uniquement si nécessaire (sinon NA) — autorisation du superviseur requise.', params: [
      { nom: 'Quantité d\'eau purifiée supplémentaire', unite: 'kg', consigne: 'À déterminer' },
      { nom: 'Vitesse impulseur', unite: 'tr/min', min: 70, max: 90, consigne: '80 ± 10 (cible 80)' },
      { nom: 'Hachoir', unite: 'On/Off', eq: 'Off', consigne: 'Off' },
      { nom: 'Référence buse de pulvérisation', eq: 'UNIJET 8003', consigne: 'UNIJET 8003' },
      { nom: 'Pression de pulvérisation', unite: 'bar', consigne: '2,0' },
      { nom: 'Débit du fluide de granulation', unite: 'kg/min', consigne: '0,88' },
      { nom: 'Durée d\'introduction de l\'eau', unite: 'min', consigne: 'À déterminer' },
      { nom: 'Durée de phase', unite: 'min', consigne: 'À déterminer' },
      { nom: 'Température produit fin de phase', unite: '°C', min: 26, max: 30.5, consigne: '26 – 30,5' }] },
    { nom: 'Séchage — Préchauffage (LAF)', code: '12.5.1', type: 'ponctuel', params: [
      { nom: 'Heure de début du préchauffage', heure: true, consigne: 'À noter' },
      { nom: 'Température', unite: '°C', min: 40, max: 60, consigne: '50 ± 10' },
      { nom: 'Débit de soufflage', unite: 'm³/h', min: 1000, max: 2200, consigne: '1000 – 2200' },
      { nom: 'Durée de préchauffage', unite: 'min', consigne: '60' }] },
    { nom: 'Séchage — Transfert & vérifications', code: '12.5.2', type: 'checklist', col: 'Opération', items: [
      'Transférer le granulé humide vers le sécheur à lit d\'air fluidisé',
      'Vérifier le positionnement et l\'intégrité du filtre, et la fermeture du lit d\'air fluidisé'] },
    { nom: 'Séchage', code: '12.5.2', type: 'periodique', intervalle: 5, duree: { min: 80, max: 120 }, params: [
      { nom: 'Température de soufflage', unite: '°C', min: 50, max: 60 },
      { nom: 'Température produit', unite: '°C', min: 23.6, max: 34.7 },
      { nom: 'Température de sortie', unite: '°C', min: 21.8, max: 30 },
      { nom: 'Débit de soufflage', unite: 'm³/h', min: 1000, max: 2200 },
      { nom: 'Fréquence secouage filtre', unite: '', bool: true, consigne: 'Toutes les 5 min' }] },
    { nom: 'IPC — Humidité résiduelle', code: '12.5', type: 'ponctuel', params: [
      { nom: 'Humidité résiduelle (granulé séché)', unite: '%', min: 2, max: 3.2, consigne: '2,0 – 3,2 (cible < 2,5)' }] },
    { nom: 'Refroidissement', code: '12.5', type: 'periodique', intervalle: 5, note: 'À réaliser si température produit > 30 °C.', params: [
      { nom: 'Température de soufflage', unite: '°C', consigne: 'À noter (min)' },
      { nom: 'Température produit', unite: '°C', max: 30, consigne: '≤ 30' },
      { nom: 'Température de sortie', unite: '°C', consigne: 'À noter' },
      { nom: 'Débit de soufflage', unite: 'm³/h', consigne: 'À noter' },
      { nom: 'Fréquence secouage filtre', unite: '', bool: true, consigne: 'Chaque 5 min' }] },
    { nom: 'Calibrage', code: '12.6', type: 'ponctuel', params: [
      { nom: 'Ouverture de maille du tamis', unite: 'mm', consigne: '1,25' },
      { nom: 'Vitesse calibreur', unite: 'RPM', min: 600, max: 1000, consigne: '800 ± 200' },
      { nom: 'Quantité retenue sur le tamis', unite: 'g', consigne: 'À noter' },
      { nom: 'Durée de calibrage', unite: 'min', min: 20, max: 30, consigne: '20 – 30' }] },
  ],
}

// ---- état ----
const produits = ref([])
const produitSel = ref('')
const ofs = ref([])
const ofSel = ref('')
const dateJour = ref(new Date().toISOString().slice(0, 10))
const phasesGamme = ref([])          // [{ k, nom }] selon la gamme du produit
const phaseActive = ref('')
const etatParPhase = reactive({})    // { cléPhase: [ état par étape ] }
const chargement = ref(false)
const msg = ref('')
const msgErr = ref(false)

const modeleA = computed(() => TEMPLATES[phaseActive.value] || [])
const etatA = computed(() => etatParPhase[phaseActive.value] || [])
const refA = computed(() => PHASE_REF[phaseActive.value] || '')
function aTemplate(k) { return !!TEMPLATES[k] }

// ---- nomenclature : matières issues de la formule du produit, par phase ----
const produitFormule = ref({ formule: [], formuleP: [] })
const matieresParPhase = computed(() => {
  const m = {}
  const add = (phase, de) => { const d = String(de || '').trim(); if (!d) return; (m[phase] = m[phase] || []).push(d) }
  for (const x of (produitFormule.value.formule || [])) { if (x && x.c === '/') continue; add((x && x.etape) || 'granulation_sechage', x && x.de) }
  for (const x of (produitFormule.value.formuleP || [])) { if (x && x.c === '/') continue; add((x && x.etape) || 'pelliculage', x && x.de) }
  for (const k in m) m[k] = [...new Set(m[k])]
  return m
})
// items d'une étape checklist : dynamiques (formule) ou statiques
function itemsOf(e) { return e.source === 'formule' ? (matieresParPhase.value[e.phase] || []) : (e.items || []) }

// fiches référentiel (produits_ref.contenu) : formule/formuleP par nom de produit
const refParNom = ref({})
function parseContenu(c) { if (!c) return {}; if (typeof c === 'string') { try { return JSON.parse(c) } catch (e) { return {} } } return c }
async function chargerRef() {
  try {
    const r = await supabase.from('produits_ref').select('nom, contenu')
    if (r.error || !Array.isArray(r.data)) return
    const m = {}
    for (const row of r.data) if (row && row.nom) m[slug(row.nom)] = parseContenu(row.contenu)
    refParNom.value = m
  } catch (e) { /* table absente : formule indisponible, invite affichée dans la checklist */ }
}

function etatVideFor(modele) {
  return modele.map(e => {
    const base = { operateur: '', verificateur: '', observation: '' }
    if (e.type === 'periodique') return { ...base, releves: [], heureDebut: '', heureFin: '' }
    if (e.type === 'checklist') return { ...base, items: {} }
    return { ...base, vals: {} }
  })
}
function initEtats() {
  for (const k of Object.keys(etatParPhase)) delete etatParPhase[k]
  for (const e of phasesGamme.value) if (TEMPLATES[e.k]) etatParPhase[e.k] = etatVideFor(TEMPLATES[e.k])
}

// ---- utilitaires ----
function numify(raw) { if (raw == null || raw === '') return null; const n = parseFloat(String(raw).replace(',', '.').replace(/\s/g, '')); return Number.isFinite(n) ? n : null }
function fmt(v) { if (v == null || v === '') return ''; return typeof v === 'number' ? v.toLocaleString('fr-FR') : String(v) }
function norm(s) { return String(s).trim().toLowerCase().replace(/\s+/g, ' ') }
function pad(n) { return String(n).padStart(2, '0') }
function nowHM() { const d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()) }
function plusMin(hm, m) { const [h, mi] = String(hm || '00:00').split(':').map(Number); let t = (h * 60 + mi + m) % 1440; if (t < 0) t += 1440; return pad(Math.floor(t / 60)) + ':' + pad(t % 60) }
function diffMin(a, b) { if (!a || !b) return null; const [ha, ma] = a.split(':').map(Number), [hb, mb] = b.split(':').map(Number); let d = (hb * 60 + mb) - (ha * 60 + ma); if (d < 0) d += 1440; return d }

function conforme(p, raw) {
  if (p.heure) return null
  if (p.bool) { if (raw == null || raw === '') return null; return /^o/i.test(String(raw).trim()) }
  if (p.eq != null) { if (raw == null || raw === '') return null; return norm(raw) === norm(p.eq) }
  const v = numify(raw); if (v == null) return null
  if (p.min == null && p.max == null) return null
  if (p.min != null && v < p.min) return false
  if (p.max != null && v > p.max) return false
  return true
}
function cls(p, raw) { const c = conforme(p, raw); return c === true ? 'ok' : c === false ? 'bad' : '' }
function ph(p) { return p.bool ? 'Oui' : p.heure ? 'HH:MM' : p.eq ? p.eq : '—' }
function consigneTxt(p) { if (p.consigne) return p.consigne; if (p.min != null && p.max != null) return fmt(p.min) + ' – ' + fmt(p.max); if (p.max != null) return '≤ ' + fmt(p.max); if (p.min != null) return '≥ ' + fmt(p.min); return '—' }
function chkCls(v) { return v === 'Oui' ? 'ok' : v === 'Non' ? 'bad' : '' }
function chkConf(v) { return v === 'Oui' ? true : v === 'Non' ? false : null }
function visa(e, i) { return (e.visas && e.visas[i]) || (i === 0 ? 'Fait par' : 'Vérifié par') }

// ---- relevés périodiques (phase active) ----
function ajouterReleve(ei) {
  const st = etatA.value[ei], e = modeleA.value[ei]
  const h = st.releves.length ? plusMin(st.releves[st.releves.length - 1].heure, e.intervalle) : nowHM()
  st.releves.push({ heure: h, vals: {} })
  if (!st.heureDebut) st.heureDebut = st.releves[0].heure
  st.heureFin = h
}
function retirerReleve(ei, ri) {
  const st = etatA.value[ei]; st.releves.splice(ri, 1)
  if (st.releves.length) { st.heureDebut = st.releves[0].heure; st.heureFin = st.releves[st.releves.length - 1].heure } else st.heureFin = ''
}
function dureeEtape(ei) { return diffMin(etatA.value[ei].heureDebut, etatA.value[ei].heureFin) }
function dureeOk(ei) { const e = modeleA.value[ei]; if (!e.duree) return null; const d = dureeEtape(ei); if (d == null) return null; return d >= e.duree.min && d <= e.duree.max }

function bilan(ei) {
  const e = modeleA.value[ei], st = etatA.value[ei]; let tot = 0, nc = 0
  const add = c => { if (c === true) tot++; if (c === false) { tot++; nc++ } }
  if (e.type === 'checklist') itemsOf(e).forEach((it, ii) => add(chkConf(st.items[ii])))
  else if (e.type === 'periodique') st.releves.forEach(r => e.params.forEach((p, pi) => add(conforme(p, r.vals[pi]))))
  else e.params.forEach((p, pi) => add(conforme(p, st.vals[pi])))
  return { tot, nc }
}
// la phase contient-elle au moins une valeur saisie ?
function phaseRemplie(k) {
  const st = etatParPhase[k], mod = TEMPLATES[k]; if (!st || !mod) return false
  const plein = v => v != null && v !== ''
  return mod.some((e, ei) => {
    const s = st[ei]; if (!s) return false
    if (e.type === 'periodique') return s.releves.some(r => Object.values(r.vals).some(plein))
    if (e.type === 'checklist') return Object.values(s.items).some(plein)
    return Object.values(s.vals).some(plein)
  })
}

// ---- produits / OF ----
async function fetchAllPaged(make) {
  let out = [], from = 0; const step = 1000
  for (;;) { const r = await make().range(from, from + step - 1); if (r.error || !r.data?.length) break; out = out.concat(r.data); if (r.data.length < step) break; from += step }
  return out
}
onMounted(async () => {
  produits.value = await fetchAllPaged(() => supabase.from('produits').select('id, code_pf, designation, gamme').order('code_pf'))
  await chargerRef()
})

async function chargerProduit() {
  ofs.value = []; ofSel.value = ''; msg.value = ''
  const p = produits.value.find(x => String(x.id) === produitSel.value)
  const fiche = p ? (refParNom.value[slug(p.designation)] || {}) : {}
  produitFormule.value = { formule: fiche.formule || [], formuleP: fiche.formuleP || [] }
  phasesGamme.value = resoudreGamme(p && p.gamme, fiche.gamme)
  initEtats()
  const withT = phasesGamme.value.find(e => TEMPLATES[e.k])
  phaseActive.value = (withT || phasesGamme.value[0] || {}).k || ''
  if (!produitSel.value) return
  const r = await supabase.from('ordres_fabrication').select('id, numero_lot, date_fin_fabrication').eq('produit_id', Number(produitSel.value)).order('date_fin_fabrication', { ascending: false })
  ofs.value = r.data || []
}
function ofObj() { return ofs.value.find(o => String(o.id) === String(ofSel.value)) }

// reconstruit l'état d'une phase depuis les lignes DB
function fillEtat(modele, st, rows) {
  const meta = (rs, nom) => { const m = rs.find(x => x.parametre === nom); return m ? (m.valeur_txt || '') : '' }
  const val = x => (x.valeur != null ? x.valeur : (x.valeur_txt || ''))
  modele.forEach((e, ei) => {
    const s = st[ei], rs = rows.filter(x => x.etape === e.nom)
    s.operateur = meta(rs, '__operateur'); s.verificateur = meta(rs, '__verificateur'); s.observation = meta(rs, '__observation')
    const dataRows = rs.filter(x => !x.parametre.startsWith('__'))
    if (e.type === 'periodique') {
      s.heureDebut = meta(rs, '__debut'); s.heureFin = meta(rs, '__fin')
      const parH = {}
      dataRows.forEach(x => { const h = x.heure || '—'; parH[h] = parH[h] || { heure: x.heure || '', vals: {} }; const pi = e.params.findIndex(p => p.nom === x.parametre); if (pi >= 0) parH[h].vals[pi] = val(x) })
      s.releves = Object.values(parH).sort((a, b) => String(a.heure).localeCompare(String(b.heure)))
    } else if (e.type === 'checklist') {
      const its = itemsOf(e)
      dataRows.forEach(x => { const ii = its.findIndex(it => it === x.parametre); if (ii >= 0) s.items[ii] = x.valeur_txt || '' })
    } else {
      dataRows.forEach(x => { const pi = e.params.findIndex(p => p.nom === x.parametre); if (pi >= 0) s.vals[pi] = val(x) })
    }
  })
}

async function chargerLot() {
  initEtats(); msg.value = ''
  const of = ofObj(); if (!of) return
  chargement.value = true
  const r = await supabase.from('releves_process').select('*').eq('of_id', of.id)
  chargement.value = false
  const data = r.data || []
  const dt = data.find(x => x.date_etape)?.date_etape; if (dt) dateJour.value = dt
  for (const e of phasesGamme.value) { const mod = TEMPLATES[e.k]; if (!mod) continue; fillEtat(mod, etatParPhase[e.k], data.filter(x => x.phase === e.k)) }
}

// construit les lignes d'une phase pour l'insert
function buildRows(modele, st, base, rows) {
  const mkMeta = (etape, nom, v) => { if (v != null && v !== '') rows.push({ ...base, etape, parametre: nom, valeur_txt: String(v), ordre: 0 }) }
  const mkVal = (etape, p, pi, heure, raw) => {
    if (raw == null || raw === '') return
    const num = !p.bool && !p.heure && !p.eq && numify(raw) != null
    rows.push({ ...base, etape, parametre: p.nom, unite: p.unite || null, heure: heure || null, valeur: num ? numify(raw) : null, valeur_txt: num ? null : String(raw), conforme: conforme(p, raw), ordre: pi })
  }
  modele.forEach((e, ei) => {
    const st2 = st[ei]
    mkMeta(e.nom, '__operateur', st2.operateur); mkMeta(e.nom, '__verificateur', st2.verificateur); mkMeta(e.nom, '__observation', st2.observation)
    if (e.type === 'periodique') { mkMeta(e.nom, '__debut', st2.heureDebut); mkMeta(e.nom, '__fin', st2.heureFin); st2.releves.forEach(r => e.params.forEach((p, pi) => mkVal(e.nom, p, pi, r.heure, r.vals[pi]))) }
    else if (e.type === 'checklist') { itemsOf(e).forEach((it, ii) => { const v = st2.items[ii]; if (v) rows.push({ ...base, etape: e.nom, parametre: it, valeur_txt: v, conforme: v === 'Oui', ordre: ii }) }) }
    else { e.params.forEach((p, pi) => mkVal(e.nom, p, pi, null, st2.vals[pi])) }
  })
}

async function enregistrer() {
  const of = ofObj()
  if (!of) { msg.value = 'Choisir un lot (OF) avant d\'enregistrer.'; msgErr.value = true; return }
  chargement.value = true; msg.value = ''
  const base0 = { of_id: of.id, numero_lot: of.numero_lot, produit_id: Number(produitSel.value) || null, date_etape: dateJour.value }
  const rows = []
  for (const e of phasesGamme.value) { const mod = TEMPLATES[e.k]; if (!mod) continue; buildRows(mod, etatParPhase[e.k], { ...base0, phase: e.k }, rows) }
  const del = await supabase.from('releves_process').delete().eq('of_id', of.id)
  if (del.error) { chargement.value = false; msg.value = 'Erreur : ' + del.error.message; msgErr.value = true; return }
  if (rows.length) { const ins = await supabase.from('releves_process').insert(rows); if (ins.error) { chargement.value = false; msg.value = 'Erreur : ' + ins.error.message; msgErr.value = true; return } }
  chargement.value = false; msgErr.value = false
  msg.value = 'Enregistré : ' + (of.numero_lot || ('OF ' + of.id)) + ' · ' + rows.filter(r => !r.parametre.startsWith('__')).length + ' valeur(s) sur ' + phasesGamme.value.filter(e => TEMPLATES[e.k]).length + ' phase(s).'
}
</script>

<template>
  <div class="page">
    <PageHeader title="Relevé des paramètres en cours de process"
      subtitle="Saisie type dossier de lot — phases selon la gamme du produit" tone="#14b8a6" />

    <div class="bar">
      <label>Produit</label>
      <select v-model="produitSel" @change="chargerProduit">
        <option value="">— produit —</option>
        <option v-for="p in produits" :key="p.id" :value="String(p.id)">{{ p.code_pf }} — {{ p.designation }}</option>
      </select>
      <label>Lot (OF)</label>
      <select v-model="ofSel" @change="chargerLot" :disabled="!ofs.length">
        <option value="">— lot —</option>
        <option v-for="o in ofs" :key="o.id" :value="String(o.id)">{{ o.numero_lot || ('OF ' + o.id) }}</option>
      </select>
      <label>Date</label>
      <input type="date" v-model="dateJour" class="date" />
      <span class="grow"></span>
      <span v-if="refA" class="ref">{{ refA }}</span>
    </div>

    <p v-if="!produitSel" class="hint">Choisir un produit : les phases s'affichent selon sa gamme de fabrication.</p>

    <!-- FIL DES PHASES (selon la gamme) -->
    <div v-if="produitSel && phasesGamme.length" class="stepper-card">
      <p class="lab">Phases de la gamme — {{ phasesGamme.length }} étape(s)</p>
      <div class="stepper">
        <template v-for="(e, i) in phasesGamme" :key="e.k">
          <button class="st" :class="{ active: phaseActive === e.k, todo: !aTemplate(e.k), rempli: phaseRemplie(e.k) }" @click="phaseActive = e.k">
            <span class="mark"></span><span class="nm">{{ e.nom }}</span><span v-if="!aTemplate(e.k)" class="tb">à définir</span>
          </button>
          <span v-if="i < phasesGamme.length - 1" class="arr">›</span>
        </template>
      </div>
    </div>

    <p v-if="produitSel && !ofSel" class="hint">Choisir un lot pour saisir ou consulter les relevés.</p>

    <!-- CONTENU DE LA PHASE ACTIVE -->
    <template v-if="ofSel">
      <div v-if="!aTemplate(phaseActive)" class="todo-card">
        <div class="todo-ic">⏳</div>
        <div>
          <p class="todo-t">Modèle à définir — {{ (phasesGamme.find(e => e.k === phaseActive) || {}).nom }}</p>
          <p class="todo-s">Cette phase fait partie de la gamme mais son modèle de paramètres n'est pas encore construit. Envoie-moi les pages du dossier de lot correspondantes (comme pour la granulation) et je l'ajoute.</p>
        </div>
      </div>

      <template v-else>
        <section v-for="(e, ei) in modeleA" :key="e.nom" class="card" :class="{ opt: e.optionnel }">
          <div class="ct">
            <span class="code" v-if="e.code">{{ e.code }}</span>
            {{ e.nom }}
            <span class="badge" :class="e.type">{{ e.type === 'periodique' ? 'Relevés chaque ' + e.intervalle + ' min' : e.type === 'checklist' ? 'Checklist' : 'Valeurs ponctuelles' }}</span>
            <span v-if="e.optionnel" class="badge opt">Si nécessaire</span>
            <span v-if="bilan(ei).tot" class="bilan" :class="{ bad: bilan(ei).nc }">{{ bilan(ei).nc ? bilan(ei).nc + ' non conforme(s)' : 'Conforme' }}</span>
          </div>
          <p v-if="e.note" class="note">{{ e.note }}</p>

          <template v-if="e.type === 'checklist'">
            <table v-if="itemsOf(e).length" class="grid">
              <thead><tr><th class="pn">{{ e.col || 'Élément' }}</th><th class="cf">Réalisation</th></tr></thead>
              <tbody>
                <tr v-for="(it, ii) in itemsOf(e)" :key="ii">
                  <td class="pn wrap">{{ it }}</td>
                  <td class="cf"><select v-model="etatA[ei].items[ii]" class="oui" :class="chkCls(etatA[ei].items[ii])"><option value="">—</option><option value="Oui">Oui</option><option value="Non">Non</option></select></td>
                </tr>
              </tbody>
            </table>
            <p v-else class="note">Aucune matière dans la formule de ce produit. Renseigne-la dans « Gestion des produits → Formule » (colonne « étape d'introduction »).</p>
          </template>

          <div v-else-if="e.type === 'periodique'" class="gridwrap">
            <table class="grid">
              <thead>
                <tr>
                  <th class="pn">Paramètre</th><th class="sp">Consigne</th>
                  <th v-for="(r, ri) in etatA[ei].releves" :key="ri" class="tc"><input class="hh" v-model="r.heure" placeholder="HH:MM" /><button class="x" @click="retirerReleve(ei, ri)" title="Retirer">×</button></th>
                  <th class="add"><button @click="ajouterReleve(ei)">＋ Relevé</button></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(p, pi) in e.params" :key="pi">
                  <td class="pn">{{ p.nom }} <span class="u" v-if="p.unite">{{ p.unite }}</span></td>
                  <td class="sp">{{ consigneTxt(p) }}</td>
                  <td v-for="(r, ri) in etatA[ei].releves" :key="ri" class="c" :class="cls(p, r.vals[pi])"><input v-model="r.vals[pi]" :placeholder="p.bool ? 'Oui' : '—'" /></td>
                  <td class="nul"></td>
                </tr>
              </tbody>
            </table>
            <div class="times">
              <span class="tbx">Heure début <input v-model="etatA[ei].heureDebut" placeholder="HH:MM" /></span>
              <span class="tbx">Heure fin <input v-model="etatA[ei].heureFin" placeholder="HH:MM" /></span>
              <span v-if="e.duree" class="tbx">Durée : <b>{{ dureeEtape(ei) != null ? dureeEtape(ei) + ' min' : '—' }}</b><span class="cns">(consigne {{ e.duree.min }}–{{ e.duree.max }})</span><span v-if="dureeOk(ei) === true" class="cc">C</span><span v-else-if="dureeOk(ei) === false" class="cn">NC</span></span>
            </div>
          </div>

          <table v-else class="grid ponc">
            <thead><tr><th class="pn">Paramètre</th><th class="sp">Consigne</th><th class="res">Résultat</th><th class="cf">Conf.</th></tr></thead>
            <tbody>
              <tr v-for="(p, pi) in e.params" :key="pi">
                <td class="pn">{{ p.nom }} <span class="u" v-if="p.unite">{{ p.unite }}</span></td>
                <td class="sp">{{ consigneTxt(p) }}</td>
                <td class="c" :class="cls(p, etatA[ei].vals[pi])"><input v-model="etatA[ei].vals[pi]" :placeholder="ph(p)" /></td>
                <td class="cf"><span v-if="conforme(p, etatA[ei].vals[pi]) === true" class="cc">C</span><span v-else-if="conforme(p, etatA[ei].vals[pi]) === false" class="cn">NC</span><span v-else class="cx">—</span></td>
              </tr>
            </tbody>
          </table>

          <div class="visas">
            <label>{{ visa(e, 0) }} <input v-model="etatA[ei].operateur" placeholder="Nom / visa" /></label>
            <label>{{ visa(e, 1) }} <input v-model="etatA[ei].verificateur" placeholder="Nom / visa" /></label>
            <label class="obs">Observation <input v-model="etatA[ei].observation" placeholder="Remarques (optionnel)" /></label>
          </div>
        </section>
      </template>

      <div class="actions">
        <button class="save" :disabled="chargement" @click="enregistrer">{{ chargement ? '…' : 'Enregistrer le relevé' }}</button>
        <span v-if="msg" class="msg" :class="{ err: msgErr }">{{ msg }}</span>
      </div>
      <p class="foot">Phases issues de la <b>gamme du produit</b> (Gestion des produits). L'enregistrement couvre toutes les phases saisies. Les valeurs pourront alimenter l'outil <b>Paramètres de process</b>.</p>
    </template>
  </div>
</template>

<style scoped>
.page { padding: 4px 2px 40px; }
.bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; background: #fff; border: 1px solid #e9edf3; border-radius: 12px; padding: 10px 14px; margin: 10px 0 14px; }
.bar label { font-size: 11px; font-weight: 700; color: #64748b; }
.bar select, .bar .date { border: 1px solid #d7dce4; border-radius: 8px; padding: 6px 9px; font-size: 13px; color: #1e293b; background: #f8fafc; }
.grow { flex: 1; }
.ref { font-size: 12px; font-weight: 600; color: #15803d; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 5px 10px; }
.hint { color: #64748b; font-size: 14px; padding: 14px 2px; }
.lab { font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .04em; color: #94a3b8; margin: 0 0 10px; }
.stepper-card { background: #fff; border: 1px solid #e9edf3; border-radius: 14px; padding: 13px 16px; margin-bottom: 14px; }
.stepper { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.st { display: inline-flex; align-items: center; gap: 7px; background: #f8fafc; border: 1px solid #e9edf3; border-radius: 10px; padding: 8px 13px; font-size: 13px; font-weight: 650; color: #475569; cursor: pointer; }
.st:hover { border-color: #cbd5e1; }
.st.active { background: #14b8a6; border-color: #14b8a6; color: #fff; box-shadow: 0 2px 8px rgba(20,184,166,.28); }
.st .mark { width: 8px; height: 8px; border-radius: 50%; background: #cbd5e1; }
.st.rempli .mark { background: #22c55e; }
.st.active .mark { background: #fff; }
.st.todo { border-style: dashed; color: #94a3b8; }
.tb { font-size: 9.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .03em; background: #fef3c7; color: #92740b; padding: 1px 6px; border-radius: 5px; }
.st.active .tb { background: rgba(255,255,255,.25); color: #fff; }
.arr { color: #cbd5e1; font-size: 17px; font-weight: 700; }
.todo-card { display: flex; gap: 14px; align-items: flex-start; background: #fffbeb; border: 1px solid #fde68a; border-radius: 14px; padding: 16px 18px; margin-bottom: 14px; }
.todo-ic { font-size: 22px; }
.todo-t { font-size: 15px; font-weight: 800; color: #92740b; margin: 0 0 3px; }
.todo-s { font-size: 13px; color: #78350f; margin: 0; max-width: 820px; line-height: 1.5; }
.card { background: #fff; border: 1px solid #e9edf3; border-radius: 14px; padding: 14px 16px; margin-bottom: 14px; }
.card.opt { background: #fcfcfd; border-style: dashed; }
.ct { font-size: 15px; font-weight: 800; color: #0f172a; display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
.code { font-size: 11px; font-weight: 800; color: #64748b; background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 6px; padding: 2px 7px; }
.badge { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .03em; padding: 2px 8px; border-radius: 6px; background: #eef2ff; color: #4338ca; }
.badge.ponctuel { background: #ecfeff; color: #0e7490; }
.badge.checklist { background: #f0fdf4; color: #15803d; }
.badge.opt { background: #fef3c7; color: #92740b; }
.bilan { font-size: 11px; font-weight: 700; color: #15803d; background: #dcfce7; padding: 2px 9px; border-radius: 12px; }
.bilan.bad { color: #b91c1c; background: #fee2e2; }
.note { font-size: 12px; color: #92740b; background: #fef9c3; border: 1px solid #fde68a; border-radius: 8px; padding: 5px 10px; margin: 8px 0 0; }
.gridwrap { overflow-x: auto; margin-top: 10px; }
.grid { border-collapse: collapse; font-size: 13px; width: 100%; }
.grid th { font-size: 10px; text-transform: uppercase; letter-spacing: .03em; color: #94a3b8; font-weight: 700; padding: 6px 8px; border-bottom: 2px solid #eef1f6; text-align: center; white-space: nowrap; }
.grid th.pn, .grid th.sp { text-align: left; }
.grid td { padding: 5px 8px; border-bottom: 1px solid #f4f6fa; vertical-align: middle; }
.grid td.pn { font-weight: 650; color: #334155; white-space: nowrap; }
.grid td.pn.wrap { white-space: normal; max-width: 520px; }
.u { color: #94a3b8; font-weight: 500; font-size: 11px; }
.grid td.sp, .grid th.sp { color: #64748b; font-size: 12px; white-space: nowrap; }
.grid td.c { text-align: center; }
.grid td.c input { width: 72px; text-align: center; border: 1px solid #e2e8f0; border-radius: 6px; padding: 4px 3px; font-size: 13px; font-weight: 650; font-variant-numeric: tabular-nums; background: #fff; color: #0f172a; }
.ponc td.c input { width: 110px; }
.grid td.c.ok input { background: #f0fdf4; border-color: #bbf7d0; }
.grid td.c.bad input { background: #fef2f2; border-color: #fecaca; color: #dc2626; }
.grid td.nul { background: #fafbfc; }
.hh { width: 52px; text-align: center; border: 1px solid #e2e8f0; border-radius: 6px; padding: 3px; font-size: 12px; color: #4338ca; font-weight: 700; }
.x { border: none; background: none; color: #cbd5e1; cursor: pointer; font-size: 14px; padding: 0 2px; }
.x:hover { color: #ef4444; }
.add button { border: 1px dashed #c7d2fe; background: #f5f3ff; color: #6366f1; font-weight: 700; font-size: 12px; border-radius: 7px; padding: 5px 10px; cursor: pointer; white-space: nowrap; }
.res, .cf { text-align: center; }
.oui { border: 1px solid #d7dce4; border-radius: 7px; padding: 5px 9px; font-size: 13px; font-weight: 650; background: #fff; color: #334155; }
.oui.ok { background: #f0fdf4; border-color: #bbf7d0; color: #15803d; }
.oui.bad { background: #fef2f2; border-color: #fecaca; color: #dc2626; }
.cc { background: #dcfce7; color: #15803d; font-weight: 800; font-size: 11px; padding: 2px 8px; border-radius: 10px; }
.cn { background: #fee2e2; color: #b91c1c; font-weight: 800; font-size: 11px; padding: 2px 8px; border-radius: 10px; }
.cx { color: #cbd5e1; }
.times { display: flex; gap: 14px; margin-top: 10px; flex-wrap: wrap; align-items: center; }
.tbx { background: #f8fafc; border: 1px solid #eef1f6; border-radius: 9px; padding: 6px 11px; font-size: 12.5px; color: #475569; display: inline-flex; align-items: center; gap: 6px; }
.tbx input { width: 56px; border: 1px solid #e2e8f0; border-radius: 6px; padding: 3px 4px; font-size: 12.5px; text-align: center; }
.cns { color: #94a3b8; font-size: 11.5px; }
.visas { display: flex; gap: 18px; margin-top: 12px; flex-wrap: wrap; align-items: center; }
.visas label { font-size: 12px; color: #64748b; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; }
.visas input { border: 1px solid #d7dce4; border-radius: 7px; padding: 5px 9px; font-size: 13px; color: #1e293b; }
.visas .obs { flex: 1; min-width: 220px; }
.visas .obs input { flex: 1; }
.actions { display: flex; align-items: center; gap: 14px; margin: 4px 0 8px; }
.save { background: #14b8a6; color: #fff; border: none; border-radius: 9px; padding: 10px 20px; font-size: 14px; font-weight: 700; cursor: pointer; }
.save:disabled { opacity: .6; cursor: default; }
.msg { font-size: 13px; color: #15803d; font-weight: 600; }
.msg.err { color: #dc2626; }
.foot { font-size: 12px; color: #64748b; margin-top: 6px; }
</style>
