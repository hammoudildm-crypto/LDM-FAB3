<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'

async function fetchAllPaged(make) { const page = 1000; let from = 0, all = []; while (true) { const { data, error } = await make().range(from, from + page - 1); if (error || !data || !data.length) break; all = all.concat(data); if (data.length < page) break; from += page } return all }
const today = new Date().toISOString().slice(0, 10)
const dans60 = (() => { const d = new Date(today + 'T00:00:00'); d.setDate(d.getDate() + 60); return d.toISOString().slice(0, 10) })()
function fmtDate(d) { if (!d) return '—'; const t = new Date(String(d).slice(0, 10) + 'T00:00:00'); return isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('fr-FR') }

const CATEGORIES = { sop: 'SOP', procedure: 'Procédure', instruction: 'Instruction', mode_op: 'Mode opératoire', protocole: 'Protocole', specification: 'Spécification', formulaire: 'Formulaire', plan: 'Plan', politique: 'Politique', autre: 'Autre' }
const SERVICES = { fabrication: 'Fabrication', conditionnement: 'Conditionnement', qualite: 'Qualité / AQ', maintenance: 'Maintenance', magasin: 'Magasin', labo: 'Laboratoire', hse: 'HSE', rh: 'RH / Formation', general: 'Général' }
const STATUTS = { brouillon: ['Brouillon', '#64748b', '#f1f5f9'], en_vigueur: ['En vigueur', '#15803d', '#dcfce7'], perime: ['Périmé', '#b91c1c', '#fee2e2'], retire: ['Retiré', '#475569', '#e2e8f0'] }

const chargement = ref(true)
const docs = ref([])
async function charger() {
  chargement.value = true
  const r = await fetchAllPaged(() => supabase.from('documents_ged').select('*').eq('actif', true))
  docs.value = (r || []).sort((a, b) => String(a.reference || '').localeCompare(String(b.reference || ''), 'fr', { numeric: true }))
  chargement.value = false
}
onMounted(charger)

function revStatut(d) {
  if (d.statut !== 'en_vigueur' || !d.date_revision) return null
  const ds = String(d.date_revision).slice(0, 10)
  if (ds < today) return { label: 'Révision dépassée', c: '#b91c1c', bg: '#fee2e2' }
  if (ds <= dans60) return { label: 'À réviser', c: '#b45309', bg: '#fef3c7' }
  return null
}
const fCat = ref(''), fService = ref(''), fStatut = ref(''), fRech = ref('')
const liste = computed(() => {
  const q = fRech.value.trim().toLowerCase()
  return docs.value.filter(d => {
    if (fCat.value && d.categorie !== fCat.value) return false
    if (fService.value && d.service !== fService.value) return false
    if (fStatut.value && d.statut !== fStatut.value) return false
    if (q && ![d.reference, d.titre, d.mots_cles].some(v => String(v || '').toLowerCase().includes(q))) return false
    return true
  })
})
const kpi = computed(() => {
  const l = docs.value
  return {
    enVigueur: l.filter(d => d.statut === 'en_vigueur').length,
    brouillons: l.filter(d => d.statut === 'brouillon').length,
    perimes: l.filter(d => d.statut === 'perime').length,
    revision: l.filter(d => revStatut(d)).length
  }
})

const upLoading = ref(false)
async function surFichier(e) {
  const f = e.target.files && e.target.files[0]; e.target.value = ''
  if (!f) return
  upLoading.value = true
  try {
    const safe = String(f.name || 'doc').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60)
    const path = 'ged/' + Date.now() + '_' + safe
    const { error } = await supabase.storage.from('equipements').upload(path, f, { upsert: false, cacheControl: '3600' })
    if (error) throw error
    form.url = supabase.storage.from('equipements').getPublicUrl(path).data.publicUrl
    if (!form.titre) form.titre = f.name.replace(/\.[^.]+$/, '')
  } catch (err) { alert('Téléversement échoué : ' + err.message) } finally { upLoading.value = false }
}

