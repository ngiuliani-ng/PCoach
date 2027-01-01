# 0050 — Solo 5 e 7 zone, intensità ricavata dai modelli di zone

**Quando leggerlo**: prima di cambiare i sistemi di zone ammessi, il modo in cui una zona diventa intensità bassa, media o alta, o una delle parti che usano quei domini (feedback, sedute di qualità, «Intensità alta» della seduta, generazione del piano).

**Stato**: attiva. Supera [0028](0028-domini-d-intensita-per-sistema-di-zone.md); toglie da [0025](0025-sistema-di-zone-e-dati-personali-a-claude.md) il sistema a 3 zone. Per l'interfaccia del feedback il punto 4 è modificato da [0059](0059-feedback-un-livello-di-card.md): i domini sono nella guida, non sopra le barre. La FC della corsa ha un modello suo da [0105](0105-battiti-e-misura-per-sport.md).

## Contesto

L'intensità bassa, media e alta serve a confrontare la distribuzione dell'allenamento con quella scelta per l'atleta (polarizzata 80/20, piramidale, a soglia). [0028](0028-domini-d-intensita-per-sistema-di-zone.md) la definiva con un'impostazione propria, «Intensità per sistema di zone»: una coppia di soglie per ogni numero di zone (3, 5, 7), modificabile in Impostazioni › Avanzate. Rivista il 30 novembre 2026, dopo la domanda del coach su cosa rappresentasse «Intensità alta» nel pannello della seduta:

- era fissata per numero di zone, non per modello: la stessa Z4 è il 90-105% dell'FTP in potenza (Coggan) e il 94-100% della velocità di soglia nella corsa (Friel);
- i predefiniti a 5 e a 7 zone classificavano lo stesso sforzo in modo diverso (a 5 zone l'alta partiva dal 90% dell'FTP, a 7 dal 105%);
- LT1 e LT2 erano già nei preset di Seiler dei Modelli di zone: l'informazione era doppia e poteva divergere;
- l'impostazione salvata contava la Z4 come intensità alta, quindi il lavoro a soglia, che fisiologicamente è sotto LT2;
- il pannello della seduta contava un intervallo di zone (Z4-Z5) nella zona più alta, il feedback lo divideva a metà.

Nessun atleta usava il sistema a 3 zone (tutti e 7 a 7 zone).

## Decisione

Decisioni del coach del 30 novembre 2026:

1. **Solo 5 e 7 zone.** Il sistema a 3 zone esce dalla scheda, dai Modelli di zone (preset di Seiler) e dalle zone che PCoach accetta da Intervals.icu. Un valore «3-zone» rimasto vale 7 zone, come un valore assente. Con 3 zone su Intervals.icu si può solo portare Intervals.icu alle zone di PCoach.
2. **I domini d'intensità vengono dai Modelli di zone**, senza un'impostazione propria (`intensityBands`, `_shared/workouts/intensity.ts`):
   - **bassa**: Z1 e Z2, fino alla soglia aerobica (con 5 e 7 zone LT1 è la fine della Z2);
   - **alta**: le zone che iniziano dalla soglia in su. I limiti di un modello sono il massimo di ogni zona, quindi la zona successiva a un limite di 99% (FC in percentuali intere) inizia al 100%: conta come soglia un limite da 99 in su (`HIGH_FROM`). Scelta dell'assistente: con la regola letterale «da 100» la Z5a «Sopra soglia» del modello Friel di FC sarebbe stata media;
   - **media**: le zone in mezzo. Una zona che contiene la soglia (Z4 di Coggan, 90-105%) è media.

   Il modello è quello della metrica della seduta: potenza o FC per la bici, passo per corsa e nuoto. La FC di corsa e nuoto non ha un modello proprio e usa quello del passo, come la stima della durata ([0030](0030-soglie-allineate-e-stima-della-durata.md)).

   Con i preset: bassa Z1-Z2, media Z3-Z4, alta Z5 e oltre per ogni misura, a 5 e a 7 zone.
3. **Una sola regola per gli intervalli di zone**: uno step Z4-Z5 conta in parti uguali in ciascuna zona (`timeByZone`, `_shared/workouts/structure.ts`), nel feedback e nel pannello della seduta.
4. **Dove si usano i domini**:
   - distribuzione dell'intensità del feedback, prevista e svolta; il contratto salva il testo (`domains`) e i dati (`bands`), e l'interfaccia scrive «Bici, potenza: bassa Z1-Z2, media Z3-Z4, alta Z5-Z7»;
   - sedute di qualità: lavoro oltre la Z2;
   - «Intensità alta» nel pannello della seduta;
   - generazione del piano: il contesto passa `intensita_per_disciplina`, così Claude rispetta la distribuzione scelta con le fasce con cui il feedback la misura (prompt 2.6.0).
5. **Trasparenza**: in Impostazioni › Modelli di zone, sotto i limiti di ogni modello, la riga «Intensità: bassa Z1-Z2, media Z3-Z4, alta Z5-Z7», ricalcolata mentre si cambiano i limiti. La guida della sezione spiega la regola.
6. **`ANALYSIS_VERSION` 1.3.0.** La migrazione `0017` toglie i modelli a 3 zone e le soglie d'intensità salvate; il codice le ignora comunque.

## Conseguenze

- Per gli atleti di oggi la Z4 passa da intensità alta a media: nei prossimi feedback l'intensità alta cala e la media cresce. I feedback già preparati restano com'erano, con i domini di allora; «Rigenera» usa i nuovi.
- Le sedute di qualità non cambiano (lavoro oltre la Z2, come prima).
- Cambiare i limiti di un modello cambia anche le sue intensità, per tutti gli atleti che lo usano.
