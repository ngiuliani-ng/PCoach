# 0053 — Viste della scheda stabili: una colonna, testata ferma

**Quando leggerlo**: prima di cambiare la larghezza della colonna di una pagina, la testata della scheda (titolo, «Salva», nuvola del salvataggio), la barra delle tab o lo spazio in cima a una vista.

**Stato**: superata da [0106](0106-una-sola-interfaccia.md). Supera il punto 4 di [0046](0046-tab-feedback-e-panoramica-di-oggi.md) (due colonne e colonna più larga nella tab Feedback). Il punto 4 è modificato da [0060](0060-profilo-e-impostazioni-compatti.md): «Salva» compare solo con modifiche anche nel Profilo. Il punto 7 è superato da [0071](0071-nessuno-scorrimento-orizzontale.md): le tab vanno a capo invece di scorrere.

## Contesto

Passando fra Panoramica, Piano, Feedback, Profilo e Anomalie, titolo, tab e contenuto si spostavano. Le cause:

1. **Larghezza**: la tab Feedback portava la colonna da 680px a 1120px, per affiancare sintesi e messaggio. Su desktop titolo, tab e nuvola saltavano di centinaia di pixel.
2. **Barra di scorrimento**: le viste corte non l'avevano, quelle lunghe sì. Su Windows la colonna centrata si spostava di circa 8px.
3. **Grassetto della tab attiva**: la parola si allargava e spostava le tab successive.
4. **Testata**: la nuvola stava prima di «Salva». Il pulsante c'è sempre nel Profilo e altrove solo con modifiche, quindi la nuvola scivolava di lato. Con il pulsante l'intestazione era anche 1-2px più alta.
5. **Spazio in cima**: ogni vista partiva a una distanza diversa dalle tab (da 4 a 24px).
6. **Scorrimento**: cambiando tab in fondo a una vista lunga, la nuova vista si apriva a metà, con le tab fuori dallo schermo.

## Decisione

Decisione del coach del 30 novembre 2026.

1. **Una sola colonna di 680px** per tutte le pagine e tutte le viste della scheda. Il Feedback mostra ogni settimana in colonna, nell'ordine sintesi, messaggio, dettagli, come già su telefono. Il grafico dell'aderenza è largo quanto la colonna, come il grafico del carico.
2. **Spazio della barra di scorrimento sempre riservato** (`scrollbar-gutter: stable`).
3. **Tab larghe quanto il loro grassetto**: ogni etichetta riserva la larghezza della versione in grassetto, e la tab attiva non sposta le altre. Etichetta e numero sono centrati fra loro.
4. **Nuvola ultima a destra** nella testata della scheda e delle Impostazioni. «Salva» compare alla sua sinistra, con la regola di sempre: nel Profilo sempre, altrove solo con modifiche al Profilo in sospeso. L'area delle azioni è alta quanto un pulsante anche senza pulsante. Solo il Profilo ha dati che si salvano con «Salva»; sedute, dialoghi del piano, testo del feedback e azioni delle Anomalie si salvano da soli.
5. **Stesso inizio per ogni vista**: lo spazio sotto le tab lo dà il pannello, non il primo contenuto.
6. **Cambio di tab dall'inizio della vista**: se la pagina è scorsa oltre le tab, un clic su una tab (o le frecce) riporta la barra sotto l'intestazione. I link a una sezione o a un feedback portano dove dicono.
7. **Su telefono la barra delle tab sfuma** dal lato dove ci sono altre tab da scorrere.

## Alternative considerate

- **Testata ferma e solo il contenuto del Feedback a 1120px**: scartata. Il Feedback sarebbe rimasto l'unica vista con un'altra larghezza, e il messaggio sticky a destra serviva poco con una settimana alla volta aperta.
- **Una colonna più larga per tutte le viste (circa 960px)**: scartata, perché i moduli del Profilo e i testi lunghi superano la misura leggibile.
- **«Salva» sempre presente, disattivato fuori dal Profilo**: scartata. Fuori dal Profilo non c'è nulla da salvare con quel pulsante.

## Conseguenze

- Il messaggio per l'atleta non resta più visibile accanto ai dettagli: si legge dopo la sintesi, prima dei dettagli richiudibili.
- Un test e2e confronta le posizioni di titolo, tab, nuvola e inizio del contenuto fra le cinque viste, su desktop e su telefono. Un altro controlla il ritorno delle tab sotto l'intestazione.
