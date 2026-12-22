<script setup>
import { ref, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'

/* ============================================================================
   Paramètres de process — comparaison & impact
   Exploite les mesures PQR (pqr_mesures) : aucune double saisie.
   - Comparer : tableau paramètre × lots, hors-spec en rouge.
   - Impact   : nuage de points entre 2 paramètres (X cause, Y effet) + régression.
   - Tendance : un paramètre suivi lot après lot (specs + carte de contrôle).
   - Saisie rapide : enregistre une valeur directement (écrit dans pqr_mesures).
   ========================================================================== */

const PHASES = ['Pesée', 'Granulation et Séchage', 'Mélange', 'Compression', 'Remplissage Gélules', 'Pelliculage', 'Conditionnement']
const phaseIdx = (p) => { const i = PHASES.indexOf(p); return i < 0 ? 99 : i }

const produits = ref([])
const parametres = ref([])
const mesures = ref([])
const specs = ref({})
const ofs = ref([])                 // ordres de fabrication du produit (saisie)
const produitSel = ref('')
const onglet = ref('comparer')      // comparer | impact | tendance | saisie
const phaseSel = ref('')
const lotsCoches = ref([])
const paramX = ref(''), paramY = ref(''), paramT = ref('')
const erreur = ref(''), chargement = ref(false), tableManquante = ref(false)
// saisie rapide
const sof = ref(''), sparam = ref(''), svals = ref(''), sdate = ref(new Date().toISOString().slice(0, 10))
const soccupe = ref(false), smsg = ref(''), serr = ref('')

const RE_ABSENTE = /relation|does not exist|schema cache|not find|could not find|column/i
async function fetchAllPaged(make) {
  const size = 1000; let from = 0, all = []
  for (;;) { const r = await make().range(from, from + size - 1); if (r.error) return { error: r.error, data: all }; all = all.concat(r.data || []); if (!r.data || r.data.length < size) break; from += size }
  return { data: all }
}
const COLS_MES = 'of_id, numero_lot, phase, parametre_id, api, valeur, valeurs, date_mesure'

async function chargerBase() {
  chargement.value = true; erreur.value = ''
  try {
    const rp = await fetchAllPaged(() => supabase.from('produits').select('id, code_pf, designation').order('code_pf'))
    produits.value = rp.data || []
    const ra = await supabase.from('pqr_parametres').select('*').eq('actif', true).order('ordre')
    if (ra.error) { if (RE_ABSENTE.test(ra.error.message || '')) tableManquante.value = true; else throw ra.error }
    else parametres.value = ra.data || []
  } catch (e) { if (RE_ABSENTE.test(e.message || '')) tableManquante.value = true; else erreur.value = e.message || String(e) }
  finally { chargement.value = false }
}

async function loadMesures(pid) {
  const rm = await fetchAllPaged(() => supabase.from('pqr_mesures').select(COLS_MES).eq('produit_id', pid))
  if (rm.error) throw rm.error
  mesures.value = rm.data || []
}

async function chargerProduit() {
  mesures.value = []; specs.value = {}; ofs.value = []; lotsCoches.value = []; paramX.value = ''; paramY.value = ''; paramT.value = ''; sof.value = ''; sparam.value = ''; svals.value = ''; smsg.value = ''; serr.value = ''
  const pid = Number(produitSel.value)
  if (!pid) return
  chargement.value = true; erreur.value = ''
  try {
    await loadMesures(pid)
    const rs = await supabase.from('pqr_specs_produit').select('*').eq('produit_id', pid)
    if (!rs.error && rs.data) { const by = {}; for (const s of rs.data) by[s.parametre_id] = s; specs.value = by }
    const ro = await fetchAllPaged(() => supabase.from('ordres_fabrication').select('id, numero_lot, date_fin_fabrication').eq('produit_id', pid))
    if (!ro.error) ofs.value = (ro.data || []).sort((a, b) => String(b.date_fin_fabrication || '').localeCompare(String(a.date_fin_fabrication || '')))
    lotsCoches.value = lots.value.slice(0, Math.min(3, lots.value.length)).map(l => l.of_id)
  } catch (e) { erreur.value = e.message || String(e) }
  finally { chargement.value = false }
}

/* ---------- Référentiel paramètres ---------- */
const paramById = computed(() => { const m = {}; for (const p of parametres.value) m[p.id] = p; return m })
function infoParam(pid) {
  const p = paramById.value[pid] || {}, s = specs.value[pid] || {}
  return {
    id: pid, nom: p.nom || ('#' + pid), phase: p.phase || '', type: p.type || 'num',
    unite: (s.unite || p.unite || ''),
    min: (s.limite_min != null ? s.limite_min : (p.limite_min != null ? p.limite_min : null)),
    max: (s.limite_max != null ? s.limite_max : (p.limite_max != null ? p.limite_max : null)),
    cible: (s.cible != null ? s.cible : (p.cible != null ? p.cible : null)),
  }
}

/* ---------- Valeur par (lot, paramètre) ---------- */
const valParLot = computed(() => {
  const m = {}
  for (const x of mesures.value) {
    if (x.of_id == null || x.parametre_id == null) continue
    const v = x.valeur != null ? Number(x.valeur) : (Array.isArray(x.valeurs) && x.valeurs.length ? x.valeurs.reduce((a, b) => a + Number(b), 0) / x.valeurs.length : null)
    if (v == null || isNaN(v)) continue
    if (!m[x.of_id]) m[x.of_id] = {}
    const cur = m[x.of_id][x.parametre_id] || { somme: 0, n: 0 }
    cur.somme += v; cur.n += 1; m[x.of_id][x.parametre_id] = cur
  }
  return m
})
function valeur(ofId, pid) { const r = (valParLot.value[ofId] || {})[pid]; return r ? r.somme / r.n : null }

const lots = computed(() => {
  const m = {}
  for (const x of mesures.value) { if (x.of_id == null) continue; const c = m[x.of_id] || { of_id: x.of_id, numero_lot: x.numero_lot, date: x.date_mesure }; if (x.date_mesure && (!c.date || x.date_mesure > c.date)) c.date = x.date_mesure; m[x.of_id] = c }
  return Object.values(m).sort((a, b) => (b.date || '').localeCompare(a.date || '') || String(b.numero_lot || '').localeCompare(String(a.numero_lot || '')))
})
const paramsPresents = computed(() => {
  const ids = new Set(mesures.value.map(x => x.parametre_id).filter(v => v != null))
  return [...ids].map(infoParam).sort((a, b) => phaseIdx(a.phase) - phaseIdx(b.phase) || a.nom.localeCompare(b.nom))
})
const paramsNumeriques = computed(() => paramsPresents.value.filter(p => p.type !== 'bool'))
const phasesPresentes = computed(() => [...new Set(paramsPresents.value.map(p => p.phase))].filter(Boolean).sort((a, b) => phaseIdx(a) - phaseIdx(b)))

const lotsSel = computed(() => lots.value.filter(l => lotsCoches.value.includes(l.of_id)))
function toggleLot(ofId) { const i = lotsCoches.value.indexOf(ofId); if (i >= 0) lotsCoches.value.splice(i, 1); else if (lotsCoches.value.length < 6) lotsCoches.value.push(ofId) }

/* ---------- Comparer ---------- */
const lignesComparer = computed(() => {
  const sel = lotsSel.value
  return paramsPresents.value.filter(p => !phaseSel.value || p.phase === phaseSel.value).map(p => {
    const cells = sel.map(l => {
      const v = valeur(l.of_id, p.id); let hors = false
      if (v != null) { if (p.min != null && v < p.min) hors = true; if (p.max != null && v > p.max) hors = true }
      return { of_id: l.of_id, v, hors }
    })
    return { p, cells, aDesValeurs: cells.some(c => c.v != null) }
  }).filter(r => r.aDesValeurs)
})
function fmtSpec(p) {
  if (p.min != null && p.max != null) return fmtNum(p.min) + ' – ' + fmtNum(p.max)
  if (p.max != null) return '≤ ' + fmtNum(p.max)
  if (p.min != null) return '≥ ' + fmtNum(p.min)
  return '—'
}
function fmtNum(v) { if (v == null) return '—'; const n = Number(v); return (Math.round(n * 1000) / 1000).toLocaleString('fr-FR') }

/* ---------- Impact ---------- */
const points = computed(() => {
  const x = Number(paramX.value), y = Number(paramY.value)
  if (!x || !y || x === y) return []
  const out = []
  for (const l of lots.value) { const vx = valeur(l.of_id, x), vy = valeur(l.of_id, y); if (vx != null && vy != null) out.push({ x: vx, y: vy, lot: l.numero_lot }) }
  return out
})
const regression = computed(() => {
  const pts = points.value, n = pts.length; if (n < 2) return null
  const mx = pts.reduce((a, p) => a + p.x, 0) / n, my = pts.reduce((a, p) => a + p.y, 0) / n
  let sxy = 0, sxx = 0, syy = 0
  for (const p of pts) { sxy += (p.x - mx) * (p.y - my); sxx += (p.x - mx) ** 2; syy += (p.y - my) ** 2 }
  if (sxx === 0 || syy === 0) return { n, slope: 0, intercept: my, r: 0 }
  const slope = sxy / sxx
  return { n, slope, intercept: my - slope * mx, r: sxy / Math.sqrt(sxx * syy) }
})
const infoX = computed(() => paramX.value ? infoParam(Number(paramX.value)) : null)
const infoY = computed(() => paramY.value ? infoParam(Number(paramY.value)) : null)
const W = 560, H = 360, pad = { l: 56, r: 20, t: 18, b: 44 }
const bornes = computed(() => {
  const pts = points.value; if (!pts.length) return null
  const ext = (arr) => { let lo = Math.min(...arr), hi = Math.max(...arr); if (lo === hi) { lo -= 1; hi += 1 } const m = (hi - lo) * 0.08; return [lo - m, hi + m] }
  const [x0, x1] = ext(pts.map(p => p.x)), [y0, y1] = ext(pts.map(p => p.y))
  return { x0, x1, y0, y1 }
})
function sx(v) { const b = bornes.value; return pad.l + (v - b.x0) / (b.x1 - b.x0) * (W - pad.l - pad.r) }
function sy(v) { const b = bornes.value; return H - pad.b - (v - b.y0) / (b.y1 - b.y0) * (H - pad.t - pad.b) }
function ticks(a, b) { const step = (b - a) / 4; return Array.from({ length: 5 }, (_, i) => a + i * step) }
const forceR = computed(() => { const r = regression.value; if (!r) return ''; const a = Math.abs(r.r); return a >= 0.8 ? 'forte' : (a >= 0.5 ? 'modérée' : (a >= 0.3 ? 'faible' : 'très faible / nulle')) })
const sensR = computed(() => { const r = regression.value; return r && r.r >= 0 ? 'positive' : 'négative' })

/* ---------- Tendance ---------- */
const infoT = computed(() => paramT.value ? infoParam(Number(paramT.value)) : null)
const serieT = computed(() => {
  const pid = Number(paramT.value); if (!pid) return []
  const out = []
  for (const l of lots.value) { const v = valeur(l.of_id, pid); if (v != null) out.push({ lot: l.numero_lot || ('OF ' + l.of_id), v, date: l.date }) }
  return out.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.lot).localeCompare(String(b.lot)))
})
const statsT = computed(() => {
  const s = serieT.value, n = s.length; if (!n) return null
  const vals = s.map(p => p.v), mean = vals.reduce((a, b) => a + b, 0) / n
  const std = n > 1 ? Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0
  const info = infoT.value
  const hors = s.filter(p => (info.min != null && p.v < info.min) || (info.max != null && p.v > info.max)).length
  let sxy = 0, sxx = 0; const mi = (n - 1) / 2
  s.forEach((p, i) => { sxy += (i - mi) * (p.v - mean); sxx += (i - mi) ** 2 })
  const slope = sxx ? sxy / sxx : 0
  return { n, mean, std, hors, min: Math.min(...vals), max: Math.max(...vals), slope, lcl: mean - 2 * std, ucl: mean + 2 * std }
})
const TW = 700, TH = 330, tpad = { l: 58, r: 18, t: 16, b: 58 }
const tbornes = computed(() => {
  const s = serieT.value; if (!s.length) return null
  const info = infoT.value, st = statsT.value
  let vs = s.map(p => p.v)
  if (info) { if (info.min != null) vs.push(info.min); if (info.max != null) vs.push(info.max); if (info.cible != null) vs.push(info.cible) }
  if (st) vs.push(st.lcl, st.ucl)
  let lo = Math.min(...vs), hi = Math.max(...vs); if (lo === hi) { lo -= 1; hi += 1 } const m = (hi - lo) * 0.1
  return { y0: lo - m, y1: hi + m, n: s.length }
})
function txi(i) { const b = tbornes.value; const n = Math.max(1, b.n - 1); return tpad.l + (b.n === 1 ? 0.5 : i / n) * (TW - tpad.l - tpad.r) }
function tyv(v) { const b = tbornes.value; return TH - tpad.b - (v - b.y0) / (b.y1 - b.y0) * (TH - tpad.t - tpad.b) }
function tticks() { const b = tbornes.value; const step = (b.y1 - b.y0) / 4; return Array.from({ length: 5 }, (_, i) => b.y0 + i * step) }
const tLignePts = computed(() => serieT.value.map((p, i) => txi(i) + ',' + tyv(p.v)).join(' '))
const tendTxt = computed(() => { const st = statsT.value; if (!st) return ''; const amp = st.std ? st.slope / st.std : 0; if (Math.abs(amp) < 0.15) return '→ stable'; return st.slope > 0 ? '↗ hausse' : '↘ baisse' })

