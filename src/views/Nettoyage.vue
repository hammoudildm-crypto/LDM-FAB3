<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'
import { getEquipements } from '../referentiels'

const num = (v, d = 0) => { const n = Number(v); return isFinite(n) ? n : d }
async function fetchAllPaged(make) { const page = 1000; let from = 0, all = []; while (true) { const { data, error } = await make().range(from, from + page - 1); if (error || !data || !data.length) break; all = all.concat(data); if (data.length < page) break; from += page } return all }
const today = new Date().toISOString().slice(0, 10)
const dans14 = (() => { const d = new Date(today + 'T00:00:00'); d.setDate(d.getDate() + 14); return d.toISOString().slice(0, 10) })()
function fmtDate(d) { if (!d) return '—'; const t = new Date(String(d).slice(0, 10) + 'T00:00:00'); return isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('fr-FR') }
function addJours(d, j) { if (!d || !j) return null; const t = new Date(String(d).slice(0, 10) + 'T00:00:00'); if (isNaN(t.getTime())) return null; t.setDate(t.getDate() + Number(j)); return t.toISOString().slice(0, 10) }

const TYPE_NEP = { nep: 'NEP (Nettoyage En Place)', manuel: 'Nettoyage manuel', desinfection: 'Désinfection', changement_produit: 'Changement de produit' }
const STATUT_ENR = { fait: ['Fait', '#1d4ed8', '#dbeafe'], verifie: ['Vérifié', '#15803d', '#dcfce7'], non_conforme: ['Non conforme', '#b91c1c', '#fee2e2'] }

const tab = ref('planning')
const equipements = ref([])
const equipCode = (id) => { const e = equipements.value.find(x => String(x.id) === String(id)); return e ? e.code : '—' }
onMounted(async () => { equipements.value = await getEquipements(); chargerPlan() })

// ---------- PLANNING ----------
const planCharge = ref(false), planLoading = ref(false), planning = ref([])
async function chargerPlan() {
  if (planCharge.value || planLoading.value) return
  planLoading.value = true
  const r = await fetchAllPaged(() => supabase.from('nettoyage_planning').select('*').eq('actif', true))
  planning.value = r || []
  planCharge.value = true; planLoading.value = false
}
function statutPlan(p) {
  if (p.apres_chaque_lot) return { prochaine: null, label: 'Après chaque lot', c: '#1d4ed8', bg: '#dbeafe' }
  const pd = addJours(p.derniere_date, p.frequence_jours)
  if (!pd) return { prochaine: null, label: '—', c: '#94a3b8', bg: '#f1f5f9' }
  if (pd < today) return { prochaine: pd, label: 'En retard', c: '#b91c1c', bg: '#fee2e2' }
  if (pd <= dans14) return { prochaine: pd, label: 'Bientôt', c: '#b45309', bg: '#fef3c7' }
  return { prochaine: pd, label: 'À jour', c: '#15803d', bg: '#dcfce7' }
}
const planTri = computed(() => [...planning.value].sort((a, b) => String(statutPlan(a).prochaine || (a.apres_chaque_lot ? '0' : '9')).localeCompare(String(statutPlan(b).prochaine || (b.apres_chaque_lot ? '0' : '9')))))
const planKpi = computed(() => { let retard = 0, bientot = 0; for (const p of planning.value) { const l = statutPlan(p).label; if (l === 'En retard') retard++; else if (l === 'Bientôt') bientot++ } return { total: planning.value.length, retard, bientot } })
const pForm = reactive({ id: null, equipement_id: '', type: 'nep', libelle: '', apres_chaque_lot: false, frequence_jours: '', produit_detergent: '', duree_min: '', derniere_date: '', responsable: '' })
const pOpen = ref(false)
function pNouveau() { Object.assign(pForm, { id: null, equipement_id: '', type: 'nep', libelle: '', apres_chaque_lot: false, frequence_jours: '', produit_detergent: '', duree_min: '', derniere_date: '', responsable: '' }); pOpen.value = true }
function pEditer(p) { Object.assign(pForm, { id: p.id, equipement_id: p.equipement_id || '', type: p.type || 'nep', libelle: p.libelle || '', apres_chaque_lot: !!p.apres_chaque_lot, frequence_jours: p.frequence_jours ?? '', produit_detergent: p.produit_detergent || '', duree_min: p.duree_min ?? '', derniere_date: p.derniere_date || '', responsable: p.responsable || '' }); pOpen.value = true }
async function pEnregistrer() {
  if (!pForm.libelle) { alert('Donnez un libellé.'); return }
  const row = { equipement_id: pForm.equipement_id || null, type: pForm.type, libelle: pForm.libelle, apres_chaque_lot: !!pForm.apres_chaque_lot, frequence_jours: pForm.frequence_jours === '' ? null : num(pForm.frequence_jours), produit_detergent: pForm.produit_detergent || null, duree_min: pForm.duree_min === '' ? null : num(pForm.duree_min), derniere_date: pForm.derniere_date || null, responsable: pForm.responsable || null }
  const r = pForm.id ? await supabase.from('nettoyage_planning').update(row).eq('id', pForm.id) : await supabase.from('nettoyage_planning').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  pOpen.value = false; planCharge.value = false; await chargerPlan()
}
async function pSupprimer(p) { if (!confirm('Supprimer cette gamme ?')) return; await supabase.from('nettoyage_planning').update({ actif: false }).eq('id', p.id); planCharge.value = false; await chargerPlan() }
function genererEnr(p) { tab.value = 'enreg'; chargerEnr(); eNouveau({ equipement_id: p.equipement_id || '', type: p.type }) }

