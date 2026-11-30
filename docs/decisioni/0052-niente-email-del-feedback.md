# 0052 — Niente email del feedback: il messaggio approvato lo consegna il coach

**Quando leggerlo**: prima di aggiungere un modo di far arrivare il feedback all'atleta, o per capire perché PCoach approva il feedback senza inviarlo.

**Stato**: attiva. Supera [0002](0002-email-feedback-via-resend.md). Toglie da [0019](0019-feedback-analisi-deterministica-approvazione.md) la consegna dopo l'approvazione e il reinvio a scelta (D-07), e da [0034](0034-anomalie-in-un-elenco-ed-email-dell-atleta.md) le regole sull'email dell'atleta (decisioni 1 e 2 e il gruppo «email» della riga «Ferma: …»).

## Contesto

PCoach poteva inviare per email all'atleta, via Resend, il feedback settimanale approvato. L'invio era un'opzione in Impostazioni e non è mai stato attivato: al 30 novembre 2026 nessuna valutazione risultava inviata (44 `not_requested`, 1 `failed` dalle prove). Il coach consegna il messaggio con i suoi mezzi. L'opzione teneva in piedi un provider, due secret, uno stato di consegna con i suoi tentativi, due anomalie, una casella per il reinvio e diverse note nell'interfaccia.

## Decisione

Decisione del coach del 30 novembre 2026: l'invio email del feedback non serve più e si toglie.

1. **Approvazione**: «Approva» porta la valutazione da `draft` ad `approved` con il testo del coach, che è il messaggio definitivo per l'atleta. Nessun invio, nessuna scelta sul reinvio; il pulsante si chiama sempre «Approva».
2. **Server**: via `EmailSender`/`ResendEmailSender`, il passo di consegna della pipeline e l'azione `retry` sulla consegna. La coda di lavoro contiene solo righe `pending` e `analyzed`.
3. **Database** (migrazione `0018`): via `app_settings.weekly_feedback_email_enabled` e `weekly_reviews.delivery_status`, `delivery_attempts`, `delivery_error`, `delivered_at`; l'indice di lavoro conta solo lo stato.
4. **Interfaccia**: via l'impostazione «Invia via email…», le anomalie «Manca l'email dell'atleta» e «approvato ma non inviato» (tab Anomalie e pagina «Da fare»), gli stati «Inviato all'atleta» e «Approvato, email non inviata».
5. **Email dell'atleta**: il campo resta nella scheda come recapito per il coach. PCoach non lo usa e non va a Claude; lo schema della scheda cambia solo nella descrizione.

## Alternative considerate

- **Togliere solo l'interfaccia e lasciare le colonne**: scartata, perché lasciava nel database uno stato che nessuno scrive più.
- **Togliere anche il campo email della scheda**: scartata dal coach, che lo tiene come recapito.

## Conseguenze

- I secret `RESEND_API_KEY` e `RESEND_FROM_ADDRESS` della Edge Function `weekly-feedback` non servono più e si possono rimuovere.
- La migrazione va applicata dopo aver pubblicato app e Edge Function: il codice nuovo non legge le colonne tolte, quello vecchio sì.
- Il prompt del feedback descrive il messaggio come testo semplice, non come email: il formato richiesto non cambia.
