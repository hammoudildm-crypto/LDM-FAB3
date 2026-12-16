<script setup>
import { ref, reactive, computed, inject, onMounted, watch, watchEffect } from 'vue'
import { supabase } from '../supabase'

// Pilotage par la page combinée « Absorption » (filtres partagés). Vide = page autonome.
const props = defineProps({ embedded: Boolean, moisProp: String, laboProp: { type: String, default: '' } })
const emit = defineEmits(['summary'])
import PageHeader from '../components/PageHeader.vue'

const MOIS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc']
const MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0 }
const fr1 = (v) => (Math.round(v * 10) / 10).toFixed(1).replace('.', ',')
const fr2 = (v) => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',')
const fmtB = (v) => Math.round(num(v)).toLocaleString('fr-FR')
const fmtN1 = (v) => num(v).toLocaleString('fr-FR', { maximumFractionDigits: 1 })
const pts = (v) => (v >= 0 ? '+' : '−') + fr1(Math.abs(v)) + ' pts'
// Sous-titre sur 2 lignes (saut explicite ; .ph-sub est réglé en pre-line pour cette page)
const sousTitre = "Absorption = part des lots conditionnés dans le budget 2027 (Site 1). Chaque lot conditionné (statut Terminé/Libéré) pèse la part de son produit (part d'un lot du budget).\nFiltre labo : ramené aux 100 % du périmètre. Objectif proratisé au jour (le 15 d'un mois de 30 j → 50 %). Données partagées (base ProdTrack)."

