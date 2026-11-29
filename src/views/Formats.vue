<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'
import { getEquipements } from '../referentiels'

const num = (v, d = 0) => { const n = Number(v); return isFinite(n) ? n : d }
const fmtN = (n) => num(n).toLocaleString('fr-FR')
async function fetchAllPaged(make) { const page = 1000; let from = 0, all = []; while (true) { const { data, error } = await make().range(from, from + page - 1); if (error || !data || !data.length) break; all = all.concat(data); if (data.length < page) break; from += page } return all }
const today = new Date().toISOString().slice(0, 10)
function fmtDate(d) { if (!d) return '—'; const t = new Date(String(d).slice(0, 10) + 'T00:00:00'); return isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('fr-FR') }

const CATEGORIES = { poincon_matrice: 'Poinçons / segments', format_gelule: 'Format géluleuse', format_blister: 'Format blister', format_etui: 'Format étui / cartonneuse', format_flacon: 'Format flacon', format_etiquetage: 'Format étiquetage', autre: 'Autre' }
const ATELIERS = { fabrication: 'Fabrication', conditionnement: 'Conditionnement' }
const ETATS = { disponible: ['Disponible', '#15803d', '#dcfce7'], en_production: ['En production', '#1d4ed8', '#dbeafe'], en_maintenance: ['En maintenance', '#b45309', '#fef3c7'], rebut: ['Rebut', '#b91c1c', '#fee2e2'] }
const SENS = { sortie: ['Sortie → Production', '#1d4ed8', '#dbeafe'], retour: ['Retour → Maintenance', '#7c3aed', '#ede9fe'] }
const CONFORMITE = { conforme: ['Conforme', '#15803d', '#dcfce7'], reserve: ['Conforme avec réserve', '#b45309', '#fef3c7'], non_conforme: ['Non conforme', '#b91c1c', '#fee2e2'] }
const ETAT_RETOUR = { bon: 'Bon état', usure: 'Usure', casse: 'Casse', manquant: 'Pièce manquante' }
const DECISION = { stock: 'Remise en stock', maintenance: 'Vers maintenance', rebut: 'Rebut' }
const ACH_PORTEE = { jeu: 'Jeu complet', pieces: 'Pièces' }
const ACH_STATUT = { demande: ['Demandé', '#64748b', '#f1f5f9'], commande: ['Commandé', '#1d4ed8', '#dbeafe'], partielle: ['Livraison partielle', '#b45309', '#fef3c7'], recu: ['Reçu', '#15803d', '#dcfce7'], annule: ['Annulé', '#b91c1c', '#fee2e2'] }
const CHECKS = [['ctrl_proprete', 'Propreté / nettoyage'], ['ctrl_complet', 'Jeu complet'], ['ctrl_dommage', 'Absence d\'usure / dommage'], ['ctrl_cotes', 'Cotes / calibre conformes'], ['ctrl_marquage', 'Marquage / identification'], ['ctrl_fiche', 'Fiche de vie à jour']]
// Contrôle pièce par pièce
const P_TYPES = { poincon_sup: 'Poinçon sup.', poincon_inf: 'Poinçon inf.', matrice_segment: 'Matrice / segment' }
const P_STATUT = { conforme: ['Conforme', '#15803d', '#dcfce7'], a_surveiller: ['À surveiller', '#b45309', '#fef3c7'], a_retoucher: ['À retoucher', '#1d4ed8', '#dbeafe'], a_rebuter: ['À rebuter', '#b91c1c', '#fee2e2'] }
const P_DEFAUT = { ebarbure: 'Ébarbure', matage: 'Matage', rayure: 'Rayure', corrosion: 'Corrosion', fissure: 'Fissure', usure_cuvette: 'Usure cuvette', autre: 'Autre' }
// Conformité d'un jeu déduite du statut de ses pièces
function confDePieces(statuts) {
  if (statuts.some(s => s === 'a_rebuter' || s === 'a_retoucher')) return 'non_conforme'
  if (statuts.some(s => s === 'a_surveiller')) return 'reserve'
  return 'conforme'
}

