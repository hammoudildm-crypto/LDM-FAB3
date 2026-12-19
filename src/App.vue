<script setup>
import { ref, computed, onMounted, onUnmounted, provide, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { supabase } from './supabase'
import { MODULES, MODULE_COLOR, moduleDe } from './navigation.js'
import { useFenetres } from './useFenetres'
import GestionnaireFenetres from './components/GestionnaireFenetres.vue'
import RecherchePalette from './components/RecherchePalette.vue'
import { getAlertes, invaliderAlertes } from './alertes'
import { chargerAcces, peutAcceder, rangDeRole } from './acces'

const session = ref(null)
const role = ref(null)
const route = useRoute()
const router = useRouter()
// Fenêtres flottantes dans l'app (MDI) : ouvrir une page en fenêtre déplaçable/redimensionnable, sans rechargement
const { ouvrir: ouvrirFenetre } = useFenetres()
provide('ouvrirFenetre', ouvrirFenetre)
const lanceurOuvert = ref(false)
const navRef = ref(null)
const themeRef = ref(null)
const palette = ref(null)
// Libellé affiché sur le bouton de recherche (le raccourci clavier Ctrl+K / ⌘K reste actif).
const raccourciRecherche = 'OK'
const openMenu = ref(null)
const sidebarOpen = ref(false)
const sidebarMasquee = ref(false)
watch(sidebarMasquee, v => { try { localStorage.setItem('ldmfab-sidebar-masquee', v ? '1' : '0') } catch (e) { /* ignore */ } })
// Barre latérale repliée en rail d'icônes (desktop). Bascule au bouton « / » et au raccourci Ctrl/⌘ B.
const sidebarRail = ref(false)
watch(sidebarRail, v => { try { localStorage.setItem('ldmfab-sidebar-rail', v ? '1' : '0') } catch (e) { /* ignore */ } })
function toggleRail() { sidebarRail.value = !sidebarRail.value }
function onRailKey(e) {
  if ((e.metaKey || e.ctrlKey) && (e.key === 'b' || e.key === 'B')) { e.preventDefault(); toggleRail() }
}
const refreshTick = ref(0)
const presenceOuverte = ref(false)
// --- Synchronisation périodique automatique (recharge les pages de consultation) ---
const AUTO_REFRESH_MS = 300000 // 5 minutes (filet de sécurité ; le temps réel gère l'instantané)
// Écrans où l'on saisit : jamais de rechargement automatique, il effacerait le travail en cours.
// Seuls ces tableaux de bord (lecture seule) se rafraîchissent automatiquement.
// Toute autre page — saisie, paramétrage, formulaires, pages futures — est protégée par défaut.
// Tableau de bord retiré : page de consultation (KPI annuels/mensuels) — le remontage auto cassait la lecture
const ROUTES_AVEC_AUTO = ['/accueil', '/temps-reel', '/avancement', '/encours', '/rendement', '/ca', '/suivi-trs']
let autoRefreshTimer = null
// Ne jamais recharger pendant qu'un opérateur saisit (champ focalisé) ou qu'une fenêtre est ouverte
const refreshEnAttente = ref(false)
// Verrou posé par une page qui a des modifications non enregistrées.
// Une liste de routes s'oublie ; ce compteur, lui, suit l'état réel de l'écran.
const verrousEdition = ref(0)
provide('verrouEdition', {
  poser: () => { verrousEdition.value++ },
  liberer: () => { verrousEdition.value = Math.max(0, verrousEdition.value - 1) }
})
function enSaisie() {
  if (typeof document === 'undefined') return false
  const el = document.activeElement
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return true
  if (document.querySelector('.modal-overlay, .modal')) return true
  return false
}
function surFinSaisie() {
  setTimeout(() => {
    if (refreshEnAttente.value && !enSaisie() && verrousEdition.value === 0 && ROUTES_AVEC_AUTO.includes(route.path)) { refreshEnAttente.value = false; refreshTick.value++ }
  }, 500)
}
function autoRefresh() {
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
  if (verrousEdition.value > 0) return  // modifications non enregistrées à l'écran
  if (!ROUTES_AVEC_AUTO.includes(route.path)) return  // par défaut on protège la saisie ; seuls les tableaux de bord se rafraîchissent
  if (enSaisie()) { refreshEnAttente.value = true; return }  // opérateur en train de saisir : on diffère
  refreshTick.value++
}
let canalSync = null
function onDbChange() {
  if (verrousEdition.value > 0) return  // modifications non enregistrées à l'écran
  if (!ROUTES_AVEC_AUTO.includes(route.path)) return  // par défaut on protège la saisie
  if (enSaisie()) { refreshEnAttente.value = true; return }  // opérateur en train de saisir : on diffère
  refreshTick.value++
}

const estAdmin = computed(() => role.value === 'admin')
// Édition : opérateur et au-dessus (lecture seule = consultation). Suppression :
// admin uniquement (les niveaux intermédiaires créent/modifient sans supprimer).
const peutEditer = computed(() => rangDeRole(role.value) >= 2)
const peutSupprimer = computed(() => role.value === 'admin')
provide('role', role)
provide('peutEditer', peutEditer)
provide('peutSupprimer', peutSupprimer)

const roleLabel = computed(() => ({ admin: 'Admin', direction: 'Direction', qualite: 'Qualité', superviseur: 'Superviseur', operateur: 'Opérateur', lecture: 'Lecture', lecteur: 'Lecture' }[role.value] || ''))
// --- Présence temps réel : qui est en ligne ---
const enLigne = ref([])
let canalPresence = null
function nomEnLigne(u) { return u.email ? u.email.split('@')[0] : 'Utilisateur' }
function demarrerPresence() {
  if (!session.value || canalPresence) return
  const u = session.value.user
  canalPresence = supabase.channel('presence-app', { config: { presence: { key: u.id } } })
  canalPresence.on('presence', { event: 'sync' }, () => {
    const etat = canalPresence.presenceState()
    enLigne.value = Object.entries(etat).map(([id, arr]) => ({ id, ...(arr[0] || {}) }))
  })
  canalPresence.subscribe(async (statut) => {
    if (statut === 'SUBSCRIBED') await canalPresence.track({ email: u.email, role: role.value, online_at: new Date().toISOString() })
  })
}
function arreterPresence() {
  if (canalPresence) { supabase.removeChannel(canalPresence); canalPresence = null }
  enLigne.value = []
}

// --- Navigation par rôle, en groupes repliables ---
const LINK_ICONS = {
  '/': '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  '/accueil': '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  '/ordonnancement': '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  '/realisation-plan': '<path d="M3 3v18h18"/><path d="M18 9l-5 5-3-3-4 4"/>',
  '/rendement': '<line x1="19" y1="5" x2="5" y2="19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
  '/ca': '<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  '/dispo-equipements': '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>',
  '/suivi-triage': '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  '/andon': '<rect x="8" y="2" width="8" height="20" rx="4"/><circle cx="12" cy="7" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="17" r="1.6"/>',
  '/tpm': '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2-2 2.6-2.6z"/>',
  '/smed': '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/>',
  '/kaizen': '<path d="M12 2v4"/><path d="m16.2 7.8 2.9-2.9"/><path d="M18 12h4"/><path d="M4.9 4.9l2.9 2.9"/><path d="M2 12h4"/><circle cx="12" cy="13" r="4"/>',
  '/temps-reel': '<circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49M7.76 16.24a6 6 0 0 1 0-8.49M19.07 4.93a10 10 0 0 1 0 14.14M4.93 19.07a10 10 0 0 1 0-14.14"/>',
  '/avancement': '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  '/production-atelier': '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
  '/suivi-trs': '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
  '/encours': '<path d="M5 22h14M5 2h14M17 22v-4.17a2 2 0 0 0-.59-1.42L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22M7 2v4.17a2 2 0 0 0 .59 1.42L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2"/>',
  '/dossier': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
  '/audit': '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><line x1="9" y1="12" x2="15" y2="12"/><line x1="9" y1="16" x2="13" y2="16"/>',
  '/plan': '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  '/ordres': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="12" y2="17"/>',
  '/suivi': '<path d="M9 2v6l-5 9a2 2 0 0 0 2 3h12a2 2 0 0 0 2-3l-5-9V2"/><line x1="8" y1="2" x2="16" y2="2"/>',
  '/conditionnement': '<path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"/><polyline points="3 8 12 13 21 8"/><line x1="12" y1="13" x2="12" y2="21"/>',
  '/saisie-trs': '<path d="M3.34 19a10 10 0 1 1 17.32 0"/><path d="M12 14l4-4"/>',
  '/verification-ddl': '<circle cx="12" cy="12" r="10"/><path d="M8 12l3 3 5-6"/>',
  '/verification-ddl-aq': '<circle cx="12" cy="12" r="10"/><path d="M8 12l3 3 5-6"/><path d="M12 2v3"/>',
  '/verification-ddl-cond': '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 12l3 3 5-6"/>',
  '/effectifs': '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  '/referentiels': '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>',
  '/habilitations': '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  '/capacite': '<path d="M12 20V10"/><path d="M18 20V4"/><path d="M6 20v-4"/><line x1="3" y1="20" x2="21" y2="20"/>',
  '/qse': '<circle cx="12" cy="8" r="6"/><path d="M15.5 13.5 17 22l-5-3-5 3 1.5-8.5"/>',
  '/cadences': '<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M19.1 4.9l-2.8 2.8M7.7 16.3l-2.8 2.8"/>',
}
// Modules et pages filtrés selon le niveau de l'utilisateur : une page sans
// accès disparaît du menu, un module sans page visible est masqué.
const NAV_GROUPS = computed(() => MODULES
  .map(g => ({ ...g, links: g.links.filter(l => peutAcceder(l[0], role.value)) }))
  .filter(g => g.links.length))
// Couleur d'accent de la page = couleur de son module (barre + lien actif)
const couleurPage = computed(() => MODULE_COLOR[route.path] || '#5b9bd5')
const estLogin = computed(() => route.path === '/login')   // page de connexion = plein écran, hors cadre
const openGroups = ref(new Set([moduleDe(route.path)].filter(Boolean)))
watch(() => route.path, (p) => { const k = moduleDe(p); if (k) openGroups.value = new Set([k]) })
// Le zoom revient systématiquement à 100 % à l'ouverture de chaque page.
watch(() => route.path, () => { zoom.value = 100 })
function toggleGroup(key) {
  // Accordéon : un seul groupe ouvert à la fois
  openGroups.value = openGroups.value.has(key) ? new Set() : new Set([key])
}
function onGroupClick(g) {
  // En rail, cliquer une icône de groupe déplie la barre et ouvre ce groupe
  if (sidebarRail.value) { sidebarRail.value = false; openGroups.value = new Set([g.key]); return }
  toggleGroup(g.key)
}
// Sous-menus repliés par défaut ; on les ouvre/ferme uniquement au clic sur le menu principal

const PROD = ['/plan', '/ordres', '/suivi', '/encours', '/conditionnement', '/dossier']
const PILOT = ['/ca', '/realisation-plan', '/rendement', '/dispo-equipements', '/avancement', '/production-atelier', '/saisie-trs', '/suivi-trs', '/qse', '/effectifs', '/verification-ddl', '/verification-ddl-aq', '/verification-ddl-cond', '/audit', '/habilitations']
const prodActive = computed(() => PROD.includes(route.path))
const pilotActive = computed(() => PILOT.includes(route.path))

// --- Thèmes ---
const THEMES = [['clair', 'Clair'], ['indigo', 'Indigo'], ['emeraude', 'Émeraude'], ['violet', 'Violet'], ['ocean', 'Océan'], ['ardoise', 'Ardoise'], ['sombre', 'Sombre'], ['minuit', 'Minuit'], ['soft', 'Soft']]
const theme = ref('clair')
const themeOuvert = ref(false)
const zoom = ref(100)
// Base d'échelle : 0,7 sur ordinateur (affichage dense), 0,75 sur mobile/tablette (compact, plus d'infos).
// Ainsi « 100 % » = densité normale sur PC et affichage compact sur mobile, sans valeur de zoom bizarre.
const baseZoom = ref(typeof window !== 'undefined' && window.innerWidth < 820 ? 0.75 : 0.7)
function majBaseZoom() { baseZoom.value = window.innerWidth < 820 ? 0.75 : 0.7 }
function setZoom(z) {
  zoom.value = Math.max(20, Math.min(200, z))
  try { localStorage.setItem('ldmfab-zoom', String(zoom.value)) } catch (e) { /* ignore */ }
}
function changeZoom(d) { setZoom(zoom.value + d) }
function setTheme(t) {
  theme.value = t
  document.documentElement.dataset.theme = t
  try { localStorage.setItem('ldmfab-theme', t) } catch (e) { /* ignore */ }
  closeMenu()
}
// Partagé avec l'accueil (Hub), qui couvre la barre du haut : il y bascule le thème « Soft ».
provide('themeApp', { theme, setTheme })

function toggleMenu(name) { openMenu.value = openMenu.value === name ? null : name }
function closeMenu() { openMenu.value = null }
function onDocClick(e) {
  const inNav = navRef.value && navRef.value.contains(e.target)
  const inTheme = themeRef.value && themeRef.value.contains(e.target)
  if (!inNav && !inTheme) openMenu.value = null
}

async function chargerRole() {
  if (!session.value) { role.value = null; arreterPresence(); return }
  const r = await supabase.from('profils').select('role').eq('user_id', session.value.user.id).maybeSingle()
  role.value = r.data ? r.data.role : null
  demarrerPresence()
}

// --- Cloche du Centre d'alertes : compteur temps réel dans la barre du haut.
// La logique complète (TRS, qualif, maintenance, stocks, validité OF…) est
// factorisée dans src/alertes.js, partagée avec la page /alertes : une seule
// analyse par session (cache). Chargée en différé pour ne pas ralentir l'affichage.
const nbAlertes = ref(0)
const nbAlertesDanger = ref(0)
async function chargerCompteurAlertes(force) {
  if (!session.value) { nbAlertes.value = 0; nbAlertesDanger.value = 0; return }
  try {
    const l = await getAlertes(force)
    nbAlertes.value = l.length
    nbAlertesDanger.value = l.filter(a => a.sev === 'danger').length
    notifierNavigateur()
  } catch (e) { /* tolérant : tables non migrées */ }
}
let dejaNotifie = false
function notifierNavigateur() {
  if (dejaNotifie || !nbAlertesDanger.value || typeof Notification === 'undefined') return
  const envoyer = () => {
    dejaNotifie = true
    try {
      new Notification("ProdTrack — Centre d'alertes", {
        body: nbAlertesDanger.value + ' alerte(s) critique(s) à traiter.',
        tag: 'ldmfab-alertes'
      })
    } catch (e) { /* ignore */ }
  }
  if (Notification.permission === 'granted') envoyer()
  else if (Notification.permission !== 'denied') Notification.requestPermission().then(p => { if (p === 'granted') envoyer() })
}

onMounted(async () => {
  try {
    const saved = localStorage.getItem('ldmfab-theme')
    if (saved) { theme.value = saved; document.documentElement.dataset.theme = saved }
    zoom.value = 100   // le zoom repart toujours de 100 % (et à chaque ouverture de page, voir le watch de route)
    if (localStorage.getItem('ldmfab-sidebar-rail') === '1') sidebarRail.value = true
  } catch (e) { /* ignore */ }
  document.addEventListener('click', onDocClick)
  document.addEventListener('keydown', onRailKey)
  const res = await supabase.auth.getSession()
  if (res.error) { console.error('getSession:', res.error.message); return }
  session.value = res.data.session
  await chargerRole()
  chargerAcces()  // config d'accès par niveau (menu filtré)
  setTimeout(() => chargerCompteurAlertes(), 2500)  // différé : ne bloque pas le premier rendu
  supabase.auth.onAuthStateChange(async (_event, s) => { session.value = s; await chargerRole(); if (s) chargerCompteurAlertes(); else { nbAlertes.value = 0; nbAlertesDanger.value = 0 } })
  autoRefreshTimer = setInterval(autoRefresh, AUTO_REFRESH_MS)
  window.addEventListener('resize', majBaseZoom)
  window.addEventListener('focus', autoRefresh)
  document.addEventListener('focusout', surFinSaisie)
  canalSync = supabase.channel('sync-donnees')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'ordres_fabrication' }, onDbChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'suivi_phases' }, onDbChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'conditionnement' }, onDbChange)
    .subscribe()
})
onUnmounted(() => { document.removeEventListener('click', onDocClick); document.removeEventListener('keydown', onRailKey); arreterPresence(); if (autoRefreshTimer) clearInterval(autoRefreshTimer); window.removeEventListener('resize', majBaseZoom); window.removeEventListener('focus', autoRefresh); document.removeEventListener('focusout', surFinSaisie); if (canalSync) supabase.removeChannel(canalSync) })

