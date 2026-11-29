<script setup>
import { ref, reactive, computed, inject, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'
import { getEquipements } from '../referentiels'

const peutEditer = inject('peutEditer', ref(true))
const num = (v, d = 0) => { const n = Number(v); return isFinite(n) ? n : d }
async function fetchAllPaged(make) { const page = 1000; let from = 0, all = []; while (true) { const { data, error } = await make().range(from, from + page - 1); if (error || !data || !data.length) break; all = all.concat(data); if (data.length < page) break; from += page } return all }
async function safe(make) { try { return await fetchAllPaged(make) } catch (e) { return [] } }

const TYPES = { procedure: ['Procédure guidée', '#0891b2', '#cffafe'], depannage: ['Dépannage', '#b45309', '#fef3c7'], reglage: ['Réglage paramètres', '#7c3aed', '#ede9fe'], quiz: ['Évaluation', '#15803d', '#dcfce7'] }

const equipements = ref([])
const equipCode = (id) => { const e = equipements.value.find(x => String(x.id) === String(id)); return e ? e.code : '' }
const scenarios = ref([]), etapesAll = ref([])
const chargement = ref(false)
async function chargerTout() {
  chargement.value = true
  const [sc, et, eq] = await Promise.all([
    safe(() => supabase.from('simulateurs').select('*').eq('actif', true)),
    safe(() => supabase.from('simulateur_etapes').select('*').eq('actif', true)),
    equipements.value.length ? Promise.resolve(equipements.value) : getEquipements()
  ])
  scenarios.value = (sc || []).sort((a, b) => String(a.titre || '').localeCompare(String(b.titre || '')))
  etapesAll.value = et || []
  equipements.value = eq || []
  chargement.value = false
}
onMounted(chargerTout)
const etapesDe = (sid) => etapesAll.value.filter(e => String(e.simulateur_id) === String(sid)).sort((a, b) => num(a.ordre) - num(b.ordre) || a.id - b.id)
const nbEtapes = (sid) => etapesAll.value.filter(e => String(e.simulateur_id) === String(sid)).length

// ---------- CATALOGUE ----------
const fType = ref(''), fEq = ref(''), fRech = ref('')
const scenariosFiltres = computed(() => {
  const t = fRech.value.trim().toLowerCase()
  return scenarios.value.filter(s => (!fType.value || s.type === fType.value) && (!fEq.value || String(s.equipement_id) === fEq.value) && (!t || (s.titre || '').toLowerCase().includes(t)))
})
const kpi = computed(() => { const l = scenarios.value, o = { total: l.length }; for (const k in TYPES) o[k] = l.filter(s => s.type === k).length; return o })

// ---------- ÉDITEUR SCÉNARIO ----------
const vue = ref('liste')   // liste | edition
const editId = ref(null)
const editScenario = computed(() => scenarios.value.find(s => String(s.id) === String(editId.value)) || null)
const etapesEdit = computed(() => editId.value ? etapesDe(editId.value) : [])
const SDEF = { titre: '', equipement_id: '', type: 'procedure', description: '', seuil_reussite: 80 }
const sForm = reactive({ ...SDEF })
async function sNouveau() {
  const r = await supabase.from('simulateurs').insert({ ...SDEF, titre: 'Nouveau scénario' }).select('id').maybeSingle()
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  await chargerTout(); editId.value = r.data ? r.data.id : null
  if (editScenario.value) Object.assign(sForm, { titre: editScenario.value.titre, equipement_id: editScenario.value.equipement_id || '', type: editScenario.value.type, description: editScenario.value.description || '', seuil_reussite: editScenario.value.seuil_reussite })
  vue.value = 'edition'
}
function editer(s) { editId.value = s.id; Object.assign(sForm, { titre: s.titre || '', equipement_id: s.equipement_id || '', type: s.type || 'procedure', description: s.description || '', seuil_reussite: s.seuil_reussite ?? 80 }); vue.value = 'edition' }
async function sEnregistrer() {
  const r = await supabase.from('simulateurs').update({ titre: sForm.titre || null, equipement_id: sForm.equipement_id || null, type: sForm.type, description: sForm.description || null, seuil_reussite: num(sForm.seuil_reussite, 80) }).eq('id', editId.value)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  await chargerTout()
}
async function sSupprimer(s) { if (!confirm('Supprimer ce scénario et ses étapes ?')) return; await supabase.from('simulateurs').update({ actif: false }).eq('id', s.id); await supabase.from('simulateur_etapes').update({ actif: false }).eq('simulateur_id', s.id); if (editId.value === s.id) { vue.value = 'liste'; editId.value = null } await chargerTout() }
function retourListe() { vue.value = 'liste'; editId.value = null; eOpen.value = false }

// ---------- ÉDITEUR ÉTAPE ----------
const EDEF = () => ({ id: null, enonce: '', points: 1, feedback: '', options: [{ texte: '', correct: true, feedback: '' }, { texte: '', correct: false, feedback: '' }] })
const eForm = reactive(EDEF())
const eOpen = ref(false)
function eNouveau() { Object.assign(eForm, EDEF()); eForm.options = [{ texte: '', correct: true, feedback: '' }, { texte: '', correct: false, feedback: '' }]; eOpen.value = true }
function eEditer(e) { Object.assign(eForm, { id: e.id, enonce: e.enonce || '', points: e.points ?? 1, feedback: e.feedback || '', options: Array.isArray(e.options) && e.options.length ? e.options.map(o => ({ texte: o.texte || '', correct: !!o.correct, feedback: o.feedback || '' })) : [{ texte: '', correct: true, feedback: '' }] }); eOpen.value = true }
function ajoutOption() { eForm.options.push({ texte: '', correct: false, feedback: '' }) }
function retireOption(i) { if (eForm.options.length > 1) eForm.options.splice(i, 1) }
async function eEnregistrer() {
  const opts = eForm.options.filter(o => (o.texte || '').trim()).map(o => ({ texte: o.texte, correct: !!o.correct, feedback: o.feedback || '' }))
  if (!eForm.enonce || opts.length < 2) { alert('Saisis un énoncé et au moins 2 réponses.'); return }
  if (!opts.some(o => o.correct)) { alert('Coche au moins une bonne réponse.'); return }
  const row = { simulateur_id: num(editId.value), enonce: eForm.enonce, type_etape: 'choix', options: opts, points: num(eForm.points, 1), feedback: eForm.feedback || null }
  let r
  if (eForm.id) r = await supabase.from('simulateur_etapes').update(row).eq('id', eForm.id)
  else r = await supabase.from('simulateur_etapes').insert({ ...row, ordre: etapesEdit.value.length })
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  eOpen.value = false; await chargerTout()
}
async function eSupprimer(e) { if (!confirm('Supprimer cette étape ?')) return; await supabase.from('simulateur_etapes').update({ actif: false }).eq('id', e.id); await chargerTout() }
async function deplacer(e, sens) {
  const list = etapesEdit.value, i = list.findIndex(x => x.id === e.id), j = i + sens
  if (j < 0 || j >= list.length) return
  const a = list[i], b = list[j]
  await supabase.from('simulateur_etapes').update({ ordre: num(b.ordre) }).eq('id', a.id)
  await supabase.from('simulateur_etapes').update({ ordre: num(a.ordre) }).eq('id', b.id)
  await chargerTout()
}

// ---------- LECTEUR ----------
const session = ref(null)
function lancer(sc) {
  const et = etapesDe(sc.id)
  if (!et.length) { alert("Ce scénario n'a pas encore d'étapes."); return }
  session.value = { sc, etapes: et, idx: 0, choix: {}, termine: false }
}
function repondre(i) { const s = session.value; if (s.choix[s.idx] != null) return; s.choix = { ...s.choix, [s.idx]: i } }
const repondu = computed(() => session.value && session.value.choix[session.value.idx] != null)
function suivant() { const s = session.value; if (s.idx < s.etapes.length - 1) s.idx++; else s.termine = true }
function fermerLecteur() { session.value = null }
const scoreSession = computed(() => {
  const s = session.value; if (!s) return null
  let got = 0, max = 0
  s.etapes.forEach((et, i) => { const p = num(et.points, 1); max += p; const ci = s.choix[i]; if (ci != null && et.options[ci] && et.options[ci].correct) got += p })
  const pct = max ? Math.round(got / max * 100) : 0
  return { got, max, pct, reussi: pct >= num(s.sc.seuil_reussite, 80) }
})
const tm = (k) => TYPES[k] || [k, '#64748b', '#f1f5f9']
</script>

<template>
  <div class="sim">
    <PageHeader title="Simulateurs de formation" tone="teal" subtitle="Entraînement des opérateurs par équipement : procédures, dépannage et évaluations à dérouler à l'écran, avec score." />

    <!-- ===== CATALOGUE ===== -->
    <template v-if="vue === 'liste'">
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ kpi.total }}</div><div class="tile-l">Scénarios</div></div>
        <div class="tile"><div class="tile-v" style="color:#0891b2">{{ kpi.procedure }}</div><div class="tile-l">Procédures</div></div>
        <div class="tile"><div class="tile-v" style="color:#b45309">{{ kpi.depannage }}</div><div class="tile-l">Dépannage</div></div>
        <div class="tile"><div class="tile-v" style="color:#15803d">{{ kpi.quiz }}</div><div class="tile-l">Évaluations</div></div>
      </div>
      <section class="card">
        <div class="sec-head">
          <div class="filtres">
            <input v-model="fRech" class="f-in" type="search" placeholder="Rechercher un scénario…" />
            <select v-model="fType" class="f-in"><option value="">Tous types</option><option v-for="(m, k) in TYPES" :key="k" :value="k">{{ m[0] }}</option></select>
            <select v-model="fEq" class="f-in"><option value="">Tous équipements</option><option v-for="e in equipements" :key="e.id" :value="String(e.id)">{{ e.code }}{{ e.nom ? ' — ' + e.nom : '' }}</option></select>
          </div>
          <button v-if="peutEditer" class="btn primary" @click="sNouveau">+ Nouveau scénario</button>
        </div>
        <p v-if="chargement" class="muted-sm">Chargement…</p>
        <div v-else-if="scenariosFiltres.length" class="sc-grid">
          <div v-for="s in scenariosFiltres" :key="s.id" class="sc-card">
            <div class="sc-top"><span class="bdg" :style="{ color: tm(s.type)[1], background: tm(s.type)[2] }">{{ tm(s.type)[0] }}</span><span v-if="s.equipement_id" class="sc-eq">{{ equipCode(s.equipement_id) }}</span></div>
            <div class="sc-titre">{{ s.titre || 'Sans titre' }}</div>
            <div v-if="s.description" class="sc-desc">{{ s.description }}</div>
            <div class="sc-meta">{{ nbEtapes(s.id) }} étape(s) · réussite ≥ {{ s.seuil_reussite }} %</div>
            <div class="sc-act">
              <button class="btn primary sm" :disabled="!nbEtapes(s.id)" @click="lancer(s)">▶ Lancer</button>
              <button v-if="peutEditer" class="btn sm" @click="editer(s)">✎ Éditer</button>
              <button v-if="peutEditer" class="ic del" @click="sSupprimer(s)" title="Supprimer">🗑</button>
            </div>
          </div>
        </div>
        <p v-else class="muted-sm">Aucun scénario. <template v-if="peutEditer">Crée un scénario de formation (procédure, dépannage, évaluation) pour un équipement.</template></p>
      </section>
    </template>

    <!-- ===== ÉDITEUR ===== -->
    <template v-else>
      <button class="lk-back" @click="retourListe">← Retour au catalogue</button>
      <section class="card">
        <h3 class="card-title">Scénario</h3>
        <div class="mf-grid">
          <label class="full2">Titre<input v-model="sForm.titre" placeholder="Démarrage presse à comprimés FETTE 1200i" /></label>
          <label>Type<select v-model="sForm.type"><option v-for="(m, k) in TYPES" :key="k" :value="k">{{ m[0] }}</option></select></label>
          <label>Équipement<select v-model="sForm.equipement_id"><option value="">— général —</option><option v-for="e in equipements" :key="e.id" :value="String(e.id)">{{ e.code }}{{ e.nom ? ' — ' + e.nom : '' }}</option></select></label>
          <label>Seuil de réussite (%)<input type="number" v-model="sForm.seuil_reussite" min="0" max="100" /></label>
          <label class="full">Description<input v-model="sForm.description" placeholder="Objectif pédagogique du scénario…" /></label>
        </div>
        <div class="mf-act"><button class="btn primary" @click="sEnregistrer">Enregistrer le scénario</button></div>
      </section>

      <section class="card">
        <div class="sec-head"><h3 class="card-title" style="margin:0">Étapes ({{ etapesEdit.length }})</h3><button class="btn primary" @click="eNouveau">+ Étape</button></div>
        <div v-if="eOpen" class="miniform">
          <label class="fld">Énoncé / situation<textarea v-model="eForm.enonce" rows="2" placeholder="Que faut-il vérifier avant de lancer la compression ?"></textarea></label>
          <div class="opts">
            <div class="opts-h">Réponses <span class="muted-sm">(coche la/les bonne(s))</span></div>
            <div v-for="(o, i) in eForm.options" :key="i" class="opt-row">
              <input type="checkbox" v-model="o.correct" title="Bonne réponse" />
              <input v-model="o.texte" class="opt-txt" placeholder="Réponse…" />
              <input v-model="o.feedback" class="opt-fb" placeholder="Feedback (optionnel)" />
              <button class="ic del" @click="retireOption(i)" title="Retirer">✕</button>
            </div>
            <button class="btn xs" @click="ajoutOption">+ Réponse</button>
          </div>
          <div class="mf-grid">
            <label>Points<input type="number" v-model="eForm.points" min="1" /></label>
            <label class="full2">Feedback général (optionnel)<input v-model="eForm.feedback" placeholder="Explication affichée après la réponse" /></label>
          </div>
          <div class="mf-act"><button class="btn" @click="eOpen = false">Annuler</button><button class="btn primary" @click="eEnregistrer">Enregistrer l'étape</button></div>
        </div>
        <ol v-if="etapesEdit.length" class="et-list">
          <li v-for="(e, i) in etapesEdit" :key="e.id" class="et-item">
            <div class="et-main"><b>{{ e.enonce || '—' }}</b><span class="et-sub">{{ (e.options || []).length }} réponse(s) · {{ e.points }} pt</span></div>
            <div class="et-act">
              <button class="ic" :disabled="i === 0" @click="deplacer(e, -1)" title="Monter">▲</button>
              <button class="ic" :disabled="i === etapesEdit.length - 1" @click="deplacer(e, 1)" title="Descendre">▼</button>
              <button class="ic" @click="eEditer(e)" title="Éditer">✎</button>
              <button class="ic del" @click="eSupprimer(e)" title="Supprimer">🗑</button>
            </div>
          </li>
        </ol>
        <p v-else class="muted-sm">Aucune étape. Ajoute les étapes du scénario (une situation + des réponses).</p>
      </section>
    </template>

    <!-- ===== LECTEUR (plein écran) ===== -->
    <div v-if="session" class="player">
      <div class="pl-box">
        <div class="pl-head">
          <div><span class="bdg" :style="{ color: tm(session.sc.type)[1], background: tm(session.sc.type)[2] }">{{ tm(session.sc.type)[0] }}</span><span class="pl-titre">{{ session.sc.titre }}</span></div>
          <button class="ic" @click="fermerLecteur" title="Quitter">✕</button>
        </div>

        <template v-if="!session.termine">
          <div class="pl-prog"><div class="pl-prog-f" :style="{ width: ((session.idx) / session.etapes.length * 100) + '%' }"></div></div>
          <div class="pl-step">Étape {{ session.idx + 1 }} / {{ session.etapes.length }}</div>
          <div class="pl-enonce">{{ session.etapes[session.idx].enonce }}</div>
          <div class="pl-opts">
            <button v-for="(o, i) in session.etapes[session.idx].options" :key="i" class="pl-opt" :class="repondu ? (o.correct ? 'ok' : (session.choix[session.idx] === i ? 'ko' : '')) : ''" :disabled="repondu" @click="repondre(i)">
              <span class="pl-opt-t">{{ o.texte }}</span>
              <span v-if="repondu && o.correct" class="pl-opt-i">✓</span>
              <span v-else-if="repondu && session.choix[session.idx] === i" class="pl-opt-i">✕</span>
            </button>
          </div>
          <div v-if="repondu" class="pl-fb" :class="session.etapes[session.idx].options[session.choix[session.idx]] && session.etapes[session.idx].options[session.choix[session.idx]].correct ? 'good' : 'bad'">
            <b>{{ session.etapes[session.idx].options[session.choix[session.idx]] && session.etapes[session.idx].options[session.choix[session.idx]].correct ? 'Correct.' : 'Incorrect.' }}</b>
            <template v-if="session.etapes[session.idx].options[session.choix[session.idx]] && session.etapes[session.idx].options[session.choix[session.idx]].feedback"> {{ session.etapes[session.idx].options[session.choix[session.idx]].feedback }}</template>
            <template v-if="session.etapes[session.idx].feedback"> {{ session.etapes[session.idx].feedback }}</template>
          </div>
          <div class="pl-nav"><button class="btn primary" :disabled="!repondu" @click="suivant">{{ session.idx < session.etapes.length - 1 ? 'Suivant →' : 'Voir le résultat' }}</button></div>
        </template>

        <template v-else>
          <div class="pl-res" :class="scoreSession.reussi ? 'ok' : 'ko'">
            <div class="pl-res-ic">{{ scoreSession.reussi ? '✓' : '✕' }}</div>
            <div class="pl-res-pct">{{ scoreSession.pct }} %</div>
            <div class="pl-res-l">{{ scoreSession.got }} / {{ scoreSession.max }} points · {{ scoreSession.reussi ? 'Réussi' : 'Échoué' }} (seuil {{ session.sc.seuil_reussite }} %)</div>
          </div>
          <div class="pl-corrige">
            <div class="pl-corrige-h">Corrigé</div>
            <div v-for="(et, i) in session.etapes" :key="i" class="cor-item">
              <span class="cor-ic" :class="et.options[session.choix[i]] && et.options[session.choix[i]].correct ? 'ok' : 'ko'">{{ et.options[session.choix[i]] && et.options[session.choix[i]].correct ? '✓' : '✕' }}</span>
              <div class="cor-main"><b>{{ et.enonce }}</b><span class="cor-bonne">Bonne réponse : {{ (et.options.find(o => o.correct) || {}).texte || '—' }}</span></div>
            </div>
          </div>
          <div class="pl-nav"><button class="btn" @click="lancer(session.sc)">Recommencer</button><button class="btn primary" @click="fermerLecteur">Terminer</button></div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sim { padding: 2px; }
