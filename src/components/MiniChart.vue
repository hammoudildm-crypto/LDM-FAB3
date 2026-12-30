<script setup>
import { computed, ref } from 'vue'
import { chartStyle } from '../chartPref'

const props = defineProps({
  // séries : [{ label, color, data:[...], dash? }]
  series: { type: Array, required: true },
  labels: { type: Array, required: true },
  format: { type: Function, default: (v) => (v == null ? '—' : Number(v).toLocaleString('fr-FR')) },
  max: { type: Number, default: 0 },        // max imposé (sinon calculé)
  min: { type: Number, default: 0 },         // base d'échelle (zoom)
  showSwitch: { type: Boolean, default: true },
  // Clé de mémorisation propre à ce graphe. Vide = préférence partagée par toute l'app.
  prefKey: { type: String, default: '' },
  spacer: { type: Boolean, default: false },
  clickable: { type: Boolean, default: false },
  showValues: { type: Boolean, default: false },
  valueFormat: { type: Function, default: null },
  // Mise en avant du mois en cours : index dans `labels` (-1 = désactivé)
  currentIndex: { type: Number, default: -1 },
  // Série dont la barre est recolorée dans ce mois (-1 = aucune, seule la bande du mois s'affiche)
  currentSerie: { type: Number, default: -1 },
  // Style imposé par le parent (optionnel) : 'courbes' | 'aires' | 'barres'.
  // Si fourni, il supplante le choix utilisateur. Utile pour forcer un mode
  // selon les séries affichées (ex. courbes quand plan/tendance actifs).
  forceStyle: { type: String, default: '' },
  // Séries affichées comme barres de fond pastel, derrière les barres principales.
  // Doivent être appariées à `series` (même longueur, même ordre). Utile pour superposer
  // un Plan au Réalisé sans masquer la lecture.
  bgSeries: { type: Array, default: () => [] },
  // Séries affichées en polylines superposées (par-dessus barres ou courbes).
  // Utile pour une droite de tendance lissée au-dessus des barres.
  lineSeries: { type: Array, default: () => [] }
})
function estEnCours(i, si) {
  return props.currentIndex >= 0 && i === props.currentIndex
    && props.currentSerie >= 0 && si === props.currentSerie
}
const emit = defineEmits(['pick'])
// Style du graphe : propre à l'instance si prefKey est fourni, partagé sinon.
const styleLocal = ref('courbes')
if (props.prefKey) {
  let v = null
  try { v = localStorage.getItem('ldmfab-chart-' + props.prefKey) } catch (e) { /* ignore */ }
  styleLocal.value = v || chartStyle.value   // 1re ouverture : on part du style courant
}
const styleGraphe = computed({
  get: () => props.forceStyle || (props.prefKey ? styleLocal.value : chartStyle.value),
  set: (v) => {
    if (props.forceStyle) return   // style imposé : switch neutralisé
    if (!props.prefKey) { chartStyle.value = v; return }
    styleLocal.value = v
    try { localStorage.setItem('ldmfab-chart-' + props.prefKey, v) } catch (e) { /* ignore */ }
  }
})
const vfmt = computed(() => props.valueFormat || props.format)

// viewBox : ratio ~820/170 ≈ 4.82 → pour une largeur affichée de ~1100 px, la hauteur
// naturelle du SVG tombe autour de 230 px, cohérente avec le mode barres HTML (height: 230).
const CH = { w: 820, h: 170, pl: 12, pr: 12, pt: 28, pb: 24 }
const n = computed(() => props.labels.length)
const bandW = computed(() => (CH.w - CH.pl - CH.pr) / Math.max(1, n.value - 1))
const maxV = computed(() => props.max || Math.max(1, ...props.series.flatMap(s => s.data.map(v => Number(v) || 0))))
const minV = computed(() => props.min || 0)
const span = computed(() => (maxV.value - minV.value) || 1)
function x(i) { return CH.pl + (i / Math.max(1, n.value - 1)) * (CH.w - CH.pl - CH.pr) }
function y(v) { const vv = Math.max(minV.value, Math.min(Number(v), maxV.value)); return CH.h - CH.pb - ((vv - minV.value) / span.value) * (CH.h - CH.pt - CH.pb) }
function gridY(g) { return CH.h - CH.pb - g * (CH.h - CH.pt - CH.pb) }
function pts(data) { return data.map((v, i) => (v == null ? null : x(i) + ',' + y(v))).filter(Boolean).join(' ') }
function area(data) {
  const b = CH.h - CH.pb
  const idx = data.map((v, i) => (v == null ? -1 : i)).filter(i => i >= 0)
  if (!idx.length) return ''
  return x(idx[0]) + ',' + b + ' ' + idx.map(i => x(i) + ',' + y(data[i])).join(' ') + ' ' + x(idx[idx.length - 1]) + ',' + b
}
function barH(v) { const vv = Math.max(minV.value, Math.min(Number(v), maxV.value)); return ((vv - minV.value) / span.value * 100) + '%' }
function colOf(s, v) { return (s.threshold != null && v != null && v < s.threshold && s.low) ? s.low : s.color }
const gl = [0, 0.25, 0.5, 0.75, 1]