const tab = ref('parc')
const equipements = ref([])
const equipCode = (id) => { const e = equipements.value.find(x => String(x.id) === String(id)); return e ? e.code : '—' }
const formatsAll = ref([]), mouvementsAll = ref([]), piecesAll = ref([]), achatsAll = ref([]), fournisseurs = ref([])
const chargement = ref(false), charge = ref(false)
async function safe(make) { try { return await fetchAllPaged(make) } catch (e) { return [] } }
async function chargerTout(force) {
  if ((charge.value && !force) || chargement.value) return
  chargement.value = true
  const [f, m, pc, ac, fo, eq] = await Promise.all([
    fetchAllPaged(() => supabase.from('formats').select('*').eq('actif', true)),
    fetchAllPaged(() => supabase.from('formats_mouvements').select('*').eq('actif', true)),
    fetchAllPaged(() => supabase.from('formats_pieces').select('*').eq('actif', true)),
    safe(() => supabase.from('formats_achats').select('*').eq('actif', true)),
    safe(() => supabase.from('fournisseurs').select('nom').eq('actif', true)),
    equipements.value.length ? Promise.resolve(equipements.value) : getEquipements()
  ])
  formatsAll.value = f || []
  mouvementsAll.value = (m || []).sort((a, b) => String(b.date_mouvement || '').localeCompare(String(a.date_mouvement || '')) || b.id - a.id)
  piecesAll.value = pc || []
  achatsAll.value = (ac || []).sort((a, b) => String(b.date_commande || '').localeCompare(String(a.date_commande || '')) || b.id - a.id)
  fournisseurs.value = [...new Set((fo || []).map(x => x.nom).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  equipements.value = eq || []
  charge.value = true; chargement.value = false
}
const triRepere = (a, b) => String(a.repere || '').localeCompare(String(b.repere || ''), 'fr', { numeric: true }) || String(a.type || '').localeCompare(String(b.type || ''))
const piecesDuFormat = (id) => piecesAll.value.filter(p => String(p.format_id) === String(id)).sort(triRepere)
const nbPiecesDe = (id) => piecesAll.value.filter(p => String(p.format_id) === String(id)).length
onMounted(() => chargerTout())
const formatDe = (id) => formatsAll.value.find(f => String(f.id) === String(id)) || null
const formatLbl = (id) => { const f = formatDe(id); return f ? (f.code || '—') + (f.designation ? ' — ' + f.designation : '') : '—' }

// ---------- PARC ----------
const fAtelier = ref(''), fCat = ref(''), fEtat = ref(''), fRech = ref('')
const formatsFiltres = computed(() => {
  const t = fRech.value.trim().toLowerCase()
  return formatsAll.value.filter(f =>
    (!fAtelier.value || f.atelier === fAtelier.value) &&
    (!fCat.value || f.categorie === fCat.value) &&
    (!fEtat.value || f.etat === fEtat.value) &&
    (!t || (f.code || '').toLowerCase().includes(t) || (f.designation || '').toLowerCase().includes(t))
  ).sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')))
})
const parcKpi = computed(() => { const l = formatsAll.value; return { total: l.length, dispo: l.filter(f => f.etat === 'disponible').length, prod: l.filter(f => f.etat === 'en_production').length, maint: l.filter(f => f.etat === 'en_maintenance').length } })
const FDEF = { id: null, code: '', designation: '', categorie: 'poincon_matrice', atelier: 'fabrication', equipement_id: '', produit_presentation: '', nb_pieces: '', caracteristiques: '', localisation: '', etat: 'disponible' }
const fForm = reactive({ ...FDEF })
const fOpen = ref(false)
function fNouveau() { Object.assign(fForm, FDEF); fOpen.value = true }
function fEditer(f) { Object.assign(fForm, { id: f.id, code: f.code || '', designation: f.designation || '', categorie: f.categorie || 'poincon_matrice', atelier: f.atelier || 'fabrication', equipement_id: f.equipement_id || '', produit_presentation: f.produit_presentation || '', nb_pieces: f.nb_pieces ?? '', caracteristiques: f.caracteristiques || '', localisation: f.localisation || '', etat: f.etat || 'disponible' }); fOpen.value = true }
async function fEnregistrer() {
  if (!fForm.code && !fForm.designation) { alert('Donnez au moins un code ou une désignation.'); return }
  const row = { code: fForm.code || null, designation: fForm.designation || null, categorie: fForm.categorie, atelier: fForm.atelier, equipement_id: fForm.equipement_id || null, produit_presentation: fForm.produit_presentation || null, nb_pieces: fForm.nb_pieces === '' ? null : num(fForm.nb_pieces), caracteristiques: fForm.caracteristiques || null, localisation: fForm.localisation || null, etat: fForm.etat }
  const r = fForm.id ? await supabase.from('formats').update(row).eq('id', fForm.id) : await supabase.from('formats').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  fOpen.value = false; await chargerTout(true)
}
async function fSupprimer(f) { if (!confirm('Supprimer ce format ?')) return; await supabase.from('formats').update({ actif: false }).eq('id', f.id); await chargerTout(true) }

// ---------- PIÈCES d'un jeu (drill-in depuis le Parc) ----------
const pieceFormatId = ref('')
const pieceFormat = computed(() => formatDe(pieceFormatId.value))
const piecesListe = computed(() => piecesDuFormat(pieceFormatId.value))
function ouvrirPieces(f) { pieceFormatId.value = String(f.id) }
function fermerPieces() { pieceFormatId.value = '' }
const piecesKpi = computed(() => { const l = piecesListe.value, o = { total: l.length }; for (const k in P_STATUT) o[k] = l.filter(p => p.etat === k).length; return o })
// Génération des postes
const genN = ref(''), genStruct = ref('sup_inf')
async function genererPieces() {
  const n = num(genN.value)
  if (!pieceFormatId.value || n < 1) { alert('Indiquez le nombre de postes.'); return }
  const existants = new Set(piecesListe.value.map(p => p.repere + '|' + p.type))
  const rows = []
  for (let i = 1; i <= n; i++) {
    const rep = String(i).padStart(2, '0')
    const types = genStruct.value === 'matrice' ? ['matrice_segment'] : genStruct.value === 'sup_inf_matrice' ? ['poincon_sup', 'poincon_inf', 'matrice_segment'] : ['poincon_sup', 'poincon_inf']
    for (const t of types) if (!existants.has(rep + '|' + t)) rows.push({ format_id: num(pieceFormatId.value), repere: rep, type: t, etat: 'conforme' })
  }
  if (!rows.length) { alert('Ces postes existent déjà.'); return }
  const r = await supabase.from('formats_pieces').insert(rows)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  genN.value = ''; await chargerTout(true)
}
const pcForm = reactive({ id: null, repere: '', type: 'poincon_sup', identifiant: '', etat: 'conforme' })
const pcOpen = ref(false)
function pcNouveau() { Object.assign(pcForm, { id: null, repere: '', type: 'poincon_sup', identifiant: '', etat: 'conforme' }); pcOpen.value = true }
function pcEditer(p) { Object.assign(pcForm, { id: p.id, repere: p.repere || '', type: p.type || 'poincon_sup', identifiant: p.identifiant || '', etat: p.etat || 'conforme' }); pcOpen.value = true }
async function pcEnregistrer() {
  const row = { format_id: num(pieceFormatId.value), repere: pcForm.repere || null, type: pcForm.type, identifiant: pcForm.identifiant || null, etat: pcForm.etat }
  const r = pcForm.id ? await supabase.from('formats_pieces').update(row).eq('id', pcForm.id) : await supabase.from('formats_pieces').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  pcOpen.value = false; await chargerTout(true)
}
async function pcSupprimer(p) { if (!confirm('Supprimer cette pièce ?')) return; await supabase.from('formats_pieces').update({ actif: false }).eq('id', p.id); await chargerTout(true) }

// ---------- MOUVEMENTS ----------
const MDEF = { format_id: '', sens: 'sortie', date_mouvement: today, of_lot: '', serie: '', demandeur: '', remis_par: '', recu_par: '', ctrl_proprete: true, ctrl_complet: true, ctrl_dommage: true, ctrl_cotes: true, ctrl_marquage: true, ctrl_fiche: true, reserve_acceptee: false, etat_retour: 'bon', nettoyage: true, decision: 'stock', observation: '', creer_bon: false, par_piece: false }
const mForm = reactive({ ...MDEF })
const mOpen = ref(false)
const piecesCtrl = ref([])   // grille de contrôle pièce par pièce de la remise en cours
function construirePiecesCtrl() {
  piecesCtrl.value = piecesDuFormat(mForm.format_id).map(p => ({ piece_id: p.id, repere: p.repere, type: p.type, statut: 'conforme', defaut: '' }))
}
watch(() => [mForm.format_id, mForm.par_piece, mOpen.value], () => { if (mOpen.value && mForm.par_piece) construirePiecesCtrl() })
const piecesDispo = computed(() => nbPiecesDe(mForm.format_id) > 0)
function mNouveau(preId = '') { Object.assign(mForm, MDEF, { format_id: preId, par_piece: nbPiecesDe(preId) > 0 }); piecesCtrl.value = []; mOpen.value = true }
function remiseFormat(f) { tab.value = 'mouv'; mNouveau(String(f.id)) }
const conformiteForm = computed(() => {
  if (mForm.par_piece && piecesCtrl.value.length) return confDePieces(piecesCtrl.value.map(p => p.statut))
  if (mForm.sens === 'sortie') {
    const fails = CHECKS.filter(c => !mForm[c[0]]).length
    return fails === 0 ? 'conforme' : (mForm.reserve_acceptee ? 'reserve' : 'non_conforme')
  }
  return { bon: 'conforme', usure: 'reserve', casse: 'non_conforme', manquant: 'non_conforme' }[mForm.etat_retour] || 'conforme'
})
const piecesNonConf = computed(() => piecesCtrl.value.filter(p => p.statut !== 'conforme'))
const pstat = (k) => P_STATUT[k] || [k, '#64748b', '#f1f5f9']
const typeLettre = (t) => t === 'poincon_sup' ? 'S' : t === 'poincon_inf' ? 'I' : 'M'
const CYCLE = ['conforme', 'a_surveiller', 'a_retoucher', 'a_rebuter']
function cyclePiece(i) { const p = piecesCtrl.value[i]; p.statut = CYCLE[(CYCLE.indexOf(p.statut) + 1) % CYCLE.length]; if (p.statut === 'conforme') p.defaut = '' }
function marquerTous(st) { for (const p of piecesCtrl.value) { p.statut = st; if (st === 'conforme') p.defaut = '' } }
const suggereBon = computed(() => mForm.sens === 'retour' && (conformiteForm.value !== 'conforme' || mForm.decision === 'maintenance'))
async function mEnregistrer() {
  if (!mForm.format_id) { alert('Sélectionnez le format.'); return }
  const fmt = formatDe(mForm.format_id), conf = conformiteForm.value, sortie = mForm.sens === 'sortie'
  const row = {
    format_id: num(mForm.format_id), equipement_id: fmt ? (fmt.equipement_id || null) : null, sens: mForm.sens,
    date_mouvement: mForm.date_mouvement || today, of_lot: mForm.of_lot || null, serie: mForm.serie || null,
    demandeur: mForm.demandeur || null, remis_par: mForm.remis_par || null, recu_par: mForm.recu_par || null, conformite: conf,
    ctrl_proprete: sortie ? !!mForm.ctrl_proprete : null, ctrl_complet: sortie ? !!mForm.ctrl_complet : null, ctrl_dommage: sortie ? !!mForm.ctrl_dommage : null,
    ctrl_cotes: sortie ? !!mForm.ctrl_cotes : null, ctrl_marquage: sortie ? !!mForm.ctrl_marquage : null, ctrl_fiche: sortie ? !!mForm.ctrl_fiche : null,
    etat_retour: sortie ? null : mForm.etat_retour, nettoyage: sortie ? null : !!mForm.nettoyage, decision: sortie ? null : mForm.decision, observation: mForm.observation || null
  }
  const r = await supabase.from('formats_mouvements').insert(row).select('id').maybeSingle()
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  // Contrôle pièce par pièce : enregistre chaque pièce + met à jour son état
  if (mForm.par_piece && piecesCtrl.value.length) {
    const mid = r.data ? r.data.id : null
    const ctrlRows = piecesCtrl.value.map(p => ({ mouvement_id: mid, format_id: num(mForm.format_id), piece_id: p.piece_id, repere: p.repere, sens: mForm.sens, date_controle: mForm.date_mouvement || today, statut: p.statut, defaut: p.defaut || null }))
    await supabase.from('formats_pieces_controles').insert(ctrlRows)
    const parStatut = {}
    for (const p of piecesCtrl.value) (parStatut[p.statut] = parStatut[p.statut] || []).push(p.piece_id)
    for (const st in parStatut) await supabase.from('formats_pieces').update({ etat: st }).in('id', parStatut[st])
  }
  const etat = sortie ? 'en_production' : (mForm.decision === 'maintenance' ? 'en_maintenance' : mForm.decision === 'rebut' ? 'rebut' : 'disponible')
  if (mForm.format_id) await supabase.from('formats').update({ etat }).eq('id', mForm.format_id)
  if (mForm.creer_bon && row.equipement_id) {
    const detailPieces = mForm.par_piece && piecesNonConf.value.length ? ' Pièces : ' + piecesNonConf.value.map(p => p.repere + ' ' + (P_TYPES[p.type] || p.type) + ' (' + (P_STATUT[p.statut] ? P_STATUT[p.statut][0] : p.statut) + (p.defaut ? ', ' + (P_DEFAUT[p.defaut] || p.defaut) : '') + ')').join(' ; ') + '.' : ''
    const descBon = 'Retour format ' + (fmt ? (fmt.code || '') : '') + ' : ' + (mForm.par_piece ? piecesNonConf.value.length + ' pièce(s) non conforme(s).' : (ETAT_RETOUR[mForm.etat_retour] || '') + '.') + detailPieces + ' ' + (mForm.observation || '')
    try { await supabase.from('maintenance_bons').insert({ equipement_id: row.equipement_id, type: 'curatif', priorite: 'haute', statut: 'ouvert', titre: 'Format ' + (fmt ? fmt.code : '') + ' — contrôle non conforme au retour', description: descBon, demandeur: mForm.recu_par || mForm.demandeur || null }) } catch (e) { /* GMAO non migrée : on n'échoue pas le mouvement */ }
  }
  mOpen.value = false; await chargerTout(true)
}
async function mSupprimer(m) { if (!confirm('Supprimer ce mouvement ?')) return; await supabase.from('formats_mouvements').update({ actif: false }).eq('id', m.id); await chargerTout(true) }
const mouvKpi = computed(() => { const l = mouvementsAll.value, moi = today.slice(0, 7); return { mois: l.filter(m => String(m.date_mouvement || '').slice(0, 7) === moi).length, enProd: formatsAll.value.filter(f => f.etat === 'en_production').length, nonConf: l.filter(m => m.conformite === 'non_conforme').length } })

// Export PDF — bon de remise de format (checklist + signatures)
const CONF_RGB = { conforme: [21, 128, 61], reserve: [180, 83, 9], non_conforme: [185, 28, 28] }
const bonBusy = ref(false)
async function exporterBon(m) {
  if (bonBusy.value) return
  bonBusy.value = true
  try {
    const { jsPDF } = await import('jspdf')
    const am = await import('jspdf-autotable'); const autoTable = am.default || am
    const doc = new jsPDF({ unit: 'pt', format: 'a4' })
    const runTable = (opts) => { if (typeof autoTable === 'function') autoTable(doc, opts); else doc.autoTable(opts) }
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight()
    const fmt = formatDe(m.format_id) || {}, sortie = m.sens === 'sortie', conf = m.conformite
    // La police jsPDF ne rend pas la flèche « → » : libellé ASCII pour le PDF.
    const sensTxt = sortie ? 'Sortie vers Production' : m.sens === 'retour' ? 'Retour vers Maintenance' : m.sens
    doc.setFillColor(8, 145, 178); doc.rect(0, 0, W, 60, 'F')
    doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.text('BON DE REMISE DE FORMAT', 40, 27)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.text(sensTxt + '   ·   ' + fmtDate(m.date_mouvement), 40, 45)
    doc.setFontSize(9); doc.text('N° ' + (m.id || ''), W - 40, 27, { align: 'right' })
    let y = 86
    doc.setTextColor(15, 23, 42); doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text((fmt.code || '—') + (fmt.designation ? ' — ' + fmt.designation : ''), 40, y)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(100, 116, 139)
    doc.text([CATEGORIES[fmt.categorie] || fmt.categorie || '', ATELIERS[fmt.atelier] || fmt.atelier || '', 'Équipement : ' + (m.equipement_id ? equipCode(m.equipement_id) : '—'), fmt.nb_pieces != null ? fmt.nb_pieces + ' pièces' : ''].filter(Boolean).join('   ·   '), 40, y + 16)
    y += 34
    runTable({ startY: y, theme: 'plain', body: [['N° OF / lot', m.of_lot || '—', 'Série / présentation', m.serie || '—'], ['Demandeur (production)', m.demandeur || '—', 'Date', fmtDate(m.date_mouvement)], ['Remis par', m.remis_par || '—', 'Reçu par', m.recu_par || '—']], styles: { fontSize: 9.5, cellPadding: 3 }, columnStyles: { 0: { fontStyle: 'bold', textColor: [71, 85, 105], cellWidth: 125 }, 2: { fontStyle: 'bold', textColor: [71, 85, 105], cellWidth: 125 } }, margin: { left: 40, right: 40 } })
    y = doc.lastAutoTable.finalY + 16
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(15, 23, 42); doc.text('Contrôle de conformité — ' + (sortie ? 'à la sortie' : 'au retour'), 40, y)
    const rgb = CONF_RGB[conf] || [71, 85, 105]; doc.setFontSize(10.5); doc.setTextColor(rgb[0], rgb[1], rgb[2]); doc.text((CONFORMITE[conf] ? CONFORMITE[conf][0] : conf || '—').toUpperCase(), W - 40, y, { align: 'right' })
    y += 8
    // Contrôle pièce par pièce si enregistré pour cette remise
    let ctrls = []
    try { const rc = await supabase.from('formats_pieces_controles').select('*').eq('mouvement_id', m.id).eq('actif', true); ctrls = (rc.data || []).sort(triRepere) } catch (e) { ctrls = [] }
    if (ctrls.length) {
      const nc = ctrls.filter(c => c.statut !== 'conforme')
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(71, 85, 105)
      doc.text((ctrls.length - nc.length) + ' / ' + ctrls.length + ' pièces conformes' + (nc.length ? ' — ' + nc.length + ' à traiter :' : '.'), 40, y + 4); y += 10
      if (nc.length) runTable({ startY: y, head: [['Poste', 'Type', 'Statut', 'Défaut']], body: nc.map(c => [c.repere || '—', P_TYPES[c.type] || c.type || '—', (P_STATUT[c.statut] ? P_STATUT[c.statut][0] : c.statut || '—'), P_DEFAUT[c.defaut] || c.defaut || '—']), styles: { fontSize: 9, cellPadding: 3.5 }, headStyles: { fillColor: [8, 145, 178], textColor: 255, fontSize: 8.5 }, margin: { left: 40, right: 40 } })
      else { doc.setDrawColor(226, 232, 240); runTable({ startY: y, body: [['Toutes les pièces du jeu sont conformes.']], styles: { fontSize: 9.5, cellPadding: 5, textColor: [21, 128, 61] }, margin: { left: 40, right: 40 } }) }
    } else if (sortie) runTable({ startY: y, head: [['Point de contrôle', 'Résultat']], body: CHECKS.map(c => [c[1], m[c[0]] ? 'Conforme' : 'NON CONFORME']), styles: { fontSize: 9.5, cellPadding: 4 }, headStyles: { fillColor: [8, 145, 178], textColor: 255, fontSize: 8.5 }, columnStyles: { 1: { cellWidth: 120, halign: 'center' } }, margin: { left: 40, right: 40 } })
    else runTable({ startY: y, theme: 'grid', body: [['État après usage', ETAT_RETOUR[m.etat_retour] || '—'], ['Nettoyage effectué', m.nettoyage ? 'Oui' : 'Non'], ['Décision', DECISION[m.decision] || '—']], styles: { fontSize: 9.5, cellPadding: 4 }, columnStyles: { 0: { fontStyle: 'bold', textColor: [71, 85, 105], cellWidth: 170 } }, margin: { left: 40, right: 40 } })
    y = doc.lastAutoTable.finalY + 14
    if (m.observation) { doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor(71, 85, 105); doc.text('Observation / réserves :', 40, y); doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59); const ls = doc.splitTextToSize(String(m.observation), W - 80); doc.text(ls, 40, y + 13); y += 13 + ls.length * 12 }
    y = Math.max(y + 24, H - 118)
    const colW = (W - 80 - 30) / 2
    doc.setDrawColor(203, 213, 225); doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(71, 85, 105)
    doc.text('Remis par (Maintenance)', 40, y); doc.text('Reçu par (Production)', 40 + colW + 30, y)
    doc.setFont('helvetica', 'normal'); doc.setTextColor(100, 116, 139); doc.text(m.remis_par || '', 40, y + 14); doc.text(m.demandeur || m.recu_par || '', 40 + colW + 30, y + 14)
    doc.line(40, y + 42, 40 + colW, y + 42); doc.line(40 + colW + 30, y + 42, 40 + colW + 30 + colW, y + 42)
    doc.setFontSize(8); doc.text('Date et signature', 40, y + 54); doc.text('Date et signature', 40 + colW + 30, y + 54)
    doc.setTextColor(148, 163, 184); doc.text('ProdTrack — Bon de remise de format · ' + fmtDate(today), 40, H - 20)
    doc.save('Bon_remise_' + String(fmt.code || 'format').replace(/[^\w-]/g, '_') + '_' + String(m.date_mouvement || '').replace(/[^\w-]/g, '') + '.pdf')
  } catch (e) { alert('Erreur export PDF : ' + (e && e.message ? e.message : e)) } finally { bonBusy.value = false }
}

// ---------- TABLEAU DE BORD ----------
const tdbKpi = computed(() => {
  const m = mouvementsAll.value, S = m.filter(x => x.sens === 'sortie'), R = m.filter(x => x.sens === 'retour')
  const pct = (arr) => arr.length ? Math.round(arr.filter(x => x.conformite === 'conforme').length / arr.length * 100) : null
  return { enProd: formatsAll.value.filter(f => f.etat === 'en_production').length, enMaint: formatsAll.value.filter(f => f.etat === 'en_maintenance').length, txSortie: pct(S), txRetour: pct(R), nbS: S.length, nbR: R.length }
})
const repartEtat = computed(() => { const o = {}; for (const k in ETATS) o[k] = 0; for (const f of formatsAll.value) if (o[f.etat] != null) o[f.etat]++; const max = Math.max(1, ...Object.values(o)); return Object.keys(ETATS).map(k => ({ k, n: o[k], pct: Math.round(o[k] / max * 100) })) })
const repartAtelier = computed(() => { const o = { fabrication: 0, conditionnement: 0 }; for (const f of formatsAll.value) if (o[f.atelier] != null) o[f.atelier]++; return o })
const piecesStats = computed(() => { const l = piecesAll.value, o = { total: l.length }; for (const k in P_STATUT) o[k] = l.filter(p => p.etat === k).length; return o })
const histId = ref('')
const histMouv = computed(() => histId.value ? mouvementsAll.value.filter(m => String(m.format_id) === String(histId.value)) : [])
const enMaintListe = computed(() => formatsAll.value.filter(f => f.etat === 'en_maintenance').sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''))))

