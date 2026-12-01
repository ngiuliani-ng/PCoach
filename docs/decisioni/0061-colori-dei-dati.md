# 0061 — Colori dei dati

**Quando leggerlo**: prima di cambiare il colore con cui i grafici mostrano ciò che è stato fatto (aderenza, volume svolto, esecuzione di una seduta).

**Stato**: attiva.

## Contesto

Nell'audit UI/UX del 1° dicembre 2026 (versione 1.14.0, fatto con gli screenshot dell'app sul backend finto degli e2e), il verde dell'accento colorava sia le azioni sia i dati.

1. **Un colore, due significati.** Lo stesso `--accent` del pulsante «Approva» colorava le barre dell'aderenza, lo svolto nel volume del feedback, le attività extra e la barra d'esecuzione della seduta. Le linee guida dicono che ogni colore ha un solo significato: l'occhio confondeva dati e azioni, e una barra verde sembrava cliccabile o «buona».

## Decisione

Decisione del coach del 1° dicembre 2026.

1. **Un token per il fatto, `--chart-done`**: un inchiostro neutro, `#2A3240` nel tema chiaro e `#DCE2EA` nello scuro. Lo usano le barre dell'aderenza, lo svolto e le attività extra nel volume del feedback (con la legenda) e la barra d'esecuzione nel pannello della seduta.
2. **L'accento resta alle azioni e alla selezione.**
3. **Validato nei test** (`tokens.test.ts`): almeno 3:1 su sfondo e superficie, e una distanza dall'accento di almeno 15 (OKLab ×100) a vista normale e 8 con protanopia e deuteranopia.

## Alternative considerate

- **Un secondo colore di serie (blu o viola)**: scartata. Il blu è la Z1, il viola l'ATL del grafico del carico: un altro colore avrebbe aggiunto un significato da imparare. «Fatto» non ha bisogno di una tinta, basta l'inchiostro.
- **Il grigio dei testi secondari**: scartata. Il previsto nel volume è già un contorno in `--text-muted`: lo svolto deve staccarsene.

## Conseguenze

- Nel tema scuro le barre dell'aderenza sono chiare, quasi bianche: sono la serie principale del grafico.
- La prima tinta provata (`#3D4A5C`) era troppo vicina all'accento (ΔE 11): il test la scarta.
