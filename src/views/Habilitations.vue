<script setup>
import { ref, computed, inject, onMounted } from 'vue'
import { supabase } from '../supabase'
import PageHeader from '../components/PageHeader.vue'
import { NIVEAUX, clefNiveau } from '../acces'

// Les 6 niveaux, du plus élevé au plus bas (admin en premier dans la liste).
const ROLES = NIVEAUX.slice().reverse().map(n => ({ v: n.key, l: n.label, c: n.c }))
const couleurRole = (v) => { const n = NIVEAUX.find(x => x.key === clefNiveau(v)); return n ? n.c : '#64748b' }
const DESC = {
  admin: "Tout, y compris la gestion des accès et des niveaux.",
  direction: "Vision complète (pilotage, finances) ; pas d'administration.",
  qualite: 'Qualité, réclamations, documentation, libérations.',
  superviseur: "Supervision d'atelier et saisies d'équipe.",
  operateur: 'Consulter + saisir / modifier les données.',
  lecture: 'Consultation seule (aucune écriture).'
}

const role = inject('role', ref(null))
const estAdmin = computed(() => role.value === 'admin')

const users = ref([])
const moiId = ref(null)
const erreur = ref('')
const message = ref('')
const chargement = ref(false)

async function charger() {
  erreur.value = ''
  const s = await supabase.auth.getSession()
  moiId.value = s.data.session ? s.data.session.user.id : null
  chargement.value = true
  const r = await supabase.rpc('lister_utilisateurs')
  chargement.value = false
  if (r.error) { erreur.value = r.error.message; return }
  let liste = r.data || []
  // Fusionner la date de dernière connexion (fonction sécurisée admin).
  const ra = await supabase.rpc('rapport_acces')
  if (!ra.error && ra.data) {
    const m = {}
    for (const x of ra.data) m[x.user_id] = x
    liste = liste.map(u => ({ ...u, dernier_acces: (m[u.user_id] || {}).dernier_acces, cree_le: (m[u.user_id] || {}).cree_le }))
  }
  users.value = liste
}

// Mise en forme de la date de dernier accès + fraîcheur (couleur).
function fmtAcces(d) {
  if (!d) return { txt: 'Jamais connecté', cls: 'ac-never' }
  const dt = new Date(d)
  const jours = Math.floor((Date.now() - dt.getTime()) / 86400000)
  let rel
  if (jours <= 0) rel = "aujourd'hui"
  else if (jours === 1) rel = 'hier'
  else if (jours < 30) rel = 'il y a ' + jours + ' j'
  else if (jours < 365) rel = 'il y a ' + Math.floor(jours / 30) + ' mois'
  else rel = 'il y a ' + Math.floor(jours / 365) + ' an(s)'
  const cls = jours <= 7 ? 'ac-recent' : (jours <= 30 ? 'ac-mid' : 'ac-old')
  return { txt: dt.toLocaleDateString('fr-FR') + ' · ' + rel, cls }
}
const resume = computed(() => {
  const tot = users.value.length
  const jamais = users.value.filter(u => !u.dernier_acces).length
  const now = Date.now()
  const semaine = users.value.filter(u => u.dernier_acces && (now - new Date(u.dernier_acces).getTime()) <= 7 * 86400000).length
  return { tot, jamais, semaine }
})

