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

const TYPE_BON = { preventif: ['Préventif', '#0f766e', '#ccfbf1'], curatif: ['Curatif', '#b91c1c', '#fee2e2'], amelioratif: ['Amélioratif', '#4338ca', '#eef2ff'], inspection: ['Inspection', '#475569', '#f1f5f9'] }
const PRIO = { basse: ['Basse', '#64748b', '#f1f5f9'], normale: ['Normale', '#1d4ed8', '#dbeafe'], haute: ['Haute', '#b45309', '#fef3c7'], urgente: ['Urgente', '#b91c1c', '#fee2e2'] }
const STATUT_BON = { ouvert: ['Ouvert', '#1d4ed8', '#dbeafe'], planifie: ['Planifié', '#6d28d9', '#ede9fe'], en_cours: ['En cours', '#b45309', '#fef3c7'], clos: ['Clos', '#15803d', '#dcfce7'], annule: ['Annulé', '#64748b', '#f1f5f9'] }
const TYPE_PREV = { graissage: 'Graissage', controle: 'Contrôle', remplacement: 'Remplacement', nettoyage: 'Nettoyage', calibration: 'Calibration', autre: 'Autre' }

const tab = ref('bons')
const equipements = ref([])
const equipLabel = (id) => { const e = equipements.value.find(x => String(x.id) === String(id)); return e ? (e.code + (e.nom ? ' — ' + e.nom : '')) : '—' }
const equipCode = (id) => { const e = equipements.value.find(x => String(x.id) === String(id)); return e ? e.code : '—' }

onMounted(async () => { equipements.value = await getEquipements(); chargerBons() })

// ---------- BONS DE TRAVAIL ----------
const bonsCharge = ref(false), bonsLoading = ref(false), bons = ref([])
async function chargerBons() {
  if (bonsCharge.value || bonsLoading.value) return
  bonsLoading.value = true
  const r = await fetchAllPaged(() => supabase.from('maintenance_bons').select('*').eq('actif', true))
  bons.value = (r || []).sort((a, b) => String(b.date_creation || '').localeCompare(String(a.date_creation || '')) || b.id - a.id)
  bonsCharge.value = true; bonsLoading.value = false
}
const fStatut = ref(''), fType = ref(''), fRech = ref('')
const estOuvert = (b) => b.statut !== 'clos' && b.statut !== 'annule'
const enRetard = (b) => estOuvert(b) && b.date_prevue && String(b.date_prevue).slice(0, 10) < today
const bonsFiltres = computed(() => {
  const q = fRech.value.trim().toLowerCase()
  return bons.value.filter(b => {
    if (fStatut.value && b.statut !== fStatut.value) return false
    if (fType.value && b.type !== fType.value) return false
    if (q && ![b.numero, b.titre, equipLabel(b.equipement_id), b.intervenant].some(v => String(v || '').toLowerCase().includes(q))) return false
    return true
  })
})
const bonsKpi = computed(() => {
  const l = bons.value
  const closMois = l.filter(b => b.statut === 'clos' && String(b.date_cloture || '').slice(0, 7) === today.slice(0, 7))
  const durees = l.filter(b => b.statut === 'clos' && num(b.duree_min) > 0).map(b => num(b.duree_min))
  const mttr = durees.length ? durees.reduce((a, b) => a + b, 0) / durees.length : 0
  return { ouverts: l.filter(estOuvert).length, enCours: l.filter(b => b.statut === 'en_cours').length, retard: l.filter(enRetard).length, closMois: closMois.length, mttr }
})
const bForm = reactive({ id: null, numero: '', equipement_id: '', type: 'curatif', priorite: 'normale', statut: 'ouvert', titre: '', description: '', demandeur: '', intervenant: '', date_prevue: '', date_cloture: '', duree_min: '', cout: '', pieces: '' })
const bOpen = ref(false)
function bNouveau(pre = {}) { Object.assign(bForm, { id: null, numero: 'OT-' + new Date().getFullYear() + '-' + String(bons.value.length + 1).padStart(4, '0'), equipement_id: '', type: 'curatif', priorite: 'normale', statut: 'ouvert', titre: '', description: '', demandeur: '', intervenant: '', date_prevue: '', date_cloture: '', duree_min: '', cout: '', pieces: '' }, pre); bOpen.value = true }
function bEditer(b) { Object.assign(bForm, { id: b.id, numero: b.numero || '', equipement_id: b.equipement_id || '', type: b.type || 'curatif', priorite: b.priorite || 'normale', statut: b.statut || 'ouvert', titre: b.titre || '', description: b.description || '', demandeur: b.demandeur || '', intervenant: b.intervenant || '', date_prevue: b.date_prevue || '', date_cloture: b.date_cloture || '', duree_min: b.duree_min ?? '', cout: b.cout ?? '', pieces: b.pieces || '' }); bOpen.value = true }
async function bEnregistrer() {
  if (!bForm.titre) { alert('Donnez un titre au bon.'); return }
  const row = { numero: bForm.numero || null, equipement_id: bForm.equipement_id || null, type: bForm.type, priorite: bForm.priorite, statut: bForm.statut, titre: bForm.titre, description: bForm.description || null, demandeur: bForm.demandeur || null, intervenant: bForm.intervenant || null, date_prevue: bForm.date_prevue || null, date_cloture: (bForm.statut === 'clos' ? (bForm.date_cloture || today) : (bForm.date_cloture || null)), duree_min: bForm.duree_min === '' ? null : num(bForm.duree_min), cout: bForm.cout === '' ? null : num(bForm.cout), pieces: bForm.pieces || null }
  const r = bForm.id ? await supabase.from('maintenance_bons').update(row).eq('id', bForm.id) : await supabase.from('maintenance_bons').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  bOpen.value = false; bonsCharge.value = false; await chargerBons()
}
async function bSupprimer(b) { if (!confirm('Supprimer ce bon de travail ?')) return; await supabase.from('maintenance_bons').update({ actif: false }).eq('id', b.id); bonsCharge.value = false; await chargerBons() }

