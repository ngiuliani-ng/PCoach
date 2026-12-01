# 0059 — Feedback: un livello di card e meno testo

**Quando leggerlo**: prima di cambiare la sintesi per il coach, i dettagli o le didascalie della tab Feedback.

**Stato**: attiva. Modifica il punto 4 di [0050](0050-solo-5-e-7-zone-e-intensita-dai-modelli.md) per l'interfaccia del feedback: i domini d'intensità non si scrivono più sopra le barre, ma nella guida.

## Contesto

Nell'audit UI/UX del 1° dicembre 2026 (versione 1.14.0, fatto con gli screenshot dell'app sul backend finto degli e2e), la tab Feedback aveva più testo e più riquadri di quanti ne servissero.

1. **Card annidate.** «Sintesi per te» era una card grigia con dentro tre riquadri bianchi, ognuno con due righe di didascalia («sulla settimana prima (273 / 250 min)»).
2. **Etichette che non aggiungono nulla.** «Messaggio per l'atleta (modificabile)»: il campo si vede che è modificabile. Il titolo «Dettagli» sopra voci già richiudibili.
3. **Punti mediani** nei riepiloghi e nella tabella delle sedute («Ripetute 6x3' · chiave»), che le linee guida dei testi vietano.
4. **Icona Info all'estremo destro**, staccata dal titolo «Feedback settimanale».
5. **Benessere e carico in riquadri stretti**, con tre o quattro righe di spiegazione ciascuno («media del carico a 42 giorni, da Intervals.icu»).
6. **Intestazione tecnica dell'intensità**: «Corsa (7 zone: bassa ≤ Z2, media Z3, alta ≥ Z4)» sopra ogni barra.
7. **Didascalia dell'andamento** di due righe, che ripeteva il tooltip.

## Decisione

Decisione del coach del 1° dicembre 2026.

1. **Sintesi con le cifre come testo** (lo stile `.figures` della seduta e della Panoramica), dentro la card grigia: un solo livello di card. Didascalie brevi: «su 4 valutabili», «1 senza attività, 1 extra», «273 contro 250 min».
2. **Via «(modificabile)» e il titolo «Dettagli».**
3. **Niente punti mediani**: virgole nei riepiloghi, punto e virgola fra conteggi ed extra, «chiave» come mini badge.
4. **L'icona Info accanto al titolo.**
5. **Benessere in tabella**: metrica, settimana, media di 28 giorni, variazione; sotto, quante attività hanno l'RPE. CTL, ATL ed endurance come cifre, senza spiegazione sotto.
6. **L'intestazione dell'intensità è la sola disciplina.** Quali zone sono bassa, media e alta lo dice la guida del feedback, nella voce «Intensità bassa, media e alta». Il contratto del feedback continua a salvare domini e testo.
7. **Nessuna didascalia sotto l'andamento.**

## Alternative considerate

- **Lasciare i domini sopra le barre, più corti**: scartata. Sono gli stessi per quasi tutte le settimane e le discipline; letti una volta nella guida bastano.
- **Benessere come cifre come il carico**: scartata. Quattro metriche con tre valori ciascuna si confrontano meglio in colonna.
- **Togliere la card grigia della sintesi**: scartata. Separa ciò che resta al coach da ciò che va all'atleta ([0045](0045-sintesi-e-messaggio-separati-aderenza-sempre.md)).

## Conseguenze

- Un feedback preparato prima di un cambio di modello di zone non dice più a vista con quali domini è stato contato; il dato resta nel contratto salvato.
- `coachKpis`, `wellnessSummary` e `coachFacts` (`domain/feedbackText.ts`) cambiano le didascalie; test Vitest aggiornati. Nuova voce d'aiuto `review.intensity` nella guida del feedback.
- E2e in `feedback-ui.spec.ts`: cifre della sintesi, tabella del benessere, badge «chiave», icona accanto al titolo, niente didascalia sotto l'andamento, intestazione dell'intensità.
