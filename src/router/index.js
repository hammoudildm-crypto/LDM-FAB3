import { supabase } from '../supabase'
import { createRouter, createWebHashHistory } from 'vue-router'
import Home from '../views/Home.vue'
import TableauBord from '../views/TableauBord.vue'
import SuiviTempsReel from '../views/SuiviTempsReel.vue'
import RealisationPDP from '../views/RealisationPDP.vue'
import PdpEquipement from '../views/PdpEquipement.vue'
import Hub from '../views/Hub.vue'
import Accueil from '../views/Accueil.vue'
import Ordonnancement from '../views/Ordonnancement.vue'
import PlanningEquipements from '../views/PlanningEquipements.vue'
import Login from '../views/Login.vue'
import Referentiels from '../views/Referentiels.vue'
import PlanDirecteur from '../views/PlanDirecteur.vue'
import OrdresFabrication from '../views/OrdresFabrication.vue'
import SuiviPhases from '../views/SuiviPhases.vue'
import Conditionnement from '../views/Conditionnement.vue'
import SaisieTRS from '../views/SaisieTRS.vue'
import SaisieProduction from '../views/SaisieProduction.vue'
import DossierLot from '../views/DossierLot.vue'
import DossierLotEbmr from '../dossier/views/DossierLot.vue'
import ChiffreAffaires from '../views/ChiffreAffaires.vue'
import Effectifs from '../views/Effectifs.vue'
import Organigramme from '../views/Organigramme.vue'
import Qualite from '../views/Qualite.vue'
import EnCours from '../views/EnCours.vue'
import JournalAudit from '../views/JournalAudit.vue'
import Habilitations from '../views/Habilitations.vue'
import MonCompte from '../views/MonCompte.vue'
import VerificationDDL from '../views/VerificationDDL.vue'
import VerificationDDLCond from '../views/VerificationDDLCond.vue'
import VerificationDDLAQ from '../views/VerificationDDLAQ.vue'
import RealisationPlan from '../views/RealisationPlan.vue'
import Rendement from '../views/Rendement.vue'
import DisponibiliteEquipements from '../views/DisponibiliteEquipements.vue'
import SuiviTriage from '../views/SuiviTriage.vue'
import AndonLignes from '../views/AndonLignes.vue'
import TpmMaintenance from '../views/TpmMaintenance.vue'
import SmedChangements from '../views/SmedChangements.vue'
import KaizenActions from '../views/KaizenActions.vue'
import AvancementLots from '../views/AvancementLots.vue'
import ProductionAtelier from '../views/ProductionAtelier.vue'
import SuiviTRS from '../views/SuiviTRS.vue'
import SuiviCapacite from '../views/SuiviCapacite.vue'
import EquipementDetail from '../views/EquipementDetail.vue'
import ParcEquipements from '../views/ParcEquipements.vue'
import FicheEquipement from '../views/FicheEquipement.vue'
import IndicateursQSE from '../views/IndicateursQSE.vue'
import Cadences from '../views/Cadences.vue'
import PassationConsigne from '../views/PassationConsigne.vue'
import HistoriquePhases from '../views/HistoriquePhases.vue'
import PqrParametres from '../views/PqrParametres.vue'
import PqrSaisie from '../views/PqrSaisie.vue'
import PqrDashboard from '../views/PqrDashboard.vue'
import PqrValidation from '../views/PqrValidation.vue'
import FormationReferentiel from '../views/FormationReferentiel.vue'
import FormationEnregistrements from '../views/FormationEnregistrements.vue'
import FormationMatrice from '../views/FormationMatrice.vue'
import RendementPersonnel from '../views/RendementPersonnel.vue'
import FormationExigences from '../views/FormationExigences.vue'
import CalculPesee from '../views/CalculPesee.vue'
import AnalyseGranulo from '../views/AnalyseGranulo.vue'
import FormationPlanning from '../views/FormationPlanning.vue'
import Consommables from '../views/Consommables.vue'
import ConsommablesTableauBord from '../views/ConsommablesTableauBord.vue'

