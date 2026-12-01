# 0048 — Colori di zona validati, con una serie per tema

**Quando leggerlo**: prima di cambiare i colori delle zone (`--zone-1`…`--zone-7`), di aggiungere un punto in cui una zona si disegna, o di cambiare accento e colori semantici, che devono restare distinti dalle zone.

**Stato**: attiva. I colori di Z1 e Z2 sono cambiati con [0061](0061-colori-dei-dati.md) (meno saturi), con gli stessi vincoli.

## Contesto

I colori delle zone erano sette tinte uguali nei due temi, scelte a occhio. Lo script di validazione di dataviz (OKLab ΔE ×100, visione dei colori anomala simulata con Machado, Oliveira e Fernandes 2009) le bocciava:

- Z3 (verde) e Z4 (ocra) quasi identiche per chi ha una protanopia (ΔE 0,3);
- Z4 e Z5 vicine anche a vista normale (ΔE 9,8, soglia 15);
- nel tema scuro Z4 e Z7 fuori dalla banda di luminosità, Z7 a 1,95:1 sulla superficie;
- nel tema scuro Z4 era lo stesso colore di `--warning` (#D9A441): un colore con due significati, contro [0016](0016-direzione-visiva-dati-al-centro.md).

La barra della struttura restava leggibile solo perché l'altezza dei segmenti codifica già la zona.

## Decisione

1. **Stessa sequenza di tinte**, quella che i coach conoscono (blu, azzurro, verde, giallo, arancio, rosso, viola), con **luminosità alternate** fra zone vicine: è l'unico modo di separare Z3 e Z4 per i protanopi senza cambiare la convenzione.
2. **Una serie per tema**: il tema scuro ha una banda di luminosità più stretta (0,48-0,70) e un accento e un avviso diversi, quindi i suoi colori sono propri, non quelli chiari riusati.

   | Zona | Chiaro | Scuro |
   |---|---|---|
   | Z1 | `#0051E9` | `#1263FF` |
   | Z2 | `#00B5F2` | `#00A2DA` |
   | Z3 | `#009635` | `#2B8641` |
   | Z4 | `#CEB40A` | `#A69300` |
   | Z5 | `#E07400` | `#AA5600` |
   | Z6 | `#E6002C` | `#F74857` |
   | Z7 | `#9900A3` | `#9E00A9` |

3. **Vincoli, verificati da `styles/tokens.test.ts`** con gli stessi calcoli dello script:
   - luminosità dentro la banda del tema e croma ≥ 0,10;
   - zone vicine con ΔE ≥ 15 a vista normale e ≥ 8 con protanopia e deuteranopia;
   - ogni zona lontana dall'accento (ΔE ≥ 12) e dai colori semantici (≥ 10 da `--warning` e `--danger`);
   - contrasto ≥ 2:1 con `--surface`.

   Le soglie dai colori semantici sono più basse dell'ideale (15): con il rosso e il giallo della convenzione nessuna combinazione arriva a 15 dal rosso di errore e dal giallo d'avviso. Bastano perché zone e stati non si confondono anche per il ruolo: le zone sono solo riempimenti (barre, strisce, quadratini), gli stati sono testo e icone con il loro sfondo.
4. **Codifica secondaria obbligatoria**: Z2, Z4 (chiaro) e Z7 (scuro) restano sotto 3:1 con la superficie. Una zona non si riconosce mai dal solo colore: la barra grande ha l'altezza per zona, gli step hanno la scritta «Z4», i segmenti della barra mini sono separati da 2px del colore della superficie.
5. **Un solo punto per il colore di una zona**: `zoneColor()` in `domain/zoneTargets.ts` (zona più alta del target, `--zone-unknown` per gli step senza zona). La usano barra della struttura (grande e mini), strisce dell'editor e della visualizzazione, quadratini di Impostazioni › Modelli di zone.

Esito dello script con i valori scelti: chiaro, peggiore coppia vicina ΔE 8,6 (deuteranopia) e 15,5 (vista normale); scuro, 8,4 (protanopia) e 15,6. In entrambi i temi tutti i controlli passano, con l'avviso di contrasto sotto 3:1 coperto dal punto 4.

## Conseguenze

- Le zone cambiano aspetto in tutta l'app: righe delle sedute (Piano, Storico, Panoramica, Anomalie), pannello della seduta, editor degli step, Modelli di zone.
- Cambiare accento, avviso o errore richiede di rieseguire il test: un nuovo colore semantico vicino a una zona lo fa fallire.
- Intervals.icu usa i propri colori per le zone: PCoach non li imita.
