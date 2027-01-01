# 0070 — Ultime settimane e fasi in un solo disegno

**Quando leggerlo**: prima di cambiare l'aspetto di fasi e ore svolte nel dialogo di generazione (`WeeksOutlook.vue`).

**Stato**: superata da [0106](0106-una-sola-interfaccia.md), che nella pagina del piano mostra le stesse settimane in un solo elenco. Cambia l'aspetto deciso in [0067](0067-fasi-visibili-e-ciclo-che-riparte.md), non i dati né la scelta del ciclo. Con i minuti decisi le fasi diventano barre con le ore, e data, settimane e ciclo stanno dietro una riga ([0077](0077-minuti-decisi-dal-coach.md)).

## Contesto

Fasi e ore svolte erano due elenchi di testo uno sotto l'altro, con righe uguali: occupavano metà del dialogo, e per capire quale settimana fosse stata più piena bisognava leggere e confrontare otto righe. Il coach li ha trovati brutti (28 dicembre 2026).

## Decisione

1. **Un solo riquadro sulla linea del tempo**: a sinistra le ultime settimane, dalla meno recente, a destra le nuove. Sotto i 640px una metà sotto l'altra.
2. **Lo svolto è una barra piena** in `--chart-done`, come nel feedback, con le ore scritte sopra.
3. **Le fasi sono un profilo a gradini attaccati**, con un riempimento tenue: i carichi salgono, scarico, raccordo, tapering e gara stanno più in basso. PCoach non conosce ancora il volume delle nuove settimane, quindi l'altezza è un ordine (`phaseLevel`) e una frase lo dice.
4. **La scelta del ciclo sta fra i parametri**, accanto a data e settimane, perché è un parametro: il disegno ne mostra l'effetto.
5. **Il disegno è `aria-hidden`**: ogni settimana ha una frase intera per i lettori di schermo.

## Alternative considerate

- **Gli stessi elenchi, rifiniti in due unità**: scartata. Più ordinati, ma il confronto resterebbe da leggere.
- **Barre piene anche per le fasi**: scartata. Accanto alle ore svolte sembrerebbero ore previste.
- **Colori diversi per carico e scarico**: scartata. I colori di zona e quelli semantici hanno già un significato ([0061](0061-colori-dei-dati.md)).
