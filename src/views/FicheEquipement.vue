<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import { useRoute, useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import { getAteliers, getProduits, invalider } from '../referentiels'

const route = useRoute()
const router = useRouter()
const idEquip = computed(() => route.query.id ? String(route.query.id) : '')
const num = (v, d = 0) => { const n = Number(v); return isFinite(n) ? n : d }
async function fetchAllPaged(make) { const page = 1000; let from = 0, all = []; while (true) { const { data, error } = await make().range(from, from + page - 1); if (error || !data || !data.length) break; all = all.concat(data); if (data.length < page) break; from += page } return all }

const MOIS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc']
// [cle, colonne, libellé, couleur, groupe] — planifié vs subi (idem Suivi TRS)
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
const STATUTS = {
  en_service: { label: 'En service', c: '#15803d', bg: '#dcfce7' },
  arret: { label: "À l'arrêt", c: '#475569', bg: '#f1f5f9' },
  maintenance: { label: 'En maintenance', c: '#b45309', bg: '#fef3c7' },
  qualification: { label: 'En qualification', c: '#1d4ed8', bg: '#dbeafe' },
  reforme: { label: 'Réformé', c: '#b91c1c', bg: '#fee2e2' }
}

const chargement = ref(true)
const annee = ref(new Date().getFullYear())
const equipement = ref(null)
const ateliers = ref([])
const cadences = ref([])
const produits = ref([])
const postes = ref([])
const tab = ref('identite')
const editing = ref(false)
const sauveMsg = ref('')

async function charger() {
  chargement.value = true
  const cols = 'equipement_id, produit_id, date, temps_ouverture_min, production_realisee, rebuts, arret_format_min, arret_vdlg_min, arret_vdlp_min, arret_nettoyage_min, arret_maintenance_min, arret_panne_min, arret_attente_min, arret_reglage_min, arret_autre_min'
  const [re, ra, rc, rp, rt] = await Promise.all([
    supabase.from('equipements').select('*').eq('id', idEquip.value).maybeSingle(),
    getAteliers(),
    fetchAllPaged(() => supabase.from('cadences_produit').select('equipement_id, produit_id, cadence_nominale, unite_cadence, mode').eq('equipement_id', idEquip.value)),
    getProduits(),
    fetchAllPaged(() => supabase.from('trs_postes').select(cols).eq('equipement_id', idEquip.value).eq('actif', true).gte('date', annee.value + '-01-01').lte('date', annee.value + '-12-31'))
  ])
  equipement.value = re && re.data ? re.data : null
  ateliers.value = ra || []
  cadences.value = rc || []
  produits.value = rp || []
  postes.value = rt || []
  chargement.value = false
}
onMounted(charger)

const atelierNom = computed(() => { const a = ateliers.value.find(a => String(a.id) === String(equipement.value && equipement.value.atelier_id)); return a ? (a.nom || a.code) : '' })
const prodById = computed(() => { const m = {}; for (const p of produits.value) m[p.id] = p; return m })
const statutMeta = computed(() => STATUTS[(equipement.value && equipement.value.statut) || 'en_service'] || STATUTS.en_service)
const objectif = computed(() => { const o = num(equipement.value && equipement.value.objectif_trs, 0); return o > 0 ? o : 0.75 })

function cadenceDe(pr) {
  const c = cadences.value.find(c => c.produit_id === pr)
  if (!c || c.cadence_nominale == null) return { value: 0, mode: 'debit' }
  const v = Number(c.cadence_nominale)
  if (c.mode === 'temps') return { value: v > 0 ? 60 / v : 0, mode: 'debit' }
  return { value: v, mode: c.mode || 'debit' }
}
function cadenceInfo(pr) { const c = cadences.value.find(c => c.produit_id === pr); return c ? { nominale: num(c.cadence_nominale), unite: c.unite_cadence || '', mode: c.mode || 'debit' } : null }

// ---- TRS année en cours ----
const trs = computed(() => {
  let ouverture = 0, fonct = 0, theo = 0, prodPerf = 0, ecoule = 0, fonctPerf = 0, prodQual = 0, rebutsQual = 0, arrPlan = 0, nb = 0
  const arrets = Object.fromEntries(MOTIFS.map(m => [m[0], 0]))
  for (const s of postes.value) {
    const to = num(s.temps_ouverture_min); let arr = 0
    for (const mo of MOTIFS) { const v = num(s[mo[1]]); arrets[mo[0]] += v; arr += v; if (mo[4] === 'plan') arrPlan += v }
    const tf = Math.max(0, to - arr); ouverture += to; fonct += tf; nb++
    const cd = cadenceDe(s.produit_id)
    if (cd.mode === 'cycle') { ecoule += num(s.production_realisee); fonctPerf += tf }
    else if (cd.value > 0) { theo += (tf / 60) * cd.value; prodPerf += num(s.production_realisee); prodQual += num(s.production_realisee); rebutsQual += num(s.rebuts) }
  }
  const dispo = ouverture ? fonct / ouverture : 0
  const perf = theo ? Math.min(1, prodPerf / theo) : (fonctPerf ? Math.min(1, ecoule / fonctPerf) : 0)
  const qualite = prodQual ? Math.max(0, (prodQual - rebutsQual) / prodQual) : (nb ? 1 : 0)
  const requis = Math.max(0, ouverture - arrPlan)
  const dispoTech = requis ? fonct / requis : 0
  return { ouverture, fonct, dispo, perf, qualite, trs: dispo * perf * qualite, dispoTech, trsTech: dispoTech * perf * qualite, arrets, nb }
})
const trsMensuel = computed(() => {
  const parM = {}
  for (const s of postes.value) {
    const mo = new Date(s.date).getMonth()
    if (!parM[mo]) parM[mo] = { ouv: 0, fonct: 0, theo: 0, prodPerf: 0, ecoule: 0, fonctPerf: 0, prodQual: 0, reb: 0 }
    const a = parM[mo], to = num(s.temps_ouverture_min); let arr = 0
    for (const m of MOTIFS) arr += num(s[m[1]])
    const tf = Math.max(0, to - arr); a.ouv += to; a.fonct += tf
    const cd = cadenceDe(s.produit_id)
    if (cd.mode === 'cycle') { a.ecoule += num(s.production_realisee); a.fonctPerf += tf }
    else if (cd.value > 0) { a.theo += (tf / 60) * cd.value; a.prodPerf += num(s.production_realisee); a.prodQual += num(s.production_realisee); a.reb += num(s.rebuts) }
  }
  const out = []
  for (let mo = 0; mo < 12; mo++) {
    const a = parM[mo]
    if (!a) { out.push({ lib: MOIS[mo], trs: null }); continue }
    const dispo = a.ouv ? a.fonct / a.ouv : 0
    const perf = a.theo ? Math.min(1, a.prodPerf / a.theo) : (a.fonctPerf ? Math.min(1, a.ecoule / a.fonctPerf) : 0)
    const qualite = a.prodQual ? Math.max(0, (a.prodQual - a.reb) / a.prodQual) : 1
    out.push({ lib: MOIS[mo], trs: dispo * perf * qualite })
  }
  return out
})
const trsMensuelMax = computed(() => Math.max(0.01, ...trsMensuel.value.map(m => m.trs || 0)))
const paretoArrets = computed(() => {
  const rows = MOTIFS.map(m => ({ lib: m[2], col: m[3], grp: m[4], min: trs.value.arrets[m[0]] || 0 })).filter(r => r.min > 0).sort((a, b) => b.min - a.min)
  const max = rows.length ? rows[0].min : 1
  const totPlan = rows.filter(r => r.grp === 'plan').reduce((s, r) => s + r.min, 0)
  const totSubi = rows.filter(r => r.grp === 'subi').reduce((s, r) => s + r.min, 0)
  return { rows, max, totPlan, totSubi }
})
const produitsFab = computed(() => {
  const by = {}
  for (const s of postes.value) { const pid = s.produit_id; if (!pid) continue; if (!by[pid]) by[pid] = { pid, prod: 0, nb: 0 }; by[pid].prod += num(s.production_realisee); by[pid].nb++ }
  return Object.values(by).map(r => { const p = prodById.value[r.pid]; const ci = cadenceInfo(r.pid); return { ...r, code: p ? p.code_pf : '?', designation: p ? p.designation : '', cad: ci } }).sort((a, b) => b.prod - a.prod)
})

// ===== PERSONNEL HABILITÉ (branché Formation/Habilitations via organigramme) =====
const normP = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
const eqNS = (s) => normP(s).replace(/ /g, '')
const persoCharge = ref(false), persoLoading = ref(false)
const organigramme = ref([]), formations = ref([]), formationsAll = ref([]), enregistrements = ref([]), requises = ref([])
async function chargerPersonnel() {
  if (persoCharge.value || persoLoading.value) return
  persoLoading.value = true
  const [ro, rf, rfa, re, rq] = await Promise.all([
    fetchAllPaged(() => supabase.from('organigramme').select('id, nom, matricule, fonction, atelier_id, equipe, equipement, machine').eq('actif', true)),
    fetchAllPaged(() => supabase.from('formations').select('id, nom, validite_mois, actif').eq('actif', true)),
    fetchAllPaged(() => supabase.from('formations').select('id, nom')),
    fetchAllPaged(() => supabase.from('formation_enregistrements').select('personne_id, formation_id, date_formation, resultat')),
    fetchAllPaged(() => supabase.from('formation_requise').select('fonction, formation_id'))
  ])
  organigramme.value = ro || []; formations.value = rf || []; formationsAll.value = rfa || []; enregistrements.value = re || []; requises.value = rq || []
  persoCharge.value = true; persoLoading.value = false
}
const nomCle = (nom) => normP(nom)
const formationById = computed(() => { const m = {}; for (const f of formations.value) m[f.id] = f; return m })
const toutesFormationsById = computed(() => { const m = {}; for (const f of formationsAll.value) m[f.id] = f; return m })
const canonParNom = computed(() => { const m = {}; for (const f of formations.value) { const k = nomCle(f.nom); if (k && !(k in m)) m[k] = f.id } for (const f of formationsAll.value) { const k = nomCle(f.nom); if (k && !(k in m)) m[k] = f.id } return m })
function canonId(fid) { const f = toutesFormationsById.value[fid] || formationById.value[fid]; if (!f) return fid; const k = nomCle(f.nom); return (k && canonParNom.value[k]) || fid }
const requisParFonction = computed(() => { const m = {}; for (const r of requises.value) { (m[r.fonction] = m[r.fonction] || new Set()).add(canonId(r.formation_id)) } return m })
function addMonths(dateStr, mo) { if (!dateStr) return null; const d = new Date(String(dateStr).slice(0, 10) + 'T00:00:00'); if (isNaN(d.getTime())) return null; d.setMonth(d.getMonth() + mo); return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10) }
const today = new Date().toISOString().slice(0, 10)
const dans60 = (() => { const d = new Date(today + 'T00:00:00'); d.setDate(d.getDate() + 60); return d.toISOString().slice(0, 10) })()
const enrEnrichis = computed(() => enregistrements.value.map(e => { const cfid = canonId(e.formation_id); const f = formationById.value[cfid]; const ds = e.date_formation ? String(e.date_formation).slice(0, 10) : ''; const exp = (f && f.validite_mois && ds) ? addMonths(ds, f.validite_mois) : null; let cell = 'valide'; if (e.resultat === 'non acquis') cell = 'expire'; else if (exp) cell = exp < today ? 'expire' : (exp <= dans60 ? 'bientot' : 'valide'); return { personne_id: e.personne_id, formation_id: cfid, date_formation: ds || e.date_formation, cell } }))
const latestByKey = computed(() => { const m = {}; for (const e of enrEnrichis.value) { const k = e.personne_id + '|' + e.formation_id; if (!m[k] || String(e.date_formation) > String(m[k].date_formation)) m[k] = e } return m })
const persAffectes = computed(() => {
  const eq = equipement.value; if (!eq) return []
  const codeNS = eqNS(eq.code), nomN = normP(eq.nom), typeN = normP(eq.type)
  return organigramme.value.filter(p => {
    const toks = [...String(p.machine || '').split(','), ...String(p.equipement || '').split(',')].map(t => t.trim()).filter(Boolean)
    return toks.some(t => { const tN = normP(t), tNS = eqNS(t); if (tN.length < 3) return false; return tNS === codeNS || (nomN && (nomN.includes(tN) || tN.includes(nomN))) || (typeN && tN === typeN) })
  })
})
const persById = computed(() => { const m = {}; for (const p of persAffectes.value) m[p.id] = p; return m })
function cellStatut(pid, fid) { const cf = canonId(fid); const e = latestByKey.value[pid + '|' + cf]; if (e) return e.cell; const p = persById.value[pid]; const req = p && requisParFonction.value[p.fonction]; return (req && req.has(cf)) ? 'manquant' : 'absent' }
const persHab = computed(() => persAffectes.value.map(p => {
  const req = requisParFonction.value[p.fonction]
  if (!req || !req.size) return { id: p.id, nom: p.nom, matricule: p.matricule, fonction: p.fonction, equipe: p.equipe, requises: 0, valides: 0, bientot: 0, expire: 0, manquant: 0, taux: null }
  let valides = 0, bientot = 0, expire = 0, manquant = 0
  for (const fid of req) { const st = cellStatut(p.id, fid); if (st === 'valide') valides++; else if (st === 'bientot') bientot++; else if (st === 'expire') expire++; else if (st === 'manquant') manquant++ }
  return { id: p.id, nom: p.nom, matricule: p.matricule, fonction: p.fonction, equipe: p.equipe, requises: req.size, valides, bientot, expire, manquant, taux: valides / req.size * 100 }
}).sort((a, b) => (a.taux == null ? 1000 : a.taux) - (b.taux == null ? 1000 : b.taux) || String(a.nom || '').localeCompare(String(b.nom || ''), 'fr')))
const persKpi = computed(() => { const l = persHab.value, t = l.filter(p => p.taux != null); return { total: l.length, ajour: l.filter(p => p.taux != null && p.taux >= 100).length, avecEcart: l.filter(p => p.expire > 0 || p.manquant > 0).length, couverture: t.length ? t.reduce((s, p) => s + p.taux, 0) / t.length : null } })

