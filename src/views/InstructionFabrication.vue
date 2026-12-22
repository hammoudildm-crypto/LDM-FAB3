<script setup>
import { ref, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'
import { TEMPLATES, PHASE_REF, slug, resoudreGamme, consigneTxt, matieresParPhase as matieresFormule, fusionnerPhase, freqLabel } from './relevesModele.js'

// ===================================================================
//  Instruction de Fabrication — document maître (lecture seule)
//  Même modèle (gamme + templates + formule) que le Relevé des paramètres.
// ===================================================================
const produits = ref([])
const produitSel = ref('')
const ofs = ref([])
const ofSel = ref('')
const fiche = ref({})            // contenu produits_ref (entete, formule…)
const refParNom = ref({})
const phasesGamme = ref([])
const phaseActive = ref('')

const persoParams = ref([])
function modeleDe(k) { return fusionnerPhase(k, persoParams.value) }
const modeleA = computed(() => modeleDe(phaseActive.value))
const refA = computed(() => PHASE_REF[phaseActive.value] || '')
const matDetail = computed(() => matieresFormule(fiche.value, true))
function aTemplate(k) { return modeleDe(k).length > 0 }
function itemsOf(e) { return e.source === 'formule' ? (matDetail.value[e.phase] || []) : (e.items || []) }
function visa(e, i) { return (e.visas && e.visas[i]) || (i === 0 ? 'Fait par' : 'Vérifié par') }

const produitRow = computed(() => produits.value.find(x => String(x.id) === produitSel.value) || {})
const entete = computed(() => fiche.value.entete || {})
const ofObj = computed(() => ofs.value.find(o => String(o.id) === String(ofSel.value)) || {})

async function fetchAllPaged(make) {
  let out = [], from = 0; const step = 1000
  for (;;) { const r = await make().range(from, from + step - 1); if (r.error || !r.data?.length) break; out = out.concat(r.data); if (r.data.length < step) break; from += step }
  return out
}
function parseContenu(c) { if (!c) return {}; if (typeof c === 'string') { try { return JSON.parse(c) } catch (e) { return {} } } return c }
async function chargerRef() {
  try {
    const r = await supabase.from('produits_ref').select('nom, contenu')
    if (r.error || !Array.isArray(r.data)) return
    const m = {}; for (const row of r.data) if (row && row.nom) m[slug(row.nom)] = parseContenu(row.contenu)
    refParNom.value = m
  } catch (e) { /* table absente */ }
}
onMounted(async () => {
  produits.value = await fetchAllPaged(() => supabase.from('produits').select('id, code_pf, designation, forme, gamme').order('code_pf'))
  await chargerRef()
  try { const r = await supabase.from('releves_parametres').select('*'); if (!r.error && Array.isArray(r.data)) persoParams.value = r.data } catch (e) { /* table absente */ }
})

async function chargerProduit() {
  ofs.value = []; ofSel.value = ''
  const p = produitRow.value
  fiche.value = refParNom.value[slug(p.designation || '')] || {}
  phasesGamme.value = resoudreGamme(p.gamme, fiche.value.gamme)
  const withT = phasesGamme.value.find(e => aTemplate(e.k))
  phaseActive.value = (withT || phasesGamme.value[0] || {}).k || ''
  if (!produitSel.value) return
  const r = await supabase.from('ordres_fabrication').select('id, numero_lot, date_fin_fabrication').eq('produit_id', Number(produitSel.value)).order('date_fin_fabrication', { ascending: false })
  ofs.value = r.data || []
}
function imprimer() { window.print() }
</script>

<template>
  <div class="page">
    <PageHeader title="Instruction de Fabrication"
      subtitle="Document maître (lecture seule) — consignes par phase, selon la gamme et la formule du produit" tone="#0891b2" />

    <div class="bar noprint">
      <label>Produit</label>
      <select v-model="produitSel" @change="chargerProduit">
        <option value="">— produit —</option>
        <option v-for="p in produits" :key="p.id" :value="String(p.id)">{{ p.code_pf }} — {{ p.designation }}</option>
      </select>
      <label>Lot (OF)</label>
      <select v-model="ofSel" :disabled="!ofs.length">
        <option value="">— (facultatif) —</option>
        <option v-for="o in ofs" :key="o.id" :value="String(o.id)">{{ o.numero_lot || ('OF ' + o.id) }}</option>
      </select>
      <span class="grow"></span>
      <button class="print" :disabled="!produitSel" @click="imprimer">🖨 Imprimer l'IF</button>
    </div>

    <p v-if="!produitSel" class="hint">Choisir un produit pour afficher son instruction de fabrication.</p>

    <template v-if="produitSel">
      <!-- En-tête IF -->
      <div class="ifhdr">
        <div class="ifl"><span class="lg">LDM</span><span class="tt">INSTRUCTION DE FABRICATION</span></div>
        <div class="ifc">
          <div class="row"><span><b class="k">Produit :</b> {{ produitRow.designation }}</span><span v-if="entete.forme || produitRow.forme"><b class="k">Forme :</b> {{ entete.forme || produitRow.forme }}</span></div>
          <div class="row"><span v-if="entete.taillePoids"><b class="k">Taille de lot :</b> {{ entete.taillePoids }}</span><span v-if="entete.uniteDosee"><b class="k">Unité dosée :</b> {{ entete.uniteDosee }}</span><span v-if="entete.uniteVente"><b class="k">Unité vente :</b> {{ entete.uniteVente }}</span></div>
          <div class="row"><span><b class="k">N° lot :</b> {{ ofObj.numero_lot || '……………' }}</span><span><b class="k">Code PF :</b> {{ produitRow.code_pf || '—' }}</span></div>
        </div>
        <div class="ifr">
          <span v-if="entete.refSop"><b class="k">Réf :</b> {{ entete.refSop }}</span>
          <span v-if="entete.refIf"><b class="k">IF :</b> {{ entete.refIf }}</span>
          <span v-if="entete.version"><b class="k">Version :</b> {{ entete.version }}</span>
          <span v-if="refA" class="rfa">{{ refA }}</span>
        </div>
      </div>

      <!-- Fil des phases -->
      <div class="filcard">
        <p class="lab">Phases de la gamme — {{ produitRow.designation }}</p>
        <div class="stepper">
          <template v-for="(e, i) in phasesGamme" :key="e.k">
            <button class="st" :class="{ active: phaseActive === e.k, todo: !aTemplate(e.k) }" @click="phaseActive = e.k"><span class="mk"></span>{{ e.nom }}<span v-if="!aTemplate(e.k)" class="tb">à définir</span></button>
            <span v-if="i < phasesGamme.length - 1" class="arr">›</span>
          </template>
        </div>
      </div>

      <!-- Contenu de la phase active -->
      <div v-if="!aTemplate(phaseActive)" class="todo-card">
        <div class="todo-ic">⏳</div>
        <div><p class="todo-t">Modèle à définir — {{ (phasesGamme.find(e => e.k === phaseActive) || {}).nom }}</p>
          <p class="todo-s">Cette phase fait partie de la gamme mais son instruction n'est pas encore modélisée.</p></div>
      </div>

      <template v-else>
        <section v-for="(e, ei) in modeleA" :key="e.nom" class="card" :class="{ opt: e.optionnel }">
          <div class="ct">
            <span class="code" v-if="e.code">{{ e.code }}</span>{{ e.nom }}
            <span class="badge" :class="e.type">{{ e.source === 'formule' ? 'Nomenclature' : 'Consignes' }}</span>
            <span v-if="e.optionnel" class="badge opt">Si nécessaire</span>
            <span v-if="e.type === 'periodique'" class="perio">Relevé {{ freqLabel(e.intervalle) }}</span>
          </div>
          <p v-if="e.note" class="note">{{ e.note }}</p>

          <!-- Matières (depuis la formule) -->
          <template v-if="e.source === 'formule'">
            <p class="cs">{{ e.col }}</p>
            <table v-if="itemsOf(e).length" class="grid">
              <thead><tr><th>Code</th><th>Désignation</th><th class="qh">Qté / UD</th></tr></thead>
              <tbody><tr v-for="(m, mi) in itemsOf(e)" :key="mi"><td class="code2">{{ m.c }}</td><td class="de">{{ m.de }}</td><td class="qt">{{ m.qt }}</td></tr></tbody>
            </table>
            <p v-else class="note">Formule non saisie pour ce produit (Gestion des produits → Formule).</p>
          </template>

          <!-- Vérifications / opérations (checklist statique) -->
          <table v-else-if="e.type === 'checklist'" class="grid">
            <thead><tr><th>{{ e.col || 'Opération' }}</th><th class="rh">Attendu</th></tr></thead>
            <tbody><tr v-for="(it, ii) in itemsOf(e)" :key="ii"><td class="de">{{ it }}</td><td class="att">Oui / Conforme</td></tr></tbody>
          </table>

          <!-- Paramètres + consignes (périodique ou ponctuel) -->
          <table v-else class="grid">
            <thead><tr><th>Paramètre</th><th>Consigne</th></tr></thead>
            <tbody><tr v-for="(p, pi) in e.params" :key="pi"><td class="pn">{{ p.nom }} <span class="u" v-if="p.unite">{{ p.unite }}</span></td><td class="sp">{{ consigneTxt(p) }}</td></tr></tbody>
          </table>
          <p v-if="e.type === 'periodique' && e.duree" class="duree">Durée de l'étape — consigne {{ e.duree.min }} – {{ e.duree.max }} min.</p>

          <div class="sign"><span>{{ visa(e, 0) }}</span><span>{{ visa(e, 1) }}</span></div>
        </section>
      </template>

      <p class="foot">Instruction générée depuis la gamme et la formule du produit. La saisie des résultats se fait dans <b>Relevés paramètres (dossier de lot)</b> — même structure.</p>
    </template>
  </div>
</template>

<style scoped>
.page { padding: 4px 2px 40px; }
.bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; background: #fff; border: 1px solid #e9edf3; border-radius: 12px; padding: 10px 14px; margin: 10px 0 14px; }
.bar label { font-size: 11px; font-weight: 700; color: #64748b; }
.bar select { border: 1px solid #d7dce4; border-radius: 8px; padding: 6px 9px; font-size: 13px; color: #1e293b; background: #f8fafc; }
.grow { flex: 1; }
.print { background: #0891b2; color: #fff; border: none; border-radius: 8px; padding: 7px 14px; font-size: 12.5px; font-weight: 700; cursor: pointer; }
.print:disabled { opacity: .5; cursor: default; }
.hint { color: #64748b; font-size: 14px; padding: 16px 2px; }
.ifhdr { display: flex; border: 1.5px solid #cbd5e1; border-radius: 10px; overflow: hidden; margin-bottom: 14px; background: #fff; flex-wrap: wrap; }
.ifl { padding: 12px 16px; border-right: 1.5px solid #cbd5e1; display: flex; flex-direction: column; justify-content: center; min-width: 200px; }
.ifl .lg { font-size: 17px; font-weight: 900; color: #0e7490; }
.ifl .tt { font-size: 11px; font-weight: 700; color: #64748b; letter-spacing: .04em; }
.ifc { flex: 1; padding: 10px 16px; font-size: 12.5px; min-width: 260px; }
.ifc .row { display: flex; gap: 24px; flex-wrap: wrap; margin: 2px 0; }
.k { color: #64748b; font-weight: 600; font-weight: 700; }
.ifr { padding: 10px 16px; border-left: 1.5px solid #cbd5e1; font-size: 11.5px; min-width: 160px; display: flex; flex-direction: column; justify-content: center; gap: 3px; color: #334155; }
.rfa { color: #0e7490; font-weight: 700; margin-top: 2px; }
.filcard { background: #fff; border: 1px solid #e9edf3; border-radius: 14px; padding: 12px 16px; margin-bottom: 14px; }
.lab { font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .04em; color: #94a3b8; margin: 0 0 10px; }
.stepper { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.st { display: inline-flex; align-items: center; gap: 7px; background: #f8fafc; border: 1px solid #e9edf3; border-radius: 10px; padding: 7px 12px; font-size: 12.5px; font-weight: 650; color: #475569; cursor: pointer; }
.st:hover { border-color: #cbd5e1; }
.st.active { background: #0891b2; border-color: #0891b2; color: #fff; }
.st .mk { width: 7px; height: 7px; border-radius: 50%; background: #cbd5e1; }
.st.active .mk { background: #fff; }
.st.todo { border-style: dashed; color: #94a3b8; }
.tb { font-size: 9.5px; font-weight: 800; text-transform: uppercase; background: #fef3c7; color: #92740b; padding: 1px 6px; border-radius: 5px; }
.st.active .tb { background: rgba(255,255,255,.25); color: #fff; }
.arr { color: #cbd5e1; font-weight: 700; }
.todo-card { display: flex; gap: 14px; align-items: flex-start; background: #fffbeb; border: 1px solid #fde68a; border-radius: 14px; padding: 16px 18px; margin-bottom: 14px; }
.todo-ic { font-size: 22px; }
.todo-t { font-size: 15px; font-weight: 800; color: #92740b; margin: 0 0 3px; }
.todo-s { font-size: 13px; color: #78350f; margin: 0; }
.card { background: #fff; border: 1px solid #e9edf3; border-radius: 14px; padding: 14px 16px; margin-bottom: 13px; }
.card.opt { background: #fcfcfd; border-style: dashed; }
.ct { font-size: 14.5px; font-weight: 800; color: #0f172a; display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
.code { font-size: 11px; font-weight: 800; color: #64748b; background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 6px; padding: 2px 7px; }
.badge { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .03em; padding: 2px 8px; border-radius: 6px; background: #ecfeff; color: #0e7490; }
.badge.checklist { background: #f0fdf4; color: #15803d; }
.badge.opt { background: #fef3c7; color: #92740b; }
.perio { font-size: 11px; color: #0e7490; background: #ecfeff; border: 1px solid #cffafe; border-radius: 6px; padding: 1px 8px; font-weight: 600; }
.note { font-size: 12px; color: #92740b; background: #fef9c3; border: 1px solid #fde68a; border-radius: 8px; padding: 5px 10px; margin: 8px 0 0; }
.cs { font-size: 12px; color: #64748b; margin: 7px 0 8px; }
.grid { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 4px; }
.grid th { font-size: 10px; text-transform: uppercase; letter-spacing: .03em; color: #94a3b8; font-weight: 700; padding: 6px 8px; border-bottom: 2px solid #eef1f6; text-align: left; }
.grid th.qh, .grid td.qt { text-align: right; }
.grid th.rh, .grid td.att { text-align: right; }
.grid td { padding: 6px 8px; border-bottom: 1px solid #f4f6fa; }
.code2 { font-family: ui-monospace, monospace; font-size: 12px; color: #0891b2; font-weight: 700; white-space: nowrap; }
.de { font-weight: 650; color: #334155; }
.qt { color: #475569; font-variant-numeric: tabular-nums; }
.att { color: #15803d; font-weight: 700; font-size: 12px; }
.pn { font-weight: 650; color: #334155; }
.u { color: #94a3b8; font-weight: 500; font-size: 11px; }
.sp { color: #0f172a; font-weight: 700; font-variant-numeric: tabular-nums; }
.duree { font-size: 12px; color: #475569; margin: 8px 0 0; }
.sign { display: flex; gap: 26px; margin-top: 12px; font-size: 12px; color: #94a3b8; }
.sign span { border-bottom: 1px dashed #cbd5e1; padding: 3px 50px 4px 0; }
.foot { font-size: 12px; color: #64748b; margin-top: 6px; }
@media print { .noprint { display: none !important; } .card, .ifhdr, .filcard { break-inside: avoid; } }
</style>
