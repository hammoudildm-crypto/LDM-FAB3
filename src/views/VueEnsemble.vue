<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { supabase } from '../supabase'
import { getCadences } from '../referentiels'
import { classementPersonnel } from '../lib/perfPersonnel'

const chargement = ref(true)
const cond = ref([]); const ofab = ref([]); const plan = ref([]); const sups = ref([])
const postes = ref([]); const cadences = ref([])

const now = new Date()
const Y = now.getFullYear(); const Mo = now.getMonth() + 1
const MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre']

async function pageAll(make) { const page = 1000; let from = 0, all = []; for (let i = 0; i < 60; i++) { const { data, error } = await make().range(from, from + page - 1); if (error) throw error; all = all.concat(data || []); if (!data || data.length < page) break; from += page } return all }
async function tryLoad(fn, target) { try { target.value = await fn() } catch (e) { /* table absente → KPI à — */ target.value = [] } }

async function charger() {
  chargement.value = true
  await Promise.all([
    tryLoad(() => pageAll(() => supabase.from('conditionnement').select('quantite_conditionnee, date_conditionnement, ordres_fabrication(produits(pcsu, unites_par_boite))').eq('actif', true)), cond),
    tryLoad(() => pageAll(() => supabase.from('ordres_fabrication').select('date_fin_fabrication, numero_lot, ddl_verifie, ddl_verificateur, produits(taille_lot)').eq('actif', true).not('date_fin_fabrication', 'is', null).gte('date_fin_fabrication', Y + '-01-01').lt('date_fin_fabrication', (Y + 1) + '-01-01')), ofab),
    tryLoad(() => pageAll(() => supabase.from('plan_production').select('annee, mois, quantite_planifiee').eq('annee', Y)), plan),
    tryLoad(async () => { const r = await supabase.from('superviseurs').select('nom, perimetre, disponible'); if (r.error) throw r.error; return r.data || [] }, sups),
    tryLoad(() => pageAll(() => supabase.from('trs_postes').select('*').eq('actif', true).gte('date', new Date(Y, now.getMonth() - 2, 1).toISOString().slice(0, 10))), postes),
    tryLoad(async () => await getCadences(), cadences),
  ])
  chargement.value = false
}
onMounted(charger)
onUnmounted(() => { document.removeEventListener('fullscreenchange', onFsChange); document.removeEventListener('webkitfullscreenchange', onFsChange) })

// ---- Plein écran ----
const root = ref(null); const isFs = ref(false)
function toggleFs() { const el = root.value; if (!el) return; if (!document.fullscreenElement && !document.webkitFullscreenElement) { (el.requestFullscreen || el.webkitRequestFullscreen || (() => {})).call(el) } else { (document.exitFullscreen || document.webkitExitFullscreen || (() => {})).call(document) } }
function onFsChange() { isFs.value = (document.fullscreenElement || document.webkitFullscreenElement) === root.value }
onMounted(() => { document.addEventListener('fullscreenchange', onFsChange); document.addEventListener('webkitfullscreenchange', onFsChange) })

