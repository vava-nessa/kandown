/**
 * @file Lauf (building block 6 of `kandown ki`, t107): one run of Claude Code
 * @description Starts or resumes the session of a ticket (`-p`, stream-json),
 * with the board's MCP server pointed at this board and the permission mode
 * of the script (Q.3). While it runs it
 *  - counts the € of every answer once (all four token kinds at the price of
 *    its model, t121) and ends the run at twice the limit (Q.3 A: the session
 *    stays and can be resumed),
 *  - reports the usage-limit pause Claude Code waits through itself
 *    (`api_retry` with CLAUDE_CODE_RETRY_WATCHDOG) and the end of that pause,
 *  - reports that Claude Code cannot reach the API server, and the first
 *    answer after that (t218),
 *  - notices when Claude Code chose its own session id.
 * At the end it says how the run ended (exit code, error, usage limit with
 * time). It writes nothing into tickets; the PID of a live run is kept in a
 * file outside the repos (RunRegistry), so a crash is noticed later.
 *
 * @exports findClaudeBin, buildPrompt, parseLimitReset, isLimitText, writeMcpConfig, RunRegistry, PidFile, RunRequest, RunEvents, RunResult, startRun
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { FALLBACK_EUR_PER_USD } from '../../../lib/ki-limit.js';
import { costAt, priceOrHighest } from '../../../lib/pricing.js';
import { messageText, progressLine, type ProgressLine } from './progress.js';
import { messageUsage } from './session-log.js';
import type { RunEnd } from './states.js';
import { isKandownCheckout } from './test-board.js';
import { PERMISSION_MODE, type KiDeps, type KiFolder, type KiMode, type SpawnedRun } from './types.js';

function versionOf(text: string): number[] {
  return (text.match(/(\d+(?:\.\d+)+)/)?.[1] ?? '0').split('.').map(Number);
}

function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/**
 * Where Claude Code is. Several may be installed (the command `claude`, its
 * usual install folders, the program inside the VS Code extension, whose
 * folder name changes with every update); the newest version is taken, an
 * older one may not know the mode the script starts it with (t107 DOD 3,
 * 18.12.2026: 2.1.114 from ~/.local/bin ran in "default" instead of "auto").
 * `onPath` is the PATH lookup (`which claude`), `versionOf` asks a program for
 * its version (`claude --version`). Null when none exists.
 */
export function findClaudeBin(
  onPath: string | null,
  home = homedir(),
  askVersion: (bin: string) => string = () => '',
): string | null {
  const candidates: string[] = [];
  if (onPath) candidates.push(onPath);
  for (const candidate of [join(home, '.local', 'bin', 'claude'), join(home, '.claude', 'local', 'claude')]) {
    if (existsSync(candidate)) candidates.push(candidate);
  }
  const extensions = join(home, '.vscode', 'extensions');
  if (existsSync(extensions)) {
    const folders = readdirSync(extensions)
      .filter(f => f.startsWith('anthropic.claude-code-'))
      .sort((a, b) => compareVersions(versionOf(b), versionOf(a)));
    for (const folder of folders) {
      const bin = join(extensions, folder, 'resources', 'native-binary', 'claude');
      if (existsSync(bin)) { candidates.push(bin); break; }
    }
  }
  const unique = [...new Set(candidates)];
  if (unique.length <= 1) return unique[0] ?? null;
  // 📖 Stable: on equal versions the earlier candidate (PATH first) wins.
  const versions = new Map(unique.map(bin => [bin, versionOf(askVersion(bin))]));
  return unique.reduce((best, bin) => compareVersions(versions.get(bin)!, versions.get(best)!) > 0 ? bin : best);
}

/**
 * 📖 t158: which tests a ticket runs and when a green result still counts. All tests run once a day on the
 * main branch (fulltest.ts), so a ticket does not repeat the slow ones. The same rules stand in the
 * CLAUDE.md of the project; a run in the fork does not load it.
 */
function testLines(): string[] {
  return [
    'Welche Tests wann (gilt überall, wo unten „testen“ steht):',
    '- Vor dem Zusammenführen: alle schnellen Tests, dazu von den langsamen Bedien-Tests (ein Programm klickt die App durch) nur die, die zum Ticket passen, einmal. Nach dem Zusammenführen auf dem Hauptzweig nur die schnellen Tests. Alle Bedien-Tests laufen täglich im Skript.',
    '- Kein Test zweimal für denselben Stand: War ein Test für genau diesen Stand schon grün, auch in einem früheren Lauf, gilt das Ergebnis weiter. Vor jedem Testen vergleichen: „git diff --quiet <grüner Commit> <neuer Commit>“ endet mit 0 = gleicher Stand, nicht noch einmal testen. In dem Repo, in dem das Board liegt, zählen tasks und .kandown nicht mit (anhängen: -- . \':!tasks\' \':!.kandown\'). Jede andere Abweichung: testen. Fehlte beim grünen Lauf ein Test, läuft nur dieser nach. Rote dürfen wiederholt werden.',
    '- Nur committete Stände testen, sonst ist der Vergleich wertlos. Im Kommentar an Ticket und PR stehen Commit, Uhrzeit und welche Tests liefen; bei einem übernommenen Ergebnis z. B. „nicht wiederholt, gleicher Stand wie der grüne Lauf von 22:02“.',
    '- Test rot: einmal einzeln wiederholen. Bleibt er rot, prüfe, ob er vom Ticket kommt (derselbe Test auf dem Hauptzweig ohne das Ticket). Kommt er vom Ticket: hier beheben. Sonst mit list_tasks nach einem offenen Ticket suchen, dessen Titel mit „Test rot:“ beginnt und das diesen Test nennt; gibt es keins, mit create_task eins in „In Progress“ anlegen (Titel „Test rot: <Testname>“, Category BUG, Element des betroffenen Repos, Meldung, mögliche Verursacher, ein DOD). Das eigene Ticket mit add_dependencies davon abhängig machen, Kommentar, nach „Todo“.',
    '- Keine Endlosschleife: Beginnt der Titel des eigenen Tickets mit „Test rot:“, legst du nie ein weiteres Fehler-Ticket an. Gelingt die Behebung nicht: Kommentar, nach „Todo“.',
  ];
}

