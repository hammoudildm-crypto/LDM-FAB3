<script setup>
import { ref, reactive, computed, onMounted, inject } from 'vue'
import { useRoute } from 'vue-router'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'

const peutEditer = inject('peutEditer', ref(true))
const peutSupprimer = inject('peutSupprimer', ref(true))

const donneurs = ref([])
const produits = ref([])
const ateliers = ref([])
const equipements = ref([])
const PERIMETRES = ['Forme sèche', 'Forme sèche hormonale', 'Forme semi solide', 'Seringue']
// Sites de fabrication — chargés depuis la table sites_fabrication (migration 052)
// Fallback sur les 4 sites historiques si la table n'existe pas encore.
const SITES_FAB_DEFAULT = [
  { k: 'seche', nom: 'Forme sèche', c: '#0d9488', ic: '💊', ordre: 10 },
  { k: 'semi', nom: 'Semi-solide', c: '#f59e0b', ic: '🧴', ordre: 20 },
  { k: 'hormonal', nom: 'Hormonal', c: '#8b5cf6', ic: '⚛', ordre: 30 },
  { k: 'otc', nom: 'OTC', c: '#0ea5e9', ic: '🏪', ordre: 40 },
]
const SITES_FAB = ref([...SITES_FAB_DEFAULT])
function siteInfo(k) { return SITES_FAB.value.find(s => s.k === k) || null }
// État éditeur CRUD sites
const formSite = reactive({ k: '', nom: '', ic: '', c: '#0d9488', ordre: 100, isEdit: false, orig: '' })
const erreurSite = ref('')
function resetFormSite() { formSite.k = ''; formSite.nom = ''; formSite.ic = ''; formSite.c = '#0d9488'; formSite.ordre = 100; formSite.isEdit = false; formSite.orig = '' }
function editerSite(s) { formSite.k = s.k; formSite.nom = s.nom; formSite.ic = s.ic || ''; formSite.c = s.c || '#0d9488'; formSite.ordre = s.ordre || 100; formSite.isEdit = true; formSite.orig = s.k; erreurSite.value = '' }
async function sauverSite() {
  erreurSite.value = ''
  const k = (formSite.k || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '')
  const nom = (formSite.nom || '').trim()
  if (!k) { erreurSite.value = 'Code requis (ex. seche, cephalosporine).'; return }
  if (!nom) { erreurSite.value = 'Nom requis.'; return }
  const payload = { code: k, nom, icone: formSite.ic || null, couleur: formSite.c || null, ordre: Number(formSite.ordre) || 100, actif: true }
  let r
  if (formSite.isEdit && formSite.orig && formSite.orig !== k) {
    // Changement de code : interdire si des produits pointent dessus (risque de perte)
    const chk = await supabase.from('produits').select('id', { count: 'exact', head: true }).eq('site', formSite.orig)
    if (chk.count && chk.count > 0) { erreurSite.value = `Impossible de renommer le code "${formSite.orig}" : ${chk.count} produit(s) y pointent. Change leur site dans Produits d'abord.`; return }
    await supabase.from('sites_fabrication').delete().eq('code', formSite.orig)
    r = await supabase.from('sites_fabrication').insert(payload)
  } else if (formSite.isEdit) {
    r = await supabase.from('sites_fabrication').update(payload).eq('code', k)
  } else {
    r = await supabase.from('sites_fabrication').insert(payload)
  }
  if (r.error) { erreurSite.value = r.error.message; return }
  resetFormSite(); await chargerSites()
}
async function supprimerSite(s) {
  if (!confirm(`Supprimer le site "${s.nom}" ?`)) return
  const chk = await supabase.from('produits').select('id', { count: 'exact', head: true }).eq('site', s.k)
  if (chk.count && chk.count > 0) { erreurSite.value = `Impossible : ${chk.count} produit(s) utilisent ce site. Réaffecte-les avant.`; return }
  const r = await supabase.from('sites_fabrication').delete().eq('code', s.k)
  if (r.error) { erreurSite.value = r.error.message; return }
  erreurSite.value = ''
  await chargerSites()
}
async function chargerSites() {
  const r = await supabase.from('sites_fabrication').select('code, nom, icone, couleur, ordre, actif').order('ordre', { ascending: true })
  if (r.error) {
    // Table absente : fallback sur les 4 sites historiques
    SITES_FAB.value = [...SITES_FAB_DEFAULT]
    return
  }
  SITES_FAB.value = (r.data || []).filter(x => x.actif !== false).map(x => ({ k: x.code, nom: x.nom, ic: x.icone || '', c: x.couleur || '#64748b', ordre: x.ordre || 100 }))
  if (!SITES_FAB.value.length) SITES_FAB.value = [...SITES_FAB_DEFAULT]
}
const supList = ref([])
const nouveauSup = ref('')
const nouveauSupPerim = ref('')
const editSupId = ref(null)
const editSupNom = ref('')
const condList = ref([])
const nouveauCond = ref('')
const editCondId = ref(null)
const editCondNom = ref('')
const postesList = ref([])
const nouveauPoste = ref('')
const nouveauPostePerim = ref('')
// Postes regroupés par périmètre (ordre PERIMETRES, puis « Sans périmètre »)
const postesParPerim = computed(() => {
  const groupes = PERIMETRES.map(pe => ({ perim: pe, items: postesList.value.filter(po => (po.perimetre || '') === pe) }))
  const sans = postesList.value.filter(po => !PERIMETRES.includes(po.perimetre || ''))
  if (sans.length) groupes.push({ perim: '', items: sans })
  return groupes.filter(g => g.items.length)
})
const editPosteId = ref(null)
const editPosteNom = ref('')
const BRANCHES_ISH = [
  { k: 'mo', nom: "Main-d'œuvre" },
  { k: 'ma', nom: 'Matière' },
  { k: 'mat', nom: 'Matériel' },
  { k: 'me', nom: 'Méthode' },
  { k: 'mi', nom: 'Milieu' }
]
const causesList = ref([])
const nouvelleCause = reactive({ mo: '', ma: '', mat: '', me: '', mi: '' })
async function ajouterCause(k) {
  const v = (nouvelleCause[k] || '').trim(); if (!v) return
  const r = await supabase.from('causes_types').insert({ branche: k, libelle: v })
  if (r.error) { erreur.value = r.error.message; return }
  nouvelleCause[k] = ''; await chargerTout()
}
async function supprimerCause(c) {
  const r = await supabase.from('causes_types').delete().eq('id', c.id)
  if (r.error) { erreur.value = r.error.message; return }
  await chargerTout()
}

const cadList = ref([])
const cadEquip = ref('')
const cadProduit = ref('')
const cadValeur = ref('')
const cadUnite = ref('unités/h')
const cadMode = ref('debit')
const bulkAtelier = ref('')
const bulkMsg = ref('')
const editCadId = ref(null)
const editCadValeur = ref('')
const editCadUnite = ref('')
const editCadMode = ref('debit')
const rechercheProdCad = ref('')
const filtreCadEquip = ref('')
const produitsFiltresCad = computed(() => {
  const q = rechercheProdCad.value.trim().toLowerCase()
  if (!q) return produits.value
  return produits.value.filter(p => (String(p.code_pf || '') + ' ' + String(p.designation || '')).toLowerCase().includes(q))
})
const erreur = ref('')

const FORMES = ['comprimé', 'gélule', 'gel', 'crème', 'pommade', 'sachet', 'blister', 'seringue']
const GAMME_PHASES = ['Pesée', 'Granulation et Séchage', 'Mélange', 'Compression', 'Remplissage Gélules', 'Pelliculage']
// Libellé d'étape de gamme -> clé canonique (alignée avec DisponibiliteEquipements.vue)
const GAMME_KEY = { 'Pesée': 'pesee', 'Granulation et Séchage': 'granulation', 'Mélange': 'melange', 'Compression': 'compression', 'Remplissage Gélules': 'remplissage', 'Pelliculage': 'pelliculage' }
function phaseKeyR(label) { return GAMME_KEY[label] || null }
// Étapes éligibles au holding time de stockage : toutes sauf la Pesée
// (la pesée relève de la gestion des OF, sans intermédiaire stocké).
const phasesHolding = computed(() => (formP.gamme || []).filter(ph => ph !== 'Pesée'))
const KEY_LABEL = { pesee: 'Pesée', granulation: 'Granulation & séchage', melange: 'Mélange', compression: 'Compression', remplissage: 'Remplissage gélules', pelliculage: 'Pelliculage' }
function htResume(map) { if (!map || typeof map !== 'object') return ''; return Object.keys(map).map(k => (KEY_LABEL[k] || k) + ' : ' + map[k] + ' j').join(' · ') }
// Fusionne les anciennes étapes « Granulation » + « Séchage » en une seule « Granulation et Séchage »
// Poids théorique du lot, en kg. ATTENTION : taille_lot est un nombre de BOÎTES, pas d'unités.
// Formule commune à PlanningEquipements, SuiviCapacite et EquipementDetail :
//   taille_lot (boîtes) × unités/boîte × poids unitaire (mg) / 1e6
const poidsLotCalcule = computed(() => {
  const boites = Number(formP.taille_lot) || 0
  const uPar = Number(formP.unites_par_boite) || 0
  const mg = Number(formP.poids_unitaire_mg) || 0
  if (boites <= 0 || uPar <= 0 || mg <= 0) return null
  return Math.round(boites * uPar * mg / 1e6 * 100) / 100
})
function appliquerPoidsLot() { if (poidsLotCalcule.value != null) formP.poids_lot_kg = poidsLotCalcule.value }
function normGammeR(g) {
  if (!Array.isArray(g)) return []
  const out = []
  for (const ph of g) {
    const p = /^(granulation|s[ée]chage)$/i.test(String(ph).trim()) ? 'Granulation et Séchage' : ph
    if (!out.includes(p)) out.push(p)
  }
  return out
}
function phaseFinaleP(g) {
  if (!Array.isArray(g) || !g.length) return null
  for (let i = GAMME_PHASES.length - 1; i >= 0; i--) if (g.includes(GAMME_PHASES[i])) return GAMME_PHASES[i]
  return null
}
// Boutons bascule de la gamme de process (ajoute / retire la phase)
function toggleGamme(ph) {
  if (!Array.isArray(formP.gamme)) formP.gamme = []
  const i = formP.gamme.indexOf(ph)
  if (i >= 0) formP.gamme.splice(i, 1); else formP.gamme.push(ph)
}
const rechercheP = ref('')
const filtreDonneurP = ref('')
const filtreFormeP = ref('')
const filtreSiteP = ref('')
const produitsFiltres = computed(() => {
  const q = rechercheP.value.trim().toLowerCase()
  return produits.value.filter(p => {
    if (filtreDonneurP.value && String(p.donneur_ordre_id) !== String(filtreDonneurP.value)) return false
    if (filtreFormeP.value && (p.forme || '') !== filtreFormeP.value) return false
    if (filtreSiteP.value === '__vide') { if (p.site) return false }
    else if (filtreSiteP.value && (p.site || '') !== filtreSiteP.value) return false
    if (q) {
      const code = String(p.code_pf || '').toLowerCase()
      const desig = String(p.designation || '').toLowerCase()
      if (!(code.includes(q) || desig.includes(q))) return false
    }
    return true
  })
})

// --- Donneur d'ordre ---
const formDO = reactive({ id: null, code: '', nom: '', activite: '' })
function resetDO() { Object.assign(formDO, { id: null, code: '', nom: '', activite: '' }) }

// --- Produit ---
const formP = reactive({
  id: null, code_pf: '', designation: '', forme: '', donneur_ordre_id: '', site: '',
  unites_par_boite: '', poids_unitaire_mg: '', poids_lot_kg: '', taille_lot: '', duree_vie_mois: '', holding_time_jours: '', holding_times: {}, apis_txt: '', nb_turbines: '', aql: '', pcsu: '', hormonal: false, gamme: []
})
function resetP() {
  Object.assign(formP, {
    id: null, code_pf: '', designation: '', forme: '', donneur_ordre_id: '', site: '',
    unites_par_boite: '', poids_unitaire_mg: '', poids_lot_kg: '', taille_lot: '', duree_vie_mois: '', holding_time_jours: '', holding_times: {}, apis_txt: '', nb_turbines: '', aql: '', pcsu: '', hormonal: false, gamme: []
  })
}

// --- Atelier ---
const formA = reactive({ id: null, code: '', nom: '' })
function resetA() { Object.assign(formA, { id: null, code: '', nom: '' }) }