// ---- Helpers ----
const num = v => Number(v) || 0
const moisDe = d => d ? (new Date(d).getMonth() + 1) : 0
const anneeDe = d => d ? (new Date(d).getFullYear()) : 0
const fmtInt = n => (n == null ? '—' : Math.round(n).toLocaleString('fr-FR'))
const pct = x => (x == null ? '—' : Math.round(x * 100) + ' %')
function fmtCA(n) { if (n == null) return '—'; if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.', ',') + ' M'; if (n >= 1e4) return Math.round(n / 1e3) + ' k'; return Math.round(n).toLocaleString('fr-FR') }
const court = s => { s = String(s || ''); return s.length > 20 ? s.slice(0, 19) + '…' : s }

// ---- KPIs ----
const prodDe = c => (c.ordres_fabrication && c.ordres_fabrication.produits) ? c.ordres_fabrication.produits : null
function boitesRec(c) { const p = prodDe(c); const upb = p ? num(p.unites_par_boite) : 0; if (!upb || c.quantite_conditionnee == null) return 0; return Math.floor(num(c.quantite_conditionnee) / upb) }
function caRec(c) { const p = prodDe(c); return boitesRec(c) * (p ? num(p.pcsu) : 0) }
const condMois = computed(() => cond.value.filter(c => moisDe(c.date_conditionnement) === Mo && anneeDe(c.date_conditionnement) === Y))
const boitesMois = computed(() => condMois.value.reduce((s, c) => s + boitesRec(c), 0))
const caMois = computed(() => condMois.value.reduce((s, c) => s + caRec(c), 0))

const ofabMois = computed(() => ofab.value.filter(o => moisDe(o.date_fin_fabrication) === Mo))
const lotsMois = computed(() => ofabMois.value.length)
const realMois = computed(() => ofabMois.value.reduce((s, o) => s + num(o.produits && o.produits.taille_lot), 0))
const planMois = computed(() => plan.value.filter(r => Number(r.mois) === Mo).reduce((s, r) => s + num(r.quantite_planifiee), 0))
const absorption = computed(() => planMois.value > 0 ? realMois.value / planMois.value : null)

const enAttente = computed(() => ofab.value.filter(o => o.date_fin_fabrication && o.ddl_verifie !== true).length)

const topVerif = computed(() => {
  const verif = {}
  for (const o of ofab.value) { if (o.ddl_verifie === true) { const v = (o.ddl_verificateur || '').trim(); if (v) verif[v] = (verif[v] || 0) + 1 } }
  const dispo = new Set(sups.value.filter(s => s.disponible !== false).map(s => (s.nom || '').trim()))
  let best = null
  for (const nom in verif) { if (dispo.size && !dispo.has(nom)) continue; if (!best || verif[nom] > best.n) best = { nom, n: verif[nom] } }
  if (!best) { for (const nom in verif) { if (!best || verif[nom] > best.n) best = { nom, n: verif[nom] } } }
  return best
})

const topEmp = computed(() => classementPersonnel({ postes: postes.value, cadences: cadences.value })[0] || null)

// ---- Cartes (positions fixes dans le viewBox) ----
const VB = { w: 1600, h: 840, cx: 800, cy: 380 }
const HUBS = [
  { key: 'prod', x: 800, y: 232, c: '#2dd4bf', label: 'PRODUCTION' },
  { key: 'qual', x: 980, y: 470, c: '#a78bfa', label: 'QUALITÉ' },
  { key: 'pers', x: 620, y: 470, c: '#f59e0b', label: 'PERSONNEL' },
]
const hubByKey = k => HUBS.find(h => h.key === k)
const cards = computed(() => [
  { x: 800, y: 112, hub: 'prod', c: '#2dd4bf', big: pct(absorption.value), lab: 'ABSORPTION PDP', sub: absorption.value == null ? 'plan non renseigné' : `réalisé ${fmtInt(realMois.value)} / plan ${fmtInt(planMois.value)}` },
  { x: 1255, y: 356, hub: 'qual', c: '#a78bfa', big: String(enAttente.value), lab: 'DOSSIERS EN ATTENTE', sub: 'de vérification' },
  { x: 1185, y: 652, hub: 'qual', c: '#a78bfa', big: topVerif.value ? court(topVerif.value.nom) : '—', small: true, lab: 'TOP VÉRIFICATEUR', sub: topVerif.value ? `${topVerif.value.n} dossiers vérifiés ✓` : 'aucune donnée' },
  { x: 388, y: 584, hub: 'pers', c: '#f59e0b', big: topEmp.value ? court(topEmp.value.nom) : '—', small: true, lab: 'TOP EMPLOYÉ', sub: topEmp.value ? `TRS technique ${Math.round((topEmp.value.score || 0) * 100)} %` : 'aucune donnée' },
])
const lignes = computed(() => {
  const out = []
  for (const h of HUBS) out.push({ x1: VB.cx, y1: VB.cy, x2: h.x, y2: h.y, c: h.c, o: .5, w: 1.8 })
  for (const c of cards.value) { const h = hubByKey(c.hub); out.push({ x1: h.x, y1: h.y, x2: c.x, y2: c.y, c: h.c, o: .3, w: 1.2 }) }
  return out
})

// Décor (étoiles + cœur) — semis déterministe
function mkRnd(seed) { let s = seed; return () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff } }
const stars = computed(() => { const r = mkRnd(2026); const o = []; for (let i = 0; i < 150; i++) o.push({ x: r() * VB.w, y: r() * VB.h, r: r() * 1.6 + .3, o: r() * .5 + .1 }); return o })
const coreDots = computed(() => { const r = mkRnd(7); const o = []; for (let i = 0; i < 80; i++) { const a = r() * 6.28, R = r() * 50; o.push({ x: VB.cx + Math.cos(a) * R, y: VB.cy + Math.sin(a) * R * .9, r: r() * 1.5 + .6, o: r() * .7 + .3 }) } return o })
</script>