/**
 * 📖 t127: the steps of the merge, as the user wrote them in the ticket. Account and token: CLAUDE.md of the project.
 * t132: the same steps end a run from In Progress when everything is checked; only the first lines differ.
 * t150: or a run from Review that first settles the AI's own open DODs and questions.
 */
function mergeLines(folders: KiFolder[], projectRoot = '', from: 'complete' | 'openItems' | 'working' = 'complete'): string[] {
  const mains = folders.map(f => `${f.key}: ${f.mainBranch}`).join('; ');
  const start = from === 'openItems'
    ? [
        'Das Ticket liegt in „Review“. Erledige in diesem Lauf alle offenen Fragen und DODs, die nicht „human“ gehören. Baue nichts Neues. Offene Fragen und DODs von „human“ rührst du nicht an.',
        '- DOD: prüfe ihn, schreib den Beleg (Test, VM, Foto) mit add_comment an den DOD (subtask) und hake ihn mit check_subtask ab.',
        '- Frage: entscheide sie nach dem, was im Ticket steht, beantworte sie mit answer_question und begründe das kurz im Kommentar am Ticket.',
        'Ist danach noch etwas von „human“ offen (auch etwas, das du übergeben hast): nicht zusammenführen, Zweig pushen, fehlt der PR, ihn erstellen, Ergebnis mit add_comment ans Ticket und das Ticket in „Review“ lassen.',
        'Hat das Ticket keinen einzigen DOD: nicht zusammenführen, Kommentar mit add_comment, Ticket nach „Todo“.',
        `Sonst lies das Ticket mit get_task neu. Sind alle DODs abgehakt und alle Fragen beantwortet (done), führe es in diesem Lauf zusammen, ohne Rückfrage und ohne Approve (Hauptzweige: ${mains}):`,
      ]
    : from === 'working'
    ? [
        'Ist die Arbeit fertig, committet und getestet, lies das Ticket mit get_task neu und prüfe die Bedingungen für „Done“: mindestens ein DOD, alle DODs abgehakt (deine mit Beleg, die mit „assignee: human“ nur vom Nutzer) und alle Fragen beantwortet (done).',
        'Fehlt eine Bedingung (z. B. ein DOD des Nutzers offen, eine Frage offen, kein DOD): nicht zusammenführen, pushen, PR erstellen, Ticket nach „Review“.',
        `Sind alle erfüllt: nicht nach „Review“ schieben, sondern in diesem Lauf direkt zusammenführen, ohne Rückfrage und ohne Approve (Hauptzweige: ${mains}):`,
      ]
    : [`Das Ticket liegt in „Review“, alle DODs und Fragen sind abgehakt. Führe es jetzt fertig zusammen, ohne Rückfrage und ohne Approve (Hauptzweige: ${mains}). Baue nichts Neues.`];
  return [
    ...start,
    '1. Je Repo: Hauptzweig von GitHub holen (git fetch; das richtige Repo ist der Upstream des Hauptzweigs). Probe-Zusammenschluss im Ticket-Zweig (Hauptzweig hineinführen, Konflikte lösen, committen), dann testen. Hat ein Repo keine Änderungen für das Ticket, überspringe es.',
    '2. Nur wenn alles grün ist: Ticket-Zweig pushen (nie erzwingen), fehlt der PR, ihn erstellen, dann den PR über die GitHub-Schnittstelle zusammenführen. Bei mehreren Repos erst zusammenführen, wenn die Probe in allen grün ist. Direkt vor dem Zusammenführen den Hauptzweig noch einmal holen: Ist er seit der Probe weitergegangen (ein anderer Lauf hat zusammengeführt), Schritt 1 wiederholen.',
    // 📖 t137: ticket branches carry no build output and no version number; the main branch gets both here.
    'Nur für Repos mit scripts/generated-files.mjs (Kandown-Fork): Ticket-Zweige enthalten keine erzeugten Dateien und keine neue Versionsnummer. Bringt der Ticket-Zweig noch welche mit oder gibt es dort Konflikte: „node scripts/generated-files.mjs take <Hauptzweig auf GitHub>“ im Ticket-Zweig. Nach dem Zusammenführen des PR, als Teil von Schritt 3, im Ticket-Ordner: git fetch, „git checkout --detach <Hauptzweig auf GitHub>“, „node scripts/generated-files.mjs release“ (zählt die Version hoch, baut und merkt die erzeugten Dateien vor), committen (z. B. „0.59.81: t137“), testen und mit „git push <Remote> HEAD:<Hauptzweig>“ direkt auf den Hauptzweig pushen, nie erzwingen (einzige Ausnahme von „nie auf dem Hauptzweig“). Lehnt GitHub ab, weil der Hauptzweig weiter ist: den eigenen Commit verwerfen und ab git fetch wiederholen. Zum Schluss „git checkout <Ticket-Zweig>“.',
    '3. Hauptzweig erneut holen (git fetch). Ist er derselbe Stand, der gerade grün war: nicht noch einmal testen, sonst die schnellen Tests. Den lokalen Hauptzweig im Projektordner ziehst du mit „git merge --ff-only“ nach, wo die Sandbox es erlaubt (Ausnahme von der Ordner-Regel); sonst macht es das Skript nach deinem Lauf. Im Kandown-Fork danach dort auch „vite build“.',
    '4. Testergebnis als Kommentar in den PR und mit add_comment ins Ticket, dann das Ticket nach „Done“ schieben.',
    'Test rot (nach den Regeln oben) oder Konflikt nicht lösbar: nicht zusammenführen, Kommentar mit add_comment, Ticket nach „Todo“. Wird erst der Hauptzweig nach dem Zusammenführen rot: ebenso Kommentar und „Todo“, nicht „Done“.',
    `Alle Commits, Pushes und Aufrufe mit dem KI-Konto (Zugang: ${projectRoot}/CLAUDE.md, Abschnitt „GitHub aus der Sandbox“). Den Token nie ausgeben und nie in Befehlszeilen, Adressen oder Kommentare schreiben. Ticket-Dateien änderst du nur über die MCP-Werkzeuge.`,
  ];
}