// --- Équipement ---
const formE = reactive({ id: null, code: '', nom: '', atelier_id: '', type: '', nb_machines: 1 })
const ouvert = reactive({ donneurs: false, ateliers: false, equipements: false, produits: false, superviseurs: false, verifCond: false, cadences: false, postes: false, causes: false, peseeConfig: false })
const sectionActive = ref(null)
const peseeConfigs = ref([])
const SECTIONS = [
  { k: 'donneurs', lbl: "Donneurs d'ordre", ic: '🏢', n: () => donneurs.value.length },
  { k: 'ateliers', lbl: 'Ateliers', ic: '🏭', n: () => ateliers.value.length },
  { k: 'equipements', lbl: 'Équipements', ic: '⚙️', n: () => equipements.value.length },
  { k: 'produits', lbl: 'Produits', ic: '💊', n: () => produits.value.length },
  { k: 'superviseurs', lbl: 'Vérificateurs', ic: '👤', n: () => supList.value.length },
  { k: 'verifCond', lbl: 'Vérif. conditionnement', ic: '📦', n: () => condList.value.length },
  { k: 'cadences', lbl: 'Cadences', ic: '⏱️', n: () => cadList.value.length },
  { k: 'postes', lbl: 'Postes', ic: '💼', n: () => postesList.value.length },
  { k: 'causes', lbl: 'Causes types', ic: '🐟', n: () => causesList.value.length },
  { k: 'peseeConfig', lbl: 'Config pesée', ic: '⚖️', n: () => peseeConfigs.value.length },
  { k: 'sites', lbl: 'Sites de fabrication', ic: '🏗️', n: () => SITES_FAB.value.length }
]
function ouvrirSection(k) { sectionActive.value = k; ouvert[k] = true }
async function ajouterPoste() {
  const nom = nouveauPoste.value.trim(); if (!nom) return
  let r = await supabase.from('postes').insert({ nom, perimetre: nouveauPostePerim.value || null })
  if (r.error && /perimetre/i.test(r.error.message || '')) {
    r = await supabase.from('postes').insert({ nom })
    erreur.value = 'Poste ajouté sans périmètre : la colonne « perimetre » n\'existe pas encore. Exécute : alter table postes add column perimetre text;'
  }
  if (r.error) { erreur.value = r.error.message; return }
  nouveauPoste.value = ''; nouveauPostePerim.value = ''; await chargerTout()
}
async function changerPerimPoste(po, val) {
  const r = await supabase.from('postes').update({ perimetre: val || null }).eq('id', po.id)
  if (r.error) { erreur.value = /perimetre/i.test(r.error.message || '') ? 'Colonne « perimetre » absente — exécute : alter table postes add column perimetre text;' : r.error.message; return }
  erreur.value = ''
  await chargerTout()
}
function ouvrirEditPoste(po) { editPosteId.value = po.id; editPosteNom.value = po.nom }
async function renommerPoste(po) {
  const nom = editPosteNom.value.trim(); if (!nom || nom === po.nom) { editPosteId.value = null; return }
  const r = await supabase.from('postes').update({ nom }).eq('id', po.id)
  if (r.error) { erreur.value = r.error.message; return }
  editPosteId.value = null; await chargerTout()
}
async function supprimerPoste(po) {
  if (!confirm('Supprimer le poste « ' + po.nom + ' » ?')) return
  const r = await supabase.from('postes').delete().eq('id', po.id)
  if (r.error) { erreur.value = r.error.message; return }
  await chargerTout()
}
function resetE() { Object.assign(formE, { id: null, code: '', nom: '', atelier_id: '', type: '', nb_machines: 1 }) }

function toNum(v) { return v === '' || v === null ? null : Number(v) }
function atelierDe(e) { return ateliers.value.find(a => a.id === e.atelier_id) || null }

async function chargerTout() {
  erreur.value = ''
  await chargerSites()
  const rDO = await supabase.from('donneurs_ordre').select('*').eq('actif', true).order('nom')
  if (rDO.error) { erreur.value = rDO.error.message; return }
  donneurs.value = rDO.data

  const rP = await supabase.from('produits')
    .select('*, donneurs_ordre(nom, code)').eq('actif', true).order('code_pf')
  if (rP.error) { erreur.value = rP.error.message; return }
  produits.value = rP.data

  const rA = await supabase.from('ateliers').select('*').eq('actif', true).order('code')
  if (rA.error) { erreur.value = rA.error.message; return }
  ateliers.value = rA.data

  const rE = await supabase.from('equipements').select('*').eq('actif', true).order('code')
  if (rE.error) { erreur.value = rE.error.message; return }
  equipements.value = rE.data

  const rS = await supabase.from('superviseurs').select('*').order('nom')
  if (!rS.error) supList.value = rS.data
  let rPo = await supabase.from('postes').select('id, nom, perimetre').order('nom')
  if (rPo.error && /perimetre/i.test(rPo.error.message || '')) rPo = await supabase.from('postes').select('id, nom').order('nom')
  if (!rPo.error) postesList.value = rPo.data
  const rCt = await supabase.from('causes_types').select('id, branche, libelle').order('libelle')
  if (!rCt.error) causesList.value = rCt.data
  const rVC = await supabase.from('verificateurs_cond').select('id, nom').order('nom')
  if (!rVC.error) condList.value = rVC.data
  const rCad = await supabase.from('cadences_produit').select('id, cadence_nominale, unite_cadence, mode, equipement_id, produit_id, equipements(code), produits(code_pf, designation)').order('id', { ascending: false })
  if (!rCad.error) cadList.value = rCad.data
  await chargerPC()
}

// --- Configuration pesée par produit ---
const pcProduit = ref('')
function pcNewAPI() { return { nom: '', methode: 'standard', conversion: null, theo_api: null } }
const pcApis = ref([pcNewAPI()])
const pcTheoExc = ref(null)
const pcDesignExc = ref('')
const pcAjustExc = ref(true)
const pcNbFrac = ref(1)
const pcEditId = ref(null)
const pcRecherche = ref('')
const pcProduitsFiltres = computed(() => {
  const q = pcRecherche.value.trim().toLowerCase()
  let list = q ? produits.value.filter(p => ((p.code_pf || '') + ' ' + (p.designation || '')).toLowerCase().includes(q)) : produits.value
  if (pcProduit.value && !list.some(p => String(p.id) === pcProduit.value)) {
    const sel = produits.value.find(p => String(p.id) === pcProduit.value)
    if (sel) list = [sel, ...list]
  }
  return list
})
function libellePC(id) { const pr = produits.value.find(x => String(x.id) === String(id)); return pr ? (pr.code_pf + ' — ' + pr.designation) : ('#' + id) }
async function chargerPC() {
  const r = await supabase.from('pesee_config').select('*')
  if (!r.error) peseeConfigs.value = r.data || []
}
function resetPC() { pcEditId.value = null; pcProduit.value = ''; pcRecherche.value = ''; pcTheoExc.value = null; pcDesignExc.value = ''; pcAjustExc.value = true; pcNbFrac.value = 1; pcApis.value = [pcNewAPI()] }
function pcAddAPI() { pcApis.value.push(pcNewAPI()) }
function pcRemoveAPI(i) { if (pcApis.value.length > 1) pcApis.value.splice(i, 1) }
function resumeApis(c) {
  const al = (c.apis && c.apis.length) ? c.apis : ((c.methode || c.theo_api != null) ? [{ nom: 'API', methode: c.methode, theo_api: c.theo_api }] : [])
  if (!al.length) return '—'
  return al.map(a => (a.nom || 'API') + ' (' + (a.methode || 'standard') + (a.theo_api != null ? ', ' + a.theo_api : '') + ')').join(' · ')
}
async function enregistrerPC() {
  if (!pcProduit.value) { erreur.value = 'Choisis un produit.'; return }
  const apis = pcApis.value.map((a, i) => ({
    nom: a.nom || ('API ' + (i + 1)), methode: a.methode,
    conversion: ((a.methode === 'cycladol' || a.methode === 'perso') && a.conversion != null && a.conversion !== '') ? Number(a.conversion) : null,
    theo_api: (a.theo_api != null && a.theo_api !== '') ? Number(a.theo_api) : null
  }))
  const first = apis[0] || {}
  const payload = {
    produit_id: Number(pcProduit.value),
    apis,
    methode: first.methode || 'standard',
    conversion: first.conversion != null ? first.conversion : null,
    theo_api: first.theo_api != null ? first.theo_api : null,
    theo_excipient: (pcTheoExc.value != null && pcTheoExc.value !== '') ? Number(pcTheoExc.value) : null,
    design_excipient: pcDesignExc.value || null,
    ajust_excipient: pcAjustExc.value,
    nb_fractions: (pcNbFrac.value != null && pcNbFrac.value >= 1) ? Math.floor(Number(pcNbFrac.value)) : 1
  }
  const r = pcEditId.value
    ? await supabase.from('pesee_config').update(payload).eq('id', pcEditId.value)
    : await supabase.from('pesee_config').upsert(payload, { onConflict: 'produit_id' })
  if (r.error) { erreur.value = r.error.message; return }
  erreur.value = ''; resetPC(); await chargerPC()
}
function editerPC(c) {
  pcEditId.value = c.id; pcProduit.value = String(c.produit_id)
  pcTheoExc.value = c.theo_excipient; pcDesignExc.value = c.design_excipient || ''; pcAjustExc.value = c.ajust_excipient !== false; pcNbFrac.value = c.nb_fractions || 1
  let al = (c.apis && c.apis.length) ? c.apis : null
  if (!al && (c.methode || c.theo_api != null)) al = [{ nom: 'API', methode: c.methode || 'standard', conversion: c.conversion, theo_api: c.theo_api }]
  pcApis.value = (al && al.length) ? al.map(a => ({ nom: a.nom || '', methode: a.methode || 'standard', conversion: a.conversion, theo_api: a.theo_api })) : [pcNewAPI()]
}
async function supprimerPC(c) {
  if (!confirm('Supprimer cette configuration ?')) return
  const r = await supabase.from('pesee_config').delete().eq('id', c.id)
  if (!r.error) await chargerPC()
}

// --- Actions Vérificateurs ---
async function ajouterSup() {
  const nom = nouveauSup.value.trim()
  if (!nom) return
  let r = await supabase.from('superviseurs').insert({ nom, perimetre: nouveauSupPerim.value || null })
  if (r.error && /perimetre/i.test(r.error.message || '')) {
    r = await supabase.from('superviseurs').insert({ nom })
    erreur.value = 'Vérificateur ajouté sans périmètre : la colonne « perimetre » n\'existe pas encore. Exécute : alter table superviseurs add column perimetre text;'
  }
  if (r.error) { erreur.value = r.error.message; return }
  nouveauSup.value = ''; nouveauSupPerim.value = ''
  await chargerTout()
}
async function changerPerimSup(sv, val) {
  const r = await supabase.from('superviseurs').update({ perimetre: val || null }).eq('id', sv.id)
  if (r.error) { erreur.value = /perimetre/i.test(r.error.message || '') ? 'Colonne « perimetre » absente — exécute : alter table superviseurs add column perimetre text;' : r.error.message; return }
  erreur.value = ''
  await chargerTout()
}
function ouvrirEditSup(sv) { editSupId.value = sv.id; editSupNom.value = sv.nom }
async function toggleDispoSup(sv) {
  const r = await supabase.from('superviseurs').update({ disponible: !(sv.disponible !== false) }).eq('id', sv.id)
  if (r.error) { erreur.value = r.error.message; return }
  await chargerTout()
}
async function renommerSup(sv) {
  const nom = editSupNom.value.trim()
  if (!nom || nom === sv.nom) { editSupId.value = null; return }
  const r = await supabase.from('superviseurs').update({ nom }).eq('id', sv.id)
  if (r.error) { erreur.value = r.error.message; return }
  await supabase.from('ordres_fabrication').update({ ddl_verificateur: nom }).eq('ddl_verificateur', sv.nom)
  editSupId.value = null
  await chargerTout()
}
async function supprimerSup(sv) {
  if (!confirm('Supprimer le vérificateur « ' + sv.nom + ' » ?')) return
  const r = await supabase.from('superviseurs').delete().eq('id', sv.id)
  if (r.error) { erreur.value = r.error.message; return }
  await chargerTout()
}
async function reinitialiserPin(sv) {
  if (!confirm('Réinitialiser le code PIN de « ' + sv.nom + ' » ? Il devra en redéfinir un depuis « Mon compte ».')) return
  const r = await supabase.rpc('reinitialiser_pin_superviseur', { p_nom: sv.nom })
  if (r.error) { erreur.value = r.error.message + ' — as-tu créé la fonction SQL reinitialiser_pin_superviseur ?'; return }
  erreur.value = ''
  alert('Code PIN de « ' + sv.nom + ' » réinitialisé. Le superviseur peut en créer un nouveau depuis Mon compte.')
}

// --- Actions Vérificateurs conditionnement ---
async function ajouterCond() {
  const nom = nouveauCond.value.trim()
  if (!nom) return
  const r = await supabase.from('verificateurs_cond').insert({ nom })
  if (r.error) { erreur.value = r.error.message; return }
  nouveauCond.value = ''
  await chargerTout()
}
function ouvrirEditCond(v) { editCondId.value = v.id; editCondNom.value = v.nom }
async function renommerCond(v) {
  const nom = editCondNom.value.trim()
  if (!nom || nom === v.nom) { editCondId.value = null; return }
  const r = await supabase.from('verificateurs_cond').update({ nom }).eq('id', v.id)
  if (r.error) { erreur.value = r.error.message; return }
  await supabase.from('ordres_fabrication').update({ ddl_cond_verificateur: nom }).eq('ddl_cond_verificateur', v.nom)
  editCondId.value = null
  await chargerTout()
}
async function supprimerCond(v) {
  if (!confirm('Supprimer le vérificateur conditionnement « ' + v.nom + ' » ?')) return
  const r = await supabase.from('verificateurs_cond').delete().eq('id', v.id)
  if (r.error) { erreur.value = r.error.message; return }
  await chargerTout()
}

// --- Cadences (équipement × produit) ---
async function ajouterCad() {
  if (!cadEquip.value || !cadProduit.value) { erreur.value = 'Choisir un équipement ET un produit.'; return }
  const v = cadValeur.value === '' ? null : Number(cadValeur.value)
  const unite = cadMode.value === 'cycle' ? 'temps écoulé' : (cadUnite.value || 'unités/h')
  const r = await supabase.from('cadences_produit').upsert(
    { equipement_id: cadEquip.value, produit_id: cadProduit.value, cadence_nominale: v, unite_cadence: unite, mode: cadMode.value },
    { onConflict: 'equipement_id,produit_id' })
  if (r.error) { erreur.value = r.error.message; return }
  cadValeur.value = ''
  await chargerTout()
}

