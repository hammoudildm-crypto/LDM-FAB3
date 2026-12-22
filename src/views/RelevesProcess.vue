<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'

// ===================================================================
//  Relevé des paramètres en cours de process — type dossier de lot
//  Phase pilote : Granulation, Séchage et Calibrage
// ===================================================================
const PHASE = 'Granulation, Séchage et Calibrage'

// Modèle (consignes issues du dossier de lot). 'periodique' = relevés
// horodatés toutes les X min ; 'ponctuel' = une valeur unique.
const MODELE = [
  { nom: 'Séchage', type: 'periodique', intervalle: 5, duree: { min: 80, max: 120 }, params: [
    { nom: 'Température de soufflage', unite: '°C', min: 50, max: 60 },
    { nom: 'Température produit', unite: '°C', min: 23.6, max: 34.7 },
    { nom: 'Température de sortie', unite: '°C', min: 21.8, max: 30 },
    { nom: 'Débit de soufflage', unite: 'm³/h', min: 1000, max: 2200 },
    { nom: 'Fréquence secouage filtre', unite: '', bool: true, consigne: 'Toutes les 5 min' },
  ] },
  { nom: 'IPC — Humidité résiduelle', type: 'ponctuel', params: [
    { nom: 'Humidité résiduelle (granulé séché)', unite: '%', min: 2, max: 3.2, consigne: '2,0 – 3,2 (cible < 2,5)' },
  ] },
  { nom: 'Refroidissement', type: 'periodique', intervalle: 5, note: 'À réaliser si température produit > 30 °C', params: [
    { nom: 'Température de soufflage', unite: '°C', consigne: 'À noter (min)' },
    { nom: 'Température produit', unite: '°C', max: 30 },
    { nom: 'Température de sortie', unite: '°C', consigne: 'À noter' },
    { nom: 'Débit de soufflage', unite: 'm³/h', consigne: 'À noter' },
    { nom: 'Fréquence secouage filtre', unite: '', bool: true, consigne: 'Chaque 5 min' },
  ] },
  { nom: 'Calibrage', type: 'ponctuel', params: [
    { nom: 'Ouverture de maille du tamis', unite: 'mm', consigne: '1,25' },
    { nom: 'Vitesse calibreur', unite: 'RPM', min: 600, max: 1000, consigne: '800 ± 200' },
    { nom: 'Quantité retenue sur le tamis', unite: 'g', consigne: 'À noter' },
    { nom: 'Durée de calibrage', unite: 'min', min: 20, max: 30 },
  ] },
]

// ---- état éditable, calqué sur MODELE ----
function etatVide() {
  return MODELE.map(e => e.type === 'periodique'
    ? { releves: [], operateur: '', verificateur: '', heureDebut: '', heureFin: '' }
    : { vals: {}, operateur: '', verificateur: '' })
}
const etat = reactive(etatVide())

const produits = ref([])
const produitSel = ref('')
const ofs = ref([])
const ofSel = ref('')
const dateJour = ref(new Date().toISOString().slice(0, 10))
const chargement = ref(false)
const msg = ref('')
const msgErr = ref(false)

// ---- utilitaires ----
function numify(raw) {
  if (raw == null || raw === '') return null
  const n = parseFloat(String(raw).replace(',', '.').replace(/\s/g, ''))
  return Number.isFinite(n) ? n : null
}
function fmt(v) {
  if (v == null || v === '') return ''
  if (typeof v === 'number') return v.toLocaleString('fr-FR')
  return String(v)
}
function pad(n) { return String(n).padStart(2, '0') }
function nowHM() { const d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()) }
function plusMin(hm, m) {
  const [h, mi] = String(hm || '00:00').split(':').map(Number)
  let t = (h * 60 + mi + m) % (24 * 60); if (t < 0) t += 24 * 60
  return pad(Math.floor(t / 60)) + ':' + pad(t % 60)
}
function diffMin(a, b) {
  if (!a || !b) return null
  const [ha, ma] = a.split(':').map(Number), [hb, mb] = b.split(':').map(Number)
  let d = (hb * 60 + mb) - (ha * 60 + ma); if (d < 0) d += 24 * 60
  return d
}

