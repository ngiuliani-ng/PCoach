// «Esci» dell'atleta: cio' che ha scritto e aspetta la rete uscendo si perde, quindi prima lo si chiede (ADR 0103).
import { useAuthStore } from "../stores/auth";
import { useOwnStore } from "../stores/own";
import { confirmDialog } from "./useConfirmDialog";
import { disablePush } from "./usePush";

export async function ownSignOut(): Promise<void> {
  const own = useOwnStore();
  if (own.hasWaiting() && !(await confirmDialog("Quello che hai scritto al coach non è ancora partito. Se esci si perde.", { confirmLabel: "Esci" }))) return;
  const auth = useAuthStore(), who = auth.session?.user.id;
  // Prima della sessione: serve per dirlo al server.
  await disablePush();
  await auth.signOut();
  own.forget(who);
}
