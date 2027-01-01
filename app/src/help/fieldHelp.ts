// Testi d'aiuto dei campi (ADR 0027, 0035, 0064): non compaiono sotto i campi ma nella guida di ogni
// gruppo di dati (help/guide.ts), aperta dall'icona Info della sezione. Le chiavi sono i percorsi dello
// schema della scheda (`[]` per gli elementi di un elenco), `settings.*` per le Impostazioni,
// `review.*` per il feedback e `workout.*` per il pannello della seduta.
// Come si scrivono: `text` dice cos'e' in una frase; `points` cosa cambia per il coach, un fatto per
// punto. fieldHelp.test.ts verifica le lunghezze, che le chiavi esistano nello schema, che cio' che un
// aiuto dice sull'invio a Claude corrisponda al contesto di planPrompt.ts e che le etichette fra «»
// esistano nell'interfaccia.

export interface FieldHelp {
  /** Cos'e', in una frase. */
  text: string;
  /** Effetti, limiti e valori predefiniti: un fatto per punto. */
  points?: string[];
  /**
   * Percorso del dato nel contesto inviato a Claude (`buildAthleteContextForPrompt`), oppure false se
   * il campo non deve mai arrivare a Claude: in entrambi i casi il testo lo dice. Assente: il campo non
   * riguarda la generazione.
   */
  claude?: string | false;
}

