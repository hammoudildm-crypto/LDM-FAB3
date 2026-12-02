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
const fmtN1 = (v) => num(v).toLocaleString('fr-FR', { maximumFractionDigits: 1 })
const pts = (v) => (v >= 0 ? '+' : '−') + fr1(Math.abs(v)) + ' pts'

// ===== Référentiel PDP (WF Calcul COGS-V1 — PDP 2027) =====
// Par produit : lot = boîtes théoriques d'un lot ; lc = coût de transformation STD d'un lot ;
// pm[12] = boîtes planifiées (PDP) par mois. Poids d'un lot = lc / coût de transformation du mois (ou année).
const PDP_REF = [{"c":"PFABB11","d":"BETASERC® 24mg COM B/60","l":"ABBOTT","lot":11111,"lc":1269839.24,"pm":[0,0,0,0,88880,44440,133320,88880,44440,0,0,0]},{"c":"PFABB10","d":"DICETEL® 100mg COM PELLI B/20","l":"ABBOTT","lot":19000,"lc":746957.92,"pm":[0,456000,0,0,0,456000,0,0,0,456000,0,456000]},{"c":"PFABB12","d":"LIPANTHYL® 160mg COM PELLI B/30","l":"ABBOTT","lot":36000,"lc":2994598.33,"pm":[0,0,216000,0,216000,0,0,0,216000,0,0,216000]},{"c":"PFGSK01","d":"PANADOL®EXTRA 500mg/65mg COM PELLI B/16","l":"GSK","lot":190000,"lc":4203623.0,"pm":[0,0,0,570000,190000,0,0,570000,190000,190000,570000,0]},{"c":"PFGSK02","d":"PANADOL®RHUME+GRIPPE 500mg/25mg/5mg COM PELLI SEC B/16","l":"GSK","lot":44500,"lc":1489828.64,"pm":[0,0,178000,0,0,0,0,0,0,0,0,0]},{"c":"PFGSK03","d":"PANADOL® 1g COM PELLI SEC B/08","l":"GSK","lot":300000,"lc":5252836.01,"pm":[900000,0,0,0,0,0,900000,0,0,0,0,0]},{"c":"PFJUL01","d":"MEBO ointment 15 G","l":"JULPHAR","lot":38000,"lc":891669.81,"pm":[0,0,169416,228000,76000,0,0,0,0,0,0,0]},{"c":"PFLDM165","d":"MIBRAL 5mg GLE B/30","l":"LDM Générique","lot":33000,"lc":2256958.27,"pm":[0,0,0,99000,33000,0,0,0,0,0,0,0]},{"c":"PFLDM166","d":"MIBRAL 10mg GLE B/30","l":"LDM Générique","lot":17000,"lc":1376337.43,"pm":[34000,0,0,0,0,0,0,0,34000,0,0,0]},{"c":"PFLDM167","d":"ATOSTINE® 10mg, COM PELLI B/30","l":"LDM Générique","lot":48800,"lc":2452589.7,"pm":[0,0,0,0,0,146400,48800,0,0,0,0,0]},{"c":"PFLDM168","d":"ATOSTINE® 20mg, COM PELLI B/30","l":"LDM Générique","lot":24400,"lc":1819613.59,"pm":[0,0,0,0,0,0,97600,0,0,0,0,0]},{"c":"PFLDM266","d":"SUPREMASE ® 50mg GLE B/03","l":"LDM Générique","lot":190000,"lc":4915792.92,"pm":[0,0,0,0,195000,0,0,0,0,0,0,0]},{"c":"PFLDM267","d":"SUPREMASE ® 150mg GLE B/01","l":"LDM Générique","lot":190000,"lc":4456667.63,"pm":[0,0,0,0,195000,0,0,0,0,0,0,0]},{"c":"PFLDM276","d":"LEVOXINE® 5MG CP PELLICULE","l":"LDM Générique","lot":28000,"lc":1061707.21,"pm":[35000,0,0,0,0,0,0,0,35000,70000,0,0]},{"c":"PFLDM98","d":"MONTEKAST® 10mg CP PELLI B/30","l":"LDM Générique","lot":15000,"lc":929051.71,"pm":[0,0,0,0,0,0,0,0,0,0,15000,0]},{"c":"PFLDM103","d":"ROSUSTINE LDM 10mg COM PELLI B/30","l":"LDM Générique","lot":24000,"lc":1335821.02,"pm":[0,24000,48000,0,0,24000,48000,0,0,24000,0,0]},{"c":"PFLDM104","d":"ROSUSTINE LDM® 20mg COM PELLI B/30","l":"LDM Générique","lot":12000,"lc":868988.82,"pm":[0,0,36000,0,0,0,36000,0,0,12000,0,0]},{"c":"PFLDM114","d":"MONTEKAST® 5mg CP A CROQ B/30","l":"LDM Générique","lot":4375,"lc":874340.43,"pm":[0,0,0,3500,0,0,0,3500,0,0,0,0]},{"c":"PFLDM177","d":"MIBRAVAL 5/160mg COM B/30","l":"LDM Générique","lot":9000,"lc":822636.12,"pm":[0,0,0,27492,0,0,0,27492,0,18328,64148,0]},{"c":"PFLDM178","d":"MIBRAVAL 10/160mg COM B/30","l":"LDM Générique","lot":9000,"lc":796464.8,"pm":[0,0,0,18000,0,0,0,18000,0,0,27000,0]},{"c":"PFLDM245","d":"CEBREX 100 MG GELULE B/20","l":"LDM Générique","lot":22000,"lc":1640635.2,"pm":[0,0,22000,0,0,0,0,0,0,0,0,0]},{"c":"PFLDM246","d":"CEBREX 200 MG GELULE B/10","l":"LDM Générique","lot":88000,"lc":3634512.04,"pm":[0,0,0,176000,0,0,88000,88000,0,0,0,0]},{"c":"PFLDM247","d":"CEBREX 100 MG GELULE B/30","l":"LDM Générique","lot":14666,"lc":1556780.47,"pm":[0,0,14666,0,0,0,0,0,0,0,0,0]},{"c":"PFLDM248","d":"CEBREX 200 MG GELULE B/30","l":"LDM Générique","lot":22666.67,"lc":2165053.33,"pm":[0,0,58666,0,0,0,58666,0,0,0,0,0]},{"c":"PFLDM169","d":"ATOSTINE® 40mg, COM PELLI B/30","l":"LDM Générique","lot":12200,"lc":1815300.41,"pm":[0,0,0,0,48800,0,0,0,109800,0,0,0]},{"c":"PFLDM170","d":"ATOSTINE® 80mg, COM PELLI B/30","l":"LDM Générique","lot":6100,"lc":1815300.41,"pm":[0,0,0,0,24400,0,0,24400,12200,0,0,0]},{"c":"PFLDM176","d":"MIBRAVAL 5/80mg COM B/30","l":"LDM Générique","lot":18000,"lc":1507201.54,"pm":[0,0,0,18000,0,0,0,18000,0,36000,0,0]},{"c":"PFLDM188","d":"ONYCAL 250mg COM B/14","l":"LDM Générique","lot":22000,"lc":1756886.42,"pm":[43956,0,0,0,0,0,0,21978,0,0,0,0]},{"c":"PFLDM191","d":"ARIFLY® 15mg COM B/30","l":"LDM Générique","lot":10200,"lc":1062725.06,"pm":[0,0,0,10526,0,21052,0,0,0,0,0,0]},{"c":"PFLDM192","d":"ARIFLY® 10mg COM B/30","l":"LDM Générique","lot":10800,"lc":1062725.06,"pm":[0,0,0,11228,11228,11228,0,0,0,0,0,0]},{"c":"PFLDM288","d":"IRBEZART ® 150 mg CP PELLICULE","l":"LDM Générique","lot":12200,"lc":1587630.62,"pm":[24333,0,0,0,0,0,0,0,0,0,0,0]},{"c":"PFLDM290","d":"CO-IRBEZART ®300 MG +12.5 MG","l":"LDM Générique","lot":13083,"lc":1494215.35,"pm":[26166,0,0,0,0,0,0,0,0,0,0,0]},{"c":"PFLDM291","d":"CO-IRBEZART ® 300 MG + 25 MG","l":"LDM Générique","lot":12166,"lc":1494215.35,"pm":[12166,0,0,0,0,0,0,0,0,0,0,0]},{"c":"PFLDM359","d":"GLUPROTEC 50 mg Cp, B/30","l":"LDM Générique","lot":12000,"lc":1140939.07,"pm":[0,0,0,0,0,0,0,0,0,66666,0,0]},{"c":"PFLDM360","d":"GLUPROTEC 100 mg Cp, B/30","l":"LDM Générique","lot":12000,"lc":1140939.07,"pm":[0,0,0,0,0,0,0,0,0,16666,16666,0]},{"c":"PFLDM201","d":"SPACINOL ® CP 80 MG ORODISPERSIBLE","l":"LDM Générique","lot":41000,"lc":1444954.63,"pm":[0,0,164000,0,0,0,0,0,0,0,0,0]},{"c":"PFLDM202","d":"SPACINOL CP 160 MG","l":"LDM Générique","lot":20000,"lc":949613.45,"pm":[389500,0,123000,266500,0,0,0,0,0,0,0,0]},{"c":"PFMEB23","d":"PHYTOUX SIROP JUNIOR 125 ML","l":"LDM OTC","lot":5000,"lc":169193.92,"pm":[21850,26220,17480,0,0,0,0,0,0,0,0,0]},{"c":"PFMEB28","d":"PHYTOUX SIROP ADULT 125 ML","l":"LDM OTC","lot":5000,"lc":169193.92,"pm":[30000,25000,30000,0,0,0,0,0,0,0,0,0]},{"c":"PFMEB35","d":"BIOKINE GEL TUBE 100 G","l":"LDM OTC","lot":6000,"lc":138990.08,"pm":[70000,80000,135000,65000,0,0,0,0,0,0,0,0]},{"c":"PFMEB98","d":"BIOKINE ROLL ON 5 BILLES MASSANTES 100 G","l":"LDM OTC","lot":5000,"lc":86719.24,"pm":[40000,25000,0,0,0,0,0,0,0,0,0,0]},{"c":"PFLDM263","d":"ONYCAL ® 1% CREME Tube B/01","l":"LDM Générique","lot":40000,"lc":1457412.29,"pm":[80000,0,0,0,120000,0,120000,0,0,0,0,0]},{"c":"PFLDM264","d":"GELFEN ® 5% GEL Tube B/01","l":"LDM Générique","lot":15000,"lc":589553.52,"pm":[50000,140000,10000,0,0,150000,60000,160000,90000,0,0,0]},{"c":"PFMEN03","d":"KETUM 2.5 % GEL","l":"MENARINI","lot":8000,"lc":435840.34,"pm":[0,0,0,0,0,0,0,0,8000,0,0,0]},{"c":"PFMER05","d":"REBIF ® 44 µg B/12","l":"MERCK","lot":2000,"lc":517457.54,"pm":[0,6000,0,0,0,6000,0,0,6000,0,0,6000]},{"c":"PFSER01","d":"FLUDEX® 1,5mg COM PELLI B/30","l":"SERVIER","lot":17000,"lc":1134118.85,"pm":[153000,357000,0,255000,255000,459000,323000,238000,459000,51000,0,0]},{"c":"PFSER02","d":"VASTAREL® 35mg COM PELLI B/60","l":"SERVIER","lot":9000,"lc":948365.91,"pm":[0,117000,9000,0,135000,0,0,135000,0,0,0,0]},{"c":"PFSER16","d":"FLUTENSIF® 1,5/5 mg comprimé à libération modifiée B/30","l":"SERVIER","lot":19000,"lc":1851543.31,"pm":[0,0,57000,0,0,0,0,0,0,0,0,0]},{"c":"PFSER17","d":"FLUTENSIF® 1,5/10 mg comprimé à libération modifiée B/30","l":"SERVIER","lot":19000,"lc":1851543.31,"pm":[0,0,57000,0,0,0,0,0,0,0,0,0]},{"c":"PFSER14","d":"DIAMICRON® 60mg COM B/30","l":"SERVIER","lot":8000,"lc":833903.01,"pm":[280000,256000,264000,320000,280000,280000,256000,304000,352000,208000,280000,152000]},{"c":"PFSER13","d":"DIAMICRON® 30mg COM B/30","l":"SERVIER","lot":56000,"lc":1711017.64,"pm":[728000,728000,728000,728000,728000,728000,728000,728000,728000,728000,728000,728000]},{"c":"PFSER03","d":"COVERAM 5mg/5mg COM /Pillulier de 30","l":"SERVIER","lot":10000,"lc":898919.16,"pm":[40000,0,40000,40000,10000,30000,40000,0,0,0,0,0]},{"c":"PFSER04","d":"COVERAM 5mg/10mg COM /Pillulier de 30","l":"SERVIER","lot":5000,"lc":712896.16,"pm":[0,15000,0,15000,0,0,0,0,0,15000,0,0]},{"c":"PFSER05","d":"COVERAM 10mg/5mg COM /Pillulier de 30","l":"SERVIER","lot":5000,"lc":712896.16,"pm":[25000,0,25000,5000,20000,25000,25000,25000,0,0,0,0]},{"c":"PFSER06","d":"COVERAM 10mg/10mg COM /Pillulier de 30","l":"SERVIER","lot":5000,"lc":712896.16,"pm":[0,20000,0,20000,0,20000,0,15000,0,0,0,0]},{"c":"PFSER07","d":"COVERSYL 5mg COM PELLI B/30","l":"SERVIER","lot":50000,"lc":2702273.79,"pm":[150000,0,150000,150000,150000,0,150000,150000,150000,0,0,0]},{"c":"PFSER08","d":"COVERSYL 10mg COM PELLI /Pillulié de 30","l":"SERVIER","lot":25000,"lc":1568533.89,"pm":[0,0,50000,0,50000,50000,0,50000,100000,50000,0,0]},{"c":"PFSER10","d":"PRETERAX® 2,5mg/0,625mg COM PELLI B/01 pillulié de 30","l":"SERVIER","lot":30000,"lc":1706001.3,"pm":[30000,30000,0,30000,0,0,0,0,0,0,0,0]},{"c":"PFSER11","d":"BIPRETERAX® 5mg/1,25mg COM PELLI B/01 pillulié de 30","l":"SERVIER","lot":50000,"lc":2805152.83,"pm":[50000,100000,150000,0,150000,150000,150000,150000,150000,150000,0,0]},{"c":"PFSER12","d":"BIPRETERAX® 10mg/2,5mg COM PELLI B/01 pillulié de 30","l":"SERVIER","lot":25000,"lc":1426966.81,"pm":[0,75000,0,0,0,0,0,0,0,0,0,0]},{"c":"PFMER01","d":"LEVOTHYROX® 25 µg B/30","l":"MERCK","lot":100000,"lc":1840129.51,"pm":[0,0,0,0,0,0,0,0,343750,343750,343750,343750]},{"c":"PFMER02","d":"LEVOTHYROX® 50 µg B/30","l":"MERCK","lot":100000,"lc":1840129.51,"pm":[0,0,0,0,0,0,0,0,275000,275000,275000,275000]},{"c":"PFMER03","d":"LEVOTHYROX® 75 µg B/30","l":"MERCK","lot":100000,"lc":1840129.51,"pm":[0,0,0,0,0,0,0,0,268750,268750,268750,268750]},{"c":"PFMER04","d":"LEVOTHYROX® 100 µg B/30","l":"MERCK","lot":100000,"lc":1840129.51,"pm":[0,0,0,0,0,0,0,0,362500,362500,362500,362500]}]
const refByCode = Object.fromEntries(PDP_REF.map(p => [p.c, p]))
const LABS_REF = [...new Set(PDP_REF.map(p => p.l))].sort((a, b) => a.localeCompare(b, 'fr'))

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

