# 0083 — Il feedback guida la settimana: sedute giudicate dal loro scopo e «Riduci»

**Quando leggerlo**: prima di cambiare il giudizio delle sedute nel feedback, «Riduci la settimana», o l'ordine della pagina del feedback.

**Stato**: attiva. Per le sedute con ripetute il punto 1 è cambiato da [0084](0084-ripetute-lette-dal-file.md). Completa [0019](0019-feedback-analisi-deterministica-approvazione.md) e [0077](0077-minuti-decisi-dal-coach.md). Cambia l'ordine della pagina deciso in [0046](0046-tab-feedback-e-panoramica-di-oggi.md) e i punti 8 e, per la sintesi, 1 di [0059](0059-feedback-un-livello-di-card.md). «Torna com'era» è in [0097](0097-assenze-limiti-rientro.md).

## Contesto

Il feedback diceva quanto era durata una seduta, non se aveva fatto il suo lavoro. Fino al 30/12/2026, 22 sedute di qualità su 85 «svolte» avevano meno dell'80% dei minuti in zona previsti, e 7 facili su 56 con l'RPE erano sopra 4. Per alleggerire la settimana dopo, il coach doveva cambiare le sedute una per una.

## Decisione

1. **Ogni seduta svolta si giudica dal suo scopo** (`verdict.ts`): la facile dall'RPE, fino a 4; la qualità dai minuti in zona, fra l'80% e il 130% dei previsti (oltre, solo con almeno 10' in più); la palestra vale se è svolta. Senza RPE o senza dati di zona, nessun giudizio. «Svolta in parte», «nessuna attività» e gli altri esiti vengono prima.
2. **I limiti sono nelle Impostazioni**, come le altre soglie del feedback. 80%, 130%, 10' e RPE 4 sono scelte del coach, da rivedere dopo quattro settimane.
3. **Qualità vuol dire oltre la Z2, allunghi esclusi**, come in «Ripianifica» (`easy.ts`, una regola sola). Un tratto continuo in Z3 è qualità.
4. **Claude riceve il giudizio** e non può contraddirlo né darne altri.
5. **«Riduci la settimana»**, nel feedback più recente: le sedute di corsa, bici e nuoto da oggi a domenica calano della quota «Settimana ridotta» delle Impostazioni (25%), mai sotto 20'. La qualità diventa continua in Z2; con «Tieni la qualità» le ripetute restano e si accorciano solo le parti facili. PCoach mostra i segnali e non suggerisce.
6. **La settimana resta nel ciclo ma non conta come carico**: `weeks_meta.reduced`, con i minuti nuovi e in `full` quelli di prima. Il feedback confronta i nuovi, il piano dopo riparte dall'ultimo carico pieno.
7. **La frase per l'atleta è fissa**, dice che cosa cambia e non perché. Si aggiunge alla bozza prima della firma; se il messaggio è già approvato si copia a parte.
8. **La pagina ha tre blocchi**: le sedute con il titolo calcolato da PCoach, la settimana che inizia, il messaggio. Andamento e settimane precedenti stanno sotto, chiusi; si aprono da soli se una aspetta il coach.

## Prove

Il −25% senza alta intensità con recupero scarso viene da uno studio su 30 corridori che correggeva il carico due volte a settimana (10 km migliorati del 6,2% contro 2,9%). Applicarlo a una settimana intera è una scelta del coach. L'RPE fino a 4 per le sedute facili è una convenzione.

## Alternative considerate

- **Togliere sempre la qualità**: scartata, per chi ha solo poco tempo si perde uno stimolo utile.
- **Un suggerimento automatico di riduzione**: scartata, decide il coach.
- **Giudicare le facili dal tempo oltre la Z2**: scartata, RPE, battito e potenza danno quote diverse; il tempo si mostra soltanto.
- **Segnare la settimana ridotta come scarico**: scartata, sposterebbe il ciclo.
- **Tenere la sintesi di Claude**: scartata, ripeteva le cifre; resta nel dato salvato.