/**
 * 📖 t99 Q.19 A: how the AI works on a ticket, the same for every repo. A run in the fork does not load the
 * project's CLAUDE.md, so the rules travel with the prompt; this is the one place where the script keeps them.
 */
function ruleLines(working: boolean, projectRoot = '', sameRun = false): string[] {
  const account = projectRoot ? ` (Zugang: ${projectRoot}/CLAUDE.md, Abschnitt „GitHub aus der Sandbox“)` : '';
  return [
    'Regeln für die Arbeit am Ticket:',
    // 📖 t132: a run that may merge itself is not told to stop at Review; mergeLines says what happens when everything is checked.
    sameRun
      ? '- Ticket-Dateien änderst du nur über die MCP-Werkzeuge. Am Ende schiebst du das Ticket selbst weiter: Rückfragen → „Todo“.'
      : '- Ticket-Dateien änderst du nur über die MCP-Werkzeuge. Am Ende schiebst du das Ticket selbst weiter: Rückfragen → „Todo“, fertig → „Review“.',
    '- Nur bauen, was gewünscht ist. Ist etwas mehrdeutig oder hältst du Zusätzliches für sinnvoll: vorher im Ticket fragen, nicht im Chat und nicht im Klickdialog.',
    '- Vor dem Fragen die ganze Umsetzung durchdenken und alle Fragen, die unabhängig voneinander beantwortbar sind, auf einmal stellen. Fragen, die von einer Antwort abhängen, kommen in der nächsten Runde.',
    '- Jede Frage mit add_question, auf Deutsch: Optionen als Liste „options“ (eine eigene Antwort „Other“ gibt es immer), ein konkretes Beispiel aus dem Ticket, Fachbegriffe erklärt. Bilder zuerst mit add_attachment anhängen und dann in der Frage nennen.',
    '- Taucht eine Frage erst mitten im Bauen auf: den unstrittigen Teil fertig bauen und testen, dann fragen.',
    '- Hat der Nutzer eine Option gewählt, ist die Frage beantwortet (done). Reicht dir die Antwort nicht, stell mit add_question und follow_up_to eine Folgefrage (zu Q.2 wird das Q.2.1). Fragen änderst du nicht mehr.',
    '- Lies auch die Kommentare am Ticket und an jedem DOD: Der neueste Kommentar des Nutzers („Human“) an einem offenen DOD sagt, was dort noch fehlt.',
    '- Bemerkte Abhängigkeiten zu anderen Tickets sofort mit add_dependencies eintragen.',
    ...(working
      ? [`- Git nur auf dem Ticket-Zweig, nie auf dem Hauptzweig. Vor „Review“ mit dem KI-Konto committen, pushen und den PR erstellen${account}. Den Token nie ausgeben und nie in Befehlszeilen, Adressen oder Kommentare schreiben. Zusammengeführt wird in einem eigenen Lauf, sobald alle DODs abgehakt und alle Fragen beantwortet sind.`]
      : []),
    ...(working
      ? ['- Hat das Repo scripts/generated-files.mjs (Kandown-Fork): Auf dem Ticket-Zweig nur echten Code committen, keine erzeugten Dateien (Liste: .githooks/generated-files) und keine neue Versionsnummer in package.json oder package-lock.json; beides entsteht beim Zusammenführen auf dem Hauptzweig. Bauen zum Testen ist erlaubt, der Commit-Hook lässt die Dateien weg. Vor dem PR mit „git diff --name-only <Hauptzweig>...HEAD“ prüfen.']
      : []),
    '- Vor dem Weiterschieben das Ergebnis mit add_comment als Kommentar ans Ticket: kurz und nur, was in diesem Lauf neu ist (was geändert, wie getestet, was ungeprüft ist), nichts aus früheren Kommentaren wiederholen. Was nur einen DOD betrifft, als Kommentar an diesen DOD (subtask). Im Chat nur eine Zeile, z. B. „t99: 4 Rückfragen, nach Todo geschoben“.',
  ];
}