const ofs = ref([])
const chargement = ref(true)
async function charger() {
  chargement.value = true
  let of = await fetchAll('ordres_fabrication', 'date_fin_fabrication, numero_lot, produits(code_pf)')
  if (of.error) of = await fetchAll('ordres_fabrication', 'date_fin_fabrication, produits(code_pf)')
  ofs.value = (of.data || []).filter(o => o.date_fin_fabrication)
  chargement.value = false
}
onMounted(charger)

const ofCode = (o) => (o.produits && o.produits.code_pf) || ''
// Un lot = un OF : on dédoublonne par numéro de lot (cohérent avec « Production par atelier »).
const ofsLots = computed(() => { const seen = new Set(); const out = []; for (const o of ofs.value) { const k = o.numero_lot ? 'L' + o.numero_lot : 'I' + o.id; if (seen.has(k)) continue; seen.add(k); out.push(o) } return out })

// ---- filtres ----
const now = new Date()
const moisSel = ref(now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0'))
const laboSel = ref('')
const baseObj = ref('pdp')   // objectif mensuel : pdp (PDP du mois) | avg (mois moyen = année / 12)
const annee = computed(() => Number(moisSel.value.slice(0, 4)))
const mois0 = computed(() => Number(moisSel.value.slice(5, 7)) - 1)

const labosListe = computed(() => LABS_REF)
const moisOptions = computed(() => {
  const ys = new Set([now.getFullYear(), now.getFullYear() + 1, 2026, 2027])
  for (const o of ofs.value) { const d = new Date(o.date_fin_fabrication); if (!isNaN(d)) ys.add(d.getFullYear()) }
  const arr = [...ys].filter(y => y >= 2000 && y <= 2100).sort((a, b) => a - b)
  const out = []
  for (const y of arr) for (let m = 1; m <= 12; m++) out.push({ v: y + '-' + String(m).padStart(2, '0'), label: MOIS[m - 1] + ' ' + y })
  return out
})

// ===== modèle de coûts (identique à la page de référence) =====
const inLab = (p, l) => !l || p.l === l
// coût de transformation PDP : année et mois (lots planifiés × coût d'un lot)
const annualCost = (l) => PDP_REF.reduce((s, p) => inLab(p, l) ? s + p.pm.reduce((a, b) => a + b, 0) / p.lot * p.lc : s, 0)
const planMCost = (l, m) => PDP_REF.reduce((s, p) => inLab(p, l) ? s + p.pm[m] / p.lot * p.lc : s, 0)
// objectif mensuel (dénominateur du taux) : PDP du mois si renseigné, sinon mois moyen (année / 12)
const objectiveMois = (l, m) => {
  const avg = annualCost(l) / 12
  if (baseObj.value === 'avg') return { v: avg, base: 'mois moyen (année / 12)' }
  const p = planMCost(l, m)
  return p > 0 ? { v: p, base: 'PDP du mois' } : { v: avg, base: 'mois moyen (aucun lot PDP ce mois)' }
}

const ofTermine = (o, y, m0) => { const d = new Date(o.date_fin_fabrication); return d.getFullYear() === y && (m0 == null || d.getMonth() === m0) }
// réalisé (coût de transformation) : chaque OF terminé = 1 lot de son produit
const realCostMois = (y, m, l) => { let s = 0; for (const o of ofsLots.value) { if (!ofTermine(o, y, m)) continue; const p = refByCode[ofCode(o)]; if (!p || (l && p.l !== l)) continue; s += p.lc } return s }
const realCostAnnee = (y, l) => { let s = 0; for (const o of ofsLots.value) { if (!ofTermine(o, y, null)) continue; const p = refByCode[ofCode(o)]; if (!p || (l && p.l !== l)) continue; s += p.lc } return s }
const lotsMois = (y, m, l) => { let n = 0; for (const o of ofsLots.value) { if (!ofTermine(o, y, m)) continue; const p = refByCode[ofCode(o)]; if (!p || (l && p.l !== l)) continue; n++ } return n }
const lotsAnnee = (y, l) => { let n = 0; for (let m = 0; m < 12; m++) n += lotsMois(y, m, l); return n }
const lotsPdpAn = (l) => PDP_REF.reduce((s, p) => inLab(p, l) ? s + p.pm.reduce((a, b) => a + b, 0) / p.lot : s, 0)
const realBoitesAnnee = (y, l) => { let s = 0; for (const o of ofsLots.value) { if (!ofTermine(o, y, null)) continue; const p = refByCode[ofCode(o)]; if (!p || (l && p.l !== l)) continue; s += p.lot } return s }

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

// ---- taux réalisés ----
const objM = computed(() => objectiveMois(laboSel.value, mois0.value))
const tauxMois = computed(() => { const o = objM.value.v; return o > 0 ? realCostMois(annee.value, mois0.value, laboSel.value) / o * 100 : 0 })
const cibleMois = computed(() => objADateMois(annee.value, mois0.value))
const ecartMois = computed(() => tauxMois.value - cibleMois.value)
const annualCostSel = computed(() => annualCost(laboSel.value))
const tauxAnnee = computed(() => { const a = annualCostSel.value; return a > 0 ? realCostAnnee(annee.value, laboSel.value) / a * 100 : 0 })
const cibleAnnee = computed(() => objADateAnnee(annee.value))
const ecartAnnee = computed(() => tauxAnnee.value - cibleAnnee.value)

const statut = (ecart, actif) => !actif ? { txt: 'En attente', cls: 'att' } : (ecart < -0.05 ? { txt: 'En retard', cls: 'retard' } : { txt: "Dans l'objectif", cls: 'ok' })
const stMois = computed(() => statut(ecartMois.value, objM.value.v > 0))
const stAnnee = computed(() => statut(ecartAnnee.value, annualCostSel.value > 0))

const annuelDetail = computed(() => Array.from({ length: 12 }, (_, m) => {
  const o = objectiveMois(laboSel.value, m).v
  const taux = o > 0 ? realCostMois(annee.value, m, laboSel.value) / o * 100 : 0
  return { mois: m, label: MOIS[m], lots: lotsMois(annee.value, m, laboSel.value), taux, cible: objADateMois(annee.value, m) }
}))

// ---- décompte des lots réalisés par produit (mois & année) ----
const doneMois = computed(() => { const y = annee.value, m = mois0.value, map = {}; for (const o of ofsLots.value) { if (!ofTermine(o, y, m)) continue; const c = ofCode(o); if (refByCode[c]) map[c] = (map[c] || 0) + 1 } return map })
const doneAnnee = computed(() => { const y = annee.value, map = {}; for (const o of ofsLots.value) { if (!ofTermine(o, y, null)) continue; const c = ofCode(o); if (refByCode[c]) map[c] = (map[c] || 0) + 1 } return map })

// ---- par produit, mois sélectionné (reprend la page de référence) ----
const parProduitMois = computed(() => {
  const l = laboSel.value, m = mois0.value, ov = objM.value.v, done = doneMois.value
  return PDP_REF.filter(p => inLab(p, l)).map(p => {
    const plan = p.pm[m] / p.lot, d = done[p.c] || 0
    const share = ov > 0 ? p.lc / ov * 100 : 0
    return { code: p.c, designation: p.d, labo: p.l, plan, done: d, share, contrib: d * share }
  }).filter(r => r.plan > 0 || r.done > 0).sort((a, b) => b.contrib - a.contrib || b.plan - a.plan)
})
const pdpMoisTotal = computed(() => parProduitMois.value.reduce((s, p) => s + p.plan, 0))

// ---- absorption par produit, année : décomposition du taux annuel réalisé ----
const absParProduit = computed(() => {
  const l = laboSel.value, a = annualCostSel.value, done = doneAnnee.value
  return PDP_REF.filter(p => inLab(p, l)).map(p => {
    const d = done[p.c] || 0
    return { code: p.c, designation: p.d, labo: p.l, lots: d, boites: d * p.lot, abs: a > 0 ? d * p.lc / a * 100 : 0 }
  }).filter(r => r.lots > 0).sort((x, z) => z.abs - x.abs)
})

const clamp = (v) => Math.max(0, Math.min(100, v))

// ---- Cumul jour par jour du mois sélectionné (coût réalisé cumulé / objectif) ----
function cumulParJour(y, m0) {
  const jours = new Date(y, m0 + 1, 0).getDate()
  const ov = objectiveMois(laboSel.value, m0).v || 1
  const daily = new Array(jours + 2).fill(0)
  for (const o of ofsLots.value) {
    const d = new Date(o.date_fin_fabrication)
    if (d.getFullYear() !== y || d.getMonth() !== m0) continue
    const p = refByCode[ofCode(o)]; if (!p || (laboSel.value && p.l !== laboSel.value)) continue
    daily[d.getDate()] += p.lc / ov * 100
  }
  const cum = []; let acc = 0
  for (let dd = 1; dd <= jours; dd++) { acc += daily[dd]; cum.push(acc) }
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
      subtitle="Absorption = coût de transformation réalisé ÷ coût de transformation du mois/année (modèle COGS — PDP 2027). Chaque lot terminé (Livraison Vrac) pèse le coût de transformation STD de son produit. Objectif proratisé au jour (le 15 d'un mois de 30 j → 50 %). Données partagées (base ProdTrack)." />

    <div class="flt">
      <label class="fl">Mois<select v-model="moisSel"><option v-for="o in moisOptions" :key="o.v" :value="o.v">{{ o.label }}</option></select></label>
      <label class="fl">Laboratoire<select v-model="laboSel"><option value="">Tous les laboratoires</option><option v-for="l in labosListe" :key="l" :value="l">{{ l }}</option></select></label>
      <label class="fl">Base de l'objectif mensuel<select v-model="baseObj"><option value="pdp">PDP du mois</option><option value="avg">Mois moyen (année / 12)</option></select></label>
      <span class="meth r">Méthode : réalisation × coût de transformation (PDP 2027)</span>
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
          <div class="tile"><div class="tile-v">{{ fmtB(lotsMois(annee, mois0, laboSel)) }}</div><div class="tile-l">Lots terminés (mois)</div></div>
          <div class="tile"><div class="tile-v">{{ fmtB(lotsAnnee(annee, laboSel)) }}</div><div class="tile-l">Lots terminés (année {{ annee }})</div></div>
          <div class="tile"><div class="tile-v">{{ fmtB(lotsPdpAn(laboSel)) }}</div><div class="tile-l">Lots PDP 2027 (réf.)</div></div>
          <div class="tile"><div class="tile-v">{{ fmtB(realBoitesAnnee(annee, laboSel)) }}</div><div class="tile-l">Boîtes réalisées (année)</div></div>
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
          <thead><tr><th>Mois</th><th class="r">Lots terminés</th><th class="r">Absorption</th><th class="r">Objectif à date</th><th class="prog-h">Avancement</th></tr></thead>
          <tbody>
            <tr v-for="d in annuelDetail" :key="d.mois" :class="{ cur: d.mois === mois0 }">
              <td class="b">{{ d.label }} {{ annee }}</td>
              <td class="r">{{ d.lots ? fmtB(d.lots) : '—' }}</td>
              <td class="r b" :style="{ color: d.taux < d.cible - 0.05 ? '#dc2626' : '#15803d' }">{{ fr1(d.taux) }} %</td>
              <td class="r">{{ fr1(d.cible) }} %</td>
              <td><div class="mini"><div class="mini-f" :style="{ width: clamp(d.taux) + '%' }"></div><div class="mini-m" :style="{ left: clamp(d.cible) + '%' }"></div></div></td>
            </tr>
          </tbody>
          <tfoot><tr><td class="b">Total {{ annee }}</td><td class="r b">{{ fmtB(lotsAnnee(annee, laboSel)) }}</td><td class="r b">{{ fr1(tauxAnnee) }} %</td><td class="r">{{ fr1(cibleAnnee) }} %</td><td></td></tr></tfoot>
        </table>
        <p class="note">Absorption = coût de transformation des lots terminés ÷ coût de transformation du mois (PDP 2027). Chaque lot terminé (OF Livraison Vrac) pèse le coût STD de son produit ; le repère de chaque barre = objectif proratisé au jour.{{ laboSel ? ' · laboratoire : ' + laboSel : '' }}</p>
      </section>
      </div>

      <section class="panel" v-if="parProduitMois.length">
        <h3 class="sect">Par produit — {{ MOIS_LONG[mois0] }} {{ annee }}</h3>
        <table class="tbl">
          <thead><tr><th>Produit</th><th>Labo</th><th class="r">Lots PDP</th><th class="r">Lots réalisés</th><th class="r">% 1 lot / mois</th><th class="r">Contribution</th><th class="prog-h">Avancement vs PDP</th></tr></thead>
          <tbody>
            <tr v-for="p in parProduitMois" :key="p.code">
              <td class="b">{{ p.designation }}</td>
              <td>{{ p.labo }}</td>
              <td class="r">{{ fmtN1(p.plan) }}</td>
              <td class="r b">{{ fmtB(p.done) }}</td>
              <td class="r">{{ fr2(p.share) }} %</td>
              <td class="r b">{{ fr2(p.contrib) }} %</td>
              <td><div class="mini"><div class="mini-f" :style="{ width: clamp(p.plan > 0 ? p.done / p.plan * 100 : (p.done ? 100 : 0)) + '%' }"></div></div></td>
            </tr>
          </tbody>
          <tfoot><tr><td class="b">Total {{ MOIS_LONG[mois0] }}</td><td></td><td class="r b">{{ fmtN1(pdpMoisTotal) }}</td><td class="r b">{{ fmtB(lotsMois(annee, mois0, laboSel)) }}</td><td></td><td class="r b">{{ fr2(tauxMois) }} %</td><td></td></tr></tfoot>
        </table>
        <p class="note">« % 1 lot / mois » = coût de transformation d'un lot ÷ coût de transformation du mois ({{ objM.base }}). Contribution = lots réalisés × % 1 lot / mois ; leur somme = taux mensuel réalisé ({{ fr1(tauxMois) }} %). « Lots PDP » = lots planifiés du mois ; l'avancement compare réalisé/PDP.{{ laboSel ? ' · laboratoire : ' + laboSel : '' }}</p>
      </section>

      <section class="panel" v-if="absParProduit.length">
        <h3 class="sect">Absorption par produit — année {{ annee }}</h3>
        <table class="tbl">
          <thead><tr><th>Produit</th><th>Laboratoire</th><th class="r">Lots terminés</th><th class="r">Boîtes</th><th class="r">Absorption</th><th class="prog-h">Part du réalisé</th></tr></thead>
          <tbody>
            <tr v-for="p in absParProduit" :key="p.code">
              <td class="b">{{ p.code }}<span class="pd-des" v-if="p.designation"> · {{ p.designation }}</span></td>
              <td>{{ p.labo }}</td>
              <td class="r">{{ fmtB(p.lots) }}</td>
              <td class="r">{{ p.boites ? fmtB(p.boites) : '—' }}</td>
              <td class="r b">{{ fr2(p.abs) }} %</td>
              <td><div class="mini"><div class="mini-f" :style="{ width: clamp(tauxAnnee > 0 ? p.abs / tauxAnnee * 100 : 0) + '%' }"></div></div></td>
            </tr>
          </tbody>
          <tfoot><tr><td class="b">Total {{ annee }}</td><td></td><td class="r b">{{ fmtB(lotsAnnee(annee, laboSel)) }}</td><td class="r b">{{ fmtB(realBoitesAnnee(annee, laboSel)) }}</td><td class="r b">{{ fr1(tauxAnnee) }} %</td><td></td></tr></tfoot>
        </table>
        <p class="note">Absorption annuelle d'un produit = lots terminés × coût de transformation d'un lot ÷ coût de transformation de l'année. La somme de tous les produits = taux annuel réalisé ({{ fr1(tauxAnnee) }} %).{{ laboSel ? ' · laboratoire : ' + laboSel : '' }}</p>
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
