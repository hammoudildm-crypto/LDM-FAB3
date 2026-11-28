<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'

const num = (v, d = 0) => { const n = Number(v); return isFinite(n) ? n : d }
async function fetchAllPaged(make) { const page = 1000; let from = 0, all = []; while (true) { const { data, error } = await make().range(from, from + page - 1); if (error || !data || !data.length) break; all = all.concat(data); if (data.length < page) break; from += page } return all }
const today = new Date().toISOString().slice(0, 10)
const dans90 = (() => { const d = new Date(today + 'T00:00:00'); d.setDate(d.getDate() + 90); return d.toISOString().slice(0, 10) })()
function fmtDate(d) { if (!d) return '—'; const t = new Date(String(d).slice(0, 10) + 'T00:00:00'); return isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('fr-FR') }
function fmtN(n) { return num(n).toLocaleString('fr-FR') }

const TYPE_MAT = { api: 'Principe actif (API)', excipient: 'Excipient', ac_primaire: 'Art. cond. primaire', ac_secondaire: 'Art. cond. secondaire', autre: 'Autre' }
const STATUT_Q = { quarantaine: ['Quarantaine', '#b45309', '#fef3c7'], libere: ['Libéré', '#15803d', '#dcfce7'], rejete: ['Rejeté', '#b91c1c', '#fee2e2'] }
const TYPE_FOURN = { mp: 'Matières premières', ac: 'Art. de conditionnement', materiel: 'Matériel / équipement', service: 'Service', autre: 'Autre' }
const STATUT_CMD = { en_cours: ['En cours', '#1d4ed8', '#dbeafe'], partielle: ['Partielle', '#b45309', '#fef3c7'], recue: ['Reçue', '#15803d', '#dcfce7'], annulee: ['Annulée', '#475569', '#e2e8f0'] }

const tab = ref('stock')
onMounted(() => { chargerMat(); chargerFourn() })

// ---------- MATIÈRES ----------
const matCharge = ref(false), matLoading = ref(false), matieres = ref([])
async function chargerMat() {
  if (matCharge.value || matLoading.value) return
  matLoading.value = true
  const r = await fetchAllPaged(() => supabase.from('matieres').select('*').eq('actif', true))
  matieres.value = (r || []).sort((a, b) => String(a.designation || '').localeCompare(String(b.designation || ''), 'fr'))
  matCharge.value = true; matLoading.value = false
}
const mfType = ref(''), mfStatut = ref(''), mfRech = ref('')
const sousSeuil = (m) => num(m.stock) <= num(m.seuil)
const peremProche = (m) => m.peremption && String(m.peremption).slice(0, 10) <= dans90
const matFiltres = computed(() => {
  const q = mfRech.value.trim().toLowerCase()
  return matieres.value.filter(m => {
    if (mfType.value && m.type !== mfType.value) return false
    if (mfStatut.value && m.statut_qualite !== mfStatut.value) return false
    if (q && ![m.code, m.designation, m.fournisseur, m.numero_lot].some(v => String(v || '').toLowerCase().includes(q))) return false
    return true
  })
})
const matKpi = computed(() => {
  const l = matieres.value
  return { total: l.length, sousSeuil: l.filter(sousSeuil).length, quarantaine: l.filter(m => m.statut_qualite === 'quarantaine').length, perem: l.filter(m => peremProche(m) && m.statut_qualite !== 'rejete').length }
})
const mForm = reactive({ id: null, code: '', designation: '', type: 'api', unite: 'kg', stock: '', seuil: '', emplacement: '', fournisseur: '', numero_lot: '', peremption: '', statut_qualite: 'quarantaine', prix: '' })
const mOpen = ref(false)
function mNouveau() { Object.assign(mForm, { id: null, code: '', designation: '', type: 'api', unite: 'kg', stock: '', seuil: '', emplacement: '', fournisseur: '', numero_lot: '', peremption: '', statut_qualite: 'quarantaine', prix: '' }); mOpen.value = true }
function mEditer(m) { Object.assign(mForm, { id: m.id, code: m.code || '', designation: m.designation || '', type: m.type || 'api', unite: m.unite || 'kg', stock: m.stock ?? '', seuil: m.seuil ?? '', emplacement: m.emplacement || '', fournisseur: m.fournisseur || '', numero_lot: m.numero_lot || '', peremption: m.peremption || '', statut_qualite: m.statut_qualite || 'quarantaine', prix: m.prix ?? '' }); mOpen.value = true }
async function mEnregistrer() {
  if (!mForm.designation) { alert('Donnez une désignation.'); return }
  const row = { code: mForm.code || null, designation: mForm.designation, type: mForm.type, unite: mForm.unite || null, stock: num(mForm.stock), seuil: num(mForm.seuil), emplacement: mForm.emplacement || null, fournisseur: mForm.fournisseur || null, numero_lot: mForm.numero_lot || null, peremption: mForm.peremption || null, statut_qualite: mForm.statut_qualite, prix: mForm.prix === '' ? null : num(mForm.prix) }
  const r = mForm.id ? await supabase.from('matieres').update(row).eq('id', mForm.id) : await supabase.from('matieres').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  mOpen.value = false; matCharge.value = false; await chargerMat()
}
async function mSupprimer(m) { if (!confirm('Supprimer cet article ?')) return; await supabase.from('matieres').update({ actif: false }).eq('id', m.id); matCharge.value = false; await chargerMat() }

