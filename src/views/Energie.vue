<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'
import { getAteliers, getEquipements } from '../referentiels'

const num = (v, d = 0) => { const n = Number(v); return isFinite(n) ? n : d }
async function fetchAllPaged(make) { const page = 1000; let from = 0, all = []; while (true) { const { data, error } = await make().range(from, from + page - 1); if (error || !data || !data.length) break; all = all.concat(data); if (data.length < page) break; from += page } return all }
const MOIS3 = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc']
const MOIS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const now = new Date(); const Y = now.getFullYear(), Mo = now.getMonth()
const moisLabel = MOIS_FR[Mo] + ' ' + Y

const TYPE_E = { electricite: ['Électricité', '#f59e0b', 'kWh'], air_comprime: ['Air comprimé', '#0891b2', 'm³'], eau_purifiee: ['Eau purifiée', '#3b82f6', 'm³'], vapeur: ['Vapeur', '#ef4444', 't'], gaz: ['Gaz', '#8b5cf6', 'm³'], azote: ['Azote', '#14b8a6', 'm³'], eau: ['Eau', '#06b6d4', 'm³'] }

const chargement = ref(true)
const releves = ref([]), ateliers = ref([]), equipements = ref([])
const anneeSel = ref(Y)
async function charger() {
  chargement.value = true
  const [rr, ra, re] = await Promise.all([
    fetchAllPaged(() => supabase.from('releves_energie').select('*').eq('actif', true)),
    getAteliers(), getEquipements()
  ])
  releves.value = rr || []; ateliers.value = ra || []; equipements.value = re || []
  chargement.value = false
}
onMounted(charger)
const atelierNom = (id) => { const a = ateliers.value.find(x => String(x.id) === String(id)); return a ? (a.nom || a.code) : '—' }
const equipCode = (id) => { const e = equipements.value.find(x => String(x.id) === String(id)); return e ? e.code : '' }
const anneesConnues = computed(() => { const s = new Set([Y]); for (const r of releves.value) if (r.annee) s.add(num(r.annee)); return [...s].sort((a, b) => b - a) })

const coutMois = computed(() => releves.value.filter(r => num(r.annee) === Y && num(r.mois) === Mo + 1).reduce((s, r) => s + num(r.cout), 0))
const coutMoisPrec = computed(() => { const m = Mo === 0 ? 12 : Mo, a = Mo === 0 ? Y - 1 : Y; return releves.value.filter(r => num(r.annee) === a && num(r.mois) === m).reduce((s, r) => s + num(r.cout), 0) })
const coutYTD = computed(() => releves.value.filter(r => num(r.annee) === Y && num(r.mois) <= Mo + 1).reduce((s, r) => s + num(r.cout), 0))
const evolution = computed(() => { const p = coutMoisPrec.value; return p > 0 ? (coutMois.value - p) / p : null })

const trendMois = computed(() => {
  const arr = Array(12).fill(0)
  for (const r of releves.value) if (num(r.annee) === anneeSel.value) arr[num(r.mois) - 1] += num(r.cout)
  const max = Math.max(0.01, ...arr)
  return arr.map((v, i) => ({ lib: MOIS3[i], cout: v, pct: v / max }))
})
const parType = computed(() => {
  const m = {}
  for (const r of releves.value) if (num(r.annee) === Y && num(r.mois) === Mo + 1) m[r.type] = (m[r.type] || 0) + num(r.cout)
  const rows = Object.keys(m).map(k => ({ type: k, cout: m[k] })).sort((a, b) => b.cout - a.cout)
  const max = rows.length ? rows[0].cout : 1
  return { rows, max, total: rows.reduce((s, r) => s + r.cout, 0) }
})

const fAnnee = ref(Y), fType = ref(''), fAtelier = ref('')
const liste = computed(() => releves.value.filter(r => {
  if (fAnnee.value && num(r.annee) !== num(fAnnee.value)) return false
  if (fType.value && r.type !== fType.value) return false
  if (fAtelier.value && String(r.atelier_id) !== fAtelier.value) return false
  return true
}).sort((a, b) => (num(b.annee) - num(a.annee)) || (num(b.mois) - num(a.mois)) || b.id - a.id))

