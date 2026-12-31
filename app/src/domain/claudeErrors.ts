// Errori di Claude in parole del coach (ADR 0088): l'API risponde in inglese, e il testo arriva fino allo schermo sia
// dalla generazione sia dal feedback del lunedi' («Claude: Overloaded»). Si traducono i casi noti, dicendo che cosa
// fare; un messaggio non riconosciuto, o gia' in italiano, resta com'e'.
const KNOWN: [RegExp, string][] = [
  [/overloaded/i, "Claude è sovraccarico: riprova fra qualche minuto."],
  [/credit balance|billing/i, "Il credito di Claude è finito: ricaricalo nel tuo account Anthropic, poi riprova."],
  [/rate limit|too many requests/i, "Troppe richieste a Claude in poco tempo: aspetta un minuto e riprova."],
  [/API key non configurata/i, "Manca la chiave Claude: aggiungila in Impostazioni."],
  [/invalid x-api-key|invalid api key|authentication_error/i, "La chiave Claude non è valida: cambiala in Impostazioni, poi riprova."],
  [/prompt is too long|maximum context/i, "La richiesta è troppo lunga per Claude: riduci le settimane e riprova."],
  [/^Claude: (nessuna risposta entro|API non raggiungibile)/, "Claude non ha risposto: riprova fra qualche minuto."],
  [/internal server error|api_error/i, "Claude ha avuto un errore: riprova fra qualche minuto."]
];

export function claudeErrorText(message: string): string {
  return KNOWN.find(([pattern]) => pattern.test(message))?.[1] ?? message;
}

/** Perche' «Rigenera» non e' riuscito, accanto al messaggio di prima: li' il pulsante e' «Rigenera», non «Riprova» (ADR 0089). */
export function keptReason(message: string): string {
  const text = claudeErrorText(message).replace("«Riprova»", "«Rigenera»").trim();
  return /[.!?]$/.test(text) ? text : text + ".";
}
