# 0071 — Nessuno scorrimento orizzontale

**Quando leggerlo**: prima di aggiungere una tabella, una barra o una griglia, o di cambiare la barra delle tab della scheda.

**Stato**: attiva. Supera il punto 7 di [0053](0053-viste-della-scheda-stabili.md) (barra delle tab che scorre e sfuma).

## Contesto

Sul telefono la barra delle tab scorreva di lato: «Anomalie», spesso con il suo numero, restava nascosta. Il coach ha chiesto che uno scorrimento orizzontale non ci sia mai, in nessuna schermata (29 dicembre 2026).

Controllando ogni schermata a dieci larghezze sono emersi altri due casi: a 768px il riepilogo della settimana e l'intestazione dei feedback allargavano la pagina, perché le loro soglie guardavano lo schermo e non lo spazio che resta accanto alla barra laterale; sotto i 340px scorreva il tempo per zona nel pannello della seduta.

## Decisione

1. **Nessuno scorrimento orizzontale da 280px in su**, né della pagina né di una sua parte, nemmeno con la barra nascosta. Ciò che non sta su una riga si stringe o va a capo.
2. **Le cinque tab sono sempre tutte visibili**: sul telefono hanno testo e spazi più piccoli; se non bastano, vanno su due righe.
3. **Le soglie di un elemento dentro la scheda guardano la larghezza del suo contenitore** (`@container`), non quella dello schermo.
4. **Un test controlla ogni schermata** (`e2e/widths.spec.ts`), sulle stesse dell'accessibilità (`e2e/screens.ts`): una schermata nuova si aggiunge lì ed entra in entrambi i controlli.

## Alternative considerate

- **Icone al posto delle parole nelle tab**: scartata. «Feedback» e «Anomalie» non hanno un'icona che si capisca da sola.
- **Un menu per le ultime tab**: scartata. Nasconderebbe di nuovo il numero delle anomalie.