// Mode barres SVG : utilisé dès qu'il y a des séries de fond (plan) ou de ligne (tendance)
// à superposer sur les barres. Permet de poser plan et tendance sans casser la lecture.
const hasOverlay = computed(() => props.bgSeries.length > 0 || props.lineSeries.length > 0)
// Largeur disponible d'une "colonne" (groupe de barres pour un mois donné), en px SVG.
const barGroupW = computed(() => Math.max(10, bandW.value * 0.78))
// Largeur d'une barre principale, selon le nombre de séries côte à côte.
function barMainW() { const nS = Math.max(1, props.series.length); return barGroupW.value / nS * 0.84 }
// Largeur d'une barre de fond (pastel), un peu plus large pour « déborder » autour de la barre principale.
function barBgW() { return barMainW() + 6 }
// Centre X de la barre si dans le groupe du mois i.
function barCX(i, si) {
  const nS = Math.max(1, props.series.length)
  const gw = barGroupW.value
  const step = gw / nS
  return x(i) - gw / 2 + step * (si + 0.5)
}
function barY(v) { return y(v) }
function barHeight(v) { return Math.max(0, CH.h - CH.pb - y(v)) }
</script>

<template>
  <div class="mc">
    <div v-if="showSwitch" class="ch-switch" :class="{ locked: forceStyle }" :title="forceStyle ? 'Style imposé par la vue (pointillés Plan/Tendance actifs)' : ''">
      <button :class="{ on: styleGraphe === 'courbes' }" @click="styleGraphe = 'courbes'">Courbes</button>
      <button :class="{ on: styleGraphe === 'aires' }" @click="styleGraphe = 'aires'">Aires</button>
      <button :class="{ on: styleGraphe === 'barres' }" @click="styleGraphe = 'barres'">Barres</button>
    </div>
    <div v-else-if="spacer" class="ch-switch-spacer"></div>

    <div v-if="styleGraphe !== 'barres'" class="line-ch">
      <svg :viewBox="'0 0 ' + CH.w + ' ' + CH.h" class="lch-svg">
        <defs>
          <linearGradient v-for="(s, si) in series" :key="'g' + si" :id="'mc-g' + si" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" :stop-color="s.color" stop-opacity=".3" />
            <stop offset="100%" :stop-color="s.color" stop-opacity="0" />
          </linearGradient>
        </defs>
        <rect v-if="currentIndex >= 0" :x="x(currentIndex) - bandW / 2" :y="CH.pt" :width="bandW" :height="CH.h - CH.pt - CH.pb" class="lch-now" />
        <line v-for="g in gl" :key="'gr' + g" :x1="CH.pl" :x2="CH.w - CH.pr" :y1="gridY(g)" :y2="gridY(g)" class="lch-grid" />
        <template v-if="styleGraphe === 'aires'">
          <polygon v-for="(s, si) in series" :key="'a' + si" :points="area(s.data)" :fill="'url(#mc-g' + si + ')'" />
        </template>
        <polyline v-for="(s, si) in series" :key="'l' + si" :points="pts(s.data)" fill="none" :stroke="s.color" :stroke-dasharray="s.dash === true ? '5 4' : (s.dash || '')" :stroke-width="s.width || 3" stroke-linecap="round" stroke-linejoin="round" :opacity="s.opacity || 1" />
        <template v-for="(mo, i) in labels" :key="i">
          <template v-for="(s, si) in series" :key="'p' + si + '-' + i">
            <circle v-if="s.data[i] != null" :cx="x(i)" :cy="y(s.data[i])" r="3.3" :fill="colOf(s, s.data[i])" class="mc-pt"><title>{{ mo }} — {{ s.label }} : {{ format(s.data[i]) }}</title></circle>
            <text v-if="showValues && s.data[i] != null" :x="x(i)" :y="y(s.data[i]) - 7" text-anchor="middle" class="mc-val" :class="{ multi: series.length > 1 }" :fill="series.length > 1 ? s.color : '#334155'">{{ vfmt(s.data[i]) }}</text>
          </template>
          <text :x="x(i)" :y="CH.h - 8" text-anchor="middle" class="lch-lbl" :class="{ now: i === currentIndex }">{{ mo }}</text>
        </template>
        <template v-if="clickable">
          <rect v-for="(mo, i) in labels" :key="'h' + i" :x="x(i) - bandW / 2" :y="CH.pt" :width="bandW" :height="CH.h - CH.pt - CH.pb" fill="transparent" class="mc-hit" @click="emit('pick', i)"><title>{{ mo }}</title></rect>
        </template>
      </svg>
    </div>

    <!-- Mode barres SVG avec superposition : fond pastel (plan) + lignes (tendance) -->
    <div v-else-if="hasOverlay" class="line-ch">
      <svg :viewBox="'0 0 ' + CH.w + ' ' + CH.h" class="lch-svg">
        <rect v-if="currentIndex >= 0" :x="x(currentIndex) - bandW / 2" :y="CH.pt" :width="bandW" :height="CH.h - CH.pt - CH.pb" class="lch-now" />
        <line v-for="g in gl" :key="'gr' + g" :x1="CH.pl" :x2="CH.w - CH.pr" :y1="gridY(g)" :y2="gridY(g)" class="lch-grid" />
        <!-- Barres de fond : Plan, pastel, un peu plus larges que la barre principale -->
        <template v-for="(bgS, si) in bgSeries" :key="'bg' + si">
          <template v-for="(v, i) in bgS.data" :key="'bgv' + si + '-' + i">
            <rect v-if="v != null" :x="barCX(i, si) - barBgW()/2" :y="barY(v)" :width="barBgW()" :height="barHeight(v)" :fill="bgS.color" opacity="0.28" rx="2" ry="2"><title>{{ labels[i] }} — {{ bgS.label }} : {{ format(v) }}</title></rect>
          </template>
        </template>
        <!-- Barres principales : Réalisation -->
        <template v-for="(s, si) in series" :key="'bar' + si">
          <template v-for="(v, i) in s.data" :key="'barv' + si + '-' + i">
            <rect v-if="v != null" :x="barCX(i, si) - barMainW()/2" :y="barY(v)" :width="barMainW()" :height="barHeight(v)" :fill="colOf(s, v)" rx="2" ry="2" :class="{ 'bar-now-svg': estEnCours(i, si) }"><title>{{ labels[i] }} — {{ s.label }} : {{ format(v) }}{{ estEnCours(i, si) ? ' (mois en cours, incomplet)' : '' }}</title></rect>
            <text v-if="showValues && v != null" :x="barCX(i, si)" :y="barY(v) - 5" text-anchor="middle" class="mc-val multi" :fill="s.color">{{ vfmt(v) }}</text>
          </template>
        </template>
        <!-- Lignes de tendance : lissées, par-dessus -->
        <polyline v-for="(ls, li) in lineSeries" :key="'ln' + li" :points="pts(ls.data)" fill="none" :stroke="ls.color" :stroke-dasharray="ls.dash === true ? '5 4' : (ls.dash || '')" :stroke-width="ls.width || 2.5" stroke-linecap="round" stroke-linejoin="round" :opacity="ls.opacity != null ? ls.opacity : 1" />
        <!-- Points sur la ligne de tendance -->
        <template v-for="(ls, li) in lineSeries" :key="'lnp' + li">
          <template v-for="(v, i) in ls.data" :key="'lnp' + li + '-' + i">
            <circle v-if="v != null" :cx="x(i)" :cy="y(v)" r="2.6" :fill="ls.color" :opacity="ls.opacity != null ? ls.opacity : 1"><title>{{ labels[i] }} — {{ ls.label }} : {{ format(v) }}</title></circle>
          </template>
        </template>
        <!-- Libellés mois -->
        <text v-for="(mo, i) in labels" :key="'lb' + i" :x="x(i)" :y="CH.h - 8" text-anchor="middle" class="lch-lbl" :class="{ now: i === currentIndex }">{{ mo }}</text>
        <template v-if="clickable">
          <rect v-for="(mo, i) in labels" :key="'h' + i" :x="x(i) - bandW / 2" :y="CH.pt" :width="bandW" :height="CH.h - CH.pt - CH.pb" fill="transparent" class="mc-hit" @click="emit('pick', i)"><title>{{ mo }}</title></rect>
        </template>
      </svg>
    </div>

    <!-- Mode barres HTML classique : utilisé quand il n'y a ni fond ni ligne superposée -->
    <div v-else class="ch">
      <div v-for="(mo, i) in labels" :key="i" class="ch-group" :class="{ 'grp-now': i === currentIndex }">
        <div class="ch-bars">
          <template v-for="(s, si) in series" :key="si">
            <div v-if="s.data[i] != null" class="ch-bar" :class="{ clic: clickable, 'bar-now': estEnCours(i, si) }" @click.stop="clickable && emit('pick', i, si)" :style="{ height: barH(s.data[i]), backgroundColor: colOf(s, s.data[i]), width: (series.length === 1 ? 82 : Math.floor(84 / series.length)) + '%', maxWidth: (series.length === 1 ? 34 : Math.floor(72 / series.length)) + 'px' }" :title="mo + ' — ' + s.label + ' : ' + format(s.data[i]) + (estEnCours(i, si) ? ' (mois en cours, incomplet)' : '')"><span v-if="showValues && s.data[i]" class="ch-val" :class="{ rot: series.length > 1 }">{{ vfmt(s.data[i]) }}</span></div>
          </template>
        </div>
        <div class="ch-lbl">{{ mo }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mc { width: 100%; }
.ch-switch { display: inline-flex; gap: 2px; background: #f1f5f9; border-radius: 8px; padding: 3px; margin-bottom: 6px; }
.ch-switch.locked { opacity: .6; }
.ch-switch.locked button { cursor: not-allowed; }
.ch-switch-spacer { height: 30px; margin-bottom: 6px; }
.ch-switch button { background: none; border: 0; font-family: inherit; font-size: 12px; font-weight: 600; color: #64748b; padding: 5px 11px; border-radius: 6px; cursor: pointer; transition: background .15s ease, color .15s ease; }
.ch-switch button.on { background: #fff; color: #0f766e; box-shadow: 0 1px 2px rgba(16,24,40,.08); }
.line-ch { width: 100%; height: 230px; }
.lch-svg { width: 100%; height: 100%; display: block; overflow: visible; }
.lch-grid { stroke: #e2e8f0; stroke-width: 1; }
.mc-pt { stroke: #fff; stroke-width: 1.5; cursor: pointer; }
.mc-pt:hover { r: 5; }
.lch-lbl { fill: #64748b; font-size: 13px; font-weight: 700; }
.ch { display: flex; align-items: flex-end; gap: 3px; height: 230px; padding-top: 24px; box-sizing: border-box; }
.ch-group { flex: 1; display: flex; flex-direction: column; align-items: center; min-width: 0; height: 100%; }
.ch-bars { flex: 1; width: 100%; display: flex; align-items: flex-end; justify-content: center; gap: 2px; }
.ch-bar { position: relative; border-radius: 5px 5px 2px 2px; min-height: 2px; transition: height .45s cubic-bezier(.4,0,.2,1); background-image: linear-gradient(180deg, rgba(255,255,255,.3), rgba(255,255,255,0) 55%); }
.ch-bar.clic { cursor: pointer; }
.ch-bar.clic:hover { filter: brightness(1.12); }
.ch-val { position: absolute; top: -17px; left: 50%; transform: translateX(-50%); font-size: 13px; font-weight: 700; color: #334155; white-space: nowrap; }
.ch-val.rot { writing-mode: vertical-rl; top: auto; bottom: 100%; margin-bottom: 3px; font-size: 11px; }
.mc-val { fill: #334155; font-size: 20px; font-weight: 700; }
.mc-val.multi { font-size: 15px; }
.ch-bar:hover { filter: brightness(1.08); }
.ch-lbl { font-size: 10px; color: #94a3b8; margin-top: 6px; font-weight: 600; }
/* Mois en cours : couleur distincte (le !important est nécessaire pour passer devant
   le backgroundColor inline de la série) */
.ch-bar.bar-now { background-color: #f59e0b !important; box-shadow: 0 0 0 1.5px #b45309 inset; }
.ch-group.grp-now { background: rgba(245, 158, 11, .10); border-radius: 8px; }
.ch-group.grp-now .ch-lbl { color: #b45309; font-weight: 800; }
.lch-now { fill: rgba(245, 158, 11, .12); }
.lch-lbl.now { fill: #b45309; font-weight: 800; }
.mc-hit { cursor: pointer; }
.mc-hit:hover { fill: rgba(15,118,110,.06); }
.ch-group.clic { cursor: pointer; border-radius: 6px; transition: background .15s ease; }
.ch-group.clic:hover { background: rgba(15,118,110,.07); }
html[data-theme="sombre"] .ch-switch, html[data-theme="minuit"] .ch-switch { background: #0f1830; }
html[data-theme="sombre"] .ch-switch button.on, html[data-theme="minuit"] .ch-switch button.on { background: #243049; color: #2dd4bf; }
html[data-theme="sombre"] .lch-grid, html[data-theme="minuit"] .lch-grid { stroke: #2a3650; }
html[data-theme="sombre"] .mc-pt, html[data-theme="minuit"] .mc-pt { stroke: #161f33; }
html[data-theme="sombre"] .ch-val, html[data-theme="minuit"] .ch-val { color: #cbd5e1; }
html[data-theme="sombre"] .mc-val, html[data-theme="minuit"] .mc-val { fill: #cbd5e1; }
</style>
