<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'

const lots = ref([])
const circuit = ref({})          // ordre_id -> ligne ddl_circuit
const logs = ref({})             // ordre_id -> [log...]
const chargement = ref(true)
const tablesManquent = ref(false)
const msg = ref('')
const detailId = ref(null)
const agent = ref(localStorage.getItem('prodtrack-circuit-agent') || '')
watch(agent, v => { try { localStorage.setItem('prodtrack-circuit-agent', v) } catch (e) {} })

const ETAPES = [
  { k: 'recu', label: 'Reçu (vierge)', who: 'fab', n: '1' },
  { k: 'verif_fab', label: 'Vérif. Fabrication', who: 'fab', n: '2' },
  { k: 'aq_verif', label: 'AQ — vérification', who: 'aq', n: '3' },
  { k: 'rectif_fab', label: 'Rectification Fab', who: 'fab', n: '4' },
  { k: 'aq_archivage', label: 'AQ — archivage', who: 'aq', n: '5' },
  { k: 'archive', label: 'Archivé', who: 'done', n: '6' },
]
const etapeIdx = (k) => ETAPES.findIndex(e => e.k === k)
const ACTION_LABEL = { reception: 'Reçu (vierge)', prise_verif: 'Pris en vérif Fabrication', envoi_aq: 'Envoyé à AQ', retour_rectif: 'Renvoyé en rectification', renvoi_aq: 'Renvoyé à AQ', archivage: 'Archivé' }

async function fetchAllPaged(make) {
  const size = 1000; let from = 0, all = []
  for (;;) { const r = await make().range(from, from + size - 1); if (r.error) return { error: r.error, data: all }; all = all.concat(r.data || []); if (!r.data || r.data.length < size) break; from += size }
  return { data: all, error: null }
}

async function charger() {
  chargement.value = true; msg.value = ''
  const r = await fetchAllPaged(() => supabase.from('ordres_fabrication')
    .select('id, numero_lot, date_reception, ddl_verifie, ddl_verificateur, ddl_date_verification, ddl_reserve, ddl_aq_verifie, ddl_aq_verificateur, ddl_aq_date_verification, ddl_aq_reserve, produits(designation, code_pf)')
    .eq('actif', true).order('id', { ascending: false }))
  if (!r.error) lots.value = r.data || []
  try {
    const rc = await fetchAllPaged(() => supabase.from('ddl_circuit').select('*'))
    if (rc.error) { if (/relation|does not exist|schema cache|not find/i.test(rc.error.message || '')) tablesManquent.value = true }
    else { const m = {}; for (const c of rc.data) m[c.ordre_id] = c; circuit.value = m }
  } catch (e) {}
  await chargerLogs()
  chargement.value = false
}
async function chargerLogs() {
  try {
    const rl = await fetchAllPaged(() => supabase.from('ddl_circuit_log').select('*').order('date_evt', { ascending: true }))
    if (!rl.error) { const m = {}; for (const l of rl.data) (m[l.ordre_id] = m[l.ordre_id] || []).push(l); logs.value = m }
  } catch (e) {}
}
onMounted(charger)

function prodNom(of) { return (of.produits && (of.produits.designation || of.produits.code_pf)) || '—' }
function fmtDate(d) { if (!d) return '—'; const x = new Date(d); return isNaN(x) ? '—' : x.toLocaleDateString('fr-FR') }
function fmtDateH(d) { if (!d) return '—'; const x = new Date(d); if (isNaN(x)) return '—'; return x.toLocaleDateString('fr-FR') + ' ' + x.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) }
function jours(d) { if (!d) return null; return Math.floor((Date.now() - new Date(d).getTime()) / 86400000) }
function clsAge(j) { if (j == null) return 'ok'; if (j > 5) return 'bad'; if (j > 3) return 'warn'; return 'ok' }
function txtAge(j) { if (j == null) return '—'; return j <= 0 ? "auj." : j + ' j' }

