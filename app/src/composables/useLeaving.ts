// Uscita da una pagina con modifiche non salvate (ADR 0095): mentre PCoach chiede se salvarle la navigazione e' ferma a
// meta', e aprirne un'altra la annullerebbe o farebbe perdere il conto a «indietro». Chi deve aprire la parte da
// correggere aspetta qui.
let leaving = false;
let waiting: (() => void)[] = [];

export const startLeaving = (): void => { leaving = true; };

/** `stayed`: l'uscita non c'e' stata, e cio' che aspettava si fa adesso; uscendo non serve piu'. */
export function endLeaving(stayed: boolean): void {
  if (!leaving) return;
  const finish = () => {
    leaving = false;
    const list = waiting;
    waiting = [];
    if (stayed) list.forEach((run) => run());
  };
  if (!stayed) return finish();
  // Un «indietro» annullato: il router rimanda avanti il browser, che lo fa un attimo dopo.
  const done = () => { clearTimeout(timer); window.removeEventListener("popstate", done); finish(); };
  const timer = setTimeout(done, 300);
  window.addEventListener("popstate", done);
}

export function afterLeaving(run: () => void): void {
  if (leaving) waiting.push(run);
  else run();
}