/**
 * 📖 t149: the assignee of a DOD says whose it is; it replaces the marks in the text of t133. Tickets written before
 * that still carry "HUMAN:" or "[Human]" without an assignee, so the AI keeps leaving those to the user.
 */
function dodOwnerLines(): string[] {
  return [
    'Zuständigkeit der DODs (gilt vor älteren Regeln in CLAUDE.md): Es zählt das Feld „assignee“ am DOD. Wem der DOD gehört, der entscheidet mit dem Häkchen, ob er gut ist.',
    '- „human“: macht, prüft oder bestätigt der Nutzer. Solche DODs hakst du nie ab.',
    '- „ki“ oder kein assignee: machst du selbst: umsetzen, prüfen und mit Beleg (Test, VM, Foto) abhaken.',
    '- Ältere DODs ohne assignee, die im Text mit „Human“ gekennzeichnet sind („HUMAN:“, „[Human]“), gehören weiter dem Nutzer.',
    // 📖 t150 Q.1 A: without this rule the AI's unproven DOD would keep the ticket in Review, one run after the other.
    '- Kannst du einen deiner DODs nicht belegen, hake ihn nicht ab. Kann ihn nur der Nutzer testen: Übergib ihn mit update_task (edits): direkt unter die Zeile des DOD die Zeile „  [ASSIGNEE] human“ setzen (steht dort „  [ASSIGNEE] ki“, diese ersetzen), dann mit add_comment an diesem DOD (subtask) schreiben, was genau zu prüfen ist. Fehlt noch etwas am Code: Kommentar mit add_comment, Ticket nach „Todo“.',
    '- Muss etwas getestet werden, das du nicht testen kannst, sondern nur ein Mensch: Lege dafür mit add_subtask einen DOD mit assignee „human“ an und schreib hinein, was genau zu prüfen ist. Hake nichts ab, was du nicht geprüft hast.',
  ];
}

/**
 * 📖 t143: the Backlog check, one run per new ticket. It only looks and asks; the user decides,
 * and a later run from In Progress carries the answers out (splitLines).
 */
function backlogCheckLines(id: string): string[] {
  return [
    `Backlog-Prüfung: Prüfe nur, ob ${id} so eingeplant werden kann. Baue nichts, ändere keinen Code und keine Ordner, committe nichts.`,
    '1. Hol dir mit list_tasks alle Tickets (auch „Done“) und vergleiche Titel, Category und Element. Lies mit get_task nur die Tickets ganz, die verwandt sein könnten.',
    '2. Suche:',
    '- Dubletten: Ein anderes Ticket will dasselbe. Ein Ticket in „Done“, das von diesem hier abhängt (depends_on), wurde aufgetrennt oder zusammengefasst und ist keine Dublette.',
    '- Teilüberlappungen: Ein Teil dieses Tickets steht auch in einem anderen.',
    '- Abhängigkeiten: Dieses Ticket kann erst nach einem anderen fertig werden, oder ein anderes erst nach diesem.',
    '- Zu groß: Das Ticket enthält mehrere Wünsche, die unabhängig voneinander gebaut werden können.',
    '- Unklarheiten im Ticket, die vor dem Einplanen geklärt werden müssen.',
    '3. Eindeutige Abhängigkeiten trägst du sofort mit add_dependencies ein. Artverwandte Tickets ohne Handlungsbedarf nennst du nur im Kommentar. Schlägst du vor, dieses Ticket aufzutrennen, zusammenzufassen oder zu löschen, trag bei ihm selbst noch keine Abhängigkeit ein (sie würde später „Done“ sperren), sondern nenn sie in der Frage.',
    '4. Alles andere schlägst du als Frage vor, auch wenn es dir klar erscheint: Zusammenfassen, Löschen, Auftrennen oder so lassen entscheidet der Nutzer. Du fasst nichts zusammen, trennst nichts auf, löschst nichts und änderst keine anderen Tickets (außer Abhängigkeiten).',
    '- Jede Frage mit add_question in diesem Ticket, auf Deutsch, alle auf einmal: Optionen als Liste „options“ mit Ticketnummern und einem konkreten Beispiel aus dem Ticket, Fachbegriffe erklärt. Beim Auftrennen steht in der Option, welcher Teil in welches neue Ticket kommt.',
    '- Schreib in die Frage: Nach der Antwort schiebt der Nutzer das Ticket nach „In Progress“, dort setzt die KI die Antwort um.',
    '- Steht eine Frage schon im Ticket, stell sie nicht noch einmal. Reicht dir eine Antwort nicht, stell mit add_question und follow_up_to eine Folgefrage.',
    '5. Schreib das Ergebnis kurz mit add_comment ans Ticket, z. B. „Geprüft: keine Dublette, verwandt mit t54“.',
    '6. Hast du Fragen gestellt, schieb das Ticket nach „Todo“. Sonst lass es im Backlog. Den Assignee setzt das Skript.',
    'Ticket-Dateien änderst du nur über die MCP-Werkzeuge. Im Chat nur eine Zeile, z. B. „t139: geprüft, keine Dublette“.',
  ];
}

