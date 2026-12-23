<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'
import MiniChart from '../components/MiniChart.vue'
import ConstellationPerf from '../components/ConstellationPerf.vue'
import { LOGO_HTML } from '../logo'
import { getCadences } from '../referentiels'

// Performance du personnel : on relie chaque saisie TRS à la personne (Fait par /
// Vérifié par / Superviseur de shift) et on calcule son rendement, son TRS (global
// et technique) et des indicateurs propres à son rôle. Aucune nouvelle table :
// lecture de trs_postes + cadences_produit + organigramme + ateliers + equipements.

// Visibilité + taille de la constellation (mémorisées dans localStorage).
const CSTEL_LS = 'ldm_perf_cstVisible'
const CSTEL_SIZE_LS = 'ldm_perf_cstSize'
const cstVisible = ref(localStorage.getItem(CSTEL_LS) !== '0')
const cstSize = ref(localStorage.getItem(CSTEL_SIZE_LS) || 'compact')  // 'compact' | 'normal' | 'grand'
function toggleCst() { cstVisible.value = !cstVisible.value; try { localStorage.setItem(CSTEL_LS, cstVisible.value ? '1' : '0') } catch (e) { /* ignore */ } }
function reduireCst() {
  cstSize.value = cstSize.value === 'compact' ? 'normal' : cstSize.value === 'normal' ? 'grand' : 'compact'
  try { localStorage.setItem(CSTEL_SIZE_LS, cstSize.value) } catch (e) { /* ignore */ }
}
const cstSizeLabel = computed(() => cstSize.value === 'compact' ? '↕ Compact' : cstSize.value === 'normal' ? '↕ Normal' : '↕ Grand')

const postes = ref([])
const cadences = ref([])
const personnel = ref([])
const ateliers = ref([])
const produits = ref([])
const equipements = ref([])
const chargement = ref(true)
const msg = ref('')

const now = new Date()
const du = ref(new Date(now.getFullYear(), now.getMonth() - 2, 1).toISOString().slice(0, 10))
const au = ref(now.toISOString().slice(0, 10))
const role = ref('operateur')          // 'operateur' | 'chef' | 'superviseur'
const scoreMetric = ref('trsTech')     // 'trsTech' | 'rendement'
const sensTri = ref('desc')            // 'desc' (décroissant) | 'asc' (croissant)
const atelierFiltre = ref('')
const equipFiltre = ref('')
const recherche = ref('')
const detail = ref(null)
const MIN_POSTES = 5

const MOIS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc']
// [cle, colonne, groupe] — planifié vs subi
const MOTIFS = [
  ['format', 'arret_format_min', 'plan'], ['vdlg', 'arret_vdlg_min', 'plan'], ['vdlp', 'arret_vdlp_min', 'plan'],
  ['nettoyage', 'arret_nettoyage_min', 'plan'], ['maintenance', 'arret_maintenance_min', 'plan'],
  ['panne', 'arret_panne_min', 'subi'], ['attente', 'arret_attente_min', 'subi'],
  ['reglage', 'arret_reglage_min', 'subi'], ['autre', 'arret_autre_min', 'subi']
]
const COL_PLAN = MOTIFS.filter(m => m[2] === 'plan').map(m => m[1])
const CHAMP = { operateur: 'fait_par', chef: 'verifie_par', superviseur: 'superviseur' }
const ROLE_LBL = { operateur: 'Opérateur', chef: 'Chef de ligne', superviseur: 'Superviseur de shift' }

async function fetchAllPaged(make) { const page = 1000; let from = 0, all = []; while (true) { const { data, error } = await make().range(from, from + page - 1); if (error || !data || !data.length) break; all = all.concat(data); if (data.length < page) break; from += page } return all }
async function charger() {
  chargement.value = true; msg.value = ''
  // Chargements paginés : trs_postes (période) ET cadences_produit peuvent dépasser 1000 lignes.
  postes.value = await fetchAllPaged(() => supabase.from('trs_postes').select('*, equipements(code, nom)').eq('actif', true).gte('date', du.value).lte('date', au.value))
  cadences.value = await getCadences()
  const ro = await supabase.from('organigramme').select('*'); if (!ro.error) personnel.value = ro.data || []
  const ra = await supabase.from('ateliers').select('id, code, nom').order('nom'); if (!ra.error) ateliers.value = ra.data || []
  const rp = await supabase.from('produits').select('id, unites_par_boite, poids_unitaire_mg, taille_lot'); if (!rp.error) produits.value = rp.data || []
  const re = await supabase.from('equipements').select('id, atelier_id'); if (!re.error) equipements.value = re.data || []
  chargement.value = false
}
onMounted(charger)

