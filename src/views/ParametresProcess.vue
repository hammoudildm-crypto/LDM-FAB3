<script setup>
import { ref, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'

/* ============================================================================
   Paramètres de process — comparaison & impact
   Exploite les mesures déjà saisies dans PQR (pqr_mesures) : aucune double saisie.
   - Comparer : tableau paramètre × lots, hors-spec en rouge.
   - Impact   : nuage de points entre 2 paramètres (X cause, Y effet) + régression.
   ========================================================================== */

const PHASES = ['Pesée', 'Granulation et Séchage', 'Mélange', 'Compression', 'Remplissage Gélules', 'Pelliculage', 'Conditionnement']
const phaseIdx = (p) => { const i = PHASES.indexOf(p); return i < 0 ? 99 : i }

const produits = ref([])
const parametres = ref([])       // pqr_parametres actifs (définitions)
const mesures = ref([])          // pqr_mesures du produit sélectionné
const specs = ref({})            // specByParam : parametre_id -> {limite_min, limite_max, unite, cible}
const produitSel = ref('')
const onglet = ref('comparer')   // 'comparer' | 'impact'
const phaseSel = ref('')         // filtre phase (comparer)
const lotsCoches = ref([])       // of_id sélectionnés (comparer)
const paramX = ref('')
const paramY = ref('')
const erreur = ref('')
const chargement = ref(false)
const tableManquante = ref(false)

const RE_ABSENTE = /relation|does not exist|schema cache|not find|could not find|column/i
async function fetchAllPaged(make) {
  const size = 1000; let from = 0, all = []
  for (;;) { const r = await make().range(from, from + size - 1); if (r.error) return { error: r.error, data: all }; all = all.concat(r.data || []); if (!r.data || r.data.length < size) break; from += size }
  return { data: all }
}

async function chargerBase() {
  chargement.value = true; erreur.value = ''
  try {
    const rp = await fetchAllPaged(() => supabase.from('produits').select('id, code_pf, designation').order('code_pf'))
    produits.value = rp.data || []
    const ra = await supabase.from('pqr_parametres').select('*').eq('actif', true).order('ordre')
    if (ra.error) { if (RE_ABSENTE.test(ra.error.message || '')) { tableManquante.value = true } else throw ra.error }
    else parametres.value = ra.data || []
  } catch (e) { if (RE_ABSENTE.test(e.message || '')) tableManquante.value = true; else erreur.value = e.message || String(e) }
  finally { chargement.value = false }
}

async function chargerProduit() {
  mesures.value = []; specs.value = {}; lotsCoches.value = []; paramX.value = ''; paramY.value = ''
  const pid = Number(produitSel.value)
  if (!pid) return
  chargement.value = true; erreur.value = ''
  try {
    const rm = await fetchAllPaged(() => supabase.from('pqr_mesures').select('of_id, numero_lot, phase, parametre_id, api, valeur, valeurs, date_mesure').eq('produit_id', pid))
    if (rm.error) throw rm.error
    mesures.value = rm.data || []
    const rs = await supabase.from('pqr_specs_produit').select('*').eq('produit_id', pid)
    if (!rs.error && rs.data) { const by = {}; for (const s of rs.data) by[s.parametre_id] = s; specs.value = by }
    // sélection par défaut : les 3 lots les plus récents
    lotsCoches.value = lots.value.slice(0, Math.min(3, lots.value.length)).map(l => l.of_id)
  } catch (e) { erreur.value = e.message || String(e) }
  finally { chargement.value = false }
}

/* ---------- Référentiel paramètres (enrichi specs produit) ---------- */
const paramById = computed(() => { const m = {}; for (const p of parametres.value) m[p.id] = p; return m })
function infoParam(pid) {
  const p = paramById.value[pid] || {}
  const s = specs.value[pid] || {}
  return {
    id: pid,
    nom: p.nom || ('#' + pid),
    phase: p.phase || '',
    type: p.type || 'num',
    unite: (s.unite || p.unite || ''),
    min: (s.limite_min != null ? s.limite_min : (p.limite_min != null ? p.limite_min : null)),
    max: (s.limite_max != null ? s.limite_max : (p.limite_max != null ? p.limite_max : null)),
    cible: (s.cible != null ? s.cible : (p.cible != null ? p.cible : null)),
  }
}

/* ---------- Valeur par (lot, paramètre) : moyenne sur api éventuels ---------- */
const valParLot = computed(() => {
  // of_id -> { parametre_id -> { somme, n, numero_lot, date } }
  const m = {}
  for (const x of mesures.value) {
    if (x.of_id == null || x.parametre_id == null) continue
    const v = x.valeur != null ? Number(x.valeur)
      : (Array.isArray(x.valeurs) && x.valeurs.length ? x.valeurs.reduce((a, b) => a + Number(b), 0) / x.valeurs.length : null)
    if (v == null || isNaN(v)) continue
    if (!m[x.of_id]) m[x.of_id] = {}
    const cur = m[x.of_id][x.parametre_id] || { somme: 0, n: 0, numero_lot: x.numero_lot, date: x.date_mesure }
    cur.somme += v; cur.n += 1
    if (x.date_mesure && (!cur.date || x.date_mesure > cur.date)) cur.date = x.date_mesure
    m[x.of_id][x.parametre_id] = cur
  }
  return m
})
function valeur(ofId, pid) { const r = (valParLot.value[ofId] || {})[pid]; return r ? r.somme / r.n : null }

/* ---------- Lots du produit (triés par date décroissante) ---------- */
const lots = computed(() => {
  const m = {}
  for (const x of mesures.value) { if (x.of_id == null) continue; const c = m[x.of_id] || { of_id: x.of_id, numero_lot: x.numero_lot, date: x.date_mesure }; if (x.date_mesure && (!c.date || x.date_mesure > c.date)) c.date = x.date_mesure; m[x.of_id] = c }
  return Object.values(m).sort((a, b) => (b.date || '').localeCompare(a.date || '') || String(b.numero_lot || '').localeCompare(String(a.numero_lot || '')))
})

/* ---------- Paramètres présents dans les mesures du produit ---------- */
const paramsPresents = computed(() => {
  const ids = new Set(mesures.value.map(x => x.parametre_id).filter(v => v != null))
  return [...ids].map(infoParam).sort((a, b) => phaseIdx(a.phase) - phaseIdx(b.phase) || a.nom.localeCompare(b.nom))
})
const paramsNumeriques = computed(() => paramsPresents.value.filter(p => p.type !== 'bool'))
const phasesPresentes = computed(() => [...new Set(paramsPresents.value.map(p => p.phase))].filter(Boolean).sort((a, b) => phaseIdx(a) - phaseIdx(b)))

const lotsSel = computed(() => lots.value.filter(l => lotsCoches.value.includes(l.of_id)))
function toggleLot(ofId) { const i = lotsCoches.value.indexOf(ofId); if (i >= 0) lotsCoches.value.splice(i, 1); else if (lotsCoches.value.length < 6) lotsCoches.value.push(ofId) }

/* ---------- Comparer : lignes du tableau ---------- */
const lignesComparer = computed(() => {
  const sel = lotsSel.value
  return paramsPresents.value
    .filter(p => !phaseSel.value || p.phase === phaseSel.value)
    .map(p => {
      const cells = sel.map(l => {
        const v = valeur(l.of_id, p.id)
        let hors = false
        if (v != null) { if (p.min != null && v < p.min) hors = true; if (p.max != null && v > p.max) hors = true }
        return { of_id: l.of_id, v, hors }
      })
      return { p, cells, aDesValeurs: cells.some(c => c.v != null) }
    })
    .filter(r => r.aDesValeurs)
})
function fmtSpec(p) {
  if (p.min != null && p.max != null) return fmtNum(p.min) + ' – ' + fmtNum(p.max)
  if (p.max != null) return '≤ ' + fmtNum(p.max)
  if (p.min != null) return '≥ ' + fmtNum(p.min)
  return '—'
}
function fmtNum(v) { if (v == null) return '—'; const n = Number(v); return (Math.round(n * 1000) / 1000).toLocaleString('fr-FR') }

/* ---------- Impact : nuage + régression ---------- */
const points = computed(() => {
  const x = Number(paramX.value), y = Number(paramY.value)
  if (!x || !y || x === y) return []
  const out = []
  for (const l of lots.value) {
    const vx = valeur(l.of_id, x), vy = valeur(l.of_id, y)
    if (vx != null && vy != null) out.push({ x: vx, y: vy, lot: l.numero_lot })
  }
  return out
})
const regression = computed(() => {
  const pts = points.value, n = pts.length
  if (n < 2) return null
  const mx = pts.reduce((a, p) => a + p.x, 0) / n, my = pts.reduce((a, p) => a + p.y, 0) / n
  let sxy = 0, sxx = 0, syy = 0
  for (const p of pts) { sxy += (p.x - mx) * (p.y - my); sxx += (p.x - mx) ** 2; syy += (p.y - my) ** 2 }
  if (sxx === 0 || syy === 0) return { n, slope: 0, intercept: my, r: 0, mx, my }
  const slope = sxy / sxx
  return { n, slope, intercept: my - slope * mx, r: sxy / Math.sqrt(sxx * syy), mx, my }
})
const infoX = computed(() => paramX.value ? infoParam(Number(paramX.value)) : null)
const infoY = computed(() => paramY.value ? infoParam(Number(paramY.value)) : null)

/* géométrie du nuage */
const W = 560, H = 360, pad = { l: 56, r: 20, t: 18, b: 44 }
const bornes = computed(() => {
  const pts = points.value
  if (!pts.length) return null
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y)
  const ext = (arr) => { let lo = Math.min(...arr), hi = Math.max(...arr); if (lo === hi) { lo -= 1; hi += 1 } const m = (hi - lo) * 0.08; return [lo - m, hi + m] }
  const [x0, x1] = ext(xs), [y0, y1] = ext(ys)
  return { x0, x1, y0, y1 }
})
function sx(v) { const b = bornes.value; return pad.l + (v - b.x0) / (b.x1 - b.x0) * (W - pad.l - pad.r) }
function sy(v) { const b = bornes.value; return H - pad.b - (v - b.y0) / (b.y1 - b.y0) * (H - pad.t - pad.b) }
function ticks(a, b) { const step = (b - a) / 4; return Array.from({ length: 5 }, (_, i) => a + i * step) }
const forceR = computed(() => { const r = regression.value; if (!r) return ''; const a = Math.abs(r.r); return a >= 0.8 ? 'forte' : (a >= 0.5 ? 'modérée' : (a >= 0.3 ? 'faible' : 'très faible / nulle')) })
const sensR = computed(() => { const r = regression.value; return r && r.r >= 0 ? 'positive' : 'négative' })

