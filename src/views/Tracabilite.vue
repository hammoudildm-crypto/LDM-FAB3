<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'

const num = (v, d = 0) => { const n = Number(v); return isFinite(n) ? n : d }
async function fetchAllPaged(make) { const page = 1000; let from = 0, all = []; while (true) { const { data, error } = await make().range(from, from + page - 1); if (error || !data || !data.length) break; all = all.concat(data); if (data.length < page) break; from += page } return all }
const today = new Date().toISOString().slice(0, 10)
function fmtDate(d) { if (!d) return '—'; const t = new Date(String(d).slice(0, 10) + 'T00:00:00'); return isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('fr-FR') }
function fmtN(n) { return num(n).toLocaleString('fr-FR') }

const TYPE_COMP = { matiere_premiere: ['Matière première', '#0f766e', '#ccfbf1'], article_cond: ['Article de cond.', '#4338ca', '#eef2ff'], semi_ouvre: ['Semi-ouvré', '#b45309', '#fef3c7'] }
const REGION = { local: 'Local', national: 'National', export: 'Export' }
const FORMAT_S = { datamatrix_gs1: 'DataMatrix GS1', qr: 'QR Code', autre: 'Autre' }
const STATUT_S = { en_cours: ['En cours', '#1d4ed8', '#dbeafe'], agrege: ['Agrégé', '#6d28d9', '#ede9fe'], exporte: ['Exporté', '#15803d', '#dcfce7'], bloque: ['Bloqué', '#b91c1c', '#fee2e2'] }

const route = useRoute()
const tab = ref('geneal')
onMounted(async () => {
  const q = route.query.impact ? String(route.query.impact) : ''
  if (q) { tab.value = 'impact'; impactInput.value = q }
  await chargerGeneal()
  if (q) { chargerSer(); analyser() }
})

// ---------- GÉNÉALOGIE ----------
const norm = (s) => String(s || '').trim().toUpperCase()
const genCharge = ref(false), genLoading = ref(false)
const composantsAll = ref([]), distributionsAll = ref([]), peseesAll = ref([]), ofsAll = ref([])
async function chargerGeneal() {
  if (genCharge.value || genLoading.value) return
  genLoading.value = true
  // Pesées = source des composants réellement consommés (API + excipient, avec lots)
  // par OF ; OF = produit PF de référence du lot. Permet l'auto-remplissage amont.
  const [rc, rd, rp, rof] = await Promise.all([
    fetchAllPaged(() => supabase.from('lot_genealogie').select('*').eq('actif', true)),
    fetchAllPaged(() => supabase.from('lot_distribution').select('*').eq('actif', true)),
    fetchAllPaged(() => supabase.from('pesees').select('of_numero, produit_libelle, unite, apis, design_excipient, lot_excipient, reel_excipient')),
    fetchAllPaged(() => supabase.from('ordres_fabrication').select('numero_lot, date_fin_fabrication, produits(code_pf, designation)').eq('actif', true))
  ])
  composantsAll.value = rc || []; distributionsAll.value = rd || []; peseesAll.value = rp || []; ofsAll.value = rof || []
  genCharge.value = true; genLoading.value = false
}
const lotsConnus = computed(() => {
  const s = new Set()
  for (const c of composantsAll.value) if (c.lot_pf) s.add(c.lot_pf)
  for (const d of distributionsAll.value) if (d.lot_pf) s.add(d.lot_pf)
  for (const p of peseesAll.value) if (p.of_numero) s.add(String(p.of_numero).trim())
  return [...s].filter(Boolean).sort()
})
const lotsTraces = computed(() => { const s = new Set(); for (const c of composantsAll.value) if (c.lot_pf) s.add(norm(c.lot_pf)); for (const d of distributionsAll.value) if (d.lot_pf) s.add(norm(d.lot_pf)); return s })
const lotsAvecPesees = computed(() => [...new Set(peseesAll.value.map(p => norm(p.of_numero)).filter(Boolean))])
const lotsATracer = computed(() => lotsAvecPesees.value.filter(l => !lotsTraces.value.has(l)).length)
const lotSel = ref('')
const lotInput = ref('')
function explorer() { lotSel.value = lotInput.value.trim() }
const composants = computed(() => composantsAll.value.filter(c => c.lot_pf === lotSel.value))
const distributions = computed(() => distributionsAll.value.filter(d => d.lot_pf === lotSel.value))
// Produit PF : d'abord la généalogie existante, sinon l'OF, sinon la pesée.
function pfDeLot(lot) {
  const k = norm(lot); if (!k) return ''
  const of = ofsAll.value.find(o => norm(o.numero_lot) === k)
  if (of && of.produits) return (of.produits.code_pf || '') + (of.produits.designation ? ' — ' + of.produits.designation : '')
  const p = peseesAll.value.find(x => norm(x.of_numero) === k)
  return p ? (p.produit_libelle || '') : ''
}
const produitPf = computed(() => { const c = composants.value.find(x => x.produit_pf); return c ? c.produit_pf : pfDeLot(lotSel.value) })
const lotFabrique = computed(() => { const of = ofsAll.value.find(o => norm(o.numero_lot) === norm(lotSel.value)); return !!(of && of.date_fin_fabrication) })

