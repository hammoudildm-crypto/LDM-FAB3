<script setup>
import { ref, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'

const MOIS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc']
const MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0 }
const fr1 = (v) => (Math.round(v * 10) / 10).toFixed(1).replace('.', ',')
const fmtB = (v) => Math.round(num(v)).toLocaleString('fr-FR')
const pts = (v) => (v >= 0 ? '+' : '−') + fr1(Math.abs(v)) + ' pts'

async function fetchAll(table, sel) {
  const page = 1000; let from = 0, all = []
  while (true) {
    const { data, error } = await supabase.from(table).select(sel).range(from, from + page - 1)
    if (error) return { data: null, error }
    if (!data || !data.length) break
    all = all.concat(data); if (data.length < page) break; from += page
  }
  return { data: all, error: null }
}

const plan = ref([]), ofs = ref([])
const chargement = ref(true)
async function charger() {
  chargement.value = true
  let pr = await fetchAll('plan_production', 'annee, mois, quantite_planifiee, produits(taille_lot, pcsu, donneurs_ordre(nom))')
  if (pr.error) pr = await fetchAll('plan_production', 'annee, mois, quantite_planifiee, produits(taille_lot, pcsu)')
  plan.value = pr.data || []
  let of = await fetchAll('ordres_fabrication', 'date_fin_fabrication, produits(taille_lot, donneurs_ordre(nom))')
  if (of.error) of = await fetchAll('ordres_fabrication', 'date_fin_fabrication, produits(taille_lot)')
  ofs.value = (of.data || []).filter(o => o.date_fin_fabrication)
  chargement.value = false
}
onMounted(charger)

const planLabo = (r) => (r.produits && r.produits.donneurs_ordre && r.produits.donneurs_ordre.nom) || ''
const ofLabo = (o) => (o.produits && o.produits.donneurs_ordre && o.produits.donneurs_ordre.nom) || ''