// ===== MAINTENANCE / TPM (dérivé de trs_postes, comme la page TPM) =====
const tpm = computed(() => {
  let ouv = 0, fonct = 0, maint = 0, panne = 0, evPanne = 0
  for (const s of postes.value) {
    const to = num(s.temps_ouverture_min); let arr = 0
    for (const m of MOTIFS) arr += num(s[m[1]])
    ouv += to; fonct += Math.max(0, to - arr); maint += num(s.arret_maintenance_min); panne += num(s.arret_panne_min)
    if (num(s.arret_panne_min) > 0) evPanne++
  }
  return { ouv, fonct, maint, panne, evPanne, mtbf: evPanne ? fonct / evPanne : 0, mttr: evPanne ? panne / evPanne : 0, dispo: ouv ? fonct / ouv : 0, nb: postes.value.length }
})
const tpmMensuel = computed(() => {
  const a = {}
  for (const s of postes.value) { const mo = new Date(s.date).getMonth(); if (!a[mo]) a[mo] = { ouv: 0, fonct: 0, mp: 0 }; const to = num(s.temps_ouverture_min); let arr = 0; for (const m of MOTIFS) arr += num(s[m[1]]); a[mo].ouv += to; a[mo].fonct += Math.max(0, to - arr); a[mo].mp += num(s.arret_maintenance_min) + num(s.arret_panne_min) }
  const out = []; for (let mo = 0; mo < 12; mo++) { const x = a[mo]; out.push({ lib: MOIS[mo], dispo: x && x.ouv ? x.fonct / x.ouv : null, mp: x ? x.mp : 0 }) }
  return out
})
const tpmMax = computed(() => Math.max(0.01, ...tpmMensuel.value.map(m => m.dispo || 0)))

// ===== QUALIFICATION & MÉTROLOGIE + DOCUMENTS (Phase 3) =====
function fmtDateFr(d) { if (!d) return '—'; const t = new Date(String(d).slice(0, 10) + 'T00:00:00'); return isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('fr-FR') }
function statutEch(d) { if (!d) return { label: 'Permanent', c: '#475569', bg: '#f1f5f9' }; const ds = String(d).slice(0, 10); if (ds < today) return { label: 'Expiré', c: '#b91c1c', bg: '#fee2e2' }; if (ds <= dans60) return { label: 'Bientôt', c: '#b45309', bg: '#fef3c7' }; return { label: 'Valide', c: '#15803d', bg: '#dcfce7' } }
const QUAL_TYPES = { QI: 'QI — Qualification installation', QO: 'QO — Qualification opérationnelle', QP: 'QP — Qualification performance', requalification: 'Requalification périodique', validation_nettoyage: 'Validation de nettoyage' }
const DOC_CATS = { notice: 'Notice constructeur', mode_operatoire: 'Mode opératoire', nettoyage: 'Instruction de nettoyage', schema: 'Schéma / plan technique', certificat: 'Certificat', qualification: 'Rapport de qualification', autre: 'Autre' }

const upLoading = ref(false)
async function uploadFichier(file, dossier) {
  const safe = String(file.name || 'fichier').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60)
  const path = idEquip.value + '/' + dossier + '/' + Date.now() + '_' + safe
  const { error } = await supabase.storage.from('equipements').upload(path, file, { upsert: false, cacheControl: '3600' })
  if (error) throw error
  return supabase.storage.from('equipements').getPublicUrl(path).data.publicUrl
}
async function choisirEtUploader(e, dossier) {
  const f = e.target.files && e.target.files[0]; e.target.value = ''
  if (!f) return null
  upLoading.value = true
  try { return await uploadFichier(f, dossier) } catch (err) { alert('Téléversement échoué : ' + err.message); return null } finally { upLoading.value = false }
}
async function photoUpload(e) { const u = await choisirEtUploader(e, 'photos'); if (u) form.photo_url = u }
async function planUpload(e) { const u = await choisirEtUploader(e, 'plans'); if (u) form.plan_url = u }

// --- Qualifications + instruments ---
const qualCharge = ref(false), qualLoading = ref(false)
const qualifs = ref([]), instruments = ref([])
async function chargerQualif() {
  if (qualCharge.value || qualLoading.value) return
  qualLoading.value = true
  const [rq, ri] = await Promise.all([
    fetchAllPaged(() => supabase.from('equipement_qualifications').select('*').eq('equipement_id', idEquip.value).eq('actif', true)),
    fetchAllPaged(() => supabase.from('equipement_instruments').select('*').eq('equipement_id', idEquip.value).eq('actif', true))
  ])
  qualifs.value = (rq || []).sort((a, b) => String(b.date_realisation || '').localeCompare(String(a.date_realisation || '')))
  instruments.value = (ri || []).sort((a, b) => String(a.nom || '').localeCompare(String(b.nom || ''), 'fr'))
  qualCharge.value = true; qualLoading.value = false
}
const qualKpi = computed(() => {
  const ech = (arr) => arr.filter(x => { const l = statutEch(x.date_echeance).label; return l === 'Expiré' || l === 'Bientôt' }).length
  return { nbQ: qualifs.value.length, qEch: ech(qualifs.value), nbI: instruments.value.length, iEch: ech(instruments.value) }
})
const qForm = reactive({ id: null, type: 'QI', reference: '', date_realisation: '', date_echeance: '', document_url: '', observations: '' })
const qOpen = ref(false)
function qNouveau() { Object.assign(qForm, { id: null, type: 'QI', reference: '', date_realisation: '', date_echeance: '', document_url: '', observations: '' }); qOpen.value = true }
function qEditer(r) { Object.assign(qForm, { id: r.id, type: r.type || 'QI', reference: r.reference || '', date_realisation: r.date_realisation || '', date_echeance: r.date_echeance || '', document_url: r.document_url || '', observations: r.observations || '' }); qOpen.value = true }
async function qUpload(e) { const u = await choisirEtUploader(e, 'qualifications'); if (u) qForm.document_url = u }
async function qEnregistrer() {
  const row = { equipement_id: String(idEquip.value), type: qForm.type, reference: qForm.reference || null, date_realisation: qForm.date_realisation || null, date_echeance: qForm.date_echeance || null, document_url: qForm.document_url || null, observations: qForm.observations || null }
  const r = qForm.id ? await supabase.from('equipement_qualifications').update(row).eq('id', qForm.id) : await supabase.from('equipement_qualifications').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  qOpen.value = false; qualCharge.value = false; await chargerQualif()
}
async function qSupprimer(r) { if (!confirm('Supprimer cette qualification ?')) return; await supabase.from('equipement_qualifications').update({ actif: false }).eq('id', r.id); qualCharge.value = false; await chargerQualif() }

