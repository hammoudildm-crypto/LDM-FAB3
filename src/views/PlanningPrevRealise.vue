<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'

/* ============================================================================
   Planning prévisionnel vs réalisé — par lot × phase
   - La RÉFÉRENCE (prévisionnel) est stockée dans planning_reference, figée au
     1er lot démarré : elle ne bouge plus (pas de recalcul selon l'avancement).
   - Le RÉALISÉ est lu en direct depuis suivi_phases (date_debut / date_phase /
     statut). Rien n'est dupliqué.
   - On mesure l'écart (retard / avance) par phase et par lot, + courbe en S.
   ========================================================================== */

// Gamme de fabrication (mêmes libellés que le suivi des phases)
const PHASES = ['Pesée', 'Granulation et Séchage', 'Mélange', 'Compression', 'Remplissage Gélules', 'Pelliculage', 'Conditionnement']
const COURT = { 'Pesée': 'Pesée', 'Granulation et Séchage': 'Gran./Séch.', 'Mélange': 'Mélange', 'Compression': 'Compression', 'Remplissage Gélules': 'Rempl. gél.', 'Pelliculage': 'Pelliculage', 'Livraison Vrac': 'Vrac', 'Conditionnement': 'Condition.' }
const DUREES_DEFAUT = { 'Pesée': 2, 'Granulation et Séchage': 10, 'Mélange': 3, 'Compression': 12, 'Remplissage Gélules': 12, 'Pelliculage': 10, 'Livraison Vrac': 2, 'Conditionnement': 16 }
const H = 3600000, J = 86400000

const lots = ref([])
const phases = ref([])          // suivi_phases (réalisé)
const refRows = ref([])         // planning_reference (prévisionnel figé)
const erreur = ref('')
const chargement = ref(true)
const tableManquante = ref(false)
const maintenant = ref(new Date())
const occupe = ref(false)

// Durées standard par phase (éditables, mémorisées)
const durees = ref((() => { try { return { ...DUREES_DEFAUT, ...(JSON.parse(localStorage.getItem('ppr_durees') || '{}')) } } catch (e) { return { ...DUREES_DEFAUT } } })())
const dureesOuvert = ref(false)
function enregistrerDurees() { try { localStorage.setItem('ppr_durees', JSON.stringify(durees.value)) } catch (e) {} ; dureesOuvert.value = false }

// Démarrages planifiés saisis à la main (par ordre_id), mémorisés avant gel
const departsManuels = ref((() => { try { return JSON.parse(localStorage.getItem('ppr_departs') || '{}') } catch (e) { return {} } })())
function majDepart(oid, val) { departsManuels.value = { ...departsManuels.value, [oid]: val }; try { localStorage.setItem('ppr_departs', JSON.stringify(departsManuels.value)) } catch (e) {} }

/* ---------- Semaine de production : samedi 22h00 → samedi 22h00 ---------- */
const refSem = ref(new Date())
function debutSemaineDe(d) {
  const x = new Date(d)
  const diff = (x.getDay() - 6 + 7) % 7      // jours depuis le dernier samedi
  x.setDate(x.getDate() - diff); x.setHours(22, 0, 0, 0)
  if (x.getTime() > d.getTime()) x.setTime(x.getTime() - 7 * J)  // avant sam 22h → semaine précédente
  return x
}
function isoSemaine(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const jour = t.getUTCDay() || 7
  t.setUTCDate(t.getUTCDate() + 4 - jour)
  const an = t.getUTCFullYear()
  const n = Math.ceil((((t - new Date(Date.UTC(an, 0, 1))) / J) + 1) / 7)
  return { an, n }
}
const fenetre = computed(() => {
  const debut = debutSemaineDe(refSem.value)
  const fin = new Date(debut.getTime() + 7 * J)
  const milieu = new Date(debut.getTime() + 2 * J)      // lundi, pour le n° de semaine
  const { an, n } = isoSemaine(milieu)
  return { debut, fin, key: `${an}-S${n}`, numero: n, annee: an }
})
const libelleSemaine = computed(() => {
  const f = fenetre.value, fd = (x) => x.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit' })
  return `Semaine ${f.numero} — ${fd(f.debut)} 22h → ${fd(f.fin)} 22h`
})
const estSemaineCour = computed(() => fenetre.value.key === (() => { const d = debutSemaineDe(new Date()); const m = new Date(d.getTime() + 2 * J); const { an, n } = isoSemaine(m); return `${an}-S${n}` })())
function changerSemaine(d) { refSem.value = new Date(refSem.value.getTime() + d * 7 * J) }
function semaineCour() { refSem.value = new Date() }

/* ---------- Chargement ---------- */
async function fetchAllPaged(make) {
  const size = 1000; let from = 0, all = []
  for (;;) { const r = await make().range(from, from + size - 1); if (r.error) return { error: r.error, data: all }; all = all.concat(r.data || []); if (!r.data || r.data.length < size) break; from += size }
  return { data: all }
}
const RE_ABSENTE = /relation|does not exist|schema cache|not find|could not find|column/i