// --- Remplissage manuel : produits SANS cadence pour un équipement ---
const produitsSansCadence = computed(() => {
  if (!filtreCadEquip.value) return []
  const avec = new Set(cadList.value.filter(c => c.equipement_id === filtreCadEquip.value).map(c => c.produit_id))
  return produits.value
    .filter(pr => !avec.has(pr.id))
    .sort((a, b) => String(a.code_pf || '').localeCompare(String(b.code_pf || ''), undefined, { numeric: true }))
})
function prefillCad(pr) {
  cadEquip.value = filtreCadEquip.value
  rechercheProdCad.value = pr.code_pf || ''
  cadProduit.value = pr.id
  cadMode.value = 'debit'
  setTimeout(() => {
    const el = document.getElementById('cad-valeur')
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.focus() }
  }, 50)
}
async function passerAtelierTempsEcoule() {
  bulkMsg.value = ''
  if (!bulkAtelier.value) { bulkMsg.value = 'Choisir un atelier.'; return }
  const equips = equipements.value.filter(e => e.atelier_id === bulkAtelier.value)
  if (!equips.length) { bulkMsg.value = 'Aucun équipement pour cet atelier.'; return }
  const at = ateliers.value.find(a => a.id === bulkAtelier.value)
  const atNom = at ? (at.code + ' — ' + at.nom) : 'cet atelier'
  if (!confirm('Passer TOUS les produits (' + produits.value.length + ') en temps écoulé sur les ' + equips.length + ' équipement(s) de « ' + atNom + ' » ?')) return
  const rows = []
  for (const e of equips) for (const p of produits.value) rows.push({ equipement_id: e.id, produit_id: p.id, cadence_nominale: null, unite_cadence: 'temps écoulé', mode: 'cycle' })
  bulkMsg.value = 'Enregistrement de ' + rows.length + ' cadences…'
  const CHUNK = 500
  for (let i = 0; i < rows.length; i += CHUNK) {
    const r = await supabase.from('cadences_produit').upsert(rows.slice(i, i + CHUNK), { onConflict: 'equipement_id,produit_id' })
    if (r.error) { bulkMsg.value = 'Erreur : ' + r.error.message; return }
  }
  await chargerTout()
  bulkMsg.value = rows.length + ' cadences en temps écoulé configurées pour « ' + atNom + ' ».'
  setTimeout(() => { bulkMsg.value = '' }, 6000)
}
async function supprimerCad(c) {
  if (!confirm('Supprimer cette cadence ?')) return
  const r = await supabase.from('cadences_produit').delete().eq('id', c.id)
  if (r.error) { erreur.value = r.error.message; return }
  await chargerTout()
}
function ouvrirEditCad(c) {
  editCadId.value = c.id
  editCadValeur.value = c.cadence_nominale != null ? c.cadence_nominale : ''
  editCadUnite.value = c.unite_cadence || 'unités/h'
  editCadMode.value = c.mode || 'debit'
}
async function enregistrerCad(c) {
  const v = editCadValeur.value === '' ? null : Number(editCadValeur.value)
  const unite = editCadMode.value === 'cycle' ? 'temps écoulé' : (editCadUnite.value || 'unités/h')
  const r = await supabase.from('cadences_produit').update({ cadence_nominale: v, unite_cadence: unite, mode: editCadMode.value }).eq('id', c.id)
  if (r.error) { erreur.value = r.error.message; return }
  editCadId.value = null
  await chargerTout()
}

// --- Vue matrice des cadences (produits × équipements d'un atelier) ---
const vueCad = ref('matrice')            // 'matrice' | 'liste'
const cadMatAtelier = ref('')
const cadMatRecherche = ref('')
const cadMatTous = ref(false)
const cadIndex = computed(() => {
  const m = {}
  for (const c of cadList.value) m[c.equipement_id + '_' + c.produit_id] = c
  return m
})
// Phase de procédé d'un équipement -> ordre de fabrication des colonnes
function phaseDeType(type) {
  const t = (type || '').toLowerCase()
  if (/pes[ée]|balance|bascule/.test(t)) return 'pesee'
  if (/granul|séch|sech/.test(t)) return 'granulation'
  if (/mélang|melang/.test(t)) return 'melange'
  if (/gélule|gelule|remplis|encapsul|capsul/.test(t)) return 'remplissage'
  if (/compress|presse|compri/.test(t)) return 'compression'
  if (/pellicul|enrob|coat|dragé|drage/.test(t)) return 'pelliculage'
  if (/condition|blister|thermoform|uhlmann|integra|marchesini|emball|étui|etui|fardel|encart|mise en bo/.test(t)) return 'conditionnement'
  return null
}
const ORDRE_GAMME = { pesee: 1, granulation: 2, melange: 3, compression: 4, remplissage: 5, pelliculage: 6, conditionnement: 7 }
const rangPhase = (e) => ORDRE_GAMME[phaseDeType(e.type)] || 99

// Équipements regroupés par atelier, colonnes dans l'ordre du procédé de fabrication.
const ateliersMat = computed(() => {
  const actifs = equipements.value.filter(e => e.actif !== false && (!cadMatAtelier.value || e.atelier_id === cadMatAtelier.value))
  const parAtelier = {}
  for (const e of actifs) { const k = e.atelier_id || '__none__'; (parAtelier[k] || (parAtelier[k] = [])).push(e) }
  const triEq = (a, b) => (rangPhase(a) - rangPhase(b)) || String(a.code).localeCompare(String(b.code), undefined, { numeric: true })
  const groupes = []
  for (const [id, eqs] of Object.entries(parAtelier)) {
    if (!eqs.length) continue
    const at = id === '__none__' ? { id: '__none__', code: '—', nom: 'Sans atelier' } : (ateliers.value.find(a => a.id == id) || { id, code: '?', nom: '' })
    groupes.push({ atelier: at, equips: eqs.slice().sort(triEq) })
  }
  const rangAt = (g) => Math.min(...g.equips.map(rangPhase))   // atelier placé à sa phase la plus précoce
  groupes.sort((a, b) => {
    const na = a.atelier.id === '__none__' ? 1 : 0, nb = b.atelier.id === '__none__' ? 1 : 0
    if (na !== nb) return na - nb                              // « Sans atelier » en dernier
    return (rangAt(a) - rangAt(b)) || String(a.atelier.code).localeCompare(String(b.atelier.code), undefined, { numeric: true })
  })
  return groupes
})
const equipsMat = computed(() => ateliersMat.value.flatMap(g => g.equips))
const equipsMatSep = computed(() => { const s = new Set(); for (const g of ateliersMat.value) if (g.equips.length) s.add(g.equips[0].id); return s })
const produitsMat = computed(() => {
  const q = cadMatRecherche.value.trim().toLowerCase()
  const list = produits.value
  if (q) return list.filter(p => (String(p.code_pf || '') + ' ' + String(p.designation || '')).toLowerCase().includes(q))
  if (cadMatTous.value) return list
  const eqIds = new Set(equipsMat.value.map(e => e.id))
  return list.filter(p => cadList.value.some(c => c.produit_id === p.id && eqIds.has(c.equipement_id)))
})
function valCadMat(eqId, prodId) {
  const c = cadIndex.value[eqId + '_' + prodId]
  return c && c.cadence_nominale != null ? c.cadence_nominale : ''
}
// Unités de cadence proposées (modifiables par colonne / équipement)
const UNITE_TEMPS = 'min/lot'        // unité « temps » : cadence = minutes par lot, production = nb de lots
const UNITES_CAD = ['unités/h', 'kg/h', 'comprimés/h', 'gélules/h', 'flacons/h', 'bouteilles/h', 'blisters/h', 'boîtes/h', 'sachets/h', 'L/h', UNITE_TEMPS]
const uniteOverride = reactive({})   // choix d'unité par équipement (persiste aussi sur les cadences existantes)
const modePourUnite = (u) => u === UNITE_TEMPS ? 'temps' : 'debit'
const marcheOverride = reactive({})  // équipement suivi par « temps de marche » (mode cycle)
function suiviMarche(eqId) {
  if (eqId in marcheOverride) return marcheOverride[eqId]
  const c = cadList.value.find(x => x.equipement_id === eqId)
  return c ? c.mode === 'cycle' : false
}
function uniteEquipMat(eqId) {
  if (uniteOverride[eqId]) return uniteOverride[eqId]
  const c = cadList.value.find(x => x.equipement_id === eqId && x.unite_cadence && x.unite_cadence !== 'temps écoulé')
  return c ? c.unite_cadence : 'unités/h'
}
function unitesPourEquip(eqId) {
  const cur = uniteEquipMat(eqId)
  return UNITES_CAD.includes(cur) ? UNITES_CAD : [cur, ...UNITES_CAD]
}
async function changerUniteEquip(eqId, unite) {
  uniteOverride[eqId] = unite
  const mode = suiviMarche(eqId) ? 'cycle' : modePourUnite(unite)   // garde le mode « temps de marche » s'il est actif
  const r = await supabase.from('cadences_produit').update({ unite_cadence: unite, mode }).eq('equipement_id', eqId)
  if (r.error) { erreur.value = r.error.message; return }
  for (const c of cadList.value) if (c.equipement_id === eqId) { c.unite_cadence = unite; c.mode = mode }
  erreur.value = ''
}
// Bascule « quantité <-> temps de marche » (mode cycle : la prod se saisit en minutes de marche)
async function basculerMarche(eqId) {
  const nv = !suiviMarche(eqId)
  marcheOverride[eqId] = nv
  const mode = nv ? 'cycle' : modePourUnite(uniteEquipMat(eqId))
  const r = await supabase.from('cadences_produit').update({ mode }).eq('equipement_id', eqId)
  if (r.error) { erreur.value = r.error.message; return }
  for (const c of cadList.value) if (c.equipement_id === eqId) c.mode = mode
  erreur.value = ''
}
const CAD_MAT_SELECT = 'id, cadence_nominale, unite_cadence, mode, equipement_id, produit_id, equipements(code), produits(code_pf, designation)'
async function saveCadMat(eqId, prodId, raw) {
  const existing = cadIndex.value[eqId + '_' + prodId]
  const txt = String(raw == null ? '' : raw).trim()
  if (txt === '') {                        // cellule vidée -> supprimer la cadence
    if (existing) {
      const r = await supabase.from('cadences_produit').delete().eq('id', existing.id)
      if (r.error) { erreur.value = r.error.message; return }
      const i = cadList.value.findIndex(c => c.id === existing.id)
      if (i >= 0) cadList.value.splice(i, 1)
    }
    return
  }
  const v = Number(txt.replace(',', '.'))
  if (isNaN(v)) { erreur.value = 'Valeur invalide : ' + txt; return }
  const unite = uniteEquipMat(eqId)
  const r = await supabase.from('cadences_produit')
    .upsert({ equipement_id: eqId, produit_id: prodId, cadence_nominale: v, unite_cadence: unite, mode: suiviMarche(eqId) ? 'cycle' : modePourUnite(unite) }, { onConflict: 'equipement_id,produit_id' })
    .select(CAD_MAT_SELECT).maybeSingle()
  if (r.error) { erreur.value = r.error.message; return }
  if (r.data) {
    const i = cadList.value.findIndex(c => c.equipement_id === eqId && c.produit_id === prodId)
    if (i >= 0) cadList.value[i] = r.data; else cadList.value.push(r.data)
    erreur.value = ''
  }
}
// --- Actions Donneur d'ordre ---
async function enregistrerDO() {
  erreur.value = ''
  if (!formDO.code.trim() || !formDO.nom.trim()) { erreur.value = 'Code et nom du donneur d\'ordre obligatoires.'; return }
  const payload = { code: formDO.code.trim(), nom: formDO.nom.trim(), activite: formDO.activite.trim() || null }
  const res = formDO.id
    ? await supabase.from('donneurs_ordre').update(payload).eq('id', formDO.id)
    : await supabase.from('donneurs_ordre').insert(payload)
  if (res.error) { erreur.value = res.error.message; return }
  resetDO()
  await chargerTout()
}
function modifierDO(d) { Object.assign(formDO, { id: d.id, code: d.code, nom: d.nom, activite: d.activite || '' }) }
async function desactiverDO(d) {
  if (!confirm('Désactiver le donneur d\'ordre « ' + d.nom + ' » ?')) return
  erreur.value = ''
  const res = await supabase.from('donneurs_ordre').update({ actif: false }).eq('id', d.id)
  if (res.error) { erreur.value = res.error.message; return }
  await chargerTout()
}

