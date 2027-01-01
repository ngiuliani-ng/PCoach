# 0108 — Un solo disegno, dal prototipo: icone, comandi, carico e «Altri dati»

**Quando leggerlo**: prima di aggiungere un'icona, una casella, un interruttore o una tendina, di toccare il grafico del carico o «Altri dati» del Feedback, o di mostrare lo stato di un salvataggio.

**Stato**: attiva. Completa [0106](0106-una-sola-interfaccia.md) e ne supera il punto 4 per la nuvola e il punto 5 per la linea della fatica. Supera ciò che restava di [0016](0016-direzione-visiva-dati-al-centro.md) (la forma come banda) e di [0046](0046-tab-feedback-e-panoramica-di-oggi.md) (i grafici dei dati nel Feedback). Cambia di [0055](0055-barra-mini-proporzionale-e-carico-su-90-giorni.md) l'asse, le etichette e le gare future; restano i 90 giorni e le date vere. Cambia il punto 2 di [0038](0038-bozza-del-feedback-salvata-e-storico-compatto.md): lo stato del testo lo dice una frase, non la nuvola.

## Contesto

La nuova interfaccia è nata da un prototipo approvato dal coach. Finita la 2.0, il coach l'ha messo accanto all'app e ha trovato pezzi che venivano ancora da prima: il grafico del carico, e icone come la nuvoletta del salvataggio. Il confronto pagina per pagina gli ha dato ragione:

- **Le icone erano due disegni diversi.** Il prototipo ha le sue, ad angoli vivi; l'app usava una libreria con le punte tonde, e le due non si somigliano.
- **La nuvoletta** non c'era nel prototipo: diceva in un altro modo ciò che dice già «Salva».
- **Il carico** era il grafico della prima versione: sigle, legenda sotto, cinque tipi di segno in un riquadro, e i numeri di oggi da cercare.
- **«Altri dati»** aveva tre forme diverse per la stessa cosa: una tabella, un grafico con gli assi, un elenco.
- **Tendine, caselle e freccine** erano quelle del dispositivo, diverse da un computer all'altro.

## Decisione

1. **Le icone sono disegnate per l'app**, in un file solo (`components/ui/icons.ts`), con le forme del prototipo: stesso tratto, punte e angoli vivi. Quelle che il prototipo non aveva seguono lo stesso tratto. La libreria `lucide-vue-next` si toglie.
2. **Niente nuvoletta.** Dove c'è «Salva», è lui a dire se c'è qualcosa da salvare; nelle Impostazioni resta al suo posto, spento. Dove si salva da solo, l'app parla solo se non riesce: sotto il messaggio del feedback «Testo non salvato. Riprova».
3. **Il carico mette davanti tre numeri**: Fitness, Fatica e Forma di oggi, a parole. Sotto, due disegni con un asse ciascuno: le due linee, e la forma a colonne attorno allo zero. Toccando un giorno cambiano i numeri in alto, e nessun riquadro copre il disegno.
4. **Le gare che vengono stanno nel grafico**, fino a 90 giorni, con la loro lettera. Le linee si fermano a oggi: il carico futuro non si stima.
5. **Le attività di ogni giorno non hanno più una striscia loro**: si leggono toccando il giorno.
6. **«Altri dati» ha una forma sola**: i minuti di ogni sport in una tabella piccola, l'aderenza in otto colonne con il numero sotto, e tutto il resto in righe, nome a sinistra e valore a destra.
7. **Un sì o no è un interruttore, una scelta fra altre o un consenso è una casella.** Caselle, interruttori, frecce delle tendine e delle pieghe sono disegnati dall'app; l'elenco aperto di una tendina e il calendario restano quelli del dispositivo, che sul telefono sono più comodi.

## Conseguenze

- Una libreria in meno, e un'icona nuova va disegnata: sono poche righe, ma nessuno le fa al posto nostro.
- Un salvataggio riuscito non si vede più in un angolo: lo dicono il messaggio in basso e «Salva» che si spegne o sparisce.
- L'asse del carico non parte da zero: due linee vicine si distinguono, ma l'altezza da sola non dice quanto è grande il carico. Lo dicono i numeri.
- Con una gara lontana il passato occupa meno spazio: al massimo la metà va a ciò che viene.
- I dati e il server non cambiano.

## Alternative considerate

- **Tenere la libreria e cambiarle le punte**: le forme sarebbero rimaste diverse da quelle approvate, per esempio la bici e la bandiera.
- **Una nuvoletta disegnata nel nuovo stile**: sarebbe rimasta un secondo modo di dire la stessa cosa.
- **Tenere la striscia delle attività**: un terzo disegno in poco spazio, per un dato che si legge già nella Settimana.
- **Menu e calendario disegnati dall'app**: sul telefono quelli del sistema si usano meglio, e con un lettore di schermo funzionano già.
