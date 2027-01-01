# 0067 — Fasi visibili prima di generare e ciclo che può ripartire

**Quando leggerlo**: prima di cambiare il calcolo delle fasi di carico e scarico, il dialogo di generazione o i dati recenti inviati a Claude.

**Stato**: attiva. Completa il punto 3 di [0018](0018-generazione-a-finestre-ciclo-ancorato.md). L'aspetto di fasi e minuti svolti è in [0070](0070-ultime-settimane-e-fasi-in-un-disegno.md); l'ancora del ciclo è in [0073](0073-ripianifica-solo-il-periodo.md). Dopo una pausa il ciclo riparte da solo: [0097](0097-assenze-limiti-rientro.md).

## Contesto

Il 28 dicembre 2026 due generazioni di seguito hanno proposto come prima settimana uno scarico. Il piano precedente finiva su «carico 3», quindi PCoach passava a Claude «scarico» per la settimana dopo, con la regola di rispettare la fase. Il coach aveva scritto «Settimane 1, 2 e 3 carico», ma un'indicazione libera non può cambiare il calendario. Nel dialogo la fase non si vedeva.

L'atleta aveva svolto poche sedute del piano. Le sedute però non bastano a dire quanto si è allenato: in una settimana con 1 seduta svolta su 5 aveva pedalato 463 minuti, di cui 286 fuori piano, e a Claude arrivava solo il conteggio di quelle attività.

## Decisione

Decisione del coach del 28 dicembre 2026:

1. **Le fasi si vedono prima di generare**, una riga per settimana.
2. **«Riparti da carico 1»**: il coach può ignorare il ciclo del piano attivo. La scelta compare solo se cambia almeno una fase, si salva con la generazione (`cycle_restart`) e diventa l'ancora del ciclo successivo.
3. **PCoach mostra i fatti e non decide**: sotto le fasi ci sono i minuti svolti e le sedute svolte delle ultime quattro settimane.
4. **Quattro settimane di riepilogo a Claude** invece di due, con minuti extra e totale svolto: il volume di partenza segue ciò che l'atleta ha fatto.

## Alternative considerate

- **Far ripartire il ciclo da solo se le sedute svolte sono poche**: scartata. Non distingue chi non si è allenato da chi si è allenato fuori dal piano.
- **Un avviso basato sulle sedute svolte**: scartata per lo stesso motivo; i minuti reali sono più chiari di una soglia.
- **Lasciare che le indicazioni del coach prevalgano sul calendario**: scartata. Le fasi salvate nel piano e i controlli sulla proposta vengono dal calendario: Claude e PCoach userebbero fasi diverse.

## Conseguenze

- I minuti vengono dalle valutazioni settimanali: una settimana senza valutazione non compare.
