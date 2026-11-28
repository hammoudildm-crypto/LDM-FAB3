<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'
import { getProduits } from '../referentiels'

const router = useRouter()
function ouvrirImpact(r) { if (r.numero_lot) router.push({ path: '/tracabilite', query: { impact: r.numero_lot } }) }

const num = (v, d = 0) => { const n = Number(v); return isFinite(n) ? n : d }
async function fetchAllPaged(make) { const page = 1000; let from = 0, all = []; while (true) { const { data, error } = await make().range(from, from + page - 1); if (error || !data || !data.length) break; all = all.concat(data); if (data.length < page) break; from += page } return all }
const today = new Date().toISOString().slice(0, 10)
function fmtDate(d) { if (!d) return '—'; const t = new Date(String(d).slice(0, 10) + 'T00:00:00'); return isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('fr-FR') }
function joursEntre(a, b) { if (!a || !b) return null; const d1 = new Date(String(a).slice(0, 10)), d2 = new Date(String(b).slice(0, 10)); const j = Math.round((d2 - d1) / 86400000); return isFinite(j) ? j : null }

const TYPE_R = { qualite: 'Non-conformité qualité', defaut_physique: 'Défaut physique', emballage: 'Emballage / étiquetage', efficacite: "Défaut d'efficacité", effet_indesirable: 'Effet indésirable', autre: 'Autre' }
const GRAVITE = { mineure: ['Mineure', '#64748b', '#f1f5f9'], majeure: ['Majeure', '#b45309', '#fef3c7'], critique: ['Critique', '#b91c1c', '#fee2e2'] }
const STATUT_R = { ouverte: ['Ouverte', '#1d4ed8', '#dbeafe'], investigation: ['Investigation', '#6d28d9', '#ede9fe'], capa: ['CAPA', '#b45309', '#fef3c7'], cloturee: ['Clôturée', '#15803d', '#dcfce7'], rejetee: ['Rejetée', '#475569', '#e2e8f0'] }
const CLASSE = { I: ['Classe I', '#b91c1c', '#fee2e2'], II: ['Classe II', '#b45309', '#fef3c7'], III: ['Classe III', '#1d4ed8', '#dbeafe'] }
const ETENDUE = { local: 'Local', national: 'National', export: 'Export' }
const STATUT_RA = { en_cours: ['En cours', '#b45309', '#fef3c7'], cloture: ['Clôturé', '#15803d', '#dcfce7'], annule: ['Annulé', '#475569', '#e2e8f0'] }

const tab = ref('reclam')
const produits = ref([])
onMounted(async () => { produits.value = await getProduits(); chargerReclam() })
const produitsOpts = computed(() => produits.value.map(p => (p.code_pf || '') + (p.designation ? ' — ' + p.designation : '')).filter(Boolean))

