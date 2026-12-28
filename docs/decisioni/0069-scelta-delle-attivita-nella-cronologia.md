# 0069 — Scelta delle attività nella cronologia della seduta

**Quando leggerlo**: prima di cambiare gli eventi della cronologia di una seduta o il trigger `workouts_audit`.

**Stato**: attiva. Completa [0066](0066-attivita-della-seduta-scelte-dal-coach.md).

## Contesto

La cronologia registrava una scelta del coach solo se cambiava `completed_at`, e come «Segnata come svolta. intervals», uguale a un abbinamento automatico. Aggiungere un'attività più corta con un altro orario non lasciava traccia, e dopo aver tolto le attività non si vedeva chi l'avesse deciso.

## Decisione

Decisione del coach del 28 dicembre 2026:

1. **Un evento per ogni scelta**: attività scelte, tolte o tornate all'abbinamento automatico, con numero di attività e minuti prima e dopo.
2. **Un solo evento per salvataggio**: quello della scelta sostituisce «svolta» o «non svolta».
3. **Lo scrive il trigger**, come gli altri eventi, nella stessa transazione.
4. **L'origine dell'esecuzione si legge nel nome**: «Svolta su Intervals.icu» o «Segnata come svolta a mano», anche per gli eventi già registrati.

## Alternative considerate

- **Evento scritto dall'app**: scartata. Una scrittura separata può fallire e lasciare la cronologia incompleta.
- **Nomi delle attività nell'evento**: scartata. PCoach non li salva: servirebbe leggerli da Intervals.icu.

## Conseguenze

- Le scelte fatte prima della migrazione `0022` restano senza evento.
- Il feedback settimanale non cambia: legge solo gli eventi sul contenuto e sullo stato della seduta.
