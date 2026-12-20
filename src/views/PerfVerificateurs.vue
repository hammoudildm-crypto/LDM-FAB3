<script setup>
import { ref, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import ConstellationPerf from '../components/ConstellationPerf.vue'

const superviseurs = ref([])
const ordres = ref([])
const chargement = ref(true)
const tableManquante = ref(false)
const msg = ref('')

const PALETTE = ['#2dd4bf', '#a78bfa', '#f59e0b', '#60a5fa', '#f472b6', '#34d399', '#fbbf24', '#818cf8']
const MOTS = ['ZÉRO', 'UN', 'DEUX', 'TROIS', 'QUATRE', 'CINQ', 'SIX', 'SEPT', 'HUIT', 'NEUF', 'DIX', 'ONZE', 'DOUZE', 'TREIZE', 'QUATORZE', 'QUINZE', 'SEIZE', 'DIX-SEPT', 'DIX-HUIT', 'DIX-NEUF', 'VINGT']
const motNombre = n => (n >= 0 && n <= 20) ? MOTS[n] : String(n)

async function pageAll(build) {
  const out = []; let from = 0; const step = 1000
  for (let i = 0; i < 60; i++) {
    const { data, error } = await build().range(from, from + step - 1)
    if (error) throw error
    out.push(...(data || []))
    if (!data || data.length < step) break
    from += step
  }
  return out
}

async function charger() {
  chargement.value = true; tableManquante.value = false; msg.value = ''
  try {
    const rs = await supabase.from('superviseurs').select('nom, perimetre, disponible').order('nom')
    if (rs.error) throw rs.error
    superviseurs.value = rs.data || []
    ordres.value = await pageAll(() => supabase.from('ordres_fabrication').select('ddl_verificateur, ddl_verifie'))
  } catch (e) {
    const m = (e && e.message) || String(e)
    if (/relation|does not exist|schema cache|not find|column/i.test(m)) { tableManquante.value = true }
    else { msg.value = m }
  } finally { chargement.value = false }
}
onMounted(charger)

// Comptages par vérificateur
const stats = computed(() => {
  const verif = {}, attente = {}
  for (const o of ordres.value) {
    const v = (o.ddl_verificateur || '').trim(); if (!v) continue
    if (o.ddl_verifie === true) verif[v] = (verif[v] || 0) + 1
    else attente[v] = (attente[v] || 0) + 1
  }
  return { verif, attente }
})

// Couleur stable par périmètre
const perimetres = computed(() => {
  const set = [...new Set(superviseurs.value.map(s => (s.perimetre || '').trim() || 'Sans périmètre'))]
  return set.sort((a, b) => a.localeCompare(b, 'fr'))
})
const groups = computed(() => perimetres.value.map((p, i) => ({ key: p, label: p, color: PALETTE[i % PALETTE.length] })))

const nodes = computed(() => superviseurs.value
  .filter(s => (s.nom || '').trim())
  .map(s => {
    const nom = s.nom.trim()
    const v = stats.value.verif[nom] || 0, a = stats.value.attente[nom] || 0
    return { label: nom, groupKey: (s.perimetre || '').trim() || 'Sans périmètre', value: v, sub: `${a} en attente · ${s.disponible === false ? 'indisponible' : 'disponible'}` }
  }))

const totalVerifies = computed(() => nodes.value.reduce((s, n) => s + n.value, 0))
const top = computed(() => nodes.value.slice().sort((a, b) => b.value - a.value)[0] || null)
const counters = computed(() => [
  { label: 'PÉRIMÈTRES', value: String(groups.value.length).padStart(2, '0'), color: '#60a5fa' },
  { label: 'VÉRIFICATEURS', value: String(nodes.value.length).padStart(2, '0'), color: '#2dd4bf' },
  { label: 'VÉRIFIÉS', value: String(totalVerifies.value), color: '#f59e0b' },
])
const headline = computed(() => `${motNombre(nodes.value.length)} VÉRIFICATEURS.`)
const topLabel = computed(() => top.value ? `${top.value.label} · ${top.value.value} ✓` : '')
</script>

<template>
  <div class="pv">
    <div v-if="chargement" class="pv-info">Chargement de la performance des vérificateurs…</div>
    <div v-else-if="tableManquante" class="pv-info warn">Table « superviseurs » ou « ordres_fabrication » introuvable. Lance les migrations puis recharge.</div>
    <div v-else-if="msg" class="pv-info warn">{{ msg }}</div>
    <div v-else-if="!nodes.length" class="pv-info">Aucun vérificateur à afficher.</div>
    <ConstellationPerf
      v-else
      eyebrow="PRODTRACK · QUALITÉ"
      title="Performance des vérificateurs"
      metric-label="dossiers vérifiés"
      :groups="groups"
      :nodes="nodes"
      :counters="counters"
      :headline="headline"
      :top-label="topLabel"
    />
  </div>
</template>

<style scoped>
.pv { padding: 2px; }
.pv-info { padding: 40px 20px; text-align: center; color: #64748b; font-weight: 600; }
.pv-info.warn { color: #b45309; }
</style>