// ---------- ACHATS / APPROVISIONNEMENT ----------
const ADEF = { id: null, numero: '', fournisseur: '', date_commande: today, format_id: '', designation: '', portee: 'jeu', type_piece: 'poincon_sup', quantite: '', cout: '', date_livraison_prevue: '', date_reception: '', statut: 'demande', observation: '' }
const aForm = reactive({ ...ADEF })
const aOpen = ref(false)
function aNouveau() { Object.assign(aForm, ADEF); aOpen.value = true }
function aEditer(a) { Object.assign(aForm, { id: a.id, numero: a.numero || '', fournisseur: a.fournisseur || '', date_commande: a.date_commande || today, format_id: a.format_id ? String(a.format_id) : '', designation: a.designation || '', portee: a.portee || 'jeu', type_piece: a.type_piece || 'poincon_sup', quantite: a.quantite ?? '', cout: a.cout ?? '', date_livraison_prevue: a.date_livraison_prevue || '', date_reception: a.date_reception || '', statut: a.statut || 'demande', observation: a.observation || '' }); aOpen.value = true }
async function aEnregistrer() {
  const row = { numero: aForm.numero || null, fournisseur: aForm.fournisseur || null, date_commande: aForm.date_commande || null, format_id: aForm.format_id ? num(aForm.format_id) : null, designation: aForm.designation || null, portee: aForm.portee, type_piece: aForm.portee === 'pieces' ? aForm.type_piece : null, quantite: aForm.quantite === '' ? null : num(aForm.quantite), cout: aForm.cout === '' ? null : num(aForm.cout), date_livraison_prevue: aForm.date_livraison_prevue || null, date_reception: aForm.date_reception || null, statut: aForm.statut, observation: aForm.observation || null }
  const r = aForm.id ? await supabase.from('formats_achats').update(row).eq('id', aForm.id) : await supabase.from('formats_achats').insert(row)
  if (r.error) { alert('Erreur : ' + r.error.message); return }
  aOpen.value = false; await chargerTout(true)
}
async function aSupprimer(a) { if (!confirm('Supprimer cette commande ?')) return; await supabase.from('formats_achats').update({ actif: false }).eq('id', a.id); await chargerTout(true) }
const achEnRetard = (a) => (a.statut === 'commande' || a.statut === 'partielle') && a.date_livraison_prevue && String(a.date_livraison_prevue).slice(0, 10) < today && !a.date_reception
const achatLibelle = (a) => a.format_id ? formatLbl(a.format_id) : (a.designation || '—')
const achatsKpi = computed(() => { const l = achatsAll.value; return { enCours: l.filter(a => a.statut === 'demande' || a.statut === 'commande' || a.statut === 'partielle').length, retard: l.filter(achEnRetard).length, recues: l.filter(a => a.statut === 'recu').length, cout: l.reduce((s, a) => s + num(a.cout), 0) } })
</script>