// Composants déduits des pesées d'un lot (API lot par lot + excipient).
function composantsDepuisPesees(lot) {
  const k = norm(lot), out = []
  for (const p of peseesAll.value) {
    if (norm(p.of_numero) !== k) continue
    const u = p.unite || 'kg'
    for (const api of (p.apis || [])) {
      const nom = api.nom || 'API'
      const lots = (api.lots || []).filter(l => l && (l.lot || l.reel != null || l.obtenu != null))
      if (lots.length) { for (const l of lots) out.push({ type_composant: 'matiere_premiere', designation_composant: nom, lot_composant: l.lot || null, quantite: l.reel != null ? l.reel : (l.obtenu != null ? l.obtenu : null), unite: u }) }
      else if (api.total_reel != null) out.push({ type_composant: 'matiere_premiere', designation_composant: nom, lot_composant: null, quantite: api.total_reel, unite: u })
    }
    if (p.design_excipient || p.lot_excipient || p.reel_excipient != null) out.push({ type_composant: 'matiere_premiere', designation_composant: p.design_excipient || 'Excipient', lot_composant: p.lot_excipient || null, quantite: p.reel_excipient != null ? p.reel_excipient : null, unite: u })
  }
  return out
}
const cleComp = (c) => norm(c.lot_composant) + '|' + norm(c.designation_composant)
const composantsProposes = computed(() => {
  if (!lotSel.value) return []
  const deja = new Set(composants.value.map(cleComp)), vus = new Set(), out = []
  for (const c of composantsDepuisPesees(lotSel.value)) { const cle = cleComp(c); if (deja.has(cle) || vus.has(cle)) continue; vus.add(cle); out.push(c) }
  return out
})
const importing = ref(false)
async function importerPesees() {
  const props = composantsProposes.value
  if (!props.length || !lotSel.value) return
  importing.value = true
  const pf = produitPf.value || pfDeLot(lotSel.value) || null
  const rows = props.map(c => ({ lot_pf: lotSel.value, produit_pf: pf, type_composant: c.type_composant, lot_composant: c.lot_composant, designation_composant: c.designation_composant, quantite: c.quantite == null ? null : num(c.quantite), unite: c.unite || null }))
  const r = await supabase.from('lot_genealogie').insert(rows)
  importing.value = false
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  genCharge.value = false; await chargerGeneal()
}
const genKpi = computed(() => ({ lots: lotsTraces.value.size, composants: composantsAll.value.length, distributions: distributionsAll.value.length, aTracer: lotsATracer.value }))

const cForm = reactive({ type_composant: 'matiere_premiere', lot_composant: '', designation_composant: '', quantite: '', unite: 'kg', produit_pf: '' })
const cOpen = ref(false)
function cNouveau() { Object.assign(cForm, { type_composant: 'matiere_premiere', lot_composant: '', designation_composant: '', quantite: '', unite: 'kg', produit_pf: produitPf.value || '' }); cOpen.value = true }
async function cEnregistrer() {
  if (!lotSel.value) { alert('Sélectionnez d\'abord un lot PF.'); return }
  if (!cForm.lot_composant && !cForm.designation_composant) { alert('Renseignez le lot ou la désignation du composant.'); return }
  const r = await supabase.from('lot_genealogie').insert({ lot_pf: lotSel.value, produit_pf: cForm.produit_pf || produitPf.value || null, type_composant: cForm.type_composant, lot_composant: cForm.lot_composant || null, designation_composant: cForm.designation_composant || null, quantite: cForm.quantite === '' ? null : num(cForm.quantite), unite: cForm.unite || null })
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  cOpen.value = false; genCharge.value = false; await chargerGeneal()
}
async function cSupprimer(c) { if (!confirm('Supprimer ce lien ?')) return; await supabase.from('lot_genealogie').update({ actif: false }).eq('id', c.id); genCharge.value = false; await chargerGeneal() }

const dForm = reactive({ destination: '', region: 'national', quantite: '', date_expedition: today })
const dOpen = ref(false)
function dNouveau() { Object.assign(dForm, { destination: '', region: 'national', quantite: '', date_expedition: today }); dOpen.value = true }
async function dEnregistrer() {
  if (!lotSel.value) { alert('Sélectionnez d\'abord un lot PF.'); return }
  if (!dForm.destination) { alert('Renseignez la destination.'); return }
  const r = await supabase.from('lot_distribution').insert({ lot_pf: lotSel.value, destination: dForm.destination, region: dForm.region, quantite: dForm.quantite === '' ? null : num(dForm.quantite), date_expedition: dForm.date_expedition || null })
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  dOpen.value = false; genCharge.value = false; await chargerGeneal()
}
async function dSupprimer(d) { if (!confirm('Supprimer cette expédition ?')) return; await supabase.from('lot_distribution').update({ actif: false }).eq('id', d.id); genCharge.value = false; await chargerGeneal() }