// ===== Budget de transformation 2027 (Site 1 hors hormone) =====
// Par produit : lot = boîtes théoriques d'un lot ; pdp = lots planifiés 2027 ;
// wa = part d'un lot dans le budget annuel ; wm = part d'un lot dans le budget mensuel (= wa × 12) ;
// wp = part annuelle du produit (= pdp × wa). Σ wp = 100 %.
const PDP_REF = [{"c":"PFABB11","d":"BETASERC® 24mg COM B/60","l":"ABBOTT","lot":11111.0,"pdp":35.99675996759968,"wa":0.0007855314627364954,"wm":0.009426377552837945,"wp":0.028276587511123098},{"c":"PFABB10","d":"DICETEL® 100mg COM PELLI B/20","l":"ABBOTT","lot":19000.0,"pdp":96.0,"wa":0.00046207340761637123,"wm":0.005544880891396455,"wp":0.04435904713117164},{"c":"PFABB12","d":"LIPANTHYL® 160mg COM PELLI B/30","l":"ABBOTT","lot":36000.0,"pdp":24.0,"wa":0.0018524795310043373,"wm":0.02222975437205205,"wp":0.04445950874410409},{"c":"PFGSK03","d":"PANADOL® 1g COM PELLI SEC B/08","l":"GSK","lot":300000.0,"pdp":6.0,"wa":0.003249441199000099,"wm":0.03899329438800119,"wp":0.019496647194000592},{"c":"PFGSK01","d":"PANADOL®EXTRA 500mg/65mg COM PELLI B/16","l":"GSK","lot":190000.0,"pdp":12.0,"wa":0.00260039067001422,"wm":0.031204688040170642,"wp":0.03120468804017064},{"c":"PFGSK02","d":"PANADOL®RHUME+GRIPPE 500mg/25mg/5mg COM PELLI SEC B/16","l":"GSK","lot":44500.0,"pdp":4.0,"wa":0.000921618448341871,"wm":0.011059421380102453,"wp":0.003686473793367484},{"c":"PFJUL01","d":"MEBO ointment 15 G","l":"JULPHAR","lot":38000.0,"pdp":12.458315789473684,"wa":0.0005515931999587072,"wm":0.006619118399504487,"wp":0.006871922272411877},{"c":"PFLDM192","d":"ARIFLY® 10mg COM B/30","l":"LDM Générique","lot":10800.0,"pdp":3.118888888888889,"wa":0.0006574091788582533,"wm":0.00788891014629904,"wp":0.0020503861833945742},{"c":"PFLDM191","d":"ARIFLY® 15mg COM B/30","l":"LDM Générique","lot":10200.0,"pdp":3.0958823529411763,"wa":0.000657409178858253,"wm":0.007888910146299038,"wp":0.002035261475488815},{"c":"PFLDM167","d":"ATOSTINE® 10mg, COM PELLI B/30","l":"LDM Générique","lot":48800.0,"pdp":4.0,"wa":0.001517189188734971,"wm":0.018206270264819652,"wp":0.006068756754939884},{"c":"PFLDM168","d":"ATOSTINE® 20mg, COM PELLI B/30","l":"LDM Générique","lot":24400.0,"pdp":4.0,"wa":0.0011256257267024887,"wm":0.013507508720429866,"wp":0.004502502906809955},{"c":"PFLDM169","d":"ATOSTINE® 40mg, COM PELLI B/30","l":"LDM Générique","lot":12200.0,"pdp":13.0,"wa":0.0011229575637422748,"wm":0.013475490764907297,"wp":0.014598448328649573},{"c":"PFLDM170","d":"ATOSTINE® 80mg, COM PELLI B/30","l":"LDM Générique","lot":6100.0,"pdp":10.0,"wa":0.0011229575637422748,"wm":0.013475490764907297,"wp":0.011229575637422749},{"c":"PFLDM245","d":"CEBREX 100 MG GELULE B/20","l":"LDM Générique","lot":22000.0,"pdp":1.0,"wa":0.0010149084421088013,"wm":0.012178901305305617,"wp":0.0010149084421088013},{"c":"PFLDM247","d":"CEBREX 100 MG GELULE B/30","l":"LDM Générique","lot":14666.0,"pdp":1.0,"wa":0.0009630353211162426,"wm":0.011556423853394913,"wp":0.0009630353211162426},{"c":"PFLDM246","d":"CEBREX 200 MG GELULE B/10","l":"LDM Générique","lot":88000.0,"pdp":4.0,"wa":0.0022483346410111763,"wm":0.026980015692134113,"wp":0.008993338564044705},{"c":"PFLDM248","d":"CEBREX 200 MG GELULE B/30","l":"LDM Générique","lot":22666.67,"pdp":5.176411003468971,"wa":0.0013393173707412704,"wm":0.016071808448895244,"wp":0.006932857175042243},{"c":"PFLDM291","d":"CO-IRBEZART ® 300 MG + 25 MG","l":"LDM Générique","lot":12166.0,"pdp":1.0,"wa":0.0009243320946054164,"wm":0.011091985135264998,"wp":0.0009243320946054164},{"c":"PFLDM290","d":"CO-IRBEZART ®300 MG +12.5 MG","l":"LDM Générique","lot":13083.0,"pdp":2.0,"wa":0.0009243320946054167,"wm":0.011091985135265001,"wp":0.0018486641892108335},{"c":"PFLDM264","d":"GELFEN ® 5% GEL Tube B/01","l":"LDM Générique","lot":15000.0,"pdp":44.0,"wa":0.00036470194291784405,"wm":0.004376423315014129,"wp":0.016046885488385138},{"c":"PFLDM360","d":"GLUPROTEC 100 mg Cp, B/30","l":"LDM Générique","lot":12000.0,"pdp":2.7776666666666667,"wa":0.0007057929085580696,"wm":0.008469514902696835,"wp":0.0019604574356714647},{"c":"PFLDM359","d":"GLUPROTEC 50 mg Cp, B/30","l":"LDM Générique","lot":12000.0,"pdp":5.5555,"wa":0.0007057929085580696,"wm":0.008469514902696835,"wp":0.003921032503494356},{"c":"PFLDM288","d":"IRBEZART ® 150 mg CP PELLICULE","l":"LDM Générique","lot":12200.0,"pdp":1.9945081967213114,"wa":0.0009821194379249316,"wm":0.01178543325509918,"wp":0.001958845269100603},{"c":"PFLDM276","d":"LEVOXINE® 5MG CP PELLICULE","l":"LDM Générique","lot":28000.0,"pdp":5.0,"wa":0.000656779524513534,"wm":0.007881354294162408,"wp":0.0032838976225676698},{"c":"PFLDM166","d":"MIBRAL 10mg GLE B/30","l":"LDM Générique","lot":17000.0,"pdp":4.0,"wa":0.0008514119850423028,"wm":0.010216943820507635,"wp":0.003405647940169211},{"c":"PFLDM165","d":"MIBRAL 5mg GLE B/30","l":"LDM Générique","lot":33000.0,"pdp":4.0,"wa":0.001396170216710523,"wm":0.016754042600526275,"wp":0.005584680866842092},{"c":"PFLDM178","d":"MIBRAVAL 10/160mg COM B/30","l":"LDM Générique","lot":9000.0,"pdp":7.0,"wa":0.0004926987124186192,"wm":0.005912384549023431,"wp":0.0034488909869303344},{"c":"PFLDM177","d":"MIBRAVAL 5/160mg COM B/30","l":"LDM Générique","lot":9000.0,"pdp":15.273333333333333,"wa":0.0005088884749243485,"wm":0.006106661699092184,"wp":0.0077724233070112165},{"c":"PFLDM176","d":"MIBRAVAL 5/80mg COM B/30","l":"LDM Générique","lot":18000.0,"pdp":4.0,"wa":0.0009323654442837132,"wm":0.011188385331404559,"wp":0.003729461777134853},{"c":"PFLDM98","d":"MONTEKAST® 10mg CP PELLI B/30","l":"LDM Générique","lot":15000.0,"pdp":1.0,"wa":0.0005747179034656431,"wm":0.006896614841587718,"wp":0.0005747179034656431},{"c":"PFLDM114","d":"MONTEKAST® 5mg CP A CROQ B/30","l":"LDM Générique","lot":4375.0,"pdp":1.6,"wa":0.0005408731198053354,"wm":0.006490477437664026,"wp":0.0008653969916885368},{"c":"PFLDM188","d":"ONYCAL 250mg COM B/14","l":"LDM Générique","lot":22000.0,"pdp":2.997,"wa":0.001086822262035118,"wm":0.013041867144421416,"wp":0.003257206319319249},{"c":"PFLDM263","d":"ONYCAL ® 1% CREME Tube B/01","l":"LDM Générique","lot":40000.0,"pdp":8.0,"wa":0.000901565467873423,"wm":0.010818785614481076,"wp":0.007212523742987384},{"c":"PFLDM103","d":"ROSUSTINE LDM 10mg COM PELLI B/30","l":"LDM Générique","lot":24000.0,"pdp":7.0,"wa":0.000826348250181008,"wm":0.009916179002172098,"wp":0.005784437751267056},{"c":"PFLDM104","d":"ROSUSTINE LDM® 20mg COM PELLI B/30","l":"LDM Générique","lot":12000.0,"pdp":7.0,"wa":0.0005375625798789214,"wm":0.006450750958547057,"wp":0.0037629380591524494},{"c":"PFLDM202","d":"SPACINOL CP 160 MG","l":"LDM Générique","lot":20000.0,"pdp":38.95,"wa":0.0005874375414971301,"wm":0.007049250497965562,"wp":0.02288069224131322},{"c":"PFLDM201","d":"SPACINOL ® CP 80 MG ORODISPERSIBLE","l":"LDM Générique","lot":41000.0,"pdp":4.0,"wa":0.0008938590674078836,"wm":0.010726308808894604,"wp":0.0035754362696315345},{"c":"PFLDM267","d":"SUPREMASE ® 150mg GLE B/01","l":"LDM Générique","lot":190000.0,"pdp":1.0263157894736843,"wa":0.002756925852400571,"wm":0.033083110228806854,"wp":0.002829476532726902},{"c":"PFLDM266","d":"SUPREMASE ® 50mg GLE B/03","l":"LDM Générique","lot":190000.0,"pdp":1.0263157894736843,"wa":0.003040943979658091,"wm":0.03649132775589709,"wp":0.0031209688212280413},{"c":"PFMEB35","d":"BIOKINE GEL TUBE 100 G","l":"LDM OTC","lot":6000.0,"pdp":58.333333333333336,"wa":8.598024090485615e-05,"wm":0.0010317628908582737,"wp":0.005015514052783276},{"c":"PFMEB98","d":"BIOKINE ROLL ON 5 BILLES MASSANTES 100 G","l":"LDM OTC","lot":5000.0,"pdp":13.0,"wa":5.364512827640364e-05,"wm":0.0006437415393168437,"wp":0.0006973866675932473},{"c":"PFMEB28","d":"PHYTOUX SIROP ADULT 125 ML","l":"LDM OTC","lot":5000.0,"pdp":17.0,"wa":0.00010466454504378501,"wm":0.0012559745405254202,"wp":0.0017792972657443451},{"c":"PFMEB23","d":"PHYTOUX SIROP JUNIOR 125 ML","l":"LDM OTC","lot":5000.0,"pdp":13.11,"wa":0.00010466454504378501,"wm":0.0012559745405254202,"wp":0.0013721521855240215},{"c":"PFMEN03","d":"KETUM 2.5 % GEL","l":"MENARINI","lot":8000.0,"pdp":1.0,"wa":0.00026961389089284835,"wm":0.0032353666907141802,"wp":0.00026961389089284835},{"c":"PFMER05","d":"REBIF ® 44 µg B/12","l":"MERCK","lot":2000.0,"pdp":12.0,"wa":0.0003201028653615159,"wm":0.003841234384338191,"wp":0.003841234384338191},{"c":"PFSER12","d":"BIPRETERAX® 10mg/2,5mg COM PELLI B/01 pillulié de 30","l":"SERVIER","lot":25000.0,"pdp":3.0,"wa":0.0008827316752116778,"wm":0.010592780102540134,"wp":0.0026481950256350335},{"c":"PFSER11","d":"BIPRETERAX® 5mg/1,25mg COM PELLI B/01 pillulié de 30","l":"SERVIER","lot":50000.0,"pdp":24.0,"wa":0.0017352872141939016,"wm":0.020823446570326823,"wp":0.04164689314065364},{"c":"PFSER06","d":"COVERAM 10mg/10mg COM /Pillulier de 30","l":"SERVIER","lot":5000.0,"pdp":15.0,"wa":0.0004410025666136267,"wm":0.00529203079936352,"wp":0.0066150384992044},{"c":"PFSER05","d":"COVERAM 10mg/5mg COM /Pillulier de 30","l":"SERVIER","lot":5000.0,"pdp":30.0,"wa":0.0004410025666136267,"wm":0.00529203079936352,"wp":0.0132300769984088},{"c":"PFSER04","d":"COVERAM 5mg/10mg COM /Pillulier de 30","l":"SERVIER","lot":5000.0,"pdp":9.0,"wa":0.0004410025666136267,"wm":0.00529203079936352,"wp":0.0039690230995226405},{"c":"PFSER03","d":"COVERAM 5mg/5mg COM /Pillulier de 30","l":"SERVIER","lot":10000.0,"pdp":20.0,"wa":0.0005560776980245673,"wm":0.006672932376294807,"wp":0.011121553960491345},{"c":"PFSER08","d":"COVERSYL 10mg COM PELLI /Pillulié de 30","l":"SERVIER","lot":25000.0,"pdp":14.0,"wa":0.0009703060656822877,"wm":0.011643672788187454,"wp":0.013584284919552029},{"c":"PFSER07","d":"COVERSYL 5mg COM PELLI B/30","l":"SERVIER","lot":50000.0,"pdp":21.0,"wa":0.0016716455176115908,"wm":0.02005974621133909,"wp":0.03510455586984341},{"c":"PFSER13","d":"DIAMICRON® 30mg COM B/30","l":"SERVIER","lot":56000.0,"pdp":156.0,"wa":0.0010584475106858828,"wm":0.012701370128230596,"wp":0.1651178116669977},{"c":"PFSER14","d":"DIAMICRON® 60mg COM B/30","l":"SERVIER","lot":8000.0,"pdp":404.0,"wa":0.0005158582485309274,"wm":0.00619029898237113,"wp":0.20840673240649468},{"c":"PFSER01","d":"FLUDEX® 1,5mg COM PELLI B/30","l":"SERVIER","lot":17000.0,"pdp":150.0,"wa":0.0007015738782559229,"wm":0.008418886539071075,"wp":0.10523608173838843},{"c":"PFSER17","d":"FLUTENSIF® 1,5/10 mg comprimé à libération modifiée B/30","l":"SERVIER","lot":19000.0,"pdp":3.0,"wa":0.0011453776759907254,"wm":0.013744532111888705,"wp":0.003436133027972176},{"c":"PFSER16","d":"FLUTENSIF® 1,5/5 mg comprimé à libération modifiée B/30","l":"SERVIER","lot":19000.0,"pdp":3.0,"wa":0.0011453776759907254,"wm":0.013744532111888705,"wp":0.003436133027972176},{"c":"PFSER10","d":"PRETERAX® 2,5mg/0,625mg COM PELLI B/01 pillulié de 30","l":"SERVIER","lot":30000.0,"pdp":3.0,"wa":0.0010553443723280882,"wm":0.01266413246793706,"wp":0.0031660331169842647},{"c":"PFSER02","d":"VASTAREL® 35mg COM PELLI B/60","l":"SERVIER","lot":9000.0,"pdp":44.0,"wa":0.0005866658060393901,"wm":0.007039989672472681,"wp":0.025813295465733164}]
const BUDGET_ANNEE = 2027
// Produits ajoutés au budget par l'utilisateur (table Supabase transformation_budget),
// fusionnés avec le référentiel embarqué pour entrer dans l'absorption.
const budgetAjouts = ref([])
const PDP_ALL = computed(() => budgetAjouts.value.length ? [...PDP_REF, ...budgetAjouts.value] : PDP_REF)
const refByCode = computed(() => Object.fromEntries(PDP_ALL.value.map(p => [p.c, p])))
const LABS_REF = [...new Set(PDP_REF.map(p => p.l))].sort((a, b) => a.localeCompare(b, 'fr'))
const peutEditer = inject('peutEditer', ref(true))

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
  // Réalisé = lots conditionnés (table conditionnement, statut Terminé ou Libéré), reliés au produit via l'OF.
  let cd = await fetchAll('conditionnement', 'id, actif, statut, date_conditionnement, date_fin, ordres_fabrication!inner(numero_lot, produits(code_pf, designation, taille_lot))')
  if (cd.error) cd = await fetchAll('conditionnement', 'id, actif, statut, date_conditionnement, date_fin, ordres_fabrication(numero_lot, produits(code_pf, designation, taille_lot))')
  if (cd.error) cd = await fetchAll('conditionnement', 'id, actif, statut, date_conditionnement, date_fin, ordre_id')
  ofs.value = cd.data || []
  await chargerBudget()
  chargement.value = false
}
// Mappe une ligne de la table transformation_budget vers le format du référentiel.
const rowToRef = (r) => ({ c: r.code_pf, d: r.designation || '', l: r.laboratoire || '', lot: num(r.taille_lot), pdp: num(r.lots_pdp), wa: num(r.wa), wm: num(r.wm) || num(r.wa) * 12, wp: num(r.wp) || num(r.lots_pdp) * num(r.wa), _ajout: true })
async function chargerBudget() {
  const b = await fetchAll('transformation_budget', '*')
  if (b.error) { budgetAjouts.value = []; return }   // table pas encore créée : on ignore
  budgetAjouts.value = (b.data || []).filter(r => r.actif !== false && r.code_pf).map(rowToRef)
}
onMounted(charger)