<template>
  <div class="fmt">
    <PageHeader title="Gestion des formats" tone="cyan" subtitle="Pièces de format fabrication &amp; conditionnement : parc, remises Production ⇄ Maintenance et contrôle de conformité à la sortie et au retour." />

    <nav class="ctab-bar">
      <button class="ctab" :class="{ on: tab === 'parc' }" @click="tab = 'parc'"><span>🧩</span>Parc des formats</button>
      <button class="ctab" :class="{ on: tab === 'mouv' }" @click="tab = 'mouv'"><span>🔁</span>Sorties &amp; retours</button>
      <button class="ctab" :class="{ on: tab === 'achats' }" @click="tab = 'achats'"><span>🧾</span>Achats</button>
      <button class="ctab" :class="{ on: tab === 'tdb' }" @click="tab = 'tdb'"><span>📊</span>Tableau de bord</button>
    </nav>

    <!-- ===== PARC ===== -->
    <div v-show="tab === 'parc'">
      <template v-if="!pieceFormatId">
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ parcKpi.total }}</div><div class="tile-l">Formats</div></div>
        <div class="tile"><div class="tile-v" style="color:#15803d">{{ parcKpi.dispo }}</div><div class="tile-l">Disponibles</div></div>
        <div class="tile"><div class="tile-v" style="color:#1d4ed8">{{ parcKpi.prod }}</div><div class="tile-l">En production</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: parcKpi.maint ? '#b45309' : '#15803d' }">{{ parcKpi.maint }}</div><div class="tile-l">En maintenance</div></div>
      </div>
      <section class="card">
        <div class="sec-head">
          <div class="filtres">
            <input v-model="fRech" class="f-in" type="search" placeholder="Rechercher code / désignation…" />
            <select v-model="fAtelier" class="f-in"><option value="">Tous ateliers</option><option v-for="(l, k) in ATELIERS" :key="k" :value="k">{{ l }}</option></select>
            <select v-model="fCat" class="f-in"><option value="">Toutes catégories</option><option v-for="(l, k) in CATEGORIES" :key="k" :value="k">{{ l }}</option></select>
            <select v-model="fEtat" class="f-in"><option value="">Tous états</option><option v-for="(m, k) in ETATS" :key="k" :value="k">{{ m[0] }}</option></select>
          </div>
          <button class="btn primary" @click="fNouveau">+ Nouveau format</button>
        </div>
        <div v-if="fOpen" class="miniform">
          <div class="mf-grid">
            <label>Code<input v-model="fForm.code" placeholder="FMT-012" /></label>
            <label class="full2">Désignation<input v-model="fForm.designation" placeholder="Jeu poinçons Ø 10 mm biconvexe" /></label>
            <label>Catégorie<select v-model="fForm.categorie"><option v-for="(l, k) in CATEGORIES" :key="k" :value="k">{{ l }}</option></select></label>
            <label>Atelier<select v-model="fForm.atelier"><option v-for="(l, k) in ATELIERS" :key="k" :value="k">{{ l }}</option></select></label>
            <label>Équipement<select v-model="fForm.equipement_id"><option value="">—</option><option v-for="e in equipements" :key="e.id" :value="String(e.id)">{{ e.code }}{{ e.nom ? ' — ' + e.nom : '' }}</option></select></label>
            <label>Produit / présentation<input v-model="fForm.produit_presentation" /></label>
            <label>Nombre de pièces<input type="number" v-model="fForm.nb_pieces" /></label>
            <label>État<select v-model="fForm.etat"><option v-for="(m, k) in ETATS" :key="k" :value="k">{{ m[0] }}</option></select></label>
            <label>Localisation<input v-model="fForm.localisation" placeholder="Magasin formats — armoire B3" /></label>
            <label class="full">Caractéristiques (cotes / calibre)<input v-model="fForm.caracteristiques" /></label>
          </div>
          <div class="mf-act"><button class="btn" @click="fOpen = false">Annuler</button><button class="btn primary" @click="fEnregistrer">Enregistrer</button></div>
        </div>
        <p v-if="chargement" class="muted-sm">Chargement…</p>
        <table v-else-if="formatsFiltres.length" class="tbl">
          <thead><tr><th>Code</th><th>Désignation</th><th>Catégorie</th><th>Atelier</th><th>Équipement</th><th>Pièces</th><th>État</th><th></th></tr></thead>
          <tbody>
            <tr v-for="f in formatsFiltres" :key="f.id">
              <td class="mono"><b>{{ f.code || '—' }}</b></td>
              <td>{{ f.designation || '—' }}<span v-if="f.produit_presentation" class="sub">{{ f.produit_presentation }}</span></td>
              <td class="dim">{{ CATEGORIES[f.categorie] || f.categorie }}</td>
              <td class="dim">{{ ATELIERS[f.atelier] || f.atelier }}</td>
              <td class="dim">{{ f.equipement_id ? equipCode(f.equipement_id) : '—' }}</td>
              <td class="dim">{{ f.nb_pieces ?? '—' }}</td>
              <td><span class="bdg" :style="{ color: (ETATS[f.etat] || [])[1], background: (ETATS[f.etat] || [])[2] }">{{ (ETATS[f.etat] || [f.etat])[0] }}</span></td>
              <td class="r nowrap"><button class="ic" @click="ouvrirPieces(f)" :title="'Pièces du jeu (' + nbPiecesDe(f.id) + ')'">🧩<span v-if="nbPiecesDe(f.id)" class="ic-n">{{ nbPiecesDe(f.id) }}</span></button><button class="ic" @click="remiseFormat(f)" title="Sortie / retour">🔁</button><button class="ic" @click="fEditer(f)" title="Éditer">✎</button><button class="ic del" @click="fSupprimer(f)" title="Supprimer">🗑</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted-sm">Aucun format. Ajoutez vos jeux de format (poinçons, pièces géluleuse, formats blister…).</p>
      </section>
      </template>

      <!-- Pièces d'un jeu (drill-in) -->
      <template v-else>
        <button class="lk-back" @click="fermerPieces">← Retour au parc</button>
        <h3 class="pf-title">Pièces du jeu — {{ pieceFormat ? (pieceFormat.code || '') + (pieceFormat.designation ? ' · ' + pieceFormat.designation : '') : '' }}</h3>
        <div class="tiles">
          <div class="tile"><div class="tile-v">{{ piecesKpi.total }}</div><div class="tile-l">Pièces</div></div>
          <div class="tile"><div class="tile-v" :style="{ color: piecesKpi.a_surveiller ? '#b45309' : '#15803d' }">{{ piecesKpi.a_surveiller }}</div><div class="tile-l">À surveiller</div></div>
          <div class="tile"><div class="tile-v" :style="{ color: piecesKpi.a_retoucher ? '#1d4ed8' : '#15803d' }">{{ piecesKpi.a_retoucher }}</div><div class="tile-l">À retoucher</div></div>
          <div class="tile"><div class="tile-v" :style="{ color: piecesKpi.a_rebuter ? '#b91c1c' : '#15803d' }">{{ piecesKpi.a_rebuter }}</div><div class="tile-l">À rebuter</div></div>
        </div>
        <section class="card">
          <div class="sec-head">
            <div class="gen">Générer <input type="number" v-model="genN" class="f-in gen-n" placeholder="n" /><select v-model="genStruct" class="f-in"><option value="sup_inf">Poinçons sup + inf</option><option value="sup_inf_matrice">Sup + inf + matrice</option><option value="matrice">Matrices / segments</option></select><button class="btn" @click="genererPieces">Générer les postes</button></div>
            <button class="btn primary" @click="pcNouveau">+ Pièce</button>
          </div>
          <div v-if="piecesListe.length" class="turret">
            <span v-for="p in piecesListe" :key="p.id" class="tcell" :style="{ color: pstat(p.etat)[1], background: pstat(p.etat)[2], borderColor: pstat(p.etat)[1] }" :title="(P_TYPES[p.type] || p.type) + ' — ' + pstat(p.etat)[0]">{{ p.repere }}<small>{{ typeLettre(p.type) }}</small></span>
          </div>
          <div v-if="pcOpen" class="miniform">
            <div class="mf-grid">
              <label>Poste / repère<input v-model="pcForm.repere" placeholder="01" /></label>
              <label>Type<select v-model="pcForm.type"><option v-for="(l, k) in P_TYPES" :key="k" :value="k">{{ l }}</option></select></label>
              <label>Identifiant gravé<input v-model="pcForm.identifiant" /></label>
              <label>État<select v-model="pcForm.etat"><option v-for="(m, k) in P_STATUT" :key="k" :value="k">{{ m[0] }}</option></select></label>
            </div>
            <div class="mf-act"><button class="btn" @click="pcOpen = false">Annuler</button><button class="btn primary" @click="pcEnregistrer">Enregistrer</button></div>
          </div>
          <table v-if="piecesListe.length" class="tbl">
            <thead><tr><th>Poste</th><th>Type</th><th>Identifiant</th><th>État</th><th></th></tr></thead>
            <tbody>
              <tr v-for="p in piecesListe" :key="p.id" :class="{ 'row-crit': p.etat === 'a_rebuter' }">
                <td><b>{{ p.repere }}</b></td>
                <td class="dim">{{ P_TYPES[p.type] || p.type }}</td>
                <td class="dim">{{ p.identifiant || '—' }}</td>
                <td><span class="bdg" :style="{ color: pstat(p.etat)[1], background: pstat(p.etat)[2] }">{{ pstat(p.etat)[0] }}</span></td>
                <td class="r nowrap"><button class="ic" @click="pcEditer(p)" title="Éditer">✎</button><button class="ic del" @click="pcSupprimer(p)" title="Supprimer">🗑</button></td>
              </tr>
            </tbody>
          </table>
          <p v-else class="muted-sm">Aucune pièce. Génère les postes (ex. 29 → poinçons sup + inf) ou ajoute-les une à une.</p>
        </section>
      </template>
    </div>

    <!-- ===== SORTIES & RETOURS ===== -->
    <div v-show="tab === 'mouv'">
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ mouvKpi.mois }}</div><div class="tile-l">Remises ce mois</div></div>
        <div class="tile"><div class="tile-v" style="color:#1d4ed8">{{ mouvKpi.enProd }}</div><div class="tile-l">Formats en production</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: mouvKpi.nonConf ? '#dc2626' : '#15803d' }">{{ mouvKpi.nonConf }}</div><div class="tile-l">Contrôles non conformes</div></div>
      </div>
      <section class="card">
        <div class="sec-head"><h3 class="card-title" style="margin:0">Remises Production ⇄ Maintenance</h3><button class="btn primary" @click="mNouveau()">+ Nouvelle remise</button></div>
        <div v-if="mOpen" class="miniform">
          <div class="mf-grid">
            <label class="full2">Format<select v-model="mForm.format_id"><option value="">— sélectionner —</option><option v-for="f in formatsAll" :key="f.id" :value="String(f.id)">{{ f.code }}{{ f.designation ? ' — ' + f.designation : '' }}</option></select></label>
            <label>Sens<select v-model="mForm.sens"><option v-for="(m, k) in SENS" :key="k" :value="k">{{ m[0] }}</option></select></label>
            <label>Date<input type="date" v-model="mForm.date_mouvement" /></label>
            <label>N° OF / lot<input v-model="mForm.of_lot" /></label>
            <label>Série / présentation<input v-model="mForm.serie" /></label>
            <label>Demandeur (production)<input v-model="mForm.demandeur" /></label>
            <label>Remis par<input v-model="mForm.remis_par" /></label>
            <label>Reçu par<input v-model="mForm.recu_par" /></label>
          </div>

          <!-- Contrôle de conformité -->
          <div class="ctrl">
            <div class="ctrl-head">
              <span class="ctrl-t">Contrôle de conformité — {{ mForm.sens === 'sortie' ? 'à la sortie' : 'au retour' }}</span>
              <span class="bdg" :style="{ color: CONFORMITE[conformiteForm][1], background: CONFORMITE[conformiteForm][2] }">{{ CONFORMITE[conformiteForm][0] }}</span>
            </div>
            <label v-if="piecesDispo" class="chk toggle"><input type="checkbox" v-model="mForm.par_piece" /> Contrôle pièce par pièce ({{ nbPiecesDe(mForm.format_id) }} pièces)</label>

            <!-- Grille pièce par pièce -->
            <template v-if="mForm.par_piece && piecesCtrl.length">
              <div class="turret">
                <span v-for="(p, i) in piecesCtrl" :key="p.piece_id" class="tcell" :style="{ color: pstat(p.statut)[1], background: pstat(p.statut)[2], borderColor: pstat(p.statut)[1] }" :title="(P_TYPES[p.type] || p.type) + ' — ' + pstat(p.statut)[0]" @click="cyclePiece(i)">{{ p.repere }}<small>{{ typeLettre(p.type) }}</small></span>
              </div>
              <div class="pcg-bulk">Tout marquer : <button type="button" class="btn xs" @click="marquerTous('conforme')">Conforme</button><button type="button" class="btn xs" @click="marquerTous('a_surveiller')">À surveiller</button><span class="pcg-hint">· clic sur une case = changer son statut</span></div>
              <table class="tbl pcg">
                <thead><tr><th>Poste</th><th>Type</th><th>Statut</th><th>Défaut</th></tr></thead>
                <tbody>
                  <tr v-for="(p, i) in piecesCtrl" :key="p.piece_id" :class="{ 'row-crit': p.statut === 'a_rebuter' }">
                    <td><b>{{ p.repere }}</b></td>
                    <td class="dim">{{ P_TYPES[p.type] || p.type }}</td>
                    <td><select v-model="p.statut" class="f-in mini"><option v-for="(m, k) in P_STATUT" :key="k" :value="k">{{ m[0] }}</option></select></td>
                    <td><select v-model="p.defaut" class="f-in mini" :disabled="p.statut === 'conforme'"><option value="">—</option><option v-for="(l, k) in P_DEFAUT" :key="k" :value="k">{{ l }}</option></select></td>
                  </tr>
                </tbody>
              </table>
            </template>
            <p v-else-if="mForm.par_piece" class="muted-sm">Aucune pièce définie pour ce jeu — ajoute-les dans le Parc (bouton 🧩) ou décoche pour le contrôle au niveau du jeu.</p>

            <!-- Contrôle au niveau du jeu -->
            <div v-else-if="mForm.sens === 'sortie'" class="checks">
              <label v-for="c in CHECKS" :key="c[0]" class="chk"><input type="checkbox" v-model="mForm[c[0]]" /> {{ c[1] }}</label>
              <label class="chk reserve"><input type="checkbox" v-model="mForm.reserve_acceptee" /> Accepté sous réserve (si écart mineur)</label>
            </div>
            <div v-else class="mf-grid">
              <label>État après usage<select v-model="mForm.etat_retour"><option v-for="(l, k) in ETAT_RETOUR" :key="k" :value="k">{{ l }}</option></select></label>
            </div>

            <!-- Champs opérationnels de retour (toujours) -->
            <div v-if="mForm.sens === 'retour'" class="mf-grid retour-op">
              <label>Décision<select v-model="mForm.decision"><option v-for="(l, k) in DECISION" :key="k" :value="k">{{ l }}</option></select></label>
              <label class="chk"><input type="checkbox" v-model="mForm.nettoyage" /> Nettoyage effectué</label>
              <label v-if="suggereBon" class="chk"><input type="checkbox" v-model="mForm.creer_bon" /> Créer un bon de maintenance (GMAO)</label>
            </div>
            <label class="obs">Observation / réserves<input v-model="mForm.observation" /></label>
          </div>
          <div class="mf-act"><button class="btn" @click="mOpen = false">Annuler</button><button class="btn primary" @click="mEnregistrer">Enregistrer la remise</button></div>
        </div>
        <p v-if="chargement" class="muted-sm">Chargement…</p>
        <table v-else-if="mouvementsAll.length" class="tbl">
          <thead><tr><th>Date</th><th>Format</th><th>Sens</th><th>Équip.</th><th>OF / lot</th><th>Conformité</th><th>Acteurs</th><th></th></tr></thead>
          <tbody>
            <tr v-for="m in mouvementsAll" :key="m.id" :class="{ 'row-crit': m.conformite === 'non_conforme' }">
              <td class="dim">{{ fmtDate(m.date_mouvement) }}</td>
              <td><b>{{ formatLbl(m.format_id) }}</b></td>
              <td><span class="bdg" :style="{ color: (SENS[m.sens] || [])[1], background: (SENS[m.sens] || [])[2] }">{{ (SENS[m.sens] || [m.sens])[0] }}</span></td>
              <td class="dim">{{ m.equipement_id ? equipCode(m.equipement_id) : '—' }}</td>
              <td class="dim">{{ m.of_lot || '—' }}</td>
              <td><span class="bdg" :style="{ color: (CONFORMITE[m.conformite] || [])[1], background: (CONFORMITE[m.conformite] || [])[2] }">{{ (CONFORMITE[m.conformite] || [m.conformite])[0] }}</span><span v-if="m.sens === 'retour' && m.decision" class="sub">{{ DECISION[m.decision] }}</span></td>
              <td class="dim sm">{{ m.sens === 'sortie' ? (m.remis_par || '—') + ' → ' + (m.demandeur || '—') : (m.demandeur || '—') + ' → ' + (m.recu_par || '—') }}</td>
              <td class="r nowrap"><button class="ic" @click="exporterBon(m)" title="Bon de remise (PDF)">⬇</button><button class="ic del" @click="mSupprimer(m)" title="Supprimer">🗑</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted-sm">Aucune remise enregistrée.</p>
      </section>
    </div>

    <!-- ===== ACHATS ===== -->
    <div v-show="tab === 'achats'">
      <div class="tiles">
        <div class="tile"><div class="tile-v">{{ achatsKpi.enCours }}</div><div class="tile-l">Commandes en cours</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: achatsKpi.retard ? '#dc2626' : '#15803d' }">{{ achatsKpi.retard }}</div><div class="tile-l">En retard</div></div>
        <div class="tile"><div class="tile-v" style="color:#15803d">{{ achatsKpi.recues }}</div><div class="tile-l">Reçues</div></div>
        <div class="tile"><div class="tile-v">{{ fmtN(achatsKpi.cout) }}</div><div class="tile-l">Coût total</div></div>
      </div>
      <section class="card">
        <div class="sec-head"><h3 class="card-title" style="margin:0">Commandes de format</h3><button class="btn primary" @click="aNouveau">+ Nouvelle commande</button></div>
        <div v-if="aOpen" class="miniform">
          <div class="mf-grid">
            <label>N° commande<input v-model="aForm.numero" /></label>
            <label>Fournisseur<input v-model="aForm.fournisseur" list="dl-fourn" /><datalist id="dl-fourn"><option v-for="f in fournisseurs" :key="f" :value="f" /></datalist></label>
            <label>Date commande<input type="date" v-model="aForm.date_commande" /></label>
            <label>Format concerné<select v-model="aForm.format_id"><option value="">— nouveau / autre —</option><option v-for="f in formatsAll" :key="f.id" :value="String(f.id)">{{ f.code }}{{ f.designation ? ' — ' + f.designation : '' }}</option></select></label>
            <label class="full2">Désignation (si nouveau / libre)<input v-model="aForm.designation" placeholder="Jeu poinçons Ø 10 mm, poinçons sup de rechange…" /></label>
            <label>Portée<select v-model="aForm.portee"><option v-for="(l, k) in ACH_PORTEE" :key="k" :value="k">{{ l }}</option></select></label>
            <label v-if="aForm.portee === 'pieces'">Type de pièce<select v-model="aForm.type_piece"><option v-for="(l, k) in P_TYPES" :key="k" :value="k">{{ l }}</option></select></label>
            <label>Quantité<input type="number" v-model="aForm.quantite" /></label>
            <label>Coût<input type="number" v-model="aForm.cout" /></label>
            <label>Livraison prévue<input type="date" v-model="aForm.date_livraison_prevue" /></label>
            <label>Date réception<input type="date" v-model="aForm.date_reception" /></label>
            <label>Statut<select v-model="aForm.statut"><option v-for="(m, k) in ACH_STATUT" :key="k" :value="k">{{ m[0] }}</option></select></label>
            <label class="full">Observation<input v-model="aForm.observation" /></label>
          </div>
          <div class="mf-act"><button class="btn" @click="aOpen = false">Annuler</button><button class="btn primary" @click="aEnregistrer">Enregistrer</button></div>
        </div>
        <p v-if="chargement" class="muted-sm">Chargement…</p>
        <table v-else-if="achatsAll.length" class="tbl">
          <thead><tr><th>N°</th><th>Fournisseur</th><th>Objet</th><th>Portée</th><th class="r">Qté</th><th class="r">Coût</th><th>Livraison prévue</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            <tr v-for="a in achatsAll" :key="a.id" :class="{ 'row-crit': achEnRetard(a) }">
              <td class="mono"><b>{{ a.numero || '—' }}</b></td>
              <td>{{ a.fournisseur || '—' }}</td>
              <td>{{ achatLibelle(a) }}</td>
              <td class="dim">{{ ACH_PORTEE[a.portee] || a.portee }}<span v-if="a.portee === 'pieces' && a.type_piece" class="sub">{{ P_TYPES[a.type_piece] || a.type_piece }}</span></td>
              <td class="r">{{ a.quantite ?? '—' }}</td>
              <td class="r">{{ a.cout != null ? fmtN(a.cout) : '—' }}</td>
              <td class="dim">{{ fmtDate(a.date_livraison_prevue) }}<span v-if="achEnRetard(a)" class="sub" style="color:#b91c1c">en retard</span></td>
              <td><span class="bdg" :style="{ color: (ACH_STATUT[a.statut] || [])[1], background: (ACH_STATUT[a.statut] || [])[2] }">{{ (ACH_STATUT[a.statut] || [a.statut])[0] }}</span></td>
              <td class="r nowrap"><button class="ic" @click="aEditer(a)" title="Éditer">✎</button><button class="ic del" @click="aSupprimer(a)" title="Supprimer">🗑</button></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted-sm">Aucune commande. Enregistre tes achats de jeux et de pièces de format.</p>
      </section>
    </div>

    <!-- ===== TABLEAU DE BORD ===== -->
    <div v-show="tab === 'tdb'">
      <div class="tiles">
        <div class="tile"><div class="tile-v" style="color:#1d4ed8">{{ tdbKpi.enProd }}</div><div class="tile-l">En production</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: tdbKpi.enMaint ? '#b45309' : '#15803d' }">{{ tdbKpi.enMaint }}</div><div class="tile-l">En maintenance</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: tdbKpi.txSortie != null && tdbKpi.txSortie < 90 ? '#b45309' : '#15803d' }">{{ tdbKpi.txSortie == null ? '—' : tdbKpi.txSortie + ' %' }}</div><div class="tile-l">Conformité sortie ({{ tdbKpi.nbS }})</div></div>
        <div class="tile"><div class="tile-v" :style="{ color: tdbKpi.txRetour != null && tdbKpi.txRetour < 90 ? '#b45309' : '#15803d' }">{{ tdbKpi.txRetour == null ? '—' : tdbKpi.txRetour + ' %' }}</div><div class="tile-l">Conformité retour ({{ tdbKpi.nbR }})</div></div>
      </div>
      <div class="cols">
        <section class="card">
          <h3 class="card-title">Répartition par état</h3>
          <div class="bars">
            <div v-for="r in repartEtat" :key="r.k" class="barline">
              <span class="barlbl">{{ ETATS[r.k][0] }}</span>
              <div class="bartrack"><div class="barfill" :style="{ width: r.pct + '%', background: ETATS[r.k][1] }"></div></div>
              <span class="barn">{{ r.n }}</span>
            </div>
          </div>
          <div class="ateliers">
            <div class="at"><span class="at-n">{{ repartAtelier.fabrication }}</span><span class="at-l">Fabrication</span></div>
            <div class="at"><span class="at-n">{{ repartAtelier.conditionnement }}</span><span class="at-l">Conditionnement</span></div>
          </div>
        </section>
        <section class="card">
          <h3 class="card-title">Formats en maintenance</h3>
          <table v-if="enMaintListe.length" class="tbl">
            <thead><tr><th>Code</th><th>Désignation</th><th>Équipement</th></tr></thead>
            <tbody><tr v-for="f in enMaintListe" :key="f.id"><td class="mono"><b>{{ f.code || '—' }}</b></td><td class="dim">{{ f.designation || '—' }}</td><td class="dim">{{ f.equipement_id ? equipCode(f.equipement_id) : '—' }}</td></tr></tbody>
          </table>
          <p v-else class="muted-sm">Aucun format en maintenance.</p>
        </section>
      </div>
      <section v-if="piecesStats.total" class="card" style="margin-bottom:12px">
        <h3 class="card-title">Pièces de format ({{ piecesStats.total }})</h3>
        <div class="pstat-row">
          <div v-for="k in ['conforme', 'a_surveiller', 'a_retoucher', 'a_rebuter']" :key="k" class="pstat" :style="{ borderColor: pstat(k)[1] }">
            <span class="pstat-v" :style="{ color: pstat(k)[1] }">{{ piecesStats[k] }}</span>
            <span class="pstat-l">{{ pstat(k)[0] }}</span>
          </div>
        </div>
      </section>
      <section class="card">
        <div class="sec-head"><h3 class="card-title" style="margin:0">Historique d'un format (fiche de vie)</h3>
          <select v-model="histId" class="f-in"><option value="">— choisir un format —</option><option v-for="f in formatsAll" :key="f.id" :value="String(f.id)">{{ f.code }}{{ f.designation ? ' — ' + f.designation : '' }}</option></select>
        </div>
        <table v-if="histMouv.length" class="tbl">
          <thead><tr><th>Date</th><th>Sens</th><th>OF / lot</th><th>Conformité</th><th>Décision</th><th>Observation</th></tr></thead>
          <tbody>
            <tr v-for="m in histMouv" :key="m.id">
              <td class="dim">{{ fmtDate(m.date_mouvement) }}</td>
              <td><span class="bdg" :style="{ color: (SENS[m.sens] || [])[1], background: (SENS[m.sens] || [])[2] }">{{ (SENS[m.sens] || [m.sens])[0] }}</span></td>
              <td class="dim">{{ m.of_lot || '—' }}</td>
              <td><span class="bdg" :style="{ color: (CONFORMITE[m.conformite] || [])[1], background: (CONFORMITE[m.conformite] || [])[2] }">{{ (CONFORMITE[m.conformite] || [m.conformite])[0] }}</span></td>
              <td class="dim">{{ m.sens === 'retour' ? (DECISION[m.decision] || '—') : '—' }}</td>
              <td class="dim sm">{{ m.observation || '—' }}</td>
            </tr>
          </tbody>
        </table>
        <p v-else-if="histId" class="muted-sm">Aucun mouvement pour ce format.</p>
        <p v-else class="muted-sm">Choisissez un format pour voir son historique de remises et contrôles.</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.fmt { padding: 2px; }