// ---------- PLAN PRÉVENTIF ----------
const prevCharge = ref(false), prevLoading = ref(false), preventif = ref([])
async function chargerPrev() {
  if (prevCharge.value || prevLoading.value) return
  prevLoading.value = true
  const r = await fetchAllPaged(() => supabase.from('maintenance_preventif').select('*').eq('actif', true))
  preventif.value = r || []
  prevCharge.value = true; prevLoading.value = false
}
function statutPrev(p) { const pd = addJours(p.derniere_date, p.frequence_jours); if (!pd) return { prochaine: null, label: '—', c: '#94a3b8', bg: '#f1f5f9' }; if (pd < today) return { prochaine: pd, label: 'En retard', c: '#b91c1c', bg: '#fee2e2' }; if (pd <= dans14) return { prochaine: pd, label: 'Bientôt', c: '#b45309', bg: '#fef3c7' }; return { prochaine: pd, label: 'À jour', c: '#15803d', bg: '#dcfce7' } }
const prevTri = computed(() => [...preventif.value].sort((a, b) => String(statutPrev(a).prochaine || '9').localeCompare(String(statutPrev(b).prochaine || '9'))))
const prevKpi = computed(() => { let retard = 0, bientot = 0; for (const p of preventif.value) { const l = statutPrev(p).label; if (l === 'En retard') retard++; else if (l === 'Bientôt') bientot++ } return { total: preventif.value.length, retard, bientot } })
const pForm = reactive({ id: null, equipement_id: '', libelle: '', type: 'controle', frequence_jours: '', derniere_date: '', responsable: '' })
const pOpen = ref(false)
function pNouveau() { Object.assign(pForm, { id: null, equipement_id: '', libelle: '', type: 'controle', frequence_jours: '', derniere_date: '', responsable: '' }); pOpen.value = true }
function pEditer(p) { Object.assign(pForm, { id: p.id, equipement_id: p.equipement_id || '', libelle: p.libelle || '', type: p.type || 'controle', frequence_jours: p.frequence_jours ?? '', derniere_date: p.derniere_date || '', responsable: p.responsable || '' }); pOpen.value = true }
async function pEnregistrer() {
  if (!pForm.libelle) { alert('Donnez un libellé à la gamme.'); return }
  const row = { equipement_id: pForm.equipement_id || null, libelle: pForm.libelle, type: pForm.type, frequence_jours: pForm.frequence_jours === '' ? null : num(pForm.frequence_jours), derniere_date: pForm.derniere_date || null, responsable: pForm.responsable || null }
  const r = pForm.id ? await supabase.from('maintenance_preventif').update(row).eq('id', pForm.id) : await supabase.from('maintenance_preventif').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  pOpen.value = false; prevCharge.value = false; await chargerPrev()
}
async function pSupprimer(p) { if (!confirm('Supprimer cette gamme ?')) return; await supabase.from('maintenance_preventif').update({ actif: false }).eq('id', p.id); prevCharge.value = false; await chargerPrev() }
// Générer un bon préventif depuis une gamme
function genererBon(p) { tab.value = 'bons'; chargerBons(); bNouveau({ equipement_id: p.equipement_id || '', type: 'preventif', priorite: 'normale', titre: p.libelle, description: 'Maintenance préventive — ' + (TYPE_PREV[p.type] || p.type || ''), date_prevue: statutPrev(p).prochaine || '' }) }