async function changerRole(u, e) {
  const nouveau = e.target.value
  erreur.value = ''; message.value = ''
  const res = await supabase.rpc('definir_role', { p_user_id: u.user_id, p_role: nouveau, p_email: u.email })
  if (res.error) { erreur.value = res.error.message; await charger(); return }
  message.value = 'Rôle mis à jour : ' + (u.email || 'utilisateur') + ' → ' + labelRole(nouveau) + '.'
  await charger()
}
async function basculerActif(u) {
  erreur.value = ''; message.value = ''
  const res = await supabase.rpc('definir_actif', { p_user_id: u.user_id, p_actif: !u.actif, p_email: u.email })
  if (res.error) { erreur.value = res.error.message; return }
  await charger()
}
async function supprimerCompte(u) {
  erreur.value = ''; message.value = ''
  if (u.user_id === moiId.value) return
  if (!confirm("Supprimer définitivement le compte « " + (u.email || 'utilisateur') + " » ?\n\nCette action est IRRÉVERSIBLE : le compte et son accès seront supprimés. Les données déjà saisies par ce compte ne sont pas effacées.\n\n(Astuce : pour simplement bloquer l'accès sans supprimer, utilise « Désactiver ».)")) return
  const res = await supabase.rpc('supprimer_utilisateur', { p_user_id: u.user_id, p_email: u.email })
  if (res.error) { erreur.value = res.error.message; return }
  message.value = 'Compte supprimé : ' + (u.email || 'utilisateur') + '.'
  await charger()
}
function labelRole(v) { const x = ROLES.find(z => z.v === clefNiveau(v)); return x ? x.l : (v || '—') }

onMounted(charger)
</script>

<template>
  <div class="hb-page">
    <PageHeader title="Habilitations" tone="rose"
      subtitle="Gestion des comptes et des accès de l'équipe." />

    <div v-if="!estAdmin" class="empty-card">
      🔒 Accès réservé aux administrateurs. Ton rôle actuel ne permet pas de gérer les habilitations.
    </div>

    <template v-else>
      <p v-if="erreur" class="alert">{{ erreur }}</p>
      <p v-if="message" class="ok">{{ message }}</p>

      <section class="legend">
        <div v-for="r in ROLES" :key="r.v" class="leg"><span class="badge" :style="{ background: r.c }">{{ r.l }}</span> {{ DESC[r.v] }}</div>
      </section>
      <p class="niv-note">Les niveaux sont hiérarchiques : un niveau supérieur hérite des accès des niveaux inférieurs. Le détail des pages par niveau se règle dans <strong>Accès &amp; niveaux</strong>.</p>

      <div class="ajout-info">
        <strong>Ajouter un membre :</strong> crée son compte dans Supabase (Authentication → Users → <em>Add user</em>, avec un mot de passe et « Auto Confirm » coché). Il apparaîtra ici automatiquement — il ne te reste qu'à choisir son rôle.
      </div>

      <section class="card">
        <div class="card-head">
          <h2 class="card-title">Comptes</h2>
          <span class="count">{{ users.length }}</span>
        </div>
        <p v-if="chargement" class="info">Chargement…</p>
        <div class="table-scroll">
          <div class="acces-resume">
            <span class="ar-item"><strong>{{ resume.tot }}</strong> compte(s)</span>
            <span class="ar-item ar-ok"><strong>{{ resume.semaine }}</strong> actif(s) cette semaine</span>
            <span class="ar-item ar-warn" v-if="resume.jamais"><strong>{{ resume.jamais }}</strong> jamais connecté(s)</span>
          </div>
          <table class="grid">
            <thead>
              <tr><th>Utilisateur</th><th>Rôle</th><th>Actif</th><th>Dernier accès</th><th>Compte</th></tr>
            </thead>
            <tbody>
              <tr v-for="u in users" :key="u.user_id">
                <td>
                  {{ u.email || '(sans email)' }}
                  <span v-if="u.user_id === moiId" class="moi">(vous)</span>
                </td>
                <td>
                  <span v-if="u.user_id === moiId" class="badge" :style="{ background: couleurRole(u.role) }">{{ labelRole(u.role) }}</span>
                  <select v-else :value="clefNiveau(u.role)" @change="changerRole(u, $event)" class="role-select">
                    <option v-for="r in ROLES" :key="r.v" :value="r.v">{{ r.l }}</option>
                  </select>
                </td>
                <td>
                  <span v-if="u.user_id === moiId" class="badge-actif on">Actif</span>
                  <button v-else class="link" :class="u.actif ? 'danger' : ''" @click="basculerActif(u)">
                    {{ u.actif ? 'Désactiver' : 'Réactiver' }}
                  </button>
                </td>
                <td><span class="ac-badge" :class="fmtAcces(u.dernier_acces).cls">{{ fmtAcces(u.dernier_acces).txt }}</span></td>
                <td>
                  <button v-if="u.user_id !== moiId" class="link danger" @click="supprimerCompte(u)" title="Supprimer définitivement ce compte">🗑 Supprimer</button>
                  <span v-else class="moi">—</span>
                </td>
              </tr>
              <tr v-if="!users.length && !chargement"><td colspan="5" class="empty">Aucun compte.</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <p class="hint">Ton propre rôle n'est pas modifiable ici (sécurité : pour ne pas te verrouiller hors de l'administration). Les changements de rôle sont tracés dans le Journal d'audit.</p>
    </template>
  </div>
