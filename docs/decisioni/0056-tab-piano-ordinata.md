# 0056 — Tab Piano ordinata

**Quando leggerlo**: prima di cambiare la barra della tab Piano, l'avviso delle bozze o le righe dei giorni della settimana.

**Stato**: attiva.

## Contesto

Nell'audit UI/UX del 1° dicembre 2026 (versione 1.14.0, fatto con gli screenshot dell'app sul backend finto degli e2e), la tab Piano chiedeva troppo spazio e troppa attenzione prima di mostrare le sedute.

1. **Barra che cambia forma.** «Oggi» compariva solo fuori dalla settimana di oggi: passando da una settimana all'altra il selettore Settimana/Storico si spostava.
2. **Barra alta sul telefono.** Settimana, Settimana/Storico, «Prosegui il piano» e «Ripianifica da…», «Sincronizza settimana»: quattro righe, circa 230px, prima della prima seduta. «Prosegui» e «Ripianifica» servono una volta ogni qualche settimana.
3. **Riposi alti quanto le sedute.** Un giorno di riposo occupava due righe (giorno e data una sotto l'altro, poi «Riposo»): in una settimana con quattro riposi metà dello schermo diceva «Riposo».
4. **«Approva» doppio.** Con una sola bozza c'erano l'avviso «Una seduta è in bozza… Approva la seduta» e il pulsante «Approva» sulla riga, che fanno la stessa cosa.

## Decisione

Decisione del coach del 1° dicembre 2026.

1. **«Oggi» sempre presente** nella barra, disattivato nella settimana di oggi.
2. **Sul telefono (sotto i 480px) la barra sta su tre righe.**
   - Settimana e «Oggi».
   - Settimana/Storico, con a destra il menu «Piano», che contiene «Prosegui il piano» e «Ripianifica da…».
   - «Sincronizza settimana» a tutta riga.

   Il menu è un componente generico (`ui/DisclosureMenu.vue`): pulsante con `aria-expanded`; Esc chiude e riporta il focus. Sopra i 480px le azioni restano in riga, senza menu.
3. **Un giorno di riposo è una riga sola**, più bassa: «Mercoledì 14 ott» e «Riposo» accanto, anche sul telefono. Giorno e data stanno su una riga anche nei giorni con sedute, con la colonna del giorno da 112 a 148px.
4. **L'avviso delle bozze compare solo con almeno due bozze approvabili**, con «Approva le N». Con una sola bozza basta «Approva» sulla sua riga.

## Alternative considerate

- **Nascondere «Oggi» senza lasciargli il posto**: scartata. Uno spazio vuoto nella barra sembra un errore, e un pulsante disattivato dice anche dove si è.
- **Un menu «Piano» anche su desktop**: scartata. Su desktop la barra sta su due righe e le azioni in vista non costano spazio.
- **Nascondere i giorni di riposo**: scartata. La settimana perderebbe la sua forma (sette righe, il ritmo carico-riposo), che il coach legge a colpo d'occhio.
- **Togliere l'avviso e approvare la settimana solo dalla «Da fare»**: scartata. Con più bozze, approvarle insieme dalla settimana resta il gesto più rapido.

## Conseguenze

- Sul telefono le due azioni del piano richiedono un tocco in più. Gli e2e le raggiungono con `planAction` (`e2e/helpers.ts`), che apre il menu quando serve.
- La colonna del giorno più larga toglie 36px alle sedute su desktop. La barra mini resta proporzionale alla colonna.
- E2e in `plan.spec.ts`: «Oggi» disattivato e barra ferma, avviso solo con due bozze, riposo su una riga, menu «Piano» su telefono (tre righe, Esc, clic fuori, scelta).
