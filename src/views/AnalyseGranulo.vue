<template>
  <div class="gr-page">
    <PageHeader title="Granulométrie & densité" tone="#a855f7"
      subtitle="Analyse par tamisage (histogramme + courbe cumulative, D10/D50/D90) et densité apparente / tassée (Hausner, Carr)." />

    <section class="card">
      <p v-if="erreur" class="gr-alert">⚠ {{ erreur }}</p>
      <p v-if="message" class="gr-ok">✓ {{ message }}</p>
      <div v-if="analyseChargeeId != null && verrou" class="gr-lock">
        <span>🔒 Analyse {{ analyseChargeeLot || 'chargée' }} — lecture seule</span>
        <button class="btn sm gr-unlock" @click="deverrouiller">✏️ Modifier</button>
      </div>
      <div class="gr-id" :class="{ 'gr-ro': verrou }">
        <label class="gr-grow">Produit (référentiel PQR)
          <input v-model="rechercheProduit" class="gr-lbl" placeholder="🔍 filtrer un produit…" style="margin-bottom:5px" />
          <select v-model="produitSel" class="gr-lbl">
            <option value="">— aucun produit —</option>
            <option v-for="pr in produitsFiltres" :key="pr.id" :value="String(pr.id)">{{ pr.code_pf }} — {{ pr.designation }}</option>
          </select>
        </label>
        <label>N° de lot<input v-model="numeroLot" class="gr-lbl" placeholder="ex. 26820" /></label>
        <label>Date d'analyse<input v-model="dateAnalyse" type="date" class="gr-lbl" /></label>
        <label>Observations<input v-model="lotLabel" class="gr-lbl" placeholder="ex. après lubrification" /></label>
      </div>
      <div class="gr-actions">
        <button class="btn" @click="enregistrer" :disabled="verrou" :title="verrou ? 'Déverrouille l\'analyse (Modifier) pour enregistrer' : ''">💾 Enregistrer l'analyse</button>
        <div class="gr-charger">
          <input v-model="rechercheCharger" class="gr-lbl gr-charger-in" placeholder="📂 Charger une analyse… (N° lot, produit)" @focus="chargerOuvert = true" @click="chargerOuvert = true" @blur="chargerOuvert = false" />
          <ul v-if="chargerOuvert && historique.length" class="gr-charger-list">
            <li v-if="!historiqueCharger.length" class="gr-charger-empty">Aucune analyse ne correspond.</li>
            <li v-for="h in historiqueCharger" :key="h.id" class="gr-charger-row">
              <span @mousedown.prevent="selectCharger(h)">{{ histLabel(h) }}</span>
              <button class="gr-charger-del" @mousedown.prevent.stop="supprimerAnalyse(h)" title="Supprimer cette analyse">🗑</button>
            </li>
          </ul>
        </div>
        <button class="btn ghost" @click="reporterPQR">↗ Reporter vers PQR (D50 &amp; densité)</button>
        <button class="btn ghost" @click="ouvrirImportG">⬆ Importer Excel</button>
        <button class="btn ghost" @click="exporterPDF">🖨 Export PDF</button>
        <button class="btn ghost" @click="reset">↺ Réinitialiser</button>
        <input ref="fichierInputG" type="file" accept=".xlsx,.xls,.csv" style="display:none" @change="onFichierG" />
      </div>
    </section>

    <!-- ANALYSE GRANULOMÉTRIQUE -->
    <section class="card">
      <h2 class="card-title">Analyse granulométrique (tamisage)</h2>
      <div class="gr-split">
        <div class="gr-tblbox" :class="{ 'gr-ro': verrou }">
          <table class="gr-tbl">
            <thead><tr><th>Tamis <span class="u">(µm)</span></th><th class="r">Brut (g)</th><th class="r">Net (g)</th><th class="r">Retenu (g)</th><th class="r">Retenu %</th><th class="r">Passant cumulé %</th><th class="r">Refus cumulé %</th><th></th></tr></thead>
            <tbody>
              <tr v-for="(s, i) in sieves" :key="i">
                <td><input v-model.number="s.taille" type="number" inputmode="decimal" @wheel="noWheel" min="0" step="any" class="gr-in" /></td>
                <td class="r"><input v-model.number="s.brut" type="number" inputmode="decimal" @wheel="noWheel" min="0" step="any" class="gr-in r" placeholder="0" /></td>
                <td class="r"><input v-model.number="s.net" type="number" inputmode="decimal" @wheel="noWheel" min="0" step="any" class="gr-in r" placeholder="0" /></td>
                <td class="r reten">{{ retenuTxt(s) }}</td>
                <td class="r">{{ pct1(pctOf(s)) }}</td>
                <td class="r pass">{{ pct1(passantCumOf(s)) }}</td>
                <td class="r refus">{{ pct1(refusCumOf(s)) }}</td>
                <td class="act"><button @click="sieves.splice(i, 1)" title="Retirer">✕</button></td>
              </tr>
              <tr class="somme"><td>SOMME</td><td class="r">{{ fmt2(totalBrut) }}</td><td class="r">{{ fmt2(totalNet) }}</td><td class="r">{{ fmt2(total) }}</td><td class="r">{{ total > 0 ? '100,0' : '0' }}%</td><td></td><td></td><td></td></tr>
            </tbody>
          </table>
          <button class="btn ghost sm" @click="sieves.push({ taille: null, brut: null, net: null })">＋ Ajouter un tamis</button>
          <div class="gr-d">
            <div class="gr-dk"><span>D10</span><b>{{ dTxt(d10) }}</b></div>
            <div class="gr-dk"><span>D50 (médian)</span><b>{{ dTxt(d50) }}</b></div>
            <div class="gr-dk"><span>D90</span><b>{{ dTxt(d90) }}</b></div>
            <div class="gr-dk"><span>Span (D90−D10)/D50</span><b>{{ span != null ? span.toFixed(2) : '—' }}</b></div>
          </div>
        </div>

        <div class="gr-chartbox">
          <div class="gr-chart-t">Histogramme & courbes cumulatives (passant / refus)</div>
          <svg v-if="chart.bars.length" :viewBox="'0 0 ' + CW + ' ' + CH" class="gr-svg" preserveAspectRatio="xMidYMid meet">
            <line v-for="g in [0,25,50,75,100]" :key="'g'+g" :x1="ML" :x2="CW-MR" :y1="yPct(g)" :y2="yPct(g)" class="gr-grid" />
            <text v-for="g in [0,25,50,75,100]" :key="'gl'+g" :x="CW-MR+4" :y="yPct(g)+3" class="gr-axr">{{ g }}</text>
            <text v-for="g in [0,25,50,75,100]" :key="'ll'+g" :x="ML-6" :y="yPct(g)+3" class="gr-axl">{{ Math.round(g/100*chart.maxPct) }}</text>
            <rect v-for="(b, i) in chart.bars" :key="'b'+i" :x="b.x" :y="b.y" :width="b.w" :height="b.h" class="gr-bar" />
            <polyline :points="chart.poly" class="gr-line" />
            <circle v-for="(p, i) in chart.pts" :key="'p'+i" :cx="p.x" :cy="p.y" r="3" class="gr-dot" />
            <polyline :points="chart.polyRefus" class="gr-line2" />
            <circle v-for="(p, i) in chart.ptsRefus" :key="'pr'+i" :cx="p.x" :cy="p.y" r="3" class="gr-dot2" />
            <text v-for="(b, i) in chart.bars" :key="'x'+i" :x="b.x + b.w/2" :y="CH-MB+14" class="gr-xlab">{{ b.label }}</text>
            <text :x="ML-6" :y="MT-6" class="gr-cap gr-capl">% retenu</text>
            <text :x="CW-MR+4" :y="MT-6" class="gr-cap gr-capr">% cumulé</text>
            <text :x="(ML+CW-MR)/2" :y="CH-4" class="gr-cap" text-anchor="middle">Taille des particules (µm)</text>
          </svg>
          <p v-else class="gr-empty">Saisis les masses retenues par tamis pour tracer l'histogramme et la courbe cumulative.</p>
          <div class="gr-leg"><span class="lg lg-bar"></span> % retenu <span class="lg lg-line"></span> passant cumulé <span class="lg lg-line2"></span> refus cumulé (retenu cumulé)</div>
        </div>
      </div>
    </section>

    <!-- DENSITÉ & COMPRESSIBILITÉ -->
    <section class="card">
      <h2 class="card-title">Densité apparente / tassée — compressibilité</h2>
      <div class="gr-split">
        <div class="gr-dens" :class="{ 'gr-ro': verrou }">
          <label class="gr-f"><span>Masse de l'échantillon (g)</span><input v-model.number="masse" type="number" inputmode="decimal" @wheel="noWheel" min="0" step="any" /></label>
          <div class="gr-taps">
            <div class="gr-taps-h">Volumes (mL) — tassement</div>
            <div v-for="(t, i) in taps" :key="i" class="gr-tap">
              <input v-model="t.label" class="gr-tap-l" />
              <input v-model.number="t.v" type="number" inputmode="decimal" @wheel="noWheel" min="0" step="any" class="gr-tap-v" placeholder="mL" />
              <button v-if="taps.length > 2" class="gr-tap-x" @click="taps.splice(i, 1)" title="Retirer">✕</button>
            </div>
            <button class="btn ghost sm" @click="taps.push({ label: 'V' + (taps.length), v: null })">＋ Ajouter un palier</button>
            <p class="gr-hint">V0 = volume apparent (vrac). Le <b>dernier volume renseigné</b> sert de volume tassé final.</p>
          </div>
        </div>
        <div class="gr-dens-res">
          <div class="gr-rk"><span>Densité apparente (vrac)</span><b>{{ densApp != null ? densApp.toFixed(3) : '—' }}</b><em>g/mL</em></div>
          <div class="gr-rk"><span>Densité tassée</span><b>{{ densTass != null ? densTass.toFixed(3) : '—' }}</b><em>g/mL</em></div>
          <div class="gr-rk"><span>Indice de Hausner</span><b>{{ hausner != null ? hausner.toFixed(3) : '—' }}</b><em>V0 / V tassé</em></div>
          <div class="gr-rk"><span>Indice de compressibilité (Carr)</span><b>{{ carr != null ? carr.toFixed(1) + ' %' : '—' }}</b></div>
          <div class="gr-flow" :style="{ borderColor: flow.c, color: flow.c }"><span>Écoulement</span><strong>{{ flow.t }}</strong></div>
        </div>
      </div>
    </section>

    <!-- INTERPRÉTATION DES RÉSULTATS -->
    <section class="card" v-if="interpretation.length">
      <h2 class="card-title">Interprétation des résultats</h2>
      <p v-if="conclusion" class="gr-concl">{{ conclusion }}</p>
      <ul class="gr-interp">
        <li v-for="(it, i) in interpretation" :key="'it' + i" :style="{ borderColor: NIV[it.level] }">
          <span class="gr-interp-dot" :style="{ background: NIV[it.level] }"></span>
          <div><b>{{ it.titre }}</b><span>{{ it.texte }}</span></div>
        </li>
      </ul>
      <p class="gr-interp-foot">Interprétation indicative générée à partir des résultats calculés (D50, span, taux de fines, indices de Carr / Hausner). Elle ne remplace pas l'évaluation du pharmacien / responsable qualité.</p>
    </section>

    <!-- COMPARAISON ENTRE LOTS -->
    <section class="card">
      <h2 class="card-title">Comparaison entre lots</h2>
      <p class="gr-cmp-help">Recherche un lot pour l'ajouter ; la liste n'affiche ensuite que les lots sélectionnés. Coche au moins deux lots pour superposer leurs courbes et comparer les indices.</p>
      <div class="gr-cmp-search">
        <input v-model="rechercheCompar" class="gr-lbl" placeholder="🔍 Rechercher un lot à comparer (N° lot, produit, libellé)…" />
        <button v-if="rechercheCompar" class="gr-cmp-clear" @click="rechercheCompar = ''" title="Effacer">✕</button>
        <span v-if="comparo.length" class="gr-cmp-count">{{ comparo.length }} sélectionné(s)</span>
      </div>
      <div class="gr-cmp-pick">
        <label v-for="h in historiqueFiltre" :key="h.id" class="gr-cmp-item" :class="{ on: comparo.includes(String(h.id)) }">
          <input type="checkbox" :value="String(h.id)" v-model="comparo" @change="majComparaison" />
          <span>{{ h.numero_lot || 'sans lot' }} · {{ frDate(h.date_analyse) }} · {{ h.libelle || prodNom(h.produit_id) || '—' }}</span>
          <button class="gr-cmp-del" @click.stop.prevent="supprimerAnalyse(h)" title="Supprimer cette analyse">🗑</button>
        </label>
        <p v-if="!historique.length" class="gr-empty" style="padding:14px 4px">Aucune analyse enregistrée pour l'instant — enregistre des analyses pour pouvoir les comparer.</p>
        <p v-else-if="!historiqueFiltre.length && rechercheCompar" class="gr-empty" style="padding:14px 4px">Aucun lot ne correspond à « {{ rechercheCompar }} ».</p>
        <p v-else-if="!historiqueFiltre.length" class="gr-empty" style="padding:14px 4px">🔍 Recherche un lot ci-dessus pour l'ajouter à la comparaison.</p>
      </div>

      <template v-if="comparData.lots.length">
        <div class="gr-cmp-exp"><button class="btn ghost" @click="exporterComparaisonPDF">🖨 Export PDF de la comparaison</button></div>
        <div class="gr-chartbox">
          <div class="gr-chart-t">Répartition des grains + courbes cumulatives — passant (trait plein) / refus (pointillé)</div>
          <svg :viewBox="'0 0 ' + CW + ' ' + CH" class="gr-svg" preserveAspectRatio="xMidYMid meet">
            <line v-for="g in [0,25,50,75,100]" :key="'kg'+g" :x1="ML" :x2="CW-MR" :y1="yPct(g)" :y2="yPct(g)" class="gr-grid" />
            <text v-for="g in [0,25,50,75,100]" :key="'kgl'+g" :x="ML-6" :y="yPct(g)+3" class="gr-axl">{{ Math.round(g / 100 * comparChartCombo.maxPct) }}</text>
            <text v-for="g in [0,25,50,75,100]" :key="'kgr'+g" :x="CW-MR+5" :y="yPct(g)+3" class="gr-axl" style="text-anchor:start">{{ g }}</text>
            <rect v-for="(b, bi) in comparChartCombo.bars" :key="'kb'+bi" :x="b.x" :y="b.y" :width="b.w" :height="b.h" :style="{ fill: b.color }" opacity="0.4" />
            <template v-for="(s, si) in comparChartCombo.series" :key="'ks'+si">
              <polyline :points="s.poly" :style="{ stroke: s.color }" class="gr-cmp-line" />
              <polyline :points="s.polyRefus" :style="{ stroke: s.color }" class="gr-cmp-line gr-cmp-line-r" />
              <circle v-for="(p, pi) in s.pts" :key="'kp'+si+'-'+pi" :cx="p.x" :cy="p.y" r="2.4" :style="{ fill: s.color }" />
            </template>
            <text v-for="(l, li) in comparChartCombo.labels" :key="'kx'+li" :x="l.x" :y="CH-MB+14" class="gr-xlab">{{ l.v }}</text>
            <text :x="ML-6" :y="MT-6" class="gr-cap gr-capl">% retenu</text>
            <text :x="CW-MR+5" :y="MT-6" class="gr-cap" style="text-anchor:start">% cumulé</text>
            <text :x="(ML+CW-MR)/2" :y="CH-4" class="gr-cap" text-anchor="middle">Taille des particules (µm)</text>
          </svg>
          <div class="gr-cmp-leg">
            <span v-for="(s, si) in comparChartCombo.series" :key="'klg'+si" class="gr-cmp-lg"><i :style="{ background: s.color }"></i>{{ s.label }}</span>
            <span class="gr-cmp-lg gr-cmp-style"><i class="gr-lg-solid"></i>passant cumulé</span>
            <span class="gr-cmp-lg gr-cmp-style"><i class="gr-lg-dash"></i>refus cumulé</span>
            <span class="gr-cmp-lg"><i class="gr-lg-sq"></i>% retenu (barres)</span>
          </div>
        </div>

        <div class="gr-tblbox gr-cmp-tblbox">
          <table class="gr-tbl gr-cmp-tbl">
            <thead><tr><th>Lot</th><th class="r">D10</th><th class="r">D50</th><th class="r">D90</th><th class="r">Span</th><th class="r">D. app.</th><th class="r">D. tassée</th><th class="r">Hausner</th><th class="r">Carr</th><th>Écoulement</th></tr></thead>
            <tbody>
              <tr v-for="(L, i) in comparTable" :key="'ct'+i">
                <td><span class="gr-cmp-dot" :style="{ background: L.color }"></span>{{ L.label }}</td>
                <td class="r">{{ dTxt(L.d10) }}</td>
                <td class="r">{{ dTxt(L.d50) }}</td>
                <td class="r">{{ dTxt(L.d90) }}</td>
                <td class="r">{{ L.span != null ? L.span.toFixed(2) : '—' }}</td>
                <td class="r">{{ L.densApp != null ? L.densApp.toFixed(3) : '—' }}</td>
                <td class="r">{{ L.densTass != null ? L.densTass.toFixed(3) : '—' }}</td>
                <td class="r">{{ L.hausner != null ? L.hausner.toFixed(3) : '—' }}</td>
                <td class="r">{{ L.carr != null ? L.carr.toFixed(1) + ' %' : '—' }}</td>
                <td :style="{ color: L.flow.c, fontWeight: 700 }">{{ L.flow.t }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="interpCompar.items.length" class="gr-cmp-interp">
          <div class="gr-chart-t" style="margin-top:6px">Interprétation de la comparaison</div>
          <p v-if="interpCompar.concl" class="gr-concl">{{ interpCompar.concl }}</p>
          <ul class="gr-interp">
            <li v-for="(it, i) in interpCompar.items" :key="'ci' + i" :style="{ borderColor: NIV[it.level] }">
              <span class="gr-interp-dot" :style="{ background: NIV[it.level] }"></span>
              <div><b>{{ it.titre }}</b><span>{{ it.texte }}</span></div>
            </li>
          </ul>
          <p class="gr-interp-foot">Lecture indicative générée à partir des D10/D50/D90, span, densités et indices de Carr / Hausner des lots sélectionnés. Elle ne remplace pas l'évaluation du responsable qualité.</p>
        </div>
      </template>
    </section>

    <!-- Bulle de notification : analyse chargée modifiée -->
    <div v-if="modifieChargee" class="gr-bubble">
      <span class="gr-bubble-t">⚠ Analyse {{ analyseChargeeLot || 'chargée' }} modifiée — non enregistrée</span>
      <button class="gr-bubble-b annul" @click="annulerModifs">↺ Annuler les modifications</button>
      <button class="gr-bubble-b save" @click="enregistrer">💾 Enregistrer</button>
    </div>

    <!-- Choix d'enregistrement d'une analyse chargée modifiée -->
    <div v-if="demandeSave" class="gr-ov" @click.self="demandeSave = false">
      <div class="gr-dlg">
        <h3>Enregistrer les modifications</h3>
        <p>L'analyse <b>{{ analyseChargeeLot || 'chargée' }}</b> a été modifiée. Que veux-tu faire ?</p>
        <div class="gr-dlg-act">
          <button class="btn" @click="doSave('overwrite')">Écraser l'original</button>
          <button class="btn ghost" @click="doSave('new')">＋ Créer une nouvelle analyse</button>
          <button class="btn ghost" @click="demandeSave = false">Annuler</button>
        </div>
      </div>
    </div>

    <!-- Import Excel / CSV -->
    <div v-if="importGOuvert" class="gr-ov" @click.self="fermerImportG">
      <div class="gr-dlg gr-import-modal">
        <h3>⬆ Importer le tamisage (Excel / CSV)</h3>
        <div class="gr-import-drop" @click="choisirFichierG">
          <div class="ic">📄</div>
          <div class="t">{{ importGNom || 'Choisir un fichier .xlsx, .xls ou .csv' }}</div>
          <div class="s">1re ligne = en-têtes · colonnes : Tamis (µm), Brut (g), Net (g)</div>
        </div>
        <div class="gr-import-tools">
          <button class="btn ghost sm" @click="telechargerModeleG">↧ Modèle CSV</button>
          <span class="gr-import-hint">Une seule colonne de masse retenue ? nomme-la <b>Net</b> ou <b>Refus</b>.</span>
        </div>
        <p v-if="importGChargement" class="muted" style="margin:6px 0">Lecture du fichier…</p>
        <div v-if="importGLignes.length" class="gr-import-prev">
          <table class="gr-tbl">
            <thead><tr><th>Tamis (µm)</th><th class="r">Brut (g)</th><th class="r">Net (g)</th></tr></thead>
            <tbody>
              <tr v-for="(l, i) in importGLignes.slice(0, 7)" :key="i">
                <td>{{ l.taille }}</td><td class="r">{{ l.brut == null ? '—' : l.brut }}</td><td class="r">{{ l.net == null ? '—' : l.net }}</td>
              </tr>
            </tbody>
          </table>
          <div v-if="importGLignes.length > 7" class="gr-import-more">+ {{ importGLignes.length - 7 }} autres tamis</div>
          <div v-if="importGMasse != null" class="gr-import-masse">Masse échantillon détectée : <b>{{ importGMasse }} g</b></div>
        </div>
        <div class="gr-dlg-act">
          <button class="btn" @click="appliquerImportG" :disabled="!importGLignes.length">Remplir le tableau ({{ importGLignes.length }})</button>
          <button class="btn ghost" @click="fermerImportG">Annuler</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import PageHeader from '../components/PageHeader.vue'
import { supabase } from '../supabase'
import { LOGO_HTML } from '../logo'

const CW = 720, CH = 300, ML = 46, MR = 46, MT = 20, MB = 40
const plotW = CW - ML - MR, plotH = CH - MT - MB

const lotLabel = ref('')
const sieves = reactive([
  { taille: 0, brut: null, net: null }, { taille: 50, brut: null, net: null }, { taille: 63, brut: null, net: null },
  { taille: 90, brut: null, net: null }, { taille: 125, brut: null, net: null }, { taille: 180, brut: null, net: null },
  { taille: 250, brut: null, net: null }, { taille: 355, brut: null, net: null }, { taille: 500, brut: null, net: null }, { taille: 710, brut: null, net: null }
])
const masse = ref(null)
const taps = reactive([{ label: 'V0', v: null }, { label: 'V10', v: null }, { label: 'V500', v: null }, { label: 'V1250', v: null }, { label: 'V2500', v: null }])

function reset() {
  lotLabel.value = ''; masse.value = null
  numeroLot.value = ''; produitSel.value = ''; rechercheProduit.value = ''; histSel.value = ''
  erreur.value = ''; message.value = ''
  for (const s of sieves) { s.brut = null; s.net = null }
  for (const t of taps) t.v = null
  analyseChargeeId.value = null; analyseChargeeLot.value = ''; verrou.value = false; snapCharge.value = ''; demandeSave.value = false
}

// Empêche la molette de la souris de modifier une valeur saisie au survol du champ (changement accidentel)
function noWheel(e) { if (document.activeElement === e.target) { e.preventDefault(); e.target.blur() } }

// ---------- Import Excel / CSV (remplit le tableau des tamis) ----------
const importGOuvert = ref(false)
const importGLignes = ref([])     // [{ taille, brut, net }]
const importGMasse = ref(null)
const importGNom = ref('')
const importGChargement = ref(false)
const fichierInputG = ref(null)

function normG(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[._\-()]+/g, ' ').replace(/\s+/g, ' ').trim() }
const COLS_G = [
  ['taille', ['taille', 'tamis', 'ouverture', 'maille', 'um', 'µm', 'microns', 'diametre', 'mesh']],
  ['brut', ['brut', 'masse brute', 'poids brut', 'tare net', 'brut g']],
  ['net', ['net', 'masse nette', 'tare', 'poids net', 'net g']],
  ['retenu', ['retenu', 'refus', 'masse retenue', 'retenue', 'retained']],
  ['masse', ['masse echantillon', 'masse totale', 'prise d essai', 'echantillon']],
]
function mapCleG(entete) { const n = normG(entete); for (const [champ, alias] of COLS_G) { if (alias.some(a => normG(a) === n)) return champ } return null }
const numG = (v) => { if (v == null || v === '') return null; const n = parseFloat(String(v).replace(',', '.').replace(/[^\d.\-]/g, '')); return isNaN(n) ? null : n }

