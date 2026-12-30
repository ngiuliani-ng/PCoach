# 0079 — Ragionamento esteso nella generazione del piano

**Quando leggerlo**: prima di cambiare `thinking`, `max_tokens` o la durata della chiamata che genera il piano.

**Stato**: attiva; dalla 1.29.0 effort `medium` e `max_tokens` 19 000. Con `high` una richiesta per 8 sedute ha usato 14 500 token di ragionamento in 139 secondi, e la successiva ha superato i 150: la velocità vera è 132-154 token al secondo, non 180. Il livello lo manda il client; il feedback resta su `high`. Modifica [0041](0041-migrazione-a-claude-sonnet-5-5.md) per la sola generazione: il feedback settimanale resta senza ragionamento.

## Contesto

Le proposte generate il 29 dicembre 2026 per tre atleti rispettano minuti e numero di sedute, ma non la qualità: quasi solo soglia, da 2 a 3 minuti ad alta intensità in quattro settimane, niente ritmo gara. Un piano dello stesso atleta corretto con Claude con il ragionamento attivo aveva ritmo gara, ripetute sopra soglia e allunghi (34 minuti ad alta intensità).

Il ragionamento era spento per stare nei 150 secondi di una Edge Function. I tempi misurati lasciano spazio: quattro settimane arrivano in 24-41 secondi, 4 300-7 600 token a circa 180 al secondo.

## Decisione

1. **Generazione**: `thinking: { type: "adaptive" }`. Claude decide quanto ragionare prima di scrivere. Modello, effort (`high`), istruzioni e messaggio non cambiano, così il confronto con le proposte precedenti riguarda una cosa sola.
2. **`max_tokens` fisso a 22 000** (`PLAN_MAX_TOKENS`), per qualsiasi numero di settimane: comprende ragionamento e risposta. A 180 token al secondo sono circa 122 secondi. È anche il tetto di `claude-proxy`.
3. **Feedback settimanale**: resta `between_tools`.
4. **Verifica**: i token di ragionamento sono in `plan_generations.usage.output_tokens_details.thinking_tokens`.

## Alternative considerate

- **Correggere solo le istruzioni**: rimandata. Prima si misura l'effetto del ragionamento, poi si decide quante regole servono davvero.
- **Cambiare anche il modello**: scartata per ora, non si saprebbe quale delle due modifiche ha funzionato.
- **`max_tokens` in proporzione alle settimane**: scartata. Il ragionamento non dipende solo dalle settimane, e un piano di una settimana avrebbe avuto 7 800 token in tutto.

## Conseguenze

- La generazione dura e costa di più: al massimo 22 000 token in uscita, circa 0,22 $.
- Se il ragionamento consuma quasi tutti i token la risposta arriva troncata: il coach vede l'avviso già esistente e riprova.
