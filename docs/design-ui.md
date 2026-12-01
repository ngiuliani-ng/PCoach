# Linee guida grafiche

**Quando leggerlo**: prima di aggiungere o modificare un componente visuale, per restare coerenti con la direzione visiva, i token di design, la tipografia, gli stati dei componenti, le regole di accessibilità o il comportamento mobile.

## Direzione visiva

PCoach è uno strumento di lavoro per un coach di endurance, non una vetrina. Le scelte di fondo, motivate in [decisioni/0016](decisioni/0016-direzione-visiva-dati-al-centro.md):

- **I dati di allenamento sono l'unico elemento visivamente forte**: la curva di forma nel grafico del carico e le barre a zone delle sessioni. Tutto il resto (sezioni, campi, navigazione) è sobrio e piatto.
- **Un solo livello di card.** Le sezioni sono piatte, separate da un filetto e dal titolo; il bordo con raggio è riservato alle *unità* di contenuto (una disciplina, un evento, una rilevazione, una settimana del piano, il grafico). Dentro un'unità le parti si separano con filetti, mai con altre card.
- **Ogni colore ha un solo significato**: l'accento indica l'azione primaria e la selezione; i colori di zona indicano solo le zone; i colori semantici solo errori e avvisi; le serie del grafico non riusano nessuno di questi.
- **Struttura, non decorazione**: niente stringhe di metadati unite da punti mediani, niente etichette in maiuscolo, niente numerazioni ("Disciplina 1") per elementi che non sono una sequenza. Le unità si intitolano con il loro contenuto (la disciplina, il nome dell'evento, la data della rilevazione).

## Design token

Variabili CSS definite in `app/src/styles/tokens.css`, con tema chiaro in `:root` e tema scuro quando il sistema lo chiede (`@media (prefers-color-scheme: dark)` su `:root:not([data-theme="light"])`); `data-theme="light"` o `data-theme="dark"` sul root forzano un tema. Ogni blocco dichiara `color-scheme` (`light` o `dark`), così date, menu, caselle e barre di scorrimento native seguono il tema della pagina.

| Token | Uso |
|---|---|
| `--bg` | Sfondo della pagina (le sezioni piatte stanno direttamente su di esso) |
| `--surface`, `--surface-2` | Sfondo di sidebar, unità di contenuto, campi di input e dialoghi / sfondo di hover, selezione in sidebar e badge neutri |
| `--text`, `--text-muted` | Testo primario / testo secondario |
| `--border` | Bordi delle unità, filetti tra sezioni e righe |
| `--border-control` | Bordo dei campi (input, select, textarea): almeno 3:1 con lo sfondo del campo e della pagina |
| `--accent`, `--accent-contrast` | Azione primaria e selezione (tab attiva, atleta aperto, segmento scelto, settimana corrente) / testo sopra uno sfondo accento |
| `--focus` | Colore del bordo e dell'alone di focus |
| `--danger`, `--danger-bg`, `--warning`, `--warning-bg` | Stati semantici di errore e attenzione: colore del testo e relativo sfondo |
| `--chart-ctl`, `--chart-atl`, `--chart-tsb`, `--chart-bar` | Serie del grafico del carico — vedi [§ Grafico del carico](#grafico-del-carico) |
| `--chart-done` | Il fatto nei dati: barre dell'aderenza, volume svolto e attività extra del feedback, barra d'esecuzione della seduta. Un inchiostro neutro (`#2A3240` chiaro, `#DCE2EA` scuro), non l'accento, che resta il colore delle azioni; almeno 3:1 su sfondo e superficie e lontano dall'accento anche per i daltonici (`tokens.test.ts`, [decisioni/0061](decisioni/0061-colori-dei-dati.md)) |
| `--zone-1`…`--zone-7`, `--zone-unknown` | Colori delle zone di allenamento, da Z1 (recupero) a Z7 (massimale), con una serie per tema, e delle zone non riconosciute — vedi [§ Zone e discipline](#zone-e-discipline) |
| `--font-ui`, `--font-mono` | Stack tipografico dell'interfaccia / delle chiavi, degli identificatori tecnici e del JSON |
| `--fs-xs` … `--fs-2xl` | Scala tipografica: 12, 13, 14, 16, 20, 28px |
| `--sp-1` … `--sp-7` | Spaziature: 4, 8, 12, 16, 24, 32, 48px |
| `--radius-sm`, `--radius-md` | Raggi: 6px per i controlli (input, pulsanti, badge), 8px per le unità di contenuto |
| `--titlebar-h` | Altezza della barra di trascinamento della PWA desktop (linea di 1px inclusa); `0px` fuori da Window Controls Overlay |

Dimensioni dei caratteri, spaziature e raggi nei componenti usano questi token. Restano valori in px diretti solo dove la misura è geometrica e non tipografica (larghezze fisse come la sidebar da 260px, dimensioni delle icone, altezze minime dei controlli, coordinate del grafico SVG).

La barra del titolo della finestra PWA e la barra di stato mobile seguono `--surface` (lo sfondo della sidebar): `#1C2025` su tema scuro e `#FFFFFF` su tema chiaro, dichiarati via `prefers-color-scheme` in `index.html` (vedi [sviluppo-deploy.md § PWA](sviluppo-deploy.md#pwa-progressive-web-app) e [decisioni/0014](decisioni/0014-colore-finestra-pwa-continuita-sidebar.md)).

## Barra di trascinamento (PWA desktop)

Sulla PWA installata su desktop Chromium (Edge/Chrome) la finestra usa Window Controls Overlay: la barra di sistema non mostra nome né icona dell'app, il contenuto si estende sotto di essa e restano visibili solo i pulsanti di sistema. La fascia superiore è disegnata dall'app (`body::before` in `base.css`, attivo solo con `@media (display-mode: window-controls-overlay)`): sfondo `--surface`, linea inferiore di 1px in `--border` (lo stesso colore dei bordi della sidebar) e `app-region: drag` per trascinare la finestra. L'altezza è `--titlebar-h`; fuori da quella modalità la fascia non esiste. Il manifest che attiva la modalità è descritto in [sviluppo-deploy.md § PWA](sviluppo-deploy.md#pwa-progressive-web-app), le motivazioni in [decisioni/0015](decisioni/0015-barra-titolo-window-controls-overlay.md).

Regole per chi modifica il layout:
- Ogni regola che assume una viewport che parte da 0 usa `--titlebar-h`: `.app`, `.sidebar` e le schermate di caricamento e login sottraggono `--titlebar-h` a `100vh`; sidebar sticky, header di pagina sticky, drawer, toggle e backdrop mobile partono da `--titlebar-h`.
- Un elemento interattivo posto dentro la fascia deve dichiarare `app-region: no-drag`, altrimenti non riceve i click.

## Tipografia

- Font di sistema (`--font-ui`, stack `-apple-system, ...`). Nessun web font viene caricato da remoto. `--font-mono` (`JetBrains Mono` se installato, altrimenti i monospace di sistema) è riservato a chiavi API, identificatori tecnici (modello Claude, fuso orario) e JSON: mai per numeri o etichette.
- Le cifre sono tabulari ovunque (`font-variant-numeric: tabular-nums` su `body` e sui campi), così i numeri si allineano senza monospace.
- Gerarchia: titolo di pagina `h1` `--fs-2xl` (600, `--fs-xl` su mobile), titolo di sezione `h2` `--fs-lg` (600, colore `--text`), sottosezione `h3` `--fs-md` (600), testo `--fs-md`, etichette dei campi e testi di aiuto `--fs-xs` in `--text-muted`. Nessuna etichetta in maiuscolo (`text-transform` non viene usato).
- Livelli dei titoli senza salti: sotto l'`h1` della pagina le sezioni, i titoli dei dialoghi, del pannello della seduta e le settimane dello storico sono `h2`, le sottosezioni `h3`; sotto un titolo di gruppo come «Avanzate» le sezioni sono `h3` e le loro sottosezioni `h4`. Lo stile viene dalle classi e dal contesto (`section.block h2`, `.section-title`, `.subsection-title`), così cambiare livello non cambia l'aspetto.
- Titolo del documento (`App.vue`): dice dove si è, «Pagina – Atleta – PCoach» («Piano – Giulia Ferri – PCoach», «Impostazioni – PCoach», «Accesso – PCoach»).
- I testi lunghi (aiuto, feedback, note) hanno una larghezza massima di 70 caratteri.

## Testi dell'interfaccia

- **Date** sempre in italiano tramite `formatDate` (`constants.ts`): "10 ott 2026", o "10 ott" quando l'anno è implicito (giorni di una settimana del piano). Mai date ISO a schermo.
- **Valori interni** (enum dello schema, chiavi di disciplina) non compaiono a schermo: passano da etichette (`disciplineLabel`, `PERIODIZATION_LABELS`, le liste di opzioni in `constants.ts`).
- **Valori con segno** come il TSB usano `formatSigned`: segno sempre esplicito e vero segno meno ("+4", "−12").
- **Pulsanti** con verbo e oggetto quando l'azione non è ovvia ("Elimina scheda", "Ricarica e scarta le modifiche"); il pulsante di conferma di un dialogo dice esattamente cosa succede.
- **Errori e stati vuoti** spiegano cosa fare: "Nessun piano. Scegli da quando partire e per quante settimane: Claude propone le sedute, tu le controlli e le approvi", non un generico "Nessun dato".

## Iconografia

- Set vettoriale unificato basato su `lucide-vue-next` per tutti i controlli e gli indicatori: toggle sidebar mobile, pulsanti sidebar, caret delle sezioni comprimibili, toggle password, azioni di aggiunta (`Plus`) e rimozione (`Trash2`, `X`), esporta (`Download`), icone delle discipline (`Footprints` corsa, `Bike` bici, `Waves` nuoto, `Dumbbell` palestra, `Activity` per le discipline non riconosciute, da `disciplineIcon` in `constants.ts`). Nessuna emoji, nessun glifo testuale ("+") e nessun SVG inline cablato a mano per i comandi UI.
- Tratto uniforme (stroke-width di default 2px) e dimensioni calibrate (`14px` per azioni compatte, `16px` nei pulsanti e nelle righe, `18px` nel footer della sidebar, `20px` per il toggle mobile).
- Le icone puramente decorative o contenute in elementi già provvisti di etichetta accessibile includono `aria-hidden="true"`; un'icona che porta da sola un'informazione (la disciplina di una sessione) ha `role="img"` e `aria-label`.

## Componenti generici (`components/ui/`)

- **Toast** (`ToastHost.vue` + `useToast`): notifiche non bloccanti. Con un pannello o un dialogo aperto il toast sale sopra il loro piede, così un errore che resta visibile non copre i pulsanti. `showToast(msg)` mostra un messaggio informativo che sparisce da solo dopo un tempo che cresce con il testo (4 s più 60 ms per carattere, al massimo 10 s) e si ferma finché il puntatore o il focus sono sul toast, con almeno 2 s alla ripresa; `showToast(msg, "error")` mostra un errore che resta finché l'utente non lo chiude; `showResultToast(result)` sceglie tra i due in base all'esito `{ ok, message }` di un'azione dello store. Sono errori anche i messaggi che spiegano perché un'azione non è partita («Salva o annulla prima le modifiche della scheda.») e i fallimenti delle azioni su Intervals.icu. Ogni toast ha il pulsante «Chiudi messaggio». Il testo non contiene dettagli tecnici del server (vanno in console). Due regioni live sempre presenti nel DOM: `role="status"` per le informazioni, `role="alert"` per gli errori.
- **ConfirmDialog** (`ConfirmDialog.vue` + `useConfirmDialog`): unico punto per le domande al coach; mai `window.confirm`.
  - `confirmDialog(messaggio, { confirmLabel, cancelLabel?, tone? })` per una conferma: l'etichetta descrive l'azione e il pulsante è rosso (`danger`) salvo `tone: "primary"`.
  - `choiceDialog(messaggio, scelte, annulla)` per più scelte, ad esempio all'uscita da una scheda modificata: «Esci senza salvare» in rosso, «Salva e continua» primario, «Resta» come annullamento.

  In entrambi i casi è un `role="alertdialog"` modale: all'apertura il focus va sul pulsante di annullamento, Tab resta dentro il dialog, Esc annulla, alla chiusura il focus torna all'elemento che lo aveva aperto.
- **PasswordField**: campo per segreti digitati dall'utente (chiave Intervals.icu, chiave Claude) con toggle mostra/nascondi (`Eye`/`EyeOff`, `aria-label` e `aria-pressed`, senza tooltip nativo), mai loggato né esposto in chiaro nel DOM a riposo. Riceve `input-id` e va etichettato con `<label :for>`, non avvolto in una `<label>`, perché il pulsante interno finirebbe nel nome accessibile del campo.
- **PageSection** (`PageSection.vue`, stato in `useSections`, decisione in [decisioni/0035](decisioni/0035-pagina-da-fare-sezioni-e-guida.md)): sezione comprimibile di una pagina lunga (Profilo, Impostazioni).
  - L'intestazione è un titolo (`h2`, oppure `h3` con `level=3` sotto un titolo di gruppo come «Avanzate») che contiene un pulsante (`aria-expanded`, `aria-controls`) con il caret, il titolo e, a sezione chiusa, una riga di riepilogo del contenuto in `--text-muted`, oppure in `--warning` se c'è qualcosa da sistemare.
  - A destra, se la sezione ha una guida, l'`IconButton` Info («Guida: …»), con l'icona a 16px in `--text-muted`: più leggera del titolo.
  - Il contenuto resta nel DOM anche chiuso (`v-show`). Arrivando sulla pagina, o cambiando atleta, le sezioni sono tutte chiuse (scelta del coach); si aprono a mano, da un link che porta a una sezione (`?sezione=`, indice, anomalie) o da sole quando contengono un errore. Un salvataggio rifiutato per il nome mancante, da qualunque pulsante, apre Identità e porta il focus su «Nome», che mostra l'errore sotto il campo (`aria-invalid`, `aria-describedby`) finché il nome manca.
- **SectionNav** (`SectionNav.vue`): indice delle sezioni a destra della colonna, sticky, solo da 1360px. Un clic apre la sezione e la porta in vista. Sotto quella larghezza l'indice sono le intestazioni chiuse.
- **GuidePanel** (`GuidePanel.vue`, testi in `help/fieldHelp.ts`, gruppi in `help/guide.ts`): la guida di un gruppo di dati, aperta dall'icona Info.
  - È un pannello a destra come quello della seduta, a tutto schermo su mobile, con una voce per campo: titolo, testo e approfondimento.
  - Sta nell'URL (`?guida=`): «indietro» la chiude e le modifiche non salvate restano.
  - Sotto i campi non c'è testo d'aiuto. Restano visibili:
    - gli errori;
    - il motivo di un campo disattivato;
    - lo stato della chiave;
    - il segnaposto «predefinito: N» dei campi che, vuoti, usano un valore predefinito.
  - Le conseguenze che bloccano qualcosa compaiono come conferma prima dell'azione o come anomalia.
  - Un nuovo testo si aggiunge a `fieldHelp.ts` e a una guida, non nel componente; le etichette citate fra «» devono esistere (test).
- **InfoToggle** (`InfoToggle.vue`): dentro un pannello modale, dove una guida sarebbe un livello di troppo, un'icona Info (`aria-expanded`) apre il testo di un campo sotto la sua etichetta. Oggi solo «Target espressi in» nel pannello della seduta.
- **DisclosureMenu** (`DisclosureMenu.vue`): azioni secondarie dietro un pulsante con freccia (`aria-expanded`, `aria-controls`), che apre sotto un elenco allineato a destra. Esc chiude e riporta il focus al pulsante; un clic fuori o la scelta di un'azione chiudono. Con `align="start"` l'elenco si allinea a sinistra del pulsante. Lo usano il menu «Piano» della tab Piano ([decisioni/0062](decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)) e «Aggiungi disciplina» nel Profilo.
- **IconButton**: bottone compatto solo icona con stato hover/focus accessibile (`aria-label` obbligatorio, nessun tooltip nativo via `title`), ospita icone Lucide tramite slot. Usato nel footer della sidebar ("Impostazioni", "Esci") e per rimuovere un'unità (disciplina, evento, rilevazione).

## Layout

- **Desktop**: sidebar atleti a sinistra (260px, `flex-shrink: 0`, sticky), contenuto a destra (`.main`, `flex: 1`) in una colonna centrata di 680px massimi (`.form-wrap`), uguale per tutte le pagine e tutte le viste della scheda ([decisioni/0053](decisioni/0053-viste-della-scheda-stabili.md)). Lo scroll è quello della pagina: `.main` non ha `overflow`, così l'header sticky funziona. Lo spazio della barra di scorrimento è sempre riservato (`scrollbar-gutter: stable` su `html`): passando da una vista corta a una lunga la colonna non si sposta.
- **Sidebar**: il marchio «PCoach» porta alla pagina iniziale; poi «Da fare» (la pagina iniziale), "Nuovo atleta" (pulsante tratteggiato in colore accento) e gli atleti in ordine alfabetico. «Da fare» ha l'unico contatore della barra: il totale di tutti gli atleti in un quadrato di 22 px (raggio `--radius-sm`, cifre tabulari), grigio (`--surface-2`, bordo `--border-control`) se ci sono solo cose da approvare, giallo (`--warning` su `--warning-bg`, bordo `--warning`) se c'è almeno un'anomalia da sistemare; la forma è la stessa nei due casi; il nome accessibile lo dice («Da fare, 3 in tutto, con anomalie da sistemare»). Ogni atleta è una riga resa come `<button>`:
  - il nome, che va a capo invece di essere troncato, senza contatori;
  - sotto, su righe proprie, le discipline e l'ultimo TSB (la voce più recente del log con il TSB, non oltre oggi: `latestLoad` in `domain/loadChart.ts`), così il TSB è sempre allineato a sinistra qualunque sia la lunghezza del nome.

  La riga aperta ha sfondo `--surface-2` e un filetto d'accento a sinistra (`aria-current`). Nell'elenco non ci sono azioni: l'eliminazione è solo in Profilo › Gestione scheda. Nel piede ci sono lo stato della connessione, «Impostazioni» ed «Esci»; la versione dell'app si legge solo in Impostazioni › Informazioni ([decisioni/0036](decisioni/0036-versione-dell-app-e-rilasci.md)).
- **Header di pagina** (`.page-header`): titolo in `<h1>` e azioni principali: «Salva» compare solo con modifiche da salvare, nel Profilo, nelle Impostazioni e nelle altre viste della scheda, dove dice «Salva il profilo» ([decisioni/0060](decisioni/0060-profilo-e-impostazioni-compatti.md)). Sotto i 480px «Salva il profilo» dice solo «Salva» (`.label-short`), con il nome intero in `aria-label`, così il titolo resta leggibile. È sticky (`top: --titlebar-h`) in cima alla scheda atleta e alle impostazioni, così il salvataggio è sempre raggiungibile. Il documento ha `scroll-padding-top` pari all'intestazione più un margine (`--titlebar-h` + 88px): un campo che riceve il focus da tastiera, o una sezione portata in vista, si ferma sotto l'intestazione invece di finirle dietro. L'area delle azioni è alta quanto un pulsante (36px, 44px al tocco) anche senza pulsante, così l'intestazione ha la stessa altezza in ogni vista. Ultimo a destra, dopo il pulsante, in ogni vista e a ogni larghezza, c'è lo stato del salvataggio (`ui/SaveStatus.vue`): il pulsante che compare o sparisce alla sua sinistra non lo sposta ([decisioni/0053](decisioni/0053-viste-della-scheda-stabili.md)). È solo una nuvola da 20px, senza testo né data, che cambia colore e disegno:
  - salvato: `CloudCheck` in `--accent`;
  - con modifiche: `CloudAlert` in `--danger`;
  - bozza mai salvata (solo la scheda): `CloudOff` in `--text-muted`.

  La frase («Scheda salvata», «Impostazioni salvate», «Modifiche non salvate», «Bozza non ancora salvata») è nascosta a schermo e resta per i lettori di schermo. Sotto l'header, la scheda atleta mostra le discipline («Corsa, Bici»); sul telefono la riga non c'è, così le tab restano in alto, e le discipline sono nella sidebar. Il prossimo evento è una cifra della Panoramica ([decisioni/0062](decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)). Se un'altra sessione ha salvato la scheda, fra l'header e il riepilogo compare un avviso con "Ricarica i dati più recenti".
- **Scheda atleta: cinque viste** a tab, nell'ordine Panoramica, Piano, Feedback, Profilo, Anomalie (`role="tablist"`, frecce sinistra/destra per cambiare; [decisioni/0046](decisioni/0046-tab-feedback-e-panoramica-di-oggi.md)). Cambiando tab nulla si sposta ([decisioni/0053](decisioni/0053-viste-della-scheda-stabili.md)):
  - ogni etichetta riserva la larghezza del suo grassetto (una copia invisibile in `::after` di `.tab-label`), così la tab attiva non sposta le altre; etichetta e numero sono centrati fra loro;
  - ogni vista comincia alla stessa distanza dalle tab (`--sp-5`, data dal pannello; il primo contenuto non aggiunge spazio);
  - se la pagina è scorsa oltre le tab, un clic su una tab (o le frecce, o «Apri il piano») riporta la barra sotto l'intestazione e la nuova vista si apre dall'inizio; i link a una sezione o a un feedback portano dove dicono;
  - quando non stanno nella larghezza (telefono) la barra scorre in orizzontale al suo interno, la tab attiva si porta in vista e la barra sfuma dal lato dove ci sono altre tab.

  Le viste:
  - **Panoramica**: in cima le cifre dell'atleta, come testo (`.figures`, lo stile delle cifre della seduta; [decisioni/0057](decisioni/0057-panoramica-con-le-cifre-dell-atleta.md)): «Forma (TSB)», l'ultimo valore con il segno e sotto «oggi» o «dati al 10 ott»; «Svolte questa settimana», «2 di 3», contate come «Svolte» nel Piano: sulle sedute previste fino a oggi, comprese quelle di oggi non ancora svolte, senza le future; «Tempo svolto», «1 h 06 min» con sotto «su 2 h 15 min», il previsto delle stesse sedute (per una seduta segnata a mano conta il previsto); «Giorni alla gara», «50» (o «Oggi») con sotto il nome e la data del prossimo evento. Forma e giorni alla gara compaiono solo se hanno un dato; svolte e tempo appena la settimana ha sedute, con «—» finché nessuna è dovuta. Sotto i 560px le cifre stanno in una griglia 2 × 2 a colonne uguali ([decisioni/0062](decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)). Restano testo, senza riquadri: un riquadro per cifra sarebbe un livello di card in più sopra il grafico. Poi carico e forma, poi «Oggi» con la data e le sole sedute di oggi in sola lettura (un clic su una seduta apre il suo pannello nel Piano), con «Apri il piano»; senza sedute, «Nessuna seduta in programma oggi.»;
  - **Piano**: vedi [sotto](#tab-piano);
  - **Feedback** (solo per una scheda salvata): vedi [sotto](#feedback-settimanale). L'etichetta porta, nello stesso quadrato giallo delle anomalie, il numero dei feedback da approvare o non riusciti;
  - **Profilo**: sezioni comprimibili (`PageSection`) per identità, Intervals.icu, discipline, soglie e zone, stato di allenamento, obiettivi, vincoli e disponibilità, metodologia, note, gestione scheda, tutte chiuse all'arrivo ([decisioni/0060](decisioni/0060-profilo-e-impostazioni-compatti.md) per le parti compatte):
    - discipline: una unità per sport, intitolata con lo sport, senza un selettore «Sport»; lo sport si sceglie con «Aggiungi disciplina» (un `DisclosureMenu` con gli sport non ancora presenti);
    - soglie: in ogni rilevazione data, fonte e soglia; LTHR, VO2max, tipo di test e nota stanno in «Altri dati» (`details.metric-more`), aperto se uno di loro ha un valore;
    - obiettivi: gli eventi target, una unità per gara, sono in ordine di data. Lo store li ordina all'apertura della scheda (senza che risulti modificata) e al salvataggio, non mentre si scrive: una gara aggiunta resta in fondo finché non si salva. Le gare passate, con la data salvata prima di oggi, sono in sola lettura: nome con l'etichetta neutra «Passata» e una riga di testo (data, disciplina, distanza, priorità, risultato target, tapering), senza campi né rimozione. Si decide all'apertura e dopo ogni salvataggio, così una data passata scritta in una gara nuova resta modificabile fino al salvataggio;
    - disponibilità: una tabella (`.avail-table`) con giorno, «Disponibile», «Durata massima (min)», «Attività abituale» e le intestazioni una volta sola; ogni campo ha il nome con il giorno («Lunedì: durata massima (min)»). Sotto i 560px ogni giorno è un blocco, con le etichette sopra i campi;
  - **Anomalie** (solo per una scheda salvata): vedi [sotto](#tab-anomalie). L'etichetta della tab porta il numero di anomalie nello stesso quadrato giallo del contatore «Da fare» (22 px, `--warning` su `--warning-bg`, bordo `--warning`).

  Si apre sulla Panoramica; una bozza di nuovo atleta si apre sul Profilo e il suo primo salvataggio non cambia vista.
- **Richiamo delle anomalie**: solo il numero nel quadrato `--warning` accanto all'etichetta «Anomalie» (vedi sopra) ([decisioni/0033](decisioni/0033-zone-e-soglie-bloccano-l-invio.md)). In cima alla scheda resta solo l'avviso «Questa scheda è stata modificata altrove».
- **Sezioni** (`<section class="block">`, stile in `base.css`): piatte, separate da un filetto superiore in `--border`, titolo `h2`. Nelle pagine lunghe sono `PageSection` comprimibili. Le **unità** (`.unit`) sono l'unico livello di card: sfondo `--surface`, bordo, `--radius-md`, intestazione `.unit-head` con titolo e `IconButton` di rimozione.
- **Soglie**: una sola sezione con un selettore a segmenti (`.segmented`, `aria-pressed`) Corsa / Bici / Nuoto.
- **Campi**: `<label class="field">` che avvolge `<span class="field-label">` e il controllo, così ogni etichetta è associata al suo campo senza `id`. Le righe di campi (`.field-row`) sono una griglia `auto-fit` con colonne da almeno 150px; nelle rilevazioni delle soglie (`.metric-fields`) da almeno 190px, perché i valori dei selettori («Time trial in campo», «Intervals.icu (sync)») entrino interi.
- **Pagina iniziale «Da fare»** (`TodoPage.vue`, [decisioni/0035](decisioni/0035-pagina-da-fare-sezioni-e-guida.md)):
  - una sezione per atleta, con il nome come link alla scheda, e un'unità con una riga per voce, come la tab Anomalie: icona (`CircleAlert` `--danger` per ciò che è fallito, `TriangleAlert` `--warning` per ciò che va sistemato, `Clock` `--text-muted` per ciò che aspetta un'approvazione), titolo, dettaglio e link al punto esatto;
  - gli atleti sono in ordine di gravità della loro voce peggiore (prima un errore, poi qualcosa da sistemare, poi solo approvazioni), a parità per nome ([decisioni/0057](decisioni/0057-panoramica-con-le-cifre-dell-atleta.md)); nessuna azione in riga, perché approvare senza vedere sarebbe un rischio;
  - gli atleti senza nulla da fare non compaiono; senza voci, «Niente da fare» con una frase su cosa compare qui;
  - comprende chiave non valida, zone e soglie diverse da Intervals.icu dall'ultimo controllo ([decisioni/0037](decisioni/0037-controllo-periodico-degli-atleti.md)), con il link «Sistemale nelle Anomalie»; la pagina non mostra l'ora del controllo;
  - senza atleti: «Nessun atleta» e come crearne uno.

### Tab Piano

Una sola vista, un pannello e due dialoghi, al posto di schermate separate (motivazione in [decisioni/0017](decisioni/0017-sedute-entita-proprie-sincronizzazione-intervals.md)).

- **Barra** ([decisioni/0062](decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)), su una riga con un solo allineamento: per primo il selettore `.segmented` Settimana / Storico; nella vista Settimana la navigazione (frecce, intervallo di date, «Oggi», sempre presente e disattivato nella settimana di oggi); a destra il menu «Piano» (`DisclosureMenu` con «Prosegui il piano» e «Ripianifica da…»; senza sedute attive al suo posto «Genera il piano») e, nella vista Settimana, il pulsante primario «Sincronizza» (nome per i lettori di schermo «Sincronizza settimana»). «Sincronizza» c'è sempre, disattivato in una settimana senza sedute o senza chiave Intervals.icu (un testo spiega dove aggiungerla): passando da una settimana all'altra nulla compare, sparisce o si sposta. Quando la tab è più stretta di 660px (container query `plan` su `.plan-tab`, non la larghezza dello schermo) la barra sta su tre righe: Settimana / Storico con il menu «Piano» a destra; la settimana con «Oggi» («Oggi» va a capo se non ci sta); «Sincronizza settimana» a tutta riga.
- **Riepilogo della settimana** (`.week-summary`, [decisioni/0056](decisioni/0056-tab-piano-ordinata.md), [0062](decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)), presente in ogni settimana appena l'atleta ha delle sedute, con la stessa forma, così passando da un atleta o da una settimana all'altra nulla si sposta:
  1. piano ed etichetta della settimana, badge «Scarico» neutro; senza piano «Nessun piano in questa settimana». La riga ha un'altezza fissa (24px): il badge, più basso, non la alza, e un nome lungo si taglia con i puntini;
  2. quattro cifre (`.figures.week-figures`) in colonne di larghezza fissa, che non dipende dal contenuto (sotto i 640px due colonne): «Sedute», con sotto «3 da sincronizzare» o «allineata con Intervals.icu»; «Tempo»; «Svolte», «1 di 3» se qualche seduta è prevista fino a oggi (quelle di oggi contano anche prima di essere svolte); «Intensità prevista», una barra di 8px con i tre domini (bassa, media, alta) nei colori `--chart-int-*` del feedback e sotto le percentuali, senza i domini a zero («bassa 90%, alta 10%»). Un dato che manca è «—». I domini vengono dal modello di zone di ogni seduta, come nel feedback, così si sommano sedute a 5 e a 7 zone (`domain/weekSummary.ts`). Il tempo per disciplina non c'è: con molti sport allungava la riga, e si legge dalle righe delle sedute.
- **Avviso** con filetto `--warning` se ci sono almeno due bozze approvabili, con «Approva le N»: le bozze non vanno a Intervals.icu finché non sono approvate. Con una sola bozza basta «Approva» sulla sua riga.
- **Settimana**: un'unità (`.week-unit`) con una riga per giorno, giorno e data su una riga a sinistra (148px, «Mercoledì 14 ott») e le sedute a destra. Compaiono solo le sedute attive (bozze e approvate): le annullate e le sostituite da una ripianificazione si trovano nello Storico, e se sono ancora su Intervals.icu contano in «da sincronizzare» finché «Sincronizza settimana» non le rimuove. Un giorno senza sedute è una riga sola e più bassa, «Riposo» accanto al giorno anche sul telefono. Il giorno di oggi ha un filetto d'accento a sinistra e la scritta «Oggi». Sotto i 560px il giorno va sopra le sedute.
- **Riga di una seduta** (`WorkoutRow`): tutta la riga è un `<button>` che apre il pannello. Contiene:
  - icona della disciplina (`role="img"`) e nome;
  - durata, distanza totale (la stessa del pannello: «circa 9,2 km» se stimata, assente se non si può stimare) e obiettivo;
  - la barra mini della struttura, lunga quanto la seduta rispetto alla più lunga della lista (vedi [§ Zone e discipline](#zone-e-discipline));
  - i badge di stato e, per una seduta svolta con l'RPE, «RPE 8» accanto all'esito, un chip con l'icona del manometro e il testo pieno in `--text`, così si legge a colpo d'occhio ([decisioni/0062](decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)).

  Il nome del pulsante dice titolo, giorno e, se ci sono, annullamento, esito e RPE con la parola della scala («Apri Corsa facile, martedì 6 ott, svolta 46/45 min, RPE 6, duro»). «Approva» è un pulsante fratello, presente solo per le bozze valide, in alto a destra della riga: titolo e cifre gli lasciano il posto, la barra mini no, così ha la stessa larghezza in ogni riga. Nello Storico le sedute annullate o sostituite hanno il nome barrato e in `--text-muted`.
- **Badge di stato** (`WorkoutBadges`): icona e testo, mai solo colore; un badge per asse (approvazione, sincronizzazione, esecuzione). Il colore segnala solo ciò che richiede attenzione:
  - `--warning` per «Bozza», «Da verificare» (struttura incompleta o vincolo di disponibilità non rispettato, con il motivo nel pannello), «Da aggiornare su Intervals.icu», «Da rimuovere da Intervals.icu»;
  - `--danger` per «Invio non riuscito»;
  - neutri gli stati a posto («Approvata», «Su Intervals.icu», «Svolta»), che non usano l'accento, riservato alla selezione e all'azione primaria.

  Nella riga (`WorkoutBadges row`, [decisioni/0056](decisioni/0056-tab-piano-ordinata.md)):
  - mancano «Approvata», «Su Intervals.icu» e «Bloccata», che sono lo stato normale;
  - l'esito dice i minuti svolti su quelli previsti: «Svolta 42/49 min», «Svolta in parte 20/49 min», «Svolta 1 h 32/1 h 40»; «Svolta» senza minuti se segnata a mano; «Non registrata» se la data è passata (`execBadgeText`, `domain/workoutState.ts`);
  - una seduta con un esito non dice più «Non su Intervals.icu»;
  - una seduta annullata o sostituita (solo nello Storico), già barrata, mostra «Annullata» o «Sostituita» e i badge che chiedono un'azione («Da rimuovere da Intervals.icu»), non gli altri stati.

  Il pannello mostra tutti i badge, con l'esito senza minuti. I nomi vengono dal glossario `STATE_LABELS` (`domain/workoutState.ts`), con «Versione N» per il numero di revisione.
- **Pannello della seduta** (`WorkoutDrawer`): modale a destra (600px, a tutta larghezza su mobile), con focus intrappolato, Esc e ritorno del focus (`useModalFocus`). Si apre **in visualizzazione**; «Modifica» passa all'editor ([decisioni/0047](decisioni/0047-seduta-in-visualizzazione-e-target-assoluti.md), [0049](decisioni/0049-vista-della-seduta-cifre-esecuzione-e-rpe.md)). Dall'alto:
  - intestazione: icona della disciplina, il nome (un titolo `h2` in visualizzazione, che è anche il nome del dialogo; un campo in modifica) e sotto, in `--text-muted`, data per esteso e disciplina («Martedì 13 ottobre 2026, bici»). In visualizzazione, se la settimana della seduta ha altre sedute attive (bozze o approvate), a sinistra le frecce «Seduta precedente: …» e «Seduta successiva: …», disattivate agli estremi; anche i tasti ← e →, se il focus non è in un campo. Passare a un'altra seduta sostituisce la voce della cronologia del browser, così «indietro» chiude il pannello;
  - stati; il numero di revisione («Versione 2») solo dalla seconda versione;
  - avvisi (sostituita, annullata con «Ripristina come bozza», motivo per cui è da verificare, errore o avviso dell'ultimo invio; in visualizzazione anche campi da correggere e zone oltre il sistema dell'atleta);
  - in visualizzazione (`WorkoutView`):
    - l'obiettivo;
    - le cifre della seduta (`.figures`), testo sulla pagina senza riquadri, ognuna con etichetta (`--fs-xs` in `--text-muted`), valore (`--fs-xl` 600 a cifre proporzionali) e una riga di dettaglio che dice da dove viene il numero (`--fs-xs` in `--text-muted`, [decisioni/0051](decisioni/0051-cifre-della-seduta-spiegate.md)): «Durata», con «di cui 12 min stimati dai 2 km» se la seduta mescola step a tempo e a distanza, «stimata dal passo delle zone» se è tutta a distanza; «Distanza», la distanza totale: esatta se la seduta è tutta a distanza, altrimenti «circa 9,2 km» (corsa e nuoto con la soglia; «circa» basta, senza riga di dettaglio), assente se non si può stimare (bici a tempo, soglia mancante, step senza zona); «Intensità alta», i minuti e la quota nelle zone alte del modello di zone della seduta con la regola del feedback ([decisioni/0050](decisioni/0050-solo-5-e-7-zone-e-intensita-dai-modelli.md)): «20 min, 31%» con sotto «Z5 e oltre» ([decisioni/0058](decisioni/0058-pannello-della-seduta-e-dialoghi-asciutti.md)). La palestra ha solo la durata;
    - «Struttura»: la barra grande (vedi [§ Zone e discipline](#zone-e-discipline)), la riga «Target in potenza: FTP 230 W, rilevazione del 1 set 2026» con la soglia valida nel giorno della seduta (o la nota sulla soglia mancante), poi gli step in **una sola unità**, righe separate da filetti. Colonne della riga: striscia del colore della zona, durata in grassetto (a cifre tabulari; per gli step a distanza i km e sotto «circa 9 min»), tipo in grassetto con l'indicazione sotto, a destra la zona in grassetto e sotto il valore assoluto in `--text-muted`. Sotto i 480px zona e valore vanno sotto il tipo. Una ripetuta è un gruppo nella stessa unità: «5 × Serie principale» con «40 min in tutto», e i suoi step rientrati con un filetto a sinistra;
    - «Tempo per zona», sempre, anche con una sola zona: è la lettura in minuti della barra ([decisioni/0062](decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)). Una riga per zona dalla più bassa (nome, barra sottile del colore della zona, minuti, percentuale). Uno step con un intervallo di zone conta in parti uguali in ciascuna, come nel feedback (il colore della barra resta quello della zona più alta);
    - «Esecuzione», per le sedute approvate con data passata o di oggi: svolta su Intervals.icu con la barra svolto su previsto del feedback (previsto come contorno, svolto in `--chart-done`) e il riepilogo («42 min su 49 min previsti, 70% del prescritto, RPE 7»); segnata a mano con l'RPE e «Segna come non svolta», più una riga sulla registrazione su Intervals.icu: «Registrata su Intervals.icu, carico 53: il grafico del carico la conta.» oppure, con la chiave e senza attività, «Non registrata su Intervals.icu: il grafico del carico non la conta.» con il link «Registra su Intervals.icu» ([decisioni/0054](decisioni/0054-sedute-manuali-su-intervals-e-rpe-obbligatorio.md)); altrimenti «Non risulta svolta su Intervals.icu.»;
    - note per l'atleta;
  - in modifica: data, disciplina, obiettivo; struttura con metrica dei target come `.segmented`, barra grande e `StepEditor`; note per l'atleta, «Mantienila se ripianifico il programma»; «Testo inviato a Intervals.icu» in un `<details>` chiuso (l'unico testo in monospace), solo in modifica;
  - «Cronologia», una voce richiudibile chiusa (come i dettagli del feedback) con il riepilogo «5 eventi, ultimo: Approvata il 28 nov».

  Piede in visualizzazione: «Elimina bozza» (solo bozze mai inviate) o «Annulla seduta», poi «Modifica» e, per le bozze, «Approva»; per le sedute già approvate «Da verificare», «Segna verificata». Le sedute approvate con data passata o di oggi, non svolte e non registrate da Intervals.icu, hanno «Segna come svolta» (primario, secondario se c'è «Segna verificata»): apre un dialogo sopra il pannello, «Segnare «…» come svolta?», con la fatica percepita (RPE), obbligatoria. Il valore si sceglie con un cursore orizzontale da 1 a 10 (`input type="range"` con `aria-valuetext` «7, Duro»). Sopra il cursore ci sono il valore in grande e la parola della scala CR10 (`RPE_LABELS`), sotto i numeri da 1 a 10 e gli estremi «Molto facile» e «Massimo». All'apertura non c'è un valore: il testo dice «Scegli un valore», il cursore non ha il pallino e «Segna come svolta» è disattivato. A cosa serve l'RPE sta dietro l'icona Info accanto all'etichetta (`InfoToggle`, [decisioni/0058](decisioni/0058-pannello-della-seduta-e-dialoghi-asciutti.md)). Il primo tasto freccia, Home/End o un clic scelgono il valore. Il focus va sul cursore. Lo stesso dialogo, con l'RPE salvato già scelto, serve a «Registra su Intervals.icu» («Registrare «…» su Intervals.icu?»). Le sedute annullate o sostituite hanno solo «Chiudi». Piede in modifica: «Scarta modifiche» (chiede conferma se ci sono modifiche e torna alla visualizzazione), «Salva modifiche» (torna alla visualizzazione), «Salva e approva» / «Salva e segna verificata». Chiudere con modifiche non salvate chiede conferma. In visualizzazione il focus va al titolo (`h2` con `tabindex="-1"`, senza anello: non è un comando), in modifica al nome. Sotto i 480px il piede sta su una riga: «Elimina bozza» e «Annulla seduta» escono dal piede e diventano un pulsante secondario a tutta larghezza, con il testo rosso centrato e il nome intero, in fondo al contenuto, dopo la cronologia (`.drawer-danger`, [decisioni/0062](decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)); nel piede restano «Modifica» e l'azione principale. In modifica «Scarta modifiche» e «Salva modifiche» diventano «Scarta» e «Salva».
- **Editor della struttura** (`StepEditor`, campi di ogni step in `StepFields`): ogni step è un'unità con una striscia del colore della zona a sinistra e i campi tipo, durata e unità (min, s, km, m), zona, indicazione per l'atleta. Etichette visibili in `--fs-xs` sopra i campi: su desktop solo sul primo step di ogni gruppo (in cima, dopo una ripetuta, dentro ogni ripetuta), sotto i 560px su ogni step. Accanto ai selettori della zona, in `--fs-xs` e `--text-muted`, il valore assoluto della zona (watt o passo, vedi la visualizzazione). La zona è una sola, «Z2»; il comando «+ Intervallo» la trasforma in «Z2 fino a Z3», e «nessun intervallo» nel secondo selettore torna alla zona singola. Le zone proposte sono quelle del sistema dell'atleta per la disciplina; una zona già oltre resta visibile come «Z5, oltre le 3 zone», con il motivo sotto la struttura. Ha i comandi sposta su/giù e rimuovi, anche per gli step dentro una ripetuta: con il mouse compaiono al passaggio sulla riga o al focus, al tocco restano visibili. Le ripetute sono un riquadro con nome e numero di ripetizioni; i loro step sono righe separate da filetti, senza un secondo livello di card ([decisioni/0058](decisioni/0058-pannello-della-seduta-e-dialoghi-asciutti.md)). L'errore di validazione compare sotto lo step, con il bordo `--danger` sul campo interessato. Una seduta di corsa, bici o nuoto senza step (una proposta di Claude incompleta) apre l'editor vuoto con «Aggiungi step» e «Aggiungi ripetuta»; aprirla non conta come modifica.
- **Dialoghi** di generazione («Genera il piano», «Prosegui il piano», «Ripianifica da una data») e «Sincronizza settimana». Il dialogo di generazione calcola data di partenza e sedute da mantenere solo quando sedute e piano dell'atleta sono letti: aperto da un link o dopo un ricaricamento mostra prima «Carico le sedute dell'atleta…»; se la lettura non riesce, l'errore e «Riprova», e la proposta non si prepara né si applica. Nella generazione, «Genera la proposta» resta disattivato con «Preparo la richiesta…» fino alla chiamata a Claude; uno schema di carico non riconosciuto è segnalato nei parametri; nella proposta gli avvisi (sedute a settimana, variazione di volume, date riallineate o scartate) sono in un riquadro d'avviso con il conteggio. In generale: box centrato di 720px (a schermo intero sotto i 560px), con intestazione, corpo scorrevole e piede con le azioni a destra. «Settimane da generare» è un selettore a segmenti 1, 2, 3, 4, senza icona Info, accanto alla data di partenza: le due etichette e i due controlli stanno alla stessa altezza ([decisioni/0062](decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)). Nell'elenco delle sedute da mantenere quelle già su Intervals.icu dicono solo «Su Intervals.icu»; sopra l'elenco la spiegazione sta a tutta larghezza, una frase per riga (`.keep-help`): le sedute mantenute sono vincoli per Claude e quelle prima della data non si toccano; se qualcuna è già su Intervals.icu, che la rimozione verrà proposta in «Sincronizza settimana». In «Sincronizza settimana» ogni gruppo di sedute («Da creare», «Da aggiornare», «Da rimuovere», «Non verranno inviate», «Già allineate») ha il suo titolo con il conteggio, tutti visibili. Tornare ai parametri da una proposta («Modifica i parametri») o da una risposta incollata («Indietro») chiede conferma: «Scarta la proposta e modifica i parametri» o «Tieni la proposta»; senza nulla da perdere si torna subito. Il pulsante di conferma dice cosa succede e quante sedute coinvolge («Applica la nuova programmazione», «Sincronizza 3 sedute, di cui 1 da rimuovere»). Le liste dentro i dialoghi (`.op-list`, `.keep-list`, differenze per giorno) sono unità con righe separate da filetti. Gli esiti per riga usano icona e testo: in corso in `--accent`, riuscita neutra, non riuscita in `--danger` con il motivo.
- **Storico**: due selettori affiancati, «Piano» (attivo, chiusi con la data) e «Sedute». «Sedute» ha i filtri con il conteggio, raggruppati per asse:
  - tutte;
  - da sistemare: bozze, da verificare, da aggiornare su Intervals.icu, invii non riusciti;
  - approvazione e invio: approvate, su Intervals.icu;
  - esecuzione: in programma, svolte, svolte in parte, non registrate;
  - chiuse: annullate o sostituite.

  Niente chip. Le sedute sono raggruppate per settimana, dalla più recente. Accanto alle date di una settimana, «Svolte 3 di 4»: le svolte fra le sedute attive previste fino a oggi (svolte, o con la data passata o di oggi), contate su tutte le sedute della settimana del piano scelto, non solo su quelle del filtro (`executionTally`).

### Tab Anomalie

`AnomaliesTab.vue`, elenco da `useAthleteAnomalies.ts`; decisione in [decisioni/0034](decisioni/0034-anomalie-in-un-elenco-ed-email-dell-atleta.md).

- **Un solo elenco**, in un'unità con una riga per anomalia separata da filetti: prima ciò che è già fallito, poi ciò che va sistemato. Riga:
  - icona: `CircleAlert` in `--danger` per ciò che è fallito, `TriangleAlert` in `--warning` per ciò che va sistemato;
  - titolo;
  - la riga «Ferma: …» in grassetto: feedback settimanale e invio a Intervals.icu, feedback settimanale, invio a Intervals.icu;
  - dettaglio in `--text-muted`, breve: solo la differenza («5 zone in PCoach, 7 su Intervals.icu.»); cosa fa un'azione lo dice la sua conferma;
  - azioni. Quelle che scrivono (su Intervals.icu o nella scheda) sono pulsanti `secondary` con conferma; quelle che portano dove si sistema («Aggiungila nel Profilo», «Apri il feedback») sono link. «Apri il feedback» porta alla settimana indicata.
- **Anomalie**:
  - zone o soglie diverse da Intervals.icu, soglia mancante, chiave non valida;
  - feedback non preparato (ultime 4 settimane);
  - sedute da verificare, invii non riusciti.
- **Sedute**: sedute da verificare e invii non riusciti sono una sola anomalia con l'elenco delle sedute (data e nome come link che apre il pannello, motivo sotto). Nel conteggio ogni seduta vale uno. Dal pannello «indietro» torna alle anomalie.
- **Vuota**: «Nessuna anomalia» e una frase su cosa compare qui. Durante la lettura da Intervals.icu: «Controllo zone e soglie su Intervals.icu…».

## Stati dei componenti

Un valore fisso che ha senso mostrare accanto a campi modificabili (es. il sistema di zone del nuoto) è un campo `disabled`, con sfondo `--surface-2` e testo pieno, più una riga che dice perché non si cambia.

Ogni componente interattivo gestisce esplicitamente: default, hover, focus (visibile via `:focus-visible`, mai rimosso con `outline: none` senza sostituto), disabled, loading (dove rilevante, es. salvataggio o generazione in corso), errore. Attenzione alla specificità: le classi dei pulsanti (`button.primary`, `button.secondary`, …) hanno specificità elemento+classe, quindi una regola che deve nasconderli o sovrascriverli ha bisogno di almeno due classi.

## Accessibilità

- Contrasti dei token verificati da `styles/tokens.test.ts` in entrambi i temi: testo (anche d'avviso ed errore) almeno 4,5:1 sugli sfondi in cui compare, bordo dei campi almeno 3:1. Il segnaposto dei campi usa `--text-muted` con opacità piena (`::placeholder` in `base.css`): porta informazioni come «predefinito: N» e deve essere leggibile quanto il testo secondario.
- Tutti i controlli interattivi sono elementi nativi (`button`, `input`, `select`) raggiungibili da tastiera; ordine di tabulazione naturale (nessun `tabindex` positivo; l'unico `tabindex="-1"` è sulle tab inattive, secondo il pattern ARIA delle tab).
- Ogni campo ha un'etichetta associata (vedi [§ Layout](#layout)); i campi senza etichetta visibile (note libere, prompt, JSON del piano) hanno `aria-label`.
- Icone e pulsanti solo-icona privi di testo visibile accompagnati da `aria-label` (nessun attributo `title`, per evitare tooltip nativi ridondanti).
- Dialoghi (`ConfirmDialog`, drawer mobile, pannello della seduta e il suo «Segna come svolta», guida, dialoghi di generazione e «Sincronizza settimana») intrappolano il focus e lo restituiscono all'elemento che li ha aperti alla chiusura; Esc chiude (tranne durante un'operazione in corso). Pannello della seduta e dialoghi del piano si chiudono anche con «indietro» del browser o del telefono (vedi [architettura.md](architettura.md#flussi-principali)). Gli esiti asincroni dei dialoghi sono in una regione `aria-live`.
- Il grafico del carico ha un `aria-label` con periodo e valori attuali; il tooltip è solo visivo (`aria-hidden`).
- Animazioni continue e transizioni rispettano `prefers-reduced-motion`.
- Un controllo automatico con axe-core (regole WCAG A e AA) gira negli e2e sulle schermate principali, nei due temi: vedi [sviluppo-deploy.md](sviluppo-deploy.md#controllo-automatico-di-accessibilità). Non sostituisce le verifiche con tastiera e lettore di schermo.

## Zone e discipline

- Colori di zona (Z1-Z7, `--zone-1`…`--zone-7`; gli step senza zona usano `--zone-unknown`): blu, azzurro, verde, giallo, arancio, rosso, viola, con luminosità alternate fra zone vicine e **una serie per tema** ([decisioni/0048](decisioni/0048-colori-di-zona-validati.md)). Z1 e Z2, i recuperi e il fondo, sono meno sature delle zone di lavoro, così nelle barre lo schema lavoro-recupero si legge a colpo d'occhio ([decisioni/0061](decisioni/0061-colori-dei-dati.md)). `styles/tokens.test.ts` verifica con i calcoli dello script di dataviz che zone vicine si distinguano a vista normale e con protanopia o deuteranopia, e che nessuna zona somigli all'accento o a un colore semantico.
- Un solo punto dà il colore a una zona: `zoneColor()` (`domain/zoneTargets.ts`), la zona più alta del target (`peakZone`). Le zone sono solo riempimenti, mai testo né sfondo di testo:
  - segmenti della barra della struttura (`StructureBar`, grande e mini);
  - striscia a sinistra degli step, nella visualizzazione e nell'editor;
  - quadratino accanto a «Z1 fino a…» in Impostazioni › Modelli di zone.
- Il colore non è mai l'unico indizio della zona (alcune zone sono sotto 3:1 con la superficie): la barra grande ha l'altezza per zona, gli step la scritta «Z4», i segmenti della barra mini sono separati da 2px del colore della superficie.
- **Barra della struttura**: è l'elemento visivamente forte della tab Piano.
  - Mini (8px, piatta, decorativa) nelle righe delle sedute. È lunga quanto la durata della seduta rispetto alla più lunga della lista (la settimana, un gruppo dello storico, «Oggi» della Panoramica), con un minimo di 60 minuti: la più lunga occupa la barra intera, 420px o la colonna se più stretta ([decisioni/0055](decisioni/0055-barra-mini-proporzionale-e-carico-su-90-giorni.md)). Le sedute si confrontano a colpo d'occhio dentro la lista; fra settimane diverse la scala può cambiare.
  - Grande: segmenti separati da 2px, angoli superiori arrotondati e base dritta; altezza dalla zona, fino al 100% per Z7. Sotto, un asse con l'inizio, la fine e le tacche «tonde» intermedie (5, 10, 15, 30 o 60 min), in `--fs-xs`, testo HTML.
  - Nella visualizzazione è collegata all'elenco degli step: puntatore o tocco su un segmento mostrano un tooltip (`aria-hidden`; prima la durata, poi tipo, zona e valore assoluto), lasciano pieni i segmenti di quello step (di tutte le ripetizioni) e attenuano gli altri, ed evidenziano la riga dello step con `--surface-2`; il puntatore su una riga fa lo stesso sulla barra. L'elenco degli step è l'equivalente testuale: nessun valore si legge solo dal tooltip.
  - `role="img"` con un `aria-label` riassuntivo; larghezza proporzionale alla durata.
  - Gli step a distanza sono proporzionati con la durata stimata dal passo della zona, come i totali ([decisioni/0030](decisioni/0030-soglie-allineate-e-stima-della-durata.md)).
- Icone ed etichette delle discipline da `constants.ts` (`disciplineIcon`, `disciplineLabel`), associate per chiave disciplina.
- Il badge "Scarico" di una settimana è neutro (`--surface-2`): non è un avviso.

## Grafico del carico

`LoadMetricsChart.vue`, SVG puro con `aspect-ratio` fisso (nessun salto di layout durante il caricamento). Mostra gli **ultimi 90 giorni fino a oggi**: il log cresce ogni giorno, il grafico no, e una voce dopo oggi (un carico proiettato) non si mostra. Le x vengono dalle date, quindi un giorno senza voce resta vuoto (`chartWindow`, `chartDomain` in `domain/loadChart.ts`, [decisioni/0055](decisioni/0055-barra-mini-proporzionale-e-carico-su-90-giorni.md)).

- **CTL (fitness)**: linea piena spessa in `--chart-ctl` (= `--text`), la serie principale.
- **ATL (fatica)**: linea sottile in `--chart-atl`, una tinta viola che non compare tra le zone.
- **TSB (forma)**: banda tra lo zero e il valore in `--chart-tsb` (neutro trasparente); il segno si legge dalla posizione rispetto alla linea dello zero, più marcata delle altre linee di griglia.
- **Allenamenti al giorno**: barre in `--chart-bar` in una striscia separata sotto il grafico, mai sovrapposte alle serie.
- Asse y stretto sui valori (`chartScale`): lo zero sempre incluso, al massimo 6 tacche, con il passo «tondo» più piccolo che ci sta (1, 2, 5 × 10ⁿ, e 25 × 10ⁿ dalle decine), sempre intero. Con valori fra −20 e 61 l'asse va da −20 a 80, così la banda della forma ha spazio.
- Legenda con l'ultimo valore di CTL, ATL e TSB. Etichette dell'asse in HTML `--fs-xs` posizionate sopra l'SVG, non testo SVG: non rimpiccioliscono con il grafico. Le date di inizio e fine sono una riga HTML sotto il grafico (`.chart-dates`), fuori dall'SVG: a nessuna larghezza coprono la striscia degli allenamenti.
- **Linee di riferimento**, recessive e in legenda solo quando ci sono:
  - **oggi**: tratteggiata in `--border-control`, solo se il log è fermo da giorni (con il log aggiornato oggi è il bordo destro); l'`aria-label` dice da quando mancano i dati;
  - **gare** del periodo (`raceEvents` degli obiettivi): piena, 1px in `--text-muted`, con il nome nel tooltip del giorno e nell'`aria-label`. Le gare future non stanno nel grafico.
- Crosshair (linea piena in `--border-control`) e tooltip al passaggio del mouse o al tocco (eventi touch e mouse unificati).

## Regole mobile

Breakpoint: `720px` (passaggio a layout mobile a singola colonna), `560px` (tab Piano: giorno sopra le sedute, dialoghi a schermo intero) e `480px` (ulteriori compattazioni).

Sotto i `720px` la sidebar atleti diventa un **drawer**: nascosta di default, aperta con un bottone hamburger, sovrapposta al contenuto con backdrop cliccabile. Tutta la logica del drawer — apertura/chiusura, backdrop cliccabile, chiusura con Esc, blocco dello scroll del body mentre è aperto, gestione del focus — vive nel composable `app/src/composables/useMobileSidebar.ts`, non in `App.vue`. Il bottone hamburger è nascosto mentre il drawer è aperto (si usano il backdrop o Esc per chiuderlo). Chiuso, il drawer è `inert`: fuori dall'ordine del Tab e dall'albero accessibile; aperto, è `inert` il contenuto (`<main>`), così il focus resta nel drawer. L'ombra c'è solo da aperto. Chi porta il coach a un campo da correggere mentre il drawer è aperto (un'uscita annullata per il nome mancante) lo chiude prima con `closeMobileSidebarFor()`, senza riportare il focus sull'hamburger. Con «Resta» il drawer da cui si era usciti resta aperto, con il focus sul pulsante che aveva chiesto l'uscita. Motivazioni in [decisioni/0009-rifinitura-mobile-fase-8.md](decisioni/0009-rifinitura-mobile-fase-8.md) e [decisioni/0011-rifinitura-sidebar-iconbutton.md](decisioni/0011-rifinitura-sidebar-iconbutton.md).

L'hamburger è fisso in alto a sinistra e sta dentro la fascia dell'header di pagina sticky: su mobile l'header ha un rientro sinistro di 48px, così il titolo non viene mai coperto durante lo scroll.

Altre compattazioni:
- sotto `480px`: le tab si avvicinano (`--sp-3`); quando non stanno tutte la barra scorre e sfuma dal lato delle tab nascoste (vedi [§ Layout](#layout));
- sotto `720px`: titolo di pagina a `--fs-xl`;
- sotto `560px`: la tabella della disponibilità diventa un blocco per giorno (giorno e casella, poi durata e attività con l'etichetta sopra);
- sotto `480px`: campi e checkbox su una colonna, pulsanti delle barre d'azione a tutta larghezza, «Salva il profilo» dice «Salva» (vedi [§ Layout](#layout)); la barra del Piano ha una soglia sua, sulla larghezza della tab (vedi [§ Tab Piano](#tab-piano));
- sotto `360px` (telefono piccolo o testo ingrandito): l'intestazione delle settimane del feedback mette lo stato su una riga sua (vedi [§ Feedback settimanale](#feedback-settimanale)).

**Larghezza minima**: nessun elemento sporge dallo schermo fino a 280px di larghezza. Su Android il testo ingrandito nelle impostazioni rimpicciolisce la larghezza utile (un telefono da 412px diventa ~280px), e una sola riga più larga dello schermo fa rimpicciolire al browser tutta la pagina, che sembra quella del PC. Le righe con elementi affiancati vanno a capo invece di sporgere, e un testo tenuto su una riga (il nome del piano nel riepilogo della settimana) si taglia con i puntini: in una griglia o in un flex il suo contenitore ha `min-width: 0` o una colonna `minmax(0, 1fr)`, altrimenti si allarga al testo intero (test in `e2e/ux.spec.ts`).

**Dispositivi touch** (`@media (pointer: coarse)`, decisione in [decisioni/0026](decisioni/0026-touch-e-orientamento-pwa.md)):
- i campi hanno il testo a 16px, perché sotto quella misura Safari su iOS ingrandisce la pagina al tocco;
- pulsanti, campi, tab, voci dell'elenco atleti, pulsanti-icona, caselle con etichetta, e «Aggiungi…» sono alti almeno 44px;
- i link nel testo restano in riga, con un'area di tocco più alta.

## Feedback settimanale

Tab «Feedback» della scheda (`FeedbackTab.vue`: `AdherenceTrend.vue`, poi `WeeklyReviews.vue` con una settimana per `FeedbackWeek.vue`; decisioni in [decisioni/0038](decisioni/0038-bozza-del-feedback-salvata-e-storico-compatto.md) e [0046](decisioni/0046-tab-feedback-e-panoramica-di-oggi.md)). Ordine dall'alto: andamento, poi le settimane; in ogni settimana, sempre visibili la sintesi con i numeri chiave e il messaggio, sotto i dettagli richiudibili.
- **Andamento dell'aderenza** delle ultime 8 settimane, in una card bassa (`.trend-card`) larga quanto la colonna, come il grafico del carico: una barra per settimana in `--chart-done` su una griglia recessiva a 0, 50 e 100%, data sotto ogni barra, valore scritto solo sull'ultima e nel tooltip al passaggio o al focus (date, aderenza, stato). «n.c.» per una settimana non calcolabile. Ogni barra è un pulsante: apre quella settimana nell'elenco (`?feedback=<id>`); la settimana aperta da un link ha la barra contornata. Nessuna didascalia sotto: il tooltip dice cosa misura ogni barra.
- **Titolo con l'icona Info** subito accanto (`.section-head.title-with-info`): la guida spiega quali zone sono intensità bassa, media e alta e il flusso (ogni lunedì PCoach prepara il feedback, il coach lo approva e consegna il messaggio, le correzioni si salvano da sole).
- **Elenco delle settimane**, dalla più recente; ne mostra 4 e il resto con «Mostra tutti». L'intestazione di ogni settimana è una riga a colonne di larghezza fissa, le stesse in ogni settimana, così le cifre restano incolonnate come in una tabella anche con molti feedback (griglia in `.feedback-head`, [decisioni/0062](decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)). Le colonne, in quest'ordine:
  - l'intervallo di date;
  - l'aderenza, «Aderenza 75%»;
  - le sedute svolte, «3 su 4 svolte» (le due cifre da `weekOutcome` in `domain/feedbackText.ts`; vuote, ma presenti, per una settimana senza sedute o in preparazione);
  - lo stato e la versione: il badge (`.w-badge`, testo e icona, mai solo colore) «Da approvare» in avviso, «In preparazione», «Nessuna seduta da valutare», «Non riuscito» in errore, e «versione N» per una revisione. Una settimana approvata, lo stato normale, non ha badge ([decisioni/0059](decisioni/0059-feedback-un-livello-di-card.md)).

  Sotto i 640px l'intervallo di date e lo stato stanno sulla prima riga, aderenza e svolte sotto, sempre nelle stesse colonne. Sotto i 360px (telefono piccolo o testo ingrandito, dove le due colonne fisse e lo stato non ci stanno) aderenza e svolte si dividono la riga a metà e lo stato va su una riga sua, sotto.
- **Settimane chiuse** (approvate, non riuscite): l'intestazione è un pulsante con la freccia (`.feedback-toggle`, `aria-expanded`, alto 44px al tocco) che apre il contenuto. Resta visibile anche da chiusa l'errore di una valutazione non riuscita, con «Riprova».

  Una settimana senza sedute ha solo l'intestazione. Un link `?feedback=<id>` apre la settimana indicata e la porta in vista, aprendo «Mostra tutti» se serve.
- **Contenuto di una settimana** (aperto per la bozza, a richiesta per le altre): una colonna, larga quanto le altre viste, nell'ordine sintesi, messaggio, dettagli ([decisioni/0053](decisioni/0053-viste-della-scheda-stabili.md)). Le card di sintesi e messaggio arrivano al bordo della colonna come il riquadro dei dettagli.
  - due oggetti distinti ([decisioni/0045](decisioni/0045-sintesi-e-messaggio-separati-aderenza-sempre.md)):
    - la card «Sintesi per te» (`.review-card-coach`, fondo `--surface-2`): tre cifre calcolate da PCoach (`coachKpis` in `domain/feedbackText.ts`), come testo (`.figures`), senza riquadri dentro la card ([decisioni/0059](decisioni/0059-feedback-un-livello-di-card.md)): «Aderenza» sempre presente («75%» con «su 4 valutabili», oppure «n.c.» con il motivo), «Sedute svolte» («3 su 4», con le mancanti e le extra: «1 senza attività, 1 extra»), «Volume» rispetto alla settimana prima («+9%» con «273 contro 250 min», «—» se non confrontabile); sotto, la sintesi di Claude;
    - la card «Messaggio per l'atleta» (`.review-card-athlete`, fondo `--surface` con bordo e barra `--accent` a sinistra): il campo modificabile nella bozza, il testo approvato in una settimana approvata, con le azioni sotto;
  - **dettagli**, senza titolo: voci richiudibili (`<details class="detail">`) in un solo riquadro con i divisori, chiuse all'arrivo tranne «Sedute della settimana» in una bozza, che serve per controllare il messaggio prima di approvarlo; da chiusa ogni voce mostra a destra un riepilogo di una riga, e compare solo se il dato c'è:
    - «Volume e intensità» (riepilogo «Corsa 104%, Bici 44%»): per disciplina, il previsto come contorno, lo svolto nelle sedute in `--chart-done` e le attività extra tratteggiate nella stessa tinta, con «141 su 135 min, 104%» scritto sotto; l'intensità prevista e svolta in barre a tre segmenti, bassa, media e alta, in una sola tinta dal chiaro allo scuro (`--chart-int-low/mid/high`, validate per daltonici; nel tema scuro la più alta è la più chiara), con le percentuali scritte sotto («bassa 80%, media 10%, alta 10%») e la legenda. Sopra le barre di ogni disciplina solo il suo nome; quali zone sono bassa, media e alta lo dice la guida del feedback («Intensità bassa, media e alta», [decisioni/0059](decisioni/0059-feedback-un-livello-di-card.md));
    - «Benessere e carico» (riepilogo «HRV +3%, riposo −2%, sonno +4%, CTL 43,5»): una tabella «Benessere e RPE» (`.wellness-table`) con una riga per HRV, frequenza a riposo, sonno e RPE medio e le colonne «Settimana», «Media 28 gg», «Variazione», con sotto quante attività hanno l'RPE; poi CTL, ATL e il volume di endurance rispetto alla settimana prima come cifre (`.figures`), con il motivo del confronto. Nessun colore di giudizio e nessuna spiegazione di CTL e ATL sotto i numeri;
    - «Sedute della settimana» (riepilogo dei conteggi): tabella con giorno abbreviato, seduta (con il mini badge «chiave»), esito, «svolti / previsti min», lavoro in zona («17 / 18 min Z4+»). Le attività svolte fuori dal piano sono righe della stessa tabella, al loro giorno: la disciplina come seduta, «Extra» (o «Fuori dal piano» per un giorno fuori dal piano) come esito, i minuti svolti ([decisioni/0062](decisioni/0062-correzioni-dopo-la-revisione-del-coach.md)); gli esiti che chiedono attenzione («Nessuna attività registrata», «Dato non disponibile», «Non attribuibile con certezza», «Al suo posto un'altra disciplina», «Molto più breve del previsto») sono in `--warning`. Sotto i 520px ogni seduta è un blocco con le etichette;
    - «Limiti dei dati» (riepilogo «N limiti»): l'elenco, in testo secondario;
  - per una settimana approvata, «Rigenera».
- **Bozza**:
  - il messaggio per l'atleta in un campo che cresce con il contenuto, senza scorrimento interno, dentro la sua card;
  - il testo corretto si salva da solo un secondo dopo l'ultima battuta e all'uscita dal campo, senza scritte: lo stato è la nuvola dell'intestazione, rossa finché non è salvato. Un salvataggio non riuscito mostra un messaggio d'errore una volta;
  - sotto, «Approva» e «Rigenera». PCoach non invia nulla all'atleta: il messaggio approvato lo consegna il coach ([decisioni/0052](decisioni/0052-niente-email-del-feedback.md)). Con il testo corretto, «Rigenera» chiede conferma («perdi le tue correzioni»); se non riesce, le correzioni restano.
- **In preparazione**: la sezione si rilegge da sola ogni 30 secondi finché c'è una valutazione in preparazione, con «Aggiorna ora».
- **Nessun comando per preparare un feedback a mano**: li prepara solo il server, ogni lunedì. Senza feedback la sezione mostra «Caricamento…» durante la lettura, poi «Nessun feedback ancora per questo atleta: PCoach lo prepara ogni lunedì per la settimana appena conclusa.»

## Impostazioni

`SettingsPanel.vue`, sezioni comprimibili con indice e guida, tutte chiuse all'arrivo ([decisioni/0035](decisioni/0035-pagina-da-fare-sezioni-e-guida.md)):
- **Claude e generazione**: chiave e modello, preferenze per generare il piano con «Ripristina le preferenze predefinite».
- **Feedback settimanale**: ora del lunedì, fuso orario (un elenco dei fusi riconosciuti dal browser; un valore salvato non valido compare segnalato e il salvataggio è bloccato), tono del feedback.
- **Avanzate**, un titolo `h2` in `--text-muted` con una riga sugli effetti, poi due sezioni chiuse, il cui riepilogo dice «Valori predefiniti» o quanti valori sono personalizzati:
  - «Classificazione delle sedute»: soglie principali e, sotto «Qualità dei dati», le altre, con validazione per campo. Etichette brevi («Svolta da», «Giorni di benessere da») con l'unità come suffisso del campo (`.input-suffix`: «%», «su 7», «min»); il nome completo del campo è per i lettori di schermo, la spiegazione nella guida ([decisioni/0060](decisioni/0060-profilo-e-impostazioni-compatti.md));
  - «Modelli di zone»: un selettore a segmenti sceglie la misura («Potenza bici», «FC bici», «Passo corsa», «Passo nuoto»; sotto i 480px su due righe) e si vede una misura alla volta, con l'unità dei limiti («Bici, potenza: limiti in % dell'FTP»). Per ogni sistema (5 e 7 zone, il nuoto solo 7) un preset o limiti propri. Sotto i limiti, la riga «Intensità: bassa Z1-Z2, media Z3-Z4, alta Z5-Z7», calcolata dal vivo dai limiti ([decisioni/0050](decisioni/0050-solo-5-e-7-zone-e-intensita-dai-modelli.md)). Le fonti dei modelli sono nella guida della sezione. Le intensità non si impostano a parte. Salvare modelli cambiati chiede conferma, perché cambiano la durata stimata delle sedute a distanza per tutti gli atleti; la conferma arriva solo se i limiti sono validi. Un limite non valido apre la sezione e seleziona la misura che lo contiene, e a sezione chiusa il riepilogo dice «Un limite non è valido» in `--warning`.

  Ogni sezione ha il suo «Ripristina…», che chiede conferma solo se ci sono valori personalizzati.
- **Informazioni**: versione, build e data, versione del server; nessun pulsante e nessuna nota di rilascio ([decisioni/0036](decisioni/0036-versione-dell-app-e-rilasci.md)).

Nel Profilo, la sezione Metodologia ha lo schema di carico e scarico come due selettori («Settimane di carico» 1-8, «Settimane di scarico» 1-4; un valore salvato non riconosciuto è segnalato) e i tre campi della progressione del carico.

