# 0056 — Tab Piano ordinata

**Quando leggerlo**: prima di cambiare la barra della tab Piano, il riepilogo della settimana, l'avviso delle bozze, le righe dei giorni della settimana, i badge e l'esito nelle righe delle sedute.

**Stato**: superata da [0106](0106-una-sola-interfaccia.md). Modificata da [0062](0062-correzioni-dopo-la-revisione-del-coach.md): la barra ha Settimana / Storico per primo, il menu «Piano» anche su PC e «Sincronizza» sempre presente (punti 1 e 2); l'RPE è un chip e le sedute annullate o sostituite tornano a dirlo (punti 5 e 6); il riepilogo della settimana ha le cifre in colonne fisse, senza il tempo per disciplina (punto 8).

## Contesto

Nell'audit UI/UX del 1° dicembre 2026 (versione 1.14.0, fatto con gli screenshot dell'app sul backend finto degli e2e), la tab Piano chiedeva troppo spazio e troppa attenzione prima di mostrare le sedute.

1. **Barra che cambia forma.** «Oggi» compariva solo fuori dalla settimana di oggi: passando da una settimana all'altra il selettore Settimana/Storico si spostava.
2. **Barra alta sul telefono.** Settimana, Settimana/Storico, «Prosegui il piano» e «Ripianifica da…», «Sincronizza settimana»: quattro righe, circa 230px, prima della prima seduta. «Prosegui» e «Ripianifica» servono una volta ogni qualche settimana.
3. **Riposi alti quanto le sedute.** Un giorno di riposo occupava due righe (giorno e data una sotto l'altro, poi «Riposo»): in una settimana con quattro riposi metà dello schermo diceva «Riposo».
4. **«Approva» doppio.** Con una sola bozza c'erano l'avviso «Una seduta è in bozza… Approva la seduta» e il pulsante «Approva» sulla riga, che fanno la stessa cosa.
5. **Esito nascosto.** Nella settimana e nello storico una seduta passata diceva solo «Svolta» o «Non registrata»: quanto era durata e com'era stata percepita si leggevano solo aprendola. Lo storico non diceva com'era andata una settimana.
6. **Badge che non servono.** Una seduta di ieri diceva ancora «Non su Intervals.icu», che non conta più. Una seduta annullata aveva il titolo barrato e due badge, «Annullata» e «Da rimuovere da Intervals.icu».
7. **Riepilogo piatto.** «Base autunnale, Carico 4 sedute, 3 h 20 min 3 da sincronizzare»: una riga di testo senza gerarchia. Non diceva come si distribuiva l'intensità, quindi per sapere se la settimana rispettava la distribuzione voluta (per esempio 80/20) bisognava aprire ogni seduta.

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
5. **Esito nella riga con i minuti**: «Svolta 42/49 min», «Svolta in parte 20/49 min», «Svolta» se segnata a mano (senza minuti dell'attività), «Non registrata». Accanto, «RPE 8» come testo grigio, non un badge: niente icone per la fatica. Il nome del pulsante della riga dice esito e RPE con la parola della scala, e «annullata» o «sostituita».
6. **Nella riga solo i badge che servono.**
   - Una seduta con un esito non dice più «Non su Intervals.icu».
   - Una seduta annullata o sostituita, già barrata, mostra solo i badge che chiedono un'azione.
   - Il pannello mostra tutti i badge.
7. **Lo storico conta le svolte**: «Svolte 3 di 4» accanto alle date di ogni settimana, su tutte le sue sedute del piano scelto anche quando un filtro ne mostra solo una parte.
8. **Riepilogo della settimana su tre righe.**
   1. Piano, etichetta della settimana, «Scarico».
   2. Cifre come testo: «Sedute 4», «Tempo 3 h 20 min» (con il tempo per disciplina se sono più d'una), «Svolte 1 di 2»; a destra quante sono da sincronizzare.
   3. «Intensità prevista»: una barra a tre segmenti con i colori dei domini del feedback e le percentuali scritte accanto («bassa 90%, alta 10%»).

   I domini sono quelli del feedback (bassa Z1-Z2, alta dalla soglia, media in mezzo, ADR 0050), letti dal modello di zone di ogni seduta: si sommano sedute a 5 e a 7 zone, di corsa e di bici.

## Alternative considerate

- **Nascondere «Oggi» senza lasciargli il posto**: scartata. Uno spazio vuoto nella barra sembra un errore, e un pulsante disattivato dice anche dove si è.
- **Un menu «Piano» anche su desktop**: scartata. Su desktop la barra sta su due righe e le azioni in vista non costano spazio.
- **Nascondere i giorni di riposo**: scartata. La settimana perderebbe la sua forma (sette righe, il ritmo carico-riposo), che il coach legge a colpo d'occhio.
- **Togliere l'avviso e approvare la settimana solo dalla «Da fare»**: scartata. Con più bozze, approvarle insieme dalla settimana resta il gesto più rapido.
- **Una faccina per l'RPE**: scartata dal coach. Un'icona per dieci valori non si legge a colpo d'occhio, e «RPE 8» è già breve.
- **L'esito come percentuale («Svolta 86%»)**: scartata. I minuti dicono anche quanto era lunga la seduta; la percentuale del prescritto resta nel pannello.
- **Tempo per zona (Z1…Z7) nel riepilogo**: scartata. Con modelli a 5 e a 7 zone e più discipline le zone non si sommano, e per la distribuzione voluta bastano tre domini.
- **Cifre in riquadri (stat tile)**: scartata. Sono tre numeri piccoli sopra una lista: in riquadri peserebbero più delle sedute.

## Conseguenze

- Sul telefono le due azioni del piano richiedono un tocco in più. Gli e2e le raggiungono con `planAction` (`e2e/helpers.ts`), che apre il menu quando serve.
- La colonna del giorno più larga toglie 36px alle sedute su desktop. La barra mini resta proporzionale alla colonna.
- I minuti dell'esito sono quelli dell'attività abbinata su Intervals.icu; una seduta segnata a mano non li ha e dice solo «Svolta».
- L'intensità è quella prevista: lo svolto per dominio resta nel feedback, che ha i dati delle zone delle attività.
- `execBadgeText` ed `executionTally` in `domain/workoutState.ts`; `workoutBands`, `weekIntensity`, `timeByDiscipline` e `intensityText` in `domain/weekSummary.ts`, usati anche dal pannello della seduta e dal feedback. Test Vitest per entrambi.
- E2e in `plan.spec.ts`: «Oggi» disattivato e barra ferma, avviso solo con due bozze, riposo su una riga, menu «Piano» su telefono (tre righe, Esc, clic fuori, scelta), esito con minuti e RPE, badge della seduta annullata, «Svolte 1 di 2» nello storico, riepilogo della settimana.