// --- Actions Produit ---
async function enregistrerP() {
  erreur.value = ''
  if (!formP.code_pf.trim() || !formP.designation.trim()) { erreur.value = 'Code PF et désignation obligatoires.'; return }
  // Holding time par étape : on ne garde que les phases de la gamme avec une valeur
  const htMap = {}
  for (const ph of (formP.gamme || [])) { if (ph === 'Pesée') continue; const k = phaseKeyR(ph); const v = toNum(formP.holding_times ? formP.holding_times[k] : null); if (k && v != null) htMap[k] = v }
  const apisArr = (formP.apis_txt || '').split(/[,;\n]+/).map(x => x.trim()).filter(Boolean)
  const payload = {
    code_pf: formP.code_pf.trim(),
    designation: formP.designation.trim(),
    forme: formP.forme || null,
    donneur_ordre_id: formP.donneur_ordre_id || null,
    unites_par_boite: toNum(formP.unites_par_boite),
    poids_unitaire_mg: toNum(formP.poids_unitaire_mg),
    poids_lot_kg: toNum(formP.poids_lot_kg),
    taille_lot: toNum(formP.taille_lot),
    duree_vie_mois: toNum(formP.duree_vie_mois),
    holding_time_jours: toNum(formP.holding_time_jours),
    holding_times: htMap,
    apis: apisArr,
    nb_turbines: toNum(formP.nb_turbines),
    aql: formP.aql.trim() || null,
    pcsu: toNum(formP.pcsu),
    hormonal: !!formP.hormonal,
    site: formP.site || null,
    gamme: normGammeR(formP.gamme)
  }
  // Enregistrement tolérant : si une colonne optionnelle manque encore côté base
  // (holding_time_jours, holding_times, apis, site), on la retire et on réessaie.
  const doSave = (pl) => formP.id ? supabase.from('produits').update(pl).eq('id', formP.id) : supabase.from('produits').insert(pl)
  let pl = { ...payload }
  const stripped = []
  let res = await doSave(pl)
  while (res.error && res.error.message) {
    const m = res.error.message
    const col = ['holding_time_jours', 'holding_times', 'apis', 'nb_turbines', 'hormonal', 'site'].find(c => (c in pl) && m.includes("'" + c + "'"))
    if (!col) break
    delete pl[col]; stripped.push(col); res = await doSave(pl)
  }
  if (res.error) { erreur.value = res.error.message; return }
  resetP()
  await chargerTout()
  if (stripped.length) erreur.value = 'Produit enregistré, mais ces colonnes manquent dans la table produits (à créer dans Supabase) : ' + stripped.join(', ') + '.'
}
function modifierP(p) {
  Object.assign(formP, {
    id: p.id, code_pf: p.code_pf, designation: p.designation, forme: p.forme || '',
    donneur_ordre_id: p.donneur_ordre_id || '', site: p.site || '',
    unites_par_boite: p.unites_par_boite ?? '', poids_unitaire_mg: p.poids_unitaire_mg ?? '', poids_lot_kg: p.poids_lot_kg ?? '', taille_lot: p.taille_lot ?? '',
    duree_vie_mois: p.duree_vie_mois ?? '', holding_time_jours: p.holding_time_jours ?? '',
    holding_times: (p.holding_times && typeof p.holding_times === 'object') ? { ...p.holding_times } : {},
    apis_txt: Array.isArray(p.apis) ? p.apis.join(', ') : '',
    nb_turbines: p.nb_turbines ?? '',
    aql: p.aql || '', pcsu: p.pcsu ?? '', hormonal: !!p.hormonal,
    gamme: normGammeR(p.gamme)
  })
}
async function desactiverP(p) {
  if (!confirm('Désactiver le produit « ' + p.designation + ' » ?')) return
  erreur.value = ''
  const res = await supabase.from('produits').update({ actif: false }).eq('id', p.id)
  if (res.error) { erreur.value = res.error.message; return }
  await chargerTout()
}

// --- Actions Atelier ---
async function enregistrerA() {
  erreur.value = ''
  if (!formA.code.trim() || !formA.nom.trim()) { erreur.value = 'Code et nom de l\'atelier obligatoires.'; return }
  const payload = { code: formA.code.trim(), nom: formA.nom.trim() }
  const res = formA.id
    ? await supabase.from('ateliers').update(payload).eq('id', formA.id)
    : await supabase.from('ateliers').insert(payload)
  if (res.error) { erreur.value = res.error.message; return }
  resetA()
  await chargerTout()
}
function modifierA(a) { Object.assign(formA, { id: a.id, code: a.code, nom: a.nom }) }
async function desactiverA(a) {
  if (!confirm('Désactiver l\'atelier « ' + a.nom + ' » ?')) return
  erreur.value = ''
  const res = await supabase.from('ateliers').update({ actif: false }).eq('id', a.id)
  if (res.error) { erreur.value = res.error.message; return }
  await chargerTout()
}

// --- Tri des équipements selon la gamme de fabrication ---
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
const equipementsTries = computed(() => [...equipements.value].sort((a, b) =>
  (ordreGammeType(a.type) - ordreGammeType(b.type)) || String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true })))

// --- Actions Équipement ---
async function enregistrerE() {
  erreur.value = ''
  if (!formE.code.trim() || !formE.nom.trim()) { erreur.value = 'Code et nom de l\'équipement obligatoires.'; return }
  const payload = { code: formE.code.trim(), nom: formE.nom.trim(), atelier_id: formE.atelier_id || null, type: formE.type.trim() || null, nb_machines: Math.max(1, Number(formE.nb_machines) || 1) }
  const res = formE.id
    ? await supabase.from('equipements').update(payload).eq('id', formE.id)
    : await supabase.from('equipements').insert(payload)
  if (res.error) { erreur.value = res.error.message; return }
  resetE()
  await chargerTout()
}
function modifierE(e) { Object.assign(formE, { id: e.id, code: e.code, nom: e.nom, atelier_id: e.atelier_id || '', type: e.type || '', nb_machines: Number(e.nb_machines) || 1 }) }
async function supprimerE(e) {
  if (!confirm('Supprimer definitivement l' + ap + 'equipement ' + (e.nom || e.code || '') + ' ? Action irreversible.')) return
  const r = await supabase.from('equipements').delete().eq('id', e.id)
  if (r.error) { erreur.value = 'Suppression impossible (equipement sans doute reference par des cadences ou des OF). Utilise plutot Desactiver. Detail : ' + r.error.message; return }
  await chargerTout()
}
async function desactiverE(e) {
  if (!confirm('Désactiver l\'équipement « ' + e.nom + ' » ?')) return
  erreur.value = ''
  const res = await supabase.from('equipements').update({ actif: false }).eq('id', e.id)
  if (res.error) { erreur.value = res.error.message; return }
  await chargerTout()
}

const route = useRoute()
onMounted(async () => {
  await chargerTout()
  const q = route.query.produit
  if (q) { ouvert.produits = true; rechercheP.value = String(q) }
})
</script>

