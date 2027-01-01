# Architettura

**Quando leggerlo**: per orientarti nello stack, nella struttura delle cartelle, nell'albero dei componenti o nei flussi principali (apertura scheda, salvataggio, generazione e rigenerazione delle sedute, modifica e approvazione, sincronizzazione con Intervals.icu, feedback settimanale) prima di toccare codice.

## Scopo e perimetro

PCoach è uno strumento di lavoro per un singolo coach (allenatore) che segue più atleti. Permette di tenere una scheda per ciascun atleta (identità, discipline praticate, soglie, stato di allenamento, obiettivi, vincoli, note), di generare le sedute con l'assistenza di Claude, di rivederle, approvarle e ripianificarle senza perdere lo storico, di inviarle al calendario Intervals.icu dell'atleta, di sincronizzare i carichi di allenamento da Intervals.icu e di ricevere un confronto automatico tra piano e reale ogni settimana.

Applicazione con un solo coach, in beta, con un link non condiviso pubblicamente. Un atleta può entrare solo se il coach lo invita, e vede solo ciò che il coach gli ha mandato e i suoi dati, e può dire come sta, che non riesce o com'è andata ([decisioni/0101](decisioni/0101-accesso-degli-atleti.md), [0102](decisioni/0102-pagine-dell-atleta.md), [0103](decisioni/0103-l-atleta-risponde.md)). Non è un prodotto multi-tenant.

**Cosa NON è**:
- Non è una piattaforma multi-coach o multi-organizzazione: c'è un solo utente coach, e gli atleti non vedono nulla degli altri.
- Non è un sistema di allenamento in tempo reale: i carichi arrivano da Intervals.icu con la cadenza della sincronizzazione.
- Non è un sostituto del giudizio del coach: piano e feedback generati da Claude sono una bozza da rivedere, non un output automatico definitivo.

