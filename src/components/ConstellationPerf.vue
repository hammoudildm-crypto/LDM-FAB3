<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'

// Composant générique « constellation » de performance.
// groups : [{ key, label, color }]
// nodes  : [{ label, groupKey, value, sub }]   value => taille du nœud, sub => ligne secondaire (tooltip)
// counters : [{ label, value, color }]
const props = defineProps({
  eyebrow: { type: String, default: '' },
  title: { type: String, default: '' },
  metricLabel: { type: String, default: '' },
  groups: { type: Array, default: () => [] },
  nodes: { type: Array, default: () => [] },
  counters: { type: Array, default: () => [] },
  headline: { type: String, default: '' },
  topLabel: { type: String, default: '' },
})
const emit = defineEmits(['select'])

const W = 1200, H = 620
const CX = W / 2, CY = H * 0.46
const AX = 1.62   // étirement horizontal : disposition « paysage » qui couvre les écrans larges
const hovered = ref(null)

// Plein écran (API Fullscreen) sur la carte constellation
const root = ref(null)
const isFs = ref(false)
function toggleFs() {
  const el = root.value; if (!el) return
  if (!document.fullscreenElement && !document.webkitFullscreenElement) {
    (el.requestFullscreen || el.webkitRequestFullscreen || (() => {})).call(el)
  } else {
    (document.exitFullscreen || document.webkitExitFullscreen || (() => {})).call(document)
  }
}
function onFsChange() { isFs.value = (document.fullscreenElement || document.webkitFullscreenElement) === root.value }
onMounted(() => { document.addEventListener('fullscreenchange', onFsChange); document.addEventListener('webkitfullscreenchange', onFsChange) })
onUnmounted(() => { document.removeEventListener('fullscreenchange', onFsChange); document.removeEventListener('webkitfullscreenchange', onFsChange) })

// PRNG déterministe (fond stable d'un rendu à l'autre)
function mkRnd(seed) { let s = seed || 1; return () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff } }
const d2r = a => a * Math.PI / 180

const stars = computed(() => {
  const f = frame.value; const r = mkRnd(424242); const out = []
  for (let i = 0; i < 150; i++) out.push({ x: f.x + r() * f.w, y: f.y + r() * f.h, r: r() * 1.7 + .3, o: r() * .55 + .1 })
  return out
})
const deco = computed(() => {
  const r = mkRnd(99173); const cols = (props.groups.map(g => g.color)).concat(['#60a5fa']); const out = []
  for (let i = 0; i < 20; i++) {
    const a = r() * 360, R = 210 + r() * 190
    out.push({ sq: r() < .5, x: CX + Math.cos(d2r(a)) * R, y: CY + Math.sin(d2r(a)) * R, c: cols[Math.floor(r() * cols.length)] })
  }
  return out
})
const core = computed(() => {
  const r = mkRnd(7); const out = []
  for (let i = 0; i < 95; i++) { const a = r() * 360, R = r() * 58; out.push({ x: CX + Math.cos(d2r(a)) * R, y: CY + Math.sin(d2r(a)) * R * .9, r: r() * 1.7 + .6, o: r() * .7 + .3 }) }
  return out
})

const valueMax = computed(() => Math.max(1, ...props.nodes.map(n => Number(n.value) || 0)))
const colorOf = computed(() => { const m = {}; for (const g of props.groups) m[g.key] = g.color; return m })