const form = reactive({ id: null, annee: Y, mois: Mo + 1, type: 'electricite', atelier_id: '', equipement_id: '', quantite: '', unite: 'kWh', cout: '', observation: '' })
const open = ref(false)
function nouveau() { Object.assign(form, { id: null, annee: Y, mois: Mo + 1, type: 'electricite', atelier_id: '', equipement_id: '', quantite: '', unite: 'kWh', cout: '', observation: '' }); open.value = true }
function editer(r) { Object.assign(form, { id: r.id, annee: num(r.annee), mois: num(r.mois), type: r.type || 'electricite', atelier_id: r.atelier_id || '', equipement_id: r.equipement_id || '', quantite: r.quantite ?? '', unite: r.unite || '', cout: r.cout ?? '', observation: r.observation || '' }); open.value = true }
function surType() { const t = TYPE_E[form.type]; if (t && !form.id) form.unite = t[2] }
async function enregistrer() {
  if (!form.cout && !form.quantite) { alert('Renseignez la quantité ou le coût.'); return }
  const row = { annee: num(form.annee), mois: num(form.mois), type: form.type, atelier_id: form.atelier_id || null, equipement_id: form.equipement_id || null, quantite: form.quantite === '' ? null : num(form.quantite), unite: form.unite || null, cout: form.cout === '' ? null : num(form.cout), observation: form.observation || null }
  const r = form.id ? await supabase.from('releves_energie').update(row).eq('id', form.id) : await supabase.from('releves_energie').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  open.value = false; await charger()
}
async function supprimer(r) { if (!confirm('Supprimer ce relevé ?')) return; await supabase.from('releves_energie').update({ actif: false }).eq('id', r.id); await charger() }

const fmtDA = (n) => Math.round(num(n)).toLocaleString('fr-FR') + ' DA'
const fmtN = (n) => num(n).toLocaleString('fr-FR')
</script>

