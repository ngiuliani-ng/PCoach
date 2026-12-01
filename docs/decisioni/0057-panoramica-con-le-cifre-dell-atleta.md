# 0057 — Panoramica con le cifre dell'atleta

**Quando leggerlo**: prima di cambiare le cifre in cima alla Panoramica o la riga sotto il nome dell'atleta.

**Stato**: attiva.

## Contesto

Nell'audit UI/UX del 1° dicembre 2026 (versione 1.14.0, fatto con gli screenshot dell'app sul backend finto degli e2e), la Panoramica non rispondeva alle domande con cui il coach apre un atleta.

1. **Nessuna cifra.** La Panoramica aveva il grafico del carico e le sedute di oggi. Per sapere com'era la forma bisognava leggere la legenda del grafico; per sapere come andava la settimana, aprire il Piano.
2. **Riga sotto il nome ripetuta.** Diceva le discipline, già scritte sotto il nome nella sidebar, e il prossimo evento con la sola data: quanto mancava andava calcolato a mente.

## Decisione

Decisione del coach del 1° dicembre 2026.

1. **Cifre in cima alla Panoramica**, come testo, nello stile delle cifre della seduta (etichetta piccola, valore grande, dettaglio sotto):
   - **Forma (TSB)**: l'ultimo valore del log con il segno, con «dati al 10 ott», così un log fermo si nota;
   - **Svolte questa settimana**: «2 di 4», con sotto il tempo svolto su quello previsto. Il tempo svolto è quello dell'attività abbinata; una seduta segnata a mano conta il previsto.

   Ognuna compare solo se ha un dato.
2. **Sotto il nome solo il prossimo evento, con quanto manca**: «Prossimo evento: Maratona di Firenze, 29 nov 2026, tra 50 giorni». Le discipline restano nella sidebar.
3. **Una sola funzione per l'ultima forma** (`latestLoad`), usata dalla Panoramica e dalla sidebar.

## Alternative considerate

- **Una terza cifra «Prossima gara»**: scartata. La riga sotto il nome, pochi pixel sopra, dice già evento e giorni mancanti, e resta visibile in ogni tab.
- **Cifre in riquadri (stat tile)**: scartata. Sarebbero un secondo livello di card sopra il grafico, contro la regola di un solo livello.
- **CTL e ATL fra le cifre**: scartata. Sono nella legenda del grafico, sotto; la forma è il numero che il coach guarda per decidere.
- **Togliere la riga sotto il nome**: scartata. Su ogni tab il prossimo evento dà il contesto del piano.

## Conseguenze

- La forma compare due volte nella Panoramica, come cifra e nella legenda del grafico: la cifra dice anche a quando risalgono i dati.
- `latestLoad` in `domain/loadChart.ts`, `weekProgress` in `domain/weekSummary.ts`, `countdownText` in `domain/planWeeks.ts`, con test Vitest. Lo stile `.figures` è in `base.css`, condiviso con le cifre della seduta.
- E2e in `ux.spec.ts`: cifre e loro posizione, nessuna cifra senza dati, riga sotto il nome con i giorni mancanti.