// conformité : true / false / null (non jugée)
function conforme(p, raw) {
  if (p.bool) {
    if (raw == null || raw === '') return null
    return /^o/i.test(String(raw).trim())      // « Oui » = conforme
  }
  const v = numify(raw)
  if (v == null) return null
  if (p.min == null && p.max == null) return null   // « à noter » : pas de jugement
  if (p.min != null && v < p.min) return false
  if (p.max != null && v > p.max) return false
  return true
}
function cls(p, raw) { const c = conforme(p, raw); return c === true ? 'ok' : c === false ? 'bad' : '' }
function consigneTxt(p) {
  if (p.consigne) return p.consigne
  if (p.min != null && p.max != null) return fmt(p.min) + ' – ' + fmt(p.max)
  if (p.max != null) return '≤ ' + fmt(p.max)
  if (p.min != null) return '≥ ' + fmt(p.min)
  return '—'
}

// ---- relevés périodiques (colonnes) ----
function ajouterReleve(ei) {
  const st = etat[ei], e = MODELE[ei]
  const h = st.releves.length ? plusMin(st.releves[st.releves.length - 1].heure, e.intervalle) : nowHM()
  st.releves.push({ heure: h, vals: {} })
  if (!st.heureDebut) st.heureDebut = st.releves[0].heure
  st.heureFin = h
}
function retirerReleve(ei, ri) {
  etat[ei].releves.splice(ri, 1)
  const st = etat[ei]
  if (st.releves.length) { st.heureDebut = st.releves[0].heure; st.heureFin = st.releves[st.releves.length - 1].heure }
  else { st.heureFin = '' }
}
function dureeEtape(ei) { return diffMin(etat[ei].heureDebut, etat[ei].heureFin) }
function dureeOk(ei) {
  const e = MODELE[ei]; if (!e.duree) return null
  const d = dureeEtape(ei); if (d == null) return null
  return d >= e.duree.min && d <= e.duree.max
}

// compteurs de conformité par étape
function bilan(ei) {
  const e = MODELE[ei], st = etat[ei]; let tot = 0, nc = 0
  const compte = (p, raw) => { const c = conforme(p, raw); if (c === true) tot++; if (c === false) { tot++; nc++ } }
  if (e.type === 'periodique') st.releves.forEach(r => e.params.forEach((p, pi) => compte(p, r.vals[pi])))
  else e.params.forEach((p, pi) => compte(p, st.vals[pi]))
  return { tot, nc }
}

// ---- produits / OF ----
async function fetchAllPaged(make) {
  let out = [], from = 0; const step = 1000
  for (;;) { const r = await make().range(from, from + step - 1); if (r.error || !r.data?.length) break; out = out.concat(r.data); if (r.data.length < step) break; from += step }
  return out
}
onMounted(async () => {
  produits.value = await fetchAllPaged(() => supabase.from('produits').select('id, code_pf, designation').order('code_pf'))
})
async function chargerProduit() {
  ofs.value = []; ofSel.value = ''
  if (!produitSel.value) return
  const r = await supabase.from('ordres_fabrication').select('id, numero_lot, date_fin_fabrication').eq('produit_id', Number(produitSel.value)).order('date_fin_fabrication', { ascending: false })
  ofs.value = r.data || []
}
function nomProduit() { const p = produits.value.find(x => String(x.id) === String(produitSel.value)); return p ? (p.code_pf + ' — ' + p.designation) : '' }
function ofObj() { return ofs.value.find(o => String(o.id) === String(ofSel.value)) }

// ---- charger les relevés existants d'un lot ----
async function chargerLot() {
  Object.assign(etat, etatVide())
  msg.value = ''
  const of = ofObj(); if (!of) return
  chargement.value = true
  const r = await supabase.from('releves_process').select('*').eq('of_id', of.id).eq('phase', PHASE)
  chargement.value = false
  const data = r.data || []
  const meta = (rows, nom) => { const m = rows.find(x => x.parametre === nom); return m ? (m.valeur_txt || '') : '' }
  const dt = data.find(x => x.date_etape)?.date_etape; if (dt) dateJour.value = dt
  MODELE.forEach((e, ei) => {
    const st = etat[ei]
    const rows = data.filter(x => x.etape === e.nom)
    st.operateur = meta(rows, '__operateur'); st.verificateur = meta(rows, '__verificateur')
    const dataRows = rows.filter(x => !x.parametre.startsWith('__'))
    const val = x => (x.valeur != null ? x.valeur : (x.valeur_txt || ''))
    if (e.type === 'periodique') {
      st.heureDebut = meta(rows, '__debut'); st.heureFin = meta(rows, '__fin')
      const parH = {}
      dataRows.forEach(x => {
        const h = x.heure || '—'
        parH[h] = parH[h] || { heure: x.heure || '', vals: {} }
        const pi = e.params.findIndex(p => p.nom === x.parametre)
        if (pi >= 0) parH[h].vals[pi] = val(x)
      })
      st.releves = Object.values(parH).sort((a, b) => String(a.heure).localeCompare(String(b.heure)))
    } else {
      dataRows.forEach(x => { const pi = e.params.findIndex(p => p.nom === x.parametre); if (pi >= 0) st.vals[pi] = val(x) })
    }
  })
}