// ---------- FOURNISSEURS ----------
const fournCharge = ref(false), fournLoading = ref(false), fournisseurs = ref([])
async function chargerFourn() {
  if (fournCharge.value || fournLoading.value) return
  fournLoading.value = true
  const r = await fetchAllPaged(() => supabase.from('fournisseurs').select('*').eq('actif', true))
  fournisseurs.value = (r || []).sort((a, b) => String(a.nom || '').localeCompare(String(b.nom || ''), 'fr'))
  fournCharge.value = true; fournLoading.value = false
}
const fournOpts = computed(() => fournisseurs.value.map(f => f.nom).filter(Boolean))
const fournKpi = computed(() => ({ total: fournisseurs.value.length, agrees: fournisseurs.value.filter(f => f.agree).length, nonAgrees: fournisseurs.value.filter(f => !f.agree).length }))
const fForm = reactive({ id: null, code: '', nom: '', type: 'mp', agree: false, date_agrement: '', evaluation: '', contact: '', email: '', telephone: '' })
const fOpen = ref(false)
function fNouveau() { Object.assign(fForm, { id: null, code: '', nom: '', type: 'mp', agree: false, date_agrement: '', evaluation: '', contact: '', email: '', telephone: '' }); fOpen.value = true }
function fEditer(f) { Object.assign(fForm, { id: f.id, code: f.code || '', nom: f.nom || '', type: f.type || 'mp', agree: !!f.agree, date_agrement: f.date_agrement || '', evaluation: f.evaluation || '', contact: f.contact || '', email: f.email || '', telephone: f.telephone || '' }); fOpen.value = true }
async function fEnregistrer() {
  if (!fForm.nom) { alert('Donnez un nom au fournisseur.'); return }
  const row = { code: fForm.code || null, nom: fForm.nom, type: fForm.type, agree: !!fForm.agree, date_agrement: fForm.date_agrement || null, evaluation: fForm.evaluation || null, contact: fForm.contact || null, email: fForm.email || null, telephone: fForm.telephone || null }
  const r = fForm.id ? await supabase.from('fournisseurs').update(row).eq('id', fForm.id) : await supabase.from('fournisseurs').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  fOpen.value = false; fournCharge.value = false; await chargerFourn()
}
async function fSupprimer(f) { if (!confirm('Supprimer ce fournisseur ?')) return; await supabase.from('fournisseurs').update({ actif: false }).eq('id', f.id); fournCharge.value = false; await chargerFourn() }