<template>
  <div class="ve" ref="root" :class="{ fs: isFs }">
    <div class="ve-top">
      <div class="ve-ey">PRODTRACK · DIRECTION</div>
      <div class="ve-ti">Tableau de bord — Vue d'ensemble <span class="ve-mois">{{ MOIS[Mo - 1] }} {{ Y }}</span></div>
    </div>
    <button class="ve-fs" @click="toggleFs" :title="isFs ? 'Quitter le plein écran' : 'Afficher en plein écran'"><span class="ve-fs-ic">{{ isFs ? '✕' : '⛶' }}</span>{{ isFs ? 'Quitter' : 'Plein écran' }}</button>

    <div class="ve-stage">
      <svg :viewBox="`0 0 ${VB.w} ${VB.h}`" class="ve-svg" preserveAspectRatio="xMidYMid meet">
        <defs>
          <filter id="veGlow" x="-120%" y="-120%" width="340%" height="340%"><feGaussianBlur stdDeviation="6" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
          <radialGradient id="veBg" cx="50%" cy="44%" r="80%"><stop offset="0%" stop-color="#101d33" /><stop offset="60%" stop-color="#091223" /><stop offset="100%" stop-color="#05080f" /></radialGradient>
        </defs>
        <rect :width="VB.w" :height="VB.h" fill="url(#veBg)" />
        <circle v-for="(s, i) in stars" :key="'s' + i" :cx="s.x" :cy="s.y" :r="s.r" fill="#d4e4ff" :opacity="s.o" />
        <line v-for="(l, i) in lignes" :key="'l' + i" :x1="l.x1" :y1="l.y1" :x2="l.x2" :y2="l.y2" :stroke="l.c" :stroke-opacity="l.o" :stroke-width="l.w" />
        <!-- cœur -->
        <circle :cx="VB.cx" :cy="VB.cy" r="58" fill="#8fb4ff" opacity=".10" filter="url(#veGlow)" />
        <circle v-for="(c, i) in coreDots" :key="'c' + i" :cx="c.x" :cy="c.y" :r="c.r" fill="#eaf1ff" :opacity="c.o" />
        <text :x="VB.cx" :y="VB.cy + 3" text-anchor="middle" fill="#cdd9f2" font-size="13" font-weight="800" letter-spacing="3">{{ MOIS[Mo - 1].toUpperCase() }} {{ Y }}</text>
        <!-- pôles -->
        <g v-for="h in HUBS" :key="h.key">
          <circle :cx="h.x" :cy="h.y" r="26" fill="#0a0f1a" :stroke="h.c" stroke-width="2" filter="url(#veGlow)" />
          <circle :cx="h.x" :cy="h.y - 3" r="4.4" :fill="h.c" />
          <path :d="`M${h.x - 7.5} ${h.y + 7}c1.4-3.6 4.2-5 7.5-5s5.9 1.4 7.5 5`" :fill="h.c" />
          <text :x="h.x" :y="h.y + 44" text-anchor="middle" :fill="h.c" font-size="14" font-weight="800" letter-spacing="2">{{ h.label }}</text>
        </g>
        <!-- cartes indicateurs -->
        <g v-for="(c, i) in cards" :key="'card' + i">
          <rect :x="c.x - 118" :y="c.y - 52" width="236" height="104" rx="20" :fill="c.c" opacity="0.14" filter="url(#veGlow)" />
          <rect :x="c.x - 112" :y="c.y - 46" width="224" height="92" rx="16" fill="#0b1524" opacity="0.96" :stroke="c.c" stroke-width="1.5" />
          <text :x="c.x" :y="c.small ? c.y - 8 : c.y - 1" text-anchor="middle" :fill="c.c" :font-size="c.small ? 20 : 40" font-weight="800" :font-family="c.small ? 'system-ui' : 'ui-monospace, Consolas, monospace'">{{ c.big }}</text>
          <text :x="c.x" :y="c.y + 20" text-anchor="middle" fill="#8fa3c4" font-size="12" font-weight="800" letter-spacing="1.3">{{ c.lab }}</text>
          <text :x="c.x" :y="c.y + 38" text-anchor="middle" fill="#b9c6de" font-size="13">{{ c.sub }}</text>
        </g>
      </svg>
      <div v-if="chargement" class="ve-load">Chargement de la vue d'ensemble…</div>
    </div>

    <div class="ve-foot">
      <span class="ve-rl">RÉALISATION<br>{{ MOIS[Mo - 1].toUpperCase() }}</span>
      <div class="ve-ct"><div class="ve-cl">LOTS FABRIQUÉS</div><div class="ve-cv" style="color:#2dd4bf">{{ fmtInt(lotsMois) }}</div></div>
      <div class="ve-ct"><div class="ve-cl">BOÎTES PRODUITES</div><div class="ve-cv" style="color:#60a5fa">{{ fmtInt(boitesMois) }}</div></div>
      <div class="ve-ct"><div class="ve-cl">CHIFFRE D'AFFAIRES</div><div class="ve-cv" style="color:#f59e0b">{{ fmtCA(caMois) }}<span v-if="caMois != null" class="ve-da"> DA</span></div></div>
      <div class="ve-head"><div class="ve-h">VUE D'ENSEMBLE</div><div class="ve-s">Indicateurs clés du mois · plein écran pour la salle</div></div>
    </div>
  </div>
