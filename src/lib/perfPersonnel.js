// Classement des opérateurs par TRS technique (ou rendement), extrait de
// RendementPersonnel.vue pour être réutilisé (ex. Vue d'ensemble) sans dupliquer
// la logique. Mêmes formules → mêmes résultats que la page « Performance du personnel ».

const MOTIFS = [
  ['format', 'arret_format_min', 'plan'], ['vdlg', 'arret_vdlg_min', 'plan'], ['vdlp', 'arret_vdlp_min', 'plan'],
  ['nettoyage', 'arret_nettoyage_min', 'plan'], ['maintenance', 'arret_maintenance_min', 'plan'],
  ['panne', 'arret_panne_min', 'subi'], ['attente', 'arret_attente_min', 'subi'],
  ['reglage', 'arret_reglage_min', 'subi'], ['autre', 'arret_autre_min', 'subi']
]
const COL_PLAN = MOTIFS.filter(m => m[2] === 'plan').map(m => m[1])
const splitNoms = v => String(v || '').split(/\s*,\s*/).map(x => x.trim()).filter(Boolean)

function accVide() { return { ouv: 0, fonct: 0, arrPlan: 0, theo: 0, prodPerf: 0, ecoule: 0, fonctPerf: 0, prodQual: 0, rebutsQual: 0 } }
function rendementDe(a) { if (a.theo > 0) return Math.min(1, a.prodPerf / a.theo); if (a.fonctPerf > 0) return Math.min(1, a.ecoule / a.fonctPerf); return null }
function qualiteDe(a) { return a.prodQual ? Math.max(0, (a.prodQual - a.rebutsQual) / a.prodQual) : 1 }
function dispoTechDe(a) { const req = Math.max(0, a.ouv - a.arrPlan); return req ? a.fonct / req : 0 }
function trsTechDe(a) { const r = rendementDe(a); if (r == null) return null; return dispoTechDe(a) * r * qualiteDe(a) }

export function classementPersonnel({ postes = [], cadences = [], metric = 'trsTech', minPostes = 5 } = {}) {
  const cadenceDe = (eq, pr) => {
    const c = cadences.find(x => x.equipement_id === eq && x.produit_id === pr)
    if (!c || c.cadence_nominale == null) return { value: 0, mode: 'debit' }
    const v = Number(c.cadence_nominale)
    if (c.mode === 'temps') return { value: v > 0 ? 60 / v : 0, mode: 'debit' }
    return { value: v, mode: c.mode || 'debit' }
  }
  function cumuler(a, s, to, tf, arrPlan, cd) {
    a.ouv += to; a.fonct += tf; a.arrPlan += arrPlan
    if (cd.mode === 'cycle') { a.ecoule += Number(s.production_realisee) || 0; a.fonctPerf += tf }
    else if (cd.value > 0) { a.theo += (tf / 60) * cd.value; a.prodPerf += Number(s.production_realisee) || 0; a.prodQual += Number(s.production_realisee) || 0; a.rebutsQual += Number(s.rebuts) || 0 }
  }
  const m = {}
  for (const s of postes) {
    const noms = splitNoms(s.fait_par); if (!noms.length) continue
    const to = s.temps_ouverture_min || 0
    let arr = 0, arrPlan = 0
    for (const mo of MOTIFS) arr += (s[mo[1]] || 0)
    for (const col of COL_PLAN) arrPlan += (s[col] || 0)
    const tf = Math.max(0, to - arr)
    const cd = cadenceDe(s.equipement_id, s.produit_id)
    for (const nom of noms) {
      if (!m[nom]) m[nom] = { nom, nbPostes: 0, glob: accVide() }
      m[nom].nbPostes++
      cumuler(m[nom].glob, s, to, tf, arrPlan, cd)
    }
  }
  const out = []
  for (const nom in m) {
    const e = m[nom]
    const rend = rendementDe(e.glob), trs = trsTechDe(e.glob)
    const score = metric === 'rendement' ? rend : trs
    if (e.nbPostes >= minPostes && score != null) out.push({ nom, nbPostes: e.nbPostes, score, rendement: rend, trsTech: trs })
  }
  return out.sort((a, b) => (b.score || 0) - (a.score || 0))
}