// ---------- ENREGISTREMENTS ----------
const enrCharge = ref(false), enrLoading = ref(false), enregs = ref([])
async function chargerEnr() {
  if (enrCharge.value || enrLoading.value) return
  enrLoading.value = true
  const r = await fetchAllPaged(() => supabase.from('nettoyage_enreg').select('*').eq('actif', true))
  enregs.value = (r || []).sort((a, b) => String(b.date_nettoyage || '').localeCompare(String(a.date_nettoyage || '')) || b.id - a.id)
  enrCharge.value = true; enrLoading.value = false
}
const enrKpi = computed(() => { const l = enregs.value; const mois = l.filter(e => String(e.date_nettoyage || '').slice(0, 7) === today.slice(0, 7)); return { mois: mois.length, aVerifier: l.filter(e => e.statut === 'fait').length, nonConf: l.filter(e => e.statut === 'non_conforme').length } })
const eForm = reactive({ id: null, equipement_id: '', date_nettoyage: today, type: 'nep', produit_avant: '', produit_apres: '', operateur: '', verificateur: '', statut: 'fait', hold_time_h: '', observation: '' })
const eOpen = ref(false)
function eNouveau(pre = {}) { Object.assign(eForm, { id: null, equipement_id: '', date_nettoyage: today, type: 'nep', produit_avant: '', produit_apres: '', operateur: '', verificateur: '', statut: 'fait', hold_time_h: '', observation: '' }, pre); eOpen.value = true }
function eEditer(e) { Object.assign(eForm, { id: e.id, equipement_id: e.equipement_id || '', date_nettoyage: e.date_nettoyage || today, type: e.type || 'nep', produit_avant: e.produit_avant || '', produit_apres: e.produit_apres || '', operateur: e.operateur || '', verificateur: e.verificateur || '', statut: e.statut || 'fait', hold_time_h: e.hold_time_h ?? '', observation: e.observation || '' }); eOpen.value = true }
async function eEnregistrer() {
  if (!eForm.equipement_id) { alert('Sélectionnez l\'équipement.'); return }
  const row = { equipement_id: eForm.equipement_id, date_nettoyage: eForm.date_nettoyage || today, type: eForm.type, produit_avant: eForm.produit_avant || null, produit_apres: eForm.produit_apres || null, operateur: eForm.operateur || null, verificateur: eForm.verificateur || null, statut: eForm.statut, hold_time_h: eForm.hold_time_h === '' ? null : num(eForm.hold_time_h), observation: eForm.observation || null }
  const r = eForm.id ? await supabase.from('nettoyage_enreg').update(row).eq('id', eForm.id) : await supabase.from('nettoyage_enreg').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  eOpen.value = false; enrCharge.value = false; await chargerEnr()
}
async function eSupprimer(e) { if (!confirm('Supprimer cet enregistrement ?')) return; await supabase.from('nettoyage_enreg').update({ actif: false }).eq('id', e.id); enrCharge.value = false; await chargerEnr() }
</script>

