<script setup>
import { ref, reactive, computed, inject, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'
import { MODULES } from '../navigation.js'
import { NIVEAUX, defautNiveau, clefNiveau, chargerAcces, invaliderAcces } from '../acces'

const role = inject('role', ref(null))
const estAdmin = computed(() => (role && role.value) === 'admin')

// Le module de configuration (Référentiels, Cadences, Habilitations, Accès)
// reste réservé à l'admin par principe : il n'est pas réglable ici.
const modules = MODULES.filter(m => !m.admin)
const choix = reactive({})      // chemin -> niveau choisi
const original = reactive({})   // chemin -> niveau chargé
const chargement = ref(true), enreg = ref(false), erreur = ref(''), message = ref('')

async function charger() {
  chargement.value = true; erreur.value = ''
  let rows = []
  try {
    const r = await supabase.from('acces_pages').select('page_path, niveau_min').eq('actif', true)
    if (r.error) throw r.error
    rows = r.data || []
  } catch (e) {
    erreur.value = "Table acces_pages introuvable — exécute la migration 027 dans Supabase. En attendant, les niveaux par défaut s'appliquent et l'enregistrement échouera."
  }
  const m = {}; for (const x of rows) m[x.page_path] = clefNiveau(x.niveau_min)
  for (const g of modules) for (const l of g.links) { const v = m[l[0]] || defautNiveau(l[0]); choix[l[0]] = v; original[l[0]] = v }
  chargement.value = false
}
onMounted(charger)

function setModule(g, niveau) { if (niveau) for (const l of g.links) choix[l[0]] = niveau }
const nbModifs = computed(() => { let n = 0; for (const g of modules) for (const l of g.links) if (choix[l[0]] !== original[l[0]]) n++; return n })
const niveauMeta = (k) => NIVEAUX.find(n => n.key === clefNiveau(k)) || { label: k, c: '#64748b' }

async function enregistrer() {
  enreg.value = true; erreur.value = ''; message.value = ''
  const rows = []
  for (const g of modules) for (const l of g.links) if (choix[l[0]] !== original[l[0]]) rows.push({ page_path: l[0], niveau_min: choix[l[0]], actif: true, updated_at: new Date().toISOString() })
  if (!rows.length) { enreg.value = false; message.value = 'Aucune modification à enregistrer.'; return }
  const r = await supabase.from('acces_pages').upsert(rows, { onConflict: 'page_path' })
  enreg.value = false
  if (r.error) { erreur.value = 'Enregistrement impossible : ' + r.error.message; return }
  for (const row of rows) original[row.page_path] = row.niveau_min
  message.value = rows.length + ' page(s) mise(s) à jour.'
  invaliderAcces(); chargerAcces(true)
}
</script>

<template>
  <div class="acc-page">
    <PageHeader title="Accès & niveaux" tone="slate" subtitle="Niveau minimum requis pour accéder à chaque page. Un niveau supérieur hérite des accès des niveaux inférieurs." />

    <div v-if="!estAdmin" class="lock">🔒 Accès réservé aux administrateurs.</div>

    <template v-else>
      <section class="legend">
        <span v-for="n in NIVEAUX" :key="n.key" class="leg"><span class="dot" :style="{ background: n.c }"></span>{{ n.label }}<b class="rang">niv. {{ n.rang }}</b></span>
      </section>
      <p class="note">Les pages d'administration (Référentiels, Cadences, Habilitations, Accès) restent réservées à l'admin et ne sont pas listées ici. L'attribution des niveaux aux comptes se fait dans <b>Habilitations</b>.</p>

      <div class="bar">
        <div class="bar-l"><span v-if="nbModifs" class="modif">{{ nbModifs }} modification(s) non enregistrée(s)</span></div>
        <button class="btn primary" :disabled="enreg || !nbModifs" @click="enregistrer">{{ enreg ? 'Enregistrement…' : 'Enregistrer' }}</button>
      </div>
      <p v-if="erreur" class="alert">{{ erreur }}</p>
      <p v-if="message" class="ok">{{ message }}</p>
      <p v-if="chargement" class="muted">Chargement…</p>

      <section v-for="g in modules" v-show="!chargement" :key="g.key" class="mod" :style="{ '--c': g.c }">
        <div class="mod-head">
          <span class="mod-name"><span class="mod-dot" :style="{ background: g.c }"></span>{{ g.label }}</span>
          <label class="mod-all">Tout le module →
            <select @change="setModule(g, $event.target.value); $event.target.value = ''">
              <option value="">—</option>
              <option v-for="n in NIVEAUX" :key="n.key" :value="n.key">{{ n.label }}</option>
            </select>
          </label>
        </div>
        <div class="rows">
          <div v-for="l in g.links" :key="l[0]" class="row" :class="{ chg: choix[l[0]] !== original[l[0]] }">
            <span class="pg">{{ l[1] }}<span class="pg-path">{{ l[0] }}</span></span>
            <div class="pick">
              <span class="pick-dot" :style="{ background: niveauMeta(choix[l[0]]).c }"></span>
              <select v-model="choix[l[0]]">
                <option v-for="n in NIVEAUX" :key="n.key" :value="n.key">{{ n.label }}</option>
              </select>
            </div>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.acc-page { color: #1b2733; padding: 2px; }
.lock { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px; text-align: center; color: #475569; }
.legend { display: flex; flex-wrap: wrap; gap: 10px 18px; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px 16px; margin-bottom: 10px; }
.leg { font-size: 12.5px; color: #475569; font-weight: 600; display: inline-flex; align-items: center; gap: 7px; }
.dot { width: 11px; height: 11px; border-radius: 50%; display: inline-block; }
.rang { font-weight: 700; color: #94a3b8; font-size: 11px; }
.note { font-size: 12.5px; color: #64748b; margin: 0 0 14px; line-height: 1.5; }
.bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; position: sticky; top: 0; z-index: 5; background: #f6f8fa; padding: 6px 0; margin-bottom: 8px; }
.modif { font-size: 12.5px; font-weight: 700; color: #b45309; background: #fef3c7; padding: 5px 11px; border-radius: 999px; }
.btn { border: 1px solid #cbd5e1; background: #fff; font: inherit; font-weight: 700; font-size: 13px; padding: 8px 15px; border-radius: 9px; cursor: pointer; }
.btn.primary { background: #0f766e; border-color: #0f766e; color: #fff; }
.btn.primary:disabled { opacity: .5; cursor: default; }
.alert { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; padding: 10px 12px; border-radius: 8px; font-size: 13px; margin: 0 0 12px; }
.ok { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; padding: 10px 12px; border-radius: 8px; font-size: 13px; margin: 0 0 12px; }
.muted { color: #94a3b8; font-size: 13px; padding: 10px 2px; }
.mod { background: #fff; border: 1px solid #e2e8f0; border-left: 3px solid var(--c); border-radius: 12px; padding: 12px 14px; margin-bottom: 12px; }
.mod-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 8px; }
.mod-name { font-size: 14px; font-weight: 800; color: #0f172a; display: inline-flex; align-items: center; gap: 8px; }
.mod-dot { width: 10px; height: 10px; border-radius: 3px; }
.mod-all { font-size: 12px; font-weight: 700; color: #64748b; display: inline-flex; align-items: center; gap: 6px; }
.mod-all select, .pick select { font: inherit; font-size: 13px; font-weight: 600; color: #1b2733; padding: 5px 8px; border: 1px solid #cbd5e1; border-radius: 7px; background: #fff; }
.rows { display: flex; flex-direction: column; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 7px 8px; border-radius: 7px; }
.row.chg { background: #fffbeb; }
.pg { font-size: 13.5px; font-weight: 600; color: #334155; display: flex; flex-direction: column; }
.pg-path { font-size: 11px; color: #94a3b8; font-weight: 500; font-variant-numeric: tabular-nums; }
.pick { display: inline-flex; align-items: center; gap: 8px; }
.pick-dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
@media (max-width: 600px) { .pg-path { display: none; } }
</style>