/* ---------- Saisie rapide ---------- */
function parseVals(s) { return (s || '').trim().split(/\s+/).map(x => x.replace(',', '.')).map(Number).filter(v => !isNaN(v)) }
async function enregistrerSaisie() {
  serr.value = ''; smsg.value = ''
  const of = ofs.value.find(o => String(o.id) === String(sof.value))
  const prm = paramById.value[Number(sparam.value)]
  if (!of) { serr.value = 'Choisis un lot.'; return }
  if (!prm) { serr.value = 'Choisis un paramètre.'; return }
  const vals = parseVals(svals.value)
  if (!vals.length) { serr.value = 'Saisis au moins une valeur (séparées par un espace).'; return }
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length
  const base = { of_id: of.id, numero_lot: of.numero_lot, produit_id: Number(produitSel.value), phase: prm.phase, parametre_id: prm.id, valeurs: vals, valeur: mean, date_mesure: sdate.value }
  soccupe.value = true
  let r = await supabase.from('pqr_mesures').upsert([{ ...base, api: '' }], { onConflict: 'of_id,parametre_id,api' })
  if (r.error) r = await supabase.from('pqr_mesures').upsert([base], { onConflict: 'of_id,parametre_id' })
  soccupe.value = false
  if (r.error) { serr.value = r.error.message; return }
  smsg.value = 'Enregistré : ' + (of.numero_lot || ('OF ' + of.id)) + ' · ' + prm.nom + ' = ' + fmtNum(mean) + (prm.unite ? ' ' + prm.unite : '') + (vals.length > 1 ? ' (moy. ' + vals.length + ')' : '')
  svals.value = ''
  try { await loadMesures(Number(produitSel.value)) } catch (e) {}
}
const paramsSaisie = computed(() => parametres.value.filter(p => p.type !== 'bool').slice().sort((a, b) => phaseIdx(a.phase) - phaseIdx(b.phase) || (a.ordre || 0) - (b.ordre || 0)))