const iForm = reactive({ id: null, nom: '', repere: '', plage: '', date_etalonnage: '', date_echeance: '', certificat_url: '' })
const iOpen = ref(false)
function iNouveau() { Object.assign(iForm, { id: null, nom: '', repere: '', plage: '', date_etalonnage: '', date_echeance: '', certificat_url: '' }); iOpen.value = true }
function iEditer(r) { Object.assign(iForm, { id: r.id, nom: r.nom || '', repere: r.repere || '', plage: r.plage || '', date_etalonnage: r.date_etalonnage || '', date_echeance: r.date_echeance || '', certificat_url: r.certificat_url || '' }); iOpen.value = true }
async function iUpload(e) { const u = await choisirEtUploader(e, 'instruments'); if (u) iForm.certificat_url = u }
async function iEnregistrer() {
  const row = { equipement_id: String(idEquip.value), nom: iForm.nom || null, repere: iForm.repere || null, plage: iForm.plage || null, date_etalonnage: iForm.date_etalonnage || null, date_echeance: iForm.date_echeance || null, certificat_url: iForm.certificat_url || null }
  const r = iForm.id ? await supabase.from('equipement_instruments').update(row).eq('id', iForm.id) : await supabase.from('equipement_instruments').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  iOpen.value = false; qualCharge.value = false; await chargerQualif()
}
async function iSupprimer(r) { if (!confirm('Supprimer cet instrument ?')) return; await supabase.from('equipement_instruments').update({ actif: false }).eq('id', r.id); qualCharge.value = false; await chargerQualif() }

// --- Documents ---
const docsCharge = ref(false), docsLoading = ref(false), documents = ref([])
async function chargerDocs() {
  if (docsCharge.value || docsLoading.value) return
  docsLoading.value = true
  const r = await fetchAllPaged(() => supabase.from('equipement_documents').select('*').eq('equipement_id', idEquip.value).eq('actif', true))
  documents.value = (r || []).sort((a, b) => String(b.date_ajout || '').localeCompare(String(a.date_ajout || '')))
  docsCharge.value = true; docsLoading.value = false
}
const dForm = reactive({ titre: '', categorie: 'notice', url: '' })
const dOpen = ref(false)
async function dUpload(e) { const f = e.target.files && e.target.files[0]; const nom = f ? f.name : ''; const u = await choisirEtUploader(e, 'documents'); if (u) { dForm.url = u; if (!dForm.titre) dForm.titre = nom.replace(/\.[^.]+$/, '') } }
async function dEnregistrer() {
  if (!dForm.url) { alert('Ajoutez un fichier ou une URL.'); return }
  const r = await supabase.from('equipement_documents').insert({ equipement_id: String(idEquip.value), titre: dForm.titre || 'Document', categorie: dForm.categorie, url: dForm.url })
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  Object.assign(dForm, { titre: '', categorie: 'notice', url: '' }); dOpen.value = false; docsCharge.value = false; await chargerDocs()
}
async function dSupprimer(r) { if (!confirm('Supprimer ce document ?')) return; await supabase.from('equipement_documents').update({ actif: false }).eq('id', r.id); docsCharge.value = false; await chargerDocs() }

// ===== COMPTEURS machine (cumul toutes périodes, dérivé de trs_postes) =====
const cptCharge = ref(false), cptLoading = ref(false)
const compteurs = ref(null)
async function chargerCompteurs() {
  if (cptCharge.value || cptLoading.value) return
  cptLoading.value = true
  const cols = 'date, temps_ouverture_min, production_realisee, arret_format_min, arret_vdlg_min, arret_vdlp_min, arret_nettoyage_min, arret_maintenance_min, arret_panne_min, arret_attente_min, arret_reglage_min, arret_autre_min'
  const r = await fetchAllPaged(() => supabase.from('trs_postes').select(cols).eq('equipement_id', idEquip.value).eq('actif', true))
  let ouv = 0, fonct = 0, prod = 0, nbP = 0, d0 = null, d1 = null
  for (const s of (r || [])) {
    const to = num(s.temps_ouverture_min); let arr = 0; for (const m of MOTIFS) arr += num(s[m[1]])
    ouv += to; fonct += Math.max(0, to - arr); prod += num(s.production_realisee); nbP++
    const dd = String(s.date || '').slice(0, 10); if (dd) { if (!d0 || dd < d0) d0 = dd; if (!d1 || dd > d1) d1 = dd }
  }
  compteurs.value = { ouv, fonct, prod, nbP, d0, d1 }
  cptCharge.value = true; cptLoading.value = false
}

// ===== JOURNAL (change control) =====
const JRN_TYPES = { modification: 'Modification', deplacement: 'Déplacement', arret: "Mise à l'arrêt", remise_service: 'Remise en service', intervention: 'Intervention', autre: 'Autre' }
const JRN_COL = { modification: '#4338ca', deplacement: '#0891b2', arret: '#b91c1c', remise_service: '#15803d', intervention: '#b45309', autre: '#64748b' }
const jrnCharge = ref(false), jrnLoading = ref(false), journal = ref([])
async function chargerJournal() {
  if (jrnCharge.value || jrnLoading.value) return
  jrnLoading.value = true
  const r = await fetchAllPaged(() => supabase.from('equipement_journal').select('*').eq('equipement_id', idEquip.value).eq('actif', true))
  journal.value = (r || []).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || b.id - a.id)
  jrnCharge.value = true; jrnLoading.value = false
}
const jForm = reactive({ date: today, type: 'modification', description: '', auteur: '' })
const jOpen = ref(false)
function jNouveau() { Object.assign(jForm, { date: today, type: 'modification', description: '', auteur: '' }); jOpen.value = true }
async function jEnregistrer() {
  if (!jForm.description) { alert('Ajoutez une description.'); return }
  const r = await supabase.from('equipement_journal').insert({ equipement_id: String(idEquip.value), date: jForm.date || today, type: jForm.type, description: jForm.description, auteur: jForm.auteur || null })
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  jOpen.value = false; jrnCharge.value = false; await chargerJournal()
}
async function jSupprimer(r) { if (!confirm('Supprimer cette entrée du journal ?')) return; await supabase.from('equipement_journal').update({ actif: false }).eq('id', r.id); jrnCharge.value = false; await chargerJournal() }

// ===== FORMATS rattachés à cet équipement =====
const FMT_CAT = { poincon_matrice: 'Poinçons / segments', format_gelule: 'Format géluleuse', format_blister: 'Format blister', format_etui: 'Format étui / cartonneuse', format_flacon: 'Format flacon', format_etiquetage: 'Format étiquetage', autre: 'Autre' }
const FMT_ETAT = { disponible: ['Disponible', '#15803d', '#dcfce7'], en_production: ['En production', '#1d4ed8', '#dbeafe'], en_maintenance: ['En maintenance', '#b45309', '#fef3c7'], rebut: ['Rebut', '#b91c1c', '#fee2e2'] }
const FMT_SENS = { sortie: ['Sortie', '#1d4ed8', '#dbeafe'], retour: ['Retour', '#7c3aed', '#ede9fe'] }
const FMT_CONF = { conforme: ['Conforme', '#15803d', '#dcfce7'], reserve: ['Réserve', '#b45309', '#fef3c7'], non_conforme: ['Non conforme', '#b91c1c', '#fee2e2'] }
const fmtCharge = ref(false), fmtLoading = ref(false), formats = ref([]), fmtMouvements = ref([])
async function chargerFormats() {
  if (fmtCharge.value || fmtLoading.value) return
  fmtLoading.value = true
  const rf = await fetchAllPaged(() => supabase.from('formats').select('*').eq('equipement_id', String(idEquip.value)).eq('actif', true))
  formats.value = (rf || []).sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')))
  const ids = formats.value.map(f => f.id)
  if (ids.length) { const rm = await fetchAllPaged(() => supabase.from('formats_mouvements').select('*').in('format_id', ids).eq('actif', true)); fmtMouvements.value = (rm || []).sort((a, b) => String(b.date_mouvement || '').localeCompare(String(a.date_mouvement || '')) || b.id - a.id) }
  else fmtMouvements.value = []
  fmtCharge.value = true; fmtLoading.value = false
}
const fmtKpi = computed(() => { const l = formats.value; return { total: l.length, prod: l.filter(f => f.etat === 'en_production').length, maint: l.filter(f => f.etat === 'en_maintenance').length } })
const fmtCode = (id) => { const f = formats.value.find(x => String(x.id) === String(id)); return f ? (f.code || '—') : '—' }
const fmtMouvRecents = computed(() => fmtMouvements.value.slice(0, 8))
function allerFormats() { router.push('/formats') }