.muted-sm { color: #94a3b8; font-size: 13px; padding: 6px 2px; }
.ctab-bar { display: flex; gap: 2px; border-bottom: 2px solid #e2e8f0; margin: 0 0 18px; overflow-x: auto; }
.ctab { border: 0; background: none; font: inherit; font-size: 14px; font-weight: 700; color: #64748b; padding: 11px 16px; cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 7px; border-bottom: 2px solid transparent; margin-bottom: -2px; }
.ctab:hover { color: #0891b2; }
.ctab.on { color: #0891b2; border-bottom-color: #0891b2; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 16px; }
.tile { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; }
.tile-v { font-size: 25px; font-weight: 800; color: #0f172a; line-height: 1.05; font-variant-numeric: tabular-nums; }
.tile-l { font-size: 12.5px; color: #64748b; font-weight: 600; margin-top: 4px; }
.cols { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px; }
@media (max-width: 820px) { .cols { grid-template-columns: 1fr; } }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px 18px; box-shadow: 0 1px 2px rgba(16,24,40,.04); margin-bottom: 12px; }
.card-title { font-size: 15px; font-weight: 800; color: #0f172a; margin: 0 0 12px; }
.sec-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.filtres { display: flex; gap: 8px; flex-wrap: wrap; flex: 1; }
.f-in { font: inherit; font-size: 13px; font-weight: 500; color: #1b2733; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.btn { border: 1px solid #cbd5e1; background: #fff; color: #334155; font-weight: 700; font-size: 13px; padding: 8px 13px; border-radius: 9px; cursor: pointer; }
.btn:hover { background: #f8fafc; }
.btn.primary { background: #0891b2; border-color: #0891b2; color: #fff; }
.btn.primary:hover { background: #0e7490; }
.miniform { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin-bottom: 14px; }
.mf-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 11px 14px; }
.mf-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #475569; }
.mf-grid label.full { grid-column: 1 / -1; }
.mf-grid label.full2 { grid-column: span 2; }
.mf-grid label.chk { flex-direction: row; align-items: center; gap: 7px; }
.mf-grid input, .mf-grid select { font: inherit; font-size: 13.5px; font-weight: 500; color: #1b2733; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.mf-grid label.chk input { width: auto; }
.mf-act { display: flex; justify-content: flex-end; gap: 9px; margin-top: 12px; }
.ctrl { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 13px; margin-top: 13px; }
.ctrl-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 11px; }
.ctrl-t { font-size: 12.5px; font-weight: 800; color: #0f172a; }
.checks { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 16px; }
.checks .chk { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; color: #334155; }
.checks .chk.reserve { grid-column: 1 / -1; color: #b45309; }
.checks .chk input { width: auto; }
.obs { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #475569; margin-top: 11px; }
.obs input { font: inherit; font-size: 13.5px; font-weight: 500; color: #1b2733; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.tbl { width: 100%; border-collapse: collapse; font-size: 13px; }
.tbl th { text-align: left; font-size: 10.5px; color: #64748b; font-weight: 700; padding: 7px 8px; border-bottom: 1px solid #e2e8f0; text-transform: uppercase; letter-spacing: .02em; }
.tbl td { padding: 8px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
.tbl .r { text-align: right; } .tbl .dim { color: #64748b; } .tbl .sm { font-size: 12px; }
.tbl .mono { font-variant-numeric: tabular-nums; }
.tbl .nowrap { white-space: nowrap; }
.sub { display: block; font-size: 11.5px; color: #94a3b8; font-weight: 500; margin-top: 1px; }
.row-crit td { background: #fef2f2; }
.bdg { font-size: 11px; font-weight: 800; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.ic { border: 0; background: none; cursor: pointer; font-size: 14px; padding: 3px 5px; border-radius: 6px; opacity: .75; }
.ic:hover { opacity: 1; background: #f1f5f9; } .ic.del:hover { background: #fee2e2; }
.bars { display: flex; flex-direction: column; gap: 9px; }
.barline { display: flex; align-items: center; gap: 10px; }
.barlbl { font-size: 12px; font-weight: 600; color: #475569; width: 112px; flex-shrink: 0; }
.bartrack { flex: 1; height: 16px; background: #f1f5f9; border-radius: 6px; overflow: hidden; }
.barfill { height: 100%; border-radius: 6px; min-width: 2px; }
.barn { font-size: 13px; font-weight: 800; color: #0f172a; width: 28px; text-align: right; font-variant-numeric: tabular-nums; }
.ateliers { display: flex; gap: 12px; margin-top: 14px; }
.at { flex: 1; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; text-align: center; }
.at-n { display: block; font-size: 22px; font-weight: 800; color: #0891b2; font-variant-numeric: tabular-nums; }
.at-l { font-size: 11.5px; color: #64748b; font-weight: 600; }
.ic-n { font-size: 9.5px; font-weight: 800; color: #0891b2; margin-left: 1px; vertical-align: super; }
.lk-back { border: 0; background: none; color: #0891b2; font-weight: 700; font-size: 13px; cursor: pointer; padding: 2px 0 6px; }
.lk-back:hover { text-decoration: underline; }
.pf-title { font-size: 16px; font-weight: 800; color: #0f172a; margin: 2px 0 14px; }
.gen { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; font-size: 12.5px; font-weight: 700; color: #475569; }
.gen-n { width: 70px; }
.toggle { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 700; color: #0891b2; background: #ecfeff; border: 1px solid #a5f3fc; border-radius: 8px; padding: 7px 11px; margin-bottom: 12px; cursor: pointer; }
.toggle input { width: auto; }
.turret { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 13px; }
.tcell { display: inline-flex; flex-direction: column; align-items: center; justify-content: center; width: 38px; height: 38px; border: 1.5px solid; border-radius: 8px; font-size: 12px; font-weight: 800; line-height: 1; cursor: pointer; user-select: none; }
.tcell small { font-size: 8px; font-weight: 700; opacity: .75; margin-top: 1px; }
.pcg { margin-top: 4px; }
.pcg .f-in.mini { padding: 4px 7px; font-size: 12.5px; }
.pcg-bulk { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; font-size: 12px; font-weight: 700; color: #475569; margin-bottom: 10px; }
.pcg-hint { color: #94a3b8; font-weight: 500; }
.btn.xs { padding: 4px 9px; font-size: 12px; }
.retour-op { margin-top: 12px; }
.pstat-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; }
.pstat { border: 1px solid #e2e8f0; border-left-width: 3px; border-radius: 10px; padding: 11px 13px; }
.pstat-v { display: block; font-size: 22px; font-weight: 800; font-variant-numeric: tabular-nums; line-height: 1.1; }
.pstat-l { font-size: 12px; color: #64748b; font-weight: 600; }
@media (max-width: 820px) { .mf-grid { grid-template-columns: 1fr; } .mf-grid label.full2 { grid-column: 1; } .checks { grid-template-columns: 1fr; } }
</style>