<template>
  <div class="ener">
    <PageHeader title="Suivi énergétique" tone="amber" :subtitle="'Consommation des utilités (électricité, air comprimé, eau, vapeur…) par atelier et équipement — ' + moisLabel + '.'" />
    <p v-if="chargement" class="muted">Chargement…</p>
    <template v-else>
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ fmtDA(coutMois) }}</div><div class="tile-l">Coût du mois</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: evolution == null ? '#0f172a' : (evolution > 0.02 ? '#dc2626' : (evolution < -0.02 ? '#15803d' : '#0f172a')) }">{{ evolution == null ? '—' : (evolution > 0 ? '+' : '') + Math.round(evolution * 100) + ' %' }}</div><div class="tile-l">Évolution vs mois dernier</div></div>
        <div class="tile"><div class="tile-v">{{ fmtDA(coutYTD) }}</div><div class="tile-l">Coût cumulé {{ Y }}</div></div>
        <div class="tile"><div class="tile-v">{{ parType.rows.length }}</div><div class="tile-l">Utilités suivies ce mois</div></div>
      </div>

      <div class="grid2">
        <section class="card">
          <div class="card-head"><h3 class="card-title">Coût mensuel</h3><select v-model.number="anneeSel" class="f-sel sm"><option v-for="a in anneesConnues" :key="a" :value="a">{{ a }}</option></select></div>
          <div class="mois-chart">
            <div v-for="(m, i) in trendMois" :key="i" class="mcol" :title="m.lib + ' : ' + fmtDA(m.cout)">
              <span class="mval">{{ m.cout ? Math.round(m.cout / 1000) + 'k' : '' }}</span>
              <div class="mbars"><div class="mbar" :style="{ height: (m.cout ? Math.max(2, Math.round(m.pct * 100)) : 0) + '%' }"></div></div>
              <span class="mlbl">{{ m.lib }}</span>
            </div>
          </div>
        </section>
        <section class="card">
          <h3 class="card-title">Répartition par utilité — {{ moisLabel }}</h3>
          <ul v-if="parType.rows.length" class="par-list">
            <li v-for="r in parType.rows" :key="r.type">
              <div class="par-top"><span class="par-lbl"><i :style="{ background: (TYPE_E[r.type] || [])[1] }"></i>{{ (TYPE_E[r.type] || [r.type])[0] }}</span><span class="par-val">{{ fmtDA(r.cout) }}<span class="par-pct"> · {{ parType.total ? Math.round(r.cout / parType.total * 100) : 0 }} %</span></span></div>
              <div class="par-track"><span :style="{ width: Math.round(r.cout / parType.max * 100) + '%', background: (TYPE_E[r.type] || [])[1] }"></span></div>
            </li>
          </ul>
          <p v-else class="muted-sm">Aucun relevé ce mois.</p>
        </section>
      </div>

      <section class="card">
        <div class="sec-head">
          <div class="filtres">
            <select v-model.number="fAnnee" class="f-sel"><option v-for="a in anneesConnues" :key="a" :value="a">{{ a }}</option></select>
            <select v-model="fType" class="f-sel"><option value="">Toutes utilités</option><option v-for="(t, k) in TYPE_E" :key="k" :value="k">{{ t[0] }}</option></select>
            <select v-model="fAtelier" class="f-sel"><option value="">Tous ateliers</option><option v-for="a in ateliers" :key="a.id" :value="String(a.id)">{{ a.nom || a.code }}</option></select>
          </div>
          <button class="btn primary" @click="nouveau">+ Nouveau relevé</button>
        </div>
        <div v-if="open" class="miniform">
          <div class="mf-grid">
            <label>Année<input type="number" v-model.number="form.annee" /></label>
            <label>Mois<select v-model.number="form.mois"><option v-for="(m, i) in MOIS_FR" :key="i" :value="i + 1">{{ m }}</option></select></label>
            <label>Utilité<select v-model="form.type" @change="surType"><option v-for="(t, k) in TYPE_E" :key="k" :value="k">{{ t[0] }}</option></select></label>
            <label>Atelier<select v-model="form.atelier_id"><option value="">—</option><option v-for="a in ateliers" :key="a.id" :value="String(a.id)">{{ a.nom || a.code }}</option></select></label>
            <label>Équipement<select v-model="form.equipement_id"><option value="">—</option><option v-for="e in equipements" :key="e.id" :value="String(e.id)">{{ e.code }}</option></select></label>
            <label>Quantité<input type="number" v-model="form.quantite" /></label>
            <label>Unité<input v-model="form.unite" /></label>
            <label>Coût (DA)<input type="number" v-model="form.cout" /></label>
            <label class="full">Observation<input v-model="form.observation" /></label>
          </div>
          <div class="mf-act"><button class="btn" @click="open = false">Annuler</button><button class="btn primary" @click="enregistrer">Enregistrer</button></div>
        </div>
        <table v-if="liste.length" class="tbl">
          <thead><tr><th>Période</th><th>Utilité</th><th>Atelier</th><th>Équip.</th><th class="r">Quantité</th><th class="r">Coût</th><th></th></tr></thead>
          <tbody>
            <tr v-for="r in liste" :key="r.id">
              <td class="dim">{{ MOIS3[num(r.mois) - 1] }} {{ r.annee }}</td>
              <td><span class="dot" :style="{ background: (TYPE_E[r.type] || [])[1] }"></span><b>{{ (TYPE_E[r.type] || [r.type])[0] }}</b></td>
              <td class="dim">{{ r.atelier_id ? atelierNom(r.atelier_id) : '—' }}</td>
              <td class="dim">{{ r.equipement_id ? equipCode(r.equipement_id) : '—' }}</td>
              <td class="r">{{ r.quantite != null ? fmtN(r.quantite) + ' ' + (r.unite || '') : '—' }}</td>
              <td class="r"><b>{{ r.cout != null ? fmtDA(r.cout) : '—' }}</b></td>
              <td class="r nowrap"><button class="ic" @click="editer(r)" title="Éditer">✎</button><button class="ic del" @click="supprimer(r)" title="Supprimer">🗑</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted-sm">Aucun relevé pour ces filtres.</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.ener { padding: 2px; }