// ===== EXPORT PDF de la fiche =====
const pdfBusy = ref(false)
async function exporterPDF() {
  if (pdfBusy.value || !equipement.value) return
  pdfBusy.value = true
  try {
    await Promise.all([chargerPersonnel(), chargerQualif(), chargerDocs(), chargerJournal(), chargerCompteurs()])
    const jm = await import('jspdf'); const jsPDF = jm.jsPDF || jm.default
    const am = await import('jspdf-autotable'); const autoTable = am.default || am
    const doc = new jsPDF({ unit: 'pt', format: 'a4' })
    const runTable = (opts) => { if (typeof autoTable === 'function') autoTable(doc, opts); else doc.autoTable(opts) }
    const e = equipement.value, W = doc.internal.pageSize.getWidth(), M = 40
    const dd = (d) => fmtDateFr(d)
    // En-tête
    doc.setFillColor(8, 145, 178); doc.rect(0, 0, W, 76, 'F')
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(16)
    doc.text('Fiche équipement — ' + (e.code || ''), M, 32)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(11)
    doc.text((e.nom || '') + '   ·   ' + [atelierNom.value, e.type, (STATUTS[e.statut || 'en_service'] || {}).label].filter(Boolean).join('  ·  '), M, 52)
    doc.setFontSize(8.5); doc.text('Édité le ' + new Date().toLocaleDateString('fr-FR') + ' — ProdTrack / LDM', M, 68)
    doc.setTextColor(30, 39, 51)
    let y = 96
    const sec = (t) => { if (y > 770) { doc.addPage(); y = 50 } doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(13, 110, 120); doc.text(t, M, y); doc.setTextColor(30, 39, 51); doc.setFont('helvetica', 'normal'); y += 6 }
    const tbl = (head, body) => { runTable({ head: head ? [head] : undefined, body, startY: y + 4, margin: { left: M, right: M }, styles: { fontSize: 8.5, cellPadding: 3 }, headStyles: { fillColor: [241, 245, 249], textColor: [71, 85, 105], fontStyle: 'bold' }, theme: 'grid' }); y = doc.lastAutoTable.finalY + 16 }
    // Identité
    sec('Identité & technique')
    const id = [['Code', e.code || '—', 'Désignation', e.nom || '—'], ['Atelier', atelierNom.value || '—', 'Type', e.type || '—'], ['Fabricant', e.fabricant || '—', 'Modèle', e.modele || '—'], ['N° série', e.num_serie || '—', 'N° inventaire', e.num_inventaire || '—'], ['Année', e.annee_service || '—', 'Fournisseur', e.fournisseur || '—'], ['Capacité', e.capacite_nominale || '—', 'Vitesse max', e.vitesse_max || '—'], ['Dimensions', e.dimensions || '—', 'Poids', e.poids_kg ? e.poids_kg + ' kg' : '—'], ['Puissance', e.puissance_kw ? e.puissance_kw + ' kW' : '—', 'Criticité', e.criticite || '—'], ['Zone GMP', e.zone_classe || '—', 'Salle', e.salle || '—'], ['Utilités', e.utilites || '—', 'Formats', e.formats_compatibles || '—']]
    tbl(null, id)
    // TRS
    sec('Performance TRS (' + annee.value + ')')
    tbl(['TRS global', 'TRS technique', 'Disponibilité', 'Performance', 'Qualité'], [[pct(trs.value.trs) + ' %', pct(trs.value.trsTech) + ' %', pct(trs.value.dispo) + ' %', pct(trs.value.perf) + ' %', pct(trs.value.qualite) + ' %']])
    // Compteurs
    if (compteurs.value) { sec('Compteurs machine (cumul des saisies)'); tbl(['Heures de marche', "Heures d'ouverture", 'Production cumulée', 'Postes saisis', 'Période'], [[Math.round(compteurs.value.fonct / 60).toLocaleString('fr-FR') + ' h', Math.round(compteurs.value.ouv / 60).toLocaleString('fr-FR') + ' h', compteurs.value.prod.toLocaleString('fr-FR'), String(compteurs.value.nbP), (compteurs.value.d0 ? dd(compteurs.value.d0) + ' au ' + dd(compteurs.value.d1) : '-')]]) }
    // Maintenance
    sec('Maintenance / TPM (' + annee.value + ')')
    tbl(['Pannes', 'Év. panne', 'Maint. prév.', 'MTBF', 'MTTR', 'Dispo'], [[fmtH(tpm.value.panne), String(tpm.value.evPanne), fmtH(tpm.value.maint), tpm.value.mtbf ? fmtH(tpm.value.mtbf) : '—', tpm.value.mttr ? fmtH(tpm.value.mttr) : '—', pct(tpm.value.dispo) + ' %']])
    // Personnel
    if (persHab.value.length) { sec('Personnel habilité'); tbl(['Agent', 'Fonction', 'Requises', 'Valides', 'Expiré', 'Manquant', 'Couv.'], persHab.value.map(p => [p.nom, p.fonction || '', String(p.requises || '—'), String(p.valides), String(p.expire), String(p.manquant), (p.taux == null ? '—' : Math.round(p.taux) + ' %')])) }
    // Qualifications
    if (qualifs.value.length) { sec('Qualifications'); tbl(['Type', 'Référence', 'Réalisée', 'Échéance', 'Statut'], qualifs.value.map(q => [(QUAL_TYPES[q.type] || q.type || ''), q.reference || '', dd(q.date_realisation), dd(q.date_echeance), statutEch(q.date_echeance).label])) }
    if (instruments.value.length) { sec('Métrologie — instruments'); tbl(['Instrument', 'Repère', 'Plage', 'Étalonné', 'Échéance', 'Statut'], instruments.value.map(it => [it.nom || '', it.repere || '', it.plage || '', dd(it.date_etalonnage), dd(it.date_echeance), statutEch(it.date_echeance).label])) }
    // Documents
    if (documents.value.length) { sec('Documents'); tbl(['Titre', 'Catégorie', 'Ajouté'], documents.value.map(d => [d.titre || '', DOC_CATS[d.categorie] || d.categorie || '', dd(d.date_ajout)])) }
    // Journal
    if (journal.value.length) { sec('Journal'); tbl(['Date', 'Type', 'Description', 'Auteur'], journal.value.map(j => [dd(j.date), JRN_TYPES[j.type] || j.type || '', j.description || '', j.auteur || ''])) }
    doc.save('Fiche_' + (e.code || 'equipement').replace(/[^a-zA-Z0-9_-]/g, '_') + '.pdf')
  } catch (err) { alert('Export PDF échoué : ' + err.message) } finally { pdfBusy.value = false }
}

const titre = computed(() => equipement.value ? (equipement.value.code + (equipement.value.nom ? ' — ' + equipement.value.nom : '')) : 'Fiche équipement')
const sousTitre = computed(() => { const e = equipement.value; if (!e) return ''; return [atelierNom.value, e.type].filter(Boolean).join(' · ') })

const pct = (x) => Math.round((x || 0) * 100)
const nivC = (x) => x >= 0.85 ? '#16a34a' : (x >= 0.65 ? '#d97706' : '#dc2626')
const trsCol = (x) => x >= objectif.value ? '#16a34a' : (x >= objectif.value - 0.15 ? '#d97706' : '#dc2626')
function fmtH(min) { const m = Math.round(num(min)); if (m < 60) return m + ' min'; const h = Math.floor(m / 60), r = m % 60; return h + ' h' + (r ? ' ' + String(r).padStart(2, '0') : '') }
const vOr = (v) => (v === null || v === undefined || v === '') ? '—' : v

// ---- Édition identité ----
const CHAMPS = ['fabricant', 'modele', 'num_serie', 'num_inventaire', 'annee_service', 'date_mise_service', 'fournisseur', 'capacite_nominale', 'dimensions', 'poids_kg', 'puissance_kw', 'utilites', 'vitesse_max', 'plage_fonctionnement', 'formats_compatibles', 'zone_classe', 'salle', 'criticite', 'photo_url', 'plan_url', 'observations']
const CHAMPS_NUM = ['annee_service', 'poids_kg', 'puissance_kw']
const form = reactive({})
function ouvrirEdition() { for (const c of CHAMPS) form[c] = equipement.value[c] ?? ''; editing.value = true; sauveMsg.value = '' }
function annulerEdition() { editing.value = false }
async function enregistrer() {
  const patch = {}
  for (const c of CHAMPS) { let v = form[c]; if (CHAMPS_NUM.includes(c)) v = (v === '' || v == null) ? null : Number(v); else v = (v === '' ? null : v); patch[c] = v }
  const { error } = await supabase.from('equipements').update(patch).eq('id', idEquip.value)
  if (error) { sauveMsg.value = 'Erreur : ' + error.message; return }
  Object.assign(equipement.value, patch)
  invalider('equipements')
  editing.value = false; sauveMsg.value = 'Fiche enregistrée ✓'
  setTimeout(() => { sauveMsg.value = '' }, 2500)
}
async function majStatut(e) {
  const v = e.target.value
  const { error } = await supabase.from('equipements').update({ statut: v }).eq('id', idEquip.value)
  if (!error) { equipement.value.statut = v; invalider('equipements') }
}
const lienDetail = computed(() => { const e = equipement.value; if (!e) return '/equipement'; return '/equipement?nom=' + encodeURIComponent(e.nom || '') + '&codes=' + encodeURIComponent(e.code || '') + '&annee=' + annee.value })
</script>

