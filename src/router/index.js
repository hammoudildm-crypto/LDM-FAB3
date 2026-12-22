import { supabase } from '../supabase'
import { createRouter, createWebHashHistory } from 'vue-router'
import { chargerAcces, peutAcceder } from '../acces'

// Chargement paresseux (lazy) : chaque page est un chunk séparé, téléchargé
// seulement quand on y accède. Évite un bundle unique de plusieurs Mo au démarrage.
const routes = [
  { path: '/', name: 'home', component: () => import('../views/Hub.vue') },
  { path: '/cockpit', name: 'cockpit', component: () => import('../views/CockpitDirection.vue') },
  { path: '/alertes', name: 'alertes', component: () => import('../views/Alertes.vue') },
  { path: '/tableau-de-bord', name: 'tableau-de-bord', component: () => import('../views/TableauBord.vue') },
  { path: '/vue-ensemble', name: 'vue-ensemble', component: () => import('../views/VueEnsemble.vue') },
  { path: '/temps-reel', name: 'temps-reel', component: () => import('../views/SuiviTempsReel.vue') },
  { path: '/realisation-pdp', name: 'realisation-pdp', component: () => import('../views/RealisationPDP.vue') },
  { path: '/planning-equipements', name: 'planning-equipements', component: () => import('../views/PlanningEquipements.vue') },
  { path: '/planning-prev-realise', name: 'planning-prev-realise', component: () => import('../views/PlanningPrevRealise.vue') },
  { path: '/pdp-equipement', name: 'pdp-equipement', component: () => import('../views/PdpEquipement.vue') },
  { path: '/tableau-de-bord-classique', name: 'tb-classique', component: () => import('../views/Home.vue') },
  { path: '/accueil', redirect: '/' },
  { path: '/ordonnancement', name: 'ordonnancement', component: () => import('../views/Ordonnancement.vue') },
  { path: '/referentiels', name: 'referentiels', component: () => import('../views/Referentiels.vue'), meta: { role: 'admin' } },
  { path: '/plan', name: 'plan', component: () => import('../views/PlanDirecteur.vue') },
  { path: '/ordres', name: 'ordres', component: () => import('../views/OrdresFabrication.vue') },
  { path: '/suivi', name: 'suivi', component: () => import('../views/SaisieProduction.vue') },
  { path: '/conditionnement', name: 'conditionnement', component: () => import('../views/Conditionnement.vue') },
  { path: '/saisie-trs', name: 'saisie-trs', component: () => import('../views/SaisieTRS.vue') },
  { path: '/encours', name: 'encours', component: () => import('../views/EnCours.vue') },
  { path: '/dossier', name: 'dossier', component: () => import('../views/DossierLot.vue') },
  { path: '/dossier-ebmr', name: 'dossier-ebmr', component: () => import('../dossier/views/DossierLot.vue') },
  { path: '/historique', name: 'historique', component: () => import('../views/HistoriquePhases.vue') },
  { path: '/tracabilite', name: 'tracabilite', component: () => import('../views/Tracabilite.vue') },
  { path: '/pqr-parametres', name: 'pqr-parametres', component: () => import('../views/PqrParametres.vue') },
  { path: '/pqr-saisie', name: 'pqr-saisie', component: () => import('../views/PqrSaisie.vue') },
  { path: '/pqr-tableau', name: 'pqr-tableau', component: () => import('../views/PqrDashboard.vue') },
  { path: '/pqr-validation', name: 'pqr-validation', component: () => import('../views/PqrValidation.vue') },
  { path: '/parametres-process', name: 'parametres-process', component: () => import('../views/ParametresProcess.vue') },
  { path: '/releves-process', name: 'releves-process', component: () => import('../views/RelevesProcess.vue') },
  { path: '/instruction-fabrication', name: 'instruction-fabrication', component: () => import('../views/InstructionFabrication.vue') },
  { path: '/nomenclatures', name: 'nomenclatures', component: () => import('../views/Nomenclatures.vue') },
  { path: '/parametres-perso', name: 'parametres-perso', component: () => import('../views/ParametresPerso.vue') },
  { path: '/formations', name: 'formations', component: () => import('../views/FormationReferentiel.vue') },
  { path: '/formations-enreg', name: 'formations-enreg', component: () => import('../views/FormationEnregistrements.vue') },
  { path: '/formations-matrice', name: 'formations-matrice', component: () => import('../views/FormationMatrice.vue') },
  { path: '/rendement-personnel', name: 'rendement-personnel', component: () => import('../views/RendementPersonnel.vue') },
  { path: '/simulateurs', name: 'simulateurs', component: () => import('../views/Simulateurs.vue') },
  { path: '/couts', name: 'couts', component: () => import('../views/CoutsControleGestion.vue') },
  { path: '/absorption', name: 'absorption', component: () => import('../views/AbsorptionPDP.vue') },
  { path: '/transformation', redirect: '/absorption' },
  { path: '/absorption-conditionnement', redirect: '/absorption' },
  { path: '/formations-exigences', name: 'formations-exigences', component: () => import('../views/FormationExigences.vue') },
  { path: '/calcul-pesee', name: 'calcul-pesee', component: () => import('../views/CalculPesee.vue') },
  { path: '/granulometrie', name: 'granulometrie', component: () => import('../views/AnalyseGranulo.vue') },
  { path: '/formations-planning', name: 'formations-planning', component: () => import('../views/FormationPlanning.vue') },
  { path: '/ca', name: 'ca', component: () => import('../views/ChiffreAffaires.vue') },
  { path: '/effectifs', name: 'effectifs', component: () => import('../views/Effectifs.vue') },
  { path: '/organigramme', name: 'organigramme', component: () => import('../views/Organigramme.vue') },
  { path: '/qualite', name: 'qualite', component: () => import('../views/Qualite.vue') },
  { path: '/ged', name: 'ged', component: () => import('../views/GedDocuments.vue') },
  { path: '/reclamations', name: 'reclamations', component: () => import('../views/Reclamations.vue') },
  { path: '/audit', name: 'audit', component: () => import('../views/JournalAudit.vue') },
  { path: '/habilitations', name: 'habilitations', component: () => import('../views/Habilitations.vue'), meta: { role: 'admin' } },
  { path: '/acces', name: 'acces', component: () => import('../views/AccesNiveaux.vue'), meta: { role: 'admin' } },
  { path: '/verification-ddl', name: 'verification-ddl', component: () => import('../views/VerificationDDL.vue') },
  { path: '/perf-verificateurs', name: 'perf-verificateurs', component: () => import('../views/PerfVerificateurs.vue') },
  { path: '/verification-ddl-cond', name: 'verification-ddl-cond', component: () => import('../views/VerificationDDLCond.vue') },
  { path: '/verification-ddl-aq', name: 'verification-ddl-aq', component: () => import('../views/VerificationDDLAQ.vue') },
  { path: '/circuit-ddl', name: 'circuit-ddl', component: () => import('../views/CircuitDossier.vue') },
  { path: '/reactifs-cq', name: 'reactifs-cq', component: () => import('../views/ReactifsCQ.vue') },
  { path: '/realisation-plan', name: 'realisation-plan', component: () => import('../views/RealisationPlan.vue') },
  { path: '/rendement', name: 'rendement', component: () => import('../views/Rendement.vue') },
  { path: '/dispo-equipements', name: 'dispo-equipements', component: () => import('../views/DisponibiliteEquipements.vue') },
  { path: '/suivi-triage', name: 'suivi-triage', component: () => import('../views/SuiviTriage.vue') },
  { path: '/andon', name: 'andon', component: () => import('../views/AndonLignes.vue') },
  { path: '/tpm', name: 'tpm', component: () => import('../views/TpmMaintenance.vue') },
  { path: '/gmao', name: 'gmao', component: () => import('../views/Gmao.vue') },
  { path: '/nettoyage', name: 'nettoyage', component: () => import('../views/Nettoyage.vue') },
  { path: '/smed', name: 'smed', component: () => import('../views/SmedChangements.vue') },
  { path: '/formats', name: 'formats', component: () => import('../views/Formats.vue') },
  { path: '/kaizen', name: 'kaizen', component: () => import('../views/KaizenActions.vue') },
  { path: '/avancement', name: 'avancement', component: () => import('../views/AvancementLots.vue') },
  { path: '/production-atelier', name: 'production-atelier', component: () => import('../views/ProductionAtelier.vue') },
  { path: '/suivi-trs', name: 'suivi-trs', component: () => import('../views/SuiviTRS.vue') },
  { path: '/capacite', name: 'capacite', component: () => import('../views/SuiviCapacite.vue') },
  { path: '/equipement', name: 'equipement', component: () => import('../views/EquipementDetail.vue') },
  { path: '/parc-equipements', name: 'parc-equipements', component: () => import('../views/ParcEquipements.vue') },
  { path: '/fiche-equipement', name: 'fiche-equipement', component: () => import('../views/FicheEquipement.vue') },
  { path: '/qse', name: 'qse', component: () => import('../views/IndicateursQSE.vue') },
  { path: '/energie', name: 'energie', component: () => import('../views/Energie.vue') },
  { path: '/cadences', name: 'cadences', component: () => import('../views/Cadences.vue'), meta: { role: 'admin' } },
  { path: '/passation', name: 'passation', component: () => import('../views/PassationConsigne.vue') },
  { path: '/matieres', name: 'matieres', component: () => import('../views/Matieres.vue') },
  { path: '/consommables', name: 'consommables', component: () => import('../views/Consommables.vue') },
  { path: '/consommables-tdb', name: 'consommables-tdb', component: () => import('../views/ConsommablesTableauBord.vue') },
  { path: '/compte', name: 'compte', component: () => import('../views/MonCompte.vue') },
  { path: '/login', name: 'login', component: () => import('../views/Login.vue') },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  routes,
})

