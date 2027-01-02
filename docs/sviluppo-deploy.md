# Sviluppo e deploy

**Quando leggerlo**: per configurare l'ambiente locale, eseguire test/build, o capire come viene pubblicata l'app.

## Setup locale

```
cd app
npm install
cp .env.example .env   # se presente; altrimenti creare .env con le due variabili sotto
npm run dev
```

**Variabili d'ambiente** (`app/.env`, non tracciato in git):
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Senza queste due variabili l'app parte comunque (`configured` risulta `false` nei services), ma login e ogni funzionalità che tocca Supabase restano disabilitati.

## Rigenerare i tipi dallo schema

```
npm run gen:types
```

Rigenera `app/src/schema/types.generated.ts` da `app/src/schema/athlete_profile.schema.json` (`json-schema-to-typescript`). Il file generato non va mai modificato a mano (lo dichiara anche il banner comment generato automaticamente). Vedi [modello-dati.md](modello-dati.md) e [architettura.md](architettura.md#come-aggiungere-un-campo-al-modello-dati).

## Test

```
npm run test
```

Esegue Vitest (`vitest run`) sui file `src/**/*.test.ts`: 1094 test in 93 file al 2 gennaio 2027. Il dettaglio per file lo dà `npx vitest run --reporter=verbose`. Coprono:
- domini puri delle sedute e del feedback, compresi i moduli condivisi con le Edge Function: calendario, struttura, conversione per Intervals.icu, zone e soglie, pipeline del feedback;
- minuti di ogni settimana, livello proposto e riallineamento delle sedute;
- scelta della qualità (metodologia, gara, ultime sedute) e «Ripianifica» solo i minuti o solo la qualità;
- giudizio delle sedute, ripetute lette da tracce simulate e «Riduci la settimana»;
- «Applica e invia»: ordine degli invii, rimozioni che aspettano la sostituta, sedute che restano ferme;
- invii a Intervals.icu con risposte perse: una sola creazione, ora dell'atleta mantenuta (`sendOnce.test.ts`);
- che cosa aveva l'atleta sul calendario: sedute mai inviate, versione inviata, attività corretta da sola, eventi rimasti (`calendarTruth.test.ts`);
- storico di allenamento, gare cambiate, sedute che non stanno più nei giorni dell'atleta e soglie vecchie;
- prompt della generazione e testi d'aiuto: cosa va a Claude, voci della guida ed etichette citate;
- stati delle sedute, Feedback, Percorso e Storico, righe della Scheda, controllo periodico su Intervals.icu e unione del carico;
- durata, pausa e persistenza dei toast (`useToast.test.ts`);
- righe, ordine, etichette e pulsante principale di «Squadra» (`squad.test.ts`);
- contrasti dei token di colore nei due temi, `color-scheme` e nessun colore scritto fuori da `tokens.css`;
- coerenza della versione fra `package.json`, `_shared/version.ts` e `CHANGELOG.md` (`version.test.ts`).

Il conteggio descrive solo lo stato corrente; l'evoluzione nel tempo è nel [CHANGELOG.md](../CHANGELOG.md).

Da Git Bash su Windows Vitest può non partire («Cannot read properties of undefined (reading 'config')» su ogni file, prima di qualunque test): il percorso della cartella arriva a Node in una forma diversa da quella che usa Vite. Da PowerShell o dal prompt dei comandi, nella cartella `app`, gli stessi test passano.

### Test end-to-end

```
npx playwright install chromium   # una volta sola
npm run test:e2e
```

Playwright (`playwright.config.ts`, cartella `app/e2e/`) avvia Vite sulla porta 5181 con un URL Supabase fittizio. `e2e/mockBackend.ts` intercetta tutte le richieste:
- una PostgREST minima in memoria;
- le funzioni SQL `apply_plan_generation` e `update_workouts`;
- le Edge Function `claude-proxy`, `intervals-sync` e `weekly-feedback` (approvazione);
- le letture dirette di Intervals.icu.

Nessuna chiamata raggiunge Supabase, Claude o Intervals.icu. La data è fissata al 10 ottobre 2026 con `page.clock`.

827 test, ognuno su un progetto desktop e uno mobile (1654 in tutto al 2 gennaio 2027), in ventisette file:
- `plan.spec.ts`: che cosa fa il piano: una sostituta che non parte, minuti, qualità e fasi che arrivano a Claude e si salvano, sedute bloccate o cambiate dopo la richiesta, dati non letti; e nella seduta watt, passo, svolta a mano, RPE e attività scelte;
- `navigation.spec.ts`: salvataggi non riusciti, uscite con modifiche da salvare, bozza di un nuovo atleta, messaggi e cursore dell'ingresso, indirizzi di prima;
- `trust.spec.ts`: stati veri e lavoro che non si perde ([decisioni/0088](decisioni/0088-stati-veri-e-niente-lavoro-perso.md)): seduta cambiata dall'atleta durante l'invio, messaggio fermo mentre Claude riscrive, scelte di «Ripianifica» che si ritrovano, letture fallite;
- `recovery.spec.ts`: ciò che succede quando qualcosa va storto a metà ([decisioni/0107](decisioni/0107-esci-da-un-dispositivo-e-correzioni.md)): risposte perse, pagine rimaste aperte, dati non riletti, finestre che restano;
- `calendar-truth.spec.ts`: ciò che l'atleta aveva sul calendario ([decisioni/0090](decisioni/0090-vale-cio-che-era-sul-calendario.md)): sedute rimaste più avanti da decidere, attività corretta, «ricontrolla» alla conferma, un invio alla volta, chiave fuori dal file esportato;
- `coherence.spec.ts`: doppio clic su «Genera la proposta», schema di carico non riconosciuto, generazione con modifiche non salvate, fuso non valido, sistema di zone nella Scheda, nell'editor e nelle Impostazioni;
- `profile.spec.ts`: campi che non si vedono e che un salvataggio conserva, rilevazioni e gare in ordine di data;
- `zones.spec.ts`: da 7 a 5 zone fino al primo invio, zone diverse da Intervals.icu, riga «Da sistemare» che porta dove si sistema, modelli di zone e Sweet Spot nelle Impostazioni;
- `feedback-ui.spec.ts`: testo che si salva da solo, non si salva o torna quello di Claude, «Rigenera» che non riesce, RPE mancanti, «Altri dati», aderenza settimana per settimana, «Riduci e invia» e «Riduci senza inviare»;
- `squad.spec.ts`: la Squadra ([decisioni/0091](decisioni/0091-nuova-interfaccia-squadra.md)): ordine e filtro, «+2», feedback approvati uno dopo l'altro, pulsante che non esegue nulla, menu degli atleti, «Salva» nella testata, senza rete, nessun atleta, «Esci»;
- `week.spec.ts`: Settimana, seduta, modifica e riepilogo ([decisioni/0092](decisioni/0092-settimana-seduta-e-riepilogo.md)): numero sul pulsante uguale alle righe, ordine d'invio, prima e dopo, «ricontrolla», tre errori di fila e «Riprova», scelte sulle sedute cambiate dall'atleta, − e +, modifica dei blocchi con salvataggio automatico e «Annulla», errori e uscita, settimana già vissuta, sedute segnate a mano, bozza eliminata, atleta senza chiave, rete lenta o ferma, seduta cambiata da un altro dispositivo, link a una seduta di un'altra settimana;
- `path.spec.ts`: Feedback, Percorso e Storico ([decisioni/0093](decisioni/0093-feedback-percorso-storico.md)): «Approva e copia», correzione dopo l'approvazione, copia non riuscita, «Rigenera» con che cosa correggere e testo di prima, RPE e «Segna come svolta» dalla riga, frase della settimana ridotta, stati senza messaggio, gara e settimane del Percorso, grafico da tastiera, filtri nell'indirizzo, annullate e sostituite, stessi numeri in ogni pagina, messaggio approvato intanto da un altro dispositivo;
- `planpage.spec.ts`: la pagina del piano ([decisioni/0094](decisioni/0094-il-piano-a-pagina-intera.md)): livello e celle fissate, due settimane tipo, sedute tenute, ordine di lettura, ritocchi salvati e ritrovati, scarto con il motivo, attesa altrove e dopo un ricaricamento, seduta bloccata intanto, uscita subito dopo la richiesta, attesa annullata, Claude che non risponde con la proposta di prima ancora lì, risposta incollata a mano, riepilogo e invio, invio bloccato, «Toglila», «indietro» dopo aver applicato, minuti scritti nella proposta, solo i minuti, solo la qualità, dati non letti;
- `profilepage.spec.ts`: Scheda, nuovo atleta e Impostazioni ([decisioni/0095](decisioni/0095-scheda-e-impostazioni-da-leggere.md)): rilevazione nuova, errore che apre la sua parte, «Annulla» e «Rimetti», gare e obiettivo, sedute che non ci stanno più, due settimane tipo, metodologia per tutti e solo sua, link di prima, due «Salva» di fila, eliminazione, quattro passi, valori predefiniti, Impostazioni e zone non lette, «indietro» e uscite con un valore sbagliato;
- `thresholds.spec.ts`: soglie, zone e rulli ([decisioni/0096](decisioni/0096-quale-valore-vale.md)): «Quale vale?» con una o più differenze, effetto prima di salvare e «Aggiorna anche Intervals.icu», invio delle sole sedute che partono o di tutte, rulli per tutti e per uno, avviso sui limiti cambiati, da 5 a 7 zone;
- `absences.spec.ts`: assenze, limiti e rientro ([decisioni/0097](decisioni/0097-assenze-limiti-rientro.md));
- `push.spec.ts`: notifiche da accendere, spegnere e provare, ciò che si legge quando non si può ([decisioni/0098](decisioni/0098-notifiche-sul-dispositivo.md)), e un dispositivo che cambia persona. Il servizio del browser è finto: una notifica vera si prova solo con l'app pubblicata;
- `races.spec.ts`: gare da e verso il calendario, orologio e vasca ([decisioni/0099](decisioni/0099-gare-orologio-vasca.md));
- `access.spec.ts`: accesso degli atleti ([decisioni/0101](decisioni/0101-accesso-degli-atleti.md)): invito copiato, annullato e rifiutato, che cosa manca per invitare, password, informativa, «I tuoi dati», ritiro e ripensamento, collegamento scaduto, risposta persa, coach che apre il collegamento, consenso ritirato senza più letture, e nessuna chiamata del coach con un atleta entrato;
- `own.spec.ts`: le pagine dell'atleta ([decisioni/0102](decisioni/0102-pagine-dell-atleta.md)): seduta di oggi con watt e parole, attività arrivate aprendo PCoach, settimana, gara, messaggi, riposo, assenza, senza rete, accesso tolto con l'app aperta, uscita, e niente di ciò che non è stato inviato (`ownState.ts`);
- `ownData.spec.ts`: «I tuoi dati» e «Il tuo carico» ([decisioni/0104](decisioni/0104-l-atleta-propone.md)): ciò che l'atleta scrive da solo, ciò che propone e ritira, gli errori al loro posto, senza rete, la risposta in Oggi e la copia dei dati (`ownState.ts`);
- `proposals.spec.ts`: le richieste dal lato del coach: da Squadra alla Scheda, messe, annullate, rimesse, rifiutate e salvate, ritirate mentre il coach decide, e l'atleta che cambia il peso mentre il coach scrive;
- `reports.spec.ts`: che cosa dice l'atleta e come risponde il coach ([decisioni/0103](decisioni/0103-l-atleta-risponde.md)): «Come stai?», «Non riesco», «L'ho fatta», senza rete, e da Squadra alla seduta spostata, lasciata o tolta con un'assenza, anche con la segnalazione che arriva a seduta aperta (`reportState.ts`);
- `a11y.spec.ts`: controllo automatico di accessibilità (vedi sotto) su tutte le schermate di `e2e/screens.ts`, nei due temi, più un controllo che axe sia attivo;
- `widths.spec.ts`: nessuno scorrimento orizzontale, della pagina o di una sua parte, e nessun testo sopra un altro, a dieci larghezze da 280 a 1440px, sulle stesse schermate dell'accessibilità ([decisioni/0071](decisioni/0071-nessuno-scorrimento-orizzontale.md));
- `ux.spec.ts`: ciò che vale in ogni pagina: titoli senza salti di livello e titolo della finestra, fuoco da tastiera mai sotto la testata o i pulsanti fissi, messaggi in basso, grafico del carico, valori fuori posto nelle Impostazioni.

`e2e/screens.ts` elenca le schermate controllate da `a11y.spec.ts` e `widths.spec.ts`: una schermata nuova si aggiunge lì. `e2e/squadState.ts` ha dieci atleti finti per «Squadra»; `e2e/weekState.ts` ha una settimana già vissuta, con ogni esito; `e2e/seasonState.ts` ha otto settimane passate, il piano fino a una gara A e tre feedback, visti da lunedì 12 ottobre (`onMonday`); `e2e/planState.ts` aggiunge nuoto e palestra e la risposta di Claude per quattro settimane.

Gli esiti finiscono in `test-results/`, non tracciata.

Gli e2e si eseguono con un solo worker (`npx playwright test --workers=1`): con due worker si sono visti timeout intermittenti sotto carico, non legati all'app.

### Controllo automatico di accessibilità

`a11y.spec.ts` usa `@axe-core/playwright` (axe-core 4.13, dipendenza di sviluppo) con le regole WCAG 2.0, 2.1 e 2.2 di livello A e AA (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`): una violazione fa fallire il test e il messaggio elenca regola ed elementi. Ognuna nel tema chiaro e scuro, su desktop e mobile.

Non è una prova di conformità WCAG: axe controlla ciò che si calcola (nomi, ruoli, attributi, contrasti, struttura). Tastiera, ordine e visibilità del focus, annunci ai lettori di schermo e comprensibilità restano verifiche manuali o test dedicati (`navigation.spec.ts`, `ux.spec.ts`). Le regole `best-practice` di axe non sono nel controllo: si usano per esplorare.

## Edge Function

Le funzioni in `supabase/functions/` si pubblicano sul progetto Supabase con il CLI, senza installarlo nel repository:

```
npx supabase login        # una volta, da un terminale normale: apre il browser
npx supabase functions deploy <funzione> [<funzione> ...] --remote=lykalqkkxckzsphlnhij --use-api
```

`--use-api` impacchetta la funzione sul server, senza Docker, caricando dal disco tutti i moduli importati. Il login va fatto fuori da Claude Code: il comando `!` non ha un terminale interattivo, e un token passato con `--token` resterebbe scritto nella conversazione. Lo strumento di deploy del MCP Supabase richiede invece il contenuto di ogni file nella richiesta: va bene solo per funzioni piccole. `intervals-sync` importa i moduli di `functions/_shared/workouts/` (zone comprese) e di `functions/_shared/feedback/` (abbinamento delle sedute svolte); `weekly-feedback` quelli di `functions/_shared/feedback/` e `functions/_shared/workouts/` (calendario e struttura). Vanno pubblicati insieme alla funzione, con nomi relativi (`../_shared/...`). Il CLI Deno non è installato: i tipi delle funzioni si controllano con `tsc` usando un'interfaccia minima per `Deno`, e la logica vive nei moduli condivisi, testati con Vitest.

`supabase/config.toml` dice quali funzioni non controllano il JWT di Supabase: solo `athlete-access` ([sicurezza.md](sicurezza.md#verifica-del-chiamante-nelle-edge-function)). Il CLI lo legge pubblicando; dopo, `verify_jwt` deve essere `false` lì e `true` nelle altre. Il file non descrive il resto del progetto: non si usa con `supabase config push`, che rimetterebbe i valori di base, iscrizioni pubbliche comprese.

L'ordine conta: prima le migrazioni (`supabase/migrations/`, in ordine numerico), poi le funzioni che leggono le nuove tabelle o colonne, infine l'app. `claude-proxy` e `weekly-feedback` importano anche `functions/_shared/claude/` (`models.ts`, `request.ts`). `athlete-checks` importa `functions/_shared/workouts/` (calendario, soglie, zone, `athleteChecks.ts`, `loadMetrics.ts`). `notify` importa `functions/_shared/push/`, `functions/_shared/feedback/` (periodo) e `functions/_shared/workouts/` (calendario). `athlete-app` importa `functions/_shared/access/`, `functions/_shared/feedback/` e `functions/_shared/workouts/`. Tutte importano `functions/_shared/version.ts` e restituiscono la versione nell'intestazione `x-pcoach-version` (vedi [§ Rilascio](#rilascio-di-una-versione)).

## Build

```
npm run build
```

Esegue `vue-tsc -b` (type-check, build incrementale) seguito da `vite build`. Un errore di tipo blocca la build.

## Pubblicazione su GitHub Pages

Workflow `.github/workflows/deploy.yml` ([decisioni/0036](decisioni/0036-versione-dell-app-e-rilasci.md)):
- un push su `main` esegue test e build, **senza pubblicare**;
- un tag `vX.Y.Z` pubblica quella versione; si può anche avviare a mano (`workflow_dispatch`) su un tag.

Actions usate: `actions/checkout@v7`, `actions/setup-node@v7`, `actions/upload-pages-artifact@v5`, `actions/deploy-pages@v5` (tutte su runtime Node.js 24).

1. Checkout, setup Node 22, `npm ci` (dentro `app/`, con cache su `package-lock.json`).
2. `npm run test`: un test fallito blocca la pubblicazione, compresa la coerenza della versione.
3. Solo sui tag: il tag deve essere `v` + la versione di `app/package.json`.
4. `npm run build`, con `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` presi dai **repository secrets** GitHub (non dal file `.env` locale).
5. Solo sui tag: upload di `app/dist` come artifact Pages, deploy e controllo che `version.json` in linea sia la versione del tag.

L'ambiente `github-pages` deve ammettere il deploy dai tag `v*` (Settings › Environments › github-pages › Deployment branches and tags).

## Password del coach dimenticata

PCoach non manda email. Da un terminale del computer, in `app/`, con l'accesso già fatto (`npx supabase login`):

```
npm run password
```

Chiede due volte la password nuova senza mostrarla e la salva su Supabase (`app/scripts/password-coach.mjs`). Trova da sé l'utente del coach, da `private.is_coach()`, e prende la chiave del server dal programma di Supabase: password e chiave non restano in un file, nei comandi o a schermo. Non funziona dentro Claude Code, dove non c'è un terminale interattivo. Chi ricorda la password la cambia dalle Impostazioni.

## Versione

Una sola fonte: `app/package.json` › `version`. `vite.config.ts` la passa all'app (`__APP_VERSION__`) con:
- il commit della build (`__APP_COMMIT__`: `GITHUB_SHA` in CI, `git rev-parse --short HEAD` in locale, con `-modificato` se ci sono modifiche non committate, `locale` senza git);
- la data di build.

`src/version.ts` le espone all'interfaccia (Impostazioni › Versione). La build scrive `dist/version.json` (`{ version, commit, builtAt }`). `supabase/functions/_shared/version.ts` ripete la versione per le Edge Function, e un test verifica che coincida.

## Rilascio di una versione

| Momento | Cosa si fa | Versione |
|---|---|---|
| Sviluppo | Ogni commit con codice e documenti di stato; la voce va in `## [Unreleased]` del CHANGELOG, nella categoria giusta | invariata |
| Preparazione (dopo la conferma del coach) | `Unreleased` diventa `## [X.Y.Z] — AAAA-MM-GG`; la versione si aggiorna in `app/package.json`, `package-lock.json` e `supabase/functions/_shared/version.ts`; si lascia `## [Unreleased]` vuoto in cima | incrementata, con SemVer come in [CHANGELOG.md](../CHANGELOG.md) |
| Pubblicazione | Nell'ordine: migrazioni, Edge Function (con `_shared/version.ts`), merge su `main`, tag annotato `vX.Y.Z` e push del tag. Messaggio del tag: «PCoach X.Y.Z», una riga vuota e il riepilogo della versione dal CHANGELOG, senza link | — |
| Verifica | Il workflow controlla `version.json`; in Impostazioni › Versione la versione del server coincide con quella dell'app | — |

La versione non si incrementa a ogni commit: solo alla preparazione di un rilascio.

`vite.config.ts` imposta `base: '/PCoach/'`, necessario perché l'app è servita da un sotto-percorso (`https://<utente>.github.io/PCoach/`) e non dalla radice del dominio.

## PWA (Progressive Web App)

L'app è installabile su dispositivi mobili e desktop tramite un Web App Manifest generato da `vite-plugin-pwa`. L'app **non funziona offline**: `selfDestroying: true` pubblica un `sw.js` che toglie quello di una volta, e il solo Service Worker attivo è `push-sw.js`, per le notifiche ([decisioni/0098](decisioni/0098-notifiche-sul-dispositivo.md)). Può essere aggiunta alla schermata home e si apre senza barra del browser (`display: standalone`). L'orientamento non è bloccato: su telefono e tablet l'app ruota ([decisioni/0026](decisioni/0026-touch-e-orientamento-pwa.md)). Su desktop Chromium (Edge/Chrome) il manifest dichiara anche `display_override: ['window-controls-overlay']`: la barra del titolo di sistema non mostra nome e icona e la fascia superiore è disegnata dall'app (vedi [design-ui.md § Barra di trascinamento](design-ui.md#barra-di-trascinamento-pwa-desktop)); negli altri browser vale `standalone`. Motivazione della scelta in [decisioni/0013](decisioni/0013-pwa-manifest-only.md), [decisioni/0014](decisioni/0014-colore-finestra-pwa-continuita-sidebar.md) e [decisioni/0015](decisioni/0015-barra-titolo-window-controls-overlay.md).

Una PWA già installata può non aggiornarsi subito dopo una modifica al manifest: se la barra del titolo non cambia, va disinstallata e reinstallata. Per provare il manifest senza deploy: `npm run build && npm run preview` (dentro `app/`) e installare la PWA da `http://localhost:4173/PCoach/`.

**Componenti della PWA:**
- `vite.config.ts`: configurazione `VitePWA()` — manifest, icone, `display_override`, `start_url: /PCoach/`, `scope: /PCoach/`.
- Le icone, tutte dallo stesso segno ([decisioni/0100](decisioni/0100-icona-dell-app.md)); il disegno è in `favicon.svg`:

  | File in `app/public/` | Dove | Forma |
  |---|---|---|
  | `favicon.svg`, `favicon.ico` (16, 24, 32, 48) | scheda del browser | SVG senza fondo, scuro o bianco secondo il tema; ICO con il fondo |
  | `icons/2/icon-N.png` (16, 24, 32, 48, 192, 256, 512, 1024) | app installata sul computer, notifica | fondo scuro, angoli arrotondati |
  | `icons/2/maskable-N.png` (192, 512) | Android | piena, la ritaglia il telefono: il segno sta nel cerchio centrale largo l'80% |
  | `icons/2/monochrome-512.png` | icone a tema, dove il browser le usa | solo la sagoma |
  | `icons/2/apple-touch-icon.png` (180) | iPhone, iPad, Mac | piena e senza trasparenza, gli angoli li fa il sistema |
  | `icons/2/badge-96.png` | barra di stato di Android | solo la sagoma |

  Un disegno nuovo va in una cartella nuova (`icons/3/`): Chrome aggiorna l'app installata solo se cambia l'indirizzo dell'icona, e può chiederne conferma. Su iPhone un'app già nella schermata Home tiene l'icona di quando è stata aggiunta: per cambiarla si toglie e si aggiunge di nuovo.
- `app/public/push-sw.js`: riceve le notifiche e apre la pagina giusta; si registra quando si accendono (`composables/usePush.ts`).
- `index.html`: meta tag `theme-color` (due tag con `prefers-color-scheme: dark/light`, valori `#16181B`/`#FFFFFF`), `apple-mobile-web-app-capable`, `apple-touch-icon`.

**Per aggiungere offline support in futuro:** rimuovere `selfDestroying: true` da `vite.config.ts` e configurare una strategia Workbox (es. `NetworkFirst` per le API Supabase, `CacheFirst` per gli asset statici).
