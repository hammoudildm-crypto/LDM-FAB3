// =====================================================================
//  Modèle partagé — Instruction de Fabrication & Relevé des paramètres
//  Un seul modèle, deux affichages : les deux pages lisent la même gamme,
//  les mêmes templates de phase et la même formule (nomenclature).
// =====================================================================

// Catalogue des phases de fabrication. produits.gamme (ou la fiche référentiel)
// peut stocker soit la clé, soit le nom de la phase : on reconnaît les deux.
export const PHASE_DEF = [
  { k: 'pesee', nom: 'Pesée', alias: ['pesee'] },
  { k: 'granulation_sechage', nom: 'Granulation & Séchage', alias: ['granulation et sechage', 'granulation & sechage', 'granulation sechage', 'granulation', 'sechage'] },
  { k: 'tamisage_melange', nom: 'Tamisage & Mélange', alias: ['tamisage et melange', 'tamisage & melange', 'tamisage melange', 'melange', 'tamisage'] },
  { k: 'compression', nom: 'Compression', alias: ['compression'] },
  { k: 'remplissage_gelules', nom: 'Remplissage des gélules', alias: ['remplissage des gelules', 'remplissage gelules', 'remplissage', 'gelules', 'gelule'] },
  { k: 'pelliculage', nom: 'Pelliculage', alias: ['pelliculage'] },
  { k: 'melange_creme_pommade', nom: 'Mélange crème & pommade', alias: ['melange creme pommade', 'melange creme & pommade', 'creme', 'pommade'] },
  { k: 'conditionnement', nom: 'Conditionnement', alias: ['conditionnement'] },
]
export const GAMME_DEFAUT = ['pesee', 'tamisage_melange', 'compression', 'pelliculage']
export const OP_SUP = ['Opérateur', 'Superviseur']
export const PHASE_REF = { granulation_sechage: 'IF PFSER14 · v04 · AQ-SOP-108-02/FRM3' }