onMounted(chargerBase)
</script>

<template>
  <div class="pp">
    <PageHeader title="Paramètres de process — comparaison & impact" tone="#6366f1"
      subtitle="Exploite les mesures déjà saisies (PQR) : compare les lots, mesure l'impact entre paramètres et suis les tendances." />

    <div v-if="tableManquante" class="pp-empty">
      <div class="emo">🗄️</div><h3>Module PQR requis</h3>
      <p>Cet outil lit les mesures du module PQR (<code>pqr_parametres</code>, <code>pqr_mesures</code>). Elles ne sont pas encore présentes dans cette base.</p>
    </div>

    <template v-else>
      <div class="pp-top">
        <div class="pp-prod">
          <label>Produit</label>
          <select v-model="produitSel" @change="chargerProduit">
            <option value="">— Choisir un produit —</option>
            <option v-for="p in produits" :key="p.id" :value="String(p.id)">{{ p.code_pf }} — {{ p.designation }}</option>
          </select>
        </div>
        <div class="pp-tabs" v-if="produitSel">
          <button :class="{ on: onglet === 'comparer' }" @click="onglet = 'comparer'">Comparer</button>
          <button :class="{ on: onglet === 'impact' }" @click="onglet = 'impact'">Impact</button>
          <button :class="{ on: onglet === 'tendance' }" @click="onglet = 'tendance'">Tendance</button>
          <button :class="{ on: onglet === 'saisie' }" @click="onglet = 'saisie'">＋ Saisie rapide</button>
        </div>
        <span class="sp"></span>
        <span v-if="produitSel && lots.length" class="pp-count">{{ lots.length }} lot(s) mesuré(s)</span>
      </div>

      <p v-if="erreur" class="pp-err">{{ erreur }}</p>
      <div v-if="chargement" class="pp-load">Chargement…</div>

      <div v-else-if="!produitSel" class="pp-empty light"><div class="emo">⚗️</div><p>Choisis un produit pour comparer ses lots, analyser l'impact entre paramètres ou suivre une tendance.</p></div>

      <template v-else>
        <!-- SAISIE RAPIDE (accessible même sans mesures) -->
        <section v-show="onglet === 'saisie'">
          <div class="card">
            <div class="ct">Saisie rapide d'une mesure</div>
            <div class="cst">Enregistre directement dans les mesures PQR (même table que PQR → Saisie). Utile pour ajouter une valeur sans quitter l'outil.</div>
            <div class="sz-form">
              <div class="sz-f"><label>Lot</label>
                <select v-model="sof"><option value="">— lot —</option><option v-for="o in ofs" :key="o.id" :value="String(o.id)">{{ o.numero_lot || ('OF ' + o.id) }}</option></select>
              </div>
              <div class="sz-f"><label>Paramètre</label>
                <select v-model="sparam"><option value="">— paramètre —</option><option v-for="p in paramsSaisie" :key="p.id" :value="String(p.id)">{{ p.nom }}<span v-if="p.unite"> ({{ p.unite }})</span> · {{ p.phase }}</option></select>
              </div>
              <div class="sz-f gr"><label>Valeur(s)</label>
                <input v-model="svals" placeholder="ex. 11,2  ou  45,5 47 46,2" @keyup.enter="enregistrerSaisie" />
              </div>
              <div class="sz-f"><label>Date</label><input type="date" v-model="sdate" /></div>
              <button class="sz-btn" :disabled="soccupe" @click="enregistrerSaisie">{{ soccupe ? 'Enregistrement…' : 'Enregistrer' }}</button>
            </div>
            <p class="pp-hint">Plusieurs valeurs séparées par un <b>espace</b> → la moyenne est enregistrée. La <b>virgule</b> fait office de décimale. Une mesure déjà saisie pour ce lot + paramètre est remplacée.</p>
            <p v-if="serr" class="pp-err sm">{{ serr }}</p>
            <p v-if="smsg" class="pp-ok">{{ smsg }}</p>
            <p v-if="!ofs.length" class="pp-hint">Aucun lot (ordre de fabrication) trouvé pour ce produit.</p>
          </div>
        </section>

        <div v-if="!lots.length && onglet !== 'saisie'" class="pp-empty light"><div class="emo">📏</div><p>Aucune mesure enregistrée pour ce produit. Utilise <strong>＋ Saisie rapide</strong> ou <strong>PQR → Saisie</strong>.</p></div>

        <template v-else-if="lots.length">
          <!-- COMPARER -->
          <section v-show="onglet === 'comparer'">
            <div class="pp-ctrls">
              <div class="grp"><label>Phase</label>
                <select v-model="phaseSel"><option value="">Toutes</option><option v-for="ph in phasesPresentes" :key="ph" :value="ph">{{ ph }}</option></select>
              </div>
              <div class="grp lots"><label>Lots ({{ lotsSel.length }}/6)</label>
                <div class="lot-chips"><button v-for="l in lots" :key="l.of_id" class="chip" :class="{ on: lotsCoches.includes(l.of_id) }" @click="toggleLot(l.of_id)">{{ l.numero_lot || ('OF ' + l.of_id) }}</button></div>
              </div>
            </div>
            <div class="card">
              <div v-if="!lotsSel.length" class="pp-empty light sm"><p>Sélectionne au moins un lot ci-dessus.</p></div>
              <div v-else class="tbl-wrap">
                <table class="cmp">
                  <thead><tr><th class="pn">Paramètre</th><th class="sp-col">Spec</th><th v-for="l in lotsSel" :key="l.of_id" class="lot">{{ l.numero_lot || ('OF ' + l.of_id) }}</th></tr></thead>
                  <tbody>
                    <template v-for="ph in phasesPresentes" :key="ph">
                      <template v-if="lignesComparer.some(r => r.p.phase === ph)">
                        <tr v-if="!phaseSel" class="ph-row"><td :colspan="2 + lotsSel.length">{{ ph }}</td></tr>
                        <tr v-for="r in lignesComparer.filter(x => x.p.phase === ph)" :key="r.p.id">
                          <td class="pn">{{ r.p.nom }} <span class="u" v-if="r.p.unite">({{ r.p.unite }})</span></td>
                          <td class="sp-col">{{ fmtSpec(r.p) }}</td>
                          <td v-for="c in r.cells" :key="c.of_id" class="val" :class="{ bad: c.hors, nul: c.v == null }">{{ c.v == null ? '—' : fmtNum(c.v) }}<span v-if="c.hors"> ⚠</span></td>
                        </tr>
                      </template>
                    </template>
                    <tr v-if="!lignesComparer.length"><td :colspan="2 + lotsSel.length" class="empty">Aucun paramètre mesuré pour cette sélection.</td></tr>
                  </tbody>
                </table>
                <p class="pp-hint">Valeurs hors-spec en <span class="rbad">rouge</span>. Les valeurs « par API » sont moyennées.</p>
              </div>
            </div>
          </section>

          <!-- IMPACT -->
          <section v-show="onglet === 'impact'">
            <div class="card">
              <div class="ct">Impact — corrélation entre 2 paramètres</div>
              <div class="cst">Chaque point = un lot. La droite = tendance. On lit si un paramètre « tire » l'autre (même entre phases différentes).</div>
              <div class="xy">
                <div class="xy-sel"><label>Axe X — cause</label><select v-model="paramX"><option value="">— paramètre —</option><option v-for="p in paramsNumeriques" :key="p.id" :value="String(p.id)">{{ p.nom }}<span v-if="p.unite"> ({{ p.unite }})</span> · {{ p.phase }}</option></select></div>
                <div class="xy-sel"><label>Axe Y — effet</label><select v-model="paramY"><option value="">— paramètre —</option><option v-for="p in paramsNumeriques" :key="p.id" :value="String(p.id)">{{ p.nom }}<span v-if="p.unite"> ({{ p.unite }})</span> · {{ p.phase }}</option></select></div>
              </div>
              <div v-if="!paramX || !paramY" class="pp-empty light sm"><p>Choisis un paramètre en X et un en Y.</p></div>
              <div v-else-if="paramX === paramY" class="pp-empty light sm"><p>Choisis deux paramètres différents.</p></div>
              <div v-else-if="points.length < 2" class="pp-empty light sm"><p>Pas assez de lots avec ces deux paramètres mesurés ({{ points.length }}). Il en faut au moins 2.</p></div>
              <template v-else>
                <svg class="scatter" :viewBox="'0 0 ' + W + ' ' + H" preserveAspectRatio="xMidYMid meet">
                  <g v-if="bornes">
                    <template v-for="(t, i) in ticks(bornes.x0, bornes.x1)" :key="'x' + i"><line :x1="sx(t)" :y1="pad.t" :x2="sx(t)" :y2="H - pad.b" stroke="#eef1f6" /><text :x="sx(t)" :y="H - pad.b + 18" text-anchor="middle" font-size="11" fill="#94a3b8">{{ fmtNum(t) }}</text></template>
                    <template v-for="(t, i) in ticks(bornes.y0, bornes.y1)" :key="'y' + i"><line :x1="pad.l" :y1="sy(t)" :x2="W - pad.r" :y2="sy(t)" stroke="#eef1f6" /><text :x="pad.l - 8" :y="sy(t) + 4" text-anchor="end" font-size="11" fill="#94a3b8">{{ fmtNum(t) }}</text></template>
                    <line v-if="regression" :x1="sx(bornes.x0)" :y1="sy(regression.slope * bornes.x0 + regression.intercept)" :x2="sx(bornes.x1)" :y2="sy(regression.slope * bornes.x1 + regression.intercept)" stroke="#4338ca" stroke-width="2.4" stroke-dasharray="7 5" />
                    <circle v-for="(p, i) in points" :key="i" :cx="sx(p.x)" :cy="sy(p.y)" r="6" fill="#6366f1" fill-opacity="0.85" stroke="#fff" stroke-width="1.5"><title>{{ p.lot }}</title></circle>
                    <text :x="(pad.l + W - pad.r) / 2" :y="H - 6" text-anchor="middle" font-size="12" font-weight="700" fill="#475569">{{ infoX && infoX.nom }}<tspan v-if="infoX && infoX.unite"> ({{ infoX.unite }})</tspan> →</text>
                    <text :transform="'translate(14 ' + ((H - pad.b + pad.t) / 2) + ') rotate(-90)'" text-anchor="middle" font-size="12" font-weight="700" fill="#475569">{{ infoY && infoY.nom }}<tspan v-if="infoY && infoY.unite"> ({{ infoY.unite }})</tspan> →</text>
                  </g>
                </svg>
                <div class="rbox" v-if="regression">
                  Corrélation <b>r = {{ (Math.round(regression.r * 100) / 100).toLocaleString('fr-FR') }}</b> — corrélation <b>{{ forceR }}</b> {{ sensR }} ({{ regression.n }} lots).
                  <template v-if="Math.abs(regression.r) >= 0.3"> En moyenne, <b>+1 {{ (infoX && infoX.unite) || 'unité' }}</b> de « {{ infoX && infoX.nom }} » ⇒ <b>{{ regression.slope >= 0 ? '+' : '' }}{{ fmtNum(regression.slope) }} {{ infoY && infoY.unite }}</b> de « {{ infoY && infoY.nom }} ».</template>
                  <template v-else> Pas de lien clair entre ces deux paramètres sur les lots mesurés.</template>
                </div>
                <div class="leg">◦ point = lot · ╌ droite de tendance. r va de −1 à +1 ; proche de ±1 = lien fort.</div>
              </template>
            </div>
          </section>

          <!-- TENDANCE -->
          <section v-show="onglet === 'tendance'">
            <div class="card">
              <div class="ct">Tendance d'un paramètre, lot après lot</div>
              <div class="cst">Suivi chronologique avec limites de spec et carte de contrôle (moyenne ± 2σ) pour repérer une dérive.</div>
              <div class="xy">
                <div class="xy-sel" style="max-width:360px"><label>Paramètre</label><select v-model="paramT"><option value="">— paramètre —</option><option v-for="p in paramsNumeriques" :key="p.id" :value="String(p.id)">{{ p.nom }}<span v-if="p.unite"> ({{ p.unite }})</span> · {{ p.phase }}</option></select></div>
              </div>
              <div v-if="!paramT" class="pp-empty light sm"><p>Choisis un paramètre à suivre.</p></div>
              <div v-else-if="serieT.length < 1" class="pp-empty light sm"><p>Aucune mesure pour ce paramètre.</p></div>
              <template v-else>
                <div class="t-stats" v-if="statsT">
                  <span class="st"><em>Lots</em><b>{{ statsT.n }}</b></span>
                  <span class="st"><em>Moyenne</em><b>{{ fmtNum(statsT.mean) }} {{ infoT.unite }}</b></span>
                  <span class="st"><em>Écart-type</em><b>{{ fmtNum(statsT.std) }}</b></span>
                  <span class="st"><em>Min – Max</em><b>{{ fmtNum(statsT.min) }} – {{ fmtNum(statsT.max) }}</b></span>
                  <span class="st" :class="{ bad: statsT.hors }"><em>Hors-spec</em><b>{{ statsT.hors }}</b></span>
                  <span class="st"><em>Tendance</em><b>{{ tendTxt }}</b></span>
                </div>
                <svg class="scatter" :viewBox="'0 0 ' + TW + ' ' + TH" preserveAspectRatio="xMidYMid meet" v-if="tbornes">
                  <template v-for="(t, i) in tticks()" :key="'ty' + i"><line :x1="tpad.l" :y1="tyv(t)" :x2="TW - tpad.r" :y2="tyv(t)" stroke="#eef1f6" /><text :x="tpad.l - 8" :y="tyv(t) + 4" text-anchor="end" font-size="11" fill="#94a3b8">{{ fmtNum(t) }}</text></template>
                  <!-- specs -->
                  <template v-if="infoT.max != null"><line :x1="tpad.l" :y1="tyv(infoT.max)" :x2="TW - tpad.r" :y2="tyv(infoT.max)" stroke="#dc2626" stroke-width="1.4" stroke-dasharray="5 4" /><text :x="TW - tpad.r" :y="tyv(infoT.max) - 4" text-anchor="end" font-size="10" fill="#dc2626" font-weight="700">spec max {{ fmtNum(infoT.max) }}</text></template>
                  <template v-if="infoT.min != null"><line :x1="tpad.l" :y1="tyv(infoT.min)" :x2="TW - tpad.r" :y2="tyv(infoT.min)" stroke="#dc2626" stroke-width="1.4" stroke-dasharray="5 4" /><text :x="TW - tpad.r" :y="tyv(infoT.min) + 13" text-anchor="end" font-size="10" fill="#dc2626" font-weight="700">spec min {{ fmtNum(infoT.min) }}</text></template>
                  <template v-if="infoT.cible != null"><line :x1="tpad.l" :y1="tyv(infoT.cible)" :x2="TW - tpad.r" :y2="tyv(infoT.cible)" stroke="#16a34a" stroke-width="1.2" stroke-dasharray="2 4" /></template>
                  <!-- carte de contrôle -->
                  <line v-if="statsT" :x1="tpad.l" :y1="tyv(statsT.mean)" :x2="TW - tpad.r" :y2="tyv(statsT.mean)" stroke="#64748b" stroke-width="1.3" />
                  <template v-if="statsT && statsT.std"><line :x1="tpad.l" :y1="tyv(statsT.ucl)" :x2="TW - tpad.r" :y2="tyv(statsT.ucl)" stroke="#cbd5e1" stroke-width="1" stroke-dasharray="3 3" /><line :x1="tpad.l" :y1="tyv(statsT.lcl)" :x2="TW - tpad.r" :y2="tyv(statsT.lcl)" stroke="#cbd5e1" stroke-width="1" stroke-dasharray="3 3" /></template>
                  <!-- valeurs -->
                  <polyline :points="tLignePts" fill="none" stroke="#6366f1" stroke-width="2.2" />
                  <template v-for="(p, i) in serieT" :key="i">
                    <circle :cx="txi(i)" :cy="tyv(p.v)" r="5.5" :fill="((infoT.min != null && p.v < infoT.min) || (infoT.max != null && p.v > infoT.max)) ? '#dc2626' : '#6366f1'" stroke="#fff" stroke-width="1.5"><title>{{ p.lot }} — {{ fmtNum(p.v) }}</title></circle>
                    <text :x="txi(i)" :y="TH - tpad.b + 16" :transform="serieT.length > 6 ? ('rotate(-35 ' + txi(i) + ' ' + (TH - tpad.b + 16) + ')') : ''" text-anchor="middle" font-size="9.5" fill="#94a3b8">{{ p.lot }}</text>
                  </template>
                </svg>
                <div class="leg">— valeur · <span style="color:#dc2626">╌ specs</span> · <span style="color:#64748b">— moyenne</span> · ╌ ±2σ (contrôle). Point rouge = hors-spec.</div>
              </template>
            </div>
          </section>
        </template>
      </template>
    </template>
  </div>