/**
 * 📖 t143 Q.5: answers to a Backlog check are carried out from In Progress. The dependencies on the new
 * tickets come after the move: the gate for Done refuses a ticket with unfinished dependencies.
 */
function splitLines(id: string): string[] {
  return [
    `${id} kommt aus der Backlog-Prüfung. Lies zuerst die Antworten auf ihre Fragen. Will der Nutzer das Ticket auftrennen, zusammenfassen oder löschen, gilt nur dieser Abschnitt: nichts bauen, nichts committen, kein PR, kein Zusammenführen von Zweigen. Sonst arbeite nach den Regeln darunter ganz normal am Ticket.`,
    '1. Auftrennen: Für jeden Teil mit create_task ein neues Ticket im Backlog (Titel, Beschreibung im Wortlaut des Nutzers, Category, Element, die DODs und offenen Fragen dieses Teils; DODs des Nutzers wieder mit assignee „human“, wichtige Kommentare als Text). Passende Bilder mit add_attachment auch dort anhängen. Nichts vom alten Ticket darf verloren gehen. Die neuen Tickets hängen nicht vom alten ab.',
    '   Zusammenfassen: Den Inhalt, der im anderen Ticket fehlt, dort mit update_task ergänzen. Löschen: Es gibt nichts zu übertragen; ins Archiv verschiebt nur der Nutzer, das Ticket geht nach „Done“.',
    `2. Hängen andere Tickets von ${id} ab, trag dort mit add_dependencies die Tickets ein, in denen der nötige Teil jetzt steht. Abhängigkeiten, die in ${id} oder in den Fragen genannt sind, trägst du ebenso in die neuen Tickets ein, die sie brauchen.`,
    `3. In ${id}: Offene DODs, die jetzt in anderen Tickets stehen, mit update_task entfernen (nie abhaken); Fragen und DODs mit Kommentaren lassen sich nicht entfernen. Einen DOD mit add_subtask anlegen, z. B. „In t145 und t146 aufgetrennt“, prüfen, dass die Tickets vollständig sind, und ihn abhaken. Ergebnis mit add_comment ans Ticket.`,
    `4. ${id} mit move_task nach „Done“ schieben. Erst danach mit add_dependencies in ${id} die neuen Tickets (oder das zusammengefasste) eintragen; vorher lehnt die Sperre das Verschieben ab. Lehnt sie es aus einem anderen Grund ab (z. B. eine offene Frage): Kommentar mit dem Grund und Ticket nach „Todo“.`,
  ];
}