// « Reçu (vierge) » = date_reception de l'OF (Ordres de fabrication). Les vérifs Fab/AQ
// déjà saisies positionnent automatiquement le dossier ; une ligne ddl_circuit explicite
// (transition faite ici) prend le pas sur cette déduction.
function baseEtape(of) {
  if (of.ddl_aq_verifie) return 'aq_archivage'
  if (of.ddl_verifie) return 'aq_verif'
  if (of.date_reception) return 'recu'
  return null
}
function baseDate(of, etape) {
  if (etape === 'aq_archivage') return of.ddl_aq_date_verification || of.ddl_date_verification || of.date_reception
  if (etape === 'aq_verif') return of.ddl_date_verification || of.date_reception
  return of.date_reception
}
const dossiers = computed(() => {
  const out = []
  for (const of of lots.value) {
    const c = circuit.value[of.id]
    const etape = c ? c.etape : baseEtape(of)
    if (!etape) continue                      // ni réceptionné ni vérifié → hors circuit
    const date_reception = of.date_reception || (c && c.date_reception) || null
    const date_entree = c ? c.date_entree_etape : baseDate(of, etape)
    out.push({ ...of, c: { etape, date_reception, date_entree_etape: date_entree, nb_rectifs: (c && c.nb_rectifs) || 0, receptionne_par: (c && c.receptionne_par) || null, _real: !!c } })
  }
  return out
})
function parEtape(k) {
  return dossiers.value.filter(d => d.c.etape === k)
    .sort((a, b) => new Date(a.c.date_entree_etape) - new Date(b.c.date_entree_etape))
}
const kEnCircuit = computed(() => dossiers.value.filter(d => d.c.etape !== 'archive').length)
const kFab = computed(() => dossiers.value.filter(d => ['recu', 'verif_fab', 'rectif_fab'].includes(d.c.etape)).length)
const kAQ = computed(() => dossiers.value.filter(d => ['aq_verif', 'aq_archivage'].includes(d.c.etape)).length)
const kRetard = computed(() => dossiers.value.filter(d => d.c.etape !== 'archive' && jours(d.c.date_entree_etape) > 5).length)
const tauxRectif = computed(() => {
  const avances = dossiers.value.filter(d => etapeIdx(d.c.etape) >= 2)
  if (!avances.length) return null
  return Math.round(avances.filter(d => (d.c.nb_rectifs || 0) > 0).length / avances.length * 100)
})

function actions(d) {
  switch (d.c.etape) {
    case 'recu': return [{ txt: '→ Vérif Fab', action: 'prise_verif', vers: 'verif_fab' }]
    case 'verif_fab': return [{ txt: '→ Envoyer à AQ', action: 'envoi_aq', vers: 'aq_verif' }]
    case 'aq_verif': return [{ txt: '✓ Archivage', action: 'renvoi_aq', vers: 'aq_archivage', cls: 'ok' }, { txt: '⟲ Rectif', action: 'retour_rectif', vers: 'rectif_fab', incRectif: true, note: true, cls: 'warn' }]
    case 'rectif_fab': return [{ txt: '→ Renvoyer à AQ', action: 'renvoi_aq', vers: 'aq_archivage' }]
    case 'aq_archivage': return [{ txt: '🗄 Archiver', action: 'archivage', vers: 'archive', cls: 'ok' }]
    default: return []
  }
}

async function avancer(d, a) {
  if (!agent.value.trim()) { msg.value = 'Renseigne ton nom (champ « Vous êtes ») avant d\'agir.'; return }
  let note = null
  if (a.note) { note = prompt('Réserves / motif de rectification :', ''); if (note === null) return }
  const de = d.c.etape
  const maj = { ordre_id: d.id, etape: a.vers, date_entree_etape: new Date().toISOString(), updated_at: new Date().toISOString() }
  if (!d.c._real && d.c.date_reception) maj.date_reception = d.c.date_reception  // conserve la date de réception OF à la 1re transition
  if (a.incRectif) maj.nb_rectifs = (d.c.nb_rectifs || 0) + 1
  const up = await supabase.from('ddl_circuit').upsert(maj, { onConflict: 'ordre_id' }).select('*').single()
  if (up.error) { msg.value = up.error.message; return }
  await supabase.from('ddl_circuit_log').insert({ ordre_id: d.id, action: a.action, de_etape: de, vers_etape: a.vers, agent: agent.value.trim(), note })
  circuit.value = { ...circuit.value, [d.id]: up.data }
  await chargerLogs()
}

const dossierDetail = computed(() => dossiers.value.find(d => d.id === detailId.value) || null)
function journal(d) { return [...(logs.value[d.id] || [])].reverse() }
</script>