.muted-sm { color: #94a3b8; font-size: 13px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 16px; }
.tile { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; }
.tile-v { font-size: 25px; font-weight: 800; color: #0f172a; font-variant-numeric: tabular-nums; }
.tile-l { font-size: 12.5px; color: #64748b; font-weight: 600; margin-top: 4px; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px 18px; margin-bottom: 12px; }
.card-title { font-size: 15px; font-weight: 800; color: #0f172a; margin: 0 0 12px; }
.sec-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.filtres { display: flex; gap: 8px; flex-wrap: wrap; flex: 1; }
.f-in { font: inherit; font-size: 13px; color: #1b2733; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.btn { border: 1px solid #cbd5e1; background: #fff; color: #334155; font: inherit; font-weight: 700; font-size: 13px; padding: 8px 13px; border-radius: 9px; cursor: pointer; }
.btn:hover { background: #f8fafc; } .btn.primary { background: #0d9488; border-color: #0d9488; color: #fff; } .btn.primary:hover { background: #0f766e; }
.btn.primary:disabled { opacity: .5; cursor: default; } .btn.sm { padding: 6px 11px; font-size: 12.5px; } .btn.xs { padding: 4px 9px; font-size: 12px; }
.bdg { font-size: 11px; font-weight: 800; padding: 2px 9px; border-radius: 999px; white-space: nowrap; }
.ic { border: 0; background: none; cursor: pointer; font-size: 14px; padding: 3px 6px; border-radius: 6px; opacity: .8; }
.ic:hover { opacity: 1; background: #f1f5f9; } .ic.del:hover { background: #fee2e2; } .ic:disabled { opacity: .3; cursor: default; }
.lk-back { border: 0; background: none; color: #0d9488; font-weight: 700; font-size: 13px; cursor: pointer; padding: 2px 0 8px; }
.lk-back:hover { text-decoration: underline; }
.sc-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
.sc-card { border: 1px solid #e2e8f0; border-radius: 12px; padding: 13px 14px; display: flex; flex-direction: column; gap: 6px; }
.sc-top { display: flex; align-items: center; justify-content: space-between; }
.sc-eq { font-size: 11.5px; font-weight: 700; color: #475569; background: #f1f5f9; border-radius: 6px; padding: 1px 7px; }
.sc-titre { font-size: 14.5px; font-weight: 800; color: #0f172a; }
.sc-desc { font-size: 12.5px; color: #64748b; }
.sc-meta { font-size: 11.5px; color: #94a3b8; font-weight: 600; }
.sc-act { display: flex; align-items: center; gap: 7px; margin-top: 6px; }
.mf-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 11px 14px; }
.mf-grid label, .fld { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #475569; }
.mf-grid label.full { grid-column: 1 / -1; } .mf-grid label.full2 { grid-column: span 2; }
.mf-grid input, .mf-grid select, .fld textarea, .opt-txt, .opt-fb { font: inherit; font-size: 13.5px; color: #1b2733; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.mf-act { display: flex; justify-content: flex-end; gap: 9px; margin-top: 12px; }
.miniform { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin-bottom: 14px; }
.fld { margin-bottom: 12px; } .fld textarea { resize: vertical; }
.opts { margin-bottom: 12px; } .opts-h { font-size: 12px; font-weight: 700; color: #475569; margin-bottom: 7px; }
.opt-row { display: flex; align-items: center; gap: 8px; margin-bottom: 7px; }
.opt-txt { flex: 1; } .opt-fb { flex: 1; }
.et-list { list-style: none; margin: 0; padding: 0; counter-reset: et; }
.et-item { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 9px 10px; border: 1px solid #e2e8f0; border-radius: 9px; margin-bottom: 7px; }
.et-item::before { counter-increment: et; content: counter(et); flex-shrink: 0; width: 22px; height: 22px; border-radius: 50%; background: #0d9488; color: #fff; font-size: 12px; font-weight: 800; display: flex; align-items: center; justify-content: center; }
.et-main { flex: 1; min-width: 0; } .et-main b { font-size: 13.5px; font-weight: 600; color: #0f172a; } .et-sub { display: block; font-size: 11.5px; color: #94a3b8; font-weight: 600; margin-top: 1px; }
.et-act { display: flex; gap: 2px; flex-shrink: 0; }
/* Lecteur */
.player { position: fixed; inset: 0; z-index: 200; background: rgba(15, 23, 42, .55); display: flex; align-items: center; justify-content: center; padding: 18px; }
.pl-box { background: #fff; border-radius: 16px; width: 100%; max-width: 680px; max-height: 92vh; overflow-y: auto; padding: 20px 22px; box-shadow: 0 20px 60px rgba(0,0,0,.3); }
.pl-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; }
.pl-titre { font-size: 15px; font-weight: 800; color: #0f172a; margin-left: 9px; }
.pl-prog { height: 6px; background: #f1f5f9; border-radius: 99px; overflow: hidden; margin-bottom: 10px; }
.pl-prog-f { height: 100%; background: #0d9488; transition: width .25s; }
.pl-step { font-size: 12px; font-weight: 700; color: #94a3b8; }
.pl-enonce { font-size: 17px; font-weight: 700; color: #0f172a; margin: 8px 0 16px; line-height: 1.4; }
.pl-opts { display: flex; flex-direction: column; gap: 9px; }
.pl-opt { display: flex; align-items: center; justify-content: space-between; gap: 10px; text-align: left; border: 1.5px solid #e2e8f0; background: #fff; border-radius: 11px; padding: 13px 15px; font: inherit; font-size: 14.5px; font-weight: 600; color: #334155; cursor: pointer; }
.pl-opt:hover:not(:disabled) { border-color: #0d9488; background: #f0fdfa; }
.pl-opt:disabled { cursor: default; }
.pl-opt.ok { border-color: #15803d; background: #dcfce7; color: #14532d; }
.pl-opt.ko { border-color: #dc2626; background: #fee2e2; color: #7f1d1d; }
.pl-opt-i { font-weight: 800; font-size: 16px; }
.pl-fb { margin-top: 13px; padding: 11px 14px; border-radius: 10px; font-size: 13.5px; line-height: 1.5; }
.pl-fb.good { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
.pl-fb.bad { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
.pl-nav { display: flex; justify-content: flex-end; gap: 9px; margin-top: 18px; }
.pl-res { text-align: center; padding: 18px; border-radius: 14px; margin-bottom: 16px; }
.pl-res.ok { background: linear-gradient(135deg, #ecfdf5, #dcfce7); } .pl-res.ko { background: linear-gradient(135deg, #fef2f2, #fee2e2); }
.pl-res-ic { width: 54px; height: 54px; margin: 0 auto 8px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 28px; font-weight: 800; color: #fff; }
.pl-res.ok .pl-res-ic { background: #15803d; } .pl-res.ko .pl-res-ic { background: #dc2626; }
.pl-res-pct { font-size: 34px; font-weight: 800; color: #0f172a; font-variant-numeric: tabular-nums; }
.pl-res-l { font-size: 13px; font-weight: 600; color: #475569; margin-top: 3px; }
.pl-corrige-h { font-size: 13px; font-weight: 800; color: #0f172a; margin-bottom: 10px; }
.cor-item { display: flex; align-items: flex-start; gap: 10px; padding: 8px 0; border-bottom: 1px solid #f1f5f9; }
.cor-ic { flex-shrink: 0; width: 20px; height: 20px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 800; color: #fff; margin-top: 1px; }
.cor-ic.ok { background: #15803d; } .cor-ic.ko { background: #dc2626; }
.cor-main b { font-size: 13.5px; font-weight: 600; color: #0f172a; } .cor-bonne { display: block; font-size: 12.5px; color: #15803d; font-weight: 600; margin-top: 1px; }
@media (max-width: 720px) { .mf-grid { grid-template-columns: 1fr; } .mf-grid label.full2 { grid-column: 1; } .opt-row { flex-wrap: wrap; } }
</style>
