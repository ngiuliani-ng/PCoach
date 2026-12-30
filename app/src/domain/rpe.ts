// Scala dell'RPE (ADR 0087): i numeri e le parole di Garmin, dove l'atleta vota, piu' che cosa si sente a ogni
// livello. Una sola scala per il cursore del coach e per il messaggio da mandare all'atleta.

interface RpeLevel { from: number; to: number; label: string; feel: string }

export const RPE_SCALE: RpeLevel[] = [
  { from: 1, to: 1, label: "Molto leggero", feel: "quasi non ti sei allenato" },
  { from: 2, to: 2, label: "Leggero", feel: "parlavi senza problemi, potevi continuare a lungo" },
  { from: 3, to: 3, label: "Moderato", feel: "parlavi a frasi intere, ma il respiro si sentiva" },
  { from: 4, to: 4, label: "Abbastanza duro", feel: "solo frasi brevi" },
  { from: 5, to: 6, label: "Difficile", feel: "poche parole alla volta, dovevi concentrarti" },
  { from: 7, to: 8, label: "Molto difficile", feel: "una parola alla volta, volevi che finisse" },
  { from: 9, to: 9, label: "Estremamente duro", feel: "ti restava pochissimo" },
  { from: 10, to: 10, label: "Massimo", feel: "non potevi dare di più" }
];

const level = (rpe: number) => RPE_SCALE.find((l) => rpe >= l.from && rpe <= l.to);

/** La parola di Garmin per un valore: «Difficile» per 5 e 6. Vuota fuori scala. */
export const rpeLabel = (rpe: number): string => level(rpe)?.label ?? "";

/** Che cosa si sente a quel valore, con le parole del messaggio all'atleta. */
export const rpeFeel = (rpe: number): string => level(rpe)?.feel ?? "";

/**
 * Messaggio che spiega all'atleta come votare su Garmin. Testo semplice: si incolla in qualunque chat. Il voto va
 * messo sull'orologio: Intervals.icu riceve solo il file originale, non le modifiche fatte in Garmin Connect.
 */
export const RPE_ATHLETE_MESSAGE = [
  "Vota sull'orologio appena finisci, prima di salvare l'attività: se lo fai dopo, nell'app Garmin Connect, a me non arriva.",
  "Se te ne dimentichi o vuoi correggerlo, cambialo su Intervals.icu oppure scrivimi il numero.",
  "",
  "Garmin ti fa due domande diverse.",
  "",
  "COME TI SEI SENTITO?",
  "È come stavi tu: «Forte» vuol dire che stavi bene, non che hai faticato.",
  "",
  "SFORZO PERCEPITO",
  "È quanto è stato duro l'allenamento. Scegli così:",
  ...RPE_SCALE.map((l) => `${l.from === l.to ? l.from : `${l.from}-${l.to}`} ${l.label}: ${l.feel}`),
  "",
  "Non lasciare 0: per me vuol dire che il voto manca.",
  "Vota l'allenamento intero: se le ripetute erano dure, riscaldamento e recuperi non abbassano il voto.",
  "Le due risposte possono essere diverse: puoi sentirti «Forte» e aver fatto un allenamento da 8.",
  "Non c'è un voto giusto: metti quello che hai sentito, non quello che pensi mi aspetti."
].join("\n");