<template>
  <div class="fiche">
    <button class="retour" @click="router.push('/parc-equipements')">← Parc d'équipements</button>

    <PageHeader :title="titre" tone="cyan" :subtitle="sousTitre">
      <select v-if="equipement" class="statut-sel" :value="equipement.statut || 'en_service'" @change="majStatut"
        :style="{ color: statutMeta.c, background: statutMeta.bg, borderColor: statutMeta.c }">
        <option v-for="(m, k) in STATUTS" :key="k" :value="k">{{ m.label }}</option>
      </select>
      <button v-if="equipement" class="pdf-btn" :disabled="pdfBusy" @click="exporterPDF">{{ pdfBusy ? 'Génération…' : '⬇ PDF' }}</button>
    </PageHeader>

    <p v-if="chargement" class="muted">Chargement de la fiche…</p>
    <p v-else-if="!equipement" class="muted">Équipement introuvable. <a @click="router.push('/parc-equipements')">Retour au parc</a>.</p>

    <template v-else>
      <nav class="ctab-bar" role="tablist">
        <button class="ctab" :class="{ on: tab === 'identite' }" @click="tab = 'identite'"><span class="ctab-ico">🏷️</span>Identité &amp; technique</button>
        <button class="ctab" :class="{ on: tab === 'trs' }" @click="tab = 'trs'"><span class="ctab-ico">📈</span>Performance TRS</button>
        <button class="ctab" :class="{ on: tab === 'personnel' }" @click="tab = 'personnel'; chargerPersonnel()"><span class="ctab-ico">👷</span>Personnel habilité</button>
        <button class="ctab" :class="{ on: tab === 'maintenance' }" @click="tab = 'maintenance'; chargerCompteurs()"><span class="ctab-ico">🔧</span>Maintenance / TPM</button>
        <button class="ctab" :class="{ on: tab === 'qualif' }" @click="tab = 'qualif'; chargerQualif()"><span class="ctab-ico">✅</span>Qualification &amp; métrologie</button>
        <button class="ctab" :class="{ on: tab === 'documents' }" @click="tab = 'documents'; chargerDocs()"><span class="ctab-ico">📎</span>Documents</button>
        <button class="ctab" :class="{ on: tab === 'formats' }" @click="tab = 'formats'; chargerFormats()"><span class="ctab-ico">🧩</span>Formats</button>
        <button class="ctab" :class="{ on: tab === 'journal' }" @click="tab = 'journal'; chargerJournal()"><span class="ctab-ico">🗒️</span>Journal</button>
      </nav>

      <!-- ===================== IDENTITÉ ===================== -->
      <div v-show="tab === 'identite'">
        <div class="id-actions">
          <span v-if="sauveMsg" class="sauve-msg">{{ sauveMsg }}</span>
          <template v-if="!editing"><button class="btn primary" @click="ouvrirEdition">✎ Modifier la fiche</button></template>
          <template v-else>
            <button class="btn" @click="annulerEdition">Annuler</button>
            <button class="btn primary" @click="enregistrer">Enregistrer</button>
          </template>
        </div>

        <!-- Lecture -->
        <div v-if="!editing" class="id-grid">
          <section class="card">
            <h3 class="card-title">Identification</h3>
            <dl class="dl">
              <div><dt>Code</dt><dd>{{ vOr(equipement.code) }}</dd></div>
              <div><dt>Désignation</dt><dd>{{ vOr(equipement.nom) }}</dd></div>
              <div><dt>Atelier / zone</dt><dd>{{ vOr(atelierNom) }}</dd></div>
              <div><dt>Type</dt><dd>{{ vOr(equipement.type) }}</dd></div>
              <div><dt>N° inventaire</dt><dd>{{ vOr(equipement.num_inventaire) }}</dd></div>
              <div><dt>Criticité</dt><dd>{{ vOr(equipement.criticite) }}</dd></div>
            </dl>
          </section>
          <section class="card">
            <h3 class="card-title">Constructeur</h3>
            <dl class="dl">
              <div><dt>Fabricant</dt><dd>{{ vOr(equipement.fabricant) }}</dd></div>
              <div><dt>Modèle</dt><dd>{{ vOr(equipement.modele) }}</dd></div>
              <div><dt>N° de série</dt><dd>{{ vOr(equipement.num_serie) }}</dd></div>
              <div><dt>Fournisseur</dt><dd>{{ vOr(equipement.fournisseur) }}</dd></div>
              <div><dt>Année de mise en service</dt><dd>{{ vOr(equipement.annee_service) }}</dd></div>
              <div><dt>Date mise en service</dt><dd>{{ vOr(equipement.date_mise_service) }}</dd></div>
            </dl>
          </section>
          <section class="card">
            <h3 class="card-title">Caractéristiques techniques</h3>
            <dl class="dl">
              <div><dt>Capacité nominale</dt><dd>{{ vOr(equipement.capacite_nominale) }}</dd></div>
              <div><dt>Vitesse max</dt><dd>{{ vOr(equipement.vitesse_max) }}</dd></div>
              <div><dt>Dimensions (L×l×H)</dt><dd>{{ vOr(equipement.dimensions) }}</dd></div>
              <div><dt>Poids</dt><dd>{{ equipement.poids_kg ? equipement.poids_kg + ' kg' : '—' }}</dd></div>
              <div><dt>Puissance</dt><dd>{{ equipement.puissance_kw ? equipement.puissance_kw + ' kW' : '—' }}</dd></div>
              <div><dt>Plage de fonctionnement</dt><dd>{{ vOr(equipement.plage_fonctionnement) }}</dd></div>
              <div class="full"><dt>Utilités requises</dt><dd>{{ vOr(equipement.utilites) }}</dd></div>
              <div class="full"><dt>Formats / outillages compatibles</dt><dd>{{ vOr(equipement.formats_compatibles) }}</dd></div>
            </dl>
          </section>
          <section class="card">
            <h3 class="card-title">Implantation GMP</h3>
            <dl class="dl">
              <div><dt>Classe de zone</dt><dd>{{ vOr(equipement.zone_classe) }}</dd></div>
              <div><dt>Salle</dt><dd>{{ vOr(equipement.salle) }}</dd></div>
            </dl>
            <div v-if="equipement.photo_url || equipement.plan_url" class="medias">
              <a v-if="equipement.photo_url" :href="equipement.photo_url" target="_blank" class="media"><img :src="equipement.photo_url" alt="Photo" /><span>Photo</span></a>
              <a v-if="equipement.plan_url" :href="equipement.plan_url" target="_blank" class="media"><img :src="equipement.plan_url" alt="Plan" /><span>Plan d'implantation</span></a>
            </div>
          </section>
          <section v-if="equipement.observations" class="card full-card">
            <h3 class="card-title">Observations</h3>
            <p class="obs">{{ equipement.observations }}</p>
          </section>
        </div>

        <!-- Édition -->
        <div v-else class="card edit-card">
          <div class="fgrid">
            <label>Fabricant<input v-model="form.fabricant" /></label>
            <label>Modèle<input v-model="form.modele" /></label>
            <label>N° de série<input v-model="form.num_serie" /></label>
            <label>N° inventaire<input v-model="form.num_inventaire" /></label>
            <label>Fournisseur<input v-model="form.fournisseur" /></label>
            <label>Année mise en service<input v-model="form.annee_service" type="number" /></label>
            <label>Date mise en service<input v-model="form.date_mise_service" type="date" /></label>
            <label>Criticité
              <select v-model="form.criticite"><option value="">—</option><option value="critique">Critique</option><option value="majeur">Majeur</option><option value="mineur">Mineur</option></select>
            </label>
            <label>Capacité nominale<input v-model="form.capacite_nominale" placeholder="ex. 1200 i (comprimés/h)" /></label>
            <label>Vitesse max<input v-model="form.vitesse_max" /></label>
            <label>Dimensions (L×l×H)<input v-model="form.dimensions" /></label>
            <label>Poids (kg)<input v-model="form.poids_kg" type="number" step="0.1" /></label>
            <label>Puissance (kW)<input v-model="form.puissance_kw" type="number" step="0.1" /></label>
            <label>Plage de fonctionnement<input v-model="form.plage_fonctionnement" /></label>
            <label>Classe de zone
              <select v-model="form.zone_classe"><option value="">—</option><option>A</option><option>B</option><option>C</option><option>D</option></select>
            </label>
            <label>Salle<input v-model="form.salle" /></label>
            <label class="full">Utilités requises<input v-model="form.utilites" placeholder="air comprimé, eau purifiée, vapeur, vide, azote…" /></label>
            <label class="full">Formats / outillages compatibles<input v-model="form.formats_compatibles" /></label>
            <label class="full">Photo<span class="upl"><input v-model="form.photo_url" placeholder="https://… ou téléverser un fichier" /><input type="file" accept="image/*" @change="photoUpload" /></span></label>
            <label class="full">Plan d'implantation<span class="upl"><input v-model="form.plan_url" placeholder="https://… ou téléverser un fichier" /><input type="file" accept="image/*,application/pdf" @change="planUpload" /></span></label>
            <label class="full">Observations<textarea v-model="form.observations" rows="3"></textarea></label>
          </div>
          <p class="edit-note">{{ upLoading ? 'Téléversement en cours…' : 'Téléversez la photo/plan ou collez une URL. Les fichiers sont stockés dans Supabase (bucket « equipements »).' }}</p>
        </div>
      </div>

      <!-- ===================== TRS ===================== -->
      <div v-show="tab === 'trs'">
        <p v-if="!trs.nb" class="muted">Aucune saisie TRS pour {{ annee }} sur cet équipement.</p>
        <template v-else>
          <div class="tiles">
            <div class="tile"><div class="tile-v" :style="{ color: trsCol(trs.trs) }">{{ pct(trs.trs) }} %</div><div class="tile-l">TRS global</div></div>
            <div class="tile"><div class="tile-v" :style="{ color: trsCol(trs.trsTech) }">{{ pct(trs.trsTech) }} %</div><div class="tile-l">TRS technique<small>arrêts planifiés exclus</small></div></div>
            <div class="tile"><div class="tile-v" :style="{ color: nivC(trs.dispo) }">{{ pct(trs.dispo) }} %</div><div class="tile-l">Disponibilité</div></div>
            <div class="tile"><div class="tile-v" :style="{ color: nivC(trs.perf) }">{{ pct(trs.perf) }} %</div><div class="tile-l">Performance</div></div>
            <div class="tile"><div class="tile-v" :style="{ color: nivC(trs.qualite) }">{{ pct(trs.qualite) }} %</div><div class="tile-l">Qualité</div></div>
          </div>

          <div class="grid2">
            <section class="card">
              <h3 class="card-title">TRS mensuel — {{ annee }}</h3>
              <div class="mois">
                <div v-for="(m, i) in trsMensuel" :key="i" class="mcol" :title="m.lib + (m.trs != null ? ' : ' + pct(m.trs) + ' %' : ' : —')">
                  <span class="mval">{{ m.trs != null ? pct(m.trs) : '' }}</span>
                  <div class="mbars"><div class="mbar" :style="{ height: (m.trs != null ? Math.max(2, Math.round(m.trs / trsMensuelMax * 100)) : 0) + '%', background: m.trs != null ? trsCol(m.trs) : '#e2e8f0' }"></div></div>
                  <span class="mlbl">{{ m.lib }}</span>
                </div>
              </div>
            </section>

            <section class="card">
              <h3 class="card-title">Pertes de temps (arrêts)</h3>
              <div class="par-tot"><span class="par-tag plan">Planifiés {{ fmtH(paretoArrets.totPlan) }}</span><span class="par-tag subi">Subis {{ fmtH(paretoArrets.totSubi) }}</span></div>
              <ul class="par-list">
                <li v-for="(r, i) in paretoArrets.rows" :key="i">
                  <div class="par-top"><span class="par-lbl"><i :style="{ background: r.col }"></i>{{ r.lib }}</span><span class="par-val">{{ fmtH(r.min) }}</span></div>
                  <div class="par-track"><span :style="{ width: Math.round(r.min / paretoArrets.max * 100) + '%', background: r.col }"></span></div>
                </li>
                <li v-if="!paretoArrets.rows.length" class="muted-sm">Aucun arrêt enregistré.</li>
              </ul>
            </section>
          </div>

          <section class="card">
            <h3 class="card-title">Produits fabriqués sur l'équipement ({{ annee }})</h3>
            <table class="tbl">
              <thead><tr><th>Code PF</th><th>Désignation</th><th class="r">Cadence nominale</th><th class="r">Production réalisée</th><th class="r">Nb postes</th></tr></thead>
              <tbody>
                <tr v-for="p in produitsFab" :key="p.pid">
                  <td><b>{{ p.code }}</b></td>
                  <td class="dim">{{ p.designation }}</td>
                  <td class="r">{{ p.cad && p.cad.nominale ? p.cad.nominale.toLocaleString('fr-FR') + (p.cad.unite ? ' ' + p.cad.unite : '') : '—' }}</td>
                  <td class="r">{{ p.prod.toLocaleString('fr-FR') }}</td>
                  <td class="r">{{ p.nb }}</td>
                </tr>
                <tr v-if="!produitsFab.length"><td colspan="5" class="muted-sm">Aucun produit.</td></tr>
              </tbody>
            </table>
            <a class="lien-detail" @click="router.push(lienDetail)">Analyse TRS détaillée (capacité, goulot, par mois) →</a>
          </section>
        </template>
      </div>

      <!-- ===================== PERSONNEL HABILITÉ ===================== -->
      <div v-show="tab === 'personnel'">
        <p v-if="persoLoading" class="muted">Chargement du personnel…</p>
        <template v-else-if="persoCharge">
          <div class="tiles">
            <div class="tile"><div class="tile-v" style="color:#0f172a">{{ persKpi.total }}</div><div class="tile-l">Personnel affecté</div></div>
            <div class="tile"><div class="tile-v" style="color:#15803d">{{ persKpi.ajour }}</div><div class="tile-l">Habilitations à jour</div></div>
            <div class="tile"><div class="tile-v" :style="{ color: persKpi.avecEcart ? '#dc2626' : '#15803d' }">{{ persKpi.avecEcart }}</div><div class="tile-l">Avec écart (expiré/manquant)</div></div>
            <div class="tile"><div class="tile-v" :style="{ color: persKpi.couverture == null ? '#94a3b8' : nivC(persKpi.couverture / 100) }">{{ persKpi.couverture == null ? '—' : Math.round(persKpi.couverture) + ' %' }}</div><div class="tile-l">Couverture formation moyenne</div></div>
          </div>
          <section class="card">
            <h3 class="card-title">Personnel habilité sur l'équipement</h3>
            <p v-if="!persHab.length" class="muted-sm">Aucun agent n'est rattaché à cet équipement dans l'organigramme (champs « équipement » / « machine »). Renseignez ces champs dans l'organigramme pour voir ici le personnel et son habilitation.</p>
            <table v-else class="tbl">
              <thead><tr><th>Agent</th><th>Fonction</th><th>Équipe</th><th class="r">Requises</th><th class="r">Valides</th><th class="r">Bientôt</th><th class="r">Expiré</th><th class="r">Manquant</th><th>Couverture</th></tr></thead>
              <tbody>
                <tr v-for="p in persHab" :key="p.id">
                  <td><b>{{ p.nom }}</b><span v-if="p.matricule" class="dim"> · {{ p.matricule }}</span></td>
                  <td class="dim">{{ p.fonction || '—' }}</td>
                  <td class="dim">{{ p.equipe || '—' }}</td>
                  <td class="r">{{ p.requises || '—' }}</td>
                  <td class="r" style="color:#15803d;font-weight:700">{{ p.valides }}</td>
                  <td class="r" :style="{ color: p.bientot ? '#b45309' : '#cbd5e1' }">{{ p.bientot }}</td>
                  <td class="r" :style="{ color: p.expire ? '#dc2626' : '#cbd5e1', fontWeight: p.expire ? 700 : 400 }">{{ p.expire }}</td>
                  <td class="r" :style="{ color: p.manquant ? '#dc2626' : '#cbd5e1', fontWeight: p.manquant ? 700 : 400 }">{{ p.manquant }}</td>
                  <td>
                    <div v-if="p.taux != null" class="cov"><div class="cov-bar"><span :style="{ width: Math.round(p.taux) + '%', background: nivC(p.taux / 100) }"></span></div><b :style="{ color: nivC(p.taux / 100) }">{{ Math.round(p.taux) }} %</b></div>
                    <span v-else class="dim">Aucune exigence</span>
                  </td>
                </tr>
              </tbody>
            </table>
            <a class="lien-detail" @click="router.push('/formations-matrice')">Matrice de formation complète →</a>
          </section>
          <p class="edit-note">Rattachement issu de l'organigramme (champs « équipement » et « machine »). Habilitation = formations valides ÷ formations requises pour la fonction de l'agent (validité calculée depuis la date de formation et la durée de validité).</p>
        </template>
      </div>

      <!-- ===================== MAINTENANCE / TPM ===================== -->
      <div v-show="tab === 'maintenance'">
        <p v-if="!tpm.nb" class="muted">Aucune saisie TRS {{ annee }} : pas d'indicateur de maintenance pour cet équipement.</p>
        <template v-else>
          <div class="tiles">
            <div class="tile"><div class="tile-v" :style="{ color: tpm.panne ? '#dc2626' : '#15803d' }">{{ fmtH(tpm.panne) }}</div><div class="tile-l">Pannes (temps)</div></div>
            <div class="tile"><div class="tile-v" style="color:#0f172a">{{ tpm.evPanne }}</div><div class="tile-l">Événements panne</div></div>
            <div class="tile"><div class="tile-v" style="color:#4338ca">{{ fmtH(tpm.maint) }}</div><div class="tile-l">Maintenance préventive</div></div>
            <div class="tile"><div class="tile-v" style="color:#0f172a">{{ tpm.mtbf ? fmtH(tpm.mtbf) : '—' }}</div><div class="tile-l">MTBF moyen</div></div>
            <div class="tile"><div class="tile-v" style="color:#0f172a">{{ tpm.mttr ? fmtH(tpm.mttr) : '—' }}</div><div class="tile-l">MTTR moyen</div></div>
            <div class="tile"><div class="tile-v" :style="{ color: nivC(tpm.dispo) }">{{ pct(tpm.dispo) }} %</div><div class="tile-l">Disponibilité</div></div>
          </div>
          <section class="card">
            <h3 class="card-title">Disponibilité mensuelle — {{ annee }}</h3>
            <div class="mois">
              <div v-for="(m, i) in tpmMensuel" :key="i" class="mcol" :title="m.lib + (m.dispo != null ? ' : dispo ' + pct(m.dispo) + ' % · maint+panne ' + fmtH(m.mp) : ' : —')">
                <span class="mval">{{ m.dispo != null ? pct(m.dispo) : '' }}</span>
                <div class="mbars"><div class="mbar" :style="{ height: (m.dispo != null ? Math.max(2, Math.round(m.dispo / tpmMax * 100)) : 0) + '%', background: m.dispo != null ? nivC(m.dispo) : '#e2e8f0' }"></div></div>
                <span class="mlbl">{{ m.lib }}</span>
              </div>
            </div>
            <p class="edit-note">MTBF ≈ temps de fonctionnement ÷ nb d'événements de panne ; MTTR ≈ temps de panne ÷ nb d'événements. Un événement de panne = une saisie poste/jour avec panne &gt; 0 (le TRS est saisi au jour/poste). Indicateurs dérivés des arrêts saisis dans le TRS.</p>
            <a class="lien-detail" @click="router.push('/tpm')">Page TPM — Maintenance complète →</a>
          </section>
          <section class="card" v-if="cptLoading || compteurs">
            <h3 class="card-title">Compteurs machine (cumul de toutes les saisies)</h3>
            <p v-if="cptLoading" class="muted-sm">Calcul en cours…</p>
            <template v-else-if="compteurs">
              <div class="tiles" style="margin:0">
                <div class="tile"><div class="tile-v" style="color:#0f172a">{{ Math.round(compteurs.fonct / 60).toLocaleString('fr-FR') }} h</div><div class="tile-l">Heures de marche</div></div>
                <div class="tile"><div class="tile-v" style="color:#0f172a">{{ Math.round(compteurs.ouv / 60).toLocaleString('fr-FR') }} h</div><div class="tile-l">Heures d'ouverture</div></div>
                <div class="tile"><div class="tile-v" style="color:#0f172a">{{ compteurs.prod.toLocaleString('fr-FR') }}</div><div class="tile-l">Production cumulée</div></div>
                <div class="tile"><div class="tile-v" style="color:#0f172a">{{ compteurs.nbP.toLocaleString('fr-FR') }}</div><div class="tile-l">Postes saisis</div></div>
              </div>
              <p v-if="compteurs.d0" class="edit-note">Période couverte : {{ fmtDateFr(compteurs.d0) }} → {{ fmtDateFr(compteurs.d1) }} — cumul de toutes les saisies TRS de l'équipement, tous millésimes confondus.</p>
            </template>
          </section>
        </template>
      </div>

      <!-- ===================== QUALIFICATION & MÉTROLOGIE ===================== -->
      <div v-show="tab === 'qualif'">
        <p v-if="qualLoading" class="muted">Chargement…</p>
        <template v-else-if="qualCharge">
          <div class="tiles">
            <div class="tile"><div class="tile-v" style="color:#0f172a">{{ qualKpi.nbQ }}</div><div class="tile-l">Qualifications</div></div>
            <div class="tile"><div class="tile-v" :style="{ color: qualKpi.qEch ? '#dc2626' : '#15803d' }">{{ qualKpi.qEch }}</div><div class="tile-l">Qualif. à échéance</div></div>
            <div class="tile"><div class="tile-v" style="color:#0f172a">{{ qualKpi.nbI }}</div><div class="tile-l">Instruments suivis</div></div>
            <div class="tile"><div class="tile-v" :style="{ color: qualKpi.iEch ? '#dc2626' : '#15803d' }">{{ qualKpi.iEch }}</div><div class="tile-l">Étalonnages à échéance</div></div>
          </div>

          <section class="card">
            <div class="sec-head"><h3 class="card-title" style="margin:0">Qualifications (QI / QO / QP)</h3><button class="btn primary sm" @click="qNouveau">+ Ajouter</button></div>
            <div v-if="qOpen" class="miniform">
              <div class="mf-grid">
                <label>Type<select v-model="qForm.type"><option v-for="(l, k) in QUAL_TYPES" :key="k" :value="k">{{ l }}</option></select></label>
                <label>Référence / protocole<input v-model="qForm.reference" /></label>
                <label>Date de réalisation<input type="date" v-model="qForm.date_realisation" /></label>
                <label>Échéance (requalif.)<input type="date" v-model="qForm.date_echeance" /></label>
                <label class="full">Observations<input v-model="qForm.observations" /></label>
                <label class="full">Document<span class="upl"><input type="file" @change="qUpload" /><a v-if="qForm.document_url" :href="qForm.document_url" target="_blank" class="lk-txt">voir le fichier</a></span></label>
              </div>
              <div class="mf-act"><button class="btn sm" @click="qOpen = false">Annuler</button><button class="btn primary sm" :disabled="upLoading" @click="qEnregistrer">{{ upLoading ? 'Téléversement…' : 'Enregistrer' }}</button></div>
            </div>
            <table v-if="qualifs.length" class="tbl">
              <thead><tr><th>Type</th><th>Référence</th><th>Réalisée</th><th>Échéance</th><th>Statut</th><th>Doc</th><th></th></tr></thead>
              <tbody>
                <tr v-for="q in qualifs" :key="q.id">
                  <td><b>{{ (q.type || '—').toUpperCase().startsWith('Q') ? q.type.toUpperCase() : (QUAL_TYPES[q.type] || q.type) }}</b></td>
                  <td class="dim">{{ q.reference || '—' }}</td>
                  <td>{{ fmtDateFr(q.date_realisation) }}</td>
                  <td>{{ fmtDateFr(q.date_echeance) }}</td>
                  <td><span class="badge" :style="{ color: statutEch(q.date_echeance).c, background: statutEch(q.date_echeance).bg }">{{ statutEch(q.date_echeance).label }}</span></td>
                  <td><a v-if="q.document_url" :href="q.document_url" target="_blank" class="lk">📄</a><span v-else class="dim">—</span></td>
                  <td class="r nowrap"><button class="ic" @click="qEditer(q)" title="Éditer">✎</button><button class="ic del" @click="qSupprimer(q)" title="Supprimer">🗑</button></td>
                </tr>
              </tbody>
            </table>
            <p v-else class="muted-sm">Aucune qualification enregistrée. Ajoutez QI / QO / QP, requalification ou validation de nettoyage.</p>
          </section>

          <section class="card">
            <div class="sec-head"><h3 class="card-title" style="margin:0">Métrologie — instruments de mesure</h3><button class="btn primary sm" @click="iNouveau">+ Ajouter</button></div>
            <div v-if="iOpen" class="miniform">
              <div class="mf-grid">
                <label>Instrument<input v-model="iForm.nom" placeholder="Manomètre, Balance, Sonde T°…" /></label>
                <label>Repère / tag<input v-model="iForm.repere" /></label>
                <label>Plage de mesure<input v-model="iForm.plage" /></label>
                <label>Date d'étalonnage<input type="date" v-model="iForm.date_etalonnage" /></label>
                <label>Échéance<input type="date" v-model="iForm.date_echeance" /></label>
                <label class="full">Certificat<span class="upl"><input type="file" @change="iUpload" /><a v-if="iForm.certificat_url" :href="iForm.certificat_url" target="_blank" class="lk-txt">voir le fichier</a></span></label>
              </div>
              <div class="mf-act"><button class="btn sm" @click="iOpen = false">Annuler</button><button class="btn primary sm" :disabled="upLoading" @click="iEnregistrer">{{ upLoading ? 'Téléversement…' : 'Enregistrer' }}</button></div>
            </div>
            <table v-if="instruments.length" class="tbl">
              <thead><tr><th>Instrument</th><th>Repère</th><th>Plage</th><th>Étalonné</th><th>Échéance</th><th>Statut</th><th>Cert.</th><th></th></tr></thead>
              <tbody>
                <tr v-for="it in instruments" :key="it.id">
                  <td><b>{{ it.nom || '—' }}</b></td>
                  <td class="dim">{{ it.repere || '—' }}</td>
                  <td class="dim">{{ it.plage || '—' }}</td>
                  <td>{{ fmtDateFr(it.date_etalonnage) }}</td>
                  <td>{{ fmtDateFr(it.date_echeance) }}</td>
                  <td><span class="badge" :style="{ color: statutEch(it.date_echeance).c, background: statutEch(it.date_echeance).bg }">{{ statutEch(it.date_echeance).label }}</span></td>
                  <td><a v-if="it.certificat_url" :href="it.certificat_url" target="_blank" class="lk">📄</a><span v-else class="dim">—</span></td>
                  <td class="r nowrap"><button class="ic" @click="iEditer(it)" title="Éditer">✎</button><button class="ic del" @click="iSupprimer(it)" title="Supprimer">🗑</button></td>
                </tr>
              </tbody>
            </table>
            <p v-else class="muted-sm">Aucun instrument de mesure suivi.</p>
          </section>
        </template>
      </div>

      <!-- ===================== DOCUMENTS ===================== -->
      <div v-show="tab === 'documents'">
        <p v-if="docsLoading" class="muted">Chargement…</p>
        <template v-else-if="docsCharge">
          <section class="card">
            <div class="sec-head"><h3 class="card-title" style="margin:0">Documents de l'équipement</h3><button class="btn primary sm" @click="dOpen = !dOpen">+ Ajouter</button></div>
            <div v-if="dOpen" class="miniform">
              <div class="mf-grid">
                <label>Titre<input v-model="dForm.titre" /></label>
                <label>Catégorie<select v-model="dForm.categorie"><option v-for="(l, k) in DOC_CATS" :key="k" :value="k">{{ l }}</option></select></label>
                <label class="full">Fichier<span class="upl"><input type="file" @change="dUpload" /><span v-if="dForm.url" class="ok-txt">✓ fichier prêt</span></span></label>
                <label class="full">ou URL externe<input v-model="dForm.url" placeholder="https://…" /></label>
              </div>
              <div class="mf-act"><button class="btn sm" @click="dOpen = false">Annuler</button><button class="btn primary sm" :disabled="upLoading" @click="dEnregistrer">{{ upLoading ? 'Téléversement…' : 'Enregistrer' }}</button></div>
            </div>
            <div v-if="documents.length" class="doclist">
              <div v-for="d in documents" :key="d.id" class="docrow">
                <span class="doc-ic">📄</span>
                <div class="doc-main"><a :href="d.url" target="_blank" class="doc-t">{{ d.titre }}</a><div class="doc-meta"><span class="doc-cat">{{ DOC_CATS[d.categorie] || d.categorie }}</span><span v-if="d.date_ajout" class="dim"> · {{ fmtDateFr(d.date_ajout) }}</span></div></div>
                <button class="ic del" @click="dSupprimer(d)" title="Supprimer">🗑</button>
              </div>
            </div>
            <p v-else class="muted-sm">Aucun document. Ajoutez la notice constructeur, les modes opératoires, instructions de nettoyage, schémas, certificats…</p>
          </section>
        </template>
      </div>

      <!-- ===================== JOURNAL (change control) ===================== -->
      <div v-show="tab === 'journal'">
        <p v-if="jrnLoading" class="muted">Chargement…</p>
        <template v-else-if="jrnCharge">
          <section class="card">
            <div class="sec-head"><h3 class="card-title" style="margin:0">Journal des modifications</h3><button class="btn primary sm" @click="jNouveau">+ Ajouter</button></div>
            <div v-if="jOpen" class="miniform">
              <div class="mf-grid">
                <label>Date<input type="date" v-model="jForm.date" /></label>
                <label>Type<select v-model="jForm.type"><option v-for="(l, k) in JRN_TYPES" :key="k" :value="k">{{ l }}</option></select></label>
                <label class="full">Description<input v-model="jForm.description" placeholder="Nature de la modification / déplacement / intervention…" /></label>
                <label>Auteur<input v-model="jForm.auteur" /></label>
              </div>
              <div class="mf-act"><button class="btn sm" @click="jOpen = false">Annuler</button><button class="btn primary sm" @click="jEnregistrer">Enregistrer</button></div>
            </div>
            <ul v-if="journal.length" class="jrn">
              <li v-for="j in journal" :key="j.id">
                <span class="jrn-dot" :style="{ background: JRN_COL[j.type] || '#64748b' }"></span>
                <div class="jrn-body">
                  <div class="jrn-top"><span class="jrn-type" :style="{ color: JRN_COL[j.type] || '#64748b' }">{{ JRN_TYPES[j.type] || j.type }}</span><span class="jrn-date">{{ fmtDateFr(j.date) }}</span><span v-if="j.auteur" class="dim"> · {{ j.auteur }}</span><button class="ic del jrn-del" @click="jSupprimer(j)" title="Supprimer">🗑</button></div>
                  <div class="jrn-desc">{{ j.description }}</div>
                </div>
              </li>
            </ul>
            <p v-else class="muted-sm">Aucune entrée. Consignez ici les modifications, déplacements, mises à l'arrêt / remises en service et interventions notables.</p>
          </section>
        </template>
      </div>

      <!-- ===== FORMATS ===== -->
      <div v-show="tab === 'formats'">
        <p v-if="fmtLoading" class="muted">Chargement…</p>
        <template v-else-if="fmtCharge">
          <div class="tiles">
            <div class="tile"><div class="tile-v">{{ fmtKpi.total }}</div><div class="tile-l">Formats rattachés</div></div>
            <div class="tile"><div class="tile-v" style="color:#1d4ed8">{{ fmtKpi.prod }}</div><div class="tile-l">En production</div></div>
            <div class="tile"><div class="tile-v" :style="{ color: fmtKpi.maint ? '#b45309' : '#15803d' }">{{ fmtKpi.maint }}</div><div class="tile-l">En maintenance</div></div>
          </div>
          <section class="card">
            <div class="sec-head"><h3 class="card-title" style="margin:0">Jeux de format de cette machine</h3><button class="btn primary sm" @click="allerFormats">Gérer dans le module Formats →</button></div>
            <table v-if="formats.length" class="tbl">
              <thead><tr><th>Code</th><th>Désignation</th><th>Catégorie</th><th>Pièces</th><th>Localisation</th><th>État</th></tr></thead>
              <tbody>
                <tr v-for="f in formats" :key="f.id">
                  <td><b>{{ f.code || '—' }}</b></td>
                  <td>{{ f.designation || '—' }}<span v-if="f.produit_presentation" class="dim"> · {{ f.produit_presentation }}</span></td>
                  <td class="dim">{{ FMT_CAT[f.categorie] || f.categorie }}</td>
                  <td class="dim">{{ f.nb_pieces ?? '—' }}</td>
                  <td class="dim">{{ f.localisation || '—' }}</td>
                  <td><span class="badge" :style="{ color: (FMT_ETAT[f.etat] || [])[1], background: (FMT_ETAT[f.etat] || [])[2] }">{{ (FMT_ETAT[f.etat] || [f.etat])[0] }}</span></td>
                </tr>
              </tbody>
            </table>
            <p v-else class="muted-sm">Aucun format rattaché à cette machine. Ajoutez-les dans le module <a class="lk" @click="allerFormats">Gestion des formats</a> (champ Équipement).</p>
          </section>
          <section v-if="fmtMouvRecents.length" class="card" style="margin-top:12px">
            <h3 class="card-title">Dernières remises &amp; contrôles</h3>
            <table class="tbl">
              <thead><tr><th>Date</th><th>Format</th><th>Sens</th><th>OF / lot</th><th>Conformité</th></tr></thead>
              <tbody>
                <tr v-for="m in fmtMouvRecents" :key="m.id">
                  <td class="dim">{{ fmtDateFr(m.date_mouvement) }}</td>
                  <td><b>{{ fmtCode(m.format_id) }}</b></td>
                  <td><span class="badge" :style="{ color: (FMT_SENS[m.sens] || [])[1], background: (FMT_SENS[m.sens] || [])[2] }">{{ (FMT_SENS[m.sens] || [m.sens])[0] }}</span></td>
                  <td class="dim">{{ m.of_lot || '—' }}</td>
                  <td><span class="badge" :style="{ color: (FMT_CONF[m.conformite] || [])[1], background: (FMT_CONF[m.conformite] || [])[2] }">{{ (FMT_CONF[m.conformite] || [m.conformite])[0] }}</span></td>
                </tr>
              </tbody>
            </table>
          </section>
        </template>
      </div>
    </template>
  </div>