const form = reactive({ id: null, reference: '', titre: '', categorie: 'sop', service: 'fabrication', version: 'V1', statut: 'brouillon', date_application: '', date_revision: '', redacteur: '', approbateur: '', mots_cles: '', url: '', observations: '' })
const open = ref(false)
function nouveau() { Object.assign(form, { id: null, reference: '', titre: '', categorie: 'sop', service: 'fabrication', version: 'V1', statut: 'brouillon', date_application: '', date_revision: '', redacteur: '', approbateur: '', mots_cles: '', url: '', observations: '' }); open.value = true }
function editer(d) { Object.assign(form, { id: d.id, reference: d.reference || '', titre: d.titre || '', categorie: d.categorie || 'sop', service: d.service || 'fabrication', version: d.version || '', statut: d.statut || 'brouillon', date_application: d.date_application || '', date_revision: d.date_revision || '', redacteur: d.redacteur || '', approbateur: d.approbateur || '', mots_cles: d.mots_cles || '', url: d.url || '', observations: d.observations || '' }); open.value = true }
async function enregistrer() {
  if (!form.titre) { alert('Donnez un titre au document.'); return }
  const row = { reference: form.reference || null, titre: form.titre, categorie: form.categorie, service: form.service, version: form.version || null, statut: form.statut, date_application: form.date_application || null, date_revision: form.date_revision || null, redacteur: form.redacteur || null, approbateur: form.approbateur || null, mots_cles: form.mots_cles || null, url: form.url || null, observations: form.observations || null }
  const r = form.id ? await supabase.from('documents_ged').update(row).eq('id', form.id) : await supabase.from('documents_ged').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  open.value = false; await charger()
}
async function supprimer(d) { if (!confirm('Retirer ce document de la GED ?')) return; await supabase.from('documents_ged').update({ actif: false }).eq('id', d.id); await charger() }
</script>

<template>
  <div class="ged">
    <PageHeader title="Gestion documentaire (GED)" tone="rose" subtitle="Bibliothèque centralisée : SOP, procédures, modes opératoires, protocoles — version, validité et révisions." />

    <div class="tiles">
      <div class="tile"><div class="tile-v" style="color:#15803d">{{ kpi.enVigueur }}</div><div class="tile-l">En vigueur</div></div>
      <div class="tile"><div class="tile-v">{{ kpi.brouillons }}</div><div class="tile-l">Brouillons</div></div>
      <div class="tile"><div class="tile-v" :style="{ color: kpi.revision ? '#b45309' : '#15803d' }">{{ kpi.revision }}</div><div class="tile-l">Révisions à échéance</div></div>
      <div class="tile"><div class="tile-v" :style="{ color: kpi.perimes ? '#dc2626' : '#15803d' }">{{ kpi.perimes }}</div><div class="tile-l">Périmés</div></div>
    </div>

    <section class="card">
      <div class="sec-head">
        <div class="filtres">
          <input v-model="fRech" class="f-in" type="search" placeholder="Réf., titre, mot-clé…" />
          <select v-model="fCat" class="f-sel"><option value="">Toutes catégories</option><option v-for="(l, k) in CATEGORIES" :key="k" :value="k">{{ l }}</option></select>
          <select v-model="fService" class="f-sel"><option value="">Tous services</option><option v-for="(l, k) in SERVICES" :key="k" :value="k">{{ l }}</option></select>
          <select v-model="fStatut" class="f-sel"><option value="">Tous statuts</option><option v-for="(m, k) in STATUTS" :key="k" :value="k">{{ m[0] }}</option></select>
        </div>
        <button class="btn primary" @click="nouveau">+ Nouveau document</button>
      </div>

      <div v-if="open" class="miniform">
        <div class="mf-grid">
          <label>Référence<input v-model="form.reference" placeholder="SOP-FAB-001" /></label>
          <label>Version<input v-model="form.version" placeholder="V1" /></label>
          <label>Statut<select v-model="form.statut"><option v-for="(m, k) in STATUTS" :key="k" :value="k">{{ m[0] }}</option></select></label>
          <label class="full">Titre<input v-model="form.titre" /></label>
          <label>Catégorie<select v-model="form.categorie"><option v-for="(l, k) in CATEGORIES" :key="k" :value="k">{{ l }}</option></select></label>
          <label>Service<select v-model="form.service"><option v-for="(l, k) in SERVICES" :key="k" :value="k">{{ l }}</option></select></label>
          <label>Date d'application<input type="date" v-model="form.date_application" /></label>
          <label>Date de révision<input type="date" v-model="form.date_revision" /></label>
          <label>Rédacteur<input v-model="form.redacteur" /></label>
          <label>Approbateur<input v-model="form.approbateur" /></label>
          <label class="full">Mots-clés<input v-model="form.mots_cles" placeholder="séparés par des virgules" /></label>
          <label class="full">Fichier<span class="upl"><input type="file" @change="surFichier" /><a v-if="form.url" :href="form.url" target="_blank" class="lk-txt">voir le fichier</a><span v-if="upLoading" class="dim">téléversement…</span></span></label>
          <label class="full">Observations<input v-model="form.observations" /></label>
        </div>
        <div class="mf-act"><button class="btn" @click="open = false">Annuler</button><button class="btn primary" :disabled="upLoading" @click="enregistrer">Enregistrer</button></div>
      </div>

      <p v-if="chargement" class="muted-sm">Chargement…</p>
      <table v-else-if="liste.length" class="tbl">
        <thead><tr><th>Référence</th><th>Titre</th><th>Catégorie</th><th>Service</th><th>Ver.</th><th>Statut</th><th>Application</th><th>Révision</th><th>Fichier</th><th></th></tr></thead>
        <tbody>
          <tr v-for="d in liste" :key="d.id" :class="{ 'row-rev': revStatut(d) }">
            <td class="mono"><b>{{ d.reference || '—' }}</b></td>
            <td><b>{{ d.titre }}</b></td>
            <td class="dim">{{ CATEGORIES[d.categorie] || d.categorie }}</td>
            <td class="dim">{{ SERVICES[d.service] || d.service }}</td>
            <td class="dim">{{ d.version || '—' }}</td>
            <td><span class="bdg" :style="{ color: (STATUTS[d.statut] || [])[1], background: (STATUTS[d.statut] || [])[2] }">{{ (STATUTS[d.statut] || [d.statut])[0] }}</span></td>
            <td>{{ fmtDate(d.date_application) }}</td>
            <td><span v-if="revStatut(d)" class="bdg sm" :style="{ color: revStatut(d).c, background: revStatut(d).bg }" :title="revStatut(d).label">{{ fmtDate(d.date_revision) }}</span><span v-else>{{ fmtDate(d.date_revision) }}</span></td>
            <td><a v-if="d.url" :href="d.url" target="_blank" class="lk">📄</a><span v-else class="dim">—</span></td>
            <td class="r nowrap"><button class="ic" @click="editer(d)" title="Éditer">✎</button><button class="ic del" @click="supprimer(d)" title="Retirer">🗑</button></td>
          </tr>
        </tbody>
      </table>
      <p v-else class="muted-sm">Aucun document. Ajoutez vos SOP, procédures, modes opératoires, protocoles…</p>
    </section>
  </div>