// Positions : chaque groupe = un pôle réparti en cercle ; ses nœuds sur un arc autour du pôle.
const layout = computed(() => {
  const groups = props.groups
  const G = groups.length || 1
  const polesArr = [], linksArr = [], nodesArr = []
  // Pôles régulièrement espacés (labels bien séparés) ; les nœuds de chaque groupe
  // sont répartis sur un arc large et 1 à 3 anneaux pour éviter le chevauchement.
  groups.forEach((g, gi) => {
    const ang = G === 1 ? -90 : (-90 + gi * (360 / G))
    const px = CX + Math.cos(d2r(ang)) * 162 * AX, py = CY + Math.sin(d2r(ang)) * 162
    polesArr.push({ ...g, x: px, y: py })
    linksArr.push({ x1: CX, y1: CY, x2: px, y2: py, c: g.color, w: 1.8, o: .55 })
    const mine = props.nodes.filter(n => n.groupKey === g.key)
    const n = mine.length
    const rings = n > 16 ? 3 : (n > 7 ? 2 : 1)
    const perRing = Math.ceil(n / rings)
    const half = n <= 1 ? 0 : Math.min(G === 1 ? 172 : 132, 20 + perRing * 12)
    mine.forEach((nd, i) => {
      const ring = i % rings
      const idx = Math.floor(i / rings)
      const t = perRing <= 1 ? 0.5 : idx / (perRing - 1)
      const a = ang - half + 2 * half * t + ring * (2 * half / Math.max(1, perRing)) * 0.33
      const R = 250 + ring * 70
      const x = CX + Math.cos(d2r(a)) * R * AX, y = CY + Math.sin(d2r(a)) * R
      const rr = 7 + Math.sqrt((Number(nd.value) || 0) / valueMax.value) * 20
      linksArr.push({ x1: px, y1: py, x2: x, y2: y, c: g.color, w: 1, o: .28 })
      nodesArr.push({ ...nd, x, y, r: rr, c: g.color })
    })
  })
  return { poles: polesArr, links: linksArr, nodes: nodesArr }
})

// Cadre auto-ajusté : englobe tous les nœuds (halo), pôles et libellés → rien n'est coupé
const frame = computed(() => {
  let minX = CX - 80, minY = CY - 80, maxX = CX + 80, maxY = CY + 80
  for (const n of layout.value.nodes) { const e = n.r * 2; minX = Math.min(minX, n.x - e); maxX = Math.max(maxX, n.x + e); minY = Math.min(minY, n.y - e); maxY = Math.max(maxY, n.y + e) }
  for (const p of layout.value.poles) {
    const lw = Math.max(30, (p.label || '').length * 4.3 + 18)
    minX = Math.min(minX, p.x - lw); maxX = Math.max(maxX, p.x + lw)
    minY = Math.min(minY, p.y - 30); maxY = Math.max(maxY, p.y + 58)
  }
  const pad = 26
  const x = Math.round(minX - pad), y = Math.round(minY - pad)
  return { x, y, w: Math.round(maxX + pad - x), h: Math.round(maxY + pad - y) }
})
const viewBox = computed(() => `${frame.value.x} ${frame.value.y} ${frame.value.w} ${frame.value.h}`)

// Position de l'info au survol, toujours maintenue à l'intérieur du cadre
const tipPos = computed(() => {
  const n = hovered.value; if (!n) return {}
  const f = frame.value
  const rx = (n.x - f.x) / f.w, ry = (n.y - f.y) / f.h
  let tx = '-50%'
  if (rx < 0.16) tx = '0'
  else if (rx > 0.84) tx = '-100%'
  const ty = ry < 0.26 ? '14px' : 'calc(-100% - 14px)'
  return { left: (rx * 100) + '%', top: (ry * 100) + '%', transform: `translate(${tx}, ${ty})` }
})
</script>

