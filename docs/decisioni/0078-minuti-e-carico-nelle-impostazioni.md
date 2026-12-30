# 0078 — «Minuti e carico» nelle Impostazioni

**Quando leggerlo**: prima di aggiungere un numero al calcolo dei minuti, per decidere se va nelle Impostazioni, nella scheda o nel codice.

**Stato**: attiva. Completa [0077](0077-minuti-decisi-dal-coach.md). Il riscaldamento minimo si è aggiunto con [0080](0080-qualita-dalla-metodologia-e-dall-obiettivo.md).

## Contesto

La tabella dei minuti usa numeri scelti dal coach, senza prove forti: potrebbero cambiare dopo qualche mese d'uso. Il coach ha chiesto se si potessero modificare (29 dicembre 2026).

## Decisione

1. **Nelle Impostazioni, per tutti gli atleti**: tapering (−45%), settimana di gara A (−55%), settimana ridotta (−25%), crescita massima nel rientro (+10%), riscaldamento massimo nella qualità (30' di corsa, 40' di bici). Stanno in `app_settings.load_rules`.
2. **Nella scheda dell'atleta** restano schema, crescita e scarico; **nella gara** settimane e percentuale di tapering, che prevale su quella generale.
3. **Nel codice** restano il tetto del 110%, che viene da uno studio, e i numeri tecnici (passo di 5', soglie degli avvisi, settimane di storico).
4. **Valgono dalla generazione successiva**: i piani già generati non cambiano.

## Alternative considerate

- **Tutti i numeri modificabili**: scartata. Voci che si toccano una volta all'anno renderebbero difficile trovare quelle utili.
