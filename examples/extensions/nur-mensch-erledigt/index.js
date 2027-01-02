const GRUND_ARCHIV = "Archiv setzt nur der Nutzer im Browser.";
const GRUND_ANLEGEN = "Neue Tickets legt die KI nicht in Done oder Archiv an.";
function ziel(event) {
  return event.source === "mcp" && typeof event.to === "string" ? event.to.trim().toLowerCase() : "";
}
function pruefeVerschieben(event) {
  const nach = ziel(event);
  if (nach === "archived") return { block: true, reason: GRUND_ARCHIV };
  if (nach !== "done") return void 0;
  const liste = event.checklist;
  if (liste && liste.dods > 0 && liste.open === 0) return void 0;
  const stand = !liste ? "Stand unbekannt" : liste.open === 0 ? "das Ticket hat keine DODs" : `${liste.open} von ${liste.total} offen`;
  return { block: true, reason: `Nach Done darf die KI nur, wenn alle DODs und Fragen abgehakt sind (${stand}).` };
}
function index_default(kd) {
  kd.contributeGate({
    id: "nur-mensch-verschieben",
    on: "task:beforeMove",
    handler: pruefeVerschieben
  });
  kd.contributeGate({
    id: "nur-mensch-anlegen",
    on: "task:beforeCreate",
    handler: (event) => ["done", "archived"].includes(ziel(event)) ? { block: true, reason: GRUND_ANLEGEN } : void 0
  });
}
export {
  index_default as default
};