// ---------- RÉCLAMATIONS ----------
const rCharge = ref(false), rLoading = ref(false), reclams = ref([])
async function chargerReclam() {
  if (rCharge.value || rLoading.value) return
  rLoading.value = true
  const r = await fetchAllPaged(() => supabase.from('reclamations').select('*').eq('actif', true))
  reclams.value = (r || []).sort((a, b) => String(b.date_reception || '').localeCompare(String(a.date_reception || '')) || b.id - a.id)
  rCharge.value = true; rLoading.value = false
}
const rfStatut = ref(''), rfGravite = ref(''), rfRech = ref('')
const reclamFiltres = computed(() => {
  const q = rfRech.value.trim().toLowerCase()
  return reclams.value.filter(r => {
    if (rfStatut.value && r.statut !== rfStatut.value) return false
    if (rfGravite.value && r.gravite !== rfGravite.value) return false
    if (q && ![r.numero, r.produit, r.numero_lot, r.client].some(v => String(v || '').toLowerCase().includes(q))) return false
    return true
  })
})
const reclamOuverte = (r) => r.statut !== 'cloturee' && r.statut !== 'rejetee'
const reclamKpi = computed(() => {
  const l = reclams.value
  const closMois = l.filter(r => r.statut === 'cloturee' && String(r.date_cloture || '').slice(0, 7) === today.slice(0, 7))
  const delais = l.filter(r => r.statut === 'cloturee' && r.date_reception && r.date_cloture).map(r => joursEntre(r.date_reception, r.date_cloture)).filter(x => x != null && x >= 0)
  const delaiMoy = delais.length ? Math.round(delais.reduce((a, b) => a + b, 0) / delais.length) : null
  return { ouvertes: l.filter(reclamOuverte).length, investigation: l.filter(r => r.statut === 'investigation').length, critiques: l.filter(r => r.gravite === 'critique' && reclamOuverte(r)).length, closMois: closMois.length, delaiMoy }
})
const rForm = reactive({ id: null, numero: '', date_reception: today, produit: '', numero_lot: '', client: '', type: 'qualite', gravite: 'mineure', description: '', investigation: '', capa: '', responsable: '', statut: 'ouverte', date_cloture: '' })
const rOpen = ref(false)
function rNouveau() { Object.assign(rForm, { id: null, numero: 'REC-' + new Date().getFullYear() + '-' + String(reclams.value.length + 1).padStart(3, '0'), date_reception: today, produit: '', numero_lot: '', client: '', type: 'qualite', gravite: 'mineure', description: '', investigation: '', capa: '', responsable: '', statut: 'ouverte', date_cloture: '' }); rOpen.value = true }
function rEditer(r) { Object.assign(rForm, { id: r.id, numero: r.numero || '', date_reception: r.date_reception || today, produit: r.produit || '', numero_lot: r.numero_lot || '', client: r.client || '', type: r.type || 'qualite', gravite: r.gravite || 'mineure', description: r.description || '', investigation: r.investigation || '', capa: r.capa || '', responsable: r.responsable || '', statut: r.statut || 'ouverte', date_cloture: r.date_cloture || '' }); rOpen.value = true }
async function rEnregistrer() {
  if (!rForm.produit && !rForm.description) { alert('Renseignez au moins le produit ou la description.'); return }
  const row = { numero: rForm.numero || null, date_reception: rForm.date_reception || today, produit: rForm.produit || null, numero_lot: rForm.numero_lot || null, client: rForm.client || null, type: rForm.type, gravite: rForm.gravite, description: rForm.description || null, investigation: rForm.investigation || null, capa: rForm.capa || null, responsable: rForm.responsable || null, statut: rForm.statut, date_cloture: (rForm.statut === 'cloturee' ? (rForm.date_cloture || today) : (rForm.date_cloture || null)) }
  const r = rForm.id ? await supabase.from('reclamations').update(row).eq('id', rForm.id) : await supabase.from('reclamations').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  rOpen.value = false; rCharge.value = false; await chargerReclam()
}
async function rSupprimer(r) { if (!confirm('Supprimer cette réclamation ?')) return; await supabase.from('reclamations').update({ actif: false }).eq('id', r.id); rCharge.value = false; await chargerReclam() }