<template>
  <div class="cst" ref="root" :class="{ 'cst-fsmode': isFs }">
    <div class="cst-top">
      <div v-if="eyebrow" class="cst-ey">{{ eyebrow }}</div>
      <div class="cst-ti">{{ title }}</div>
    </div>
    <button class="cst-fs" @click="toggleFs" :title="isFs ? 'Quitter le plein écran' : 'Afficher en plein écran'">
      <span class="cst-fs-ic">{{ isFs ? '✕' : '⛶' }}</span>{{ isFs ? 'Quitter' : 'Plein écran' }}
    </button>
    <div class="cst-tools"><slot name="controls" /></div>

    <div class="cst-stage">
      <svg :viewBox="viewBox" class="cst-svg" preserveAspectRatio="xMidYMid meet">
        <defs>
          <filter id="cstGlow" x="-120%" y="-120%" width="340%" height="340%">
            <feGaussianBlur stdDeviation="5" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <radialGradient id="cstBg" cx="50%" cy="42%" r="78%">
            <stop offset="0%" stop-color="#101d33" /><stop offset="58%" stop-color="#091223" /><stop offset="100%" stop-color="#05080f" />
          </radialGradient>
        </defs>
        <rect :x="frame.x" :y="frame.y" :width="frame.w" :height="frame.h" fill="url(#cstBg)" />
        <!-- étoiles + déco -->
        <circle v-for="(s, i) in stars" :key="'s' + i" :cx="s.x" :cy="s.y" :r="s.r" fill="#d4e4ff" :opacity="s.o" />
        <template v-for="(d, i) in deco" :key="'d' + i">
          <rect v-if="d.sq" :x="d.x - 5" :y="d.y - 5" width="10" height="10" rx="2" fill="none" :stroke="d.c" stroke-opacity=".55" />
          <g v-else><circle :cx="d.x" :cy="d.y" r="5" fill="none" :stroke="d.c" stroke-opacity=".7" /><circle :cx="d.x" :cy="d.y" r="1.7" :fill="d.c" /></g>
        </template>
        <!-- liens -->
        <line v-for="(l, i) in layout.links" :key="'l' + i" :x1="l.x1" :y1="l.y1" :x2="l.x2" :y2="l.y2" :stroke="l.c" :stroke-opacity="l.o" :stroke-width="l.w" />
        <!-- cœur -->
        <circle :cx="CX" :cy="CY" r="66" fill="#8fb4ff" opacity=".10" filter="url(#cstGlow)" />
        <circle v-for="(c, i) in core" :key="'c' + i" :cx="c.x" :cy="c.y" :r="c.r" fill="#eaf1ff" :opacity="c.o" />
        <!-- nœuds -->
        <g v-for="(n, i) in layout.nodes" :key="'n' + i" class="cst-node" @mouseenter="hovered = n" @mouseleave="hovered = null" @click="emit('select', n)">
          <circle :cx="n.x" :cy="n.y" :r="n.r * 1.7" :fill="n.c" opacity=".13" />
          <circle :cx="n.x" :cy="n.y" :r="n.r" :fill="n.c" fill-opacity=".30" :stroke="n.c" stroke-width="1.8" filter="url(#cstGlow)" />
          <circle :cx="n.x" :cy="n.y" r="3" fill="#fff" />
        </g>
        <!-- pôles -->
        <g v-for="(p, i) in layout.poles" :key="'p' + i">
          <circle :cx="p.x" :cy="p.y" r="26" fill="#0a0f1a" :stroke="p.color" stroke-width="2" filter="url(#cstGlow)" />
          <circle :cx="p.x" :cy="p.y - 3" r="4.4" :fill="p.color" />
          <path :d="`M${p.x - 7.5} ${p.y + 7}c1.4-3.6 4.2-5 7.5-5s5.9 1.4 7.5 5`" :fill="p.color" />
          <text :x="p.x" :y="p.y + 42" text-anchor="middle" :fill="p.color" font-size="15" font-weight="800">{{ p.label }}</text>
        </g>
      </svg>

      <div v-if="!nodes.length" class="cst-empty">Aucune donnée à afficher pour ces filtres.</div>

      <div v-if="hovered" class="cst-tip" :style="tipPos">
        <div class="cst-tip-n">{{ hovered.label }}</div>
        <div class="cst-tip-v"><b>{{ hovered.display != null ? hovered.display : hovered.value }}</b> {{ metricLabel }}</div>
        <div v-if="hovered.sub" class="cst-tip-s">{{ hovered.sub }}</div>
      </div>
    </div>

    <div class="cst-foot">
      <div class="cst-counters">
        <div v-for="(c, i) in counters" :key="i" class="cst-ct">
          <div class="cst-cl">{{ c.label }}</div>
          <div class="cst-cv" :style="{ color: c.color }">{{ c.value }}</div>
        </div>
      </div>
      <div class="cst-head">
        <div v-if="headline" class="cst-h">{{ headline }}</div>
        <div v-if="metricLabel" class="cst-s">Taille du nœud = {{ metricLabel }} · couleur = groupe · survol = détail</div>
        <span v-if="topLabel" class="cst-badge">★ Top : {{ topLabel }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cst { position: relative; background: #05080f; border: 1px solid #16233c; border-radius: 16px; overflow: hidden; color: #e9eefc; }
.cst-top { position: absolute; top: 18px; left: 24px; z-index: 4; pointer-events: none; }
.cst-ey { font-size: 11px; letter-spacing: .3em; color: #6c86b4; font-weight: 700; }
.cst-ti { font-size: clamp(18px, 2.4vw, 27px); font-weight: 900; margin-top: 5px; letter-spacing: -.01em; }
.cst-stage { position: relative; }
.cst-svg { display: block; width: 100%; height: auto; }
.cst-fs { position: absolute; top: 16px; right: 16px; z-index: 5; display: inline-flex; align-items: center; gap: 7px; background: rgba(16,33,58,.8); border: 1px solid #27406a; color: #bcd0ef; font-size: 12px; font-weight: 700; padding: 7px 12px; border-radius: 10px; cursor: pointer; -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px); }
.cst-fs:hover { background: rgba(26,48,78,.95); color: #fff; }
.cst-fs-ic { font-size: 14px; line-height: 1; }
.cst-tools { position: absolute; top: 14px; left: 50%; transform: translateX(-50%); z-index: 5; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: center; max-width: 62%; }
.cst-tools :slotted(select) { padding: 7px 11px; border-radius: 9px; border: 1px solid rgba(255,255,255,.18); background: rgba(16,28,48,.82); color: #e9eefc; font: inherit; font-size: 13px; -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px); cursor: pointer; }
.cst-tools :slotted(select:focus) { outline: none; border-color: #2dd4bf; }
.cst-tools :slotted(select) option { color: #0f172a; }
.cst-tools :slotted(button) { padding: 7px 11px; border-radius: 9px; border: 1px solid rgba(255,255,255,.18); background: rgba(16,28,48,.82); color: #bcd0ef; font: inherit; font-size: 12.5px; font-weight: 700; cursor: pointer; -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px); }
.cst-tools :slotted(button:hover) { color: #fff; border-color: rgba(255,255,255,.35); }
.cst-tools :slotted(button.on) { background: #2dd4bf; border-color: #2dd4bf; color: #06241f; }
.cst-tools :slotted(span) { color: #9fb0cf; font-size: 12px; font-weight: 700; }
.cst-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #93a4c4; font-weight: 600; font-size: 15px; pointer-events: none; }
/* Plein écran : la constellation remplit l'écran */
.cst:fullscreen, .cst.cst-fsmode { display: flex; flex-direction: column; width: 100vw; height: 100vh; border-radius: 0; background: #05080f; }
.cst:fullscreen .cst-stage, .cst.cst-fsmode .cst-stage { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; }
.cst:fullscreen .cst-svg, .cst.cst-fsmode .cst-svg { width: 100%; height: 100%; }
.cst-node { cursor: pointer; }
.cst-node:hover circle:nth-child(2) { fill-opacity: .5; }
.cst-tip { position: absolute; background: rgba(8, 14, 26, .95); border: 1px solid #273b5c; border-radius: 10px; padding: 8px 11px; min-width: 150px; pointer-events: none; z-index: 6; box-shadow: 0 8px 26px rgba(0, 0, 0, .5); }
.cst-tip-n { font-size: 13px; font-weight: 800; }
.cst-tip-v { font-size: 12.5px; color: #aebbd4; margin-top: 2px; }
.cst-tip-v b { color: #fff; font-size: 15px; }
.cst-tip-s { font-size: 11.5px; color: #7e8fae; margin-top: 2px; }
.cst-foot { display: flex; align-items: flex-end; gap: 22px; flex-wrap: wrap; padding: 0 24px 22px; margin-top: -18px; position: relative; z-index: 4; }
.cst-counters { display: flex; gap: 12px; flex-wrap: wrap; }
.cst-ct { background: linear-gradient(180deg, #11213a, #0a1322); border: 1px solid #1f3251; border-radius: 13px; padding: 10px 16px; min-width: 116px; }
.cst-cl { font-size: 10px; letter-spacing: .22em; color: #6c86b4; font-weight: 700; }
.cst-cv { font-family: ui-monospace, "Consolas", "Menlo", monospace; font-weight: 700; font-size: 38px; line-height: 1; margin-top: 7px; letter-spacing: .05em; text-shadow: 0 0 16px currentColor; }
.cst-head { margin-left: auto; text-align: right; }
.cst-h { font-size: clamp(22px, 3vw, 36px); font-weight: 900; line-height: 1; }
.cst-s { font-size: 12px; color: #8294b4; margin-top: 7px; }
.cst-badge { display: inline-block; margin-top: 7px; background: #10233a; border: 1px solid #214063; color: #86e0cf; font-size: 12px; font-weight: 700; padding: 3px 11px; border-radius: 20px; }
@media (max-width: 720px) { .cst-head { margin-left: 0; text-align: left; } .cst-top { position: static; padding: 16px 18px 0; } }
</style>