<template>
  <div class="cir">
    <PageHeader title="Circuit du dossier de lot" tone="#334155"
      subtitle="Suivi de chaque dossier de sa réception (vierge) à l'archivage — Fabrication ↔ AQ." />

    <p v-if="tablesManquent" class="alert">Tables du circuit absentes — exécute la migration <code>046_ddl_circuit.sql</code>, puis recharge.</p>
    <p v-if="msg" class="alert">{{ msg }}</p>

    <!-- barre : agent + rappel réception -->
    <div class="cir-bar">
      <label class="cir-agent">Vous êtes
        <input v-model="agent" placeholder="votre nom" />
      </label>
      <span class="cir-hint">L'étape <b>« Reçu (vierge) »</b> reprend la <b>Date de réception</b> de l'OF (Ordres de fabrication). Fais ensuite avancer chaque dossier avec les boutons des cartes.</span>
    </div>

    <!-- KPIs -->
    <div class="cir-kpis">
      <div class="cir-kpi"><div class="kl">En circuit</div><div class="kv">{{ kEnCircuit }}</div><div class="km">non archivés</div></div>
      <div class="cir-kpi k-fab"><div class="kl">Côté Fabrication</div><div class="kv">{{ kFab }}</div><div class="km">réception, vérif, rectif</div></div>
      <div class="cir-kpi k-aq"><div class="kl">Côté AQ</div><div class="kv">{{ kAQ }}</div><div class="km">vérif + archivage</div></div>
      <div class="cir-kpi k-ret"><div class="kl">En retard (&gt; 5 j)</div><div class="kv" :class="{ bad: kRetard }">{{ kRetard }}</div><div class="km">à relancer</div></div>
      <div class="cir-kpi k-ok"><div class="kl">Taux de rectification</div><div class="kv">{{ tauxRectif == null ? '—' : tauxRectif + ' %' }}</div><div class="km">dossiers renvoyés</div></div>
    </div>

    <p v-if="chargement" class="muted">Chargement…</p>

    <!-- Kanban -->
    <div v-else class="cir-board">
      <div v-for="e in ETAPES" :key="e.k" class="cir-col" :class="'c-' + e.who">
        <div class="cir-ch">
          <div class="nm">{{ e.n }} · {{ e.label }}</div>
          <div class="meta"><span class="who" :class="e.who">{{ e.who === 'fab' ? 'FAB' : e.who === 'aq' ? 'AQ' : 'OK' }}</span><span class="cnt">{{ parEtape(e.k).length }}</span></div>
        </div>
        <div class="cir-cards">
          <div v-for="d in parEtape(e.k)" :key="d.id" class="cir-card" :class="d.c.etape === 'archive' ? 'done' : e.who" @click="detailId = d.id">
            <div class="lot">{{ d.numero_lot }}</div>
            <div class="pr">{{ prodNom(d) }}</div>
            <div v-if="d.c.etape === 'aq_verif' && d.ddl_aq_reserve" class="flag">réserves AQ</div>
            <div v-if="(d.c.nb_rectifs || 0) > 0 && d.c.etape !== 'archive'" class="flag warn">⟲ {{ d.c.nb_rectifs }} rectif</div>
            <div class="card-b">
              <span class="age" :class="d.c.etape === 'archive' ? 'done' : clsAge(jours(d.c.date_entree_etape))">{{ d.c.etape === 'archive' ? 'archivé' : txtAge(jours(d.c.date_entree_etape)) }}</span>
              <span class="acts" @click.stop>
                <button v-for="a in actions(d)" :key="a.action + a.vers" class="act" :class="a.cls || ''" @click="avancer(d, a)">{{ a.txt }}</button>
              </span>
            </div>
          </div>
          <div v-if="!parEtape(e.k).length" class="cir-empty">—</div>
        </div>
      </div>
    </div>

    <!-- Détail / parcours -->
    <div v-if="dossierDetail" class="cir-ov" @click.self="detailId = null">
      <div class="cir-dlg">
        <div class="cir-dlg-h">
          <div><h3>Lot {{ dossierDetail.numero_lot }}</h3><div class="sub">{{ prodNom(dossierDetail) }}</div></div>
          <button class="cir-x" @click="detailId = null">×</button>
        </div>
        <div class="cir-frise">
          <template v-for="(e, i) in ETAPES" :key="e.k">
            <div class="fr" :class="{ done: etapeIdx(dossierDetail.c.etape) > i, cur: dossierDetail.c.etape === e.k }">{{ e.label }}</div>
            <span v-if="i < ETAPES.length - 1" class="fr-arw">→</span>
          </template>
        </div>
        <div class="cir-journal">
          <div class="jt">Journal d'audit</div>
          <div v-if="!journal(dossierDetail).length" class="muted">Aucun événement.</div>
          <div v-for="(l, i) in journal(dossierDetail)" :key="i" class="jrow">
            <span class="jd">{{ fmtDateH(l.date_evt) }}</span>
            <span class="ja">{{ ACTION_LABEL[l.action] || l.action }}</span>
            <span class="jag">{{ l.agent || '—' }}</span>
            <span v-if="l.note" class="jn">« {{ l.note }} »</span>
          </div>
        </div>
        <div class="cir-dlg-info">
          <span>Reçu : <b>{{ fmtDate(dossierDetail.c.date_reception) }}</b> ({{ dossierDetail.c.receptionne_par || '—' }})</span>
          <span v-if="dossierDetail.ddl_verifie">Vérif Fab : <b>{{ fmtDate(dossierDetail.ddl_date_verification) }}</b> ({{ dossierDetail.ddl_verificateur || '—' }})</span>
          <span v-if="dossierDetail.ddl_aq_verifie">Vérif AQ : <b>{{ fmtDate(dossierDetail.ddl_aq_date_verification) }}</b> ({{ dossierDetail.ddl_aq_verificateur || '—' }})</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cir { padding: 14px 20px 28px; }