// ---------- SÉRIALISATION ----------
const serCharge = ref(false), serLoading = ref(false), serials = ref([])
async function chargerSer() {
  if (serCharge.value || serLoading.value) return
  serLoading.value = true
  const r = await fetchAllPaged(() => supabase.from('serialisation').select('*').eq('actif', true))
  serials.value = (r || []).sort((a, b) => String(b.date_serialisation || '').localeCompare(String(a.date_serialisation || '')) || b.id - a.id)
  serCharge.value = true; serLoading.value = false
}
const serKpi = computed(() => { const l = serials.value; return { lots: l.length, unites: l.reduce((s, x) => s + num(x.nb_unites), 0), exportes: l.filter(x => x.statut === 'exporte').length } })
const sForm = reactive({ id: null, lot_pf: '', produit: '', nb_unites: '', serie_debut: '', serie_fin: '', format: 'datamatrix_gs1', statut: 'en_cours', date_serialisation: today, hub_notifie: false })
const sOpen = ref(false)
function sNouveau() { Object.assign(sForm, { id: null, lot_pf: '', produit: '', nb_unites: '', serie_debut: '', serie_fin: '', format: 'datamatrix_gs1', statut: 'en_cours', date_serialisation: today, hub_notifie: false }); sOpen.value = true }
function sEditer(s) { Object.assign(sForm, { id: s.id, lot_pf: s.lot_pf || '', produit: s.produit || '', nb_unites: s.nb_unites ?? '', serie_debut: s.serie_debut || '', serie_fin: s.serie_fin || '', format: s.format || 'datamatrix_gs1', statut: s.statut || 'en_cours', date_serialisation: s.date_serialisation || today, hub_notifie: !!s.hub_notifie }); sOpen.value = true }
async function sEnregistrer() {
  if (!sForm.lot_pf) { alert('Renseignez le lot.'); return }
  const row = { lot_pf: sForm.lot_pf, produit: sForm.produit || null, nb_unites: sForm.nb_unites === '' ? null : num(sForm.nb_unites), serie_debut: sForm.serie_debut || null, serie_fin: sForm.serie_fin || null, format: sForm.format, statut: sForm.statut, date_serialisation: sForm.date_serialisation || null, hub_notifie: !!sForm.hub_notifie }
  const r = sForm.id ? await supabase.from('serialisation').update(row).eq('id', sForm.id) : await supabase.from('serialisation').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  sOpen.value = false; serCharge.value = false; await chargerSer()
}
async function sSupprimer(s) { if (!confirm('Supprimer cet enregistrement ?')) return; await supabase.from('serialisation').update({ actif: false }).eq('id', s.id); serCharge.value = false; await chargerSer() }

// ---------- ANALYSE D'IMPACT (RAPPEL) ----------
// À partir d'un lot PF rappelé : composants consommés (amont), AUTRES lots PF
// ayant partagé un même lot de composant (périmètre élargi d'un rappel), et
// toutes les expéditions à récupérer (aval). Réutilise la généalogie déjà chargée.
const impactInput = ref(''), impactLot = ref('')
function analyser() { impactLot.value = impactInput.value.trim(); if (impactLot.value) chargerSer() }
const REGION_LBL = { local: 'Local', national: 'National', export: 'Export' }
const impProduit = computed(() => pfDeLot(impactLot.value))
const impComposants = computed(() => composantsAll.value.filter(c => norm(c.lot_pf) === norm(impactLot.value)))
const impSerials = computed(() => serials.value.filter(s => norm(s.lot_pf) === norm(impactLot.value)))
// Lots PF (hors lot rappelé) partageant au moins un lot de composant.
const impLotsPartages = computed(() => {
  const comps = new Set(impComposants.value.map(c => norm(c.lot_composant)).filter(Boolean))
  if (!comps.size) return []
  const map = {}
  for (const c of composantsAll.value) {
    if (!c.lot_composant || !comps.has(norm(c.lot_composant))) continue
    if (norm(c.lot_pf) === norm(impactLot.value)) continue
    const k = c.lot_pf; if (!k) continue
    const e = map[k] || (map[k] = { lot_pf: k, produit_pf: c.produit_pf || pfDeLot(k), partages: new Set() })
    e.partages.add((c.designation_composant || 'composant') + ' · ' + (c.lot_composant || '—'))
  }
  return Object.values(map).map(x => ({ lot_pf: x.lot_pf, produit_pf: x.produit_pf, partages: [...x.partages] })).sort((a, b) => String(a.lot_pf).localeCompare(String(b.lot_pf)))
})
const impLotsConcernes = computed(() => [...new Set([impactLot.value, ...impLotsPartages.value.map(x => x.lot_pf)].filter(Boolean).map(l => l))])
const impDistributions = computed(() => {
  const set = new Set(impLotsConcernes.value.map(norm))
  return distributionsAll.value.filter(d => set.has(norm(d.lot_pf))).sort((a, b) => String(b.date_expedition || '').localeCompare(String(a.date_expedition || '')))
})
const impSynthese = computed(() => {
  const dd = impDistributions.value, regions = new Set(dd.map(d => d.region).filter(Boolean))
  return {
    lotsAffectes: impLotsConcernes.value.length, lotsPartages: impLotsPartages.value.length,
    destinations: new Set(dd.map(d => norm(d.destination)).filter(Boolean)).size, expeditions: dd.length,
    quantite: dd.reduce((s, d) => s + num(d.quantite), 0), unites: impSerials.value.reduce((s, x) => s + num(x.nb_unites), 0),
    regions: [...regions].map(r => REGION_LBL[r] || r), export: regions.has('export')
  }
})

