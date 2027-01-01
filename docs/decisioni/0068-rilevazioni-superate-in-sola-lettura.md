# 0068 — Rilevazioni delle soglie superate in sola lettura

**Quando leggerlo**: prima di cambiare l'elenco delle rilevazioni in Profilo › Soglie e zone.

**Stato**: attiva. Nella Scheda non c'è il badge «Attuale»: la rilevazione che vale si legge da sola e le precedenti stanno sotto «Prima» ([0106](0106-una-sola-interfaccia.md)).

## Contesto

Le rilevazioni erano nell'ordine d'inserimento, tutte modificabili ed eliminabili, e nulla indicava quale valesse. Watt e passi di una seduta passata vengono dalla rilevazione valida quel giorno ([0047](0047-seduta-in-visualizzazione-e-target-assoluti.md)): cambiarne una per sbaglio cambiava anche quelli.

## Decisione

Decisione del coach del 28 dicembre 2026:

1. **La più recente in cima**, con il badge «Attuale» se ce n'è più di una. È l'ordine opposto alle gare: qui conta l'ultimo valore.
2. **Le precedenti in sola lettura**, su una riga, senza rimozione.
3. **«Correggi»** riapre una rilevazione, rimozione compresa, fino al salvataggio. Le gare passate non ce l'hanno: una soglia scritta male continua a falsare le sedute di quel periodo.
4. **Ordine, badge e blocco** si aggiornano all'apertura della scheda e al salvataggio, non mentre si scrive.

Nella scheda le rilevazioni restano salvate dalla meno alla più recente: a parità di data il codice usa l'ultima dell'elenco, la stessa che il Profilo mostra in cima.

## Alternative considerate

- **Sola lettura senza sblocco**, come le gare: scartata per il motivo al punto 3.
- **Ordinare le discipline**: scartata. Non hanno date e la prima può essere la principale.
