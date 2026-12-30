# 0073 — «Ripianifica» tocca solo il periodo scelto

**Quando leggerlo**: prima di cambiare «Ripianifica», la durata di un periodo, l'ancora del ciclo, la ripresa di una proposta o il modo in cui si trova la settimana di un piano.

**Stato**: attiva. Completa [0018](0018-generazione-a-finestre-ciclo-ancorato.md) e [0067](0067-fasi-visibili-e-ciclo-che-riparte.md): l'ancora del ciclo viene da tutti i piani non archiviati, non dal solo piano attivo. Completata da [0081](0081-ripianifica-mirata.md).

## Contesto

- «Ripianifica» per due settimane toglieva anche tutte le sedute successive: la scelta delle sedute coinvolte non aveva una data finale.
- Un periodo di N settimane iniziato di mercoledì finiva di martedì, a metà di una settimana.
- Dopo «Prosegui» il piano attivo è quello futuro e la settimana in corso sta in uno chiuso. «Ripianifica» guardava solo l'attivo e trasformava uno scarico in «carico 1»; il feedback, al contrario, prendeva il piano più vecchio.
- Riprendendo una proposta, le sedute bloccate, aggiunte o spostate nel frattempo venivano sostituite.

## Decisione

1. **Le sedute dopo il periodo restano**, con le loro settimane (`weeks_meta`) e la fine del piano. Vanno fra le mantenute nel payload, perché la funzione SQL rifiuta sedute attive non classificate, e non passano a Claude. Senza sedute dopo il periodo il piano finisce con il periodo.
2. **Un periodo finisce sempre di domenica**, quella della settimana numero N contando quella di partenza (`periodEnd`, l'unico calcolo).
3. **Periodo proposto da «Ripianifica»**: dal lunedì prossimo alla fine del piano, al massimo 4 settimane. Il coach può partire anche da domani. Se dopo domenica il piano non ha altre settimane, il dialogo propone «Prosegui il piano».
4. **Una sola regola per trovare la settimana** (`weekMetaOf`, `_shared/workouts/planWeek.ts`): fra i piani non archiviati che la contengono vale l'ultimo creato. La usano l'ancora del ciclo e il feedback (analisi 1.5.0).
5. **«Riparti da carico 1» con settimane dopo il periodo**: un avviso dice che quelle tengono le fasi di prima.
6. **Proposta ripresa**: le sedute bloccate, aggiunte, ripristinate o spostate dopo la richiesta, lette dalla cronologia, si mantengono e sono elencate. Se la cronologia non si legge la proposta non si riprende: errore e «Riprova».

## Alternative considerate

- **Escludere dal payload le sedute dopo il periodo**: scartata. La funzione SQL rifiuterebbe tutto (`unclassified_workouts`), ed è un controllo da tenere.
- **Scegliere l'ultimo piano iniziato**: scartata. Un piano futuro chiuso da una ripianificazione finisce, nel database, nel suo primo giorno, e coprirebbe ancora quella settimana.
- **Riconoscere le sedute cambiate da `updated_at`**: scartata. Cambia anche con un'approvazione, e si terrebbero sedute che il coach vuole sostituire.

## Conseguenze

- Partendo a metà settimana un periodo è più corto di prima, mai più lungo: di domenica, «1 settimana» è quel solo giorno.
- Una proposta chiesta prima di questa versione può avere sedute oltre la domenica: sono scartate, con un avviso.