async function charger() {
  chargement.value = true; erreur.value = ''; tableManquante.value = false
  try {
    const [ro, rp] = await Promise.all([
      fetchAllPaged(() => supabase.from('ordres_fabrication')
        .select('id, numero_lot, statut, date_lancement, date_fin_fabrication, quantite_theorique, produits(code_pf, designation, gamme)')),
      fetchAllPaged(() => supabase.from('suivi_phases')
        .select('ordre_id, phase, statut, date_debut, date_phase').eq('actif', true)),
    ])
    if (ro.error) throw ro.error
    lots.value = ro.data || []
    phases.value = rp.data || []
    const rr = await fetchAllPaged(() => supabase.from('planning_reference').select('*'))
    if (rr.error) { if (RE_ABSENTE.test(rr.error.message || '')) { tableManquante.value = true; refRows.value = [] } else throw rr.error }
    else refRows.value = rr.data || []
  } catch (e) {
    if (RE_ABSENTE.test(e.message || '')) tableManquante.value = true
    else erreur.value = e.message || String(e)
  } finally { chargement.value = false }
  // gel automatique au 1er lot démarré
  await gelAutomatique()
}

/* ---------- Réalisé (suivi_phases) par lot ---------- */
const reelByLot = computed(() => {
  const rang = (s) => s === 'Terminé' ? 3 : (s === 'En cours' ? 2 : 1)
  const m = {}
  for (const r of phases.value) {
    if (!m[r.ordre_id]) m[r.ordre_id] = {}
    const cur = m[r.ordre_id][r.phase]
    if (!cur || rang(r.statut) >= rang(cur.statut)) m[r.ordre_id][r.phase] = r
  }
  return m
})
function phaseReel(oid, ph) { return (reelByLot.value[oid] || {})[ph] || null }

/* ---------- Lots de la semaine ---------- */
const lotById = computed(() => { const m = {}; for (const l of lots.value) m[l.id] = l; return m })
function dansFenetre(t) { if (!t) return false; const x = new Date(t).getTime(); return x >= fenetre.value.debut.getTime() && x < fenetre.value.fin.getTime() }

const lotsSemaine = computed(() => {
  const ids = new Set()
  // lots lancés dans la fenêtre
  for (const l of lots.value) if (dansFenetre(l.date_lancement)) ids.add(l.id)
  // lots ayant une phase démarrée dans la fenêtre
  for (const p of phases.value) if (dansFenetre(p.date_debut)) ids.add(p.ordre_id)
  // lots présents dans la référence de la semaine
  for (const r of refSemaine.value) if (r.ordre_id) ids.add(r.ordre_id)
  return [...ids].map(id => lotById.value[id]).filter(Boolean)
    .sort((a, b) => String(a.numero_lot || '').localeCompare(String(b.numero_lot || '')))
})

/* ---------- Référence de la semaine courante ---------- */
const refSemaine = computed(() => refRows.value.filter(r => r.semaine === fenetre.value.key))
const refByLotPhase = computed(() => { const m = {}; for (const r of refSemaine.value) { (m[r.ordre_id] || (m[r.ordre_id] = {}))[r.phase] = r } return m })
const figee = computed(() => refSemaine.value.length > 0 && refSemaine.value.some(r => r.fige))
const figeLe = computed(() => { const r = refSemaine.value.find(r => r.fige && r.fige_le); return r ? new Date(r.fige_le) : null })
const aReference = computed(() => refSemaine.value.length > 0)

/* ---------- Route (phases) d'un lot ---------- */
function routeGamme(lot) {
  const g = String((lot.produits && lot.produits.gamme) || '').toLowerCase()
  const base = ['Pesée', 'Granulation et Séchage', 'Mélange']
  const mid = /g[ée]lule/.test(g) ? ['Remplissage Gélules'] : ['Compression', 'Pelliculage']
  return [...base, ...mid, 'Conditionnement']
}
function routeLot(lot) {
  const set = new Set(routeGamme(lot))
  for (const p of Object.keys(reelByLot.value[lot.id] || {})) set.add(p)
  return PHASES.filter(p => set.has(p))
}

/* ---------- Départ planifié d'un lot (seed) ---------- */
function departLot(lot, idx) {
  if (departsManuels.value[lot.id]) { const d = new Date(departsManuels.value[lot.id]); if (!isNaN(d)) return d }
  if (lot.date_lancement) { const d = new Date(lot.date_lancement); if (!isNaN(d)) return d }
  return new Date(fenetre.value.debut.getTime() + idx * 6 * H)   // étalement par défaut
}

/* ---------- Brouillon prévisionnel (seed en mémoire, avant écriture) ---------- */
function seedLot(lot, idx) {
  const route = routeLot(lot)
  let cur = departLot(lot, idx).getTime()
  return route.map((ph, i) => {
    const dur = (Number(durees.value[ph]) || DUREES_DEFAUT[ph] || 6) * H
    const debut = cur, fin = cur + dur; cur = fin
    return { phase: ph, ordre_phase: i, debut_prev: new Date(debut).toISOString(), fin_prev: new Date(fin).toISOString() }
  })
}