// ---- enregistrer ----
async function enregistrer() {
  const of = ofObj()
  if (!of) { msg.value = 'Choisir un lot (OF) avant d\'enregistrer.'; msgErr.value = true; return }
  chargement.value = true; msg.value = ''
  const base = { of_id: of.id, numero_lot: of.numero_lot, produit_id: Number(produitSel.value) || null, phase: PHASE, date_etape: dateJour.value }
  const rows = []
  const mkMeta = (etape, nom, v) => { if (v != null && v !== '') rows.push({ ...base, etape, parametre: nom, valeur_txt: String(v), ordre: 0 }) }
  const mkVal = (etape, p, pi, heure, raw) => {
    if (raw == null || raw === '') return
    const num = !p.bool && numify(raw) != null
    rows.push({ ...base, etape, parametre: p.nom, unite: p.unite || null, heure: heure || null,
      valeur: num ? numify(raw) : null, valeur_txt: num ? null : String(raw), conforme: conforme(p, raw), ordre: pi })
  }
  MODELE.forEach((e, ei) => {
    const st = etat[ei]
    mkMeta(e.nom, '__operateur', st.operateur); mkMeta(e.nom, '__verificateur', st.verificateur)
    if (e.type === 'periodique') {
      mkMeta(e.nom, '__debut', st.heureDebut); mkMeta(e.nom, '__fin', st.heureFin)
      st.releves.forEach(r => e.params.forEach((p, pi) => mkVal(e.nom, p, pi, r.heure, r.vals[pi])))
    } else {
      e.params.forEach((p, pi) => mkVal(e.nom, p, pi, null, st.vals[pi]))
    }
  })
  const del = await supabase.from('releves_process').delete().eq('of_id', of.id).eq('phase', PHASE)
  if (del.error) { chargement.value = false; msg.value = 'Erreur : ' + del.error.message; msgErr.value = true; return }
  if (rows.length) {
    const ins = await supabase.from('releves_process').insert(rows)
    if (ins.error) { chargement.value = false; msg.value = 'Erreur : ' + ins.error.message; msgErr.value = true; return }
  }
  chargement.value = false; msgErr.value = false
  msg.value = 'Enregistré : ' + (of.numero_lot || ('OF ' + of.id)) + ' · ' + rows.filter(r => !r.parametre.startsWith('__')).length + ' valeur(s).'
}

const prod = computed(() => produits.value)
</script>