// ---- filtres ----
const now = new Date()
const moisSel = ref(now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0'))
const laboSel = ref('')
const baseObj = ref('pdp')   // pdp | lisse
const annee = computed(() => Number(moisSel.value.slice(0, 4)))
const mois0 = computed(() => Number(moisSel.value.slice(5, 7)) - 1)
const matchLabo = (nom) => !laboSel.value || nom === laboSel.value

const labosListe = computed(() => {
  const s = new Set()
  for (const r of plan.value) { const n = planLabo(r); if (n) s.add(n) }
  for (const o of ofs.value) { const n = ofLabo(o); if (n) s.add(n) }
  return [...s].sort((a, b) => a.localeCompare(b, 'fr'))
})
const moisOptions = computed(() => {
  const ys = new Set([now.getFullYear(), now.getFullYear() + 1])
  for (const r of plan.value) if (r.annee) ys.add(Number(r.annee))
  for (const o of ofs.value) { const d = new Date(o.date_fin_fabrication); if (!isNaN(d)) ys.add(d.getFullYear()) }
  const arr = [...ys].filter(y => y >= 2000 && y <= 2100).sort((a, b) => a - b)
  const out = []
  for (const y of arr) for (let m = 1; m <= 12; m++) out.push({ v: y + '-' + String(m).padStart(2, '0'), label: MOIS[m - 1] + ' ' + y })
  return out
})

// ---- agrégats (boîtes = tailles de lot théoriques) ----
const planMoisBoites = (y, m1) => { let s = 0; for (const r of plan.value) if (num(r.annee) === y && num(r.mois) === m1 && matchLabo(planLabo(r))) s += num(r.quantite_planifiee); return s }
const planAnneeBoites = (y) => { let s = 0; for (const r of plan.value) if (num(r.annee) === y && matchLabo(planLabo(r))) s += num(r.quantite_planifiee); return s }
const realMoisBoites = (y, m) => { let s = 0; for (const o of ofs.value) { const d = new Date(o.date_fin_fabrication); if (d.getFullYear() === y && d.getMonth() === m && matchLabo(ofLabo(o))) s += num(o.produits && o.produits.taille_lot) } return s }
const realAnneeBoites = (y) => { let s = 0; for (const o of ofs.value) { const d = new Date(o.date_fin_fabrication); if (d.getFullYear() === y && matchLabo(ofLabo(o))) s += num(o.produits && o.produits.taille_lot) } return s }

// objectif proratisé au jour (le 15 d'un mois de 30 j -> 50 %)
function objADateMois(y, m) {
  const cy = now.getFullYear(), cm = now.getMonth()
  if (y < cy || (y === cy && m < cm)) return 100
  if (y > cy || (y === cy && m > cm)) return 0
  const jours = new Date(y, m + 1, 0).getDate()
  return now.getDate() / jours * 100
}
function objADateAnnee(y) {
  const cy = now.getFullYear()
  if (y < cy) return 100
  if (y > cy) return 0
  const debut = new Date(y, 0, 1), fin = new Date(y + 1, 0, 1)
  return (now - debut) / (fin - debut) * 100
}

const objMois = computed(() => baseObj.value === 'lisse' ? planAnneeBoites(annee.value) / 12 : planMoisBoites(annee.value, mois0.value + 1))
const realM = computed(() => realMoisBoites(annee.value, mois0.value))
const tauxMois = computed(() => objMois.value > 0 ? realM.value / objMois.value * 100 : 0)
const cibleMois = computed(() => objADateMois(annee.value, mois0.value))
const ecartMois = computed(() => tauxMois.value - cibleMois.value)

const objAnnee = computed(() => planAnneeBoites(annee.value))
const realA = computed(() => realAnneeBoites(annee.value))
const tauxAnnee = computed(() => objAnnee.value > 0 ? realA.value / objAnnee.value * 100 : 0)
const cibleAnnee = computed(() => objADateAnnee(annee.value))
const ecartAnnee = computed(() => tauxAnnee.value - cibleAnnee.value)

const statut = (ecart, actif) => !actif ? { txt: 'En attente', cls: 'att' } : (ecart < -0.05 ? { txt: 'En retard', cls: 'retard' } : { txt: "Dans l'objectif", cls: 'ok' })
const stMois = computed(() => statut(ecartMois.value, objMois.value > 0))
const stAnnee = computed(() => statut(ecartAnnee.value, objAnnee.value > 0))

const annuelDetail = computed(() => Array.from({ length: 12 }, (_, m) => {
  const obj = planMoisBoites(annee.value, m + 1), re = realMoisBoites(annee.value, m)
  return { mois: m, label: MOIS[m], obj, re, taux: obj > 0 ? re / obj * 100 : 0, cible: objADateMois(annee.value, m) }
}))
const clamp = (v) => Math.max(0, Math.min(100, v))
</script>

<template>
  <div class="tr">
    <PageHeader title="Suivi de l'absorption de la transformation" tone="amber"
      subtitle="Réalisé = lots Livraison Vrac terminés (tailles de lot théoriques) · objectif = PDP, proratisé au jour (le 15 d'un mois de 30 j → 50 %). Données partagées (base ProdTrack)." />

    <div class="flt">
      <label class="fl">Mois<select v-model="moisSel"><option v-for="o in moisOptions" :key="o.v" :value="o.v">{{ o.label }}</option></select></label>
      <label class="fl">Laboratoire<select v-model="laboSel"><option value="">Tous les laboratoires</option><option v-for="l in labosListe" :key="l" :value="l">{{ l }}</option></select></label>
      <label class="fl">Base de l'objectif mensuel<select v-model="baseObj"><option value="pdp">PDP du mois</option><option value="lisse">PDP annuel lissé (÷ 12)</option></select></label>
    </div>

    <p v-if="chargement" class="muted">Chargement…</p>

    <template v-else>
      <section class="panel">
        <div class="kpis">
          <!-- Mensuel -->
          <div class="kpi">
            <div class="kpi-l">Taux mensuel réalisé <span class="kpi-sub">· {{ MOIS_LONG[mois0] }} {{ annee }}</span></div>
            <div class="kpi-v">{{ fr1(tauxMois) }} %</div>
            <div class="chip" :class="stMois.cls">{{ stMois.txt }} · objectif à date {{ fr1(cibleMois) }} % · écart {{ pts(ecartMois) }}</div>
            <div class="bar-wrap">
              <div class="bar-cap">Mois — réalisé (orange) contre objectif à date (repère)</div>
              <div class="bar">
                <div class="bar-f" :style="{ width: clamp(tauxMois) + '%' }"></div>
                <div class="bar-mark" :style="{ left: clamp(cibleMois) + '%' }"><span class="bar-mark-l">objectif {{ Math.round(cibleMois) }} %</span></div>
              </div>
              <div class="bar-scale"><span>0 %</span><span>50 %</span><span>100 %</span></div>
            </div>
          </div>
          <!-- Annuel -->
          <div class="kpi">
            <div class="kpi-l">Taux annuel {{ annee }} réalisé</div>
            <div class="kpi-v">{{ fr1(tauxAnnee) }} %</div>
            <div class="chip" :class="stAnnee.cls">{{ stAnnee.txt }} · objectif à date {{ fr1(cibleAnnee) }} % · écart {{ pts(ecartAnnee) }}</div>
            <div class="bar-wrap">
              <div class="bar-cap">Année — réalisé (orange) contre objectif à date (repère)</div>
              <div class="bar">
                <div class="bar-f" :style="{ width: clamp(tauxAnnee) + '%' }"></div>
                <div class="bar-mark" :style="{ left: clamp(cibleAnnee) + '%' }"><span class="bar-mark-l">objectif {{ Math.round(cibleAnnee) }} %</span></div>
              </div>
              <div class="bar-scale"><span>0 %</span><span>50 %</span><span>100 %</span></div>
            </div>
          </div>
        </div>
        <div class="tiles">
          <div class="tile"><div class="tile-v">{{ fmtB(realM) }}</div><div class="tile-l">Réalisé du mois (boîtes)</div></div>
          <div class="tile"><div class="tile-v">{{ fmtB(objMois) }}</div><div class="tile-l">Objectif du mois (boîtes)</div></div>
          <div class="tile"><div class="tile-v">{{ fmtB(realA) }}</div><div class="tile-l">Réalisé année {{ annee }} (boîtes)</div></div>
          <div class="tile"><div class="tile-v">{{ fmtB(objAnnee) }}</div><div class="tile-l">Objectif année {{ annee }} (boîtes)</div></div>
        </div>
      </section>

      <section class="panel">
        <h3 class="sect">Année {{ annee }} — mois par mois</h3>
        <table class="tbl">
          <thead><tr><th>Mois</th><th class="r">Objectif (boîtes)</th><th class="r">Réalisé (boîtes)</th><th class="r">Taux</th><th class="prog-h">Avancement</th></tr></thead>
          <tbody>
            <tr v-for="d in annuelDetail" :key="d.mois" :class="{ cur: d.mois === mois0 }">
              <td class="b">{{ d.label }} {{ annee }}</td>
              <td class="r">{{ d.obj ? fmtB(d.obj) : '—' }}</td>
              <td class="r">{{ d.re ? fmtB(d.re) : '—' }}</td>
              <td class="r b" :style="{ color: d.obj ? (d.taux < d.cible - 0.05 ? '#dc2626' : '#15803d') : '#94a3b8' }">{{ d.obj ? fr1(d.taux) + ' %' : '—' }}</td>
              <td><div class="mini"><div class="mini-f" :style="{ width: clamp(d.taux) + '%' }"></div><div class="mini-m" :style="{ left: clamp(d.cible) + '%' }"></div></div></td>
            </tr>
          </tbody>
          <tfoot><tr><td class="b">Total {{ annee }}</td><td class="r b">{{ fmtB(objAnnee) }}</td><td class="r b">{{ fmtB(realA) }}</td><td class="r b">{{ objAnnee ? fr1(tauxAnnee) + ' %' : '—' }}</td><td></td></tr></tfoot>
        </table>
        <p class="note">Objectif = PDP ({{ baseObj === 'lisse' ? 'annuel lissé ÷ 12' : 'du mois' }}){{ laboSel ? ' · laboratoire : ' + laboSel : '' }}. Réalisé = tailles de lot des OF dont la fabrication est terminée dans le mois. Le repère sur chaque barre = objectif proratisé au jour.</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.tr { padding: 2px; }
.muted { color: #94a3b8; font-size: 13.5px; }
.flt { display: flex; gap: 14px; flex-wrap: wrap; margin-bottom: 16px; }
.fl { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #64748b; }
.fl select { font: inherit; font-size: 14px; color: #1b2733; padding: 9px 12px; border: 1px solid #cbd5e1; border-radius: 9px; background: #fff; min-width: 190px; }
.panel { background: #f8fafc; border: 1px solid #e8edf3; border-radius: 16px; padding: 20px 22px; margin-bottom: 14px; }
.kpis { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; }
.kpi-l { font-size: 14px; font-weight: 600; color: #475569; } .kpi-sub { color: #94a3b8; font-weight: 600; }
.kpi-v { font-size: 56px; font-weight: 800; color: #0f172a; line-height: 1.05; margin: 2px 0 10px; font-variant-numeric: tabular-nums; }
.chip { display: inline-block; font-size: 13px; font-weight: 700; padding: 6px 14px; border-radius: 999px; }
.chip.retard { background: #fee2e2; color: #b91c1c; } .chip.ok { background: #dcfce7; color: #15803d; } .chip.att { background: #f1f5f9; color: #64748b; }
.bar-wrap { margin-top: 18px; }
.bar-cap { font-size: 12.5px; color: #64748b; margin-bottom: 20px; }
.bar { position: relative; height: 16px; background: #e8edf3; border-radius: 8px; }
.bar-f { position: absolute; left: 0; top: 0; bottom: 0; background: #ea580c; border-radius: 8px; min-width: 2px; }
.bar-mark { position: absolute; top: -6px; bottom: -6px; width: 2px; background: #0f172a; }
.bar-mark-l { position: absolute; bottom: calc(100% + 3px); left: 50%; transform: translateX(-50%); white-space: nowrap; font-size: 11.5px; font-weight: 700; color: #0f172a; }
.bar-scale { display: flex; justify-content: space-between; font-size: 11.5px; color: #94a3b8; margin-top: 8px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-top: 22px; }
.tile { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 13px 15px; }
.tile-v { font-size: 22px; font-weight: 800; color: #0f172a; font-variant-numeric: tabular-nums; }
.tile-l { font-size: 12px; color: #64748b; font-weight: 600; margin-top: 3px; }
.sect { font-size: 15px; font-weight: 800; color: #0f172a; margin: 0 0 12px; }
.tbl { width: 100%; border-collapse: collapse; font-size: 13px; background: #fff; border-radius: 10px; overflow: hidden; }
.tbl th { text-align: left; font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: .02em; padding: 9px 12px; border-bottom: 1.5px solid #e2e8f0; white-space: nowrap; }
.tbl td { padding: 8px 12px; border-bottom: 1px solid #f1f5f9; color: #1e293b; }
.tbl td.r, .tbl th.r { text-align: right; font-variant-numeric: tabular-nums; } .tbl .b { font-weight: 700; color: #0f172a; }
.tbl tr.cur { background: #fff7ed; } .tbl .prog-h { width: 180px; }
.tbl tfoot td { border-top: 1.5px solid #e2e8f0; border-bottom: 0; background: #f8fafc; }
.mini { position: relative; height: 9px; background: #eef2f6; border-radius: 5px; }
.mini-f { position: absolute; left: 0; top: 0; bottom: 0; background: #ea580c; border-radius: 5px; }
.mini-m { position: absolute; top: -2px; bottom: -2px; width: 2px; background: #0f172a; }
.note { font-size: 12px; color: #94a3b8; margin-top: 12px; line-height: 1.5; }
@media (max-width: 760px) { .kpis { grid-template-columns: 1fr; gap: 22px; } .kpi-v { font-size: 44px; } }
</style>
