# 0090 — Vale ciò che l'atleta aveva sul calendario, e un invio alla volta

**Quando leggerlo**: prima di cambiare quali sedute contano come non svolte, come un'attività viene abbinata o corretta, che cosa si può togliere dal calendario dell'atleta, o come si evita che due invii si sovrappongano.

**Stato**: attiva. Completa [0066](0066-attivita-della-seduta-scelte-dal-coach.md), [0082](0082-applica-e-invia.md), [0088](0088-stati-veri-e-niente-lavoro-perso.md) e [0089](0089-una-sola-creazione-e-messaggio-che-resta.md).

## Contesto

Approvare una seduta non la manda all'atleta, ma i conti guardavano solo l'approvazione. L'analisi di dicembre 2026 per la riprogettazione ha trovato, nell'app in uso:

- una seduta approvata e mai inviata risultava «senza attività»: abbassava l'aderenza e Claude la leggeva come saltata;
- una seduta modificata dopo l'invio, e non rimandata, si giudicava sulla versione che l'atleta non aveva visto (4 sedute passate al 31 dicembre 2026);
- un'attività abbinata non si correggeva più: con un avvio per sbaglio arrivato per primo, la seduta restava «svolta in parte»;
- una seduta svolta in anticipo restava sul calendario nel giorno previsto, e l'atleta poteva rifarla;
- due invii da due finestre potevano creare doppioni ([0089](0089-una-sola-creazione-e-messaggio-che-resta.md));
- fra l'anteprima e la conferma lo stato poteva cambiare senza che il coach lo vedesse;
- il file esportato con la scheda conteneva la chiave Intervals.icu dell'atleta.

## Decisione

1. **Conta ciò che era sul calendario.** Una seduta approvata, passata e senza attività che l'atleta non ha mai avuto è «Mai inviata»: resta fuori da «Svolte», dal feedback, dallo storico e dalle richieste a Claude, e si dice a parte. Non l'aveva se non è mai partita, se è stata tolta, o se sul calendario sta ancora in un giorno che deve venire. Una creazione rimasta senza risposta non conta come inviata. Conta se il coach le sceglie un'attività o la segna svolta. Senza chiave Intervals.icu il piano arriva all'atleta per altre vie, e le sedute contano tutte.
2. **Si giudica la versione inviata.** Il contenuto sta già nella cronologia, che salva ogni revisione: nessuna colonna nuova. Se in PCoach è stata spostata senza inviarla, i giorni possibili sono due: prima quello sul calendario e, se lì non c'è un'attività, l'altro. Quando il coach l'ha spostata in un giorno già arrivato sta registrando ciò che è successo, e quel giorno viene prima. Vale solo fra i giorni che si guardano, perché una seduta non finisca in un'altra settimana.
3. **Un abbinamento automatico si corregge da solo, una scelta del coach mai.** Si passa a un'altra attività solo con un abbinamento certo; se diventa incerto resta quello di prima. Se l'attività è con certezza di un'altra seduta, la prima torna senza. Scheda, anteprima e feedback leggono periodi diversi, e altrimenti si correggerebbero a vicenda: un'attività registrata di un giorno non letto non si tocca, e si leggono anche le sedute dei 28 giorni intorno, perché un'attività abbinata o scelta per una di quelle resta sua. La correzione è nella cronologia («Attività corretta da PCoach»).
4. **Di due attività dello stesso sport nel giorno di una seduta, è quella fra l'80 e il 120% del previsto**, se è una sola; l'altra è in più. Vale anche se Intervals.icu ha abbinato l'evento all'altra, perché abbina la prima che arriva. Con tre o più attività decide il coach.
5. **Un evento rimasto in un giorno che deve venire si propone da togliere**, se la seduta è già svolta o il suo giorno è passato. È preselezionato in «Sincronizza settimana», ma decide il coach; «Applica e invia» lo elenca e non lo tocca. Mai se l'evento è abbinato a un'attività degli ultimi 28 giorni o a una di quelle della seduta, o se non si è potuto controllare. Il server ricontrolla prima di togliere.
6. **Un giorno passato non si invia più.** L'atleta non può farci nulla, e una seduta mai avuta diventerebbe saltata. «Sincronizza settimana» la elenca a parte, senza scelta. È la regola già decisa per la nuova interfaccia, anticipata qui perché altrimenti il conto giusto si guastava con un tocco.
7. **Un invio alla volta per atleta.** Il blocco sta nel database (`send_locks`), si prende in una sola istruzione, si rinnova a ogni seduta e si libera alla fine. Dura 180 secondi e non 120: la funzione viene chiusa dopo 150, e un blocco più corto potrebbe scadere mentre la scrittura è ancora in corso.
8. **Alla conferma si rilegge tutto.** Se è cambiata una qualunque operazione da eseguire non parte nulla: «È cambiato qualcosa: ricontrolla». Le scelte già fatte restano sulle righe rimaste uguali.
9. **La chiave Intervals.icu non esce mai in un file.**

## Conseguenze

- Aderenza e «Svolte» delle settimane passate possono salire. I feedback già scritti non cambiano finché non si rigenerano.
- Una settimana in cui all'atleta non è arrivato nulla non ha un feedback, come una senza sedute approvate.
- «Sincronizza settimana» legge il calendario due volte: all'apertura e alla conferma.
- Una pagina chiusa a metà invio tiene fermo l'atleta al massimo per 3 minuti.
- Le correzioni partono quando si apre la scheda, si legge la settimana o si prepara il feedback, non appena arriva l'attività.

## Alternative considerate

- **Salvare in `workout_sync` una copia della seduta inviata**: ripeterebbe ciò che la cronologia ha già.
- **Togliere da soli gli eventi rimasti**: è il calendario dell'atleta, e un errore cancella una seduta da fare. Decide il coach.
- **Blocco nella finestra del browser**: non vede l'altro dispositivo.
- **`upsertOnUid` di Intervals.icu**: eviterebbe i doppioni ma non due invii con contenuti diversi, e con le chiavi personali non è verificato.
