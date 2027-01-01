# 0060 — Profilo e impostazioni compatti

**Quando leggerlo**: prima di cambiare la disponibilità settimanale, le discipline o le rilevazioni delle soglie nel Profilo, i modelli di zone o la classificazione delle sedute nelle Impostazioni, le icone della guida, il dettaglio delle anomalie delle zone o quando compare «Salva».

**Stato**: superata da [0106](0106-una-sola-interfaccia.md). Modifica il punto 4 di [0053](0053-viste-della-scheda-stabili.md): nel Profilo «Salva» compare solo con modifiche.

## Contesto

Nell'audit UI/UX del 1° dicembre 2026 (versione 1.14.0, fatto con gli screenshot dell'app sul backend finto degli e2e), il Profilo ripeteva etichette e campi vuoti, e le Impostazioni erano lunghe e con etichette di tre righe.

1. **Disponibilità ripetuta.** «Durata massima (min)» e «Attività abituale» comparivano su ognuno dei sette giorni: quattordici etichette uguali.
2. **«Sport» che ripete il titolo.** Ogni card di una disciplina era intitolata con lo sport e aveva subito sotto un selettore «Sport».
3. **Campi quasi sempre vuoti.** Ogni rilevazione delle soglie mostrava sempre LTHR, VO2max, tipo di test e nota, che di solito restano vuoti.
4. **Modelli di zone lunghissimi.** Quattro misure per due sistemi, tutte in `<details>` con il triangolo nativo «▼» (diverso dalle frecce del resto dell'app), e la fonte bibliografica sotto ogni modello.
5. **Etichette della classificazione su tre righe** («Sedute non valutabili oltre cui non si dà il tasso di completamento (%)»).
6. **Icone Info pesanti.** Le dieci icone della guida del Profilo, una per sezione, erano a 18px e pesavano quanto i titoli.
7. **Anomalia delle zone verbosa.** Il dettaglio spiegava a parole cosa fa il pulsante («Porta Intervals.icu a 5 zone» scrive il modello…), che la conferma ripete.
8. **«Salva» disattivato sempre in vista.** Nel Profilo e nelle Impostazioni era un blocco grigio pieno anche senza modifiche; nelle altre viste compariva solo con modifiche.

## Decisione

Decisione del coach del 1° dicembre 2026.

1. **Disponibilità in tabella**: giorno, «Disponibile», «Durata massima (min)», «Attività abituale», con le intestazioni una volta sola. Ogni campo ha il nome con il giorno («Lunedì: durata massima (min)»). Sotto i 560px ogni giorno è un blocco con le etichette sopra i campi.
2. **Lo sport si sceglie aggiungendo la disciplina**: «Aggiungi disciplina» apre l'elenco degli sport non ancora presenti. La card non ha il selettore «Sport».
3. **Rilevazioni delle soglie**: data, fonte e soglia sempre visibili; LTHR, VO2max, tipo di test e nota in «Altri dati», aperto se uno di loro ha un valore.
4. **Modelli di zone, una misura alla volta**: un selettore a segmenti («Potenza bici», «FC bici», «Passo corsa», «Passo nuoto»). Le fonti dei modelli vanno nella guida della sezione. Un limite non valido seleziona la misura che lo contiene.
5. **Classificazione con etichette brevi** («Svolta da», «Minuti in zona da») e l'unità come suffisso del campo; il nome completo resta per i lettori di schermo e contiene l'etichetta visibile. Cosa decide ogni soglia lo dice la guida.
6. **Icone della guida a 16px** in `--text-muted`.
7. **Il dettaglio dell'anomalia dice solo la differenza**: «5 zone in PCoach, 7 su Intervals.icu.».
8. **«Salva» solo con modifiche, ovunque.** L'area delle azioni resta alta quanto un pulsante, così l'intestazione non si muove ([0053](0053-viste-della-scheda-stabili.md)).

## Alternative considerate

- **Disponibilità come sette caselle in fila, con durata e attività solo per i giorni scelti**: scartata. Nasconderebbe l'attività abituale dei giorni non disponibili, che spesso spiega perché non lo sono.
- **Modelli di zone in un menu a tendina**: scartata. Con quattro misure i segmenti mostrano tutte le scelte a colpo d'occhio; sul telefono vanno su due righe.
- **Selettore «Sport» solo per le discipline nuove**: scartata. Cambiare sport a una disciplina esistente non serve: si toglie e se ne aggiunge un'altra.

## Conseguenze

- Non si può più aggiungere due volte lo stesso sport.
- Per cambiare lo sport di una disciplina la si toglie e se ne aggiunge un'altra.
- `MetricFieldDef.optional` (`constants.ts`) segna i campi che vanno in «Altri dati». `DisclosureMenu` ha `align="start"` per un pulsante al bordo sinistro.
- Senza modifiche non c'è un pulsante che dica che la scheda è salvata: lo dice la nuvola, sempre visibile.
- Nuove voci della guida: `settings.zone_sources` (fonti dei modelli) e `settings.data_quality` (soglie di qualità dei dati).
- E2e in `ux.spec.ts`: tabella della disponibilità con i nomi dei campi, sport fra quelli mancanti, «Altri dati» chiuso o aperto. In `zones.spec.ts`: selettore delle misure, niente fonti sotto i modelli, dettaglio dell'anomalia. In `ux.spec.ts` anche «Salva» solo con modifiche e icone della guida a 16px.
