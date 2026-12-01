# 0060 — Profilo e impostazioni compatti

**Quando leggerlo**: prima di cambiare la disponibilità settimanale, le discipline o le rilevazioni delle soglie nel Profilo.

**Stato**: attiva.

## Contesto

Nell'audit UI/UX del 1° dicembre 2026 (versione 1.14.0, fatto con gli screenshot dell'app sul backend finto degli e2e), il Profilo ripeteva etichette e campi vuoti.

1. **Disponibilità ripetuta.** «Durata massima (min)» e «Attività abituale» comparivano su ognuno dei sette giorni: quattordici etichette uguali.
2. **«Sport» che ripete il titolo.** Ogni card di una disciplina era intitolata con lo sport e aveva subito sotto un selettore «Sport».
3. **Campi quasi sempre vuoti.** Ogni rilevazione delle soglie mostrava sempre LTHR, VO2max, tipo di test e nota, che di solito restano vuoti.

## Decisione

Decisione del coach del 1° dicembre 2026.

1. **Disponibilità in tabella**: giorno, «Disponibile», «Durata massima (min)», «Attività abituale», con le intestazioni una volta sola. Ogni campo ha il nome con il giorno («Lunedì: durata massima (min)»). Sotto i 560px ogni giorno è un blocco con le etichette sopra i campi.
2. **Lo sport si sceglie aggiungendo la disciplina**: «Aggiungi disciplina» apre l'elenco degli sport non ancora presenti. La card non ha il selettore «Sport».
3. **Rilevazioni delle soglie**: data, fonte e soglia sempre visibili; LTHR, VO2max, tipo di test e nota in «Altri dati», aperto se uno di loro ha un valore.

## Alternative considerate

- **Disponibilità come sette caselle in fila, con durata e attività solo per i giorni scelti**: scartata. Nasconderebbe l'attività abituale dei giorni non disponibili, che spesso spiega perché non lo sono.
- **Selettore «Sport» solo per le discipline nuove**: scartata. Cambiare sport a una disciplina esistente non serve: si toglie e se ne aggiunge un'altra.

## Conseguenze

- Non si può più aggiungere due volte lo stesso sport.
- Per cambiare lo sport di una disciplina la si toglie e se ne aggiunge un'altra.
- `MetricFieldDef.optional` (`constants.ts`) segna i campi che vanno in «Altri dati». `DisclosureMenu` ha `align="start"` per un pulsante al bordo sinistro.
- E2e in `ux.spec.ts`: tabella della disponibilità con i nomi dei campi, sport fra quelli mancanti, «Altri dati» chiuso o aperto.
