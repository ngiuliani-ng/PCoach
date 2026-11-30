# 0055 — Barra mini proporzionale e grafico del carico su 90 giorni

**Quando leggerlo**: prima di cambiare la lunghezza della barra mini della struttura nelle righe delle sedute, la scala, il periodo o le etichette del grafico Carico e forma.

**Stato**: attiva.

## Contesto

Nell'audit UI/UX del 1° dicembre 2026 (versione 1.14.0, fatto con gli screenshot dell'app sul backend finto degli e2e), alcuni grafici mostravano i dati in modo fuorviante.

1. **Barra mini sempre uguale.** Nelle righe delle sedute la barra delle zone era sempre lunga 420px (o la colonna). Una seduta da 45 minuti e una da 1 h 05 sembravano lunghe uguali. Su telefono il pulsante «Approva» toglieva larghezza alla riga della bozza: la VO2max da 65 minuti appariva più corta delle corse da 45.

## Decisione

Decisione del coach del 1° dicembre 2026.

1. **Barra mini proporzionale alla durata.**
   - Dentro una lista di sedute (la settimana del Piano, un gruppo dello storico, «Oggi» della Panoramica), la seduta più lunga occupa la barra intera e le altre sono in proporzione.
   - Il riferimento ha un minimo di 60 minuti, così una lista di sole sedute brevi non riempie la barra.
   - Le sedute senza struttura (palestra) non hanno la barra e non contano.
   - «Approva» sta in alto a destra della riga, fuori dal flusso: tutte le righe hanno la stessa larghezza di riferimento.

## Alternative considerate

- **Scala fissa (la barra intera = 3 ore) per tutti gli atleti e tutte le settimane**: scartata. Le settimane sarebbero confrontabili fra loro, ma le sedute brevi diventerebbero tacche e un lungo in bici da 4-5 ore andrebbe tagliato.

## Conseguenze

- La stessa seduta può avere una barra più o meno lunga in settimane diverse, perché il riferimento è la lista mostrata.
- Un test e2e controlla, su desktop e su telefono, che la barra di una seduta da 45 minuti sia circa il 69% di quella da 65 minuti accanto.
