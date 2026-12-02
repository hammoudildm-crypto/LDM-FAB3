<script setup>
import { ref, reactive, computed, inject, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'
import { getProduits, getAteliers } from '../referentiels'

const peutEditer = inject('peutEditer', ref(true))
const num = (v, d = 0) => { const n = Number(v); return isFinite(n) ? n : d }
async function fetchAllPaged(make) { const page = 1000; let from = 0, all = []; while (true) { const { data, error } = await make().range(from, from + page - 1); if (error || !data || !data.length) break; all = all.concat(data); if (data.length < page) break; from += page } return all }
async function safe(make) { try { return await fetchAllPaged(make) } catch (e) { return [] } }
const fmtDA = (n) => { const v = Number(n) || 0; const a = Math.abs(v).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return (v < 0 ? '(' + a + ')' : a) + ' DA' }
const fmtPct = (n) => (num(n) >= 0 ? '+' : '') + num(n).toFixed(1) + ' %'

const CAT_IND = { mo: ["Main d'œuvre", '#2563eb'], machine: ['Machine', '#7c3aed'], energie: ['Énergie', '#b45309'], frais_generaux: ['Frais généraux', '#0891b2'], autre: ['Autre', '#64748b'] }
const CAT_CHARGE = { matieres: 'Matières', conditionnement: 'Conditionnement', mo: "Main d'œuvre", machine: 'Machine', energie: 'Énergie', frais_generaux: 'Frais généraux', maintenance: 'Maintenance', nonqualite: 'Non-qualité', autre: 'Autre' }
const TYPE_LIGNE = { matiere: 'Matière première', conditionnement: 'Conditionnement' }
const STRUCT = [['matieres', 'Matières', '#16a34a'], ['condi', 'Conditionnement', '#0891b2'], ['mo', "Main d'œuvre", '#2563eb'], ['machine', 'Machine', '#7c3aed'], ['energie', 'Énergie', '#b45309'], ['fg', 'Frais généraux', '#64748b'], ['nq', 'Non-qualité', '#dc2626']]

const produits = ref([]), ateliers = ref([])
const inducteurs = ref([]), fiches = ref([]), lignes = ref([]), charges = ref([])
const chargement = ref(false)
const atelierNom = (id) => { const a = ateliers.value.find(x => String(x.id) === String(id)); return a ? (a.nom || a.code) : '—' }
const produitLabel = (id) => { const p = produits.value.find(x => String(x.id) === String(id)); return p ? ((p.code_pf ? p.code_pf + ' — ' : '') + (p.designation || '')) : '' }

async function chargerTout() {
  chargement.value = true
  const [pr, at, ind, fi, li, ch] = await Promise.all([
    getProduits(), getAteliers(),
    safe(() => supabase.from('cout_inducteurs').select('*').eq('actif', true)),
    safe(() => supabase.from('cout_fiches').select('*').eq('actif', true)),
    safe(() => supabase.from('cout_fiche_lignes').select('*').eq('actif', true)),
    safe(() => supabase.from('cout_charges').select('*').eq('actif', true))
  ])
  produits.value = pr || []; ateliers.value = at || []
  inducteurs.value = ind || []; lignes.value = li || []; charges.value = ch || []
  fiches.value = (fi || []).sort((a, b) => String(a.libelle || '').localeCompare(String(b.libelle || '')))
  chargement.value = false
}
onMounted(chargerTout)

// ===================== COSTING =====================
const lignesDe = (fid, type) => lignes.value.filter(l => String(l.fiche_id) === String(fid) && (!type || l.type === type))
const coutLignes = (fid, type) => lignesDe(fid, type).reduce((s, l) => s + num(l.quantite) * num(l.cout_unitaire), 0)
function coutsFiche(f) {
  const matieres = coutLignes(f.id, 'matiere'), condi = coutLignes(f.id, 'conditionnement')
  const mo = num(f.mo_heures) * num(f.mo_taux), machine = num(f.machine_heures) * num(f.machine_taux), energie = num(f.energie_montant)
  const direct = matieres + condi + mo + machine + energie
  const fg = direct * num(f.frais_taux) / 100, nq = num(f.nonqualite_montant)
  const total = direct + fg + nq, lot = num(f.taille_lot)
  return { matieres, condi, mo, machine, energie, direct, fg, nq, total, unitaire: lot > 0 ? total / lot : 0, lot }
}

const onglet = ref('revient')

// ===================== TAB 1 — COÛT DE REVIENT =====================
const fRech = ref('')
const fichesFiltrees = computed(() => { const t = fRech.value.trim().toLowerCase(); return fiches.value.filter(f => !t || (f.libelle || '').toLowerCase().includes(t) || produitLabel(f.produit_id).toLowerCase().includes(t)) })
const editId = ref(null)
const editFiche = computed(() => fiches.value.find(f => String(f.id) === String(editId.value)) || null)
const FDEF = { libelle: '', produit_id: '', taille_lot: 0, mo_heures: 0, mo_taux: 0, machine_heures: 0, machine_taux: 0, energie_montant: 0, frais_taux: 0, nonqualite_montant: 0, note: '' }
const fForm = reactive({ ...FDEF })
async function fNouvelle() {
  const r = await supabase.from('cout_fiches').insert({ libelle: 'Nouvelle fiche', taille_lot: 0 }).select('id').maybeSingle()
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  await chargerTout(); editId.value = r.data ? r.data.id : null
  if (editFiche.value) Object.assign(fForm, pick(editFiche.value))
}
function pick(f) { return { libelle: f.libelle || '', produit_id: f.produit_id || '', taille_lot: f.taille_lot ?? 0, mo_heures: f.mo_heures ?? 0, mo_taux: f.mo_taux ?? 0, machine_heures: f.machine_heures ?? 0, machine_taux: f.machine_taux ?? 0, energie_montant: f.energie_montant ?? 0, frais_taux: f.frais_taux ?? 0, nonqualite_montant: f.nonqualite_montant ?? 0, note: f.note || '' } }
function fEditer(f) { editId.value = f.id; Object.assign(fForm, pick(f)) }
function fProduitChange() { const p = produits.value.find(x => String(x.id) === String(fForm.produit_id)); if (p && p.taille_lot && !num(fForm.taille_lot)) fForm.taille_lot = num(p.taille_lot) }
async function fEnregistrer() {
  const r = await supabase.from('cout_fiches').update({ libelle: fForm.libelle || null, produit_id: fForm.produit_id || null, taille_lot: num(fForm.taille_lot), mo_heures: num(fForm.mo_heures), mo_taux: num(fForm.mo_taux), machine_heures: num(fForm.machine_heures), machine_taux: num(fForm.machine_taux), energie_montant: num(fForm.energie_montant), frais_taux: num(fForm.frais_taux), nonqualite_montant: num(fForm.nonqualite_montant), note: fForm.note || null }).eq('id', editId.value)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  await chargerTout()
}
async function fSupprimer(f) { if (!confirm('Supprimer cette fiche de coût ?')) return; await supabase.from('cout_fiches').update({ actif: false }).eq('id', f.id); await supabase.from('cout_fiche_lignes').update({ actif: false }).eq('fiche_id', f.id); if (editId.value === f.id) editId.value = null; await chargerTout() }
function fFermer() { editId.value = null }
// taux rapides depuis inducteurs
const indDe = (cat) => inducteurs.value.filter(i => i.categorie === cat)
function appliquerTaux(champ, id) { const i = inducteurs.value.find(x => String(x.id) === String(id)); if (i) fForm[champ] = num(i.cout_unitaire) }

// lignes matières / conditionnement
const LDEF = () => ({ id: null, type: 'matiere', libelle: '', quantite: 0, unite: '', cout_unitaire: 0 })
const lForm = reactive(LDEF())
const lOpen = ref(false)
function lNouvelle(type) { Object.assign(lForm, LDEF()); lForm.type = type; lOpen.value = true }
function lEditer(l) { Object.assign(lForm, { id: l.id, type: l.type, libelle: l.libelle || '', quantite: l.quantite ?? 0, unite: l.unite || '', cout_unitaire: l.cout_unitaire ?? 0 }); lOpen.value = true }
async function lEnregistrer() {
  if (!lForm.libelle) { alert('Saisis un libellé.'); return }
  const row = { fiche_id: num(editId.value), type: lForm.type, libelle: lForm.libelle, quantite: num(lForm.quantite), unite: lForm.unite || null, cout_unitaire: num(lForm.cout_unitaire) }
  const r = lForm.id ? await supabase.from('cout_fiche_lignes').update(row).eq('id', lForm.id) : await supabase.from('cout_fiche_lignes').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  lOpen.value = false; await chargerTout()
}
async function lSupprimer(l) { if (!confirm('Supprimer cette ligne ?')) return; await supabase.from('cout_fiche_lignes').update({ actif: false }).eq('id', l.id); await chargerTout() }
const coutsEdit = computed(() => editFiche.value ? coutsFiche({ ...editFiche.value, ...fForm }) : null)

// ===================== TAB 2 — CHARGES vs BUDGET =====================
const moisCourant = new Date().toISOString().slice(0, 7)
const cPeriode = ref(moisCourant), cAtelier = ref('')
const chargesFiltrees = computed(() => charges.value.filter(c => (!cPeriode.value || c.periode === cPeriode.value) && (!cAtelier.value || String(c.atelier_id) === cAtelier.value)))
const chargesTotal = computed(() => { let b = 0, r = 0; for (const c of chargesFiltrees.value) { b += num(c.budget); r += num(c.reel) } return { budget: b, reel: r, ecart: r - b, pct: b ? (r - b) / b * 100 : 0 } })
const CDEF = () => ({ id: null, periode: cPeriode.value, atelier_id: '', categorie: 'matieres', budget: 0, reel: 0, note: '' })
const cForm = reactive(CDEF())
const cOpen = ref(false)
function cNouvelle() { Object.assign(cForm, CDEF()); cOpen.value = true }
function cEditer(c) { Object.assign(cForm, { id: c.id, periode: c.periode || cPeriode.value, atelier_id: c.atelier_id || '', categorie: c.categorie || 'matieres', budget: c.budget ?? 0, reel: c.reel ?? 0, note: c.note || '' }); cOpen.value = true }
async function cEnregistrer() {
  const row = { periode: cForm.periode || null, atelier_id: cForm.atelier_id || null, categorie: cForm.categorie, budget: num(cForm.budget), reel: num(cForm.reel), note: cForm.note || null }
  const r = cForm.id ? await supabase.from('cout_charges').update(row).eq('id', cForm.id) : await supabase.from('cout_charges').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  cOpen.value = false; await chargerTout()
}
async function cSupprimer(c) { if (!confirm('Supprimer cette ligne de charge ?')) return; await supabase.from('cout_charges').update({ actif: false }).eq('id', c.id); await chargerTout() }
const periodesConnues = computed(() => [...new Set(charges.value.map(c => c.periode).filter(Boolean))].sort().reverse())

// ===================== TAB 3 — INDUCTEURS =====================
const IDEF = () => ({ id: null, libelle: '', categorie: 'mo', unite: '', cout_unitaire: 0, atelier_id: '' })
const iForm = reactive(IDEF())
const iOpen = ref(false)
function iNouveau() { Object.assign(iForm, IDEF()); iOpen.value = true }
function iEditer(i) { Object.assign(iForm, { id: i.id, libelle: i.libelle || '', categorie: i.categorie || 'mo', unite: i.unite || '', cout_unitaire: i.cout_unitaire ?? 0, atelier_id: i.atelier_id || '' }); iOpen.value = true }
async function iEnregistrer() {
  if (!iForm.libelle) { alert('Saisis un libellé.'); return }
  const row = { libelle: iForm.libelle, categorie: iForm.categorie, unite: iForm.unite || null, cout_unitaire: num(iForm.cout_unitaire), atelier_id: iForm.atelier_id || null }
  const r = iForm.id ? await supabase.from('cout_inducteurs').update(row).eq('id', iForm.id) : await supabase.from('cout_inducteurs').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  iOpen.value = false; await chargerTout()
}
async function iSupprimer(i) { if (!confirm('Supprimer cet inducteur ?')) return; await supabase.from('cout_inducteurs').update({ actif: false }).eq('id', i.id); await chargerTout() }

// ===================== TAB 4 — TABLEAU DE BORD =====================
const db = computed(() => {
  const cs = fiches.value.map(coutsFiche)
  const avecTotal = cs.filter(c => c.total > 0)
  const coutMoyen = avecTotal.length ? avecTotal.reduce((s, c) => s + c.unitaire, 0) / avecTotal.length : 0
  const struct = {}; let structTot = 0
  for (const [k] of STRUCT) { struct[k] = cs.reduce((s, c) => s + c[k], 0); structTot += struct[k] }
  // charges : par atelier + par catégorie (période filtrée du dashboard = toutes périodes)
  const parAtelier = {}, parCat = {}
  let budgetTot = 0, reelTot = 0, nqReel = 0
  for (const c of charges.value) {
    const a = atelierNom(c.atelier_id); parAtelier[a] = (parAtelier[a] || 0) + num(c.reel)
    if (!parCat[c.categorie]) parCat[c.categorie] = { budget: 0, reel: 0 }
    parCat[c.categorie].budget += num(c.budget); parCat[c.categorie].reel += num(c.reel)
    budgetTot += num(c.budget); reelTot += num(c.reel)
    if (c.categorie === 'nonqualite') nqReel += num(c.reel)
  }
  const nqFiches = cs.reduce((s, c) => s + c.nq, 0)
  return {
    nbFiches: fiches.value.length, coutMoyen, struct, structTot,
    parAtelier: Object.entries(parAtelier).sort((a, b) => b[1] - a[1]),
    parCat: Object.entries(parCat).map(([k, v]) => ({ cat: k, ...v, ecart: v.reel - v.budget, pct: v.budget ? (v.reel - v.budget) / v.budget * 100 : 0 })).sort((a, b) => b.reel - a.reel),
    budgetTot, reelTot, ecartTot: reelTot - budgetTot, pctTot: budgetTot ? (reelTot - budgetTot) / budgetTot * 100 : 0,
    nonQualite: nqReel + nqFiches
  }
})
const maxAtelier = computed(() => Math.max(1, ...db.value.parAtelier.map(a => a[1])))
</script>

<template>
  <div class="cg">
    <PageHeader title="Contrôle de gestion — Coûts" tone="green" subtitle="Coût de revient par produit, suivi des charges réelles vs budget par atelier, et tableau de bord des coûts." />

    <div class="ctab-bar">
      <button class="ctab" :class="{ on: onglet === 'revient' }" @click="onglet = 'revient'">Coût de revient</button>
      <button class="ctab" :class="{ on: onglet === 'charges' }" @click="onglet = 'charges'">Charges vs budget</button>
      <button class="ctab" :class="{ on: onglet === 'inducteurs' }" @click="onglet = 'inducteurs'">Inducteurs &amp; taux</button>
      <button class="ctab" :class="{ on: onglet === 'tb' }" @click="onglet = 'tb'">Tableau de bord</button>
    </div>

    <!-- ===================== COÛT DE REVIENT ===================== -->
    <template v-if="onglet === 'revient'">
      <section class="card">
        <div class="sec-head">
          <input v-model="fRech" class="f-in" type="search" placeholder="Rechercher une fiche / produit…" />
          <button v-if="peutEditer" class="btn primary" @click="fNouvelle">+ Nouvelle fiche</button>
        </div>
        <p v-if="chargement" class="muted">Chargement…</p>
        <table v-else-if="fichesFiltrees.length" class="tbl">
          <thead><tr><th>Fiche</th><th>Produit</th><th class="r">Lot (boîtes)</th><th class="r">Coût de revient</th><th class="r">Coût / boîte</th><th></th></tr></thead>
          <tbody>
            <tr v-for="f in fichesFiltrees" :key="f.id" :class="{ sel: editId === f.id }">
              <td class="b">{{ f.libelle || '—' }}</td>
              <td>{{ produitLabel(f.produit_id) || '—' }}</td>
              <td class="r">{{ num(f.taille_lot).toLocaleString('fr-FR') }}</td>
              <td class="r b">{{ fmtDA(coutsFiche(f).total) }}</td>
              <td class="r b" style="color:#059669">{{ coutsFiche(f).lot > 0 ? fmtDA(coutsFiche(f).unitaire) : '—' }}</td>
              <td class="qt-act"><button class="btn xs" @click="fEditer(f)">Ouvrir</button><button v-if="peutEditer" class="ic del" @click="fSupprimer(f)" title="Supprimer">🗑</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted">Aucune fiche de coût. <template v-if="peutEditer">Crée une fiche pour calculer le coût de revient d'un produit.</template></p>
      </section>

      <!-- Éditeur de fiche -->
      <section v-if="editFiche" class="card">
        <div class="sec-head"><h3 class="ct">Fiche — {{ fForm.libelle || 'sans titre' }}</h3><button class="lk" @click="fFermer">Fermer ✕</button></div>
        <div class="mf-grid">
          <label class="full2">Libellé<input v-model="fForm.libelle" placeholder="Ex. Paracétamol 500 mg — 20 cp" /></label>
          <label>Produit<select v-model="fForm.produit_id" @change="fProduitChange"><option value="">—</option><option v-for="p in produits" :key="p.id" :value="String(p.id)">{{ (p.code_pf ? p.code_pf + ' — ' : '') + (p.designation || '') }}</option></select></label>
          <label>Taille de lot (boîtes)<input type="number" v-model="fForm.taille_lot" min="0" /></label>
        </div>

        <!-- Lignes matières / conditionnement -->
        <div class="sub">
          <div class="sub-head"><span>Matières premières & conditionnement</span><span v-if="peutEditer"><button class="btn xs" @click="lNouvelle('matiere')">+ Matière</button> <button class="btn xs" @click="lNouvelle('conditionnement')">+ Conditionnement</button></span></div>
          <div v-if="lOpen" class="miniform">
            <div class="mf-grid">
              <label>Type<select v-model="lForm.type"><option v-for="(lab, k) in TYPE_LIGNE" :key="k" :value="k">{{ lab }}</option></select></label>
              <label class="full2">Libellé<input v-model="lForm.libelle" placeholder="API, excipient, étui, notice…" /></label>
              <label>Quantité / lot<input type="number" v-model="lForm.quantite" /></label>
              <label>Unité<input v-model="lForm.unite" placeholder="kg, u, L…" /></label>
              <label>Coût unitaire<input type="number" v-model="lForm.cout_unitaire" /></label>
            </div>
            <div class="mf-act"><button class="btn" @click="lOpen = false">Annuler</button><button class="btn primary" @click="lEnregistrer">Enregistrer la ligne</button></div>
          </div>
          <table v-if="lignesDe(editId).length" class="tbl sm">
            <thead><tr><th>Type</th><th>Libellé</th><th class="r">Qté</th><th>Unité</th><th class="r">Coût unit.</th><th class="r">Montant</th><th></th></tr></thead>
            <tbody>
              <tr v-for="l in lignesDe(editId)" :key="l.id">
                <td><span class="bdg">{{ TYPE_LIGNE[l.type] || l.type }}</span></td>
                <td>{{ l.libelle }}</td><td class="r">{{ num(l.quantite).toLocaleString('fr-FR') }}</td><td>{{ l.unite || '—' }}</td>
                <td class="r">{{ fmtDA(l.cout_unitaire) }}</td><td class="r b">{{ fmtDA(num(l.quantite) * num(l.cout_unitaire)) }}</td>
                <td class="qt-act"><button v-if="peutEditer" class="ic" @click="lEditer(l)">✎</button><button v-if="peutEditer" class="ic del" @click="lSupprimer(l)">🗑</button></td>
              </tr>
            </tbody>
          </table>
          <p v-else class="muted sm">Aucune ligne. Ajoute les matières premières et articles de conditionnement du lot.</p>
        </div>

        <!-- MO / Machine / Énergie / FG / NQ -->
        <div class="sub">
          <div class="sub-head"><span>Main d'œuvre, machine, énergie & frais</span></div>
          <div class="mf-grid">
            <label>MO — heures / lot<input type="number" v-model="fForm.mo_heures" /></label>
            <label>MO — taux (DA/h)<input type="number" v-model="fForm.mo_taux" /></label>
            <label v-if="indDe('mo').length">Taux MO depuis inducteur<select @change="appliquerTaux('mo_taux', $event.target.value)"><option value="">—</option><option v-for="i in indDe('mo')" :key="i.id" :value="String(i.id)">{{ i.libelle }} ({{ fmtDA(i.cout_unitaire) }})</option></select></label>
            <label>Machine — heures / lot<input type="number" v-model="fForm.machine_heures" /></label>
            <label>Machine — taux (DA/h)<input type="number" v-model="fForm.machine_taux" /></label>
            <label v-if="indDe('machine').length">Taux machine depuis inducteur<select @change="appliquerTaux('machine_taux', $event.target.value)"><option value="">—</option><option v-for="i in indDe('machine')" :key="i.id" :value="String(i.id)">{{ i.libelle }} ({{ fmtDA(i.cout_unitaire) }})</option></select></label>
            <label>Énergie / utilités (DA)<input type="number" v-model="fForm.energie_montant" /></label>
            <label>Frais généraux (% coût direct)<input type="number" v-model="fForm.frais_taux" /></label>
            <label>Non-qualité (DA)<input type="number" v-model="fForm.nonqualite_montant" /></label>
          </div>
          <div class="mf-act"><button class="btn primary" @click="fEnregistrer">Enregistrer la fiche</button></div>
        </div>

        <!-- Synthèse -->
        <div v-if="coutsEdit" class="synth">
          <div class="synth-rows">
            <div class="sr"><span>Matières premières</span><b>{{ fmtDA(coutsEdit.matieres) }}</b></div>
            <div class="sr"><span>Conditionnement</span><b>{{ fmtDA(coutsEdit.condi) }}</b></div>
            <div class="sr"><span>Main d'œuvre</span><b>{{ fmtDA(coutsEdit.mo) }}</b></div>
            <div class="sr"><span>Machine</span><b>{{ fmtDA(coutsEdit.machine) }}</b></div>
            <div class="sr"><span>Énergie / utilités</span><b>{{ fmtDA(coutsEdit.energie) }}</b></div>
            <div class="sr tot"><span>Coût direct</span><b>{{ fmtDA(coutsEdit.direct) }}</b></div>
            <div class="sr"><span>Frais généraux ({{ num(fForm.frais_taux) }} %)</span><b>{{ fmtDA(coutsEdit.fg) }}</b></div>
            <div class="sr"><span>Coût de non-qualité</span><b>{{ fmtDA(coutsEdit.nq) }}</b></div>
          </div>
          <div class="synth-big">
            <div class="sb"><div class="sb-l">Coût de revient du lot</div><div class="sb-v">{{ fmtDA(coutsEdit.total) }}</div></div>
            <div class="sb hl"><div class="sb-l">Coût de revient / boîte</div><div class="sb-v">{{ coutsEdit.lot > 0 ? fmtDA(coutsEdit.unitaire) : '— (saisir la taille de lot)' }}</div></div>
          </div>
          <div class="bar">
            <div v-for="[k, lab, col] in STRUCT" :key="k" class="bar-seg" :style="{ width: (coutsEdit.total > 0 ? coutsEdit[k] / coutsEdit.total * 100 : 0) + '%', background: col }" :title="lab + ' : ' + fmtDA(coutsEdit[k])"></div>
          </div>
        </div>
      </section>
    </template>

    <!-- ===================== CHARGES vs BUDGET ===================== -->
    <template v-else-if="onglet === 'charges'">
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ fmtDA(chargesTotal.budget) }}</div><div class="tile-l">Budget</div></div>
        <div class="tile"><div class="tile-v">{{ fmtDA(chargesTotal.reel) }}</div><div class="tile-l">Réel</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: chargesTotal.ecart > 0 ? '#dc2626' : '#15803d' }">{{ fmtDA(chargesTotal.ecart) }}</div><div class="tile-l">Écart (réel − budget)</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: chargesTotal.ecart > 0 ? '#dc2626' : '#15803d' }">{{ fmtPct(chargesTotal.pct) }}</div><div class="tile-l">Écart %</div></div>
      </div>
      <section class="card">
        <div class="sec-head">
          <div class="filtres">
            <label class="fl">Période<input type="month" v-model="cPeriode" list="cg-per" /><datalist id="cg-per"><option v-for="p in periodesConnues" :key="p" :value="p" /></datalist></label>
            <label class="fl">Atelier<select v-model="cAtelier"><option value="">Tous</option><option v-for="a in ateliers" :key="a.id" :value="String(a.id)">{{ a.nom || a.code }}</option></select></label>
          </div>
          <button v-if="peutEditer" class="btn primary" @click="cNouvelle">+ Charge</button>
        </div>
        <div v-if="cOpen" class="miniform">
          <div class="mf-grid">
            <label>Période<input type="month" v-model="cForm.periode" /></label>
            <label>Atelier<select v-model="cForm.atelier_id"><option value="">—</option><option v-for="a in ateliers" :key="a.id" :value="String(a.id)">{{ a.nom || a.code }}</option></select></label>
            <label>Catégorie<select v-model="cForm.categorie"><option v-for="(lab, k) in CAT_CHARGE" :key="k" :value="k">{{ lab }}</option></select></label>
            <label>Budget (DA)<input type="number" v-model="cForm.budget" /></label>
            <label>Réel (DA)<input type="number" v-model="cForm.reel" /></label>
            <label class="full2">Note<input v-model="cForm.note" placeholder="Commentaire (optionnel)" /></label>
          </div>
          <div class="mf-act"><button class="btn" @click="cOpen = false">Annuler</button><button class="btn primary" @click="cEnregistrer">Enregistrer</button></div>
        </div>
        <table v-if="chargesFiltrees.length" class="tbl">
          <thead><tr><th>Période</th><th>Atelier</th><th>Catégorie</th><th class="r">Budget</th><th class="r">Réel</th><th class="r">Écart</th><th class="r">%</th><th></th></tr></thead>
          <tbody>
            <tr v-for="c in chargesFiltrees" :key="c.id">
              <td>{{ c.periode || '—' }}</td><td>{{ atelierNom(c.atelier_id) }}</td><td>{{ CAT_CHARGE[c.categorie] || c.categorie }}</td>
              <td class="r">{{ fmtDA(c.budget) }}</td><td class="r">{{ fmtDA(c.reel) }}</td>
              <td class="r b" :style="{ color: num(c.reel) - num(c.budget) > 0 ? '#dc2626' : '#15803d' }">{{ fmtDA(num(c.reel) - num(c.budget)) }}</td>
              <td class="r" :style="{ color: num(c.reel) - num(c.budget) > 0 ? '#dc2626' : '#15803d' }">{{ num(c.budget) ? fmtPct((num(c.reel) - num(c.budget)) / num(c.budget) * 100) : '—' }}</td>
              <td class="qt-act"><button v-if="peutEditer" class="ic" @click="cEditer(c)">✎</button><button v-if="peutEditer" class="ic del" @click="cSupprimer(c)">🗑</button></td>
            </tr>
          </tbody>
          <tfoot><tr><td colspan="3" class="b">Total</td><td class="r b">{{ fmtDA(chargesTotal.budget) }}</td><td class="r b">{{ fmtDA(chargesTotal.reel) }}</td><td class="r b" :style="{ color: chargesTotal.ecart > 0 ? '#dc2626' : '#15803d' }">{{ fmtDA(chargesTotal.ecart) }}</td><td class="r b">{{ fmtPct(chargesTotal.pct) }}</td><td></td></tr></tfoot>
        </table>
        <p v-else class="muted">Aucune charge saisie pour ce filtre. Ajoute le budget et le réel par atelier et catégorie.</p>
      </section>
    </template>

    <!-- ===================== INDUCTEURS ===================== -->
    <template v-else-if="onglet === 'inducteurs'">
      <section class="card">
        <div class="sec-head"><h3 class="ct" style="margin:0">Inducteurs & taux</h3><button v-if="peutEditer" class="btn primary" @click="iNouveau">+ Inducteur</button></div>
        <p class="muted sm">Taux horaires (MO, machine), coût de l'énergie, taux de frais généraux… réutilisables dans les fiches de coût.</p>
        <div v-if="iOpen" class="miniform">
          <div class="mf-grid">
            <label class="full2">Libellé<input v-model="iForm.libelle" placeholder="Taux MO atelier compression, kWh…" /></label>
            <label>Catégorie<select v-model="iForm.categorie"><option v-for="(m, k) in CAT_IND" :key="k" :value="k">{{ m[0] }}</option></select></label>
            <label>Unité<input v-model="iForm.unite" placeholder="h, kWh, %…" /></label>
            <label>Coût unitaire (DA)<input type="number" v-model="iForm.cout_unitaire" /></label>
            <label>Atelier (optionnel)<select v-model="iForm.atelier_id"><option value="">—</option><option v-for="a in ateliers" :key="a.id" :value="String(a.id)">{{ a.nom || a.code }}</option></select></label>
          </div>
          <div class="mf-act"><button class="btn" @click="iOpen = false">Annuler</button><button class="btn primary" @click="iEnregistrer">Enregistrer</button></div>
        </div>
        <table v-if="inducteurs.length" class="tbl">
          <thead><tr><th>Libellé</th><th>Catégorie</th><th>Unité</th><th class="r">Coût unitaire</th><th>Atelier</th><th></th></tr></thead>
          <tbody>
            <tr v-for="i in inducteurs" :key="i.id">
              <td class="b">{{ i.libelle }}</td>
              <td><span class="bdg" :style="{ color: (CAT_IND[i.categorie] || [])[1], background: ((CAT_IND[i.categorie] || [])[1] || '#64748b') + '20' }">{{ (CAT_IND[i.categorie] || [i.categorie])[0] }}</span></td>
              <td>{{ i.unite || '—' }}</td><td class="r b">{{ fmtDA(i.cout_unitaire) }}</td><td>{{ i.atelier_id ? atelierNom(i.atelier_id) : '—' }}</td>
              <td class="qt-act"><button v-if="peutEditer" class="ic" @click="iEditer(i)">✎</button><button v-if="peutEditer" class="ic del" @click="iSupprimer(i)">🗑</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted">Aucun inducteur. Définis les taux (MO/h, machine/h, énergie, frais généraux) à réutiliser.</p>
      </section>
    </template>

    <!-- ===================== TABLEAU DE BORD ===================== -->
    <template v-else>
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ db.nbFiches }}</div><div class="tile-l">Fiches de coût</div></div>
        <div class="tile"><div class="tile-v" style="color:#059669">{{ fmtDA(db.coutMoyen) }}</div><div class="tile-l">Coût de revient moyen / boîte</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: db.ecartTot > 0 ? '#dc2626' : '#15803d' }">{{ fmtDA(db.ecartTot) }}</div><div class="tile-l">Écart budget / réel</div></div>
        <div class="tile"><div class="tile-v" style="color:#dc2626">{{ fmtDA(db.nonQualite) }}</div><div class="tile-l">Coût de non-qualité</div></div>
      </div>
      <div class="grid2">
        <section class="card">
          <h3 class="ct">Structure de coût (toutes fiches)</h3>
          <div v-if="db.structTot > 0">
            <div class="bar big">
              <div v-for="[k, lab, col] in STRUCT" :key="k" class="bar-seg" :style="{ width: db.struct[k] / db.structTot * 100 + '%', background: col }" :title="lab"></div>
            </div>
            <div class="legend">
              <div v-for="[k, lab, col] in STRUCT" :key="k" class="lg"><span class="dot" :style="{ background: col }"></span>{{ lab }}<b>{{ db.structTot ? (db.struct[k] / db.structTot * 100).toFixed(1) : 0 }} %</b></div>
            </div>
          </div>
          <p v-else class="muted">Renseigne des fiches de coût pour voir la structure.</p>
        </section>
        <section class="card">
          <h3 class="ct">Coût réel par atelier</h3>
          <div v-if="db.parAtelier.length" class="atbars">
            <div v-for="[nom, val] in db.parAtelier" :key="nom" class="atb">
              <div class="atb-top"><span>{{ nom }}</span><b>{{ fmtDA(val) }}</b></div>
              <div class="atb-bar"><div class="atb-f" :style="{ width: val / maxAtelier * 100 + '%' }"></div></div>
            </div>
          </div>
          <p v-else class="muted">Aucune charge réelle saisie.</p>
        </section>
      </div>
      <section class="card">
        <h3 class="ct">Écart budget / réel par catégorie</h3>
        <table v-if="db.parCat.length" class="tbl">
          <thead><tr><th>Catégorie</th><th class="r">Budget</th><th class="r">Réel</th><th class="r">Écart</th><th class="r">%</th></tr></thead>
          <tbody>
            <tr v-for="c in db.parCat" :key="c.cat">
              <td class="b">{{ CAT_CHARGE[c.cat] || c.cat }}</td><td class="r">{{ fmtDA(c.budget) }}</td><td class="r">{{ fmtDA(c.reel) }}</td>
              <td class="r b" :style="{ color: c.ecart > 0 ? '#dc2626' : '#15803d' }">{{ fmtDA(c.ecart) }}</td>
              <td class="r" :style="{ color: c.ecart > 0 ? '#dc2626' : '#15803d' }">{{ c.budget ? fmtPct(c.pct) : '—' }}</td>
            </tr>
          </tbody>
          <tfoot><tr><td class="b">Total</td><td class="r b">{{ fmtDA(db.budgetTot) }}</td><td class="r b">{{ fmtDA(db.reelTot) }}</td><td class="r b" :style="{ color: db.ecartTot > 0 ? '#dc2626' : '#15803d' }">{{ fmtDA(db.ecartTot) }}</td><td class="r b">{{ fmtPct(db.pctTot) }}</td></tr></tfoot>
        </table>
        <p v-else class="muted">Aucune charge saisie.</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.cg { padding: 2px; }