// ---------- PIÈCES DE RECHANGE ----------
const piecesCharge = ref(false), piecesLoading = ref(false), pieces = ref([])
async function chargerPieces() {
  if (piecesCharge.value || piecesLoading.value) return
  piecesLoading.value = true
  const r = await fetchAllPaged(() => supabase.from('maintenance_pieces').select('*').eq('actif', true))
  pieces.value = (r || []).sort((a, b) => String(a.designation || '').localeCompare(String(b.designation || ''), 'fr'))
  piecesCharge.value = true; piecesLoading.value = false
}
const sousSeuil = (x) => num(x.stock) <= num(x.seuil)
const piecesKpi = computed(() => ({ total: pieces.value.length, sousSeuil: pieces.value.filter(sousSeuil).length, critiques: pieces.value.filter(x => x.critique && sousSeuil(x)).length }))
const xForm = reactive({ id: null, reference: '', designation: '', equipement_id: '', stock: '', seuil: '', emplacement: '', prix: '', critique: false })
const xOpen = ref(false)
function xNouveau() { Object.assign(xForm, { id: null, reference: '', designation: '', equipement_id: '', stock: '', seuil: '', emplacement: '', prix: '', critique: false }); xOpen.value = true }
function xEditer(x) { Object.assign(xForm, { id: x.id, reference: x.reference || '', designation: x.designation || '', equipement_id: x.equipement_id || '', stock: x.stock ?? '', seuil: x.seuil ?? '', emplacement: x.emplacement || '', prix: x.prix ?? '', critique: !!x.critique }); xOpen.value = true }
async function xEnregistrer() {
  if (!xForm.designation) { alert('Donnez une désignation à la pièce.'); return }
  const row = { reference: xForm.reference || null, designation: xForm.designation, equipement_id: xForm.equipement_id || null, stock: num(xForm.stock), seuil: num(xForm.seuil), emplacement: xForm.emplacement || null, prix: xForm.prix === '' ? null : num(xForm.prix), critique: !!xForm.critique }
  const r = xForm.id ? await supabase.from('maintenance_pieces').update(row).eq('id', xForm.id) : await supabase.from('maintenance_pieces').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  xOpen.value = false; piecesCharge.value = false; await chargerPieces()
}
async function xSupprimer(x) { if (!confirm('Supprimer cette pièce ?')) return; await supabase.from('maintenance_pieces').update({ actif: false }).eq('id', x.id); piecesCharge.value = false; await chargerPieces() }
</script>