// Masquer un menu ne protège rien : les pages d'administration restent atteignables
// en tapant l'URL. Ce garde vérifie le rôle avant d'y entrer.
// Le contrôle qui fait autorité reste les politiques RLS côté Supabase.
let roleCache = null
async function roleCourant() {
  if (roleCache !== null) return roleCache
  try {
    const s = await supabase.auth.getSession()
    const u = s.data && s.data.session ? s.data.session.user : null
    if (!u) return (roleCache = null)
    const r = await supabase.from('profils').select('role').eq('user_id', u.id).maybeSingle()
    roleCache = r.data ? r.data.role : null
  } catch (e) { roleCache = null }
  return roleCache
}
supabase.auth.onAuthStateChange(() => { roleCache = null })   // re-vérifier après connexion ou déconnexion

// Pages toujours accessibles à un utilisateur connecté (hors contrôle par niveau).
const PAGES_LIBRES = new Set(['/', '/compte', '/login'])

router.beforeEach(async (to) => {
  // Accès contrôlé : toute page exige une session, sauf la page de connexion.
  const s = await supabase.auth.getSession()
  const connecte = !!(s.data && s.data.session)
  if (!connecte && to.path !== '/login') return { path: '/login' }
  if (connecte && to.path === '/login') return { path: '/' }
  if (connecte) {
    const r = await roleCourant()
    if (to.meta && to.meta.role === 'admin' && r !== 'admin') return { path: '/' }
    // Contrôle d'accès par niveau (table acces_pages + défauts du code).
    if (!PAGES_LIBRES.has(to.path)) {
      await chargerAcces()
      if (!peutAcceder(to.path, r)) return { path: '/', query: { refus: to.path } }
    }
  }
  return true
})