.muted { color: #94a3b8; font-size: 14px; padding: 16px 2px; } .muted-sm { color: #94a3b8; font-size: 13px; padding: 10px 2px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 16px; }
.tile { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; }
.tile-v { font-size: 23px; font-weight: 800; color: #0f172a; line-height: 1.05; font-variant-numeric: tabular-nums; }
.tile-l { font-size: 12.5px; color: #64748b; font-weight: 600; margin-top: 4px; }
.grid2 { display: grid; grid-template-columns: 1.3fr 1fr; gap: 16px; margin-bottom: 16px; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px 18px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.card-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.card-title { margin: 0 0 12px; font-size: 15px; font-weight: 800; color: #0f172a; }
.card-head .card-title { margin: 0; }
.mois-chart { display: flex; align-items: flex-end; gap: 6px; height: 170px; padding: 6px 2px 0; }
.mcol { flex: 1; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 4px; }
.mval { min-height: 13px; font-size: 9px; font-weight: 800; color: #b45309; font-variant-numeric: tabular-nums; }
.mbars { flex: 1; min-height: 0; width: 100%; display: flex; align-items: flex-end; justify-content: center; }
.mbar { width: 62%; min-height: 2px; border-radius: 3px 3px 0 0; background: #f59e0b; }
.mlbl { font-size: 10px; color: #94a3b8; font-weight: 700; }
.par-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 11px; }
.par-top { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; margin-bottom: 4px; }
.par-lbl { font-size: 13px; font-weight: 600; color: #334155; display: flex; align-items: center; gap: 7px; }
.par-lbl i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
.par-val { font-size: 12.5px; font-weight: 700; color: #0f172a; font-variant-numeric: tabular-nums; }
.par-pct { color: #94a3b8; font-weight: 600; }
.par-track { height: 8px; background: #f1f5f9; border-radius: 5px; overflow: hidden; }
.par-track span { display: block; height: 100%; border-radius: 5px; }
.sec-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.filtres { display: flex; gap: 8px; flex-wrap: wrap; }
.f-sel { padding: 8px 11px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; font-weight: 600; } .f-sel.sm { padding: 5px 9px; font-size: 12.5px; }
.btn { border: 1px solid #cbd5e1; background: #fff; color: #334155; font-weight: 700; font-size: 13px; padding: 8px 13px; border-radius: 9px; cursor: pointer; }
.btn:hover { background: #f8fafc; }
.btn.primary { background: #b45309; border-color: #b45309; color: #fff; } .btn.primary:hover { background: #92400e; }
.miniform { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin-bottom: 14px; }
.mf-grid { display: grid; grid-template-columns: 1fr 1fr 1fr 1fr; gap: 11px 14px; }
.mf-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #475569; }
.mf-grid label.full { grid-column: 1 / -1; }
.mf-grid input, .mf-grid select { font: inherit; font-size: 13.5px; font-weight: 500; color: #1b2733; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.mf-act { display: flex; justify-content: flex-end; gap: 9px; margin-top: 12px; }
.tbl { width: 100%; border-collapse: collapse; font-size: 13px; }
.tbl th { text-align: left; font-size: 10.5px; color: #64748b; font-weight: 700; padding: 7px 8px; border-bottom: 1px solid #e2e8f0; text-transform: uppercase; letter-spacing: .02em; }
.tbl td { padding: 8px; border-bottom: 1px solid #f1f5f9; }
.tbl .r { text-align: right; } .tbl .dim { color: #64748b; } .tbl .nowrap { white-space: nowrap; }
.dot { display: inline-block; width: 9px; height: 9px; border-radius: 3px; margin-right: 7px; vertical-align: 0; }
.ic { border: 0; background: none; cursor: pointer; font-size: 14px; padding: 3px 5px; border-radius: 6px; opacity: .75; }
.ic:hover { opacity: 1; background: #f1f5f9; } .ic.del:hover { background: #fee2e2; }
@media (max-width: 860px) { .grid2 { grid-template-columns: 1fr; } .mf-grid { grid-template-columns: 1fr 1fr; } }
</style>
