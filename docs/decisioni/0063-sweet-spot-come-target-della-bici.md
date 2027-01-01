# 0063 — Sweet Spot come target della bici in potenza

**Quando leggerlo**: prima di cambiare come lo Sweet Spot (SS) si salva, si mostra, si genera, si conta o si invia a Intervals.icu, o prima di aggiungere un altro target che non è una zona.

**Stato**: attiva. L'azione propria per la SS è superata da [0096](0096-quale-valore-vale.md): si scrive insieme agli altri valori della bici. Completa [0029](0029-zone-allineate-con-intervals.md) e [0033](0033-zone-e-soglie-bloccano-l-invio.md); usa la regola degli intervalli di zone di [0050](0050-solo-5-e-7-zone-e-intensita-dai-modelli.md).

## Contesto

Il 28 dicembre 2026 il coach ha generato le sedute di un atleta e Claude ha proposto lavori in Sweet Spot, che in PCoach non si potevano definire: il target di uno step era solo una zona o un intervallo di zone. Gli step risultavano Z3 in alcune sedute e Z3-Z4 in altre. Z3-Z4 di Coggan è il 75-105% dell'FTP: molto più largo dello Sweet Spot, e arriva sopra la soglia.

Su Intervals.icu la SS esiste: è un extra oltre alle zone, con due campi propri nelle impostazioni dello sport (`sweet_spot_min`, `sweet_spot_max`, interi in % dell'FTP). PCoach non li leggeva e non li scriveva.

## Decisione

Decisioni del coach del 28 dicembre 2026:

1. **La SS è un target**, solo per la bici con i target in potenza. Il selettore della zona propone «SS» dopo le zone, con i watt accanto. Altrove è un errore di validazione.
2. **I limiti stanno in Impostazioni**, con i modelli di potenza della bici: un minimo e un massimo, uguali a 5 e a 7 zone, predefiniti 84-97% dell'FTP.
3. **Lo step parte come `SS`** (`- 10m SS`), quindi l'atleta vede la fascia del suo account.
4. **I limiti si allineano**: «Porta Intervals.icu a N zone» scrive anche la SS; se è diversa la sola SS, un'anomalia la porta ai limiti di Impostazioni. Ferma solo l'invio delle sedute con la SS.
5. **Claude usa `SS`** al posto di Z3 o Z3-Z4, e solo se riceve i limiti (`sweet_spot_bici`).

Scelte dell'assistente:
- **Il target salva anche Z3-Z4** (`{zone: 3, zone_to: 4, sweet_spot: true}`): colore, altezza della barra, tempo per zona, sedute di qualità e intensità funzionano con le regole che c'erano, e il tempo in SS conta metà in Z3 e metà in Z4. Le due zone sono entrambe a intensità media, quindi la distribuzione non dipende da questa divisione.
- **Un'azione propria per la sola SS** (`sweet_spot_apply`): riscrivere anche le zone cambierebbe limiti che l'atleta può avere diversi, di cui PCoach confronta solo il numero.
- **Il feedback non si ferma** per una SS diversa: misura il tempo nelle zone, non nella SS.
- **Nessuna colonna nuova**: i limiti sono in `app_settings.zone_models`, il problema fra gli `zone_problems` di `athlete_checks`.

## Alternative considerate

- **Una zona in più**: scartata. Romperebbe l'allineamento del numero di zone, e su Intervals.icu la SS non è una zona.
- **Una percentuale libera per step**: scartata. Duplicherebbe un dato che Intervals.icu ha già, e ogni step potrebbe avere una SS diversa.
- **Vietare lo Sweet Spot a Claude**: scartata. Toglie uno stimolo utile.

## Conseguenze

- `SS` nel testo del workout viene da un utente del forum di Intervals.icu, non dalla documentazione. Il coach l'ha verificata il 28 dicembre 2026, dopo il rilascio, su una seduta reale: Intervals.icu la legge come SS. La verifica di ritorno avvisa se lo step arriva senza target di potenza; in quel caso si può inviare la percentuale.
- Le sedute già salvate con «Sweet Spot» nel titolo e step in Z3 o Z3-Z4 non cambiano: vanno modificate a mano e inviate di nuovo.
- Cambiare i limiti in Impostazioni rende diversa la SS di tutti gli atleti con la bici in potenza, finché non si allinea Intervals.icu.
- App ed Edge Function (`intervals-sync`, `athlete-checks`) vanno pubblicate insieme. Con `intervals-sync` precedente l'app non confronta la SS e gli step in SS partirebbero come `Z3-Z4`.