</template>

<style scoped>
.pp { padding: 4px 2px 40px; color: #1b2733; }
.pp-top { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin: 12px 0 14px; }
.pp-prod { display: flex; align-items: center; gap: 8px; }
.pp-prod label, .grp label, .sz-f label { font-size: 12px; font-weight: 700; color: #64748b; }
.pp-prod select { border: 1px solid #cbd5e1; border-radius: 9px; padding: 7px 11px; font-size: 13px; background: #fff; color: #1b2733; min-width: 240px; }
.pp-tabs { display: flex; gap: 8px; flex-wrap: wrap; }
.pp-tabs button { font-size: 13px; font-weight: 700; padding: 8px 14px; border-radius: 10px; border: 1px solid #e2e8f0; background: #fff; color: #475569; cursor: pointer; }
.pp-tabs button.on { background: #6366f1; border-color: #6366f1; color: #fff; }
.sp { flex: 1; }
.pp-count { background: #eef2ff; border: 1px solid #c7d2fe; color: #4338ca; font-size: 12px; font-weight: 700; padding: 5px 11px; border-radius: 20px; }
.pp-err { background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; padding: 10px 12px; border-radius: 10px; font-size: 13px; }
.pp-err.sm { padding: 8px 11px; margin: 10px 0 0; }
.pp-ok { background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; padding: 9px 12px; border-radius: 10px; font-size: 13px; margin: 10px 0 0; }
.pp-load { padding: 36px; text-align: center; color: #94a3b8; }
.pp-empty { text-align: center; padding: 40px 20px; background: #fff; border: 1px solid #e9edf3; border-radius: 16px; }
.pp-empty.light { color: #64748b; } .pp-empty.sm { padding: 24px; border: none; }
.pp-empty .emo { font-size: 32px; } .pp-empty h3 { margin: 8px 0 4px; } .pp-empty p { color: #64748b; font-size: 13px; max-width: 560px; margin: 0 auto; }
.pp-empty code { background: #f1f5f9; padding: 1px 5px; border-radius: 4px; font-size: 12px; }

.pp-ctrls { display: flex; gap: 18px; align-items: flex-start; flex-wrap: wrap; background: #fff; border: 1px solid #e9edf3; border-radius: 12px; padding: 12px 15px; margin-bottom: 14px; }
.grp { display: flex; flex-direction: column; gap: 6px; } .grp.lots { flex: 1; min-width: 300px; }
.grp select { border: 1px solid #cbd5e1; border-radius: 9px; padding: 7px 11px; font-size: 13px; background: #fff; }
.lot-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { font-size: 12px; font-weight: 650; padding: 5px 11px; border-radius: 20px; border: 1px solid #e2e8f0; background: #f8fafc; color: #475569; cursor: pointer; }
.chip.on { background: #6366f1; border-color: #6366f1; color: #fff; }

.card { background: #fff; border: 1px solid #e9edf3; border-radius: 16px; padding: 16px 18px; }
.ct { font-size: 15px; font-weight: 800; margin-bottom: 3px; }
.cst { font-size: 12px; color: #64748b; margin-bottom: 14px; }
.tbl-wrap { overflow-x: auto; }
table.cmp { width: 100%; border-collapse: collapse; font-size: 13px; }
table.cmp th { text-align: left; font-size: 10.5px; text-transform: uppercase; letter-spacing: .03em; color: #94a3b8; font-weight: 700; padding: 8px; border-bottom: 2px solid #eef1f6; white-space: nowrap; }
table.cmp th.lot { text-align: center; color: #4338ca; }
table.cmp td { padding: 8px; border-bottom: 1px solid #f4f6fa; }
.ph-row td { background: #f8fafc; font-weight: 800; font-size: 11px; text-transform: uppercase; letter-spacing: .03em; color: #6366f1; padding: 6px 8px; }
td.pn { font-weight: 650; color: #334155; } .u { color: #94a3b8; font-weight: 500; font-size: 11px; }
td.sp-col { color: #64748b; font-size: 12px; white-space: nowrap; }
td.val { text-align: center; font-weight: 800; font-variant-numeric: tabular-nums; color: #0f172a; }
td.val.bad { color: #dc2626; background: #fef2f2; } td.val.nul { color: #cbd5e1; font-weight: 500; }
.empty { color: #94a3b8; text-align: center; padding: 18px; font-style: italic; }
.pp-hint { font-size: 12px; color: #64748b; margin-top: 10px; } .rbad { color: #dc2626; font-weight: 700; }

.xy { display: flex; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; }
.xy-sel { flex: 1; min-width: 220px; display: flex; flex-direction: column; gap: 5px; }
.xy-sel label { font-size: 11px; font-weight: 800; color: #4338ca; text-transform: uppercase; letter-spacing: .02em; }
.xy-sel select { border: 1px solid #e2e8f0; border-radius: 9px; padding: 8px 11px; font-size: 13px; background: #f8fafc; color: #1b2733; }
.scatter { width: 100%; max-width: 720px; height: auto; display: block; }
.rbox { margin-top: 12px; background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 11px; padding: 11px 14px; font-size: 13px; color: #3730a3; line-height: 1.5; } .rbox b { font-weight: 800; }
.leg { font-size: 11px; color: #94a3b8; margin-top: 8px; }

.t-stats { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; }
.t-stats .st { background: #f8fafc; border: 1px solid #eef1f6; border-radius: 10px; padding: 7px 12px; display: flex; flex-direction: column; }
.t-stats .st em { font-size: 10.5px; color: #94a3b8; font-style: normal; font-weight: 700; text-transform: uppercase; letter-spacing: .02em; }
.t-stats .st b { font-size: 14px; color: #1e293b; font-variant-numeric: tabular-nums; }
.t-stats .st.bad b { color: #dc2626; }

.sz-form { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; }
.sz-f { display: flex; flex-direction: column; gap: 5px; } .sz-f.gr { flex: 1; min-width: 240px; }
.sz-f select, .sz-f input { border: 1px solid #cbd5e1; border-radius: 9px; padding: 8px 11px; font-size: 13px; background: #fff; color: #1b2733; }
.sz-f.gr input { width: 100%; }
.sz-btn { background: #6366f1; color: #fff; border: none; border-radius: 10px; padding: 9px 18px; font-size: 13.5px; font-weight: 750; cursor: pointer; }
.sz-btn:disabled { opacity: .6; cursor: default; }
</style>