<template>
  <div class="page">
    <PageHeader title="Relevé des paramètres en cours de process"
      subtitle="Saisie type dossier de lot — phase Granulation, Séchage et Calibrage" tone="#14b8a6" />

    <!-- barre lot -->
    <div class="bar">
      <label>Produit</label>
      <select v-model="produitSel" @change="chargerProduit">
        <option value="">— produit —</option>
        <option v-for="p in prod" :key="p.id" :value="String(p.id)">{{ p.code_pf }} — {{ p.designation }}</option>
      </select>
      <label>Lot (OF)</label>
      <select v-model="ofSel" @change="chargerLot" :disabled="!ofs.length">
        <option value="">— lot —</option>
        <option v-for="o in ofs" :key="o.id" :value="String(o.id)">{{ o.numero_lot || ('OF ' + o.id) }}</option>
      </select>
      <label>Date</label>
      <input type="date" v-model="dateJour" class="date" />
      <span class="grow"></span>
      <span class="ref">Instruction : AQ-SOP-108-02/FRM3 · v04</span>
    </div>

    <p v-if="!ofSel" class="hint">Choisir un produit puis un lot pour saisir ou consulter les relevés.</p>

    <template v-if="ofSel">
      <!-- une carte par étape -->
      <section v-for="(e, ei) in MODELE" :key="e.nom" class="card">
        <div class="ct">
          {{ e.nom }}
          <span class="badge" :class="e.type">{{ e.type === 'periodique' ? 'Relevés chaque ' + e.intervalle + ' min' : 'Valeurs ponctuelles' }}</span>
          <span v-if="bilan(ei).tot" class="bilan" :class="{ bad: bilan(ei).nc }">
            {{ bilan(ei).nc ? bilan(ei).nc + ' non conforme(s)' : 'Conforme' }}
          </span>
        </div>
        <p v-if="e.note" class="note">{{ e.note }}</p>

        <!-- ÉTAPE PÉRIODIQUE : grille paramètres × relevés -->
        <div v-if="e.type === 'periodique'" class="gridwrap">
          <table class="grid">
            <thead>
              <tr>
                <th class="pn">Paramètre</th><th class="sp">Consigne</th>
                <th v-for="(r, ri) in etat[ei].releves" :key="ri" class="tc">
                  <input class="hh" v-model="r.heure" placeholder="HH:MM" />
                  <button class="x" @click="retirerReleve(ei, ri)" title="Retirer ce relevé">×</button>
                </th>
                <th class="add"><button @click="ajouterReleve(ei)">＋ Relevé</button></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(p, pi) in e.params" :key="pi">
                <td class="pn">{{ p.nom }} <span class="u" v-if="p.unite">{{ p.unite }}</span></td>
                <td class="sp">{{ consigneTxt(p) }}</td>
                <td v-for="(r, ri) in etat[ei].releves" :key="ri" class="c" :class="cls(p, r.vals[pi])">
                  <input v-model="r.vals[pi]" :placeholder="p.bool ? 'Oui' : '—'" />
                </td>
                <td class="nul"></td>
              </tr>
            </tbody>
          </table>
          <div class="times">
            <span class="tbx">Heure début <input v-model="etat[ei].heureDebut" placeholder="HH:MM" /></span>
            <span class="tbx">Heure fin <input v-model="etat[ei].heureFin" placeholder="HH:MM" /></span>
            <span v-if="e.duree" class="tbx">Durée : <b>{{ dureeEtape(ei) != null ? dureeEtape(ei) + ' min' : '—' }}</b>
              <span class="cns">(consigne {{ e.duree.min }}–{{ e.duree.max }})</span>
              <span v-if="dureeOk(ei) === true" class="cc">C</span>
              <span v-else-if="dureeOk(ei) === false" class="cn">NC</span>
            </span>
          </div>
        </div>

        <!-- ÉTAPE PONCTUELLE : paramètre / consigne / résultat / conformité -->
        <table v-else class="grid ponc">
          <thead><tr><th class="pn">Paramètre</th><th class="sp">Consigne</th><th class="res">Résultat</th><th class="cf">Conf.</th></tr></thead>
          <tbody>
            <tr v-for="(p, pi) in e.params" :key="pi">
              <td class="pn">{{ p.nom }} <span class="u" v-if="p.unite">{{ p.unite }}</span></td>
              <td class="sp">{{ consigneTxt(p) }}</td>
              <td class="c" :class="cls(p, etat[ei].vals[pi])"><input v-model="etat[ei].vals[pi]" placeholder="—" /></td>
              <td class="cf">
                <span v-if="conforme(p, etat[ei].vals[pi]) === true" class="cc">C</span>
                <span v-else-if="conforme(p, etat[ei].vals[pi]) === false" class="cn">NC</span>
                <span v-else class="cx">—</span>
              </td>
            </tr>
          </tbody>
        </table>

        <!-- visas -->
        <div class="visas">
          <label>Fait par <input v-model="etat[ei].operateur" placeholder="Opérateur" /></label>
          <label>Vérifié par <input v-model="etat[ei].verificateur" placeholder="Vérificateur" /></label>
        </div>
      </section>

      <div class="actions">
        <button class="save" :disabled="chargement" @click="enregistrer">{{ chargement ? '…' : 'Enregistrer le relevé' }}</button>
        <span v-if="msg" class="msg" :class="{ err: msgErr }">{{ msg }}</span>
      </div>
      <p class="foot">Les valeurs enregistrées pourront alimenter l'outil <b>Paramètres de process</b> (comparaison / impact / tendance).</p>
    </template>
  </div>
</template>