/* ---------- Lignes fusionnées prévu/réalisé pour l'affichage ---------- */
const lignes = computed(() => {
  const out = []
  lotsSemaine.value.forEach((lot, idx) => {
    const refL = refByLotPhase.value[lot.id] || {}
    const aRef = Object.keys(refL).length > 0
    const seed = aRef ? null : seedLot(lot, idx)
    const route = aRef ? PHASES.filter(p => refL[p]) : routeLot(lot)
    const phasesL = route.map((ph, i) => {
      const r = aRef ? refL[ph] : seed[i]
      const prev = r ? { debut: new Date(r.debut_prev), fin: new Date(r.fin_prev) } : null
      const sp = phaseReel(lot.id, ph)
      let reel = null
      if (sp) {
        const d = sp.date_debut ? new Date(sp.date_debut) : null
        const term = sp.statut === 'Terminé'
        const f = term ? new Date(sp.date_phase || sp.date_debut) : null
        reel = { debut: d, fin: f, statut: sp.statut, termine: term, encours: !term && !!d }
      }
      // état
      const now = maintenant.value.getTime()
      let etat = 'plan'
      if (reel && reel.termine) etat = 'termine'
      else if (reel && reel.encours) etat = (prev && now > prev.fin.getTime()) ? 'cours_retard' : 'cours'
      else if (prev && now > prev.fin.getTime()) etat = 'retard'
      // écart (jours) : fin réelle vs fin prévue, sinon retard en cours
      let ecart = null
      if (prev) {
        if (reel && reel.fin) ecart = (reel.fin.getTime() - prev.fin.getTime()) / J
        else if (etat === 'retard' || etat === 'cours_retard') ecart = (now - prev.fin.getTime()) / J
      }
      return { phase: ph, court: COURT[ph] || ph, prev, reel, etat, ecart }
    })
    out.push({ lot, phases: phasesL })
  })
  return out
})

/* ---------- KPIs ---------- */
const stats = computed(() => {
  const now = maintenant.value.getTime()
  let total = 0, term = 0, prevDu = 0, retardN = 0, retardSum = 0, termAlheure = 0
  const lotsRetard = new Set()
  for (const lg of lignes.value) for (const p of lg.phases) {
    if (!p.prev) continue
    total++
    if (p.prev.fin.getTime() <= now) prevDu++
    if (p.reel && p.reel.termine) { term++; if (p.reel.fin.getTime() <= p.prev.fin.getTime()) termAlheure++ }
    if (p.etat === 'retard' || p.etat === 'cours_retard') { retardN++; if (p.ecart != null) retardSum += p.ecart; lotsRetard.add(lg.lot.id) }
  }
  return {
    total, term, prevDu,
    avReel: total ? Math.round(term / total * 100) : 0,
    avPrev: total ? Math.round(prevDu / total * 100) : 0,
    retardN, lotsRetard: lotsRetard.size,
    retardMoy: retardN ? (retardSum / retardN) : 0,
    respect: term ? Math.round(termAlheure / term * 100) : null,
  }
})

/* ---------- Courbe en S (phases cumulées prévu vs réalisé) ---------- */
const courbeS = computed(() => {
  const f = fenetre.value, pts = 8
  const bornes = Array.from({ length: pts }, (_, i) => f.debut.getTime() + i * J)
  const prev = bornes.map(() => 0), reel = bornes.map(() => 0)
  let totalPrev = 0
  for (const lg of lignes.value) for (const p of lg.phases) {
    if (!p.prev) continue; totalPrev++
    bornes.forEach((b, i) => {
      const borne = b + J  // fin de journée
      if (p.prev.fin.getTime() <= borne) prev[i]++
      if (p.reel && p.reel.termine && p.reel.fin.getTime() <= borne) reel[i]++
    })
  }
  const nowIdx = Math.max(0, Math.min(pts - 1, Math.floor((maintenant.value.getTime() - f.debut.getTime()) / J)))
  return { bornes, prev, reel, max: Math.max(1, totalPrev), nowIdx }
})

/* ---------- Écriture : générer / figer / libérer ---------- */
async function genererPrevisionnel() {
  if (tableManquante.value || occupe.value) return
  occupe.value = true; erreur.value = ''
  try {
    const f = fenetre.value
    const payload = []
    lotsSemaine.value.forEach((lot, idx) => {
      for (const s of seedLot(lot, idx)) payload.push({
        semaine: f.key, semaine_debut: f.debut.toISOString(), ordre_id: lot.id,
        numero_lot: lot.numero_lot, produit: lot.produits && (lot.produits.designation || lot.produits.code_pf) || null,
        phase: s.phase, ordre_phase: s.ordre_phase, debut_prev: s.debut_prev, fin_prev: s.fin_prev,
        fige: false, source: 'auto', updated_at: new Date().toISOString(),
      })
    })
    if (!payload.length) { erreur.value = 'Aucun lot à planifier pour cette semaine.'; occupe.value = false; return }
    // on repart propre pour la semaine
    await supabase.from('planning_reference').delete().eq('semaine', f.key).eq('fige', false)
    const { error } = await supabase.from('planning_reference').insert(payload)
    if (error) throw error
    await charger()
  } catch (e) { erreur.value = RE_ABSENTE.test(e.message || '') ? '' : (e.message || String(e)); if (RE_ABSENTE.test(e.message || '')) tableManquante.value = true }
  finally { occupe.value = false }
}

async function figer(auto = false, instant = null) {
  if (tableManquante.value) return
  const f = fenetre.value
  const quand = (instant || new Date()).toISOString()
  const { error } = await supabase.from('planning_reference').update({ fige: true, fige_le: quand, updated_at: new Date().toISOString() }).eq('semaine', f.key).eq('fige', false)
  if (error && !auto) erreur.value = error.message
  if (!auto) await charger()
}