export function buildPrompt(input: {
  id: string;
  column: string;
  instructions?: string;
  resume: boolean;
  folders: KiFolder[];
  /** Further lines from other blocks (the VM, t107 Q.32 A), passed on by the control block. */
  extra?: string[];
  /** t127: ticket in Review; the run merges it when everything is checked at its end. */
  merge?: boolean;
  /** t150: with `merge`: DODs or questions that are not the user's are still open, the run settles them first. */
  openItems?: boolean;
  /** t132: run from In Progress that merges by itself when everything is checked at its end. */
  mergeWhenComplete?: boolean;
  /** t143: ticket in the Backlog; the run only checks it. */
  backlogCheck?: boolean;
  /** t143: working run on a ticket the Backlog check has seen; its answers may ask for a split or a merge of tickets. */
  afterBacklogCheck?: boolean;
  /** Project folder with the CLAUDE.md that names the AI's GitHub account (a run in the fork does not load it). */
  projectRoot?: string;
}): string {
  const lines: string[] = [];
  lines.push(input.resume
    ? `Weiter mit Ticket ${input.id} im Kandown-Board (MCP-Server „kandown“). Lies das Ticket zuerst mit get_task neu: Neue Antworten stehen im Feld „answer“ der Fragen.`
    : `Du arbeitest an Ticket ${input.id} im Kandown-Board (MCP-Server „kandown“). Lies das Ticket zuerst mit get_task; Antworten stehen im Feld „answer“ der Fragen.`);
  if (input.instructions?.trim()) {
    lines.push(`Arbeitsauftrag der Spalte „${input.column}“: ${input.instructions.trim()}`);
  }
  const reading = input.folders.filter(f => f.readOnly);
  if (reading.length) {
    lines.push(`Lese-Ordner auf dem Hauptzweig (nur lesen, nichts ändern; Änderungen dort werden vor dem nächsten Lauf verworfen): ${reading.map(f => `${f.path} (${f.mainBranch})`).join('; ')}.`);
  }
  const working = input.folders.filter(f => !f.readOnly);
  if (working.length) {
    lines.push(`Deine Ordner (nur dort arbeiten, nie im Projektordner des Nutzers): ${working.map(f => `${f.path} (Zweig ${input.id}, Hauptzweig ${f.mainBranch})`).join('; ')}.`);
    for (const f of input.folders.filter(f => f.conflict)) {
      lines.push(`Das Aktualisieren von ${f.path} auf ${f.mainBranch} (rebase) hat Konflikte. Löse sie zuerst.`);
    }
  }
  // 📖 t134: the user tries a Kandown change in the test board of the branch, so nothing unfinished goes to the main branch.
  for (const f of input.merge && !input.openItems ? [] : working.filter(f => isKandownCheckout(f.path))) {
    lines.push(`Der Nutzer probiert Änderungen an Kandown vor dem Zusammenführen selbst aus: Im Ticket unter „Anhänge und Links“ startet „Open test board“ (deutsch „Testboard öffnen“) den Stand von ${f.path} mit den Dummy-Tickets aus examples/test-board. Baue deshalb vor „Review“ dort zuletzt noch einmal vollständig (dist/ und bin/) und beschreibe DODs mit assignee „human“ so, dass sie sich im Testboard prüfen lassen, mit Nummer des Dummy-Tickets. Fehlt dafür ein passendes Dummy-Ticket, ergänze es in examples/test-board/tasks. Das Skript „kandown ki“ läuft im Testboard nicht.`);
  }
  for (const line of input.extra ?? []) lines.push(line);
  // 📖 t128: without this line the AI mostly leaves the description out and the terminal could only show the raw command.
  lines.push('Gib bei jedem Befehl (Bash) im Feld „description“ kurz auf Deutsch an, was er tut, z. B. „Logik-Tests ausführen“: Der Nutzer liest diese Zeile im Terminal mit.');
  if (input.merge) {
    if (input.openItems) lines.push(...dodOwnerLines());
    lines.push(...testLines());
    lines.push(...mergeLines(input.folders, input.projectRoot, input.openItems ? 'openItems' : 'complete'));
    return lines.join('\n');
  }
  if (input.backlogCheck) {
    lines.push(...backlogCheckLines(input.id));
    return lines.join('\n');
  }
  if (input.afterBacklogCheck) lines.push(...splitLines(input.id));
  lines.push(...dodOwnerLines());
  lines.push(...ruleLines(working.length > 0, input.projectRoot, input.mergeWhenComplete === true));
  if (working.length) lines.push(...testLines());
  if (input.mergeWhenComplete) lines.push(...mergeLines(input.folders, input.projectRoot, 'working'));
  return lines.join('\n');
}

/**
 * Reads the reset time from Claude Code's usage-limit text. Known forms:
 * "Claude AI usage limit reached|1797600000" (Unix seconds) and
 * "… limit reached ∙ resets 3pm" / "resets at 15:30". Null when no time is found.
 */