// ---------- COMMANDES ----------
const cmdCharge = ref(false), cmdLoading = ref(false), commandes = ref([])
async function chargerCmd() {
  if (cmdCharge.value || cmdLoading.value) return
  cmdLoading.value = true
  const r = await fetchAllPaged(() => supabase.from('commandes_achats').select('*').eq('actif', true))
  commandes.value = (r || []).sort((a, b) => String(b.date_commande || '').localeCompare(String(a.date_commande || '')) || b.id - a.id)
  cmdCharge.value = true; cmdLoading.value = false
}
const cmdRetard = (c) => (c.statut === 'en_cours' || c.statut === 'partielle') && c.date_livraison_prevue && String(c.date_livraison_prevue).slice(0, 10) < today
const cmdKpi = computed(() => { const l = commandes.value; return { enCours: l.filter(c => c.statut === 'en_cours' || c.statut === 'partielle').length, retard: l.filter(cmdRetard).length, montant: l.filter(c => c.statut !== 'annulee').reduce((s, c) => s + num(c.montant), 0) } })
const cForm = reactive({ id: null, numero: '', fournisseur: '', date_commande: today, date_livraison_prevue: '', objet: '', montant: '', devise: 'DA', statut: 'en_cours' })
const cOpen = ref(false)
function cNouveau() { Object.assign(cForm, { id: null, numero: 'CA-' + new Date().getFullYear() + '-' + String(commandes.value.length + 1).padStart(3, '0'), fournisseur: '', date_commande: today, date_livraison_prevue: '', objet: '', montant: '', devise: 'DA', statut: 'en_cours' }); cOpen.value = true }
function cEditer(c) { Object.assign(cForm, { id: c.id, numero: c.numero || '', fournisseur: c.fournisseur || '', date_commande: c.date_commande || today, date_livraison_prevue: c.date_livraison_prevue || '', objet: c.objet || '', montant: c.montant ?? '', devise: c.devise || 'DA', statut: c.statut || 'en_cours' }); cOpen.value = true }
async function cEnregistrer() {
  if (!cForm.fournisseur && !cForm.objet) { alert('Renseignez le fournisseur ou l\'objet.'); return }
  const row = { numero: cForm.numero || null, fournisseur: cForm.fournisseur || null, date_commande: cForm.date_commande || today, date_livraison_prevue: cForm.date_livraison_prevue || null, objet: cForm.objet || null, montant: cForm.montant === '' ? null : num(cForm.montant), devise: cForm.devise || 'DA', statut: cForm.statut }
  const r = cForm.id ? await supabase.from('commandes_achats').update(row).eq('id', cForm.id) : await supabase.from('commandes_achats').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  cOpen.value = false; cmdCharge.value = false; await chargerCmd()
}
async function cSupprimer(c) { if (!confirm('Supprimer cette commande ?')) return; await supabase.from('commandes_achats').update({ actif: false }).eq('id', c.id); cmdCharge.value = false; await chargerCmd() }
</script>