</template>

<style scoped>
.ve { position: relative; background: #05080f; border: 1px solid #16233c; border-radius: 16px; overflow: hidden; color: #e9eefc; margin: 4px; }
.ve-top { position: absolute; top: 20px; left: 26px; z-index: 4; pointer-events: none; }
.ve-ey { font-size: 11px; letter-spacing: .3em; color: #6c86b4; font-weight: 700; }
.ve-ti { font-size: clamp(18px, 2.2vw, 28px); font-weight: 900; margin-top: 5px; }
.ve-mois { color: #7fd8c8; font-weight: 700; font-size: .62em; margin-left: 6px; }
.ve-fs { position: absolute; top: 16px; right: 16px; z-index: 5; display: inline-flex; align-items: center; gap: 7px; background: rgba(16,33,58,.8); border: 1px solid #27406a; color: #bcd0ef; font-size: 12px; font-weight: 700; padding: 7px 12px; border-radius: 10px; cursor: pointer; -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px); }
.ve-fs:hover { background: rgba(26,48,78,.95); color: #fff; }
.ve-fs-ic { font-size: 14px; }
.ve-stage { position: relative; }
.ve-svg { display: block; width: 100%; height: auto; }
.ve-load { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #93a4c4; font-weight: 600; }
.ve-foot { display: flex; align-items: flex-end; gap: 20px; flex-wrap: wrap; padding: 0 28px 22px; margin-top: -14px; position: relative; z-index: 4; }
.ve-rl { font-size: 11px; letter-spacing: .2em; color: #6c86b4; font-weight: 800; align-self: flex-end; padding-bottom: 8px; line-height: 1.3; }
.ve-ct { background: linear-gradient(180deg, #11213a, #0a1322); border: 1px solid #1f3251; border-radius: 13px; padding: 11px 18px; min-width: 150px; }
.ve-cl { font-size: 10px; letter-spacing: .2em; color: #6c86b4; font-weight: 700; }
.ve-cv { font-family: ui-monospace, "Consolas", monospace; font-weight: 800; font-size: 36px; line-height: 1; margin-top: 7px; letter-spacing: .04em; text-shadow: 0 0 16px currentColor; }
.ve-da { font-size: 16px; }
.ve-head { margin-left: auto; text-align: right; }
.ve-h { font-size: clamp(20px, 2.6vw, 32px); font-weight: 900; line-height: 1; }
.ve-s { font-size: 12px; color: #8294b4; margin-top: 7px; }
/* Plein écran : remplir l'écran */
.ve:fullscreen, .ve.fs { display: flex; flex-direction: column; width: 100vw; height: 100vh; border-radius: 0; margin: 0; }
.ve:fullscreen .ve-stage, .ve.fs .ve-stage { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; }
.ve:fullscreen .ve-svg, .ve.fs .ve-svg { width: 100%; height: 100%; }
@media (max-width: 720px) { .ve-head { margin-left: 0; text-align: left; } }
</style>
