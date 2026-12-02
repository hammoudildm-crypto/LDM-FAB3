<script setup>
import { ref, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'

const MOIS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc']
const MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0 }
const fr1 = (v) => (Math.round(v * 10) / 10).toFixed(1).replace('.', ',')
const fr2 = (v) => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',')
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

const plan = ref([]), ofs = ref([]), ratios = ref([])
const chargement = ref(true)
async function charger() {
  chargement.value = true
  let pr = await fetchAll('plan_production', 'annee, mois, quantite_planifiee, produits(code_pf, taille_lot, pcsu, donneurs_ordre(nom))')
  if (pr.error) pr = await fetchAll('plan_production', 'annee, mois, quantite_planifiee, produits(code_pf, taille_lot, pcsu)')
  if (pr.error) pr = await fetchAll('plan_production', 'annee, mois, quantite_planifiee, produits(taille_lot, pcsu)')
  plan.value = pr.data || []
  let of = await fetchAll('ordres_fabrication', 'date_fin_fabrication, numero_lot, produits(taille_lot, code_pf, donneurs_ordre(nom))')
  if (of.error) of = await fetchAll('ordres_fabrication', 'date_fin_fabrication, numero_lot, produits(taille_lot, code_pf)')
  if (of.error) of = await fetchAll('ordres_fabrication', 'date_fin_fabrication, produits(taille_lot, code_pf)')
  ofs.value = (of.data || []).filter(o => o.date_fin_fabrication)
  const rr = await fetchAll('transformation_ratios', '*')
  ratios.value = rr.error ? [] : (rr.data || [])
  chargement.value = false
}
onMounted(charger)

const planLabo = (r) => (r.produits && r.produits.donneurs_ordre && r.produits.donneurs_ordre.nom) || ''
const ofLabo = (o) => (o.produits && o.produits.donneurs_ordre && o.produits.donneurs_ordre.nom) || ''
const ofCode = (o) => (o.produits && o.produits.code_pf) || ''
// Un lot = un OF : on dédoublonne par numéro de lot (cohérent avec « Production par atelier »).
const ofsLots = computed(() => { const seen = new Set(); const out = []; for (const o of ofs.value) { const k = o.numero_lot ? 'L' + o.numero_lot : 'I' + o.id; if (seen.has(k)) continue; seen.add(k); out.push(o) } return out })