<template>
  <div class="mat">
    <PageHeader title="Matières & achats" tone="amber" subtitle="Stock matières premières & articles de conditionnement, fournisseurs agréés et commandes d'achat." />

    <nav class="ctab-bar">
      <button class="ctab" :class="{ on: tab === 'stock' }" @click="tab = 'stock'; chargerMat()"><span>🧪</span>Stock MP / AC</button>
      <button class="ctab" :class="{ on: tab === 'fournisseurs' }" @click="tab = 'fournisseurs'; chargerFourn()"><span>🏭</span>Fournisseurs</button>
      <button class="ctab" :class="{ on: tab === 'commandes' }" @click="tab = 'commandes'; chargerCmd()"><span>🧾</span>Commandes</button>
    </nav>

    <datalist id="dl-fourn"><option v-for="f in fournOpts" :key="f" :value="f" /></datalist>

    <!-- ===== STOCK ===== -->
    <div v-show="tab === 'stock'">
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ matKpi.total }}</div><div class="tile-l">Références MP / AC</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: matKpi.sousSeuil ? '#b45309' : '#15803d' }">{{ matKpi.sousSeuil }}</div><div class="tile-l">Sous seuil</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: matKpi.quarantaine ? '#b45309' : '#15803d' }">{{ matKpi.quarantaine }}</div><div class="tile-l">En quarantaine</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: matKpi.perem ? '#dc2626' : '#15803d' }">{{ matKpi.perem }}</div><div class="tile-l">Péremption ≤ 90 j</div></div>
      </div>
      <section class="card">
        <div class="sec-head">
          <div class="filtres">
            <input v-model="mfRech" class="f-in" type="search" placeholder="Code, désignation, lot, fournisseur…" />
            <select v-model="mfType" class="f-sel"><option value="">Tous types</option><option v-for="(l, k) in TYPE_MAT" :key="k" :value="k">{{ l }}</option></select>
            <select v-model="mfStatut" class="f-sel"><option value="">Tous statuts</option><option v-for="(m, k) in STATUT_Q" :key="k" :value="k">{{ m[0] }}</option></select>
          </div>
          <button class="btn primary" @click="mNouveau">+ Nouvel article</button>
        </div>
        <div v-if="mOpen" class="miniform">
          <div class="mf-grid">
            <label>Code<input v-model="mForm.code" /></label>
            <label class="full2">Désignation<input v-model="mForm.designation" /></label>
            <label>Type<select v-model="mForm.type"><option v-for="(l, k) in TYPE_MAT" :key="k" :value="k">{{ l }}</option></select></label>
            <label>Unité<input v-model="mForm.unite" /></label>
            <label>Stock<input type="number" v-model="mForm.stock" /></label>
            <label>Seuil<input type="number" v-model="mForm.seuil" /></label>
            <label>N° de lot<input v-model="mForm.numero_lot" /></label>
            <label>Péremption<input type="date" v-model="mForm.peremption" /></label>
            <label>Statut qualité<select v-model="mForm.statut_qualite"><option v-for="(m, k) in STATUT_Q" :key="k" :value="k">{{ m[0] }}</option></select></label>
            <label>Fournisseur<input v-model="mForm.fournisseur" list="dl-fourn" /></label>
            <label>Emplacement<input v-model="mForm.emplacement" /></label>
            <label>Prix unitaire (DA)<input type="number" v-model="mForm.prix" /></label>
          </div>
          <div class="mf-act"><button class="btn" @click="mOpen = false">Annuler</button><button class="btn primary" @click="mEnregistrer">Enregistrer</button></div>
        </div>
        <p v-if="matLoading" class="muted-sm">Chargement…</p>
        <table v-else-if="matFiltres.length" class="tbl">
          <thead><tr><th>Code</th><th>Désignation</th><th>Type</th><th class="r">Stock</th><th class="r">Seuil</th><th>Lot</th><th>Péremption</th><th>Qualité</th><th></th></tr></thead>
          <tbody>
            <tr v-for="m in matFiltres" :key="m.id" :class="{ 'row-warn': sousSeuil(m) || m.statut_qualite === 'quarantaine', 'row-crit': peremProche(m) || m.statut_qualite === 'rejete' }">
              <td class="mono">{{ m.code || '—' }}</td>
              <td><b>{{ m.designation }}</b></td>
              <td class="dim">{{ TYPE_MAT[m.type] || m.type }}</td>
              <td class="r" :style="{ color: sousSeuil(m) ? '#b45309' : '#0f172a', fontWeight: sousSeuil(m) ? 700 : 400 }">{{ fmtN(m.stock) }} {{ m.unite }}</td>
              <td class="r dim">{{ fmtN(m.seuil) }}</td>
              <td class="mono dim">{{ m.numero_lot || '—' }}</td>
              <td :style="{ color: peremProche(m) ? '#dc2626' : '#334155', fontWeight: peremProche(m) ? 700 : 400 }">{{ fmtDate(m.peremption) }}</td>
              <td><span class="bdg" :style="{ color: (STATUT_Q[m.statut_qualite] || [])[1], background: (STATUT_Q[m.statut_qualite] || [])[2] }">{{ (STATUT_Q[m.statut_qualite] || [m.statut_qualite])[0] }}</span></td>
              <td class="r nowrap"><button class="ic" @click="mEditer(m)" title="Éditer">✎</button><button class="ic del" @click="mSupprimer(m)" title="Supprimer">🗑</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted-sm">Aucune matière enregistrée.</p>
      </section>
    </div>

    <!-- ===== FOURNISSEURS ===== -->
    <div v-show="tab === 'fournisseurs'">
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ fournKpi.total }}</div><div class="tile-l">Fournisseurs</div></div>
        <div class="tile"><div class="tile-v" style="color:#15803d">{{ fournKpi.agrees }}</div><div class="tile-l">Agréés</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: fournKpi.nonAgrees ? '#b45309' : '#15803d' }">{{ fournKpi.nonAgrees }}</div><div class="tile-l">Non agréés</div></div>
      </div>
      <section class="card">
        <div class="sec-head"><h3 class="card-title" style="margin:0">Fournisseurs</h3><button class="btn primary" @click="fNouveau">+ Nouveau fournisseur</button></div>
        <div v-if="fOpen" class="miniform">
          <div class="mf-grid">
            <label>Code<input v-model="fForm.code" /></label>
            <label class="full2">Nom<input v-model="fForm.nom" /></label>
            <label>Type<select v-model="fForm.type"><option v-for="(l, k) in TYPE_FOURN" :key="k" :value="k">{{ l }}</option></select></label>
            <label class="chk"><input type="checkbox" v-model="fForm.agree" /> Agréé</label>
            <label>Date d'agrément<input type="date" v-model="fForm.date_agrement" /></label>
            <label>Contact<input v-model="fForm.contact" /></label>
            <label>Email<input v-model="fForm.email" /></label>
            <label>Téléphone<input v-model="fForm.telephone" /></label>
            <label class="full">Évaluation<input v-model="fForm.evaluation" placeholder="qualité, délais, remarques…" /></label>
          </div>
          <div class="mf-act"><button class="btn" @click="fOpen = false">Annuler</button><button class="btn primary" @click="fEnregistrer">Enregistrer</button></div>
        </div>
        <p v-if="fournLoading" class="muted-sm">Chargement…</p>
        <table v-else-if="fournisseurs.length" class="tbl">
          <thead><tr><th>Code</th><th>Nom</th><th>Type</th><th>Agrément</th><th>Contact</th><th>Email</th><th>Tél.</th><th></th></tr></thead>
          <tbody>
            <tr v-for="f in fournisseurs" :key="f.id">
              <td class="mono">{{ f.code || '—' }}</td>
              <td><b>{{ f.nom }}</b></td>
              <td class="dim">{{ TYPE_FOURN[f.type] || f.type }}</td>
              <td><span class="bdg" :style="f.agree ? { color: '#15803d', background: '#dcfce7' } : { color: '#b45309', background: '#fef3c7' }">{{ f.agree ? 'Agréé' : 'Non agréé' }}</span></td>
              <td class="dim">{{ f.contact || '—' }}</td>
              <td class="dim">{{ f.email || '—' }}</td>
              <td class="dim">{{ f.telephone || '—' }}</td>
              <td class="r nowrap"><button class="ic" @click="fEditer(f)" title="Éditer">✎</button><button class="ic del" @click="fSupprimer(f)" title="Supprimer">🗑</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted-sm">Aucun fournisseur enregistré.</p>
      </section>
    </div>

    <!-- ===== COMMANDES ===== -->
    <div v-show="tab === 'commandes'">
      <div class="tiles">
        <div class="tile"><div class="tile-v" style="color:#1d4ed8">{{ cmdKpi.enCours }}</div><div class="tile-l">Commandes en cours</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: cmdKpi.retard ? '#dc2626' : '#15803d' }">{{ cmdKpi.retard }}</div><div class="tile-l">Livraisons en retard</div></div>
        <div class="tile"><div class="tile-v">{{ fmtN(Math.round(cmdKpi.montant)) }} DA</div><div class="tile-l">Montant engagé</div></div>
      </div>
      <section class="card">
        <div class="sec-head"><h3 class="card-title" style="margin:0">Commandes d'achat</h3><button class="btn primary" @click="cNouveau">+ Nouvelle commande</button></div>
        <div v-if="cOpen" class="miniform">
          <div class="mf-grid">
            <label>N°<input v-model="cForm.numero" /></label>
            <label>Fournisseur<input v-model="cForm.fournisseur" list="dl-fourn" /></label>
            <label>Statut<select v-model="cForm.statut"><option v-for="(m, k) in STATUT_CMD" :key="k" :value="k">{{ m[0] }}</option></select></label>
            <label>Date commande<input type="date" v-model="cForm.date_commande" /></label>
            <label>Livraison prévue<input type="date" v-model="cForm.date_livraison_prevue" /></label>
            <label>Montant (DA)<input type="number" v-model="cForm.montant" /></label>
            <label class="full">Objet<input v-model="cForm.objet" /></label>
          </div>
          <div class="mf-act"><button class="btn" @click="cOpen = false">Annuler</button><button class="btn primary" @click="cEnregistrer">Enregistrer</button></div>
        </div>
        <p v-if="cmdLoading" class="muted-sm">Chargement…</p>
        <table v-else-if="commandes.length" class="tbl">
          <thead><tr><th>N°</th><th>Fournisseur</th><th>Objet</th><th>Commande</th><th>Livraison</th><th class="r">Montant</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            <tr v-for="c in commandes" :key="c.id" :class="{ 'row-crit': cmdRetard(c) }">
              <td class="mono">{{ c.numero || '—' }}</td>
              <td><b>{{ c.fournisseur || '—' }}</b></td>
              <td class="dim">{{ c.objet || '—' }}</td>
              <td class="dim">{{ fmtDate(c.date_commande) }}</td>
              <td :style="{ color: cmdRetard(c) ? '#dc2626' : '#334155', fontWeight: cmdRetard(c) ? 700 : 400 }">{{ fmtDate(c.date_livraison_prevue) }}</td>
              <td class="r">{{ c.montant != null ? fmtN(c.montant) + ' ' + (c.devise || 'DA') : '—' }}</td>
              <td><span class="bdg" :style="{ color: (STATUT_CMD[c.statut] || [])[1], background: (STATUT_CMD[c.statut] || [])[2] }">{{ (STATUT_CMD[c.statut] || [c.statut])[0] }}</span></td>
              <td class="r nowrap"><button class="ic" @click="cEditer(c)" title="Éditer">✎</button><button class="ic del" @click="cSupprimer(c)" title="Supprimer">🗑</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted-sm">Aucune commande d'achat.</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.mat { padding: 2px; }
