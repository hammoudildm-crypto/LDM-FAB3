<script setup>
import { ref, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import { useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import { getEquipements, getAteliers } from '../referentiels'

const router = useRouter()
const num = (v, d = 0) => { const n = Number(v); return isFinite(n) ? n : d }
async function fetchAllPaged(make) { const page = 1000; let from = 0, all = []; while (true) { const { data, error } = await make().range(from, from + page - 1); if (error || !data || !data.length) break; all = all.concat(data); if (data.length < page) break; from += page } return all }

// Arrêts (même modèle que Suivi TRS) : planifié (organisationnel) vs subi.
const MOTIFS = [
  ['format', 'arret_format_min', 'plan'], ['vdlg', 'arret_vdlg_min', 'plan'], ['vdlp', 'arret_vdlp_min', 'plan'],
  ['nettoyage', 'arret_nettoyage_min', 'plan'], ['maintenance', 'arret_maintenance_min', 'plan'],
  ['panne', 'arret_panne_min', 'subi'], ['attente', 'arret_attente_min', 'subi'],
  ['reglage', 'arret_reglage_min', 'subi'], ['autre', 'arret_autre_min', 'subi']
]
const CLES_PLAN = MOTIFS.filter(m => m[2] === 'plan').map(m => m[1])

const STATUTS = {
  en_service: { label: 'En service', c: '#15803d', bg: '#dcfce7' },
  arret: { label: "À l'arrêt", c: '#475569', bg: '#f1f5f9' },
  maintenance: { label: 'En maintenance', c: '#b45309', bg: '#fef3c7' },
  qualification: { label: 'En qualification', c: '#1d4ed8', bg: '#dbeafe' },
  reforme: { label: 'Réformé', c: '#b91c1c', bg: '#fee2e2' }
}
const statutMeta = (s) => STATUTS[s] || STATUTS.en_service

const chargement = ref(true)
const annee = ref(new Date().getFullYear())
const equipements = ref([])
const ateliers = ref([])
const cadences = ref([])
const postes = ref([])

async function charger() {
  chargement.value = true
  const cols = 'equipement_id, produit_id, temps_ouverture_min, production_realisee, rebuts, arret_format_min, arret_vdlg_min, arret_vdlp_min, arret_nettoyage_min, arret_maintenance_min, arret_panne_min, arret_attente_min, arret_reglage_min, arret_autre_min'
  const [re, ra, rc, rt] = await Promise.all([
    getEquipements(),
    getAteliers(),
    fetchAllPaged(() => supabase.from('cadences_produit').select('equipement_id, produit_id, cadence_nominale, mode')),
    fetchAllPaged(() => supabase.from('trs_postes').select(cols).eq('actif', true).gte('date', annee.value + '-01-01').lte('date', annee.value + '-12-31'))
  ])
  equipements.value = re || []
  ateliers.value = ra || []
  cadences.value = rc || []
  postes.value = rt || []
  chargement.value = false
}
onMounted(charger)

const ateliersById = computed(() => { const m = {}; for (const a of ateliers.value) m[a.id] = a; return m })
const atelierNom = (id) => { const a = ateliersById.value[id]; return a ? (a.nom || a.code) : '' }
// Ordre de procédé (flux de fabrication) pour classer les ateliers plutôt que par ordre alphabétique
const _norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
const PROC_ORDRE = [
  ['pesee', 'pesage', 'dispensing', 'repartition', 'centrale de pes'],      // 1 Pesée
  ['granulation', 'granul'],                                                 // 2 Granulation
  ['sechage', 'sechoir', "lit d'air", 'lit d air'],                          // 3 Séchage
  ['melange', 'tamisage', 'mixing', 'homogen'],                              // 4 Mélange / Tamisage
  ['compression', 'comprime', 'tablet'],                                     // 5 Compression
  ['gelule', 'remplissage gelule', 'gelulage', 'capsul', 'encapsul'],        // 6 Gélules
  ['pelliculage', 'enrobage', 'drage', 'coating'],                           // 7 Pelliculage / Enrobage
  ['fabrication', 'creme', 'pommade', 'liquide', 'sirop', 'gel '],           // 8 Fabrication semi-solides / liquides
  ['remplissage', 'tube', 'filling'],                                        // 9 Remplissage
  ['conditionnement', 'blister', 'etui', 'encartonn', 'mise en boite', 'suremball', 'fardel', 'palett', 'primaire', 'secondaire'] // 10 Conditionnement
]
function rangAtelier(nom) {
  const a = ateliers.value.find(x => String(x.nom || x.code) === String(nom))
  if (a && a.ordre != null && a.ordre !== '' && isFinite(Number(a.ordre))) return Number(a.ordre)  // ordre explicite si défini
  const n = _norm(nom)
  for (let i = 0; i < PROC_ORDRE.length; i++) if (PROC_ORDRE[i].some(k => n.includes(k))) return 100 + i
  return 999  // atelier non reconnu -> en fin de liste
}
const objectifDe = (e) => { const o = num(e && e.objectif_trs, 0); return o > 0 ? o : 0.75 }

function cadenceDe(eq, pr) {
  const c = cadences.value.find(c => c.equipement_id === eq && c.produit_id === pr)
  if (!c || c.cadence_nominale == null) return { value: 0, mode: 'debit' }
  const v = Number(c.cadence_nominale)
  if (c.mode === 'temps') return { value: v > 0 ? 60 / v : 0, mode: 'debit' }
  return { value: v, mode: c.mode || 'debit' }
}

// TRS année en cours par équipement (même math que Suivi TRS).
const trsByEquip = computed(() => {
  const m = {}
  for (const s of postes.value) {
    const id = s.equipement_id
    if (!m[id]) m[id] = { ouverture: 0, fonct: 0, theo: 0, prodPerf: 0, ecoule: 0, fonctPerf: 0, prodQual: 0, rebutsQual: 0, arrPlan: 0, nb: 0 }
    const a = m[id], to = num(s.temps_ouverture_min)
    let arr = 0, arrPlan = 0
    for (const mo of MOTIFS) { const v = num(s[mo[1]]); arr += v; if (mo[2] === 'plan') arrPlan += v }
    const tf = Math.max(0, to - arr)
    a.ouverture += to; a.fonct += tf; a.arrPlan += arrPlan; a.nb++
    const cd = cadenceDe(s.equipement_id, s.produit_id)
    if (cd.mode === 'cycle') { a.ecoule += num(s.production_realisee); a.fonctPerf += tf }
    else if (cd.value > 0) { a.theo += (tf / 60) * cd.value; a.prodPerf += num(s.production_realisee); a.prodQual += num(s.production_realisee); a.rebutsQual += num(s.rebuts) }
  }
  const out = {}
  for (const id in m) {
    const e = m[id]
    const dispo = e.ouverture ? e.fonct / e.ouverture : 0
    const perf = e.theo ? Math.min(1, e.prodPerf / e.theo) : (e.fonctPerf ? Math.min(1, e.ecoule / e.fonctPerf) : 0)
    const qualite = e.prodQual ? Math.max(0, (e.prodQual - e.rebutsQual) / e.prodQual) : (e.nb ? 1 : 0)
    const requis = Math.max(0, e.ouverture - e.arrPlan)
    const dispoTech = requis ? e.fonct / requis : 0
    out[id] = { dispo, perf, qualite, trs: dispo * perf * qualite, trsTech: dispoTech * perf * qualite, nb: e.nb }
  }
  return out
})

// Filtres
const recherche = ref('')
const atelierF = ref('')
const typeF = ref('')
const statutF = ref('')
const tri = ref('code')

const typesListe = computed(() => [...new Set(equipements.value.map(e => e.type).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'fr')))

const liste = computed(() => {
  const q = recherche.value.trim().toLowerCase()
  let arr = equipements.value.map(e => {
    const t = trsByEquip.value[e.id] || null
    return { ...e, _trs: t, _atelier: atelierNom(e.atelier_id), _obj: objectifDe(e) }
  })
  if (atelierF.value) arr = arr.filter(e => String(e.atelier_id) === atelierF.value)
  if (typeF.value) arr = arr.filter(e => e.type === typeF.value)
  if (statutF.value) arr = arr.filter(e => (e.statut || 'en_service') === statutF.value)
  if (q) arr = arr.filter(e => [e.code, e.nom, e.type, e._atelier].some(v => String(v || '').toLowerCase().includes(q)))
  arr.sort((a, b) => {
    if (tri.value === 'trs') return (b._trs ? b._trs.trs : -1) - (a._trs ? a._trs.trs : -1)
    if (tri.value === 'atelier') return (rangAtelier(a._atelier) - rangAtelier(b._atelier)) || String(a._atelier).localeCompare(String(b._atelier), 'fr') || String(a.code).localeCompare(String(b.code), 'fr', { numeric: true })
    return String(a.code || '').localeCompare(String(b.code || ''), 'fr', { numeric: true })
  })
  return arr
})

// Vue par atelier (embryon de plan d'implantation)
const vueMode = ref('grille')
const listeParAtelier = computed(() => {
  const groups = {}
  for (const e of liste.value) { const k = e._atelier || 'Sans atelier'; (groups[k] = groups[k] || []).push(e) }
  return Object.keys(groups).sort((a, b) => {
    if (a === 'Sans atelier') return 1
    if (b === 'Sans atelier') return -1
    return (rangAtelier(a) - rangAtelier(b)) || a.localeCompare(b, 'fr')
  }).map(k => ({ nom: k, items: groups[k] }))
})
// Ateliers triés par ordre de procédé (pour le filtre déroulant)
const ateliersTries = computed(() => [...ateliers.value].sort((a, b) => (rangAtelier(a.nom || a.code) - rangAtelier(b.nom || b.code)) || String(a.nom || a.code).localeCompare(String(b.nom || b.code), 'fr')))

// KPIs
const kpis = computed(() => {
  const list = equipements.value
  const parStatut = { en_service: 0, arret: 0, maintenance: 0, qualification: 0, reforme: 0 }
  for (const e of list) parStatut[(e.statut || 'en_service')] = (parStatut[(e.statut || 'en_service')] || 0) + 1
  let ouvW = 0, sTrs = 0
  for (const e of list) { const t = trsByEquip.value[e.id]; if (t && t.nb) { const w = t.nb; ouvW += w; sTrs += t.trs * w } }
  return { total: list.length, trsMoyen: ouvW ? sTrs / ouvW : 0, ...parStatut }
})

const trsCol = (trs, obj) => trs >= obj ? '#16a34a' : (trs >= obj - 0.15 ? '#d97706' : '#dc2626')
const pct = (x) => Math.round((x || 0) * 100)
function ouvrirFiche(e) { router.push({ path: '/fiche-equipement', query: { id: e.id } }) }
</script>

<template>
  <div class="parc">
    <PageHeader title="Parc d'équipements" tone="cyan"
      :subtitle="'Fiche complète par équipement — identité, caractéristiques et performance TRS (' + annee + ').'" />

    <!-- KPIs -->
    <div class="kpi-row">
      <div class="kpi"><div class="kpi-v">{{ kpis.total }}</div><div class="kpi-l">Équipements actifs</div></div>
      <div class="kpi trs"><div class="kpi-v">{{ pct(kpis.trsMoyen) }} %</div><div class="kpi-l">TRS moyen ({{ annee }})</div></div>
      <div class="kpi ok"><div class="kpi-v">{{ kpis.en_service }}</div><div class="kpi-l">En service</div></div>
      <div class="kpi mnt"><div class="kpi-v">{{ kpis.maintenance }}</div><div class="kpi-l">En maintenance</div></div>
      <div class="kpi off"><div class="kpi-v">{{ kpis.arret }}</div><div class="kpi-l">À l'arrêt</div></div>
      <div class="kpi qlf"><div class="kpi-v">{{ kpis.qualification }}</div><div class="kpi-l">En qualification</div></div>
    </div>

    <!-- Filtres -->
    <div class="toolbar">
      <input v-model="recherche" class="tb-search" type="search" placeholder="Rechercher un équipement (code, nom, atelier)…" />
      <select v-model="atelierF" class="tb-sel"><option value="">Tous les ateliers</option><option v-for="a in ateliersTries" :key="a.id" :value="String(a.id)">{{ a.nom || a.code }}</option></select>
      <select v-model="typeF" class="tb-sel"><option value="">Tous les types</option><option v-for="t in typesListe" :key="t" :value="t">{{ t }}</option></select>
      <select v-model="statutF" class="tb-sel"><option value="">Tous les statuts</option><option v-for="(m, k) in STATUTS" :key="k" :value="k">{{ m.label }}</option></select>
      <select v-model="tri" class="tb-sel"><option value="code">Tri : code</option><option value="atelier">Tri : atelier</option><option value="trs">Tri : TRS ↓</option></select>
      <div class="vswitch"><button :class="{ on: vueMode === 'grille' }" @click="vueMode = 'grille'">Grille</button><button :class="{ on: vueMode === 'atelier' }" @click="vueMode = 'atelier'">Par atelier</button></div>
    </div>

    <p v-if="chargement" class="muted">Chargement du parc…</p>
    <p v-else-if="!liste.length" class="muted">Aucun équipement ne correspond.</p>

    <div v-else>
      <template v-for="(zone, zi) in (vueMode === 'atelier' ? listeParAtelier : [{ nom: null, items: liste }])" :key="zi">
        <div v-if="zone.nom" class="zone-head"><span class="zone-ico">🏭</span>{{ zone.nom }}<span class="zone-n">{{ zone.items.length }}</span></div>
        <div class="grid" :class="{ 'grid-zone': zone.nom }">
          <button v-for="e in zone.items" :key="e.id" class="eqcard" @click="ouvrirFiche(e)">
            <div class="ec-top">
              <span class="ec-code">{{ e.code }}</span>
              <span class="ec-statut" :style="{ color: statutMeta(e.statut).c, background: statutMeta(e.statut).bg }">{{ statutMeta(e.statut).label }}</span>
            </div>
            <div class="ec-nom" :title="e.nom">{{ e.nom || '—' }}</div>
            <div class="ec-meta">
              <span v-if="e._atelier && vueMode !== 'atelier'" class="ec-tag">{{ e._atelier }}</span>
              <span v-if="e.type" class="ec-tag alt">{{ e.type }}</span>
            </div>
            <div class="ec-trs">
              <template v-if="e._trs">
                <div class="ec-bar"><span :style="{ width: Math.min(100, pct(e._trs.trs)) + '%', background: trsCol(e._trs.trs, e._obj) }"></span></div>
                <b :style="{ color: trsCol(e._trs.trs, e._obj) }">{{ pct(e._trs.trs) }} %</b>
                <span class="ec-trs-l">TRS</span>
              </template>
              <span v-else class="ec-nodata">Pas de saisie TRS {{ annee }}</span>
            </div>
          </button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.parc { padding: 2px; }
.muted { color: #94a3b8; font-size: 14px; padding: 16px 2px; }
.kpi-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin-bottom: 16px; }
.kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 13px 15px; border-left: 4px solid #0891b2; }
.kpi-v { font-size: 22px; font-weight: 800; color: #0f172a; line-height: 1.1; }
.kpi-l { font-size: 12px; color: #64748b; font-weight: 600; margin-top: 3px; }
.kpi.trs { border-left-color: #2563eb; } .kpi.trs .kpi-v { color: #1d4ed8; }
.kpi.ok { border-left-color: #16a34a; } .kpi.ok .kpi-v { color: #15803d; }
.kpi.mnt { border-left-color: #d97706; } .kpi.mnt .kpi-v { color: #b45309; }
.kpi.off { border-left-color: #94a3b8; } .kpi.off .kpi-v { color: #475569; }
.kpi.qlf { border-left-color: #2563eb; } .kpi.qlf .kpi-v { color: #1d4ed8; }

.toolbar { display: flex; gap: 9px; flex-wrap: wrap; margin-bottom: 16px; }
.tb-search { flex: 1 1 260px; min-width: 200px; padding: 9px 13px; border: 1px solid #cbd5e1; border-radius: 9px; font-size: 14px; }
.tb-sel { padding: 9px 12px; border: 1px solid #cbd5e1; border-radius: 9px; background: #fff; font-size: 13.5px; font-weight: 600; color: #1b2733; cursor: pointer; }
.vswitch { display: inline-flex; border: 1px solid #cbd5e1; border-radius: 9px; overflow: hidden; }
.vswitch button { border: 0; background: #fff; font: inherit; font-size: 13px; font-weight: 700; color: #64748b; padding: 9px 14px; cursor: pointer; }
.vswitch button.on { background: #0891b2; color: #fff; }
.zone-head { display: flex; align-items: center; gap: 9px; font-size: 15px; font-weight: 800; color: #0f172a; margin: 22px 0 12px; padding-bottom: 7px; border-bottom: 2px solid #e2e8f0; }
.zone-head:first-child { margin-top: 2px; }
.zone-ico { font-size: 16px; }
.zone-n { margin-left: 4px; font-size: 12px; font-weight: 800; color: #0e7490; background: #ecfeff; border: 1px solid #a5f3fc; border-radius: 999px; padding: 1px 9px; }
.grid-zone { margin-bottom: 6px; }

.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 14px; }
.eqcard { text-align: left; background: #fff; border: 1px solid #e2e8f0; border-radius: 13px; padding: 14px 15px 13px; cursor: pointer; font: inherit; display: flex; flex-direction: column; gap: 9px; transition: box-shadow .15s, border-color .15s, transform .1s; }
.eqcard:hover { box-shadow: 0 6px 18px rgba(8,145,178,.14); border-color: #67e8f9; transform: translateY(-2px); }
.ec-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ec-code { font-size: 15.5px; font-weight: 800; color: #0f172a; letter-spacing: -.01em; }
.ec-statut { font-size: 11px; font-weight: 800; padding: 2px 9px; border-radius: 999px; white-space: nowrap; }
.ec-nom { font-size: 13px; color: #334155; font-weight: 600; line-height: 1.3; min-height: 34px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.ec-meta { display: flex; gap: 6px; flex-wrap: wrap; }
.ec-tag { font-size: 11px; font-weight: 700; color: #0e7490; background: #ecfeff; border: 1px solid #a5f3fc; border-radius: 6px; padding: 2px 8px; }
.ec-tag.alt { color: #475569; background: #f1f5f9; border-color: #e2e8f0; }
.ec-trs { display: flex; align-items: center; gap: 8px; margin-top: 2px; padding-top: 10px; border-top: 1px solid #f1f5f9; }
.ec-bar { flex: 1; height: 8px; background: #f1f5f9; border-radius: 5px; overflow: hidden; }
.ec-bar span { display: block; height: 100%; border-radius: 5px; }
.ec-trs b { font-size: 14px; font-variant-numeric: tabular-nums; }
.ec-trs-l { font-size: 10.5px; color: #94a3b8; font-weight: 700; }
.ec-nodata { font-size: 11.5px; color: #94a3b8; font-style: italic; }
</style>
