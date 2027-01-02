/**
 * @file Project link of a ticket (t124)
 * @description What the daemon tells the browser about a project file that the
 * ticket can open, and which program the link names. Shared by the daemon
 * (src/cli/lib/ki/workspace.ts) and the Attachments section.
 *
 * @functions
 *  → opensInXcode — does the file belong to Xcode ("Open in Xcode")
 * @exports ProjectLink, opensInXcode
 */

export interface ProjectLink {
  /** Repo key from .kandown/ki.json. */
  key: string;
  /** File name of the project, e.g. App.xcodeproj. */
  name: string;
  /** t134: starts the board of the ticket's branch with dummy tickets instead of opening a file. */
  testBoard?: true;
}

export function opensInXcode(name: string): boolean {
  return /\.(xcodeproj|xcworkspace)$/i.test(name);
}
