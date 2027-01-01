# 0065 — Icone Info a destra, in ogni sezione

**Quando leggerlo**: prima di cambiare la posizione dell'icona Info nell'intestazione di una sezione.

**Stato**: superata da [0106](0106-una-sola-interfaccia.md). Supera il punto 3 di [0064](0064-info-testi-brevi-e-icone-accanto-al-titolo.md) e il punto 4 di [0059](0059-feedback-un-livello-di-card.md).

## Contesto

Con [0064](0064-info-testi-brevi-e-icone-accanto-al-titolo.md) l'icona Info era passata accanto al titolo anche nel Profilo e nelle Impostazioni, per avere la stessa posizione del Feedback. I titoli hanno lunghezze diverse, quindi le icone non erano più incolonnate.

## Decisione

Decisione del coach del 28 dicembre 2026: l'icona sta **a destra in ogni sezione**, Feedback compreso.

- È centrata sul titolo e a filo del bordo della colonna: le icone di una pagina formano una colonna sola.
- L'icona Info di un singolo campo («Target espressi in», fatica percepita) resta accanto all'etichetta del campo: non è nell'intestazione di una sezione.

## Alternative considerate

- **Accanto al titolo ovunque** ([0064](0064-info-testi-brevi-e-icone-accanto-al-titolo.md)): scartata dal coach. È più vicina a ciò che spiega, ma le icone risultano sparse.
- **A destra solo nel Profilo e nelle Impostazioni**: scartata. Lo stesso pulsante avrebbe due posizioni.

## Conseguenze

- `ux.spec.ts` verifica posizione e allineamento di tutte le icone, su PC e telefono.
