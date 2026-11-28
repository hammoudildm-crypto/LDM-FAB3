<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import { useRoute, useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'

const route = useRoute()
const router = useRouter()
const idEquip = computed(() => route.query.id ? String(route.query.id) : '')
const num = (v, d = 0) => { const n = Number(v); return isFinite(n) ? n : d }
async function fetchAllPaged(make) { const page = 1000; let from = 0, all = []; while (true) { const { data, error } = await make().range(from, from + page - 1); if (error || !data || !data.length) break; all = all.concat(data); if (data.length < page) break; from += page } return all }

const MOIS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc']
// [cle, colonne, libellé, couleur, groupe] — planifié vs subi (idem Suivi TRS)
const MOTIFS = [
  ['format', 'arret_format_min', 'Changement de format', '#f59e0b', 'plan'],
  ['vdlg', 'arret_vdlg_min', 'VDLG', '#6366f1', 'plan'],
  ['vdlp', 'arret_vdlp_min', 'VDLP', '#818cf8', 'plan'],
  ['nettoyage', 'arret_nettoyage_min', 'Nettoyage (hors VDL)', '#0f766e', 'plan'],
  ['maintenance', 'arret_maintenance_min', 'Maintenance préventive', '#0891b2', 'plan'],
  ['panne', 'arret_panne_min', 'Panne', '#ef4444', 'subi'],
  ['attente', 'arret_attente_min', 'Attente', '#94a3b8', 'subi'],
  ['reglage', 'arret_reglage_min', 'Réglage (en cours)', '#8b5cf6', 'subi'],
  ['autre', 'arret_autre_min', 'Autre', '#cbd5e1', 'subi']
]
const STATUTS = {
  en_service: { label: 'En service', c: '#15803d', bg: '#dcfce7' },
  arret: { label: "À l'arrêt", c: '#475569', bg: '#f1f5f9' },
  maintenance: { label: 'En maintenance', c: '#b45309', bg: '#fef3c7' },
  qualification: { label: 'En qualification', c: '#1d4ed8', bg: '#dbeafe' },
  reforme: { label: 'Réformé', c: '#b91c1c', bg: '#fee2e2' }
}

const chargement = ref(true)
const annee = ref(new Date().getFullYear())
const equipement = ref(null)
const ateliers = ref([])
const cadences = ref([])
const produits = ref([])
const postes = ref([])
const tab = ref('identite')
const editing = ref(false)
const sauveMsg = ref('')

async function charger() {
  chargement.value = true
  const cols = 'equipement_id, produit_id, date, temps_ouverture_min, production_realisee, rebuts, arret_format_min, arret_vdlg_min, arret_vdlp_min, arret_nettoyage_min, arret_maintenance_min, arret_panne_min, arret_attente_min, arret_reglage_min, arret_autre_min'
  const [re, ra, rc, rp, rt] = await Promise.all([
    supabase.from('equipements').select('*').eq('id', idEquip.value).maybeSingle(),
    fetchAllPaged(() => supabase.from('ateliers').select('id, code, nom')),
    fetchAllPaged(() => supabase.from('cadences_produit').select('equipement_id, produit_id, cadence_nominale, unite_cadence, mode').eq('equipement_id', idEquip.value)),
    fetchAllPaged(() => supabase.from('produits').select('id, code_pf, designation').eq('actif', true)),
    fetchAllPaged(() => supabase.from('trs_postes').select(cols).eq('equipement_id', idEquip.value).eq('actif', true).gte('date', annee.value + '-01-01').lte('date', annee.value + '-12-31'))
  ])
  equipement.value = re && re.data ? re.data : null
  ateliers.value = ra || []
  cadences.value = rc || []
  produits.value = rp || []
  postes.value = rt || []
  chargement.value = false
}
onMounted(charger)

const atelierNom = computed(() => { const a = ateliers.value.find(a => String(a.id) === String(equipement.value && equipement.value.atelier_id)); return a ? (a.nom || a.code) : '' })
const prodById = computed(() => { const m = {}; for (const p of produits.value) m[p.id] = p; return m })
const statutMeta = computed(() => STATUTS[(equipement.value && equipement.value.statut) || 'en_service'] || STATUTS.en_service)
const objectif = computed(() => { const o = num(equipement.value && equipement.value.objectif_trs, 0); return o > 0 ? o : 0.75 })

function cadenceDe(pr) {
  const c = cadences.value.find(c => c.produit_id === pr)
  if (!c || c.cadence_nominale == null) return { value: 0, mode: 'debit' }
  const v = Number(c.cadence_nominale)
  if (c.mode === 'temps') return { value: v > 0 ? 60 / v : 0, mode: 'debit' }
  return { value: v, mode: c.mode || 'debit' }
}
function cadenceInfo(pr) { const c = cadences.value.find(c => c.produit_id === pr); return c ? { nominale: num(c.cadence_nominale), unite: c.unite_cadence || '', mode: c.mode || 'debit' } : null }

// ---- TRS année en cours ----
const trs = computed(() => {
  let ouverture = 0, fonct = 0, theo = 0, prodPerf = 0, ecoule = 0, fonctPerf = 0, prodQual = 0, rebutsQual = 0, arrPlan = 0, nb = 0
  const arrets = Object.fromEntries(MOTIFS.map(m => [m[0], 0]))
  for (const s of postes.value) {
    const to = num(s.temps_ouverture_min); let arr = 0
    for (const mo of MOTIFS) { const v = num(s[mo[1]]); arrets[mo[0]] += v; arr += v; if (mo[4] === 'plan') arrPlan += v }
    const tf = Math.max(0, to - arr); ouverture += to; fonct += tf; nb++
    const cd = cadenceDe(s.produit_id)
    if (cd.mode === 'cycle') { ecoule += num(s.production_realisee); fonctPerf += tf }
    else if (cd.value > 0) { theo += (tf / 60) * cd.value; prodPerf += num(s.production_realisee); prodQual += num(s.production_realisee); rebutsQual += num(s.rebuts) }
  }
  const dispo = ouverture ? fonct / ouverture : 0
  const perf = theo ? Math.min(1, prodPerf / theo) : (fonctPerf ? Math.min(1, ecoule / fonctPerf) : 0)
  const qualite = prodQual ? Math.max(0, (prodQual - rebutsQual) / prodQual) : (nb ? 1 : 0)
  const requis = Math.max(0, ouverture - arrPlan)
  const dispoTech = requis ? fonct / requis : 0
  return { ouverture, fonct, dispo, perf, qualite, trs: dispo * perf * qualite, dispoTech, trsTech: dispoTech * perf * qualite, arrets, nb }
})
const trsMensuel = computed(() => {
  const parM = {}
  for (const s of postes.value) {
    const mo = new Date(s.date).getMonth()
    if (!parM[mo]) parM[mo] = { ouv: 0, fonct: 0, theo: 0, prodPerf: 0, ecoule: 0, fonctPerf: 0, prodQual: 0, reb: 0 }
    const a = parM[mo], to = num(s.temps_ouverture_min); let arr = 0
    for (const m of MOTIFS) arr += num(s[m[1]])
    const tf = Math.max(0, to - arr); a.ouv += to; a.fonct += tf
    const cd = cadenceDe(s.produit_id)
    if (cd.mode === 'cycle') { a.ecoule += num(s.production_realisee); a.fonctPerf += tf }
    else if (cd.value > 0) { a.theo += (tf / 60) * cd.value; a.prodPerf += num(s.production_realisee); a.prodQual += num(s.production_realisee); a.reb += num(s.rebuts) }
  }
  const out = []
  for (let mo = 0; mo < 12; mo++) {
    const a = parM[mo]
    if (!a) { out.push({ lib: MOIS[mo], trs: null }); continue }
    const dispo = a.ouv ? a.fonct / a.ouv : 0
    const perf = a.theo ? Math.min(1, a.prodPerf / a.theo) : (a.fonctPerf ? Math.min(1, a.ecoule / a.fonctPerf) : 0)
    const qualite = a.prodQual ? Math.max(0, (a.prodQual - a.reb) / a.prodQual) : 1
    out.push({ lib: MOIS[mo], trs: dispo * perf * qualite })
  }
  return out
})
const trsMensuelMax = computed(() => Math.max(0.01, ...trsMensuel.value.map(m => m.trs || 0)))
const paretoArrets = computed(() => {
  const rows = MOTIFS.map(m => ({ lib: m[2], col: m[3], grp: m[4], min: trs.value.arrets[m[0]] || 0 })).filter(r => r.min > 0).sort((a, b) => b.min - a.min)
  const max = rows.length ? rows[0].min : 1
  const totPlan = rows.filter(r => r.grp === 'plan').reduce((s, r) => s + r.min, 0)
  const totSubi = rows.filter(r => r.grp === 'subi').reduce((s, r) => s + r.min, 0)
  return { rows, max, totPlan, totSubi }
})
const produitsFab = computed(() => {
  const by = {}
  for (const s of postes.value) { const pid = s.produit_id; if (!pid) continue; if (!by[pid]) by[pid] = { pid, prod: 0, nb: 0 }; by[pid].prod += num(s.production_realisee); by[pid].nb++ }
  return Object.values(by).map(r => { const p = prodById.value[r.pid]; const ci = cadenceInfo(r.pid); return { ...r, code: p ? p.code_pf : '?', designation: p ? p.designation : '', cad: ci } }).sort((a, b) => b.prod - a.prod)
})

const titre = computed(() => equipement.value ? (equipement.value.code + (equipement.value.nom ? ' — ' + equipement.value.nom : '')) : 'Fiche équipement')
const sousTitre = computed(() => { const e = equipement.value; if (!e) return ''; return [atelierNom.value, e.type].filter(Boolean).join(' · ') })

const pct = (x) => Math.round((x || 0) * 100)
const nivC = (x) => x >= 0.85 ? '#16a34a' : (x >= 0.65 ? '#d97706' : '#dc2626')
const trsCol = (x) => x >= objectif.value ? '#16a34a' : (x >= objectif.value - 0.15 ? '#d97706' : '#dc2626')
function fmtH(min) { const m = Math.round(num(min)); if (m < 60) return m + ' min'; const h = Math.floor(m / 60), r = m % 60; return h + ' h' + (r ? ' ' + String(r).padStart(2, '0') : '') }
const vOr = (v) => (v === null || v === undefined || v === '') ? '—' : v

// ---- Édition identité ----
const CHAMPS = ['fabricant', 'modele', 'num_serie', 'num_inventaire', 'annee_service', 'date_mise_service', 'fournisseur', 'capacite_nominale', 'dimensions', 'poids_kg', 'puissance_kw', 'utilites', 'vitesse_max', 'plage_fonctionnement', 'formats_compatibles', 'zone_classe', 'salle', 'criticite', 'photo_url', 'plan_url', 'observations']
const CHAMPS_NUM = ['annee_service', 'poids_kg', 'puissance_kw']
const form = reactive({})
function ouvrirEdition() { for (const c of CHAMPS) form[c] = equipement.value[c] ?? ''; editing.value = true; sauveMsg.value = '' }
function annulerEdition() { editing.value = false }
async function enregistrer() {
  const patch = {}
  for (const c of CHAMPS) { let v = form[c]; if (CHAMPS_NUM.includes(c)) v = (v === '' || v == null) ? null : Number(v); else v = (v === '' ? null : v); patch[c] = v }
  const { error } = await supabase.from('equipements').update(patch).eq('id', idEquip.value)
  if (error) { sauveMsg.value = 'Erreur : ' + error.message; return }
  Object.assign(equipement.value, patch)
  editing.value = false; sauveMsg.value = 'Fiche enregistrée ✓'
  setTimeout(() => { sauveMsg.value = '' }, 2500)
}
async function majStatut(e) {
  const v = e.target.value
  const { error } = await supabase.from('equipements').update({ statut: v }).eq('id', idEquip.value)
  if (!error) equipement.value.statut = v
}
const lienDetail = computed(() => { const e = equipement.value; if (!e) return '/equipement'; return '/equipement?nom=' + encodeURIComponent(e.nom || '') + '&codes=' + encodeURIComponent(e.code || '') + '&annee=' + annee.value })
</script>

<template>
  <div class="fiche">
    <button class="retour" @click="router.push('/parc-equipements')">← Parc d'équipements</button>

    <PageHeader :title="titre" tone="cyan" :subtitle="sousTitre">
      <select v-if="equipement" class="statut-sel" :value="equipement.statut || 'en_service'" @change="majStatut"
        :style="{ color: statutMeta.c, background: statutMeta.bg, borderColor: statutMeta.c }">
        <option v-for="(m, k) in STATUTS" :key="k" :value="k">{{ m.label }}</option>
      </select>
    </PageHeader>

    <p v-if="chargement" class="muted">Chargement de la fiche…</p>
    <p v-else-if="!equipement" class="muted">Équipement introuvable. <a @click="router.push('/parc-equipements')">Retour au parc</a>.</p>

    <template v-else>
      <nav class="ctab-bar" role="tablist">
        <button class="ctab" :class="{ on: tab === 'identite' }" @click="tab = 'identite'"><span class="ctab-ico">🏷️</span>Identité &amp; technique</button>
        <button class="ctab" :class="{ on: tab === 'trs' }" @click="tab = 'trs'"><span class="ctab-ico">📈</span>Performance TRS</button>
      </nav>

      <!-- ===================== IDENTITÉ ===================== -->
      <div v-show="tab === 'identite'">
        <div class="id-actions">
          <span v-if="sauveMsg" class="sauve-msg">{{ sauveMsg }}</span>
          <template v-if="!editing"><button class="btn primary" @click="ouvrirEdition">✎ Modifier la fiche</button></template>
          <template v-else>
            <button class="btn" @click="annulerEdition">Annuler</button>
            <button class="btn primary" @click="enregistrer">Enregistrer</button>
          </template>
        </div>

        <!-- Lecture -->
        <div v-if="!editing" class="id-grid">
          <section class="card">
            <h3 class="card-title">Identification</h3>
            <dl class="dl">
              <div><dt>Code</dt><dd>{{ vOr(equipement.code) }}</dd></div>
              <div><dt>Désignation</dt><dd>{{ vOr(equipement.nom) }}</dd></div>
              <div><dt>Atelier / zone</dt><dd>{{ vOr(atelierNom) }}</dd></div>
              <div><dt>Type</dt><dd>{{ vOr(equipement.type) }}</dd></div>
              <div><dt>N° inventaire</dt><dd>{{ vOr(equipement.num_inventaire) }}</dd></div>
              <div><dt>Criticité</dt><dd>{{ vOr(equipement.criticite) }}</dd></div>
            </dl>
          </section>
          <section class="card">
            <h3 class="card-title">Constructeur</h3>
            <dl class="dl">
              <div><dt>Fabricant</dt><dd>{{ vOr(equipement.fabricant) }}</dd></div>
              <div><dt>Modèle</dt><dd>{{ vOr(equipement.modele) }}</dd></div>
              <div><dt>N° de série</dt><dd>{{ vOr(equipement.num_serie) }}</dd></div>
              <div><dt>Fournisseur</dt><dd>{{ vOr(equipement.fournisseur) }}</dd></div>
              <div><dt>Année de mise en service</dt><dd>{{ vOr(equipement.annee_service) }}</dd></div>
              <div><dt>Date mise en service</dt><dd>{{ vOr(equipement.date_mise_service) }}</dd></div>
            </dl>
          </section>
          <section class="card">
            <h3 class="card-title">Caractéristiques techniques</h3>
            <dl class="dl">
              <div><dt>Capacité nominale</dt><dd>{{ vOr(equipement.capacite_nominale) }}</dd></div>
              <div><dt>Vitesse max</dt><dd>{{ vOr(equipement.vitesse_max) }}</dd></div>
              <div><dt>Dimensions (L×l×H)</dt><dd>{{ vOr(equipement.dimensions) }}</dd></div>
              <div><dt>Poids</dt><dd>{{ equipement.poids_kg ? equipement.poids_kg + ' kg' : '—' }}</dd></div>
              <div><dt>Puissance</dt><dd>{{ equipement.puissance_kw ? equipement.puissance_kw + ' kW' : '—' }}</dd></div>
              <div><dt>Plage de fonctionnement</dt><dd>{{ vOr(equipement.plage_fonctionnement) }}</dd></div>
              <div class="full"><dt>Utilités requises</dt><dd>{{ vOr(equipement.utilites) }}</dd></div>
              <div class="full"><dt>Formats / outillages compatibles</dt><dd>{{ vOr(equipement.formats_compatibles) }}</dd></div>
            </dl>
          </section>
          <section class="card">
            <h3 class="card-title">Implantation GMP</h3>
            <dl class="dl">
              <div><dt>Classe de zone</dt><dd>{{ vOr(equipement.zone_classe) }}</dd></div>
              <div><dt>Salle</dt><dd>{{ vOr(equipement.salle) }}</dd></div>
            </dl>
            <div v-if="equipement.photo_url || equipement.plan_url" class="medias">
              <a v-if="equipement.photo_url" :href="equipement.photo_url" target="_blank" class="media"><img :src="equipement.photo_url" alt="Photo" /><span>Photo</span></a>
              <a v-if="equipement.plan_url" :href="equipement.plan_url" target="_blank" class="media"><img :src="equipement.plan_url" alt="Plan" /><span>Plan d'implantation</span></a>
            </div>
          </section>
          <section v-if="equipement.observations" class="card full-card">
            <h3 class="card-title">Observations</h3>
            <p class="obs">{{ equipement.observations }}</p>
          </section>
        </div>

        <!-- Édition -->
        <div v-else class="card edit-card">
          <div class="fgrid">
            <label>Fabricant<input v-model="form.fabricant" /></label>
            <label>Modèle<input v-model="form.modele" /></label>
            <label>N° de série<input v-model="form.num_serie" /></label>
            <label>N° inventaire<input v-model="form.num_inventaire" /></label>
            <label>Fournisseur<input v-model="form.fournisseur" /></label>
            <label>Année mise en service<input v-model="form.annee_service" type="number" /></label>
            <label>Date mise en service<input v-model="form.date_mise_service" type="date" /></label>
            <label>Criticité
              <select v-model="form.criticite"><option value="">—</option><option value="critique">Critique</option><option value="majeur">Majeur</option><option value="mineur">Mineur</option></select>
            </label>
            <label>Capacité nominale<input v-model="form.capacite_nominale" placeholder="ex. 1200 i (comprimés/h)" /></label>
            <label>Vitesse max<input v-model="form.vitesse_max" /></label>
            <label>Dimensions (L×l×H)<input v-model="form.dimensions" /></label>
            <label>Poids (kg)<input v-model="form.poids_kg" type="number" step="0.1" /></label>
            <label>Puissance (kW)<input v-model="form.puissance_kw" type="number" step="0.1" /></label>
            <label>Plage de fonctionnement<input v-model="form.plage_fonctionnement" /></label>
            <label>Classe de zone
              <select v-model="form.zone_classe"><option value="">—</option><option>A</option><option>B</option><option>C</option><option>D</option></select>
            </label>
            <label>Salle<input v-model="form.salle" /></label>
            <label class="full">Utilités requises<input v-model="form.utilites" placeholder="air comprimé, eau purifiée, vapeur, vide, azote…" /></label>
            <label class="full">Formats / outillages compatibles<input v-model="form.formats_compatibles" /></label>
            <label class="full">Photo (URL)<input v-model="form.photo_url" placeholder="https://…" /></label>
            <label class="full">Plan d'implantation (URL)<input v-model="form.plan_url" placeholder="https://…" /></label>
            <label class="full">Observations<textarea v-model="form.observations" rows="3"></textarea></label>
          </div>
          <p class="edit-note">L'upload direct des photos et plans (sans URL) arrivera avec l'onglet Documents (phase suivante).</p>
        </div>
      </div>

      <!-- ===================== TRS ===================== -->
      <div v-show="tab === 'trs'">
        <p v-if="!trs.nb" class="muted">Aucune saisie TRS pour {{ annee }} sur cet équipement.</p>
        <template v-else>
          <div class="tiles">
            <div class="tile"><div class="tile-v" :style="{ color: trsCol(trs.trs) }">{{ pct(trs.trs) }} %</div><div class="tile-l">TRS global</div></div>
            <div class="tile"><div class="tile-v" :style="{ color: trsCol(trs.trsTech) }">{{ pct(trs.trsTech) }} %</div><div class="tile-l">TRS technique<small>arrêts planifiés exclus</small></div></div>
            <div class="tile"><div class="tile-v" :style="{ color: nivC(trs.dispo) }">{{ pct(trs.dispo) }} %</div><div class="tile-l">Disponibilité</div></div>
            <div class="tile"><div class="tile-v" :style="{ color: nivC(trs.perf) }">{{ pct(trs.perf) }} %</div><div class="tile-l">Performance</div></div>
            <div class="tile"><div class="tile-v" :style="{ color: nivC(trs.qualite) }">{{ pct(trs.qualite) }} %</div><div class="tile-l">Qualité</div></div>
          </div>

          <div class="grid2">
            <section class="card">
              <h3 class="card-title">TRS mensuel — {{ annee }}</h3>
              <div class="mois">
                <div v-for="(m, i) in trsMensuel" :key="i" class="mcol" :title="m.lib + (m.trs != null ? ' : ' + pct(m.trs) + ' %' : ' : —')">
                  <span class="mval">{{ m.trs != null ? pct(m.trs) : '' }}</span>
                  <div class="mbars"><div class="mbar" :style="{ height: (m.trs != null ? Math.max(2, Math.round(m.trs / trsMensuelMax * 100)) : 0) + '%', background: m.trs != null ? trsCol(m.trs) : '#e2e8f0' }"></div></div>
                  <span class="mlbl">{{ m.lib }}</span>
                </div>
              </div>
            </section>

            <section class="card">
              <h3 class="card-title">Pertes de temps (arrêts)</h3>
              <div class="par-tot"><span class="par-tag plan">Planifiés {{ fmtH(paretoArrets.totPlan) }}</span><span class="par-tag subi">Subis {{ fmtH(paretoArrets.totSubi) }}</span></div>
              <ul class="par-list">
                <li v-for="(r, i) in paretoArrets.rows" :key="i">
                  <div class="par-top"><span class="par-lbl"><i :style="{ background: r.col }"></i>{{ r.lib }}</span><span class="par-val">{{ fmtH(r.min) }}</span></div>
                  <div class="par-track"><span :style="{ width: Math.round(r.min / paretoArrets.max * 100) + '%', background: r.col }"></span></div>
                </li>
                <li v-if="!paretoArrets.rows.length" class="muted-sm">Aucun arrêt enregistré.</li>
              </ul>
            </section>
          </div>

          <section class="card">
            <h3 class="card-title">Produits fabriqués sur l'équipement ({{ annee }})</h3>
            <table class="tbl">
              <thead><tr><th>Code PF</th><th>Désignation</th><th class="r">Cadence nominale</th><th class="r">Production réalisée</th><th class="r">Nb postes</th></tr></thead>
              <tbody>
                <tr v-for="p in produitsFab" :key="p.pid">
                  <td><b>{{ p.code }}</b></td>
                  <td class="dim">{{ p.designation }}</td>
                  <td class="r">{{ p.cad && p.cad.nominale ? p.cad.nominale.toLocaleString('fr-FR') + (p.cad.unite ? ' ' + p.cad.unite : '') : '—' }}</td>
                  <td class="r">{{ p.prod.toLocaleString('fr-FR') }}</td>
                  <td class="r">{{ p.nb }}</td>
                </tr>
                <tr v-if="!produitsFab.length"><td colspan="5" class="muted-sm">Aucun produit.</td></tr>
              </tbody>
            </table>
            <a class="lien-detail" @click="router.push(lienDetail)">Analyse TRS détaillée (capacité, goulot, par mois) →</a>
          </section>
        </template>
      </div>
    </template>
  </div>
</template>

<style scoped>
.fiche { padding: 2px; }
.muted { color: #94a3b8; font-size: 14px; padding: 16px 2px; }
.muted a { color: #0891b2; cursor: pointer; text-decoration: underline; }
.muted-sm { color: #94a3b8; font-size: 13px; }
.retour { border: 0; background: none; color: #0891b2; font-weight: 700; font-size: 13px; cursor: pointer; padding: 2px 0 8px; }
.retour:hover { text-decoration: underline; }
.statut-sel { font-size: 13px; font-weight: 800; padding: 6px 12px; border-radius: 999px; border: 1.5px solid; cursor: pointer; }

/* Onglets */
.ctab-bar { display: flex; gap: 2px; border-bottom: 2px solid #e2e8f0; margin: 0 0 18px; overflow-x: auto; }
.ctab { border: 0; background: none; font: inherit; font-size: 14px; font-weight: 700; color: #64748b; padding: 11px 16px; cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 7px; border-bottom: 2px solid transparent; margin-bottom: -2px; }
.ctab:hover { color: #0891b2; }
.ctab.on { color: #0891b2; border-bottom-color: #0891b2; }
.ctab-ico { font-size: 15px; }

.id-actions { display: flex; align-items: center; justify-content: flex-end; gap: 10px; margin-bottom: 14px; }
.sauve-msg { font-size: 13px; font-weight: 700; color: #15803d; }
.btn { border: 1px solid #cbd5e1; background: #fff; color: #334155; font-weight: 700; font-size: 13px; padding: 8px 14px; border-radius: 9px; cursor: pointer; }
.btn:hover { background: #f8fafc; }
.btn.primary { background: #0891b2; border-color: #0891b2; color: #fff; }
.btn.primary:hover { background: #0e7490; }

.id-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 13px; padding: 16px 18px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.card-title { margin: 0 0 13px; font-size: 15px; font-weight: 800; color: #0f172a; }
.full-card { grid-column: 1 / -1; }
.dl { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 20px; margin: 0; }
.dl > div { display: flex; flex-direction: column; gap: 2px; }
.dl > div.full { grid-column: 1 / -1; }
.dl dt { font-size: 11.5px; color: #94a3b8; font-weight: 700; text-transform: uppercase; letter-spacing: .02em; }
.dl dd { margin: 0; font-size: 14px; color: #1b2733; font-weight: 600; }
.obs { margin: 0; font-size: 14px; color: #334155; line-height: 1.5; white-space: pre-wrap; }
.medias { display: flex; gap: 12px; margin-top: 14px; }
.media { display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 11px; color: #64748b; font-weight: 700; text-decoration: none; }
.media img { width: 90px; height: 70px; object-fit: cover; border-radius: 8px; border: 1px solid #e2e8f0; }

.edit-card { }
.fgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 16px; }
.fgrid label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #475569; }
.fgrid label.full { grid-column: 1 / -1; }
.fgrid input, .fgrid select, .fgrid textarea { font: inherit; font-size: 14px; font-weight: 500; color: #1b2733; padding: 8px 11px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.fgrid textarea { resize: vertical; }
.edit-note { margin: 14px 0 0; font-size: 12px; color: #94a3b8; }

/* TRS */
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 12px; margin-bottom: 18px; }
.tile { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.tile-v { font-size: 25px; font-weight: 800; line-height: 1.05; font-variant-numeric: tabular-nums; }
.tile-l { font-size: 12.5px; color: #64748b; font-weight: 600; margin-top: 4px; display: flex; flex-direction: column; }
.tile-l small { font-size: 10.5px; color: #94a3b8; font-weight: 500; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 16px; }

.mois { display: flex; align-items: flex-end; gap: 6px; height: 160px; padding: 6px 2px 0; }
.mcol { flex: 1; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 4px; }
.mval { min-height: 13px; font-size: 9.5px; font-weight: 800; color: #0e7490; font-variant-numeric: tabular-nums; }
.mbars { flex: 1; min-height: 0; width: 100%; display: flex; align-items: flex-end; justify-content: center; }
.mbar { width: 62%; min-height: 2px; border-radius: 3px 3px 0 0; }
.mlbl { font-size: 10px; color: #94a3b8; font-weight: 700; }

.par-tot { display: flex; gap: 8px; margin-bottom: 12px; }
.par-tag { font-size: 11px; font-weight: 800; padding: 3px 10px; border-radius: 6px; }
.par-tag.plan { color: #4338ca; background: #eef2ff; }
.par-tag.subi { color: #b45309; background: #fff7ed; }
.par-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.par-top { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; margin-bottom: 4px; }
.par-lbl { font-size: 13px; font-weight: 600; color: #334155; display: flex; align-items: center; gap: 7px; }
.par-lbl i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
.par-val { font-size: 12.5px; font-weight: 700; color: #0f172a; font-variant-numeric: tabular-nums; }
.par-track { height: 8px; background: #f1f5f9; border-radius: 5px; overflow: hidden; }
.par-track span { display: block; height: 100%; border-radius: 5px; }

.tbl { width: 100%; border-collapse: collapse; font-size: 13.5px; }
.tbl th { text-align: left; font-size: 11px; color: #64748b; font-weight: 700; padding: 7px 9px; border-bottom: 1px solid #e2e8f0; text-transform: uppercase; letter-spacing: .02em; }
.tbl td { padding: 8px 9px; border-bottom: 1px solid #f1f5f9; }
.tbl .r { text-align: right; font-variant-numeric: tabular-nums; }
.tbl .dim { color: #64748b; }
.lien-detail { display: inline-block; margin-top: 12px; color: #0891b2; font-weight: 700; font-size: 13px; cursor: pointer; }
.lien-detail:hover { text-decoration: underline; }

@media (max-width: 820px) { .id-grid, .grid2 { grid-template-columns: 1fr; } .fgrid { grid-template-columns: 1fr; } .dl { grid-template-columns: 1fr; } }
</style>
