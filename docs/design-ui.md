# Linee guida grafiche

**Quando leggerlo**: prima di aggiungere o modificare un componente visuale, per restare coerenti con la direzione visiva, i token di design, la tipografia, gli stati dei componenti, le regole di accessibilità o il comportamento mobile.

## Direzione visiva

Ogni schermata risponde a colpo d'occhio a tre domande: che cosa fare, come sta l'atleta, quali allenamenti ha. Le scelte di fondo sono in [decisioni/0091](decisioni/0091-nuova-interfaccia-squadra.md), [decisioni/0106](decisioni/0106-una-sola-interfaccia.md) e [decisioni/0109](decisioni/0109-i-problemi-nella-pagina-dell-atleta.md):

- **I dati di allenamento sono l'unico elemento colorato**: le zone. Tutto il resto è inchiostro su due toni di fondo.
- **Un solo pulsante pieno**, sempre nello stesso posto: in cima alla metà destra, largo quanto lei; sul telefono in basso. Gli altri comandi sono contornati, o parole sottolineate.
- **Poco testo, niente di nascosto**: una riga che va bene non dice niente; il perché e le regole stanno nella (i), accanto al titolo o al campo.
- **Si legge a sinistra, si cambia a destra**: due metà, la destra grigia da cima a fondo; sul telefono una vista alla volta.
- **Ciò che non va viene da solo**: sta in cima alle pagine dell'atleta, con dove si sistema.
- **Niente riquadri e poche linee**: le righe si separano con lo spazio. Un bordo vuol dire campo, pulsante o avviso; una linea serve a leggere un grafico o a chiudere un gruppo in un menu.
- **Ciò che si decide guardando la pagina si apre nella pagina.** Una finestra serve a confermare un invio, a una domanda, o a ciò che riguarda più pagine.
- **Struttura, non decorazione**: niente stringhe di dati unite da punti mediani, niente etichette in maiuscolo, niente numerazioni per elementi che non sono una sequenza.

## Design token

Colori, caratteri e misure sono in `app/src/styles/tokens.css`; `base.css` ha le basi (pagina, campi, messaggio in basso, grafici), `pages.css` tutto il resto. Nessun colore fuori da `tokens.css`: lo controlla `tokens.test.ts`. Il tema è quello del dispositivo (`prefers-color-scheme`); ogni tema dichiara `color-scheme`, così date, menu, caselle e barre di scorrimento native lo seguono.