async function signOut() {
  arreterPresence()
  const res = await supabase.auth.signOut()
  if (res.error) { console.error('signOut:', res.error.message); return }
  session.value = null
  role.value = null
}
</script>

<template>
  <RouterView v-if="estLogin" />
  <div v-else class="app-shell" :class="{ masquee: sidebarMasquee, rail: sidebarRail }">
    <div class="side-reveal" aria-hidden="true"></div>
    <aside class="sidebar" :class="{ open: sidebarOpen }">
      <div class="side-brand">
        <RouterLink to="/" class="brand-link" @click="sidebarOpen = false" title="Retour à l'accueil"><span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="19" height="19" fill="none"><path d="M4 16 L10 11 L15 14 L20 6" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="4" cy="16" r="1.7" fill="#fff"/><circle cx="10" cy="11" r="1.7" fill="#fff"/><circle cx="15" cy="14" r="1.7" fill="#fff"/><circle cx="20" cy="6" r="1.7" fill="#fff"/></svg></span>
        <span class="brand-wm">Prod<span class="brand-sub">Track</span></span></RouterLink>
        <button class="side-hide" @click="toggleRail()" :title="sidebarRail ? 'Déployer la barre (Ctrl/⌘ B)' : 'Replier en icônes (Ctrl/⌘ B)'">{{ sidebarRail ? '»' : '«' }}</button>
      </div>
      <nav class="side-nav">
        <RouterLink to="/tableau-de-bord" class="side-link" title="Tableau de bord" @click="sidebarOpen = false"><span class="link-in"><span class="link-ic"><svg viewBox="0 0 24 24" v-html="LINK_ICONS['/']"></svg></span><span class="lbl">Tableau de bord</span></span></RouterLink>
        <template v-if="session">
          <template v-for="g in NAV_GROUPS" :key="g.key">
            <div class="nav-group" :class="{ open: openGroups.has(g.key) }">
              <button class="side-group side-group-btn" :class="{ open: openGroups.has(g.key) }" :title="g.label" @click="onGroupClick(g)">
                <span class="grp-label"><span class="grp-ic"><svg viewBox="0 0 24 24" v-html="g.icon"></svg></span><span class="lbl">{{ g.label }}</span></span>
                <span class="grp-caret">▾</span>
              </button>
              <div v-show="openGroups.has(g.key)" class="grp-links">
                <RouterLink v-for="l in g.links" :key="l[0]" :to="l[0]" class="side-link" @click="sidebarOpen = false"><span class="link-in">{{ l[1] }}</span></RouterLink>
              </div>
            </div>
          </template>
        </template>
      </nav>
    </aside>

    <div v-if="sidebarOpen" class="side-backdrop" @click="sidebarOpen = false"></div>

    <div class="app-main" :style="{ '--cat': couleurPage }">
      <header class="app-topbar">
        <button class="burger" @click="sidebarMasquee = false; sidebarOpen = !sidebarOpen" aria-label="Menu">☰</button>
        <RouterLink to="/" class="brand-wm tb-brand" @click="sidebarOpen = false" title="Retour à l'accueil"><span class="tb-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="17" height="17" fill="none"><path d="M4 16 L10 11 L15 14 L20 6" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="4" cy="16" r="1.7" fill="#fff"/><circle cx="10" cy="11" r="1.7" fill="#fff"/><circle cx="15" cy="14" r="1.7" fill="#fff"/><circle cx="20" cy="6" r="1.7" fill="#fff"/></svg></span>Prod<span class="brand-sub">Track</span></RouterLink>
        <div class="tb-spacer"></div>
        <button v-if="session" class="tb-search" @click.stop="palette && palette.ouvrir()" :title="'Rechercher une page ou un équipement (' + raccourciRecherche + ')'">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <span class="tb-search-txt">Rechercher</span><kbd class="tb-search-k">{{ raccourciRecherche }}</kbd>
        </button>
        <RouterLink v-if="session" to="/alertes" class="tb-bell" :class="{ 'a-crit': nbAlertesDanger }" :title="nbAlertes ? nbAlertes + ' alerte(s) · ' + nbAlertesDanger + ' critique(s)' : 'Centre d\'alertes'">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
          <span v-if="nbAlertes" class="tb-bell-badge" :class="{ crit: nbAlertesDanger }">{{ nbAlertes > 99 ? '99+' : nbAlertes }}</span>
        </RouterLink>
        <div class="tb-item" v-if="session && enLigne.length">
          <button class="tb-icon" @click.stop="presenceOuverte = !presenceOuverte" :title="enLigne.length + ' en ligne'"><span class="online-dot"></span>{{ enLigne.length }}</button>
          <div v-if="presenceOuverte" class="tb-drop">
            <div class="tb-drop-head">{{ enLigne.length }} en ligne</div>
            <ul class="online-list">
              <li v-for="u in enLigne" :key="u.id"><span class="online-nom">{{ nomEnLigne(u) }}</span><span v-if="session && u.id === session.user.id" class="online-moi">moi</span></li>
            </ul>
          </div>
        </div>
        <div class="tb-item">
          <button class="tb-icon" @click.stop="themeOuvert = !themeOuvert" title="Thème"><span class="tt-dot" :class="'sw-' + theme"></span></button>
          <div v-if="themeOuvert" class="tb-drop theme-drop">
            <button v-for="t in THEMES" :key="t[0]" class="theme-dot" :class="['sw-' + t[0], { sel: theme === t[0] }]" @click="setTheme(t[0]); themeOuvert = false" :title="t[1]"></button>
          </div>
        </div>
        <div class="zoom-ctl" title="Zoom des pages">
          <button class="zoom-btn" @click="changeZoom(-5)" :disabled="zoom <= 20" title="Réduire">−</button>
          <button class="zoom-val" @click="setZoom(100)" title="Réinitialiser à 100 %">{{ zoom }}%</button>
          <button class="zoom-btn" @click="changeZoom(5)" :disabled="zoom >= 200" title="Agrandir">+</button>
        </div>
        <button class="zoom-btn solo" @click="refreshTick++" title="Actualiser les données">⟳</button>
        <div class="tb-item">
          <button class="tb-icon" :class="{ actif: lanceurOuvert }" @click.stop="lanceurOuvert = !lanceurOuvert" title="Ouvrir une page en fenêtre flottante">⊞</button>
        </div>
        <template v-if="session">
          <RouterLink to="/compte" class="tb-acct" @click="sidebarOpen = false" title="Mon compte">Compte<span v-if="role" class="role-badge" :class="'r-' + role">{{ roleLabel }}</span></RouterLink>
          <button type="button" class="tb-signout" @click="signOut" title="Déconnexion" aria-label="Déconnexion"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v9" /><path d="M6.5 6.6a8 8 0 1 0 11 0" /></svg></button>
        </template>
        <RouterLink v-else to="/login" class="tb-acct" @click="sidebarOpen = false">Connexion</RouterLink>
      </header>
      <main :style="{ zoom: zoom / 100 * baseZoom }">
        <RouterView :key="route.fullPath + '::' + refreshTick" />
      </main>
    </div>
    <GestionnaireFenetres />
    <RecherchePalette ref="palette" />
    <Teleport to="body">
      <div v-if="lanceurOuvert" class="fl-back" @click="lanceurOuvert = false"></div>
      <div v-if="lanceurOuvert" class="fl-drop">
        <div class="fl-head">Ouvrir en fenêtre flottante</div>
        <div class="fl-scroll">
          <div v-for="m in MODULES" :key="m.key" class="fl-mod">
            <div class="fl-mod-h" :style="{ color: m.c }">{{ m.label }}</div>
            <button v-for="l in m.links" :key="l[0]" class="fl-link" @click="ouvrirFenetre(l[0], l[1], m.c); lanceurOuvert = false">{{ l[1] }}</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style>