<template>
  <div class="nep">
    <PageHeader title="Nettoyage (NEP)" tone="teal" subtitle="Planning des nettoyages (NEP, manuel, désinfection, changement de produit) et enregistrements — en lien avec la validation de nettoyage." />

    <nav class="ctab-bar">
      <button class="ctab" :class="{ on: tab === 'planning' }" @click="tab = 'planning'; chargerPlan()"><span>🗓️</span>Planning NEP</button>
      <button class="ctab" :class="{ on: tab === 'enreg' }" @click="tab = 'enreg'; chargerEnr()"><span>🧽</span>Enregistrements</button>
    </nav>

    <!-- ===== PLANNING ===== -->
    <div v-show="tab === 'planning'">
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ planKpi.total }}</div><div class="tile-l">Gammes de nettoyage</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: planKpi.retard ? '#dc2626' : '#15803d' }">{{ planKpi.retard }}</div><div class="tile-l">En retard</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: planKpi.bientot ? '#b45309' : '#15803d' }">{{ planKpi.bientot }}</div><div class="tile-l">Bientôt (≤ 14 j)</div></div>
      </div>
      <section class="card">
        <div class="sec-head"><h3 class="card-title" style="margin:0">Gammes de nettoyage</h3><button class="btn primary" @click="pNouveau">+ Nouvelle gamme</button></div>
        <div v-if="pOpen" class="miniform">
          <div class="mf-grid">
            <label>Équipement<select v-model="pForm.equipement_id"><option value="">—</option><option v-for="e in equipements" :key="e.id" :value="String(e.id)">{{ e.code }}{{ e.nom ? ' — ' + e.nom : '' }}</option></select></label>
            <label>Type<select v-model="pForm.type"><option v-for="(l, k) in TYPE_NEP" :key="k" :value="k">{{ l }}</option></select></label>
            <label class="full">Libellé<input v-model="pForm.libelle" placeholder="Nettoyage NEP cuve, désinfection salle…" /></label>
            <label class="chk"><input type="checkbox" v-model="pForm.apres_chaque_lot" /> Après chaque lot</label>
            <label>Fréquence (jours)<input type="number" v-model="pForm.frequence_jours" :disabled="pForm.apres_chaque_lot" /></label>
            <label>Durée (min)<input type="number" v-model="pForm.duree_min" /></label>
            <label>Détergent / produit<input v-model="pForm.produit_detergent" /></label>
            <label>Dernière réalisation<input type="date" v-model="pForm.derniere_date" /></label>
            <label>Responsable<input v-model="pForm.responsable" /></label>
          </div>
          <div class="mf-act"><button class="btn" @click="pOpen = false">Annuler</button><button class="btn primary" @click="pEnregistrer">Enregistrer</button></div>
        </div>
        <p v-if="planLoading" class="muted-sm">Chargement…</p>
        <table v-else-if="planTri.length" class="tbl">
          <thead><tr><th>Équipement</th><th>Type</th><th>Gamme</th><th>Fréquence</th><th>Dernière</th><th>Prochaine</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            <tr v-for="p in planTri" :key="p.id">
              <td class="dim">{{ p.equipement_id ? equipCode(p.equipement_id) : '—' }}</td>
              <td class="dim">{{ TYPE_NEP[p.type] || p.type }}</td>
              <td><b>{{ p.libelle }}</b></td>
              <td class="dim">{{ p.apres_chaque_lot ? 'Chaque lot' : (p.frequence_jours ? p.frequence_jours + ' j' : '—') }}</td>
              <td>{{ fmtDate(p.derniere_date) }}</td>
              <td>{{ fmtDate(statutPlan(p).prochaine) }}</td>
              <td><span class="bdg" :style="{ color: statutPlan(p).c, background: statutPlan(p).bg }">{{ statutPlan(p).label }}</span></td>
              <td class="r nowrap"><button class="ic" @click="genererEnr(p)" title="Enregistrer un nettoyage">➤</button><button class="ic" @click="pEditer(p)" title="Éditer">✎</button><button class="ic del" @click="pSupprimer(p)" title="Supprimer">🗑</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted-sm">Aucune gamme. Définissez les nettoyages et leur fréquence.</p>
      </section>
    </div>

    <!-- ===== ENREGISTREMENTS ===== -->
    <div v-show="tab === 'enreg'">
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ enrKpi.mois }}</div><div class="tile-l">Nettoyages ce mois</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: enrKpi.aVerifier ? '#b45309' : '#15803d' }">{{ enrKpi.aVerifier }}</div><div class="tile-l">À vérifier</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: enrKpi.nonConf ? '#dc2626' : '#15803d' }">{{ enrKpi.nonConf }}</div><div class="tile-l">Non conformes</div></div>
      </div>
      <section class="card">
        <div class="sec-head"><h3 class="card-title" style="margin:0">Enregistrements de nettoyage</h3><button class="btn primary" @click="eNouveau()">+ Nouvel enregistrement</button></div>
        <div v-if="eOpen" class="miniform">
          <div class="mf-grid">
            <label>Équipement<select v-model="eForm.equipement_id"><option value="">—</option><option v-for="e in equipements" :key="e.id" :value="String(e.id)">{{ e.code }}{{ e.nom ? ' — ' + e.nom : '' }}</option></select></label>
            <label>Type<select v-model="eForm.type"><option v-for="(l, k) in TYPE_NEP" :key="k" :value="k">{{ l }}</option></select></label>
            <label>Date<input type="date" v-model="eForm.date_nettoyage" /></label>
            <label>Produit avant<input v-model="eForm.produit_avant" /></label>
            <label>Produit après<input v-model="eForm.produit_apres" /></label>
            <label>Hold time validé (h)<input type="number" v-model="eForm.hold_time_h" /></label>
            <label>Opérateur<input v-model="eForm.operateur" /></label>
            <label>Vérificateur<input v-model="eForm.verificateur" /></label>
            <label>Statut<select v-model="eForm.statut"><option v-for="(m, k) in STATUT_ENR" :key="k" :value="k">{{ m[0] }}</option></select></label>
            <label class="full">Observation<input v-model="eForm.observation" /></label>
          </div>
          <div class="mf-act"><button class="btn" @click="eOpen = false">Annuler</button><button class="btn primary" @click="eEnregistrer">Enregistrer</button></div>
        </div>
        <p v-if="enrLoading" class="muted-sm">Chargement…</p>
        <table v-else-if="enregs.length" class="tbl">
          <thead><tr><th>Date</th><th>Équipement</th><th>Type</th><th>Produit avant</th><th>Produit après</th><th>Opérateur</th><th>Vérif.</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            <tr v-for="e in enregs" :key="e.id" :class="{ 'row-crit': e.statut === 'non_conforme' }">
              <td class="dim">{{ fmtDate(e.date_nettoyage) }}</td>
              <td><b>{{ e.equipement_id ? equipCode(e.equipement_id) : '—' }}</b></td>
              <td class="dim">{{ TYPE_NEP[e.type] || e.type }}</td>
              <td class="dim">{{ e.produit_avant || '—' }}</td>
              <td class="dim">{{ e.produit_apres || '—' }}</td>
              <td class="dim">{{ e.operateur || '—' }}</td>
              <td class="dim">{{ e.verificateur || '—' }}</td>
              <td><span class="bdg" :style="{ color: (STATUT_ENR[e.statut] || [])[1], background: (STATUT_ENR[e.statut] || [])[2] }">{{ (STATUT_ENR[e.statut] || [e.statut])[0] }}</span></td>
              <td class="r nowrap"><button class="ic" @click="eEditer(e)" title="Éditer">✎</button><button class="ic del" @click="eSupprimer(e)" title="Supprimer">🗑</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted-sm">Aucun enregistrement de nettoyage.</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.nep { padding: 2px; }
