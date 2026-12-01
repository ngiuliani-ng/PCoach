# 0058 — Pannello della seduta e dialoghi asciutti

**Quando leggerlo**: prima di cambiare le cifre, il tempo per zona, il focus iniziale o il piede del pannello della seduta.

**Stato**: attiva.

## Contesto

Nell'audit UI/UX del 1° dicembre 2026 (versione 1.14.0, fatto con gli screenshot dell'app sul backend finto degli e2e), il pannello della seduta diceva alcune cose in modo ambiguo o due volte.

1. **Dettagli ambigui.** «Durata 47 min» con sotto «12 min stimati dai 2 km» sembrava dire che la seduta durava 12 minuti. «Distanza circa 8,3 km» aveva sotto «stimata dal passo delle zone», che ripeteva il «circa».
2. **Tempo per zona ripetuto.** Con una o due zone diceva per la terza volta ciò che dicevano già la barra della struttura e «Intensità alta».
3. **Focus sulla freccia.** All'apertura l'anello di focus stava sulla freccia «seduta precedente», che sembrava selezionata.
4. **Piede alto sul telefono.** «Annulla seduta», «Modifica» e «Approva» andavano su due righe, circa 190px che coprivano il contenuto.

## Decisione

Decisione del coach del 1° dicembre 2026.

1. **Dettagli delle cifre.**
   - Durata: «di cui 12 min stimati dai 2 km» solo quando la seduta mescola step a tempo e a distanza.
   - Distanza: «circa 8,3 km», senza riga di dettaglio.
   - Intensità alta: «20 min, 31%», con sotto «Z5 e oltre».
2. **«Tempo per zona» solo con almeno tre zone.**
3. **All'apertura il focus va al titolo della seduta** (un `h2` con `tabindex="-1"`, senza anello). Esc, Tab e le frecce ← → funzionano come prima.
4. **Sul telefono il piede sta su una riga.** «Elimina bozza» e «Annulla seduta» mostrano solo l'icona, con il nome per i lettori di schermo; «Scarta modifiche» e «Salva modifiche» diventano «Scarta» e «Salva». Il toast sale di una riga sola sopra il piede.

## Alternative considerate

- **«Elimina bozza» e «Annulla seduta» in un menu a scomparsa** (come il menu «Piano», ADR 0056): scartata. Sarebbe un menu con una sola voce; l'icona da sola costa un tocco in meno e l'azione chiede comunque conferma.
- **Togliere del tutto «Tempo per zona»**: scartata. Con tre o più zone è l'unico posto dove si leggono i minuti per zona.
- **Focus sul pulsante «Chiudi»**: scartata. Un comando a fuoco sembra selezionato, come la freccia.

## Conseguenze

- Su telefono il pulsante di annullamento si riconosce dall'icona e dal colore `--danger`; il nome completo si legge su desktop.
- E2e in `plan.spec.ts`: testi delle cifre, niente tempo per zona con una zona, focus sul titolo, piede su una riga anche su telefono.