<template>
  <div class="ref-page">
    <PageHeader title="Référentiels" tone="teal"
      subtitle="Données de base de LDM-FAB3 — tout le reste de l'application s'appuie dessus." />

    <p v-if="erreur" class="alert">{{ erreur }}</p>

    <div v-if="!sectionActive" class="ref-hub">
      <button v-for="sec in SECTIONS" :key="sec.k" class="ref-hub-card" @click="ouvrirSection(sec.k)">
        <span class="rh-ic">{{ sec.ic }}</span>
        <span class="rh-lbl">{{ sec.lbl }}</span>
        <span class="rh-n">{{ sec.n() }}</span>
      </button>
    </div>
    <button v-if="sectionActive" class="ref-back" @click="sectionActive = null">← Retour aux référentiels</button>

    <!-- DONNEURS D'ORDRE -->
    <section v-if="sectionActive === 'donneurs'" class="card">
      <div class="card-head clickable" @click="ouvert.donneurs = !ouvert.donneurs">
        <h2>Donneurs d'ordre</h2>
        <span class="count">{{ donneurs.length }}</span>
        <span class="chevron">{{ ouvert.donneurs ? '▾' : '▸' }}</span>
      </div>
      <div v-show="ouvert.donneurs">
      <div class="form-grid do-grid" v-if="peutEditer">
        <label>Code<input v-model="formDO.code" placeholder="SERVIER" /></label>
        <label>Nom<input v-model="formDO.nom" placeholder="Laboratoires Servier" /></label>
        <label>Activité<input v-model="formDO.activite" placeholder="Princeps / Générique / OTC" /></label>
        <div class="form-actions">
          <button class="btn" @click="enregistrerDO">{{ formDO.id ? 'Mettre à jour' : 'Ajouter' }}</button>
          <button v-if="formDO.id" class="btn ghost" @click="resetDO">Annuler</button>
        </div>
      </div>
      <div class="table-scroll">
        <table class="grid">
          <thead><tr><th>Code</th><th>Nom</th><th>Activité</th><th class="right">Actions</th></tr></thead>
          <tbody>
            <tr v-for="d in donneurs" :key="d.id">
              <td class="mono">{{ d.code }}</td>
              <td>{{ d.nom }}</td>
              <td>{{ d.activite || '—' }}</td>
              <td class="right nowrap">
                <template v-if="peutEditer">
                  <button class="link" @click="modifierDO(d)">Modifier</button>
                  <button v-if="peutSupprimer" class="link danger" @click="desactiverDO(d)">Désactiver</button>
                </template>
              </td>
            </tr>
            <tr v-if="!donneurs.length"><td colspan="4" class="empty">Aucun donneur d'ordre. Ajoute-en un ci-dessus.</td></tr>
          </tbody>
        </table>
      </div>
      </div>
    </section>

    <section v-if="sectionActive === 'ateliers'" class="card">
      <div class="card-head clickable" @click="ouvert.ateliers = !ouvert.ateliers">
        <h2>Ateliers</h2>
        <span class="count">{{ ateliers.length }}</span>
        <span class="chevron">{{ ouvert.ateliers ? '▾' : '▸' }}</span>
      </div>
      <div v-show="ouvert.ateliers">
      <div class="form-grid a-grid" v-if="peutEditer">
        <label>Code<input v-model="formA.code" placeholder="COMASA" /></label>
        <label>Nom<input v-model="formA.nom" placeholder="Atelier granulation COMASA" /></label>
        <div class="form-actions">
          <button class="btn" @click="enregistrerA">{{ formA.id ? 'Mettre à jour' : 'Ajouter' }}</button>
          <button v-if="formA.id" class="btn ghost" @click="resetA">Annuler</button>
        </div>
      </div>
      <div class="table-scroll">
        <table class="grid">
          <thead><tr><th>Code</th><th>Nom</th><th class="right">Actions</th></tr></thead>
          <tbody>
            <tr v-for="a in ateliers" :key="a.id">
              <td class="mono">{{ a.code }}</td>
              <td>{{ a.nom }}</td>
              <td class="right nowrap">
                <template v-if="peutEditer">
                  <button class="link" @click="modifierA(a)">Modifier</button>
                  <button v-if="peutSupprimer" class="link danger" @click="desactiverA(a)">Désactiver</button>
                </template>
              </td>
            </tr>
            <tr v-if="!ateliers.length"><td colspan="3" class="empty">Aucun atelier. Ajoute-en un ci-dessus.</td></tr>
          </tbody>
        </table>
      </div>
      </div>
    </section>

    <section v-if="sectionActive === 'equipements'" class="card">
      <div class="card-head clickable" @click="ouvert.equipements = !ouvert.equipements">
        <h2>Équipements</h2>
        <span class="count">{{ equipements.length }}</span>
        <span class="chevron">{{ ouvert.equipements ? '▾' : '▸' }}</span>
      </div>
      <div v-show="ouvert.equipements">
      <div class="form-grid e-grid" v-if="peutEditer">
        <label>Code<input v-model="formE.code" placeholder="FE55" /></label>
        <label>Nom<input v-model="formE.nom" placeholder="Presse FETTE FE55" /></label>
        <label>Atelier
          <select v-model="formE.atelier_id">
            <option value="">—</option>
            <option v-for="a in ateliers" :key="a.id" :value="a.id">{{ a.code }} — {{ a.nom }}</option>
          </select>
        </label>
        <label>Type<input v-model="formE.type" placeholder="Compression" /></label>
        <label>Nombre de machines identiques<input type="number" min="1" v-model.number="formE.nb_machines" placeholder="1" /></label>
        <div class="form-actions">
          <button class="btn" @click="enregistrerE">{{ formE.id ? 'Mettre à jour' : 'Ajouter' }}</button>
          <button v-if="formE.id" class="btn ghost" @click="resetE">Annuler</button>
        </div>
      </div>
      <div class="table-scroll">
        <table class="grid">
          <thead><tr><th>Code</th><th>Nom</th><th>Atelier</th><th>Type</th><th class="right">Actions</th></tr></thead>
          <tbody>
            <tr v-for="e in equipementsTries" :key="e.id">
              <td class="mono">{{ e.code }}</td>
              <td>{{ e.nom }}</td>
              <td>{{ atelierDe(e) ? atelierDe(e).code : '—' }}</td>
              <td>{{ e.type || '—' }}</td>
              <td class="right nowrap">
                <template v-if="peutEditer">
                  <button class="link" @click="modifierE(e)">Modifier</button>
                  <button v-if="peutSupprimer" class="link danger" @click="desactiverE(e)">Désactiver</button>
                  <button v-if="peutSupprimer" class="link danger" @click="supprimerE(e)">Supprimer</button>
                </template>
              </td>
            </tr>
            <tr v-if="!equipements.length"><td colspan="5" class="empty">Aucun équipement. Ajoute-en un ci-dessus.</td></tr>
          </tbody>
        </table>
      </div>
      </div>
    </section>

    <section v-if="sectionActive === 'produits'" class="card">
      <div class="card-head clickable" @click="ouvert.produits = !ouvert.produits">
        <h2>Produits</h2>
        <span class="count">{{ produits.length }}</span>
        <span class="chevron">{{ ouvert.produits ? '▾' : '▸' }}</span>
      </div>
      <div v-show="ouvert.produits">
      <div class="form-grid p-grid" v-if="peutEditer">
        <label>Code PF<input v-model="formP.code_pf" placeholder="DIAM60" /></label>
        <label>Désignation<input v-model="formP.designation" placeholder="DIAMICRON 60 mg" /></label>
        <label>Forme
          <select v-model="formP.forme">
            <option value="">—</option>
            <option v-for="f in FORMES" :key="f" :value="f">{{ f }}</option>
          </select>
        </label>
        <label class="site-pick" title="Site de fabrication du produit (configuration manuelle — remplace la détection automatique dans le Plan directeur).">
          <span>Site de fabrication</span>
          <select v-model="formP.site" :class="'site-sel site-' + (formP.site || 'none')">
            <option value="">— non renseigné —</option>
            <option v-for="s in SITES_FAB" :key="s.k" :value="s.k">{{ s.ic }} {{ s.nom }}</option>
          </select>
        </label>
        <label>Donneur d'ordre
          <select v-model="formP.donneur_ordre_id">
            <option value="">—</option>
            <option v-for="d in donneurs" :key="d.id" :value="d.id">{{ d.nom }}</option>
          </select>
        </label>
        <label>Unités / boîte<input v-model="formP.unites_par_boite" type="number" placeholder="30" /></label>
        <label>Poids unitaire ({{ formP.forme === 'seringue' ? 'mg / unité' : 'mg' }})<input v-model="formP.poids_unitaire_mg" type="number" step="any" placeholder="350" /></label>
        <label>Taille de lot<input v-model="formP.taille_lot" type="number" placeholder="500000" /></label>
        <label>
          <span class="pl-lab">Poids du lot (kg)
            <button v-if="poidsLotCalcule != null" type="button" class="pl-apply" @click="appliquerPoidsLot" :title="formP.taille_lot + ' boîtes × ' + formP.unites_par_boite + ' u/boîte × ' + formP.poids_unitaire_mg + ' mg / 1 000 000 = ' + poidsLotCalcule + ' kg — cliquer pour appliquer'">calc. {{ poidsLotCalcule }}</button>
            <span v-else class="pl-calc" title="Renseigne taille de lot, unités/boîte et poids unitaire pour obtenir le calcul.">calc. —</span>
          </span>
          <input v-model="formP.poids_lot_kg" type="number" step="any" placeholder="175" />
        </label>
        <label>Durée de vie (mois)<input v-model="formP.duree_vie_mois" type="number" placeholder="36" /></label>
        <label>Holding time par défaut (jours)<input v-model="formP.holding_time_jours" type="number" step="any" placeholder="30" title="Valeur de repli utilisée quand aucun holding time n'est défini pour l'étape concernée" /></label>
        <label>AQL<input v-model="formP.aql" placeholder="0.65" /></label>
        <label>PCSU<input v-model="formP.pcsu" type="number" step="any" placeholder="12.50" /></label>
        <label class="gamme-field">API (principes actifs)<input v-model="formP.apis_txt" placeholder="ex. Métformine, Glibenclamide — séparés par des virgules" /><span class="gamme-hint">Pour les produits à 2 API ou plus, le CQ (dosage, dissolution, uniformité de teneur) se saisit par API dans la revue qualité (PQR).</span></label>
        <label>Nombre de turbines<input v-model="formP.nb_turbines" type="number" min="1" step="1" placeholder="1" title="Nombre de turbines de pelliculage sur lesquelles le lot est réparti (pour le triage par turbine)" /></label>
        <div class="gamme-field">
          <span class="gamme-cap">Gamme de process</span>
          <div class="gamme-btns">
            <button v-for="ph in GAMME_PHASES" :key="ph" type="button" class="gamme-btn"
              :class="{ on: Array.isArray(formP.gamme) && formP.gamme.includes(ph), fin: ph === phaseFinaleP(formP.gamme) }"
              @click="toggleGamme(ph)">
              <span class="gb-check">✓</span>{{ ph }}<span v-if="ph === phaseFinaleP(formP.gamme)" class="gb-fin">fin</span>
            </button>
          </div>
          <span class="gamme-hint">Clique les phases réellement effectuées. La dernière phase de la gamme = fin de fabrication.</span>
        </div>
        <label class="gamme-field ht-field">Holding time de stockage par étape (jours)
          <div v-if="phasesHolding.length" class="ht-grid">
            <div v-for="ph in phasesHolding" :key="ph" class="ht-row">
              <span class="ht-ph">{{ ph }}</span>
              <input type="number" step="any" min="0" v-model="formP.holding_times[phaseKeyR(ph)]" placeholder="—" />
              <span class="ht-u">j</span>
            </div>
          </div>
          <span v-else class="gamme-hint">Coche d'abord les phases de la gamme ci-dessus (hors Pesée) pour saisir un temps par étape.</span>
          <span class="gamme-hint">Temps maximal de stockage de l'intermédiaire produit par chaque étape, avant l'étape suivante. La Pesée n'en a pas (gestion des OF, sans produit stocké). Laisse vide pour utiliser le holding time par défaut.</span>
        </label>
        <div class="form-actions">
          <button class="btn" @click="enregistrerP">{{ formP.id ? 'Mettre à jour' : 'Ajouter' }}</button>
          <button v-if="formP.id" class="btn ghost" @click="resetP">Annuler</button>
        </div>
      </div>
      <div class="p-filters">
        <input v-model="rechercheP" type="search" class="p-search" placeholder="Rechercher (code, désignation)…" />
        <select v-model="filtreDonneurP" class="p-filtre">
          <option value="">Tous les donneurs d'ordre</option>
          <option v-for="d in donneurs" :key="d.id" :value="d.id">{{ d.nom }}</option>
        </select>
        <select v-model="filtreFormeP" class="p-filtre">
          <option value="">Toutes les formes</option>
          <option v-for="f in FORMES" :key="f" :value="f">{{ f }}</option>
        </select>
        <select v-model="filtreSiteP" class="p-filtre">
          <option value="">Tous les sites</option>
          <option v-for="s in SITES_FAB" :key="s.k" :value="s.k">{{ s.ic }} {{ s.nom }}</option>
          <option value="__vide">Site non renseigné</option>
        </select>
        <span class="p-count">{{ produitsFiltres.length }} / {{ produits.length }}</span>
      </div>
      <div class="table-scroll">
        <table class="grid">
          <thead>
            <tr>
              <th>Code PF</th><th>Désignation</th><th>Forme</th><th>Site</th><th>Donneur d'ordre</th>
              <th class="right">U/boîte</th><th class="right">Poids (mg)</th><th class="right">Poids lot (kg)</th><th class="right">Taille lot</th><th class="right">PCSU</th>
              <th class="right">Holding time</th>
              <th>API</th>
              <th>Phase finale</th>
              <th class="right">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in produitsFiltres" :key="p.id">
              <td class="mono">{{ p.code_pf }}</td>
              <td>{{ p.designation }}</td>
              <td>{{ p.forme || '—' }}</td>
              <td>
                <span v-if="siteInfo(p.site)" class="site-pastille" :style="{ background: siteInfo(p.site).c + '22', color: siteInfo(p.site).c, borderColor: siteInfo(p.site).c }">
                  <span class="site-ic">{{ siteInfo(p.site).ic }}</span>{{ siteInfo(p.site).nom }}
                </span>
                <span v-else class="site-vide" title="Site non renseigné — à régler pour une classification correcte">—</span>
              </td>
              <td>{{ p.donneurs_ordre ? p.donneurs_ordre.nom : '—' }}</td>
              <td class="right">{{ p.unites_par_boite ?? '—' }}</td>
              <td class="right">{{ p.poids_unitaire_mg ?? '—' }}</td>
              <td class="right">{{ p.poids_lot_kg ?? '—' }}</td>
              <td class="right">{{ p.taille_lot ?? '—' }}</td>
              <td class="right">{{ p.pcsu ?? '—' }}</td>
              <td class="right nowrap">
                <span v-if="p.holding_time_jours != null && p.holding_time_jours !== ''">{{ p.holding_time_jours }} j</span><span v-else>—</span>
                <span v-if="p.holding_times && Object.keys(p.holding_times).length" class="ht-badge" :title="htResume(p.holding_times)">· {{ Object.keys(p.holding_times).length }} ét.</span>
              </td>
              <td><span v-if="Array.isArray(p.apis) && p.apis.length >= 2" class="ht-badge" :title="p.apis.join(', ')">{{ p.apis.length }} API</span><span v-else-if="Array.isArray(p.apis) && p.apis.length === 1" class="gamme-none" :title="p.apis.join(', ')">1</span><span v-else>—</span></td>
              <td><span v-if="phaseFinaleP(p.gamme)" class="gamme-badge">{{ phaseFinaleP(p.gamme) }}</span><span v-else class="gamme-none">non définie</span></td>
              <td class="right nowrap">
                <template v-if="peutEditer">
                  <button class="link" @click="modifierP(p)">Modifier</button>
                  <button v-if="peutSupprimer" class="link danger" @click="desactiverP(p)">Désactiver</button>
                </template>
              </td>
            </tr>
            <tr v-if="!produitsFiltres.length"><td colspan="14" class="empty">Aucun produit ne correspond aux filtres.</td></tr>
          </tbody>
        </table>
      </div>
      </div>
    </section>

    <section v-if="sectionActive === 'superviseurs'" class="card">
      <div class="card-head clickable" @click="ouvert.superviseurs = !ouvert.superviseurs">
        <h2>Vérificateurs</h2>
        <span class="count">{{ supList.length }}</span>
        <span class="chevron">{{ ouvert.superviseurs ? '▾' : '▸' }}</span>
      </div>
      <div v-show="ouvert.superviseurs">
        <div class="sv-add" v-if="peutEditer">
          <input v-model="nouveauSup" placeholder="Nom du vérificateur" @keyup.enter="ajouterSup" />
          <select v-model="nouveauSupPerim" class="sv-perim"><option value="">Périmètre —</option><option v-for="pe in PERIMETRES" :key="pe" :value="pe">{{ pe }}</option></select>
          <button class="btn" @click="ajouterSup">Ajouter</button>
        </div>
        <div v-if="!supList.length" class="empty">Aucun vérificateur.</div>
        <div v-for="sv in supList" :key="sv.id" class="sv-row">
          <template v-if="editSupId === sv.id">
            <input v-model="editSupNom" class="sv-edit" @keyup.enter="renommerSup(sv)" />
            <button class="btn" @click="renommerSup(sv)">OK</button>
            <button class="link" @click="editSupId = null">Annuler</button>
          </template>
          <template v-else>
            <span class="sv-nom">{{ sv.nom }}</span>
            <select v-if="peutEditer" class="sv-perim" :value="sv.perimetre || ''" @change="changerPerimSup(sv, $event.target.value)" title="Périmètre du vérificateur"><option value="">Périmètre —</option><option v-for="pe in PERIMETRES" :key="pe" :value="pe">{{ pe }}</option></select>
            <span v-else-if="sv.perimetre" class="sv-perim-txt">{{ sv.perimetre }}</span>
            <label v-if="peutEditer" class="sv-dispo" title="Disponible pour la répartition automatique des dossiers de lot"><input type="checkbox" :checked="sv.disponible !== false" @change="toggleDispoSup(sv)" /> Dispo répartition</label>
            <template v-if="peutEditer">
              <button class="link" @click="ouvrirEditSup(sv)">Renommer</button>
              <button class="link warn" @click="reinitialiserPin(sv)">Réinit. PIN</button>
              <button v-if="peutSupprimer" class="link danger" @click="supprimerSup(sv)">Supprimer</button>
            </template>
          </template>
        </div>
      </div>
    </section>

    <section v-if="sectionActive === 'postes'" class="card">
      <div class="card-head clickable" @click="ouvert.postes = !ouvert.postes">
        <h2>Postes</h2>
        <span class="count">{{ postesList.length }}</span>
        <span class="chevron">{{ ouvert.postes ? '▾' : '▸' }}</span>
      </div>
      <div v-show="ouvert.postes">
        <div class="sv-add" v-if="peutEditer">
          <input v-model="nouveauPoste" placeholder="Intitulé du poste (ex. Superviseur granulation)" @keyup.enter="ajouterPoste" />
          <select v-model="nouveauPostePerim" class="sv-perim"><option value="">Périmètre —</option><option v-for="pe in PERIMETRES" :key="pe" :value="pe">{{ pe }}</option></select>
          <button class="btn" @click="ajouterPoste">Ajouter</button>
        </div>
        <div v-if="!postesList.length" class="empty">Aucun poste.</div>
        <div v-for="grp in postesParPerim" :key="grp.perim || '—'" class="poste-grp">
          <div class="poste-grp-h"><span>{{ grp.perim || 'Sans périmètre' }}</span><span class="poste-grp-n">{{ grp.items.length }}</span></div>
          <div v-for="po in grp.items" :key="po.id" class="sv-row">
            <template v-if="editPosteId === po.id">
              <input v-model="editPosteNom" class="sv-edit" @keyup.enter="renommerPoste(po)" />
              <button class="btn" @click="renommerPoste(po)">OK</button>
              <button class="link" @click="editPosteId = null">Annuler</button>
            </template>
            <template v-else>
              <span class="sv-nom">{{ po.nom }}</span>
              <select v-if="peutEditer" class="sv-perim" :value="po.perimetre || ''" @change="changerPerimPoste(po, $event.target.value)" title="Périmètre du poste"><option value="">Périmètre —</option><option v-for="pe in PERIMETRES" :key="pe" :value="pe">{{ pe }}</option></select>
              <span v-else-if="po.perimetre" class="sv-perim-txt">{{ po.perimetre }}</span>
              <template v-if="peutEditer">
                <button class="link" @click="ouvrirEditPoste(po)">Renommer</button>
                <button v-if="peutSupprimer" class="link danger" @click="supprimerPoste(po)">Supprimer</button>
              </template>
            </template>
          </div>
        </div>
      </div>
    </section>

    <section v-if="sectionActive === 'causes'" class="card">
      <div class="card-head clickable" @click="ouvert.causes = !ouvert.causes">
        <h2>Causes types (Ishikawa 5M)</h2>
        <span class="count">{{ causesList.length }}</span>
        <span class="chevron">{{ ouvert.causes ? '▾' : '▸' }}</span>
      </div>
      <div v-show="ouvert.causes">
        <div class="ct-grid">
          <div v-for="b in BRANCHES_ISH" :key="b.k" class="ct-card">
            <div class="ct-m">{{ b.nom }}</div>
            <div v-for="c in causesList.filter(x => x.branche === b.k)" :key="c.id" class="ct-row"><span>{{ c.libelle }}</span><button v-if="peutSupprimer" class="ct-del" @click="supprimerCause(c)">×</button></div>
            <input v-if="peutEditer" v-model="nouvelleCause[b.k]" class="ct-input" placeholder="+ cause…" @keyup.enter="ajouterCause(b.k)" />
          </div>
        </div>
      </div>
    </section>

    <section v-if="sectionActive === 'verifCond'" class="card">
      <div class="card-head clickable" @click="ouvert.verifCond = !ouvert.verifCond">
        <h2>Vérificateurs conditionnement</h2>
        <span class="count">{{ condList.length }}</span>
        <span class="chevron">{{ ouvert.verifCond ? '▾' : '▸' }}</span>
      </div>
      <div v-show="ouvert.verifCond">
        <div class="sv-add" v-if="peutEditer">
          <input v-model="nouveauCond" placeholder="Nom du vérificateur conditionnement" @keyup.enter="ajouterCond" />
          <button class="btn" @click="ajouterCond">Ajouter</button>
        </div>
        <div v-if="!condList.length" class="empty">Aucun vérificateur conditionnement.</div>
        <div v-for="v in condList" :key="v.id" class="sv-row">
          <template v-if="editCondId === v.id">
            <input v-model="editCondNom" class="sv-edit" @keyup.enter="renommerCond(v)" />
            <button class="btn" @click="renommerCond(v)">OK</button>
            <button class="link" @click="editCondId = null">Annuler</button>
          </template>
          <template v-else>
            <span class="sv-nom">{{ v.nom }}</span>
            <template v-if="peutEditer">
              <button class="link" @click="ouvrirEditCond(v)">Renommer</button>
              <button v-if="peutSupprimer" class="link danger" @click="supprimerCond(v)">Supprimer</button>
            </template>
          </template>
        </div>
      </div>
    </section>

    <section v-if="sectionActive === 'cadences'" class="card">
      <div class="card-head clickable" @click="ouvert.cadences = !ouvert.cadences">
        <h2>Cadences (équipement × produit)</h2>
        <span class="count">{{ cadList.length }}</span>
        <span class="chevron">{{ ouvert.cadences ? '▾' : '▸' }}</span>
      </div>
      <div v-show="ouvert.cadences">
        <div class="cad-vue-toggle">
          <button type="button" :class="{ on: vueCad === 'matrice' }" @click="vueCad = 'matrice'">▦ Matrice</button>
          <button type="button" :class="{ on: vueCad === 'liste' }" @click="vueCad = 'liste'">☰ Liste</button>
        </div>

        <!-- VUE MATRICE : produits × équipements d'un atelier, cellules éditables -->
        <div v-if="vueCad === 'matrice'" class="cadmat">
          <div class="cadmat-head">
            <select v-model="cadMatAtelier"><option value="">Tous les ateliers</option><option v-for="a in ateliers" :key="a.id" :value="a.id">{{ a.code }} — {{ a.nom }}</option></select>
            <input v-model="cadMatRecherche" placeholder="Rechercher un produit…" class="cadmat-search" />
            <label class="cadmat-tous"><input type="checkbox" v-model="cadMatTous" /> Tous les produits</label>
          </div>
          <p class="cadmat-hint-sm">Tous les équipements sont en colonnes (filtre par atelier si besoin). Chaque case = la cadence (vide = non définie) : tape pour créer/modifier, efface pour supprimer. Unité <b>min/lot</b> = suivi en <b>temps</b> (case = min par lot, production en nb de lots). Bouton <b>⏱ marche</b> = suivi par <b>temps de marche</b> (l'opérateur saisit les <b>minutes de marche</b> ; la cadence sert à afficher l'équivalent quantité).</p>
          <p v-if="!equipsMat.length" class="cadmat-hint">Aucun équipement actif.</p>
          <template v-else>
            <div class="cadmat-scroll">
              <table class="cadmat-table">
                <thead>
                  <tr>
                    <th class="cadmat-corner" rowspan="2">Produit</th>
                    <th v-for="g in ateliersMat" :key="g.atelier.id" class="cadmat-atelier" :colspan="g.equips.length" :title="g.atelier.nom">{{ g.atelier.code }} — {{ g.atelier.nom }}</th>
                  </tr>
                  <tr>
                    <th v-for="e in equipsMat" :key="e.id" class="cadmat-col" :class="{ 'cadmat-sep': equipsMatSep.has(e.id), 'cadmat-temps': uniteEquipMat(e.id) === UNITE_TEMPS, 'cadmat-marche-col': suiviMarche(e.id) }" :title="e.nom">{{ e.code }}<select class="cadmat-unit-sel" :value="uniteEquipMat(e.id)" @change="changerUniteEquip(e.id, $event.target.value)" :disabled="!peutEditer" title="Unité de mesure (sert aussi à convertir le temps de marche en quantité équivalente)"><option v-for="u in unitesPourEquip(e.id)" :key="u" :value="u">{{ u }}</option></select><button type="button" class="cadmat-marche" :class="{ on: suiviMarche(e.id) }" @click.stop="basculerMarche(e.id)" :disabled="!peutEditer" :title="suiviMarche(e.id) ? 'Suivi par temps de marche (minutes) — cliquer pour revenir à la quantité' : 'Suivi par quantité — cliquer pour passer en temps de marche (minutes)'">{{ suiviMarche(e.id) ? '⏱ marche' : 'Qté' }}</button></th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="p in produitsMat" :key="p.id">
                    <td class="cadmat-prod"><span class="cadmat-pcode">{{ p.code_pf }}</span><span class="cadmat-pdes">{{ p.designation }}</span></td>
                    <td v-for="e in equipsMat" :key="e.id" class="cadmat-cell" :class="{ filled: valCadMat(e.id, p.id) !== '', 'cadmat-sep': equipsMatSep.has(e.id) }">
                      <input type="number" step="any" inputmode="decimal" :value="valCadMat(e.id, p.id)" @change="saveCadMat(e.id, p.id, $event.target.value)" :disabled="!peutEditer" class="cadmat-in" />
                    </td>
                  </tr>
                  <tr v-if="!produitsMat.length"><td :colspan="equipsMat.length + 1" class="cadmat-empty">Aucun produit à afficher. {{ cadMatTous ? '' : 'Coche « Tous les produits » pour en ajouter.' }}</td></tr>
                </tbody>
              </table>
            </div>
            <p class="cadmat-count">{{ produitsMat.length }} produit(s) × {{ equipsMat.length }} équipement(s). L'unité de chaque colonne reprend les cadences existantes de l'équipement (défaut : unités/h).</p>
          </template>
        </div>

        <!-- VUE LISTE (existante) -->
        <div v-if="vueCad === 'liste'">
        <div class="cad-form" v-if="peutEditer">
          <select v-model="cadEquip"><option value="">Équipement…</option><option v-for="e in equipements" :key="e.id" :value="e.id">{{ e.code }} — {{ e.nom }}</option></select>
          <input v-model="rechercheProdCad" placeholder="Rechercher produit…" class="cad-prod-search" />
          <select v-model="cadProduit"><option value="">— {{ produitsFiltresCad.length }} produit(s) —</option><option v-for="p in produitsFiltresCad" :key="p.id" :value="p.id">{{ p.code_pf }} — {{ p.designation }}</option></select>
          <select v-model="cadMode"><option value="debit">Débit (unités/h ou kg/h)</option><option value="cycle">Temps écoulé (au poste)</option></select>
          <input v-if="cadMode === 'debit'" id="cad-valeur" type="number" step="any" v-model="cadValeur" placeholder="cadence (ex. 60000)" />
          <select v-if="cadMode === 'debit'" v-model="cadUnite" class="cad-unite-in"><option value="unités/h">unités/h (conditionnement)</option><option value="kg/h">kg/h (fabrication)</option></select>
          <button class="btn" @click="ajouterCad">Enregistrer</button>
        </div>
        <div class="bulk-row" v-if="peutEditer">
          <span class="bulk-lbl">En masse — atelier :</span>
          <select v-model="bulkAtelier"><option value="">Choisir…</option><option v-for="a in ateliers" :key="a.id" :value="a.id">{{ a.code }} — {{ a.nom }}</option></select>
          <button class="btn-sm" @click="passerAtelierTempsEcoule">Tout passer en temps écoulé</button>
          <span v-if="bulkMsg" class="bulk-msg">{{ bulkMsg }}</span>
        </div>
        <div class="cadfill" v-if="peutEditer">
          <div class="cadfill-row">
            <span class="cadfill-lbl">Remplissage manuel — produits sans cadence pour :</span>
            <select v-model="filtreCadEquip"><option value="">Choisir un équipement…</option><option v-for="e in equipements" :key="e.id" :value="e.id">{{ e.code }} — {{ e.nom }}</option></select>
          </div>
          <div v-if="filtreCadEquip" class="cadfill-body">
            <p v-if="!produitsSansCadence.length" class="cadfill-ok">✓ Tous les produits actifs ont déjà une cadence sur cet équipement.</p>
            <template v-else>
              <p class="cadfill-count">{{ produitsSansCadence.length }} produit(s) sans cadence — clique pour pré-remplir le formulaire ci-dessus :</p>
              <div class="cadfill-chips">
                <button v-for="pr in produitsSansCadence" :key="pr.id" class="cadfill-chip" @click="prefillCad(pr)" :title="pr.designation">{{ pr.code_pf }}</button>
              </div>
            </template>
          </div>
        </div>
        <div v-if="!cadList.length" class="empty">Aucune cadence définie.</div>
        <div class="cad-scroll" v-else>
          <table class="ref-table">
            <thead><tr><th>Équipement</th><th>Produit</th><th class="right">Cadence</th><th>Unité</th><th></th></tr></thead>
            <tbody>
              <tr v-for="c in cadList" :key="c.id">
                <td>{{ c.equipements ? c.equipements.code : '—' }}</td>
                <td>{{ c.produits ? (c.produits.code_pf + ' — ' + c.produits.designation) : '—' }}</td>
                <template v-if="editCadId === c.id">
                  <td class="right"><input v-if="editCadMode === 'debit'" type="number" step="any" v-model="editCadValeur" class="cad-edit-in" /><span v-else class="muted-sm">—</span></td>
                  <td><select v-model="editCadMode" class="cad-edit-sel"><option value="debit">Débit</option><option value="cycle">Temps écoulé</option></select><select v-if="editCadMode === 'debit'" v-model="editCadUnite" class="cad-edit-in2"><option value="unités/h">unités/h</option><option value="kg/h">kg/h</option></select></td>
                  <td class="right nowrap"><button class="link" @click="enregistrerCad(c)">OK</button> <button class="link" @click="editCadId = null">Annuler</button></td>
                </template>
                <template v-else>
                  <td class="right strong">{{ c.cadence_nominale != null ? Number(c.cadence_nominale).toLocaleString('fr-FR') : '—' }}</td>
                  <td>{{ c.unite_cadence }}</td>
                  <td class="right nowrap"><button v-if="peutEditer" class="link" @click="ouvrirEditCad(c)">Modifier</button> <button v-if="peutSupprimer" class="link danger" @click="supprimerCad(c)">Supprimer</button></td>
                </template>
              </tr>
            </tbody>
          </table>
        </div>
        </div>
      </div>
    </section>

    <!-- CONFIG PESEE -->
    <section v-if="sectionActive === 'peseeConfig'" class="card">
      <div class="card-head clickable" @click="ouvert.peseeConfig = !ouvert.peseeConfig">
        <h2>Configuration pesée par produit</h2>
        <span class="count">{{ peseeConfigs.length }}</span>
        <span class="chevron">{{ ouvert.peseeConfig ? '▾' : '▸' }}</span>
      </div>
      <div v-show="ouvert.peseeConfig">
        <p style="color:#64748b;font-size:13px;margin:10px 0">Pour chaque produit : nombre de fractions, excipient, et une ou <b>plusieurs API</b> (chacune avec sa méthode et sa quantité théorique <b>du lot complet</b>, en kg). Le calcul de pesée divise par le nombre de fractions.</p>
        <div class="form-grid" v-if="peutEditer">
          <label>Produit <span v-if="pcRecherche" style="color:#94a3b8">({{ pcProduitsFiltres.length }})</span>
            <input v-model="pcRecherche" type="search" class="pc-search" placeholder="Rechercher…" />
            <select v-model="pcProduit"><option value="">— Choisir —</option><option v-for="p in pcProduitsFiltres" :key="p.id" :value="String(p.id)">{{ p.code_pf }} — {{ p.designation }}</option></select>
          </label>
          <label>Désignation excipient<input v-model="pcDesignExc" type="text" placeholder="ex. Lactose" /></label>
          <label>Qté théo. excip. — lot (kg)<input v-model.number="pcTheoExc" type="number" min="0" step="any" /></label>
          <label>Nb fractions<input v-model.number="pcNbFrac" type="number" min="1" step="1" /></label>
          <label class="pc-chk"><input type="checkbox" v-model="pcAjustExc" /> Ajustage excipient (compenser la correction API)</label>
        </div>
        <div v-if="peutEditer" class="pc-apis">
          <div class="pc-apis-head">Principes actifs (API)</div>
          <div class="pc-api-row" v-for="(a, i) in pcApis" :key="i">
            <input v-model="a.nom" type="text" placeholder="Nom API" class="pc-i pc-nom" />
            <select v-model="a.methode" class="pc-i">
              <option value="standard">Standard</option><option value="cycladol">Cycladol</option><option value="perso">Personnalisé</option><option value="direct">Sans calcul</option>
            </select>
            <input v-if="a.methode === 'cycladol' || a.methode === 'perso'" v-model.number="a.conversion" type="number" step="any" placeholder="100 % =" class="pc-i pc-conv" />
            <input v-model.number="a.theo_api" type="number" step="any" placeholder="Qté théo. lot (kg)" class="pc-i" />
            <button v-if="pcApis.length > 1" class="link danger pc-rm" @click="pcRemoveAPI(i)">✕</button>
          </div>
          <button class="btn ghost" style="margin-top:8px" @click="pcAddAPI">+ Ajouter une API</button>
        </div>
        <div v-if="peutEditer" class="form-actions" style="margin-top:12px">
          <button class="btn" @click="enregistrerPC">{{ pcEditId ? 'Mettre à jour' : 'Ajouter' }}</button>
          <button v-if="pcEditId" class="btn ghost" @click="resetPC">Annuler</button>
        </div>
        <div v-if="!peseeConfigs.length" class="empty">Aucune configuration.</div>
        <div class="table-scroll" v-else>
          <table class="grid">
            <thead><tr><th>Produit</th><th>API (méthode, qté lot)</th><th class="right">Théo excip.</th><th class="right">Fractions</th><th class="right">Actions</th></tr></thead>
            <tbody>
              <tr v-for="c in peseeConfigs" :key="c.id">
                <td>{{ libellePC(c.produit_id) }}</td>
                <td>{{ resumeApis(c) }}</td>
                <td class="right">{{ c.theo_excipient != null ? c.theo_excipient : '—' }}</td>
                <td class="right">{{ c.nb_fractions || 1 }}</td>
                <td class="right nowrap">
                  <template v-if="peutEditer">
                    <button class="link" @click="editerPC(c)">Modifier</button>
                    <button v-if="peutSupprimer" class="link danger" @click="supprimerPC(c)">Supprimer</button>
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- SITES DE FABRICATION -->
    <section v-if="sectionActive === 'sites'" class="card">
      <h2 class="section-title">🏗️ Sites de fabrication</h2>
      <p class="section-desc">Référentiel partagé. Chaque produit référence un site par son code (modifiable dans Produits). Les boutons de filtre Site, les pastilles produits et les KPI de Production par atelier s'appuient sur cette liste.</p>
      <p v-if="erreurSite" class="alert">{{ erreurSite }}</p>
      <div class="site-edit-bar">
        <input v-model="formSite.k" placeholder="Code (ex. seche, cephalosporine)" class="site-inp site-inp-k" :disabled="formSite.isEdit && formSite.orig === formSite.k" />
        <input v-model="formSite.nom" placeholder="Nom affiché (ex. Céphalosporines)" class="site-inp site-inp-nom" />
        <input v-model="formSite.ic" placeholder="Icône (emoji)" class="site-inp site-inp-ic" maxlength="4" />
        <input v-model="formSite.c" type="color" class="site-inp site-inp-c" title="Couleur" />
        <input v-model.number="formSite.ordre" type="number" class="site-inp site-inp-ord" min="1" max="999" title="Ordre d'affichage" />
        <button type="button" class="btn-prim" @click="sauverSite">{{ formSite.isEdit ? 'Enregistrer' : 'Ajouter' }}</button>
        <button v-if="formSite.isEdit" type="button" class="btn-sec" @click="resetFormSite">Annuler</button>
      </div>
      <div class="table-wrap">
        <table class="ref-table">
          <thead>
            <tr><th>Ordre</th><th>Icône</th><th>Code</th><th>Nom</th><th>Couleur</th><th>Aperçu</th><th class="th-act">Actions</th></tr>
          </thead>
          <tbody>
            <tr v-for="s in SITES_FAB" :key="s.k">
              <td>{{ s.ordre }}</td>
              <td style="font-size:18px">{{ s.ic || '—' }}</td>
              <td><code>{{ s.k }}</code></td>
              <td>{{ s.nom }}</td>
              <td><span class="site-color-swatch" :style="{ background: s.c }" />{{ s.c }}</td>
              <td><span class="site-pastille-preview" :style="{ background: s.c + '22', color: s.c, borderColor: s.c }">{{ s.ic }} {{ s.nom }}</span></td>
              <td class="th-act">
                <button type="button" class="btn-sec" @click="editerSite(s)">Modifier</button>
                <button type="button" class="btn-danger" @click="supprimerSite(s)">Supprimer</button>
              </td>
            </tr>
            <tr v-if="!SITES_FAB.length"><td colspan="7" class="ref-empty">Aucun site défini.</td></tr>
          </tbody>
        </table>
      </div>
      <p class="section-desc" style="margin-top:12px;font-size:11px">
        ⚠️ Pour les nouveaux sites (autres que sèche/semi/hormonal/otc), la détection automatique du site par forme/code/désignation n'est pas câblée — tu dois affecter le site <b>manuellement</b> dans la fiche Produit pour que les filtres les reconnaissent.
      </p>
    </section>
  </div>
