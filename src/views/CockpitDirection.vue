<script setup>
import { ref, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import { useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import { getEquipements, getAteliers, getCadences } from '../referentiels'

const router = useRouter()
const num = (v, d = 0) => { const n = Number(v); return isFinite(n) ? n : d }
async function fetchAllPaged(make) { const page = 1000; let from = 0, all = []; while (true) { const { data, error } = await make().range(from, from + page - 1); if (error || !data || !data.length) break; all = all.concat(data); if (data.length < page) break; from += page } return all }
const MOTIFS = [['format', 'arret_format_min', 'plan'], ['vdlg', 'arret_vdlg_min', 'plan'], ['vdlp', 'arret_vdlp_min', 'plan'], ['nettoyage', 'arret_nettoyage_min', 'plan'], ['maintenance', 'arret_maintenance_min', 'plan'], ['panne', 'arret_panne_min', 'subi'], ['attente', 'arret_attente_min', 'subi'], ['reglage', 'arret_reglage_min', 'subi'], ['autre', 'arret_autre_min', 'subi']]
const MOIS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const pad = (n) => String(n).padStart(2, '0')

const now = new Date()
const Y = now.getFullYear(), Mo = now.getMonth(), nbJ = now.getDate()
const m1 = Y + '-' + pad(Mo + 1) + '-01'
const m2 = Y + '-' + pad(Mo + 1) + '-' + pad(nbJ)
const moisLabel = MOIS_FR[Mo] + ' ' + Y
const OBJECTIF_SITE = 0.75
const today = new Date().toISOString().slice(0, 10)
const dans60 = (() => { const d = new Date(today + 'T00:00:00'); d.setDate(d.getDate() + 60); return d.toISOString().slice(0, 10) })()

const chargement = ref(true)
const equipements = ref([]), ateliers = ref([]), cadences = ref([]), postes = ref([])
const plan = ref([]), ofab = ref([]), conso = ref([]), qualifs = ref([]), instruments = ref([])

async function charger() {
  chargement.value = true
  const cols = 'equipement_id, produit_id, date, temps_ouverture_min, production_realisee, rebuts, arret_format_min, arret_vdlg_min, arret_vdlp_min, arret_nettoyage_min, arret_maintenance_min, arret_panne_min, arret_attente_min, arret_reglage_min, arret_autre_min'
  const [re, ra, rc, rt, rp, rr, rco, rq, ri] = await Promise.all([
    getEquipements(), getAteliers(), getCadences(),
    fetchAllPaged(() => supabase.from('trs_postes').select(cols).eq('actif', true).gte('date', m1).lte('date', m2)),
    fetchAllPaged(() => supabase.from('plan_production').select('annee, mois, quantite_planifiee').eq('annee', Y)),
    fetchAllPaged(() => supabase.from('ordres_fabrication').select('boites_fabriquees, date_fin_fabrication, produits(taille_lot)').eq('actif', true).not('date_fin_fabrication', 'is', null).gte('date_fin_fabrication', Y + '-01-01').lt('date_fin_fabrication', (Y + 1) + '-01-01')),
    fetchAllPaged(() => supabase.from('consommables').select('*').eq('actif', true)),
    fetchAllPaged(() => supabase.from('equipement_qualifications').select('equipement_id, type, date_echeance').eq('actif', true)),
    fetchAllPaged(() => supabase.from('equipement_instruments').select('equipement_id, nom, date_echeance').eq('actif', true))
  ])
  equipements.value = re || []; ateliers.value = ra || []; cadences.value = rc || []; postes.value = rt || []
  plan.value = rp || []; ofab.value = rr || []; conso.value = rco || []; qualifs.value = rq || []; instruments.value = ri || []
  chargement.value = false
}
onMounted(charger)

const equipById = computed(() => { const m = {}; for (const e of equipements.value) m[e.id] = e; return m })
const atelierNom = (id) => { const a = ateliers.value.find(a => String(a.id) === String(id)); return a ? (a.nom || a.code) : '—' }
const objectifDe = (e) => { const o = num(e && e.objectif_trs, 0); return o > 0 ? o : OBJECTIF_SITE }
function cadenceDe(eq, pr) { const c = cadences.value.find(c => c.equipement_id === eq && c.produit_id === pr); if (!c || c.cadence_nominale == null) return { value: 0, mode: 'debit' }; const v = Number(c.cadence_nominale); if (c.mode === 'temps') return { value: v > 0 ? 60 / v : 0, mode: 'debit' }; return { value: v, mode: c.mode || 'debit' } }

function trsAgg(list) {
  let ouv = 0, fonct = 0, theo = 0, prodPerf = 0, ecoule = 0, fonctPerf = 0, prodQual = 0, reb = 0, arrPlan = 0, nb = 0
  for (const s of list) {
    const to = num(s.temps_ouverture_min); let arr = 0, ap = 0
    for (const mo of MOTIFS) { const v = num(s[mo[1]]); arr += v; if (mo[2] === 'plan') ap += v }
    const tf = Math.max(0, to - arr); ouv += to; fonct += tf; arrPlan += ap; nb++
    const cd = cadenceDe(s.equipement_id, s.produit_id)
    if (cd.mode === 'cycle') { ecoule += num(s.production_realisee); fonctPerf += tf }
    else if (cd.value > 0) { theo += (tf / 60) * cd.value; prodPerf += num(s.production_realisee); prodQual += num(s.production_realisee); reb += num(s.rebuts) }
  }
  const dispo = ouv ? fonct / ouv : 0
  const perf = theo ? Math.min(1, prodPerf / theo) : (fonctPerf ? Math.min(1, ecoule / fonctPerf) : 0)
  const qualite = prodQual ? Math.max(0, (prodQual - reb) / prodQual) : (nb ? 1 : 0)
  const requis = Math.max(0, ouv - arrPlan)
  return { dispo, perf, qualite, trs: dispo * perf * qualite, trsTech: (requis ? fonct / requis : 0) * perf * qualite, nb, prod: prodQual }
}
const trsSite = computed(() => trsAgg(postes.value))

// TRS par équipement (mois) -> alertes sous objectif
const trsByEquip = computed(() => {
  const byId = {}
  for (const s of postes.value) { (byId[s.equipement_id] = byId[s.equipement_id] || []).push(s) }
  return Object.keys(byId).map(id => { const e = equipById.value[id] || {}; const a = trsAgg(byId[id]); return { id, code: e.code || '?', nom: e.nom || '', trs: a.trs, obj: objectifDe(e), nb: a.nb } }).filter(x => x.nb)
})
const sousObjectif = computed(() => trsByEquip.value.filter(e => e.trs < e.obj).sort((a, b) => (a.trs - a.obj) - (b.trs - b.obj)))

// Réalisation du plan (mois courant + cumul année)
const planMois = computed(() => plan.value.filter(r => Number(r.mois) === Mo + 1).reduce((s, r) => s + num(r.quantite_planifiee), 0))
// Réalisé = boîtes des OF terminés (par mois de fin de fabrication), même logique
// que « Production par atelier » : boîtes réellement fabriquées si saisies, sinon
// la taille de lot nominale (ce que compte Production par atelier). La table
// realisations n'étant pas tenue à jour, on ne l'utilise plus.
const moisDe = (d) => { const t = new Date(String(d).slice(0, 10) + 'T00:00:00'); return isNaN(t.getTime()) ? 0 : t.getMonth() + 1 }
const boitesOF = (o) => num(o.boites_fabriquees) || num(o.produits && o.produits.taille_lot)
const realMois = computed(() => ofab.value.filter(o => moisDe(o.date_fin_fabrication) === Mo + 1).reduce((s, o) => s + boitesOF(o), 0))
const planYTD = computed(() => plan.value.filter(r => Number(r.mois) <= Mo + 1).reduce((s, r) => s + num(r.quantite_planifiee), 0))
const realYTD = computed(() => ofab.value.filter(o => moisDe(o.date_fin_fabrication) <= Mo + 1).reduce((s, o) => s + boitesOF(o), 0))
const tauxPlanMois = computed(() => planMois.value > 0 ? realMois.value / planMois.value : null)
const tauxPlanYTD = computed(() => planYTD.value > 0 ? realYTD.value / planYTD.value : null)

// Parc par statut
const parc = computed(() => { const c = { en_service: 0, arret: 0, maintenance: 0, qualification: 0, reforme: 0 }; for (const e of equipements.value) c[e.statut || 'en_service'] = (c[e.statut || 'en_service'] || 0) + 1; c.total = equipements.value.length; return c })

// Stock consommables
const stock = computed(() => { let rupture = 0, alerte = 0; for (const c of conso.value) { const s = num(c.stock_actuel), seuil = num(c.seuil_alerte); if (s <= 0) rupture++; else if (seuil > 0 && s <= seuil) alerte++ } return { rupture, alerte } })
const ruptures = computed(() => conso.value.filter(c => num(c.stock_actuel) <= 0).slice(0, 5))

// Échéances qualif + étalonnage
const ech = computed(() => {
  const items = []
  for (const q of qualifs.value) { const d = q.date_echeance; if (!d) continue; const ds = String(d).slice(0, 10); if (ds <= dans60) items.push({ type: 'qualif', equip: (equipById.value[q.equipement_id] || {}).code || '', lib: 'Qualif ' + (q.type || ''), d: ds, expire: ds < today }) }
  for (const it of instruments.value) { const d = it.date_echeance; if (!d) continue; const ds = String(d).slice(0, 10); if (ds <= dans60) items.push({ type: 'etalon', equip: (equipById.value[it.equipement_id] || {}).code || '', lib: 'Étalonnage ' + (it.nom || ''), d: ds, expire: ds < today }) }
  return items.sort((a, b) => String(a.d).localeCompare(String(b.d)))
})
const echExpire = computed(() => ech.value.filter(e => e.expire))

// Alertes combinées
const alertes = computed(() => {
  const out = []
  for (const e of sousObjectif.value.slice(0, 5)) out.push({ sev: e.trs < e.obj - 0.15 ? 'danger' : 'warn', ico: '📉', txt: e.code + ' — TRS ' + pct(e.trs) + ' % (objectif ' + pct(e.obj) + ' %)', go: () => router.push({ path: '/fiche-equipement', query: { id: e.id } }) })
  for (const c of ruptures.value) out.push({ sev: 'danger', ico: '📦', txt: (c.nom || 'Consommable') + ' — rupture de stock', go: () => router.push('/consommables') })
  for (const e of echExpire.value.slice(0, 5)) out.push({ sev: 'danger', ico: '✅', txt: (e.equip ? e.equip + ' — ' : '') + e.lib + ' expiré (' + fmtDate(e.d) + ')', go: () => router.push('/parc-equipements') })
  for (const e of ech.value.filter(x => !x.expire).slice(0, 4)) out.push({ sev: 'warn', ico: '⏳', txt: (e.equip ? e.equip + ' — ' : '') + e.lib + ' échéance ' + fmtDate(e.d), go: () => router.push('/parc-equipements') })
  return out
})

// TRS journalier du mois
const trsJour = computed(() => {
  const by = {}
  for (const s of postes.value) { const d = String(s.date || '').slice(0, 10); if (!d) continue; (by[d] = by[d] || []).push(s) }
  const out = []
  for (let j = 1; j <= nbJ; j++) { const d = Y + '-' + pad(Mo + 1) + '-' + pad(j); const a = by[d]; out.push({ j, trs: a ? trsAgg(a).trs : null }) }
  return out
})
const trsJourMax = computed(() => Math.max(0.01, ...trsJour.value.map(x => x.trs || 0)))

const pct = (x) => Math.round((x || 0) * 100)
function fmtDate(d) { if (!d) return '—'; const t = new Date(String(d).slice(0, 10) + 'T00:00:00'); return isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('fr-FR') }
function fmtN(n) { return Math.round(num(n)).toLocaleString('fr-FR') }
const nivC = (x) => x >= 0.85 ? '#16a34a' : (x >= 0.65 ? '#d97706' : '#dc2626')
const objC = (x, o) => x >= o ? '#16a34a' : (x >= o - 0.15 ? '#d97706' : '#dc2626')
const tauxC = (x) => x == null ? '#94a3b8' : (x >= 0.95 ? '#16a34a' : (x >= 0.8 ? '#d97706' : '#dc2626'))
</script>

<template>
  <div class="cockpit">
    <PageHeader title="Cockpit Direction" tone="indigo" :subtitle="'Vue de pilotage temps réel — ' + moisLabel" />
    <p v-if="chargement" class="muted">Chargement des indicateurs…</p>
    <template v-else>
      <!-- Hero -->
      <div class="hero">
        <div class="h-tile"><div class="h-v" :style="{ color: objC(trsSite.trs, OBJECTIF_SITE) }">{{ pct(trsSite.trs) }} %</div><div class="h-l">TRS site<small>objectif {{ pct(OBJECTIF_SITE) }} %</small></div></div>
        <div class="h-tile"><div class="h-v" :style="{ color: tauxC(tauxPlanMois) }">{{ tauxPlanMois == null ? '—' : pct(tauxPlanMois) + ' %' }}</div><div class="h-l">Réalisation plan (mois)<small v-if="tauxPlanYTD != null">cumul année {{ pct(tauxPlanYTD) }} %</small></div></div>
        <div class="h-tile"><div class="h-v" :style="{ color: nivC(trsSite.qualite) }">{{ pct(trsSite.qualite) }} %</div><div class="h-l">Taux qualité<small>conformité production</small></div></div>
        <div class="h-tile"><div class="h-v" :style="{ color: parc.total && parc.en_service / parc.total >= 0.8 ? '#16a34a' : '#d97706' }">{{ parc.en_service }}<span class="h-sub">/ {{ parc.total }}</span></div><div class="h-l">Équipements en service</div></div>
      </div>

      <!-- Secondary KPIs -->
      <div class="kpis">
        <div class="k"><div class="k-v" :style="{ color: nivC(trsSite.dispo) }">{{ pct(trsSite.dispo) }} %</div><div class="k-l">Disponibilité</div></div>
        <div class="k"><div class="k-v" :style="{ color: nivC(trsSite.perf) }">{{ pct(trsSite.perf) }} %</div><div class="k-l">Performance</div></div>
        <div class="k"><div class="k-v">{{ fmtN(realMois) }}</div><div class="k-l">Réalisé du mois</div></div>
        <div class="k"><div class="k-v" :style="{ color: parc.maintenance ? '#b45309' : '#0f172a' }">{{ parc.maintenance }}</div><div class="k-l">En maintenance</div></div>
        <div class="k"><div class="k-v" :style="{ color: stock.rupture ? '#dc2626' : '#15803d' }">{{ stock.rupture }}</div><div class="k-l">Ruptures stock</div></div>
        <div class="k"><div class="k-v" :style="{ color: echExpire.length ? '#dc2626' : (ech.length ? '#b45309' : '#15803d') }">{{ ech.length }}</div><div class="k-l">Échéances ≤ 60 j</div></div>
      </div>

      <div class="grid2">
        <!-- TRS journalier -->
        <section class="card">
          <h3 class="card-title">TRS journalier — {{ moisLabel }}</h3>
          <div class="jours">
            <div v-for="d in trsJour" :key="d.j" class="jcol" :title="d.j + ' : ' + (d.trs != null ? pct(d.trs) + ' %' : '—')">
              <span class="jval">{{ d.trs != null ? pct(d.trs) : '' }}</span>
              <div class="jbars"><div class="jbar" :style="{ height: (d.trs != null ? Math.max(2, Math.round(d.trs / trsJourMax * 100)) : 0) + '%', background: d.trs != null ? objC(d.trs, OBJECTIF_SITE) : '#e2e8f0' }"></div></div>
              <span class="jlbl">{{ d.j }}</span>
            </div>
          </div>
        </section>

        <!-- Alertes -->
        <section class="card">
          <h3 class="card-title">Alertes &amp; échéances <span class="al-n" v-if="alertes.length">{{ alertes.length }}</span></h3>
          <ul v-if="alertes.length" class="al-list">
            <li v-for="(a, i) in alertes" :key="i" class="al" :class="a.sev" @click="a.go">
              <span class="al-ico">{{ a.ico }}</span><span class="al-txt">{{ a.txt }}</span><span class="al-go">›</span>
            </li>
          </ul>
          <p v-else class="al-ok">✓ Aucune alerte — tout est dans les clous.</p>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.cockpit { padding: 2px; }
.muted { color: #94a3b8; font-size: 14px; padding: 16px 2px; }
.hero { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 14px; margin-bottom: 14px; }
.h-tile { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 18px 20px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.h-v { font-size: 38px; font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; }
.h-sub { font-size: 20px; color: #94a3b8; font-weight: 700; margin-left: 4px; }
.h-l { font-size: 13.5px; color: #64748b; font-weight: 700; margin-top: 8px; display: flex; flex-direction: column; }
.h-l small { font-size: 11.5px; color: #94a3b8; font-weight: 500; margin-top: 1px; }
.kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 12px; margin-bottom: 16px; }
.k { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 13px 15px; }
.k-v { font-size: 23px; font-weight: 800; color: #0f172a; line-height: 1.1; font-variant-numeric: tabular-nums; }
.k-l { font-size: 12px; color: #64748b; font-weight: 600; margin-top: 3px; }
.grid2 { display: grid; grid-template-columns: 1.4fr 1fr; gap: 16px; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px 18px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.card-title { margin: 0 0 14px; font-size: 15px; font-weight: 800; color: #0f172a; display: flex; align-items: center; gap: 8px; }
.jours { display: flex; align-items: flex-end; gap: 3px; height: 180px; padding: 6px 2px 0; overflow-x: auto; }
.jcol { flex: 1 0 14px; min-width: 14px; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 3px; }
.jval { min-height: 24px; font-size: 8px; font-weight: 800; color: #4338ca; writing-mode: vertical-rl; transform: rotate(180deg); font-variant-numeric: tabular-nums; }
.jbars { flex: 1; min-height: 0; width: 100%; display: flex; align-items: flex-end; justify-content: center; }
.jbar { width: 66%; min-height: 2px; border-radius: 3px 3px 0 0; }
.jlbl { font-size: 9px; color: #94a3b8; font-weight: 700; }
.al-n { font-size: 12px; font-weight: 800; color: #b91c1c; background: #fee2e2; border-radius: 999px; padding: 1px 9px; }
.al-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 7px; max-height: 330px; overflow-y: auto; }
.al { display: flex; align-items: center; gap: 10px; padding: 9px 11px; border-radius: 9px; cursor: pointer; border: 1px solid; }
.al.danger { background: #fef2f2; border-color: #fecaca; }
.al.warn { background: #fffbeb; border-color: #fde68a; }
.al:hover { filter: brightness(.98); }
.al-ico { font-size: 15px; }
.al-txt { flex: 1; font-size: 13px; font-weight: 600; color: #334155; }
.al-go { color: #94a3b8; font-size: 18px; font-weight: 700; }
.al-ok { font-size: 14px; color: #15803d; font-weight: 600; padding: 10px 2px; }
@media (max-width: 860px) { .grid2 { grid-template-columns: 1fr; } }
</style>