// Filtre par NOM d'atelier (et non par id) : la table ateliers peut contenir plusieurs
// lignes homonymes -> on dédoublonne la liste et on regroupe leurs équipements.
const atelierNomParId = computed(() => { const m = {}; for (const a of ateliers.value) m[String(a.id)] = a.nom || a.code; return m })
const equipAtelierNom = computed(() => { const m = {}; for (const e of equipements.value) m[e.id] = atelierNomParId.value[String(e.atelier_id)] || ''; return m })
const ateliersListe = computed(() => [...new Set(ateliers.value.map(a => a.nom || a.code).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')))
// Liste des équipements (restreinte à l'atelier sélectionné), dédoublonnée.
const equipsListe = computed(() => {
  const m = {}
  for (const s of postes.value) {
    if (!s.equipement_id || m[s.equipement_id]) continue
    if (atelierFiltre.value && equipAtelierNom.value[s.equipement_id] !== atelierFiltre.value) continue
    m[s.equipement_id] = { id: s.equipement_id, code: s.equipements ? s.equipements.code : '?', nom: s.equipements ? s.equipements.nom : '' }
  }
  return Object.values(m).sort((a, b) => String(a.code).localeCompare(String(b.code), 'fr'))
})
const equipLabel = computed(() => { const e = equipsListe.value.find(x => String(x.id) === String(equipFiltre.value)); return e ? (e.nom ? e.code + ' — ' + e.nom : e.code) : '' })
const postesFiltres = computed(() => postes.value.filter(s =>
  (!atelierFiltre.value || equipAtelierNom.value[s.equipement_id] === atelierFiltre.value) &&
  (!equipFiltre.value || String(s.equipement_id) === String(equipFiltre.value))
))
const atelierLabel = computed(() => atelierFiltre.value)
// Changer d'atelier réinitialise l'équipement (il peut ne plus appartenir à l'atelier).
watch(atelierFiltre, () => { equipFiltre.value = '' })
// Nombre total de postes saisis par équipement (pour le taux de vérification des chefs de ligne).
const postesParEquip = computed(() => { const m = {}; for (const s of postesFiltres.value) { const k = s.equipement_id || '—'; m[k] = (m[k] || 0) + 1 } return m })

function cadenceDe(eq, pr) {
  const c = cadences.value.find(c => c.equipement_id === eq && c.produit_id === pr)
  if (!c || c.cadence_nominale == null) return { value: 0, mode: 'debit' }
  const v = Number(c.cadence_nominale)
  if (c.mode === 'temps') return { value: v > 0 ? 60 / v : 0, mode: 'debit' }   // min/lot -> lots/h (production = nb de lots)
  return { value: v, mode: c.mode || 'debit' }
}

// Conversion de la production d'un poste en BOÎTES (selon l'unité de cadence + fiche produit).
const produitParId = computed(() => { const m = {}; for (const p of produits.value) m[p.id] = { upb: Number(p.unites_par_boite || 0), mm: Number(p.poids_unitaire_mg || 0), taille: Number(p.taille_lot || 0) }; return m })
const normU = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
function boitesPoste(s) {
  const prod = Number(s.production_realisee) || 0
  if (prod <= 0) return 0
  const c = cadences.value.find(x => x.equipement_id === s.equipement_id && x.produit_id === s.produit_id)
  const mode = c ? (c.mode || 'debit') : 'debit'
  const unit = normU(c ? c.unite_cadence : '')
  const p = produitParId.value[s.produit_id] || {}
  const upb = Number(p.upb || 0), mm = Number(p.mm || 0), taille = Number(p.taille || 0)
  if (mode === 'cycle') return 0                                   // production = minutes, non convertible
  if (mode === 'temps') return taille > 0 ? prod * taille : 0      // production = nb de lots -> × taille_lot (boîtes/lot)
  if (unit.includes('boite')) return prod                          // déjà en boîtes
  if (unit.includes('kg')) return (mm > 0 && upb > 0) ? Math.floor(prod * 1e6 / mm / upb) : 0   // kg -> comprimés -> boîtes
  if (/(comprime|gelule|unite|flacon|bouteille|blister|sachet)/.test(unit)) return upb > 0 ? Math.floor(prod / upb) : 0
  return 0
}
const normNom = (s) => String(s || '').trim()
const fonctionDe = (nom) => { const p = personnel.value.find(p => normNom(p.nom) === normNom(nom)); return p ? (p.fonction || '') : '' }

// Rendement (= performance OEE) : prod réelle ÷ théorique. null si pas de cadence.
function rendementDe(a) {
  if (a.theo > 0) return Math.min(1, a.prodPerf / a.theo)
  if (a.fonctPerf > 0) return Math.min(1, a.ecoule / a.fonctPerf)
  return null
}
function qualiteDe(a) { return a.prodQual ? Math.max(0, (a.prodQual - a.rebutsQual) / a.prodQual) : 1 }
function dispoTechDe(a) { const req = Math.max(0, a.ouv - a.arrPlan); return req ? a.fonct / req : 0 }
function trsGlobalDe(a) { const r = rendementDe(a); if (r == null) return null; const d = a.ouv ? a.fonct / a.ouv : 0; return d * r * qualiteDe(a) }
function trsTechDe(a) { const r = rendementDe(a); if (r == null) return null; return dispoTechDe(a) * r * qualiteDe(a) }
function accVide() { return { ouv: 0, fonct: 0, arrPlan: 0, theo: 0, prodPerf: 0, ecoule: 0, fonctPerf: 0, prodQual: 0, rebutsQual: 0 } }
function cumuler(a, s, to, tf, arrPlan, cd) {
  a.ouv += to; a.fonct += tf; a.arrPlan += arrPlan
  if (cd.mode === 'cycle') { a.ecoule += Number(s.production_realisee) || 0; a.fonctPerf += tf }
  else if (cd.value > 0) { a.theo += (tf / 60) * cd.value; a.prodPerf += Number(s.production_realisee) || 0; a.prodQual += Number(s.production_realisee) || 0; a.rebutsQual += Number(s.rebuts) || 0 }
}

// Un champ « Fait par » peut contenir 2 opérateurs (poste en binôme) : « A, B ». On
// crédite alors le poste aux deux (même performance, même machine, même temps).
const splitNoms = (v) => String(v || '').split(/\s*,\s*/).map(x => x.trim()).filter(Boolean)
const parPersonne = computed(() => {
  const champ = CHAMP[role.value]
  const m = {}
  for (const s of postesFiltres.value) {
    const noms = splitNoms(s[champ]); if (!noms.length) continue
    const to = s.temps_ouverture_min || 0
    let arr = 0, arrPlan = 0
    for (const mo of MOTIFS) arr += (s[mo[1]] || 0)
    for (const col of COL_PLAN) arrPlan += (s[col] || 0)
    const tf = Math.max(0, to - arr)
    const cd = cadenceDe(s.equipement_id, s.produit_id)
    const mois = new Date(s.date).getMonth()
    const k = s.equipement_id || '—'
    const bts = boitesPoste(s)
    for (const nom of noms) {
      if (!m[nom]) m[nom] = { nom, nbPostes: 0, prodTot: 0, boitesTot: 0, rebutsTot: 0, retouchesTot: 0, reglageTot: 0, glob: accVide(), equips: new Map(), parMois: Array.from({ length: 12 }, accVide) }
      const e = m[nom]
      e.nbPostes++
      e.prodTot += Number(s.production_realisee) || 0
      e.boitesTot += bts
      e.rebutsTot += Number(s.rebuts) || 0
      e.retouchesTot += Number(s.retouches) || 0
      e.reglageTot += Number(s.arret_reglage_min) || 0
      cumuler(e.glob, s, to, tf, arrPlan, cd)
      cumuler(e.parMois[mois], s, to, tf, arrPlan, cd)
      if (!e.equips.has(k)) e.equips.set(k, { id: k, code: s.equipements ? s.equipements.code : '?', nom: s.equipements ? s.equipements.nom : '', postes: 0, prod: 0, acc: accVide() })
      const eq = e.equips.get(k); eq.postes++; eq.prod += Number(s.production_realisee) || 0; cumuler(eq.acc, s, to, tf, arrPlan, cd)
    }
  }
  const ppe = postesParEquip.value
  return Object.values(m).map(e => {
    const g = e.glob
    const rendement = rendementDe(g)
    const dispo = g.ouv ? g.fonct / g.ouv : 0
    const qualite = qualiteDe(g)
    const trsGlobal = trsGlobalDe(g)
    const trsTech = trsTechDe(g)
    const dispoTech = dispoTechDe(g)
    const rebutRate = e.prodTot ? e.rebutsTot / e.prodTot : 0
    const retoucheRate = e.prodTot ? e.retouchesTot / e.prodTot : 0
    const arrTot = Math.max(0, g.ouv - g.fonct)
    const ratioPlan = arrTot ? g.arrPlan / arrTot : null        // part planifiée des arrêts (superviseur)
    const reglagePart = g.ouv ? e.reglageTot / g.ouv : 0         // micro-arrêts & réglages (opérateur)
    const totEquips = [...e.equips.keys()].reduce((x, k) => x + (ppe[k] || 0), 0)
    const tauxVerif = totEquips ? Math.min(1, e.nbPostes / totEquips) : null   // chef de ligne
    const trend = e.parMois.map(pm => { const v = scoreMetric.value === 'rendement' ? rendementDe(pm) : trsTechDe(pm); return v == null ? null : +((v * 100).toFixed(1)) })
    const topEquips = [...e.equips.values()].map(eq => ({ ...eq, rendement: rendementDe(eq.acc), trsTech: trsTechDe(eq.acc) })).sort((a, b) => b.prod - a.prod).slice(0, 8)
    const score = scoreMetric.value === 'rendement' ? rendement : trsTech
    return {
      nom: e.nom, fonction: fonctionDe(e.nom), nbPostes: e.nbPostes, prodTot: e.prodTot, boitesTot: e.boitesTot,
      rendement, trsGlobal, trsTech, dispo, dispoTech, qualite, rebutRate, retoucheRate,
      ratioPlan, reglagePart, tauxVerif, fonct: g.fonct, nbEquip: e.equips.size,
      trend, topEquips, score, suffisant: e.nbPostes >= MIN_POSTES && score != null
    }
  })
})

const scoreLabel = computed(() => scoreMetric.value === 'rendement' ? 'Rendement' : 'TRS technique')
const scoreLabelBas = computed(() => scoreMetric.value === 'rendement' ? 'rendement' : 'TRS technique')
const classement = computed(() => {
  const q = recherche.value.trim().toLowerCase()
  let arr = parPersonne.value
  if (q) arr = arr.filter(p => p.nom.toLowerCase().includes(q) || (p.fonction || '').toLowerCase().includes(q))
  const dir = sensTri.value === 'asc' ? 1 : -1   // les personnes hors classement restent toujours en bas
  return arr.slice().sort((a, b) => (Number(b.suffisant) - Number(a.suffisant)) || dir * ((a.score ?? -1) - (b.score ?? -1)))
})
// Classement affiché : top 5 par défaut ; les autres sont pliés (bouton) ou révélés par la recherche.
const TOP_N = 5
const voirTous = ref(false)
const enRecherche = computed(() => recherche.value.trim() !== '')
const classementAffiche = computed(() => (enRecherche.value || voirTous.value) ? classement.value : classement.value.slice(0, TOP_N))
const nbMasques = computed(() => Math.max(0, classement.value.length - TOP_N))
const evalues = computed(() => parPersonne.value.filter(p => p.suffisant))
const scoreMoyen = computed(() => { const a = evalues.value; const tot = a.reduce((s, p) => s + p.fonct, 0); return tot ? a.reduce((s, p) => s + (p.score || 0) * p.fonct, 0) / tot : null })
const meilleur = computed(() => evalues.value.slice().sort((a, b) => (b.score || 0) - (a.score || 0))[0] || null)

// --- Constellation « Performance du personnel » (groupée par fonction) ---
const PALETTE_C = ['#2dd4bf', '#a78bfa', '#f59e0b', '#60a5fa', '#f472b6', '#34d399', '#fbbf24', '#818cf8']
const MOTS_C = ['ZÉRO', 'UN', 'DEUX', 'TROIS', 'QUATRE', 'CINQ', 'SIX', 'SEPT', 'HUIT', 'NEUF', 'DIX', 'ONZE', 'DOUZE', 'TREIZE', 'QUATORZE', 'QUINZE', 'SEIZE', 'DIX-SEPT', 'DIX-HUIT', 'DIX-NEUF', 'VINGT']
const motNombreC = n => (n >= 0 && n <= 20) ? MOTS_C[n] : String(n)
// Atelier principal d'une personne = atelier de son équipement le plus produit
const atelierDeC = (p) => { const eq = (p.topEquips && p.topEquips[0]) ? p.topEquips[0].id : null; return (eq != null && equipAtelierNom.value[eq]) ? equipAtelierNom.value[eq] : 'Sans atelier' }
const fonctionDeC = (p) => (p.fonction || '').trim() || 'Sans fonction'
// Filtres propres à la constellation (n'affectent pas le tableau)
const cstAtelier = ref('')
const cstFonction = ref('')
const cstAteliersOpts = computed(() => [...new Set(evalues.value.map(atelierDeC))].sort((a, b) => a.localeCompare(b, 'fr')))
const cstFonctionsOpts = computed(() => [...new Set(evalues.value.map(fonctionDeC))].sort((a, b) => a.localeCompare(b, 'fr')))
const evaluesCst = computed(() => evalues.value.filter(p =>
  (!cstAtelier.value || atelierDeC(p) === cstAtelier.value) &&
  (!cstFonction.value || fonctionDeC(p) === cstFonction.value)
))
const ateliersC = computed(() => [...new Set(evaluesCst.value.map(atelierDeC))].sort((a, b) => a.localeCompare(b, 'fr')))
const groupsC = computed(() => ateliersC.value.map((f, i) => ({ key: f, label: f, color: PALETTE_C[i % PALETTE_C.length] })))
const nodesC = computed(() => evaluesCst.value.map(p => {
  const pct = Math.round((p.score || 0) * 100)
  return { label: p.nom, groupKey: atelierDeC(p), value: pct, display: pct + ' %', sub: `${atelierDeC(p)} · ${fonctionDeC(p)} · ${p.nbPostes} postes · ${scoreLabelBas.value} ${pct}%` }
}))
const moyenneC = computed(() => nodesC.value.length ? Math.round(nodesC.value.reduce((s, n) => s + n.value, 0) / nodesC.value.length) : 0)
const countersC = computed(() => [
  { label: 'ATELIERS', value: String(groupsC.value.length).padStart(2, '0'), color: '#60a5fa' },
  { label: 'PERSONNES', value: String(nodesC.value.length).padStart(2, '0'), color: '#2dd4bf' },
  { label: 'SCORE MOY.', value: moyenneC.value + ' %', color: '#f59e0b' },
])
const headlineC = computed(() => `${motNombreC(nodesC.value.length)} ÉVALUÉS.`)
const topLabelC = computed(() => { const b = evaluesCst.value.slice().sort((x, y) => (y.score || 0) - (x.score || 0))[0]; return b ? `${b.nom} · ${Math.round((b.score || 0) * 100)} %` : '' })
// Volume total = production de la période comptée une seule fois par poste (un binôme ne double pas le volume).
const volumeTotal = computed(() => { const champ = CHAMP[role.value]; return postesFiltres.value.reduce((s, p) => s + (splitNoms(p[champ]).length ? (Number(p.production_realisee) || 0) : 0), 0) })
const roleDispo = computed(() => { const c = CHAMP[role.value]; return postesFiltres.value.some(s => normNom(s[c])) })
const ficheDe = computed(() => detail.value ? parPersonne.value.find(p => p.nom === detail.value) : null)
// Indicateur propre au rôle affiché dans la dernière colonne du classement.
const roleCol = computed(() => role.value === 'operateur' ? { lbl: 'Réglages', key: 'reglagePart' } : (role.value === 'chef' ? { lbl: 'Taux vérif.', key: 'tauxVerif' } : { lbl: 'Ratio planifié', key: 'ratioPlan' }))
const scoreDe = (p) => scoreMetric.value === 'rendement' ? p.rendement : p.trsTech
const autreMetric = (p) => scoreMetric.value === 'rendement' ? p.trsTech : p.rendement

const pctR = (v) => (v == null ? '—' : Math.round(v * 100) + ' %')
const pct1 = (v) => (v == null ? '—' : (v * 100).toFixed(1).replace('.', ',') + ' %')
const niv = (v) => (v == null ? 'none' : (v >= 0.85 ? 'vert' : (v >= 0.65 ? 'orange' : 'rouge')))
const fmtInt = (v) => Math.round(Number(v) || 0).toLocaleString('fr-FR')
function appliquer() { detail.value = null; charger() }
function choisirRole(r) { role.value = r; detail.value = null; voirTous.value = false }

function exporterPDF() {
  const list = classement.value
  if (!list.length) { msg.value = 'Rien à exporter sur cette sélection.'; return }
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const dFr = (d) => { try { return new Date(d).toLocaleDateString('fr-FR') } catch (e) { return d } }
  const COL = { vert: '#16a34a', orange: '#d97706', rouge: '#dc2626', none: '#cbd5e1' }
  const ce = ';-webkit-print-color-adjust:exact;print-color-adjust:exact'
  const atTxt = atelierFiltre.value ? atelierLabel.value : 'Tous'
  const eqTxt = equipFiltre.value ? equipLabel.value : 'Tous'
  const rc = roleCol.value
  const rows = list.map((p, i) => {
    const sc = scoreDe(p)
    const w = sc == null ? 0 : Math.round(sc * 100)
    const col = COL[niv(sc)]
    return '<tr' + (p.suffisant ? '' : ' class="insuff"') + '><td class="r">' + (p.suffisant ? i + 1 : '·') + '</td><td><b>' + esc(p.nom) + '</b>' + (p.fonction ? ' <i>' + esc(p.fonction) + '</i>' : '') + '</td><td class="r">' + p.nbPostes + '</td><td><span class="bt"><span class="bf" style="width:' + w + '%;background:' + col + ce + '"></span></span></td><td class="r" style="color:' + col + ';font-weight:800">' + pctR(sc) + '</td><td class="r">' + pctR(autreMetric(p)) + '</td><td class="r">' + fmtInt(p.prodTot) + '</td><td class="r">' + fmtInt(p.boitesTot) + '</td><td class="r">' + pct1(p.rebutRate) + '</td><td class="r">' + pct1(p[rc.key]) + '</td><td class="r">' + p.nbEquip + '</td></tr>'
  }).join('')
  const html = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Performance du personnel</title>' +
    '<style>*{box-sizing:border-box}body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1b2733;margin:24px;font-size:12px}' +
    'h1{font-size:18px;margin:0 0 2px}.sub{color:#64748b;margin:0 0 10px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:3px 24px;margin:0 0 12px}.meta b{color:#475569}' +
    'table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:5px 8px;border-bottom:1px solid #eef2f6}th{background:#ecfdf5;color:#0f766e;font-size:10px;text-transform:uppercase}' +
    'td.r,th.r{text-align:right;font-variant-numeric:tabular-nums}td i{color:#94a3b8;font-weight:400;font-style:normal}' +
    '.bt{display:block;width:120px;height:12px;background:#eef2f6;border-radius:5px;overflow:hidden}.bf{display:block;height:100%}' +
    '.insuff td{color:#94a3b8}.note{margin-top:10px;font-size:10px;color:#94a3b8;line-height:1.5}.foot{margin-top:20px;color:#94a3b8;font-size:10px;border-top:1px solid #eee;padding-top:6px}@media print{body{margin:12mm}}</style></head><body>' + LOGO_HTML +
    '<h1>Performance du personnel — ' + esc(ROLE_LBL[role.value]) + 's</h1>' +
    '<p class="sub">Classement sur le ' + esc(scoreLabel.value) + ' · ' + (scoreMetric.value === 'rendement' ? 'production réelle ÷ théorique' : 'arrêts planifiés et pannes exclus') + '</p>' +
    '<div class="meta"><div><b>Période :</b> ' + esc(dFr(du.value)) + ' → ' + esc(dFr(au.value)) + '</div><div><b>Atelier :</b> ' + esc(atTxt) + '</div><div><b>Équipement :</b> ' + esc(eqTxt) + '</div><div><b>' + esc(scoreLabel.value) + ' moyen (pondéré) :</b> ' + pctR(scoreMoyen.value) + '</div><div><b>Personnes :</b> ' + list.length + '</div></div>' +
    '<table><thead><tr><th class="r">#</th><th>Personne</th><th class="r">Postes</th><th>' + esc(scoreLabel.value) + '</th><th class="r">' + (scoreMetric.value === 'rendement' ? 'TRS tech.' : 'Rendement') + '</th><th class="r">Quantité</th><th class="r">Boîtes</th><th class="r">Rebuts</th><th class="r">' + esc(rc.lbl) + '</th><th class="r">Polyv.</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    '<p class="note">Comparer à iso-équipement. Le TRS technique exclut arrêts planifiés et pannes (ce qui échappe à l\'opérateur). Outil de coaching / ciblage formation. Personnes avec moins de ' + MIN_POSTES + ' postes (ou sans cadence définie) en gris, hors classement.</p>' +
    '<p class="foot">ProdTrack — LDM Groupe · Document généré le ' + esc(new Date().toLocaleDateString('fr-FR')) + '</p></body></html>'
  const w = window.open('', '_blank')
  if (!w) { msg.value = 'Autorise les pop-ups pour générer le PDF.'; return }
  w.document.write(html); w.document.close(); w.focus()
  setTimeout(() => { try { w.print() } catch (e) {} }, 350)
}
</script>

<template>
  <div class="perf">
    <PageHeader title="Performance du personnel" subtitle="Rendement, TRS (global et technique) et indicateurs par rôle, par personne — à partir des saisies TRS (Fait par, Vérifié par, Superviseur de shift)." tone="teal">
      <button v-if="cstVisible" class="rp-cst-tgl" @click="reduireCst" title="Changer la taille de la constellation (compact / normal / grand)">
        {{ cstSizeLabel }}
      </button>
      <button class="rp-cst-tgl" :class="{ off: !cstVisible }" @click="toggleCst" :title="cstVisible ? 'Masquer la constellation' : 'Afficher la constellation'">
        {{ cstVisible ? '★ Visible' : '★ Masquée' }}
      </button>
    </PageHeader>

    <ConstellationPerf
      v-if="cstVisible && !chargement && evalues.length"
      class="rp-constell"
      :class="'rp-cst-' + cstSize"
      eyebrow="PRODTRACK · PERSONNEL"
      title="Performance du personnel — constellation"
      :metric-label="scoreLabel"
      :groups="groupsC"
      :nodes="nodesC"
      :counters="countersC"
      :headline="headlineC"
      :top-label="topLabelC"
    >
      <template #controls>
        <select v-model="cstAtelier"><option value="">Tous les ateliers</option><option v-for="a in cstAteliersOpts" :key="a" :value="a">{{ a }}</option></select>
        <select v-model="cstFonction"><option value="">Toutes les fonctions</option><option v-for="f in cstFonctionsOpts" :key="f" :value="f">{{ f }}</option></select>
        <button v-if="cstAtelier || cstFonction" @click="cstAtelier = ''; cstFonction = ''" title="Réinitialiser les filtres">✕</button>
        <span>{{ nodesC.length }} pers.</span>
      </template>
    </ConstellationPerf>
    <p v-if="msg" class="alert">{{ msg }}</p>

    <div class="pf-bar">
      <label class="pf-f">Du<input type="date" v-model="du" /></label>
      <label class="pf-f">Au<input type="date" v-model="au" /></label>
      <label class="pf-f">Atelier
        <select v-model="atelierFiltre">
          <option value="">Tous les ateliers</option>
          <option v-for="nom in ateliersListe" :key="nom" :value="nom">{{ nom }}</option>
        </select>
      </label>
      <label class="pf-f">Équipement
        <select v-model="equipFiltre">
          <option value="">Tous les équipements</option>
          <option v-for="e in equipsListe" :key="e.id" :value="e.id">{{ e.code }}{{ e.nom ? ' — ' + e.nom : '' }}</option>
        </select>
      </label>
      <button class="pf-apply" @click="appliquer">Appliquer</button>
      <input class="pf-search" v-model="recherche" placeholder="Rechercher une personne…" />
    </div>
    <div class="pf-bar2">
      <div class="pf-tabs">
        <button :class="{ on: role === 'operateur' }" @click="choisirRole('operateur')">Opérateurs</button>
        <button :class="{ on: role === 'chef' }" @click="choisirRole('chef')">Chefs de ligne</button>
        <button :class="{ on: role === 'superviseur' }" @click="choisirRole('superviseur')">Superviseurs</button>
      </div>
      <div class="pf-metric">
        <span class="pm-l">Noter sur</span>
        <div class="pf-tabs sm">
          <button :class="{ on: scoreMetric === 'trsTech' }" @click="scoreMetric = 'trsTech'">TRS technique</button>
          <button :class="{ on: scoreMetric === 'rendement' }" @click="scoreMetric = 'rendement'">Rendement</button>
        </div>
      </div>
    </div>

    <p v-if="chargement" class="pf-empty">Chargement…</p>
    <div v-else-if="!roleDispo" class="pf-empty">
      <template v-if="!postesFiltres.length">Aucune saisie TRS sur la période sélectionnée{{ (atelierFiltre || equipFiltre) ? ' pour cette sélection' : '' }}. Élargis la période (en haut) puis « Appliquer ».</template>
      <template v-else><b>{{ postesFiltres.length }}</b> saisie(s) TRS trouvée(s) sur la période, mais aucune n'a le champ « {{ ROLE_LBL[role] }} » renseigné — ce classement reste donc vide.
        <template v-if="role === 'operateur'"> Renseigne <b>« Fait par »</b> dans Saisie TRS (les anciennes saisies ne l'ont pas rétroactivement).</template>
        <template v-else-if="role === 'chef'"> Renseigne <b>« Vérifié par »</b> dans Saisie TRS.</template>
        <template v-else> Renseigne <b>« Superviseur de shift »</b> dans Saisie TRS (migration 015 requise).</template>
      </template>
    </div>

    <template v-else>
      <div class="kpi-row">
        <div class="kpi"><div class="kpi-v">{{ evalues.length }}</div><div class="kpi-l">Personnes évaluées <small>(≥ {{ MIN_POSTES }} postes)</small></div></div>
        <div class="kpi teal"><div class="kpi-v">{{ pctR(scoreMoyen) }}</div><div class="kpi-l">{{ scoreLabel }} moyen (pondéré)</div></div>
        <div class="kpi"><div class="kpi-v">{{ fmtInt(volumeTotal) }}</div><div class="kpi-l">Volume produit (période)</div></div>
        <div class="kpi vert"><div class="kpi-v sm">{{ meilleur ? meilleur.nom : '—' }}</div><div class="kpi-l">Meilleur {{ scoreLabelBas }}<template v-if="meilleur"> · {{ pctR(meilleur.score) }}</template></div></div>
      </div>

      <section class="card">
        <div class="tb"><h2 class="card-title">Classement — {{ ROLE_LBL[role] }}s <span class="ct-sub">{{ scoreLabelBas }} {{ sensTri === 'asc' ? 'croissant' : 'décroissant' }}</span></h2>
          <div class="pf-tabs sm tri-sel">
            <button :class="{ on: sensTri === 'desc' }" @click="sensTri = 'desc'">↓ Décroissant</button>
            <button :class="{ on: sensTri === 'asc' }" @click="sensTri = 'asc'">↑ Croissant</button>
          </div>
          <button class="pf-pdf" @click="exporterPDF">⬇ Exporter PDF</button></div>
        <div class="tbl-scroll">
          <table class="tbl">
            <thead><tr><th>#</th><th>Personne</th><th class="r">Postes</th><th class="rdt-col">{{ scoreLabel }}</th><th class="r">{{ scoreMetric === 'rendement' ? 'TRS tech.' : 'Rendement' }}</th><th class="r">Quantité</th><th class="r">Boîtes</th><th class="r">Rebuts</th><th class="r">Retouches</th><th class="r">{{ roleCol.lbl }}</th><th class="r">Polyv.</th><th></th></tr></thead>
            <tbody>
              <tr v-for="(p, i) in classementAffiche" :key="p.nom" :class="{ insuff: !p.suffisant }">
                <td class="rang">{{ p.suffisant ? i + 1 : '·' }}</td>
                <td class="nom">{{ p.nom }}<span v-if="p.fonction" class="sub2"> · {{ p.fonction }}</span></td>
                <td class="r">{{ p.nbPostes }}</td>
                <td>
                  <div class="rdt-cell">
                    <div class="rdt-bar"><span class="rdt-f" :class="niv(scoreDe(p))" :style="{ width: (scoreDe(p) == null ? 0 : Math.round(scoreDe(p) * 100)) + '%' }"></span></div>
                    <b :class="niv(scoreDe(p))">{{ pctR(scoreDe(p)) }}</b>
                  </div>
                </td>
                <td class="r" :class="niv(autreMetric(p))">{{ pctR(autreMetric(p)) }}</td>
                <td class="r vol">{{ fmtInt(p.prodTot) }}</td>
                <td class="r vol">{{ fmtInt(p.boitesTot) }}</td>
                <td class="r" :class="{ warnq: p.rebutRate > 0.03 }">{{ pct1(p.rebutRate) }}</td>
                <td class="r">{{ pct1(p.retoucheRate) }}</td>
                <td class="r">{{ pct1(p[roleCol.key]) }}</td>
                <td class="r">{{ p.nbEquip }}</td>
                <td class="r"><button class="icon-b detail-b" @click="detail = detail === p.nom ? null : p.nom">{{ detail === p.nom ? '▲' : 'Détail' }}</button></td>
              </tr>
              <tr v-if="!classementAffiche.length"><td colspan="12" class="vide">Aucune donnée sur la période.</td></tr>
            </tbody>
          </table>
        </div>
        <div v-if="!enRecherche && classement.length > TOP_N" class="voir-plus">
          <button class="vp-btn" @click="voirTous = !voirTous">{{ voirTous ? '▴ Réduire à ' + TOP_N : '▾ Voir les ' + nbMasques + ' autre' + (nbMasques > 1 ? 's' : '') }}</button>
        </div>
        <p v-else-if="enRecherche" class="vp-hint">{{ classement.length }} résultat{{ classement.length > 1 ? 's' : '' }} pour « {{ recherche }} »</p>
        <p class="pf-note">Comparer <b>à iso-équipement</b> (le rendement est normalisé, mais les habitudes diffèrent selon la machine). Le <b>TRS technique</b> exclut les arrêts planifiés et les pannes — ce qui échappe à l'opérateur — d'où son usage pour le classement. Pour les chefs, « Taux vérif. » = part des postes de leurs lignes qu'ils ont vérifiés ; pour les superviseurs, « Ratio planifié » = part planifiée des arrêts de leurs shifts. Outil de coaching, pas de sanction. Moins de {{ MIN_POSTES }} postes (ou sans cadence) : en gris, hors classement. Un poste tenu <b>en binôme</b> (2 opérateurs dans « Fait par ») est crédité aux <b>deux</b>.</p>
      </section>

      <section v-if="ficheDe" class="card fiche">
        <div class="tb"><h2 class="card-title">{{ ficheDe.nom }}<span v-if="ficheDe.fonction" class="ct-sub"> · {{ ficheDe.fonction }}</span></h2><button class="icon-b" @click="detail = null">Fermer ✕</button></div>
        <div class="fiche-kpis">
          <div class="fk"><span class="fk-l">TRS global</span><b :class="niv(ficheDe.trsGlobal)">{{ pctR(ficheDe.trsGlobal) }}</b></div>
          <div class="fk"><span class="fk-l">TRS technique</span><b :class="niv(ficheDe.trsTech)">{{ pctR(ficheDe.trsTech) }}</b></div>
          <div class="fk"><span class="fk-l">Quantité produite</span><b>{{ fmtInt(ficheDe.prodTot) }}</b></div>
          <div class="fk"><span class="fk-l">Quantité (boîtes)</span><b>{{ fmtInt(ficheDe.boitesTot) }}</b></div>
          <div class="fk"><span class="fk-l">Disponibilité</span><b>{{ pctR(ficheDe.dispo) }}</b></div>
          <div class="fk"><span class="fk-l">Performance (rendement)</span><b :class="niv(ficheDe.rendement)">{{ pctR(ficheDe.rendement) }}</b></div>
          <div class="fk"><span class="fk-l">Qualité</span><b>{{ pctR(ficheDe.qualite) }}</b></div>
          <div class="fk"><span class="fk-l">Postes</span><b>{{ ficheDe.nbPostes }}</b></div>
          <div class="fk"><span class="fk-l">Rebuts</span><b>{{ pct1(ficheDe.rebutRate) }}</b></div>
          <div class="fk"><span class="fk-l">Retouches</span><b>{{ pct1(ficheDe.retoucheRate) }}</b></div>
          <div v-if="role === 'operateur'" class="fk"><span class="fk-l">Réglages (part)</span><b>{{ pct1(ficheDe.reglagePart) }}</b></div>
          <div v-if="role === 'chef'" class="fk"><span class="fk-l">Taux vérification</span><b>{{ pct1(ficheDe.tauxVerif) }}</b></div>
          <div v-if="role === 'superviseur'" class="fk"><span class="fk-l">Ratio planifié/subi</span><b>{{ pct1(ficheDe.ratioPlan) }}</b></div>
        </div>
        <div class="fiche-grid">
          <div class="fg-card">
            <h3 class="fg-t">{{ scoreLabel }} mensuel</h3>
            <MiniChart :labels="MOIS" :format="v => v + ' %'" show-values :value-format="v => v ? Math.round(v) + '%' : ''" :max="100" :series="[{ label: scoreLabel, color: '#0d9488', data: ficheDe.trend }]" />
          </div>
          <div class="fg-card">
            <h3 class="fg-t">Par équipement</h3>
            <div class="tbl-scroll">
              <table class="tbl mini2">
                <thead><tr><th>Équipement</th><th class="r">Postes</th><th class="r">Qté</th><th class="r">Rendement</th><th class="r">TRS tech.</th></tr></thead>
                <tbody>
                  <tr v-for="eq in ficheDe.topEquips" :key="eq.id"><td class="nom">{{ eq.code }}<span v-if="eq.nom" class="sub2"> · {{ eq.nom }}</span></td><td class="r">{{ eq.postes }}</td><td class="r">{{ fmtInt(eq.prod) }}</td><td class="r"><b :class="niv(eq.rendement)">{{ pctR(eq.rendement) }}</b></td><td class="r" :class="niv(eq.trsTech)">{{ pctR(eq.trsTech) }}</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.perf { max-width: 1760px; margin: 0 auto; padding: 6px 4px 24px; }
.rp-constell { margin-bottom: 16px; }
/* Taille de la constellation : compact / normal / grand.
   La hauteur du SVG est contrainte via :deep() pour que le bouton règle réellement la hauteur affichée. */
.rp-constell.rp-cst-compact :deep(.cst-svg) { max-height: 260px; width: auto; margin: 0 auto; }
.rp-constell.rp-cst-normal :deep(.cst-svg)  { max-height: 460px; width: auto; margin: 0 auto; }
.rp-constell.rp-cst-grand :deep(.cst-svg)   { max-height: none; width: 100%; }
.rp-constell.rp-cst-compact :deep(.cst-stage),
.rp-constell.rp-cst-normal :deep(.cst-stage) { display: flex; justify-content: center; }
.rp-cst-tgl { font: inherit; font-size: 12.5px; font-weight: 700; color: #0f766e; background: #ecfeff; border: 1px solid #a5f3fc; border-radius: 9px; padding: 7px 13px; cursor: pointer; white-space: nowrap; margin-left: 6px; }
.rp-cst-tgl:hover { background: #cffafe; }
.rp-cst-tgl.off { color: #64748b; background: #f1f5f9; border-color: #e2e8f0; }
.rp-cstbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 2px 0 8px; }
.rp-cstlab { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: .06em; color: #64748b; }
.rp-cstbar select { padding: 6px 10px; border: 1px solid #cbd5e1; border-radius: 9px; font: inherit; font-size: 13px; background: #fff; color: #0f172a; }
.rp-cstbar select:focus { outline: none; border-color: #0d9488; box-shadow: 0 0 0 3px rgba(13,148,136,.15); }
.rp-cstclear { border: 1px solid #e2e8f0; background: #f8fafc; color: #475569; font-size: 12.5px; font-weight: 700; padding: 6px 11px; border-radius: 9px; cursor: pointer; }
.rp-cstclear:hover { border-color: #0d9488; color: #0d9488; }
.rp-cstn { margin-left: auto; font-size: 12.5px; font-weight: 700; color: #64748b; }
.rp-cstempty { padding: 32px; text-align: center; color: #64748b; font-weight: 600; background: #f8fafc; border: 1px dashed #e2e8f0; border-radius: 12px; margin-bottom: 16px; }
.alert { background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; border-radius: 10px; padding: 10px 14px; font-size: 13px; }
.pf-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 4px 0 10px; }
.pf-bar2 { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; margin: 0 0 16px; }
.pf-f { display: flex; flex-direction: column; gap: 3px; font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: .03em; }
.pf-f input, .pf-f select { font-size: 14px; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.pf-apply { align-self: flex-end; background: #0d9488; color: #fff; border: 0; border-radius: 8px; padding: 9px 16px; font-size: 13px; font-weight: 700; cursor: pointer; }
.pf-search { flex: 1; min-width: 180px; font-size: 14px; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.pf-tabs { display: inline-flex; gap: 2px; background: #f1f5f9; border-radius: 9px; padding: 3px; }
.pf-tabs button { border: 0; background: none; font-size: 13px; font-weight: 700; color: #64748b; padding: 7px 14px; border-radius: 7px; cursor: pointer; }
.pf-tabs button.on { background: #fff; color: #0f766e; box-shadow: 0 1px 2px rgba(16,24,40,.1); }
.pf-tabs.sm button { font-size: 12px; padding: 6px 11px; }
.pf-metric { display: flex; align-items: center; gap: 8px; }
.pm-l { font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: .03em; }
.pf-pdf { margin-left: auto; border: 1px solid #99f6e4; background: #f0fdfa; color: #0f766e; border-radius: 8px; padding: 7px 14px; font-size: 13px; font-weight: 700; cursor: pointer; white-space: nowrap; }
.pf-pdf:hover { background: #0d9488; border-color: #0d9488; color: #fff; }
.pf-empty { color: #64748b; font-size: 14px; padding: 24px 4px; }
.kpi-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-bottom: 16px; }
.kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; border-left: 4px solid #cbd5e1; }
.kpi-v { font-size: 26px; font-weight: 800; color: #0f172a; line-height: 1.1; }
.kpi-v.sm { font-size: 17px; }
.kpi-l { font-size: 12px; color: #64748b; font-weight: 600; margin-top: 3px; }
.kpi-l small { font-weight: 500; color: #94a3b8; }
.kpi.teal { border-left-color: #0d9488; } .kpi.teal .kpi-v { color: #0f766e; }
.kpi.vert { border-left-color: #16a34a; } .kpi.vert .kpi-v { color: #15803d; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px 18px; margin-bottom: 16px; }
.tb { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.card-title { margin: 0; font-size: 16px; font-weight: 800; }
.ct-sub { font-size: 12px; font-weight: 600; color: #94a3b8; }
.tbl-scroll { overflow-x: auto; }
.tbl { width: 100%; border-collapse: collapse; font-size: 13.5px; }
.tbl th { text-align: left; font-size: 11.5px; text-transform: uppercase; letter-spacing: .03em; color: #64748b; padding: 8px 10px; border-bottom: 2px solid #e2e8f0; white-space: nowrap; }
.tbl td { padding: 9px 10px; border-bottom: 1px solid #eef2f6; }
.tbl td.nom { font-weight: 700; color: #0f172a; }
.r { text-align: right; } .rdt-col { min-width: 160px; }
.rang { font-weight: 800; color: #94a3b8; width: 28px; }
.sub2 { color: #94a3b8; font-weight: 400; font-size: 12px; }
.vol { font-weight: 700; font-variant-numeric: tabular-nums; }
.warnq { color: #b45309; font-weight: 700; }
.rdt-cell { display: flex; align-items: center; gap: 9px; min-width: 150px; }
.rdt-bar { flex: 1; height: 11px; background: #f1f5f9; border-radius: 6px; overflow: hidden; min-width: 70px; }
.rdt-f { display: block; height: 100%; border-radius: 6px; }
.rdt-f.vert { background: #16a34a; } .rdt-f.orange { background: #d97706; } .rdt-f.rouge { background: #dc2626; } .rdt-f.none { background: #cbd5e1; }
.rdt-cell b { font-variant-numeric: tabular-nums; min-width: 46px; text-align: right; }
td.vert, b.vert { color: #15803d; } td.orange, b.orange { color: #b45309; } td.rouge, b.rouge { color: #dc2626; } td.none, b.none { color: #94a3b8; }
.insuff { opacity: .55; }
.insuff .nom { font-weight: 600; }
.vide { text-align: center; color: #94a3b8; padding: 22px; }
.icon-b { border: 1px solid #e2e8f0; background: #fff; color: #475569; font-size: 12.5px; font-weight: 700; padding: 4px 10px; border-radius: 7px; cursor: pointer; }
.icon-b:hover { background: #f8fafc; }
.detail-b { background: #4f46e5; border-color: #4f46e5; color: #fff; }
.detail-b:hover { background: #4338ca; border-color: #4338ca; color: #fff; }
.tri-sel { margin-left: 4px; background: #ccfbf1; }
.tri-sel button { color: #0f766e; }
.tri-sel button.on { background: #0d9488; color: #fff; box-shadow: 0 1px 3px rgba(13,148,136,.45); }
.voir-plus { display: flex; justify-content: center; margin-top: 12px; }
.vp-btn { border: 1px solid #99f6e4; background: #f0fdfa; color: #0f766e; border-radius: 9px; padding: 8px 18px; font-size: 13px; font-weight: 700; cursor: pointer; }
.vp-btn:hover { background: #0d9488; border-color: #0d9488; color: #fff; }
.vp-hint { margin: 12px 2px 0; font-size: 12px; color: #94a3b8; text-align: center; }
.pf-note { margin: 12px 2px 0; font-size: 12px; color: #94a3b8; line-height: 1.6; }
.pf-note b { color: #64748b; }
.fiche { border-color: #99f6e4; }
.fiche-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 10px; margin-bottom: 16px; }
.fk { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 9px 12px; display: flex; flex-direction: column; gap: 2px; }
.fk-l { font-size: 11px; color: #64748b; font-weight: 600; }
.fk b { font-size: 17px; color: #0f172a; font-variant-numeric: tabular-nums; }
.fiche-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.fg-card { border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; }
.fg-t { margin: 0 0 10px; font-size: 13px; font-weight: 800; color: #0f172a; }
.mini2 { font-size: 12.5px; }
.mini2 th { font-size: 10.5px; padding: 6px 8px; }
.mini2 td { padding: 6px 8px; }
@media (max-width: 760px) { .fiche-grid { grid-template-columns: 1fr; } }
</style>