// ---------- RAPPELS DE LOTS ----------
const aCharge = ref(false), aLoading = ref(false), rappels = ref([])
async function chargerRappels() {
  if (aCharge.value || aLoading.value) return
  aLoading.value = true
  const r = await fetchAllPaged(() => supabase.from('rappels_lots').select('*').eq('actif', true))
  rappels.value = (r || []).sort((a, b) => String(b.date_decision || '').localeCompare(String(a.date_decision || '')) || b.id - a.id)
  aCharge.value = true; aLoading.value = false
}
const rappelKpi = computed(() => { const l = rappels.value; return { enCours: l.filter(r => r.statut === 'en_cours').length, classe1: l.filter(r => r.classe === 'I' && r.statut === 'en_cours').length, clotures: l.filter(r => r.statut === 'cloture').length, total: l.length } })
const tauxRecup = (r) => { const c = num(r.quantite_concernee); return c > 0 ? Math.round(num(r.quantite_recuperee) / c * 100) : null }
const aForm = reactive({ id: null, numero: '', date_decision: today, produit: '', numero_lot: '', classe: 'II', motif: '', etendue: 'national', quantite_concernee: '', quantite_recuperee: '', autorite_notifiee: false, responsable: '', statut: 'en_cours', date_cloture: '' })
const aOpen = ref(false)
function aNouveau() { Object.assign(aForm, { id: null, numero: 'RAP-' + new Date().getFullYear() + '-' + String(rappels.value.length + 1).padStart(3, '0'), date_decision: today, produit: '', numero_lot: '', classe: 'II', motif: '', etendue: 'national', quantite_concernee: '', quantite_recuperee: '', autorite_notifiee: false, responsable: '', statut: 'en_cours', date_cloture: '' }); aOpen.value = true }
function aEditer(r) { Object.assign(aForm, { id: r.id, numero: r.numero || '', date_decision: r.date_decision || today, produit: r.produit || '', numero_lot: r.numero_lot || '', classe: r.classe || 'II', motif: r.motif || '', etendue: r.etendue || 'national', quantite_concernee: r.quantite_concernee ?? '', quantite_recuperee: r.quantite_recuperee ?? '', autorite_notifiee: !!r.autorite_notifiee, responsable: r.responsable || '', statut: r.statut || 'en_cours', date_cloture: r.date_cloture || '' }); aOpen.value = true }
async function aEnregistrer() {
  if (!aForm.numero_lot && !aForm.produit) { alert('Renseignez le produit ou le n° de lot concerné.'); return }
  const row = { numero: aForm.numero || null, date_decision: aForm.date_decision || today, produit: aForm.produit || null, numero_lot: aForm.numero_lot || null, classe: aForm.classe, motif: aForm.motif || null, etendue: aForm.etendue, quantite_concernee: aForm.quantite_concernee === '' ? null : num(aForm.quantite_concernee), quantite_recuperee: aForm.quantite_recuperee === '' ? null : num(aForm.quantite_recuperee), autorite_notifiee: !!aForm.autorite_notifiee, responsable: aForm.responsable || null, statut: aForm.statut, date_cloture: (aForm.statut === 'cloture' ? (aForm.date_cloture || today) : (aForm.date_cloture || null)) }
  const r = aForm.id ? await supabase.from('rappels_lots').update(row).eq('id', aForm.id) : await supabase.from('rappels_lots').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  aOpen.value = false; aCharge.value = false; await chargerRappels()
}
async function aSupprimer(r) { if (!confirm('Supprimer ce rappel ?')) return; await supabase.from('rappels_lots').update({ actif: false }).eq('id', r.id); aCharge.value = false; await chargerRappels() }
</script>