// Export du dossier de rappel en PDF (jsPDF + autotable, import dynamique).
const exportPDF = ref(false)
async function exporterPDF() {
  if (!impactLot.value) return
  exportPDF.value = true
  try {
    const { jsPDF } = await import('jspdf')
    const am = await import('jspdf-autotable')
    const autoTable = am.default || am
    const doc = new jsPDF({ unit: 'pt', format: 'a4' })
    const runTable = (opts) => { if (typeof autoTable === 'function') autoTable(doc, opts); else doc.autoTable(opts) }
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight()
    const s = impSynthese.value, grave = s.export
    const dstr = new Date().toLocaleDateString('fr-FR') + ' ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
    const need = (yy, h = 80) => { if (yy > H - h) { doc.addPage(); return 50 } return yy }
    // La police standard de jsPDF ne rend pas l'espace fine insécable (séparateur
    // de milliers fr) — on la remplace par une espace normale.
    const fmtP = (n) => fmtN(n).replace(/[  ]/g, ' ')
    // Bandeau titre
    doc.setFillColor(grave ? 185 : 220, grave ? 28 : 38, grave ? 28 : 38); doc.rect(0, 0, W, 66, 'F')
    doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.text('DOSSIER DE RAPPEL DE LOT', 40, 30)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10)
    doc.text('Lot ' + impactLot.value + (impProduit.value ? '  —  ' + impProduit.value : ''), 40, 50)
    doc.setFontSize(9); doc.text('Édité le ' + dstr, W - 40, 30, { align: 'right' })
    if (grave) { doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text('EXPORT CONCERNÉ', W - 40, 50, { align: 'right' }) }
    // Synthèse
    let y = 90
    doc.setTextColor(15, 23, 42); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text('Synthèse du périmètre', 40, y)
    runTable({
      startY: y + 8, theme: 'grid',
      head: [['Lots PF concernés', 'Expéditions', 'Destinations', 'Quantité distribuée', 'Export touché']],
      body: [[String(s.lotsAffectes), String(s.expeditions), String(s.destinations), fmtP(s.quantite), grave ? 'OUI' : 'non']],
      headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85], fontStyle: 'bold', fontSize: 8, halign: 'center' },
      bodyStyles: { fontSize: 11, fontStyle: 'bold', halign: 'center' },
      columnStyles: { 4: { textColor: grave ? [185, 28, 28] : [21, 128, 61] } }, margin: { left: 40, right: 40 }
    })
    y = doc.lastAutoTable.finalY + 4
    if (s.regions.length) { doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(100, 116, 139); doc.text('Régions touchées : ' + s.regions.join(', '), 40, y + 10); y += 18 }
    // Composants
    y = need(y + 14); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(15, 23, 42); doc.text('Composants du lot rappelé', 40, y)
    runTable({
      startY: y + 8, head: [['Type', 'Désignation', 'Lot composant', 'Quantité']],
      body: impComposants.value.length ? impComposants.value.map(c => [(TYPE_COMP[c.type_composant] || [c.type_composant])[0], c.designation_composant || '—', c.lot_composant || '—', c.quantite != null ? fmtP(c.quantite) + ' ' + (c.unite || '') : '—']) : [['—', 'Aucun composant enregistré', '—', '—']],
      styles: { fontSize: 9, cellPadding: 4 }, headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 8 }, margin: { left: 40, right: 40 }
    })
    y = doc.lastAutoTable.finalY
    // Lots partagés
    if (impLotsPartages.value.length) {
      y = need(y + 18); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(15, 23, 42); doc.text('Autres lots partageant un composant (périmètre élargi)', 40, y)
      runTable({ startY: y + 8, head: [['Lot PF', 'Produit', 'Composant(s) partagé(s)']], body: impLotsPartages.value.map(l => [l.lot_pf, l.produit_pf || '—', l.partages.join(' ; ')]), styles: { fontSize: 9, cellPadding: 4 }, headStyles: { fillColor: [180, 83, 9], textColor: 255, fontSize: 8 }, margin: { left: 40, right: 40 } })
      y = doc.lastAutoTable.finalY
    }
    // Expéditions
    y = need(y + 18); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(15, 23, 42); doc.text('Expéditions à récupérer (' + impDistributions.value.length + ')', 40, y)
    runTable({
      startY: y + 8, head: [['Lot PF', 'Destination', 'Région', 'Quantité', 'Date']],
      body: impDistributions.value.length ? impDistributions.value.map(d => [d.lot_pf, d.destination || '—', REGION_LBL[d.region] || d.region || '—', fmtP(d.quantite), fmtDate(d.date_expedition)]) : [['—', 'Aucune expédition enregistrée', '—', '—', '—']],
      styles: { fontSize: 9, cellPadding: 4 }, headStyles: { fillColor: [109, 40, 217], textColor: 255, fontSize: 8 }, columnStyles: { 3: { halign: 'right' } }, margin: { left: 40, right: 40 }
    })
    // Pied de page
    const pc = doc.internal.getNumberOfPages()
    for (let i = 1; i <= pc; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(148, 163, 184); doc.text('ProdTrack — Dossier de rappel · ' + dstr, 40, H - 20); doc.text(i + ' / ' + pc, W - 40, H - 20, { align: 'right' }) }
    doc.save('Rappel_' + String(impactLot.value).replace(/[^\w-]/g, '_') + '.pdf')
  } catch (e) { alert('Erreur export PDF : ' + (e && e.message ? e.message : e)) } finally { exportPDF.value = false }
}
</script>