let XLSXg = null
async function ensureXLSXg() {
  if (XLSXg) return XLSXg
  await new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/package/dist/xlsx.full.min.js'; sc.onload = res; sc.onerror = () => rej(new Error('Chargement de la librairie Excel impossible (vérifie la connexion).')); document.head.appendChild(sc) })
  XLSXg = window.XLSX; return XLSXg
}

function ouvrirImportG() { importGOuvert.value = true; importGLignes.value = []; importGMasse.value = null; importGNom.value = ''; erreur.value = ''; if (fichierInputG.value) fichierInputG.value.value = '' }
function fermerImportG() { importGOuvert.value = false }
function choisirFichierG() { if (fichierInputG.value) fichierInputG.value.click() }

async function onFichierG(e) {
  const f = e.target.files && e.target.files[0]; if (!f) return
  importGNom.value = f.name; importGChargement.value = true; erreur.value = ''
  try {
    const XLSX = await ensureXLSXg()
    const buf = await f.arrayBuffer()
    const wb = XLSX.read(buf, { type: 'array' })
    const ws = wb.Sheets[wb.SheetNames[0]]
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false, raw: true })
    if (!rows.length) { erreur.value = 'Fichier vide.'; importGChargement.value = false; return }
    const entetes = (rows[0] || []).map(mapCleG)
    if (!entetes.includes('taille')) { erreur.value = 'Colonne « Tamis (µm) » introuvable dans la 1re ligne. Utilise le modèle.'; importGChargement.value = false; return }
    const lignes = []; let masseEch = null
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i]; if (!r || !r.length) continue
      const o = {}
      for (let c = 0; c < entetes.length; c++) if (entetes[c]) o[entetes[c]] = r[c]
      if (o.masse != null && masseEch == null) masseEch = numG(o.masse)
      const taille = numG(o.taille)
      if (taille == null) continue
      let brut = numG(o.brut), net = numG(o.net)
      const retenu = numG(o.retenu)
      if (brut == null && retenu != null) { brut = retenu; net = net == null ? 0 : net }  // une seule colonne de masse retenue
      lignes.push({ taille, brut: brut == null ? null : brut, net: net == null ? null : net })
    }
    lignes.sort((a, b) => a.taille - b.taille)
    importGLignes.value = lignes; importGMasse.value = masseEch
    if (!lignes.length) erreur.value = 'Aucune ligne de tamis valide.'
  } catch (ex) { erreur.value = (ex && ex.message) || String(ex) }
  importGChargement.value = false
}