<template>
  <div class="rec">
    <PageHeader title="Réclamations & rappels de lots" tone="rose" subtitle="Réclamations clients (investigation, CAPA) et rappels de lots (classe, étendue, récupération)." />

    <nav class="ctab-bar">
      <button class="ctab" :class="{ on: tab === 'reclam' }" @click="tab = 'reclam'; chargerReclam()"><span>📨</span>Réclamations clients</button>
      <button class="ctab" :class="{ on: tab === 'rappels' }" @click="tab = 'rappels'; chargerRappels()"><span>⚠️</span>Rappels de lots</button>
    </nav>

    <datalist id="dl-produits"><option v-for="p in produitsOpts" :key="p" :value="p" /></datalist>

    <!-- ===== RÉCLAMATIONS ===== -->
    <div v-show="tab === 'reclam'">
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ reclamKpi.ouvertes }}</div><div class="tile-l">Réclamations ouvertes</div></div>
        <div class="tile"><div class="tile-v" style="color:#6d28d9">{{ reclamKpi.investigation }}</div><div class="tile-l">En investigation</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: reclamKpi.critiques ? '#dc2626' : '#15803d' }">{{ reclamKpi.critiques }}</div><div class="tile-l">Critiques ouvertes</div></div>
        <div class="tile"><div class="tile-v" style="color:#15803d">{{ reclamKpi.closMois }}</div><div class="tile-l">Clôturées ce mois</div></div>
        <div class="tile"><div class="tile-v">{{ reclamKpi.delaiMoy == null ? '—' : reclamKpi.delaiMoy + ' j' }}</div><div class="tile-l">Délai moyen traitement</div></div>
      </div>
      <section class="card">
        <div class="sec-head">
          <div class="filtres">
            <input v-model="rfRech" class="f-in" type="search" placeholder="N°, produit, lot, client…" />
            <select v-model="rfStatut" class="f-sel"><option value="">Tous statuts</option><option v-for="(m, k) in STATUT_R" :key="k" :value="k">{{ m[0] }}</option></select>
            <select v-model="rfGravite" class="f-sel"><option value="">Toutes gravités</option><option v-for="(m, k) in GRAVITE" :key="k" :value="k">{{ m[0] }}</option></select>
          </div>
          <button class="btn primary" @click="rNouveau">+ Nouvelle réclamation</button>
        </div>
        <div v-if="rOpen" class="miniform">
          <div class="mf-grid">
            <label>N°<input v-model="rForm.numero" /></label>
            <label>Date réception<input type="date" v-model="rForm.date_reception" /></label>
            <label>Client<input v-model="rForm.client" /></label>
            <label>Produit<input v-model="rForm.produit" list="dl-produits" /></label>
            <label>N° de lot<input v-model="rForm.numero_lot" /></label>
            <label>Type<select v-model="rForm.type"><option v-for="(l, k) in TYPE_R" :key="k" :value="k">{{ l }}</option></select></label>
            <label>Gravité<select v-model="rForm.gravite"><option v-for="(m, k) in GRAVITE" :key="k" :value="k">{{ m[0] }}</option></select></label>
            <label>Statut<select v-model="rForm.statut"><option v-for="(m, k) in STATUT_R" :key="k" :value="k">{{ m[0] }}</option></select></label>
            <label>Responsable<input v-model="rForm.responsable" /></label>
            <label class="full">Description<input v-model="rForm.description" /></label>
            <label class="full">Investigation<input v-model="rForm.investigation" /></label>
            <label class="full">CAPA<input v-model="rForm.capa" /></label>
            <label v-if="rForm.statut === 'cloturee'">Date clôture<input type="date" v-model="rForm.date_cloture" /></label>
          </div>
          <div class="mf-act"><button class="btn" @click="rOpen = false">Annuler</button><button class="btn primary" @click="rEnregistrer">Enregistrer</button></div>
        </div>
        <p v-if="rLoading" class="muted-sm">Chargement…</p>
        <table v-else-if="reclamFiltres.length" class="tbl">
          <thead><tr><th>N°</th><th>Date</th><th>Produit</th><th>Lot</th><th>Client</th><th>Type</th><th>Gravité</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            <tr v-for="r in reclamFiltres" :key="r.id" :class="{ 'row-crit': r.gravite === 'critique' && reclamOuverte(r) }">
              <td class="mono">{{ r.numero || '—' }}</td>
              <td class="dim">{{ fmtDate(r.date_reception) }}</td>
              <td><b>{{ r.produit || '—' }}</b></td>
              <td class="mono dim">{{ r.numero_lot || '—' }}</td>
              <td class="dim">{{ r.client || '—' }}</td>
              <td class="dim">{{ TYPE_R[r.type] || r.type }}</td>
              <td><span class="bdg" :style="{ color: (GRAVITE[r.gravite] || [])[1], background: (GRAVITE[r.gravite] || [])[2] }">{{ (GRAVITE[r.gravite] || [r.gravite])[0] }}</span></td>
              <td><span class="bdg" :style="{ color: (STATUT_R[r.statut] || [])[1], background: (STATUT_R[r.statut] || [])[2] }">{{ (STATUT_R[r.statut] || [r.statut])[0] }}</span></td>
              <td class="r nowrap"><button class="ic" @click="rEditer(r)" title="Éditer">✎</button><button class="ic del" @click="rSupprimer(r)" title="Supprimer">🗑</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted-sm">Aucune réclamation enregistrée.</p>
      </section>
    </div>

    <!-- ===== RAPPELS ===== -->
    <div v-show="tab === 'rappels'">
      <div class="tiles">
        <div class="tile"><div class="tile-v" :style="{ color: rappelKpi.enCours ? '#b45309' : '#15803d' }">{{ rappelKpi.enCours }}</div><div class="tile-l">Rappels en cours</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: rappelKpi.classe1 ? '#dc2626' : '#15803d' }">{{ rappelKpi.classe1 }}</div><div class="tile-l">Classe I en cours</div></div>
        <div class="tile"><div class="tile-v" style="color:#15803d">{{ rappelKpi.clotures }}</div><div class="tile-l">Clôturés</div></div>
        <div class="tile"><div class="tile-v">{{ rappelKpi.total }}</div><div class="tile-l">Total</div></div>
      </div>
      <section class="card">
        <div class="sec-head"><h3 class="card-title" style="margin:0">Rappels de lots</h3><button class="btn primary" @click="aNouveau">+ Nouveau rappel</button></div>
        <div v-if="aOpen" class="miniform">
          <div class="mf-grid">
            <label>N°<input v-model="aForm.numero" /></label>
            <label>Date décision<input type="date" v-model="aForm.date_decision" /></label>
            <label>Classe<select v-model="aForm.classe"><option v-for="(m, k) in CLASSE" :key="k" :value="k">{{ m[0] }}</option></select></label>
            <label>Produit<input v-model="aForm.produit" list="dl-produits" /></label>
            <label>N° de lot<input v-model="aForm.numero_lot" /></label>
            <label>Étendue<select v-model="aForm.etendue"><option v-for="(l, k) in ETENDUE" :key="k" :value="k">{{ l }}</option></select></label>
            <label>Qté concernée<input type="number" v-model="aForm.quantite_concernee" /></label>
            <label>Qté récupérée<input type="number" v-model="aForm.quantite_recuperee" /></label>
            <label>Statut<select v-model="aForm.statut"><option v-for="(m, k) in STATUT_RA" :key="k" :value="k">{{ m[0] }}</option></select></label>
            <label>Responsable<input v-model="aForm.responsable" /></label>
            <label class="chk"><input type="checkbox" v-model="aForm.autorite_notifiee" /> Autorité notifiée</label>
            <label v-if="aForm.statut === 'cloture'">Date clôture<input type="date" v-model="aForm.date_cloture" /></label>
            <label class="full">Motif<input v-model="aForm.motif" /></label>
          </div>
          <div class="mf-act"><button class="btn" @click="aOpen = false">Annuler</button><button class="btn primary" @click="aEnregistrer">Enregistrer</button></div>
        </div>
        <p v-if="aLoading" class="muted-sm">Chargement…</p>
        <table v-else-if="rappels.length" class="tbl">
          <thead><tr><th>N°</th><th>Date</th><th>Produit</th><th>Lot</th><th>Classe</th><th>Étendue</th><th class="r">Récup.</th><th>Autorité</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            <tr v-for="r in rappels" :key="r.id" :class="{ 'row-crit': r.classe === 'I' && r.statut === 'en_cours' }">
              <td class="mono">{{ r.numero || '—' }}</td>
              <td class="dim">{{ fmtDate(r.date_decision) }}</td>
              <td><b>{{ r.produit || '—' }}</b></td>
              <td class="mono dim">{{ r.numero_lot || '—' }}</td>
              <td><span class="bdg" :style="{ color: (CLASSE[r.classe] || [])[1], background: (CLASSE[r.classe] || [])[2] }">{{ (CLASSE[r.classe] || [r.classe])[0] }}</span></td>
              <td class="dim">{{ ETENDUE[r.etendue] || r.etendue }}</td>
              <td class="r">{{ tauxRecup(r) == null ? '—' : tauxRecup(r) + ' %' }}</td>
              <td><span v-if="r.autorite_notifiee" class="oui">✓</span><span v-else class="dim">—</span></td>
              <td><span class="bdg" :style="{ color: (STATUT_RA[r.statut] || [])[1], background: (STATUT_RA[r.statut] || [])[2] }">{{ (STATUT_RA[r.statut] || [r.statut])[0] }}</span></td>
              <td class="r nowrap"><button v-if="r.numero_lot" class="ic" @click="ouvrirImpact(r)" title="Analyse d'impact du rappel">🚨</button><button class="ic" @click="aEditer(r)" title="Éditer">✎</button><button class="ic del" @click="aSupprimer(r)" title="Supprimer">🗑</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted-sm">Aucun rappel de lot enregistré.</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.rec { padding: 2px; }