export const FIELD_HELP = {
  identity: {
    text: "Claude riceve solo nome, età, sesso e peso.",
    points: [
      "Cognome, anno di nascita ed email restano in PCoach."
    ],
    claude: "identity.nome"
  },
  "identity.email": {
    text: "Un recapito dell'atleta, per te.",
    points: [
      "PCoach non lo usa e non va a Claude."
    ],
    claude: false
  },
  "integrations.intervals_icu_api_key": {
    text: "Collega l'account dell'atleta: PCoach ne legge il carico e le attività e vi invia le sedute.",
    points: [
      "Il carico si aggiorna da solo ogni 30 minuti, e quando apri la scheda o generi un piano.",
      "Le sedute partono solo quando confermi un invio.",
      "Senza una chiave valida si fermano carico, invio e feedback settimanale.",
      "La chiave non va a Claude, che riceve solo CTL, ATL e TSB: un valore a settimana, ultimi 30 giorni."
    ],
    claude: false
  },
  disciplines: {
    text: "Gli sport che l'atleta pratica: Claude riceve livello e anni di pratica.",
    points: [
      "Il volume non si scrive: a Claude vanno minuti, km e seduta più lunga delle ultime 8 settimane.",
      "PCoach li legge da Intervals.icu quando generi un piano; se non risponde, dai feedback settimanali.",
      "Una settimana senza attività registrate è «mancante», non zero."
    ],
    claude: "disciplines"
  },
  physiological_thresholds: {
    text: "Per ogni sport conta la rilevazione più recente, la sola che va a Claude.",
    points: [
      "Le rilevazioni superate sono in sola lettura: si riaprono per un errore di scrittura, un nuovo test si aggiunge.",
      "Watt e passi di una seduta vengono dalla rilevazione valida quel giorno: un campo vuoto vale «come prima».",
      "Senza passo di soglia o CSS le sedute di quello sport non partono e non si giudicano.",
      "Lo stesso se la soglia è diversa da Intervals.icu: si corregge da Anomalie.",
      "Senza un FTP la bici si pianifica in frequenza cardiaca, e serve la FC di soglia."
    ],
    claude: "latest_thresholds"
  },
  "physiological_thresholds.running.zone_system": {
    text: "In quante zone si dividono le sedute: 5 o 7. Il nuoto ne ha sempre 7.",
    points: [
      "Claude e l'editor della seduta usano solo queste zone.",
      "Il numero deve essere uguale a Intervals.icu: se è diverso, le sedute con quelle zone non partono.",
      "Se lo cambi con un piano in corso, le sedute da svolgere tornano «Da verificare».",
      "I limiti di ogni zona sono nelle Impostazioni."
    ],
    claude: "zone_per_disciplina.running"
  },
  "training_status.lifestyle_factors": {
    text: "Condizioni che chiedono più prudenza con i carichi.",
    points: [
      "Una pausa o un calo si vedono già dallo storico: il motivo non serve.",
      "Claude le riceve insieme alla nota e le usa per dosare il carico."
    ],
    claude: "training_status.lifestyle_factors"
  },
  "goals.periodization_model": {
    text: "Dipende dall'obiettivo principale: non si imposta a mano.",
    points: [
      "«Preparazione gara» porta a un picco e poi allo scarico; gli altri obiettivi a un miglioramento continuo.",
      "Claude non la riceve: gli bastano l'obiettivo, le gare e le fasi delle settimane."
    ],
    claude: false
  },
  "goals.target_events": {
    text: "Prima di una gara il piano prevede settimane di tapering e sospende il ciclo di carico.",
    points: [
      "Se lasci vuote le settimane di tapering: 1 per una gara A, nessuna per una B o una C.",
      "Dopo una gara A il ciclo riparte da «carico 1»; una C è un allenamento e non lo ferma.",
      "Il calo dei minuti, se non lo indichi, è quello delle Impostazioni: a Claude arrivano già ridotti.",
      "Un evento senza una data valida non conta per il piano.",
      "Le gare passate restano in sola lettura."
    ],
    claude: "goals.target_events"
  },
  "constraints.days_available": {
    text: "Disponibilità e durata massima sono vincoli: PCoach li controlla su ogni seduta.",
    points: [
      "Una seduta che non li rispetta arriva «Da verificare», anche se cambi i giorni con un piano in corso.",
      "L'attività prevista è solo una preferenza per Claude: PCoach non la controlla."
    ],
    claude: "constraints.days_available"
  },
  "constraints.sessions_per_week_target": {
    text: "Quante sedute in una settimana normale, palestra compresa.",
    points: [
      "Claude deve rispettarle: se la proposta ne ha un numero diverso, l'anteprima lo segnala."
    ],
    claude: "constraints.sessions_per_week_target"
  },
  "methodology_preferences.intensity_distribution_model": {
    text: "Come si divide il tempo fra intensità bassa, media e alta.",
    points: [
      "Claude la segue nelle settimane di carico; se la proposta se ne allontana, l'anteprima avvisa.",
      "Piramidale: soprattutto bassa, poi media, poi alta; l'alta è poca (3-7%) ma non manca.",
      "Polarizzato: 75-80% bassa, 5% media, 15-20% alta.",
      "Soglia prevalente: la media è circa metà dei minuti.",
      "Misto: piramidale lontano da una gara A, polarizzato nelle ultime 8 settimane."
    ],
    claude: "methodology_preferences.intensity_distribution_model"
  },
  "methodology_preferences.load_deload_pattern": {
    text: "Il ciclo: quante settimane di carico e quante di scarico, per esempio 3 e 1.",
    points: [
      "PCoach ne ricava la fase di ogni settimana («carico 1 di 3», «scarico») e la passa a Claude.",
      "Il ciclo prosegue da dove era arrivato il piano precedente."
    ],
    claude: "methodology_preferences.load_deload_pattern"
  },
  "methodology_preferences.load_increase_min_pct": {
    text: "Quanto cresce il volume fra settimane di carico e quanto cala nello scarico.",
    points: [
      "Se lasci vuoto: dal 5 al 10% di aumento e 33% di calo.",
      "Claude riceve questi valori; l'anteprima segnala le settimane che se ne allontanano di oltre 5 punti.",
      "Il feedback dice se la variazione svolta era quella prevista."
    ],
    claude: "methodology_preferences.load_increase_min_pct"
  },
  notes_free_text: {
    text: "Ciò che gli altri campi non prevedono.",
    points: [
      "Vanno a Claude a ogni generazione: non scriverci ciò che non vuoi condividere."
    ],
    claude: "notes_free_text"
  },
  "settings.claude_api_key": {
    text: "La chiave del tuo account Claude: serve a generare i piani e a scrivere i feedback.",
    points: [
      "Una chiave salvata non si rivede: lascia vuoto il campo per tenerla.",
      "Senza chiave i piani si fanno a mano: copi la richiesta, la incolli in Claude e riporti la risposta in PCoach.",
      "Fra i modelli compaiono solo quelli verificati con PCoach."
    ]
  },
  "settings.plan_generation_prompt_template": {
    text: "Come imposti le settimane: scarico, carico recente, tipo di ripetute, palestra vicino alla qualità.",
    points: [
      "Valgono per tutti gli atleti, dalla prima generazione dopo il salvataggio.",
      "Dati dell'atleta, calendario, disponibilità e zone li aggiunge PCoach: qui non servono.",
      "{{nome_atleta}} diventa il nome dell'atleta."
    ]
  },
  "settings.weekly_feedback_schedule": {
    text: "Ogni lunedì, da quest'ora, PCoach prepara il feedback della settimana appena finita.",
    points: [
      "Lo trovi in «Da fare» e nei Feedback dell'atleta.",
      "Il fuso orario decide quando inizia il lunedì."
    ]
  },
  "settings.weekly_feedback_prompt_template": {
    text: "Come scrivere all'atleta: tono, lunghezza, priorità.",
    points: [
      "Che cosa si può affermare lo decidono i dati, non questo testo.",
      "{{nome_atleta}} diventa il nome dell'atleta."
    ]
  },
  "settings.load_rules": {
    text: "Quanto calano i minuti attorno a una gara e quanto crescono in un rientro.",
    points: [
      "I cali sono sull'ultima settimana di carico, lungo compreso; in quella di una gara A la gara non conta.",
      "Se una gara ha la sua percentuale di tapering, vale quella.",
      "La settimana ridotta vale dopo una gara A e all'inizio di un rientro, senza qualità.",
      "Crescita e scarico normali stanno in Metodologia.",
      "Cambiano la tabella dei minuti, non i piani già generati."
    ]
  },
  "settings.warmup_max": {
    text: "Quanto riscaldamento ha una seduta di qualità, prima di allunghi e ripetute.",
    points: [
      "Il minimo vale per corsa e bici: se Claude ne scrive meno, PCoach lo allunga.",
      "Il massimo è fin dove PCoach può allungarlo per arrivare ai minuti della settimana.",
      "Serve quando mancano minuti e le sedute facili non bastano: le ripetute non cambiano mai.",
      "Un riscaldamento già più lungo, scritto da Claude, resta com'è."
    ]
  },
  "settings.feedback_params": {
    text: "Decidono quando una seduta è svolta o svolta in parte, e quando il volume si scosta dal previsto.",
    points: [
      "Con i valori predefiniti, una seduta da 60 minuti è svolta fra 48 e 72, svolta in parte fra 30 e 48.",
      "Le sedute si misurano sulla durata prevista, gli scostamenti sul volume settimanale di ogni disciplina.",
      "Una qualità riesce da «Svolta da» in su, ed è troppa oltre la percentuale e i minuti scelti. Una facile, fino all'RPE scelto.",
      "Le ripetute di corsa, e in bici con la potenza, si giudicano sulla media di ognuna.",
      "Valgono per tutti, nel feedback e nel Piano: sono regole pratiche, non valori fisiologici."
    ]
  },
  "settings.data_quality": {
    text: "Quanti dati servono perché il feedback parli di un argomento.",
    points: [
      "Con troppe sedute non valutabili non dà l'aderenza.",
      "Di RPE e giorni di benessere ne basta uno; con pochi minuti in zona non commenta l'intensità."
    ]
  },
  "settings.zone_models": {
    text: "Dove finisce ogni zona, in percentuale della soglia. L'ultima non ha limite.",
    points: [
      "Valgono per tutti gli atleti.",
      "Danno i watt e i passi mostrati nelle sedute e la durata stimata degli step a distanza.",
      "Se su Intervals.icu sono diversi, «Aggiorna Intervals.icu», in Anomalie, li scrive sull'account dell'atleta.",
      "Cambiali dopo aver ricevuto i feedback: la qualità già fatta e non ancora giudicata resta senza giudizio."
    ]
  },
  "settings.intensity_domains": {
    text: "Bassa è Z1-Z2, alta sono le zone che iniziano dalla soglia in su, media quelle in mezzo.",
    points: [
      "Dipende dai limiti del modello: non si imposta a parte.",
      "Una zona che contiene la soglia è media, come la Z4 di Coggan.",
      "La usano la generazione, il feedback e «Intensità alta» nella seduta."
    ]
  },
  "settings.sweet_spot": {
    text: "La fascia di potenza dello Sweet Spot, in percentuale dell'FTP. Solo per la bici in potenza.",
    points: [
      "Non è una zona in più: sta fra Z3 e Z4, e il suo tempo conta metà in ciascuna.",
      "Si sceglie come zona di uno step; Claude la usa nella generazione.",
      "Deve essere uguale a Intervals.icu: se è diversa, le sedute con la SS non si inviano."
    ]
  },
  "settings.zone_sources": {
    text: "Potenza: Coggan. Frequenza cardiaca: Friel o Coggan. Corsa: Friel. Nuoto: Intervals.icu.",
    points: [
      "I modelli a 7 zone sono i predefiniti di Intervals.icu.",
      "Quelli a 5 zone di potenza e di Friel uniscono in una sola le zone sopra la soglia."
    ]
  },
  "review.flow": {
    text: "Ogni lunedì PCoach confronta la settimana con le sedute approvate e Claude scrive il feedback.",
    points: [
      "Se correggi il messaggio, si salva da solo.",
      "«Approva» lo rende definitivo: all'atleta lo consegni tu.",
      "«Rigenera» rifà la valutazione con i dati aggiornati e riscrive il testo, anche dopo l'approvazione."
    ]
  },
  "review.adherence": {
    text: "Quante sedute sono state svolte, fra quelle valutabili.",
    points: [
      "Una seduta svolta in parte non conta come svolta.",
      "Una seduta di cui PCoach non può leggere i dati non è valutabile.",
      "Le attività extra non contano."
    ]
  },
  "review.verdict": {
    text: "Ogni seduta si giudica dal suo scopo.",
    points: [
      "Facile: conta l'RPE. Oltre il limite è «più dura del previsto». Se manca: «Aggiungi RPE», poi «Rigenera».",
      "Ripetute in bici con la potenza e di corsa: PCoach le cerca nel file e guarda la media di ognuna, senza usare i giri.",
      "Altra qualità: contano i minuti in zona. In bici, se sono pochi, nessun giudizio: la potenza oscilla.",
      "Palestra: basta che sia svolta.",
      "In salita e in discesa il passo inganna. Se il giudizio non torna più volte, controlla la soglia."
    ]
  },
  "review.reduce": {
    text: "Accorcia le sedute da oggi a domenica. Senza premerlo, il piano resta com'è.",
    points: [
      "Il calo è quello della «Settimana ridotta» nelle Impostazioni; nessuna seduta scende sotto 20 minuti.",
      "La qualità diventa facile, in Z2. Con «Tieni la qualità» si accorciano solo le parti facili.",
      "Palestra, sedute svolte e bloccate non cambiano.",
      "Le settimane dopo restano com'erano, e il prossimo piano riparte dall'ultimo carico pieno."
    ]
  },
  "review.intensity": {
    text: "Bassa è Z1-Z2, alta sono le zone che iniziano dalla soglia in su, media quelle in mezzo.",
    points: [
      "Con 7 zone di potenza, per esempio, l'alta è Z5-Z7.",
      "Se cambi i modelli di zone, i feedback già preparati restano com'erano."
    ]
  },
  "workout.rpe": {
    text: "La fatica percepita dall'atleta, da 1 (molto leggero) a 10 (massimo), con le parole di Garmin.",
    points: [
      "«Copia la spiegazione per l'atleta» copia un messaggio su come votare su Garmin: lo mandi tu.",
      "Dà il carico stimato su Intervals.icu: minuti × RPE ÷ 6.",
      "Claude la riceve alla prossima generazione."
    ]
  },
  "workout.rpe_add": {
    text: "La fatica percepita dall'atleta, da 1 (molto leggero) a 10 (massimo). Chiedila all'atleta.",
    points: [
      "«Copia la spiegazione per l'atleta» copia un messaggio su come votare su Garmin: lo mandi tu.",
      "Si salva sull'attività in Intervals.icu, e PCoach la rilegge da lì.",
      "Se l'atleta ha già messo il suo valore, resta quello.",
      "Per correggere un valore già salvato, vai su Intervals.icu."
    ]
  },
  // Dialogo del piano: icone Info (ADR 0081).
  "plan.scope": {
    text: "Quanto del piano rifare nel periodo scelto.",
    points: [
      "Tutto: Claude riscrive le settimane e le sedute nuove sostituiscono quelle di prima.",
      "Solo i minuti: PCoach allunga o accorcia le parti facili delle stesse sedute, senza Claude.",
      "Solo la qualità: Claude riscrive le sedute con lavoro oltre la Z2; giorni e minuti restano.",
      "Negli ultimi due casi le sedute sono le stesse e quelle approvate restano approvate."
    ]
  },
  "plan.minutes": {
    text: "Quanti minuti fare ogni settimana, disciplina per disciplina.",
    points: [
      "La prima riga è una settimana di carico piena: PCoach la propone, decidi tu.",
      "«Lungo» è la seduta più lunga ed è già compreso nel totale accanto.",
      "Le righe sotto le calcola PCoach: crescono nel carico, calano nello scarico e vicino a una gara.",
      "Una cella che cambi resta fissa, e le settimane di carico dopo ripartono da lì.",
      "«Rientro prudente» riparte più basso e senza qualità, dopo una pausa o un infortunio."
    ]
  },
  "plan.preview": {
    text: "PCoach porta le sedute di Claude ai minuti della tabella; il numero barrato è quello di Claude.",
    points: [
      "Cambia solo riscaldamento, defaticamento e parti facili: le ripetute restano quelle.",
      "I punti da controllare sono avvisi: la proposta si può applicare lo stesso.",
      "Un avviso sui minuti compare se mancano o avanzano più di 10 minuti e più del 10%."
    ]
  },
  // Guida «Come si fa un piano» (ADR 0085): che cosa fare a ogni passo; il perche' resta nelle icone Info.
  "plan.how.profile": {
    text: "Claude e PCoach partono da qui: dai un'occhiata prima di ogni piano.",
    points: [
      "Guarda discipline, giorni e durate, metodologia e gare.",
      "Se una soglia è vecchia, valuta un test: passi e watt partono da lì.",
      "Per inviare le sedute serve la chiave Intervals.icu dell'atleta."
    ]
  },
  "plan.how.period": {
    text: "Apri il menu «Piano», poi scegli il primo giorno e quante settimane.",
    points: [
      "«Prosegui il piano» aggiunge settimane in fondo. «Ripianifica da…» cambia quelle che ci sono già.",
      "Se ripianifichi, scegli anche che cosa rifare: tutto, solo i minuti o solo la qualità.",
      "Con «Solo i minuti» salti il passo 4, con «Solo la qualità» il passo 3."
    ]
  },
  "plan.how.minutes": {
    text: "Nella prima riga scrivi una settimana di carico piena, con il lungo.",
    points: [
      "Controlla anche quante sedute fare e il giorno del lungo.",
      "Leggi le settimane sotto e correggi solo le celle che non ti convincono.",
      "Dopo una pausa o un infortunio, spunta «Rientro prudente»."
    ]
  },
  "plan.how.claude": {
    text: "Scrivi a Claude quello che i dati non dicono, poi premi «Genera la proposta».",
    points: [
      "Per esempio: è stanco dopo la gara, è in viaggio, ha meno tempo.",
      "Se rifai tutto, spunta le sedute da mantenere: senza spunta restano solo quelle svolte.",
      "Se Claude non è configurato, copia il prompt in Claude e incolla la risposta nel dialogo."
    ]
  },
  "plan.how.preview": {
    text: "Guarda che cosa cambia, giorno per giorno: finché non applichi, il piano resta quello di prima.",
    points: [
      "Leggi gli avvisi: puoi applicare lo stesso, decidi tu.",
      "Una seduta «Da verificare» resta in bozza e non parte finché non la sistemi.",
      "Se non ti convince, premi «Modifica i parametri» e riprova."
    ]
  },
  "plan.how.send": {
    text: "«Applica e invia» approva le sedute nuove e manda tutto il periodo a Intervals.icu.",
    points: [
      "Con «Applica senza inviare» le nuove restano in bozza: approvale e inviale dal Piano, una settimana alla volta.",
      "Una seduta cambiata a mano su Intervals.icu resta com'è. Dal Piano, prima dell'invio, decidi tu se sovrascriverla.",
      "Le sedute che usano una soglia o una zona diversa da Intervals.icu non partono; le altre sì."
    ]
  },
  "plan.how.monday": {
    text: "Nel Feedback leggi com'è andata e decidi la settimana che inizia.",
    points: [
      "Se serve alleggerire, usa «Riduci la settimana» prima di approvare: la frase per l'atleta entra nel messaggio.",
      "Correggi il messaggio, premi «Approva» e mandalo tu all'atleta.",
      "Il feedback arriva se c'è la chiave Intervals.icu e almeno una seduta approvata in quella settimana."
    ]
  },
  "workout.primary_target": {
    text: "La misura delle zone di questa seduta: potenza, frequenza cardiaca o passo.",
    points: [
      "A Intervals.icu va la zona, non il valore: watt, passi e battiti sono quelli dell'account dell'atleta.",
      "Di partenza è quella della Scheda.",
      "In frequenza cardiaca i blocchi di lavoro durano almeno 3 minuti: il cuore arriva tardi.",
      "La SS si può scegliere solo per la bici, con la potenza."
    ]
  }
} satisfies Record<string, FieldHelp>;

export type FieldHelpKey = keyof typeof FIELD_HELP;