function appliquerImportG() {
  if (!importGLignes.value.length) return
  sieves.splice(0, sieves.length)
  for (const l of importGLignes.value) sieves.push({ taille: l.taille, brut: l.brut, net: l.net })
  if (importGMasse.value != null) masse.value = importGMasse.value
  // nouvelle saisie : on repart d'une analyse non enregistrée (pas de verrou)
  analyseChargeeId.value = null; analyseChargeeLot.value = ''; verrou.value = false; snapCharge.value = ''; demandeSave.value = false
  message.value = importGLignes.value.length + ' tamis importés depuis ' + (importGNom.value || 'le fichier')
  importGOuvert.value = false
}

function telechargerModeleG() {
  const cols = ['Tamis (µm)', 'Brut (g)', 'Net (g)', 'Masse échantillon (g)']
  const ex = [['0', '', '', '50'], ['50', '2.30', '0.00', ''], ['125', '5.10', '0.00', ''], ['250', '12.40', '0.00', ''], ['500', '8.20', '0.00', '']]
  const esc = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'
  const lignes = [cols.map(esc).join(';'), ...ex.map(r => r.map(esc).join(';'))]
  const blob = new Blob(['﻿' + lignes.join('\n')], { type: 'text/csv;charset=utf-8;' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'modele_granulometrie.csv'; a.click()
}

// ---- Granulométrie ----
const retenuG = (r) => (Number(r.brut) || 0) - (Number(r.net) || 0)
const total = computed(() => sieves.reduce((s, r) => s + retenuG(r), 0))
const totalBrut = computed(() => sieves.reduce((s, r) => s + (Number(r.brut) || 0), 0))
const totalNet = computed(() => sieves.reduce((s, r) => s + (Number(r.net) || 0), 0))
function retenuTxt(r) { const hb = !(r.brut === '' || r.brut == null), hn = !(r.net === '' || r.net == null); return (hb || hn) ? fmt2(retenuG(r)) : '—' }
function pctOf(r) { const t = total.value; return t > 0 ? retenuG(r) / t * 100 : 0 }
function refusCumOf(r) { const t = total.value; if (!(t > 0)) return 0; let s = 0; const d = Number(r.taille) || 0; for (const x of sieves) if ((Number(x.taille) || 0) >= d) s += retenuG(x); return s / t * 100 }
function passantCumOf(r) { return 100 - refusCumOf(r) }
const pct1 = (v) => (total.value > 0 ? v.toFixed(1).replace('.', ',') + '%' : '—')
const fmt2 = (v) => (Number(v) || 0).toFixed(2).replace('.', ',')

const sortedRows = computed(() => sieves.map(s => ({ taille: Number(s.taille) || 0, pass: passantCumOf(s), pct: pctOf(s) })).sort((a, b) => a.taille - b.taille))
function dValue(p) {
  if (!(total.value > 0)) return null
  const pts = sortedRows.value
  if (!pts.length) return null
  if (p <= pts[0].pass) return pts[0].taille
  for (let i = 1; i < pts.length; i++) { if (pts[i].pass >= p) { const a = pts[i - 1], b = pts[i]; if (b.pass === a.pass) return b.taille; return a.taille + (b.taille - a.taille) * (p - a.pass) / (b.pass - a.pass) } }
  return pts[pts.length - 1].taille
}
const d10 = computed(() => dValue(10)), d50 = computed(() => dValue(50)), d90 = computed(() => dValue(90))
const span = computed(() => (d10.value != null && d50.value && d90.value && d50.value > 0) ? (d90.value - d10.value) / d50.value : null)
const dTxt = (v) => v == null ? '—' : (Math.round(v) + ' µm')

const yPct = (p) => MT + plotH - (p / 100) * plotH
const chart = computed(() => {
  const rows = sortedRows.value; const n = rows.length
  if (!n || !(total.value > 0)) return { bars: [], pts: [], poly: '', ptsRefus: [], polyRefus: '', maxPct: 1 }
  const maxPct = Math.max(1, ...rows.map(r => r.pct))
  const bw = plotW / n
  const bars = rows.map((r, i) => { const h = (r.pct / maxPct) * plotH; return { x: ML + i * bw + bw * 0.2, w: bw * 0.6, y: MT + plotH - h, h, label: r.taille, pct: r.pct } })
  const pts = rows.map((r, i) => ({ x: ML + i * bw + bw * 0.5, y: MT + plotH - (r.pass / 100) * plotH, p: r.pass }))
  const poly = pts.map(p => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ')
  const ptsRefus = rows.map((r, i) => ({ x: ML + i * bw + bw * 0.5, y: MT + plotH - ((100 - r.pass) / 100) * plotH, p: 100 - r.pass }))
  const polyRefus = ptsRefus.map(p => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ')
  return { bars, pts, poly, ptsRefus, polyRefus, maxPct }
})

// ---- Densité & compressibilité ----
const v0 = computed(() => Number(taps[0] && taps[0].v) || 0)
const vTasse = computed(() => { for (let i = taps.length - 1; i >= 0; i--) { const v = Number(taps[i].v); if (v > 0) return v } return 0 })
const densApp = computed(() => (masse.value > 0 && v0.value > 0) ? masse.value / v0.value : null)
const densTass = computed(() => (masse.value > 0 && vTasse.value > 0) ? masse.value / vTasse.value : null)
const hausner = computed(() => (densApp.value && densTass.value) ? densTass.value / densApp.value : null)
const carr = computed(() => (densApp.value && densTass.value) ? (densTass.value - densApp.value) / densTass.value * 100 : null)
const flow = computed(() => {
  const c = carr.value
  if (c == null) return { t: '—', c: '#94a3b8' }
  if (c <= 10) return { t: 'Excellent', c: '#16a34a' }
  if (c <= 15) return { t: 'Bon', c: '#16a34a' }
  if (c <= 20) return { t: 'Assez bon', c: '#65a30d' }
  if (c <= 25) return { t: 'Passable', c: '#ca8a04' }
  if (c <= 31) return { t: 'Médiocre', c: '#ea580c' }
  if (c <= 37) return { t: 'Très médiocre', c: '#dc2626' }
  return { t: 'Très mauvais', c: '#b91c1c' }
})

// ---- Interprétation automatique des résultats ----
const NIV = { ok: '#16a34a', info: '#0891b2', warn: '#ca8a04', bad: '#dc2626' }
const passantAt = (um) => {
  if (!(total.value > 0)) return null
  const pts = sortedRows.value
  if (!pts.length) return null
  if (um <= pts[0].taille) return pts[0].pass
  for (let i = 1; i < pts.length; i++) { if (pts[i].taille >= um) { const a = pts[i - 1], b = pts[i]; if (b.taille === a.taille) return b.pass; return a.pass + (b.pass - a.pass) * (um - a.taille) / (b.taille - a.taille) } }
  return pts[pts.length - 1].pass
}
const interpretation = computed(() => {
  const items = []
  const hasG = total.value > 0 && d50.value != null
  const d = d50.value, sp = span.value, fines = passantAt(50)
  if (hasG) {
    let t, lvl
    if (d < 50) { t = `Poudre très fine (D50 ${Math.round(d)} µm) — cohésive, écoulement souvent difficile et poussiérage possible.`; lvl = 'warn' }
    else if (d < 150) { t = `Poudre fine (D50 ${Math.round(d)} µm) — convient à la plupart des mélanges ; surveiller l'écoulement.`; lvl = 'info' }
    else if (d < 300) { t = `Granulométrie moyenne (D50 ${Math.round(d)} µm) — bon compromis entre écoulement et compressibilité.`; lvl = 'ok' }
    else if (d < 500) { t = `Granulométrie grossière (D50 ${Math.round(d)} µm) — écoulement aisé, mais risque de ségrégation avec les fines.`; lvl = 'info' }
    else { t = `Granulométrie très grossière (D50 ${Math.round(d)} µm) — écoulement aisé mais risque de ségrégation et d'uniformité de teneur.`; lvl = 'warn' }
    items.push({ level: lvl, titre: 'Taille des particules', texte: t })
  }
  if (hasG && sp != null) {
    let t, lvl
    if (sp < 1) { t = `Distribution serrée (span ${sp.toFixed(2)}) — population homogène, faible risque de ségrégation.`; lvl = 'ok' }
    else if (sp <= 2) { t = `Distribution modérée (span ${sp.toFixed(2)}) — étalement granulométrique acceptable.`; lvl = 'info' }
    else { t = `Distribution large (span ${sp.toFixed(2)}) — population hétérogène, risque de ségrégation et de variabilité.`; lvl = 'warn' }
    items.push({ level: lvl, titre: 'Largeur de distribution', texte: t })
  }
  if (hasG && fines != null) {
    let t, lvl
    if (fines > 30) { t = `Forte proportion de fines (${fines.toFixed(0)} % < 50 µm) — écoulement et uniformité de remplissage à surveiller, poussiérage.`; lvl = 'warn' }
    else if (fines >= 10) { t = `Proportion modérée de fines (${fines.toFixed(0)} % < 50 µm) — acceptable.`; lvl = 'info' }
    else { t = `Faible proportion de fines (${fines.toFixed(0)} % < 50 µm) — favorable à l'écoulement.`; lvl = 'ok' }
    items.push({ level: lvl, titre: 'Taux de fines', texte: t })
  }
  if (carr.value != null) {
    const cr = carr.value, hs = hausner.value
    let lvl
    if (cr <= 15) lvl = 'ok'; else if (cr <= 20) lvl = 'info'; else if (cr <= 25) lvl = 'warn'; else lvl = 'bad'
    items.push({ level: lvl, titre: 'Aptitude à l\'écoulement', texte: `Indice de Carr ${cr.toFixed(1)} % · Hausner ${hs != null ? hs.toFixed(2) : '—'} → écoulement ${flow.value.t.toLowerCase()}.` })
  }
  if (densApp.value != null || densTass.value != null) {
    items.push({ level: 'info', titre: 'Densité', texte: `Apparente ${densApp.value != null ? densApp.value.toFixed(3) + ' g/mL' : '—'} · tassée ${densTass.value != null ? densTass.value.toFixed(3) + ' g/mL' : '—'}.` })
  }
  return items
})
const conclusion = computed(() => {
  if (!(total.value > 0) && carr.value == null) return ''
  const parts = []
  const d = d50.value, sp = span.value, cr = carr.value
  if (d != null) parts.push(d < 150 ? 'poudre fine' : (d < 300 ? 'granulométrie moyenne' : 'granulométrie grossière'))
  if (sp != null) parts.push(sp < 1 ? 'distribution homogène' : (sp <= 2 ? 'distribution modérée' : 'distribution large'))
  if (cr != null) parts.push('écoulement ' + flow.value.t.toLowerCase())
  let apt = ''
  if (cr != null) {
    const ecOk = cr <= 20, homog = sp == null || sp <= 2
    if (ecOk && homog) apt = ' → lot adapté à une mise en forme (compression / remplissage) dans de bonnes conditions.'
    else if (!ecOk) apt = ' → écoulement limitant : envisager un lubrifiant/glissant ou une granulation avant mise en forme.'
    else apt = ' → hétérogénéité : risque de ségrégation, homogénéiser et contrôler l\'uniformité de teneur.'
  }
  return parts.join(', ') + apt
})

// ======================================================================
//  Enregistrement par lot · historique · report PQR · export PDF
// ======================================================================
const erreur = ref(''), message = ref('')
const produits = ref([]), produitSel = ref(''), rechercheProduit = ref('')
const numeroLot = ref(''), dateAnalyse = ref(new Date().toISOString().slice(0, 10))
const historique = ref([]), histSel = ref('')

// --- Protection d'une analyse chargée : lecture seule + bulle de modification ---
const analyseChargeeId = ref(null)   // id de l'analyse chargée (null = analyse neuve)
const analyseChargeeLot = ref('')
const verrou = ref(false)            // true = lecture seule
const snapCharge = ref('')           // empreinte de l'état au chargement / dernier enregistrement
const demandeSave = ref(false)       // modal « écraser / nouvelle »
const etatCourant = computed(() => JSON.stringify({
  p: produitSel.value, l: numeroLot.value, lb: lotLabel.value, d: dateAnalyse.value, m: masse.value,
  s: sieves.map(s => [s.taille, s.brut, s.net]), t: taps.map(t => [t.label, t.v])
}))
const modifieChargee = computed(() => analyseChargeeId.value != null && !verrou.value && etatCourant.value !== snapCharge.value)
function snapshotCharge() { snapCharge.value = etatCourant.value }
function deverrouiller() { verrou.value = false }
async function annulerModifs() { if (analyseChargeeId.value != null) await chargerAnalyse(analyseChargeeId.value) }

const tableAbsente = (m) => /relation|does not exist|schema cache|could not find the table|pgrst205/i.test(m || '')
const normP = (t) => (t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
const produitsFiltres = computed(() => {
  const q = normP(rechercheProduit.value).trim()
  if (!q) return produits.value
  return produits.value.filter(p => normP((p.code_pf || '') + ' ' + (p.designation || '')).includes(q))
})
function prodNom(id) { const p = produits.value.find(x => x.id === id); return p ? p.code_pf : '' }
function prodLabel(id) { const p = produits.value.find(x => x.id === id); return p ? (p.code_pf + ' — ' + p.designation) : '' }
function prodDesig(id) { const p = produits.value.find(x => x.id === id); return p ? p.designation : '' }
function histLabel(h) {
  const parts = [h.numero_lot || 'sans lot', frDate(h.date_analyse)]
  const pl = prodLabel(h.produit_id); if (pl) parts.push(pl)
  if (h.libelle) parts.push(h.libelle)
  return parts.join(' · ')
}
// Combobox « Charger une analyse » (recherche + désignation produit)
const rechercheCharger = ref(''), chargerOuvert = ref(false)
const historiqueCharger = computed(() => {
  const q = normP(rechercheCharger.value).trim()
  if (!q) return historique.value
  return historique.value.filter(h => normP((h.numero_lot || '') + ' ' + (h.libelle || '') + ' ' + prodLabel(h.produit_id)).includes(q))
})
function selectCharger(h) { chargerAnalyse(String(h.id)); rechercheCharger.value = ''; chargerOuvert.value = false }
function frDate(d) { if (!d) return '—'; const x = new Date(d); return isNaN(x) ? d : x.toLocaleDateString('fr-FR') }

onMounted(async () => {
  const rp = await supabase.from('produits').select('id, code_pf, designation').order('code_pf')
  if (!rp.error) produits.value = rp.data || []
  await chargerHistorique()
})

async function chargerHistorique() {
  const r = await supabase.from('granulo_analyses')
    .select('id, produit_id, numero_lot, libelle, date_analyse')
    .eq('actif', true).order('id', { ascending: false }).limit(100)
  if (!r.error) historique.value = r.data || []
}

async function enregistrer() {
  // Analyse chargée ET modifiée → demander : écraser l'original ou créer une nouvelle
  if (analyseChargeeId.value != null && modifieChargee.value) { demandeSave.value = true; return }
  await doSave('auto')
}

async function doSave(mode) {
  demandeSave.value = false
  erreur.value = ''; message.value = ''
  const payload = {
    produit_id: produitSel.value ? Number(produitSel.value) : null,
    numero_lot: (numeroLot.value || '').trim() || null,
    libelle: lotLabel.value || null,
    date_analyse: dateAnalyse.value || null,
    masse: (masse.value === '' || masse.value == null) ? null : Number(masse.value),
    tamis: sieves.map(s => ({ taille: Number(s.taille) || 0, brut: (s.brut === '' || s.brut == null) ? null : Number(s.brut), net: (s.net === '' || s.net == null) ? null : Number(s.net) })),
    taps: taps.map(t => ({ label: t.label, v: (t.v === '' || t.v == null) ? null : Number(t.v) })),
    d10: d10.value, d50: d50.value, d90: d90.value,
    dens_app: densApp.value, dens_tass: densTass.value, hausner: hausner.value, carr: carr.value
  }
  let savedId = null
  if (mode === 'overwrite' && analyseChargeeId.value != null) {
    const r = await supabase.from('granulo_analyses').update(payload).eq('id', analyseChargeeId.value)
    if (r.error) { erreur.value = r.error.message; return }
    savedId = analyseChargeeId.value
    message.value = 'Analyse écrasée' + (numeroLot.value ? ' (lot ' + numeroLot.value + ')' : '') + '.'
  } else if (mode === 'new') {
    const r = await supabase.from('granulo_analyses').insert(payload).select('id').single()
    if (r.error) { erreur.value = tableAbsente(r.error.message) ? 'Table absente — exécute la migration 008_granulometrie.sql dans Supabase.' : r.error.message; return }
    savedId = r.data.id
    message.value = 'Nouvelle analyse créée' + (numeroLot.value ? ' (lot ' + numeroLot.value + ')' : '') + '.'
  } else {
    // auto (analyse neuve) : anti-doublon update-or-insert
    let cibleId = null
    if (payload.numero_lot) {
      const rc = await supabase.from('granulo_analyses').select('id, libelle, produit_id').eq('actif', true).eq('numero_lot', payload.numero_lot)
      if (rc.error) { erreur.value = tableAbsente(rc.error.message) ? 'Table absente — exécute la migration 008_granulometrie.sql dans Supabase.' : rc.error.message; return }
      const m = (rc.data || []).find(a => (a.libelle || '') === (payload.libelle || '') && (a.produit_id || null) === (payload.produit_id || null))
      if (m) cibleId = m.id
    }
    if (cibleId) {
      const r = await supabase.from('granulo_analyses').update(payload).eq('id', cibleId)
      if (r.error) { erreur.value = r.error.message; return }
      savedId = cibleId
      message.value = 'Analyse mise à jour' + (numeroLot.value ? ' (lot ' + numeroLot.value + ')' : '') + ' — aucun doublon créé.'
    } else {
      const r = await supabase.from('granulo_analyses').insert(payload).select('id').single()
      if (r.error) { erreur.value = tableAbsente(r.error.message) ? 'Table absente — exécute la migration 008_granulometrie.sql dans Supabase.' : r.error.message; return }
      savedId = r.data.id
      message.value = 'Analyse enregistrée' + (numeroLot.value ? ' (lot ' + numeroLot.value + ')' : '') + '.'
    }
  }
  // Après enregistrement : l'analyse devient « chargée », re-verrouillée et propre
  analyseChargeeId.value = savedId
  analyseChargeeLot.value = payload.numero_lot || ''
  verrou.value = true
  snapshotCharge()
  histSel.value = ''
  await chargerHistorique()
}

async function chargerAnalyse(id) {
  if (!id) return
  erreur.value = ''; message.value = ''
  const r = await supabase.from('granulo_analyses').select('*').eq('id', Number(id)).single()
  if (r.error) { erreur.value = r.error.message; return }
  const a = r.data
  produitSel.value = a.produit_id ? String(a.produit_id) : ''
  numeroLot.value = a.numero_lot || ''
  lotLabel.value = a.libelle || ''
  dateAnalyse.value = a.date_analyse || ''
  masse.value = (a.masse == null) ? null : Number(a.masse)
  if (Array.isArray(a.tamis) && a.tamis.length) sieves.splice(0, sieves.length, ...a.tamis.map(s => {
    const hasBN = (s.brut != null) || (s.net != null)
    return hasBN
      ? { taille: s.taille, brut: (s.brut != null ? s.brut : null), net: (s.net != null ? s.net : null) }
      : { taille: s.taille, brut: (s.retenu != null ? s.retenu : null), net: null }
  }))
  if (Array.isArray(a.taps) && a.taps.length) taps.splice(0, taps.length, ...a.taps.map(t => ({ label: t.label, v: t.v })))
  message.value = 'Analyse du lot ' + (a.numero_lot || '—') + ' chargée (lecture seule).'
  analyseChargeeId.value = a.id
  analyseChargeeLot.value = a.numero_lot || ''
  verrou.value = true
  snapshotCharge()
}

async function reporterPQR() {
  erreur.value = ''; message.value = ''
  const lot = (numeroLot.value || '').trim()
  if (!lot) { erreur.value = 'Renseigne le N° de lot pour reporter la mesure vers PQR.'; return }
  if (d50.value == null && densTass.value == null) { erreur.value = 'Aucune valeur à reporter : saisis les refus par tamis et/ou la densité.'; return }
  const rp = await supabase.from('pqr_parametres').select('id, nom, phase').eq('actif', true)
  if (rp.error) { erreur.value = tableAbsente(rp.error.message) ? 'Référentiel PQR indisponible (migrations PQR non exécutées).' : rp.error.message; return }
  const pGran = (rp.data || []).find(p => normP(p.nom).includes('granulometr'))
  const pDens = (rp.data || []).find(p => normP(p.nom).startsWith('densite'))
  if (!pGran && !pDens) { erreur.value = 'Paramètres « Granulométrie » / « Densité » absents du référentiel PQR — ajoute-les dans Paramètres critiques.'; return }
  const ro = await supabase.from('ordres_fabrication').select('id, produit_id, numero_lot').eq('numero_lot', lot).limit(1)
  if (ro.error) { erreur.value = ro.error.message; return }
  const of = (ro.data || [])[0]
  if (!of) { erreur.value = 'Aucun OF trouvé pour le lot ' + lot + ' — la mesure PQR doit être rattachée à un ordre de fabrication.'; return }
  const dmes = dateAnalyse.value || new Date().toISOString().slice(0, 10)
  const mk = (p, val) => ({ of_id: of.id, numero_lot: lot, produit_id: of.produit_id, phase: p.phase, parametre_id: p.id, api: '', valeurs: [val], valeur: val, date_mesure: dmes })
  const up = []
  if (pGran && d50.value != null) up.push(mk(pGran, Math.round(d50.value)))
  if (pDens && densTass.value != null) up.push(mk(pDens, Number(densTass.value.toFixed(3))))
  if (!up.length) { erreur.value = 'Rien à reporter : le paramètre correspondant est absent ou la valeur n\'est pas calculée.'; return }
  let r = await supabase.from('pqr_mesures').upsert(up, { onConflict: 'of_id,parametre_id,api' })
  if (r.error && /api/i.test(r.error.message || '')) r = await supabase.from('pqr_mesures').upsert(up.map(({ api, ...x }) => x), { onConflict: 'of_id,parametre_id' })
  if (r.error) { erreur.value = r.error.message; return }
  const quoi = []
  if (pGran && d50.value != null) quoi.push('Granulométrie = ' + Math.round(d50.value) + ' µm (D50)')
  if (pDens && densTass.value != null) quoi.push('Densité = ' + densTass.value.toFixed(3) + ' g/mL (tassée)')
  message.value = 'Reporté vers PQR / Saisie des mesures — lot ' + lot + ' : ' + quoi.join(' · ') + '.'
}

function svgString() {
  const c = chart.value
  if (!c.bars.length) return '<p style="color:#94a3b8;font-size:12px">Pas de données granulométriques.</p>'
  let s = '<svg viewBox="0 0 ' + CW + ' ' + CH + '" width="100%" xmlns="http://www.w3.org/2000/svg">'
  for (const g of [0, 25, 50, 75, 100]) {
    const y = yPct(g)
    s += '<line x1="' + ML + '" x2="' + (CW - MR) + '" y1="' + y + '" y2="' + y + '" stroke="#eef2f6"/>'
    s += '<text x="' + (CW - MR + 4) + '" y="' + (y + 3) + '" font-size="9" fill="#94a3b8">' + g + '</text>'
    s += '<text x="' + (ML - 6) + '" y="' + (y + 3) + '" font-size="9" fill="#94a3b8" text-anchor="end">' + Math.round(g / 100 * c.maxPct) + '</text>'
  }
  for (const b of c.bars) s += '<rect x="' + b.x + '" y="' + b.y + '" width="' + b.w + '" height="' + b.h + '" fill="#f59e0b"/>'
  s += '<polyline points="' + c.poly + '" fill="none" stroke="#0891b2" stroke-width="2"/>'
  for (const p of c.pts) s += '<circle cx="' + p.x + '" cy="' + p.y + '" r="3" fill="#0891b2"/>'
  s += '<polyline points="' + c.polyRefus + '" fill="none" stroke="#c2410c" stroke-width="2" stroke-dasharray="5 3"/>'
  for (const p of c.ptsRefus) s += '<circle cx="' + p.x + '" cy="' + p.y + '" r="3" fill="#c2410c"/>'
  for (const b of c.bars) s += '<text x="' + (b.x + b.w / 2) + '" y="' + (CH - MB + 14) + '" font-size="8.5" fill="#64748b" text-anchor="middle">' + b.label + '</text>'
  return s + '</svg>'
}

function exporterPDF() {
  erreur.value = ''
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const pr = produits.value.find(x => String(x.id) === produitSel.value)
  const titreProd = pr ? pr.code_pf + ' — ' + pr.designation : (lotLabel.value || '')
  const tamisRows = sieves.map(s => '<tr><td>' + esc(s.taille) + '</td><td class="r">' + ((s.brut == null || s.brut === '') ? '—' : esc(s.brut)) + '</td><td class="r">' + ((s.net == null || s.net === '') ? '—' : esc(s.net)) + '</td><td class="r">' + retenuTxt(s) + '</td><td class="r">' + pct1(pctOf(s)) + '</td><td class="r">' + pct1(passantCumOf(s)) + '</td><td class="r">' + pct1(refusCumOf(s)) + '</td></tr>').join('')
  const html = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Granulométrie ' + esc(numeroLot.value || '') + '</title>' +
    '<style>*{box-sizing:border-box}body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1b2733;margin:24px;font-size:12px}' +
    'h1{font-size:18px;margin:0 0 2px}h2{font-size:13px;color:#7c3aed;border-bottom:2px solid #eee;padding-bottom:4px;margin:18px 0 8px}' +
    '.sub{color:#64748b;margin:0 0 12px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:3px 24px;margin-bottom:8px;font-size:12px}.meta b{color:#475569}' +
    'table{width:100%;border-collapse:collapse;margin-bottom:6px}th,td{text-align:left;padding:4px 8px;border-bottom:1px solid #eef2f6}' +
    'th{background:#faf5ff;color:#6b21a8;font-size:10px;text-transform:uppercase}td.r,th.r{text-align:right;font-variant-numeric:tabular-nums}' +
    '.kv{display:grid;grid-template-columns:repeat(2,1fr);gap:6px 20px;margin-top:4px}.kv div{border-bottom:1px solid #f1f5f9;padding:4px 0}.kv b{color:#0f172a}' +
    '.foot{margin-top:22px;color:#94a3b8;font-size:10px;border-top:1px solid #eee;padding-top:6px}@media print{body{margin:12mm}}</style></head><body>' + LOGO_HTML +
    '<h1>Analyse granulométrique &amp; densité</h1>' +
    '<p class="sub">' + esc(titreProd) + (numeroLot.value ? ' · Lot ' + esc(numeroLot.value) : '') + (pr && lotLabel.value ? ' · ' + esc(lotLabel.value) : '') + '</p>' +
    '<div class="meta"><div><b>Date d\'analyse :</b> ' + esc(frDate(dateAnalyse.value)) + '</div><div><b>Masse échantillon :</b> ' + (masse.value != null ? esc(masse.value) + ' g' : '—') + '</div></div>' +
    '<h2>Tamisage</h2>' +
    '<table><thead><tr><th>Tamis <span style="text-transform:none">(µm)</span></th><th class="r">Brut (g)</th><th class="r">Net (g)</th><th class="r">Retenu (g)</th><th class="r">Retenu %</th><th class="r">Passant cum. %</th><th class="r">Refus cum. %</th></tr></thead><tbody>' +
    tamisRows +
    '<tr><td><b>SOMME</b></td><td class="r"><b>' + fmt2(totalBrut.value) + '</b></td><td class="r"><b>' + fmt2(totalNet.value) + '</b></td><td class="r"><b>' + fmt2(total.value) + '</b></td><td class="r"><b>' + (total.value > 0 ? '100,0%' : '—') + '</b></td><td></td><td></td></tr></tbody></table>' +
    '<div class="kv"><div><b>D10 :</b> ' + dTxt(d10.value) + '</div><div><b>D50 (médian) :</b> ' + dTxt(d50.value) + '</div><div><b>D90 :</b> ' + dTxt(d90.value) + '</div><div><b>Span :</b> ' + (span.value != null ? span.value.toFixed(2) : '—') + '</div></div>' +
    '<h2>Distribution</h2>' + svgString() +
    '<h2>Densité &amp; compressibilité</h2>' +
    '<div class="kv"><div><b>Densité apparente (vrac) :</b> ' + (densApp.value != null ? densApp.value.toFixed(3) + ' g/mL' : '—') + '</div>' +
    '<div><b>Densité tassée :</b> ' + (densTass.value != null ? densTass.value.toFixed(3) + ' g/mL' : '—') + '</div>' +
    '<div><b>Indice de Hausner :</b> ' + (hausner.value != null ? hausner.value.toFixed(3) : '—') + '</div>' +
    '<div><b>Indice de Carr :</b> ' + (carr.value != null ? carr.value.toFixed(1) + ' %' : '—') + '</div>' +
    '<div><b>Aptitude à l\'écoulement :</b> ' + esc(flow.value.t) + '</div></div>' +
    (interpretation.value.length ? '<h2>Interprétation des résultats</h2>' + (conclusion.value ? '<p style="font-weight:600;margin:0 0 8px">' + esc(conclusion.value) + '</p>' : '') + '<ul style="margin:0;padding:0;list-style:none">' + interpretation.value.map(it => '<li style="border-left:3px solid ' + NIV[it.level] + ';padding:2px 0 2px 10px;margin:0 0 6px"><b>' + esc(it.titre) + '</b> — ' + esc(it.texte) + '</li>').join('') + '</ul>' : '') +
    '<p class="foot">ProdTrack — LDM Groupe · Fiche générée le ' + esc(new Date().toLocaleDateString('fr-FR')) + '</p>' +
    '</body></html>'
  const w = window.open('', '_blank')
  if (!w) { erreur.value = 'Autorise les pop-ups pour générer le PDF.'; return }
  w.document.write(html); w.document.close(); w.focus()
  setTimeout(() => { try { w.print() } catch (e) {} }, 350)
}

// ======================================================================
//  Comparaison entre plusieurs lots
// ======================================================================
const palette = ['#0891b2', '#c2410c', '#7c3aed', '#16a34a', '#ca8a04', '#db2777', '#0ea5e9', '#65a30d']
const comparo = ref([])
const lotsCompares = ref([])
const rechercheCompar = ref('')
const historiqueFiltre = computed(() => {
  const q = normP(rechercheCompar.value).trim()
  if (!q) return historique.value.filter(h => comparo.value.includes(String(h.id)))
  return historique.value.filter(h => comparo.value.includes(String(h.id)) || normP((h.numero_lot || '') + ' ' + (h.libelle || '') + ' ' + (prodLabel(h.produit_id) || '')).includes(q))
})
async function supprimerAnalyse(h) {
  if (!window.confirm('Supprimer l\'analyse du lot ' + (h.numero_lot || '—') + ' (' + frDate(h.date_analyse) + (h.libelle ? ' · ' + h.libelle : '') + ') ?')) return
  erreur.value = ''; message.value = ''
  const r = await supabase.from('granulo_analyses').update({ actif: false }).eq('id', h.id)
  if (r.error) { erreur.value = r.error.message; return }
  const k = String(h.id)
  if (comparo.value.includes(k)) { comparo.value = comparo.value.filter(x => x !== k); await majComparaison() }
  if (histSel.value === k) histSel.value = ''
  message.value = 'Analyse supprimée (lot ' + (h.numero_lot || '—') + ').'
  await chargerHistorique()
}

function metricsFromTamis(tamis) {
  const rows = (tamis || []).map(s => {
    const hasBN = (s.brut != null) || (s.net != null)
    const ret = hasBN ? ((Number(s.brut) || 0) - (Number(s.net) || 0)) : (Number(s.retenu) || 0)
    return { taille: Number(s.taille) || 0, ret }
  })
  const tot = rows.reduce((a, r) => a + r.ret, 0)
  const sorted = rows.map(r => {
    let rc = 0; for (const x of rows) if (x.taille >= r.taille) rc += x.ret
    return { taille: r.taille, pass: tot > 0 ? 100 - rc / tot * 100 : 0, pct: tot > 0 ? r.ret / tot * 100 : 0 }
  }).sort((a, b) => a.taille - b.taille)
  const dVal = (p) => {
    if (!(tot > 0) || !sorted.length) return null
    if (p <= sorted[0].pass) return sorted[0].taille
    for (let i = 1; i < sorted.length; i++) { if (sorted[i].pass >= p) { const a = sorted[i - 1], b = sorted[i]; if (b.pass === a.pass) return b.taille; return a.taille + (b.taille - a.taille) * (p - a.pass) / (b.pass - a.pass) } }
    return sorted[sorted.length - 1].taille
  }
  const d10c = dVal(10), d50c = dVal(50), d90c = dVal(90)
  const span = (d10c != null && d50c && d90c && d50c > 0) ? (d90c - d10c) / d50c : null
  return { sorted, total: tot, d10: d10c, d50: d50c, d90: d90c, span }
}

function flowCalc(c) {
  if (c == null) return { t: '—', c: '#94a3b8' }
  if (c <= 10) return { t: 'Excellent', c: '#16a34a' }
  if (c <= 15) return { t: 'Bon', c: '#16a34a' }
  if (c <= 20) return { t: 'Assez bon', c: '#65a30d' }
  if (c <= 25) return { t: 'Passable', c: '#ca8a04' }
  if (c <= 31) return { t: 'Médiocre', c: '#ea580c' }
  if (c <= 37) return { t: 'Très médiocre', c: '#dc2626' }
  return { t: 'Très mauvais', c: '#b91c1c' }
}

async function majComparaison() {
  erreur.value = ''
  const ids = comparo.value.map(Number)
  if (!ids.length) { lotsCompares.value = []; return }
  const r = await supabase.from('granulo_analyses').select('*').in('id', ids)
  if (r.error) { erreur.value = r.error.message; return }
  const byId = {}; for (const a of (r.data || [])) byId[a.id] = a
  lotsCompares.value = ids.map(id => byId[id]).filter(Boolean).map(a => ({
    id: a.id,
    label: (a.numero_lot || 'sans lot') + (prodDesig(a.produit_id) ? ' · ' + prodDesig(a.produit_id) : '') + (a.libelle ? ' (' + a.libelle + ')' : ''),
    densApp: a.dens_app != null ? Number(a.dens_app) : null,
    densTass: a.dens_tass != null ? Number(a.dens_tass) : null,
    hausner: a.hausner != null ? Number(a.hausner) : null,
    carr: a.carr != null ? Number(a.carr) : null,
    m: metricsFromTamis(a.tamis)
  }))
}

const comparData = computed(() => {
  const lots = lotsCompares.value
  if (!lots.length) return { lots: [], xMax: 1, xticks: [] }
  let xMax = 0
  for (const L of lots) for (const p of L.m.sorted) if (p.taille > xMax) xMax = p.taille
  if (!(xMax > 0)) xMax = 1
  const X = (t) => ML + (t / xMax) * plotW
  const Y = (p) => MT + plotH - (p / 100) * plotH
  const series = lots.map((L, i) => {
    const pts = L.m.sorted.map(p => ({ x: X(p.taille), y: Y(p.pass) }))
    const ptsRefus = L.m.sorted.map(p => ({ x: X(p.taille), y: Y(100 - p.pass) }))
    return { label: L.label, color: palette[i % palette.length], pts, poly: pts.map(p => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' '), ptsRefus, polyRefus: ptsRefus.map(p => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ') }
  })
  const xticks = [0, 0.25, 0.5, 0.75, 1].map(f => ({ x: ML + f * plotW, v: Math.round(f * xMax) }))
  return { lots: series, xMax, xticks }
})

// Répartition des grains : histogramme groupé (% retenu par classe de tamis, une barre par lot)
const comparHist = computed(() => {
  const lots = lotsCompares.value
  if (!lots.length) return { classes: [], maxPct: 1, n: 0 }
  const sizes = new Set()
  for (const L of lots) for (const p of L.m.sorted) sizes.add(p.taille)
  const classes = [...sizes].sort((a, b) => a - b)
  let maxPct = 1
  const rows = classes.map(sz => {
    const vals = lots.map(L => { const r = L.m.sorted.find(p => p.taille === sz); return r ? r.pct : 0 })
    for (const v of vals) if (v > maxPct) maxPct = v
    return { taille: sz, vals }
  })
  return { classes: rows, maxPct, n: lots.length }
})
const comparHistChart = computed(() => {
  const h = comparHist.value
  const C = h.classes.length
  if (!C) return { bars: [], labels: [], maxPct: 1 }
  const groupW = plotW / C
  const n = Math.max(1, h.n)
  const bw = (groupW * 0.76) / n
  const bars = [], labels = []
  h.classes.forEach((cl, ci) => {
    const gx = ML + ci * groupW + groupW * 0.12
    cl.vals.forEach((v, li) => {
      const bh = (v / h.maxPct) * plotH
      bars.push({ x: gx + li * bw, w: Math.max(1, bw * 0.92), y: MT + plotH - bh, h: bh, color: palette[li % palette.length] })
    })
    labels.push({ x: ML + ci * groupW + groupW / 2, v: cl.taille })
  })
  return { bars, labels, maxPct: h.maxPct }
})

// Graphe combiné : barres (% retenu) + courbes cumulatives passant/refus par lot, sur le même axe des classes
function passantAtLot(sorted, um) {
  if (!sorted || !sorted.length) return 0
  if (um <= sorted[0].taille) return sorted[0].pass
  for (let i = 1; i < sorted.length; i++) { if (sorted[i].taille >= um) { const a = sorted[i - 1], b = sorted[i]; if (b.taille === a.taille) return b.pass; return a.pass + (b.pass - a.pass) * (um - a.taille) / (b.taille - a.taille) } }
  return sorted[sorted.length - 1].pass
}
const comparChartCombo = computed(() => {
  const lots = lotsCompares.value
  if (!lots.length) return { bars: [], labels: [], series: [], maxPct: 1 }
  const sizes = new Set()
  for (const L of lots) for (const p of L.m.sorted) sizes.add(p.taille)
  const classes = [...sizes].sort((a, b) => a - b)
  const C = classes.length
  if (!C) return { bars: [], labels: [], series: [], maxPct: 1 }
  let maxPct = 1
  for (const L of lots) for (const p of L.m.sorted) if (p.pct > maxPct) maxPct = p.pct
  const groupW = plotW / C
  const n = lots.length
  const bw = (groupW * 0.76) / n
  const center = (ci) => ML + ci * groupW + groupW / 2
  const bars = [], labels = []
  classes.forEach((sz, ci) => {
    const gx = ML + ci * groupW + groupW * 0.12
    lots.forEach((L, li) => {
      const r = L.m.sorted.find(p => p.taille === sz)
      const v = r ? r.pct : 0
      const bh = (v / maxPct) * plotH
      bars.push({ x: gx + li * bw, w: Math.max(1, bw * 0.92), y: MT + plotH - bh, h: bh, color: palette[li % palette.length] })
    })
    labels.push({ x: center(ci), v: sz })
  })
  const series = lots.map((L, li) => {
    const col = palette[li % palette.length]
    const ptsP = classes.map((sz, ci) => ({ x: center(ci), y: yPct(passantAtLot(L.m.sorted, sz)) }))
    const ptsR = classes.map((sz, ci) => ({ x: center(ci), y: yPct(100 - passantAtLot(L.m.sorted, sz)) }))
    return { label: L.label, color: col, pts: ptsP, poly: ptsP.map(p => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' '), polyRefus: ptsR.map(p => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ') }
  })
  return { bars, labels, series, maxPct }
})

function comparSvgString() {
  const c = comparChartCombo.value
  if (!c.series.length) return ''
  let s = '<svg viewBox="0 0 ' + CW + ' ' + CH + '" width="100%" style="max-width:640px;border:1px solid #eef2f6;border-radius:6px" xmlns="http://www.w3.org/2000/svg">'
  for (const g of [0, 25, 50, 75, 100]) {
    const y = yPct(g)
    s += '<line x1="' + ML + '" x2="' + (CW - MR) + '" y1="' + y + '" y2="' + y + '" stroke="#eef2f6"/>'
    s += '<text x="' + (ML - 6) + '" y="' + (y + 3) + '" font-size="9" fill="#94a3b8" text-anchor="end">' + Math.round(g / 100 * c.maxPct) + '</text>'
    s += '<text x="' + (CW - MR + 5) + '" y="' + (y + 3) + '" font-size="9" fill="#94a3b8" text-anchor="start">' + g + '</text>'
  }
  for (const b of c.bars) s += '<rect x="' + b.x + '" y="' + b.y + '" width="' + b.w + '" height="' + b.h + '" fill="' + b.color + '" opacity="0.4"/>'
  for (const se of c.series) {
    s += '<polyline points="' + se.poly + '" fill="none" stroke="' + se.color + '" stroke-width="2"/>'
    s += '<polyline points="' + se.polyRefus + '" fill="none" stroke="' + se.color + '" stroke-width="2" stroke-dasharray="5 3"/>'
  }
  for (const l of c.labels) s += '<text x="' + l.x + '" y="' + (CH - MB + 12) + '" font-size="8" fill="#64748b" text-anchor="middle">' + l.v + '</text>'
  s += '<text x="' + (ML - 6) + '" y="' + (MT - 6) + '" font-size="9" fill="#64748b">% retenu</text>'
  s += '<text x="' + (CW - MR + 5) + '" y="' + (MT - 6) + '" font-size="9" fill="#64748b" text-anchor="start">% cumulé</text>'
  s += '<text x="' + ((ML + CW - MR) / 2) + '" y="' + (CH - 3) + '" font-size="9" fill="#64748b" text-anchor="middle">Taille des particules (µm)</text>'
  return s + '</svg>'
}

function exporterComparaisonPDF() {
  erreur.value = ''
  const lots = comparTable.value
  if (!lots.length) { erreur.value = 'Sélectionne au moins un lot à comparer avant d\'exporter.'; return }
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const legend = comparChartCombo.value.series.map(se => '<span style="display:inline-flex;align-items:center;gap:5px;margin-right:14px;font-size:11px"><i style="width:12px;height:12px;border-radius:3px;background:' + se.color + ';display:inline-block"></i>' + esc(se.label) + '</span>').join('')
  const rows = lots.map(L => '<tr>'
    + '<td><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:' + L.color + ';margin-right:6px"></span>' + esc(L.label) + '</td>'
    + '<td class="r">' + dTxt(L.d10) + '</td><td class="r">' + dTxt(L.d50) + '</td><td class="r">' + dTxt(L.d90) + '</td>'
    + '<td class="r">' + (L.span != null ? L.span.toFixed(2) : '—') + '</td>'
    + '<td class="r">' + (L.densApp != null ? L.densApp.toFixed(3) : '—') + '</td>'
    + '<td class="r">' + (L.densTass != null ? L.densTass.toFixed(3) : '—') + '</td>'
    + '<td class="r">' + (L.hausner != null ? L.hausner.toFixed(3) : '—') + '</td>'
    + '<td class="r">' + (L.carr != null ? L.carr.toFixed(1) + ' %' : '—') + '</td>'
    + '<td style="color:' + L.flow.c + ';font-weight:700">' + esc(L.flow.t) + '</td></tr>').join('')
  const interpC = interpCompar.value
  const interpHtml = interpC.items.length
    ? '<h2>Interprétation de la comparaison</h2>'
      + (interpC.concl ? '<p style="font-weight:600;margin:0 0 8px">' + esc(interpC.concl) + '</p>' : '')
      + '<ul style="margin:0;padding:0;list-style:none">'
      + interpC.items.map(it => '<li style="border-left:3px solid ' + NIV[it.level] + ';padding:2px 0 2px 10px;margin:0 0 6px"><b>' + esc(it.titre) + '</b> — ' + esc(it.texte) + '</li>').join('')
      + '</ul>'
    : ''
  const html = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Comparaison granulométrique</title>'
    + '<style>*{box-sizing:border-box}body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1b2733;margin:24px;font-size:12px}'
    + 'h1{font-size:18px;margin:0 0 2px}h2{font-size:13px;color:#7c3aed;border-bottom:2px solid #eee;padding-bottom:4px;margin:16px 0 8px}'
    + '.sub{color:#64748b;margin:0 0 12px}table{width:100%;border-collapse:collapse;margin-top:4px}'
    + 'th,td{text-align:left;padding:4px 8px;border-bottom:1px solid #eef2f6;white-space:nowrap}th{background:#faf5ff;color:#6b21a8;font-size:10px;text-transform:uppercase}'
    + 'td.r,th.r{text-align:right;font-variant-numeric:tabular-nums}.leg{margin:8px 0}'
    + '.foot{margin-top:20px;color:#94a3b8;font-size:10px;border-top:1px solid #eee;padding-top:6px}@media print{body{margin:12mm}}</style></head><body>' + LOGO_HTML
    + '<h1>Comparaison granulométrique &amp; densité</h1>'
    + '<p class="sub">' + lots.length + ' lot(s) comparé(s) · ' + esc(new Date().toLocaleDateString('fr-FR')) + '</p>'
    + '<h2>Répartition des grains + courbes cumulatives</h2>'
    + comparSvgString()
    + '<div class="leg">' + legend + '<span style="font-size:11px;color:#64748b">— trait plein : passant cumulé · pointillé : refus cumulé · barres : % retenu</span></div>'
    + '<h2>Indices comparés</h2>'
    + '<table><thead><tr><th>Lot</th><th class="r">D10</th><th class="r">D50</th><th class="r">D90</th><th class="r">Span</th><th class="r">D. app.</th><th class="r">D. tassée</th><th class="r">Hausner</th><th class="r">Carr</th><th>Écoulement</th></tr></thead><tbody>' + rows + '</tbody></table>'
    + interpHtml
    + '<p class="foot">ProdTrack — LDM Groupe · Généré le ' + esc(new Date().toLocaleDateString('fr-FR')) + '</p>'
    + '</body></html>'
  const w = window.open('', '_blank')
  if (!w) { erreur.value = 'Autorise les pop-ups pour générer le PDF.'; return }
  w.document.write(html); w.document.close(); w.focus()
  setTimeout(() => { try { w.print() } catch (e) {} }, 350)
}

const comparTable = computed(() => lotsCompares.value.map((L, i) => ({
  label: L.label, color: palette[i % palette.length],
  d10: L.m.d10, d50: L.m.d50, d90: L.m.d90, span: L.m.span,
  densApp: L.densApp, densTass: L.densTass, hausner: L.hausner, carr: L.carr,
  flow: flowCalc(L.carr)
})))

// Interprétation comparative des lots sélectionnés
const interpCompar = computed(() => {
  const L = comparTable.value
  if (L.length < 2) return { items: [], concl: '' }
  const items = []
  const uM = (v) => Math.round(v) + ' µm'
  const moy = (arr) => arr.reduce((s, x) => s + x, 0) / arr.length

  // Finesse (D50) : plage et écart entre lots
  const d50s = L.filter(x => x.d50 != null)
  let ecartD50 = null
  if (d50s.length >= 2) {
    const tri = [...d50s].sort((a, b) => a.d50 - b.d50)
    const mn = tri[0], mx = tri[tri.length - 1], m = moy(d50s.map(x => x.d50))
    ecartD50 = m > 0 ? (mx.d50 - mn.d50) / m * 100 : 0
    const lvl = ecartD50 < 15 ? 'ok' : ecartD50 < 30 ? 'warn' : 'bad'
    items.push({
      level: lvl, titre: 'Finesse (D50)',
      texte: `De ${uM(mn.d50)} (${mn.label}, le plus fin) à ${uM(mx.d50)} (${mx.label}, le plus grossier) — écart ${ecartD50.toFixed(0)} % autour de la moyenne (${uM(m)}). ` +
        (ecartD50 < 15 ? 'Lots cohérents en finesse.' : ecartD50 < 30 ? 'Variabilité notable de finesse entre lots.' : 'Forte variabilité : finesse peu reproductible.')
    })
  }

  // Régularité inter-lots (CV du D50) — à partir de 3 lots
  if (d50s.length >= 3) {
    const m = moy(d50s.map(x => x.d50))
    const sd = Math.sqrt(moy(d50s.map(x => (x.d50 - m) ** 2)))
    const cv = m > 0 ? sd / m * 100 : 0
    const atyp = [...d50s].sort((a, b) => Math.abs(b.d50 - m) - Math.abs(a.d50 - m))[0]
    const lvl = cv < 10 ? 'ok' : cv < 20 ? 'warn' : 'bad'
    items.push({
      level: lvl, titre: 'Régularité inter-lots',
      texte: `Coefficient de variation du D50 = ${cv.toFixed(0)} % sur ${d50s.length} lots → ` +
        (cv < 10 ? 'procédé reproductible.' : cv < 20 ? `reproductibilité moyenne, à surveiller (lot le plus atypique : ${atyp.label}).` : `reproductibilité insuffisante (lot le plus éloigné : ${atyp.label}).`)
    })
  }

  // Étalement (span)
  const spans = L.filter(x => x.span != null)
  if (spans.length >= 2) {
    const tri = [...spans].sort((a, b) => a.span - b.span)
    const mn = tri[0], mx = tri[tri.length - 1]
    const lvl = mx.span <= 2 ? 'ok' : mx.span <= 3 ? 'warn' : 'bad'
    items.push({
      level: lvl, titre: 'Étalement (span)',
      texte: `De ${mn.span.toFixed(2)} (${mn.label}, le plus homogène) à ${mx.span.toFixed(2)} (${mx.label}, le plus étalé). ` +
        (mx.span > 2 ? `${mx.label} : distribution large → risque de ségrégation.` : 'Distributions homogènes sur tous les lots.')
    })
  }

  // Écoulement (Carr / Hausner)
  const carrs = L.filter(x => x.carr != null)
  if (carrs.length >= 2) {
    const best = [...carrs].sort((a, b) => a.carr - b.carr)[0]
    const worst = [...carrs].sort((a, b) => b.carr - a.carr)[0]
    const lvl = worst.carr <= 20 ? 'ok' : worst.carr <= 25 ? 'warn' : 'bad'
    items.push({
      level: lvl, titre: 'Écoulement',
      texte: `Meilleur : ${best.label} (Carr ${best.carr.toFixed(1)} %, ${best.flow.t.toLowerCase()}) · le plus limitant : ${worst.label} (Carr ${worst.carr.toFixed(1)} %, ${worst.flow.t.toLowerCase()}).`
    })
  }

  // Densité apparente
  const das = L.filter(x => x.densApp != null)
  if (das.length >= 2) {
    const tri = [...das].sort((a, b) => a.densApp - b.densApp)
    items.push({
      level: 'info', titre: 'Densité apparente',
      texte: `De ${tri[0].densApp.toFixed(3)} (${tri[0].label}) à ${tri[tri.length - 1].densApp.toFixed(3)} g/mL (${tri[tri.length - 1].label}).`
    })
  }

  // Conclusion de synthèse
  const parts = []
  if (ecartD50 != null) parts.push(ecartD50 < 15 ? 'finesse cohérente' : 'finesse variable')
  if (spans.length >= 2) { const worst = Math.max(...spans.map(x => x.span)); parts.push(worst <= 2 ? 'distributions homogènes' : 'au moins un lot à distribution large') }
  if (carrs.length >= 2) { const worst = Math.max(...carrs.map(x => x.carr)); parts.push(worst <= 20 ? 'écoulement correct partout' : 'un lot à écoulement limitant') }
  const concl = `${L.length} lots comparés — ` + (parts.length ? parts.join(', ') + '.' : 'données insuffisantes pour conclure.')

  return { items, concl }
})
</script>

<style scoped>
.gr-page { color: #1b2733; zoom: 0.9; }
.card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; margin-bottom: 18px; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.card-title { margin: 0 0 14px; font-size: 16px; }
.btn { background: #0891b2; color: #fff; border: 0; padding: 9px 16px; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer; }
.btn.ghost { background: #fff; color: #475569; border: 1px solid #cbd5e1; }
.btn.sm { padding: 6px 12px; font-size: 12px; margin-top: 8px; }
.gr-id { display: flex; align-items: flex-end; gap: 14px; flex-wrap: wrap; }
.gr-id label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #475569; flex: 1; min-width: 260px; }
.gr-lbl { padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; font-weight: 500; }
.gr-split { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; align-items: start; }
@media (max-width: 920px) { .gr-split { grid-template-columns: 1fr; } }

.gr-tbl { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.gr-tbl th { text-align: left; font-size: 10.5px; text-transform: uppercase; letter-spacing: .03em; color: #94a3b8; font-weight: 700; padding: 5px 7px; border-bottom: 2px solid #eef2f6; }
.gr-tbl th.r, .gr-tbl td.r { text-align: right; }
.gr-tbl th .u { text-transform: none; }
.gr-tbl td { padding: 3px 7px; border-bottom: 1px solid #f4f6f9; font-variant-numeric: tabular-nums; }
.gr-tbl td.pass { color: #0891b2; font-weight: 700; }
.gr-tbl td.refus { color: #c2410c; }
.gr-tbl td.reten { color: #0f172a; font-weight: 700; background: #f8fafc; }
.gr-tbl tr.somme td { font-weight: 800; background: #0f172a; color: #fff; border: none; }
.gr-in { width: 62px; padding: 4px 5px; border: 1px solid #cbd5e1; border-radius: 6px; font: inherit; font-size: 12.5px; }
.gr-in.r { text-align: right; }
/* Champs numériques sans flèches (haut/bas) : évite de modifier une valeur saisie par erreur */
.gr-page input[type="number"]::-webkit-outer-spin-button,
.gr-page input[type="number"]::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
.gr-page input[type="number"] { -moz-appearance: textfield; appearance: textfield; }
.gr-tbl td.act button { border: 0; background: transparent; color: #cbd5e1; cursor: pointer; font-size: 13px; }
.gr-tbl td.act button:hover { color: #ef4444; }
.gr-d { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; margin-top: 14px; }
.gr-dk { background: #ecfeff; border: 1px solid #cffafe; border-radius: 9px; padding: 8px 10px; }
.gr-dk span { display: block; font-size: 10.5px; color: #0e7490; font-weight: 700; }
.gr-dk b { font-size: 16px; color: #0f172a; }

.gr-chart-t { font-size: 12px; font-weight: 700; color: #475569; margin-bottom: 6px; }
.gr-svg { width: 100%; height: auto; background: #fff; border: 1px solid #eef2f6; border-radius: 8px; }
.gr-grid { stroke: #eef2f6; stroke-width: 1; }
.gr-bar { fill: #f59e0b; opacity: .9; }
.gr-line { fill: none; stroke: #0891b2; stroke-width: 2; }
.gr-dot { fill: #0891b2; }
.gr-axr, .gr-axl { font-size: 9px; fill: #94a3b8; }
.gr-axr { text-anchor: start; } .gr-axl { text-anchor: end; }
.gr-xlab { font-size: 8.5px; fill: #64748b; text-anchor: middle; }
.gr-cap { font-size: 9px; fill: #94a3b8; }
.gr-capl { text-anchor: start; } .gr-capr { text-anchor: end; }
.gr-empty { color: #94a3b8; font-size: 13px; padding: 30px 10px; text-align: center; }
.gr-leg { font-size: 11px; color: #64748b; margin-top: 8px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.lg { display: inline-block; width: 14px; height: 10px; border-radius: 2px; }
.lg-bar { background: #f59e0b; } .lg-line { width: 16px; height: 0; border-top: 2px solid #0891b2; border-radius: 0; }
.lg-line2 { width: 16px; height: 0; border-top: 2px dashed #c2410c; border-radius: 0; }
.gr-line2 { fill: none; stroke: #c2410c; stroke-width: 2; stroke-dasharray: 5 3; }
.gr-dot2 { fill: #c2410c; }

.gr-dens { display: flex; flex-direction: column; gap: 14px; }
.gr-f { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 700; color: #475569; }
.gr-f input { padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 14px; max-width: 200px; }
.gr-taps-h { font-size: 11px; font-weight: 700; text-transform: uppercase; color: #94a3b8; margin-bottom: 6px; }
.gr-tap { display: flex; gap: 6px; margin-bottom: 5px; align-items: center; }
.gr-tap-l { width: 84px; padding: 6px 8px; border: 1px solid #cbd5e1; border-radius: 7px; font: inherit; font-size: 12.5px; font-weight: 600; }
.gr-tap-v { width: 96px; padding: 6px 8px; border: 1px solid #cbd5e1; border-radius: 7px; font: inherit; font-size: 13px; text-align: right; }
.gr-tap-x { border: 0; background: transparent; color: #cbd5e1; cursor: pointer; }
.gr-tap-x:hover { color: #ef4444; }
.gr-hint { font-size: 11px; color: #94a3b8; margin: 6px 0 0; }
.gr-dens-res { display: flex; flex-direction: column; gap: 10px; }
.gr-rk { display: flex; align-items: baseline; gap: 8px; background: #f8fafc; border: 1px solid #eef2f6; border-radius: 9px; padding: 10px 14px; }
.gr-rk span { flex: 1; font-size: 12.5px; color: #475569; font-weight: 600; }
.gr-rk b { font-size: 20px; color: #0f172a; font-variant-numeric: tabular-nums; }
.gr-rk em { font-size: 11px; color: #94a3b8; font-style: normal; }
.gr-flow { display: flex; align-items: center; gap: 10px; border: 2px solid; border-radius: 10px; padding: 12px 16px; }
.gr-flow span { flex: 1; font-size: 12.5px; font-weight: 600; }
.gr-flow strong { font-size: 18px; }

/* Identification + actions (enregistrement / historique / report PQR / PDF) */
.gr-id label { min-width: 150px; flex: 1 1 150px; }
.gr-grow { flex: 2 1 300px !important; min-width: 280px; }
.gr-actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 16px; padding-top: 14px; border-top: 1px dashed #e2e8f0; }
.gr-hist { min-width: 250px; cursor: pointer; font-weight: 600; color: #475569; }
.gr-charger { position: relative; }
.gr-charger-in { min-width: 300px; }
.gr-charger-list { position: absolute; z-index: 40; top: calc(100% + 4px); left: 0; width: max-content; min-width: 300px; max-width: 460px; max-height: 320px; overflow-y: auto; margin: 0; padding: 4px; list-style: none; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; box-shadow: 0 12px 32px rgba(15, 23, 42, .14); }
.gr-charger-list li { padding: 8px 10px; border-radius: 7px; font-size: 12.5px; color: #334155; cursor: pointer; }
.gr-charger-list li:hover { background: #faf5ff; color: #6b21a8; }
.gr-charger-list li.gr-charger-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.gr-charger-row span { flex: 1 1 auto; cursor: pointer; }
.gr-charger-del { border: none; background: transparent; cursor: pointer; font-size: 12px; line-height: 1; padding: 3px 5px; border-radius: 6px; opacity: .5; flex: 0 0 auto; }
.gr-charger-del:hover { opacity: 1; background: #fee2e2; }
.gr-charger-empty, .gr-charger-empty:hover { color: #94a3b8; background: transparent; cursor: default; }
.gr-alert { margin: 0 0 12px; background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; padding: 9px 12px; border-radius: 8px; font-size: 13px; font-weight: 600; }
.gr-ok { margin: 0 0 12px; background: #f0fdf4; border: 1px solid #bbf7d0; color: #15803d; padding: 9px 12px; border-radius: 8px; font-size: 13px; font-weight: 600; }

/* Comparaison entre lots */
.gr-cmp-help { font-size: 12.5px; color: #64748b; margin: 0 0 12px; }
.gr-cmp-search { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
.gr-cmp-search .gr-lbl { flex: 1 1 auto; max-width: 420px; }
.gr-cmp-clear { border: 1px solid #e2e8f0; background: #fff; border-radius: 8px; width: 32px; height: 32px; cursor: pointer; color: #64748b; font-size: 13px; flex: 0 0 auto; }
.gr-cmp-clear:hover { background: #f8fafc; color: #0f172a; }
.gr-cmp-count { font-size: 12px; font-weight: 700; color: #6b21a8; background: #faf5ff; border: 1px solid #e9d5ff; border-radius: 999px; padding: 4px 11px; white-space: nowrap; }
.gr-cmp-exp { display: flex; justify-content: flex-end; margin-bottom: 10px; }
.gr-cmp-pick { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
.gr-cmp-item { display: flex; align-items: center; gap: 7px; border: 1px solid #e2e8f0; border-radius: 8px; padding: 7px 11px; font-size: 12.5px; color: #475569; cursor: pointer; background: #fff; }
.gr-cmp-item.on { border-color: #a855f7; background: #faf5ff; color: #6b21a8; font-weight: 600; }
.gr-cmp-item input { accent-color: #a855f7; cursor: pointer; }
.gr-cmp-del { border: none; background: transparent; cursor: pointer; font-size: 12px; line-height: 1; padding: 3px 4px; margin-left: 2px; border-radius: 6px; opacity: .5; }
.gr-cmp-del:hover { opacity: 1; background: #fef2f2; }
.gr-cmp-line { fill: none; stroke-width: 2.2; }
.gr-cmp-line-r { stroke-dasharray: 5 3; opacity: .85; }
.gr-cmp-style i { height: 0; border-radius: 0; background: transparent; }
.gr-lg-solid { border-top: 2px solid #475569; }
.gr-lg-dash { border-top: 2px dashed #475569; }
.gr-lg-sq { width: 13px; height: 10px; border-radius: 2px; background: #cbd5e1; opacity: .6; display: inline-block; }
.gr-cmp-leg { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 10px; font-size: 12px; color: #475569; }
.gr-cmp-lg { display: flex; align-items: center; gap: 6px; }
.gr-cmp-lg i { width: 16px; height: 3px; border-radius: 2px; display: inline-block; }
.gr-cmp-dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 7px; vertical-align: middle; }
.gr-cmp-tblbox { margin-top: 16px; overflow-x: auto; }
.gr-cmp-tbl td, .gr-cmp-tbl th { white-space: nowrap; }
.gr-cmp-tbl tbody tr:hover { background: #faf5ff; }

/* Interprétation des résultats */
.gr-concl { font-size: 14px; font-weight: 700; color: #0f172a; background: #faf5ff; border: 1px solid #e9d5ff; border-radius: 10px; padding: 12px 14px; margin: 0 0 14px; line-height: 1.5; }
.gr-interp { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.gr-interp li { display: flex; gap: 10px; align-items: flex-start; border-left: 3px solid #cbd5e1; background: #fff; border-radius: 0 8px 8px 0; padding: 8px 12px; box-shadow: 0 1px 2px rgba(15, 23, 42, .04); }
.gr-interp-dot { width: 9px; height: 9px; border-radius: 50%; margin-top: 5px; flex: 0 0 auto; }
.gr-interp li div { display: flex; flex-direction: column; gap: 1px; }
.gr-interp li b { font-size: 12.5px; color: #0f172a; }
.gr-interp li span { font-size: 12.5px; color: #475569; line-height: 1.45; }
.gr-interp-foot { font-size: 11px; color: #94a3b8; margin: 12px 0 0; font-style: italic; }

/* Protection d'une analyse chargée (lecture seule + bulle + choix d'enregistrement) */
.gr-lock { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; background: #eff6ff; border: 1px solid #bfdbfe; color: #1e40af; border-radius: 9px; padding: 8px 12px; margin: 0 0 12px; font-size: 13px; font-weight: 600; }
.gr-lock span { flex: 1; min-width: 180px; }
.gr-ro input, .gr-ro select, .gr-ro button { pointer-events: none; opacity: .65; }
.btn:disabled { opacity: .5; cursor: default; }
.gr-bubble { position: fixed; right: 18px; bottom: 18px; z-index: 60; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; max-width: calc(100vw - 36px); background: #fffbeb; border: 1px solid #fde68a; box-shadow: 0 10px 30px rgba(146,64,14,.18); border-radius: 12px; padding: 11px 14px; }
.gr-bubble-t { font-size: 13px; font-weight: 700; color: #92400e; }
.gr-bubble-b { border: 0; border-radius: 8px; padding: 7px 12px; font-size: 12.5px; font-weight: 700; cursor: pointer; }
.gr-bubble-b.annul { background: #fff; color: #92400e; border: 1px solid #fcd34d; }
.gr-bubble-b.save { background: #d97706; color: #fff; }
.gr-ov { position: fixed; inset: 0; background: rgba(15,23,42,.42); display: flex; align-items: center; justify-content: center; z-index: 70; padding: 20px; }
.gr-dlg { background: #fff; border-radius: 14px; padding: 20px 22px; max-width: 460px; width: 100%; box-shadow: 0 20px 50px rgba(0,0,0,.25); }
.gr-dlg h3 { margin: 0 0 8px; font-size: 16px; }
.gr-dlg p { margin: 0 0 16px; font-size: 13.5px; color: #475569; }
.gr-dlg-act { display: flex; flex-direction: column; gap: 8px; }
.gr-dlg-act .btn { width: 100%; }

/* ----- import Excel / CSV ----- */
.gr-import-modal { max-width: 540px; }
.gr-import-drop { border: 2px dashed #c4b2f5; border-radius: 12px; background: #f5f3ff; padding: 20px; text-align: center; color: #5b21b6; cursor: pointer; transition: background .15s; margin-bottom: 11px; }
.gr-import-drop:hover { background: #efe7fe; }
.gr-import-drop .ic { font-size: 24px; }
.gr-import-drop .t { font-weight: 750; margin-top: 5px; font-size: 13px; }
.gr-import-drop .s { font-size: 11px; color: #7c5cc4; margin-top: 3px; }
.gr-import-tools { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 8px; }
.gr-import-tools .btn.sm { margin-top: 0; }
.gr-import-hint { font-size: 11px; color: #64748b; }
.gr-import-hint b { color: #6d28d9; }
.gr-import-prev { border: 1px solid #ece9f6; border-radius: 10px; overflow: hidden; margin-bottom: 14px; }
.gr-import-prev .gr-tbl { font-size: 12px; }
.gr-import-more { padding: 6px 10px; font-size: 11px; color: #94a3b8; background: #faf9fe; font-weight: 650; }
.gr-import-masse { padding: 7px 10px; font-size: 11.5px; color: #5b21b6; background: #f5f3ff; }

/* ===================== Mobile iPhone ===================== */
@media (max-width: 480px) {
  .gr-page { zoom: 0.82; }
  .card { padding: 13px; margin-bottom: 14px; border-radius: 11px; }
  .card-title { font-size: 15px; }

  /* Identification + actions : pleine largeur, empilées */
  .gr-id { gap: 10px; }
  .gr-id label, .gr-grow { min-width: 100% !important; flex: 1 1 100% !important; }
  .gr-actions { gap: 8px; }
  .gr-actions .btn, .gr-charger, .gr-hist { width: 100%; }
  .gr-actions .btn { text-align: center; }
  .gr-charger-in { min-width: 0; width: 100%; }
  .gr-charger-list { min-width: 0; width: 100%; max-width: 86vw; }

  /* Tableau granulo (8 colonnes de saisie) : défilement horizontal */
  .gr-tblbox { overflow-x: auto; -webkit-overflow-scrolling: touch; }
  .gr-tbl { min-width: 530px; }
  .gr-in { width: 52px; }

  /* Cartes D10/D50/D90/Span sur 2 colonnes */
  .gr-d { grid-template-columns: 1fr 1fr; gap: 7px; }

  /* Densité */
  .gr-f input { max-width: 100%; }
  .gr-tap-v { flex: 1; width: auto; min-width: 0; }

  /* Comparaison entre lots */
  .gr-cmp-search { flex-wrap: wrap; }
  .gr-cmp-search .gr-lbl { max-width: 100%; flex: 1 1 100%; }
}
</style>