</template>

<style scoped>
.ref-page { color: #1b2733; }

.alert { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; padding: 7px 11px; border-radius: 8px; font-size: 13px; margin: 0 0 10px; }

.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 11px 13px; margin-bottom: 12px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.card-head { display: flex; align-items: center; gap: 9px; margin-bottom: 9px; }
.card-head h2 { margin: 0; font-size: 14px; }
.count { background: #f1f5f9; color: #475569; font-size: 12px; font-weight: 600; padding: 2px 9px; border-radius: 999px; }

.form-grid { display: grid; gap: 8px 10px; align-items: end; padding: 9px 11px; background: #f8fafc; border: 1px solid #eef2f6; border-radius: 10px; margin-bottom: 10px; }
.do-grid { grid-template-columns: 1fr 2fr 1.4fr auto; }
.p-grid { grid-template-columns: repeat(4, 1fr) auto; }
.a-grid { grid-template-columns: 1fr 2.4fr auto; }
.e-grid { grid-template-columns: 1fr 1.8fr 1.6fr 1fr auto; }
.form-grid label { display: flex; flex-direction: column; font-size: 11px; font-weight: 600; color: #475569; gap: 3px; min-width: 0; }
.form-grid input, .form-grid select { font-size: 14px; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #1b2733; font-weight: 400; }
.form-grid input:focus, .form-grid select:focus { outline: 2px solid #0f766e; outline-offset: 0; border-color: #0f766e; }
.form-grid label.chk-hormonal { flex-direction: row; align-items: center; gap: 7px; font-size: 13px; }
.form-grid label.chk-hormonal input { width: 16px; height: 16px; accent-color: #0d9488; padding: 0; }
.form-grid label.site-pick > span:first-child { font-size: 12px; font-weight: 700; color: #475569; margin-bottom: 3px; }
.form-grid label.site-pick .site-sel { font-size: 13px; font-weight: 650; padding: 7px 10px; border-radius: 9px; border: 1.5px solid #cbd5e1; cursor: pointer; }
.form-grid label.site-pick .site-sel.site-seche { border-color: #0d9488; color: #0f766e; background: #f0fdfa; }
.form-grid label.site-pick .site-sel.site-semi { border-color: #f59e0b; color: #92400e; background: #fffbeb; }
.form-grid label.site-pick .site-sel.site-hormonal { border-color: #8b5cf6; color: #6d28d9; background: #faf5ff; }
.form-grid label.site-pick .site-sel.site-otc { border-color: #0ea5e9; color: #075985; background: #f0f9ff; }
.form-grid label.site-pick .site-sel.site-none { border-style: dashed; color: #94a3b8; background: #fafbfc; }
.site-pastille { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; font-weight: 700; padding: 3px 9px; border-radius: 10px; border: 1px solid; white-space: nowrap; }
.site-pastille .site-ic { font-size: 12px; line-height: 1; }
.site-vide { color: #cbd5e1; font-weight: 700; }
.form-actions { display: flex; gap: 8px; align-items: end; }

.btn { background: #0f766e; color: #fff; border: 0; padding: 6px 13px; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer; white-space: nowrap; }
/* Ce bouton était sans style : rendu par défaut du navigateur au milieu d'une page stylée. */
.btn-sm { background: #fff; color: #0f766e; border: 1px solid #99f6e4; padding: 4px 11px; border-radius: 7px; font: inherit; font-size: 12px; font-weight: 700; cursor: pointer; white-space: nowrap; }
.btn-sm:hover { background: #f0fdfa; border-color: #0f766e; }
.btn:hover { background: #0c5f59; }
.btn.ghost { background: #fff; color: #475569; border: 1px solid #cbd5e1; }
.btn.ghost:hover { background: #f8fafc; }

.table-scroll { overflow-x: auto; }
table.grid { width: 100%; border-collapse: collapse; font-size: 12.5px; }
table.grid th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .02em; color: #64748b; padding: 5px 7px; border-bottom: 2px solid #e2e8f0; white-space: nowrap; }
table.grid td { padding: 3px 7px; border-bottom: 1px solid #eef2f6; }
table.grid tr:hover td { background: #f8fafc; }
.right { text-align: right; }
.nowrap { white-space: nowrap; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 600; }
.empty { color: #94a3b8; text-align: center; padding: 10px; font-style: italic; font-size: 12px; }

button.link { background: none; border: 0; color: #0f766e; font-size: 13px; font-weight: 600; cursor: pointer; padding: 2px 6px; }
button.link:hover { text-decoration: underline; }
button.link.danger { color: #b91c1c; }

@media (max-width: 820px) {
  .do-grid, .p-grid, .a-grid, .e-grid { grid-template-columns: 1fr 1fr; }
  .form-actions { grid-column: 1 / -1; }
}
.card-head.clickable { cursor: pointer; user-select: none; }
.card-head.clickable:hover h2 { color: #0f766e; }
.chevron { margin-left: auto; font-size: 14px; color: #64748b; padding-left: 8px; }
.p-filters { display: flex; gap: 7px; align-items: center; flex-wrap: wrap; margin-bottom: 7px; }
.p-search { font-size: 12px; padding: 5px 9px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #1b2733; min-width: 240px; }
.p-search:focus { outline: 2px solid #0f766e; border-color: #0f766e; }
.p-filtre { font-size: 12px; padding: 5px 9px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #1b2733; }
.p-count { font-size: 12px; font-weight: 600; color: #475569; background: #f1f5f9; padding: 4px 10px; border-radius: 999px; margin-left: auto; }
/* L'aide au calcul tient sur la LIGNE DU LIBELLÉ : sans quoi elle ajoute une ligne sous le
   champ et désaligne toute la rangée du formulaire. */
.pl-lab { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; min-width: 0; }
.pl-calc { font-size: 10px; font-weight: 600; color: #94a3b8; white-space: nowrap; }
.pl-apply { border: 0; background: none; padding: 0; font: inherit; font-size: 10px; font-weight: 800; color: #0f766e; cursor: pointer; text-decoration: underline; white-space: nowrap; }
.gamme-field { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 3px; }
.gamme-cap { font-size: 11px; font-weight: 600; color: #475569; }
.gamme-btns { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 3px; }
.gamme-btn { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 600; color: #475569; background: #f1f5f9; border: 1.5px solid #e2e8f0; border-radius: 999px; padding: 7px 14px; cursor: pointer; transition: background .13s, border-color .13s, color .13s; }
.gamme-btn:hover { border-color: #14b8a6; color: #0f766e; }
.gamme-btn .gb-check { display: none; font-weight: 800; font-size: 11px; }
.gamme-btn.on { background: #0f766e; border-color: #0f766e; color: #fff; }
.gamme-btn.on:hover { background: #0e6b63; color: #fff; }
.gamme-btn.on .gb-check { display: inline; }
.gamme-btn .gb-fin { font-size: 9px; font-weight: 800; text-transform: uppercase; letter-spacing: .04em; background: rgba(255, 255, 255, .22); color: #fff; padding: 1px 6px; border-radius: 999px; margin-left: 2px; }
.gamme-btn.on.fin { background: #0b5d57; border-color: #0b5d57; }
.gamme-chk { display: inline-flex; align-items: center; gap: 5px; font-weight: 400; font-size: 12px; color: #334155; }
.gamme-chk input { width: auto; margin: 0; }
.gamme-hint { display: block; font-size: 11px; color: #94a3b8; margin-top: 5px; }
.ht-field { margin-top: 2px; }
.ht-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 6px 14px; margin-top: 4px; }
.ht-row { display: flex; align-items: center; gap: 8px; }
.ht-ph { flex: 1; font-size: 12px; color: #334155; }
.ht-row input { width: 80px; }
.ht-u { font-size: 12px; color: #64748b; }
.ht-badge { font-size: 10.5px; color: #0e7490; font-weight: 700; margin-left: 4px; cursor: help; }
.gamme-badge { background: #ccfbf1; color: #0f766e; font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.gamme-none { color: #cbd5e1; font-size: 12px; }
.sv-add { display: flex; gap: 8px; margin-bottom: 9px; }
.sv-add input, .sv-edit { font-size: 14px; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #1b2733; }
.sv-add input { flex: 1; }
.sv-add input:focus, .sv-edit:focus { outline: 2px solid #0f766e; border-color: #0f766e; }
.sv-row { display: flex; align-items: center; gap: 8px; padding: 4px 0; border-bottom: 1px solid #eef2f6; }
.sv-nom { flex: 1; font-size: 14px; font-weight: 600; color: #1b2733; }
.sv-perim { font-size: 12.5px; padding: 5px 8px; border: 1px solid #cbd5e1; border-radius: 7px; background: #fff; color: #1b2733; font-weight: 600; max-width: 240px; }
.sv-perim:focus { outline: 2px solid #0f766e; border-color: #0f766e; }
.sv-perim-txt { font-size: 12px; color: #6d28d9; font-weight: 700; background: #f5f3ff; border: 1px solid #e9d5ff; border-radius: 7px; padding: 3px 9px; }
.poste-grp { margin-top: 12px; }
.poste-grp:first-of-type { margin-top: 6px; }
.poste-grp-h { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: .04em; color: #6d28d9; background: #f5f3ff; border: 1px solid #e9d5ff; border-radius: 8px; padding: 6px 11px; margin-bottom: 6px; }
.poste-grp-n { margin-left: auto; font-size: 11px; font-weight: 700; color: #7c3aed; background: #fff; border: 1px solid #e9d5ff; border-radius: 999px; padding: 1px 9px; }
.cad-form { display: flex; flex-wrap: wrap; gap: 7px; margin-bottom: 9px; align-items: center; }
.cad-form select, .cad-form input { font-size: 14px; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; }
.cad-form select { max-width: 250px; }
.cad-prod-search { font-size: 14px; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; max-width: 200px; }
.bulk-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 4px 0 16px; padding: 10px 12px; background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 8px; }
.bulk-lbl { font-weight: 600; color: #0f766e; font-size: 13px; }
.bulk-row select { font-size: 14px; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; max-width: 220px; }
.bulk-msg { font-size: 13px; color: #0f766e; font-weight: 600; }
.cadfill { margin: 0 0 16px; padding: 12px 14px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; }
.cadfill-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.cadfill-lbl { font-weight: 600; color: #334155; font-size: 13px; }
.cadfill-row select { font-size: 14px; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; max-width: 260px; }
.cadfill-body { margin-top: 10px; }
.cadfill-ok { font-size: 13px; color: #047857; font-weight: 600; margin: 0; }
.cadfill-count { font-size: 12.5px; color: #64748b; margin: 0 0 8px; }
.cadfill-chips { display: flex; flex-wrap: wrap; gap: 6px; max-height: 160px; overflow-y: auto; padding: 2px; }
.cadfill-chip { font-family: ui-monospace, monospace; font-size: 12px; font-weight: 700; color: #0f766e; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 7px; padding: 4px 9px; cursor: pointer; }
.cadfill-chip:hover { background: #0f766e; color: #fff; }
.cad-unite-in { width: 90px; }
.cad-scroll { overflow-x: auto; }
/* --- Vue matrice des cadences --- */
.cad-vue-toggle { display: inline-flex; gap: 0; margin: 8px 0 14px; border: 1px solid #cbd5e1; border-radius: 9px; overflow: hidden; }
.cad-vue-toggle button { border: 0; background: #fff; color: #475569; font-size: 13px; font-weight: 700; padding: 7px 16px; cursor: pointer; }
.cad-vue-toggle button + button { border-left: 1px solid #cbd5e1; }
.cad-vue-toggle button.on { background: #0f766e; color: #fff; }
.cadmat-head { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 12px; }
.cadmat-head select, .cadmat-search { font-size: 14px; padding: 8px 11px; border: 1px solid #cbd5e1; border-radius: 8px; }
.cadmat-search { min-width: 220px; }
.cadmat-tous { font-size: 13px; color: #475569; display: inline-flex; align-items: center; gap: 6px; }
.cadmat-hint { color: #64748b; font-size: 13px; line-height: 1.6; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; }
.cadmat-hint-sm { color: #94a3b8; font-size: 12px; line-height: 1.6; margin: 0 2px 10px; }
.cadmat-scroll { overflow: auto; max-height: 66vh; border: 1px solid #e2e8f0; border-radius: 10px; }
.cadmat-table { border-collapse: separate; border-spacing: 0; font-size: 13px; }
.cadmat-table th, .cadmat-table td { border-bottom: 1px solid #eef2f6; border-right: 1px solid #eef2f6; }
.cadmat-corner { position: sticky; left: 0; top: 0; z-index: 4; background: #0f766e; color: #fff; text-align: left; font-weight: 700; padding: 9px 12px; min-width: 230px; }
.cadmat-atelier { position: sticky; top: 0; z-index: 3; height: 32px; box-sizing: border-box; background: #0f766e; color: #fff; font-size: 12px; font-weight: 700; text-align: center; padding: 6px 10px; white-space: nowrap; border-right: 2px solid #fff; }
.cadmat-col { position: sticky; top: 32px; z-index: 2; background: #f1f5f9; color: #334155; font-weight: 700; text-align: center; padding: 7px 10px; min-width: 96px; white-space: nowrap; }
.cadmat-unit { font-size: 10px; font-weight: 500; color: #94a3b8; margin-top: 2px; }
.cadmat-unit-sel { display: block; margin: 3px auto 0; font-size: 11px; font-weight: 600; color: #0f766e; background: #fff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 2px 4px; max-width: 92px; cursor: pointer; }
.cadmat-unit-sel:hover:not(:disabled) { border-color: #0f766e; }
.cadmat-unit-sel:disabled { color: #94a3b8; background: transparent; border-color: transparent; cursor: default; -webkit-appearance: none; appearance: none; text-align: center; }
.cadmat-col.cadmat-sep, .cadmat-cell.cadmat-sep { border-left: 2px solid #99f6e4; }
.cadmat-col.cadmat-temps { background: #eef2ff; }
.cadmat-col.cadmat-temps .cadmat-unit-sel { color: #4338ca; border-color: #c7d2fe; }
.cadmat-col.cadmat-marche-col { background: #fff7ed; }
.cadmat-marche { display: block; margin: 3px auto 0; font-size: 10px; font-weight: 700; color: #64748b; background: #fff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 2px 6px; cursor: pointer; }
.cadmat-marche:hover:not(:disabled) { border-color: #ea580c; color: #c2410c; }
.cadmat-marche.on { background: #ea580c; color: #fff; border-color: #ea580c; }
.cadmat-prod { position: sticky; left: 0; z-index: 1; background: #fff; padding: 6px 12px; min-width: 230px; }
.cadmat-pcode { font-family: ui-monospace, monospace; font-weight: 700; color: #0f766e; display: block; }
.cadmat-pdes { font-size: 11px; color: #64748b; display: block; max-width: 230px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cadmat-cell { padding: 3px 4px; text-align: center; }
.cadmat-cell.filled { background: #f0fdfa; }
.cadmat-in { width: 84px; padding: 6px 7px; border: 1px solid transparent; border-radius: 6px; font-size: 13px; text-align: right; background: transparent; }
.cadmat-in:hover:not(:disabled) { border-color: #cbd5e1; background: #fff; }
.cadmat-in:focus { border-color: #0f766e; background: #fff; outline: none; box-shadow: 0 0 0 2px rgba(15,118,110,.15); }
.cadmat-in:disabled { color: #334155; }
.cadmat-empty { padding: 20px; text-align: center; color: #94a3b8; }
.cadmat-count { font-size: 12px; color: #94a3b8; margin: 8px 2px 0; }
.ref-table { width: 100%; border-collapse: collapse; font-size: 14px; }
.ref-table th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .02em; color: #64748b; padding: 5px 7px; border-bottom: 2px solid #e2e8f0; white-space: nowrap; }
.ref-table td { padding: 3px 7px; border-bottom: 1px solid #eef2f6; }
.ref-table .right { text-align: right; }
.ref-table .strong { font-weight: 700; }
.ref-table .nowrap { white-space: nowrap; }
.site-edit-bar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px; margin: 10px 0; }
.site-inp { font: inherit; padding: 6px 10px; border: 1px solid #cbd5e1; border-radius: 6px; background: #fff; font-size: 13px; }
.site-inp-k { width: 190px; font-family: 'Fira Code', ui-monospace, monospace; }
.site-inp-nom { flex: 1; min-width: 220px; }
.site-inp-ic { width: 70px; text-align: center; font-size: 18px; }
.site-inp-c { width: 50px; height: 34px; padding: 2px; cursor: pointer; }
.site-inp-ord { width: 70px; }
.site-color-swatch { display: inline-block; width: 16px; height: 16px; border-radius: 3px; vertical-align: middle; margin-right: 6px; border: 1px solid #cbd5e1; }
.site-pastille-preview { display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border: 1.5px solid; border-radius: 999px; font-size: 12px; font-weight: 700; }
.btn-prim { font: inherit; padding: 6px 14px; border: 0; border-radius: 6px; background: #0f766e; color: #fff; font-weight: 700; cursor: pointer; }
.btn-prim:hover { background: #0d5f58; }
.btn-sec { font: inherit; padding: 5px 11px; border: 1px solid #cbd5e1; border-radius: 6px; background: #fff; color: #334155; font-size: 12px; cursor: pointer; margin-right: 4px; }
.btn-sec:hover { background: #f1f5f9; }
.btn-danger { font: inherit; padding: 5px 11px; border: 1px solid #fecaca; border-radius: 6px; background: #fff; color: #b91c1c; font-size: 12px; cursor: pointer; }
.btn-danger:hover { background: #fee2e2; }
.cad-edit-in { width: 90px; font-size: 13px; padding: 5px 8px; border: 1px solid #cbd5e1; border-radius: 6px; }
.cad-edit-in2 { width: 78px; font-size: 13px; padding: 5px 8px; border: 1px solid #cbd5e1; border-radius: 6px; margin-left: 4px; }
.cad-edit-sel { font-size: 13px; padding: 5px 8px; border: 1px solid #cbd5e1; border-radius: 6px; }
.muted-sm { color: #94a3b8; }
.ref-hub { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 14px; margin-top: 6px; }
.ref-hub-card { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 18px; background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; cursor: pointer; transition: all .15s; text-align: left; }
.ref-hub-card:hover { border-color: #5B9BD5; box-shadow: 0 4px 14px rgba(43,74,133,.1); transform: translateY(-2px); }
.rh-ic { font-size: 26px; }
.rh-lbl { font-size: 14px; font-weight: 700; color: #1b2733; }
.rh-n { font-size: 12px; font-weight: 700; color: #5B9BD5; background: #eff6ff; padding: 2px 10px; border-radius: 10px; }
.ref-back { background: #f1f5f9; border: 1px solid #e2e8f0; color: #475569; padding: 8px 14px; border-radius: 10px; cursor: pointer; font-size: 13px; font-weight: 600; margin-bottom: 14px; }
.ref-back:hover { background: #e2e8f0; }
.link.warn { color: #b45309; }
.sv-dispo { font-size: 11.5px; color: #475569; font-weight: 600; display: inline-flex; align-items: center; gap: 5px; cursor: pointer; margin-left: auto; background: #faf5ff; border: 1px solid #e9d5ff; border-radius: 7px; padding: 3px 9px; }
.ct-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; margin-top: 12px; }
.ct-card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px; }
.ct-m { font-size: 12px; font-weight: 800; color: #4338ca; margin-bottom: 8px; }
.ct-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 12.5px; color: #475569; padding: 3px 0; }
.ct-del { border: 0; background: transparent; color: #dc2626; cursor: pointer; font-size: 14px; padding: 0 2px; line-height: 1; }
.ct-input { width: 100%; box-sizing: border-box; margin-top: 8px; padding: 6px 9px; border: 1px solid #cbd5e1; border-radius: 7px; font: inherit; font-size: 12px; }
.pc-search { width: 100%; box-sizing: border-box; padding: 6px 9px; border: 1px solid #cbd5e1; border-radius: 7px; font: inherit; font-size: 12px; margin-bottom: 2px; }
.pc-apis { background: #f8fafc; border: 1px solid #eef2f6; border-radius: 10px; padding: 11px; margin-top: 8px; }
.pc-apis-head { font-size: 12px; font-weight: 700; color: #4338ca; margin-bottom: 8px; }
.pc-api-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 7px; }
.pc-i { padding: 7px 9px; border: 1px solid #cbd5e1; border-radius: 7px; font: inherit; font-size: 13px; }
.pc-nom { flex: 1; min-width: 130px; }
.pc-conv { width: 90px; }
.pc-rm { border: 0; background: transparent; cursor: pointer; }
.pc-chk { flex-direction: row !important; align-items: center; gap: 7px !important; font-size: 12.5px; }
.pc-chk input { width: auto; }
</style>