</template>

<style scoped>
.fiche { padding: 2px; }
.muted { color: #94a3b8; font-size: 14px; padding: 16px 2px; }
.muted a { color: #0891b2; cursor: pointer; text-decoration: underline; }
.muted-sm { color: #94a3b8; font-size: 13px; }
.lk { color: #0891b2; cursor: pointer; text-decoration: underline; font-weight: 600; }
.retour { border: 0; background: none; color: #0891b2; font-weight: 700; font-size: 13px; cursor: pointer; padding: 2px 0 8px; }
.retour:hover { text-decoration: underline; }
.statut-sel { font-size: 13px; font-weight: 800; padding: 6px 12px; border-radius: 999px; border: 1.5px solid; cursor: pointer; }

/* Onglets */
.ctab-bar { display: flex; gap: 2px; border-bottom: 2px solid #e2e8f0; margin: 0 0 18px; overflow-x: auto; }
.ctab { border: 0; background: none; font: inherit; font-size: 14px; font-weight: 700; color: #64748b; padding: 11px 16px; cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 7px; border-bottom: 2px solid transparent; margin-bottom: -2px; }
.ctab:hover { color: #0891b2; }
.ctab.on { color: #0891b2; border-bottom-color: #0891b2; }
.ctab-ico { font-size: 15px; }

.id-actions { display: flex; align-items: center; justify-content: flex-end; gap: 10px; margin-bottom: 14px; }
.sauve-msg { font-size: 13px; font-weight: 700; color: #15803d; }
.btn { border: 1px solid #cbd5e1; background: #fff; color: #334155; font-weight: 700; font-size: 13px; padding: 8px 14px; border-radius: 9px; cursor: pointer; }
.btn:hover { background: #f8fafc; }
.btn.primary { background: #0891b2; border-color: #0891b2; color: #fff; }
.btn.primary:hover { background: #0e7490; }

.id-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 13px; padding: 16px 18px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.card-title { margin: 0 0 13px; font-size: 15px; font-weight: 800; color: #0f172a; }
.full-card { grid-column: 1 / -1; }
.dl { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 20px; margin: 0; }
.dl > div { display: flex; flex-direction: column; gap: 2px; }
.dl > div.full { grid-column: 1 / -1; }
.dl dt { font-size: 11.5px; color: #94a3b8; font-weight: 700; text-transform: uppercase; letter-spacing: .02em; }
.dl dd { margin: 0; font-size: 14px; color: #1b2733; font-weight: 600; }
.obs { margin: 0; font-size: 14px; color: #334155; line-height: 1.5; white-space: pre-wrap; }
.medias { display: flex; gap: 12px; margin-top: 14px; }
.media { display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 11px; color: #64748b; font-weight: 700; text-decoration: none; }
.media img { width: 90px; height: 70px; object-fit: cover; border-radius: 8px; border: 1px solid #e2e8f0; }

.edit-card { }
.fgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 16px; }
.fgrid label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #475569; }
.fgrid label.full { grid-column: 1 / -1; }
.fgrid input, .fgrid select, .fgrid textarea { font: inherit; font-size: 14px; font-weight: 500; color: #1b2733; padding: 8px 11px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.fgrid textarea { resize: vertical; }
.edit-note { margin: 14px 0 0; font-size: 12px; color: #94a3b8; }

/* TRS */
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 12px; margin-bottom: 18px; }
.tile { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.tile-v { font-size: 25px; font-weight: 800; line-height: 1.05; font-variant-numeric: tabular-nums; }
.tile-l { font-size: 12.5px; color: #64748b; font-weight: 600; margin-top: 4px; display: flex; flex-direction: column; }
.tile-l small { font-size: 10.5px; color: #94a3b8; font-weight: 500; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 16px; }

.mois { display: flex; align-items: flex-end; gap: 6px; height: 160px; padding: 6px 2px 0; }
.mcol { flex: 1; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 4px; }
.mval { min-height: 13px; font-size: 9.5px; font-weight: 800; color: #0e7490; font-variant-numeric: tabular-nums; }
.mbars { flex: 1; min-height: 0; width: 100%; display: flex; align-items: flex-end; justify-content: center; }
.mbar { width: 62%; min-height: 2px; border-radius: 3px 3px 0 0; }
.mlbl { font-size: 10px; color: #94a3b8; font-weight: 700; }

.par-tot { display: flex; gap: 8px; margin-bottom: 12px; }
.par-tag { font-size: 11px; font-weight: 800; padding: 3px 10px; border-radius: 6px; }
.par-tag.plan { color: #4338ca; background: #eef2ff; }
.par-tag.subi { color: #b45309; background: #fff7ed; }
.par-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.par-top { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; margin-bottom: 4px; }
.par-lbl { font-size: 13px; font-weight: 600; color: #334155; display: flex; align-items: center; gap: 7px; }
.par-lbl i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
.par-val { font-size: 12.5px; font-weight: 700; color: #0f172a; font-variant-numeric: tabular-nums; }
.par-track { height: 8px; background: #f1f5f9; border-radius: 5px; overflow: hidden; }
.par-track span { display: block; height: 100%; border-radius: 5px; }

.tbl { width: 100%; border-collapse: collapse; font-size: 13.5px; }
.tbl th { text-align: left; font-size: 11px; color: #64748b; font-weight: 700; padding: 7px 9px; border-bottom: 1px solid #e2e8f0; text-transform: uppercase; letter-spacing: .02em; }
.tbl td { padding: 8px 9px; border-bottom: 1px solid #f1f5f9; }
.tbl .r { text-align: right; font-variant-numeric: tabular-nums; }
.tbl .dim { color: #64748b; }
.lien-detail { display: inline-block; margin-top: 12px; color: #0891b2; font-weight: 700; font-size: 13px; cursor: pointer; }
.lien-detail:hover { text-decoration: underline; }
.cov { display: flex; align-items: center; gap: 8px; min-width: 110px; }
.cov-bar { flex: 1; height: 8px; background: #f1f5f9; border-radius: 5px; overflow: hidden; }
.cov-bar span { display: block; height: 100%; border-radius: 5px; }
.cov b { font-size: 12.5px; font-variant-numeric: tabular-nums; }

/* Phase 3 : qualif / docs */
.sec-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 13px; }
.btn.sm { padding: 6px 12px; font-size: 12.5px; }
.miniform { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin-bottom: 14px; }
.mf-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 11px 14px; }
.mf-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #475569; }
.mf-grid label.full { grid-column: 1 / -1; }
.mf-grid input, .mf-grid select { font: inherit; font-size: 13.5px; font-weight: 500; color: #1b2733; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.mf-act { display: flex; justify-content: flex-end; gap: 9px; margin-top: 12px; }
.upl { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.upl input[type=file] { font-size: 12px; font-weight: 500; }
.lk-txt { color: #0891b2; font-weight: 700; font-size: 12px; }
.ok-txt { color: #15803d; font-weight: 700; font-size: 12px; }
.badge { font-size: 11px; font-weight: 800; padding: 2px 9px; border-radius: 999px; white-space: nowrap; }
.lk { text-decoration: none; font-size: 15px; }
.nowrap { white-space: nowrap; }
.ic { border: 0; background: none; cursor: pointer; font-size: 14px; padding: 3px 5px; border-radius: 6px; opacity: .75; }
.ic:hover { opacity: 1; background: #f1f5f9; }
.ic.del:hover { background: #fee2e2; }
.dim.sm { font-size: 11px; }
.doclist { display: flex; flex-direction: column; gap: 8px; }
.docrow { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border: 1px solid #e2e8f0; border-radius: 10px; background: #fff; }
.docrow:hover { border-color: #cbd5e1; background: #f8fafc; }
.doc-ic { font-size: 18px; }
.doc-main { flex: 1; min-width: 0; }
.doc-t { font-size: 14px; font-weight: 700; color: #0f172a; text-decoration: none; }
.doc-t:hover { color: #0891b2; text-decoration: underline; }
.doc-meta { font-size: 11.5px; color: #94a3b8; margin-top: 1px; }
.doc-cat { color: #0e7490; font-weight: 700; background: #ecfeff; border: 1px solid #a5f3fc; border-radius: 5px; padding: 1px 7px; }
.pdf-btn { height: 34px; padding: 0 14px; border: 1px solid #cbd5e1; background: #fff; color: #334155; font-weight: 700; font-size: 13px; border-radius: 9px; cursor: pointer; white-space: nowrap; }
.pdf-btn:hover:not(:disabled) { background: #f8fafc; border-color: #0891b2; color: #0891b2; }
.pdf-btn:disabled { opacity: .6; cursor: default; }
.jrn { list-style: none; margin: 0; padding: 4px 0 0; }
.jrn li { display: flex; gap: 13px; padding: 0 0 16px; position: relative; }
.jrn li:not(:last-child)::before { content: ''; position: absolute; left: 5px; top: 16px; bottom: 0; width: 2px; background: #e2e8f0; }
.jrn-dot { width: 12px; height: 12px; border-radius: 50%; margin-top: 3px; flex-shrink: 0; position: relative; z-index: 1; }
.jrn-body { flex: 1; min-width: 0; }
.jrn-top { display: flex; align-items: center; gap: 8px; }
.jrn-type { font-size: 12px; font-weight: 800; }
.jrn-date { font-size: 12.5px; font-weight: 700; color: #334155; }
.jrn-del { margin-left: auto; }
.jrn-desc { font-size: 13.5px; color: #334155; margin-top: 2px; line-height: 1.45; }

@media (max-width: 820px) { .id-grid, .grid2 { grid-template-columns: 1fr; } .fgrid, .mf-grid { grid-template-columns: 1fr; } .dl { grid-template-columns: 1fr; } }
</style>