export function slug(s) { return String(s).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ') }
export function matchPhase(entry) {
  const s = slug(typeof entry === 'object' && entry ? (entry.k || entry.key || entry.nom || entry.name || '') : entry)
  if (!s) return null
  for (const d of PHASE_DEF) if (d.k === s || d.alias.includes(s)) return { k: d.k, nom: d.nom }
  return { k: 'autre:' + s, nom: (typeof entry === 'string' ? entry : s) }
}
export function gammeToPhases(g) {
  let arr = Array.isArray(g) ? g : (typeof g === 'string' && g.trim() ? g.split(/[,;|]/) : [])
  const seen = new Set(), out = []
  for (const e of arr) { const d = matchPhase(e); if (d && !seen.has(d.k)) { seen.add(d.k); out.push(d) } }
  return out
}
export function resoudreGamme(opsG, refG) { let ph = gammeToPhases(opsG); if (!ph.length) ph = gammeToPhases(refG); return ph.length ? ph : gammeToPhases(GAMME_DEFAUT) }

export function fmt(v) { if (v == null || v === '') return ''; return typeof v === 'number' ? v.toLocaleString('fr-FR') : String(v) }
export function consigneTxt(p) {
  if (p.consigne) return p.consigne
  if (p.min != null && p.max != null) return fmt(p.min) + ' – ' + fmt(p.max)
  if (p.max != null) return '≤ ' + fmt(p.max)
  if (p.min != null) return '≥ ' + fmt(p.min)
  return '—'
}

// Matières de la formule, groupées par phase d'introduction.
//  detail=false -> { phase: [désignation] } ; detail=true -> { phase: [{c,de,qt}] }
// L'étape d'introduction « mélange final » (lubrification) fait partie de la
// phase Tamisage & Mélange : on y route ses matières extragranulaires.
const INTRO_MAP = { melange_final: 'tamisage_melange' }
export function matieresParPhase(fiche, detail) {
  const m = {}
  const add = (phase, x) => { const de = String((x && x.de) || '').trim(); if (!de) return; const ph = INTRO_MAP[phase] || phase; (m[ph] = m[ph] || []).push(detail ? { c: x.c || '', de, qt: x.qt || '' } : de) }
  for (const x of (fiche && fiche.formule || [])) { if (x && x.c === '/') continue; add((x && x.etape) || 'granulation_sechage', x) }
  for (const x of (fiche && fiche.formuleP || [])) { if (x && x.c === '/') continue; add((x && x.etape) || 'pelliculage', x) }
  if (!detail) for (const k in m) m[k] = [...new Set(m[k])]
  return m
}

// -------------------------------------------------------------------
//  TEMPLATES : modèle de paramètres par clé de phase.
// -------------------------------------------------------------------
export const TEMPLATES = {
  // ---- Pesée (version allégée — le détail des pesées est dans l'eBMR) ----
  pesee: [
    { nom: 'Opérations préliminaires', code: '1', type: 'checklist', visas: OP_SUP,
      col: 'Vérifications avant démarrage', items: [
        'Vide de ligne — salle et équipements libérés du produit précédent',
        'Nettoyage des équipements et locaux (étiquettes « Nettoyé »)',
        'Documents de l\'instruction de fabrication présents',
        'Habillage spécifique / réglementaire du personnel',
        'Absence de plaies ouvertes ou maladies contagieuses chez le personnel',
        'Vérification journalière des balances',
        'Intégrité et propreté des contenants des matières premières',
        'Autorisation AQ de démarrage obtenue'] },
    { nom: 'Conditions environnementales (avant démarrage)', code: '2', type: 'ponctuel', visas: OP_SUP, params: [
      { nom: 'N° de salle de pesée', consigne: 'À noter' },
      { nom: 'Heure de démarrage', heure: true, consigne: 'À noter' },
      { nom: 'Température', unite: '°C', min: 15, max: 25, consigne: '15 – 25' },
      { nom: 'Humidité relative', unite: '%', max: 60, consigne: '≤ 60' },
      { nom: 'Différence de pression', unite: 'mmH₂O', min: 1, consigne: '≥ 1' }] },
    { nom: 'Équipements & étalonnage des balances', code: '3', type: 'checklist', visas: OP_SUP,
      col: 'Vérifications des équipements', items: [
        'Balance de pesée — fonctionnement à vide conforme',
        'Balance de pesée — statut de qualification conforme',
        'Étalonnage de la balance effectué le jour même',
        'Références des balances notées dans le dossier de lot'] },
    { nom: 'Réception des matières premières', code: '4', type: 'checklist', source: 'formule', phase: 'pesee', visas: OP_SUP,
      col: 'Matières reçues (depuis la formule du produit) — contenant intègre, étiquette « Accepté »', items: [] },
    { nom: 'Conditions au cours du process', code: '5', type: 'periodique', intervalle: 30, params: [
      { nom: 'Température', unite: '°C', min: 15, max: 25 },
      { nom: 'Humidité relative', unite: '%', max: 60 },
      { nom: 'Différence de pression', unite: 'mmH₂O', min: 1 }] },
    { nom: 'Validation de fin de pesée', code: '6', type: 'ponctuel', visas: OP_SUP, params: [
      { nom: 'Heure de fin de pesée', heure: true, consigne: 'À noter' },
      { nom: 'Pesée détaillée réalisée dans l\'eBMR / Calcul de pesée', bool: true, consigne: 'Oui' },
      { nom: 'Bilan massique conforme', bool: true, consigne: 'Oui' }] },
  ],

  granulation_sechage: [
    { nom: 'Mélange à sec — Matières', code: '12.1.1', type: 'checklist', visas: OP_SUP, source: 'formule', phase: 'granulation_sechage',
      col: 'Matières introduites dans le granulateur (depuis la formule du produit)', items: [] },
    { nom: 'Mélange à sec — Paramètres', code: '12.1', type: 'ponctuel', visas: OP_SUP, params: [
      { nom: 'Fermeture du granulateur mélangeur vérifiée', bool: true, consigne: 'Oui' },
      { nom: 'Mélange démarré avec les paramètres ci-dessous', bool: true, consigne: 'Oui' },
      { nom: 'Vitesse impulseur', unite: 'RPM', min: 70, max: 90, consigne: '80 ± 10' },
      { nom: 'Hachoir', unite: 'On/Off', eq: 'Off', consigne: 'Off' },
      { nom: 'Température produit à la fin de phase', unite: '°C', min: 23, max: 26, consigne: '23,0 – 26,0' },
      { nom: 'Début du mélange', heure: true, consigne: 'À noter' },
      { nom: 'Fin du mélange', heure: true, consigne: 'À noter' },
      { nom: 'Durée du mélange', unite: 'min', consigne: '15' }] },
    { nom: 'Mouillage (pulvérisation)', code: '12.2', type: 'ponctuel', visas: OP_SUP, params: [
      { nom: 'Quantité d\'eau purifiée', unite: 'kg', consigne: '7,2' },
      { nom: 'Vitesse impulseur', unite: 'tr/min', min: 70, max: 90, consigne: '80 ± 10 (cible 80)' },
      { nom: 'Hachoir', unite: 'On/Off', eq: 'Off', consigne: 'Off' },
      { nom: 'Référence buse de pulvérisation', eq: 'UNIJET 8003', consigne: 'UNIJET 8003' },
      { nom: 'Pression de pulvérisation', unite: 'bar', consigne: '2,0' },
      { nom: 'Débit du fluide de granulation', unite: 'kg/min', consigne: '0,88' },
      { nom: 'Durée d\'introduction de l\'eau', unite: 'min', consigne: '8' },
      { nom: 'Durée de phase', unite: 'min', consigne: '8' },
      { nom: 'Température produit fin de phase', unite: '°C', min: 25, max: 27, consigne: '25 – 27' }] },
    { nom: 'Granulation', code: '12.3', type: 'ponctuel', visas: OP_SUP, params: [
      { nom: 'Vitesse impulseur', unite: 'tr/min', min: 70, max: 90, consigne: '80 ± 10 (cible 80)' },
      { nom: 'Hachoir', unite: 'On/Off', eq: 'Off', consigne: 'Off' },
      { nom: 'Durée de granulation', unite: 'min', min: 17, max: 22, consigne: '17 – 22' },
      { nom: 'Début de granulation', heure: true, consigne: 'À noter' },
      { nom: 'Fin de granulation', heure: true, consigne: 'À noter' },
      { nom: 'Température produit fin de phase', unite: '°C', min: 26, max: 30.5, consigne: '26 – 30,5' }] },
    { nom: 'Mouillage & granulation additionnelle', code: '12.4', type: 'ponctuel', optionnel: true, visas: OP_SUP,
      note: 'Uniquement si nécessaire (sinon NA) — autorisation du superviseur requise.', params: [
      { nom: 'Quantité d\'eau purifiée supplémentaire', unite: 'kg', consigne: 'À déterminer' },
      { nom: 'Vitesse impulseur', unite: 'tr/min', min: 70, max: 90, consigne: '80 ± 10 (cible 80)' },
      { nom: 'Hachoir', unite: 'On/Off', eq: 'Off', consigne: 'Off' },
      { nom: 'Référence buse de pulvérisation', eq: 'UNIJET 8003', consigne: 'UNIJET 8003' },
      { nom: 'Pression de pulvérisation', unite: 'bar', consigne: '2,0' },
      { nom: 'Débit du fluide de granulation', unite: 'kg/min', consigne: '0,88' },
      { nom: 'Durée d\'introduction de l\'eau', unite: 'min', consigne: 'À déterminer' },
      { nom: 'Durée de phase', unite: 'min', consigne: 'À déterminer' },
      { nom: 'Température produit fin de phase', unite: '°C', min: 26, max: 30.5, consigne: '26 – 30,5' }] },
    { nom: 'Séchage — Préchauffage (LAF)', code: '12.5.1', type: 'ponctuel', params: [
      { nom: 'Heure de début du préchauffage', heure: true, consigne: 'À noter' },
      { nom: 'Température', unite: '°C', min: 40, max: 60, consigne: '50 ± 10' },
      { nom: 'Débit de soufflage', unite: 'm³/h', min: 1000, max: 2200, consigne: '1000 – 2200' },
      { nom: 'Durée de préchauffage', unite: 'min', consigne: '60' }] },
    { nom: 'Séchage — Transfert & vérifications', code: '12.5.2', type: 'checklist', col: 'Opération', items: [
      'Transférer le granulé humide vers le sécheur à lit d\'air fluidisé',
      'Vérifier le positionnement et l\'intégrité du filtre, et la fermeture du lit d\'air fluidisé'] },
    { nom: 'Séchage', code: '12.5.2', type: 'periodique', intervalle: 5, duree: { min: 80, max: 120 }, params: [
      { nom: 'Température de soufflage', unite: '°C', min: 50, max: 60 },
      { nom: 'Température produit', unite: '°C', min: 23.6, max: 34.7 },
      { nom: 'Température de sortie', unite: '°C', min: 21.8, max: 30 },
      { nom: 'Débit de soufflage', unite: 'm³/h', min: 1000, max: 2200 },
      { nom: 'Fréquence secouage filtre', unite: '', bool: true, consigne: 'Toutes les 5 min' }] },
    { nom: 'IPC — Humidité résiduelle', code: '12.5', type: 'ponctuel', params: [
      { nom: 'Humidité résiduelle (granulé séché)', unite: '%', min: 2, max: 3.2, consigne: '2,0 – 3,2 (cible < 2,5)' }] },
    { nom: 'Refroidissement', code: '12.5', type: 'periodique', intervalle: 5, note: 'À réaliser si température produit > 30 °C.', params: [
      { nom: 'Température de soufflage', unite: '°C', consigne: 'À noter (min)' },
      { nom: 'Température produit', unite: '°C', max: 30, consigne: '≤ 30' },
      { nom: 'Température de sortie', unite: '°C', consigne: 'À noter' },
      { nom: 'Débit de soufflage', unite: 'm³/h', consigne: 'À noter' },
      { nom: 'Fréquence secouage filtre', unite: '', bool: true, consigne: 'Chaque 5 min' }] },
    { nom: 'Calibrage', code: '12.6', type: 'ponctuel', params: [
      { nom: 'Ouverture de maille du tamis', unite: 'mm', consigne: '1,25' },
      { nom: 'Vitesse calibreur', unite: 'RPM', min: 600, max: 1000, consigne: '800 ± 200' },
      { nom: 'Quantité retenue sur le tamis', unite: 'g', consigne: 'À noter' },
      { nom: 'Durée de calibrage', unite: 'min', min: 20, max: 30, consigne: '20 – 30' }] },
  ],

  // ---- Tamisage & Mélange final (pages 57-68) ----
  tamisage_melange: [
    { nom: 'Conditions environnementales (avant démarrage)', code: '3', type: 'ponctuel', visas: OP_SUP, params: [
      { nom: 'Heure de relevé', heure: true, consigne: 'À noter' },
      { nom: 'Température', unite: '°C', min: 15, max: 25, consigne: '15 – 25' },
      { nom: 'Humidité relative', unite: '%', max: 60, consigne: '≤ 60' },
      { nom: 'Différence de pression', unite: 'mmH₂O', min: 1, consigne: '≥ 1' }] },
    { nom: 'Réception des matières (extragranulaires)', code: '10', type: 'checklist', visas: OP_SUP, source: 'formule', phase: 'tamisage_melange',
      col: 'Matières du mélange final (depuis la formule — étape « mélange final »)', items: [] },
    { nom: 'Mélange (dilution)', code: '12', type: 'ponctuel', visas: OP_SUP, note: 'Matières : granulé calibré + HPMC K 100 SR F2 (fractionner sur les 2 côtés du mélangeur en V).', params: [
      { nom: 'Vitesse du mélangeur', unite: 'rpm', consigne: '8' },
      { nom: 'Durée du mélange', unite: 'min', consigne: '26' },
      { nom: 'Début du mélange', heure: true, consigne: 'À noter' },
      { nom: 'Fin du mélange', heure: true, consigne: 'À noter' }] },
    { nom: 'Tamisage du lubrifiant', code: '12.1', type: 'ponctuel', visas: OP_SUP, note: 'Tamisage manuel du stéarate de magnésium MF-3-V (après ajout d\'une pelle du mélange de dilution).', params: [
      { nom: 'Ouverture de maille du tamis', unite: 'mm', consigne: '0,8' },
      { nom: 'Quantité retenue sur le tamis', unite: 'g', consigne: 'À noter' },
      { nom: 'Durée du tamisage', unite: 'min', min: 10, max: 20, consigne: '10 – 20' },
      { nom: 'Heure de début', heure: true, consigne: 'À noter' },
      { nom: 'Heure de fin', heure: true, consigne: 'À noter' }] },
    { nom: 'Mélange final (lubrification)', code: '12.2', type: 'ponctuel', visas: OP_SUP, note: 'Mélange de dilution + stéarate de magnésium MF-3-V tamisé.', params: [
      { nom: 'Vitesse du mélangeur', unite: 'rpm', consigne: '8' },
      { nom: 'Durée du mélange', unite: 'min', consigne: '9' },
      { nom: 'Début du mélange', heure: true, consigne: 'À noter' },
      { nom: 'Fin du mélange', heure: true, consigne: 'À noter' }] },
    { nom: 'Conditions au cours du process', code: '9', type: 'periodique', intervalle: 30, params: [
      { nom: 'Température', unite: '°C', min: 15, max: 25 },
      { nom: 'Humidité relative', unite: '%', max: 60 },
      { nom: 'Différence de pression', unite: 'mmH₂O', min: 1 }] },
    { nom: 'IPC — fin de mélange', code: 'IPC', type: 'ponctuel', params: [
      { nom: 'Humidité résiduelle (mélange final)', unite: '%', min: 2, max: 3.5, consigne: '2,0 – 3,5' },
      { nom: 'Densité tassée', unite: '', consigne: 'À noter' },
      { nom: 'Granulométrie', unite: '', consigne: 'À noter' }] },
  ],

  // ---- Compression (pages 74-95) ----
  compression: [
    { nom: 'Conditions environnementales (avant démarrage)', code: '3', type: 'ponctuel', visas: OP_SUP, params: [
      { nom: 'Heure de relevé', heure: true, consigne: 'À noter' },
      { nom: 'Température', unite: '°C', min: 15, max: 25, consigne: '15 – 25' },
      { nom: 'Humidité relative', unite: '%', max: 60, consigne: '≤ 60' },
      { nom: 'Différence de pression', unite: 'mmH₂O', min: 1, consigne: '≥ 1' }] },
    { nom: 'Paramètres physiques du comprimé', code: 'b', type: 'ponctuel', note: 'Comprimé oblong, sécable, gravé « DIA 60 » sur les 2 faces, blanc.', params: [
      { nom: 'Masse cible du comprimé', unite: 'mg', consigne: '320' },
      { nom: 'Dureté moyenne', unite: 'N', min: 60, max: 120, consigne: '60 – 120' },
      { nom: 'Épaisseur', unite: 'mm', min: 3, max: 5, consigne: '3,0 – 5,0 (cible 4,0)' },
      { nom: 'Longueur', unite: 'mm', consigne: '15' },
      { nom: 'Largeur', unite: 'mm', consigne: '7' },
      { nom: 'Friabilité', unite: '%', max: 1, consigne: '< 1 (pas de comprimés cassés)' }] },
    { nom: 'Paramètres de compression', code: 'c', type: 'ponctuel', visas: OP_SUP, params: [
      { nom: 'Force de compression', unite: 'kN', min: 18, max: 28, consigne: '18 – 28' },
      { nom: 'Force de pré-compression', unite: 'kN', min: 1.5, max: 2.5, consigne: '1,5 – 2,5' },
      { nom: 'Vitesse fill-o-matic', unite: 'rpm', consigne: '35' },
      { nom: 'Hauteur tranche de compression', unite: 'mm', min: 1, max: 2, consigne: '1 – 2' },
      { nom: 'Hauteur tranche de pré-compression', unite: 'mm', min: 2, max: 3, consigne: '2 – 3' },
      { nom: 'Volume de remplissage', unite: 'mm', min: 5, max: 7, consigne: '5 – 7' },
      { nom: 'Cadence', unite: '×1000 cps/h', consigne: '60' },
      { nom: 'S-rel', unite: '%', max: 10, consigne: '< 10' }] },
    { nom: 'Contrôle des comprimés au lancement', code: 'd', type: 'checklist', visas: OP_SUP, col: 'Contrôle à réaliser', items: [
      'Aspect (21 comprimés)', 'Épaisseur Min–Max (21 comprimés)', 'Masse moyenne (20 comprimés)',
      'Uniformité de masse (20 comprimés)', 'Dureté (21 comprimés)', 'Friabilité (21 comprimés)',
      'Montage et intégrité des poinçons'] },
    { nom: 'Conditions au cours du process', code: 'env', type: 'periodique', intervalle: 30, params: [
      { nom: 'Température', unite: '°C', min: 15, max: 25 },
      { nom: 'Humidité relative', unite: '%', max: 60 },
      { nom: 'Différence de pression', unite: 'mmH₂O', min: 1 }] },
    { nom: 'IPC — en cours de compression (toutes les 15 min)', code: '14', type: 'periodique', intervalle: 15, note: 'Friabilité à contrôler toutes les 2 h (< 1 %, pas de comprimés cassés).', params: [
      { nom: 'Masse moyenne (20 cp)', unite: 'mg', consigne: '320' },
      { nom: 'Aspect', unite: '', bool: true, consigne: 'Conforme' },
      { nom: 'Dureté', unite: 'N', min: 60, max: 120 },
      { nom: 'Épaisseur', unite: 'mm', min: 3, max: 5 }] },
  ],
}

// ---- Paramètres / tests personnalisés (table releves_parametres) ----
function persoToParam(p) {
  const o = { nom: p.parametre, unite: p.unite || '', perso: true }
  const t = p.type_consigne
  if (t === 'plage') { if (p.vmin != null) o.min = Number(p.vmin); if (p.vmax != null) o.max = Number(p.vmax); o.consigne = p.consigne_txt || (fmt(p.vmin) + ' – ' + fmt(p.vmax)) }
  else if (t === 'max') { if (p.vmax != null) o.max = Number(p.vmax); o.consigne = p.consigne_txt || ('≤ ' + fmt(p.vmax)) }
  else if (t === 'min') { if (p.vmin != null) o.min = Number(p.vmin); o.consigne = p.consigne_txt || ('≥ ' + fmt(p.vmin)) }
  else if (t === 'bool') { o.bool = true; o.consigne = p.consigne_txt || 'Oui' }
  else if (t === 'eq') { o.eq = p.valeur_txt || ''; o.consigne = p.consigne_txt || (p.valeur_txt || '') }
  else { o.consigne = p.consigne_txt || (p.cible != null ? fmt(p.cible) : 'À noter') }
  return o
}
// Fusionne le modèle intégré d'une phase avec les paramètres perso (ajoutés à une
// étape existante, ou regroupés dans une nouvelle étape).
export function fusionnerPhase(phaseKey, perso) {
  const base = TEMPLATES[phaseKey] ? JSON.parse(JSON.stringify(TEMPLATES[phaseKey])) : []
  const list = (perso || []).filter(p => p.phase === phaseKey && p.actif !== false).slice().sort((a, b) => (a.ordre || 0) - (b.ordre || 0))
  if (!list.length) return base
  const byEtape = {}
  for (const p of list) { (byEtape[p.etape] = byEtape[p.etape] || []).push(p) }
  for (const e of base) {
    const g = byEtape[e.nom]
    if (g && (e.type === 'ponctuel' || e.type === 'periodique')) { e.params = (e.params || []).concat(g.map(persoToParam)); delete byEtape[e.nom] }
  }
  for (const nom in byEtape) {
    const g = byEtape[nom], per = g.find(x => x.periodique)
    base.push(per
      ? { nom, type: 'periodique', intervalle: per.intervalle || 30, perso: true, params: g.map(persoToParam) }
      : { nom, type: 'ponctuel', perso: true, params: g.map(persoToParam) })
  }
  return base
}
// Liste des phases (clé + nom) pour l'éditeur de paramètres perso.
export const PHASES_LISTE = PHASE_DEF.filter(d => d.k !== 'conditionnement').map(d => ({ k: d.k, nom: d.nom }))
// Noms des étapes « intégrées » d'une phase auxquelles on peut rattacher un test.
export function etapesIntegrees(phaseKey) {
  return (TEMPLATES[phaseKey] || []).filter(e => e.type === 'ponctuel' || e.type === 'periodique').map(e => e.nom)
}
// Libellé de fréquence lisible (120 min -> « toutes les 2 h »).
export function freqLabel(m) { return 'toutes les ' + (m % 60 === 0 ? (m / 60 + ' h') : (m + ' min')) }