onMounted(chargerBase)
</script>

<template>
  <div class="pp">
    <PageHeader title="Paramètres de process — comparaison & impact" tone="#6366f1"
      subtitle="Exploite les mesures déjà saisies (PQR → Saisie) : compare les lots et mesure l'impact d'un paramètre sur un autre. Aucune double saisie." />

    <div v-if="tableManquante" class="pp-empty">
      <div class="emo">🗄️</div>
      <h3>Module PQR requis</h3>
      <p>Cet outil lit les mesures du module PQR (<code>pqr_parametres</code>, <code>pqr_mesures</code>). Elles ne sont pas encore présentes dans cette base.</p>
    </div>

    <template v-else>
      <!-- Barre : produit + onglets -->
      <div class="pp-top">
        <div class="pp-prod">
          <label>Produit</label>
          <select v-model="produitSel" @change="chargerProduit">
            <option value="">— Choisir un produit —</option>
            <option v-for="p in produits" :key="p.id" :value="String(p.id)">{{ p.code_pf }} — {{ p.designation }}</option>
          </select>
        </div>
        <div class="pp-tabs" v-if="produitSel">
          <button :class="{ on: onglet === 'comparer' }" @click="onglet = 'comparer'">Comparer les lots</button>
          <button :class="{ on: onglet === 'impact' }" @click="onglet = 'impact'">Impact · corrélation</button>
        </div>
        <span class="sp"></span>
        <span v-if="produitSel && lots.length" class="pp-count">{{ lots.length }} lot(s) mesuré(s)</span>
      </div>

      <p v-if="erreur" class="pp-err">{{ erreur }}</p>
      <div v-if="chargement" class="pp-load">Chargement…</div>

      <div v-else-if="!produitSel" class="pp-empty light"><div class="emo">⚗️</div><p>Choisis un produit pour comparer ses lots ou analyser l'impact entre paramètres.</p></div>

      <div v-else-if="!lots.length" class="pp-empty light"><div class="emo">📏</div><p>Aucune mesure enregistrée pour ce produit. Saisis-en d'abord dans <strong>PQR → Saisie</strong>.</p></div>

      <template v-else>
        <!-- ======================= COMPARER ======================= -->
        <section v-show="onglet === 'comparer'">
          <div class="pp-ctrls">
            <div class="grp">
              <label>Phase</label>
              <select v-model="phaseSel">
                <option value="">Toutes</option>
                <option v-for="ph in phasesPresentes" :key="ph" :value="ph">{{ ph }}</option>
              </select>
            </div>
            <div class="grp lots">
              <label>Lots ({{ lotsSel.length }}/6)</label>
              <div class="lot-chips">
                <button v-for="l in lots" :key="l.of_id" class="chip" :class="{ on: lotsCoches.includes(l.of_id) }" @click="toggleLot(l.of_id)">{{ l.numero_lot || ('OF ' + l.of_id) }}</button>
              </div>
            </div>
          </div>

          <div class="card">
            <div v-if="!lotsSel.length" class="pp-empty light sm"><p>Sélectionne au moins un lot ci-dessus.</p></div>
            <div v-else class="tbl-wrap">
              <table class="cmp">
                <thead>
                  <tr>
                    <th class="pn">Paramètre</th><th class="sp-col">Spec</th>
                    <th v-for="l in lotsSel" :key="l.of_id" class="lot">{{ l.numero_lot || ('OF ' + l.of_id) }}</th>
                  </tr>
                </thead>
                <tbody>
                  <template v-for="(ph, pi) in phasesPresentes" :key="ph">
                    <template v-if="lignesComparer.some(r => r.p.phase === ph)">
                      <tr v-if="!phaseSel" class="ph-row"><td :colspan="2 + lotsSel.length">{{ ph }}</td></tr>
                      <tr v-for="r in lignesComparer.filter(x => x.p.phase === ph)" :key="r.p.id">
                        <td class="pn">{{ r.p.nom }} <span class="u" v-if="r.p.unite">({{ r.p.unite }})</span></td>
                        <td class="sp-col">{{ fmtSpec(r.p) }}</td>
                        <td v-for="c in r.cells" :key="c.of_id" class="val" :class="{ bad: c.hors, nul: c.v == null }">
                          {{ c.v == null ? '—' : fmtNum(c.v) }}<span v-if="c.hors"> ⚠</span>
                        </td>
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

        <!-- ======================= IMPACT ======================= -->
        <section v-show="onglet === 'impact'">
          <div class="card">
            <div class="ct">Impact — corrélation entre 2 paramètres</div>
            <div class="cst">Chaque point = un lot. La droite = tendance. On lit si un paramètre « tire » l'autre (même entre phases différentes).</div>
            <div class="xy">
              <div class="xy-sel">
                <label>Axe X — cause</label>
                <select v-model="paramX"><option value="">— paramètre —</option><option v-for="p in paramsNumeriques" :key="p.id" :value="String(p.id)">{{ p.nom }}<span v-if="p.unite"> ({{ p.unite }})</span> · {{ p.phase }}</option></select>
              </div>
              <div class="xy-sel">
                <label>Axe Y — effet</label>
                <select v-model="paramY"><option value="">— paramètre —</option><option v-for="p in paramsNumeriques" :key="p.id" :value="String(p.id)">{{ p.nom }}<span v-if="p.unite"> ({{ p.unite }})</span> · {{ p.phase }}</option></select>
              </div>
            </div>

            <div v-if="!paramX || !paramY" class="pp-empty light sm"><p>Choisis un paramètre en X et un en Y.</p></div>
            <div v-else-if="paramX === paramY" class="pp-empty light sm"><p>Choisis deux paramètres différents.</p></div>
            <div v-else-if="points.length < 2" class="pp-empty light sm"><p>Pas assez de lots avec ces deux paramètres mesurés ({{ points.length }}). Il en faut au moins 2.</p></div>
            <template v-else>
              <svg class="scatter" :viewBox="'0 0 ' + W + ' ' + H" preserveAspectRatio="xMidYMid meet">
                <g v-if="bornes">
                  <template v-for="(t, i) in ticks(bornes.x0, bornes.x1)" :key="'x' + i">
                    <line :x1="sx(t)" :y1="pad.t" :x2="sx(t)" :y2="H - pad.b" stroke="#eef1f6" />
                    <text :x="sx(t)" :y="H - pad.b + 18" text-anchor="middle" font-size="11" fill="#94a3b8">{{ fmtNum(t) }}</text>
                  </template>
                  <template v-for="(t, i) in ticks(bornes.y0, bornes.y1)" :key="'y' + i">
                    <line :x1="pad.l" :y1="sy(t)" :x2="W - pad.r" :y2="sy(t)" stroke="#eef1f6" />
                    <text :x="pad.l - 8" :y="sy(t) + 4" text-anchor="end" font-size="11" fill="#94a3b8">{{ fmtNum(t) }}</text>
                  </template>
                  <line v-if="regression" :x1="sx(bornes.x0)" :y1="sy(regression.slope * bornes.x0 + regression.intercept)" :x2="sx(bornes.x1)" :y2="sy(regression.slope * bornes.x1 + regression.intercept)" stroke="#4338ca" stroke-width="2.4" stroke-dasharray="7 5" />
                  <circle v-for="(p, i) in points" :key="i" :cx="sx(p.x)" :cy="sy(p.y)" r="6" fill="#6366f1" fill-opacity="0.85" stroke="#fff" stroke-width="1.5"><title>{{ p.lot }} — {{ fmtNum(p.x) }} / {{ fmtNum(p.y) }}</title></circle>
                  <text :x="(pad.l + W - pad.r) / 2" :y="H - 6" text-anchor="middle" font-size="12" font-weight="700" fill="#475569">{{ infoX && infoX.nom }}<tspan v-if="infoX && infoX.unite"> ({{ infoX.unite }})</tspan> →</text>
                  <text :transform="'translate(14 ' + ((H - pad.b + pad.t) / 2) + ') rotate(-90)'" text-anchor="middle" font-size="12" font-weight="700" fill="#475569">{{ infoY && infoY.nom }}<tspan v-if="infoY && infoY.unite"> ({{ infoY.unite }})</tspan> →</text>
                </g>
              </svg>
              <div class="rbox" v-if="regression">
                Corrélation <b>r = {{ (Math.round(regression.r * 100) / 100).toLocaleString('fr-FR') }}</b> — corrélation <b>{{ forceR }}</b> {{ sensR }} ({{ regression.n }} lots).
                <template v-if="Math.abs(regression.r) >= 0.3">
                  En moyenne, <b>+1 {{ infoX && infoX.unite || 'unité' }}</b> de « {{ infoX && infoX.nom }} » ⇒ <b>{{ regression.slope >= 0 ? '+' : '' }}{{ fmtNum(regression.slope) }} {{ infoY && infoY.unite }}</b> de « {{ infoY && infoY.nom }} ».
                </template>
                <template v-else> Pas de lien clair entre ces deux paramètres sur les lots mesurés.</template>
              </div>
              <div class="leg">◦ point = lot · ╌ droite de tendance (régression linéaire). r va de −1 à +1 ; proche de ±1 = lien fort.</div>
            </template>
          </div>
        </section>
      </template>
    </template>
  </div>
