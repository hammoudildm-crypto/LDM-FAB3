<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'
import { PHASES_LISTE, etapesIntegrees } from './relevesModele.js'

// ===================================================================
//  Paramètres / tests de process personnalisés (table releves_parametres)
//  Fusionnés avec le modèle intégré dans le Relevé et l'Instruction de Fab.
// ===================================================================
const TYPES = [
  { k: 'plage', nom: 'Plage (min – max)' },
  { k: 'max', nom: 'Maximum (≤)' },
  { k: 'min', nom: 'Minimum (≥)' },
  { k: 'cible', nom: 'Valeur cible (notée)' },
  { k: 'bool', nom: 'Oui / Non' },
  { k: 'eq', nom: 'Valeur attendue (texte)' },
]
const phaseSel = ref('')
const liste = ref([])
const chargement = ref(false)
const msg = ref(''); const msgErr = ref(false)

const f = reactive({ parametre: '', unite: '', type_consigne: 'plage', vmin: '', vmax: '', cible: '', valeur_txt: '', complement: '', periodique: false, interval_val: '2', interval_unit: 'h', etapeMode: 'existante', etape: '', etapeNew: '' })

const etapesDispo = computed(() => phaseSel.value ? etapesIntegrees(phaseSel.value) : [])
const listePhase = computed(() => liste.value.filter(x => x.phase === phaseSel.value).sort((a, b) => (a.ordre || 0) - (b.ordre || 0)))

function num(x) { if (x === '' || x == null) return null; const n = parseFloat(String(x).replace(',', '.')); return Number.isFinite(n) ? n : null }
function fr(x) { return x == null || x === '' ? '' : String(x).replace('.', ',') }
function computeConsigne() {
  const t = f.type_consigne; let base = ''
  if (t === 'plage') base = fr(f.vmin) + ' – ' + fr(f.vmax)
  else if (t === 'max') base = '≤ ' + fr(f.vmax)
  else if (t === 'min') base = '≥ ' + fr(f.vmin)
  else if (t === 'bool') base = 'Oui'
  else if (t === 'eq') base = f.valeur_txt
  else base = f.cible !== '' ? fr(f.cible) : 'À noter'
  if (f.complement.trim()) base += ' (' + f.complement.trim() + ')'
  return base
}
function freqTxt(r) { return r.periodique ? ('Toutes les ' + (r.intervalle % 60 === 0 ? (r.intervalle / 60 + ' h') : (r.intervalle + ' min'))) : 'Ponctuel' }

async function charger() {
  try { const r = await supabase.from('releves_parametres').select('*'); if (!r.error && Array.isArray(r.data)) liste.value = r.data }
  catch (e) { /* table absente */ }
}
onMounted(charger)

async function ajouter() {
  if (!phaseSel.value) { msg.value = 'Choisir une phase.'; msgErr.value = true; return }
  const etape = (f.etapeMode === 'nouvelle' ? f.etapeNew : f.etape).trim()
  if (!f.parametre.trim()) { msg.value = 'Nom du test obligatoire.'; msgErr.value = true; return }
  if (!etape) { msg.value = 'Choisir une étape (existante ou nouvelle).'; msgErr.value = true; return }
  const intervalle = f.periodique ? (f.interval_unit === 'h' ? Number(f.interval_val) * 60 : Number(f.interval_val)) : null
  const row = {
    phase: phaseSel.value, etape, parametre: f.parametre.trim(), unite: f.unite || null, type_consigne: f.type_consigne,
    vmin: num(f.vmin), vmax: num(f.vmax), cible: num(f.cible), valeur_txt: f.valeur_txt || null,
    consigne_txt: computeConsigne(), periodique: f.periodique, intervalle, ordre: listePhase.value.length, actif: true,
  }
  chargement.value = true; msg.value = ''
  try {
    const r = await supabase.from('releves_parametres').insert(row).select('*').single()
    chargement.value = false
    if (r.error) { msg.value = 'Erreur : ' + r.error.message + (/releves_parametres|does not exist|schema/i.test(r.error.message) ? ' (table absente — exécuter la migration 050)' : ''); msgErr.value = true; return }
    liste.value.push(r.data || row)
    msgErr.value = false; msg.value = 'Test « ' + row.parametre + ' » ajouté ✓'
    f.parametre = ''; f.vmin = ''; f.vmax = ''; f.cible = ''; f.valeur_txt = ''; f.complement = ''
  } catch (e) { chargement.value = false; msg.value = 'Erreur : ' + (e.message || e); msgErr.value = true }
}
async function supprimer(r) {
  if (!confirm('Supprimer le test « ' + r.parametre + ' » ?')) return
  const rr = await supabase.from('releves_parametres').delete().eq('id', r.id)
  if (rr.error) { msg.value = 'Erreur : ' + rr.error.message; msgErr.value = true; return }
  liste.value = liste.value.filter(x => x.id !== r.id)
  msg.value = 'Supprimé.'; msgErr.value = false
}
</script>

