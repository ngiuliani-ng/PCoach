# 0085 — La guida «Come si fa un piano»

**Quando leggerlo**: prima di cambiare la guida «Come si fa un piano», il menu «Piano» o un passaggio del giro che la guida racconta.

**Stato**: attiva. Cambia il menu «Piano» di [0062](0062-correzioni-dopo-la-revisione-del-coach.md); la forma dei testi resta quella di [0064](0064-info-testi-brevi-e-icone-accanto-al-titolo.md).

## Contesto

Il 29 dicembre 2026 il coach ha chiesto spiegazioni nell'app: davanti alle schermate nuove non era chiaro che cosa controllare. Le icone Info spiegano ogni punto, ma nessun testo raccontava il giro intero, e alcuni passaggi stanno in pagine diverse: Profilo, Piano, Intervals.icu, Feedback.

## Decisione

1. **Una guida unica in sette passi numerati**: Profilo, periodo, minuti, indicazioni a Claude, proposta, invio, lunedì. Usa il pannello delle guide (`?guida=piano`).
2. **Dice che cosa fare, non come funziona**: una frase e al massimo tre punti per passo. Il perché resta nelle icone Info, sua unica casa. Niente numeri che dipendono dalle Impostazioni.
3. **Si apre dal menu «Piano», che c'è sempre**, anche senza sedute attive; per un atleta senza piano, anche accanto a «Genera il piano».
4. **Dentro il dialogo del piano restano le icone Info.** Un pannello sopra il dialogo sarebbe un livello di troppo: Esc chiuderebbe entrambi e si perderebbero i parametri scelti.

## Conseguenze

- Chi cambia un passaggio del giro aggiorna anche la guida: i test controllano che le etichette citate esistano, non che le frasi siano vere.
- Senza sedute attive «Genera il piano» sta nel menu, un clic in più; nella pagina vuota resta il pulsante grande.
- Un menu dà il focus al suo pulsante prima di eseguire la scelta, così la guida e i dialoghi lo restituiscono a un elemento visibile.

## Alternative considerate

- **Una pagina a parte**: scartata, è lontana dal lavoro che spiega.
- **Un'icona Info nella barra del Piano**: scartata, la barra è già piena sul telefono e l'icona non dice che cosa apre.
- **Spiegare tutto nella guida**: scartata, ripeterebbe i testi delle icone Info e invecchierebbe da sola.