const ofCode = (o) => (o.produits && o.produits.code_pf) || ''
const ofDes = (o) => (o.produits && o.produits.designation) || ''
const ofTaille = (o) => num(o.produits && o.produits.taille_lot) || null
// Un lot conditionné = un lot dont le conditionnement est terminé (ou libéré). 1 lot = 1 unité.
// On mappe chaque enregistrement vers la même forme qu'un OF (date_fin_fabrication = date de conditionnement),
// et on dédoublonne par numéro de lot, pour réutiliser tel quel le reste du calcul d'absorption.
const ofsLots = computed(() => {
  const seen = new Set(); const out = []
  for (const r of ofs.value) {
    if (r.statut !== 'Terminé' && r.statut !== 'Libéré') continue
    if (r.actif === false) continue
    const of = r.ordres_fabrication || {}
    const lot = of.numero_lot || null
    const date = r.date_fin || r.date_conditionnement
    if (!date) continue
    const k = lot ? 'L' + lot : 'C' + r.id
    if (seen.has(k)) continue
    seen.add(k)
    out.push({ date_fin_fabrication: date, numero_lot: lot, id: r.id, produits: of.produits || null })
  }
  return out
})

// ---- filtres ----
const now = new Date()
const moisSel = ref(now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0'))
const laboSel = ref('')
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

// ===== modèle budget : poids d'un lot donné directement, renormalisé au périmètre (labo) =====
const inLab = (p, l) => !l || p.l === l
// part du périmètre dans le budget total (= 1 sans filtre) : sert à ramener un labo à ses 100 %
const laboShare = (l) => PDP_ALL.value.reduce((s, p) => inLab(p, l) ? s + p.wp : s, 0)
const ofTermine = (o, y, m0) => { const d = new Date(o.date_fin_fabrication); return d.getFullYear() === y && (m0 == null || d.getMonth() === m0) }

// décompte des lots réalisés par produit (mois & année)
const doneMois = computed(() => { const y = annee.value, m = mois0.value, map = {}; for (const o of ofsLots.value) { if (!ofTermine(o, y, m)) continue; const c = ofCode(o); if (refByCode.value[c]) map[c] = (map[c] || 0) + 1 } return map })
const doneAnnee = computed(() => { const y = annee.value, map = {}; for (const o of ofsLots.value) { if (!ofTermine(o, y, null)) continue; const c = ofCode(o); if (refByCode.value[c]) map[c] = (map[c] || 0) + 1 } return map })
const doneMoisM = (y, m, l) => { let map = {}; for (const o of ofsLots.value) { if (!ofTermine(o, y, m)) continue; const c = ofCode(o); const p = refByCode.value[c]; if (!p || (l && p.l !== l)) continue; map[c] = (map[c] || 0) + 1 } return map }

const lotsMois = (y, m, l) => { let n = 0; for (const o of ofsLots.value) { if (!ofTermine(o, y, m)) continue; const p = refByCode.value[ofCode(o)]; if (!p || (l && p.l !== l)) continue; n++ } return n }
const lotsAnnee = (y, l) => { let n = 0; for (let m = 0; m < 12; m++) n += lotsMois(y, m, l); return n }
const lotsPdpAn = (l) => PDP_ALL.value.reduce((s, p) => inLab(p, l) ? s + p.pdp : s, 0)
const realBoitesAnnee = (y, l) => { let s = 0; for (const o of ofsLots.value) { if (!ofTermine(o, y, null)) continue; const p = refByCode.value[ofCode(o)]; if (!p || (l && p.l !== l)) continue; s += p.lot } return s }

// taux réalisés : somme des parts des lots terminés ÷ part du périmètre (× 100)
const absMois = (y, m, l) => { const sh = laboShare(l) || 1; let s = 0; for (const o of ofsLots.value) { if (!ofTermine(o, y, m)) continue; const p = refByCode.value[ofCode(o)]; if (!p || (l && p.l !== l)) continue; s += p.wm } return s / sh * 100 }
const absAnnee = (y, l) => { const sh = laboShare(l) || 1; let s = 0; for (const o of ofsLots.value) { if (!ofTermine(o, y, null)) continue; const p = refByCode.value[ofCode(o)]; if (!p || (l && p.l !== l)) continue; s += p.wa } return s / sh * 100 }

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

const tauxMois = computed(() => absMois(annee.value, mois0.value, laboSel.value))
const cibleMois = computed(() => objADateMois(annee.value, mois0.value))
const ecartMois = computed(() => tauxMois.value - cibleMois.value)
const tauxAnnee = computed(() => absAnnee(annee.value, laboSel.value))
const cibleAnnee = computed(() => objADateAnnee(annee.value))
const ecartAnnee = computed(() => tauxAnnee.value - cibleAnnee.value)

const statut = (ecart) => ecart < -0.05 ? { txt: 'En retard', cls: 'retard' } : { txt: "Dans l'objectif", cls: 'ok' }
const stMois = computed(() => statut(ecartMois.value))
const stAnnee = computed(() => statut(ecartAnnee.value))

// ===== Impact financier : écart (pts) × coût de production mensuel =====
const COUT_KEY = 'prodtrack.condi.coutMensuel'
const COUT_DEFAUT = 140000000
function lireCout() { try { const v = Number(localStorage.getItem(COUT_KEY)); return v > 0 ? v : COUT_DEFAUT } catch (e) { return COUT_DEFAUT } }
const coutMensuel = ref(lireCout())
function majCout(e) {
  const v = Number(String(e.target.value).replace(/[\s\u202f\u00a0]/g, '').replace(',', '.'))
  coutMensuel.value = v > 0 ? v : COUT_DEFAUT
  try { localStorage.setItem(COUT_KEY, String(coutMensuel.value)) } catch (err) { /* stockage indisponible */ }
  e.target.value = fmtB(coutMensuel.value)
}
function resetCout() { coutMensuel.value = COUT_DEFAUT; try { localStorage.removeItem(COUT_KEY) } catch (e) { /* */ } }
const impact = (ecartPts) => ecartPts / 100 * num(coutMensuel.value)
const fmtDA = (v) => (v >= 0 ? '+' : '−') + fmtB(Math.abs(v)) + ' DA'
const fmtMDA = (v) => (v >= 0 ? '+' : '−') + fr2(Math.abs(v) / 1e6) + ' M DA'
const impactCls = (v) => v < -0.5 ? 'neg' : 'pos'

const annuelDetail = computed(() => Array.from({ length: 12 }, (_, m) => ({
  mois: m, label: MOIS[m], lots: lotsMois(annee.value, m, laboSel.value),
  taux: absMois(annee.value, m, laboSel.value), cible: objADateMois(annee.value, m)
})).map(d => ({ ...d, impact: d.cible > 0 || d.taux > 0 ? impact(d.taux - d.cible) : 0 })))
const impactMois = computed(() => impact(ecartMois.value))

// Synchronisation avec les filtres partagés de la page combinée + remontée du résumé
watch(() => props.moisProp, v => { if (props.embedded && v) moisSel.value = v }, { immediate: true })
watch(() => props.laboProp, v => { if (props.embedded) laboSel.value = v || '' }, { immediate: true })
watchEffect(() => emit('summary', {
  tauxMois: tauxMois.value, tauxAnnee: tauxAnnee.value,
  cibleMois: cibleMois.value, ecartMois: ecartMois.value, stMois: stMois.value,
  cibleAnnee: cibleAnnee.value, ecartAnnee: ecartAnnee.value, stAnnee: stAnnee.value,
  impactMois: impactMois.value, labos: labosListe.value, moisOptions: moisOptions.value
}))
// cumul année = somme des écarts mensuels × coût mensuel (mois écoulés + mois en cours)
const impactAnnee = computed(() => annuelDetail.value.reduce((s, d) => s + d.impact, 0))

// ---- par produit, mois sélectionné ----
const parProduitMois = computed(() => {
  const l = laboSel.value, sh = laboShare(l) || 1, done = doneMois.value
  return PDP_ALL.value.filter(p => inLab(p, l) && (done[p.c] || 0) > 0).map(p => {
    const d = done[p.c] || 0, share = p.wm / sh * 100
    return { code: p.c, designation: p.d, labo: p.l, planMois: p.pdp / 12, done: d, share, contrib: d * share }
  }).sort((a, b) => b.contrib - a.contrib)
})

// ---- absorption par produit, année ----
const absParProduit = computed(() => {
  const l = laboSel.value, sh = laboShare(l) || 1, done = doneAnnee.value
  return PDP_ALL.value.filter(p => inLab(p, l) && (done[p.c] || 0) > 0).map(p => {
    const d = done[p.c] || 0, w = p.wa / sh * 100
    return { code: p.c, designation: p.d, labo: p.l, pdp: p.pdp, done: d, wa: w, abs: d * w, boites: d * p.lot }
  }).sort((a, b) => b.abs - a.abs)
})

// ---- produits réalisés mais absents du budget (non comptés dans l'absorption) ----
const horsBudget = computed(() => {
  const y = annee.value, m = mois0.value, map = {}
  for (const o of ofsLots.value) {
    if (!ofTermine(o, y, null)) continue
    const c = ofCode(o)
    if (refByCode.value[c]) continue
    const key = c || '(sans code produit)'
    if (!map[key]) map[key] = { code: key, designation: ofDes(o), taille: ofTaille(o), lotsMois: 0, lotsAn: 0 }
    map[key].lotsAn++
    if (ofTermine(o, y, m)) map[key].lotsMois++
    if (!map[key].designation && ofDes(o)) map[key].designation = ofDes(o)
    if (!map[key].taille && ofTaille(o)) map[key].taille = ofTaille(o)
  }
  return Object.values(map).sort((a, b) => b.lotsAn - a.lotsAn)
})
const horsBudgetMoisTot = computed(() => horsBudget.value.reduce((s, p) => s + p.lotsMois, 0))
const horsBudgetAnTot = computed(() => horsBudget.value.reduce((s, p) => s + p.lotsAn, 0))

// ---- Renseigner un produit hors budget directement dans le tableau ----
const editCode = ref('')
const editForm = reactive({ labo: '', designation: '', taille: '', lotsPdp: '', waPct: '' })
const editMsg = ref('')
const editBusy = ref(false)
function ouvrirEdit(p) {
  editCode.value = p.code; editMsg.value = ''
  editForm.labo = ''; editForm.designation = p.designation || ''
  editForm.taille = p.taille || ''; editForm.lotsPdp = ''; editForm.waPct = ''
}
function annulerEdit() { editCode.value = ''; editMsg.value = '' }
const editWmPct = computed(() => num(editForm.waPct) * 12)                        // % mensuel = % annuel × 12
const editWpPct = computed(() => num(editForm.lotsPdp) * num(editForm.waPct))     // % annuel produit = lots PDP × % annuel
async function integrer(p) {
  editMsg.value = ''
  if (!editForm.labo) { editMsg.value = 'Choisis un laboratoire.'; return }
  if (!(num(editForm.taille) > 0)) { editMsg.value = 'Saisis la taille de lot (> 0).'; return }
  const wa = num(editForm.waPct) / 100
  if (!(wa > 0)) { editMsg.value = "Saisis le « % d'un lot / budget annuel » (> 0)."; return }
  editBusy.value = true
  const row = {
    site: 'Site 1', annee: BUDGET_ANNEE, code_pf: p.code,
    designation: editForm.designation || p.designation || '',
    laboratoire: editForm.labo, taille_lot: num(editForm.taille),
    lots_pdp: num(editForm.lotsPdp), wa, wm: wa * 12, wp: num(editForm.lotsPdp) * wa, actif: true
  }
  let r = await supabase.from('transformation_budget').upsert(row, { onConflict: 'site,annee,code_pf' })
  editBusy.value = false
  if (r.error) {
    const m = r.error.message || 'erreur'
    editMsg.value = /does not exist|relation|schema cache/i.test(m)
      ? 'Table absente : exécute d\'abord la migration 038_transformation_budget.sql dans Supabase.'
      : 'Échec enregistrement : ' + m
    return
  }
  const obj = rowToRef(row)
  const i = budgetAjouts.value.findIndex(x => x.c === p.code)
  if (i >= 0) { const a = budgetAjouts.value.slice(); a[i] = obj; budgetAjouts.value = a }
  else budgetAjouts.value = [...budgetAjouts.value, obj]
  editCode.value = ''
}

const clamp = (v) => Math.max(0, Math.min(100, v))

// ---- Cumul jour par jour du mois sélectionné (part réalisée cumulée) ----
function cumulParJour(y, m0) {
  const jours = new Date(y, m0 + 1, 0).getDate()
  const l = laboSel.value, sh = laboShare(l) || 1
  const daily = new Array(jours + 2).fill(0)
  for (const o of ofsLots.value) {
    const d = new Date(o.date_fin_fabrication)
    if (d.getFullYear() !== y || d.getMonth() !== m0) continue
    const p = refByCode.value[ofCode(o)]; if (!p || (l && p.l !== l)) continue
    daily[d.getDate()] += p.wm / sh * 100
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
    <PageHeader v-if="!embedded" title="Suivi de l'absorption du conditionnement" tone="cyan" :subtitle="sousTitre" />

    <div class="flt">
      <label v-if="!embedded" class="fl">Mois<select v-model="moisSel"><option v-for="o in moisOptions" :key="o.v" :value="o.v">{{ o.label }}</option></select></label>
      <label v-if="!embedded" class="fl">Laboratoire<select v-model="laboSel"><option value="">Tous les laboratoires</option><option v-for="l in labosListe" :key="l" :value="l">{{ l }}</option></select></label>
      <label class="fl">Coût de production mensuel — conditionnement (DA)<span class="cout-in"><input type="text" inputmode="numeric" :value="fmtB(coutMensuel)" @change="majCout" @keyup.enter="$event.target.blur()" /><button v-if="coutMensuel !== COUT_DEFAUT" class="cout-rst" title="Revenir à 140 000 000 DA" @click="resetCout">↺</button></span></label>
      <span class="meth r">Méthode : conditionnement réalisé × budget 2027 (part d'un lot)</span>
    </div>

    <p v-if="chargement" class="muted">Chargement…</p>

    <template v-else>
      <section v-if="!embedded" class="panel">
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
          <div class="tile"><div class="tile-v">{{ fmtB(lotsMois(annee, mois0, laboSel)) }}</div><div class="tile-l">Lots conditionnés (mois)</div></div>
          <div class="tile"><div class="tile-v">{{ fmtB(lotsAnnee(annee, laboSel)) }}</div><div class="tile-l">Lots conditionnés (année {{ annee }})</div></div>
          <div class="tile"><div class="tile-v">{{ fmtB(lotsPdpAn(laboSel)) }}</div><div class="tile-l">Lots PDP 2027 (réf.)</div></div>
          <div class="tile"><div class="tile-v">{{ fmtB(realBoitesAnnee(annee, laboSel)) }}</div><div class="tile-l">Boîtes réalisées (année)</div></div>
        </div>
      </section>

      <section class="panel imp">
        <h3 class="sect">Impact financier — manque ou gain vs coût de production</h3>
        <div class="imp-grid">
          <div class="imp-card" :class="impactCls(impactMois)">
            <div class="imp-l">{{ impactMois < -0.5 ? 'Manque' : 'Gain' }} du mois · {{ MOIS_LONG[mois0] }} {{ annee }}</div>
            <div class="imp-v">{{ fmtDA(impactMois) }}</div>
            <div class="imp-f">écart {{ pts(ecartMois) }} × {{ fmtB(coutMensuel) }} DA</div>
          </div>
          <div class="imp-card" :class="impactCls(impactAnnee)">
            <div class="imp-l">{{ impactAnnee < -0.5 ? 'Manque' : 'Gain' }} cumulé · année {{ annee }}</div>
            <div class="imp-v">{{ fmtDA(impactAnnee) }}</div>
            <div class="imp-f">somme des écarts mensuels × coût mensuel</div>
          </div>
        </div>
        <p class="note">Règle : (taux réalisé − objectif à date) en % × coût de production mensuel. Négatif = manque (retard), positif = gain (avance). Coût modifiable en haut de page, mémorisé sur ce navigateur.{{ laboSel ? ' · laboratoire : ' + laboSel + ' (écart ramené à 100 % du labo, appliqué au coût saisi)' : '' }}</p>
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
          <thead><tr><th>Mois</th><th class="r">Lots conditionnés</th><th class="r">Absorption</th><th class="r">Objectif à date</th><th class="r">Manque / gain</th><th class="prog-h">Avancement</th></tr></thead>
          <tbody>
            <tr v-for="d in annuelDetail" :key="d.mois" :class="{ cur: d.mois === mois0 }">
              <td class="b">{{ d.label }} {{ annee }}</td>
              <td class="r">{{ d.lots ? fmtB(d.lots) : '—' }}</td>
              <td class="r b" :style="{ color: d.taux < d.cible - 0.05 ? '#dc2626' : '#15803d' }">{{ fr1(d.taux) }} %</td>
              <td class="r">{{ fr1(d.cible) }} %</td>
              <td class="r b" :class="'imp-t ' + impactCls(d.impact)">{{ d.impact ? fmtMDA(d.impact) : '—' }}</td>
              <td><div class="mini"><div class="mini-f" :style="{ width: clamp(d.taux) + '%' }"></div><div class="mini-m" :style="{ left: clamp(d.cible) + '%' }"></div></div></td>
            </tr>
          </tbody>
          <tfoot><tr><td class="b">Total {{ annee }}</td><td class="r b">{{ fmtB(lotsAnnee(annee, laboSel)) }}</td><td class="r b">{{ fr1(tauxAnnee) }} %</td><td class="r">{{ fr1(cibleAnnee) }} %</td><td class="r b" :class="'imp-t ' + impactCls(impactAnnee)">{{ fmtMDA(impactAnnee) }}</td><td></td></tr></tfoot>
        </table>
        <p class="note">Absorption = part des lots conditionnés dans le budget du mois (budget 2027). Chaque lot conditionné pèse « part d'un lot / budget mensuel » ; le repère de chaque barre = objectif proratisé au jour.{{ laboSel ? ' · laboratoire : ' + laboSel + ' (ramené à 100 %)' : '' }} « Manque / gain » = (absorption − objectif) × coût mensuel, en millions de DA.</p>
      </section>
      </div>

      <section class="panel" v-if="parProduitMois.length">
        <h3 class="sect">Par produit — {{ MOIS_LONG[mois0] }} {{ annee }}</h3>
        <table class="tbl">
          <thead><tr><th>Produit</th><th>Labo</th><th class="r">Lots PDP / mois</th><th class="r">Lots réalisés</th><th class="r">% 1 lot / mois</th><th class="r">Contribution</th><th class="prog-h">Avancement vs PDP</th></tr></thead>
          <tbody>
            <tr v-for="p in parProduitMois" :key="p.code">
              <td class="b">{{ p.designation }}</td>
              <td>{{ p.labo }}</td>
              <td class="r">{{ fmtN1(p.planMois) }}</td>
              <td class="r b">{{ fmtB(p.done) }}</td>
              <td class="r">{{ fr2(p.share) }} %</td>
              <td class="r b">{{ fr2(p.contrib) }} %</td>
              <td><div class="mini"><div class="mini-f" :style="{ width: clamp(p.planMois > 0 ? p.done / p.planMois * 100 : (p.done ? 100 : 0)) + '%' }"></div></div></td>
            </tr>
          </tbody>
          <tfoot><tr><td class="b">Total {{ MOIS_LONG[mois0] }}</td><td></td><td></td><td class="r b">{{ fmtB(lotsMois(annee, mois0, laboSel)) }}</td><td></td><td class="r b">{{ fr2(tauxMois) }} %</td><td></td></tr></tfoot>
        </table>
        <p class="note">« % 1 lot / mois » = part d'un lot du produit dans le budget mensuel. Contribution = lots conditionnés × % 1 lot / mois ; leur somme = taux mensuel réalisé ({{ fr1(tauxMois) }} %). « Lots PDP / mois » = lots planifiés 2027 ÷ 12.{{ laboSel ? ' · laboratoire : ' + laboSel + ' (ramené à 100 %)' : '' }}</p>
      </section>

      <section class="panel" v-if="absParProduit.length">
        <h3 class="sect">Absorption par produit — année {{ annee }}</h3>
        <table class="tbl">
          <thead><tr><th>Produit</th><th>Labo</th><th class="r">Lots PDP</th><th class="r">Lots réalisés</th><th class="r">% 1 lot / an</th><th class="r">Absorption</th><th class="prog-h">Avancement vs PDP</th></tr></thead>
          <tbody>
            <tr v-for="p in absParProduit" :key="p.code">
              <td class="b">{{ p.code }}<span class="pd-des" v-if="p.designation"> · {{ p.designation }}</span></td>
              <td>{{ p.labo }}</td>
              <td class="r">{{ fmtN1(p.pdp) }}</td>
              <td class="r b">{{ fmtB(p.done) }}</td>
              <td class="r">{{ fr2(p.wa) }} %</td>
              <td class="r b">{{ fr2(p.abs) }} %</td>
              <td><div class="mini"><div class="mini-f" :style="{ width: clamp(p.pdp > 0 ? p.done / p.pdp * 100 : (p.done ? 100 : 0)) + '%' }"></div></div></td>
            </tr>
          </tbody>
          <tfoot><tr><td class="b">Total {{ annee }}</td><td></td><td class="r b">{{ fmtN1(lotsPdpAn(laboSel)) }}</td><td class="r b">{{ fmtB(lotsAnnee(annee, laboSel)) }}</td><td></td><td class="r b">{{ fr1(tauxAnnee) }} %</td><td></td></tr></tfoot>
        </table>
        <p class="note">Absorption annuelle d'un produit = lots conditionnés × « part d'un lot / budget annuel ». La somme de tous les produits = taux annuel réalisé ({{ fr1(tauxAnnee) }} %). L'avancement compare les lots conditionnés aux lots PDP 2027.{{ laboSel ? ' · laboratoire : ' + laboSel + ' (ramené à 100 %)' : '' }}</p>
      </section>

      <section class="panel hb" v-if="horsBudget.length">
        <h3 class="sect">Produits réalisés non intégrés dans l'absorption — {{ annee }}</h3>
        <div class="tbl-scroll">
        <table class="tbl">
          <thead><tr><th>Code</th><th>Produit</th><th class="r">Taille de lot (bt)</th><th class="r">Lots PDP 2027</th><th class="r">% d'un lot / budget annuel</th><th class="r">% d'un lot / budget mensuel</th><th class="r">% annuel du produit</th><th class="r">Lots {{ MOIS_LONG[mois0] }}</th><th class="r">Lots {{ annee }}</th><th v-if="peutEditer"></th></tr></thead>
          <tbody>
            <template v-for="p in horsBudget" :key="p.code">
            <tr>
              <td class="b">{{ p.code }}</td>
              <td>{{ p.designation || '—' }}</td>
              <td class="r">{{ p.taille ? fmtB(p.taille) : '—' }}</td>
              <td class="r hb-vide">—</td>
              <td class="r hb-vide">—</td>
              <td class="r hb-vide">—</td>
              <td class="r hb-vide">—</td>
              <td class="r">{{ p.lotsMois ? fmtB(p.lotsMois) : '—' }}</td>
              <td class="r b">{{ fmtB(p.lotsAn) }}</td>
              <td v-if="peutEditer" class="r"><button class="hb-btn" @click="editCode === p.code ? annulerEdit() : ouvrirEdit(p)">{{ editCode === p.code ? 'Fermer' : '✏️ Renseigner' }}</button></td>
            </tr>
            <tr v-if="peutEditer && editCode === p.code" class="hb-editrow">
              <td :colspan="10">
                <div class="hb-form">
                  <label>Laboratoire<select v-model="editForm.labo"><option value="">—</option><option v-for="l in labosListe" :key="l" :value="l">{{ l }}</option></select></label>
                  <label>Taille de lot (bt)<input type="number" min="0" step="1" v-model="editForm.taille" /></label>
                  <label>Lots PDP 2027<input type="number" min="0" step="0.01" v-model="editForm.lotsPdp" /></label>
                  <label>% d'un lot / budget annuel<input type="number" min="0" step="0.001" v-model="editForm.waPct" placeholder="ex. 0,079" /></label>
                  <div class="hb-calc">% mensuel : <b>{{ fr2(editWmPct) }} %</b><br>% annuel produit : <b>{{ fr2(editWpPct) }} %</b></div>
                  <div class="hb-acts"><button class="hb-ok" :disabled="editBusy" @click="integrer(p)">{{ editBusy ? '…' : 'Intégrer' }}</button><button class="hb-cancel" @click="annulerEdit()">Annuler</button></div>
                </div>
                <p v-if="editMsg" class="hb-msg">{{ editMsg }}</p>
              </td>
            </tr>
            </template>
          </tbody>
          <tfoot><tr><td class="b" colspan="7">Total hors budget</td><td class="r b">{{ horsBudgetMoisTot ? fmtB(horsBudgetMoisTot) : '—' }}</td><td class="r b">{{ fmtB(horsBudgetAnTot) }}</td><td v-if="peutEditer"></td></tr></tfoot>
        </table>
        </div>
        <p class="note">Ces produits ont des lots conditionnés mais ne figurent pas dans le Budget 2027 : leurs lots <strong>ne sont pas comptés</strong> dans le taux d'absorption. La <strong>taille de lot</strong> vient de la production. Clique <strong>✏️ Renseigner</strong> pour saisir le laboratoire, la taille de lot, les lots PDP et le « % d'un lot / budget annuel » (les % mensuel et annuel du produit sont calculés) : à la validation, le produit <strong>entre dans l'absorption</strong> et quitte ce tableau. Saisie partagée avec la transformation (même budget, base ProdTrack). Liste indépendante du filtre laboratoire.</p>
      </section>

      <p v-else class="muted ok-all">✓ Tous les produits conditionnés en {{ annee }} sont intégrés dans le budget.</p>
    </template>
  </div>
</template>

<style scoped>
.tr { padding: 2px; }
/* sous-titre affiché sur 2 lignes (saut explicite respecté, pleine largeur) */
.tr :deep(.ph-sub) { max-width: none; white-space: pre-line; font-size: 13px; line-height: 1.45; margin-top: 4px; }
.pd-des { color: #94a3b8; font-weight: 600; font-size: 12px; }
.hb { border-color: #fcd9bd; background: #fff8f3; }
.hb .sect { color: #c2410c; }
.hb .tbl-scroll { overflow-x: auto; }
.hb-vide { color: #cbd5e1; }
.hb-btn { font-size: 11.5px; font-weight: 700; color: #c2410c; background: #fff; border: 1px solid #fed7aa; border-radius: 7px; padding: 3px 9px; cursor: pointer; white-space: nowrap; }
.hb-btn:hover { background: #fff1e6; }
.hb-editrow td { background: #fffaf5; padding: 11px 12px; }
.hb-form { display: flex; flex-wrap: wrap; gap: 10px 14px; align-items: flex-end; }
.hb-form label { display: flex; flex-direction: column; gap: 3px; font-size: 10.5px; font-weight: 700; color: #7c2d12; text-transform: uppercase; letter-spacing: .02em; }
.hb-form input, .hb-form select { font: inherit; font-size: 13px; padding: 6px 9px; border: 1px solid #fcd9bd; border-radius: 7px; background: #fff; color: #1b2733; }
.hb-form input { width: 120px; }
.hb-form select { min-width: 150px; }
.hb-calc { font-size: 12px; color: #475569; font-weight: 600; align-self: center; line-height: 1.5; }
.hb-calc b { color: #c2410c; }
.hb-acts { display: flex; gap: 8px; align-self: center; margin-left: auto; }
.hb-ok { font-size: 12.5px; font-weight: 800; color: #fff; background: #ea580c; border: 0; border-radius: 7px; padding: 7px 16px; cursor: pointer; }
.hb-ok:disabled { opacity: .5; cursor: default; }
.hb-cancel { font-size: 12.5px; font-weight: 700; color: #64748b; background: #fff; border: 1px solid #e2e8f0; border-radius: 7px; padding: 7px 13px; cursor: pointer; }
.hb-msg { font-size: 12px; color: #b91c1c; margin: 8px 2px 0; font-weight: 600; }
.ok-all { color: #15803d; font-weight: 600; margin: 4px 2px 14px; }
.muted { color: #94a3b8; font-size: 13px; }
.flt { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-end; margin-bottom: 10px; }
.fl { display: flex; flex-direction: column; gap: 3px; font-size: 11.5px; font-weight: 700; color: #64748b; }
.fl select { font: inherit; font-size: 13.5px; color: #1b2733; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; min-width: 170px; }
.meth { font-size: 11px; font-weight: 800; padding: 5px 10px; border-radius: 999px; align-self: center; }
.meth.r { background: #ffedd5; color: #c2410c; } .meth.b { background: #e0f2fe; color: #0369a1; }
.panel { background: #f8fafc; border: 1px solid #e8edf3; border-radius: 12px; padding: 13px 15px; margin-bottom: 10px; }
.kpis { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.kpi-l { font-size: 12.5px; font-weight: 600; color: #475569; } .kpi-sub { color: #94a3b8; font-weight: 600; }
.kpi-v { font-size: 36px; font-weight: 800; color: #0f172a; line-height: 1.04; margin: 1px 0 5px; font-variant-numeric: tabular-nums; }
.chip { display: inline-block; font-size: 11.5px; font-weight: 700; padding: 4px 10px; border-radius: 999px; }
.chip.retard { background: #fee2e2; color: #b91c1c; } .chip.ok { background: #dcfce7; color: #15803d; } .chip.att { background: #f1f5f9; color: #64748b; }
.bar-wrap { margin-top: 10px; }
.bar-cap { font-size: 11.5px; color: #64748b; margin-bottom: 18px; }
.bar { position: relative; height: 11px; background: #e8edf3; border-radius: 6px; }
.bar-f { position: absolute; left: 0; top: 0; bottom: 0; background: #ea580c; border-radius: 6px; min-width: 2px; }
.bar-mark { position: absolute; top: -5px; bottom: -5px; width: 2px; background: #0f172a; }
.bar-mark-l { position: absolute; bottom: calc(100% + 3px); left: 50%; transform: translateX(-50%); white-space: nowrap; font-size: 11px; font-weight: 700; color: #0f172a; }
.bar-scale { display: flex; justify-content: space-between; font-size: 11px; color: #94a3b8; margin-top: 5px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; margin-top: 12px; }
.tile { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 8px 11px; }
.tile-v { font-size: 18px; font-weight: 800; color: #0f172a; font-variant-numeric: tabular-nums; }
.tile-l { font-size: 11px; color: #64748b; font-weight: 600; margin-top: 2px; }
.sect { font-size: 13.5px; font-weight: 800; color: #0f172a; margin: 0 0 8px; }
.tbl { width: 100%; border-collapse: collapse; font-size: 12.5px; background: #fff; border-radius: 9px; overflow: hidden; }
.tbl th { text-align: left; font-size: 10.5px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: .02em; padding: 6px 10px; border-bottom: 1.5px solid #e2e8f0; white-space: nowrap; }
.tbl td { padding: 4px 10px; border-bottom: 1px solid #f1f5f9; color: #1e293b; }
.tbl td.r, .tbl th.r { text-align: right; font-variant-numeric: tabular-nums; } .tbl .b { font-weight: 700; color: #0f172a; }
.tbl tr.cur { background: #fff7ed; } .tbl .prog-h { width: 150px; }
.tbl tfoot td { border-top: 1.5px solid #e2e8f0; border-bottom: 0; background: #f8fafc; }
.mini { position: relative; height: 8px; background: #eef2f6; border-radius: 4px; }
.mini-f { position: absolute; left: 0; top: 0; bottom: 0; background: #ea580c; border-radius: 4px; }
.mini-m { position: absolute; top: -2px; bottom: -2px; width: 2px; background: #0f172a; }
.note { font-size: 11.5px; color: #94a3b8; margin-top: 8px; line-height: 1.45; }
.cum { width: 100%; height: auto; display: block; }
.cg { stroke: #eef2f6; stroke-width: 1; }
.cyl { fill: #94a3b8; font-size: 10px; text-anchor: end; }
.cxl { fill: #94a3b8; font-size: 10px; text-anchor: middle; }
.cobj { stroke: #94a3b8; stroke-width: 1.5; stroke-dasharray: 5 4; }
.creal { fill: none; stroke: #ea580c; stroke-width: 2.5; stroke-linejoin: round; stroke-linecap: round; }
.cdot { fill: #ea580c; }
.leg { display: flex; gap: 18px; margin-top: 6px; }
.lg { display: flex; align-items: center; gap: 7px; font-size: 12px; color: #475569; }
.sw { width: 18px; height: 3px; border-radius: 2px; } .sw-real { background: #ea580c; } .sw-obj { background: #94a3b8; }
.cout-in { display: flex; gap: 4px; align-items: center; }
.cout-in input { font: inherit; font-size: 13.5px; font-weight: 700; color: #1b2733; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; width: 150px; text-align: right; font-variant-numeric: tabular-nums; }
.cout-rst { border: 1px solid #cbd5e1; background: #fff; border-radius: 8px; padding: 6px 9px; cursor: pointer; color: #64748b; font-weight: 700; }
.imp-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.imp-card { border-radius: 10px; padding: 10px 13px; border: 1px solid; }
.imp-card.neg { background: #fef2f2; border-color: #fecaca; } .imp-card.pos { background: #f0fdf4; border-color: #bbf7d0; }
.imp-l { font-size: 12px; font-weight: 700; color: #475569; }
.imp-v { font-size: 26px; font-weight: 800; line-height: 1.1; margin: 3px 0; font-variant-numeric: tabular-nums; }
.imp-card.neg .imp-v { color: #b91c1c; } .imp-card.pos .imp-v { color: #15803d; }
.imp-f { font-size: 11.5px; color: #64748b; }
.imp-t.neg { color: #b91c1c !important; } .imp-t.pos { color: #15803d !important; }
.duo { display: flex; gap: 10px; align-items: stretch; }
.duo > .panel { flex: 1; min-width: 0; margin-bottom: 10px; display: flex; flex-direction: column; }
.duo .tbl { font-size: 12px; } .duo .prog-h { width: 80px; }
.cum2 { order: 2; } .cum2 .cum { flex: 1 1 auto; min-height: 180px; height: 100%; }
@media (max-width: 900px) { .duo { flex-direction: column; align-items: stretch; } .cum2 { order: 0; } .duo > .panel { width: 100%; } .cum2 .cum { min-height: 0; height: auto; } }
@media (max-width: 760px) { .imp-grid { grid-template-columns: 1fr; } .imp-v { font-size: 22px; } .kpis { grid-template-columns: 1fr; gap: 14px; } .kpi-v { font-size: 30px; } }
</style>
