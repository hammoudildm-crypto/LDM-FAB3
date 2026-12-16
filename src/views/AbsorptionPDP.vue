<script setup>
import { ref, computed } from 'vue'
import PageHeader from '../components/PageHeader.vue'
import TransformationPDP from './TransformationPDP.vue'
import ConditionnementPDP from './ConditionnementPDP.vue'

const now = new Date()
const moisSel = ref(now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0'))
const laboSel = ref('')
const flux = ref('transfo')          // transfo | cond
const sumT = ref(null)               // résumé remonté par la vue Transformation
const sumC = ref(null)               // résumé remonté par la vue Conditionnement

const moisOptions = computed(() => (sumT.value && sumT.value.moisOptions) || (sumC.value && sumC.value.moisOptions) || [])
const labos = computed(() => (sumT.value && sumT.value.labos) || (sumC.value && sumC.value.labos) || [])
const moisLabel = computed(() => { const o = moisOptions.value.find(x => x.v === moisSel.value); return o ? o.label : moisSel.value })
const anneeSel = computed(() => moisSel.value.slice(0, 4))

const clamp = (v) => Math.max(0, Math.min(100, Number(v) || 0))
const fr1 = (v) => (Number(v) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const fmtMDA = (v) => { const x = Number(v) || 0; return (x >= 0 ? '+' : '−') + (Math.abs(x) / 1e6).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' M DA' }
</script>

<template>
  <div class="ab">
    <PageHeader title="Suivi de l'absorption — Transformation & Conditionnement" tone="#475569"
      subtitle="Les deux absorptions sur une seule page : vue d'ensemble comparée, puis le détail de chaque flux par onglet." />

    <div class="ab-flt">
      <label class="ab-fl">Mois
        <select v-model="moisSel"><option v-for="o in moisOptions" :key="o.v" :value="o.v">{{ o.label }}</option></select>
      </label>
      <label class="ab-fl">Laboratoire
        <select v-model="laboSel"><option value="">Tous les laboratoires</option><option v-for="l in labos" :key="l" :value="l">{{ l }}</option></select>
      </label>
      <span class="ab-meth">Filtres partagés aux deux flux · le coût de production (propre à chaque flux) se règle dans son onglet.</span>
    </div>

    <!-- Vue d'ensemble comparée -->
    <div class="ab-ovlab">Vue d'ensemble — absorption comparée</div>
    <div class="ab-ov">
      <div class="ab-ocard tr">
        <div class="ab-oh"><span class="ab-ic">⚙</span><h3>Transformation</h3><span class="ab-sp"></span>
          <span v-if="sumT" class="ab-chip" :class="sumT.stMois.cls">{{ sumT.stMois.txt }}</span>
        </div>
        <template v-if="sumT">
          <div class="ab-orow">
            <div class="ab-m">
              <div class="ab-ml">Taux mensuel · {{ moisLabel }}</div>
              <div class="ab-mv">{{ fr1(sumT.tauxMois) }} %</div>
              <div class="ab-bar"><div class="ab-barf" :style="{ width: clamp(sumT.tauxMois) + '%' }"></div><div class="ab-barm" :style="{ left: clamp(sumT.cibleMois) + '%' }"></div></div>
              <div class="ab-cap">objectif à date {{ fr1(sumT.cibleMois) }} %</div>
            </div>
            <div class="ab-m">
              <div class="ab-ml">Taux annuel {{ anneeSel }}</div>
              <div class="ab-mv">{{ fr1(sumT.tauxAnnee) }} %</div>
              <div class="ab-bar"><div class="ab-barf" :style="{ width: clamp(sumT.tauxAnnee) + '%' }"></div><div class="ab-barm" :style="{ left: clamp(sumT.cibleAnnee) + '%' }"></div></div>
              <div class="ab-cap">objectif à date {{ fr1(sumT.cibleAnnee) }} %</div>
            </div>
          </div>
          <div class="ab-imp"><span class="l">Impact financier (mois)</span><span class="v" :class="sumT.impactMois < -0.5 ? 'neg' : 'pos'">{{ fmtMDA(sumT.impactMois) }}</span></div>
        </template>
        <div v-else class="ab-load">Chargement…</div>
      </div>

      <div class="ab-ocard co">
        <div class="ab-oh"><span class="ab-ic">📦</span><h3>Conditionnement</h3><span class="ab-sp"></span>
          <span v-if="sumC" class="ab-chip" :class="sumC.stMois.cls">{{ sumC.stMois.txt }}</span>
        </div>
        <template v-if="sumC">
          <div class="ab-orow">
            <div class="ab-m">
              <div class="ab-ml">Taux mensuel · {{ moisLabel }}</div>
              <div class="ab-mv">{{ fr1(sumC.tauxMois) }} %</div>
              <div class="ab-bar"><div class="ab-barf" :style="{ width: clamp(sumC.tauxMois) + '%' }"></div><div class="ab-barm" :style="{ left: clamp(sumC.cibleMois) + '%' }"></div></div>
              <div class="ab-cap">objectif à date {{ fr1(sumC.cibleMois) }} %</div>
            </div>
            <div class="ab-m">
              <div class="ab-ml">Taux annuel {{ anneeSel }}</div>
              <div class="ab-mv">{{ fr1(sumC.tauxAnnee) }} %</div>
              <div class="ab-bar"><div class="ab-barf" :style="{ width: clamp(sumC.tauxAnnee) + '%' }"></div><div class="ab-barm" :style="{ left: clamp(sumC.cibleAnnee) + '%' }"></div></div>
              <div class="ab-cap">objectif à date {{ fr1(sumC.cibleAnnee) }} %</div>
            </div>
          </div>
          <div class="ab-imp"><span class="l">Impact financier (mois)</span><span class="v" :class="sumC.impactMois < -0.5 ? 'neg' : 'pos'">{{ fmtMDA(sumC.impactMois) }}</span></div>
        </template>
        <div v-else class="ab-load">Chargement…</div>
      </div>
    </div>

    <!-- Onglets détail -->
    <div class="ab-tabs">
      <button class="ab-tab tr" :class="{ on: flux === 'transfo' }" @click="flux = 'transfo'"><span class="ic">⚙</span>Détail Transformation</button>
      <button class="ab-tab co" :class="{ on: flux === 'cond' }" @click="flux = 'cond'"><span class="ic">📦</span>Détail Conditionnement</button>
    </div>
    <div class="ab-detail">
      <div v-show="flux === 'transfo'"><TransformationPDP embedded :mois-prop="moisSel" :labo-prop="laboSel" @summary="sumT = $event" /></div>
      <div v-show="flux === 'cond'"><ConditionnementPDP embedded :mois-prop="moisSel" :labo-prop="laboSel" @summary="sumC = $event" /></div>
    </div>
  </div>
</template>

<style scoped>
.ab { padding: 14px 20px 28px; }
.ab-flt { display: flex; gap: 16px; align-items: flex-end; flex-wrap: wrap; background: #fff; border: 1px solid #e2e8f0; border-radius: 13px; padding: 12px 15px; margin-bottom: 14px; }
.ab-fl { display: flex; flex-direction: column; gap: 4px; font-size: 11px; font-weight: 700; color: #475569; }
.ab-fl select { border: 1px solid #e2e8f0; border-radius: 8px; padding: 7px 10px; font-size: 13px; min-width: 190px; background: #f8fafc; color: #334155; }
.ab-meth { margin-left: auto; font-size: 11px; color: #94a3b8; align-self: center; max-width: 320px; text-align: right; }

.ab-ovlab { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: .05em; color: #94a3b8; margin-bottom: 9px; }
.ab-ov { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 16px; }
.ab-ocard { background: #fff; border: 1px solid #e2e8f0; border-radius: 15px; padding: 15px 17px; border-top: 4px solid; min-height: 150px; }
.ab-ocard.tr { border-top-color: #d97706; }
.ab-ocard.co { border-top-color: #0891b2; }
.ab-oh { display: flex; align-items: center; gap: 10px; margin-bottom: 13px; }
.ab-ic { width: 30px; height: 30px; border-radius: 9px; display: flex; align-items: center; justify-content: center; font-size: 16px; color: #fff; }
.ab-ocard.tr .ab-ic { background: #d97706; }
.ab-ocard.co .ab-ic { background: #0891b2; }
.ab-oh h3 { font-size: 15px; font-weight: 800; color: #0f172a; }
.ab-sp { flex: 1; }
.ab-chip { font-size: 10.5px; font-weight: 700; padding: 3px 10px; border-radius: 20px; white-space: nowrap; }
.ab-chip.retard { background: #fee2e2; color: #b91c1c; }
.ab-chip.ok { background: #dcfce7; color: #15803d; }
.ab-orow { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.ab-ml { font-size: 10.5px; color: #64748b; font-weight: 600; }
.ab-mv { font-size: 26px; font-weight: 850; color: #0f172a; line-height: 1; margin: 4px 0 7px; font-variant-numeric: tabular-nums; }
.ab-bar { height: 9px; border-radius: 5px; background: #eef2f6; position: relative; }
.ab-barf { height: 100%; border-radius: 5px; }
.ab-ocard.tr .ab-barf { background: #f59e0b; }
.ab-ocard.co .ab-barf { background: #06b6d4; }
.ab-barm { position: absolute; top: -3px; width: 2px; height: 15px; background: #0f172a; border-radius: 2px; }
.ab-cap { font-size: 10px; color: #94a3b8; margin-top: 5px; }
.ab-imp { margin-top: 13px; padding-top: 11px; border-top: 1px dashed #e2e8f0; display: flex; justify-content: space-between; align-items: center; font-size: 12.5px; }
.ab-imp .l { color: #64748b; font-weight: 600; }
.ab-imp .v { font-weight: 800; font-variant-numeric: tabular-nums; }
.ab-imp .v.neg { color: #dc2626; }
.ab-imp .v.pos { color: #16a34a; }
.ab-load { color: #94a3b8; font-size: 13px; padding: 20px 2px; }

.ab-tabs { display: flex; gap: 4px; border-bottom: 2px solid #e2e8f0; }
.ab-tab { display: flex; align-items: center; gap: 7px; padding: 11px 18px; font-size: 13.5px; font-weight: 750; color: #64748b; background: none; border: none; border-bottom: 3px solid transparent; margin-bottom: -2px; cursor: pointer; white-space: nowrap; }
.ab-tab .ic { font-size: 14px; }
.ab-tab:hover { color: #334155; }
.ab-tab.tr.on { color: #b45309; border-bottom-color: #d97706; }
.ab-tab.co.on { color: #0e7490; border-bottom-color: #0891b2; }
.ab-detail { padding-top: 4px; }
/* La vue intégrée garde ses propres styles ; on neutralise seulement son padding externe. */
.ab-detail :deep(.tr) { padding: 10px 0 0; }
@media (max-width: 900px) { .ab-ov { grid-template-columns: 1fr; } .ab-orow { grid-template-columns: 1fr 1fr; } }
</style>