export function parseLimitReset(text: string, now: Date): Date | null {
  const epoch = text.match(/\|(\d{10})\b/);
  if (epoch) return new Date(Number(epoch[1]) * 1000);
  const m = text.match(/resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  const ampm = m[3]?.toLowerCase();
  if (ampm === 'pm' && hour < 12) hour += 12;
  if (ampm === 'am' && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return null;
  const at = new Date(now);
  at.setHours(hour, minute, 0, 0);
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
  return at;
}

export function isLimitText(text: string): boolean {
  return /usage limit|session limit|weekly limit|limit reached|hit your .*limit/i.test(text);
}

/** The board's MCP server for the run, pointed at this board (the worktree's own copy of tasks/ is not the board). */
export function writeMcpConfig(input: {
  projectRoot: string;
  kandownDir: string;
  stateDir: string;
  serverName: string;
  fileKey: string;
  /** Servers that take the place of the project's entry of the same name (the VM's go-between, t107 Q.32 A). */
  replace?: Record<string, Record<string, unknown>>;
  /** Servers of the project the run must not see (the further VMs, t215: only the go-between hands them out). */
  remove?: string[];
}): string {
  const source = join(input.projectRoot, '.mcp.json');
  let servers: Record<string, Record<string, unknown>> = {};
  if (existsSync(source)) {
    try { servers = (JSON.parse(readFileSync(source, 'utf8')).mcpServers ?? {}) as typeof servers; } catch { servers = {}; }
  }
  const existing = servers[input.serverName];
  if (existing && Array.isArray(existing.args)) {
    const args = (existing.args as unknown[]).map(String);
    const at = args.indexOf('--path');
    if (at >= 0) args.splice(at, 2);
    servers[input.serverName] = { ...existing, args: [...args, '--path', input.kandownDir] };
  } else {
    servers[input.serverName] = {
      command: process.execPath,
      args: [process.argv[1] ?? 'kandown', 'mcp', '--path', input.kandownDir],
      env: { KANDOWN_NO_UPDATE: '1' },
    };
  }
  for (const name of input.remove ?? []) delete servers[name];
  for (const [name, entry] of Object.entries(input.replace ?? {})) servers[name] = entry;
  mkdirSync(input.stateDir, { recursive: true });
  const file = join(input.stateDir, `mcp-${input.fileKey}.json`);
  writeFileSync(file, JSON.stringify({ mcpServers: servers }, null, 2));
  return file;
}

export interface PidFile {
  pid: number;
  ticket: string;
  sessionId: string;
  kandownDir: string;
  started: string;
}

/** PID files of live runs: `<stateDir>/<project>-<ticket>.json`. */
export class RunRegistry {
  constructor(readonly stateDir: string, readonly projectKey: string) {}

  private path(id: string): string {
    return join(this.stateDir, `${this.projectKey}-${id}.json`);
  }

  write(file: PidFile): void {
    mkdirSync(this.stateDir, { recursive: true });
    writeFileSync(this.path(file.ticket), JSON.stringify(file));
  }

  remove(id: string): void {
    rmSync(this.path(id), { force: true });
  }

  all(): PidFile[] {
    if (!existsSync(this.stateDir)) return [];
    const prefix = `${this.projectKey}-`;
    return readdirSync(this.stateDir)
      .filter(f => f.startsWith(prefix) && f.endsWith('.json') && !f.startsWith('mcp-'))
      .flatMap(f => {
        try {
          const parsed = JSON.parse(readFileSync(join(this.stateDir, f), 'utf8')) as PidFile;
          return typeof parsed.ticket === 'string' && typeof parsed.pid === 'number' ? [parsed] : [];
        } catch { return []; }
      });
  }
}

export interface RunRequest {
  ticket: string;
  prompt: string;
  mode: KiMode;
  resume: boolean;
  sessionId: string;
  folders: KiFolder[];
  /** Folder to run in when the ticket has no folder. */
  fallbackCwd: string;
  mcpConfig: string;
  /** € of the ticket before this run, and where the run is ended (t121 Q.3 A). */
  usedBefore: number;
  stopAt: number;
  eurPerUsd?: number;
  /** € of the whole ticket from the session logs; null when there is no log yet. */
  spentFromLog?(sessionId: string): number | null;
  /** t107 Q.36 A: model and effort the script insists on; without them the run ends with "error". */
  model: string;
  effort: string;
}

/**
 * 📖 t218: tries without any reply before the run counts as offline. The third comes about 2 seconds
 * after the first, so a short hiccup does not write into the ticket.
 */
const OFFLINE_ATTEMPTS = 3;

export interface RunEvents {
  /** Claude Code waits for the usage limit; reported again every 30 seconds. Whether it really goes on is checked in control.ts (t168). */
  onUsagePause?(sessionId: string, until: Date): Promise<void> | void;
  /** The first answer after such a pause. */
  onUsageResume?(sessionId: string): Promise<void> | void;
  /** t218: Claude Code cannot reach the API server and keeps trying; reported once per interruption. */
  onOffline?(sessionId: string): Promise<void> | void;
  /** t218: the first answer after that. */
  onOnline?(sessionId: string): Promise<void> | void;
  /** t168: a real answer of the model, so no usage limit holds the run. */
  onAnswer?(): void;
  /** t128: a message of the AI or one step, already without secrets. */
  onProgress?(line: ProgressLine): void;
}

export interface RunResult extends RunEnd {
  /** The session id Claude Code really used (it may choose its own). */
  sessionId: string;
  /** t107 Q.34: last assistant text of the run, for the ticket report when the AI stopped without moving. */
  lastAssistantText?: string;
}

export interface StartedRun {
  handle: SpawnedRun;
  end: Promise<RunResult>;
}

export function startRun(request: RunRequest, events: RunEvents, deps: Pick<KiDeps, 'spawnClaude' | 'now' | 'log'>): StartedRun {
  const expectedMode = PERMISSION_MODE[request.mode];
  const args = [
    '-p', request.prompt,
    '--output-format', 'stream-json',
    '--verbose',
    '--permission-mode', expectedMode,
    '--model', request.model,
    '--effort', request.effort,
    '--mcp-config', request.mcpConfig,
    ...(request.resume ? ['--resume', request.sessionId] : ['--session-id', request.sessionId]),
    ...request.folders.slice(1).flatMap(f => ['--add-dir', f.path]),
  ];
  const cwd = request.folders[0]?.path ?? request.fallbackCwd;
  mkdirSync(cwd, { recursive: true });

  let resultText = '';
  let resultError = false;
  let pauseNoted = false;
  let offline = false;
  let currentSession = request.sessionId;
  const pending: Promise<void>[] = [];
  // 📖 t121: € of this run, counted once per answer (the last report of an answer wins).
  const runEur = new Map<string, number>();
  let limitStop = false;
  let modeMismatch: { expected: string; actual: string } | null = null;
  let handle: SpawnedRun | null = null;
  let lastAssistantText = '';

  const onLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) return;
    let event: Record<string, unknown>;
    try { event = JSON.parse(trimmed) as Record<string, unknown>; } catch { return; }
    if (event.type === 'system' && event.subtype === 'init') {
      if (typeof event.session_id === 'string') currentSession = event.session_id;
      // 📖 t107 Q.35: the run ends at once when Claude Code did not take the mode the script asked for.
      const actual = typeof event.permissionMode === 'string' ? event.permissionMode
        : typeof event.permission_mode === 'string' ? event.permission_mode : null;
      if (actual && actual !== expectedMode && !modeMismatch) {
        modeMismatch = { expected: expectedMode, actual };
        deps.log(`${request.ticket}: Modus „${expectedMode}“ nicht übernommen (Claude Code meldet „${actual}“), Lauf wird beendet`);
        handle?.stop();
      }
    } else if (event.type === 'system' && event.subtype === 'api_retry') {
      // 📖 With CLAUDE_CODE_RETRY_WATCHDOG, Claude Code waits for the reset itself and reports it here.
      const limit = event.usage_limit as Record<string, unknown> | undefined;
      if (limit && typeof limit.resets_at === 'number') {
        pauseNoted = true;
        offline = false;
        const until = new Date(limit.resets_at * 1000);
        if (events.onUsagePause) pending.push(Promise.resolve(events.onUsagePause(currentSession, until)));
      } else if (event.error_status === null && typeof event.attempt === 'number' && event.attempt >= OFFLINE_ATTEMPTS && !offline) {
        // 📖 t218: no HTTP status = no server replied (no internet, DNS). A busy server (529, 500) has one and is not offline.
        offline = true;
        if (events.onOffline) pending.push(Promise.resolve(events.onOffline(currentSession)));
      }
    } else if (event.type === 'assistant') {
      // 📖 t168: Claude Code also prints its own error texts as an answer of the model "<synthetic>"; that is no sign of life.
      if ((event.message as Record<string, unknown> | undefined)?.model !== '<synthetic>') events.onAnswer?.();
      if (offline && (event.message as Record<string, unknown> | undefined)?.model !== '<synthetic>') {
        offline = false;
        // 📖 After a usage limit that was cut off too, onUsageResume below writes the same note.
        if (events.onOnline && !pauseNoted) pending.push(Promise.resolve(events.onOnline(currentSession)));
      }
      if (pauseNoted) {
        pauseNoted = false;
        if (events.onUsageResume) pending.push(Promise.resolve(events.onUsageResume(currentSession)));
      }
      const message = event.message as Record<string, unknown> | undefined;
      const usage = message?.usage as Record<string, unknown> | undefined;
      // 📖 t128: the AI's messages and a line per tool (progress.ts); t107 Q.34: last text for the ticket report.
      if (Array.isArray(message?.content)) {
        for (const block of message!.content as unknown[]) {
          const line = progressLine(block);
          if (line) {
            deps.log(`${request.ticket}${line.kind === 'message' ? ':' : ''} ${line.text}`, line.kind);
            events.onProgress?.(line);
          }
          lastAssistantText = messageText(block) || lastAssistantText;
        }
      }
      if (message && typeof message.id === 'string' && usage && typeof usage === 'object') {
        const model = typeof message.model === 'string' && message.model ? message.model : request.model;
        const usd = costAt(messageUsage(usage), priceOrHighest(model));
        runEur.set(message.id, usd * (request.eurPerUsd ?? FALLBACK_EUR_PER_USD));
        // 📖 The stream names the output of an answer before it is finished (2 instead of 331 tokens);
        // the session log has the final numbers and the subagents, so the higher amount counts.
        const fromStream = request.usedBefore + [...runEur.values()].reduce((a, b) => a + b, 0);
        const total = Math.max(fromStream, request.spentFromLog?.(currentSession) ?? 0);
        if (!limitStop && total >= request.stopAt) {
          limitStop = true;
          deps.log(`${request.ticket}: ${total.toFixed(2)} €, doppelte Grenze (${request.stopAt.toFixed(2)} €) erreicht, Lauf wird beendet`);
          handle?.stop();
        }
      }
    } else if (event.type === 'result') {
      resultError = event.is_error === true;
      resultText = typeof event.result === 'string' ? event.result : '';
    }
  };

  const env = { ...process.env, CLAUDE_CODE_RETRY_WATCHDOG: '1' };
  handle = deps.spawnClaude(args, cwd, env, onLine);
  if (limitStop) handle.stop();
  const started = handle;
  const end = (async (): Promise<RunResult> => {
    const code = await started.done;
    await Promise.all(pending);
    const failed = resultError || code !== 0;
    const usageLimit = failed && isLimitText(resultText)
      ? { until: parseLimitReset(resultText, deps.now()) }
      : null;
    const result: RunResult = { code, resultError, usageLimit, limitStop, sessionId: currentSession };
    if (modeMismatch) result.modeMismatch = modeMismatch;
    if (lastAssistantText) result.lastAssistantText = lastAssistantText;
    return result;
  })();
  return { handle: started, end };
}