.alert { background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; border-radius: 10px; padding: 9px 13px; font-size: 12.5px; margin-bottom: 12px; }
.alert code { background: #fff; padding: 1px 5px; border-radius: 5px; }
.muted { color: #94a3b8; font-size: 13px; padding: 10px 2px; }

.cir-bar { display: flex; gap: 14px; align-items: flex-start; flex-wrap: wrap; margin-bottom: 14px; }
.cir-agent { display: flex; flex-direction: column; gap: 3px; font-size: 11px; font-weight: 700; color: #475569; }
.cir-agent input { border: 1px solid #e2e8f0; border-radius: 8px; padding: 7px 10px; font-size: 13px; min-width: 150px; }
.cir-hint { flex: 1; min-width: 260px; align-self: center; font-size: 11.5px; color: #64748b; line-height: 1.5; }
.cir-hint b { color: #334155; }

.cir-kpis { display: grid; grid-template-columns: repeat(5, 1fr); gap: 11px; margin-bottom: 16px; }
.cir-kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 13px; padding: 12px 14px; border-left: 4px solid #64748b; }
.cir-kpi.k-fab { border-left-color: #d97706; } .cir-kpi.k-aq { border-left-color: #2563eb; } .cir-kpi.k-ret { border-left-color: #dc2626; } .cir-kpi.k-ok { border-left-color: #16a34a; }
.cir-kpi .kl { font-size: 10.5px; color: #64748b; font-weight: 600; }
.cir-kpi .kv { font-size: 22px; font-weight: 850; color: #0f172a; margin-top: 4px; font-variant-numeric: tabular-nums; }
.cir-kpi .kv.bad { color: #dc2626; }
.cir-kpi .km { font-size: 10px; color: #94a3b8; margin-top: 2px; }

.cir-board { display: grid; grid-template-columns: repeat(6, 1fr); gap: 10px; align-items: start; }
.cir-col { background: #f8fafc; border: 1px solid #e9eef4; border-radius: 13px; display: flex; flex-direction: column; min-height: 320px; }
.cir-ch { padding: 10px 11px; border-bottom: 1px solid #e9eef4; border-radius: 13px 13px 0 0; }
.cir-ch .nm { font-size: 11.5px; font-weight: 800; color: #334155; line-height: 1.25; }
.cir-ch .meta { display: flex; align-items: center; gap: 6px; margin-top: 5px; }
.cir-col.c-fab .cir-ch { background: #fff7ed; } .cir-col.c-aq .cir-ch { background: #eff4ff; } .cir-col.c-done .cir-ch { background: #f0fdf4; }
.who { font-size: 8.5px; font-weight: 800; letter-spacing: .03em; padding: 1px 6px; border-radius: 5px; color: #fff; }
.who.fab { background: #d97706; } .who.aq { background: #2563eb; } .who.done { background: #16a34a; }
.cnt { margin-left: auto; font-size: 12px; font-weight: 850; color: #0f172a; }
.cir-cards { padding: 8px; display: flex; flex-direction: column; gap: 7px; }
.cir-card { background: #fff; border: 1px solid #e9eef4; border-radius: 9px; padding: 8px 9px; border-left: 3px solid #cbd5e1; cursor: pointer; }
.cir-card:hover { border-color: #cbd5e1; box-shadow: 0 2px 8px rgba(15,23,42,.06); }
.cir-card.fab { border-left-color: #f59e0b; } .cir-card.aq { border-left-color: #3b82f6; } .cir-card.done { border-left-color: #22c55e; }
.cir-card .lot { font-size: 12px; font-weight: 800; color: #0f172a; }
.cir-card .pr { font-size: 10px; color: #64748b; margin-top: 1px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cir-card .flag { font-size: 9px; font-weight: 800; color: #b91c1c; margin-top: 4px; }
.cir-card .flag.warn { color: #b45309; }
.card-b { display: flex; align-items: center; gap: 6px; margin-top: 6px; flex-wrap: wrap; }
.age { font-size: 9px; font-weight: 800; padding: 1px 6px; border-radius: 10px; }
.age.ok { background: #dcfce7; color: #15803d; } .age.warn { background: #fef3c7; color: #92400e; } .age.bad { background: #fee2e2; color: #b91c1c; } .age.done { background: #ecfdf5; color: #15803d; }
.acts { margin-left: auto; display: flex; gap: 4px; }
.act { font-size: 9.5px; font-weight: 800; border: 1px solid #e2e8f0; background: #fff; color: #334155; border-radius: 7px; padding: 3px 7px; cursor: pointer; white-space: nowrap; }
.act:hover { border-color: #94a3b8; }
.act.ok { background: #16a34a; border-color: #16a34a; color: #fff; }
.act.warn { background: #fff7ed; border-color: #fdba74; color: #b45309; }
.cir-empty { color: #cbd5e1; font-size: 11px; text-align: center; padding: 14px 0; }

.cir-ov { position: fixed; inset: 0; background: rgba(15,23,42,.45); display: flex; align-items: center; justify-content: center; z-index: 60; padding: 20px; }
.cir-dlg { background: #fff; border-radius: 16px; width: 760px; max-width: 100%; max-height: 90vh; overflow: auto; padding: 18px 20px; }
.cir-dlg-h { display: flex; align-items: flex-start; gap: 10px; }
.cir-dlg-h h3 { font-size: 16px; font-weight: 800; color: #0f172a; }
.cir-dlg-h .sub { font-size: 12px; color: #64748b; margin-top: 2px; }
.cir-x { margin-left: auto; border: none; background: none; font-size: 24px; color: #94a3b8; cursor: pointer; line-height: 1; }
.cir-frise { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin: 14px 0; }
.fr { font-size: 11px; font-weight: 700; color: #64748b; background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 8px; padding: 6px 10px; }
.fr.done { background: #f0fdf4; border-color: #bbf7d0; color: #15803d; }
.fr.cur { background: #eff6ff; border-color: #bfdbfe; color: #1e40af; box-shadow: 0 0 0 2px #dbeafe; }
.fr-arw { color: #cbd5e1; font-weight: 800; }
.cir-journal { border-top: 1px solid #eef2f6; padding-top: 12px; }
.jt { font-size: 12px; font-weight: 800; color: #0f172a; margin-bottom: 8px; }
.jrow { display: flex; gap: 10px; align-items: baseline; font-size: 12px; padding: 5px 0; border-bottom: 1px solid #f6f8fb; flex-wrap: wrap; }
.jd { color: #94a3b8; font-variant-numeric: tabular-nums; min-width: 120px; }
.ja { font-weight: 700; color: #334155; }
.jag { color: #2563eb; font-weight: 600; }
.jn { color: #b45309; font-style: italic; }
.cir-dlg-info { display: flex; gap: 16px; flex-wrap: wrap; margin-top: 12px; padding-top: 10px; border-top: 1px solid #eef2f6; font-size: 11.5px; color: #64748b; }
.cir-dlg-info b { color: #0f172a; }
@media (max-width: 1100px) { .cir-kpis { grid-template-columns: repeat(2, 1fr); } .cir-board { grid-template-columns: 1fr; } }
</style>