</template>

<style scoped>
.pp { padding: 4px 2px 40px; color: #1b2733; }
.pp-top { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin: 12px 0 14px; }
.pp-prod { display: flex; align-items: center; gap: 8px; }
.pp-prod label, .grp label { font-size: 12px; font-weight: 700; color: #64748b; }
.pp-prod select, .grp select { border: 1px solid #cbd5e1; border-radius: 9px; padding: 7px 11px; font-size: 13px; background: #fff; color: #1b2733; min-width: 240px; }
.pp-tabs { display: flex; gap: 8px; }
.pp-tabs button { font-size: 13px; font-weight: 700; padding: 8px 15px; border-radius: 10px; border: 1px solid #e2e8f0; background: #fff; color: #475569; cursor: pointer; }
.pp-tabs button.on { background: #6366f1; border-color: #6366f1; color: #fff; }
.sp { flex: 1; }
.pp-count { background: #eef2ff; border: 1px solid #c7d2fe; color: #4338ca; font-size: 12px; font-weight: 700; padding: 5px 11px; border-radius: 20px; }
.pp-err { background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; padding: 10px 12px; border-radius: 10px; font-size: 13px; }
.pp-load { padding: 36px; text-align: center; color: #94a3b8; }
.pp-empty { text-align: center; padding: 40px 20px; background: #fff; border: 1px solid #e9edf3; border-radius: 16px; }
.pp-empty.light { color: #64748b; } .pp-empty.sm { padding: 24px; border: none; }
.pp-empty .emo { font-size: 32px; } .pp-empty h3 { margin: 8px 0 4px; } .pp-empty p { color: #64748b; font-size: 13px; max-width: 560px; margin: 0 auto; }
.pp-empty code { background: #f1f5f9; padding: 1px 5px; border-radius: 4px; font-size: 12px; }

.pp-ctrls { display: flex; gap: 18px; align-items: flex-start; flex-wrap: wrap; background: #fff; border: 1px solid #e9edf3; border-radius: 12px; padding: 12px 15px; margin-bottom: 14px; }
.grp { display: flex; flex-direction: column; gap: 6px; }
.grp.lots { flex: 1; min-width: 300px; }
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
td.val.bad { color: #dc2626; background: #fef2f2; }
td.val.nul { color: #cbd5e1; font-weight: 500; }
.empty { color: #94a3b8; text-align: center; padding: 18px; font-style: italic; }
.pp-hint { font-size: 12px; color: #64748b; margin-top: 10px; }
.rbad { color: #dc2626; font-weight: 700; }

.xy { display: flex; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; }
.xy-sel { flex: 1; min-width: 220px; display: flex; flex-direction: column; gap: 5px; }
.xy-sel label { font-size: 11px; font-weight: 800; color: #4338ca; text-transform: uppercase; letter-spacing: .02em; }
.xy-sel select { border: 1px solid #e2e8f0; border-radius: 9px; padding: 8px 11px; font-size: 13px; background: #f8fafc; color: #1b2733; }
.scatter { width: 100%; max-width: 620px; height: auto; display: block; }
.rbox { margin-top: 12px; background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 11px; padding: 11px 14px; font-size: 13px; color: #3730a3; line-height: 1.5; }
.rbox b { font-weight: 800; }
.leg { font-size: 11px; color: #94a3b8; margin-top: 8px; }
</style>