async function liberer() {
  if (tableManquante.value || occupe.value) return
  if (!confirm('Dé-figer la référence de cette semaine ? Le prévisionnel redeviendra modifiable (à n\'utiliser qu\'en cas d\'erreur).')) return
  occupe.value = true
  try { const { error } = await supabase.from('planning_reference').update({ fige: false, fige_le: null }).eq('semaine', fenetre.value.key); if (error) throw error; await charger() }
  catch (e) { erreur.value = e.message } finally { occupe.value = false }
}

// 1er lot démarré → on fige la référence encore en brouillon
async function gelAutomatique() {
  if (tableManquante.value) return
  const refs = refRows.value.filter(r => r.semaine === fenetre.value.key)
  if (!refs.length || refs.some(r => r.fige)) return
  // premier démarrage réel parmi les lots de la semaine
  let premier = null
  for (const lot of lotsSemaine.value) for (const p of Object.values(reelByLot.value[lot.id] || {})) {
    if (p.date_debut) { const d = new Date(p.date_debut); if (!isNaN(d) && (!premier || d < premier)) premier = d }
  }
  if (premier) { await figer(true, premier); refRows.value = refRows.value.map(r => r.semaine === fenetre.value.key ? { ...r, fige: true, fige_le: premier.toISOString() } : r) }
}