<template>
  <div class="gmao">
    <PageHeader title="Maintenance — GMAO" tone="cyan" subtitle="Bons de travail, plan préventif et pièces de rechange — en complément des indicateurs TPM (dérivés du TRS)." />

    <nav class="ctab-bar">
      <button class="ctab" :class="{ on: tab === 'bons' }" @click="tab = 'bons'; chargerBons()"><span>🧰</span>Bons de travail</button>
      <button class="ctab" :class="{ on: tab === 'preventif' }" @click="tab = 'preventif'; chargerPrev()"><span>🗓️</span>Plan préventif</button>
      <button class="ctab" :class="{ on: tab === 'pieces' }" @click="tab = 'pieces'; chargerPieces()"><span>⚙️</span>Pièces de rechange</button>
    </nav>

    <!-- ===== BONS ===== -->
    <div v-show="tab === 'bons'">
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ bonsKpi.ouverts }}</div><div class="tile-l">Bons ouverts</div></div>
        <div class="tile"><div class="tile-v" style="color:#b45309">{{ bonsKpi.enCours }}</div><div class="tile-l">En cours</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: bonsKpi.retard ? '#dc2626' : '#15803d' }">{{ bonsKpi.retard }}</div><div class="tile-l">En retard</div></div>
        <div class="tile"><div class="tile-v" style="color:#15803d">{{ bonsKpi.closMois }}</div><div class="tile-l">Clos ce mois</div></div>
        <div class="tile"><div class="tile-v">{{ bonsKpi.mttr ? Math.round(bonsKpi.mttr) + ' min' : '—' }}</div><div class="tile-l">MTTR réel (clos)</div></div>
      </div>
      <section class="card">
        <div class="sec-head">
          <div class="filtres">
            <input v-model="fRech" class="f-in" type="search" placeholder="Rechercher…" />
            <select v-model="fStatut" class="f-sel"><option value="">Tous statuts</option><option v-for="(m, k) in STATUT_BON" :key="k" :value="k">{{ m[0] }}</option></select>
            <select v-model="fType" class="f-sel"><option value="">Tous types</option><option v-for="(m, k) in TYPE_BON" :key="k" :value="k">{{ m[0] }}</option></select>
          </div>
          <button class="btn primary" @click="bNouveau()">+ Nouveau bon</button>
        </div>
        <div v-if="bOpen" class="miniform">
          <div class="mf-grid">
            <label>N°<input v-model="bForm.numero" /></label>
            <label>Équipement<select v-model="bForm.equipement_id"><option value="">—</option><option v-for="e in equipements" :key="e.id" :value="String(e.id)">{{ e.code }}{{ e.nom ? ' — ' + e.nom : '' }}</option></select></label>
            <label>Type<select v-model="bForm.type"><option v-for="(m, k) in TYPE_BON" :key="k" :value="k">{{ m[0] }}</option></select></label>
            <label>Priorité<select v-model="bForm.priorite"><option v-for="(m, k) in PRIO" :key="k" :value="k">{{ m[0] }}</option></select></label>
            <label>Statut<select v-model="bForm.statut"><option v-for="(m, k) in STATUT_BON" :key="k" :value="k">{{ m[0] }}</option></select></label>
            <label>Date prévue<input type="date" v-model="bForm.date_prevue" /></label>
            <label class="full">Titre<input v-model="bForm.titre" /></label>
            <label class="full">Description<input v-model="bForm.description" /></label>
            <label>Demandeur<input v-model="bForm.demandeur" /></label>
            <label>Intervenant<input v-model="bForm.intervenant" /></label>
            <label>Durée (min)<input type="number" v-model="bForm.duree_min" /></label>
            <label>Coût (DA)<input type="number" v-model="bForm.cout" /></label>
            <label v-if="bForm.statut === 'clos'">Date clôture<input type="date" v-model="bForm.date_cloture" /></label>
            <label class="full">Pièces utilisées<input v-model="bForm.pieces" /></label>
          </div>
          <div class="mf-act"><button class="btn" @click="bOpen = false">Annuler</button><button class="btn primary" @click="bEnregistrer">Enregistrer</button></div>
        </div>
        <p v-if="bonsLoading" class="muted-sm">Chargement…</p>
        <table v-else-if="bonsFiltres.length" class="tbl">
          <thead><tr><th>N°</th><th>Équipement</th><th>Type</th><th>Titre</th><th>Priorité</th><th>Statut</th><th>Prévu</th><th>Intervenant</th><th></th></tr></thead>
          <tbody>
            <tr v-for="b in bonsFiltres" :key="b.id" :class="{ 'row-retard': enRetard(b) }">
              <td class="mono">{{ b.numero || '—' }}</td>
              <td class="dim">{{ b.equipement_id ? equipCode(b.equipement_id) : '—' }}</td>
              <td><span class="bdg" :style="{ color: (TYPE_BON[b.type] || [])[1], background: (TYPE_BON[b.type] || [])[2] }">{{ (TYPE_BON[b.type] || [b.type])[0] }}</span></td>
              <td><b>{{ b.titre }}</b></td>
              <td><span class="bdg" :style="{ color: (PRIO[b.priorite] || [])[1], background: (PRIO[b.priorite] || [])[2] }">{{ (PRIO[b.priorite] || [b.priorite])[0] }}</span></td>
              <td><span class="bdg" :style="{ color: (STATUT_BON[b.statut] || [])[1], background: (STATUT_BON[b.statut] || [])[2] }">{{ (STATUT_BON[b.statut] || [b.statut])[0] }}</span></td>
              <td :style="{ color: enRetard(b) ? '#dc2626' : '#334155', fontWeight: enRetard(b) ? 700 : 400 }">{{ fmtDate(b.date_prevue) }}</td>
              <td class="dim">{{ b.intervenant || '—' }}</td>
              <td class="r nowrap"><button class="ic" @click="bEditer(b)" title="Éditer">✎</button><button class="ic del" @click="bSupprimer(b)" title="Supprimer">🗑</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted-sm">Aucun bon de travail. Créez-en un pour tracer les interventions.</p>
      </section>
    </div>

    <!-- ===== PRÉVENTIF ===== -->
    <div v-show="tab === 'preventif'">
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ prevKpi.total }}</div><div class="tile-l">Gammes préventives</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: prevKpi.retard ? '#dc2626' : '#15803d' }">{{ prevKpi.retard }}</div><div class="tile-l">En retard</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: prevKpi.bientot ? '#b45309' : '#15803d' }">{{ prevKpi.bientot }}</div><div class="tile-l">Bientôt (≤ 14 j)</div></div>
      </div>
      <section class="card">
        <div class="sec-head"><h3 class="card-title" style="margin:0">Gammes de maintenance préventive</h3><button class="btn primary" @click="pNouveau">+ Nouvelle gamme</button></div>
        <div v-if="pOpen" class="miniform">
          <div class="mf-grid">
            <label>Équipement<select v-model="pForm.equipement_id"><option value="">—</option><option v-for="e in equipements" :key="e.id" :value="String(e.id)">{{ e.code }}{{ e.nom ? ' — ' + e.nom : '' }}</option></select></label>
            <label>Type<select v-model="pForm.type"><option v-for="(l, k) in TYPE_PREV" :key="k" :value="k">{{ l }}</option></select></label>
            <label class="full">Libellé<input v-model="pForm.libelle" placeholder="Graissage paliers, contrôle courroies…" /></label>
            <label>Fréquence (jours)<input type="number" v-model="pForm.frequence_jours" /></label>
            <label>Dernière réalisation<input type="date" v-model="pForm.derniere_date" /></label>
            <label>Responsable<input v-model="pForm.responsable" /></label>
          </div>
          <div class="mf-act"><button class="btn" @click="pOpen = false">Annuler</button><button class="btn primary" @click="pEnregistrer">Enregistrer</button></div>
        </div>
        <p v-if="prevLoading" class="muted-sm">Chargement…</p>
        <table v-else-if="prevTri.length" class="tbl">
          <thead><tr><th>Équipement</th><th>Gamme</th><th>Type</th><th class="r">Fréq.</th><th>Dernière</th><th>Prochaine</th><th>Statut</th><th>Resp.</th><th></th></tr></thead>
          <tbody>
            <tr v-for="p in prevTri" :key="p.id">
              <td class="dim">{{ p.equipement_id ? equipCode(p.equipement_id) : '—' }}</td>
              <td><b>{{ p.libelle }}</b></td>
              <td class="dim">{{ TYPE_PREV[p.type] || p.type }}</td>
              <td class="r">{{ p.frequence_jours ? p.frequence_jours + ' j' : '—' }}</td>
              <td>{{ fmtDate(p.derniere_date) }}</td>
              <td>{{ fmtDate(statutPrev(p).prochaine) }}</td>
              <td><span class="bdg" :style="{ color: statutPrev(p).c, background: statutPrev(p).bg }">{{ statutPrev(p).label }}</span></td>
              <td class="dim">{{ p.responsable || '—' }}</td>
              <td class="r nowrap"><button class="ic" @click="genererBon(p)" title="Générer un bon">➤</button><button class="ic" @click="pEditer(p)" title="Éditer">✎</button><button class="ic del" @click="pSupprimer(p)" title="Supprimer">🗑</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted-sm">Aucune gamme. Définissez les opérations préventives et leur périodicité.</p>
      </section>
    </div>

    <!-- ===== PIÈCES ===== -->
    <div v-show="tab === 'pieces'">
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ piecesKpi.total }}</div><div class="tile-l">Références</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: piecesKpi.sousSeuil ? '#b45309' : '#15803d' }">{{ piecesKpi.sousSeuil }}</div><div class="tile-l">Sous seuil</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: piecesKpi.critiques ? '#dc2626' : '#15803d' }">{{ piecesKpi.critiques }}</div><div class="tile-l">Critiques à commander</div></div>
      </div>
      <section class="card">
        <div class="sec-head"><h3 class="card-title" style="margin:0">Pièces de rechange</h3><button class="btn primary" @click="xNouveau">+ Nouvelle pièce</button></div>
        <div v-if="xOpen" class="miniform">
          <div class="mf-grid">
            <label>Référence<input v-model="xForm.reference" /></label>
            <label class="full">Désignation<input v-model="xForm.designation" /></label>
            <label>Équipement<select v-model="xForm.equipement_id"><option value="">— (générique)</option><option v-for="e in equipements" :key="e.id" :value="String(e.id)">{{ e.code }}{{ e.nom ? ' — ' + e.nom : '' }}</option></select></label>
            <label>Emplacement<input v-model="xForm.emplacement" /></label>
            <label>Stock<input type="number" v-model="xForm.stock" /></label>
            <label>Seuil<input type="number" v-model="xForm.seuil" /></label>
            <label>Prix unitaire (DA)<input type="number" v-model="xForm.prix" /></label>
            <label class="chk"><input type="checkbox" v-model="xForm.critique" /> Pièce critique</label>
          </div>
          <div class="mf-act"><button class="btn" @click="xOpen = false">Annuler</button><button class="btn primary" @click="xEnregistrer">Enregistrer</button></div>
        </div>
        <p v-if="piecesLoading" class="muted-sm">Chargement…</p>
        <table v-else-if="pieces.length" class="tbl">
          <thead><tr><th>Réf.</th><th>Désignation</th><th>Équipement</th><th>Emplacement</th><th class="r">Stock</th><th class="r">Seuil</th><th>État</th><th></th></tr></thead>
          <tbody>
            <tr v-for="x in pieces" :key="x.id" :class="{ 'row-retard': sousSeuil(x) && x.critique }">
              <td class="mono">{{ x.reference || '—' }}</td>
              <td><b>{{ x.designation }}</b><span v-if="x.critique" class="crit">critique</span></td>
              <td class="dim">{{ x.equipement_id ? equipCode(x.equipement_id) : 'générique' }}</td>
              <td class="dim">{{ x.emplacement || '—' }}</td>
              <td class="r" :style="{ color: sousSeuil(x) ? '#b45309' : '#0f172a', fontWeight: sousSeuil(x) ? 700 : 400 }">{{ num(x.stock) }}</td>
              <td class="r dim">{{ num(x.seuil) }}</td>
              <td><span class="bdg" :style="sousSeuil(x) ? { color: '#b45309', background: '#fef3c7' } : { color: '#15803d', background: '#dcfce7' }">{{ sousSeuil(x) ? 'À commander' : 'OK' }}</span></td>
              <td class="r nowrap"><button class="ic" @click="xEditer(x)" title="Éditer">✎</button><button class="ic del" @click="xSupprimer(x)" title="Supprimer">🗑</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted-sm">Aucune pièce de rechange référencée.</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.gmao { padding: 2px; }