const routes = [
  { path: '/', name: 'home', component: Hub },
  { path: '/tableau-de-bord', name: 'tableau-de-bord', component: TableauBord },
  { path: '/temps-reel', name: 'temps-reel', component: SuiviTempsReel },
  { path: '/realisation-pdp', name: 'realisation-pdp', component: RealisationPDP },
  { path: '/planning-equipements', name: 'planning-equipements', component: PlanningEquipements },
  { path: '/pdp-equipement', name: 'pdp-equipement', component: PdpEquipement },
  { path: '/tableau-de-bord-classique', name: 'tb-classique', component: Home },
  { path: '/accueil', redirect: '/' },
  { path: '/ordonnancement', name: 'ordonnancement', component: Ordonnancement },
  { path: '/referentiels', name: 'referentiels', component: Referentiels , meta: { role: 'admin' } },
  { path: '/plan', name: 'plan', component: PlanDirecteur },
  { path: '/ordres', name: 'ordres', component: OrdresFabrication },
  { path: '/suivi', name: 'suivi', component: SaisieProduction },
  { path: '/conditionnement', name: 'conditionnement', component: Conditionnement },
  { path: '/saisie-trs', name: 'saisie-trs', component: SaisieTRS },
  { path: '/encours', name: 'encours', component: EnCours },
  { path: '/dossier', name: 'dossier', component: DossierLot },
  { path: '/dossier-ebmr', name: 'dossier-ebmr', component: DossierLotEbmr },
  { path: '/historique', name: 'historique', component: HistoriquePhases },
  { path: '/pqr-parametres', name: 'pqr-parametres', component: PqrParametres },
  { path: '/pqr-saisie', name: 'pqr-saisie', component: PqrSaisie },
  { path: '/pqr-tableau', name: 'pqr-tableau', component: PqrDashboard },
  { path: '/pqr-validation', name: 'pqr-validation', component: PqrValidation },
  { path: '/formations', name: 'formations', component: FormationReferentiel },
  { path: '/formations-enreg', name: 'formations-enreg', component: FormationEnregistrements },
  { path: '/formations-matrice', name: 'formations-matrice', component: FormationMatrice },
  { path: '/rendement-personnel', name: 'rendement-personnel', component: RendementPersonnel },
  { path: '/formations-exigences', name: 'formations-exigences', component: FormationExigences },
  { path: '/calcul-pesee', name: 'calcul-pesee', component: CalculPesee },
  { path: '/granulometrie', name: 'granulometrie', component: AnalyseGranulo },
  { path: '/formations-planning', name: 'formations-planning', component: FormationPlanning },
  { path: '/ca', name: 'ca', component: ChiffreAffaires },
  { path: '/effectifs', name: 'effectifs', component: Effectifs },
  { path: '/organigramme', name: 'organigramme', component: Organigramme },
  { path: '/qualite', name: 'qualite', component: Qualite },
  { path: '/audit', name: 'audit', component: JournalAudit },
  { path: '/habilitations', name: 'habilitations', component: Habilitations , meta: { role: 'admin' } },
  { path: '/verification-ddl', name: 'verification-ddl', component: VerificationDDL },
  { path: '/verification-ddl-cond', name: 'verification-ddl-cond', component: VerificationDDLCond },
  { path: '/verification-ddl-aq', name: 'verification-ddl-aq', component: VerificationDDLAQ },
  { path: '/realisation-plan', name: 'realisation-plan', component: RealisationPlan },
  { path: '/rendement', name: 'rendement', component: Rendement },
  { path: '/dispo-equipements', name: 'dispo-equipements', component: DisponibiliteEquipements },
  { path: '/suivi-triage', name: 'suivi-triage', component: SuiviTriage },
  { path: '/andon', name: 'andon', component: AndonLignes },
  { path: '/tpm', name: 'tpm', component: TpmMaintenance },
  { path: '/smed', name: 'smed', component: SmedChangements },
  { path: '/kaizen', name: 'kaizen', component: KaizenActions },
  { path: '/avancement', name: 'avancement', component: AvancementLots },
  { path: '/production-atelier', name: 'production-atelier', component: ProductionAtelier },
  { path: '/suivi-trs', name: 'suivi-trs', component: SuiviTRS },
  { path: '/capacite', name: 'capacite', component: SuiviCapacite },
  { path: '/equipement', name: 'equipement', component: EquipementDetail },
  { path: '/parc-equipements', name: 'parc-equipements', component: ParcEquipements },
  { path: '/fiche-equipement', name: 'fiche-equipement', component: FicheEquipement },
  { path: '/qse', name: 'qse', component: IndicateursQSE },
  { path: '/cadences', name: 'cadences', component: Cadences , meta: { role: 'admin' } },
  { path: '/passation', name: 'passation', component: PassationConsigne },
  { path: '/consommables', name: 'consommables', component: Consommables },
  { path: '/consommables-tdb', name: 'consommables-tdb', component: ConsommablesTableauBord },
  { path: '/compte', name: 'compte', component: MonCompte },
  { path: '/login', name: 'login', component: Login },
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

router.beforeEach(async (to) => {
  // Accès contrôlé : toute page exige une session, sauf la page de connexion.
  const s = await supabase.auth.getSession()
  const connecte = !!(s.data && s.data.session)
  if (!connecte && to.path !== '/login') return { path: '/login' }
  if (connecte && to.path === '/login') return { path: '/' }
  if (to.meta && to.meta.role === 'admin' && (await roleCourant()) !== 'admin') return { path: '/' }
  return true
})

export default router