// ---- filtres ----
const now = new Date()
const moisSel = ref(now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0'))
const laboSel = ref('')
const baseObj = ref('pdp')   // boîtes : pdp | lisse
const annee = computed(() => Number(moisSel.value.slice(0, 4)))
const mois0 = computed(() => Number(moisSel.value.slice(5, 7)) - 1)

// ---- ratios de transformation (part d'un lot dans la transformation) ----
// Poids d'un lot par produit : la part exacte de l'année si elle existe, sinon la part
// de référence du produit (fichier des ratios) — appliquée à la réalisation de n'importe quelle année.
const ratioByCode = computed(() => { const exact = {}, any = {}; for (const r of ratios.value) { const c = r.code_pf || ''; exact[Number(r.annee) + '|' + c] = r; if (!(c in any)) any[c] = r } return { exact, any } })
const getRatio = (code, y) => ratioByCode.value.exact[y + '|' + code] || ratioByCode.value.any[code]
const ratioMode = computed(() => ratios.value.length > 0)   // dès que des ratios partagés existent, on s'en sert (plus de PDP boîtes)
const ratioYear = computed(() => { const ys = [...new Set(ratios.value.map(r => Number(r.annee)))]; return ys.length ? Math.max(...ys) : '' })
const lotsPdpRef = computed(() => { const seen = new Set(); let s = 0; for (const r of ratios.value) { const c = r.code_pf || ''; if (seen.has(c)) continue; seen.add(c); if (!laboSel.value || r.laboratoire === laboSel.value) s += num(r.lots_pdp) } return s })
const pctMoisDe = (r, m0) => { const a = r.pct_mois; return Array.isArray(a) ? num(a[m0]) : 0 }

// laboratoires : depuis les ratios (mode ratios) ou les donneurs d'ordre (mode boîtes)
const labosListe = computed(() => {
  const s = new Set()
  if (ratioMode.value) { for (const r of ratios.value) if (r.laboratoire) s.add(r.laboratoire) }
  else { for (const r of plan.value) { const n = planLabo(r); if (n) s.add(n) } for (const o of ofs.value) { const n = ofLabo(o); if (n) s.add(n) } }
  return [...s].sort((a, b) => a.localeCompare(b, 'fr'))
})
const moisOptions = computed(() => {
  const ys = new Set([now.getFullYear(), now.getFullYear() + 1])
  for (const r of plan.value) if (r.annee) ys.add(Number(r.annee))
  for (const o of ofs.value) { const d = new Date(o.date_fin_fabrication); if (!isNaN(d)) ys.add(d.getFullYear()) }
  for (const r of ratios.value) if (r.annee) ys.add(Number(r.annee))
  const arr = [...ys].filter(y => y >= 2000 && y <= 2100).sort((a, b) => a - b)
  const out = []
  for (const y of arr) for (let m = 1; m <= 12; m++) out.push({ v: y + '-' + String(m).padStart(2, '0'), label: MOIS[m - 1] + ' ' + y })
  return out
})

// ---- absorption par ratios ----
const laboOfOk = (o, y) => { if (!laboSel.value) return true; const rr = getRatio(ofCode(o), y); return !!rr && rr.laboratoire === laboSel.value }
const ofTermine = (o, y, m0) => { const d = new Date(o.date_fin_fabrication); return d.getFullYear() === y && (m0 == null || d.getMonth() === m0) }

const absMois = (y, m0) => { let s = 0; for (const o of ofsLots.value) { if (!ofTermine(o, y, m0)) continue; const rr = getRatio(ofCode(o), y); if (!rr || !laboOfOk(o, y)) continue; s += pctMoisDe(rr, m0) } return s * 100 }
const absAnnee = (y) => { let s = 0; for (const o of ofsLots.value) { if (!ofTermine(o, y, null)) continue; const rr = getRatio(ofCode(o), y); if (!rr || !laboOfOk(o, y)) continue; s += num(rr.pct_annee) } return s * 100 }
const lotsMois = (y, m0) => { let n = 0; for (const o of ofsLots.value) { if (!ofTermine(o, y, m0)) continue; if (ratioMode.value) { const rr = getRatio(ofCode(o), y); if (laboSel.value && !(rr && rr.laboratoire === laboSel.value)) continue } n++ } return n }
const lotsAnnee = (y) => { let n = 0; for (let m = 0; m < 12; m++) n += lotsMois(y, m); return n }
const lotsPdpAnnee = (y) => { let s = 0; for (const r of ratios.value) if (Number(r.annee) === y && (!laboSel.value || r.laboratoire === laboSel.value)) s += num(r.lots_pdp); return s }

// ---- absorption par boîtes (repli si pas de ratios pour l'année) ----
const matchLaboB = (nom) => !laboSel.value || nom === laboSel.value
const planMoisBoites = (y, m1) => { let s = 0; for (const r of plan.value) if (num(r.annee) === y && num(r.mois) === m1 && matchLaboB(planLabo(r))) s += num(r.quantite_planifiee); return s }
const planAnneeBoites = (y) => { let s = 0; for (const r of plan.value) if (num(r.annee) === y && matchLaboB(planLabo(r))) s += num(r.quantite_planifiee); return s }
// taille de lot (boîtes) : on privilégie le fichier des ratios (fiable, renseigné), repli sur l'instantané produit de l'OF
const tailleDe = (o, y) => { const rr = getRatio(ofCode(o), y); const t = rr && rr.taille_lot != null ? rr.taille_lot : (o.produits && o.produits.taille_lot); return num(t) }
// filtre laboratoire d'un OF, cohérent avec le comptage des lots : via les ratios en mode ratios, via le donneur d'ordre sinon
const laboOkB = (o, y) => { if (!laboSel.value) return true; if (ratioMode.value) { const rr = getRatio(ofCode(o), y); return !!rr && rr.laboratoire === laboSel.value } return ofLabo(o) === laboSel.value }
const realMoisBoites = (y, m) => { let s = 0; for (const o of ofsLots.value) { const d = new Date(o.date_fin_fabrication); if (d.getFullYear() === y && d.getMonth() === m && laboOkB(o, y)) s += tailleDe(o, y) } return s }
const realAnneeBoites = (y) => { let s = 0; for (const o of ofsLots.value) { const d = new Date(o.date_fin_fabrication); if (d.getFullYear() === y && laboOkB(o, y)) s += tailleDe(o, y) } return s }
// lots planifiés (PDP) d'un produit pour un mois = boîtes planifiées ÷ taille de lot
const planCode = (r) => (r.produits && r.produits.code_pf) || ''
const tailleCode = (code, y) => { const rr = getRatio(code, y); return num(rr && rr.taille_lot) }
const pdpLotsMois = (code, y, m1) => { const t = tailleCode(code, y); if (!t) return 0; let b = 0; for (const r of plan.value) if (planCode(r) === code && num(r.annee) === y && num(r.mois) === m1) b += num(r.quantite_planifiee); return b > 0 ? Math.round(b / t) : 0 }

// objectif proratisé au jour (le 15 d'un mois de 30 j -> 50 %)
function objADateMois(y, m) {
  const cy = now.getFullYear(), cm = now.getMonth()
  if (y < cy || (y === cy && m < cm)) return 100
  if (y > cy || (y === cy && m > cm)) return 0
  return now.getDate() / new Date(y, m + 1, 0).getDate() * 100
}
function objADateAnnee(y) {
  const cy = now.getFullYear()
  if (y < cy) return 100
  if (y > cy) return 0
  const debut = new Date(y, 0, 1), fin = new Date(y + 1, 0, 1)
  return (now - debut) / (fin - debut) * 100
}

// ---- taux (réalisé) : ratios si dispo, sinon boîtes ----
const objMoisB = computed(() => baseObj.value === 'lisse' ? planAnneeBoites(annee.value) / 12 : planMoisBoites(annee.value, mois0.value + 1))
const tauxMois = computed(() => ratioMode.value ? absMois(annee.value, mois0.value) : (objMoisB.value > 0 ? realMoisBoites(annee.value, mois0.value) / objMoisB.value * 100 : 0))
const cibleMois = computed(() => objADateMois(annee.value, mois0.value))
const ecartMois = computed(() => tauxMois.value - cibleMois.value)

const objAnneeB = computed(() => planAnneeBoites(annee.value))
const tauxAnnee = computed(() => ratioMode.value ? absAnnee(annee.value) : (objAnneeB.value > 0 ? realAnneeBoites(annee.value) / objAnneeB.value * 100 : 0))
const cibleAnnee = computed(() => objADateAnnee(annee.value))
const ecartAnnee = computed(() => tauxAnnee.value - cibleAnnee.value)

const actifMois = computed(() => ratioMode.value ? (ratios.value.length > 0) : (objMoisB.value > 0))
const actifAnnee = computed(() => ratioMode.value ? (ratios.value.length > 0) : (objAnneeB.value > 0))
const statut = (ecart, actif) => !actif ? { txt: 'En attente', cls: 'att' } : (ecart < -0.05 ? { txt: 'En retard', cls: 'retard' } : { txt: "Dans l'objectif", cls: 'ok' })
const stMois = computed(() => statut(ecartMois.value, actifMois.value))
const stAnnee = computed(() => statut(ecartAnnee.value, actifAnnee.value))

const annuelDetail = computed(() => Array.from({ length: 12 }, (_, m) => {
  const cible = objADateMois(annee.value, m)
  if (ratioMode.value) { const taux = absMois(annee.value, m); return { mois: m, label: MOIS[m], lots: lotsMois(annee.value, m), taux, cible } }
  const obj = planMoisBoites(annee.value, m + 1), re = realMoisBoites(annee.value, m)
  return { mois: m, label: MOIS[m], obj, re, taux: obj > 0 ? re / obj * 100 : 0, cible }
}))

// ---- absorption par produit (année) : décomposition du taux annuel réalisé ----
const absParProduit = computed(() => {
  const y = annee.value, map = {}
  for (const o of ofsLots.value) {
    if (!ofTermine(o, y, null)) continue
    const rr = getRatio(ofCode(o), y)
    if (!rr || !laboOfOk(o, y)) continue
    const code = ofCode(o)
    if (!map[code]) map[code] = { code, designation: rr.designation || '', labo: rr.laboratoire || '', lots: 0, abs: 0, boites: 0 }
    map[code].lots++
    map[code].abs += num(rr.pct_annee) * 100
    map[code].boites += tailleDe(o, y)
  }
  return Object.values(map).sort((a, b) => b.abs - a.abs)
})

// ---- par produit, mois sélectionné : décomposition du taux mensuel réalisé ----
const parProduitMois = computed(() => {
  const y = annee.value, m = mois0.value, map = {}
  for (const o of ofsLots.value) {
    if (!ofTermine(o, y, m)) continue
    const rr = getRatio(ofCode(o), y)
    if (!rr || !laboOfOk(o, y)) continue
    const code = ofCode(o)
    if (!map[code]) map[code] = { code, designation: rr.designation || '', labo: rr.laboratoire || '', lots: 0, pct1: num(pctMoisDe(rr, m)) * 100, pdp: pdpLotsMois(code, y, m + 1) }
    map[code].lots++
  }
  const arr = Object.values(map)
  for (const p of arr) p.contrib = p.lots * p.pct1
  return arr.sort((a, b) => b.contrib - a.contrib)
})
const pdpMoisTotal = computed(() => parProduitMois.value.reduce((s, p) => s + p.pdp, 0))
const clamp = (v) => Math.max(0, Math.min(100, v))

// ---- Cumul jour par jour du mois sélectionné ----
function cumulParJour(y, m0) {
  const jours = new Date(y, m0 + 1, 0).getDate()
  const daily = new Array(jours + 2).fill(0)
  for (const o of ofsLots.value) {
    const d = new Date(o.date_fin_fabrication)
    if (d.getFullYear() !== y || d.getMonth() !== m0) continue
    const day = d.getDate()
    if (ratioMode.value) { const rr = getRatio(ofCode(o), y); if (!rr || !laboOfOk(o, y)) continue; daily[day] += pctMoisDe(rr, m0) * 100 }
    else { if (!laboOkB(o, y)) continue; daily[day] += tailleDe(o, y) }
  }
  const denom = ratioMode.value ? 1 : (objMoisB.value || 1)
  const cum = []; let acc = 0
  for (let dd = 1; dd <= jours; dd++) { acc += daily[dd]; cum.push(ratioMode.value ? acc : acc / denom * 100) }
  return { jours, cum }
}
const CW = 760, CH = 430, PADL = 40, PADR = 16, PADT = 14, PADB = 30
const cumChart = computed(() => {
  const y = annee.value, m0 = mois0.value
  const { jours, cum } = cumulParJour(y, m0)
  const cy = now.getFullYear(), cm = now.getMonth()
  const jourMax = (y < cy || (y === cy && m0 < cm)) ? jours : ((y > cy || (y === cy && m0 > cm)) ? 0 : Math.min(now.getDate(), jours))
  const xOf = (j) => PADL + (j / jours) * (CW - PADL - PADR)
  const yOf = (p) => PADT + (1 - clamp(p) / 100) * (CH - PADT - PADB)
  let real = xOf(0) + ',' + yOf(0)
  for (let dd = 1; dd <= jourMax; dd++) real += ' ' + xOf(dd) + ',' + yOf(cum[dd - 1])
  const lastReal = jourMax > 0 ? { x: xOf(jourMax), y: yOf(cum[jourMax - 1]) } : null
  const yTicks = [0, 25, 50, 75, 100].map(v => ({ v, y: yOf(v) }))
  const xTicks = []; for (let d = 1; d <= jours; d++) if (d === 1 || d % 5 === 0) xTicks.push({ d, x: xOf(d) })
  const obj = { x1: xOf(0), y1: yOf(0), x2: xOf(jours), y2: yOf(100) }
  return { real, lastReal, yTicks, xTicks, obj, CW, CH, PADL, PADR, jourMax }
})
</script>

<template>
  <div class="tr">
    <PageHeader title="Suivi de l'absorption de la transformation" tone="amber"
      :subtitle="(ratioMode ? 'Absorption = réalisation × ratios partagés : chaque lot terminé (Livraison Vrac) ajoute le poids de son produit dans la transformation (fichier PDP ' + ratioYear + ' — % par lot).' : 'Objectif = PDP, réalisé = tailles de lot des OF terminés (boîtes).') + ' Objectif proratisé au jour (le 15 d\'un mois de 30 j → 50 %). Données partagées (base ProdTrack).'" />

    <div class="flt">
      <label class="fl">Mois<select v-model="moisSel"><option v-for="o in moisOptions" :key="o.v" :value="o.v">{{ o.label }}</option></select></label>
      <label class="fl">Laboratoire<select v-model="laboSel"><option value="">Tous les laboratoires</option><option v-for="l in labosListe" :key="l" :value="l">{{ l }}</option></select></label>
      <label v-if="!ratioMode" class="fl">Base de l'objectif mensuel<select v-model="baseObj"><option value="pdp">PDP du mois</option><option value="lisse">PDP annuel lissé (÷ 12)</option></select></label>
      <span class="meth" :class="ratioMode ? 'r' : 'b'">{{ ratioMode ? 'Méthode : réalisation × ratios partagés (PDP ' + ratioYear + ')' : 'Méthode : boîtes PDP' }}</span>
    </div>

    <p v-if="chargement" class="muted">Chargement…</p>

    <template v-else>
      <section class="panel">
        <div class="kpis">
          <div class="kpi">
            <div class="kpi-l">Taux mensuel réalisé <span class="kpi-sub">· {{ MOIS_LONG[mois0] }} {{ annee }}</span></div>
            <div class="kpi-v">{{ fr1(tauxMois) }} %</div>
            <div class="chip" :class="stMois.cls">{{ stMois.txt }} · objectif à date {{ fr1(cibleMois) }} % · écart {{ pts(ecartMois) }}</div>
            <div class="bar-wrap">
              <div class="bar-cap">Mois — réalisé (orange) contre objectif à date (repère)</div>
              <div class="bar"><div class="bar-f" :style="{ width: clamp(tauxMois) + '%' }"></div><div class="bar-mark" :style="{ left: clamp(cibleMois) + '%' }"><span class="bar-mark-l">objectif {{ Math.round(cibleMois) }} %</span></div></div>
              <div class="bar-scale"><span>0 %</span><span>50 %</span><span>100 %</span></div>
            </div>
          </div>
          <div class="kpi">
            <div class="kpi-l">Taux annuel {{ annee }} réalisé</div>
            <div class="kpi-v">{{ fr1(tauxAnnee) }} %</div>
            <div class="chip" :class="stAnnee.cls">{{ stAnnee.txt }} · objectif à date {{ fr1(cibleAnnee) }} % · écart {{ pts(ecartAnnee) }}</div>
            <div class="bar-wrap">
              <div class="bar-cap">Année — réalisé (orange) contre objectif à date (repère)</div>
              <div class="bar"><div class="bar-f" :style="{ width: clamp(tauxAnnee) + '%' }"></div><div class="bar-mark" :style="{ left: clamp(cibleAnnee) + '%' }"><span class="bar-mark-l">objectif {{ Math.round(cibleAnnee) }} %</span></div></div>
              <div class="bar-scale"><span>0 %</span><span>50 %</span><span>100 %</span></div>
            </div>
          </div>
        </div>
        <div class="tiles">
          <template v-if="ratioMode">
            <div class="tile"><div class="tile-v">{{ fmtB(lotsMois(annee, mois0)) }}</div><div class="tile-l">Lots terminés (mois)</div></div>
            <div class="tile"><div class="tile-v">{{ fmtB(lotsAnnee(annee)) }}</div><div class="tile-l">Lots terminés (année {{ annee }})</div></div>
            <div class="tile"><div class="tile-v">{{ fmtB(lotsPdpRef) }}</div><div class="tile-l">Lots PDP {{ ratioYear }} (réf.)</div></div>
            <div class="tile"><div class="tile-v">{{ fmtB(realAnneeBoites(annee)) }}</div><div class="tile-l">Boîtes réalisées (année)</div></div>
          </template>
          <template v-else>
            <div class="tile"><div class="tile-v">{{ fmtB(realMoisBoites(annee, mois0)) }}</div><div class="tile-l">Réalisé du mois (boîtes)</div></div>
            <div class="tile"><div class="tile-v">{{ fmtB(objMoisB) }}</div><div class="tile-l">Objectif du mois (boîtes)</div></div>
            <div class="tile"><div class="tile-v">{{ fmtB(realAnneeBoites(annee)) }}</div><div class="tile-l">Réalisé année {{ annee }} (boîtes)</div></div>
            <div class="tile"><div class="tile-v">{{ fmtB(objAnneeB) }}</div><div class="tile-l">Objectif année {{ annee }} (boîtes)</div></div>
          </template>
        </div>
      </section>

      <div class="duo">
      <section class="panel cum2">
        <h3 class="sect">Cumul jour par jour — {{ MOIS_LONG[mois0] }} {{ annee }}</h3>
        <svg class="cum" :viewBox="'0 0 ' + cumChart.CW + ' ' + cumChart.CH" preserveAspectRatio="xMidYMid meet">
          <line v-for="t in cumChart.yTicks" :key="'g' + t.v" :x1="cumChart.PADL" :x2="cumChart.CW - cumChart.PADR" :y1="t.y" :y2="t.y" class="cg" />
          <text v-for="t in cumChart.yTicks" :key="'yl' + t.v" :x="cumChart.PADL - 6" :y="t.y + 3" class="cyl">{{ t.v }}%</text>
          <text v-for="t in cumChart.xTicks" :key="'xl' + t.d" :x="t.x" :y="cumChart.CH - 7" class="cxl">{{ t.d }}</text>
          <line :x1="cumChart.obj.x1" :y1="cumChart.obj.y1" :x2="cumChart.obj.x2" :y2="cumChart.obj.y2" class="cobj" />
          <polyline :points="cumChart.real" class="creal" />
          <circle v-if="cumChart.lastReal" :cx="cumChart.lastReal.x" :cy="cumChart.lastReal.y" r="3.5" class="cdot" />
        </svg>
        <div class="leg"><span class="lg"><span class="sw sw-real"></span>Réalisé cumulé</span><span class="lg"><span class="sw sw-obj"></span>Objectif linéaire</span></div>
      </section>

      <section class="panel">
        <h3 class="sect">Année {{ annee }} — mois par mois</h3>
        <table class="tbl">
          <thead v-if="ratioMode"><tr><th>Mois</th><th class="r">Lots terminés</th><th class="r">Absorption</th><th class="r">Objectif à date</th><th class="prog-h">Avancement</th></tr></thead>
          <thead v-else><tr><th>Mois</th><th class="r">Objectif (boîtes)</th><th class="r">Réalisé (boîtes)</th><th class="r">Taux</th><th class="prog-h">Avancement</th></tr></thead>
          <tbody>
            <tr v-for="d in annuelDetail" :key="d.mois" :class="{ cur: d.mois === mois0 }">
              <td class="b">{{ d.label }} {{ annee }}</td>
              <template v-if="ratioMode">
                <td class="r">{{ d.lots ? fmtB(d.lots) : '—' }}</td>
                <td class="r b" :style="{ color: d.taux < d.cible - 0.05 ? '#dc2626' : '#15803d' }">{{ fr1(d.taux) }} %</td>
                <td class="r">{{ fr1(d.cible) }} %</td>
              </template>
              <template v-else>
                <td class="r">{{ d.obj ? fmtB(d.obj) : '—' }}</td>
                <td class="r">{{ d.re ? fmtB(d.re) : '—' }}</td>
                <td class="r b" :style="{ color: d.obj ? (d.taux < d.cible - 0.05 ? '#dc2626' : '#15803d') : '#94a3b8' }">{{ d.obj ? fr1(d.taux) + ' %' : '—' }}</td>
              </template>
              <td><div class="mini"><div class="mini-f" :style="{ width: clamp(d.taux) + '%' }"></div><div class="mini-m" :style="{ left: clamp(d.cible) + '%' }"></div></div></td>
            </tr>
          </tbody>
          <tfoot v-if="ratioMode"><tr><td class="b">Total {{ annee }}</td><td class="r b">{{ fmtB(lotsAnnee(annee)) }}</td><td class="r b">{{ fr1(tauxAnnee) }} %</td><td class="r">{{ fr1(cibleAnnee) }} %</td><td></td></tr></tfoot>
          <tfoot v-else><tr><td class="b">Total {{ annee }}</td><td class="r b">{{ fmtB(objAnneeB) }}</td><td class="r b">{{ fmtB(realAnneeBoites(annee)) }}</td><td class="r b">{{ objAnneeB ? fr1(tauxAnnee) + ' %' : '—' }}</td><td></td></tr></tfoot>
        </table>
        <p class="note">{{ ratioMode
          ? 'Absorption = somme des poids des lots terminés dans la transformation (ratios partagés, fichier PDP ' + ratioYear + '). Chaque lot terminé (OF Livraison Vrac) ajoute le % de son produit ; le repère de chaque barre = objectif proratisé au jour.'
          : 'Objectif = PDP (' + (baseObj === 'lisse' ? 'annuel lissé ÷ 12' : 'du mois') + '). Réalisé = tailles de lot des OF terminés dans le mois. Le repère = objectif proratisé au jour.' }}{{ laboSel ? ' · laboratoire : ' + laboSel : '' }}</p>
      </section>
      </div>

      <section class="panel" v-if="ratioMode && parProduitMois.length">
        <h3 class="sect">Par produit — {{ MOIS_LONG[mois0] }} {{ annee }}</h3>
        <table class="tbl">
          <thead><tr><th>Produit</th><th>Labo</th><th class="r">Lots PDP</th><th class="r">Lots réalisés</th><th class="r">% 1 lot / mois</th><th class="r">Contribution</th><th class="prog-h">Avancement vs PDP</th></tr></thead>
          <tbody>
            <tr v-for="p in parProduitMois" :key="p.code">
              <td class="b">{{ p.designation || p.code }}</td>
              <td>{{ p.labo || '—' }}</td>
              <td class="r">{{ fmtB(p.pdp) }}</td>
              <td class="r b">{{ fmtB(p.lots) }}</td>
              <td class="r">{{ fr2(p.pct1) }} %</td>
              <td class="r b">{{ fr2(p.contrib) }} %</td>
              <td><div class="mini"><div class="mini-f" :style="{ width: clamp(p.pdp > 0 ? p.lots / p.pdp * 100 : (p.lots ? 100 : 0)) + '%' }"></div></div></td>
            </tr>
          </tbody>
          <tfoot><tr><td class="b">Total {{ MOIS_LONG[mois0] }}</td><td></td><td class="r b">{{ fmtB(pdpMoisTotal) }}</td><td class="r b">{{ fmtB(lotsMois(annee, mois0)) }}</td><td></td><td class="r b">{{ fr2(tauxMois) }} %</td><td></td></tr></tfoot>
        </table>
        <p class="note">Contribution d'un produit au mois = lots réalisés × poids d'un lot dans le mois (« % 1 lot / mois », fichier des ratios). La somme des contributions = taux mensuel réalisé ({{ fr1(tauxMois) }} %). « Lots PDP » = lots planifiés du mois ; l'avancement compare le réalisé au PDP.{{ laboSel ? ' · laboratoire : ' + laboSel : '' }}</p>
      </section>

      <section class="panel" v-if="ratioMode && absParProduit.length">
        <h3 class="sect">Absorption par produit — année {{ annee }}</h3>
        <table class="tbl">
          <thead><tr><th>Produit</th><th>Laboratoire</th><th class="r">Lots terminés</th><th class="r">Boîtes</th><th class="r">Absorption</th><th class="prog-h">Part du réalisé</th></tr></thead>
          <tbody>
            <tr v-for="p in absParProduit" :key="p.code">
              <td class="b">{{ p.code }}<span class="pd-des" v-if="p.designation"> · {{ p.designation }}</span></td>
              <td>{{ p.labo || '—' }}</td>
              <td class="r">{{ fmtB(p.lots) }}</td>
              <td class="r">{{ p.boites ? fmtB(p.boites) : '—' }}</td>
              <td class="r b">{{ fr1(p.abs) }} %</td>
              <td><div class="mini"><div class="mini-f" :style="{ width: clamp(tauxAnnee > 0 ? p.abs / tauxAnnee * 100 : 0) + '%' }"></div></div></td>
            </tr>
          </tbody>
          <tfoot><tr><td class="b">Total {{ annee }}</td><td></td><td class="r b">{{ fmtB(lotsAnnee(annee)) }}</td><td class="r b">{{ fmtB(realAnneeBoites(annee)) }}</td><td class="r b">{{ fr1(tauxAnnee) }} %</td><td></td></tr></tfoot>
        </table>
        <p class="note">Absorption annuelle d'un produit = nombre de lots terminés × poids unitaire du produit dans la transformation (% annuel du fichier des ratios). La somme de tous les produits = taux annuel réalisé ({{ fr1(tauxAnnee) }} %). La barre « Part du réalisé » montre la contribution relative de chaque produit.{{ laboSel ? ' · laboratoire : ' + laboSel : '' }}</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.tr { padding: 2px; }
.pd-des { color: #94a3b8; font-weight: 600; font-size: 12px; }
.muted { color: #94a3b8; font-size: 13.5px; }
.flt { display: flex; gap: 14px; flex-wrap: wrap; align-items: flex-end; margin-bottom: 16px; }
.fl { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #64748b; }
.fl select { font: inherit; font-size: 14px; color: #1b2733; padding: 9px 12px; border: 1px solid #cbd5e1; border-radius: 9px; background: #fff; min-width: 190px; }
.meth { font-size: 11.5px; font-weight: 800; padding: 7px 12px; border-radius: 999px; }
.meth.r { background: #ffedd5; color: #c2410c; } .meth.b { background: #e0f2fe; color: #0369a1; }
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
.cum { width: 100%; height: auto; display: block; }
.cg { stroke: #eef2f6; stroke-width: 1; }
.cyl { fill: #94a3b8; font-size: 10px; text-anchor: end; }
.cxl { fill: #94a3b8; font-size: 10px; text-anchor: middle; }
.cobj { stroke: #94a3b8; stroke-width: 1.5; stroke-dasharray: 5 4; }
.creal { fill: none; stroke: #ea580c; stroke-width: 2.5; stroke-linejoin: round; stroke-linecap: round; }
.cdot { fill: #ea580c; }
.leg { display: flex; gap: 20px; margin-top: 10px; }
.lg { display: flex; align-items: center; gap: 7px; font-size: 12.5px; color: #475569; }
.sw { width: 20px; height: 3px; border-radius: 2px; } .sw-real { background: #ea580c; } .sw-obj { background: #94a3b8; }
.duo { display: flex; gap: 12px; align-items: stretch; }
.duo > .panel { flex: 1; min-width: 0; margin-bottom: 12px; display: flex; flex-direction: column; }
.duo .tbl { font-size: 12.5px; } .duo .prog-h { width: 90px; }
.cum2 { order: 2; } .cum2 .cum { flex: 1 1 auto; min-height: 220px; height: 100%; }
@media (max-width: 900px) { .duo { flex-direction: column; align-items: stretch; } .cum2 { order: 0; } .duo > .panel { width: 100%; } .cum2 .cum { min-height: 0; height: auto; } }
@media (max-width: 760px) { .kpis { grid-template-columns: 1fr; gap: 22px; } .kpi-v { font-size: 44px; } }
</style>