.muted { color: #94a3b8; font-size: 13.5px; } .muted.sm { font-size: 12.5px; }
.ctab-bar { display: flex; gap: 4px; border-bottom: 2px solid #e2e8f0; margin-bottom: 16px; flex-wrap: wrap; }
.ctab { border: 0; background: none; font: inherit; font-size: 13.5px; font-weight: 700; color: #64748b; padding: 9px 14px; cursor: pointer; border-bottom: 2px solid transparent; margin-bottom: -2px; }
.ctab:hover { color: #0f172a; } .ctab.on { color: #059669; border-bottom-color: #059669; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-bottom: 16px; }
.tile { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; }
.tile-v { font-size: 22px; font-weight: 800; color: #0f172a; font-variant-numeric: tabular-nums; }
.tile-l { font-size: 12px; color: #64748b; font-weight: 600; margin-top: 4px; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px 18px; margin-bottom: 12px; }
.ct { font-size: 15px; font-weight: 800; color: #0f172a; margin: 0 0 12px; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.sec-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.filtres { display: flex; gap: 10px; flex-wrap: wrap; }
.fl { display: flex; flex-direction: column; gap: 3px; font-size: 11.5px; font-weight: 700; color: #64748b; }
.f-in, .fl input, .fl select { font: inherit; font-size: 13px; color: #1b2733; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.btn { border: 1px solid #cbd5e1; background: #fff; color: #334155; font: inherit; font-weight: 700; font-size: 13px; padding: 8px 13px; border-radius: 9px; cursor: pointer; }
.btn:hover { background: #f8fafc; } .btn.primary { background: #059669; border-color: #059669; color: #fff; } .btn.primary:hover { background: #047857; }
.btn.xs { padding: 5px 10px; font-size: 12px; }
.lk { border: 0; background: none; color: #059669; font-weight: 700; font-size: 13px; cursor: pointer; }
.ic { border: 0; background: none; cursor: pointer; font-size: 14px; padding: 3px 6px; border-radius: 6px; opacity: .8; }
.ic:hover { opacity: 1; background: #f1f5f9; } .ic.del:hover { background: #fee2e2; }
.bdg { font-size: 11px; font-weight: 800; padding: 2px 9px; border-radius: 999px; background: #f1f5f9; color: #475569; white-space: nowrap; }
.tbl { width: 100%; border-collapse: collapse; font-size: 13px; }
.tbl.sm { font-size: 12.5px; }
.tbl th { text-align: left; font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: .02em; padding: 8px 10px; border-bottom: 1.5px solid #e2e8f0; white-space: nowrap; }
.tbl td { padding: 8px 10px; border-bottom: 1px solid #f1f5f9; color: #1e293b; }
.tbl td.r, .tbl th.r { text-align: right; font-variant-numeric: tabular-nums; }
.tbl td.b, .tbl .b { font-weight: 700; color: #0f172a; }
.tbl tr.sel { background: #ecfdf5; }
.tbl tfoot td { border-top: 1.5px solid #e2e8f0; border-bottom: 0; background: #f8fafc; }
.qt-act { text-align: right; white-space: nowrap; }
.mf-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 11px 14px; }
.mf-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #475569; }
.mf-grid label.full2 { grid-column: span 2; }
.mf-grid input, .mf-grid select { font: inherit; font-size: 13.5px; color: #1b2733; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.mf-act { display: flex; justify-content: flex-end; gap: 9px; margin-top: 12px; }
.miniform { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin-bottom: 14px; }
.sub { margin-top: 16px; border-top: 1px solid #eef2f6; padding-top: 14px; }
.sub-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 13px; font-weight: 800; color: #0f172a; margin-bottom: 10px; }
.synth { margin-top: 16px; border-top: 1px solid #eef2f6; padding-top: 14px; }
.synth-rows { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 24px; max-width: 760px; }
.sr { display: flex; justify-content: space-between; gap: 12px; padding: 5px 0; font-size: 13px; color: #475569; border-bottom: 1px dashed #eef2f6; }
.sr b { color: #0f172a; font-variant-numeric: tabular-nums; }
.sr.tot { font-weight: 800; color: #0f172a; border-bottom: 1px solid #cbd5e1; } .sr.tot b { color: #0f172a; }
.synth-big { display: flex; gap: 12px; flex-wrap: wrap; margin: 14px 0 10px; }
.sb { flex: 1; min-width: 200px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 11px; padding: 12px 15px; }
.sb.hl { background: #ecfdf5; border-color: #a7f3d0; }
.sb-l { font-size: 12px; font-weight: 700; color: #64748b; } .sb-v { font-size: 22px; font-weight: 800; color: #0f172a; margin-top: 3px; font-variant-numeric: tabular-nums; }
.sb.hl .sb-v { color: #059669; }
.bar { display: flex; height: 14px; border-radius: 7px; overflow: hidden; background: #f1f5f9; margin-top: 8px; }
.bar.big { height: 22px; border-radius: 8px; }
.bar-seg { height: 100%; } .bar-seg:hover { opacity: .85; }
.legend { display: flex; flex-wrap: wrap; gap: 8px 16px; margin-top: 12px; }
.lg { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: #475569; } .lg b { color: #0f172a; margin-left: 2px; }
.dot { width: 11px; height: 11px; border-radius: 3px; }
.atbars { display: flex; flex-direction: column; gap: 10px; }
.atb-top { display: flex; justify-content: space-between; font-size: 12.5px; color: #475569; margin-bottom: 3px; } .atb-top b { color: #0f172a; font-variant-numeric: tabular-nums; }
.atb-bar { height: 10px; background: #f1f5f9; border-radius: 5px; overflow: hidden; } .atb-f { height: 100%; background: #059669; border-radius: 5px; }
@media (max-width: 820px) { .mf-grid, .grid2, .synth-rows { grid-template-columns: 1fr; } .mf-grid label.full2 { grid-column: 1; } }
</style>
