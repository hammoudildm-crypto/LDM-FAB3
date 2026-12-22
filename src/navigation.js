// =====================================================================
//  Organisation des pages par MODULE — source unique de navigation,
//  partagée par le hub (Hub.vue) et la barre latérale (App.vue).
//  Pour ajouter/déplacer une page : modifier ici, les deux se mettent à jour.
//  Chaque module : { key, label, c (couleur), admin?, icon (SVG <g>), links:[[path,label]] }
// =====================================================================
const S = 'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"'

export const MODULES = [
  { key: 'pilotage', label: 'Pilotage', c: '#22c55e',
    icon: `<g ${S}><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></g>`,
    links: [['/cockpit', 'Cockpit Direction'], ['/alertes', "Centre d'alertes"], ['/tableau-de-bord', 'Tableau de bord'], ['/vue-ensemble', "Vue d'ensemble (plein écran)"], ['/realisation-plan', 'Réalisation vs Plan'], ['/realisation-pdp', 'Réalisation PDP par phase'], ['/absorption', 'Absorption (PDP)'], ['/rendement', 'Rendement'], ['/ca', "Chiffre d'affaires"], ['/couts', 'Contrôle de gestion — Coûts'], ['/qse', 'Indicateurs QSE'], ['/energie', 'Suivi énergétique'], ['/kaizen', 'Kaizen / PDCA']] },
  { key: 'planification', label: 'Planification', c: '#6366f1',
    icon: `<g ${S}><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></g>`,
    links: [['/plan', 'Plan directeur'], ['/ordonnancement', 'Ordonnancement'], ['/ordres', 'Ordres de fabrication'], ['/pdp-equipement', 'PDP par équipement'], ['/planning-equipements', 'Planning équipements'], ['/planning-prev-realise', 'Planning prévu vs réalisé'], ['/capacite', 'Capacité équipements']] },
  { key: 'execution', label: 'Exécution atelier', c: '#14b8a6',
    icon: `<g ${S}><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></g>`,
    links: [['/suivi', 'Suivi fab. & Saisie TRS'], ['/conditionnement', 'Conditionnement'], ['/calcul-pesee', 'Calcul de pesée (API / excipient)'], ['/passation', 'Passation de consigne'], ['/temps-reel', 'Suivi temps réel'], ['/avancement', 'Suivi du process'], ['/instruction-fabrication', 'Instruction de Fabrication'], ['/releves-process', 'Relevés paramètres (dossier de lot)'], ['/encours', 'En-cours'], ['/production-atelier', 'Production par atelier'], ['/suivi-triage', 'Suivi triage'], ['/andon', 'Andon — État des lignes']] },
  { key: 'equipements', label: 'Équipements', c: '#0891b2',
    icon: `<g ${S}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></g>`,
    links: [['/parc-equipements', 'Parc & fiches équipements'], ['/dispo-equipements', 'Disponibilité équipements'], ['/suivi-trs', 'Suivi TRS'], ['/tpm', 'TPM — Maintenance'], ['/gmao', 'Maintenance (GMAO)'], ['/nettoyage', 'Nettoyage (NEP)'], ['/formats', 'Gestion des formats'], ['/smed', 'SMED — Changement de série']] },
  { key: 'qualite', label: 'Qualité', c: '#f43f5e',
    icon: `<g ${S}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></g>`,
    links: [['/verification-ddl', 'DDL Fab — Production'], ['/verification-ddl-aq', 'DDL Fab — AQ'], ['/verification-ddl-cond', 'DDL Conditionnement'], ['/circuit-ddl', 'Circuit du dossier de lot'], ['/perf-verificateurs', 'Performance des vérificateurs'], ['/qualite', 'Déviations / CAPA / Changements'], ['/reclamations', 'Réclamations & rappels'], ['/ged', 'GED — Gestion documentaire'], ['/audit', "Journal d'audit"], ['/pqr-parametres', 'PQR — Paramètres critiques'], ['/pqr-validation', 'PQR — Protocole de validation'], ['/pqr-saisie', 'PQR — Saisie des mesures'], ['/granulometrie', 'Granulométrie & densité'], ['/reactifs-cq', 'Réactifs CQ'], ['/pqr-tableau', 'PQR — Tableau de bord'], ['/parametres-process', 'Paramètres de process (comparaison & impact)']] },
  { key: 'personnel', label: 'Personnel & formation', c: '#0d9488',
    icon: `<g ${S}><path d="M22 10L12 5 2 10l10 5 10-5z"/><path d="M6 12v5c0 1 2.7 2.5 6 2.5s6-1.5 6-2.5v-5"/></g>`,
    links: [['/effectifs', 'Effectifs'], ['/organigramme', 'Organigramme'], ['/formations', 'Référentiel des formations'], ['/formations-exigences', 'Exigences par fonction'], ['/formations-planning', 'Planification & suivi'], ['/formations-enreg', 'Enregistrements'], ['/formations-matrice', 'Matrice & tableau de bord'], ['/rendement-personnel', 'Performance du personnel'], ['/simulateurs', 'Simulateurs de formation']] },
  { key: 'magasin', label: 'Magasin & flux', c: '#b45309',
    icon: `<g ${S}><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.3 7 12 12 20.7 7"/><line x1="12" y1="22" x2="12" y2="12"/></g>`,
    links: [['/matieres', 'Matières premières & achats'], ['/consommables', 'Gestion des consommables'], ['/consommables-tdb', 'Tableau de bord consommables']] },
  { key: 'tracabilite', label: 'Traçabilité', c: '#8b5cf6',
    icon: `<g ${S}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></g>`,
    links: [['/tracabilite', 'Généalogie & traçabilité'], ['/dossier', 'Dossier de lot'], ['/dossier-ebmr', 'Dossier de lot (eBMR)'], ['/historique', 'Historique des opérations']] },
  { key: 'config', label: 'Configuration', c: '#64748b', admin: true,
    icon: `<g ${S}><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></g>`,
    links: [['/referentiels', 'Référentiels'], ['/nomenclatures', 'Nomenclatures (formules)'], ['/parametres-perso', 'Paramètres de process (perso)'], ['/cadences', 'Cadences'], ['/habilitations', 'Habilitations'], ['/acces', 'Accès & niveaux']] }
]

// Carte chemin -> couleur de module (pour l'accent de page : bordure topbar, lien actif).
export const MODULE_COLOR = (() => {
  const m = {}
  for (const g of MODULES) for (const l of g.links) m[l[0]] = g.c
  return m
})()

// Clé du module contenant un chemin donné (pour ouvrir le bon groupe dans la barre).
export function moduleDe(path) {
  const g = MODULES.find(g => g.links.some(l => l[0] === path))
  return g ? g.key : null
}
