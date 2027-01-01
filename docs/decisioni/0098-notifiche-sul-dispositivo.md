# 0098 — Notifiche sul dispositivo del coach

**Quando leggerlo**: prima di aggiungere, togliere o cambiare una notifica, di toccare il Service Worker, o per capire perché una cosa non viene notificata.

**Stato**: attiva. Supera [0013](0013-pwa-manifest-only.md) solo dove dice «nessun Service Worker»: l'app resta senza uso offline. Le notifiche si accendono dalla nuova interfaccia ([0091](0091-nuova-interfaccia-squadra.md)).

## Contesto

Il coach sapeva di una seduta non partita, o di una chiave scaduta, solo aprendo PCoach. Le email sono escluse: il progetto non può mandarne. Il telefono è il posto dove il coach guarda, ma una notifica di troppo fa spegnere anche quelle utili.

## Decisione

Scelte del coach:
1. **Poche notifiche, e solo ciò che chiede di fare qualcosa.** Niente conferme, niente «tutto a posto».
2. **Subito solo ciò che riguarda oggi o domani**: una seduta che l'atleta non ha, o che ha diversa da come l'ha decisa il coach. Una per atleta e giorno.
3. **Il resto in un riepilogo al giorno, alle 7**: feedback da leggere o non riusciti, piani che finiscono entro 7 giorni, chiavi di Intervals.icu non valide. Se non c'è niente di nuovo non parte; ciò che succede dopo aspetta il giorno dopo.
4. **Dalle 21 alle 7 niente.**
5. **Le accende il coach, dispositivo per dispositivo**, dalle Impostazioni.

Scelte dell'assistente:
6. **Ciò che è stato detto non si ripete** (`push_sent`), nemmeno il giorno dopo. Una chiave tornata valida e poi scaduta di nuovo si ridice; se Intervals.icu solo non risponde, no.
7. **Una seduta cambiata da meno di un'ora non si dice**: il coach può starci ancora lavorando. Non si dice nemmeno un contenuto che risulta diverso solo perché è cambiato PCoach.
8. **Il lunedì il riepilogo aspetta i feedback**, fino a tre ore dopo la loro ora; poi parte con quelli che ci sono.
9. **Se una lettura non riesce si tace**: dire metà delle cose le segnerebbe come dette.
10. **Web Push scritto nel progetto** (`_shared/push/webpush.ts`), senza librerie e senza un servizio in più: cifratura `aes128gcm` e firma VAPID con le funzioni di crittografia del server, verificate con l'esempio dello standard.
11. **Le chiavi del server nascono da sole** alla prima richiesta e stanno in una tabella che l'app non legge. Non c'è niente da configurare a mano.
12. **Il Service Worker fa solo le notifiche** (`public/push-sw.js`): niente copie dell'app, così una versione vecchia non resta sul dispositivo. Si registra quando si accendono.
13. **Toccandola si apre la pagina dove si agisce.** Se PCoach è già aperto ci si va da lì, e le modifiche non salvate si chiedono prima.

## Conseguenze

- Serve la migrazione `0029` e una quinta funzione, `notify`, chiamata ogni mezz'ora da `pg_cron`.
- Su iPhone e iPad le notifiche esistono solo per l'app aggiunta alla schermata Home, da iOS 16.4: le Impostazioni lo dicono.
- Uscendo da PCoach il dispositivo smette di riceverle.
- Il testo passa cifrato dal servizio del browser (Google, Apple, Mozilla, Microsoft): lo legge solo il dispositivo.
- Un telefono spento riceve ciò che vale ancora fino alle 21; dopo, la notifica scade.
- Il vecchio `sw.js`, che si toglie da solo, resta pubblicato per i dispositivi che hanno ancora quello di una volta.

## Alternative considerate

- **Una notifica per ogni cosa da fare**: dopo una settimana il coach le spegnerebbe tutte.
- **Ripeterle finché la cosa non è a posto**: la pagina Squadra lo fa già, senza suonare.
- **Un servizio esterno** (Firebase, OneSignal): un conto in più e i nomi degli atleti in chiaro su un altro server.
- **Notificare anche l'atleta**: serve il suo accesso a PCoach, che ancora non c'è.
