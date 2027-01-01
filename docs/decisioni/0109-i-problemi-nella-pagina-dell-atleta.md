# 0109 — I problemi vengono dal coach, e una pagina in due metà

**Quando leggerlo**: prima di aggiungere una pagina, una finestra o un avviso, di toccare la riga «Da sistemare», la barra in basso, le due metà di una pagina, o di mettere una linea fra due voci.

**Stato**: attiva. Completa [0106](0106-una-sola-interfaccia.md) e [0108](0108-un-solo-disegno-dal-prototipo.md). Supera il punto 11 di [0093](0093-feedback-percorso-storico.md) (le pagine di un atleta sono tre, le Anomalie non ci sono più) e il punto 5 di [0091](0091-nuova-interfaccia-squadra.md) per il pulsante sulle pagine di un atleta, che ora sta in cima alla metà destra. Cambia di [0092](0092-settimana-seduta-e-riepilogo.md) e [0093](0093-feedback-percorso-storico.md) le finestre di sforzo e settimana ridotta, e di [0095](0095-scheda-e-impostazioni-da-leggere.md) il posto di «Come funziona» e le righe delle Impostazioni.

## Contesto

Con la 2.1 icone, comandi e grafici erano quelli del prototipo, la struttura delle pagine no. Dal confronto pagina per pagina e dall'uso:

- **Le Anomalie erano una pagina da andare a guardare.** Diceva le stesse cose di Squadra, in un altro ordine, e chi non la apriva non le vedeva.
- **Sul telefono da un atleta a Squadra** si tornava solo dalla testata, in alto, lontano dal pollice.
- **Le due metà non si vedevano**: un filetto le separava, e il pulsante principale galleggiava in alto a destra, lontano da ciò che faceva.
- **Troppe finestre sopra la pagina**: dare uno sforzo da 1 a 10 o ridurre una settimana copriva proprio i dati che servono per decidere.
- **Troppe linee orizzontali**: un filetto sotto ogni voce, nelle Impostazioni più che altrove. Il coach l'ha scritto guardando l'app.
- Le sedute facili non dicevano a che zona erano, e in palestra il disegno era un rettangolo muto.

## Decisione

1. **Ciò che non va sta in cima alle pagine dell'atleta**, in una riga sola: «Da sistemare». In vista c'è la cosa più urgente, le altre si aprono con «altre 3». Sono le stesse di Squadra, nello stesso ordine. Toccandola si arriva dove si sistema; se ci si è già, resta scritta e non è un link. Rosso e triangolo solo per ciò che non funziona.
2. **Ciò che ha già il suo pulsante non ci compare**: sedute da inviare, feedback da leggere, un rientro nella Settimana.
3. **Una lettura non riuscita è una voce della stessa riga**, con «Riprova». Un tocco solo rilegge tutto ciò che manca: di solito è mancata la rete, non una cosa sola. Se la pagina aperta lo dice già per conto suo, la riga non lo ripete.
4. **La pagina Anomalie si toglie.** «Quale vale?» sta nella Soglia, dove si vede il valore. Un indirizzo di prima apre la Settimana.
5. **«Squadra» è la prima voce della barra in basso.** In alto sul telefono resta solo il nome dell'atleta, più grande, che apre il menu.
6. **Sul computer la pagina è in due metà**: a sinistra si legge, su fondo bianco; a destra si agisce, su fondo grigio da cima a fondo, con il pulsante principale largo in alto. Nessuna linea in mezzo.
7. **Le righe si separano con lo spazio.** Una linea resta solo dove serve a leggere: lo zero di un grafico, il bordo di un campo, la fine di un gruppo in un menu.
8. **Ciò che si decide guardando la pagina si apre nella pagina**: sforzo, «Segna come svolta», «Riduci la settimana». Il fuoco va al titolo del modulo, Esc lo chiude e riporta al comando. Restano finestre il riepilogo prima di un invio, le domande e ciò che riguarda più pagine.
9. **«Riduci la settimana» si vede**, accanto ai numeri della settimana, e non nel menu «Piano».
10. **Le spiegazioni stanno nella (i) accanto al titolo**, anche «Come funziona». In fondo alle pagine non c'è più niente da aprire per capire.
11. **Una seduta facile dice la sua zona** («Z2») dove le altre dicono il lavoro forte. **In palestra ogni barra è una serie**, se la nota le scrive («4 × 6»); altrimenti resta un rettangolo solo: PCoach non inventa serie.
12. **«Non riesco» è sempre in vista** nelle pagine dell'atleta, come pulsante principale della seduta che ha davanti. Se nessuna seduta è aperta non c'è: non si saprebbe di quale parla.
13. **«Regole dei calcoli» è una voce sola** delle Impostazioni, con due pieghe: «Svolta o no» e «Minuti e carico». Gli indirizzi di prima aprono la piega giusta.

## Conseguenze

- Una pagina, una voce di menu e due finestre in meno. Nessuna funzione tolta: ogni cosa che si faceva da Anomalie si fa dal posto a cui portava.
- Il numero accanto ad «Anomalie» non c'è più: quante sono lo dice la riga.
- La riga occupa spazio in cima solo quando c'è qualcosa.
- Un errore in basso, sul computer, sta a sinistra: a destra coprirebbe i pulsanti.
- Dati, calcoli, server e ciò che arriva sul calendario non cambiano.

## Alternative considerate

- **Tenere la pagina Anomalie e aggiungere la riga**: due elenchi delle stesse cose, da tenere uguali.
- **Un riquadro rosso con tutte le voci**: con tre problemi la settimana finiva fuori dallo schermo.
- **«Non riesco» anche nell'elenco della Settimana**, con la scelta della seduta: un passaggio in più per dire la cosa più urgente che un atleta ha da dire.
- **Linee più chiare invece di toglierle**: restavano lo stesso rumore, solo meno leggibile.