<template>
  <div class="trac">
    <PageHeader title="Traçabilité & généalogie" tone="violet" subtitle="Généalogie amont↔aval des lots (composants et distribution) et sérialisation track & trace." />

    <nav class="ctab-bar">
      <button class="ctab" :class="{ on: tab === 'geneal' }" @click="tab = 'geneal'; chargerGeneal()"><span>🧬</span>Généalogie des lots</button>
      <button class="ctab" :class="{ on: tab === 'impact' }" @click="tab = 'impact'; chargerGeneal()"><span>🚨</span>Analyse d'impact (rappel)</button>
      <button class="ctab" :class="{ on: tab === 'serial' }" @click="tab = 'serial'; chargerSer()"><span>🔖</span>Sérialisation</button>
    </nav>

    <!-- ===== GÉNÉALOGIE ===== -->
    <div v-show="tab === 'geneal'">
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ genKpi.lots }}</div><div class="tile-l">Lots tracés</div></div>
        <div class="tile"><div class="tile-v">{{ genKpi.composants }}</div><div class="tile-l">Liens composants</div></div>
        <div class="tile"><div class="tile-v">{{ genKpi.distributions }}</div><div class="tile-l">Expéditions</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: genKpi.aTracer ? '#b45309' : '#15803d' }">{{ genKpi.aTracer }}</div><div class="tile-l">Lots à tracer (pesées)</div></div>
      </div>
      <section class="card">
        <div class="lot-pick">
          <input v-model="lotInput" list="dl-lots" class="f-in big" type="search" placeholder="N° de lot PF à explorer…" @keyup.enter="explorer" />
          <datalist id="dl-lots"><option v-for="l in lotsConnus" :key="l" :value="l" /></datalist>
          <button class="btn primary" @click="explorer">Explorer</button>
        </div>

        <p v-if="genLoading" class="muted-sm">Chargement…</p>
        <p v-else-if="!lotSel" class="muted-sm">Saisissez un n° de lot de produit fini pour voir sa généalogie (composants en amont, distribution en aval).</p>

        <div v-else class="arbre">
          <!-- Amont -->
          <div class="niveau">
            <div class="niv-head amont"><span>⬆ Composants (amont)</span><button class="btn sm" @click="cNouveau">+ composant</button></div>
            <div v-if="composantsProposes.length" class="import-box">
              <div class="import-head">
                <span class="import-t">⟳ {{ composantsProposes.length }} composant(s) détecté(s) dans les pesées de ce lot</span>
                <button class="btn primary sm" :disabled="importing" @click="importerPesees">{{ importing ? 'Import…' : 'Importer tout' }}</button>
              </div>
              <div class="import-list">
                <span v-for="(c, i) in composantsProposes" :key="i" class="imp-chip"><b>{{ c.designation_composant }}</b> · Lot {{ c.lot_composant || '—' }}<template v-if="c.quantite != null"> · {{ fmtN(c.quantite) }} {{ c.unite }}</template></span>
              </div>
            </div>
            <div v-if="cOpen" class="miniform">
              <div class="mf-grid">
                <label>Type<select v-model="cForm.type_composant"><option v-for="(m, k) in TYPE_COMP" :key="k" :value="k">{{ m[0] }}</option></select></label>
                <label>N° de lot composant<input v-model="cForm.lot_composant" /></label>
                <label>Désignation<input v-model="cForm.designation_composant" /></label>
                <label>Quantité<input type="number" v-model="cForm.quantite" /></label>
                <label>Unité<input v-model="cForm.unite" /></label>
                <label>Produit PF<input v-model="cForm.produit_pf" /></label>
              </div>
              <div class="mf-act"><button class="btn sm" @click="cOpen = false">Annuler</button><button class="btn primary sm" @click="cEnregistrer">Ajouter</button></div>
            </div>
            <div v-if="composants.length" class="chips">
              <div v-for="c in composants" :key="c.id" class="chip amont">
                <span class="chip-bdg" :style="{ color: (TYPE_COMP[c.type_composant] || [])[1], background: (TYPE_COMP[c.type_composant] || [])[2] }">{{ (TYPE_COMP[c.type_composant] || [c.type_composant])[0] }}</span>
                <div class="chip-main"><b>{{ c.designation_composant || '—' }}</b><span class="chip-sub">Lot {{ c.lot_composant || '—' }}<template v-if="c.quantite"> · {{ fmtN(c.quantite) }} {{ c.unite }}</template></span></div>
                <button class="ic del" @click="cSupprimer(c)" title="Supprimer">🗑</button>
              </div>
            </div>
            <p v-else class="muted-sm">Aucun composant enregistré.</p>
          </div>

          <div class="fleche">↓</div>
          <!-- PF -->
          <div class="pf-node"><span class="pf-ico">📦</span><div><div class="pf-lot">Lot PF : {{ lotSel }} <span v-if="lotFabrique" class="pf-fab">✓ OF fabriqué</span></div><div v-if="produitPf" class="pf-prod">{{ produitPf }}</div></div></div>
          <div class="fleche">↓</div>

          <!-- Aval -->
          <div class="niveau">
            <div class="niv-head aval"><span>⬇ Distribution (aval)</span><button class="btn sm" @click="dNouveau">+ expédition</button></div>
            <div v-if="dOpen" class="miniform">
              <div class="mf-grid">
                <label>Destination<input v-model="dForm.destination" placeholder="Client / grossiste / hôpital" /></label>
                <label>Région<select v-model="dForm.region"><option v-for="(l, k) in REGION" :key="k" :value="k">{{ l }}</option></select></label>
                <label>Quantité<input type="number" v-model="dForm.quantite" /></label>
                <label>Date d'expédition<input type="date" v-model="dForm.date_expedition" /></label>
              </div>
              <div class="mf-act"><button class="btn sm" @click="dOpen = false">Annuler</button><button class="btn primary sm" @click="dEnregistrer">Ajouter</button></div>
            </div>
            <div v-if="distributions.length" class="chips">
              <div v-for="d in distributions" :key="d.id" class="chip aval">
                <span class="chip-bdg" style="color:#6d28d9;background:#ede9fe">{{ REGION[d.region] || d.region }}</span>
                <div class="chip-main"><b>{{ d.destination }}</b><span class="chip-sub">{{ fmtDate(d.date_expedition) }}<template v-if="d.quantite"> · {{ fmtN(d.quantite) }} boîtes</template></span></div>
                <button class="ic del" @click="dSupprimer(d)" title="Supprimer">🗑</button>
              </div>
            </div>
            <p v-else class="muted-sm">Aucune expédition enregistrée.</p>
          </div>
        </div>
      </section>
    </div>

    <!-- ===== ANALYSE D'IMPACT (RAPPEL) ===== -->
    <div v-show="tab === 'impact'">
      <section class="card">
        <div class="lot-pick">
          <input v-model="impactInput" list="dl-lots-imp" class="f-in big" type="search" placeholder="N° de lot PF rappelé…" @keyup.enter="analyser" />
          <datalist id="dl-lots-imp"><option v-for="l in lotsConnus" :key="l" :value="l" /></datalist>
          <button class="btn danger" @click="analyser">Analyser l'impact</button>
        </div>
        <p v-if="genLoading" class="muted-sm">Chargement…</p>
        <p v-else-if="!impactLot" class="muted-sm">Saisissez le n° de lot d'un produit fini rappelé pour évaluer le périmètre : composants concernés, autres lots partageant un composant, et toutes les expéditions à récupérer.</p>

        <div v-else>
          <div class="imp-actions"><button class="btn" :disabled="exportPDF" @click="exporterPDF">{{ exportPDF ? 'Génération…' : '⬇ Exporter le dossier (PDF)' }}</button></div>
          <!-- Bandeau de synthèse -->
          <div class="imp-synth" :class="{ grave: impSynthese.export }">
            <div class="is-lot"><span class="is-ico">🚨</span><div><div class="is-lot-n">Lot rappelé : {{ impactLot }}</div><div v-if="impProduit" class="is-lot-p">{{ impProduit }}</div></div></div>
            <div class="is-metrics">
              <div class="is-m"><div class="is-v">{{ impSynthese.lotsAffectes }}</div><div class="is-l">Lots PF concernés</div></div>
              <div class="is-m"><div class="is-v">{{ impSynthese.expeditions }}</div><div class="is-l">Expéditions</div></div>
              <div class="is-m"><div class="is-v">{{ impSynthese.destinations }}</div><div class="is-l">Destinations</div></div>
              <div class="is-m"><div class="is-v">{{ fmtN(impSynthese.quantite) }}</div><div class="is-l">Quantité distribuée</div></div>
              <div class="is-m"><div class="is-v" :style="{ color: impSynthese.export ? '#b91c1c' : '#15803d' }">{{ impSynthese.export ? 'OUI' : 'non' }}</div><div class="is-l">Export touché</div></div>
            </div>
          </div>
          <div v-if="impSynthese.regions.length" class="imp-reg">Régions : <b v-for="r in impSynthese.regions" :key="r" class="reg-pill">{{ r }}</b></div>

          <!-- Composants du lot rappelé -->
          <h4 class="imp-h">Composants du lot rappelé ({{ impComposants.length }})</h4>
          <div v-if="impComposants.length" class="chips">
            <div v-for="c in impComposants" :key="c.id" class="chip amont">
              <span class="chip-bdg" :style="{ color: (TYPE_COMP[c.type_composant] || [])[1], background: (TYPE_COMP[c.type_composant] || [])[2] }">{{ (TYPE_COMP[c.type_composant] || [c.type_composant])[0] }}</span>
              <div class="chip-main"><b>{{ c.designation_composant || '—' }}</b><span class="chip-sub">Lot {{ c.lot_composant || '—' }}<template v-if="c.quantite"> · {{ fmtN(c.quantite) }} {{ c.unite }}</template></span></div>
            </div>
          </div>
          <p v-else class="muted-sm">Aucun composant enregistré pour ce lot (importez-les depuis l'onglet Généalogie).</p>

          <!-- Lots partageant un composant -->
          <h4 class="imp-h">Autres lots partageant un composant <span class="imp-warn" v-if="impLotsPartages.length">⚠ périmètre élargi</span></h4>
          <table v-if="impLotsPartages.length" class="tbl">
            <thead><tr><th>Lot PF</th><th>Produit</th><th>Composant(s) partagé(s)</th></tr></thead>
            <tbody>
              <tr v-for="l in impLotsPartages" :key="l.lot_pf">
                <td class="mono"><b>{{ l.lot_pf }}</b></td>
                <td class="dim">{{ l.produit_pf || '—' }}</td>
                <td><span v-for="(p, i) in l.partages" :key="i" class="share-pill">{{ p }}</span></td>
              </tr>
            </tbody>
          </table>
          <p v-else class="muted-sm">Aucun autre lot ne partage un composant de ce lot — rappel circonscrit à ce lot.</p>

          <!-- Distribution à rappeler -->
          <h4 class="imp-h">Expéditions à récupérer ({{ impDistributions.length }})</h4>
          <table v-if="impDistributions.length" class="tbl">
            <thead><tr><th>Lot PF</th><th>Destination</th><th>Région</th><th class="r">Quantité</th><th>Date</th></tr></thead>
            <tbody>
              <tr v-for="d in impDistributions" :key="d.id" :class="{ 'row-rappel': norm(d.lot_pf) === norm(impactLot) }">
                <td class="mono"><b>{{ d.lot_pf }}</b></td>
                <td>{{ d.destination }}</td>
                <td><span class="bdg" :class="'reg-' + d.region">{{ REGION_LBL[d.region] || d.region }}</span></td>
                <td class="r">{{ fmtN(d.quantite) }}</td>
                <td class="dim">{{ fmtDate(d.date_expedition) }}</td>
              </tr>
            </tbody>
          </table>
          <p v-else class="muted-sm">Aucune expédition enregistrée pour les lots concernés.</p>
        </div>
      </section>
    </div>

    <!-- ===== SÉRIALISATION ===== -->
    <div v-show="tab === 'serial'">
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ serKpi.lots }}</div><div class="tile-l">Lots sérialisés</div></div>
        <div class="tile"><div class="tile-v">{{ fmtN(serKpi.unites) }}</div><div class="tile-l">Unités sérialisées</div></div>
        <div class="tile"><div class="tile-v" style="color:#15803d">{{ serKpi.exportes }}</div><div class="tile-l">Lots exportés (hub)</div></div>
      </div>
      <section class="card">
        <div class="sec-head"><h3 class="card-title" style="margin:0">Sérialisation — track &amp; trace</h3><button class="btn primary" @click="sNouveau">+ Nouveau lot sérialisé</button></div>
        <div v-if="sOpen" class="miniform">
          <div class="mf-grid">
            <label>N° de lot<input v-model="sForm.lot_pf" /></label>
            <label>Produit<input v-model="sForm.produit" /></label>
            <label>Nb d'unités<input type="number" v-model="sForm.nb_unites" /></label>
            <label>Série début<input v-model="sForm.serie_debut" /></label>
            <label>Série fin<input v-model="sForm.serie_fin" /></label>
            <label>Format<select v-model="sForm.format"><option v-for="(l, k) in FORMAT_S" :key="k" :value="k">{{ l }}</option></select></label>
            <label>Statut<select v-model="sForm.statut"><option v-for="(m, k) in STATUT_S" :key="k" :value="k">{{ m[0] }}</option></select></label>
            <label>Date<input type="date" v-model="sForm.date_serialisation" /></label>
            <label class="chk"><input type="checkbox" v-model="sForm.hub_notifie" /> Hub national notifié</label>
          </div>
          <div class="mf-act"><button class="btn sm" @click="sOpen = false">Annuler</button><button class="btn primary sm" @click="sEnregistrer">Enregistrer</button></div>
        </div>
        <p v-if="serLoading" class="muted-sm">Chargement…</p>
        <table v-else-if="serials.length" class="tbl">
          <thead><tr><th>Lot</th><th>Produit</th><th class="r">Unités</th><th>Série</th><th>Format</th><th>Statut</th><th>Hub</th><th>Date</th><th></th></tr></thead>
          <tbody>
            <tr v-for="s in serials" :key="s.id">
              <td class="mono"><b>{{ s.lot_pf }}</b></td>
              <td>{{ s.produit || '—' }}</td>
              <td class="r">{{ fmtN(s.nb_unites) }}</td>
              <td class="mono dim">{{ s.serie_debut || '—' }}<template v-if="s.serie_fin"> → {{ s.serie_fin }}</template></td>
              <td class="dim">{{ FORMAT_S[s.format] || s.format }}</td>
              <td><span class="bdg" :style="{ color: (STATUT_S[s.statut] || [])[1], background: (STATUT_S[s.statut] || [])[2] }">{{ (STATUT_S[s.statut] || [s.statut])[0] }}</span></td>
              <td><span v-if="s.hub_notifie" class="oui">✓</span><span v-else class="dim">—</span></td>
              <td class="dim">{{ fmtDate(s.date_serialisation) }}</td>
              <td class="r nowrap"><button class="ic" @click="sEditer(s)" title="Éditer">✎</button><button class="ic del" @click="sSupprimer(s)" title="Supprimer">🗑</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted-sm">Aucun lot sérialisé.</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.trac { padding: 2px; }
