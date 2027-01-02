// Done setzt die KI (MCP) nur, wenn im Ticket alle DODs und Fragen abgehakt sind (t127).
// Archiv und das Anlegen direkt in Done bleiben beim Nutzer; Browser und Terminal bleiben frei.
// Braucht den BeatCut-Fork von Kandown ab 0.59.66: nur dort tragen die Sperr-Ereignisse
// die Felder `source` und `checklist`. Fehlt `checklist`, bleibt Done gesperrt.

const GRUND_ARCHIV = 'Archiv setzt nur der Nutzer im Browser.';
const GRUND_ANLEGEN = 'Neue Tickets legt die KI nicht in Done oder Archiv an.';

function ziel(event: { to?: string; source?: string }): string {
  return event.source === 'mcp' && typeof event.to === 'string' ? event.to.trim().toLowerCase() : '';
}

function pruefeVerschieben(event: any) {
  const nach = ziel(event);
  if (nach === 'archived') return { block: true, reason: GRUND_ARCHIV };
  if (nach !== 'done') return undefined;
  const liste = event.checklist;
  if (liste && liste.dods > 0 && liste.open === 0) return undefined;
  const stand = !liste ? 'Stand unbekannt' : liste.open === 0 ? 'das Ticket hat keine DODs' : `${liste.open} von ${liste.total} offen`;
  return { block: true, reason: `Nach Done darf die KI nur, wenn alle DODs und Fragen abgehakt sind (${stand}).` };
}

export default function (kd: any) {
  kd.contributeGate({
    id: 'nur-mensch-verschieben',
    on: 'task:beforeMove',
    handler: pruefeVerschieben,
  });
  kd.contributeGate({
    id: 'nur-mensch-anlegen',
    on: 'task:beforeCreate',
    handler: (event: any) => (['done', 'archived'].includes(ziel(event)) ? { block: true, reason: GRUND_ANLEGEN } : undefined),
  });
}
