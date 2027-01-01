# 0101 — L'accesso degli atleti

**Quando leggerlo**: prima di toccare inviti, password e consenso degli atleti, di far leggere un dato nuovo a un atleta, o di aggiungere una tabella o una Edge Function.

**Stato**: attiva. Completa [0010](0010-autenticazione-coach-rls-reale.md), che prevedeva solo il coach.

## Contesto

In PCoach entrava solo il coach. Un atleta vede le sedute su Intervals.icu, ma non sa quali dati suoi ci sono in PCoach, e non può dire se va bene usarli. Le pagine per gli atleti, che arrivano dopo, hanno bisogno di un accesso. Il progetto non può mandare email, e la chiave di Intervals.icu di ogni atleta sta nella stessa scheda dei suoi dati.

## Decisione

Scelte del coach:
1. **Nessuna email.** Il coach copia un collegamento personale e lo manda lui. Vale una volta sola e per un giorno; l'atleta sceglie la password e da lì entra con email e password. Password dimenticata: un collegamento nuovo.
2. **Nessun consulente per la privacy, finché è una beta.** L'informativa l'ha scritta l'assistente: una pagina, con parole semplici.

Scelte dell'assistente:
3. **Un atleta non ha regole su nessuna tabella.** Legge solo ciò che restituiscono due funzioni, con i campi scritti uno per uno: un campo nuovo della scheda non esce da solo, e la chiave, le note e le bozze non possono uscire per una dimenticanza.
4. **L'invito è nostro, non quello di Supabase.** Nel database sta solo l'impronta del codice. Aprire il collegamento non lo consuma, scegliere la password sì: le anteprime di WhatsApp non lo bruciano. Un invito nuovo annulla quello di prima.
5. **Un collegamento aperto dove è entrato il coach si ferma**: il coach lo prova spesso, e altrimenti uscirebbe da PCoach senza volerlo.
6. **Prima si accetta, poi si vede.** Il sì ai dati sulla salute è una casella a parte, mai già spuntata. Di ogni sì e di ogni ritiro restano data e versione del testo. Se il testo cambia, si rilegge. Chi non vuole preme «Non accetto», che vale come un ritiro: uscire e basta non fermerebbe niente.
7. **Con il consenso ritirato si ferma tutto**: PCoach non legge più Intervals.icu e non manda più niente a Claude, nei giri automatici e anche se lo chiede il coach. Se non si riesce a sapere se è stato ritirato, non si legge. Restano la scheda, da eliminare se l'atleta smette, e ciò che serve a togliere le cose già avviate.
8. **Nome e contatto del coach sono obbligatori** prima del primo invito: l'informativa senza non vale.
9. **Chi può avere meno di 18 anni** si invita solo dopo che il coach ha segnato il consenso di un genitore. Della nascita c'è solo l'anno, quindi si chiede anche nell'anno dei 18. Senza anno non si invita.
10. **L'atleta ha una sua app piccola**, che non carica nulla del coach. Chi è entrato lo dice il database; sul dispositivo del coach PCoach parte subito, senza aspettare la risposta. Se un atleta entra su un telefono usato prima dal coach, le notifiche del coach lì si spengono.
11. **Il «Togli l'accesso» del coach vale sempre**, anche se l'atleta sta entrando in quel momento. Non cancella i dati; eliminare la scheda cancella anche l'utente con cui l'atleta entrava.
12. **Tutte le Edge Function controllano che chi chiama sia il coach.** Prima `intervals-sync` chiedeva solo una sessione valida: con un solo utente bastava.

## Conseguenze

- Serve la migrazione `0030` e una sesta funzione, `athlete-access`. È l'unica senza il controllo del JWT di Supabase: chi apre un invito non ha ancora una sessione.
- Una tabella nuova deve avere solo regole con `private.is_coach()`. Una funzione nuova deve controllare il coach.
- Un dato nuovo mandato a Claude o letto da Intervals.icu va scritto nell'informativa (`PrivacyText.vue`), con una versione nuova del testo.
- Per ora l'atleta vede solo i suoi dati: le sedute restano su Intervals.icu.
- L'informativa non è stata controllata da un legale: prima di uscire dalla beta serve.

## Alternative considerate

- **L'invito di Supabase per email**: il progetto non può mandarne.
- **Una password scelta dal coach**: la conoscerebbe anche lui, e viaggerebbe in chat.
- **Un collegamento che fa entrare ogni volta, senza password**: chi lo trova nella chat vede i dati di un'altra persona.
- **Regole del database per atleta sulle tabelle**: valgono per righe intere, e la riga della scheda contiene anche la chiave.
- **Chiedere il consenso fuori da PCoach**: non resterebbe traccia di quando e su quale testo.