.muted-sm { color: #94a3b8; font-size: 13px; padding: 10px 2px; }
.ctab-bar { display: flex; gap: 2px; border-bottom: 2px solid #e2e8f0; margin: 0 0 18px; overflow-x: auto; }
.ctab { border: 0; background: none; font: inherit; font-size: 14px; font-weight: 700; color: #64748b; padding: 11px 16px; cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 7px; border-bottom: 2px solid transparent; margin-bottom: -2px; }
.ctab:hover { color: #7c3aed; }
.ctab.on { color: #7c3aed; border-bottom-color: #7c3aed; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 16px; }
.tile { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; }
.tile-v { font-size: 25px; font-weight: 800; color: #0f172a; line-height: 1.05; font-variant-numeric: tabular-nums; }
.tile-l { font-size: 12.5px; color: #64748b; font-weight: 600; margin-top: 4px; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px 18px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.card-title { font-size: 15px; font-weight: 800; color: #0f172a; }
.lot-pick { display: flex; gap: 10px; margin-bottom: 8px; }
.f-in { padding: 8px 11px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; font-weight: 600; }
.f-in.big { flex: 1; font-size: 15px; }
.sec-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.btn { border: 1px solid #cbd5e1; background: #fff; color: #334155; font-weight: 700; font-size: 13px; padding: 8px 13px; border-radius: 9px; cursor: pointer; }
.btn:hover { background: #f8fafc; } .btn.sm { padding: 6px 11px; font-size: 12.5px; }
.btn.primary { background: #7c3aed; border-color: #7c3aed; color: #fff; } .btn.primary:hover { background: #6d28d9; }
.miniform { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin: 10px 0; }
.mf-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 11px 14px; }
.mf-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #475569; }
.mf-grid label.chk { flex-direction: row; align-items: center; gap: 7px; }
.mf-grid input, .mf-grid select { font: inherit; font-size: 13.5px; font-weight: 500; color: #1b2733; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.mf-grid label.chk input { width: auto; }
.mf-act { display: flex; justify-content: flex-end; gap: 9px; margin-top: 12px; }
.arbre { margin-top: 10px; }
.niveau { }
.niv-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 13px; font-weight: 800; margin-bottom: 10px; }
.niv-head.amont { color: #0f766e; } .niv-head.aval { color: #6d28d9; }
.chips { display: flex; flex-direction: column; gap: 8px; }
.chip { display: flex; align-items: center; gap: 11px; padding: 10px 12px; border: 1px solid #e2e8f0; border-radius: 10px; background: #fff; }
.chip.amont { border-left: 3px solid #0f766e; } .chip.aval { border-left: 3px solid #7c3aed; }
.chip-bdg { font-size: 11px; font-weight: 800; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.chip-main { flex: 1; min-width: 0; } .chip-main b { font-size: 13.5px; } .chip-sub { display: block; font-size: 12px; color: #94a3b8; font-weight: 600; margin-top: 1px; }
.fleche { text-align: center; font-size: 20px; color: #cbd5e1; margin: 4px 0; }
.pf-node { display: flex; align-items: center; gap: 13px; background: linear-gradient(135deg, #f5f3ff, #ede9fe); border: 1.5px solid #c4b5fd; border-radius: 12px; padding: 14px 18px; }
.pf-ico { font-size: 26px; } .pf-lot { font-size: 17px; font-weight: 800; color: #5b21b6; } .pf-prod { font-size: 13px; color: #6d28d9; font-weight: 600; margin-top: 1px; }
.pf-fab { font-size: 11px; font-weight: 800; color: #15803d; background: #dcfce7; padding: 2px 8px; border-radius: 999px; vertical-align: middle; margin-left: 6px; }
.import-box { background: linear-gradient(135deg, #f0fdfa, #ecfeff); border: 1px dashed #5eead4; border-radius: 11px; padding: 11px 13px; margin-bottom: 12px; }
.import-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.import-t { font-size: 12.5px; font-weight: 800; color: #0f766e; }
.import-list { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 9px; }
.imp-chip { font-size: 11.5px; font-weight: 600; color: #0f766e; background: #fff; border: 1px solid #99f6e4; border-radius: 7px; padding: 3px 8px; }
.imp-chip b { font-weight: 800; }
.tbl { width: 100%; border-collapse: collapse; font-size: 13px; }
.tbl th { text-align: left; font-size: 10.5px; color: #64748b; font-weight: 700; padding: 7px 8px; border-bottom: 1px solid #e2e8f0; text-transform: uppercase; letter-spacing: .02em; }
.tbl td { padding: 8px; border-bottom: 1px solid #f1f5f9; }
.tbl .r { text-align: right; } .tbl .dim { color: #64748b; } .tbl .mono { font-variant-numeric: tabular-nums; font-size: 12.5px; }
.tbl .nowrap { white-space: nowrap; }
.bdg { font-size: 11px; font-weight: 800; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.oui { color: #15803d; font-weight: 800; }
.ic { border: 0; background: none; cursor: pointer; font-size: 14px; padding: 3px 5px; border-radius: 6px; opacity: .75; }
.ic:hover { opacity: 1; background: #f1f5f9; } .ic.del:hover { background: #fee2e2; }
.btn.danger { background: #dc2626; border-color: #dc2626; color: #fff; } .btn.danger:hover { background: #b91c1c; }
.imp-actions { display: flex; justify-content: flex-end; margin: 2px 0 10px; }
.imp-synth { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; background: linear-gradient(135deg, #fff7ed, #fef2f2); border: 1px solid #fecaca; border-left: 4px solid #f59e0b; border-radius: 12px; padding: 14px 16px; margin: 6px 0 12px; }
.imp-synth.grave { border-left-color: #dc2626; background: linear-gradient(135deg, #fef2f2, #fee2e2); }
.is-lot { display: flex; align-items: center; gap: 12px; } .is-ico { font-size: 26px; }
.is-lot-n { font-size: 17px; font-weight: 800; color: #b91c1c; } .is-lot-p { font-size: 12.5px; color: #92400e; font-weight: 600; margin-top: 1px; }
.is-metrics { display: flex; gap: 20px; flex-wrap: wrap; }
.is-m { text-align: center; } .is-v { font-size: 20px; font-weight: 800; color: #0f172a; font-variant-numeric: tabular-nums; line-height: 1.1; } .is-l { font-size: 10.5px; color: #64748b; font-weight: 700; margin-top: 2px; }
.imp-reg { font-size: 12.5px; color: #64748b; font-weight: 600; margin: 0 0 8px; }
.reg-pill { display: inline-block; font-size: 11px; font-weight: 800; color: #334155; background: #f1f5f9; border-radius: 999px; padding: 2px 9px; margin-left: 6px; }
.imp-h { font-size: 13px; font-weight: 800; color: #0f172a; margin: 18px 0 9px; display: flex; align-items: center; gap: 9px; }
.imp-warn { font-size: 11px; font-weight: 800; color: #b45309; background: #fef3c7; padding: 2px 9px; border-radius: 999px; }
.share-pill { display: inline-block; font-size: 11px; font-weight: 600; color: #0f766e; background: #ccfbf1; border-radius: 6px; padding: 2px 7px; margin: 1px 4px 1px 0; }
.row-rappel { background: #fef2f2; } .row-rappel td:first-child { box-shadow: inset 3px 0 0 #dc2626; }
.reg-local { color: #0369a1; background: #e0f2fe; } .reg-national { color: #6d28d9; background: #ede9fe; } .reg-export { color: #b91c1c; background: #fee2e2; }
@media (max-width: 820px) { .mf-grid { grid-template-columns: 1fr; } }
</style>
