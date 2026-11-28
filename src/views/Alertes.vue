<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import { getAlertes, invaliderAlertes, CATS } from '../alertes'

const router = useRouter()
const chargement = ref(true)
const alertes = ref([])

// La logique d'alertes est factorisée dans src/alertes.js, partagée avec la
// cloche de la barre du haut : une seule analyse par session (cache).
async function charger(force) {
  chargement.value = true
  alertes.value = await getAlertes(force)
  chargement.value = false
}
onMounted(() => charger(false))
function rafraichir() { invaliderAlertes(); charger(true) }

const fCat = ref(''), fSev = ref('')
const liste = computed(() => alertes.value.filter(a => (!fCat.value || a.cat === fCat.value) && (!fSev.value || a.sev === fSev.value)))
const kpi = computed(() => {
  const l = alertes.value, parCat = {}
  for (const a of l) parCat[a.cat] = (parCat[a.cat] || 0) + 1
  return { total: l.length, danger: l.filter(a => a.sev === 'danger').length, warn: l.filter(a => a.sev === 'warn').length, parCat }
})
const catsActives = computed(() => Object.keys(kpi.value.parCat).sort((a, b) => kpi.value.parCat[b] - kpi.value.parCat[a]))
function aller(a) { router.push(a.path) }
</script>

<template>
  <div class="al">
    <PageHeader title="Centre d'alertes" tone="rose" subtitle="Toutes les alertes du site regroupées : TRS, qualification, étalonnage, maintenance, nettoyage, stocks, documents, réclamations…" />
    <p v-if="chargement" class="muted">Analyse des alertes…</p>
    <template v-else>
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ kpi.total }}</div><div class="tile-l">Alertes au total</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: kpi.danger ? '#dc2626' : '#15803d' }">{{ kpi.danger }}</div><div class="tile-l">Critiques / en retard</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: kpi.warn ? '#b45309' : '#15803d' }">{{ kpi.warn }}</div><div class="tile-l">À surveiller</div></div>
      </div>

      <div v-if="catsActives.length" class="chips-cat">
        <button class="chip-cat" :class="{ on: !fCat }" @click="fCat = ''">Toutes <b>{{ kpi.total }}</b></button>
        <button v-for="c in catsActives" :key="c" class="chip-cat" :class="{ on: fCat === c }" @click="fCat = (fCat === c ? '' : c)"><span>{{ (CATS[c] || [])[1] }}</span>{{ (CATS[c] || [c])[0] }} <b>{{ kpi.parCat[c] }}</b></button>
      </div>

      <section class="card">
        <div class="sec-head">
          <button class="refresh" @click="rafraichir" title="Réanalyser les alertes">↻ Rafraîchir</button>
          <div class="seg"><button :class="{ on: !fSev }" @click="fSev = ''">Tout</button><button :class="{ on: fSev === 'danger' }" @click="fSev = 'danger'">Critiques</button><button :class="{ on: fSev === 'warn' }" @click="fSev = 'warn'">À surveiller</button></div>
        </div>
        <ul v-if="liste.length" class="al-list">
          <li v-for="(a, i) in liste" :key="i" class="al-row" :class="a.sev" @click="aller(a)">
            <span class="al-ico" :style="{ background: (CATS[a.cat] || [])[2] + '22', color: (CATS[a.cat] || [])[2] }">{{ (CATS[a.cat] || [])[1] }}</span>
            <div class="al-main"><div class="al-titre">{{ a.titre }}</div><div class="al-detail">{{ a.detail }}</div></div>
            <span class="al-cat">{{ (CATS[a.cat] || [a.cat])[0] }}</span>
            <span class="al-go">›</span>
          </li>
        </ul>
        <p v-else class="al-ok">✓ Aucune alerte {{ fCat || fSev ? 'pour ce filtre' : '' }} — tout est sous contrôle.</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.al { padding: 2px; }
.muted { color: #94a3b8; font-size: 14px; padding: 16px 2px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 16px; }
.tile { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; }
.tile-v { font-size: 26px; font-weight: 800; color: #0f172a; line-height: 1.05; font-variant-numeric: tabular-nums; }
.tile-l { font-size: 12.5px; color: #64748b; font-weight: 600; margin-top: 4px; }
.chips-cat { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
.chip-cat { border: 1px solid #e2e8f0; background: #fff; font: inherit; font-size: 12.5px; font-weight: 700; color: #475569; padding: 6px 12px; border-radius: 999px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
.chip-cat.on { background: #0f172a; color: #fff; border-color: #0f172a; }
.chip-cat b { font-weight: 800; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 14px 16px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.sec-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 10px; }
.refresh { border: 1px solid #e2e8f0; background: #fff; font: inherit; font-size: 12.5px; font-weight: 700; color: #475569; padding: 7px 13px; border-radius: 9px; cursor: pointer; }
.refresh:hover { background: #f8fafc; }
.seg { display: inline-flex; border: 1px solid #e2e8f0; border-radius: 9px; overflow: hidden; }
.seg button { border: 0; background: #fff; font: inherit; font-size: 12.5px; font-weight: 700; color: #64748b; padding: 7px 13px; cursor: pointer; }
.seg button.on { background: #be123c; color: #fff; }
.al-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 7px; }
.al-row { display: flex; align-items: center; gap: 12px; padding: 11px 13px; border-radius: 10px; cursor: pointer; border: 1px solid #e2e8f0; border-left-width: 3px; }
.al-row.danger { border-left-color: #dc2626; background: #fef2f2; }
.al-row.warn { border-left-color: #f59e0b; background: #fffbeb; }
.al-row:hover { filter: brightness(.98); }
.al-ico { width: 34px; height: 34px; border-radius: 9px; display: flex; align-items: center; justify-content: center; font-size: 16px; flex-shrink: 0; }
.al-main { flex: 1; min-width: 0; }
.al-titre { font-size: 14px; font-weight: 700; color: #0f172a; }
.al-detail { font-size: 12.5px; color: #64748b; font-weight: 500; margin-top: 1px; }
.al-cat { font-size: 11px; font-weight: 700; color: #94a3b8; white-space: nowrap; }
.al-go { color: #cbd5e1; font-size: 20px; font-weight: 700; }
.al-ok { font-size: 15px; color: #15803d; font-weight: 600; padding: 16px 4px; }
@media (max-width: 640px) { .al-cat { display: none; } }
</style>