.muted-sm { color: #94a3b8; font-size: 13px; padding: 6px 2px; }
.ctab-bar { display: flex; gap: 2px; border-bottom: 2px solid #e2e8f0; margin: 0 0 18px; overflow-x: auto; }
.ctab { border: 0; background: none; font: inherit; font-size: 14px; font-weight: 700; color: #64748b; padding: 11px 16px; cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 7px; border-bottom: 2px solid transparent; margin-bottom: -2px; }
.ctab:hover { color: #0f766e; }
.ctab.on { color: #0f766e; border-bottom-color: #0f766e; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 16px; }
.tile { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; }
.tile-v { font-size: 25px; font-weight: 800; color: #0f172a; line-height: 1.05; font-variant-numeric: tabular-nums; }
.tile-l { font-size: 12.5px; color: #64748b; font-weight: 600; margin-top: 4px; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px 18px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.card-title { font-size: 15px; font-weight: 800; color: #0f172a; }
.sec-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.btn { border: 1px solid #cbd5e1; background: #fff; color: #334155; font-weight: 700; font-size: 13px; padding: 8px 13px; border-radius: 9px; cursor: pointer; }
.btn:hover { background: #f8fafc; }
.btn.primary { background: #0f766e; border-color: #0f766e; color: #fff; }
.btn.primary:hover { background: #115e59; }
.miniform { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin-bottom: 14px; }
.mf-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 11px 14px; }
.mf-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #475569; }
.mf-grid label.full { grid-column: 1 / -1; }
.mf-grid label.chk { flex-direction: row; align-items: center; gap: 7px; }
.mf-grid input, .mf-grid select { font: inherit; font-size: 13.5px; font-weight: 500; color: #1b2733; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.mf-grid input:disabled { background: #f1f5f9; color: #94a3b8; }
.mf-grid label.chk input { width: auto; }
.mf-act { display: flex; justify-content: flex-end; gap: 9px; margin-top: 12px; }
.tbl { width: 100%; border-collapse: collapse; font-size: 13px; }
.tbl th { text-align: left; font-size: 10.5px; color: #64748b; font-weight: 700; padding: 7px 8px; border-bottom: 1px solid #e2e8f0; text-transform: uppercase; letter-spacing: .02em; }
.tbl td { padding: 8px; border-bottom: 1px solid #f1f5f9; }
.tbl .r { text-align: right; } .tbl .dim { color: #64748b; }
.tbl .nowrap { white-space: nowrap; }
.row-crit td { background: #fef2f2; }
.bdg { font-size: 11px; font-weight: 800; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.ic { border: 0; background: none; cursor: pointer; font-size: 14px; padding: 3px 5px; border-radius: 6px; opacity: .75; }
.ic:hover { opacity: 1; background: #f1f5f9; } .ic.del:hover { background: #fee2e2; }
@media (max-width: 820px) { .mf-grid { grid-template-columns: 1fr; } }
</style>