<style scoped>
.page { padding: 4px 2px 40px; }
.bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; background: #fff; border: 1px solid #e9edf3; border-radius: 12px; padding: 10px 14px; margin: 10px 0 14px; }
.bar label { font-size: 11px; font-weight: 700; color: #64748b; }
.bar select, .bar .date { border: 1px solid #d7dce4; border-radius: 8px; padding: 6px 9px; font-size: 13px; color: #1e293b; background: #f8fafc; }
.grow { flex: 1; }
.ref { font-size: 12px; font-weight: 600; color: #15803d; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 5px 10px; }
.hint { color: #64748b; font-size: 14px; padding: 18px 2px; }
.card { background: #fff; border: 1px solid #e9edf3; border-radius: 14px; padding: 14px 16px; margin-bottom: 14px; }
.ct { font-size: 15px; font-weight: 800; color: #0f172a; display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
.badge { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .03em; padding: 2px 8px; border-radius: 6px; background: #eef2ff; color: #4338ca; }
.badge.ponctuel { background: #ecfeff; color: #0e7490; }
.bilan { font-size: 11px; font-weight: 700; color: #15803d; background: #dcfce7; padding: 2px 9px; border-radius: 12px; }
.bilan.bad { color: #b91c1c; background: #fee2e2; }
.note { font-size: 12px; color: #92740b; background: #fef9c3; border: 1px solid #fde68a; border-radius: 8px; padding: 5px 10px; margin: 8px 0 0; }
.gridwrap { overflow-x: auto; margin-top: 10px; }
.grid { border-collapse: collapse; font-size: 13px; width: 100%; }
.grid th { font-size: 10px; text-transform: uppercase; letter-spacing: .03em; color: #94a3b8; font-weight: 700; padding: 6px 8px; border-bottom: 2px solid #eef1f6; text-align: center; white-space: nowrap; }
.grid th.pn, .grid th.sp { text-align: left; }
.grid td { padding: 5px 8px; border-bottom: 1px solid #f4f6fa; }
.grid td.pn { font-weight: 650; color: #334155; white-space: nowrap; }
.u { color: #94a3b8; font-weight: 500; font-size: 11px; }
.grid td.sp, .grid th.sp { color: #64748b; font-size: 12px; white-space: nowrap; }
.grid td.c { text-align: center; }
.grid td.c input { width: 62px; text-align: center; border: 1px solid #e2e8f0; border-radius: 6px; padding: 4px 3px; font-size: 13px; font-weight: 650; font-variant-numeric: tabular-nums; background: #fff; color: #0f172a; }
.ponc td.c input { width: 90px; }
.grid td.c.ok input { background: #f0fdf4; border-color: #bbf7d0; }
.grid td.c.bad input { background: #fef2f2; border-color: #fecaca; color: #dc2626; }
.grid td.nul { background: #fafbfc; }
.tc { }
.hh { width: 52px; text-align: center; border: 1px solid #e2e8f0; border-radius: 6px; padding: 3px; font-size: 12px; color: #4338ca; font-weight: 700; }
.x { border: none; background: none; color: #cbd5e1; cursor: pointer; font-size: 14px; padding: 0 2px; }
.x:hover { color: #ef4444; }
.add button { border: 1px dashed #c7d2fe; background: #f5f3ff; color: #6366f1; font-weight: 700; font-size: 12px; border-radius: 7px; padding: 5px 10px; cursor: pointer; white-space: nowrap; }
.res { text-align: center; }
.cf { text-align: center; }
.cc { background: #dcfce7; color: #15803d; font-weight: 800; font-size: 11px; padding: 2px 8px; border-radius: 10px; }
.cn { background: #fee2e2; color: #b91c1c; font-weight: 800; font-size: 11px; padding: 2px 8px; border-radius: 10px; }
.cx { color: #cbd5e1; }
.times { display: flex; gap: 14px; margin-top: 10px; flex-wrap: wrap; align-items: center; }
.tbx { background: #f8fafc; border: 1px solid #eef1f6; border-radius: 9px; padding: 6px 11px; font-size: 12.5px; color: #475569; display: inline-flex; align-items: center; gap: 6px; }
.tbx input { width: 56px; border: 1px solid #e2e8f0; border-radius: 6px; padding: 3px 4px; font-size: 12.5px; text-align: center; }
.cns { color: #94a3b8; font-size: 11.5px; }
.visas { display: flex; gap: 18px; margin-top: 12px; flex-wrap: wrap; }
.visas label { font-size: 12px; color: #64748b; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; }
.visas input { border: 1px solid #d7dce4; border-radius: 7px; padding: 5px 9px; font-size: 13px; color: #1e293b; }
.actions { display: flex; align-items: center; gap: 14px; margin: 4px 0 8px; }
.save { background: #14b8a6; color: #fff; border: none; border-radius: 9px; padding: 10px 20px; font-size: 14px; font-weight: 700; cursor: pointer; }
.save:disabled { opacity: .6; cursor: default; }
.msg { font-size: 13px; color: #15803d; font-weight: 600; }
.msg.err { color: #dc2626; }
.foot { font-size: 12px; color: #64748b; margin-top: 6px; }
</style>