.muted-sm { color: #94a3b8; font-size: 13px; padding: 6px 2px; }
.ctab-bar { display: flex; gap: 2px; border-bottom: 2px solid #e2e8f0; margin: 0 0 18px; overflow-x: auto; }
.ctab { border: 0; background: none; font: inherit; font-size: 14px; font-weight: 700; color: #64748b; padding: 11px 16px; cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 7px; border-bottom: 2px solid transparent; margin-bottom: -2px; }
.ctab:hover { color: #0891b2; }
.ctab.on { color: #0891b2; border-bottom-color: #0891b2; }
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
.btn.primary { background: #0891b2; border-color: #0891b2; color: #fff; }
.btn.primary:hover { background: #0e7490; }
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
.tbl .r { text-align: right; } .tbl .dim { color: #64748b; } .tbl .mono { font-variant-numeric: tabular-nums; font-size: 12px; color: #475569; }
.tbl .nowrap { white-space: nowrap; }
.row-retard td { background: #fef2f2; }
.bdg { font-size: 11px; font-weight: 800; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.crit { font-size: 10px; font-weight: 800; color: #b91c1c; background: #fee2e2; border-radius: 5px; padding: 1px 6px; margin-left: 7px; }
.ic { border: 0; background: none; cursor: pointer; font-size: 14px; padding: 3px 5px; border-radius: 6px; opacity: .75; }
.ic:hover { opacity: 1; background: #f1f5f9; } .ic.del:hover { background: #fee2e2; }
@media (max-width: 820px) { .mf-grid { grid-template-columns: 1fr; } }
</style>