.muted-sm { color: #94a3b8; font-size: 13px; padding: 6px 2px; }
.ctab-bar { display: flex; gap: 2px; border-bottom: 2px solid #e2e8f0; margin: 0 0 18px; overflow-x: auto; }
.ctab { border: 0; background: none; font: inherit; font-size: 14px; font-weight: 700; color: #64748b; padding: 11px 16px; cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 7px; border-bottom: 2px solid transparent; margin-bottom: -2px; }
.ctab:hover { color: #b45309; }
.ctab.on { color: #b45309; border-bottom-color: #b45309; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin-bottom: 16px; }
.tile { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; }
.tile-v { font-size: 24px; font-weight: 800; color: #0f172a; line-height: 1.05; font-variant-numeric: tabular-nums; }
.tile-l { font-size: 12.5px; color: #64748b; font-weight: 600; margin-top: 4px; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px 18px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.card-title { font-size: 15px; font-weight: 800; color: #0f172a; }
.sec-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.filtres { display: flex; gap: 8px; flex-wrap: wrap; }
.f-in, .f-sel { padding: 8px 11px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; font-weight: 600; }
.btn { border: 1px solid #cbd5e1; background: #fff; color: #334155; font-weight: 700; font-size: 13px; padding: 8px 13px; border-radius: 9px; cursor: pointer; }
.btn:hover { background: #f8fafc; }
.btn.primary { background: #b45309; border-color: #b45309; color: #fff; }
.btn.primary:hover { background: #92400e; }
.miniform { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin-bottom: 14px; }
.mf-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 11px 14px; }
.mf-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #475569; }
.mf-grid label.full { grid-column: 1 / -1; }
.mf-grid label.full2 { grid-column: span 2; }
.mf-grid label.chk { flex-direction: row; align-items: center; gap: 7px; }
.mf-grid input, .mf-grid select { font: inherit; font-size: 13.5px; font-weight: 500; color: #1b2733; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.mf-grid label.chk input { width: auto; }
.mf-act { display: flex; justify-content: flex-end; gap: 9px; margin-top: 12px; }
.tbl { width: 100%; border-collapse: collapse; font-size: 13px; }
.tbl th { text-align: left; font-size: 10.5px; color: #64748b; font-weight: 700; padding: 7px 8px; border-bottom: 1px solid #e2e8f0; text-transform: uppercase; letter-spacing: .02em; }
.tbl td { padding: 8px; border-bottom: 1px solid #f1f5f9; }
.tbl .r { text-align: right; } .tbl .dim { color: #64748b; } .tbl .mono { font-variant-numeric: tabular-nums; font-size: 12.5px; }
.tbl .nowrap { white-space: nowrap; }
.row-warn td { background: #fffbeb; } .row-crit td { background: #fef2f2; }
.bdg { font-size: 11px; font-weight: 800; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.ic { border: 0; background: none; cursor: pointer; font-size: 14px; padding: 3px 5px; border-radius: 6px; opacity: .75; }
.ic:hover { opacity: 1; background: #f1f5f9; } .ic.del:hover { background: #fee2e2; }
@media (max-width: 820px) { .mf-grid { grid-template-columns: 1fr; } .mf-grid label.full2 { grid-column: auto; } }
</style>