</template>

<style scoped>
.hb-page { color: #1b2733; }
.hb-head { margin: 4px 0 18px; }
.hb-head h1 { margin: 0; font-size: 24px; letter-spacing: -0.01em; }
.hb-head .sub { margin: 4px 0 0; color: #64748b; font-size: 14px; }

.alert { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; padding: 10px 12px; border-radius: 8px; font-size: 14px; margin: 0 0 12px; }
.ok { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; padding: 10px 12px; border-radius: 8px; font-size: 14px; margin: 0 0 12px; }
.info { color: #64748b; font-size: 13px; }
.empty-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px; color: #475569; text-align: center; font-size: 15px; }

.legend { display: flex; flex-wrap: wrap; gap: 14px 24px; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 18px; margin-bottom: 14px; }
.leg { font-size: 13px; color: #475569; display: flex; align-items: center; gap: 8px; }

.ajout-info { background: #f0f9ff; border: 1px solid #bae6fd; color: #0c4a6e; border-radius: 12px; padding: 14px 16px; margin-bottom: 18px; font-size: 13px; line-height: 1.5; }
.ajout-info em { font-style: normal; font-weight: 600; }

.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; margin-bottom: 16px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.card-head { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
.card-title { margin: 0; font-size: 17px; }
.count { background: #f1f5f9; color: #475569; font-size: 12px; font-weight: 600; padding: 2px 9px; border-radius: 999px; }

.table-scroll { overflow-x: auto; }
table.grid { width: 100%; border-collapse: collapse; font-size: 14px; }
table.grid th { text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: .03em; color: #64748b; padding: 8px 10px; border-bottom: 2px solid #e2e8f0; white-space: nowrap; }
table.grid td { padding: 10px; border-bottom: 1px solid #eef2f6; }
.empty { color: #94a3b8; text-align: center; padding: 18px; font-style: italic; }
.moi { color: #0f766e; font-size: 12px; font-weight: 600; margin-left: 6px; }

.role-select { font-size: 14px; padding: 6px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #1b2733; font-weight: 500; }
.role-select:focus { outline: 2px solid #0f766e; border-color: #0f766e; }

.badge { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; color: #fff; }
.niv-note { font-size: 12.5px; color: #64748b; margin: 0 0 14px; line-height: 1.5; }
.badge-actif { font-size: 12px; font-weight: 600; }
.badge-actif.on { color: #166534; }

button.link { background: none; border: 0; color: #0f766e; font-size: 13px; font-weight: 600; cursor: pointer; padding: 2px 6px; }
button.link:hover { text-decoration: underline; }
button.link.danger { color: #b91c1c; }

.hint { color: #64748b; font-size: 13px; margin-top: 4px; }
.acces-resume { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; }
.ar-item { font-size: 13px; color: #475569; background: #f1f5f9; border-radius: 8px; padding: 6px 12px; }
.ar-item strong { color: #0f172a; }
.ar-ok { background: #ecfdf5; color: #047857; } .ar-ok strong { color: #047857; }
.ar-warn { background: #fffbeb; color: #b45309; } .ar-warn strong { color: #b45309; }
.ac-badge { font-size: 12.5px; white-space: nowrap; }
.ac-recent { color: #047857; font-weight: 600; }
.ac-mid { color: #b45309; }
.ac-old { color: #64748b; }
.ac-never { color: #b91c1c; font-weight: 600; }
</style>
