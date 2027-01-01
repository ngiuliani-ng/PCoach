# Sicurezza

**Quando leggerlo**: prima di toccare credenziali, autenticazione, RLS, o la gestione delle chiavi API esterne (Intervals.icu, Claude).

## Credenziali Supabase (frontend)

`app/.env` contiene `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (anon key pubblica, destinata a finire nel bundle client — non è un segreto da proteggere allo stesso livello di una service-role key, ma soggetta comunque a RLS). L'anon key è stata ruotata almeno una volta in passato (storico in [CHANGELOG.md](../CHANGELOG.md)); nessuna azione richiesta se non è stata compromessa.

Il file con le credenziali personali del coach si chiama **`PW.md`** (non tracciato in git). **Non va mai letto né citato da un assistente automatico**: se un controllo richiedesse di leggerlo, va segnalato come non eseguibile invece di aprirlo.

## Autenticazione (Supabase Auth)

Setup in dashboard Supabase, da eseguire una sola volta:

1. Creare l'utente coach da **Authentication → Users → Add user**, con "Auto Confirm User" spuntato (nessun flusso di conferma email necessario per un utente creato manualmente).
2. Disabilitare tutti gli altri provider di autenticazione (nessuna sign-up pubblica, nessun OAuth): l'app espone solo login email+password. Un atleta ottiene il suo utente solo da un [invito](#accesso-degli-atleti).
3. Copiare l'UUID dell'utente creato e incollarlo al posto del placeholder in `supabase/migrations/0001_enable_rls.sql` (`is_coach()`), poi eseguire `0001_enable_rls.sql` e subito dopo `0002_move_is_coach_private.sql`.
4. Verificare che RLS sia attiva su `athletes`/`app_settings`, che le policy risultino presenti e che `is_coach()` sia solo in `private` (`anon` senza `EXECUTE`; `GET /rest/v1/rpc/is_coach` risponde `404`) — vedi [backend.md](backend.md). Il Security Advisor di Supabase non deve più segnalare funzioni `SECURITY DEFINER` eseguibili da `anon` o `authenticated`.
5. Il login (`stores/auth.ts`, `supabase.auth.signInWithPassword`) è l'unico gate d'accesso reale all'app: senza sessione valida, `App.vue` mostra solo `LoginView.vue` o la pagina di un invito. Chi è entrato lo dice il database (`my_role`): gli store del coach si caricano solo per il coach. Sul dispositivo resta scritto l'id dell'utente coach (`pcoach-coach`), perché l'app parta senza aspettare: decide solo quali pagine mostrare. Se entra un altro utente la pagina si ricarica da zero. Un accesso non riuscito dice «Credenziali non valide.» oppure, se il server non risponde, «Server di accesso non raggiungibile», e riporta il focus sulla password. «Esci» (`composables/useSignOut.ts`) vale **solo per quel dispositivo** ([decisioni/0107](decisioni/0107-esci-da-un-dispositivo-e-correzioni.md)): spegne le notifiche, chiude la sessione, ferma la rilettura periodica e toglie dalla memoria schede, sedute, feedback, impostazioni e le chiavi provate; se la sessione scade da sola si ferma solo la rilettura, così le modifiche in corso restano. Senza sessione il database risponderebbe «nessuna riga» e non un errore: le richieste non partono e contano come non riuscite (`needsSession` in `services/supabase.ts`). Cambiare la password (`ui/PasswordForm.vue`, del coach e dell'atleta) chiude le sessioni degli altri dispositivi: è il modo per uscire da un telefono perso. Un token già dato vale ancora fino alla sua scadenza, di solito un'ora. Le policy RLS lato database si basano sulla stessa sessione, allegata automaticamente dal client `supabase-js`.
6. Se il piano Supabase lo consente (Pro), attivare **Prevent use of leaked passwords** in Authentication → Sign In / Providers → Email, che rifiuta password presenti in database di compromissioni note (HaveIBeenPwned). Altrimenti, usare per il coach una password lunga e unica.

## Chiavi API in chiaro (compromesso accettato)

- `intervals_icu_api_key` (per-atleta) e `claude_api_key` (globale, in `app_settings`) sono salvate **in chiaro** nel database, non cifrate a livello applicativo.
- L'app non rilegge mai `claude_api_key`: la scrive solo quando il coach ne inserisce una nuova e chiede soltanto se è configurata (`claude_key_configured()`). La chiave Intervals.icu di ogni atleta invece è nella scheda e il browser la usa per leggere il carico; «Esporta JSON» la toglie dal file.
- **Motivo**: Postgres/Supabase cifra già a riposo a livello di infrastruttura; l'accesso a queste righe è comunque ristretto dalla RLS al solo utente coach autenticato. Aggiungere cifratura applicativa (con gestione di una chiave di cifratura separata) è stato giudicato un costo non giustificato per un'app con un solo coach ad avervi accesso.
- **Rischio residuo**: chiunque ottenga accesso diretto al database (non tramite l'app) vede le chiavi in chiaro. Con la chiave di un atleta si può anche modificare il suo calendario Intervals.icu, non solo leggerlo. Eventuali backup di tabelle prima di una migrazione vanno creati nello schema `private`, non esposto da PostgREST, così non diventano leggibili via API, e cancellati a migrazione verificata. Mitigazione: accesso al progetto Supabase limitato al solo coach; vedi [limiti-roadmap.md](limiti-roadmap.md) per l'elenco completo dei limiti noti.

## Accesso degli atleti

Decisione in [decisioni/0101](decisioni/0101-accesso-degli-atleti.md); tabelle in [modello-dati.md](modello-dati.md#accesso-degli-atleti), funzioni in [backend.md](backend.md#athlete-access-edge-function).

- **Che cosa legge un atleta**: `my_role()` (nome, email, consenso, nome e contatto del coach) e, solo dopo il consenso, ciò che gli manda `athlete-app`: la sua parte della scheda, e sedute, gare, messaggi e soglie nella versione che il coach ha inviato o approvato ([decisioni/0102](decisioni/0102-pagine-dell-atleta.md), regole in [backend.md](backend.md#athlete-app-edge-function)). L'unica tabella con una regola per lui è `push_subscriptions`, per i suoi dispositivi. Legge anche la «Nota sui fattori di vita» e ciò che fa di solito in un giorno. Chiave di Intervals.icu, «Note libere», livello, metodo, obiettivo delle sedute, bozze, modifiche non inviate, motivi e tipo delle assenze non escono.
- **Invito**: 32 byte a caso, validi 24 ore e una volta sola. Nel database c'è solo l'impronta SHA-256, che nemmeno il coach può leggere. Il codice sta dopo il `#` dell'indirizzo, quindi il browser non lo manda al server che ospita le pagine.
- **Password**: almeno 8 caratteri, scelta dall'atleta; il coach non la vede mai. Per cambiarla serve quella di adesso; vale anche per quella del coach, nelle Impostazioni (`components/ui/PasswordForm.vue`).
- **Telefono usato da più persone**: il browser ha una sola iscrizione alle notifiche per tutti. L'app ricorda di chi è (`pcoach-notifiche-di`, l'id dell'utente), e se entra un altro la spegne (`claimPush` in `composables/usePush.ts`). Con «Esci» si spengono sempre.
- **Password del coach dimenticata**: si rimette dal computer ([sviluppo-deploy.md](sviluppo-deploy.md#password-del-coach-dimenticata)).
- **Che cosa scrive un atleta**: da `athlete-app`, che controlla ogni valore e trova da sé le sedute: ciò che dice di sé, e nella scheda nome, email, nascita, sesso e peso. Giorni, gare e «Da sapere» li propone, e nella scheda li mette il coach ([decisioni/0104](decisioni/0104-l-atleta-propone.md)). Non cambia giorno né contenuto di una seduta.
- **Email per entrare**: la può cambiare l'atleta da «I tuoi dati», già dentro e senza una conferma per posta, perché PCoach non manda email. Una già usata da un altro, o da chi ha un invito, si rifiuta.
- **Sul dispositivo dell'atleta**: sedute e messaggi stanno solo in memoria. Restano la data dell'ultimo messaggio aperto e ciò che ha scritto senza rete e non è ancora partito (`pcoach-da-mandare`, sotto l'id di chi l'ha scritto: un altro utente non lo manda e non lo cancella). Con «Esci» sparisce ciò che è suo; se la sessione finisce da sola ciò che aspetta resta, e parte quando lo stesso atleta rientra.
- **Nome e cognome** scritti dall'atleta hanno solo lettere, spazi, apostrofi, trattini e punti: il nome sta anche nelle indicazioni a Claude.
- **Accesso tolto**: da subito `athlete-app` non risponde più, `my_role()` non lo riconosce, i suoi dispositivi si cancellano e l'utente è bloccato.
- **Consenso**: data e versione del testo (`CONSENT_VERSION` in `_shared/access/invite.ts`) in `athlete_consents`, che non si modifica dall'app. Il testo è in `components/athlete/PrivacyText.vue`: un dato nuovo mandato a Claude o letto da Intervals.icu va scritto lì, con una versione nuova.
- **Consenso ritirato**: `intervals-sync`, `claude-proxy`, `weekly-feedback` e `athlete-checks` si fermano su quell'atleta (`_shared/access/withdrawn.ts`), comprese le valutazioni rimaste in coda. Il browser del coach chiede al database prima di ogni lettura da Intervals.icu (`setReadGuard` in `services/intervals.ts`). Se la lettura del consenso non riesce ci si ferma lo stesso.

## Dati di salute

- Di un'assenza PCoach conserva le date e un tipo («Ferie o impegno», «Malattia», «Infortunio»), che serve solo al rientro. Non c'è un campo per il motivo; il tipo si cancella da solo 90 giorni dopo la fine ([decisioni/0097](decisioni/0097-assenze-limiti-rientro.md)).
- Un'assenza trovata sul calendario dell'atleta sta in `athlete_checks` con il suo tipo finché non finisce, o finché il coach non la aggiunge o la ignora: la legge solo il coach.
- Ciò che l'atleta scrive di sé (come sta, una malattia o un dolore, le sue parole) lo leggono lui e il coach. Non va a Claude, a Intervals.icu o in una notifica, e si cancella dopo 90 giorni ([decisioni/0103](decisioni/0103-l-atleta-risponde.md)).
- Di un limite si scrive che cosa evitare, non perché: il campo lo dice.
- «Da sapere» può parlare di salute. Lo legge Claude solo se il coach lo mette nella scheda, come ciò che scrive lui: lo dicono l'informativa e la finestra in cui l'atleta scrive.
- **A Claude** arrivano solo i giorni «assente» e che cosa evitare. Il feedback riceve quanti giorni di assenza, con la regola di non chiedere e non supporre il motivo. `weekly-feedback` non legge il tipo. Di una segnalazione legge solo quali sedute riguarda: a Claude arriva che l'atleta aveva avvisato, con la stessa regola.
- **Su Intervals.icu** l'evento si chiama «Assente», o «Poco tempo», ed è sempre della stessa categoria: il tipo non si ricava da lì.

## Segreti lato server

- `SUPABASE_SERVICE_ROLE_KEY` e `SUPABASE_URL`: iniettate automaticamente da Supabase in ogni Edge Function del progetto, mai impostate a mano, mai esposte al client.
- La service-role key del progetto è inoltre salvata in **Supabase Vault** per essere letta da `pg_cron` al momento di invocare `weekly-feedback`, `athlete-checks` e `notify` — vedi [backend.md](backend.md).
- La chiave privata con cui il server firma le notifiche nasce sul server e sta in `push_keys`, senza permessi per l'app: la legge solo `notify`.

## Notifiche

- All'atleta il testo dice solo che cosa è cambiato, senza titolo della seduta né parole del coach. Al coach può contenere il nome di battesimo di un atleta, mai cognome, motivi di salute, parole dell'atleta o testi del feedback. Viaggia cifrato fino al dispositivo: il servizio del browser non lo legge ([decisioni/0098](decisioni/0098-notifiche-sul-dispositivo.md)).
- Si manda solo agli indirizzi dei servizi dei browser conosciuti (`isPushEndpoint`), così un indirizzo scritto nella tabella non fa chiamare al server un sito qualunque.
- Nella firma lo standard chiede un contatto: c'è l'indirizzo del server Supabase, non un'email.
- Sul telefono bloccato il titolo si può leggere: lo si cambia nelle impostazioni del telefono.

## Verifica del chiamante nelle Edge Function

Tutte le Edge Function verificano l'identità del chiamante prima di eseguire un'azione che costa (quota Claude), che espone dati o che scrive su un servizio esterno:

- `claude-proxy` richiede un JWT di sessione valido (verificato con `auth.getUser()`) e che il chiamante possa leggere `app_settings`, cioè sia il coach; la sola anon key pubblica non basta. Accetta solo i modelli ammessi e limita `max_tokens`. Con la service-role key scrive solo la risposta nella riga di `plan_generations` indicata, se è ancora aperta.
- `intervals-sync` richiede lo stesso JWT e lo stesso controllo, e legge e scrive il database con quel JWT, quindi vale la RLS. Usa la chiave Intervals.icu dell'atleta solo lato server per scrivere sul suo calendario. Non la scrive nei log e non la restituisce: i messaggi d'errore sono riformulati senza header né chiavi. Le scritture remote partono solo da un'operazione confermata dal coach, una seduta alla volta. Le rimozioni riguardano solo eventi creati da PCoach (memorizzati per id), e per una seduta svolta solo quello rimasto in un giorno che deve venire e non abbinato a un'attività, ricontrollato prima di togliere ([decisioni/0090](decisioni/0090-vale-cio-che-era-sul-calendario.md)). Crea un'attività solo per una seduta che il coach segna come svolta a mano, e rimuove solo quell'attività, memorizzata per id, quando il coach la segna come non svolta ([decisioni/0054](decisioni/0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md)). Legge le impostazioni degli sport dell'atleta solo per confrontare le zone, e le modifica solo con «Porta Intervals.icu a N zone» confermato dal coach: uno sport alla volta, con i limiti mostrati nella conferma.
- `athlete-checks` accetta solo `pg_cron`, con un bearer che deve essere **esattamente** la service-role key: legge le chiavi Intervals.icu degli atleti con la service-role key e scrive solo `athlete_checks`, il log del carico della scheda e la cancellazione dei dati di salute più vecchi di 90 giorni. La risposta di Intervals.icu sull'orologio contiene anche email e chiave dell'atleta: non si salvano e non si scrivono nei log.
- `weekly-feedback` accetta due chiamanti: `pg_cron`, con un bearer che deve essere **esattamente** la service-role key letta da Vault, e il coach, con il JWT di sessione. Per il coach il database è letto e scritto con RLS e le azioni partono solo se il chiamante può leggere `app_settings`. Non scrive a nessun servizio esterno: il messaggio approvato lo consegna il coach. Dettagli in [backend.md](backend.md#weekly-feedback-edge-function).
- `athlete-access` è l'unica senza il controllo del JWT di Supabase (`verify_jwt = false`, in `supabase/config.toml`): chi apre un invito non ha ancora una sessione. Controlla da sé il codice, oppure la sessione dell'atleta, oppure che il chiamante legga `app_settings`, cioè sia il coach. Codici e password non vanno nei log.
- `athlete-app` richiede il JWT di un atleta con l'accesso aperto e il consenso al testo di adesso; il coach non la usa. Legge con la service-role key, solo per l'atleta di quell'accesso, e scrive le sedute svolte e ciò che l'atleta dice di sé. Nei log non vanno le sue parole. Chiama `notify` con la service-role key, senza dati.
- `notify` accetta `pg_cron` e `athlete-app`, con la stessa service-role key, e il coach con il JWT di sessione, per la chiave pubblica e una prova su un dispositivo suo.
- **Testo non attendibile nel feedback**: nomi e descrizioni delle attività di Intervals.icu sono scritti dall'atleta o da app terze. Non entrano nelle istruzioni per Claude: vanno in un blocco separato, presentato come dato da non eseguire. L'output è vincolato a uno schema e validato sui dati del contratto, e passa dal coach prima dell'atleta.

Motivazioni dell'autenticazione reale e delle policy RLS in [decisioni/0010-autenticazione-coach-rls-reale.md](decisioni/0010-autenticazione-coach-rls-reale.md).
