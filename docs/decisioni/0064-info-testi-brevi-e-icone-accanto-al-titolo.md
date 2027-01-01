# 0064 — Info: testi brevi a punti e icone accanto al titolo

**Quando leggerlo**: prima di scrivere o cambiare un testo d'aiuto, il pannello della guida o la posizione di un'icona Info.

**Stato**: attiva per la forma dei testi; la guida laterale e la posizione delle icone sono superate da [0106](0106-una-sola-interfaccia.md). Modifica la forma della guida di [0035](0035-pagina-da-fare-sezioni-e-guida.md) (punto 3) ed estende a tutte le sezioni la posizione dell'icona di [0059](0059-feedback-un-livello-di-card.md) (punto 4). La fonte unica dei testi resta quella di [0027](0027-aiuti-contestuali-dei-campi.md).

## Contesto

Il 28 dicembre 2026 il coach ha chiesto di sistemare tutte le Info, nei testi e nella grafica. Dalla verifica:

- **Testi**: ogni voce era una frase più un paragrafo grigio, fino a sei righe, con più fatti di seguito. Alcuni fatti non erano più esatti (aggiornamento del carico, dove si incolla la risposta di Claude, uso dei modelli di zone), altri si ripetevano fra due voci.
- **Posizione**: nel Profilo e nelle Impostazioni l'icona stava al bordo destro, a centinaia di pixel dal titolo; nel Feedback accanto al titolo.
- **Allineamento**: l'icona era fuori asse rispetto al titolo, da -2 a +6px su PC e da +2 a +10px sul telefono.
- **Pannello**: aveva lo stesso titolo della sezione e la stessa forma del pannello della seduta: niente diceva che fosse una guida.

## Decisione

1. **Una frase, poi punti.** `text` dice cos'è il dato; `points` ciò che cambia per il coach, un fatto per punto: effetti, blocchi, valori predefiniti, uso da parte di Claude. I test fissano le lunghezze.
2. **Claude sempre nominato** quando un dato va, o non deve andare, a Claude.
3. **L'icona sta accanto al titolo, centrata, ovunque.** Il resto dell'intestazione apre e chiude la sezione, come prima.
4. **Il pannello si presenta come guida**: icona Info e «Guida: …» nel titolo, 480px, voci separate da filetti. Le voci seguono l'ordine della pagina.
5. **La guida del feedback spiega anche «Aderenza» e «Sedute chiave»**, termini che la tab usa.

## Alternative considerate

- **Tooltip sull'icona**: scartata, come in [0027](0027-aiuti-contestuali-dei-campi.md): non funziona al tocco.
- **Testo aperto sotto il titolo della sezione, senza pannello**: scartata. Sposta i campi mentre si legge, e a sezione chiusa non avrebbe un posto.
- **Un'icona per ogni campo**: scartata. Il Profilo ha 91 campi: tornerebbe l'accumulo tolto con [0035](0035-pagina-da-fare-sezioni-e-guida.md).
- **Un'etichetta automatica «Va a Claude»** su ogni voce: scartata. Non distingue i dati inviati solo in parte, come l'identità.

## Conseguenze

- Il riepilogo della sezione è fuori dal pulsante che la apre e ne è la descrizione (`aria-describedby`): il nome del pulsante è il solo titolo.
- Un testo d'aiuto troppo lungo fa fallire `fieldHelp.test.ts`; un'icona fuori asse, `ux.spec.ts`.