</template>

<style scoped>
.ged { padding: 2px; }
.muted-sm { color: #94a3b8; font-size: 13px; padding: 6px 2px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin-bottom: 16px; }
.tile { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; }
.tile-v { font-size: 25px; font-weight: 800; color: #0f172a; line-height: 1.05; font-variant-numeric: tabular-nums; }
.tile-l { font-size: 12.5px; color: #64748b; font-weight: 600; margin-top: 4px; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px 18px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.sec-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.filtres { display: flex; gap: 8px; flex-wrap: wrap; }
.f-in, .f-sel { padding: 8px 11px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; font-weight: 600; }
.btn { border: 1px solid #cbd5e1; background: #fff; color: #334155; font-weight: 700; font-size: 13px; padding: 8px 13px; border-radius: 9px; cursor: pointer; }
.btn:hover { background: #f8fafc; }
.btn.primary { background: #be123c; border-color: #be123c; color: #fff; }
.btn.primary:hover { background: #9f1239; }
.miniform { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin-bottom: 14px; }
.mf-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 11px 14px; }
.mf-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #475569; }
.mf-grid label.full { grid-column: 1 / -1; }
.mf-grid input, .mf-grid select { font: inherit; font-size: 13.5px; font-weight: 500; color: #1b2733; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.mf-act { display: flex; justify-content: flex-end; gap: 9px; margin-top: 12px; }
.upl { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.upl input[type=file] { font-size: 12px; }
.lk-txt { color: #be123c; font-weight: 700; font-size: 12px; }
.dim { color: #94a3b8; }
.tbl { width: 100%; border-collapse: collapse; font-size: 13px; }
.tbl th { text-align: left; font-size: 10.5px; color: #64748b; font-weight: 700; padding: 7px 8px; border-bottom: 1px solid #e2e8f0; text-transform: uppercase; letter-spacing: .02em; }
.tbl td { padding: 8px; border-bottom: 1px solid #f1f5f9; }
.tbl .r { text-align: right; } .tbl .dim { color: #64748b; } .tbl .mono { font-variant-numeric: tabular-nums; font-size: 12.5px; }
.tbl .nowrap { white-space: nowrap; }
.row-rev td { background: #fffbeb; }
.bdg { font-size: 11px; font-weight: 800; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.bdg.sm { font-size: 11px; font-variant-numeric: tabular-nums; }
.lk { text-decoration: none; font-size: 15px; }
.ic { border: 0; background: none; cursor: pointer; font-size: 14px; padding: 3px 5px; border-radius: 6px; opacity: .75; }
.ic:hover { opacity: 1; background: #f1f5f9; } .ic.del:hover { background: #fee2e2; }
@media (max-width: 820px) { .mf-grid { grid-template-columns: 1fr; } }
</style>