/* iOS Safari agrandit tout seul certains textes (« text autosizing ») quand un bloc est large :
   c'est ce qui grossissait « Produit » / « Commentaire ». On garde la taille définie par le CSS. */
html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
/* Zoom piloté uniquement par le contrôle global : on neutralise les zooms par page */
.app-main > main * { zoom: 1 !important; }
/* Exception : la page Hub est affichée un cran plus grand -> 0,7 (global) x 8/7 = 0,8 */
.app-main > main .hub-root { zoom: 1.143 !important; }
/* Exception : la page Tableau de bord PQR est réduite -> 0,7 (global) x 0,85 ≈ 0,6 */
.app-main > main .pqr-page { zoom: 0.85 !important; }
* { box-sizing: border-box; }

:root {
  --bg: #f7f8fb;
  --text: #1a2233;
  --topbar: #161c2e;
  --topbar-text: #ffffff;
  --topbar-muted: #aab6cc;
  --topbar-border: #2c3552;
  --accent-bright: #2dd4bf;
}
html[data-theme="ocean"]   { --bg: #eef4fa; --topbar: #0a2f4c; --topbar-muted: #b6d9ef; --topbar-border: #1b4f76; --accent-bright: #38bdf8; }
html[data-theme="ardoise"] { --bg: #eef0f4; --topbar: #1a2233; --topbar-muted: #b6bfd0; --topbar-border: #394255; --accent-bright: #7f9df2; }
html[data-theme="indigo"]   { --bg: #f5f6fc; --topbar: #1a1848; --topbar-muted: #c4cbf6; --topbar-border: #35318f; --accent-bright: #8b93ff; }
html[data-theme="emeraude"] { --bg: #eff8f3; --topbar: #093c2f; --topbar-muted: #a1e5ce; --topbar-border: #12654e; --accent-bright: #34d399; }
html[data-theme="violet"]   { --bg: #f8f4fc; --topbar: #2c0b50; --topbar-muted: #e1c9f5; --topbar-border: #6a2dac; --accent-bright: #c084fc; }
html:is([data-theme="sombre"], [data-theme="minuit"])  { --bg: #0e1420; --text: #e6edf6; --topbar: #0a0f1a; --topbar-text: #f1f5f9; --topbar-muted: #97a3ba; --topbar-border: #29334a; --accent-bright: #2dd4bf; color-scheme: dark; }
html[data-theme="minuit"]  { --bg: #0a0f1c; --topbar: #0c1220; --topbar-border: #222c44; --accent-bright: #5b9dff; }

body { font-family: 'Inter', system-ui, -apple-system, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; margin: 0; background: var(--bg); color: var(--text); letter-spacing: -0.006em; }

.app-shell { display: flex; min-height: 100vh; }

/* ===== Barre latérale ===== */
.sidebar { width: 236px; flex-shrink: 0; color: var(--topbar-text);
  display: flex; flex-direction: column; position: sticky; top: 0; height: 100vh; z-index: 40;
  background: linear-gradient(180deg, color-mix(in srgb, var(--topbar) 80%, transparent), color-mix(in srgb, var(--topbar) 70%, transparent));
  -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px);
  border-right: 1px solid rgba(255,255,255,.10);
  box-shadow: 2px 0 16px rgba(8,12,22,.14);
  transition: width .42s cubic-bezier(.32,1.16,.42,1); }
.side-brand { display: flex; align-items: center; gap: 10px; padding: 16px 18px 12px; }
.brand-mark { width: 32px; height: 32px; border-radius: 9px; display: grid; place-items: center; font-size: 16px; font-weight: 800;
  color: #06241f; background: linear-gradient(140deg, var(--accent-bright), #14b8a6); box-shadow: 0 2px 7px rgba(20,184,166,.4); flex-shrink: 0; }
.brand-wm { font-size: 14.5px; font-weight: 800; letter-spacing: .05em; }
.brand-sub { color: var(--accent-bright); margin-left: 3px; font-weight: 700; }

.side-nav { flex: 1; overflow-y: auto; padding: 4px 12px 12px; display: flex; flex-direction: column; gap: 1px; }
.side-nav::-webkit-scrollbar { width: 8px; }
.side-nav::-webkit-scrollbar-thumb { background: var(--topbar-border); border-radius: 8px; }
.side-group { font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .1em;
  color: var(--topbar-text); opacity: .55; padding: 15px 10px 6px; }
.side-group-btn { display: flex; align-items: center; justify-content: space-between; width: 100%;
  background: none; border: 0; cursor: pointer; font-family: inherit; text-align: left; border-radius: 6px; transition: opacity .15s ease, color .15s ease; }
.side-group-btn:hover { opacity: .9; color: var(--topbar-text); }
.grp-caret { font-size: 10px; opacity: .8; transition: transform .18s ease; }
.side-group-btn.open .grp-caret { transform: rotate(180deg); }
.grp-links { display: flex; flex-direction: column; gap: 1px; position: relative; margin: 2px 0 4px; }
.grp-links::before { content: ""; position: absolute; left: 6px; top: 2px; bottom: 4px; width: 1.5px; border-radius: 2px; background: var(--topbar-border); opacity: .55; }
.grp-links .side-link { padding-left: 16px; font-size: 12px; font-weight: 500; }
.grp-links a.router-link-exact-active::before { left: 6px; top: 8px; bottom: 8px; width: 2px; opacity: 1; }
.nav-group { border-radius: 10px; transition: background .18s ease; }
.nav-group.open { background: linear-gradient(180deg, rgba(255,255,255,.07), rgba(255,255,255,.02)); padding-bottom: 5px; box-shadow: inset 0 0 0 1px rgba(255,255,255,.04); }
.grp-label { display: inline-flex; align-items: center; gap: 9px; }
.grp-ic { display: inline-flex; width: 16px; height: 16px; flex-shrink: 0; color: var(--accent-bright); }
.grp-ic svg { width: 16px; height: 16px; fill: none; stroke: var(--accent-bright); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.link-in { display: inline-flex; align-items: center; gap: 9px; min-width: 0; }
.link-ic { display: inline-flex; width: 15px; height: 15px; flex-shrink: 0; opacity: .75; }
.link-ic svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.side-nav a.router-link-exact-active .link-ic { opacity: 1; }
.side-link { display: flex; align-items: center; justify-content: space-between; gap: 8px;
  color: var(--topbar-muted); text-decoration: none; font-size: 12px; font-weight: 500;
  padding: 6px 10px; border-radius: 8px; white-space: nowrap; background: none; border: 0; cursor: pointer;
  font-family: inherit; text-align: left; width: 100%; position: relative; }
.side-link:hover { background: rgba(255,255,255,.06); color: var(--topbar-text); }
.side-nav a.router-link-exact-active { background: rgba(255,255,255,.10); color: var(--topbar-text); font-weight: 600; }
.side-nav a.router-link-exact-active::before { content: ""; position: absolute; left: -12px; top: 7px; bottom: 7px; width: 3px;
  border-radius: 0 3px 3px 0; background: var(--accent-bright); }

.side-foot { border-top: 1px solid var(--topbar-border); padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.theme-row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.theme-toggle { display: flex; align-items: center; justify-content: space-between; width: 100%; background: none; border: 1px solid var(--topbar-border); color: var(--topbar-muted); cursor: pointer; font-family: inherit; font-size: 13px; padding: 7px 11px; border-radius: 8px; transition: color .15s ease, border-color .15s ease; }
.theme-toggle:hover { color: var(--topbar-text); border-color: var(--topbar-muted); }
.tt-left { display: inline-flex; align-items: center; gap: 8px; }
.tt-dot { width: 14px; height: 14px; border-radius: 4px; border: 1px solid rgba(255,255,255,.2); flex-shrink: 0; }
.theme-toggle.open .grp-caret { transform: rotate(180deg); }
.theme-dot { width: 20px; height: 20px; border-radius: 6px; border: 1px solid rgba(255,255,255,.18); cursor: pointer; padding: 0; }
.theme-dot.sel { outline: 2px solid var(--accent-bright); outline-offset: 1px; }
.foot-row { display: flex; align-items: center; gap: 8px; }
.zoom-btn.solo { border: 1px solid var(--topbar-border); border-radius: 8px; width: 30px; height: 30px; }

/* ===== Zone principale & mobile ===== */
.app-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.alert-bar { display: flex; align-items: center; gap: 10px; background: #fff7ed; border-bottom: 1px solid #fed7aa; color: #9a3412; padding: 8px 16px; font-size: 13px; }
.alert-ic { font-size: 15px; flex-shrink: 0; }
.alert-txt { flex: 1; min-width: 0; }
.alert-link { color: inherit; font-weight: 700; text-decoration: underline; white-space: nowrap; }
.alert-close { background: none; border: 0; color: inherit; cursor: pointer; font-size: 14px; line-height: 1; padding: 2px 4px; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .alert-bar { background: #3b1d06; border-bottom-color: #7c2d12; color: #fdba74; }
.mobile-top { display: none; }
.side-backdrop { display: none; }
/* --- Barre latérale masquable (desktop) --- */
.side-brand { display: flex; align-items: center; }
.side-reveal { display: none; }
.side-hide { margin-left: auto; background: transparent; border: 0; color: var(--topbar-muted); font-size: 17px; line-height: 1; cursor: pointer; padding: 2px 7px; border-radius: 6px; }
.side-hide:hover { background: rgba(255,255,255,.12); color: #fff; }
/* ===== Repli en rail d'icônes (verre) ===== */
.brand-wm, .side-link .lbl, .grp-label .lbl, .grp-caret { transition: opacity .2s ease, transform .2s ease; }
@media (min-width: 901px) {
  .app-shell.rail .sidebar { width: 74px; }
  .app-shell.rail .side-brand { flex-direction: column; gap: 8px; padding: 14px 0 10px; align-items: center; }
  .app-shell.rail .brand-wm { opacity: 0; width: 0; height: 0; overflow: hidden; pointer-events: none; }
  .app-shell.rail .side-hide { margin: 0; }
  .app-shell.rail .side-nav { padding: 4px 8px 12px; }
  .app-shell.rail .side-link,
  .app-shell.rail .side-group-btn { justify-content: center; padding-left: 0; padding-right: 0; }
  .app-shell.rail .link-in, .app-shell.rail .grp-label { gap: 0; }
  .app-shell.rail .side-link .lbl,
  .app-shell.rail .grp-label .lbl,
  .app-shell.rail .grp-caret { opacity: 0; width: 0; transform: translateX(-8px); overflow: hidden; pointer-events: none; }
  .app-shell.rail .grp-links { display: none; }
  .app-shell.rail .nav-group.open { background: none; box-shadow: none; }
  .app-shell.rail .nav-group.open > .side-group-btn { background: rgba(255,255,255,.14); box-shadow: inset 0 0 0 1px rgba(255,255,255,.10); }
  .app-shell.rail .side-nav a.router-link-exact-active::before { left: -8px; }
}
@media (max-width: 900px) { .side-hide { display: none; } }
@media (min-width: 901px) and (hover: hover) and (pointer: fine) {
  .app-shell.masquee .sidebar { position: fixed; left: 0; top: 0; bottom: 0; height: 100vh; transform: translateX(-100%); transition: transform .22s ease; z-index: 60; box-shadow: 2px 0 18px rgba(0,0,0,.28); }
  .app-shell.masquee .side-reveal { display: block; position: fixed; left: 0; top: 0; bottom: 0; width: 12px; z-index: 55; }
  .app-shell.masquee .side-reveal:hover + .sidebar,
  .app-shell.masquee .sidebar:hover { transform: translateX(0); }
}
@media (max-width: 900px) and (orientation: portrait), (hover: none) and (pointer: coarse) and (orientation: portrait) {
  .sidebar { position: fixed; top: 0; left: 0; height: 100vh; padding-top: env(safe-area-inset-top, 0px); transform: translateX(-100%); transition: transform .25s ease; }
  .sidebar.open { transform: translateX(0); }
  .side-backdrop { display: block; position: fixed; inset: 0; background: rgba(0,0,0,.45); z-index: 35; }
  .mobile-top { display: flex; align-items: center; gap: 12px; padding: 0 14px; height: 52px;
    background: var(--topbar); color: var(--topbar-text); position: sticky; top: 0; z-index: 20; box-shadow: 0 2px 10px rgba(0,0,0,.14); }
  .burger { background: none; border: 0; color: var(--topbar-text); font-size: 22px; cursor: pointer; padding: 4px; line-height: 1; }
}
.sw-clair { background: #0f2a33; }
.sw-ocean { background: #0c4a6e; }
.sw-ardoise { background: #1e293b; }
.sw-sombre { background: #020617; }
.sw-indigo { background: #1e1b4b; }
.sw-emeraude { background: #064e3b; }
.sw-violet { background: #3b0764; }
.sw-minuit { background: #0d1424; }
.sw-soft { background: linear-gradient(135deg, #ffffff 0%, #e4e7e2 55%, #1e3a4c 56%); box-shadow: inset 1px 1px 2px rgba(0,0,0,.15); }

.role-badge { font-size: 11px; font-weight: 700; padding: 3px 10px; border-radius: 999px; text-transform: uppercase; letter-spacing: .03em; }
.r-admin { background: #2dd4bf; color: #06322c; }
.r-operateur { background: #60a5fa; color: #0b2a5b; }
.r-lecteur { background: #94a3b8; color: #1b2733; }

.signout { background: transparent; color: var(--topbar-muted); border: 1px solid var(--topbar-border); padding: 7px 12px; border-radius: 8px; font-size: 13px; cursor: pointer; white-space: nowrap; width: 100%; }
.signout:hover { color: var(--topbar-text); border-color: var(--topbar-muted); background: rgba(255,255,255,.05); }

main { padding: 16px 14px; max-width: none; margin: 0 auto; width: 100%; }

.error { color: #b91c1c; }

/* ===== Mode sombre : surfaces & textes (s'applique partout via les classes communes) ===== */
/* Texte clair sur tout le contenu (les conteneurs de page forçaient un texte foncé) */
html:is([data-theme="sombre"], [data-theme="minuit"]) .dash,
html:is([data-theme="sombre"], [data-theme="minuit"]) .ref-page,
html:is([data-theme="sombre"], [data-theme="minuit"]) .pdp-page,
html:is([data-theme="sombre"], [data-theme="minuit"]) .of-page,
html:is([data-theme="sombre"], [data-theme="minuit"]) .ph-page,
html:is([data-theme="sombre"], [data-theme="minuit"]) .ec-page,
html:is([data-theme="sombre"], [data-theme="minuit"]) .cd-page,
html:is([data-theme="sombre"], [data-theme="minuit"]) .dl-page,
html:is([data-theme="sombre"], [data-theme="minuit"]) .ca-page,
html:is([data-theme="sombre"], [data-theme="minuit"]) .ef-page,
html:is([data-theme="sombre"], [data-theme="minuit"]) .au-page,
html:is([data-theme="sombre"], [data-theme="minuit"]) .hb-page,
html:is([data-theme="sombre"], [data-theme="minuit"]) .mc-page,
html:is([data-theme="sombre"], [data-theme="minuit"]) .vd-page,
html:is([data-theme="sombre"], [data-theme="minuit"]) .rp-page { color: #e6edf6; }

html:is([data-theme="sombre"], [data-theme="minuit"]) .card,
html:is([data-theme="sombre"], [data-theme="minuit"]) .kpi,
html:is([data-theme="sombre"], [data-theme="minuit"]) .empty-card,
html:is([data-theme="sombre"], [data-theme="minuit"]) .welcome { background: #161f33 !important; border-color: #2a3650 !important; box-shadow: none !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .drop-panel { background: #161f33 !important; border-color: #2a3650 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .drop-panel a,
html:is([data-theme="sombre"], [data-theme="minuit"]) .theme-item { color: #e6edf6 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .drop-panel a:hover,
html:is([data-theme="sombre"], [data-theme="minuit"]) .theme-item:hover { background: #243049 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .form-grid { background: #0f1830 !important; border-color: #2a3650 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .bar-track { background: #2a3650 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .count { background: #243049 !important; color: #cbd5e1 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) input,
html:is([data-theme="sombre"], [data-theme="minuit"]) select,
html:is([data-theme="sombre"], [data-theme="minuit"]) textarea { background: #0f1830 !important; color: #e6edf6 !important; border-color: #2a3650 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .btn.ghost { background: #161f33 !important; color: #cbd5e1 !important; border-color: #2a3650 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) table.grid th { color: #94a3b8 !important; border-color: #2a3650 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) table.grid td { border-color: #1f2940 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) table.grid tr:hover td { background: #1d2740 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) table.mini td { border-color: #1f2940 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .prog-nom { color: #e6edf6 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .doc-title { border-bottom-color: #2a3650 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .block { border-bottom-color: #1f2940 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .lot-info { border-top-color: #1f2940 !important; }

/* ===== Mode sombre — nouvelles vues (Accueil, Capacité, Cadences, QSE, Ordonnancement) ===== */
html:is([data-theme="sombre"], [data-theme="minuit"]) :is(.portail, .cap, .cad, .qse, .ordo) { color: #e6edf6; }
html:is([data-theme="sombre"], [data-theme="minuit"]) :is(.portail, .cap, .cad, .qse, .ordo) :is(h1, h2, h3, .card-title, .pcard-title, .ph-title, .kpi-titre, .prog-nom, .aff-nom) { color: #e6edf6 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) :is(.portail, .cap, .cad, .qse, .ordo) :is(.ph-sub, .muted, .sub, .g-lbl, .g-desig, .km-lbl, .ps-count, .import-hint, .slider-lbl, .aff-ph-lbl, .desig, .lot-desig) { color: #94a3b8 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) :is(.pcard, .dom, .kpi-mini, .aff-prod, .no-res) { background: #161f33 !important; border-color: #2a3650 !important; box-shadow: none !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .pcard-links { background: #0f1830 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .plink { background: #1a2440 !important; color: #cbd5e1 !important; border-color: #2a3650 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .plink:hover { background: var(--c) !important; border-color: var(--c) !important; color: #fff !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .g-track { background: #0f1830 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .opt-banner { background: #0c2a28 !important; border-color: #155e56 !important; color: #5eead4 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .warn-card { background: #2a1f0a !important; border-color: #7c5310 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .warn-txt { color: #fdba74 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .btn-import { background: #0c2733 !important; color: #67e8f9 !important; border-color: #155e75 !important; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .lot-num { background: #1e2a55 !important; color: #a5b4fc !important; }

@media print {
  .sidebar, .mobile-top, .side-backdrop { display: none !important; }
  .app-main, main { margin: 0; padding: 0; max-width: none; }
  main { padding: 0; max-width: none; }
}
.zoom-ctl { display: inline-flex; align-items: center; gap: 2px; border: 1px solid var(--topbar-border); border-radius: 8px; padding: 2px; margin-right: 4px; }
.zoom-btn, .zoom-val { background: transparent; border: none; color: var(--topbar-muted); cursor: pointer; font-family: inherit; border-radius: 6px; }
.zoom-btn { width: 24px; height: 24px; font-size: 17px; line-height: 1; display: flex; align-items: center; justify-content: center; }
.zoom-btn:hover:not(:disabled) { background: rgba(255,255,255,0.14); color: #fff; }
.zoom-btn:disabled { opacity: 0.35; cursor: default; }
.zoom-val { min-width: 44px; font-size: 12px; font-weight: 600; padding: 4px 4px; }
.zoom-val:hover { background: rgba(255,255,255,0.14); color: #fff; }

/* ===== Mode compact — densité maximale (s'applique à toutes les pages) ===== */
.card { padding: 13px 16px !important; margin-bottom: 12px !important; border-radius: 14px !important; box-shadow: 0 1px 2px rgba(16,24,40,.04), 0 8px 20px -12px rgba(16,24,40,.18) !important; }
.kpi { padding: 11px 14px !important; border-radius: 13px !important; transition: box-shadow .18s ease; }
.kpi:hover { box-shadow: 0 1px 2px rgba(16,24,40,.04), 0 10px 22px -10px rgba(16,24,40,.22) !important; }
.kpi-val { font-size: 18px !important; line-height: 1.15 !important; white-space: nowrap !important; font-variant-numeric: tabular-nums; }
.kpi-grid { gap: 9px !important; }
.grid th, .grid td { padding: 5px 8px !important; }
.grid th { font-size: 11px !important; }
.card-title { margin: 0 0 9px !important; font-size: 15px !important; }
.card-head { margin-bottom: 9px !important; }
h1 { font-size: 20px !important; }
h2 { font-size: 17px !important; }
.sub { margin-top: 3px !important; font-size: 13px !important; }

/* ===== Badges d'icônes des KPI (toutes les pages) ===== */
.kpi-top { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
.kpi-ic { width: 28px; height: 28px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
.kpi-ic svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }

/* ===== Modernisation : transitions & focus visibles ===== */
.side-link { transition: background .15s ease, color .15s ease; }
.btn, .signout, .zoom-btn, .zoom-val, .theme-dot { transition: background .15s ease, color .15s ease, border-color .15s ease; }
a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible {
  outline: 2px solid var(--accent-bright); outline-offset: 2px; border-radius: 5px;
}
/* Téléphone : la marge de 22 px de chaque côté ampute plus de 10 % de la largeur utile. */
@media (max-width: 820px) { main { padding: 10px 8px !important; } }

/* ===== Base responsive mobile — s'applique à toutes les pages ===== */
@media (max-width: 560px) {
  main { padding: 10px 7px !important; }
  /* Grilles d'indicateurs / tuiles : se replient selon la largeur (jamais écrasées) */
  .kpi-grid, .kpis, .tiles, .mf-grid, .kpi-cards, .pv-kpis, .pe-kpis, .pqr-kpis,
  .tpm-kpis, .board-kpis, .stat-grid, .stats-grid, .cards-grid {
    grid-template-columns: repeat(auto-fit, minmax(148px, 1fr)) !important;
  }
  /* Formulaires et paires de champs : une seule colonne */
  .form-grid, .row2, .form-row, .champs-2, .grid-2, .two-col { grid-template-columns: minmax(0, 1fr) !important; }
  /* Un champ « large » (span 2) dans une grille à 1 colonne crée une 2e colonne implicite
     → le formulaire déborde à droite. On le ramène sur toute la largeur. */
  .form-grid > *, .row2 > *, .form-row > *, .champs-2 > *, .grid-2 > *, .two-col > * { grid-column: 1 / -1 !important; min-width: 0; }
  .form-grid input, .form-grid select, .form-grid textarea { max-width: 100%; box-sizing: border-box; }
  /* Barres de filtres / d'actions : retour à la ligne au lieu de déborder */
  .filtres, .toolbar, .actions-bar, .filter-bar, .barre-filtres,
  main [class*="toolbar"], main [class*="filtres"], main [class*="filters"] { flex-wrap: wrap !important; }
  main select { max-width: 100%; }
  /* Titres de page un peu plus compacts */
  .page-h1, .de-head h1 { font-size: 17px; }
  /* Tout tableau large devient défilable horizontalement dans son conteneur,
     au lieu de déborder la page (s'applique à toutes les pages via :has()). */
  main :has(> table) { overflow-x: auto; overflow-y: hidden; -webkit-overflow-scrolling: touch; }
}
@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
.online-box { border: 1px solid var(--topbar-border); border-radius: 8px; padding: 8px 10px; }
.online-head { display: flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 700; color: var(--topbar-text); margin-bottom: 6px; }
.online-dot { width: 8px; height: 8px; border-radius: 50%; background: #22c55e; box-shadow: 0 0 0 3px rgba(34,197,94,.2); flex: none; }
.online-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; max-height: 140px; overflow-y: auto; }
.online-list li { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 12.5px; color: var(--topbar-muted); }
.online-nom { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.online-moi { font-size: 10px; font-weight: 700; color: #22c55e; background: rgba(34,197,94,.15); padding: 1px 6px; border-radius: 999px; flex: none; }
.app-topbar { display: flex; align-items: center; gap: 8px; padding: env(safe-area-inset-top, 0px) 14px 0; min-height: 54px; background: var(--topbar); color: var(--topbar-text); position: sticky; top: 0; z-index: 40; box-shadow: 0 2px 10px rgba(0,0,0,.14); flex-wrap: wrap; }
/* Lanceur de fenêtres flottantes (barre du haut) */
.tb-icon.actif { background: rgba(255,255,255,.18); color: #fff; }
.fl-back { position: fixed; inset: 0; z-index: 2900; background: transparent; }
.fl-drop { position: fixed; top: 58px; right: 12px; z-index: 3000; width: 330px; max-width: 88vw; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; box-shadow: 0 18px 46px rgba(2,8,23,.26); overflow: hidden; }
.fl-head { padding: 11px 14px; font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: .05em; color: #64748b; border-bottom: 1px solid #eef2f6; }
.fl-scroll { max-height: 64vh; overflow-y: auto; padding: 4px 6px 8px; }
.fl-mod { padding: 3px 0; }
.fl-mod-h { font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: .05em; padding: 7px 8px 3px; }
.fl-link { display: block; width: 100%; text-align: left; background: transparent; border: 0; border-radius: 7px; padding: 7px 10px; font: inherit; font-size: 13px; font-weight: 600; color: #1b2733; cursor: pointer; }
.fl-link:hover { background: #f1f5f9; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .fl-drop { background: #161f33; border-color: #2a3650; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .fl-head { color: #94a3b8; border-bottom-color: #2a3650; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .fl-link { color: #e6edf6; }
html:is([data-theme="sombre"], [data-theme="minuit"]) .fl-link:hover { background: #243049; }
.app-topbar .burger { display: none; background: none; border: 0; color: var(--topbar-text); font-size: 22px; cursor: pointer; padding: 4px; line-height: 1; }
.app-shell.masquee .app-topbar .burger { display: inline-flex; }
.tb-brand { display: none; }
.app-shell.masquee .tb-brand { display: inline-flex; }
.tb-spacer { flex: 1; }
.tb-search { display: inline-flex; align-items: center; gap: 8px; background: transparent; border: 1px solid var(--topbar-border); color: var(--topbar-muted); border-radius: 8px; padding: 6px 11px; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; margin-right: 8px; }
.tb-search:hover { color: var(--topbar-text); border-color: var(--topbar-muted); }
.tb-search-k { font-size: 11px; background: rgba(255,255,255,.12); border-radius: 4px; padding: 1px 6px; font-weight: 700; letter-spacing: .5px; }
@media (max-width: 760px) { .tb-search-txt { display: none; } .tb-search { padding: 6px 9px; } }
.tb-bell { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border: 1px solid var(--topbar-border); color: var(--topbar-muted); border-radius: 8px; margin-right: 8px; text-decoration: none; }
.tb-bell:hover { color: var(--topbar-text); border-color: var(--topbar-muted); }
.tb-bell.a-crit { color: #fecaca; border-color: rgba(239,68,68,.55); }
.tb-bell-badge { position: absolute; top: -6px; right: -6px; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 999px; background: #64748b; color: #fff; font-size: 9.5px; font-weight: 800; line-height: 16px; text-align: center; border: 1.5px solid var(--topbar, #0f172a); font-variant-numeric: tabular-nums; }
.tb-bell-badge.crit { background: #ef4444; animation: bellpulse 2.2s ease-in-out infinite; }
@keyframes bellpulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(239,68,68,.5); } 50% { box-shadow: 0 0 0 4px rgba(239,68,68,0); } }
.tb-item { position: relative; }
.tb-icon { display: inline-flex; align-items: center; gap: 6px; background: transparent; border: 1px solid var(--topbar-border); color: var(--topbar-muted); border-radius: 8px; padding: 6px 10px; font-size: 13px; font-weight: 600; cursor: pointer; }
.tb-icon:hover { color: var(--topbar-text); border-color: var(--topbar-muted); }
.tb-icon .tt-dot { width: 16px; height: 16px; border-radius: 5px; border: 1px solid rgba(255,255,255,.2); }
.tb-drop { position: absolute; top: calc(100% + 6px); right: 0; background: var(--topbar); border: 1px solid var(--topbar-border); border-radius: 10px; padding: 10px; z-index: 50; box-shadow: 0 12px 30px rgba(0,0,0,.35); min-width: 190px; }
.tb-drop.theme-drop { display: flex; flex-wrap: wrap; gap: 8px; width: 210px; min-width: 0; }
.tb-drop-head { font-size: 12px; font-weight: 700; color: var(--topbar-text); margin-bottom: 6px; }
.tb-acct { display: inline-flex; align-items: center; gap: 8px; text-decoration: none; color: var(--topbar-muted); font-size: 13px; font-weight: 600; padding: 6px 10px; border: 1px solid var(--topbar-border); border-radius: 8px; white-space: nowrap; }
.tb-acct:hover { color: var(--topbar-text); border-color: var(--topbar-muted); }
.tb-signout { background: transparent; color: var(--topbar-muted); border: 1px solid var(--topbar-border); padding: 6px 11px; border-radius: 8px; cursor: pointer; line-height: 0; display: inline-flex; align-items: center; justify-content: center; }
.tb-signout svg { width: 16px; height: 16px; display: block; }
.tb-signout:hover { color: #fca5a5; border-color: #fca5a5; }
@media (max-width: 900px) and (orientation: portrait), (hover: none) and (pointer: coarse) and (orientation: portrait) { .app-topbar .burger, .tb-brand { display: inline-flex; } .tb-acct { display: none; } }
/* Mode application (ajoutée à l'écran d'accueil) : réserver la barre d'état,
   avec une marge fixe de secours pour Android où env(safe-area) vaut souvent 0. */
@media (display-mode: standalone) and (hover: none), (display-mode: fullscreen) and (hover: none) {
  .app-topbar { padding-top: max(env(safe-area-inset-top, 0px), 30px); }
  .sidebar { padding-top: max(env(safe-area-inset-top, 0px), 30px); }
}
.tb-accueil { display: inline-flex; align-items: center; gap: 6px; margin-left: 14px; padding: 6px 13px; border-radius: 9px; background: rgba(255,255,255,.12); color: var(--topbar-text); text-decoration: none; font-size: 13px; font-weight: 600; border: 1px solid var(--topbar-border); transition: background .15s; white-space: nowrap; }
.tb-accueil:hover { background: rgba(255,255,255,.22); }
.tb-accueil-ar { font-size: 16px; line-height: 1; }
@media (max-width: 560px) { .tb-accueil { margin-left: 8px; padding: 6px 9px; } .tb-accueil-tx { display: none; } }
.brand-link { display: flex; align-items: center; gap: 10px; text-decoration: none; cursor: pointer; }
.tb-brand { align-items: center; gap: 9px; text-decoration: none; cursor: pointer; transition: opacity .15s ease; }
.tb-mark { width: 28px; height: 28px; border-radius: 8px; display: inline-grid; place-items: center; background: linear-gradient(140deg, var(--accent-bright), #14b8a6); box-shadow: 0 2px 7px rgba(20,184,166,.4); flex-shrink: 0; }
.brand-link:hover, .tb-brand:hover { opacity: .72; }
.app-topbar { border-bottom: 3px solid var(--cat, #5b9bd5); transition: border-color .25s ease; }
.side-link.router-link-active { box-shadow: inset 3px 0 0 var(--cat, #5b9bd5); }
.side-link.router-link-active .link-ic svg { stroke: var(--cat, #5b9bd5); }
/* Barre de navigation latérale réactivée (synchronisée aux modules du hub). */

/* ===== Thème « Soft » (Soft UI / néomorphisme) — surfaces en relief, champs creusés ===== */
html[data-theme="soft"] { --bg: #e4e7e2; --text: #2b3238; --topbar: #e4e7e2; --topbar-text: #1e3a4c; --topbar-muted: #4f5955; --topbar-border: #cfd3cd; --accent-bright: #1e3a4c;
  --soft-raise: 7px 7px 16px #c4c8c2, -7px -7px 16px #ffffff; --soft-raise-sm: 3px 3px 8px #c6cac4, -3px -3px 8px #ffffff; --soft-inset: inset 3px 3px 7px #c6cac4, inset -3px -3px 7px #ffffff; }
/* Barre latérale et barre du haut : panneaux clairs en relief */
html[data-theme="soft"] .sidebar { background: #e9ece7; -webkit-backdrop-filter: none; backdrop-filter: none; border-right: 0; box-shadow: 6px 0 18px #c9cdc7; }
html[data-theme="soft"] .app-topbar { background: #e4e7e2; color: #1e3a4c; box-shadow: 0 6px 14px -6px #c4c8c2; border-bottom-width: 2px; }
html[data-theme="soft"] .brand-mark, html[data-theme="soft"] .tb-mark { background: #1e3a4c; color: #ffffff; box-shadow: var(--soft-raise-sm); }
html[data-theme="soft"] .grp-ic, html[data-theme="soft"] .grp-ic svg { color: #1e3a4c; stroke: #1e3a4c; }
html[data-theme="soft"] .side-link:hover { background: #e4e7e2; box-shadow: var(--soft-inset); color: #1e3a4c; }
html[data-theme="soft"] .side-nav a.router-link-exact-active { background: #e9ece7; box-shadow: var(--soft-raise-sm); color: #1e3a4c; }
html[data-theme="soft"] .nav-group.open { background: transparent; box-shadow: var(--soft-inset); }
html[data-theme="soft"] :is(.tb-icon, .tb-search, .tb-bell, .tb-acct, .tb-signout, .tb-accueil, .theme-toggle, .zoom-ctl, .zoom-btn.solo, .online-box) { background: #e9ece7; border-color: transparent; color: #1e3a4c; box-shadow: var(--soft-raise-sm); }
html[data-theme="soft"] :is(.tb-icon, .tb-search, .tb-bell, .tb-acct, .tb-accueil):hover { box-shadow: var(--soft-inset); background: #e4e7e2; }
html[data-theme="soft"] :is(.zoom-btn, .zoom-val):hover:not(:disabled) { background: #dde1db; color: #1e3a4c; }
html[data-theme="soft"] .tb-search-k { background: #dde1db; }
html[data-theme="soft"] .tb-drop { background: #e9ece7; border-color: transparent; box-shadow: 10px 10px 24px #bfc3bd, -6px -6px 18px #ffffff; }
html[data-theme="soft"] .theme-dot { border-color: #cfd3cd; }
/* Contenu : cartes et KPI en relief */
html[data-theme="soft"] :is(.card, .kpi, .empty-card, .welcome, .pcard, .dom, .kpi-mini) { background: #e9ece7 !important; border-color: transparent !important; box-shadow: var(--soft-raise) !important; border-radius: 18px !important; }
html[data-theme="soft"] .kpi:hover { box-shadow: 9px 9px 20px #bfc3bd, -9px -9px 20px #ffffff !important; }
html[data-theme="soft"] .drop-panel, html[data-theme="soft"] .fl-drop { background: #e9ece7 !important; border-color: transparent !important; box-shadow: 10px 10px 24px #bfc3bd, -6px -6px 18px #ffffff !important; }
/* Champs de saisie : creusés */
html[data-theme="soft"] main :is(input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), select, textarea) { background: #e4e7e2 !important; border: 0 !important; box-shadow: var(--soft-inset) !important; border-radius: 11px !important; color: #2b3238 !important; }
html[data-theme="soft"] .form-grid { background: transparent !important; border-color: transparent !important; }
/* Boutons : en relief, enfoncés au clic ; bouton principal bleu nuit */
html[data-theme="soft"] .btn { background: #e9ece7 !important; color: #1e3a4c !important; border: 0 !important; box-shadow: var(--soft-raise-sm) !important; border-radius: 11px !important; }
html[data-theme="soft"] .btn:hover { background: #edf0eb !important; }
html[data-theme="soft"] .btn:active { box-shadow: var(--soft-inset) !important; }
html[data-theme="soft"] .btn.primary { background: #1e3a4c !important; color: #ffffff !important; box-shadow: 4px 4px 10px #b9beb7, -4px -4px 10px #ffffff !important; }
html[data-theme="soft"] .btn.primary:hover { background: #26475c !important; }
html[data-theme="soft"] .btn.ghost { background: #e4e7e2 !important; box-shadow: var(--soft-inset) !important; }
/* Tableaux : en-têtes discrets, lignes séparées par un filet doux */
html[data-theme="soft"] table.grid th { background: transparent !important; color: #545e5a !important; border-color: #d0d4ce !important; text-transform: uppercase; letter-spacing: .04em; }
html[data-theme="soft"] table.grid td { border-color: #d6dad4 !important; }
html[data-theme="soft"] table.grid tr:hover td { background: #dfe3dd !important; }
/* Barres de progression creusées, pastilles adoucies */
html[data-theme="soft"] :is(.bar-track, .g-track) { background: #dde1db !important; box-shadow: inset 1px 1px 3px #bfc3bd !important; }
html[data-theme="soft"] .count { background: #e4e7e2 !important; box-shadow: var(--soft-inset); color: #1e3a4c !important; }
html[data-theme="soft"] .alert-bar { background: #f2e3cf; border-bottom-color: #e3c9a6; color: #7a2a0e; }

/* ===== Thème « Soft » sur l'accueil (Hub) : les 6 styles passent en néomorphisme ===== */
html[data-theme="soft"] :is(.m-convoyeur, .m-grille, .m-flux, .m-mosaique, .m-hero) { background: #e4e7e2 !important; color: #2b3238 !important; }
html[data-theme="soft"] .m-lateral { background: #e4e7e2 !important; }
html[data-theme="soft"] :is(.m-convoyeur, .m-grille, .m-flux, .m-mosaique, .m-hero) :is(.ph-brand, .hero-title) { color: #1e3a4c !important; }
html[data-theme="soft"] :is(.m-convoyeur, .m-grille, .m-flux, .m-mosaique, .m-hero) :is(.ph-sub, .hint, .hero-count) { color: #545e5a !important; border-color: #cfd3cd !important; }
html[data-theme="soft"] :is(.m-convoyeur, .m-grille, .m-flux, .m-mosaique, .m-hero) .ph-clock { color: #2b3238 !important; }
html[data-theme="soft"] :is(.m-convoyeur, .m-grille, .m-flux, .m-mosaique, .m-hero, .m-lateral) .ph-status { color: #1f5a35 !important; }
/* Convoyeur : bande creusée, stations en relief */
html[data-theme="soft"] .m-convoyeur .conveyor { background: #dde1db !important; box-shadow: inset 5px 5px 11px #bfc3bd, inset -5px -5px 11px #ffffff !important; }
html[data-theme="soft"] .m-convoyeur .belt { background: repeating-linear-gradient(90deg, rgba(30,58,76,.10) 0 2px, transparent 2px 24px) !important; }
html[data-theme="soft"] .m-convoyeur .batch { background: #e9ece7 !important; box-shadow: 2px 2px 5px #b9beb7, -2px -2px 5px #ffffff !important; }
html[data-theme="soft"] .m-convoyeur .st-node { background: #e9ece7 !important; border: 0 !important; box-shadow: var(--soft-raise) !important; }
html[data-theme="soft"] .m-convoyeur :is(.station:hover, .station.open) .st-node { box-shadow: 10px 10px 22px #bcc0ba, -10px -10px 22px #ffffff !important; }
html[data-theme="soft"] .m-convoyeur .st-label { color: #2b3238 !important; }
html[data-theme="soft"] .m-convoyeur .st-drop { background: #e9ece7 !important; border: 0 !important; box-shadow: 10px 10px 24px #bfc3bd, -6px -6px 18px #ffffff !important; }
html[data-theme="soft"] .m-convoyeur .st-drop::before { background: #e9ece7 !important; border: 0 !important; }
html[data-theme="soft"] .m-convoyeur .st-page:hover { background: #e4e7e2 !important; box-shadow: var(--soft-inset); }
/* Grille, Flux, Mosaïque, Latéral : cartes en relief, liens creusés au survol */
html[data-theme="soft"] :is(.m-grille .mod, .m-flux .step-card, .m-mosaique .tile, .m-lateral .main-card) { background: #e9ece7 !important; border-color: transparent !important; box-shadow: var(--soft-raise) !important; }
html[data-theme="soft"] :is(.m-grille .mod-title, .m-flux .step-title, .m-mosaique .tile-title, .m-lateral .main-title) { color: #1e3a4c !important; }
html[data-theme="soft"] :is(.m-grille .mod-ic, .m-flux .step-ic, .m-mosaique .tile-ic, .m-lateral .main-ic) { background: #e4e7e2 !important; box-shadow: var(--soft-inset) !important; }
html[data-theme="soft"] :is(.m-grille .mod-link, .m-mosaique .tile-link, .m-flux .chip) { color: #2b3238 !important; }
html[data-theme="soft"] :is(.m-mosaique .tile-link, .m-flux .chip) { background: #e4e7e2 !important; border-color: transparent !important; box-shadow: var(--soft-inset) !important; }
html[data-theme="soft"] :is(.m-grille .mod-link:hover, .m-mosaique .tile-link:hover, .m-flux .chip:hover) { background: #e9ece7 !important; box-shadow: var(--soft-raise-sm) !important; }
html[data-theme="soft"] .m-flux .step-num { background: #e9ece7 !important; border: 0 !important; box-shadow: var(--soft-raise-sm) !important; }
html[data-theme="soft"] .m-lateral .side { background: #e9ece7 !important; color: #2b3238 !important; box-shadow: 6px 0 18px #c9cdc7; }
html[data-theme="soft"] .m-lateral :is(.side-brand) { color: #1e3a4c !important; }
html[data-theme="soft"] .m-lateral :is(.side-item, .side-sub, .side-clock) { color: #3a4440 !important; }
html[data-theme="soft"] .m-lateral .side-item.on { background: #e9ece7 !important; box-shadow: var(--soft-raise-sm); color: #1e3a4c !important; }
html[data-theme="soft"] .m-lateral .side-item:hover { background: #e4e7e2 !important; box-shadow: var(--soft-inset); }
/* Héro : bandeaux clairs en relief */
html[data-theme="soft"] .m-hero .hero { background: #e9ece7 !important; border-color: transparent !important; box-shadow: var(--soft-raise) !important; }
html[data-theme="soft"] .m-hero .hero-link { background: #e4e7e2 !important; border-color: transparent !important; color: #2b3238 !important; box-shadow: var(--soft-inset); }
html[data-theme="soft"] .m-hero .hero-link:hover { background: #e9ece7 !important; box-shadow: var(--soft-raise-sm); }
/* Sélecteur de style */
html[data-theme="soft"] .style-switch { background: #e9ece7 !important; border-color: transparent !important; box-shadow: 8px 8px 20px #bfc3bd, -8px -8px 20px #ffffff !important; -webkit-backdrop-filter: none; backdrop-filter: none; }
html[data-theme="soft"] .ss-btn { color: #3a4440 !important; }
html[data-theme="soft"] .ss-btn:hover { background: #e4e7e2 !important; box-shadow: var(--soft-inset); }
html[data-theme="soft"] .ss-btn.on { background: #1e3a4c !important; color: #ffffff !important; box-shadow: 3px 3px 8px #b9beb7, -3px -3px 8px #ffffff !important; }
</style>