/* ---------- Gantt : géométrie ---------- */
function xPct(t) { const f = fenetre.value; return Math.max(0, Math.min(100, (new Date(t).getTime() - f.debut.getTime()) / (7 * J) * 100)) }
function barStyle(a, b) { const l = xPct(a), r = xPct(b); return { left: l + '%', width: Math.max(0.6, r - l) + '%' } }
const jours = computed(() => Array.from({ length: 7 }, (_, i) => { const d = new Date(fenetre.value.debut.getTime() + i * J); return { i, lbl: d.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit' }) } }))
const nowPct = computed(() => { const p = (maintenant.value.getTime() - fenetre.value.debut.getTime()) / (7 * J) * 100; return (p >= 0 && p <= 100) ? p : null })

function fmtEcart(e) { if (e == null) return ''; const j = Math.round(e * 10) / 10; if (Math.abs(j) < 0.1) return 'à l\'heure'; return (j > 0 ? '+' : '') + j.toLocaleString('fr-FR') + ' j' }
function fmtDate(t) { return t ? new Date(t).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—' }

/* ---------- Plein écran ---------- */
const root = ref(null); const isFs = ref(false)
function toggleFs() { const el = root.value; if (!document.fullscreenElement) (el.requestFullscreen || el.webkitRequestFullscreen).call(el); else (document.exitFullscreen || document.webkitExitFullscreen).call(document) }
function onFs() { isFs.value = !!(document.fullscreenElement || document.webkitFullscreenElement) }

let horloge = null
onMounted(() => { charger(); document.addEventListener('fullscreenchange', onFs); document.addEventListener('webkitfullscreenchange', onFs); horloge = setInterval(() => { maintenant.value = new Date() }, 60000) })
onUnmounted(() => { document.removeEventListener('fullscreenchange', onFs); document.removeEventListener('webkitfullscreenchange', onFs); if (horloge) clearInterval(horloge) })
</script>

<template>
  <div class="ppr" ref="root" :class="{ fs: isFs }">
    <PageHeader title="Planning prévisionnel vs réalisé" tone="#6366f1"
      subtitle="La référence (prévisionnel) est figée au 1er lot démarré et ne bouge plus. Le réalisé est suivi phase par phase et on mesure l'écart." />

    <!-- Barre d'outils -->
    <div class="ppr-tools">
      <div class="wk">
        <button class="wk-nav" @click="changerSemaine(-1)" title="Semaine précédente">◀</button>
        <span class="wk-lbl">{{ libelleSemaine }}</span>
        <button class="wk-nav" @click="changerSemaine(1)" title="Semaine suivante">▶</button>
        <button class="wk-cour" :class="{ on: estSemaineCour }" @click="semaineCour" title="Revenir à la semaine en cours">⌖ En cours</button>
      </div>
      <div class="sp"></div>
      <span v-if="figee" class="ref-badge figee" :title="figeLe ? 'Figée le ' + fmtDate(figeLe) : ''">🔒 Référence figée<span v-if="figeLe"> · {{ fmtDate(figeLe) }}</span></span>
      <span v-else-if="aReference" class="ref-badge brouillon">✎ Brouillon — non figé</span>
      <span v-else class="ref-badge vide">Aucune référence</span>
      <button class="t-btn" @click="dureesOuvert = true" title="Durées standard par phase">⏱ Durées</button>
      <button v-if="!tableManquante && !figee" class="t-btn prim" :disabled="occupe" @click="genererPrevisionnel">↻ {{ aReference ? 'Régénérer' : 'Générer' }} le prévisionnel</button>
      <button v-if="!tableManquante && aReference && !figee" class="t-btn lock" :disabled="occupe" @click="figer(false)">🔒 Figer la référence</button>
      <button v-if="!tableManquante && figee" class="t-btn ghost" :disabled="occupe" @click="liberer" title="Dé-figer (correction)">Libérer</button>
      <button class="t-btn" @click="toggleFs" :title="isFs ? 'Quitter le plein écran' : 'Plein écran'">⛶</button>
    </div>

    <p v-if="erreur" class="ppr-err">{{ erreur }}</p>

    <!-- Table manquante -->
    <div v-if="tableManquante" class="ppr-empty">
      <div class="emo">🗄️</div>
      <h3>Table <code>planning_reference</code> à créer</h3>
      <p>Exécute la migration <strong>047_planning_reference.sql</strong> dans le SQL Editor de Supabase, puis recharge la page. La table stocke uniquement le prévisionnel figé ; le réalisé reste lu depuis <code>suivi_phases</code>.</p>
    </div>

    <template v-else>
      <div v-if="chargement" class="ppr-load">Chargement…</div>

      <template v-else>
        <!-- Invite si la semaine a démarré sans référence -->
        <div v-if="!aReference && lotsSemaine.length" class="ppr-prep">
          <p><strong>Aucune référence pour cette semaine.</strong> Vérifie les durées standard et les départs ci-dessous, puis clique <em>Générer le prévisionnel</em>. La référence se figera automatiquement au démarrage du 1er lot.</p>
          <table class="prep-tbl">
            <thead><tr><th>Lot</th><th>Produit</th><th>Phases</th><th>Départ planifié</th></tr></thead>
            <tbody>
              <tr v-for="(lot, idx) in lotsSemaine" :key="lot.id">
                <td class="mono">{{ lot.numero_lot }}</td>
                <td>{{ lot.produits && (lot.produits.designation || lot.produits.code_pf) }}</td>
                <td class="small">{{ routeLot(lot).map(p => COURT[p] || p).join(' › ') }}</td>
                <td><input type="datetime-local" class="dt" :value="departsManuels[lot.id] || (lot.date_lancement ? new Date(lot.date_lancement).toISOString().slice(0,16) : new Date(fenetre.debut.getTime()+idx*6*3600000).toISOString().slice(0,16))" @change="majDepart(lot.id, $event.target.value)" /></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="!lotsSemaine.length" class="ppr-empty light">
          <div class="emo">📅</div><p>Aucun lot planifié ou démarré sur cette semaine.</p>
        </div>

        <template v-else>
          <!-- KPIs -->
          <div class="kpis">
            <div class="k" :class="stats.avReel < stats.avPrev ? 'warn' : 'ok'">
              <div class="kl">AVANCEMENT RÉALISÉ</div>
              <div class="kv">{{ stats.avReel }} %</div>
              <div class="ks">prévu à ce jour : {{ stats.avPrev }} % · écart {{ (stats.avReel-stats.avPrev)>=0?'+':'' }}{{ stats.avReel-stats.avPrev }} pts</div>
            </div>
            <div class="k" :class="stats.lotsRetard ? 'bad' : 'ok'">
              <div class="kl">PHASES EN RETARD</div>
              <div class="kv">{{ stats.retardN }}</div>
              <div class="ks">sur {{ stats.lotsRetard }} lot(s)</div>
            </div>
            <div class="k" :class="stats.retardMoy > 0.5 ? 'warn' : 'ok'">
              <div class="kl">RETARD MOYEN</div>
              <div class="kv">{{ stats.retardMoy > 0 ? '+' : '' }}{{ (Math.round(stats.retardMoy*10)/10).toLocaleString('fr-FR') }} j</div>
              <div class="ks">sur les phases en retard</div>
            </div>
            <div class="k" :class="stats.respect != null && stats.respect < 70 ? 'warn' : 'ok'">
              <div class="kl">RESPECT DU PLANNING</div>
              <div class="kv">{{ stats.respect == null ? '—' : stats.respect + ' %' }}</div>
              <div class="ks">phases finies dans les délais</div>
            </div>
          </div>

          <div class="grid">
            <!-- Gantt -->
            <div class="card gantt-card">
              <div class="ct">Diagramme — prévu (référence) vs réalisé · par lot × phase</div>
              <div class="cst">Barre hachurée = prévisionnel figé · barre pleine = réalisé (<span class="dot t"></span> terminé · <span class="dot c"></span> en cours · <span class="dot r"></span> en retard)</div>
              <div class="gantt">
                <div class="g-head">
                  <div class="g-lab"></div>
                  <div class="g-axis">
                    <div v-for="d in jours" :key="d.i" class="g-day" :style="{ left: (d.i/7*100)+'%', width: (100/7)+'%' }">{{ d.lbl }}</div>
                  </div>
                </div>
                <div class="g-body">
                  <div class="g-grid"><span v-for="d in jours" :key="d.i" class="g-gl" :style="{ left: (d.i/7*100)+'%' }"></span></div>
                  <div v-if="nowPct!=null" class="g-now" :style="{ left: nowPct+'%' }"><span>maintenant</span></div>
                  <template v-for="lg in lignes" :key="lg.lot.id">
                    <div class="g-lotrow">
                      <div class="g-lab lot"><b>{{ lg.lot.numero_lot }}</b><em>{{ lg.lot.produits && (lg.lot.produits.designation || lg.lot.produits.code_pf) }}</em></div>
                      <div class="g-track"></div>
                    </div>
                    <div v-for="p in lg.phases" :key="lg.lot.id+p.phase" class="g-prow">
                      <div class="g-lab ph">{{ p.court }}</div>
                      <div class="g-track">
                        <div v-if="p.prev" class="bar prev" :style="barStyle(p.prev.debut, p.prev.fin)" :title="'Prévu : '+fmtDate(p.prev.debut)+' → '+fmtDate(p.prev.fin)"></div>
                        <div v-if="p.reel && p.reel.debut" class="bar reel" :class="p.etat" :style="barStyle(p.reel.debut, p.reel.fin || maintenant)" :title="'Réalisé : '+fmtDate(p.reel.debut)+' → '+fmtDate(p.reel.fin)"></div>
                        <div v-else-if="p.etat==='retard'" class="bar manque" :style="p.prev ? barStyle(p.prev.debut, p.prev.fin) : {}" title="Non démarré — en retard"></div>
                        <span v-if="p.ecart!=null && (p.etat==='termine'||p.etat==='retard'||p.etat==='cours_retard')" class="ec" :class="p.ecart>0?'late':(p.ecart<0?'adv':'ok')">{{ fmtEcart(p.ecart) }}</span>
                      </div>
                    </div>
                  </template>
                </div>
              </div>
            </div>

            <!-- Courbe en S -->
            <div class="card s-card">
              <div class="ct">Courbe d'avancement (en S)</div>
              <div class="cst">Phases cumulées : prévu (référence) vs réalisé — l'écart vertical = le retard</div>
              <svg class="scurve" viewBox="0 0 320 200" preserveAspectRatio="none">
                <g>
                  <line v-for="v in [0,0.25,0.5,0.75,1]" :key="v" x1="34" :y1="176 - v*150" x2="312" :y2="176 - v*150" stroke="#eef1f6" />
                  <text v-for="v in [0,0.5,1]" :key="'t'+v" x="30" :y="176 - v*150 + 4" text-anchor="end" font-size="9" fill="#94a3b8">{{ Math.round(v*courbeS.max) }}</text>
                </g>
                <polyline :points="courbeS.prev.map((v,i)=>(34 + i/7*278)+','+(176 - v/courbeS.max*150)).join(' ')" fill="none" stroke="#64748b" stroke-width="2.2" stroke-dasharray="6 4" />
                <polyline :points="courbeS.reel.slice(0,courbeS.nowIdx+1).map((v,i)=>(34 + i/7*278)+','+(176 - v/courbeS.max*150)).join(' ')" fill="none" stroke="#6366f1" stroke-width="2.6" />
                <text v-for="(d,i) in jours" :key="'d'+i" :x="34 + i/7*278" y="192" text-anchor="middle" font-size="8" fill="#94a3b8">{{ d.lbl.split(' ')[0] }}</text>
              </svg>
              <div class="sleg"><span><i class="l-prev"></i>Prévu (réf.)</span><span><i class="l-reel"></i>Réalisé</span></div>
              <div class="s-note">
                À ce jour : <b>{{ stats.term }}</b> phase(s) terminée(s) sur <b>{{ stats.prevDu }}</b> prévue(s) →
                <template v-if="stats.term>=stats.prevDu"><span class="good">dans les temps</span></template>
                <template v-else>retard de <b>{{ stats.prevDu-stats.term }}</b> phase(s)</template>.
              </div>
            </div>
          </div>

          <!-- Tableau des écarts -->
          <div class="card tbl-card">
            <div class="ct">Analyse des écarts par lot</div>
            <table class="var-tbl">
              <thead><tr><th>Lot</th><th>Produit</th><th>Avancement</th><th>Phase en cours / bloquante</th><th>Écart</th></tr></thead>
              <tbody>
                <tr v-for="lg in lignes" :key="lg.lot.id">
                  <td class="mono">{{ lg.lot.numero_lot }}</td>
                  <td class="small">{{ lg.lot.produits && (lg.lot.produits.designation || lg.lot.produits.code_pf) }}</td>
                  <td><div class="mini"><span class="mini-bar" :style="{ width: Math.round(lg.phases.filter(p=>p.etat==='termine').length / Math.max(1,lg.phases.filter(p=>p.prev).length) * 100)+'%' }"></span></div>
                    <span class="mini-l">{{ lg.phases.filter(p=>p.etat==='termine').length }}/{{ lg.phases.filter(p=>p.prev).length }}</span></td>
                  <td class="small">
                    <template v-for="p in lg.phases" :key="p.phase"><span v-if="p.etat==='cours'||p.etat==='cours_retard'" class="chip" :class="p.etat">{{ p.court }}</span></template>
                    <template v-if="!lg.phases.some(p=>p.etat==='cours'||p.etat==='cours_retard')">
                      <span v-if="lg.phases.every(p=>p.etat==='termine' || !p.prev)" class="chip done">Terminé</span>
                      <span v-else class="chip wait">{{ (lg.phases.find(p=>p.etat==='retard') || lg.phases.find(p=>p.etat==='plan') || {}).court || '—' }}</span>
                    </template>
                  </td>
                  <td>
                    <span class="ec-cell" :class="(() => { const r = lg.phases.filter(p=>p.ecart!=null && p.ecart>0.1); return r.length ? 'late' : 'ok' })()">
                      {{ (() => { const r = lg.phases.filter(p=>p.ecart!=null); if(!r.length) return 'à l\'heure'; const m = Math.max(...r.map(p=>p.ecart)); return m>0.1 ? fmtEcart(m) : (lg.phases.every(p=>p.etat==='termine'||!p.prev)?'respecté':'à l\'heure') })() }}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </template>
    </template>

    <!-- Overlay durées standard -->
    <div v-if="dureesOuvert" class="ov" @click.self="dureesOuvert = false">
      <div class="ov-box">
        <div class="ov-h"><b>⏱ Durées standard par phase</b><button class="ov-x" @click="dureesOuvert = false">✕</button></div>
        <p class="ov-sub">Durée théorique d'une phase (heures). Sert à générer le prévisionnel. Modifiable avant de figer.</p>
        <div class="ov-grid">
          <label v-for="ph in PHASES" :key="ph"><span>{{ COURT[ph] || ph }}</span><input type="number" min="0.5" step="0.5" v-model.number="durees[ph]" /></label>
        </div>
        <div class="ov-f"><button class="t-btn" @click="durees = { ...DUREES_DEFAUT }">Réinitialiser</button><button class="t-btn prim" @click="enregistrerDurees">Enregistrer</button></div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ppr { padding: 4px 2px 40px }
.ppr.fs { background: #f4f6fa; overflow: auto; padding: 16px }
.ppr-tools { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 10px 0 14px }
.wk { display: flex; align-items: center; gap: 6px }
.wk-nav, .wk-cour, .t-btn { border: 1px solid #e2e8f0; background: #fff; border-radius: 9px; padding: 6px 10px; font-size: 13px; font-weight: 600; color: #334155; cursor: pointer }
.wk-lbl { font-weight: 800; color: #1e293b; font-size: 14px; min-width: 260px; text-align: center }
.wk-cour.on { background: #eef2ff; border-color: #c7d2fe; color: #4338ca }
.sp { flex: 1 }
.t-btn:hover, .wk-nav:hover { background: #f1f5f9 }
.t-btn.prim { background: #6366f1; border-color: #6366f1; color: #fff }
.t-btn.prim:hover { background: #4f46e5 }
.t-btn.lock { background: #0d9488; border-color: #0d9488; color: #fff }
.t-btn.ghost { color: #64748b }
.t-btn:disabled { opacity: .5; cursor: default }
.ref-badge { font-size: 12px; font-weight: 800; padding: 5px 11px; border-radius: 20px }
.ref-badge.figee { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0 }
.ref-badge.brouillon { background: #fffbeb; color: #b45309; border: 1px solid #fde68a }
.ref-badge.vide { background: #f1f5f9; color: #64748b }
.ppr-err { background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; padding: 10px 12px; border-radius: 10px; font-size: 13px }
.ppr-load { padding: 40px; text-align: center; color: #94a3b8 }
.ppr-empty { text-align: center; padding: 40px 20px; background: #fff; border: 1px solid #e9edf3; border-radius: 16px }
.ppr-empty.light { padding: 30px; color: #64748b }
.ppr-empty .emo { font-size: 34px }
.ppr-empty h3 { margin: 8px 0 4px }
.ppr-empty p { color: #64748b; font-size: 13px; max-width: 560px; margin: 0 auto }
.ppr-empty code { background: #f1f5f9; padding: 1px 5px; border-radius: 4px; font-size: 12px }
.ppr-prep { background: #fff; border: 1px solid #e9edf3; border-radius: 14px; padding: 14px 16px; margin-bottom: 14px }
.ppr-prep > p { font-size: 13px; color: #475569; margin: 0 0 10px }
.prep-tbl, .var-tbl { width: 100%; border-collapse: collapse; font-size: 13px }
.prep-tbl th, .var-tbl th { text-align: left; font-size: 11px; color: #94a3b8; font-weight: 700; padding: 6px 8px; border-bottom: 1px solid #eef1f6 }
.prep-tbl td, .var-tbl td { padding: 7px 8px; border-bottom: 1px solid #f4f6fa; vertical-align: middle }
.mono { font-variant-numeric: tabular-nums; font-weight: 700 }
.small { color: #64748b; font-size: 12px }
.dt { border: 1px solid #e2e8f0; border-radius: 7px; padding: 4px 6px; font-size: 12px }

.kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 14px }
.k { background: #fff; border: 1px solid #e9edf3; border-radius: 14px; padding: 12px 15px }
.kl { font-size: 10.5px; color: #64748b; font-weight: 700; letter-spacing: .02em }
.kv { font-size: 26px; font-weight: 850; margin-top: 3px; color: #1e293b }
.ks { font-size: 11.5px; color: #94a3b8; margin-top: 2px }
.k.bad .kv { color: #dc2626 } .k.warn .kv { color: #d97706 } .k.ok .kv { color: #16a34a }

.grid { display: grid; grid-template-columns: 1fr 360px; gap: 14px; margin-bottom: 14px }
.card { background: #fff; border: 1px solid #e9edf3; border-radius: 16px; padding: 14px 16px }
.ct { font-size: 14px; font-weight: 800; margin-bottom: 3px }
.cst { font-size: 12px; color: #64748b; margin-bottom: 12px }
.cst .dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; vertical-align: 0; margin: 0 1px 0 5px }
.dot.t { background: #16a34a } .dot.c { background: #2563eb } .dot.r { background: #dc2626 }

/* Gantt */
.gantt { position: relative }
.g-head { display: flex; border-bottom: 1px solid #e9edf3; padding-bottom: 4px; margin-bottom: 4px }
.g-lab { width: 150px; flex: none }
.g-axis { position: relative; flex: 1; height: 18px }
.g-day { position: absolute; top: 2px; font-size: 10.5px; font-weight: 700; color: #475569 }
.g-body { position: relative }
.g-grid { position: absolute; inset: 0 0 0 150px; pointer-events: none }
.g-gl { position: absolute; top: 0; bottom: 0; width: 1px; background: #f1f5f9 }
.g-now { position: absolute; top: -2px; bottom: 0; width: 2px; background: #6366f1; z-index: 4; margin-left: 150px }
.g-now span { position: absolute; top: -13px; left: -22px; font-size: 8.5px; font-weight: 800; color: #6366f1; white-space: nowrap }
.g-lotrow { display: flex; align-items: center; margin-top: 8px }
.g-lotrow .g-lab.lot { width: 150px }
.g-lab.lot b { font-size: 12.5px; font-weight: 800; display: block; line-height: 1.1 }
.g-lab.lot em { font-size: 10px; color: #94a3b8; font-style: normal }
.g-lotrow .g-track { flex: 1; border-top: 1px dashed #e2e8f0; height: 1px }
.g-prow { display: flex; align-items: center; height: 26px }
.g-lab.ph { width: 150px; flex: none; font-size: 11px; color: #64748b; padding-left: 12px }
.g-track { position: relative; flex: 1; height: 100%; }
.bar { position: absolute; height: 8px; border-radius: 3px }
.bar.prev { top: 3px; background: repeating-linear-gradient(135deg, #eef2f7, #eef2f7 4px, #e2e8f0 4px, #e2e8f0 8px); border: 1px dashed #cbd5e1 }
.bar.reel { top: 14px; height: 9px }
.bar.reel.termine { background: #16a34a } .bar.reel.cours { background: #2563eb } .bar.reel.cours_retard { background: #dc2626 } .bar.reel.plan { background: #93c5fd }
.bar.manque { top: 14px; height: 9px; background: #fef2f2; border: 1px dashed #fca5a5 }
.ec { position: absolute; right: 2px; top: 11px; font-size: 10px; font-weight: 800; white-space: nowrap; background: rgba(244,246,250,.92); padding: 0 3px; border-radius: 3px }
.ec.late { color: #dc2626 } .ec.adv { color: #16a34a } .ec.ok { color: #2563eb }

/* Courbe S */
.scurve { width: 100%; height: 190px; display: block }
.sleg { display: flex; gap: 16px; font-size: 11.5px; color: #475569; margin-top: 6px }
.sleg i { display: inline-block; width: 22px; height: 0; border-top: 2.4px solid; vertical-align: 4px; margin-right: 5px }
.l-prev { border-color: #64748b !important; border-top-style: dashed } .l-reel { border-color: #6366f1 !important }
.s-note { margin-top: 12px; font-size: 12.5px; color: #475569; background: #f8fafc; border: 1px solid #eef1f6; border-radius: 10px; padding: 9px 11px }
.s-note .good, .good { color: #16a34a; font-weight: 700 }

/* Tableau écarts */
.tbl-card { padding-top: 12px }
.mini { display: inline-block; width: 70px; height: 6px; background: #eef1f6; border-radius: 4px; overflow: hidden; vertical-align: middle }
.mini-bar { display: block; height: 100%; background: #6366f1 }
.mini-l { font-size: 11px; color: #64748b; margin-left: 6px; font-variant-numeric: tabular-nums }
.chip { display: inline-block; font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 12px; margin-right: 4px }
.chip.cours { background: #dbeafe; color: #1d4ed8 } .chip.cours_retard { background: #fee2e2; color: #b91c1c }
.chip.done { background: #dcfce7; color: #15803d } .chip.wait { background: #f1f5f9; color: #64748b }
.ec-cell { font-weight: 800; font-size: 12.5px } .ec-cell.late { color: #dc2626 } .ec-cell.ok { color: #16a34a }

/* Overlay */
.ov { position: fixed; inset: 0; background: rgba(15,23,42,.4); display: flex; align-items: center; justify-content: center; z-index: 50 }
.ov-box { background: #fff; border-radius: 16px; width: 420px; max-width: 92vw; padding: 18px 20px; box-shadow: 0 20px 60px rgba(0,0,0,.25) }
.ov-h { display: flex; justify-content: space-between; align-items: center; font-size: 15px }
.ov-x { border: none; background: none; font-size: 16px; cursor: pointer; color: #94a3b8 }
.ov-sub { font-size: 12px; color: #64748b; margin: 6px 0 14px }
.ov-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 9px }
.ov-grid label { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12.5px; color: #334155 }
.ov-grid input { width: 72px; border: 1px solid #e2e8f0; border-radius: 7px; padding: 4px 7px; font-size: 13px; text-align: right }
.ov-f { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px }

@media (max-width: 920px) { .kpis { grid-template-columns: repeat(2, 1fr) } .grid { grid-template-columns: 1fr } .g-lab, .g-lab.ph, .g-lotrow .g-lab.lot, .g-grid, .g-now { } }
</style>
