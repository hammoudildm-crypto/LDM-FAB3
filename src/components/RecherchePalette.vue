<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch, inject } from 'vue'
import { useRouter } from 'vue-router'
import { MODULES } from '../navigation.js'
import { getEquipements } from '../referentiels'
import { peutAcceder, chargerAcces } from '../acces'

const router = useRouter()
const role = inject('role', null)
// Touche modificatrice selon le système : Ctrl (Windows/Linux) ou ⌘ (Mac).
const toucheMod = (typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '')) ? '⌘' : 'Ctrl'
const ouvert = ref(false)
const q = ref('')
const sel = ref(0)
const champ = ref(null)
const liste = ref(null)
const equipements = ref([])

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
// Toutes les pages accessibles au niveau de l'utilisateur, à plat.
const pages = computed(() => MODULES.flatMap(m => m.links.map(l => ({ type: 'page', key: 'p' + l[0], path: l[0], label: l[1], groupe: m.label, c: m.c })))
  .filter(p => peutAcceder(p.path, role && role.value)))

async function ouvrir() {
  ouvert.value = true; q.value = ''; sel.value = 0
  chargerAcces()
  await nextTick(); if (champ.value) champ.value.focus()
  if (!equipements.value.length) { try { equipements.value = await getEquipements() } catch (e) { /* ignore */ } }
}
function fermer() { ouvert.value = false }

const resultats = computed(() => {
  const term = norm(q.value.trim())
  const eqItems = equipements.value.map(e => ({ type: 'equip', key: 'e' + e.id, id: e.id, label: (e.code || '') + (e.nom ? ' — ' + e.nom : ''), groupe: 'Équipement', c: '#0891b2' }))
  if (!term) return pages.value.slice(0, 8)
  const all = [...pages.value, ...eqItems]
  const starts = [], contains = []
  for (const it of all) {
    const l = norm(it.label)
    if (l.startsWith(term)) starts.push(it)
    else if (l.includes(term) || norm(it.groupe).includes(term)) contains.push(it)
  }
  return [...starts, ...contains].slice(0, 40)
})
watch(q, () => { sel.value = 0 })

function choisir(it) {
  fermer()
  if (it.type === 'equip') router.push({ path: '/fiche-equipement', query: { id: it.id } })
  else if (router.currentRoute.value.path !== it.path) router.push(it.path)
}
function onKeydownGlobal(e) {
  if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); ouvert.value ? fermer() : ouvrir() }
  else if (e.key === 'Escape' && ouvert.value) fermer()
}
function onKeyNav(e) {
  const n = resultats.value.length; if (!n) return
  if (e.key === 'ArrowDown') { e.preventDefault(); sel.value = (sel.value + 1) % n; scrollSel() }
  else if (e.key === 'ArrowUp') { e.preventDefault(); sel.value = (sel.value - 1 + n) % n; scrollSel() }
  else if (e.key === 'Enter') { e.preventDefault(); const it = resultats.value[sel.value]; if (it) choisir(it) }
}
async function scrollSel() { await nextTick(); const el = liste.value && liste.value.children[sel.value]; if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }) }

onMounted(() => window.addEventListener('keydown', onKeydownGlobal))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydownGlobal))
defineExpose({ ouvrir })
</script>

<template>
  <teleport to="body">
    <div v-if="ouvert" class="pal-overlay" @click.self="fermer">
      <div class="pal" role="dialog" aria-label="Recherche">
        <div class="pal-in">
          <svg class="pal-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input ref="champ" v-model="q" @keydown="onKeyNav" type="text" placeholder="Rechercher une page, un équipement…" autocomplete="off" spellcheck="false" />
          <kbd class="pal-esc">Esc</kbd>
        </div>
        <ul ref="liste" class="pal-list">
          <li v-for="(it, i) in resultats" :key="it.key" class="pal-item" :class="{ on: i === sel }" @click="choisir(it)" @mousemove="sel = i">
            <span class="pal-dot" :style="{ background: it.c }"></span>
            <span class="pal-lbl">{{ it.label }}</span>
            <span class="pal-grp">{{ it.groupe }}</span>
          </li>
          <li v-if="!resultats.length" class="pal-vide">Aucun résultat pour « {{ q }} ».</li>
        </ul>
        <div class="pal-foot"><span><kbd>↑</kbd><kbd>↓</kbd> naviguer</span><span><kbd>↵</kbd> ouvrir</span><span><kbd>{{ toucheMod }}</kbd><kbd>K</kbd> ouvrir/fermer</span></div>
      </div>
    </div>
  </teleport>
</template>

<style scoped>
.pal-overlay { position: fixed; inset: 0; background: rgba(15,23,42,.45); backdrop-filter: blur(2px); z-index: 9999; display: flex; align-items: flex-start; justify-content: center; padding-top: 12vh; }
.pal { width: min(620px, 92vw); background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; box-shadow: 0 24px 60px rgba(15,23,42,.3); overflow: hidden; }
.pal-in { display: flex; align-items: center; gap: 11px; padding: 14px 16px; border-bottom: 1px solid #f1f5f9; }
.pal-ico { color: #94a3b8; flex-shrink: 0; }
.pal-in input { flex: 1; border: 0; outline: none; font: inherit; font-size: 16px; color: #0f172a; background: none; }
.pal-esc { font-size: 11px; color: #94a3b8; background: #f1f5f9; border-radius: 5px; padding: 2px 7px; font-weight: 700; }
.pal-list { list-style: none; margin: 0; padding: 6px; max-height: 52vh; overflow-y: auto; }
.pal-item { display: flex; align-items: center; gap: 11px; padding: 9px 11px; border-radius: 9px; cursor: pointer; }
.pal-item.on { background: #ecfeff; }
.pal-dot { width: 9px; height: 9px; border-radius: 3px; flex-shrink: 0; }
.pal-lbl { font-size: 14px; font-weight: 600; color: #0f172a; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pal-grp { font-size: 11.5px; color: #94a3b8; font-weight: 600; white-space: nowrap; }
.pal-vide { padding: 18px 12px; text-align: center; color: #94a3b8; font-size: 14px; }
.pal-foot { display: flex; gap: 16px; padding: 9px 16px; border-top: 1px solid #f1f5f9; background: #f8fafc; font-size: 11.5px; color: #94a3b8; }
.pal-foot kbd { font-size: 11px; background: #fff; border: 1px solid #e2e8f0; border-radius: 4px; padding: 1px 5px; margin: 0 1px; font-weight: 700; color: #64748b; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .pal { background: #0f172a; border-color: #1e293b; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .pal-in { border-color: #1e293b; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .pal-in input { color: #e2e8f0; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .pal-lbl { color: #e2e8f0; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .pal-item.on { background: #0e2a29; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .pal-foot { background: #0b1220; border-color: #1e293b; }
</style>