<template>
  <div class="page">
    <PageHeader title="Paramètres de process personnalisés"
      subtitle="Ajoute tes propres tests à une phase (ex. Friabilité 2 h). Ils apparaissent dans le Relevé et l'Instruction de Fabrication, avec conformité automatique." tone="#6366f1" />

    <div class="bar">
      <label>Phase</label>
      <select v-model="phaseSel">
        <option value="">— phase —</option>
        <option v-for="p in PHASES_LISTE" :key="p.k" :value="p.k">{{ p.nom }}</option>
      </select>
      <span v-if="phaseSel" class="pill">modèle intégré + tes ajouts</span>
    </div>

    <p v-if="!phaseSel" class="hint">Choisir une phase pour voir et ajouter ses tests personnalisés.</p>

    <template v-if="phaseSel">
      <section class="card">
        <div class="ct">Ajouter un test / paramètre</div>
        <div class="form">
          <div class="fld f-nom"><label>Nom du test</label><input v-model="f.parametre" placeholder="ex. Friabilité" /></div>
          <div class="fld f-u"><label>Unité</label><input v-model="f.unite" placeholder="%" /></div>
          <div class="fld f-t"><label>Type de consigne</label><select v-model="f.type_consigne"><option v-for="t in TYPES" :key="t.k" :value="t.k">{{ t.nom }}</option></select></div>
          <template v-if="f.type_consigne === 'plage'">
            <div class="fld f-v"><label>Min</label><input v-model="f.vmin" /></div>
            <div class="fld f-v"><label>Max</label><input v-model="f.vmax" /></div>
          </template>
          <div v-else-if="f.type_consigne === 'max'" class="fld f-v"><label>Maximum</label><input v-model="f.vmax" /></div>
          <div v-else-if="f.type_consigne === 'min'" class="fld f-v"><label>Minimum</label><input v-model="f.vmin" /></div>
          <div v-else-if="f.type_consigne === 'cible'" class="fld f-v"><label>Cible</label><input v-model="f.cible" /></div>
          <div v-else-if="f.type_consigne === 'eq'" class="fld f-v"><label>Valeur attendue</label><input v-model="f.valeur_txt" placeholder="ex. Off" /></div>
          <div v-else class="fld f-v"><label>&nbsp;</label><span class="hintv">Oui = conforme</span></div>
          <div class="fld f-c"><label>Complément (optionnel)</label><input v-model="f.complement" placeholder="ex. pas de comprimés cassés" /></div>
        </div>
        <div class="form2">
          <div class="fld"><label>Fréquence</label>
            <select v-model="f.periodique"><option :value="false">Ponctuel (une valeur)</option><option :value="true">Périodique (répété)</option></select>
          </div>
          <template v-if="f.periodique">
            <div class="fld f-i"><label>Toutes les</label><input v-model="f.interval_val" /></div>
            <div class="fld f-iu"><label>&nbsp;</label><select v-model="f.interval_unit"><option value="min">minutes</option><option value="h">heures</option></select></div>
          </template>
          <div class="fld"><label>Rattaché à</label>
            <select v-model="f.etapeMode"><option value="existante">Une étape existante</option><option value="nouvelle">Nouvelle étape</option></select>
          </div>
          <div v-if="f.etapeMode === 'existante'" class="fld f-e"><label>Étape</label>
            <select v-model="f.etape"><option value="">— étape —</option><option v-for="e in etapesDispo" :key="e" :value="e">{{ e }}</option></select>
          </div>
          <div v-else class="fld f-e"><label>Nom de la nouvelle étape</label><input v-model="f.etapeNew" placeholder="ex. Friabilité (2 h)" /></div>
          <button class="addb" :disabled="chargement" @click="ajouter">＋ Ajouter</button>
        </div>
        <p class="apercu">Consigne : <b>{{ computeConsigne() }}</b></p>
        <span v-if="msg" class="msg" :class="{ err: msgErr }">{{ msg }}</span>
      </section>

      <section class="card">
        <div class="ct">Tests ajoutés à cette phase</div>
        <table v-if="listePhase.length" class="grid">
          <thead><tr><th>Test / paramètre</th><th>Consigne</th><th>Fréquence</th><th>Étape</th><th></th></tr></thead>
          <tbody>
            <tr v-for="r in listePhase" :key="r.id">
              <td class="pn">{{ r.parametre }} <span class="u" v-if="r.unite">{{ r.unite }}</span></td>
              <td class="cons">{{ r.consigne_txt }}</td>
              <td><span class="frq" :class="{ p: r.periodique }">{{ freqTxt(r) }}</span></td>
              <td class="etp">{{ r.etape }}</td>
              <td class="d"><button class="del" @click="supprimer(r)">✕</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="vide">Aucun test personnalisé pour cette phase. Le modèle intégré (consignes du dossier) s'applique seul.</p>
      </section>

      <p class="foot">Les tests ajoutés ici viennent <b>par-dessus</b> le modèle intégré. Rafraîchir le Relevé / l'Instruction de Fabrication pour les voir apparaître.</p>
    </template>
  </div>
