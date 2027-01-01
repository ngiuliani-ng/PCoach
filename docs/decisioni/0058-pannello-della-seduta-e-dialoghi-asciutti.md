# 0058 — Pannello della seduta e dialoghi asciutti

**Quando leggerlo**: prima di cambiare le cifre, il tempo per zona, il focus iniziale o il piede del pannello della seduta, il dialogo dell'RPE, «Ripianifica», l'anteprima di «Sincronizza settimana» o l'editor della struttura.

**Stato**: superata da [0106](0106-una-sola-interfaccia.md). Modificata da [0062](0062-correzioni-dopo-la-revisione-del-coach.md): «Tempo per zona» c'è sempre e sul telefono l'azione distruttiva va in fondo al pannello (punti 2 e 4); «Settimane da generare» non ha l'icona Info e «Sincronizza settimana» mostra tutti i gruppi (punti 6 e 7).

## Contesto

Nell'audit UI/UX del 1° dicembre 2026 (versione 1.14.0, fatto con gli screenshot dell'app sul backend finto degli e2e), il pannello della seduta diceva alcune cose in modo ambiguo o due volte.

1. **Dettagli ambigui.** «Durata 47 min» con sotto «12 min stimati dai 2 km» sembrava dire che la seduta durava 12 minuti. «Distanza circa 8,3 km» aveva sotto «stimata dal passo delle zone», che ripeteva il «circa».
2. **Tempo per zona ripetuto.** Con una o due zone diceva per la terza volta ciò che dicevano già la barra della struttura e «Intensità alta».
3. **Focus sulla freccia.** All'apertura l'anello di focus stava sulla freccia «seduta precedente», che sembrava selezionata.
4. **Piede alto sul telefono.** «Annulla seduta», «Modifica» e «Approva» andavano su due righe, circa 190px che coprivano il contenuto.
5. **Dialogo dell'RPE.** Il cursore mostrava il pallino a 5 anche quando il testo diceva «Scegli un valore», e sotto c'era un paragrafo tecnico («Obbligatoria. Va con la seduta alla prossima generazione…»).
6. **«Ripianifica».** «Settimane da generare» era un campo numerico che accettava valori sbagliati, con tre righe d'aiuto sotto. Ogni seduta già su Intervals.icu ripeteva la stessa nota lunga sulla rimozione.
7. **«Sincronizza settimana».** «Non verranno inviate» e «Già allineate» pesavano quanto i gruppi che cambiano davvero qualcosa.
8. **Editor della struttura denso.** Ogni step era una card; dentro una ripetuta, una card dentro una card, contro la regola di un solo livello di card. Ogni step aveva tre icone sempre visibili (su, giù, rimuovi).

## Decisione

Decisione del coach del 1° dicembre 2026.

1. **Dettagli delle cifre.**
   - Durata: «di cui 12 min stimati dai 2 km» solo quando la seduta mescola step a tempo e a distanza.
   - Distanza: «circa 8,3 km», senza riga di dettaglio.
   - Intensità alta: «20 min, 31%», con sotto «Z5 e oltre».
2. **«Tempo per zona» solo con almeno tre zone.**
3. **All'apertura il focus va al titolo della seduta** (un `h2` con `tabindex="-1"`, senza anello). Esc, Tab e le frecce ← → funzionano come prima.
4. **Sul telefono il piede sta su una riga.** «Elimina bozza» e «Annulla seduta» mostrano solo l'icona, con il nome per i lettori di schermo; «Scarta modifiche» e «Salva modifiche» diventano «Scarta» e «Salva». Il toast sale di una riga sola sopra il piede.
5. **RPE.** Il pallino del cursore compare solo quando si sceglie un valore. Il paragrafo diventa un'icona Info accanto all'etichetta. Il cursore resta ([0054](0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md)).
6. **«Ripianifica».**
   - «Settimane da generare» è un selettore a segmenti 1, 2, 3, 4: un valore sbagliato non si può scegliere.
   - L'aiuto («al massimo 4 settimane», quando usare «Prosegui il piano») va dietro l'icona Info.
   - Le sedute già su Intervals.icu dicono «Su Intervals.icu»; la nota sulla rimozione compare una volta sopra l'elenco.
7. **«Sincronizza settimana»**: i gruppi senza cambiamenti stanno in una riga richiudibile chiusa, «2 sedute senza cambiamenti».
8. **Editor della struttura**: dentro una ripetuta gli step sono righe separate da filetti. Con il mouse le icone di una riga compaiono al passaggio o al focus; al tocco restano visibili.

## Alternative considerate

- **«Elimina bozza» e «Annulla seduta» in un menu a scomparsa** (come il menu «Piano», ADR 0056): scartata. Sarebbe un menu con una sola voce; l'icona da sola costa un tocco in meno e l'azione chiede comunque conferma.
- **Togliere del tutto «Tempo per zona»**: scartata. Con tre o più zone è l'unico posto dove si leggono i minuti per zona.
- **Focus sul pulsante «Chiudi»**: scartata. Un comando a fuoco sembra selezionato, come la freccia.
- **RPE con dieci pulsanti**: scartata. Contraddice la scelta del cursore appena fatta ([0054](0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md)); basta togliere il pallino finché non c'è un valore.
- **Nascondere del tutto le sedute senza cambiamenti in «Sincronizza settimana»**: scartata. Il coach deve poter vedere che una bozza non partirà.

## Conseguenze

- Su telefono il pulsante di annullamento si riconosce dall'icona e dal colore `--danger`; il nome completo si legge su desktop.
- Con il mouse le icone non si vedono finché non si passa sulla riga: chi usa la tastiera le trova con Tab, che le mostra.
- Il controllo «Scegli da 1 a 4 settimane» (audit A-27) non serve più: lo garantisce il selettore.
- E2e in `plan.spec.ts`: testi delle cifre, niente tempo per zona con una zona, focus sul titolo, piede su una riga anche su telefono, aiuto dell'RPE dietro l'icona, selettore delle settimane, nota unica in «Ripianifica», riga chiusa in «Sincronizza settimana», righe della ripetuta e icone al passaggio.