.muted-sm { color: #94a3b8; font-size: 13px; padding: 6px 2px; }
.ctab-bar { display: flex; gap: 2px; border-bottom: 2px solid #e2e8f0; margin: 0 0 18px; overflow-x: auto; }
.ctab { border: 0; background: none; font: inherit; font-size: 14px; font-weight: 700; color: #64748b; padding: 11px 16px; cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 7px; border-bottom: 2px solid transparent; margin-bottom: -2px; }
.ctab:hover { color: #be123c; }
.ctab.on { color: #be123c; border-bottom-color: #be123c; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 12px; margin-bottom: 16px; }
.tile { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; }
.tile-v { font-size: 25px; font-weight: 800; color: #0f172a; line-height: 1.05; font-variant-numeric: tabular-nums; }
.tile-l { font-size: 12.5px; color: #64748b; font-weight: 600; margin-top: 4px; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px 18px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.card-title { font-size: 15px; font-weight: 800; color: #0f172a; }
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
.mf-grid label.chk { flex-direction: row; align-items: center; gap: 7px; }
.mf-grid input, .mf-grid select { font: inherit; font-size: 13.5px; font-weight: 500; color: #1b2733; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.mf-grid label.chk input { width: auto; }
.mf-act { display: flex; justify-content: flex-end; gap: 9px; margin-top: 12px; }
.tbl { width: 100%; border-collapse: collapse; font-size: 13px; }
.tbl th { text-align: left; font-size: 10.5px; color: #64748b; font-weight: 700; padding: 7px 8px; border-bottom: 1px solid #e2e8f0; text-transform: uppercase; letter-spacing: .02em; }
.tbl td { padding: 8px; border-bottom: 1px solid #f1f5f9; }
.tbl .r { text-align: right; } .tbl .dim { color: #64748b; } .tbl .mono { font-variant-numeric: tabular-nums; font-size: 12.5px; }
.tbl .nowrap { white-space: nowrap; }
.row-crit td { background: #fef2f2; }
.bdg { font-size: 11px; font-weight: 800; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.oui { color: #15803d; font-weight: 800; }
.ic { border: 0; background: none; cursor: pointer; font-size: 14px; padding: 3px 5px; border-radius: 6px; opacity: .75; }
.ic:hover { opacity: 1; background: #f1f5f9; } .ic.del:hover { background: #fee2e2; }
@media (max-width: 820px) { .mf-grid { grid-template-columns: 1fr; } }
</style>
