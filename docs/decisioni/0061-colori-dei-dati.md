# 0061 — Colori dei dati

**Quando leggerlo**: prima di cambiare il colore con cui i grafici mostrano ciò che è stato fatto (aderenza, volume svolto, esecuzione di una seduta) o i colori di Z1 e Z2.

**Stato**: attiva. Cambia i colori di Z1 e Z2 di [0048](0048-colori-di-zona-validati.md).

## Contesto

Nell'audit UI/UX del 1° dicembre 2026 (versione 1.14.0, fatto con gli screenshot dell'app sul backend finto degli e2e), il verde dell'accento colorava sia le azioni sia i dati.

1. **Un colore, due significati.** Lo stesso `--accent` del pulsante «Approva» colorava le barre dell'aderenza, lo svolto nel volume del feedback, le attività extra e la barra d'esecuzione della seduta. Le linee guida dicono che ogni colore ha un solo significato: l'occhio confondeva dati e azioni, e una barra verde sembrava cliccabile o «buona».
2. **Recuperi che sembrano lavori.** Z1, un blu saturo (`#0051E9`), pesava a vista più di Z2 e quasi quanto Z5; nel tema scuro (`#1263FF`) ancora di più. Nelle barre della struttura i recuperi sembravano intensi quanto i lavori, e lo schema lavoro-recupero non si leggeva.

## Decisione

Decisione del coach del 1° dicembre 2026.

1. **Un token per il fatto, `--chart-done`**: un inchiostro neutro, `#2A3240` nel tema chiaro e `#DCE2EA` nello scuro. Lo usano le barre dell'aderenza, lo svolto e le attività extra nel volume del feedback (con la legenda) e la barra d'esecuzione nel pannello della seduta.
2. **L'accento resta alle azioni e alla selezione.**
3. **Validato nei test** (`tokens.test.ts`): almeno 3:1 su sfondo e superficie, e una distanza dall'accento di almeno 15 (OKLab ×100) a vista normale e 8 con protanopia e deuteranopia.
4. **Z1 e Z2 meno sature**, con gli stessi vincoli di [0048](0048-colori-di-zona-validati.md) (verificati da `tokens.test.ts` e dallo script di dataviz):

   | Zona | Chiaro | Scuro |
   |---|---|---|
   | Z1 | `#5A86E0` (era `#0051E9`) | `#4A68C2` (era `#1263FF`) |
   | Z2 | `#4CC0E6` (era `#00B5F2`) | `#00A2DA`, invariata |

   Il croma di Z1 scende da 0,24 a 0,14 nei due temi, sotto quello di Z5. Nel tema scuro Z1 diventa più scura invece che più chiara: schiarita si avvicinava troppo a Z2 (ΔE sotto 15).

## Alternative considerate

- **Un secondo colore di serie (blu o viola)**: scartata. Il blu è la Z1, il viola l'ATL del grafico del carico: un altro colore avrebbe aggiunto un significato da imparare. «Fatto» non ha bisogno di una tinta, basta l'inchiostro.
- **Il grigio dei testi secondari**: scartata. Il previsto nel volume è già un contorno in `--text-muted`: lo svolto deve staccarsene.

- **Z1 grigia o azzurro molto chiaro**: scartata. Sotto il croma minimo (0,10) del test, e lontana dal blu che i coach associano alla Z1.

## Conseguenze

- Nel tema scuro le barre dell'aderenza sono chiare, quasi bianche: sono la serie principale del grafico.
- La prima tinta provata (`#3D4A5C`) era troppo vicina all'accento (ΔE 11): il test la scarta.
- Z2 nel tema chiaro scende a 2,1:1 sulla superficie (era 2,4): resta sopra il minimo di 2:1 e, come prima, ha la codifica secondaria (scritta «Z2», altezza nella barra grande).