| Token | Uso |
|---|---|
| `--paper`, `--panel` | Fondo della pagina, di campi e finestre / fondo della parte destra, della riga scelta e degli avvisi di rete |
| `--ink`, `--on-ink` | Testo, pulsante pieno e selezione / testo sul pulsante pieno |
| `--gray` | Testo secondario e segnaposto dei campi |
| `--line`, `--edge` | Linee dei grafici e dei menu / bordo di campi e pulsanti, almeno 3:1 con il fondo |
| `--red` | Solo ciò che non funziona, sempre con un'icona e il testo |
| `--planned`, `--neutral` | Previsto e svolto nei grafici, accanto all'inchiostro |
| `--zone-1`…`--zone-7`, `--zone-unknown` | Zone di allenamento, da Z1 (recupero) a Z7 (massimale), con una serie per tema: vedi [§ Zone e discipline](#zone-e-discipline) |
| `--veil`, `--paper-veiled`, `--panel-veiled` | Velo dietro una finestra, e i due fondi sotto il velo per la fascia della barra di scorrimento |
| `--font-text`, `--font-title` | Sofia Sans per il testo / Sofia Sans Semi Condensed per titoli, nomi e numeri grandi |
| `--t-axis`, `--t-small`, `--t-text`, `--t-medium`, `--t-title` | 14, 15, 17, 20 e 28 px (25 sul telefono). `--t-far`, 32 px, solo nelle pagine dell'atleta |
| `--round`, `--touch` | Raggio di 4 px / zona da toccare, almeno 44 px |
| `--top-h`, `--nav-h`, `--edge-space` | Altezza della testata, della barra in basso, margine ai lati (32, 22 o 16 px) |
| `--halves`, `--split` | Le due metà di una pagina / dove finisce la prima: la stessa misura per pagina, testata e messaggio in basso |
| `--titlebar-h` | Altezza della barra di trascinamento della PWA desktop (linea di 1px inclusa); `0px` fuori da Window Controls Overlay |

La barra del titolo della finestra PWA e la barra di stato del telefono seguono `--paper`: `#16181B` su tema scuro e `#FFFFFF` su tema chiaro, dichiarati via `prefers-color-scheme` in `index.html` (vedi [sviluppo-deploy.md § PWA](sviluppo-deploy.md#pwa-progressive-web-app)).

## Barra di trascinamento (PWA desktop)

Sulla PWA installata su desktop Chromium (Edge/Chrome) la finestra usa Window Controls Overlay: la barra di sistema non mostra nome né icona dell'app, il contenuto si estende sotto di essa e restano visibili solo i pulsanti di sistema. La fascia superiore è disegnata dall'app (`body::before` in `base.css`, attivo solo con `@media (display-mode: window-controls-overlay)`): fondo `--paper`, linea inferiore di 1px in `--line` e `app-region: drag` per trascinare la finestra. L'altezza è `--titlebar-h`; fuori da quella modalità la fascia non esiste. Il manifest che attiva la modalità è descritto in [sviluppo-deploy.md § PWA](sviluppo-deploy.md#pwa-progressive-web-app), le motivazioni in [decisioni/0015](decisioni/0015-barra-titolo-window-controls-overlay.md).

- Ogni regola che assume una viewport che parte da 0 usa `--titlebar-h`: l'altezza di `.nx-shell` la sottrae a `100vh`, la testata fissa parte da lì.
- Un elemento interattivo posto dentro la fascia deve dichiarare `app-region: no-drag`, altrimenti non riceve i click.

## Tipografia

- I caratteri vengono dai pacchetti `@fontsource-variable` e li serve l'app: nessuno si carica da un altro sito.
- Le cifre sono tabulari ovunque (`font-variant-numeric: tabular-nums` su `body` e sui campi), così i numeri si allineano senza un carattere a larghezza fissa.
- Livelli dei titoli senza salti: l'`h1` è il nome dell'atleta o della pagina, anche quando non si vede; `h2` la settimana, la parte aperta, il titolo di una finestra; `h3` i gruppi dentro una pagina. Lo stile viene dalla classe, non dal livello.
- Titolo del documento (`App.vue`): dice dove si è, «Pagina – Atleta – PCoach» («Piano – Giulia Ferri – PCoach», «Impostazioni – PCoach», «Accesso – PCoach»).
- I testi lunghi (aiuto, feedback, note) hanno una larghezza massima di 70 caratteri.

## Testi dell'interfaccia

- **Date** sempre in italiano tramite `formatDate` (`constants.ts`): "10 ott 2026", o "10 ott" quando l'anno è implicito (giorni di una settimana del piano). Mai date ISO a schermo.
- **Valori interni** (enum dello schema, chiavi di disciplina) non compaiono a schermo: passano da etichette (`disciplineLabel`, `PERIODIZATION_LABELS`, le liste di opzioni in `constants.ts`).
- **Valori con segno** come il TSB usano `formatSigned`: segno sempre esplicito e vero segno meno ("+4", "−12").
- **Pulsanti** con verbo e oggetto quando l'azione non è ovvia («Elimina scheda», «Approva e invia 4 sedute»); il pulsante di conferma di un dialogo dice esattamente cosa succede.
- **Errori e stati vuoti** spiegano cosa fare: «Nessun piano. Scegli da quando partire e per quante settimane. Claude propone le sedute, tu le controlli e le approvi.», non un generico "Nessun dato".
- **Spiegazioni**: una frase di al massimo 110 caratteri, al massimo cinque punti di 130 con un fatto ciascuno; se il dato va o non deve andare a Claude, il testo lo dice; le etichette citate fra «» devono esistere. I testi stanno in `help/fieldHelp.ts` e si raggruppano in `help/guide.ts`; le regole le controlla `fieldHelp.test.ts`.
- **Un passo dopo l'altro, senza sigle** dove legge l'atleta.

## Iconografia

- Un solo set, disegnato per PCoach in `components/ui/icons.ts` ([decisioni/0108](decisioni/0108-un-solo-disegno-dal-prototipo.md)): griglia di 24, tratto di 2, punte e angoli vivi, da 16 a 25 px secondo il testo accanto. Un'icona nuova si aggiunge lì, con lo stesso tratto: nessuna libreria, nessuna emoji, nessun SVG nelle pagine, tranne il segno dell'app (`AppMark.vue`, [decisioni/0100](decisioni/0100-icona-dell-app.md)) e i grafici.
- **Accanto a un testo** un'icona c'è solo se dice qualcosa: lo sport, uno stato, una direzione o un'apertura, aggiungere e togliere, copiare e condividere, la (i). Mai per decorare un pulsante o una voce di menu.
- Le voci della testata e delle barre in basso hanno la loro. Il **triangolo** rosso è qualcosa che non funziona, il **cerchio** con il punto esclamativo un avviso.
- Un'icona accanto al suo testo ha `aria-hidden="true"`; un pulsante solo con l'icona ha `aria-label`, mai `title`. Gli sport vengono da `disciplineIcon` e `disciplineLabel` (`constants.ts`), e per i lettori di schermo il nome è scritto.

## Componenti generici (`components/ui/`)

- **Messaggio in basso** (`ToastHost.vue` + `useToast`), sopra a tutto, anche alle finestre: `showToast(msg)` è un'informazione che sparisce da sola dopo un tempo che cresce con il testo (4 s più 60 ms per carattere, al massimo 10 s) e si ferma finché il puntatore o il focus sono sul messaggio, con almeno 2 s alla ripresa; `showToast(msg, "error")` è un errore, in rosso con la sua icona, e resta finché non si chiude; `showResultToast(result)` sceglie fra i due. Sono errori anche i messaggi che spiegano perché un'azione non è partita. Nelle pagine a due metà sta a sinistra, per non coprire i comandi; sul telefono sopra il pulsante e la barra. Con un errore aperto la pagina ha più spazio in fondo.
- **Conferma** (`ConfirmDialog.vue` + `useConfirmDialog`): unico punto per le domande; mai `window.confirm`. `confirmDialog(messaggio, { confirmLabel, cancelLabel? })` per una conferma, `choiceDialog(messaggio, scelte, annulla)` per più scelte. Il pulsante pieno, il primo, dice che cosa succede; all'apertura il fuoco è su quello che lascia tutto com'è.
- **Finestra** (`.nx-veil`, `.nx-dialog`, `useModalFocus`): titolo con la croce, corpo, piede con il pulsante pieno per primo e poi «Annulla». Sul telefono sale dal basso. Il fuoco entra, resta dentro e torna da dove era partito; Esc chiude, tranne mentre si salva; con una spiegazione o una domanda aperta sopra chiude solo quella. Quasi tutte sono nell'indirizzo (`?dialogo=`), così «indietro» le chiude.
- **Modulo nella pagina** (`useInlineFocus`): si apre dove sta il comando che lo apre. Il fuoco va al suo titolo; Esc lo chiude e riporta al comando.
- **Elenchi e spiegazioni accanto al pulsante** (`PopMenu.vue`, `InfoTip.vue`): usano il popover del browser, si chiudono con Esc, con un tocco fuori, cambiando pagina o uscendo con Tab; con le frecce si passa da una voce all'altra. La (i) dice il perché; una conseguenza che blocca qualcosa si scrive invece per esteso.
- **Campo** (`FormField.vue`): nome sopra, unità dentro, errore sotto con `aria-invalid`, spiegazione nella (i). Un campo vuoto che vale qualcosa lo dice nel segnaposto («predefinito 45»). Per le chiavi `PasswordField.vue`, nascosta finché non si accende «Mostra la chiave», e mai nei log; per le password `PasswordForm.vue`.
- **Scelta** (`.nx-choices`): pochi valori uno accanto all'altro, con il bordo nero su quello scelto. Lo sforzo da 1 a 10 è `EffortPick.vue`.
- **Casella e interruttore** (`.nx-check`): la casella, un quadrato di 24 px, sceglie una cosa fra altre o dà un consenso; l'interruttore (`role="switch"`) accende una cosa sola che è sì o no («Tieni la qualità», «Mostra la chiave», notifiche).
- **Tendina** (`select`): la freccia è quella dell'app, non quella del dispositivo; l'elenco aperto resta quello del dispositivo.
- **«Come funziona»** (`PartGuide.vue`): la (i) accanto al titolo di una parte, con i testi di `help/guide.ts`.
- **Riga da leggere** (`FactRow.vue`), tutta da toccare; **nome e valore** (`.nx-pairs`), solo da leggere; e **piega** (`.nx-fold`), una riga che si apre, con la freccia che si gira.
- **Avviso** (`.nx-alert`): un riquadro con che cosa non va e che cosa fare. **Lettura non riuscita** (`LoadError.vue`, [decisioni/0088](decisioni/0088-stati-veri-e-niente-lavoro-perso.md)): con «Riprova», mai al suo posto uno stato vuoto.
- **Stato del salvataggio**: lo dice «Salva». Nella Scheda c'è solo con modifiche da salvare; nelle Impostazioni c'è sempre, spento finché non cambia niente. Ciò che si salva da solo parla solo se non riesce, accanto al campo, con «Riprova».

## Stati dei componenti

Ogni componente interattivo gestisce: a riposo, al passaggio (solo dove c'è un mouse, `@media (hover: hover)`: con un dito resterebbe acceso), a fuoco (`:focus-visible`, un contorno di 2 px in inchiostro, mai tolto senza un sostituto), disattivato, in corso ed errore. Una lettura, un salvataggio e un invio non riusciti si vedono sempre, con il modo di riprovare.

## Accessibilità

- Contrasti dei token verificati da `styles/tokens.test.ts` in entrambi i temi: testo almeno 4,5:1 sui due fondi, bordo di campi e pulsanti almeno 3:1.
- Tutti i controlli sono elementi nativi raggiungibili da tastiera, in ordine naturale (nessun `tabindex` positivo). Ogni campo ha un'etichetta associata.
- Se il pulsante toccato sparisce, il fuoco va al titolo della parte (`keepFocus`) o al comando che segue, mai all'inizio della pagina.
- Un elemento a fuoco non finisce mai sotto la testata o sotto le barre in basso (`scroll-padding`).
- Ciò che cambia da solo sta in una regione `role="status"` o `role="alert"`.
- Il colore non è mai l'unico indizio: una zona ha anche l'altezza e il numero, uno stato ha la parola.
- Animazioni continue e transizioni rispettano `prefers-reduced-motion`.
- Un controllo automatico con axe-core (regole WCAG A e AA) gira negli e2e su tutte le schermate, nei due temi: vedi [sviluppo-deploy.md](sviluppo-deploy.md#controllo-automatico-di-accessibilità). Non sostituisce le verifiche con tastiera e lettore di schermo.

## Zone e discipline

- Colori di zona (Z1-Z7, `--zone-1`…`--zone-7`; gli step senza zona usano `--zone-unknown`): blu, azzurro, verde, giallo, arancio, rosso, viola, con luminosità alternate fra zone vicine e **una serie per tema** ([decisioni/0048](decisioni/0048-colori-di-zona-validati.md)). Z1 e Z2, i recuperi e il fondo, sono meno sature delle zone di lavoro, così nelle barre lo schema lavoro-recupero si legge a colpo d'occhio ([decisioni/0061](decisioni/0061-colori-dei-dati.md)). `styles/tokens.test.ts` verifica con i calcoli dello script di dataviz che zone vicine si distinguano a vista normale e con protanopia o deuteranopia, e che nessuna zona somigli all'inchiostro o al rosso.
- Un solo punto dà il colore a una zona: `zoneColor()` (`domain/zoneTargets.ts`), la zona più alta del target (`peakZone`). Le zone sono solo riempimenti, mai testo né fondo di un testo.
- **Il disegno di una seduta** (`SessionShape.vue`): un rettangolo per parte, largo quanto dura e alto quanto la zona, con la stessa scala per tutte le sedute di un elenco. Sotto, la barra scura dice i minuti svolti. In palestra ogni barra grigia è una serie, se la nota le scrive («4 × 6», `gymSets`); altrimenti è un rettangolo solo. Un contorno vuoto è una seduta tolta, mai inviata o senza attività; una sagoma chiara dietro è com'era prima. Gli step a distanza sono lunghi quanto la durata stimata dal passo della zona ([decisioni/0030](decisioni/0030-soglie-allineate-e-stima-della-durata.md)).

## Grafico del carico

`LoadMetricsChart.vue`, nel Percorso ([decisioni/0108](decisioni/0108-un-solo-disegno-dal-prototipo.md)): SVG puro, dove un'unità è un pixel, così i testi restano di 14 px a ogni larghezza. Il periodo e gli assi sono funzioni pure in `domain/loadChart.ts`.

- **In alto tre numeri**: Fitness, Fatica e Forma di oggi, grandi, ognuno con il suo segno (linea piena, tratteggiata, quadratino) e la (i) con la sigla. Fanno anche da legenda.
- **Fitness** è una linea piena e spessa in `--ink`, **fatica** una tratteggiata sottile in `--gray`, con un asse stretto sui valori: tacche tonde, almeno ogni 10, al massimo 6 (`chartScale`).
- **Forma**: una colonna al giorno attorno al suo zero, in un disegno a parte sotto le linee. Sopra lo zero è riposato, sotto ha caricato da poco.
- **Periodo**: gli ultimi 90 giorni fino a oggi, e davanti solo le gare dei prossimi 90 (`chartWindow`, `chartDomain`). Una voce dopo oggi, un carico proiettato, non si mostra. Le x vengono dalle date: un giorno senza voce resta vuoto ([decisioni/0055](decisioni/0055-barra-mini-proporzionale-e-carico-su-90-giorni.md)). Sotto, i mesi.
- **Oggi** è una linea sottile con la parola sopra; una **gara** ha la lettera della sua importanza, piena per la A. Se due gare sono vicine resta la lettera della più importante.
- **Un giorno**: passando con il mouse, toccando, o con le frecce (Pag per una settimana, Inizio e Fine) cambiano i tre numeri, e il titolo dice la data, la gara e quante attività. Nessun riquadro copre il disegno.
- Se i dati sono fermi il titolo dice fino a quando («all'8 ott»), e a destra dell'ultimo giorno non c'è niente.
- **Per chi non lo vede** è un cursore con il giorno e i valori a parole, e una descrizione con periodo, ultimo dato e gare.

## Regole mobile

- **1180 px**: margini più stretti, nella testata le voci di destra restano solo icone. **1000 px**: le pagine dell'atleta, o «Tutti» e «Da fare», sono una barra in basso. **760 px**: anche il pulsante è in basso, le due metà di una pagina diventano una vista alla volta, le finestre salgono dal basso.
- Le soglie dentro una pagina dipendono dal loro contenitore (`@container`), non dallo schermo.
- **Larghezza minima e scorrimento**: nessun elemento sporge dallo schermo fino a 280px di larghezza, e niente scorre in orizzontale, né la pagina né una sua parte ([decisioni/0071](decisioni/0071-nessuno-scorrimento-orizzontale.md)). Su Android il testo ingrandito nelle impostazioni rimpicciolisce la larghezza utile (un telefono da 412px diventa ~280px), e una sola riga più larga dello schermo fa rimpicciolire al browser tutta la pagina, che sembra quella del PC. Le righe con elementi affiancati vanno a capo invece di sporgere: in una griglia o in un flex il contenitore ha `min-width: 0` o una colonna `minmax(0, 1fr)`. `e2e/widths.spec.ts` controlla ogni schermata a dieci larghezze, da 280 a 1440px.
- I campi hanno il testo a 17 px: sotto i 16 Safari su iOS ingrandisce la pagina al tocco ([decisioni/0026](decisioni/0026-touch-e-orientamento-pwa.md)).
- Ogni comando è alto almeno 44 px, o ha attorno una zona da toccare di quella misura.

## Pagine

**Cornice** (`AppShell.vue`):
- testata di 80 px: il segno dell'app ([decisioni/0100](decisioni/0100-icona-dell-app.md)) e «Squadra» nella pagina iniziale, «Squadra» e il nome altrove; sul telefono solo il nome, grande. Il nome apre il menu degli atleti, in ordine alfabetico e senza numeri, con «Nuovo atleta» e «Impostazioni»; cambiando atleta si resta sulla stessa vista, che riparte dall'inizio;
- un solo pulsante principale, in Squadra in alto a destra, nelle pagine a due metà largo in cima alla metà destra. Con modifiche da salvare c'è «Salva» al suo posto. Porta dove si agisce e non esegue nulla. Una proposta in preparazione non ci compare. Salta la cosa già aperta: per questo nel Piano la settimana scelta a mano resta nell'indirizzo;
- accanto al nome le tre pagine dell'atleta: Settimana, Percorso, Scheda. Sono link; il Feedback tiene accesa «Settimana», la pagina del piano «Percorso»;
- sotto i 1001 px le viste «Tutti» e «Da fare», o «Squadra» e le pagine dell'atleta con la loro icona, sono una barra in basso; sotto i 760 px anche il pulsante è in basso, sopra la barra, e la testata scorre via con la pagina;
- senza rete, o se il server non risponde, una riga sotto la testata lo dice e restano gli ultimi dati letti.

<a id="da-sistemare"></a>**Da sistemare** (`AthleteFixes.vue`, `useAthleteFixes.ts`, [decisioni/0109](decisioni/0109-i-problemi-nella-pagina-dell-atleta.md)): una riga in cima alle pagine di un atleta, solo se c'è qualcosa. In vista la cosa più urgente, con l'ordine e le parole di Squadra (`isFix` in `domain/squad.ts`); «altre 3» apre le altre, «tutte» le sedute o gli sport uno per uno.
- Toccandola si arriva dove si sistema; se ci si è già resta scritta. Triangolo e rosso solo per ciò che non funziona. Non ci sono le cose che hanno già il loro pulsante: sedute da inviare, feedback, il rientro nella Settimana.
- I valori diversi da Intervals.icu portano alla Soglia, con [«Quale vale?»](#quale-vale), e ci sono solo se una seduta da oggi in poi li usa.
- Una lettura non riuscita è una voce con «Riprova», che rilegge tutto ciò che manca: cose da fare, zone e soglie (entro 20 secondi), Impostazioni, sedute, feedback. Se la pagina lo dice già, la riga non lo ripete.

**Squadra** (`SquadPage.vue`, regole in `domain/squad.ts`): una tabella con una riga per atleta.
- Colonne: Svolte, In parte e Senza attività della settimana conclusa, scritta sopra; Forma, con la data se il dato ha più di due giorni; Giorni alla gara A, o «B dom» nei sette giorni prima di una gara B che viene prima della A; senza una gara A quella dopo, con la sua lettera («B 32»); Da fare. Una cella vuota vuol dire zero o niente. La (i) accanto ad «Atleta» spiega colonne e ordine.
- «Da fare» mostra una sola etichetta di due o tre parole. «+2» apre l'elenco con le frasi intere e i link; «tutte» c'è quando una sola voce raccoglie più sedute.
- La riga è un solo link verso la prima cosa da fare, o verso la scheda se non c'è niente. Uno spazio separa i gruppi: oggi e domani, feedback, il resto, chi è a posto (con il nome più leggero).
- Sotto il nome di chi è assente «torna lun 18», o «al massimo 45 min». Fra le cose da fare «Assenza da inviare», «Assenza da decidere» se è solo sul suo calendario e tocca delle sedute, «Rientro lun 18».
- Una segnalazione dell'atleta: «Non riesce, domani», «Malattia, oggi». Se riguarda oggi o domani sta davanti ai feedback, e il pulsante principale è «Rispondi a Giulia».
- Per le gare «Gara non partita», «Gara da aggiornare», «Gara da togliere», che aprono la finestra dell'invio; «Gara spostata» e «Gara tolta» se l'ha fatto l'atleta, e «Gara da decidere» se l'ha scritta l'atleta e cade nel piano.
- Sul telefono la riga ha nome e numeri, e sotto l'etichetta e «gara 48 g».

**Come sta** (`AthleteNow.vue`): una riga sotto la testata in Settimana, Percorso e Feedback. La settimana conclusa con i numeri di Squadra, le sedute facili più dure, la forma e la prossima gara; sonno, HRV e frequenza a riposo solo se si sono mossi davvero (10%, 10% e 5% sulla media di 28 giorni); «così così da 3 giorni» solo da tre giorni di fila. Assenza e limiti che valgono oggi chiudono la riga, uno scritto e gli altri in «+1». Nel feedback di quella settimana i conti non si ripetono; sul telefono la riga non c'è con una seduta o una settimana dello Storico aperta.

**Settimana** (`WeekPage.vue`, [decisioni/0092](decisioni/0092-settimana-seduta-e-riepilogo.md)): le sedute giorno per giorno a sinistra, quella scelta a destra; sul telefono una vista alla volta.
- Una riga per seduta: il disegno (`SessionShape.vue`, largo quanto dura e alto quanto la zona, con la stessa scala per tutta la settimana), il nome, una sola parola di stato, il lavoro principale o, se la zona è una sola, «Z2», l'RPE se è svolta, e i minuti. Sotto il disegno la barra scura dice i minuti svolti; una seduta tolta, mai inviata o senza attività è solo un contorno. Le parole e il loro ordine sono in `domain/weekRow.ts`; se va tutto bene non c'è nessuna parola.
- In cima quante sono svolte, sedute e ore; la (i) dice il piano, l'intensità prevista e come si legge il disegno. Il menu «Piano» ha «Prosegui», «Ripianifica da…» o «Genera», «Approva le bozze senza inviare», «Controlla il calendario» (il riepilogo, anche senza nulla da inviare), «Storico» e la guida. Accanto ai numeri «Riduci la settimana», se si può, o «Torna com'era». «Feedback», accanto alla data, apre quello della settimana, se c'è. I minuti previsti accanto a quelli svolti si scrivono da 5 minuti di differenza in su.
- Il pulsante principale è della pagina: «Approva e invia 4 sedute», «Invia 2 modifiche». Se c'è solo da scegliere che cosa fare di una seduta rimasta più avanti sul calendario, «1 da decidere», finché non la toglie o quel giorno non passa. Le sedute a cui manca una soglia nella scheda non si contano; se sono tutte così, «2 sedute ferme» apre il riepilogo con il motivo. Senza nulla da inviare torna quello della cornice. Senza chiave approva e basta.
- Un giorno di assenza dice «Assente», o «Al massimo 45 min»: toccandolo si cambia. Una seduta tenuta si vede lo stesso. In fondo «Aggiungi assenza»; in cima, se serve, «Rientra lunedì 18?» con «Conferma o allunga».
- Una segnalazione mette la sua parola sulle righe che riguarda («non riesce», «malattia»). Se non riguarda nessuna seduta sta sopra i giorni, con «Segna assente» e «Segna come letta». «Dati in arrivo»: l'atleta l'ha fatta, l'attività non c'è ancora.
- Un link a una seduta apre la sua settimana. Sul computer, senza averne scelta una, a destra c'è la prossima da fare, e resta quella finché non si cambia settimana. Le frecce ← → della tastiera passano da una seduta all'altra.

**Seduta** (`SessionPanel.vue`): disegno grande, parti con zona e watt, passo o battiti, nota, e i comandi di tutti i giorni.
- Giorno (i sette della settimana) e durata (− e + di 5 minuti) si salvano da soli. «Togli la seduta» si annulla con «Rimetti la seduta»; se era svolta chiede conferma, e di una segnata a mano toglie anche l'attività registrata su Intervals.icu; una bozza che l'atleta non ha mai avuto si elimina, con conferma. «Torna a quella che ha l'atleta» toglie le modifiche non inviate. «Va bene così» accetta una seduta da verificare; «Approva senza inviare» approva solo quella. Se manca qualcosa per inviarla, un avviso lo dice.
- Lo sforzo da 1 a 10, per «Segna come svolta» e «Aggiungi RPE», si dà lì sotto (`EffortForm.vue`), con «Copia la spiegazione per l'atleta» e una conferma: gli altri comandi aspettano.
- Per una seduta passata o svolta: «Segna come svolta», «Scegli l'attività» o «Cambia attività», «Aggiungi RPE», «Non l'ha svolta». Se l'atleta l'ha ancora in un giorno che deve venire lo dice, con «Decidi se toglierla». «Minuti in zona» (con distanza, zone alte e la soglia da cui vengono i valori, quella di quel giorno) e «Cronologia» sono chiusi in fondo; una cronologia non letta lo dice e si può riprovare.

- **«Rispondi a Giulia»** ([decisioni/0103](decisioni/0103-l-atleta-risponde.md)): un riquadro (`.nx-answer`) sopra il disegno, con ciò che l'atleta ha scritto. Giorno e durata si spostano lì dentro, con «Segna assente» (giorni e tipo già scelti), «Togli la seduta» e «Lascia la seduta». Dopo una modifica dice «La risposta vale quando la invii». Passato il giorno resta «Aveva scritto: non riesce.».

**Modifica della seduta** (`SessionEditor.vue`, `domain/blockEdit.ts`): a tutta pagina, con `modifica=1` nell'indirizzo.
- In cima i sette giorni con i disegni delle altre sedute (`SessionDays.vue`): un tocco la sposta. Data precisa, sport, obiettivo e note stanno in «Data, sport e obiettivo», chiuso.
- Si tocca un blocco del disegno e nel riquadro si cambiano ripetizioni, durata, zona e ordine. Un blocco non è mai più stretto di un dito, finché ci sta. Da tastiera: frecce per passare a un altro, Alt con le frecce per spostarlo, 1–7 per la zona, + e − per la durata, Canc per toglierlo.
- Ogni modifica si salva dopo circa un secondo e la pagina lo scrive accanto a «Seduta». Un errore è scritto sotto il suo campo e sul blocco, e ferma il salvataggio. «Annulla» torna indietro di una modifica alla volta, «Annulla tutto» a com'era aprendo la pagina. La durata si può scrivere anche «1:30».
- «Zone in» sceglie potenza, frequenza cardiaca o passo per quella seduta. A frequenza, con blocchi di lavoro sotto i 3 minuti: «Blocchi brevi: a battiti non funzionano, il cuore arriva tardi.», qui e nella seduta.

**Assenze e limiti** (`AbsenceFlow.vue`, [decisioni/0097](decisioni/0097-assenze-limiti-rientro.md)): finestre piccole sopra la pagina, nell'indirizzo con `?dialogo=`.
- **Assenza** (`AbsenceDialog.vue`): tipo, dal, al, «Si allena» No o Poco con i minuti. Poi «Che cosa cambia»: una riga per seduta con la proposta già scelta («Togli», «45 min», «facile, 45 min») e le altre in un menu, compreso «Sposta a». Il totale di una settimana compare solo se cambia. «Conferma e invia» salva tutto insieme e apre il riepilogo di sempre, che parte da solo se non c'è altro da decidere.
- **Limite**: sport, «Solo una parte» con che cosa evitare, o «Tutto lo sport»; la scadenza la sceglie il coach.
- **Rientro** (`ReturnDialog.vue`): le sedute dei primi tre giorni, quelle di qualità già «facile» dopo malattia o infortunio; «Sì, rientra», «Allunga» e, dopo una pausa lunga abbastanza, «Ripianifica più piano».
- Accorciando o togliendo un'assenza, le sedute che aveva tolto si possono rimettere: dopo le ferie è già scelto, dopo malattia o infortunio no. In una settimana ridotta nel frattempo la proposta è «Rimetti corta».
- Se assenze e limiti non si riescono a leggere la finestra non si apre e un avviso lo dice; nel Piano l'avviso sta in cima alle scelte, con «Riprova».

**Gara sul calendario** (`RaceDialog.vue` in `RaceFlow.vue`, [decisioni/0099](decisioni/0099-gare-orologio-vasca.md)): si apre dopo «Salva» se una gara è nuova, cambiata o tolta, e dice giorno di prima e di dopo. Sotto, le sedute di quel giorno e del giorno prima, con «Togli» da spuntare. «Invia» apre il riepilogo di sempre; «Non ora» la lascia da inviare.

**Riepilogo prima di ogni invio** (`SendReviewDialog.vue`, regole in `domain/sendReview.ts`): una riga per seduta con prima e dopo, e perché riparte se un invio non era riuscito; in cima ciò che è da decidere, senza una scelta già fatta; chiuse in fondo quelle che non partono, con il motivo, e quelle già uguali sul calendario. Se alcune sono ferme per un valore diverso su Intervals.icu, «Su Intervals.icu» dice quale e com'era, il pulsante diventa «Aggiorna Intervals.icu e invia 4» e accanto c'è «Invia solo 2». Durante l'invio ogni riga, scelte comprese, ha il suo esito, e «Riprova» manda solo ciò che manca. Sul telefono sale dal basso.

**Piano** (`PlanPage.vue`, [decisioni/0094](decisioni/0094-il-piano-a-pagina-intera.md)): «Genera», «Prosegui» e «Ripianifica» a pagina intera; è accesa la voce «Percorso». A sinistra le settimane, a destra le scelte o ciò che si legge; sul telefono le scelte stanno sotto, la seduta aperta copre l'elenco.
- **Scelte.** Una riga per settimana: le ultime quattro con tutto lo svolto, anche fuori dal piano, poi le nuove con fase, gara, barra (chiaro com'è ora, grigio come diventa), ore e, per sport, i minuti: un tocco li fissa, e quelli fissati sono in grassetto. Gli avvisi stanno sotto la loro settimana, con il perché nella (i). «Sedute» mostra quelle in piano, da spuntare se restano. Accanto: che cosa rifare, dal, settimane, «Una settimana di carico» con − e + di 10 minuti per sport, la nota per Claude; il resto in «Altre scelte». Sul telefono le ore delle settimane si ripetono sopra − e +, per vedere l'effetto.
- **Assenze.** La settimana ha «2 giorni assente», con il perché nella (i), e i minuti già calati. Se PCoach ha acceso il rientro prudente o fa ripartire il ciclo, «Altre scelte» è aperto: «Rientro prudente» si spegne con un tocco e «Dopo la pausa» ha «Riparte da carico 1» e «Prosegue».
- **Attesa.** «In preparazione», con «Torna alla squadra» e «Annulla»: la proposta si ritrova. Un errore sta in cima alle scelte, che restano, con «Usa Claude a mano».
- **Proposta.** «27 sedute, 5 tolte», «1 da guardare», «Cambia le scelte», «Scarta». Una riga per settimana con ore prima e dopo e la qualità a parole; se ne apre una alla volta. Nei disegni delle sedute la sagoma chiara è com'era (`SessionShape`, `was`), e sotto il nome «era …» solo se la differenza si nota.
- **Una seduta della proposta** (`PlanProposalSession.vue`): come in Settimana, con «Qualità 1 di 8», nota, giorno e durata da ritoccare, «Tieni quella di ora» o «Escludi», e «Rimetti quella di Claude» se è stata toccata. Se PCoach l'ha portata ai minuti del coach, accanto alla durata c'è quella scritta da Claude. Frecce ← → da tastiera.
- **Una settimana** (`PlanProposalWeek.vue`): minuti per sport con − e +, o scritti toccando «2 sedute», prima e dopo, e i minuti da Z4 in su. Dalla stessa finestra si cambiano sedute, giorno del lungo e settimana di carico, senza una richiesta nuova.
- **Claude a mano** (`PlanManualDialog.vue`): «Copia la richiesta», che si può anche leggere, e il riquadro per la risposta, che si ritrova tornando sulla pagina. Annullando dopo aver copiato o incollato chiede conferma.
- **Pulsanti.** «Genera la proposta»; poi «Applica e invia», che apre il riepilogo, e «Applica senza inviare», che porta alla prima settimana. Senza chiave c'è solo il secondo.

**Scheda** (`ProfilePage.vue`, [decisioni/0095](decisioni/0095-scheda-e-impostazioni-da-leggere.md)): a sinistra si legge l'atleta (`ProfileRows.vue`), a destra si cambia una parte sola, nell'indirizzo con `?parte=`. Sul telefono una vista alla volta.
- Una riga per cosa (`FactRow.vue`), tutta da toccare, con «da salvare» dove qualcosa è cambiato e «da confermare» dove l'atleta chiede altro. Le soglie in cifre grandi, con da quando valgono e com'erano, oppure «di 6 mesi fa», «manca» o il valore di Intervals.icu se è diverso. Le gare in ordine di data, con le passate chiuse. La disponibilità sono i sette giorni, con il tempo massimo sotto e i disegni delle sedute di questa settimana sopra.
- Una gara, una rilevazione o uno sport già salvati si tolgono solo dopo una conferma.
- «Salva» e «Annulla» stanno nella testata e compaiono con le modifiche; dopo «Annulla» c'è «Rimetti», anche dentro la parte aperta sul telefono. Fuori dalla Scheda «Salva» c'è lo stesso. Un errore apre la sua parte da qualunque pagina, mette il fuoco sul campo e la riga dice «da correggere»; sparisce appena il valore torna giusto. Un riquadro aperto non si chiude mentre si scrive.
- Chiusa una parte sul telefono, si torna alla sua riga.
- **Soglia** (`ProfileThresholdPart.vue`): il valore, «Nuova rilevazione» con la data di oggi, «Correggi»; 5 o 7 zone e la scala in watt o passo (`ZoneScale.vue`); sotto «Prima» le precedenti («Altre rilevazioni» se ce n'è una dopo che non ha quel valore). In cima, se serve, [«Quale vale?»](#quale-vale). La rilevazione principale è quella da cui viene il valore di oggi. Per la bici «Rulli, in meno della strada», con i watt accanto. Scrivendo un valore nuovo compare l'effetto: «12 sedute cambiano. Z4: 207–242 W → 216–252 W», i rulli e chi ha una seduta oggi o domani da avvisare; sotto, la casella «Aggiorna anche Intervals.icu», che scrive dopo il salvataggio.
  - Battiti ([decisioni/0105](decisioni/0105-battiti-e-misura-per-sport.md)), per corsa e bici: FC di soglia e massima stanno nella piega «Battiti» della rilevazione; un campo vuoto dice «resta 172». Sotto la scala, la piega «In battiti» con le zone, aperta se lo sport va a frequenza.
  - Misura (`MeasurePick.vue`): «Sedute di bici a» Potenza o Frequenza, «Corsa facile a» Passo o Frequenza. Dopo il salvataggio, se in piano ce ne sono nell'altra misura: «9 sedute in piano sono a passo. Passale a frequenza», e poi «Rimettile com'erano» finché almeno una resta come l'ha lasciata il passaggio. Tornando a passo o potenza si propone solo se la misura è appena cambiata: una seduta a frequenza può essere voluta. Con la scheda modificata altrove non propone niente finché non si rilegge. Lo ricorda `measureMemory.ts` per atleta e sport, anche cambiando pagina, fino a «Esci». Con lo Sweet Spot dice anche quante saranno, o non saranno più, da verificare. Se manca la FC di soglia lo dice.
- <a id="quale-vale"></a>**«Quale vale?»** (`WhichValue.vue`, [decisioni/0096](decisioni/0096-quale-valore-vale.md)), nella Soglia: i valori di uno sport diversi fra PCoach e Intervals.icu, tutti insieme, con PCoach già scelto e accanto quante sedute li usano. Il pulsante dice che cosa succede: «Aggiorna Intervals.icu», «Usa 245 W», «Salva le scelte». Prendendo una soglia da Intervals.icu si chiede la data della rilevazione, da quella dell'ultima a oggi. I battiti ci sono solo se lo sport va a frequenza o se una seduta da oggi in poi lo è. Limiti e Sweet Spot si leggono e si portano su Intervals.icu, e prima di farlo si legge come diventano le zone là; «Cambia quelli di tutti» apre le Impostazioni. Con modifiche da salvare non si sceglie, e una riga lo dice. Se nessuna seduta li usa c'è «Va bene così», che li nasconde su quel dispositivo finché uno dei due valori non cambia o una seduta li usa. Un valore che c'è da una parte sola non è una differenza: una riga grigia con «Aggiungilo».
- **Gara** (`ProfileRacePart.vue`): si vede con qualunque obiettivo. Una passata si legge, con «Correggi». Il tapering è chiuso, con quante settimane.
- **Assenze e limiti** (`ProfileAbsencesPart.vue`): quelli che valgono, quelli scritti solo sul calendario dell'atleta con «Aggiungi» e «Ignora», i passati chiusi. Si salvano da soli, non con «Salva».
- **Sul suo calendario** (`ProfileFoundRaces.vue`): una gara per riquadro. Di quelle scritte solo dall'atleta «Aggiungi» e «Ignora», oppure «Sì, è la stessa» se ce n'è una vicina; di una spostata il giorno di prima e quello nuovo, con «Usa dom 6 dic» e «Rimetti dom 29 nov»; di una tolta «Togli la gara», «Rimettila» e «Ignora». Ci si arriva da «1 solo sul suo calendario» o «1 cambiata sul suo calendario», che ci sono solo se c'è da decidere.
- **Richiesta dell'atleta** (`ProfileProposal.vue`, [decisioni/0104](decisioni/0104-l-atleta-propone.md)), in cima alla parte che riguarda: «Giulia chiede», prima e dopo, «Metti nella scheda» e «Lascia com'è». Messa nella scheda diventa «Nella scheda: adesso salva»; «Annulla» la riporta com'era, «Rimetti» la rimette. Una gara nuova ha la sua riga fra le gare. In Squadra «Giorni da confermare», «Gara nuova da confermare», «Gara che non fa più», in coda al resto.
- **Accesso** (`ProfileAccessPart.vue`, [decisioni/0101](decisioni/0101-accesso-degli-atleti.md)): una frase dice a che punto è («nessun invito», «invito di oggi, non ancora usato», «entra dal 5 ott», «consenso ritirato»). «Copia l'invito» copia un messaggio già scritto e lo mostra, con «Manda» dove il dispositivo lo permette. Se manca qualcosa per invitare si dice una cosa alla volta, con dove scriverla. Poi «Copia un nuovo collegamento» e «Togli l'accesso». Sotto, che cosa vede l'atleta e se ha le notifiche accese. In Squadra «Consenso ritirato» sta davanti a tutto.
- **Vasca**, nella soglia del nuoto: «25 m», «50 m», «Tutte e due». Cambiandola si legge quante sedute diventano da verificare.
- **All'orologio**, in Intervals.icu: «acceso, Garmin», «non si sa» con il perché nella (i), o «invio spento» con chi lo accende e «Va bene così».
- **Disponibilità** (`ProfileDaysPart.vue`): per ogni giorno se può, quanto al massimo e che cosa fa di solito; un riquadro dice le sedute che non ci stanno più. Chi alterna ha due settimane tipo: una scelta in alto dice quale si sta cambiando ([decisioni/0110-](decisioni/0110-due-settimane-tipo.md)).
- Le altre parti sono in `ProfileMorePart.vue`. I campi sono tutti `FormField.vue`: nome sopra, unità dentro, errore sotto, spiegazione nella (i) (`InfoTip.vue`).

**Nuovo atleta** (`NewAthletePage.vue`): quattro passi, `?passo=`, con «Avanti» nella testata. Accanto, «Per il primo piano»: ogni dato, o che cosa comporta se manca. Alla fine «Genera il piano» e «Solo salva».

**Impostazioni** (`SettingsPage.vue`): la stessa forma della Scheda, con `?parte=`. Il coach cambia qui la sua password (`PasswordForm.vue`, lo stesso modulo dell'atleta): quella di adesso, quella nuova, e l'errore sotto il campo da correggere. Non passa da «Salva».
- Righe: Claude, Feedback, Metodologia, Notifiche, Privacy; sotto «Avanzate» Regole dei calcoli, Zone e rulli, che dicono «predefiniti» o quanti valori sono cambiati; sotto «PCoach» la guida «Come si fa un piano» (`PlanGuide.vue`), la versione e la password. In fondo «Esci».
- Sotto un valore cambiato c'è «predefinito 45»; «Rimetti i predefiniti» compare solo se serve, e chiede conferma solo se in quella parte ci sono modifiche non salvate. Salvando zone o rulli diversi un avviso dice a quali atleti cambiano i valori e quante sedute, con «Salva e aggiorna Intervals.icu», «Salva solo in PCoach» e «Non salvare».
- «Regole dei calcoli» ha due pieghe, «Svolta o no» e «Minuti e carico», ognuna con i suoi predefiniti. La prima ha in cima una seduta da un'ora con i minuti in cui diventa in parte e svolta.
- «Zone e rulli» disegna la scala con le fasce bassa, media e alta; i limiti si cambiano in una piega.
- **Notifiche** ([decisioni/0098](decisioni/0098-notifiche-sul-dispositivo.md)): un interruttore che vale subito e per questo dispositivo, «Manda una prova», e un esempio di ciò che arriva subito e di ciò che arriva alle 7. Se il dispositivo non può riceverle, al suo posto c'è che cosa fare. Le parole di una notifica dicono chi, che cosa e quando: «Giulia: seduta di domani non partita».
- **Privacy** ([decisioni/0101](decisioni/0101-accesso-degli-atleti.md)): nome e contatto del coach, e sotto «Che cosa legge l'atleta», che cambia mentre si scrive.
- Se le Impostazioni non si leggono restano la guida, la versione ed «Esci», con l'avviso e «Riprova».

**Ingresso dell'atleta** (`components/athlete/`, [decisioni/0101](decisioni/0101-accesso-degli-atleti.md)): una colonna.
- **Invito** (`InvitePage.vue`): «Ciao Giulia», l'email con cui entra, la password con «Mostra la password», un pulsante. Un collegamento che non vale più dice che cosa fare; aperto dove è entrato il coach lo dice e non si consuma.
- **Informativa** (`AthleteConsent.vue`, `PrivacyText.vue`): poche voci brevi, una casella mai già spuntata, «Accetto» e «Non accetto». Accettata la prima volta si apre «È tutto giusto?»: gli stessi dati, con «È tutto giusto» e «Salta».
- **I tuoi dati** (`AthleteData.vue`, [decisioni/0104](decisioni/0104-l-atleta-propone.md)): una riga per cosa, che si tocca e apre una finestra (`AthleteAskDialog.vue`). «Salva» per ciò che scrive da solo, «Invia al coach» per ciò che propone: «Decide il tuo coach», e fino alla risposta la riga dice ciò che vale adesso.
  - Una richiesta aperta sta sotto la sua riga (`AthleteProposal.vue`) con prima e dopo e «Ritira»; le gare nuove sono in elenco, tratteggiate finché il coach non dice di sì. La risposta si legge anche in Oggi, con «Ho visto».
  - «Le tue soglie» (`AthleteThresholds.vue`), uno sport per riga: il valore, e aperta le zone con la parola e i watt o il passo. Le zone in battiti ci sono se lo sport o una seduta va a frequenza; la FC massima mai.
  - «Notifiche» (`ui/PushSwitch.vue`, lo stesso interruttore del coach); chiusi in fondo «Cambia la password» e «Che cosa vede il tuo coach», con «Scarica i tuoi dati» e «Ritira il consenso». Poi «Esci».

**Pagine dell'atleta** (`AthleteApp.vue`, [decisioni/0102](decisioni/0102-pagine-dell-atleta.md)): Oggi, Settimana, Gara, Messaggi; in basso sul telefono, in alto sul computer. Il suo nome, o la figura sul telefono, apre «I tuoi dati». Sul computer due colonne, sul telefono la seconda sta sotto.
- **Oggi** (`AthleteToday.vue`): quante fatte questa settimana e quanto manca alla gara, poi la seduta. Con due sedute un pulsante per ognuna, aperta la prima da fare. Accanto il prossimo giorno con una seduta e il messaggio. Senza sedute dice «Oggi riposo», «Assente» o «Oggi si gara».
- **Il tuo carico** (`AthleteLoad.vue`), in fondo a Oggi: «più del solito», «come al solito» o «meno del solito» e il perché dal piano, in una riga. Aperto, otto settimane con le ore previste e fatte; mai il numero della forma. Senza dati abbastanza non c'è.
- **Domanda delle notifiche** (`AthletePushAsk.vue`), solo sul telefono e una volta sola: che cosa arriva e quando, «Sì, avvisami» o «Non ora». Su iPhone, fuori dalla schermata Home, spiega come aggiungere PCoach.
- **Come stai?** (`AthleteMood.vue`, [decisioni/0103](decisioni/0103-l-atleta-risponde.md)), in Oggi: «Bene», «Così così», «Male», alti quanto un dito. Dopo la risposta resta una parola in cima, che si tocca per cambiarla. «Male» apre poche domande; chiusa senza rispondere non salva niente.
- **Segnalazione e risposta** (`AthleteReport.vue`): «Hai scritto: non posso, domani. Decide il tuo coach.», con «Ritira»; poi, seduta per seduta, che cosa è cambiato, con «Ho visto». Senza rete: «Non ancora partita: aspetta la rete.».
- **Una seduta** (`AthleteSession.vue`): si legge a un braccio di distanza. Titolo e durata, disegno, poi ogni parte in ordine: quanto dura e quanto forte in `--t-far` (32 px, solo qui), sotto il ruolo e la zona a parole («Lavoro, molto forte»). La tacca a sinistra riprende altezza e colore del disegno. In fondo la nota del coach e che cosa si può dire (`AthleteSay.vue`): «L'ho fatta» prima, «Racconta com'è andata» o «Non l'ho fatta» dopo. «Non riesco» è il pulsante della pagina, sempre in vista con una seduta ancora da fare davanti. Lo sforzo è una fila di numeri da 1 a 10 con la parola accanto. La (i) accanto al titolo dice quale zona è ogni parola. Senza soglia, o con i battiti, al posto dei watt c'è la zona.
- **Settimana** (`AthleteWeek.vue`, `AthleteRow.vue`): le righe della Settimana del coach, con il valore del lavoro principale («289–330 W») e una parola: «fatta», «in parte», «non arrivata». Sul telefono la seduta aperta copre l'elenco.
- **Gara** (`AthleteRace.vue`): i giorni che mancano in grande, poi le fasi in fila: un quadratino per settimana, pieno chiaro se passata, nero quella di adesso, vuoto se deve venire. Le gare stanno al loro posto, con la bandiera. Una settimana senza piano è «Da preparare».
- **Messaggi** (`AthleteMessages.vue`): l'ultimo per intero, gli altri in elenco. Un messaggio non ancora aperto mette «1» sulla voce.
- Parole: niente sigle e niente nomi del metodo. «Non arrivata» è una seduta passata senza attività: può averla fatta senza orologio.

**Feedback** (`FeedbackPage.vue`, [decisioni/0093](decisioni/0093-feedback-percorso-storico.md)): una settimana alla volta, con le frecce; a sinistra com'è andata, a destra il messaggio. Sul telefono il messaggio sta sotto.
- In cima «4 di 7 svolte, 2 in parte» e le ore. Poi solo le sedute diverse dal previsto (`SessionRows.vue`), con la parola, il numero che la spiega e, dove serve, «Aggiungi RPE» o «Segna come svolta»; un tocco sulla riga apre la seduta. Le attività in più sono in elenco nel loro giorno. «5 come previsto» si apre.
- Nel feedback più recente «La settimana che inizia», con fase, sedute e ore. «Altri dati», chiuso: i minuti di ogni sport in una tabella, l'aderenza delle ultime otto settimane (`AdherenceTrend.vue`: una colonna per settimana con il suo numero, che si tocca e apre quella settimana), poi una riga per dato con il nome a sinistra e il valore a destra (`FeedbackWeekData.vue`): settimana prima, fitness, fatica, RPE, intensità, sonno, HRV, frequenza a riposo, come stava, limiti dei dati. Solo fatti, senza colori.
- **Messaggio** (`FeedbackMessage.vue`): un campo sempre modificabile, alto quanto il testo, che si salva da solo; se non riesce, sotto c'è «Testo non salvato. Riprova». Il pulsante principale è «Approva e copia», poi «Copia» accanto al testo; corretto dopo, «da ricopiare» e «Salva e copia». Se l'atleta entra in PCoach il pulsante è «Approva», poi «Approva la correzione», e sotto si legge che lo trova lì. Gli avvisi stanno sopra il testo, uno per riquadro (`.nx-alert`): non riscritto, sedute cambiate dopo, settimana ridotta non detta, non copiato.
- Sotto il testo «Rigenera» (con «Che cosa correggere»), «Riprendi il testo di prima», «Riduci la settimana che inizia» e, con meno di metà sedute svolte, «Ripianifica». «In preparazione», «Non è stato scritto» e «Nessuna seduta da valutare» dicono ognuno che cosa si può fare; dopo una settimana di assenza «Era assente: niente da valutare». Se la settimana ridotta è tornata com'era e il messaggio lo dice ancora, un avviso offre «Togli la frase».

**Percorso** (`PathPage.vue`): in testa la gara A con data, distanza e obiettivo, o fin dove arriva il piano, e «Prosegui il piano», «Ripianifica» e «Storico».
- Una colonna per settimana (`PathChart.vue`), alta quanto le ore: chiaro il previsto, scuro lo svolto, tratteggiata se è ancora senza piano; sotto le fasi. Ogni gara è una linea nel suo giorno, con la lettera e, se ci sta, il nome. Toccandola si leggono fase, ore, sedute e gare, con «Apri la settimana». Sotto i 560 px di spazio una riga per settimana, da tre settimane fa.
- A destra il [grafico del carico](#grafico-del-carico).

**Storico** (`HistoryPage.vue`, `panoramica?vista=storico`): una riga per settimana con la barra delle ore e, a parole, solo ciò che non è andato. Filtri per sport, esito («Assente» compreso) e piano; con un filtro la riga dice quante sedute ci sono. A destra le sedute della settimana scelta, comprese annullate e sostituite, e il messaggio da ricopiare; sul telefono è una vista a parte. Venti settimane alla volta.

**Riduci la settimana** (`ReduceWeek.vue`), nella pagina al posto della Settimana o del Feedback da cui si apre: «Tieni la qualità», le ore prima e dopo, ogni seduta prima e dopo (`SessionChanges.vue`), e in alto «Riduci e invia»; «Riduci senza inviare» sta sotto. Su una settimana ridotta «Torna com'era».

**Finestre piccole.** «Scegli l'attività» (`ActivityChoiceDialog.vue`): le attività di quei giorni, con quella scelta già segnata e «Torna all'automatico». «Come si fa un piano» (`PlanGuideDialog.vue`, `?guida=piano`): sette passi, dal menu «Piano», da una settimana senza piano e dalle Impostazioni.

**Ingresso** (`LoginView.vue`): email e password, uguale per il coach e per gli atleti; l'errore sta sotto i campi e il fuoco torna sulla password.