**Glossario**:
- **Atleta**: una persona seguita dal coach, rappresentata da una scheda (`AthleteTrainingProfile`).
- **Scheda**: l'insieme dei dati di un atleta, salvato come riga nella tabella `athletes` (colonna `data`, formato JSON validato dallo schema — vedi [modello-dati.md](modello-dati.md)).
- **Seduta** (`workouts`): un singolo allenamento pianificato, con identità stabile, data, disciplina, struttura (step e ripetute) e tre stati separati: approvazione, esecuzione, sincronizzazione — vedi [modello-dati.md](modello-dati.md#sedute-e-piani).
- **Piano** (`training_plans`): un periodo di programmazione che raggruppa sedute. Un solo piano è attivo per atleta; una rigenerazione chiude il piano attivo e ne apre uno nuovo, senza cancellare nulla.
- **Generazione** (`plan_generations`): una proposta di sedute prodotta da Claude, salvata prima di essere applicata.
- **Feedback (settimanale)**: valutazione di una settimana. PCoach abbina le sedute approvate alle attività di Intervals.icu e calcola esiti e metriche; Claude ne scrive il testo; il coach lo rivede e lo approva prima che arrivi all'atleta.
- **CTL** (Chronic Training Load): carico di allenamento cronico, media mobile a lungo termine del carico giornaliero.
- **ATL** (Acute Training Load): carico di allenamento acuto, media mobile a breve termine del carico giornaliero.
- **TSB** (Training Stress Balance): equilibrio tra forma e affaticamento, calcolato come `round((CTL − ATL) × 10) / 10`.

## Stack

- **Frontend**: Vue 3 (Composition API, `<script setup>`), Vite, Pinia (store), `vue-router` (navigazione, cronologia a hash), TypeScript, `lucide-vue-next` (icone).
- **Tipi**: generati automaticamente dallo schema JSON tramite `json-schema-to-typescript` (script `npm run gen:types` — vedi [sviluppo-deploy.md](sviluppo-deploy.md)), per evitare disallineamenti manuali tra schema e codice.
- **Backend**: Supabase (Postgres + REST autogenerata tramite `@supabase/supabase-js`), più Edge Functions (Deno) per operazioni che richiedono un segreto lato server — vedi [backend.md](backend.md).
- **Integrazioni esterne**: Intervals.icu, Anthropic Claude — vedi [integrazioni.md](integrazioni.md).
- **Hosting**: GitHub Pages, build statica via GitHub Actions — vedi [sviluppo-deploy.md](sviluppo-deploy.md).
- **PWA**: l'app è installabile come Progressive Web App (manifest + icone), senza uso offline; il solo Service Worker, `public/push-sw.js`, riceve le notifiche ([decisioni/0098](decisioni/0098-notifiche-sul-dispositivo.md)) — vedi [sviluppo-deploy.md](sviluppo-deploy.md).

## Struttura delle cartelle

```
app/
  src/
    components/
      ui/        Componenti generici riutilizzabili (toast, dialog di conferma, IconButton, sezioni comprimibili, indice, guida, stato del salvataggio, ...)
      domain/    Componenti specifici del dominio PCoach (scheda atleta, sidebar, grafico carico, ...)
      athlete/   Pagine di chi entra con un invito: invito, informativa, Oggi, Settimana, Gara, Messaggi, «I tuoi dati»
      shell/     Cornice della nuova interfaccia (AppShell.vue) e scelta della pagina iniziale (HomePage.vue)
    composables/ Logica riutilizzabile con stato reattivo (toast, dialog di conferma, stato mobile sidebar, invio del piano, livelli nella query dell'URL, ...)
    constants.ts Opzioni condivise tra componenti (discipline, obiettivi, ...), prompt predefiniti e helper di presentazione (formatDate, formatSigned, icone ed etichette delle discipline)
    domain/      Funzioni pure delle sedute (e test dei moduli condivisi del feedback): calendario e vincoli di disponibilità, settimane e ciclo di carico, minuti di ogni settimana e riallineamento delle sedute, storico di allenamento, avvisi sul piano, invio di un periodo a Intervals.icu, lettura della proposta di Claude e differenze di una rigenerazione, stati derivati
    stores/      Pinia: athletes.ts (schede atleti, CRUD, polling), workouts.ts (sedute, piani e stato di sincronizzazione dell'atleta aperto), reviews.ts (valutazioni settimanali dell'atleta aperto), todo.ts (cosa c'è da fare per tutti gli atleti), absences.ts (assenze e limiti di tutti gli atleti), settings.ts (impostazioni globali del coach), auth.ts (sessione, e chi è entrato), own.ts (ciò che vede un atleta, solo in memoria)
    services/    Accesso a sistemi esterni: supabase.ts, intervals.ts (lettura del carico), intervalsSync.ts (Edge Function intervals-sync), feedback.ts (azioni del coach sulla Edge Function weekly-feedback), claude.ts, planPrompt.ts, notify.ts (Edge Function notify), access.ts (Edge Function athlete-access), own.ts (Edge Function athlete-app), download.ts (file scaricati dal browser)
    help/        fieldHelp.ts: testi d'aiuto dei campi, con cosa va a Claude; guide.ts: la guida di ogni gruppo di dati e «Come si fa un piano» (verificati da fieldHelp.test.ts)
    version.ts   Versione, commit e data della build (iniettati da vite.config.ts, ADR 0036)
    schema/      athlete_profile.schema.json (sorgente di verità, vedi modello-dati.md), types.generated.ts (generato, non modificare a mano)
    styles/      tokens.css (variabili di design), base.css (stili globali), next.css (nuova interfaccia, solo con la classe `next-ui`)
  public/
    favicon.svg, .ico       Icona della scheda del browser
    icons/2/                Icone dell'app installata e delle notifiche (sviluppo-deploy.md)
    push-sw.js              Service Worker delle notifiche, e di nient'altro
  e2e/                      Test end-to-end Playwright con backend finto in memoria
  index.html, main.ts, App.vue  Bootstrap applicazione
  src/router.ts             Rotte e guardie di navigazione (modifiche non salvate)
supabase/
  functions/claude-proxy/     Edge Function: proxy verso l'API Claude
  functions/intervals-sync/   Edge Function: anteprima e invio delle sedute al calendario Intervals.icu, lettura e allineamento delle zone
  functions/weekly-feedback/  Edge Function del feedback settimanale: schedulata e azioni del coach
  functions/athlete-checks/   Edge Function: controllo degli atleti su Intervals.icu, ogni 30 minuti
  functions/athlete-access/   Edge Function: inviti, password e consenso degli atleti
  functions/athlete-app/      Edge Function: ciò che un atleta vede di sedute, gare e messaggi, e ciò che dice al coach
  functions/notify/           Edge Function: notifiche sui dispositivi del coach e degli atleti, ogni 30 minuti
  functions/_shared/version.ts  Versione delle Edge Function, la stessa dell'app (ADR 0036)
  functions/_shared/workouts/ Moduli puri condivisi con l'app (alias @shared): calendario, settimana di un piano, struttura della seduta, conversione per Intervals.icu, soglie e zone con le loro differenze da Intervals.icu, classificazione della sincronizzazione
  functions/_shared/access/   Codice dell'invito, regole della password, a che punto è l'ingresso, blocco per consenso ritirato, che cosa vede l'atleta (ownView.ts, readOwn.ts, ownLoad.ts), che cosa scrive (reports.ts) e che cosa propone (proposals.ts)
  functions/_shared/push/     Moduli puri delle notifiche: che cosa dire e quando, al coach (notices.ts) e all'atleta (athleteNotices.ts), cifratura e firma (webpush.ts)
  functions/_shared/feedback/ Moduli puri del feedback: parametri, periodo, normalizzazione, abbinamento, contratto, output di Claude, pipeline a stati
  functions/_shared/claude/   Modelli Claude ammessi e parametri comuni delle chiamate (app, claude-proxy, weekly-feedback)
  migrations/0001_enable_rls.sql  is_coach() + policy RLS su athletes/app_settings
  migrations/0002_move_is_coach_private.sql  sposta is_coach() nello schema private (non esposto)
  migrations/0003_baseline_tables.sql  definizione versionata di athletes e app_settings
  migrations/0004_workouts.sql  tabelle delle sedute, trigger di revisione e cronologia, RLS, apply_plan_generation
  migrations/0005_remove_legacy_import.sql  rimozione dell'import dei piani salvati nella scheda (concluso)
  migrations/0006_generation_kind_continue.sql  tipo di generazione «continue» (prosecuzione del piano)
  migrations/0007_weekly_reviews.sql  valutazioni settimanali, rigenerazione, soglie del feedback
  migrations/0008_generation_trace.sql  tracciabilità delle generazioni, rifiuto delle date passate, claude_key_configured
  migrations/0009_completion_details.sql  esito e dati dell'attività (RPE compreso) sulle sedute svolte
  migrations/0010_weekly_feedback_cron_timeout.sql  job orario del feedback, con attesa della risposta fino a 150 s
  migrations/0011_zone_models.sql  modelli di zone per allineare Intervals.icu a PCoach
  migrations/0012_workout_sync_hash.sql  impronta del contenuto inviato a Intervals.icu
  migrations/0013_athlete_checks.sql  controllo periodico degli atleti su Intervals.icu
  migrations/0014_weekly_reviews_coach_text.sql  testo della bozza del feedback corretto dal coach
  migrations/0015_claude_sonnet_5_5.sql  modello di Claude salvato allineato al nuovo predefinito
  migrations/0016_activity_rpe_manuale.sql  RPE indicato dal coach per le sedute segnate a mano (solo il commento della colonna)
  migrations/0017_solo_5_e_7_zone.sql  pulizia dei modelli a 3 zone e delle soglie d'intensità per sistema di zone
  migrations/0018_niente_email_del_feedback.sql  via l'invio email del feedback: impostazione e stato di consegna
  migrations/0019_completed_activity_manuale.sql  attività creata da PCoach per le sedute segnate a mano (solo il commento della colonna)
  migrations/0020_scelta_attivita.sql  attività scelte dal coach per una seduta
  migrations/0021_ciclo_ripartito.sql  scelta «Riparti da carico 1» salvata con la generazione
  migrations/0022_cronologia_scelta_attivita.sql  scelta delle attività nella cronologia della seduta
  migrations/0023_minuti_decisi_dal_coach.sql  minuti decisi dal coach salvati con la generazione, regole di «Minuti e carico»
  migrations/0024_ripianifica_mirata.sql  update_workouts: contenuto di sedute esistenti e settimane del piano, tutto o niente
  migrations/0025_impronta_evento_remoto.sql  impronta dell'evento su Intervals.icu dopo l'invio
  migrations/0026_rigenera_non_riuscito.sql  restore_weekly_review: il feedback di prima torna se «Rigenera» non riesce
  migrations/0027_un_invio_alla_volta.sql  send_locks e take_send_lock: un invio alla volta per atleta; attività corretta nella cronologia
  migrations/0028_assenze_e_limiti.sql  athlete_absences, athlete_limits e save_absence: assenze e limiti salvati insieme alle loro sedute
  migrations/0029_notifiche_e_gare.sql  chiavi, dispositivi e cose già dette delle notifiche, race_events, orologio e gare trovate in athlete_checks
  migrations/0030_accesso_atleti.sql  athlete_access e athlete_consents, my_role, nome e contatto dell'informativa
  migrations/0031_pagine_atleta.sql   athlete_access.activities_read_at
  migrations/0032_segnalazioni.sql    athlete_moods, athlete_reports, session_reports; workouts.completed_by_athlete e athlete_rpe; athlete_absences.days_at
  migrations/0033_proposte.sql        athlete_proposals, push_athletes, push_subscriptions.athlete_id; toglie my_profile
  config.toml                 Impostazioni delle Edge Function lette dal CLI
.github/workflows/deploy.yml  Build + pubblicazione su GitHub Pages
```

Nessuna chiamata di rete viene fatta direttamente nei componenti `.vue`: ogni accesso a Supabase, Intervals.icu o Claude passa da `services/`.

## Diagramma dei componenti

```
App.vue
  ├─ athlete/InvitePage.vue     (rotta `#/invito/:codice`, si apre anche senza essere entrati)
  ├─ LoginView.vue              (form email+password, mostrato se non autenticato)
  ├─ (entrato, ma non il coach) athlete/AthleteApp.vue  (informativa o «I tuoi dati»; nessuno store del coach)
  ├─ (coach, «Nuova interfaccia» accesa: composables/useNextUi.ts)
  │  └─ shell/AppShell.vue        (testata con il menu degli atleti, pulsante principale, viste di Squadra o pagine dell'atleta, avviso di rete;
  │       │                        riceve «Salva» e lo stato del salvataggio in #shell-actions e #shell-status)
  │       └─ <RouterView>         (le stesse pagine di sotto; la rotta «/» mostra domain/SquadPage.vue)
  └─ (coach)
     ├─ domain/AthleteSidebar.vue
     │    ├─ «Da fare» con il contatore globale, "Nuovo atleta" + lista atleti (nome, discipline e ultimo TSB)
     │    ├─ pallino di stato connessione (useConnectionStatus)
     │    └─ footer compatto: IconButton "Impostazioni" + IconButton "Esci" (auth.signOut)
     ├─ <RouterView> (router.ts): una delle tre pagine seguenti
     ├─ domain/AthleteEditor.vue  (/atleta/:id/:tab e /atleta/nuovo: header sticky con "Salva", viste Panoramica / Piano / Feedback / Profilo / Anomalie)
     │    ├─ Panoramica
     │    │    ├─ domain/LoadMetricsChart.vue   (grafico CTL/ATL/TSB, tooltip, legenda con valori attuali)
     │    │    └─ oggi                          (domain/WorkoutRow.vue in sola lettura, collegamento al Piano)
     │    ├─ Feedback: domain/FeedbackTab.vue   (i feedback li legge la scheda: numero sulla tab e anomalie)
     │    │    └─ domain/WeeklyReviews.vue      (l'ultima settimana, poi le precedenti, chiuse)
     │    │         ├─ domain/AdherenceTrend.vue (aderenza delle ultime 8 settimane, una barra-pulsante per settimana)
     │    │         └─ domain/FeedbackWeek.vue  (una settimana: sedute con il giudizio, messaggio salvato in automatico,
     │    │              │                        dettagli richiudibili)
     │    │              ├─ domain/NextWeek.vue  (la settimana che inizia: segnali e «Riduci»)
     │    │              │    └─ domain/ReduceWeekDialog.vue (prima e dopo, poi invio con SendReport)
     │    │              └─ domain/FeedbackWeekData.vue (volume, intensità, benessere e carico)
     │    ├─ Piano: domain/PlanTab.vue          (settimana o storico filtrabile)
     │    │    ├─ domain/WorkoutRow.vue         (riga di una seduta: StructureBar mini + WorkoutBadges)
     │    │    ├─ domain/WorkoutDrawer.vue      (pannello della seduta: visualizzazione o modifica, frecce della settimana, esecuzione, testo per Intervals.icu in modifica, cronologia)
     │    │    │    ├─ domain/WorkoutView.vue   (seduta in sola lettura: cifre, struttura collegata alla barra, tempo per zona; zone in watt e passo da domain/zoneTargets.ts)
     │    │    │    ├─ domain/MarkDoneDialog.vue (conferma di «Segna come svolta» con l'RPE; scala e messaggio per l'atleta in domain/rpe.ts)
     │    │    │    ├─ domain/AddRpe.vue («Aggiungi RPE» a un'attività che non ce l'ha; anche nel Feedback)
     │    │    │    └─ domain/StepEditor.vue    (editor della struttura, StepFields per ogni step)
     │    │    ├─ domain/RegenerateDialog.vue   (genera o ripianifica: parametri, proposta di Claude, anteprima delle differenze)
     │    │    ├─ domain/WeeksOutlook.vue       (nel dialogo di generazione: ore delle ultime settimane e fasi delle nuove)
     │    │    ├─ domain/MinutesTable.vue       (nel dialogo di generazione: minuti decisi dal coach, per settimana e disciplina)
     │    │    ├─ domain/MinutesWhy.vue         (sotto la tabella: il conto del livello e il motivo di ogni settimana)
     │    │    ├─ domain/UpdatePreview.vue      (anteprima di «Ripianifica» solo i minuti o solo la qualità, con la scelta delle sedute)
     │    │    ├─ domain/HardWeeks.vue          (nell'anteprima: minuti da Z4 in su di ogni settimana, prima e dopo)
     │    │    ├─ domain/SendReport.vue         (nel dialogo di generazione: avanzamento ed esito di «Applica e invia»)
     │    │    ├─ domain/SyncWeekDialog.vue     (Sincronizza settimana: anteprima, scelte, esito per riga)
     │    │    └─ con la nuova interfaccia, al posto di settimana, pannello e «Sincronizza»:
     │    │         ├─ domain/WeekPage.vue       (la settimana; domain/SessionPanel.vue per la seduta scelta, domain/SessionShape.vue per i disegni)
     │    │         ├─ domain/SessionEditor.vue  (modifica completa a blocchi, con salvataggio automatico; domain/SessionHistory.vue per la cronologia)
     │    │         ├─ domain/SendReviewDialog.vue (riepilogo prima di ogni invio, da composables/useSendReview.ts e domain/sendReview.ts)
     │    │         └─ domain/PlanPage.vue       (genera, prosegui, ripianifica, al posto di RegenerateDialog; logica comune in composables/usePlanMaker.ts)
     │    │              ├─ scelte: domain/PlanMinutesRows.vue o PlanKeepWeeks.vue, accanto a PlanChoices.vue; PlanMinutesDialog.vue
     │    │              ├─ proposta: domain/PlanProposal.vue, accanto a PlanProposalSession.vue o PlanProposalWeek.vue (da domain/planView.ts)
     │    │              └─ finestre: domain/PlanManualDialog.vue, PlanDiscardDialog.vue, PlanApplyDialog.vue; esito in SendReport.vue
     │    ├─ con la nuova interfaccia, al posto di Panoramica, Feedback e storico, con domain/AthleteNow.vue in cima
     │    │  (conti di ogni settimana da composables/useWeekResults.ts e domain/weekResult.ts, gli stessi di Squadra e Settimana):
     │    │    ├─ domain/FeedbackPage.vue      (una settimana: domain/SessionRows.vue; messaggio in domain/FeedbackMessage.vue,
     │    │    │                                regole in domain/reviewMessage.ts, «Rigenera» in domain/RewriteDialog.vue)
     │    │    ├─ domain/PathPage.vue          (Percorso: domain/PathChart.vue e domain/PathWeekDetail.vue, da domain/pathWeeks.ts)
     │    │    └─ domain/HistoryPage.vue       (Storico, da domain/historyWeeks.ts)
     │    ├─ Profilo: ui/PageSection.vue per ogni sezione, ui/SectionNav.vue (indice), ui/GuidePanel.vue (?guida=);
     │    │    l'editor tiene ordine, riepiloghi e stato condiviso, il contenuto di ogni sezione è una componente
     │    │    ├─ domain/ProfileIdentity.vue, ProfileIntervals.vue (ui/PasswordField.vue), ProfileDisciplines.vue
     │    │    ├─ domain/ProfileThresholds.vue  (disciplina in v-model; domain/MetricLogList.vue per le rilevazioni)
     │    │    ├─ domain/ProfileTrainingStatus.vue, ProfileGoals.vue, ProfileConstraints.vue, ProfileMethodology.vue
     │    │    └─ note libere ed esporta/elimina, direttamente nell'editor
     │    ├─ con la nuova interfaccia, al posto del Profilo: domain/ProfilePage.vue (Scheda, da domain/profileView.ts)
     │    │    ├─ domain/ProfileRows.vue (ciò che si legge), ProfileThresholdPart.vue (MeasurePick.vue), ProfileRacePart.vue,
     │    │    │    ProfileDaysPart.vue, ProfileMorePart.vue (ciò che si cambia; campi in ui/FormField.vue), PartGuide.vue
     │    │    └─ domain/NewAthletePage.vue  (/atleta/nuovo, in quattro passi)
     │    ├─ sopra la pagina, da `?dialogo=`: domain/AbsenceFlow.vue (assenze, limiti, rientro) e domain/RaceFlow.vue
     │    │    (gare sul calendario: domain/RaceDialog.vue; quelle scritte dall'atleta sono in domain/ProfileFoundRaces.vue)
     │    └─ Anomalie: domain/AnomaliesTab.vue  (elenco da useAthleteAnomalies; differenze con Intervals.icu da useIcuAlignment,
     │         le stesse della Scheda: domain/WhichValue.vue)
     ├─ shell/HomePage.vue        (/: domain/TodoPage.vue, da stores/todo.ts e domain/todo.ts; con la nuova interfaccia
     │                             domain/SquadPage.vue, da stores/todo.ts e domain/squad.ts)
     └─ domain/SettingsView.vue   (/impostazioni: domain/SettingsPanel.vue; con la nuova interfaccia domain/SettingsPage.vue)
  ui/ConfirmDialog.vue + ui/ToastHost.vue  (montati una volta in App.vue, pilotati da composables condivisi)
```

Ogni componente `domain/` incapsula markup e stato locale di una sezione; lo stato condiviso (schede atleta, impostazioni, sessione) vive nei store Pinia, mai passato per prop attraverso più livelli.

Il drawer della sidebar su mobile (backdrop cliccabile, Esc, scroll-lock, gestione del focus) è interamente gestito dal composable `app/src/composables/useMobileSidebar.ts`, non da `App.vue` — vedi [design-ui.md](design-ui.md) per le regole mobile.

## Flussi principali

**Navigazione e modifiche non salvate** (decisione in [decisioni/0023](decisioni/0023-navigazione-router-modifiche-non-salvate.md))

| Rotta | Pagina |
|---|---|
| `#/` | «Da fare» per tutti gli atleti; con la nuova interfaccia «Squadra», con `?filtro=da-fare` per vedere solo chi ha qualcosa da fare |
| `#/impostazioni` | Impostazioni |
| `#/invito/:codice` | la pagina di un invito, l'unica che si apre senza essere entrati |
| `#/atleta/nuovo` | bozza di un nuovo atleta |
| `#/atleta/:id/:tab` | scheda, con `tab` fra `panoramica`, `piano`, `feedback`, `profilo` e `anomalie`; `panoramica?feedback=<id>`, dei link salvati prima, apre la tab Feedback. Con la nuova interfaccia `piano` è la Settimana, `panoramica` il Percorso e `panoramica?vista=storico` lo Storico (`settimana`, `sport`, `esito`, `piano`) |

Il pannello della seduta, i dialoghi del piano e la guida sono parametri di query (`?seduta=<id>`, `?dialogo=genera|prosegui|ripianifica|sincronizza`, `?guida=<gruppo>`, composable `useQueryLayer`): «indietro» li chiude e un ricaricamento li riapre. Passare a un'altra seduta dal pannello (frecce della settimana, link a una seduta sostitutiva) sostituisce il parametro senza una nuova voce della cronologia. Altri parametri portano a un punto della pagina: `?feedback=<id>` (una settimana del feedback), `?sezione=<id>` (una sezione del Profilo o delle Impostazioni), `?settimana=<data>` (la settimana del Piano). Con la nuova interfaccia Scheda e Impostazioni aprono una parte con `?parte=<nome>` (`soglia-<sport>`, `gara-<numero>`, `giorni`…); `?sezione=` porta alla parte corrispondente, e `?campo=` al campo da correggere.

La guardia globale (`router.ts`) chiede «Salva e continua / Esci senza salvare / Resta» quando si lascia una scheda o le Impostazioni con modifiche non salvate; «Esci» fa la stessa domanda. Con «Resta» o con un salvataggio rifiutato la navigazione non avviene e la scheda, anche la bozza di un nuovo atleta, resta com'era: la bozza si chiude solo in `afterEach` di una navigazione completata (vue-router chiama `afterEach` anche per quelle annullate, con `failure`). La chiusura della pagina usa l'avviso del browser (`beforeunload` in `App.vue`). Il pannello della seduta e i dialoghi hanno guardie proprie: conferma per le modifiche della seduta, nessuna chiusura durante generazione, applicazione o sincronizzazione.

**Apertura scheda + sincronizzazione**
```
Sidebar (click atleta) → router.push('/atleta/:id') → AthleteEditor (watch sulla rotta) → store athletes.openAthlete(id)
  → sincrono: legge la scheda già in memoria (nessuna chiamata di rete); prima del primo caricamento mostra «Caricamento…»
  → popola il form (AthleteEditor.vue)
AthleteEditor.vue → watch su apertura atleta
  → se presente una chiave Intervals.icu, avvia sincronizzazione del carico (services/intervals.ts)
  → carica le sedute; con la chiave, legge le attività degli ultimi 14 giorni e segna come svolte le sedute abbinate con certezza (workouts.recordCompletions, _shared/feedback/completion.ts)
```
La sincronizzazione Intervals.icu all'apertura è innescata da un `watch` dentro `AthleteEditor.vue`, non dallo store — vedi [integrazioni.md](integrazioni.md) per i tre trigger lato client.

**Salvataggio**
```
AthleteEditor → store athletes.saveCurrent()
  → insert (scheda nuova) oppure update condizionato a updated_at noto (scheda esistente)
  → in caso di conflitto (nessuna riga aggiornata): avviso, nessuna sovrascrittura
  → in caso di errore: la scheda resta modificata, «Salva» resta attivo, l'elenco non cambia
```
Il salvataggio scrive comunque l'intero blob `data`, ma l'update è condizionato al valore di `updated_at` noto al momento dell'apertura/ultimo salvataggio (controllo di concorrenza ottimistico). Se un'altra sessione ha salvato nel frattempo, l'update non trova righe da modificare e il coach viene avvisato del conflitto invece di sovrascrivere silenziosamente. Rischio residuo e mitigazione completa in [limiti-roadmap.md](limiti-roadmap.md).

**Generazione e rigenerazione delle sedute**
```
PlanTab: con modifiche non salvate alla scheda chiede «Salva e genera» oppure «Genera con i dati salvati»
  → RegenerateDialog: data di ripartenza, settimane (il periodo finisce di domenica), minuti di ogni settimana, motivo, sedute da mantenere; usa la scheda salvata
  → storico delle ultime settimane da Intervals.icu, o dai feedback settimanali se non risponde
  → services/planPrompt.ts: istruzioni (regole fisse + preferenze del coach) e messaggio (dati calcolati)
  → plan_generations (status proposed, con il prompt inviato); la richiesta vive in stores/planRequests.ts, non nella pagina
  → services/claude.ts → claude-proxy → api.anthropic.com
  → claude-proxy scrive nella generazione risposta, modello effettivo, stop_reason e token, anche se la pagina è stata chiusa
  → risposta salvata nella generazione → domain/regeneration.ts parseProposal (date nel periodo, metrica per disciplina, sedute portate ai minuti decisi)
  → anteprima: regenerationDiff (mantenute, sostituite, aggiunte, tolte)
  → nella nuova interfaccia, ritocchi del coach alla proposta (domain/proposalEdit.ts) e riepilogo prima di applicare e inviare
  → conferma del coach → rpc apply_plan_generation (una transazione)
  → con «Applica e invia»: approvazione, preview di tutte le settimane, apply una seduta alla volta (domain/sendPlan.ts)
```
La funzione SQL:
- chiude il piano attivo e ne apre uno nuovo;
- segna come «sostituite» le sedute non mantenute, che restano nello storico;
- inserisce le nuove sedute come bozze.

Rifiuta l'applicazione se nel frattempo una seduta è cambiata, se una seduta dalla data di ripartenza non è classificata, se la proposta è già stata applicata o se la data di ripartenza è ormai passata. Nulla prima della data di ripartenza o dopo la fine del periodo viene toccato, e le sedute svolte restano sempre.

Con «Solo i minuti» e «Solo la qualità» il percorso è diverso: si cambiano le stesse sedute con `update_workouts` ([integrazioni.md](integrazioni.md#ripianifica-mirata)).

Se non è configurata una chiave Claude, il prompt viene copiato negli appunti e la risposta si incolla nel dialogo. Dettagli in [backend.md](backend.md#funzioni-sql-delle-sedute) e [integrazioni.md](integrazioni.md#claude-generazione-delle-sedute).

**Modifica e approvazione di una seduta**
```
PlanTab → WorkoutDrawer (bozza locale) → store workouts.update(id, patch)
  → update ... eq("revision", revisione nota)
  → trigger: revisione +1 se cambia il contenuto, evento in workout_events
```
Se nessuna riga viene aggiornata, la seduta è cambiata altrove: lo store ricarica i dati e il coach riapplica le modifiche. Approvare cambia solo lo stato e non invia nulla a Intervals.icu.

**Sincronizza settimana**
```
PlanTab → SyncWeekDialog → Edge Function intervals-sync (preview): eventi della settimana, eventi spariti, sedute svolte
  → classifyWeek (modulo condiviso): da creare, da aggiornare, conflitti, da rimuovere, escluse
  → conferma del coach → nuova lettura: se è cambiato qualcosa si torna all'anteprima → intervals-sync (apply) una seduta alla volta → workout_sync + workout_events
```
Dettagli e regole in [integrazioni.md](integrazioni.md#intervalsicu-sincronizzazione-delle-sedute).

**Assenza o limite** (nuova interfaccia, [decisioni/0097](decisioni/0097-assenze-limiti-rientro.md))
```
Settimana, Scheda o Squadra → AbsenceFlow (?dialogo=assenza | limite | rientro) → AbsenceDialog o ReturnDialog
  → absenceRows, restoreRows, returnRows (domain/absenceChanges.ts): una proposta per seduta, decide il coach
  → save_absence: assenza e sedute insieme, tutto o niente
  → SendReviewDialog: le sedute con intervals-sync (apply), poi l'assenza (absence_apply)
```
Quanto tempo c'è in un giorno e che cosa conta lo dice un modulo solo, `_shared/workouts/absences.ts`. Quanto cambia un piano lo calcola `domain/absencePlan.ts`; `_shared/feedback/absent.ts` dice quali settimane il feedback non confronta.

**Feedback settimanale**
```
pg_cron (ogni ora, service-role da Vault) → Edge Function weekly-feedback
  → il lunedì dall'ora configurata: una valutazione «pending» per atleta (settimana appena conclusa),
    al posto di quella anticipata non ancora approvata e non corretta dal coach
  → coda: analisi deterministica (_shared/feedback: abbinamento, metriche, qualità dei dati)
  → Claude scrive il testo come output strutturato a schema fisso → validazione → «draft»
Coach (tab Feedback, FeedbackWeek.vue) → rivede giudizi e limitazioni, corregge il testo
  → se serve, «Riduci la settimana» (domain/reduceWeek.ts → update_workouts → invio)
  → il testo corretto si salva da solo in weekly_reviews.coach_text (RLS; in bozza e, con la nuova interfaccia, da approvato)
  → «Approva» (weekly-feedback, action approve) → messaggio definitivo, che il coach consegna all'atleta;
    corretto dopo, vale quello di prima finché il coach non approva di nuovo
  → oppure «Rigenera» (nuova revisione); il coach non crea feedback: li crea solo pg_cron
```
Dettagli in [backend.md](backend.md#weekly-feedback-edge-function) e [integrazioni.md](integrazioni.md#claude-feedback-settimanale). Motivazioni in [decisioni/0019](decisioni/0019-feedback-analisi-deterministica-approvazione.md).

## Convenzioni di codice

- **Componenti**: `<script setup lang="ts">`, logica in cima, template sotto. Componenti generici e privi di conoscenza del dominio in `components/ui/`; componenti che conoscono `AthleteTrainingProfile` o altre strutture di dominio in `components/domain/`.
- **Store (Pinia)**: un solo store per area di responsabilità (`athletes`, `workouts`, `settings`, `auth`). Le letture e le scritture sul database passano dalle azioni degli store. Le chiamate che orchestrano un flusso in più passi verso un servizio esterno (Claude per la generazione, `intervals-sync` per la sincronizzazione) partono dal componente che guida il flusso (`RegenerateDialog`, `SyncWeekDialog`) tramite `services/`, mai con un `fetch` diretto. Fanno eccezione i passi legati a una sola seduta, che restano nello store `workouts`, sempre tramite `services/`: `recordCompletions` (attività recenti) e `markDone`/`markUndone` (attività di una seduta segnata a mano).
- **Services**: wrapper sottili attorno a un sistema esterno (Supabase, Intervals.icu, Claude). Restituiscono dati già nella forma attesa dall'app o un esito esplicito di errore (es. `{ ok: false, error }`), non lanciano eccezioni non gestite verso i componenti.
- **Composables**: logica con stato reattivo riutilizzabile tra più componenti (es. toast, dialog di conferma, stato mobile sidebar). Quando la stessa logica è esprimibile come funzione pura (senza stato Vue), si preferisce una funzione pura testabile con Vitest a un composable, riservando i composable ai casi che hanno davvero bisogno di stato reattivo o lifecycle.
- **Gestione errori**: gli errori verso l'utente passano dal sistema di toast (`showToast(msg, "error")`, o `showResultToast` per gli esiti `{ ok, message }` degli store); le azioni distruttive (eliminazione atleta, scarto di una bozza con dati, annullamento o eliminazione di una seduta) richiedono conferma esplicita tramite `useConfirmDialog`, mai `window.confirm`/`alert` nativi. Le rimozioni da Intervals.icu si confermano solo nel dialogo «Sincronizza settimana».
- **Codice condiviso con le Edge Function**: i moduli puri in `supabase/functions/_shared/workouts/` non hanno dipendenze e importano i moduli vicini con l'estensione `.ts`, richiesta da Deno. L'app li importa con l'alias `@shared`, configurato in `vite.config.ts` e `tsconfig.app.json`.
- **Naming**: identificatori di codice in inglese (variabili, funzioni, nomi di file); testo visibile all'utente, commenti e messaggi in italiano.

## Come aggiungere un campo al modello dati

1. Modificare `app/src/schema/athlete_profile.schema.json` (unica sorgente di verità — vedi [modello-dati.md](modello-dati.md)).
2. Se il nuovo campo richiede un valore di default per le schede esistenti, incrementare `schema_version` e aggiornare le schede salvate: con una migrazione SQL una tantum sul blob `athletes.data`, oppure con una funzione di migrazione applicata in `athletes.loadAthletesFromSupabase()`. Oggi non ne esiste nessuna: tutte le schede sono alla versione corrente.
3. Rigenerare i tipi: `npm run gen:types` (dentro `app/`).
4. Aggiornare `blankProfile()`/i default usati per le nuove schede.
5. Aggiornare il componente del form interessato (`components/domain/AthleteEditor.vue` o un suo sotto-componente).
6. Documentare il campo in [modello-dati.md](modello-dati.md).

## Come aggiungere una nuova integrazione esterna

1. Creare un nuovo file in `services/` dedicato all'integrazione (stesso pattern di `intervals.ts`/`claude.ts`): funzioni che incapsulano le chiamate HTTP e restituiscono dati già normalizzati o un esito di errore esplicito.
2. Se l'integrazione richiede un segreto che non deve mai arrivare al browser, passare da una Edge Function dedicata (come `claude-proxy`), non da una chiamata diretta dal client.
3. Aggiungere i campi di configurazione necessari (chiavi, stato di connessione) al modello dati o a `app_settings`, a seconda che siano per-atleta o per-coach.
4. Documentare endpoint, autenticazione e limiti noti in [integrazioni.md](integrazioni.md).
