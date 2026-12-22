<script setup>
import { ref, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'

// ===================================================================
//  Gestion des nomenclatures (formules) — par produit.
//  Édite produits_ref.contenu.formule / .formuleP (même source que le
//  Dossier de lot). La colonne « étape d'introduction » route chaque
//  matière vers la bonne phase du relevé / de l'instruction.
// ===================================================================
const ETAPES_INTRO = [
  { k: 'granulation_sechage', nom: 'Granulation (mélange à sec)' },
  { k: 'melange_final', nom: 'Mélange final (lubrification)' },
  { k: 'tamisage_melange', nom: 'Tamisage & Mélange' },
  { k: 'compression', nom: 'Compression' },
  { k: 'remplissage_gelules', nom: 'Remplissage gélules' },
  { k: 'pelliculage', nom: 'Pelliculage' },
]
function slug(s) { return String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ') }

const produits = ref([])
const produitSel = ref('')
const filtre = ref('')
const refMap = ref({})       // slug(nom) -> { nom, contenu }
const ficheNom = ref('')
const formule = ref([])
const formuleP = ref([])
const chargement = ref(false)
const msg = ref(''); const msgErr = ref(false)

function parseContenu(c) { if (!c) return {}; if (typeof c === 'string') { try { return JSON.parse(c) } catch (e) { return {} } } return c }
async function fetchAllPaged(make) {
  let out = [], from = 0; const step = 1000
  for (;;) { const r = await make().range(from, from + step - 1); if (r.error || !r.data?.length) break; out = out.concat(r.data); if (r.data.length < step) break; from += step }
  return out
}
async function chargerRef() {
  try {
    const r = await supabase.from('produits_ref').select('nom, contenu')
    if (r.error || !Array.isArray(r.data)) return
    const m = {}; for (const row of r.data) if (row && row.nom) m[slug(row.nom)] = { nom: row.nom, contenu: parseContenu(row.contenu) }
    refMap.value = m
  } catch (e) { /* table absente */ }
}
onMounted(async () => {
  produits.value = await fetchAllPaged(() => supabase.from('produits').select('id, code_pf, designation').order('code_pf'))
  await chargerRef()
})

const produitsFiltres = computed(() => {
  const q = slug(filtre.value)
  if (!q) return produits.value
  return produits.value.filter(p => slug((p.code_pf || '') + ' ' + (p.designation || '')).includes(q))
})
const produitRow = computed(() => produits.value.find(x => String(x.id) === produitSel.value) || {})
const aFiche = computed(() => !!refMap.value[slug(produitRow.value.designation || '')])

function ligneVide() { return { c: '', de: '', qn: '', qt: '', qc: '', etape: '' } }
function typeDe(c) { const s = String(c || '').toUpperCase(); if (/^MPPA/.test(s)) return 'PA'; if (/^MPEX/.test(s)) return 'Excipient'; if (!s || s === '/') return ''; return 'Autre' }
function cls(c) { const t = typeDe(c); return t === 'PA' ? 'pa' : t === 'Excipient' ? 'ex' : '' }

function charger() {
  msg.value = ''
  const p = produitRow.value
  const found = refMap.value[slug(p.designation || '')]
  ficheNom.value = found ? found.nom : (p.designation || '')
  const f = found ? found.contenu : {}
  const cl = arr => (Array.isArray(arr) ? arr : []).map(x => ({ c: x.c || '', de: x.de || '', qn: x.qn || '', qt: x.qt || '', qc: x.qc || '', etape: x.etape || '' }))
  formule.value = cl(f.formule); if (!formule.value.length) formule.value = [ligneVide()]
  formuleP.value = cl(f.formuleP)
}
function addL(list) { list.push(ligneVide()) }
function delL(list, i) { list.splice(i, 1) }

async function enregistrer() {
  const p = produitRow.value
  if (!p.id) { msg.value = 'Choisir un produit.'; msgErr.value = true; return }
  chargement.value = true; msg.value = ''
  const found = refMap.value[slug(p.designation || '')]
  const base = found ? { ...found.contenu } : { entete: { produit: p.designation } }
  const clean = arr => arr.filter(x => x.c || x.de || x.qt || x.qn)
  const contenu = { ...base, formule: clean(formule.value), formuleP: clean(formuleP.value) }
  if (!contenu.entete) contenu.entete = { produit: p.designation }
  const nom = ficheNom.value || p.designation
  try {
    const r = await supabase.from('produits_ref').upsert({ nom, contenu }, { onConflict: 'nom' }).select('nom').single()
    chargement.value = false
    if (r.error) { msg.value = 'Erreur : ' + r.error.message + (/produits_ref|does not exist|schema/i.test(r.error.message) ? ' (table produits_ref absente)' : ''); msgErr.value = true; return }
    refMap.value[slug(nom)] = { nom, contenu }
    msgErr.value = false; msg.value = 'Nomenclature de « ' + nom + ' » enregistrée ✓'
  } catch (e) { chargement.value = false; msg.value = 'Erreur : ' + (e.message || e); msgErr.value = true }
}
</script>

<template>
  <div class="page">
    <PageHeader title="Gestion des nomenclatures (formules)"
      subtitle="Formule de chaque produit — codes MPPA (actifs) / MPEX (excipients), quantités et étape d'introduction. Alimente le relevé et l'instruction de fabrication." tone="#6366f1" />

    <div class="bar">
      <label>Produit</label>
      <input class="rech" v-model="filtre" placeholder="filtrer…" />
      <select v-model="produitSel" @change="charger">
        <option value="">— produit —</option>
        <option v-for="p in produitsFiltres" :key="p.id" :value="String(p.id)">{{ p.code_pf }} — {{ p.designation }}</option>
      </select>
      <span v-if="produitSel" class="etat" :class="{ neuf: !aFiche }">{{ aFiche ? 'Fiche existante' : 'Nouvelle fiche' }}</span>
    </div>

    <p v-if="!produitSel" class="hint">Choisir un produit pour éditer sa formule. Les codes des actifs commencent par <code>MPPA</code>, les excipients par <code>MPEX</code>.</p>

    <template v-if="produitSel">
      <!-- Formule de fabrication -->
      <section class="card">
        <div class="ct">Formule de fabrication (noyau)
          <button class="add" @click="addL(formule)">＋ Ligne</button>
        </div>
        <div class="tw">
          <table class="grid">
            <thead><tr><th class="c">Code</th><th>Désignation</th><th class="n">Qté/UD (mg)</th><th class="n">Qté théo./lot (kg)</th><th>Type</th><th class="e">Étape d'introduction</th><th></th></tr></thead>
            <tbody>
              <tr v-for="(r, i) in formule" :key="i">
                <td><input v-model="r.c" class="code" placeholder="MPPA… / MPEX…" /></td>
                <td><input v-model="r.de" class="de" placeholder="Désignation de la matière" /></td>
                <td><input v-model="r.qn" class="num" /></td>
                <td><input v-model="r.qt" class="num" /></td>
                <td><span class="ty" :class="cls(r.c)">{{ typeDe(r.c) || '—' }}</span></td>
                <td><select v-model="r.etape" class="etp"><option value="">(auto : granulation)</option><option v-for="e in ETAPES_INTRO" :key="e.k" :value="e.k">{{ e.nom }}</option></select></td>
                <td class="d"><button class="del" @click="delL(formule, i)" title="Supprimer">✕</button></td>
              </tr>
              <tr v-if="!formule.length"><td colspan="7" class="vide">Aucune ligne — cliquer « ＋ Ligne ».</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Formule de pelliculage -->
      <section class="card">
        <div class="ct">Formule de pelliculage (enrobage)
          <button class="add" @click="addL(formuleP)">＋ Ligne</button>
        </div>
        <div class="tw">
          <table class="grid">
            <thead><tr><th class="c">Code</th><th>Désignation</th><th class="n">Qté/UD</th><th class="n">Qté théo./lot</th><th>Type</th><th class="e">Étape d'introduction</th><th></th></tr></thead>
            <tbody>
              <tr v-for="(r, i) in formuleP" :key="i">
                <td><input v-model="r.c" class="code" placeholder="MPEX… ou /" /></td>
                <td><input v-model="r.de" class="de" placeholder="Désignation" /></td>
                <td><input v-model="r.qn" class="num" /></td>
                <td><input v-model="r.qt" class="num" /></td>
                <td><span class="ty" :class="cls(r.c)">{{ typeDe(r.c) || '—' }}</span></td>
                <td><select v-model="r.etape" class="etp"><option value="">(auto : pelliculage)</option><option v-for="e in ETAPES_INTRO" :key="e.k" :value="e.k">{{ e.nom }}</option></select></td>
                <td class="d"><button class="del" @click="delL(formuleP, i)">✕</button></td>
              </tr>
              <tr v-if="!formuleP.length"><td colspan="7" class="vide">Aucune (produit non pelliculé) — ajouter si besoin.</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <div class="actions">
        <button class="save" :disabled="chargement" @click="enregistrer">{{ chargement ? '…' : 'Enregistrer la nomenclature' }}</button>
        <span v-if="msg" class="msg" :class="{ err: msgErr }">{{ msg }}</span>
      </div>
      <p class="foot">Enregistrée dans la fiche produit (<b>produits_ref</b>) — la même que le Dossier de lot et la Gestion des produits. L'<b>étape d'introduction</b> détermine dans quelle phase la matière apparaît dans le relevé et l'instruction de fabrication.</p>
    </template>
  </div>
</template>

<style scoped>
.page { padding: 4px 2px 40px; }
.bar { display: flex; gap: 9px; align-items: center; flex-wrap: wrap; background: #fff; border: 1px solid #e9edf3; border-radius: 12px; padding: 10px 14px; margin: 10px 0 14px; }
.bar label { font-size: 11px; font-weight: 700; color: #64748b; }
.rech { border: 1px solid #d7dce4; border-radius: 8px; padding: 6px 9px; font-size: 13px; width: 120px; }
.bar select { border: 1px solid #d7dce4; border-radius: 8px; padding: 6px 9px; font-size: 13px; color: #1e293b; background: #f8fafc; max-width: 520px; }
.etat { font-size: 11px; font-weight: 700; color: #4338ca; background: #eef2ff; border: 1px solid #c7d2fe; padding: 4px 9px; border-radius: 10px; }
.etat.neuf { color: #92740b; background: #fef3c7; border-color: #fde68a; }
.hint { color: #64748b; font-size: 14px; padding: 16px 2px; }
.hint code { background: #eef2ff; color: #4338ca; padding: 1px 6px; border-radius: 5px; font-size: 12px; }
.card { background: #fff; border: 1px solid #e9edf3; border-radius: 14px; padding: 14px 16px; margin-bottom: 14px; }
.ct { font-size: 15px; font-weight: 800; color: #0f172a; display: flex; align-items: center; gap: 12px; margin-bottom: 8px; }
.add { border: 1px dashed #c7d2fe; background: #f5f3ff; color: #6366f1; font-weight: 700; font-size: 12px; border-radius: 7px; padding: 5px 11px; cursor: pointer; }
.tw { overflow-x: auto; }
.grid { width: 100%; border-collapse: collapse; font-size: 13px; min-width: 760px; }
.grid th { font-size: 10px; text-transform: uppercase; letter-spacing: .03em; color: #94a3b8; font-weight: 700; padding: 6px 8px; border-bottom: 2px solid #eef1f6; text-align: left; }
.grid th.n { text-align: left; width: 120px; }
.grid th.c { width: 120px; }
.grid th.e { width: 210px; }
.grid td { padding: 5px 8px; border-bottom: 1px solid #f4f6fa; }
.grid input { border: 1px solid #e2e8f0; border-radius: 6px; padding: 5px 7px; font-size: 13px; color: #0f172a; width: 100%; }
.grid input.code { font-family: ui-monospace, monospace; color: #6366f1; font-weight: 700; }
.grid input.num { text-align: right; font-variant-numeric: tabular-nums; }
.ty { font-size: 10.5px; font-weight: 700; background: #f1f5f9; color: #64748b; padding: 2px 8px; border-radius: 10px; white-space: nowrap; }
.ty.pa { background: #fde68a; color: #92740b; }
.ty.ex { background: #e0e7ff; color: #4338ca; }
.etp { border: 1px solid #d7dce4; border-radius: 7px; padding: 5px 8px; font-size: 12.5px; background: #fff; color: #334155; width: 100%; }
.d { width: 36px; text-align: center; }
.del { border: none; background: none; color: #cbd5e1; cursor: pointer; font-size: 14px; }
.del:hover { color: #ef4444; }
.vide { color: #94a3b8; font-style: italic; padding: 10px 8px; }
.actions { display: flex; align-items: center; gap: 14px; margin: 4px 0 8px; }
.save { background: #6366f1; color: #fff; border: none; border-radius: 9px; padding: 10px 20px; font-size: 14px; font-weight: 700; cursor: pointer; }
.save:disabled { opacity: .6; cursor: default; }
.msg { font-size: 13px; color: #15803d; font-weight: 600; }
.msg.err { color: #dc2626; }
.foot { font-size: 12px; color: #64748b; margin-top: 6px; }
</style>
