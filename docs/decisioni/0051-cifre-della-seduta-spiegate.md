# 0051 — Cifre della seduta spiegate: distanza totale stimata e riga di dettaglio

**Quando leggerlo**: prima di cambiare le cifre in cima alla seduta (durata, distanza, intensità alta), la distanza nelle righe delle sedute o il modo di stimare la distanza di una seduta.

**Stato**: attiva per la distanza stimata; la riga di dettaglio è superata da [0106](0106-una-sola-interfaccia.md). Precisa le cifre di [0049](0049-vista-della-seduta-cifre-esecuzione-e-rpe.md); i domini d'intensità sono in [0050](0050-solo-5-e-7-zone-e-intensita-dai-modelli.md).

## Contesto

Nella 1.10.0 il coach non capiva due cifre della seduta:

- «Distanza» sommava solo gli step prescritti in km: una corsa con 2 km di riscaldamento e poi ripetute a minuti mostrava «2 km» invece della sua lunghezza (circa 9 km). Lo stesso numero parziale compariva nelle righe delle sedute. Con una seduta tutta a minuti la distanza spariva.
- «Durata … stimata» non diceva quale parte fosse stimata né da cosa; «Intensità alta» non diceva da quale zona contasse.

Analisi con le linee guida di dataviz e frontend design: un valore grande con l'etichetta «Distanza» si legge come il totale, quindi un numero parziale con quell'etichetta è un errore di forma, non di stile. Una stima va dichiarata nel valore, e da dove viene va scritto accanto.

## Decisione

Decisione del coach del 30 novembre 2026: la distanza è la **distanza totale stimata** della seduta.

1. **Distanza** (`workoutDistance`, `_shared/workouts/structure.ts`):
   - tutta a distanza: la somma, esatta;
   - corsa e nuoto con la soglia nella scheda, e ogni step con una zona: gli step a tempo diventano km con il passo della loro zona, lo stesso con cui si stima la durata degli step a distanza ([0030](0030-soglie-allineate-e-stima-della-durata.md)). Si scrive «circa 9,2 km»;
   - altrimenti nessuna distanza: bici a tempo (non ha un passo di soglia), soglia mancante, uno step senza zona.
2. **Ogni cifra ha etichetta, valore e una riga di dettaglio** in testo secondario, lo schema dei widget «Sintesi per te» del feedback:
   - Durata: «12 min stimati dai 2 km» se ci sono step a distanza («stimata dal passo delle zone» se lo è tutta; «… con un passo medio» senza la soglia);
   - Distanza: «stimata dal passo delle zone» quando è stimata;
   - Intensità alta: «Z5 e oltre, 20%», la prima zona alta del modello e la quota sulla durata.
3. **Le righe delle sedute** mostrano la stessa distanza del pannello, con «circa» se stimata. L'editor mantiene «…, 2 km a distanza», che già dice di contare solo gli step a distanza.
4. **Tempo per zona**: con un intervallo di zone, una riga sotto l'elenco dice che conta in parti uguali in ciascuna, come nel feedback.

## Conseguenze

- La distanza di una corsa o di una nuotata a tempo compare ora come stima; la precisione è quella del passo per zona, il centro di ogni zona, come la stima della durata.
- Una seduta di bici mostra una distanza solo se è tutta prescritta in km.