// Auto-récupération après un déploiement. Quand une nouvelle version est en
// ligne, les « chunks » d'une page changent de nom ; l'import dynamique d'une
// page ouverte depuis un onglet plus ancien échoue alors et laisserait la zone
// de contenu BLANCHE (le routeur, sans ce gestionnaire, n'affiche rien). On
// recharge une seule fois pour récupérer le bundle frais, puis on reprend la
// navigation là où elle allait.
router.onError((err, to) => {
  const msg = String((err && err.message) || err || '')
  if (/dynamically imported module|Failed to fetch dynamically|Importing a module script failed|error loading dynamically|ChunkLoadError|Unable to preload/i.test(msg)) {
    const cible = (to && to.fullPath) || location.hash || '/'
    try {
      if (sessionStorage.getItem('pt_reload_chunk') !== cible) {
        sessionStorage.setItem('pt_reload_chunk', cible)
        const u = new URL(location.href); u.searchParams.set('v', String(Date.now())); location.replace(u.toString())
        return
      }
    } catch (e) { /* stockage indisponible : on tente un reload simple */ location.reload(); return }
  }
})
// Navigation réussie → on lève le verrou anti-boucle pour laisser un futur
// déploiement déclencher à nouveau un rechargement si nécessaire.
router.afterEach(() => { try { sessionStorage.removeItem('pt_reload_chunk') } catch (e) {} })

export default router