</template>

<style scoped>
.page { padding: 4px 2px 40px; }
.bar { display: flex; gap: 9px; align-items: center; background: #fff; border: 1px solid #e9edf3; border-radius: 12px; padding: 10px 14px; margin: 10px 0 14px; }
.bar label { font-size: 11px; font-weight: 700; color: #64748b; }
.bar select { border: 1px solid #d7dce4; border-radius: 8px; padding: 6px 9px; font-size: 13px; background: #f8fafc; }
.pill { font-size: 12px; font-weight: 600; color: #15803d; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 5px 10px; }
.hint { color: #64748b; font-size: 14px; padding: 16px 2px; }
.card { background: #fff; border: 1px solid #e9edf3; border-radius: 14px; padding: 14px 16px; margin-bottom: 14px; }
.ct { font-size: 15px; font-weight: 800; color: #0f172a; margin-bottom: 12px; }
.form, .form2 { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; }
.form2 { margin-top: 10px; }
.fld label { display: block; font-size: 10.5px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: .03em; margin-bottom: 4px; }
.fld input, .fld select { border: 1px solid #d7dce4; border-radius: 8px; padding: 7px 9px; font-size: 13px; background: #fff; }
.f-nom input { width: 200px; } .f-u input { width: 70px; } .f-t select { width: 180px; } .f-v input { width: 110px; }
.f-c input { width: 220px; } .f-i input { width: 70px; } .f-e select, .f-e input { width: 260px; }
.hintv { font-size: 12px; color: #94a3b8; padding: 7px 0; display: inline-block; }
.addb { background: #6366f1; color: #fff; border: none; border-radius: 8px; padding: 8px 16px; font-size: 13px; font-weight: 700; height: 36px; cursor: pointer; }
.addb:disabled { opacity: .6; }
.apercu { font-size: 12.5px; color: #475569; margin: 12px 0 2px; }
.msg { font-size: 13px; color: #15803d; font-weight: 600; } .msg.err { color: #dc2626; }
.grid { width: 100%; border-collapse: collapse; font-size: 13px; }
.grid th { font-size: 10px; text-transform: uppercase; letter-spacing: .03em; color: #94a3b8; font-weight: 700; padding: 7px 8px; border-bottom: 2px solid #eef1f6; text-align: left; }
.grid td { padding: 8px; border-bottom: 1px solid #f4f6fa; }
.pn { font-weight: 650; color: #334155; } .u { color: #94a3b8; font-weight: 500; font-size: 11px; }
.cons { font-weight: 700; color: #0f172a; }
.frq { font-size: 11px; font-weight: 700; background: #ecfeff; color: #0e7490; padding: 2px 9px; border-radius: 10px; } .frq.p { background: #eef2ff; color: #4338ca; }
.etp { font-size: 12px; color: #64748b; } .d { width: 36px; text-align: center; }
.del { border: none; background: none; color: #cbd5e1; cursor: pointer; font-size: 14px; } .del:hover { color: #ef4444; }
.vide { color: #94a3b8; font-style: italic; }
.foot { font-size: 12px; color: #64748b; margin-top: 6px; }
</style>
