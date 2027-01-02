#!/usr/bin/env node
import { createRequire as __createRequire } from 'node:module';
if (typeof globalThis.require === 'undefined') {
  globalThis.require = __createRequire(import.meta.url);
}
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/lib/version.ts
var KANDOWN_VERSION;
var init_version = __esm({
  "src/lib/version.ts"() {
    "use strict";
    KANDOWN_VERSION = "0.59.107";
  }
});

// src/cli/lib/updater.ts
import { existsSync, readFileSync, writeFileSync, unlinkSync, statSync, mkdirSync } from "fs";
import { join, resolve } from "path";
import { spawn, execSync } from "child_process";
import { homedir } from "os";
import { fileURLToPath } from "url";
import { dirname } from "path";
function getPackageRoot() {
  try {
    const currentFile = fileURLToPath(import.meta.url);
    if (currentFile.includes("/bin/")) {
      return resolve(dirname(currentFile), "..");
    }
    return resolve(dirname(currentFile), "../../..");
  } catch {
    return process.cwd();
  }
}
function getInstalledVersion() {
  try {
    const pkgPath = join(PKG_ROOT, "package.json");
    if (!existsSync(pkgPath)) return null;
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    return typeof pkg.version === "string" && pkg.version ? pkg.version : null;
  } catch {
    return null;
  }
}
function getCurrentVersion() {
  if (KANDOWN_VERSION && KANDOWN_VERSION !== "0.0.0-dev") {
    return KANDOWN_VERSION;
  }
  try {
    const pkgPath = resolve(import.meta.url ? new URL("../../..", import.meta.url).pathname : process.cwd(), "package.json");
    if (existsSync(pkgPath)) {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      if (pkg.version) return pkg.version;
    }
  } catch {
  }
  return KANDOWN_VERSION || "0.32.1";
}
function semverGt(a, b) {
  const parse = (v) => {
    const [core, ...pre] = String(v).replace(/^v/, "").split("-");
    return { nums: core.split(".").map((n2) => Number(n2) || 0), pre: pre.length > 0 };
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    if ((pa.nums[i] || 0) > (pb.nums[i] || 0)) return 1;
    if ((pa.nums[i] || 0) < (pb.nums[i] || 0)) return -1;
  }
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && !pb.pre) return -1;
  return 0;
}
function resolveKandownBin() {
  try {
    const whichBin = String(execSync("which kandown 2>/dev/null || command -v kandown 2>/dev/null", {
      timeout: 3e3,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"]
    })).trim();
    if (whichBin && existsSync(whichBin)) return whichBin;
  } catch {
  }
  const localBin = join(homedir(), ".local", "bin", "kandown");
  if (existsSync(localBin)) return localBin;
  try {
    const npmBin = String(execSync("npm config get prefix 2>/dev/null", {
      timeout: 3e3,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"]
    })).trim();
    if (existsSync(join(npmBin, "bin", "kandown"))) return join(npmBin, "bin", "kandown");
    if (existsSync(join(npmBin, "kandown"))) return join(npmBin, "kandown");
  } catch {
  }
  try {
    const pnpmBin = String(execSync("pnpm config get prefix 2>/dev/null", {
      timeout: 3e3,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"]
    })).trim();
    if (existsSync(join(pnpmBin, "bin", "kandown"))) return join(pnpmBin, "bin", "kandown");
    if (existsSync(join(pnpmBin, "kandown"))) return join(pnpmBin, "kandown");
  } catch {
  }
  return null;
}
async function readInstalledKandownVersion(targetVersion) {
  const localVersion = getCurrentVersion();
  const bin = resolveKandownBin();
  if (!bin) return localVersion;
  return await new Promise((resolveVersion) => {
    const child = spawn(bin, ["--version"], {
      timeout: 5e3,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, KANDOWN_NO_UPDATE: "1" },
      detached: false
    });
    let stdout = "";
    child.stdout.on("data", (d) => {
      stdout += d;
    });
    child.stderr.on("data", () => {
    });
    child.on("error", () => resolveVersion(localVersion));
    child.on("close", (code) => {
      if (code !== 0) return resolveVersion(localVersion);
      const match = stdout.trim().match(/v?(\d+\.\d+\.\d+(?:-[\w.-]+)?)/);
      resolveVersion(match ? match[1] : localVersion);
    });
  });
}
function updateCheckedRecently() {
  try {
    if (!existsSync(UPDATE_CHECK_CACHE)) return false;
    const raw = JSON.parse(readFileSync(UPDATE_CHECK_CACHE, "utf8"));
    return Number.isFinite(raw?.lastCheck) && Date.now() - raw.lastCheck < UPDATE_CHECK_INTERVAL_MS;
  } catch {
    return false;
  }
}
function rememberUpdateCheck() {
  try {
    if (!existsSync(CACHE_DIR)) mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(UPDATE_CHECK_CACHE, JSON.stringify({ lastCheck: Date.now(), version: getCurrentVersion() }), "utf8");
  } catch {
  }
}
function requestedSemver(packageSpec) {
  const match = packageSpec.match(/@(\d+\.\d+\.\d+(?:-[\w.-]+)?)$/);
  return match ? match[1] : null;
}
async function performGlobalPackageUpdate(packageSpec) {
  const cleanEnv = { ...process.env };
  for (const k of Object.keys(cleanEnv)) {
    if (k.startsWith("npm_config_") || k.startsWith("npm_") || k === "INIT_CWD") {
      delete cleanEnv[k];
    }
  }
  const targetVersion = requestedSemver(packageSpec);
  const verifyInstalledVersion = async () => {
    if (!targetVersion) return true;
    const installedVersion = await readInstalledKandownVersion(targetVersion);
    return semverGt(installedVersion, targetVersion) >= 0;
  };
  const tryPkgCmd = (cmd, args) => {
    return new Promise((res) => {
      const child = spawn(cmd, args, {
        timeout: 6e4,
        stdio: ["pipe", "pipe", "pipe"],
        env: cleanEnv,
        detached: false
      });
      child.stderr.on("data", () => {
      });
      child.stdout.on("data", () => {
      });
      child.on("error", () => res(false));
      child.on("close", (code) => res(code === 0));
    });
  };
  const tryPkgCmdAndVerify = async (cmd, args) => {
    if (!await tryPkgCmd(cmd, args)) return false;
    return verifyInstalledVersion();
  };
  const currentBin = resolveKandownBin() || "";
  const currentBinDir = currentBin ? dirname(currentBin) : null;
  const siblingNpm = currentBinDir ? join(currentBinDir, "npm") : null;
  const siblingPnpm = currentBinDir ? join(currentBinDir, "pnpm") : null;
  const isPnpmInstall = currentBin.includes("pnpm");
  if (siblingPnpm && existsSync(siblingPnpm) && await tryPkgCmdAndVerify(siblingPnpm, ["add", "-g", packageSpec])) return true;
  if (siblingNpm && existsSync(siblingNpm) && await tryPkgCmdAndVerify(siblingNpm, ["install", "-g", packageSpec, "--force"])) return true;
  if (isPnpmInstall) {
    if (await tryPkgCmdAndVerify("pnpm", ["add", "-g", packageSpec])) return true;
    if (await tryPkgCmdAndVerify("npm", ["install", "-g", packageSpec, "--force"])) return true;
  } else {
    if (await tryPkgCmdAndVerify("npm", ["install", "-g", packageSpec, "--force"])) return true;
    if (await tryPkgCmdAndVerify("pnpm", ["add", "-g", packageSpec])) return true;
  }
  if (await tryPkgCmdAndVerify("yarn", ["global", "add", packageSpec])) return true;
  return await tryPkgCmdAndVerify("bun", ["add", "-g", packageSpec]);
}
async function checkForUpdate(argv = process.argv) {
  if (process.env.KANDOWN_NO_UPDATE === "1") return;
  if (updateCheckedRecently() && !process.env.KANDOWN_FORCE_UPDATE) return;
  const current = getCurrentVersion();
  if (!current) return;
  const lockFile = join(CACHE_DIR, ".update.lock");
  const now = Date.now();
  try {
    if (existsSync(lockFile)) {
      const lockAge = now - statSync(lockFile).mtimeMs;
      if (lockAge < 6e4) return;
      unlinkSync(lockFile);
    }
  } catch {
  }
  const latest = await new Promise((resolve18) => {
    const child2 = spawn("npm", ["view", "kandown", "version"], {
      timeout: 6e3,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env },
      detached: false
    });
    let stdout = "";
    child2.stdout.on("data", (d) => {
      stdout += d;
    });
    child2.stderr.on("data", () => {
    });
    child2.on("error", () => resolve18(null));
    child2.on("close", (code) => {
      if (code !== 0) return resolve18(null);
      const v = stdout.trim().replace(/^"|"$/g, "");
      resolve18(v || null);
    });
  });
  if (!latest) return;
  if (semverGt(latest, current) <= 0) {
    rememberUpdateCheck();
    return;
  }
  console.log(`\x1B[36m\u26A1 Update available:\x1B[0m kandown \x1B[2mv${current}\x1B[0m \u2192 \x1B[32mv${latest}\x1B[0m`);
  try {
    if (!existsSync(CACHE_DIR)) mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(lockFile, `${process.pid}
${now}`, "utf8");
  } catch {
  }
  console.log(`\x1B[32mInstalling kandown@${latest} globally\u2026\x1B[0m`);
  const updateOk = await performGlobalPackageUpdate(`kandown@${latest}`);
  try {
    if (existsSync(lockFile)) unlinkSync(lockFile);
  } catch {
  }
  if (!updateOk) {
    console.log(`\x1B[33m\u2717 Auto-update failed\x1B[0m \u2014 continuing with current version`);
    return;
  }
  rememberUpdateCheck();
  console.log(`\x1B[32m\u2713 Successfully updated kandown to v${latest}!\x1B[0m \u2014 restarting\u2026`);
  const bin = resolveKandownBin();
  const childArgs = ["--no-update-check", ...argv.slice(2)];
  const child = spawn(bin || process.argv[0], bin ? childArgs : [process.argv[1], ...childArgs], {
    detached: true,
    stdio: "inherit",
    env: { ...process.env }
  });
  child.unref();
  process.exit(0);
}
var PKG_ROOT, CACHE_DIR, UPDATE_CHECK_CACHE, UPDATE_CHECK_INTERVAL_MS;
var init_updater = __esm({
  "src/cli/lib/updater.ts"() {
    "use strict";
    init_version();
    PKG_ROOT = getPackageRoot();
    CACHE_DIR = join(homedir(), ".kandown");
    UPDATE_CHECK_CACHE = join(CACHE_DIR, ".update-check.json");
    UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1e3;
  }
});

// src/lib/types.ts
var PERMISSION_MODES, DEFAULT_COLUMNS, DEFAULT_WORK_OUTPUT, DEFAULT_COLUMN_META, DEFAULT_CONFIG;
var init_types = __esm({
  "src/lib/types.ts"() {
    "use strict";
    PERMISSION_MODES = ["yolo", "accept-edits"];
    DEFAULT_COLUMNS = ["Backlog", "Todo", "In Progress", "Review", "Done"];
    DEFAULT_WORK_OUTPUT = {
      detailMode: "complete",
      boardDigest: {
        showColumnCounts: true,
        showTasks: true,
        showPriority: true,
        showAssignee: true,
        showBlockedBy: true,
        showNextActionable: true
      }
    };
    DEFAULT_COLUMN_META = {
      Backlog: {
        role: "backlog",
        instructions: "Capture unscheduled work here. Keep enough context to decide whether it belongs in this workflow."
      },
      Todo: {
        role: "ready",
        instructions: "Only move work here when its required inputs, acceptance criteria, dependencies, and approvals are ready."
      },
      "In Progress": {
        role: "active",
        instructions: "Execute the current workflow phase, update the checklist as work happens, and record blockers immediately."
      },
      Review: {
        role: "review",
        instructions: "Require completed verification, reproducible evidence, and the workflow-specific review gate before acceptance."
      },
      Done: {
        role: "terminal",
        instructions: "Only accept work whose criteria and required review are satisfied. Preserve the completion report and evidence."
      }
    };
    DEFAULT_CONFIG = {
      ui: { language: "en", theme: "auto", skin: "base", font: "inter", background: "solid", onboardingCompleted: false, categoryChips: true, columnAccents: false, taskSidebar: "all", checklistLabel: "subtasks", checklistEnterAddsRow: true, textEditor: "extended", textView: "tabs" },
      agent: { useAgents: true, suggestFollowUp: false, maxSuggestions: 3, permissionMode: "yolo", workOutput: DEFAULT_WORK_OUTPUT, autopilot: { maxParallel: 2 } },
      workflow: { active: "kandown-standard", skills: [], trackingCadence: "balanced" },
      board: {
        columns: DEFAULT_COLUMNS,
        defaultPriority: "P3",
        defaultOwnerType: "human",
        columnColors: {
          backlog: "red",
          todo: "blue",
          "in progress": "orange",
          review: "violet",
          done: "green"
        },
        columnMeta: DEFAULT_COLUMN_META,
        stackDefaultState: "collapsed",
        taskFilenames: "descriptive"
      },
      tui: {
        defaultView: "list",
        showDetailPane: true,
        listSort: "status",
        listSortDir: "asc",
        columns: {
          age: true,
          status: true,
          priority: true,
          owner: true,
          deps: true,
          tags: false,
          assignee: true
        }
      },
      fields: {
        priority: false,
        assignee: false,
        tags: false,
        dueDate: false,
        ownerType: false,
        tools: false
      },
      notifications: {
        browser: false,
        sound: false,
        soundId: "soft",
        statusChanges: true,
        taskEdits: true,
        subtaskCompletions: true,
        editDebounceMs: 2e3
      },
      extensions: {
        restricted: true
      }
    };
  }
});

// src/lib/chip-style-config.ts
function normalizeChipStyles(value, allowIcon) {
  const out = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, raw] of Object.entries(value)) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw;
    const style = {};
    if (typeof entry.color === "string" && CHIP_COLOR_NAMES.includes(entry.color)) {
      style.color = entry.color;
    }
    if (allowIcon && typeof entry.icon === "string" && (entry.icon === "none" || CHIP_ICON_NAMES.includes(entry.icon))) {
      style.icon = entry.icon;
    }
    if (style.color || style.icon) out[key] = style;
  }
  return out;
}
function normalizeChipFamilies(value) {
  const out = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const key of ["category", "element", "priority"]) {
    const family = value[key];
    if (typeof family === "string" && CHIP_FAMILIES.includes(family)) out[key] = family;
  }
  return out;
}
var CHIP_ICON_NAMES, CHIP_COLOR_NAMES, CHIP_FAMILIES;
var init_chip_style_config = __esm({
  "src/lib/chip-style-config.ts"() {
    "use strict";
    CHIP_ICON_NAMES = [
      "box",
      "code",
      "palette",
      "rocket",
      "settings",
      "bug",
      "terminal",
      "shield",
      "chart",
      "database",
      "globe",
      "file",
      "tool",
      "sparkles",
      "stack",
      "tag",
      "components"
    ];
    CHIP_COLOR_NAMES = [
      "red",
      "orange",
      "amber",
      "yellow",
      "lime",
      "green",
      "emerald",
      "teal",
      "cyan",
      "sky",
      "blue",
      "indigo",
      "violet",
      "purple",
      "fuchsia",
      "pink",
      "rose",
      "slate",
      "gray",
      "zinc",
      "black"
    ];
    CHIP_FAMILIES = ["blue", "green", "red", "orange", "violet", "teal", "yellow", "pink", "gray"];
  }
});

// src/lib/config.ts
function safeObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function isOneOf(value, options) {
  return typeof value === "string" && options.includes(value);
}
function stringOr(value, fallback) {
  return typeof value === "string" && value.trim().length > 0 ? value : fallback;
}
function booleanOr(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}
function numberOr(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
function stringList(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(
    value.filter((entry) => typeof entry === "string").map((entry) => entry.trim()).filter(Boolean)
  )];
}
function normalizeColumns(value) {
  const columns = stringList(value);
  return columns.length > 0 ? columns : [...DEFAULT_CONFIG.board.columns];
}
function lookupCaseInsensitive(record, key) {
  if (Object.hasOwn(record, key)) return record[key];
  const normalizedKey = key.toLocaleLowerCase();
  const match = Object.keys(record).find(
    (candidate) => candidate.toLocaleLowerCase() === normalizedKey
  );
  return match === void 0 ? void 0 : record[match];
}
function normalizeColumnMeta(columns, value) {
  const rawMeta = safeObject(value);
  const defaultMeta = safeObject(DEFAULT_COLUMN_META);
  const normalized = {};
  for (const column of columns) {
    const rawValue = lookupCaseInsensitive(rawMeta, column);
    const hasRawMeta = rawValue !== null && typeof rawValue === "object" && !Array.isArray(rawValue);
    const raw = safeObject(rawValue);
    const fallback = safeObject(lookupCaseInsensitive(defaultMeta, column));
    const role = isOneOf(raw.role, COLUMN_ROLES) ? raw.role : isOneOf(fallback.role, COLUMN_ROLES) ? fallback.role : "custom";
    const instructions = hasRawMeta ? typeof raw.instructions === "string" ? raw.instructions.trim() : void 0 : typeof fallback.instructions === "string" ? fallback.instructions : void 0;
    const meta2 = instructions ? { role, instructions } : { role };
    if (raw.aiWorks === true) meta2.aiWorks = true;
    normalized[column] = meta2;
  }
  return normalized;
}
function normalizeColumnColors(value) {
  const normalized = {
    ...DEFAULT_CONFIG.board.columnColors ?? {}
  };
  for (const [key, color] of Object.entries(safeObject(value))) {
    if (isOneOf(color, COLUMN_COLORS)) normalized[key] = color;
  }
  return normalized;
}
function normalizeWipLimits(value) {
  const normalized = {};
  for (const [key, limit] of Object.entries(safeObject(value))) {
    if (typeof limit === "number" && Number.isFinite(limit) && limit >= 0) {
      normalized[key] = limit;
    }
  }
  return Object.keys(normalized).length > 0 ? normalized : void 0;
}
function normalizeExtraArgs(value) {
  const normalized = {};
  for (const [agentId, args] of Object.entries(safeObject(value))) {
    if (!Array.isArray(args) || !args.every((arg) => typeof arg === "string")) continue;
    normalized[agentId] = [...args];
  }
  return Object.keys(normalized).length > 0 ? normalized : void 0;
}
function normalizeAgents(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return void 0;
  const raw = safeObject(value);
  const agents = {};
  if (typeof raw.preferred === "string" && raw.preferred.trim()) {
    agents.preferred = raw.preferred;
  }
  const extraArgs = normalizeExtraArgs(raw.extraArgs);
  if (extraArgs) agents.extraArgs = extraArgs;
  return agents;
}
function nonNegativeNumberOrUndefined(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : void 0;
}
function normalizeAutopilot(value) {
  const raw = safeObject(value);
  const fallback = DEFAULT_CONFIG.agent.autopilot?.maxParallel ?? 2;
  const requested = Math.floor(numberOr(raw.maxParallel, fallback));
  const autopilot = {
    maxParallel: Math.min(MAX_PARALLEL, Math.max(MIN_PARALLEL, requested))
  };
  const sessionTokenCap = nonNegativeNumberOrUndefined(raw.sessionTokenCap);
  if (sessionTokenCap !== void 0) autopilot.sessionTokenCap = sessionTokenCap;
  const sessionCostCapUsd = nonNegativeNumberOrUndefined(raw.sessionCostCapUsd);
  if (sessionCostCapUsd !== void 0) autopilot.sessionCostCapUsd = sessionCostCapUsd;
  const runTokenCap = nonNegativeNumberOrUndefined(raw.runTokenCap);
  if (runTokenCap !== void 0) autopilot.runTokenCap = runTokenCap;
  const runCostCapUsd = nonNegativeNumberOrUndefined(raw.runCostCapUsd);
  if (runCostCapUsd !== void 0) autopilot.runCostCapUsd = runCostCapUsd;
  return autopilot;
}
function normalizeEurPerUsd(value) {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value.trim().replace(",", ".")) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : void 0;
}
function normalizeCustomThemes(value) {
  if (!Array.isArray(value)) return void 0;
  const themes = value.filter((entry) => {
    const theme = safeObject(entry);
    return typeof theme.id === "string" && typeof theme.name === "string" && Object.keys(safeObject(theme.appearance)).length > 0 && Object.keys(safeObject(theme.light)).length > 0 && Object.keys(safeObject(theme.dark)).length > 0;
  });
  return themes.length > 0 ? [...themes] : void 0;
}
function detailModeFromLegacyBaseRulesMode(mode) {
  if (mode === "caveman") return "caveman";
  if (mode === "concise" || mode === "optimized") return "standard";
  return "complete";
}
function normalizeKandownConfig(raw) {
  const root = safeObject(raw);
  const ui = safeObject(root.ui);
  const agent = safeObject(root.agent);
  const workOutput = safeObject(agent.workOutput);
  const boardDigest2 = safeObject(workOutput.boardDigest);
  const workflow = safeObject(root.workflow);
  const board = safeObject(root.board);
  const tui = safeObject(root.tui);
  const tuiColumns = safeObject(tui.columns);
  const fields = safeObject(root.fields);
  const notifications = safeObject(root.notifications);
  const extensions = safeObject(root.extensions);
  const baseRulesMode = isOneOf(workOutput.baseRulesMode, BASE_RULES_MODES) ? workOutput.baseRulesMode : "full";
  const detailMode = isOneOf(workOutput.detailMode, DETAIL_MODES) ? workOutput.detailMode : detailModeFromLegacyBaseRulesMode(baseRulesMode);
  const columns = normalizeColumns(board.columns);
  const customThemes = normalizeCustomThemes(ui.customThemes);
  const wipLimits = normalizeWipLimits(board.wipLimits);
  const config = {
    ui: {
      language: stringOr(ui.language, DEFAULT_CONFIG.ui.language),
      theme: isOneOf(ui.theme, THEME_MODES) ? ui.theme : DEFAULT_CONFIG.ui.theme,
      skin: stringOr(ui.skin, DEFAULT_CONFIG.ui.skin),
      font: isOneOf(ui.font, FONT_IDS) ? ui.font : DEFAULT_CONFIG.ui.font,
      background: ui.background === "static-gradient" ? "static-gradient" : "solid",
      onboardingCompleted: booleanOr(
        ui.onboardingCompleted,
        DEFAULT_CONFIG.ui.onboardingCompleted
      ),
      categoryChips: booleanOr(ui.categoryChips, DEFAULT_CONFIG.ui.categoryChips),
      columnAccents: booleanOr(ui.columnAccents, false),
      taskSidebar: ui.taskSidebar === "column" ? "column" : "all",
      checklistLabel: ui.checklistLabel === "dod" ? "dod" : "subtasks",
      checklistEnterAddsRow: booleanOr(ui.checklistEnterAddsRow, true),
      textEditor: ui.textEditor === "plain" ? "plain" : "extended",
      textView: ui.textView === "split" || ui.textView === "auto" ? ui.textView : "tabs",
      ...customThemes ? { customThemes } : {}
    },
    agent: {
      // 📖 Master switch for the agent chat surfaces (t337): absent means on,
      // so existing projects keep their agent without a config migration.
      useAgents: booleanOr(agent.useAgents, DEFAULT_CONFIG.agent.useAgents),
      suggestFollowUp: booleanOr(
        agent.suggestFollowUp,
        DEFAULT_CONFIG.agent.suggestFollowUp
      ),
      maxSuggestions: numberOr(agent.maxSuggestions, DEFAULT_CONFIG.agent.maxSuggestions),
      // 📖 Permission mode for harness sessions (t307): unknown values fall
      // back to yolo so a hand-edited kandown.json can never block launches.
      permissionMode: isOneOf(agent.permissionMode, PERMISSION_MODES) ? agent.permissionMode : DEFAULT_CONFIG.agent.permissionMode,
      workOutput: {
        detailMode,
        boardDigest: {
          showColumnCounts: booleanOr(
            boardDigest2.showColumnCounts,
            DEFAULT_WORK_OUTPUT.boardDigest.showColumnCounts
          ),
          showTasks: booleanOr(
            boardDigest2.showTasks,
            DEFAULT_WORK_OUTPUT.boardDigest.showTasks
          ),
          showPriority: booleanOr(
            boardDigest2.showPriority,
            DEFAULT_WORK_OUTPUT.boardDigest.showPriority
          ),
          showAssignee: booleanOr(
            boardDigest2.showAssignee,
            DEFAULT_WORK_OUTPUT.boardDigest.showAssignee
          ),
          showBlockedBy: booleanOr(
            boardDigest2.showBlockedBy,
            DEFAULT_WORK_OUTPUT.boardDigest.showBlockedBy
          ),
          showNextActionable: booleanOr(
            boardDigest2.showNextActionable,
            DEFAULT_WORK_OUTPUT.boardDigest.showNextActionable
          )
        }
      },
      autopilot: normalizeAutopilot(agent.autopilot),
      ...normalizeEurPerUsd(agent.eurPerUsd) !== void 0 ? { eurPerUsd: normalizeEurPerUsd(agent.eurPerUsd) } : {}
    },
    workflow: {
      active: stringOr(workflow.active, DEFAULT_CONFIG.workflow.active),
      skills: stringList(workflow.skills),
      trackingCadence: isOneOf(workflow.trackingCadence, TRACKING_CADENCES) ? workflow.trackingCadence : DEFAULT_CONFIG.workflow.trackingCadence
    },
    board: {
      columns,
      defaultPriority: stringOr(board.defaultPriority, DEFAULT_CONFIG.board.defaultPriority),
      defaultOwnerType: board.defaultOwnerType === "ai" ? "ai" : "human",
      columnColors: normalizeColumnColors(board.columnColors),
      // 📖 Settings → Colors: only written when something is set.
      ...Object.keys(normalizeChipStyles(board.categoryStyles, true)).length > 0 ? { categoryStyles: normalizeChipStyles(board.categoryStyles, true) } : {},
      ...Object.keys(normalizeChipStyles(board.elementStyles, false)).length > 0 ? { elementStyles: normalizeChipStyles(board.elementStyles, false) } : {},
      ...Object.keys(normalizeChipFamilies(board.chipFamilies)).length > 0 ? { chipFamilies: normalizeChipFamilies(board.chipFamilies) } : {},
      columnMeta: normalizeColumnMeta(columns, board.columnMeta),
      stackDefaultState: board.stackDefaultState === "expanded" ? "expanded" : "collapsed",
      taskFilenames: board.taskFilenames === "id" ? "id" : "descriptive",
      ...wipLimits ? { wipLimits } : {}
    },
    tui: {
      defaultView: tui.defaultView === "board" ? "board" : "list",
      showDetailPane: booleanOr(tui.showDetailPane, DEFAULT_CONFIG.tui.showDetailPane),
      listSort: tui.listSort === "age" || tui.listSort === "priority" || tui.listSort === "id" ? tui.listSort : "status",
      listSortDir: tui.listSortDir === "desc" ? "desc" : "asc",
      columns: {
        age: booleanOr(tuiColumns.age, DEFAULT_CONFIG.tui.columns.age),
        status: booleanOr(tuiColumns.status, DEFAULT_CONFIG.tui.columns.status),
        priority: booleanOr(tuiColumns.priority, DEFAULT_CONFIG.tui.columns.priority),
        owner: booleanOr(tuiColumns.owner, DEFAULT_CONFIG.tui.columns.owner),
        deps: booleanOr(tuiColumns.deps, DEFAULT_CONFIG.tui.columns.deps),
        tags: booleanOr(tuiColumns.tags, DEFAULT_CONFIG.tui.columns.tags),
        assignee: booleanOr(tuiColumns.assignee, DEFAULT_CONFIG.tui.columns.assignee)
      }
    },
    fields: {
      priority: booleanOr(fields.priority, DEFAULT_CONFIG.fields.priority),
      assignee: booleanOr(fields.assignee, DEFAULT_CONFIG.fields.assignee),
      tags: booleanOr(fields.tags, DEFAULT_CONFIG.fields.tags),
      dueDate: booleanOr(fields.dueDate, DEFAULT_CONFIG.fields.dueDate),
      ownerType: booleanOr(fields.ownerType, DEFAULT_CONFIG.fields.ownerType),
      tools: booleanOr(fields.tools, DEFAULT_CONFIG.fields.tools)
    },
    notifications: {
      browser: booleanOr(notifications.browser, DEFAULT_CONFIG.notifications.browser),
      sound: booleanOr(notifications.sound, DEFAULT_CONFIG.notifications.sound),
      soundId: isOneOf(notifications.soundId, SOUND_IDS) ? notifications.soundId : DEFAULT_CONFIG.notifications.soundId,
      statusChanges: booleanOr(
        notifications.statusChanges,
        DEFAULT_CONFIG.notifications.statusChanges
      ),
      taskEdits: booleanOr(notifications.taskEdits, DEFAULT_CONFIG.notifications.taskEdits),
      subtaskCompletions: booleanOr(
        notifications.subtaskCompletions,
        DEFAULT_CONFIG.notifications.subtaskCompletions
      ),
      editDebounceMs: numberOr(
        notifications.editDebounceMs,
        DEFAULT_CONFIG.notifications.editDebounceMs
      ),
      ...typeof notifications.webhookUrl === "string" ? { webhookUrl: notifications.webhookUrl } : {}
    },
    extensions: {
      restricted: booleanOr(extensions.restricted, DEFAULT_CONFIG.extensions.restricted)
    }
  };
  const agents = normalizeAgents(root.agents);
  if (agents) config.agents = agents;
  return config;
}
function resolveColumnRole(config, columnName) {
  const rawMeta = safeObject(config.board.columnMeta);
  const meta2 = safeObject(lookupCaseInsensitive(rawMeta, columnName));
  return isOneOf(meta2.role, COLUMN_ROLES) ? meta2.role : "custom";
}
function resolveColumnNamesByRole(config, role) {
  return config.board.columns.filter(
    (columnName) => resolveColumnRole(config, columnName) === role
  );
}
function resolveColumnNameByRole(config, role) {
  return resolveColumnNamesByRole(config, role)[0];
}
var COLUMN_ROLES, DETAIL_MODES, TRACKING_CADENCES, BASE_RULES_MODES, COLUMN_COLORS, FONT_IDS, THEME_MODES, SOUND_IDS, MIN_PARALLEL, MAX_PARALLEL;
var init_config = __esm({
  "src/lib/config.ts"() {
    "use strict";
    init_types();
    init_chip_style_config();
    COLUMN_ROLES = [
      "backlog",
      "ready",
      "active",
      "review",
      "terminal",
      "custom"
    ];
    DETAIL_MODES = ["caveman", "standard", "complete"];
    TRACKING_CADENCES = ["live", "balanced", "economy"];
    BASE_RULES_MODES = [
      "verbose",
      "optimized",
      "caveman",
      "full",
      "concise"
    ];
    COLUMN_COLORS = [
      "red",
      "orange",
      "amber",
      "yellow",
      "lime",
      "green",
      "emerald",
      "teal",
      "cyan",
      "sky",
      "blue",
      "indigo",
      "violet",
      "purple",
      "fuchsia",
      "pink",
      "rose",
      "slate",
      "gray",
      "zinc",
      "black",
      "blackTransparent"
    ];
    FONT_IDS = ["inter", "system", "serif", "mono", "rounded"];
    THEME_MODES = ["auto", "light", "dark"];
    SOUND_IDS = ["soft", "chime", "ping", "pop"];
    MIN_PARALLEL = 1;
    MAX_PARALLEL = 8;
  }
});

// src/lib/dependencies.ts
function terminalStatus(config = DEFAULT_CONFIG) {
  const cols = config.board.columns;
  return resolveColumnNameByRole(config, "terminal") ?? cols[cols.length - 1] ?? DEFAULT_CONFIG.board.columns.at(-1);
}
function isTerminalStatus(status, config = DEFAULT_CONFIG) {
  return status === terminalStatus(config) || status.toLowerCase() === terminalStatus(config).toLowerCase() || isArchivedStatus(status);
}
function isArchivedStatus(taskOrStatus, config) {
  if (typeof taskOrStatus === "string") return taskOrStatus.toLowerCase() === "archived";
  if (taskOrStatus && typeof taskOrStatus === "object") {
    const arch = taskOrStatus.archived;
    if (arch === true || arch === "true") return true;
    const st = typeof taskOrStatus.status === "string" ? taskOrStatus.status : "";
    if (st && st.toLowerCase() === "archived") return true;
  }
  return false;
}
function movesIntoArchived(targetStatus) {
  return targetStatus.toLowerCase() === "archived";
}
function normalizeDeps(task, taskId) {
  const raw = readDeps(task);
  const arr = Array.isArray(raw) ? raw : typeof raw === "string" && raw.trim() ? [raw] : [];
  const out = [];
  for (const dep of arr) {
    if (typeof dep !== "string" || !dep.trim()) continue;
    if (dep === taskId) continue;
    out.push(dep);
  }
  return out;
}
function readStatus(task) {
  if (typeof task.status === "string") {
    return task.status;
  }
  const fm = task.frontmatter;
  return typeof fm?.status === "string" ? fm.status : "Backlog";
}
function readDeps(task) {
  if (task.depends_on !== void 0) {
    return task.depends_on;
  }
  return task.frontmatter?.depends_on;
}
function resolveDependencyStatus(tasks, config = DEFAULT_CONFIG) {
  const byId = /* @__PURE__ */ new Map();
  for (const t of tasks) {
    const id = t && (t.id ?? t.frontmatter?.id);
    if (id) byId.set(id, t);
  }
  const terminal = terminalStatus(config).toLowerCase();
  const out = /* @__PURE__ */ new Map();
  for (const [id, task] of byId) {
    const status = readStatus(task).toLowerCase();
    const isArch = isArchivedStatus(task);
    const fm = task.frontmatter;
    const fmArchived = fm ? isArchivedStatus({ archived: fm.archived, status: fm.status }) : false;
    out.set(id, {
      exists: true,
      resolved: isArch || fmArchived || status === terminal,
      title: null
    });
  }
  for (const task of byId.values()) {
    const taskId = task.id ?? task.frontmatter?.id ?? "";
    const deps = normalizeDeps(task, taskId);
    for (const dep of deps) {
      if (!out.has(dep)) {
        out.set(dep, { exists: false, resolved: true, title: null });
      }
    }
  }
  return out;
}
function unresolvedDependencyIds(task, resolution) {
  const id = task && task.id || task.frontmatter?.id || "";
  const deps = normalizeDeps(task, id);
  const out = [];
  for (const dep of deps) {
    const r = resolution.get(dep);
    if (!r || !r.resolved) out.push(dep);
  }
  return out;
}
function resolveTransition(task, targetStatus, snapshot, config = DEFAULT_CONFIG) {
  const id = task && task.id || task.frontmatter?.id || "";
  if (typeof targetStatus !== "string" || !targetStatus) {
    return { allowed: true, reason: "not-implemented" };
  }
  const gated = isTerminalStatus(targetStatus, config) || movesIntoArchived(targetStatus);
  if (!gated) {
    return { allowed: true, reason: "not-implemented" };
  }
  const blocked = unresolvedDependencyIds(task, snapshot);
  if (blocked.length > 0) {
    return { allowed: false, reason: "unresolved-dependency", blockedBy: blocked };
  }
  return { allowed: true, reason: "allowed" };
}
var DependencyGateError;
var init_dependencies = __esm({
  "src/lib/dependencies.ts"() {
    "use strict";
    init_config();
    init_types();
    DependencyGateError = class extends Error {
      constructor(taskId, targetStatus, blockedBy, reason = "unresolved-dependency") {
        const list = blockedBy.length === 1 ? blockedBy[0] : `${blockedBy.slice(0, -1).join(", ")} and ${blockedBy[blockedBy.length - 1]}`;
        super(`Cannot move ${taskId} to ${targetStatus}: blocked by ${list}`);
        this.taskId = taskId;
        this.targetStatus = targetStatus;
        this.blockedBy = blockedBy;
        this.reason = reason;
        this.name = "DependencyGateError";
      }
      taskId;
      targetStatus;
      blockedBy;
      reason;
    };
  }
});

// src/lib/task-meta.ts
function nowStamp() {
  return (/* @__PURE__ */ new Date()).toISOString().replace(/\.\d{3}Z$/, "Z");
}
function stampUpdated(frontmatter) {
  return { ...frontmatter, updated: nowStamp() };
}
function taskTimestamp(frontmatter, mtimeMs) {
  for (const raw of [frontmatter?.updated, frontmatter?.created]) {
    if (typeof raw !== "string" || raw.trim() === "") continue;
    const parsed = Date.parse(raw.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  if (typeof mtimeMs === "number" && Number.isFinite(mtimeMs) && mtimeMs > 0) return mtimeMs;
  return null;
}
var MINUTE, HOUR, DAY, WEEK, MONTH, YEAR;
var init_task_meta = __esm({
  "src/lib/task-meta.ts"() {
    "use strict";
    MINUTE = 6e4;
    HOUR = 60 * MINUTE;
    DAY = 24 * HOUR;
    WEEK = 7 * DAY;
    MONTH = 30 * DAY;
    YEAR = 365 * DAY;
  }
});

// src/lib/done-date.ts
function isDoneColumn(status, config) {
  return typeof status === "string" && status.trim().toLowerCase() === terminalStatus(config).toLowerCase();
}
function doneDateOnWrite(frontmatter, wasDone, isDone) {
  const next = { ...frontmatter };
  if (!isDone) delete next.done_at;
  else if (!wasDone) next.done_at = (/* @__PURE__ */ new Date()).toISOString();
  else if (!next.done_at) next.done_at = next.updated || next.created || (/* @__PURE__ */ new Date()).toISOString();
  return next;
}
function withDoneDate(frontmatter, from, config) {
  return doneDateOnWrite(frontmatter, isDoneColumn(from, config), isDoneColumn(frontmatter.status, config));
}
function doneTime(frontmatter) {
  const parsed = typeof frontmatter.done_at === "string" ? Date.parse(frontmatter.done_at.trim()) : NaN;
  return Number.isFinite(parsed) ? parsed : taskTimestamp(frontmatter) ?? 0;
}
var init_done_date = __esm({
  "src/lib/done-date.ts"() {
    "use strict";
    init_dependencies();
    init_task_meta();
  }
});

// src/lib/pricing.ts
function priceFor(model) {
  if (!model) return null;
  let best = null;
  let bestLength = 0;
  for (const [prefix, price] of PRICES) {
    if ((model === prefix || model.startsWith(`${prefix}-`) || model.startsWith(`${prefix}[`)) && prefix.length > bestLength) {
      best = price;
      bestLength = prefix.length;
    }
  }
  return best;
}
function priceOrHighest(model) {
  return priceFor(model) ?? PRICES.reduce((best, [, p]) => p.output > best.output || p.output === best.output && p.cacheRead > best.cacheRead ? p : best, PRICES[0][1]);
}
function messageCostUsd(usage, model) {
  const base = priceFor(model);
  return base ? costAt(usage, base) : null;
}
function costAt(usage, base) {
  const prompt = usage.input + usage.cacheWrite5m + usage.cacheWrite1h + usage.cacheRead;
  const p = base.above100k && prompt > 1e5 ? base.above100k : base;
  return (usage.input * p.input + usage.cacheWrite5m * p.input * 1.25 + usage.cacheWrite1h * p.input * 2 + usage.cacheRead * p.cacheRead + usage.output * p.output) / 1e6;
}
var PRICES;
var init_pricing = __esm({
  "src/lib/pricing.ts"() {
    "use strict";
    PRICES = [
      ["claude-fable-5-2", { input: 8, output: 40, cacheRead: 0.2 }],
      ["claude-mythos-5-2", { input: 8, output: 40, cacheRead: 0.2 }],
      ["claude-fable-5-1", { input: 10, output: 50, cacheRead: 0.25 }],
      ["claude-mythos-5-1", { input: 10, output: 50, cacheRead: 0.25 }],
      ["claude-fable-5", { input: 10, output: 50, cacheRead: 1 }],
      ["claude-mythos-5", { input: 10, output: 50, cacheRead: 1 }],
      ["claude-opus-5-6", { input: 4, output: 20, cacheRead: 0.2 }],
      ["claude-opus-5-5", { input: 4, output: 20, cacheRead: 0.2 }],
      ["claude-opus-5", { input: 5, output: 25, cacheRead: 0.5 }],
      ["claude-opus-4-8", { input: 5, output: 25, cacheRead: 0.5 }],
      ["claude-opus-4-7", { input: 5, output: 25, cacheRead: 0.5 }],
      ["claude-opus-4-6", { input: 5, output: 25, cacheRead: 0.5 }],
      ["claude-opus-4-5", { input: 5, output: 25, cacheRead: 0.5 }],
      ["claude-sonnet-5-6", { input: 2, output: 10, cacheRead: 0.1 }],
      ["claude-sonnet-5-5", { input: 2, output: 10, cacheRead: 0.1 }],
      ["claude-sonnet-5", { input: 2, output: 10, cacheRead: 0.2 }],
      ["claude-sonnet-4-6", { input: 3, output: 15, cacheRead: 0.3 }],
      ["claude-sonnet-4-5", { input: 3, output: 15, cacheRead: 0.3 }],
      ["claude-haiku-4-5", { input: 1, output: 5, cacheRead: 0.1 }],
      ["claude-haiku-5-5", {
        input: 0.1,
        output: 0.5,
        cacheRead: 0.01,
        above100k: { input: 0.5, output: 2.5, cacheRead: 0.05 }
      }]
    ];
  }
});

// src/lib/ki-limit.ts
function parseEffort(value) {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  return EFFORT_LEVELS.includes(text) ? text : void 0;
}
function parseEurLimit(value) {
  const n2 = typeof value === "number" ? value : typeof value === "string" && /^\d+([.,]\d+)?\s*€?$/.test(value.trim()) ? Number(value.replace("\u20AC", "").trim().replace(",", ".")) : NaN;
  return Number.isFinite(n2) && n2 > 0 ? n2 : void 0;
}
function tokensUsd(t, model) {
  const usage = { input: t.input, cacheWrite5m: 0, cacheWrite1h: t.cacheWrite, cacheRead: t.cacheRead, output: t.output };
  return costAt(usage, priceOrHighest(model));
}
function sessionUsd(record) {
  return record.usd ?? tokensUsd(record, record.model);
}
function sessionEur(record, eurPerUsd) {
  const written = record.knownUsd === void 0 ? record.eur : void 0;
  return written ?? sessionUsd(record) * (eurPerUsd ?? FALLBACK_EUR_PER_USD);
}
function runShare(whole, earlier, eurPerUsd) {
  const rest = (total, of, digits) => Math.max(0, Number((total - earlier.reduce((sum, r) => sum + of(r), 0)).toFixed(digits)));
  const share = {
    ...whole,
    input: rest(whole.input, (r) => r.input, 0),
    cacheWrite: rest(whole.cacheWrite, (r) => r.cacheWrite, 0),
    cacheRead: rest(whole.cacheRead, (r) => r.cacheRead, 0),
    output: rest(whole.output, (r) => r.output, 0)
  };
  if (whole.usd !== void 0) share.usd = rest(whole.usd, sessionUsd, 4);
  if (whole.knownUsd !== void 0) {
    share.knownUsd = rest(whole.knownUsd, (r) => r.knownUsd ?? sessionUsd(r), 4);
    if (share.usd !== void 0 && share.usd - share.knownUsd < 2e-4) delete share.knownUsd;
  }
  if (whole.eur !== void 0) {
    share.eur = rest(whole.eur, (r) => whole.knownUsd === void 0 ? sessionEur(r, eurPerUsd) : shownEur([r], eurPerUsd).eur, 2);
  }
  return share;
}
function usedEur(sessions2, eurPerUsd) {
  return sessions2.reduce((sum, s) => sum + sessionEur(s, eurPerUsd), 0);
}
function shownEur(sessions2, eurPerUsd) {
  const eur = sessions2.reduce((sum, s) => sum + (s.knownUsd === void 0 ? sessionEur(s, eurPerUsd) : s.eur ?? s.knownUsd * (eurPerUsd ?? FALLBACK_EUR_PER_USD)), 0);
  const mark = sessions2.some((s) => s.knownUsd !== void 0) ? "\u2265" : sessions2.some((s) => s.eur === void 0) ? "\u2248" : "";
  return { eur, mark };
}
var DEFAULT_EUR_LIMIT, FALLBACK_EUR_PER_USD, EFFORT_LEVELS, LIMIT_NOTE;
var init_ki_limit = __esm({
  "src/lib/ki-limit.ts"() {
    "use strict";
    init_pricing();
    DEFAULT_EUR_LIMIT = 2;
    FALLBACK_EUR_PER_USD = 1;
    EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"];
    LIMIT_NOTE = "own-token-limit-for-this-ticket-exceeded";
  }
});

// src/lib/sessions.ts
function num(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}
function str(value) {
  return typeof value === "string" && value.trim() ? value : void 0;
}
function toRecord(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw;
  const id = str(o.id);
  if (!id) return null;
  const record = {
    id,
    last: str(o.last) ?? "",
    input: num(o.input),
    cacheWrite: num(o.cacheWrite),
    cacheRead: num(o.cacheRead),
    output: num(o.output)
  };
  const run2 = str(o.run);
  if (run2) record.run = run2;
  if (typeof o.kb === "number" && Number.isFinite(o.kb)) record.kb = o.kb;
  const model = str(o.model);
  if (model) record.model = model;
  const effort = str(o.effort);
  if (effort) record.effort = effort;
  const source = str(o.source);
  if (source) record.source = source;
  if (typeof o.usd === "number" && Number.isFinite(o.usd)) record.usd = o.usd;
  if (typeof o.knownUsd === "number" && Number.isFinite(o.knownUsd)) record.knownUsd = o.knownUsd;
  if (typeof o.eur === "number" && Number.isFinite(o.eur)) record.eur = o.eur;
  const note = str(o.note);
  if (note) record.note = note;
  return record;
}
function parseSessions(value) {
  if (typeof value !== "string" || !value.trim()) return [];
  const out = [];
  for (const line of value.split("\n")) {
    const text = line.trim();
    if (!text) continue;
    try {
      const record = toRecord(JSON.parse(text));
      if (record) out.push(record);
    } catch {
    }
  }
  return out;
}
function serializeSessions(records) {
  return records.map((r) => JSON.stringify(r)).join("\n");
}
function isSameRun(a, b) {
  return a.id === b.id && a.run === b.run;
}
function upsertSession(value, record) {
  const list = parseSessions(value);
  const at = list.findIndex((r) => isSameRun(r, record));
  if (at >= 0) list[at] = record;
  else list.push(record);
  return serializeSessions(list);
}
var SESSION_RUNNING_NOTE, SESSION_PAUSED_PREFIX, SESSION_OFFLINE_NOTE;
var init_sessions = __esm({
  "src/lib/sessions.ts"() {
    "use strict";
    SESSION_RUNNING_NOTE = "l\xE4uft";
    SESSION_PAUSED_PREFIX = "pausiert";
    SESSION_OFFLINE_NOTE = `${SESSION_PAUSED_PREFIX}: keine Verbindung`;
  }
});

// src/lib/dod-gate.ts
function returnAssignee(sessions2) {
  const list = parseSessions(sessions2);
  return list[list.length - 1]?.note === LIMIT_NOTE ? "Money" : "Human";
}
function resolveDodGate(task, target, config) {
  if (isArchivedStatus(target) || !isTerminalStatus(target, config) || isTerminalStatus(task.status, config)) {
    return { allowed: true };
  }
  if (task.progress && task.progress.total > 0) {
    const { done, total } = task.progress;
    if (done >= total) return { allowed: true };
    return {
      allowed: false,
      kind: "open-dods",
      message: `Cannot move ${task.id} to ${target}: ${total - done} of ${total} DODs open. It stays in ${task.status}.`
    };
  }
  const returnTo = resolveColumnNameByRole(config, "ready") ?? config.board.columns[0] ?? task.status;
  const assignee = returnAssignee(task.sessions);
  return {
    allowed: false,
    kind: "no-dods",
    returnTo,
    assignee,
    message: `Cannot move ${task.id} to ${target}: it has no DODs. It is now in ${returnTo}, assignee ${assignee}.`
  };
}
function returnedFrontmatter(frontmatter, id, verdict) {
  return { ...frontmatter, id, status: verdict.returnTo, assignee: verdict.assignee };
}
var init_dod_gate = __esm({
  "src/lib/dod-gate.ts"() {
    "use strict";
    init_config();
    init_dependencies();
    init_ki_limit();
    init_sessions();
  }
});

// src/cli/lib/atomic-write.ts
import { renameSync, unlinkSync as unlinkSync3, writeFileSync as writeFileSync2 } from "fs";
function atomicWriteFileSync(path, content) {
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync2(tmp, content, "utf8");
    renameSync(tmp, path);
  } catch (e) {
    try {
      unlinkSync3(tmp);
    } catch {
    }
    throw e;
  }
}
var init_atomic_write = __esm({
  "src/cli/lib/atomic-write.ts"() {
    "use strict";
  }
});

// src/lib/elements.ts
function taskElements(value) {
  const raw = typeof value === "string" ? [value] : Array.isArray(value) ? value : [];
  const out = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const label = entry.trim();
    if (label && !hasElement(out, label)) out.push(label);
  }
  return out;
}
function elementsValue(list) {
  const clean2 = taskElements(list);
  if (clean2.length === 0) return void 0;
  if (clean2.length === 1) return clean2[0];
  return clean2;
}
function hasElement(list, value) {
  const key = keyOf(value);
  return list.some((entry) => keyOf(entry) === key);
}
var keyOf;
var init_elements = __esm({
  "src/lib/elements.ts"() {
    "use strict";
    keyOf = (value) => value.trim().toLowerCase();
  }
});

// src/lib/task-title-category.ts
function taskCategory(frontmatter) {
  if (typeof frontmatter.category === "string" && frontmatter.category.trim()) {
    return frontmatter.category.trim();
  }
  return parseTaskTitle(frontmatter.title ?? "").category;
}
function parseTaskTitle(title2) {
  if (typeof title2 !== "string" || !title2) return { category: null, rawCategory: null, cleanTitle: typeof title2 === "string" ? title2 : "" };
  const match = title2.match(/^\[([^\]]+)\]\s*/);
  if (!match) {
    return { category: null, rawCategory: null, cleanTitle: title2 };
  }
  return {
    category: match[1],
    rawCategory: match[0].trim(),
    cleanTitle: title2.slice(match[0].length)
  };
}
var init_task_title_category = __esm({
  "src/lib/task-title-category.ts"() {
    "use strict";
  }
});

// src/lib/rank.ts
function midpoint(a, b) {
  if (b !== null && a >= b) throw new Error(`${a} >= ${b}`);
  if (a.slice(-1) === ZERO || b && b.slice(-1) === ZERO) throw new Error("trailing zero");
  if (b) {
    let n2 = 0;
    while ((a[n2] || ZERO) === b[n2]) n2++;
    if (n2 > 0) return b.slice(0, n2) + midpoint(a.slice(n2), b.slice(n2));
  }
  const digitA = a ? RANK_DIGITS.indexOf(a[0]) : 0;
  const digitB = b !== null ? RANK_DIGITS.indexOf(b[0]) : RANK_DIGITS.length;
  if (digitB - digitA > 1) return RANK_DIGITS[Math.round(0.5 * (digitA + digitB))];
  if (b && b.length > 1) return b.slice(0, 1);
  return RANK_DIGITS[digitA] + midpoint(a.slice(1), null);
}
function integerLength(head) {
  if (head >= "a" && head <= "z") return head.charCodeAt(0) - "a".charCodeAt(0) + 2;
  if (head >= "A" && head <= "Z") return "Z".charCodeAt(0) - head.charCodeAt(0) + 2;
  throw new Error(`invalid rank head: ${head}`);
}
function integerPart(key) {
  const length = integerLength(key[0]);
  if (length > key.length) throw new Error(`invalid rank: ${key}`);
  return key.slice(0, length);
}
function validate(key) {
  if (key === SMALLEST_INTEGER) throw new Error(`invalid rank: ${key}`);
  const integer = integerPart(key);
  for (const ch of key) if (!RANK_DIGITS.includes(ch)) throw new Error(`invalid rank: ${key}`);
  if (key.slice(integer.length).slice(-1) === ZERO) throw new Error(`invalid rank: ${key}`);
}
function incrementInteger(x) {
  const [head, ...digits] = x.split("");
  let carry = true;
  for (let i = digits.length - 1; carry && i >= 0; i--) {
    const d = RANK_DIGITS.indexOf(digits[i]) + 1;
    if (d === RANK_DIGITS.length) digits[i] = ZERO;
    else {
      digits[i] = RANK_DIGITS[d];
      carry = false;
    }
  }
  if (carry) {
    if (head === "Z") return "a" + ZERO;
    if (head === "z") return null;
    const h = String.fromCharCode(head.charCodeAt(0) + 1);
    if (h > "a") digits.push(ZERO);
    else digits.pop();
    return h + digits.join("");
  }
  return head + digits.join("");
}
function decrementInteger(x) {
  const [head, ...digits] = x.split("");
  let borrow = true;
  for (let i = digits.length - 1; borrow && i >= 0; i--) {
    const d = RANK_DIGITS.indexOf(digits[i]) - 1;
    if (d === -1) digits[i] = RANK_DIGITS.slice(-1);
    else {
      digits[i] = RANK_DIGITS[d];
      borrow = false;
    }
  }
  if (borrow) {
    if (head === "a") return "Z" + RANK_DIGITS.slice(-1);
    if (head === "A") return null;
    const h = String.fromCharCode(head.charCodeAt(0) - 1);
    if (h < "Z") digits.push(RANK_DIGITS.slice(-1));
    else digits.pop();
    return h + digits.join("");
  }
  return head + digits.join("");
}
function generateKeyBetween(a, b) {
  if (a !== null) validate(a);
  if (b !== null) validate(b);
  if (a !== null && b !== null && a >= b) throw new Error(`${a} >= ${b}`);
  if (a === null) {
    if (b === null) return "a" + ZERO;
    const ib2 = integerPart(b);
    const fb2 = b.slice(ib2.length);
    if (ib2 === SMALLEST_INTEGER) return ib2 + midpoint("", fb2);
    if (ib2 < b) return ib2;
    const decremented = decrementInteger(ib2);
    if (decremented === null) throw new Error("cannot rank before this");
    return decremented;
  }
  if (b === null) {
    const ia2 = integerPart(a);
    const fa2 = a.slice(ia2.length);
    const incremented2 = incrementInteger(ia2);
    return incremented2 === null ? ia2 + midpoint(fa2, null) : incremented2;
  }
  const ia = integerPart(a);
  const fa = a.slice(ia.length);
  const ib = integerPart(b);
  const fb = b.slice(ib.length);
  if (ia === ib) return ia + midpoint(fa, fb);
  const incremented = incrementInteger(ia);
  if (incremented === null) throw new Error("cannot rank after this");
  if (incremented < b) return incremented;
  return ia + midpoint(fa, null);
}
function isValidRank(value) {
  if (typeof value !== "string" || value === "") return false;
  try {
    validate(value);
    return true;
  } catch {
    return false;
  }
}
function compareRanks(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
function rankAfterAll(ranks) {
  let highest = null;
  for (const rank of ranks) {
    if (isValidRank(rank) && (highest === null || rank > highest)) highest = rank;
  }
  return generateKeyBetween(highest, null);
}
function rankForPosition(before, after, allRanks = [], current) {
  const a = isValidRank(before) ? before : null;
  const b = isValidRank(after) ? after : null;
  if (isValidRank(current) && (a === null || a < current) && (b === null || current < b)) return current;
  if (a !== null && b !== null) {
    if (a < b) return generateKeyBetween(a, b);
    return generateKeyBetween(a, null);
  }
  if (a !== null) return generateKeyBetween(a, null);
  if (b !== null) return generateKeyBetween(null, b);
  return rankAfterAll(allRanks);
}
var RANK_DIGITS, ZERO, SMALLEST_INTEGER;
var init_rank = __esm({
  "src/lib/rank.ts"() {
    "use strict";
    RANK_DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    ZERO = RANK_DIGITS[0];
    SMALLEST_INTEGER = "A" + ZERO.repeat(26);
  }
});

// src/lib/comments.ts
function commentLines(comment) {
  const [first = "", ...rest] = comment.text.replace(/\r\n?/g, "\n").split("\n");
  const edited = comment.edited ? ` edited=${comment.edited}` : "";
  return [`[COMMENT ${comment.author} ${comment.at}${edited}] ${first}`, ...rest.map((line) => `[COMMENT] ${line}`)];
}
function readCommentLine(line, comments) {
  const match = line.match(COMMENT_LINE);
  if (!match) return false;
  const [, author, at, edited, text = ""] = match;
  if (author && at) {
    comments.push({ author, at, ...edited ? { edited } : {}, text });
    return true;
  }
  const last = comments[comments.length - 1];
  if (!last) return false;
  last.text += `
${text}`;
  return true;
}
function parseComments(value) {
  const comments = [];
  if (typeof value !== "string") return comments;
  for (const line of value.split("\n")) readCommentLine(line, comments);
  return comments;
}
function serializeComments(comments) {
  return comments.flatMap(commentLines).join("\n");
}
function newComment(author, text, date = /* @__PURE__ */ new Date()) {
  return { author, at: timestamp(date), text: text.replace(/\r\n?/g, "\n").trim() };
}
var COMMENT_KI, COMMENT_LINE, timestamp;
var init_comments = __esm({
  "src/lib/comments.ts"() {
    "use strict";
    COMMENT_KI = "KI";
    COMMENT_LINE = /^\s*\[COMMENT(?: ([^\]\s]+) ([^\]\s]+?)(?: edited=([^\]\s]+))?)?\]\s?(.*)$/;
    timestamp = (date = /* @__PURE__ */ new Date()) => date.toISOString().replace(/\.\d{3}Z$/, "Z");
  }
});

// src/lib/questions.ts
function parseQuestion(description, known = []) {
  const intro = [];
  const notes = [];
  const options = [];
  const attachments = [];
  for (const line of (description ?? "").split("\n")) {
    const attached = line.match(/^Attachment: (.+)$/);
    if (attached) {
      const value = attached[1].trim();
      attachments.push(...known.includes(value) ? [value] : value.split(", ").map((name) => name.trim()).filter(Boolean));
      continue;
    }
    const option = line.match(/^([A-Z]): (.*)$/);
    if (option && option[1] === String.fromCharCode(65 + options.length) && notes.length === 0) {
      options.push({ letter: option[1], text: option[2] });
      continue;
    }
    if (notes.length > 0 || /^KI: /.test(line)) notes.push(line);
    else if (options.length > 0) options[options.length - 1].text += `
${line}`;
    else intro.push(line);
  }
  for (const option of options) option.text = option.text.trim();
  return { intro: intro.join("\n").trim(), options, attachments: [...new Set(attachments)], notes: notes.join("\n").trim() };
}
function questionLabel(item) {
  return item.followUp ? `${item.question}.${item.followUp}` : String(item.question);
}
function chosenOption(item) {
  return item.choice ?? (item.done && item.answer?.trim() ? OTHER : void 0);
}
function choose(item, choice) {
  const { choice: _before, ...rest } = item;
  return choice ? { ...rest, choice, done: true } : { ...rest, done: false };
}
function answerText(item) {
  const choice = chosenOption(item);
  if (!choice || choice === OTHER) return item.answer?.trim() ? item.answer : choice ? "Other (no text)" : void 0;
  const option = parseQuestion(item.description).options.find((entry) => entry.letter === choice);
  return option ? `${choice}: ${option.text}` : choice;
}
function insertQuestion(items, question, parent) {
  const numbers = items.map((item) => item.question).filter((n2) => typeof n2 === "number");
  if (parent === void 0) {
    const added2 = { ...question, question: Math.max(0, ...numbers) + 1, asked: timestamp() };
    return { items: [...items, added2], added: added2 };
  }
  const family = items.map((item, index) => item.question === parent ? index : -1).filter((index) => index >= 0);
  const followUp = Math.max(0, ...family.map((index) => items[index].followUp ?? 0)) + 1;
  const at = family[family.length - 1] + 1;
  const added = { ...question, question: parent, followUp, asked: timestamp() };
  return { items: [...items.slice(0, at), added, ...items.slice(at)], added };
}
var OTHER;
var init_questions = __esm({
  "src/lib/questions.ts"() {
    "use strict";
    init_comments();
    OTHER = "other";
  }
});

// src/lib/parser.ts
function parseSimpleYaml(yaml) {
  if (!yaml || typeof yaml !== "string") return {};
  return readMapping(yaml.split("\n"), 0, 0).value;
}
function leadingSpaces(line) {
  let n2 = 0;
  while (line[n2] === " ") n2++;
  return n2;
}
function nextContentIndent(lines, from) {
  for (let i = from; i < lines.length; i++) {
    const l = lines[i] ?? "";
    if (l.trim() === "") continue;
    return leadingSpaces(l);
  }
  return null;
}
function unquoteScalar(raw) {
  return raw.replace(/^["']|["']$/g, "");
}
function parseInlineArray(raw) {
  return raw.slice(1, -1).split(",").map((s) => s && typeof s === "string" ? s.trim().replace(/^["']|["']$/g, "") : "").filter(Boolean);
}
function readBlockScalar(lines, start2) {
  let probe2 = start2;
  while (probe2 < lines.length && (lines[probe2] ?? "").trim() === "") probe2++;
  if (probe2 >= lines.length) return { value: "", next: start2 };
  const indent = leadingSpaces(lines[probe2] ?? "");
  if (indent <= 0) return { value: "", next: start2 };
  const block = [];
  let i = start2;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (line.trim() === "") {
      block.push("");
      i++;
      continue;
    }
    if (leadingSpaces(line) < indent) break;
    block.push(line.slice(indent));
    i++;
  }
  while (block.length > 0 && block[block.length - 1] === "") block.pop();
  return { value: block.join("\n"), next: i };
}
function readMapping(lines, start2, indent) {
  const obj = {};
  let i = start2;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (line.trim() === "") {
      i++;
      continue;
    }
    const ind = leadingSpaces(line);
    if (ind < indent) break;
    if (ind > indent) {
      i++;
      continue;
    }
    const m = line.match(/^(\s*)([a-zA-Z_][\w-]*)\s*:\s*(.*)$/);
    if (!m) {
      i++;
      continue;
    }
    const key = m[2];
    const rawVal = (m[3] ?? "").trim();
    if (rawVal === "|") {
      const { value, next } = readBlockScalar(lines, i + 1);
      obj[key] = value;
      i = next;
      continue;
    }
    if (rawVal === "") {
      const childIndent = nextContentIndent(lines, i + 1);
      if (childIndent !== null && childIndent > indent) {
        const { value, next } = readMapping(lines, i + 1, childIndent);
        obj[key] = value;
        i = next;
        continue;
      }
      obj[key] = "";
      i++;
      continue;
    }
    if (rawVal.startsWith("[") && rawVal.endsWith("]")) {
      obj[key] = parseInlineArray(rawVal);
      i++;
      continue;
    }
    obj[key] = unquoteScalar(rawVal);
    i++;
  }
  return { value: obj, next: i };
}
function parseTaskFile(md) {
  if (!md || typeof md !== "string") {
    return { frontmatter: { id: "", title: "" }, body: "" };
  }
  const lines = md.split("\n");
  if (lines[0] && lines[0].trim() === "---") {
    const fmLines = [];
    let i = 1;
    while (i < lines.length && lines[i].trim() !== "---") {
      fmLines.push(lines[i]);
      i++;
    }
    const body = lines.slice(i + 1).join("\n").trimStart();
    const fm = parseSimpleYaml(fmLines.join("\n"));
    return { frontmatter: fm, body };
  }
  return { frontmatter: { id: "", title: "" }, body: md };
}
function normalizeStatus(status, fallback = "Backlog") {
  const value = typeof status === "string" ? status.trim() : "";
  return value || fallback;
}
function normalizePriority(priority) {
  if (typeof priority !== "string") return null;
  const value = priority.toUpperCase();
  return /^(P1|P2|P3|P4)$/.test(value) ? value : null;
}
function normalizeOwnerType(ownerType) {
  if (typeof ownerType !== "string") return "";
  const value = ownerType.toLowerCase();
  return value === "human" || value === "ai" ? value : "";
}
function taskOrder(task) {
  const value = task.frontmatter.order;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Number.MAX_SAFE_INTEGER;
}
function countChecklist(items) {
  const count = (list) => list.length > 0 ? { done: list.filter((item) => item.done).length, total: list.length } : null;
  return {
    progress: count(items.filter((item) => typeof item.question !== "number")),
    questions: count(items.filter((item) => typeof item.question === "number"))
  };
}
function taskToBoardTask(task, defaultStatus = "Backlog") {
  const { frontmatter, body } = task;
  const { subtasks } = extractSubtasks(body);
  const status = normalizeStatus(frontmatter.status, defaultStatus);
  const tags = Array.isArray(frontmatter.tags) ? frontmatter.tags.filter((tag) => typeof tag === "string" && tag.trim().length > 0) : [];
  const { id: _id, title: _title, status: _status, order: _order, rank: _rank, created: _created, updated: _updated, done_at: _doneAt, backlog_checked: _backlogChecked, archived: _archived, report: _report, comments: _comments, category: _category, element: _element, attachments: _attachments, links: _links, ...metadata } = frontmatter;
  return {
    id: frontmatter.id || "",
    title: frontmatter.title || frontmatter.id || "Untitled task",
    checked: /done|termin|closed|complet/i.test(status),
    category: taskCategory(frontmatter),
    // 📖 t96: `element:` is one value or a list; `element` keeps the first for older readers.
    element: taskElements(frontmatter.element)[0] ?? null,
    elements: taskElements(frontmatter.element),
    tags,
    assignee: typeof frontmatter.assignee === "string" && frontmatter.assignee ? frontmatter.assignee : null,
    priority: normalizePriority(frontmatter.priority),
    rank: isValidRank(frontmatter.rank) ? frontmatter.rank : null,
    ownerType: normalizeOwnerType(frontmatter.ownerType),
    ...countChecklist(subtasks),
    // 📖 Effective last-activity epoch ms — `updated` when present, `created`
    // otherwise, null on a task carrying neither. Resolved once here so every
    // consumer (Age column, age sort) agrees on the same fallback chain.
    updatedAt: taskTimestamp(frontmatter),
    dependsOn: Array.isArray(frontmatter.depends_on) ? frontmatter.depends_on.filter((d) => typeof d === "string" && d.trim().length > 0) : [],
    frontmatter: metadata
  };
}
function buildColumnsFromTasks(tasks, configuredColumns = DEFAULT_COLUMNS, doneColumn) {
  const columnNames = configuredColumns.length > 0 ? configuredColumns : DEFAULT_COLUMNS;
  const defaultStatus = columnNames[0] ?? DEFAULT_COLUMNS[0];
  const columnsByName = /* @__PURE__ */ new Map();
  const configured = columnNames.map((name) => ({ name, tasks: [] }));
  for (const column of configured) columnsByName.set(column.name.toLowerCase(), column);
  const unknownColumns = [];
  const sortedTasks = [...tasks].filter((task) => Boolean(task.frontmatter.id)).filter((task) => !isArchived(task)).sort((a, b) => {
    const rankA = isValidRank(a.frontmatter.rank) ? a.frontmatter.rank : null;
    const rankB = isValidRank(b.frontmatter.rank) ? b.frontmatter.rank : null;
    if (rankA && rankB && rankA !== rankB) return compareRanks(rankA, rankB);
    if (rankA && !rankB) return -1;
    if (!rankA && rankB) return 1;
    const byOrder = taskOrder(a) - taskOrder(b);
    if (byOrder !== 0) return byOrder;
    return a.frontmatter.id.localeCompare(b.frontmatter.id, void 0, { numeric: true });
  });
  const doneKey = doneColumn?.toLowerCase();
  const isDone = (task) => normalizeStatus(task.frontmatter.status, defaultStatus).toLowerCase() === doneKey;
  const orderedTasks = doneKey === void 0 ? sortedTasks : [
    ...sortedTasks.filter((task) => !isDone(task)),
    ...sortedTasks.filter(isDone).sort((a, b) => doneTime(b.frontmatter) - doneTime(a.frontmatter))
  ];
  for (const task of orderedTasks) {
    const status = normalizeStatus(task.frontmatter.status, defaultStatus);
    let column = columnsByName.get(status.toLowerCase());
    if (!column) {
      column = { name: status, tasks: [] };
      columnsByName.set(status.toLowerCase(), column);
      unknownColumns.push(column);
    }
    column.tasks.push(taskToBoardTask(task, defaultStatus));
  }
  return [...unknownColumns, ...configured];
}
function isArchived(task) {
  return String(task.frontmatter.archived) === "true";
}
function nextQuestionNumber(items) {
  return items.reduce((max, item) => typeof item.question === "number" && item.question > max ? item.question : max, 0) + 1;
}
function extractSubtasks(body) {
  const subtasks = [];
  if (!body || typeof body !== "string") return { subtasks, bodyWithoutSubtasks: body ?? "" };
  const lines = body.split("\n");
  const kept = [];
  let inSubtaskSection = false;
  let inQuestionSection = false;
  let inCodeFence = false;
  let joining = false;
  const keep = (line) => {
    if (joining) {
      if (line.trim() === "") return;
      if (kept.length > 0) kept.push("");
      joining = false;
    }
    kept.push(line);
  };
  const keepHeading = (line) => {
    if (inCodeFence || !OWN_HEADING.test(line)) {
      keep(line);
      return;
    }
    while (kept.length > 0 && kept[kept.length - 1].trim() === "") kept.pop();
    joining = true;
  };
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inCodeFence = !inCodeFence;
    if (SUBTASK_HEADING.test(line)) {
      inSubtaskSection = true;
      inQuestionSection = false;
      keepHeading(line);
      continue;
    }
    if (QUESTION_HEADING.test(line)) {
      inQuestionSection = true;
      inSubtaskSection = false;
      keepHeading(line);
      continue;
    }
    if (/^#{1,6}\s+/.test(line) && (inSubtaskSection || inQuestionSection)) {
      inSubtaskSection = false;
      inQuestionSection = false;
      keep(line);
      continue;
    }
    const m = line.match(/^\s*-\s+\[([ xX])\]\s*(.*)$/);
    if (m && inSubtaskSection) {
      const text = m[2]?.trim() ?? "";
      subtasks.push({ done: (m[1]?.toLowerCase() ?? "") === "x", text });
      continue;
    }
    if (m && inQuestionSection) {
      const raw = m[2]?.trim() ?? "";
      const numbered = raw.match(/^Q\.(\d+)(?:\.(\d+))?:?\s*(.*)$/i);
      const question = numbered ? Number(numbered[1]) : nextQuestionNumber(subtasks);
      const followUp = numbered?.[2] ? { followUp: Number(numbered[2]) } : {};
      subtasks.push({ done: (m[1]?.toLowerCase() ?? "") === "x", text: numbered ? (numbered[3] ?? "").trim() : raw, question, ...followUp });
      continue;
    }
    const descMatch = line.match(/^\s*\[DESC\]\s?(.*)$/);
    if (descMatch && subtasks.length > 0) {
      const subtask = subtasks[subtasks.length - 1];
      const nextLine = descMatch[1] ?? "";
      subtask.description = subtask.description === void 0 ? nextLine : `${subtask.description}
${nextLine}`;
      continue;
    }
    const answerMatch = line.match(/^\s*\[ANSWER\]\s?(.*)$/);
    if (answerMatch && subtasks.length > 0) {
      const subtask = subtasks[subtasks.length - 1];
      const nextLine = answerMatch[1] ?? "";
      subtask.answer = subtask.answer === void 0 ? nextLine : `${subtask.answer}
${nextLine}`;
      continue;
    }
    const ownItem = inSubtaskSection || inQuestionSection ? subtasks[subtasks.length - 1] : void 0;
    const fieldMatch = ownItem && line.match(/^\s*\[(CHOICE|ASSIGNEE|ASKED)\]\s*(\S+)\s*$/);
    if (fieldMatch) {
      const value = fieldMatch[2];
      if (fieldMatch[1] === "CHOICE") ownItem.choice = value;
      else if (fieldMatch[1] === "ASKED") ownItem.asked = value;
      else if (value === "human" || value === "ki") ownItem.assignee = value;
      continue;
    }
    if (ownItem) {
      const comments = ownItem.comments ?? [];
      if (readCommentLine(line, comments)) {
        ownItem.comments = comments;
        continue;
      }
    }
    const reportMatch = line.match(/^\s*\[REPORT\]\s?(.*)$/);
    if (reportMatch && subtasks.length > 0) {
      const subtask = subtasks[subtasks.length - 1];
      const nextLine = reportMatch[1] ?? "";
      subtask.report = subtask.report === void 0 ? nextLine : `${subtask.report}
${nextLine}`;
      continue;
    }
    const legacyDescMatch = line.match(/^\s+description:\s*(.+)$/);
    if (legacyDescMatch && inSubtaskSection && subtasks.length > 0) {
      const subtask = subtasks[subtasks.length - 1];
      const nextLine = legacyDescMatch[1].trim();
      subtask.description = subtask.description ? `${subtask.description}
${nextLine}` : nextLine;
      continue;
    }
    const legacyReportMatch = line.match(/^\s+report:\s*(.+)$/);
    if (legacyReportMatch && inSubtaskSection && subtasks.length > 0) {
      const subtask = subtasks[subtasks.length - 1];
      const nextLine = legacyReportMatch[1].trim();
      subtask.report = subtask.report ? `${subtask.report}
${nextLine}` : nextLine;
      continue;
    }
    keep(line);
  }
  return { subtasks, bodyWithoutSubtasks: kept.join("\n") };
}
function injectSubtasks(body, subtasks) {
  const safeBody = typeof body === "string" ? body : "";
  const safeSubtasks = Array.isArray(subtasks) ? subtasks : [];
  const detailLines = (marker, value) => {
    if (typeof value !== "string" || value.length === 0) return [];
    return value.replace(/\r\n?/g, "\n").split("\n").map((line) => `  [${marker}] ${line}`);
  };
  const isQuestion2 = (item) => typeof item.question === "number";
  const fieldLine = (marker, value) => value ? [`  [${marker}] ${value}`] : [];
  const comments = (item) => (item.comments ?? []).flatMap(commentLines).map((line) => `  ${line}`);
  const subtaskLines = safeSubtasks.filter((item) => !isQuestion2(item)).flatMap((subtask) => [
    `- [${subtask.done ? "x" : " "}] ${(subtask.text ?? "").replace(/\r?\n/g, " ")}`,
    ...fieldLine("ASSIGNEE", subtask.assignee),
    ...detailLines("DESC", subtask.description),
    ...detailLines("REPORT", subtask.report),
    ...comments(subtask)
  ]);
  const questions = safeSubtasks.filter(isQuestion2);
  const questionLines = questions.flatMap((question) => [
    `- [${question.done ? "x" : " "}] Q.${questionLabel(question)}: ${(question.text ?? "").replace(/\r?\n/g, " ")}`,
    ...fieldLine("ASKED", question.asked),
    ...fieldLine("ASSIGNEE", question.assignee),
    ...detailLines("DESC", question.description),
    ...fieldLine("CHOICE", question.choice),
    ...detailLines("ANSWER", question.answer),
    ...detailLines("REPORT", question.report),
    ...comments(question)
  ]);
  const hasQuestionSection = safeBody.split("\n").some((line) => QUESTION_HEADING.test(line));
  const withQuestions = questions.length > 0 || hasQuestionSection ? injectSection(safeBody, QUESTION_HEADING, "## Questions", questionLines, SUBTASK_HEADING) : safeBody;
  return injectSection(withQuestions, SUBTASK_HEADING, "## Subtasks", subtaskLines);
}
function injectSection(safeBody, heading, title2, itemLines, insertBefore) {
  const lines = safeBody.split("\n");
  let subtaskHeaderIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (heading.test(lines[i] ?? "")) {
      subtaskHeaderIdx = i;
      break;
    }
  }
  const subtaskLines = itemLines;
  if (subtaskHeaderIdx === -1) {
    if (subtaskLines.length === 0) return safeBody;
    const beforeIdx = insertBefore ? lines.findIndex((line) => insertBefore.test(line)) : -1;
    if (beforeIdx !== -1) {
      const head = lines.slice(0, beforeIdx).join("\n").trimEnd();
      const tail = lines.slice(beforeIdx).join("\n");
      return `${head ? `${head}

` : ""}${title2}

${subtaskLines.join("\n")}

${tail}`;
    }
    const prefix = safeBody.trim() ? safeBody.replace(/(\r?\n[ \t]*)+$/, "") : "";
    return `${prefix ? `${prefix}

` : ""}${title2}

${subtaskLines.join("\n")}`;
  }
  let sectionEndIdx = subtaskHeaderIdx + 1;
  while (sectionEndIdx < lines.length && !/^#{1,6}\s+/.test(lines[sectionEndIdx] ?? "")) {
    sectionEndIdx++;
  }
  const preservedSectionLines = lines.slice(subtaskHeaderIdx + 1, sectionEndIdx).filter((line) => !/^\s*-\s+\[([ xX])\]\s*/.test(line) && !/^\s*\[(DESC|REPORT|ANSWER|CHOICE|ASSIGNEE|ASKED|COMMENT(?: [^\]]*)?)\]\s?/i.test(line) && !/^\s+(description|report):\s*/i.test(line));
  while (preservedSectionLines[0]?.trim() === "") preservedSectionLines.shift();
  while (preservedSectionLines[preservedSectionLines.length - 1]?.trim() === "") preservedSectionLines.pop();
  const suffixLines = lines.slice(sectionEndIdx);
  while (suffixLines[0]?.trim() === "") suffixLines.shift();
  if (subtaskLines.length === 0 && preservedSectionLines.length === 0) {
    const prefix = lines.slice(0, subtaskHeaderIdx).join("\n").trimEnd();
    const suffix2 = suffixLines.join("\n");
    return `${prefix}${prefix && suffix2 ? "\n\n" : ""}${suffix2}`;
  }
  const before = lines.slice(0, subtaskHeaderIdx + 1).join("\n");
  const sectionParts = subtaskLines.length > 0 ? [subtaskLines.join("\n"), ...preservedSectionLines.length > 0 ? [preservedSectionLines.join("\n")] : []] : [preservedSectionLines.join("\n")];
  const section2 = sectionParts.filter(Boolean).join("\n\n");
  const suffix = suffixLines.join("\n");
  return `${before}

${section2}${suffix ? `

${suffix}` : ""}`;
}
var SUBTASK_HEADING, QUESTION_HEADING, OWN_HEADING;
var init_parser = __esm({
  "src/lib/parser.ts"() {
    "use strict";
    init_elements();
    init_types();
    init_task_meta();
    init_task_title_category();
    init_rank();
    init_done_date();
    init_comments();
    init_questions();
    SUBTASK_HEADING = /^#{1,6}\s+(subtasks?|sous[- ]t[âa]ches?|crit[èe]res?)/i;
    QUESTION_HEADING = /^#{1,6}\s+questions?\s*$/i;
    OWN_HEADING = /^## (Subtasks|Questions)\s*$/;
  }
});

// src/lib/serializer.ts
function serializeTaskFile(frontmatter, body) {
  const lines = ["---"];
  if (frontmatter && typeof frontmatter === "object") {
    for (const [k, v] of Object.entries(frontmatter)) {
      serializeValue(k, v, lines, 0);
    }
  }
  lines.push("---");
  lines.push("");
  lines.push((body ?? "").trim());
  lines.push("");
  return lines.join("\n");
}
function serializeValue(key, value, lines, indent) {
  const pad = " ".repeat(indent);
  if (value === null || value === void 0 || value === "") return;
  if (Array.isArray(value)) {
    if (value.length === 0) return;
    lines.push(`${pad}${key}: [${value.join(", ")}]`);
    return;
  }
  if (typeof value === "string") {
    const list = indent === 0 && (key === "attachments" || key === "links" || key === "sessions" || key === "comments") && !value.endsWith("\n");
    if (list || value.includes("\n")) {
      lines.push(`${pad}${key}: |`);
      const childPad = " ".repeat(indent + 2);
      for (const l of value.split("\n")) lines.push(l === "" ? "" : `${childPad}${l}`);
    } else {
      lines.push(`${pad}${key}: ${value}`);
    }
    return;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    lines.push(`${pad}${key}: ${value}`);
    return;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value).filter(([, v]) => v !== null && v !== void 0 && v !== "");
    if (entries.length === 0) return;
    lines.push(`${pad}${key}:`);
    for (const [ck, cv] of entries) serializeValue(ck, cv, lines, indent + 2);
    return;
  }
}
var init_serializer = __esm({
  "src/lib/serializer.ts"() {
    "use strict";
  }
});

// src/lib/task-filename.ts
function byCodeUnit(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
function normalizeCategorySegment(raw) {
  if (typeof raw !== "string") return null;
  const ascii = raw.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!ascii) return null;
  if (ascii.length > CATEGORY_MAX_LENGTH) {
    const segments = ascii.slice(0, CATEGORY_MAX_LENGTH).replace(/_[^_]*$/, "");
    return segments.length >= 2 ? segments : ascii.slice(0, CATEGORY_MAX_LENGTH);
  }
  return CATEGORY_LIKE.test(ascii) ? ascii : null;
}
function categorySegmentFromTitle(title2) {
  if (typeof title2 !== "string" || !title2.trim()) return null;
  return normalizeCategorySegment(parseTaskTitle(title2).category);
}
function categorySegmentFromFrontmatter(frontmatter) {
  return normalizeCategorySegment(taskCategory(frontmatter));
}
function slugifyTitle(title2, maxWords = SLUG_MAX_WORDS) {
  if (typeof title2 !== "string" || !title2.trim()) return "";
  if (!Number.isFinite(maxWords) || maxWords < 1) return "";
  const { cleanTitle } = parseTaskTitle(title2);
  let text = cleanTitle.trim() || title2;
  for (const [pattern, replacement] of TRANSLITERATIONS) text = text.replace(pattern, replacement);
  const ascii = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (!ascii) return "";
  const words = ascii.split(" ").filter(Boolean).map((w) => w.slice(0, SLUG_MAX_WORD_LENGTH));
  const meaningful = words.filter((w) => !STOP_WORDS.has(w));
  const chosen = (meaningful.length ? meaningful : words).slice(0, Math.floor(maxWords));
  let slug = chosen.join(SLUG_SEPARATOR);
  if (slug.length > SLUG_MAX_LENGTH) {
    slug = slug.slice(0, SLUG_MAX_LENGTH).replace(/_+[^_]*$/, "");
    if (!slug) slug = chosen[0].slice(0, SLUG_MAX_LENGTH);
  }
  return slug.replace(/^_+|_+$/g, "");
}
function buildTaskFilename(id, title2, category, takenFilenames = [], mode = "descriptive") {
  const safeId = String(id ?? "").trim();
  if (!safeId) throw new Error("buildTaskFilename requires a task id");
  if (/[\\/]|^\.+$/.test(safeId)) throw new Error(`Unsafe task id for a filename: ${safeId}`);
  if (mode === "id") return `${safeId}.md`;
  const sluggable = ID_LIKE.test(safeId);
  const categorySegment = sluggable ? normalizeCategorySegment(category ?? null) ?? categorySegmentFromTitle(title2 ?? "") : null;
  const slug = sluggable ? slugifyTitle(title2 ?? "") : "";
  let body;
  if (categorySegment && slug) body = `${categorySegment}${SLUG_SEPARATOR}${slug}`;
  else if (categorySegment) body = categorySegment;
  else if (slug) body = slug;
  else body = "";
  const candidate = body ? `${safeId}${SLUG_SEPARATOR}${body}.md` : `${safeId}.md`;
  if (!takenFilenames.length) return candidate;
  const taken = new Set(takenFilenames.map((f) => f.toLowerCase()));
  if (!taken.has(candidate.toLowerCase())) return candidate;
  const stem = candidate.slice(0, -3);
  for (let n2 = 2; n2 < 1e3; n2 += 1) {
    const next = `${stem}${SLUG_SEPARATOR}${n2}.md`;
    if (!taken.has(next.toLowerCase())) return next;
  }
  throw new Error(`Could not find a free filename for task ${safeId}`);
}
function isTaskFilename(name) {
  if (typeof name !== "string") return false;
  if (!name.toLowerCase().endsWith(".md")) return false;
  if (name.startsWith(".") || name.includes("/") || name.includes("\\")) return false;
  const base = name.slice(0, -3);
  if (!base || base === "." || base === "..") return false;
  return /^[A-Za-z0-9._-]+$/.test(base);
}
function parseTaskFilename(name) {
  if (!isTaskFilename(name)) return null;
  const base = name.slice(0, -3);
  const cut = base.indexOf(SLUG_SEPARATOR);
  const idPrefix = cut > 0 ? base.slice(0, cut) : null;
  const slug = idPrefix !== null ? base.slice(cut + 1) : null;
  if (idPrefix === null || cut === base.length - 1 || !ID_LIKE.test(idPrefix)) {
    return { base, idPrefix: null, slug: null, candidateIds: [base], category: null };
  }
  let category = null;
  let slugOnly = slug;
  if (slug) {
    const slugStart = slug.search(/[a-z0-9]/);
    if (slugStart > 0 && /^[A-Z0-9_-]+$/.test(slug.slice(0, slugStart).replace(/_+$/, ""))) {
      const candidate = slug.slice(0, slugStart).replace(/_+$/, "");
      if (/[A-Z]/.test(candidate)) {
        category = candidate;
        slugOnly = slug.slice(slugStart);
      }
    }
  }
  return {
    base,
    idPrefix,
    slug: slugOnly || null,
    candidateIds: [base, idPrefix],
    category
  };
}
function taskIdFromFilename(name) {
  const info2 = parseTaskFilename(name);
  return info2 ? info2.idPrefix ?? info2.base : null;
}
function resolveTaskFilename(id, filenames) {
  const wanted = String(id ?? "").trim();
  if (!wanted) return null;
  const parsed = filenames.map((name) => ({ name, info: parseTaskFilename(name) })).filter((entry) => entry.info !== null).sort((a, b) => byCodeUnit(a.name, b.name));
  const pick = (matches, exact) => {
    if (!matches.length) return null;
    const [best, ...rest] = matches;
    return {
      filename: best.name,
      id: wanted,
      slug: best.info.slug,
      exact,
      ambiguousWith: rest.map((m) => m.name)
    };
  };
  const exactMatches = parsed.filter((e) => e.info.base === wanted);
  if (exactMatches.length) {
    const others = parsed.filter((e) => e.info.base !== wanted && e.info.idPrefix === wanted);
    const match = pick(exactMatches, true);
    return { ...match, ambiguousWith: [...match.ambiguousWith, ...others.map((o) => o.name)] };
  }
  const prefixMatches = parsed.filter((e) => e.info.idPrefix === wanted);
  if (prefixMatches.length) return pick(prefixMatches, false);
  const lower = wanted.toLowerCase();
  const exactCi = parsed.filter((e) => e.info.base.toLowerCase() === lower);
  if (exactCi.length) return pick(exactCi, true);
  const prefixCi = parsed.filter((e) => e.info.idPrefix?.toLowerCase() === lower);
  if (prefixCi.length) return pick(prefixCi, false);
  return null;
}
function hasDescriptiveSlug(name) {
  return parseTaskFilename(name)?.slug != null;
}
var SLUG_MAX_WORDS, SLUG_MAX_LENGTH, SLUG_MAX_WORD_LENGTH, CATEGORY_MAX_LENGTH, CATEGORY_LIKE, SLUG_SEPARATOR, ID_LIKE, TRANSLITERATIONS, STOP_WORDS;
var init_task_filename = __esm({
  "src/lib/task-filename.ts"() {
    "use strict";
    init_task_title_category();
    SLUG_MAX_WORDS = 3;
    SLUG_MAX_LENGTH = 48;
    SLUG_MAX_WORD_LENGTH = 20;
    CATEGORY_MAX_LENGTH = 32;
    CATEGORY_LIKE = /^[A-Z0-9_-]+$/;
    SLUG_SEPARATOR = "_";
    ID_LIKE = /^(?=.*\d)[A-Za-z0-9-]+$/;
    TRANSLITERATIONS = [
      [/ß/g, "ss"],
      [/æ/g, "ae"],
      [/œ/g, "oe"],
      [/ø/g, "o"],
      [/å/g, "a"],
      [/ð/g, "d"],
      [/þ/g, "th"],
      [/ł/g, "l"],
      [/đ/g, "d"],
      [/ħ/g, "h"],
      [/ı/g, "i"],
      [/ŋ/g, "n"]
    ];
    STOP_WORDS = /* @__PURE__ */ new Set([
      // English
      "a",
      "an",
      "and",
      "are",
      "as",
      "at",
      "be",
      "but",
      "by",
      "for",
      "from",
      "in",
      "into",
      "is",
      "it",
      "its",
      "of",
      "on",
      "onto",
      "or",
      "our",
      "that",
      "the",
      "their",
      "then",
      "there",
      "this",
      "to",
      "we",
      "when",
      "with",
      "without",
      // French
      "au",
      "aux",
      "avec",
      "ce",
      "ces",
      "dans",
      "de",
      "des",
      "du",
      "en",
      "et",
      "il",
      "la",
      "le",
      "les",
      "leur",
      "ne",
      "ou",
      "par",
      "pas",
      "pour",
      "que",
      "qui",
      "sa",
      "sans",
      "se",
      "ses",
      "son",
      "sur",
      "un",
      "une",
      "y"
    ]);
  }
});

// src/cli/lib/config.ts
import { readFileSync as readFileSync3, existsSync as existsSync3, readdirSync, statSync as statSync2 } from "fs";
import { join as join3 } from "path";
function loadConfig(kandownDir) {
  const configPath = join3(kandownDir, "kandown.json");
  if (!existsSync3(configPath)) return normalizeKandownConfig(void 0);
  let raw;
  try {
    raw = JSON.parse(readFileSync3(configPath, "utf8"));
  } catch (e) {
    const err3 = e;
    if (err3.code === "ENOENT") return normalizeKandownConfig(void 0);
    console.warn(`[kandown] kandown.json is corrupted, using defaults: ${e.message}`);
    return normalizeKandownConfig(void 0);
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    console.warn("[kandown] kandown.json must be a JSON object, using defaults.");
  }
  return normalizeKandownConfig(raw);
}
function saveConfig(kandownDir, config) {
  const configPath = join3(kandownDir, "kandown.json");
  atomicWriteFileSync(configPath, JSON.stringify(config, null, 2) + "\n");
}
var init_config2 = __esm({
  "src/cli/lib/config.ts"() {
    "use strict";
    init_atomic_write();
    init_config();
  }
});

// src/cli/lib/board-reader.ts
import { existsSync as existsSync4, readdirSync as readdirSync2, readFileSync as readFileSync4, mkdirSync as mkdirSync2, renameSync as renameSync2, unlinkSync as unlinkSync4 } from "fs";
import { dirname as dirname3, join as join4, sep, basename } from "path";
function getProjectRoot(kandownDir) {
  return dirname3(kandownDir);
}
function getTasksDir(kandownDir) {
  return join4(getProjectRoot(kandownDir), "tasks");
}
function listTaskFilenames(directory) {
  if (!existsSync4(directory)) return [];
  try {
    return readdirSync2(directory).filter(isTaskFilename);
  } catch {
    return [];
  }
}
function listTaskIds(kandownDir) {
  const tasksDir = getTasksDir(kandownDir);
  const owners = /* @__PURE__ */ new Map();
  for (const directory of [tasksDir, join4(tasksDir, "archive")]) {
    for (const name of listTaskFilenames(directory).sort()) {
      const id = taskIdFromFilename(name);
      if (!id) continue;
      const owner = owners.get(id);
      if (owner) {
        if (owner !== name) {
          console.error(`[kandown] Two files claim task ${id}: using ${owner}, ignoring ${name}`);
        }
        continue;
      }
      owners.set(id, name);
    }
  }
  return [...owners.keys()].sort((a, b) => a.localeCompare(b, void 0, { numeric: true }));
}
function findTaskPath(kandownDir, taskId) {
  if (!/^[a-zA-Z0-9_-]+$/.test(taskId)) return null;
  const tasksDir = getTasksDir(kandownDir);
  for (const directory of [tasksDir, join4(tasksDir, "archive")]) {
    const match = resolveTaskFilename(taskId, listTaskFilenames(directory));
    if (!match) continue;
    if (match.ambiguousWith.length) {
      console.error(`[kandown] Task ${taskId} is claimed by several files, using ${match.filename} (also: ${match.ambiguousWith.join(", ")})`);
    }
    return join4(directory, match.filename);
  }
  return null;
}
function newTaskFilePath(kandownDir, id, title2, category) {
  const tasksDir = getTasksDir(kandownDir);
  const mode = loadConfig(kandownDir).board.taskFilenames;
  return join4(tasksDir, buildTaskFilename(id, title2, category, listTaskFilenames(tasksDir), mode));
}
function writeTaskContent(kandownDir, id, content, options = {}) {
  const useGit = options.useGit !== false;
  const tasksDir = getTasksDir(kandownDir);
  const previousPath = findTaskPath(kandownDir, id);
  const previousDir = previousPath ? dirname3(previousPath) : tasksDir;
  const previousName = previousPath ? basename(previousPath) : null;
  const parsed = parseTaskFile(content);
  const fm = parsed.frontmatter;
  const parsedTitle = fm.title;
  const mode = loadConfig(kandownDir).board.taskFilenames;
  const expectedName = buildTaskFilename(
    id,
    parsedTitle,
    categorySegmentFromFrontmatter(fm),
    listTaskFilenames(previousDir),
    mode
  );
  let writeDir = previousDir;
  let writeName = previousName ?? expectedName;
  if (mode !== "id" && previousName && previousName !== expectedName) {
    const previousParsed = parseTaskFilename(previousName);
    const nextCategory = categorySegmentFromFrontmatter(fm);
    const previousCategory = previousParsed?.category ?? null;
    if (previousCategory !== nextCategory) {
      if (existsSync4(join4(writeDir, expectedName))) {
        throw new Error(`Cannot rename ${id}: ${expectedName} already exists in ${writeDir}`);
      }
      const from = join4(writeDir, previousName);
      const to = join4(writeDir, expectedName);
      if (useGit && isTrackedByGit(from)) {
        renameFileViaGit(from, to);
      } else {
        renameSync2(from, to);
      }
      writeName = expectedName;
    }
  } else if (!previousName) {
    writeName = expectedName;
    if (!existsSync4(writeDir)) mkdirSync2(writeDir, { recursive: true });
  }
  const finalPath = join4(writeDir, writeName);
  atomicWriteFileSync(finalPath, content);
  return { path: finalPath, previousPath };
}
function isTrackedByGit(path) {
  const res = __require("child_process").spawnSync(
    "git",
    ["ls-files", "--error-unmatch", "--", basename(path)],
    { cwd: dirname3(path), encoding: "utf8", stdio: ["ignore", "ignore", "ignore"] }
  );
  return res.status === 0;
}
function renameFileViaGit(from, to) {
  const res = __require("child_process").spawnSync(
    "git",
    ["mv", "--", basename(from), basename(to)],
    { cwd: dirname3(from), encoding: "utf8", stdio: ["ignore", "ignore", "pipe"] }
  );
  if (res.status !== 0) {
    renameSync2(from, to);
  }
}
function readBoard(kandownDir) {
  const config = loadConfig(kandownDir);
  const ids = listTaskIds(kandownDir);
  const tasks = [];
  for (const id of ids) {
    try {
      const task = readTask(kandownDir, id, config.board.columns[0]);
      tasks.push({
        ...task,
        frontmatter: {
          ...task.frontmatter,
          id: task.frontmatter.id || id,
          status: task.frontmatter.status || config.board.columns[0] || "Backlog"
        }
      });
    } catch (e) {
      console.error(`[kandown] Failed to read task ${id}:`, e.message);
    }
  }
  return {
    frontmatter: null,
    title: "Project Kanban",
    columns: buildColumnsFromTasks(tasks, config.board.columns, terminalStatus(config))
  };
}
function readTask(kandownDir, taskId, defaultStatus) {
  const fallback = defaultStatus || loadConfig(kandownDir).board.columns[0] || "Backlog";
  const taskPath = findTaskPath(kandownDir, taskId);
  if (!taskPath) {
    return {
      frontmatter: { id: taskId, title: `Task ${taskId}`, status: fallback },
      body: ""
    };
  }
  const content = readFileSync4(taskPath, "utf8");
  const parsed = parseTaskFile(content);
  const tasksDir = getTasksDir(kandownDir);
  const inArchive = taskPath.startsWith(join4(tasksDir, "archive") + sep);
  const archived = inArchive || isArchived(parsed);
  return {
    ...parsed,
    frontmatter: {
      ...parsed.frontmatter,
      id: parsed.frontmatter.id || taskId,
      status: parsed.frontmatter.status || fallback,
      // Normalize to a real boolean so JSON serializers and `=== true`
      // checks both behave consistently downstream.
      archived: archived ? true : parsed.frontmatter.archived
    }
  };
}
function writeReturnedTask(kandownDir, taskId, path, verdict) {
  const previousContent = readFileSync4(path, "utf8");
  const { frontmatter, body } = readTask(kandownDir, taskId);
  const newContent = serializeTaskFile(stampUpdated(returnedFrontmatter(frontmatter, taskId, verdict)), body);
  atomicWriteFileSync(path, newContent);
  pushUndo(kandownDir, { type: "move", taskId, path, previousContent, newContent, timestamp: Date.now() });
}
function moveTaskToColumnDetailed(kandownDir, taskId, targetColumn) {
  const taskPath = findTaskPath(kandownDir, taskId);
  if (!taskPath) {
    return { ok: false, reason: "not-found", blockedBy: [], message: `Task not found: ${taskId}` };
  }
  try {
    const parsed = readTask(kandownDir, taskId);
    const cfg = loadConfig(kandownDir);
    const ids = listTaskIds(kandownDir);
    const allTasks = ids.map((id) => {
      try {
        return readTask(kandownDir, id);
      } catch {
        return null;
      }
    }).filter((t) => t !== null);
    const snap = resolveDependencyStatus(allTasks, cfg);
    const verdict = resolveTransition(parsed, targetColumn, snap, cfg);
    if (!verdict.allowed) {
      return {
        ok: false,
        reason: "blocked",
        blockedBy: [...verdict.blockedBy],
        message: `Cannot move ${taskId} to ${targetColumn}: blocked by ${verdict.blockedBy.join(", ")}`
      };
    }
    const dodVerdict = resolveDodGate({
      id: taskId,
      status: parsed.frontmatter.status || cfg.board.columns[0] || "Backlog",
      progress: taskToBoardTask(parsed).progress,
      sessions: parsed.frontmatter.sessions
    }, targetColumn, cfg);
    if (!dodVerdict.allowed) {
      if (dodVerdict.kind === "no-dods") writeReturnedTask(kandownDir, taskId, taskPath, dodVerdict);
      return { ok: false, reason: dodVerdict.kind, blockedBy: [], message: dodVerdict.message };
    }
    const prevContent = readFileSync4(taskPath, "utf8");
    const newContent = serializeTaskFile(stampUpdated(withDoneDate({
      ...parsed.frontmatter,
      id: taskId,
      status: targetColumn
    }, parsed.frontmatter.status, cfg)), parsed.body);
    atomicWriteFileSync(taskPath, newContent);
    pushUndo(kandownDir, {
      type: "move",
      taskId,
      path: taskPath,
      previousContent: prevContent,
      newContent,
      timestamp: Date.now()
    });
    return { ok: true, blockedBy: [], message: "" };
  } catch (e) {
    return {
      ok: false,
      reason: "write-failed",
      blockedBy: [],
      message: `Failed to move task ${taskId} to ${targetColumn}: ${e.message}`
    };
  }
}
function moveTaskToColumn(kandownDir, taskId, targetColumn) {
  const outcome = moveTaskToColumnDetailed(kandownDir, taskId, targetColumn);
  if (!outcome.ok && outcome.reason !== "not-found") {
    console.error(`[kandown] ${outcome.message}`);
  }
  return outcome.ok;
}
function assignTaskToAgent(kandownDir, taskId, agentId) {
  const taskPath = findTaskPath(kandownDir, taskId);
  if (!taskPath) return false;
  try {
    const parsed = readTask(kandownDir, taskId);
    if (parsed.frontmatter.assignee === agentId) return true;
    const prevContent = readFileSync4(taskPath, "utf8");
    const newContent = serializeTaskFile(stampUpdated({
      ...parsed.frontmatter,
      id: taskId,
      assignee: agentId
    }), parsed.body);
    atomicWriteFileSync(taskPath, newContent);
    pushUndo(kandownDir, {
      type: "move",
      taskId,
      path: taskPath,
      previousContent: prevContent,
      newContent,
      timestamp: Date.now()
    });
    return true;
  } catch (e) {
    console.error(`[kandown] Failed to assign task ${taskId} to ${agentId}:`, e.message);
    return false;
  }
}
function pushUndo(kandownDir, record) {
  try {
    const undoDir = join4(kandownDir, ".undo");
    if (!existsSync4(undoDir)) mkdirSync2(undoDir, { recursive: true });
    const logPath = join4(undoDir, "log.json");
    let list = [];
    if (existsSync4(logPath)) {
      try {
        list = JSON.parse(readFileSync4(logPath, "utf8"));
      } catch {
        list = [];
      }
    }
    list.unshift(record);
    if (list.length > 50) list = list.slice(0, 50);
    atomicWriteFileSync(logPath, JSON.stringify(list, null, 2));
  } catch {
  }
}
function undoLastActionDetailed(kandownDir) {
  let list = [];
  let record;
  try {
    const logPath = join4(kandownDir, ".undo", "log.json");
    if (!existsSync4(logPath)) return { ok: false, reason: "empty" };
    list = JSON.parse(readFileSync4(logPath, "utf8"));
    if (!list || list.length === 0) return { ok: false, reason: "empty" };
    record = list[0];
    const currentContent = existsSync4(record.path) ? readFileSync4(record.path, "utf8") : null;
    const drifted = currentContent === null ? record.newContent !== null : record.newContent === null || currentContent !== record.newContent;
    if (drifted) return { ok: false, reason: "drifted", record };
    list.shift();
    atomicWriteFileSync(logPath, JSON.stringify(list, null, 2));
    if (record.previousContent === null) {
      if (existsSync4(record.path)) unlinkSync4(record.path);
    } else {
      const dir = dirname3(record.path);
      if (!existsSync4(dir)) mkdirSync2(dir, { recursive: true });
      atomicWriteFileSync(record.path, record.previousContent);
      if (record.newContent !== null && record.path.includes("/archive/")) {
        const activePath = record.path.replace("/archive/", "/");
        if (existsSync4(activePath)) unlinkSync4(activePath);
      }
    }
    return { ok: true, record };
  } catch {
    return { ok: false, reason: record ? "write-failed" : "empty", record };
  }
}
function createTaskInBoard(kandownDir, rawInput, status) {
  const tasksDir = getTasksDir(kandownDir);
  if (!existsSync4(tasksDir)) mkdirSync2(tasksDir, { recursive: true });
  const ids = listTaskIds(kandownDir);
  let maxN = 0;
  for (const id of ids) {
    const m = id.match(/^t(\d+)$/i);
    if (m) {
      const n2 = parseInt(m[1], 10);
      if (Number.isFinite(n2) && n2 > maxN) maxN = n2;
    }
  }
  const newId = `t${maxN + 1}`;
  const config = loadConfig(kandownDir);
  const targetStatus = status || (config.board.columns[0] ?? "Backlog");
  let text = rawInput.trim();
  let priority;
  const tags = [];
  let assignee;
  let due;
  const depends_on = [];
  text = text.replace(/(?:^|\s)p([1-4])(?:\s|$)/i, (_, level) => {
    priority = `P${level}`;
    return " ";
  });
  text = text.replace(/(?:^|\s)#([a-zA-Z0-9_-]+)/g, (_, tag) => {
    tags.push(tag.toLowerCase());
    return " ";
  });
  text = text.replace(/(?:^|\s)@([a-zA-Z0-9_-]+)/g, (_, user) => {
    assignee = user;
    return " ";
  });
  text = text.replace(/(?:^|\s)due:([^\s]+)/i, (_, d) => {
    due = d;
    return " ";
  });
  text = text.replace(/(?:^|\s)\+([a-zA-Z0-9_-]+)/g, (_, depId) => {
    depends_on.push(depId);
    return " ";
  });
  const title2 = text.replace(/\s+/g, " ").trim() || rawInput;
  const { category, cleanTitle } = parseTaskTitle(title2);
  const rank = rankAfterAll(ids.map((id) => {
    try {
      return readTask(kandownDir, id).frontmatter.rank;
    } catch {
      return null;
    }
  }));
  const fm = stampUpdated(withDoneDate({
    id: newId,
    rank,
    title: category ? cleanTitle : title2,
    status: targetStatus,
    created: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)
  }, void 0, loadConfig(kandownDir)));
  if (category) fm.category = category;
  if (priority) fm.priority = priority;
  if (assignee) fm.assignee = assignee;
  if (tags.length > 0) fm.tags = tags;
  if (due) fm.due = due;
  if (depends_on.length > 0) fm.depends_on = depends_on;
  const content = serializeTaskFile(fm, "");
  const taskPath = newTaskFilePath(kandownDir, newId, title2);
  atomicWriteFileSync(taskPath, content);
  pushUndo(kandownDir, {
    type: "create",
    taskId: newId,
    path: taskPath,
    previousContent: null,
    newContent: content,
    timestamp: Date.now()
  });
  return newId;
}
function archiveTaskInBoard(kandownDir, taskId) {
  const tasksDir = getTasksDir(kandownDir);
  const match = resolveTaskFilename(taskId, listTaskFilenames(tasksDir));
  if (!match) return false;
  const taskPath = join4(tasksDir, match.filename);
  if (!existsSync4(taskPath)) return false;
  try {
    const prevContent = readFileSync4(taskPath, "utf8");
    const archiveDir = join4(tasksDir, "archive");
    if (!existsSync4(archiveDir)) mkdirSync2(archiveDir, { recursive: true });
    const parsed = readTask(kandownDir, taskId);
    const newContent = serializeTaskFile(stampUpdated({
      ...parsed.frontmatter,
      id: taskId,
      archived: true
    }), parsed.body);
    const destPath = join4(archiveDir, match.filename);
    atomicWriteFileSync(destPath, newContent);
    unlinkSync4(taskPath);
    pushUndo(kandownDir, {
      type: "archive",
      taskId,
      path: destPath,
      previousContent: prevContent,
      newContent,
      timestamp: Date.now()
    });
    return true;
  } catch {
    return false;
  }
}
function assignMissingRanks(kandownDir) {
  const tasks = listTaskIds(kandownDir).flatMap((id) => {
    try {
      return [{ id, task: readTask(kandownDir, id) }];
    } catch {
      return [];
    }
  });
  const unranked = tasks.filter(({ task }) => !isValidRank(task.frontmatter.rank)).sort((a, b) => a.id.localeCompare(b.id, void 0, { numeric: true }));
  let last = rankAfterAll(tasks.map(({ task }) => task.frontmatter.rank));
  const written = [];
  for (const [index, { id, task }] of unranked.entries()) {
    const path = findTaskPath(kandownDir, id);
    if (!path) continue;
    const rank = index === 0 ? last : generateKeyBetween(last, null);
    last = rank;
    atomicWriteFileSync(path, serializeTaskFile({ ...task.frontmatter, id, rank }, task.body));
    written.push(id);
  }
  return written;
}
var init_board_reader = __esm({
  "src/cli/lib/board-reader.ts"() {
    "use strict";
    init_dependencies();
    init_done_date();
    init_dod_gate();
    init_atomic_write();
    init_parser();
    init_serializer();
    init_task_meta();
    init_task_filename();
    init_task_title_category();
    init_config2();
    init_rank();
  }
});

// src/cli/lib/agent-migration.ts
import { createHash as createHash2 } from "crypto";
import {
  existsSync as existsSync8,
  mkdirSync as mkdirSync6,
  readFileSync as readFileSync9,
  renameSync as renameSync5,
  unlinkSync as unlinkSync6
} from "fs";
import { homedir as homedir5 } from "os";
import { basename as basename2, extname, join as join10, resolve as resolve3 } from "path";
function sha256(path) {
  return createHash2("sha256").update(readFileSync9(path)).digest("hex");
}
function migrateInstructionFile(directory, scope) {
  const oldPath = join10(directory, "instructions.md");
  const newPath = join10(directory, "kandown_work.md");
  if (!existsSync8(oldPath)) return [];
  if (existsSync8(newPath)) {
    return [{
      severity: "warning",
      code: "instruction-conflict",
      message: `Kept both instruction files because ${newPath} already exists.`,
      path: oldPath,
      destination: newPath,
      scope
    }];
  }
  renameSync5(oldPath, newPath);
  return [{
    severity: "info",
    code: "instruction-renamed",
    message: `Moved ${oldPath} to ${newPath}.`,
    path: oldPath,
    destination: newPath,
    scope
  }];
}
function collisionSafePath(directory, fileName) {
  const extension = extname(fileName);
  const stem = basename2(fileName, extension);
  let candidate = join10(directory, fileName);
  let suffix = 1;
  while (existsSync8(candidate)) {
    candidate = join10(directory, `${stem}.${suffix}${extension}`);
    suffix += 1;
  }
  return candidate;
}
function migrateLegacyAgentDocs(kandownDir, knownHashes) {
  const events = [];
  for (const fileName of LEGACY_AGENT_DOCS) {
    const legacyPath = join10(kandownDir, fileName);
    if (!existsSync8(legacyPath)) continue;
    if (knownHashes.has(sha256(legacyPath))) {
      unlinkSync6(legacyPath);
      events.push({
        severity: "info",
        code: "generated-doc-removed",
        message: `Removed known generated agent document ${legacyPath}.`,
        path: legacyPath
      });
      continue;
    }
    const backupDir = join10(kandownDir, "legacy-agent-docs");
    mkdirSync6(backupDir, { recursive: true });
    const backupPath = collisionSafePath(backupDir, fileName);
    renameSync5(legacyPath, backupPath);
    events.push({
      severity: "warning",
      code: "legacy-doc-backed-up",
      message: `Preserved edited agent document at ${backupPath}.`,
      path: legacyPath,
      destination: backupPath
    });
  }
  return events;
}
function splitPreservingLineEndings(content) {
  const lines = [];
  let start2 = 0;
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    if (character !== "\n" && character !== "\r") continue;
    const isCrLf = character === "\r" && content[index + 1] === "\n";
    const ending = isCrLf ? "\r\n" : character;
    lines.push({ body: content.slice(start2, index), ending });
    if (isCrLf) index += 1;
    start2 = index + 1;
  }
  if (start2 < content.length) {
    lines.push({ body: content.slice(start2), ending: "" });
  }
  return lines;
}
function preferredLineEnding(content) {
  const firstCrLf = content.indexOf("\r\n");
  const firstLf = content.indexOf("\n");
  const firstCr = content.indexOf("\r");
  if (firstCrLf >= 0 && (firstLf < 0 || firstCrLf <= firstLf)) return "\r\n";
  if (firstLf >= 0) return "\n";
  if (firstCr >= 0) return "\r";
  return "\n";
}
function migrateAgentInstructions(kandownDir, options = {}) {
  const events = [];
  const projectDirectory = resolve3(kandownDir);
  const globalDirectory = resolve3(options.homeDir ?? homedir5(), ".kandown");
  events.push(...migrateInstructionFile(projectDirectory, "project"));
  events.push(...migrateLegacyAgentDocs(
    projectDirectory,
    options.knownHashes ?? DEFAULT_KNOWN_HASHES
  ));
  if (globalDirectory !== projectDirectory) {
    events.push(...migrateInstructionFile(globalDirectory, "global"));
  }
  return events;
}
function ensureAgentBootstrap(projectRoot) {
  const agentsPath = join10(projectRoot, "AGENTS.md");
  if (!existsSync8(agentsPath)) {
    atomicWriteFileSync(agentsPath, `${AGENT_BOOTSTRAP_LINE}
`);
    return [{
      severity: "info",
      code: "bootstrap-created",
      message: `Created ${agentsPath} with the Kandown bootstrap instruction.`,
      path: agentsPath
    }];
  }
  const content = readFileSync9(agentsPath, "utf8");
  const lines = splitPreservingLineEndings(content);
  const markedIndexes = lines.map((line, index) => line.body.includes(AGENT_BOOTSTRAP_MARKER) ? index : -1).filter((index) => index >= 0);
  if (markedIndexes.length === 0) {
    const ending = preferredLineEnding(content);
    const separator = content.length > 0 && !content.endsWith("\n") && !content.endsWith("\r") ? ending : "";
    atomicWriteFileSync(agentsPath, `${content}${separator}${AGENT_BOOTSTRAP_LINE}${ending}`);
    return [{
      severity: "info",
      code: "bootstrap-appended",
      message: `Appended the Kandown bootstrap instruction to ${agentsPath}.`,
      path: agentsPath
    }];
  }
  const firstMarkedIndex = markedIndexes[0];
  const leadingBom = lines[firstMarkedIndex].body.startsWith("\uFEFF") ? "\uFEFF" : "";
  const managedBody = `${leadingBom}${AGENT_BOOTSTRAP_LINE}`;
  const isCurrent = markedIndexes.length === 1 && lines[firstMarkedIndex].body === managedBody;
  if (isCurrent) return [];
  const repaired = lines.filter((_, index) => index === firstMarkedIndex || !markedIndexes.includes(index)).map((line, index) => ({
    ...line,
    body: index === firstMarkedIndex ? managedBody : line.body
  })).map((line) => `${line.body}${line.ending}`).join("");
  atomicWriteFileSync(agentsPath, repaired);
  return [{
    severity: "info",
    code: "bootstrap-repaired",
    message: `Repaired the managed Kandown bootstrap instruction in ${agentsPath}.`,
    path: agentsPath
  }];
}
var AGENT_BOOTSTRAP_LINE, AGENT_BOOTSTRAP_MARKER, LEGACY_AGENT_DOCS, DEFAULT_KNOWN_HASHES;
var init_agent_migration = __esm({
  "src/cli/lib/agent-migration.ts"() {
    "use strict";
    init_atomic_write();
    AGENT_BOOTSTRAP_LINE = "This project uses Kandown. Before task work, run `kandown work` and follow its output. <!-- kandown:agent-ref -->";
    AGENT_BOOTSTRAP_MARKER = "<!-- kandown:agent-ref -->";
    LEGACY_AGENT_DOCS = ["AGENT.md", "AGENT_KANDOWN.md"];
    DEFAULT_KNOWN_HASHES = /* @__PURE__ */ new Set([
      "fc1380adf958f6e46ba8c5462fe56a9b34840bb85cc8648bd7021c0ba45fb7a5",
      "889ff6069c3a7e7881fb59b1dc10a469805f3e866eccf5f29c906c268f02b2f6"
    ]);
  }
});

// src/cli/lib/agents-config.ts
import { existsSync as existsSync9, readFileSync as readFileSync10 } from "fs";
import { join as join11 } from "path";
function defaultAgentsConfig() {
  return {
    version: AGENTS_CONFIG_VERSION,
    preferred: "claude",
    cascade: { ...DEFAULT_CASCADE },
    agents: [
      { id: "claude", name: "Claude Code", bin: "claude", interactive: true, description: "Anthropic Claude (interactive session)", aliases: ["claude", "claudecode", "anthropic", "claudeai"] },
      { id: "codex", name: "OpenAI Codex", bin: "codex", interactive: true, description: "OpenAI Codex CLI", aliases: ["codex", "openaicodex"] },
      { id: "gemini", name: "Gemini CLI", bin: "gemini", interactive: true, description: "Google Gemini CLI", aliases: ["gemini", "geminicli", "googlegemini"] },
      { id: "goose", name: "Goose", bin: "goose", interactive: false, description: "Block open-source AI agent", aliases: ["goose", "blockgoose"] },
      { id: "aider", name: "Aider", bin: "aider", interactive: true, description: "Git-aware AI pair programmer", aliases: ["aider"] },
      { id: "opencode", name: "OpenCode", bin: "opencode", interactive: true, description: "SST AI coding TUI", aliases: ["opencode", "sstopencode"] },
      { id: "cursor", name: "Cursor", bin: "cursor", interactive: true, description: "Cursor IDE (opens project; paste prompt)", aliases: ["cursor"] },
      { id: "pi", name: "Pi", bin: "pi", interactive: true, description: "Earendil Works pi coding agent", aliases: ["pi", "piearendil", "picodingagent"] },
      { id: "crush", name: "Crush", bin: "crush", interactive: true, description: "Charmbracelet Crush (Glamourous agentic TUI)", aliases: ["crush", "charmbraceletcrush"] },
      { id: "openclaw", name: "OpenClaw", bin: "openclaw", interactive: true, description: "OpenClaw Foundation personal AI assistant", aliases: ["openclaw", "openclawfoundation", "claw"] },
      { id: "kimi", name: "Kimi Code CLI", bin: "kimi", interactive: true, description: "Moonshot Kimi Code CLI (terminal coding agent)", aliases: ["kimi", "moonshot", "moonshotai", "kimicode"] },
      { id: "qwen", name: "Qwen Code", bin: "qwen", interactive: true, description: "Alibaba Qwen3-Coder CLI (QwenLM/qwen-code)", aliases: ["qwen", "qwencode", "qwenlm", "alibabaqwen"] },
      { id: "vibe", name: "Mistral Vibe", bin: "vibe", interactive: true, description: "Mistral Vibe CLI (Devstral-powered)", aliases: ["vibe", "mistralvibe"] },
      { id: "grok", name: "Grok Build", bin: "grok", interactive: true, description: "xAI Grok Build (terminal coding agent)", aliases: ["grok", "grokbuild", "xaigrok", "xai"] },
      { id: "openhands", name: "OpenHands", bin: "openhands", interactive: true, description: "OpenHands CLI (Python; multi-agent)", aliases: ["openhands", "openhandscli", "openhand"] },
      { id: "pplx", name: "Perplexity CLI", bin: "pplx", interactive: true, description: "Perplexity pplx CLI (search + agent capabilities)", aliases: ["pplx", "pplxcli", "perplexitycli", "perplexity"] },
      { id: "copilot", name: "GitHub Copilot CLI", bin: "copilot", interactive: true, description: "GitHub Copilot CLI (interactive session)", aliases: ["copilot", "githubcopilot", "ghcopilot"] },
      { id: "amp", name: "Amp", bin: "amp", interactive: false, description: "Sourcegraph Amp (execute mode)", aliases: ["amp", "sourcegraphamp", "ampcode"] },
      { id: "droid", name: "Factory Droid", bin: "droid", interactive: false, description: "Factory AI droid (headless exec)", aliases: ["droid", "factory", "factoryai", "factorydroid"] },
      { id: "auggie", name: "Auggie", bin: "auggie", interactive: true, description: "Augment Code CLI", aliases: ["auggie", "augment", "augmentcode"] },
      { id: "amazonq", name: "Amazon Q Developer", bin: "q", interactive: true, description: "Amazon Q Developer CLI (q chat)", aliases: ["q", "amazonq", "awsq", "qdeveloper"] },
      { id: "cline", name: "Cline", bin: "cline", interactive: false, description: "Cline CLI (task mode)", aliases: ["cline", "clinedev", "claudedev"] },
      { id: "agy", name: "Agy", bin: "agy", interactive: true, description: "Agy coding agent", aliases: ["agy"] }
    ]
  };
}
function loadAgentsConfig(kandownDir) {
  const path = join11(kandownDir, "agents.json");
  if (!existsSync9(path)) return defaultAgentsConfig();
  let raw;
  try {
    raw = JSON.parse(readFileSync10(path, "utf8"));
  } catch (e) {
    const err3 = e;
    if (err3.code === "ENOENT") return defaultAgentsConfig();
    console.warn(`[kandown] agents.json is corrupted, using defaults: ${e.message}`);
    return defaultAgentsConfig();
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    console.warn("[kandown] agents.json must be a JSON object, using defaults.");
    return defaultAgentsConfig();
  }
  const obj = raw;
  const base = defaultAgentsConfig();
  const agentsRaw = Array.isArray(obj.agents) ? obj.agents : [];
  const agents = agentsRaw.filter((a) => !!a && typeof a === "object" && !Array.isArray(a)).filter((a) => typeof a.id === "string" && typeof a.bin === "string").map((a) => ({
    id: String(a.id),
    name: typeof a.name === "string" ? a.name : String(a.id),
    bin: String(a.bin),
    ...Array.isArray(a.aliases) ? { aliases: a.aliases.map(String) } : {},
    ...typeof a.interactive === "boolean" ? { interactive: a.interactive } : {},
    ...typeof a.description === "string" ? { description: a.description } : {},
    ...Array.isArray(a.extraArgs) ? { extraArgs: a.extraArgs.map(String) } : {},
    ...typeof a.launchMode === "string" ? { launchMode: a.launchMode } : {},
    ...typeof a.promptFlag === "string" ? { promptFlag: a.promptFlag } : {}
  }));
  return {
    version: typeof obj.version === "number" ? obj.version : base.version,
    ...typeof obj.preferred === "string" ? { preferred: obj.preferred } : { preferred: base.preferred },
    cascade: resolveCascade(obj.cascade),
    agents: agents.length > 0 ? agents : base.agents
  };
}
function resolveCascade(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULT_CASCADE };
  const c2 = raw;
  const ub = c2.unassignedBehavior;
  const ssc = c2.sameSessionChain;
  return {
    unassignedBehavior: ub === "preferred" ? "preferred" : ub === "skip" ? "skip" : DEFAULT_CASCADE.unassignedBehavior,
    sameSessionChain: typeof ssc === "boolean" ? ssc : DEFAULT_CASCADE.sameSessionChain
  };
}
function saveAgentsConfig(kandownDir, config) {
  const path = join11(kandownDir, "agents.json");
  atomicWriteFileSync(path, JSON.stringify(config, null, 2) + "\n");
}
var AGENTS_CONFIG_VERSION, DEFAULT_CASCADE;
var init_agents_config = __esm({
  "src/cli/lib/agents-config.ts"() {
    "use strict";
    init_atomic_write();
    AGENTS_CONFIG_VERSION = 1;
    DEFAULT_CASCADE = {
      unassignedBehavior: "skip",
      sameSessionChain: false
    };
  }
});

// src/cli/lib/init.ts
import { existsSync as existsSync10, mkdirSync as mkdirSync7, copyFileSync, readdirSync as readdirSync5, statSync as statSync4 } from "fs";
import { join as join12 } from "path";
function copyRecursive(src, dest) {
  const errors = [];
  try {
    if (!existsSync10(dest)) mkdirSync7(dest, { recursive: true });
    const entries = readdirSync5(src);
    for (const entry of entries) {
      const srcPath = join12(src, entry);
      const destPath = join12(dest, entry);
      try {
        if (statSync4(srcPath).isDirectory()) {
          errors.push(...copyRecursive(srcPath, destPath));
        } else if (!existsSync10(destPath)) {
          copyFileSync(srcPath, destPath);
        }
      } catch (error) {
        errors.push(`${entry}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  } catch (error) {
    errors.push(`${src}: ${error instanceof Error ? error.message : String(error)}`);
  }
  return errors;
}
function writeAgentsCatalog(kandownDir) {
  const path = join12(kandownDir, "agents.json");
  if (existsSync10(path)) return;
  try {
    saveAgentsConfig(kandownDir, defaultAgentsConfig());
  } catch {
  }
}
function writeKandownGitignore(kandownDir) {
  const path = join12(kandownDir, ".gitignore");
  if (existsSync10(path)) return;
  try {
    atomicWriteFileSync(path, KANDOWN_GITIGNORE);
  } catch {
  }
}
function doInit(kandownDir) {
  try {
    mkdirSync7(kandownDir, { recursive: true });
    const htmlSrc = join12(PKG_ROOT, "dist", "index.html");
    const htmlDest = join12(kandownDir, "kandown.html");
    if (existsSync10(htmlSrc)) {
      copyFileSync(htmlSrc, htmlDest);
    }
    migrateAgentInstructions(kandownDir);
    ensureAgentBootstrap(join12(kandownDir, ".."));
    writeKandownGitignore(kandownDir);
    const templatesDir = join12(PKG_ROOT, "templates");
    if (existsSync10(templatesDir)) {
      if (!existsSync10(join12(kandownDir, "README.md")) && existsSync10(join12(templatesDir, "README.md"))) {
        copyFileSync(join12(templatesDir, "README.md"), join12(kandownDir, "README.md"));
      }
      const tasksSrc = join12(templatesDir, "tasks");
      const tasksDest = getTasksDir(kandownDir);
      if (!existsSync10(tasksDest) && existsSync10(tasksSrc)) {
        copyRecursive(tasksSrc, tasksDest);
      }
      if (!existsSync10(join12(kandownDir, "kandown.json")) && existsSync10(join12(templatesDir, "kandown.json"))) {
        copyFileSync(join12(templatesDir, "kandown.json"), join12(kandownDir, "kandown.json"));
      }
    }
    writeAgentsCatalog(kandownDir);
    return true;
  } catch (error) {
    console.error(`Init failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}
var KANDOWN_GITIGNORE;
var init_init = __esm({
  "src/cli/lib/init.ts"() {
    "use strict";
    init_atomic_write();
    init_board_reader();
    init_updater();
    init_agent_migration();
    init_agents_config();
    KANDOWN_GITIGNORE = `daemon.json
daemon.lock
.undo/

# Local extension state. Which extensions you enabled and which you trusted is a
# per-machine decision, and a committed copy is ignored at load time anyway
# (see docs/EXTENSIONS.md).
extensions/enabled.json
extensions/trust.json
`;
  }
});

// src/cli/lib/cli-shared.ts
import { existsSync as existsSync11, readFileSync as readFileSync11 } from "fs";
import { homedir as homedir6 } from "os";
import { join as join13, resolve as resolve4, basename as basename3, dirname as dirname4 } from "path";
import { spawn as spawn4 } from "child_process";
function log(msg) {
  console.log(msg);
}
function info(msg) {
  console.error(`${c.blue}\u2139${c.reset}  ${msg}`);
}
function success(msg) {
  console.error(`${c.green}\u2713${c.reset}  ${msg}`);
}
function err(msg) {
  console.error(`${c.red}\u2717${c.reset}  ${msg}`);
}
function parseArgs(args) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (next && !next.startsWith("-")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else if (a.startsWith("-")) {
      flags[a.slice(1)] = true;
    } else {
      positional.push(a);
    }
  }
  return { flags, positional, path: typeof flags.path === "string" ? flags.path : ".kandown" };
}
function splitCommand(args) {
  const withoutGlobalFlags = args.filter((arg) => arg !== "--no-update-check");
  const commandIndex = withoutGlobalFlags.findIndex((arg, index) => {
    if (arg.startsWith("-")) return false;
    if (COMMANDS.has(arg)) return true;
    return index === 0;
  });
  if (commandIndex === -1) {
    return { cmd: void 0, rest: withoutGlobalFlags };
  }
  return {
    cmd: withoutGlobalFlags[commandIndex],
    rest: [...withoutGlobalFlags.slice(0, commandIndex), ...withoutGlobalFlags.slice(commandIndex + 1)]
  };
}
function stripFirstPositional(args, value) {
  const result = [];
  let stripped = false;
  for (const arg of args) {
    if (!stripped && arg === value) {
      stripped = true;
      continue;
    }
    result.push(arg);
  }
  return result;
}
function resolveKandownDir(pathArg = ".kandown", cwd = process.cwd()) {
  if (pathArg !== ".kandown") {
    return resolve4(cwd, pathArg);
  }
  const startDir = resolve4(cwd);
  const homeDir = homedir6();
  let currentDir = startDir;
  while (true) {
    const isHomeBoundary = currentDir === homeDir && currentDir !== startDir;
    if (!isHomeBoundary) {
      if (basename3(currentDir) === ".kandown" && existsSync11(join13(currentDir, "kandown.json"))) {
        return currentDir;
      }
      const candidate = join13(currentDir, ".kandown");
      if (existsSync11(join13(candidate, "kandown.json"))) {
        return candidate;
      }
    }
    if (currentDir === homeDir) break;
    if (existsSync11(join13(currentDir, ".git"))) break;
    const parentDir = dirname4(currentDir);
    if (parentDir === currentDir) break;
    currentDir = parentDir;
  }
  return resolve4(cwd, pathArg);
}
function ensureKandownDir(rawArgs) {
  const args = parseArgs(rawArgs);
  const cwd = process.cwd();
  const kandownDir = resolveKandownDir(args.path, cwd);
  if (!existsSync11(kandownDir)) {
    info(`No .kandown/ found \u2014 auto-initializing ${c.bold}${kandownDir}${c.reset}`);
    if (!doInit(kandownDir)) {
      err(`Could not auto-initialize Kandown at ${c.bold}${kandownDir}${c.reset}`);
      process.exit(1);
    }
  }
  return { kandownDir, cwd };
}
function help() {
  const current = getCurrentVersion();
  log(`
${c.bold}Kandown CLI${c.reset} v${current} \u2014 file-based Kanban backed by Markdown

${c.bold}USAGE:${c.reset}
  kandown [command] [options]

${c.bold}COMMANDS:${c.reset}
  (none)              Start web server, open browser & launch TUI
  init                Initialize Kandown in this project
  work                Output agent rules + live board digest
  list                List tasks (alias: ls)
  show <id>           Display task details
  create "<title>"    Create new task (alias: new)
  move <id> <status>  Move task column
  assign <id> <agent> Assign task to an agent (e.g. claude)
  reslug <id>|--all   Rename task files descriptively (t232_remove_dead_code.md)
  undo [--list]       Undo the last board change (or list the journal)
  run [id]            Cascade: run ready tasks via assigned agents (DAG chain)
  agents              List detected AI agents + catalog (.kandown/agents.json)
  ki --modus <m>      Script of t107: Claude works the tickets of the checked columns (m: vorsichtig|auto|alles)
                      only one per project; --ersetzen ends the running one first
                      restarts itself when a newer version is installed (runs end first)
                      settings (runs at once per source, VM): .kandown/ki.json
  extension           Manage extensions (list/enable/disable/install/create)
  plugin              Author plugins (create/build/check/dev/brief/publish)
  workflow            Manage workflows, templates, store installs and updates
  commit              Commit task changes to git
  update              Update kandown CLI to latest version (alias: upgrade)
  doctor              Run environment & board diagnostics
  daemon              Manage background daemon (status, start, stop, restart)
  projects            List open kandown projects
  export              Export board tasks to JSON
  import <file>       Import tasks from JSON/Markdown
  mcp                 Start Model Context Protocol (MCP) server
  help                Show help screen

${c.bold}OPTIONS:${c.reset}
  --path <dir>        Path to .kandown folder (default: .kandown)
  --port <number>     Server port (default: 2050)
  --no-open           Don't open browser automatically
  --no-update-check   Skip the registry update check for this run
  --version           Print CLI version
  --help, -h          Show help screen
`);
}
function addMultiFlag(flags, key, value) {
  const current = flags[key];
  if (Array.isArray(current)) current.push(value);
  else if (typeof current === "string") flags[key] = [current, value];
  else flags[key] = value;
}
function taskParseArgs(argv) {
  const flags = {};
  const positional = [];
  const aliases = { s: "status", p: "priority", a: "assignee", t: "tag", m: "message" };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const [rawKey, inlineValue] = arg.slice(2).split("=", 2);
      const key = rawKey === "to" ? "to" : rawKey;
      const next = inlineValue ?? argv[i + 1];
      if (inlineValue === void 0 && next && !next.startsWith("-")) i++;
      const value = inlineValue ?? (next && !next.startsWith("-") ? next : true);
      if (key === "tag") addMultiFlag(flags, key, String(value));
      else flags[key] = value;
      continue;
    }
    if (/^-[spatm]$/.test(arg)) {
      const key = aliases[arg.slice(1)];
      const value = argv[i + 1];
      if (!value || value.startsWith("-")) {
        flags[key] = true;
      } else {
        i++;
        if (key === "tag") addMultiFlag(flags, key, value);
        else flags[key] = value;
      }
      continue;
    }
    positional.push(arg);
  }
  return { flags, positional };
}
function stringFlag(flags, ...keys) {
  for (const key of keys) {
    const value = flags[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}
function listFlag(flags, key) {
  const value = flags[key];
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (typeof value === "string" && value) return [value];
  return [];
}
function resolveStatusArg(kandownDir, status) {
  const config = loadConfig(kandownDir);
  return config.board.columns.find((col) => col.toLowerCase() === status.toLowerCase()) ?? null;
}
function findTaskPath2(kandownDir, id) {
  return findTaskPath(kandownDir, id);
}
function newTaskPath(kandownDir, id, title2, category) {
  return newTaskFilePath(kandownDir, id, title2, category);
}
function nextTaskId(kandownDir) {
  const ids = new Set(listTaskIds(kandownDir));
  for (const name of listTaskFilenames(join13(getTasksDir(kandownDir), "archive"))) {
    const id = taskIdFromFilename(name);
    if (id) ids.add(id);
  }
  let max = 0;
  for (const id of ids) {
    const match = id.match(/^t(\d+)$/i);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `t${max + 1}`;
}
function readTaskFile(kandownDir, id) {
  const path = findTaskPath2(kandownDir, id);
  if (!path) return null;
  const parsed = parseTaskFile(readFileSync11(path, "utf8"));
  return {
    path,
    frontmatter: { ...parsed.frontmatter, id: parsed.frontmatter.id || id },
    body: parsed.body,
    archived: path.includes("/archive/")
  };
}
function printTaskCommandsHelp() {
  log(`
${c.bold}Kandown task commands${c.reset}

  kandown list [-s status] [-p P1] [-a user] [-t tag] [--archived] [--json]
  kandown show <id>
  kandown create "title" [-p P1] [-a user] [-t tag] [--to status] [--id id] [--json]
  kandown move <id> <status|archived>
  kandown undo [--list]
  kandown assign <id> [user]
  kandown commit [-m "message"]
`);
}
async function launchTui(screen, kandownDir) {
  if (!process.stdin.isTTY) {
    info(`TUI skipped because stdin is not interactive. Use ${c.cyan}kandown daemon status${c.reset} to inspect the web daemon.`);
    return;
  }
  const tuiPath = join13(PKG_ROOT, "bin", "tui.js");
  if (!existsSync11(tuiPath)) {
    err(`TUI binary not found at ${tuiPath}`);
    process.exit(1);
  }
  await new Promise((resolveTui) => {
    const child = spawn4(process.execPath, [tuiPath, screen, kandownDir, getCurrentVersion()], { stdio: "inherit" });
    child.on("close", (code) => {
      if (typeof code === "number" && code !== 0) process.exit(code);
      resolveTui();
    });
  });
}
var c, COMMANDS;
var init_cli_shared = __esm({
  "src/cli/lib/cli-shared.ts"() {
    "use strict";
    init_updater();
    init_board_reader();
    init_init();
    init_config2();
    init_parser();
    init_task_filename();
    c = {
      reset: "\x1B[0m",
      bold: "\x1B[1m",
      dim: "\x1B[2m",
      red: "\x1B[31m",
      green: "\x1B[32m",
      yellow: "\x1B[33m",
      blue: "\x1B[34m",
      cyan: "\x1B[36m"
    };
    COMMANDS = /* @__PURE__ */ new Set([
      "init",
      "update",
      "upgrade",
      "doctor",
      "work",
      "list",
      "ls",
      "show",
      "move",
      "help",
      "daemon",
      "board",
      "settings",
      "tasks",
      "create",
      "new",
      "assign",
      "commit",
      "projects",
      "export",
      "import",
      "mcp",
      "version",
      "run",
      "agents",
      "ki",
      "reslug",
      "undo",
      "extension",
      "extensions",
      "plugin",
      "plugins",
      "theme",
      "themes",
      "workflow",
      "workflows"
    ]);
  }
});

// src/lib/workflows/validation.ts
function isRecord2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isWorkflowBoardRole(value) {
  return typeof value === "string" && ROLES.has(value);
}
function failure(errors) {
  return { ok: false, errors };
}
function addError(errors, code, path, message) {
  errors.push({ code, path, message });
}
function executableKey(key) {
  return EXECUTABLE_KEYS.has(key.toLowerCase());
}
function checkKnownFields(value, allowed, path, errors) {
  for (const key of Object.keys(value)) {
    if (allowed.has(key)) continue;
    addError(
      errors,
      executableKey(key) ? "executable_payload" : "unknown_field",
      `${path}.${key}`,
      executableKey(key) ? `Executable payload declaration "${key}" is not allowed` : `Unknown field "${key}"`
    );
  }
}
function requiredString(value, key, path, errors) {
  const raw = value[key];
  if (typeof raw !== "string") {
    addError(errors, raw === void 0 ? "missing_field" : "invalid_type", `${path}.${key}`, `Expected ${key} to be a string`);
    return "";
  }
  if (!raw.trim()) addError(errors, "invalid_value", `${path}.${key}`, `${key} must not be empty`);
  return raw;
}
function fileContent(value, key, path, errors) {
  const raw = value[key];
  if (typeof raw !== "string") {
    addError(errors, raw === void 0 ? "missing_field" : "invalid_type", `${path}.${key}`, `Expected ${key} to be a string`);
    return "";
  }
  return raw;
}
function optionalString(value, key, path, errors) {
  const raw = value[key];
  if (raw === void 0) return void 0;
  if (typeof raw !== "string" || !raw.trim()) {
    addError(errors, "invalid_type", `${path}.${key}`, `Expected ${key} to be a non-empty string`);
    return void 0;
  }
  return raw;
}
function isSafeWorkflowPath(path) {
  if (!path || path.includes("\\") || path.includes("\0")) return false;
  if (path.startsWith("/") || path.startsWith("//") || /^[A-Za-z]:/.test(path)) return false;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) return false;
  const segments = path.split("/");
  return segments.every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
}
function validatePath(path, fieldPath, expected, errors) {
  if (!isSafeWorkflowPath(path)) {
    addError(errors, "unsafe_path", fieldPath, `Path "${path}" is not a safe relative package path`);
    return;
  }
  const valid = expected === "protocol" ? path === "protocol.md" : expected === "guide" ? path === "guide.md" : expected === "board" ? path === "board.json" : /^templates\/[^/]+\.md$/.test(path);
  if (!valid) {
    addError(errors, "invalid_value", fieldPath, `Path "${path}" does not match the workflow ${expected} location`);
  }
}
function validateTaskTemplates(raw, errors) {
  if (!Array.isArray(raw)) {
    addError(errors, raw === void 0 ? "missing_field" : "invalid_type", "manifest.taskTemplates", "taskTemplates must be an array");
    return [];
  }
  const templates = [];
  const ids = /* @__PURE__ */ new Set();
  const paths = /* @__PURE__ */ new Set();
  let defaultCount = 0;
  raw.forEach((item, index) => {
    const path = `manifest.taskTemplates[${index}]`;
    if (!isRecord2(item)) {
      addError(errors, "invalid_type", path, "Task template must be an object");
      return;
    }
    checkKnownFields(item, TEMPLATE_FIELDS, path, errors);
    const id = requiredString(item, "id", path, errors);
    const name = requiredString(item, "name", path, errors);
    const description = requiredString(item, "description", path, errors);
    const file = requiredString(item, "file", path, errors);
    const defaultValue = item.default;
    if (defaultValue !== void 0 && typeof defaultValue !== "boolean") {
      addError(errors, "invalid_type", `${path}.default`, "default must be a boolean when present");
    }
    if (id && !KEBAB_CASE.test(id)) addError(errors, "invalid_value", `${path}.id`, "Template id must be kebab-case");
    if (id && ids.has(id)) addError(errors, "duplicate_id", `${path}.id`, `Duplicate task template id "${id}"`);
    if (id) ids.add(id);
    if (file) validatePath(file, `${path}.file`, "template", errors);
    if (file && paths.has(file)) addError(errors, "duplicate_id", `${path}.file`, `Duplicate task template file "${file}"`);
    if (file) paths.add(file);
    if (defaultValue === true) defaultCount += 1;
    templates.push({
      id,
      name,
      description,
      file,
      ...typeof defaultValue === "boolean" ? { default: defaultValue } : {}
    });
  });
  if (defaultCount > 1) {
    addError(errors, "duplicate_default", "manifest.taskTemplates", "At most one task template may be the default");
  }
  return templates;
}
function validateAttribution(raw, errors) {
  if (!Array.isArray(raw)) {
    addError(errors, raw === void 0 ? "missing_field" : "invalid_type", "manifest.attribution", "attribution must be an array");
    return [];
  }
  return raw.flatMap((item, index) => {
    const path = `manifest.attribution[${index}]`;
    if (!isRecord2(item)) {
      addError(errors, "invalid_type", path, "Attribution must be an object");
      return [];
    }
    checkKnownFields(item, ATTRIBUTION_FIELDS, path, errors);
    const name = requiredString(item, "name", path, errors);
    const url = requiredString(item, "url", path, errors);
    const note = optionalString(item, "note", path, errors);
    const license = optionalString(item, "license", path, errors);
    return [{ name, url, ...note ? { note } : {}, ...license ? { license } : {} }];
  });
}
function validateProvenance(raw, errors) {
  if (raw === void 0) return void 0;
  if (!isRecord2(raw)) {
    addError(errors, "invalid_type", "manifest.provenance", "provenance must be an object");
    return void 0;
  }
  checkKnownFields(raw, PROVENANCE_FIELDS, "manifest.provenance", errors);
  const sourceId = requiredString(raw, "sourceId", "manifest.provenance", errors);
  const sourceVersion = requiredString(raw, "sourceVersion", "manifest.provenance", errors);
  const repository = optionalString(raw, "repository", "manifest.provenance", errors);
  const ref = optionalString(raw, "ref", "manifest.provenance", errors);
  const forkedAt = optionalString(raw, "forkedAt", "manifest.provenance", errors);
  if (sourceId && !KEBAB_CASE.test(sourceId)) addError(errors, "invalid_value", "manifest.provenance.sourceId", "sourceId must be kebab-case");
  if (sourceVersion && !SEMVERISH.test(sourceVersion)) addError(errors, "invalid_value", "manifest.provenance.sourceVersion", "sourceVersion must be semver-like");
  return { sourceId, sourceVersion, ...repository ? { repository } : {}, ...ref ? { ref } : {}, ...forkedAt ? { forkedAt } : {} };
}
function validateRoles(raw, errors) {
  if (!Array.isArray(raw)) {
    addError(errors, raw === void 0 ? "missing_field" : "invalid_type", "manifest.requiredRoles", "requiredRoles must be an array");
    return [];
  }
  const roles = [];
  const seen = /* @__PURE__ */ new Set();
  raw.forEach((role, index) => {
    const path = `manifest.requiredRoles[${index}]`;
    if (!isWorkflowBoardRole(role)) {
      addError(errors, "invalid_value", path, `Unknown board role "${String(role)}"`);
      return;
    }
    if (seen.has(role)) {
      addError(errors, "duplicate_id", path, `Duplicate required role "${role}"`);
      return;
    }
    seen.add(role);
    roles.push(role);
  });
  return roles;
}
function validateWorkflowManifest(raw) {
  const errors = [];
  if (!isRecord2(raw)) {
    addError(errors, "invalid_type", "manifest", "Workflow manifest must be an object");
    return failure(errors);
  }
  checkKnownFields(raw, MANIFEST_FIELDS, "manifest", errors);
  if (raw.formatVersion !== 1) {
    addError(
      errors,
      raw.formatVersion === void 0 ? "missing_field" : "invalid_value",
      "manifest.formatVersion",
      "formatVersion must be 1"
    );
  }
  const id = requiredString(raw, "id", "manifest", errors);
  const name = requiredString(raw, "name", "manifest", errors);
  const version = requiredString(raw, "version", "manifest", errors);
  const author = requiredString(raw, "author", "manifest", errors);
  const description = requiredString(raw, "description", "manifest", errors);
  const summary = requiredString(raw, "summary", "manifest", errors);
  const minKandownVersion = optionalString(raw, "minKandownVersion", "manifest", errors);
  const protocol = requiredString(raw, "protocol", "manifest", errors);
  const guide = optionalString(raw, "guide", "manifest", errors);
  const boardPreset = optionalString(raw, "boardPreset", "manifest", errors);
  const requiredRoles = validateRoles(raw.requiredRoles, errors);
  const taskTemplates = validateTaskTemplates(raw.taskTemplates, errors);
  const attribution = validateAttribution(raw.attribution, errors);
  const provenance = validateProvenance(raw.provenance, errors);
  if (id && !KEBAB_CASE.test(id)) addError(errors, "invalid_value", "manifest.id", "Workflow id must be kebab-case");
  if (version && !SEMVERISH.test(version)) addError(errors, "invalid_value", "manifest.version", "Workflow version must be semver-like");
  if (minKandownVersion && !SEMVERISH.test(minKandownVersion)) {
    addError(errors, "invalid_value", "manifest.minKandownVersion", "Minimum Kandown version must be semver-like");
  }
  if (protocol) validatePath(protocol, "manifest.protocol", "protocol", errors);
  if (guide) validatePath(guide, "manifest.guide", "guide", errors);
  if (boardPreset) validatePath(boardPreset, "manifest.boardPreset", "board", errors);
  if (errors.length > 0) return failure(errors);
  return {
    ok: true,
    value: {
      formatVersion: 1,
      id,
      name,
      version,
      author,
      description,
      summary,
      ...minKandownVersion ? { minKandownVersion } : {},
      requiredRoles,
      protocol,
      ...guide ? { guide } : {},
      ...boardPreset ? { boardPreset } : {},
      taskTemplates,
      attribution,
      ...provenance ? { provenance } : {}
    }
  };
}
function findExecutableDeclaration(value, path) {
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const found = findExecutableDeclaration(value[index], `${path}[${index}]`);
      if (found) return found;
    }
    return null;
  }
  if (!isRecord2(value)) return null;
  for (const [key, child] of Object.entries(value)) {
    if (executableKey(key)) return `${path}.${key}`;
    const found = findExecutableDeclaration(child, `${path}.${key}`);
    if (found) return found;
  }
  return null;
}
function parseBoardPreset(path, content, errors) {
  let value;
  try {
    value = JSON.parse(content);
  } catch {
    addError(errors, "malformed_json", path, "Board preset must contain valid JSON");
    return void 0;
  }
  if (!isRecord2(value)) {
    addError(errors, "invalid_type", path, "Board preset root must be an object");
    return void 0;
  }
  const executable = findExecutableDeclaration(value, path);
  if (executable) {
    addError(errors, "executable_payload", executable, "Board presets cannot declare executable payloads");
    return void 0;
  }
  if (!Array.isArray(value.columns) || value.columns.length === 0) {
    addError(errors, "invalid_type", `${path}.columns`, "Board preset columns must be a non-empty array");
    return void 0;
  }
  const names = /* @__PURE__ */ new Set();
  value.columns.forEach((rawColumn, index) => {
    const columnPath = `${path}.columns[${index}]`;
    if (!isRecord2(rawColumn)) {
      addError(errors, "invalid_type", columnPath, "Board preset column must be an object");
      return;
    }
    const name = rawColumn.name;
    if (typeof name !== "string" || !name.trim()) addError(errors, "invalid_value", `${columnPath}.name`, "Column name must be a non-empty string");
    else if (names.has(name.toLocaleLowerCase())) addError(errors, "duplicate_id", `${columnPath}.name`, `Duplicate board column name "${name}"`);
    else names.add(name.toLocaleLowerCase());
    if (!isWorkflowBoardRole(rawColumn.role)) addError(errors, "invalid_value", `${columnPath}.role`, `Unknown board role "${String(rawColumn.role)}"`);
    if (rawColumn.instructions !== void 0 && typeof rawColumn.instructions !== "string") addError(errors, "invalid_type", `${columnPath}.instructions`, "Column instructions must be a string");
  });
  if (value.priorities !== void 0 && (!Array.isArray(value.priorities) || !value.priorities.every((priority) => typeof priority === "string" && priority.trim()))) {
    addError(errors, "invalid_type", `${path}.priorities`, "Board preset priorities must be an array of non-empty strings");
  }
  if (errors.length > 0) return void 0;
  return { path, content, value };
}
function sourceFilesFromUnknown(raw, errors) {
  if (!isRecord2(raw)) {
    addError(errors, "invalid_type", "files", "Workflow source files must be an object map");
    return null;
  }
  const files = {};
  for (const [path, content] of Object.entries(raw)) {
    if (!isSafeWorkflowPath(path)) {
      addError(errors, "unsafe_path", `files.${path}`, `Source path "${path}" is unsafe`);
      continue;
    }
    if (EXECUTABLE_FILE.test(path)) {
      addError(errors, "executable_payload", `files.${path}`, `Executable source file "${path}" is not allowed`);
      continue;
    }
    if (typeof content !== "string") {
      addError(errors, "invalid_type", `files.${path}`, "Source file content must be a string");
      continue;
    }
    files[path] = content;
  }
  return files;
}
function loadWorkflowPackage(rawFiles) {
  const errors = [];
  const files = sourceFilesFromUnknown(rawFiles, errors);
  if (!files) return failure(errors);
  const manifestSource = files["manifest.json"];
  if (manifestSource === void 0) {
    addError(errors, "missing_file", "files.manifest.json", "Workflow package requires manifest.json");
    return failure(errors);
  }
  let rawManifest;
  try {
    rawManifest = JSON.parse(manifestSource);
  } catch {
    addError(errors, "malformed_json", "files.manifest.json", "manifest.json must contain valid JSON");
    return failure(errors);
  }
  const manifestResult = validateWorkflowManifest(rawManifest);
  if (!manifestResult.ok) errors.push(...manifestResult.errors);
  if (!manifestResult.ok) return failure(errors);
  const manifest = manifestResult.value;
  const expectedPaths = /* @__PURE__ */ new Set(["manifest.json", manifest.protocol]);
  if (manifest.guide) expectedPaths.add(manifest.guide);
  if (manifest.boardPreset) expectedPaths.add(manifest.boardPreset);
  for (const template of manifest.taskTemplates) expectedPaths.add(template.file);
  for (const path of expectedPaths) {
    if (files[path] === void 0) addError(errors, "missing_file", `files.${path}`, `Referenced file "${path}" is missing`);
  }
  for (const path of Object.keys(files)) {
    if (!expectedPaths.has(path)) addError(errors, "unknown_file", `files.${path}`, `File "${path}" is not declared by the manifest`);
  }
  if (errors.length > 0) return failure(errors);
  const protocol = { path: manifest.protocol, content: files[manifest.protocol] ?? "" };
  const guide = manifest.guide ? { path: manifest.guide, content: files[manifest.guide] ?? "" } : void 0;
  const boardPreset = manifest.boardPreset ? parseBoardPreset(manifest.boardPreset, files[manifest.boardPreset] ?? "", errors) : void 0;
  if (boardPreset) {
    const presetRoles = new Set(boardPreset.value.columns.map((column) => column.role));
    for (const role of manifest.requiredRoles) {
      if (!presetRoles.has(role)) addError(errors, "missing_field", `${manifest.boardPreset}.columns`, `Board preset does not provide required role "${role}"`);
    }
  }
  const taskTemplates = manifest.taskTemplates.map((template) => ({
    ...template,
    content: files[template.file] ?? ""
  }));
  if (errors.length > 0) return failure(errors);
  return {
    ok: true,
    value: {
      manifest,
      protocol,
      ...guide ? { guide } : {},
      ...boardPreset ? { boardPreset } : {},
      taskTemplates
    }
  };
}
function validateLoadedTextFile(raw, path, allowed, errors) {
  if (!isRecord2(raw)) {
    addError(errors, "invalid_type", path, "Loaded text file must be an object");
    return null;
  }
  checkKnownFields(raw, allowed, path, errors);
  const filePath = requiredString(raw, "path", path, errors);
  const content = fileContent(raw, "content", path, errors);
  return { path: filePath, content };
}
function validateWorkflowPackage(raw) {
  const errors = [];
  if (!isRecord2(raw)) {
    addError(errors, "invalid_type", "package", "Loaded workflow package must be an object");
    return failure(errors);
  }
  checkKnownFields(raw, PACKAGE_FIELDS, "package", errors);
  const manifestResult = validateWorkflowManifest(raw.manifest);
  if (!manifestResult.ok) errors.push(...manifestResult.errors);
  const protocol = validateLoadedTextFile(raw.protocol, "package.protocol", TEXT_FILE_FIELDS, errors);
  const guide = raw.guide === void 0 ? void 0 : validateLoadedTextFile(raw.guide, "package.guide", TEXT_FILE_FIELDS, errors);
  let boardPreset;
  if (raw.boardPreset !== void 0) {
    const boardFile = validateLoadedTextFile(raw.boardPreset, "package.boardPreset", BOARD_FILE_FIELDS, errors);
    boardPreset = boardFile ? parseBoardPreset(boardFile.path, boardFile.content, errors) ?? null : null;
  }
  const taskTemplates = [];
  if (!Array.isArray(raw.taskTemplates)) {
    addError(errors, raw.taskTemplates === void 0 ? "missing_field" : "invalid_type", "package.taskTemplates", "Loaded taskTemplates must be an array");
  } else {
    raw.taskTemplates.forEach((item, index) => {
      const path = `package.taskTemplates[${index}]`;
      if (!isRecord2(item)) {
        addError(errors, "invalid_type", path, "Loaded task template must be an object");
        return;
      }
      checkKnownFields(item, LOADED_TEMPLATE_FIELDS, path, errors);
      const id = requiredString(item, "id", path, errors);
      const name = requiredString(item, "name", path, errors);
      const description = requiredString(item, "description", path, errors);
      const file = requiredString(item, "file", path, errors);
      const content = fileContent(item, "content", path, errors);
      const defaultValue = item.default;
      if (defaultValue !== void 0 && typeof defaultValue !== "boolean") {
        addError(errors, "invalid_type", `${path}.default`, "default must be a boolean when present");
      }
      taskTemplates.push({ id, name, description, file, content, ...typeof defaultValue === "boolean" ? { default: defaultValue } : {} });
    });
  }
  if (!manifestResult.ok || !protocol) return failure(errors);
  const manifest = manifestResult.value;
  if (protocol.path !== manifest.protocol) addError(errors, "invalid_value", "package.protocol.path", "Protocol path does not match the manifest");
  if (Boolean(guide) !== Boolean(manifest.guide)) addError(errors, "missing_file", "package.guide", "Guide presence does not match the manifest");
  if (guide && guide.path !== manifest.guide) addError(errors, "invalid_value", "package.guide.path", "Guide path does not match the manifest");
  if (Boolean(boardPreset) !== Boolean(manifest.boardPreset)) addError(errors, "missing_file", "package.boardPreset", "Board preset presence does not match the manifest");
  if (boardPreset && boardPreset.path !== manifest.boardPreset) addError(errors, "invalid_value", "package.boardPreset.path", "Board preset path does not match the manifest");
  if (taskTemplates.length !== manifest.taskTemplates.length) {
    addError(errors, "missing_file", "package.taskTemplates", "Loaded task template count does not match the manifest");
  } else {
    manifest.taskTemplates.forEach((declared, index) => {
      const loaded2 = taskTemplates[index];
      if (!loaded2 || loaded2.id !== declared.id || loaded2.file !== declared.file || loaded2.name !== declared.name || loaded2.description !== declared.description || loaded2.default !== declared.default) {
        addError(errors, "invalid_value", `package.taskTemplates[${index}]`, "Loaded task template metadata does not match the manifest");
      }
    });
  }
  if (errors.length > 0) return failure(errors);
  return {
    ok: true,
    value: {
      manifest,
      protocol,
      ...guide ? { guide } : {},
      ...boardPreset ? { boardPreset } : {},
      taskTemplates
    }
  };
}
var KEBAB_CASE, SEMVERISH, ROLES, MANIFEST_FIELDS, TEMPLATE_FIELDS, ATTRIBUTION_FIELDS, PROVENANCE_FIELDS, PACKAGE_FIELDS, TEXT_FILE_FIELDS, BOARD_FILE_FIELDS, LOADED_TEMPLATE_FIELDS, EXECUTABLE_KEYS, EXECUTABLE_FILE;
var init_validation = __esm({
  "src/lib/workflows/validation.ts"() {
    "use strict";
    KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
    SEMVERISH = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
    ROLES = /* @__PURE__ */ new Set([
      "backlog",
      "ready",
      "active",
      "review",
      "terminal",
      "custom"
    ]);
    MANIFEST_FIELDS = /* @__PURE__ */ new Set([
      "formatVersion",
      "id",
      "name",
      "version",
      "author",
      "description",
      "summary",
      "minKandownVersion",
      "requiredRoles",
      "protocol",
      "guide",
      "boardPreset",
      "taskTemplates",
      "attribution",
      "provenance"
    ]);
    TEMPLATE_FIELDS = /* @__PURE__ */ new Set(["id", "name", "description", "file", "default"]);
    ATTRIBUTION_FIELDS = /* @__PURE__ */ new Set(["name", "url", "note", "license"]);
    PROVENANCE_FIELDS = /* @__PURE__ */ new Set(["sourceId", "sourceVersion", "repository", "ref", "forkedAt"]);
    PACKAGE_FIELDS = /* @__PURE__ */ new Set(["manifest", "protocol", "guide", "boardPreset", "taskTemplates"]);
    TEXT_FILE_FIELDS = /* @__PURE__ */ new Set(["path", "content"]);
    BOARD_FILE_FIELDS = /* @__PURE__ */ new Set(["path", "content", "value"]);
    LOADED_TEMPLATE_FIELDS = /* @__PURE__ */ new Set(["id", "name", "description", "file", "default", "content"]);
    EXECUTABLE_KEYS = /* @__PURE__ */ new Set([
      "bin",
      "command",
      "commands",
      "entry",
      "entrypoint",
      "executable",
      "hooks",
      "main",
      "module",
      "permissions",
      "runtime",
      "script",
      "scripts"
    ]);
    EXECUTABLE_FILE = /\.(?:cjs|cmd|com|exe|js|jsx|mjs|ps1|sh|ts|tsx)$/i;
  }
});

// src/lib/workflows/capsule.ts
function isCapsuleSectionKind(value) {
  return SECTION_KINDS.has(value);
}
function addError2(errors, code, path, message) {
  errors.push({ code, path, message });
}
function failure2(errors) {
  return { ok: false, errors };
}
function utf8Size(value) {
  return new TextEncoder().encode(value).byteLength;
}
function encodeSection(section2) {
  const encodedPath = encodeURIComponent(section2.path);
  return `<!-- kandown:section kind=${section2.kind} path=${encodedPath} chars=${section2.content.length} -->
${section2.content}${SECTION_CLOSE}`;
}
function exportWorkflowCapsule(rawPackage) {
  const packageResult = validateWorkflowPackage(rawPackage);
  if (!packageResult.ok) return packageResult;
  const workflow = packageResult.value;
  const sections = [
    {
      kind: "manifest",
      path: "manifest.json",
      content: JSON.stringify(workflow.manifest, null, 2)
    },
    { kind: "protocol", path: workflow.protocol.path, content: workflow.protocol.content }
  ];
  if (workflow.guide) sections.push({ kind: "guide", path: workflow.guide.path, content: workflow.guide.content });
  if (workflow.boardPreset) sections.push({ kind: "board", path: workflow.boardPreset.path, content: workflow.boardPreset.content });
  for (const template of workflow.taskTemplates) {
    sections.push({ kind: "template", path: template.file, content: template.content });
  }
  const capsule = [
    "---",
    'kind: "kandown-workflow-capsule"',
    "capsuleVersion: 1",
    "formatVersion: 1",
    `id: ${JSON.stringify(workflow.manifest.id)}`,
    "---",
    "",
    `# Kandown Workflow Capsule: ${workflow.manifest.name}`,
    "",
    "> This file is a data-only Kandown workflow package. Its tagged sections are portable and machine-validated.",
    "",
    sections.map(encodeSection).join("\n\n"),
    ""
  ].join("\n");
  if (utf8Size(capsule) > WORKFLOW_CAPSULE_MAX_BYTES) {
    return failure2([{
      code: "capsule_too_large",
      path: "capsule",
      message: `Workflow capsule exceeds the ${WORKFLOW_CAPSULE_MAX_BYTES} byte limit`
    }]);
  }
  return { ok: true, value: capsule };
}
function parseScalar(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}
function parseFrontmatter(source, errors) {
  if (!source.startsWith("---\n")) {
    addError2(errors, "malformed_capsule", "capsule.frontmatter", "Capsule must start with YAML frontmatter");
    return { value: null, bodyStart: 0 };
  }
  const close = source.indexOf("\n---\n", 4);
  if (close === -1) {
    addError2(errors, "malformed_capsule", "capsule.frontmatter", "Capsule frontmatter is not closed");
    return { value: null, bodyStart: 0 };
  }
  const values = {};
  const lines = source.slice(4, close).split("\n");
  lines.forEach((line, index) => {
    const match = line.match(/^([A-Za-z][A-Za-z0-9]*):\s*(.+)$/);
    const path = `capsule.frontmatter.line${index + 2}`;
    if (!match) {
      addError2(errors, "malformed_capsule", path, "Malformed capsule frontmatter entry");
      return;
    }
    const key = match[1] ?? "";
    if (Object.prototype.hasOwnProperty.call(values, key)) {
      addError2(errors, "duplicate_section", `capsule.frontmatter.${key}`, `Duplicate frontmatter field "${key}"`);
      return;
    }
    if (!CAPSULE_FIELDS.has(key)) {
      addError2(
        errors,
        EXECUTABLE_FIELDS.has(key.toLowerCase()) ? "executable_payload" : "unknown_field",
        `capsule.frontmatter.${key}`,
        EXECUTABLE_FIELDS.has(key.toLowerCase()) ? `Executable payload declaration "${key}" is not allowed` : `Unknown capsule frontmatter field "${key}"`
      );
      return;
    }
    values[key] = parseScalar(match[2] ?? "");
  });
  if (values.kind !== "kandown-workflow-capsule") {
    addError2(errors, "invalid_value", "capsule.frontmatter.kind", "kind must be kandown-workflow-capsule");
  }
  if (values.capsuleVersion !== 1) {
    addError2(errors, "invalid_value", "capsule.frontmatter.capsuleVersion", "capsuleVersion must be 1");
  }
  if (values.formatVersion !== 1) {
    addError2(errors, "invalid_value", "capsule.frontmatter.formatVersion", "formatVersion must be 1");
  }
  if (typeof values.id !== "string" || !values.id) {
    addError2(errors, "invalid_type", "capsule.frontmatter.id", "id must be a non-empty string");
  }
  if (errors.length > 0) return { value: null, bodyStart: close + 5 };
  return {
    value: {
      kind: "kandown-workflow-capsule",
      capsuleVersion: 1,
      formatVersion: 1,
      id: typeof values.id === "string" ? values.id : ""
    },
    bodyStart: close + 5
  };
}
function parseSections(source, bodyStart, errors) {
  const sections = [];
  const firstTag = source.indexOf("<!-- kandown:", bodyStart);
  if (firstTag === -1) {
    addError2(errors, "malformed_capsule", "capsule.sections", "Capsule contains no Kandown sections");
    return sections;
  }
  const prelude = source.slice(bodyStart, firstTag);
  if (prelude.includes("<!-- kandown:")) {
    addError2(errors, "malformed_capsule", "capsule.sections", "Malformed Kandown tag before the first section");
    return sections;
  }
  let cursor = firstTag;
  while (cursor < source.length) {
    const remaining = source.slice(cursor);
    const open2 = remaining.match(SECTION_OPEN);
    if (!open2) {
      addError2(errors, "malformed_capsule", `capsule.sections[${sections.length}]`, "Malformed Kandown section tag");
      return sections;
    }
    const rawKind = open2[1] ?? "";
    if (!isCapsuleSectionKind(rawKind)) {
      addError2(errors, "unknown_section", `capsule.sections[${sections.length}]`, `Unknown Kandown section kind "${rawKind}"`);
      return sections;
    }
    let path;
    try {
      path = decodeURIComponent(open2[2] ?? "");
    } catch {
      addError2(errors, "malformed_capsule", `capsule.sections[${sections.length}].path`, "Section path is not valid URI encoding");
      return sections;
    }
    if (!isSafeWorkflowPath(path)) {
      addError2(errors, "unsafe_path", `capsule.sections[${sections.length}].path`, `Section path "${path}" is unsafe`);
      return sections;
    }
    const length = Number(open2[3]);
    if (!Number.isSafeInteger(length) || length < 0) {
      addError2(errors, "malformed_capsule", `capsule.sections[${sections.length}].chars`, "Section character count is invalid");
      return sections;
    }
    const contentStart = cursor + open2[0].length;
    const contentEnd = contentStart + length;
    if (contentEnd > source.length) {
      addError2(errors, "malformed_capsule", `capsule.sections[${sections.length}]`, "Section content is shorter than its declared character count");
      return sections;
    }
    const content = source.slice(contentStart, contentEnd);
    if (!source.startsWith(SECTION_CLOSE, contentEnd)) {
      addError2(errors, "malformed_capsule", `capsule.sections[${sections.length}]`, "Section closing tag is missing or misplaced");
      return sections;
    }
    sections.push({ kind: rawKind, path, content });
    cursor = contentEnd + SECTION_CLOSE.length;
    if (cursor === source.length) break;
    const next = source.indexOf("<!-- kandown:", cursor);
    if (next === -1) {
      if (source.slice(cursor).trim()) addError2(errors, "malformed_capsule", "capsule.sections", "Unexpected content after the final section");
      break;
    }
    if (source.slice(cursor, next).trim()) {
      addError2(errors, "malformed_capsule", "capsule.sections", "Only whitespace may appear between Kandown sections");
      return sections;
    }
    cursor = next;
  }
  return sections;
}
function validateSectionSet(sections, errors) {
  const seenPaths = /* @__PURE__ */ new Set();
  const singletonCounts = /* @__PURE__ */ new Map();
  for (const section2 of sections) {
    if (seenPaths.has(section2.path)) {
      addError2(errors, "duplicate_section", `capsule.sections.${section2.path}`, `Duplicate capsule section path "${section2.path}"`);
    }
    seenPaths.add(section2.path);
    if (section2.kind !== "template") singletonCounts.set(section2.kind, (singletonCounts.get(section2.kind) ?? 0) + 1);
  }
  for (const kind of ["manifest", "protocol", "guide", "board"]) {
    const count = singletonCounts.get(kind) ?? 0;
    if ((kind === "manifest" || kind === "protocol") && count === 0) {
      addError2(errors, "missing_file", `capsule.sections.${kind}`, `Capsule requires one ${kind} section`);
    }
    if (count > 1) addError2(errors, "duplicate_section", `capsule.sections.${kind}`, `Capsule contains duplicate ${kind} sections`);
  }
  for (const section2 of sections) {
    const expected = section2.kind === "manifest" ? section2.path === "manifest.json" : section2.kind === "protocol" ? section2.path === "protocol.md" : section2.kind === "guide" ? section2.path === "guide.md" : section2.kind === "board" ? section2.path === "board.json" : /^templates\/[^/]+\.md$/.test(section2.path);
    if (!expected) addError2(errors, "invalid_value", `capsule.sections.${section2.path}`, `Path does not match ${section2.kind} section policy`);
  }
}
function importWorkflowCapsule(source) {
  const errors = [];
  if (typeof source !== "string") {
    addError2(errors, "invalid_type", "capsule", "Workflow capsule must be a string");
    return failure2(errors);
  }
  if (utf8Size(source) > WORKFLOW_CAPSULE_MAX_BYTES) {
    addError2(errors, "capsule_too_large", "capsule", `Workflow capsule exceeds the ${WORKFLOW_CAPSULE_MAX_BYTES} byte limit`);
    return failure2(errors);
  }
  const frontmatter = parseFrontmatter(source, errors);
  if (!frontmatter.value) return failure2(errors);
  const sections = parseSections(source, frontmatter.bodyStart, errors);
  validateSectionSet(sections, errors);
  if (errors.length > 0) return failure2(errors);
  const files = {};
  for (const section2 of sections) files[section2.path] = section2.content;
  const packageResult = loadWorkflowPackage(files);
  if (!packageResult.ok) return packageResult;
  if (packageResult.value.manifest.id !== frontmatter.value.id) {
    addError2(errors, "invalid_value", "capsule.frontmatter.id", "Capsule id does not match manifest id");
  }
  if (packageResult.value.manifest.formatVersion !== frontmatter.value.formatVersion) {
    addError2(errors, "invalid_value", "capsule.frontmatter.formatVersion", "Capsule formatVersion does not match the manifest");
  }
  return errors.length > 0 ? failure2(errors) : packageResult;
}
var WORKFLOW_CAPSULE_MAX_BYTES, CAPSULE_FIELDS, SECTION_KINDS, EXECUTABLE_FIELDS, SECTION_OPEN, SECTION_CLOSE;
var init_capsule = __esm({
  "src/lib/workflows/capsule.ts"() {
    "use strict";
    init_validation();
    WORKFLOW_CAPSULE_MAX_BYTES = 1048576;
    CAPSULE_FIELDS = /* @__PURE__ */ new Set(["kind", "capsuleVersion", "formatVersion", "id"]);
    SECTION_KINDS = /* @__PURE__ */ new Set(["manifest", "protocol", "guide", "board", "template"]);
    EXECUTABLE_FIELDS = /* @__PURE__ */ new Set([
      "bin",
      "command",
      "commands",
      "entry",
      "entrypoint",
      "executable",
      "hooks",
      "main",
      "module",
      "permissions",
      "runtime",
      "script",
      "scripts"
    ]);
    SECTION_OPEN = /^<!-- kandown:section kind=([a-z]+) path=([^ ]+) chars=(\d+) -->\n/;
    SECTION_CLOSE = "\n<!-- kandown:end -->";
  }
});

// src/lib/workflows/skills.ts
function fail(errors) {
  return { ok: false, errors };
}
function addError3(errors, code, path, message) {
  errors.push({ code, path, message });
}
function isRecord3(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function validateSkillChat(item, errors) {
  const raw = item.chat;
  if (raw === void 0) return;
  if (!isRecord3(raw)) {
    addError3(errors, "invalid_type", "manifest.chat", "chat must be an object");
    return;
  }
  const chatAllowed = /* @__PURE__ */ new Set(["button", "scope", "interactive", "autoApply"]);
  for (const key of Object.keys(raw)) if (!chatAllowed.has(key)) addError3(errors, "unknown_field", `manifest.chat.${key}`, `Unknown chat field "${key}"`);
  if (raw.button === void 0) addError3(errors, "missing_field", "manifest.chat.button", "chat.button is required");
  else if (!isRecord3(raw.button)) addError3(errors, "invalid_type", "manifest.chat.button", "chat.button must be an object");
  else {
    const button = raw.button;
    const buttonAllowed = /* @__PURE__ */ new Set(["label", "icon"]);
    for (const key of Object.keys(button)) if (!buttonAllowed.has(key)) addError3(errors, "unknown_field", `manifest.chat.button.${key}`, `Unknown chat button field "${key}"`);
    const label = button.label;
    if (label === void 0) addError3(errors, "missing_field", "manifest.chat.button.label", "label must be a non-empty string");
    else if (typeof label !== "string" || !label.trim()) addError3(errors, "invalid_value", "manifest.chat.button.label", "label must be a non-empty string");
    else if (label.length > CHAT_LABEL_MAX) addError3(errors, "invalid_value", "manifest.chat.button.label", `label must be at most ${CHAT_LABEL_MAX} characters`);
    const icon = button.icon;
    if (icon !== void 0 && (typeof icon !== "string" || !icon.trim())) addError3(errors, "invalid_value", "manifest.chat.button.icon", "icon must be a non-empty string");
  }
  const scope = raw.scope;
  if (scope === void 0) addError3(errors, "missing_field", "manifest.chat.scope", 'scope must be "task" or "board"');
  else if (typeof scope !== "string" || !CHAT_SCOPES.has(scope)) addError3(errors, "invalid_value", "manifest.chat.scope", 'scope must be "task" or "board"');
  for (const flag of ["interactive", "autoApply"]) {
    if (raw[flag] !== void 0 && typeof raw[flag] !== "boolean") addError3(errors, "invalid_type", `manifest.chat.${flag}`, `${flag} must be a boolean`);
  }
}
function parseSkillChat(item) {
  if (!isRecord3(item.chat) || !isRecord3(item.chat.button)) return void 0;
  const chat = item.chat;
  const button = chat.button;
  return {
    button: { label: button.label, ...typeof button.icon === "string" ? { icon: button.icon } : {} },
    scope: chat.scope,
    interactive: chat.interactive === true,
    autoApply: chat.autoApply === true
  };
}
function loadWorkflowSkill(files) {
  const errors = [];
  let raw;
  try {
    raw = JSON.parse(files["manifest.json"] ?? "");
  } catch {
    return fail([{ code: "malformed_json", path: "manifest.json", message: "Skill manifest must contain valid JSON" }]);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail([{ code: "invalid_type", path: "manifest", message: "Skill manifest must be an object" }]);
  const item = raw;
  const allowed = /* @__PURE__ */ new Set(["formatVersion", "id", "name", "version", "description", "instructions", "compatibleWorkflows", "requiredRoles", "chat"]);
  for (const key of Object.keys(item)) if (!allowed.has(key)) addError3(errors, "unknown_field", `manifest.${key}`, `Unknown skill field "${key}"`);
  const string = (key) => {
    const value = item[key];
    if (typeof value !== "string" || !value.trim()) {
      addError3(errors, value === void 0 ? "missing_field" : "invalid_value", `manifest.${key}`, `${key} must be a non-empty string`);
      return "";
    }
    return value;
  };
  const id = string("id");
  const name = string("name");
  const version = string("version");
  const description = string("description");
  const instructions = string("instructions");
  if (item.formatVersion !== 1) addError3(errors, "invalid_value", "manifest.formatVersion", "formatVersion must be 1");
  if (id && !ID.test(id)) addError3(errors, "invalid_value", "manifest.id", "Skill id must be kebab-case");
  if (version && !VERSION.test(version)) addError3(errors, "invalid_value", "manifest.version", "Skill version must be semver-like");
  if (instructions && (!/^([a-zA-Z0-9._-]+)\.md$/.test(instructions) || instructions.includes(".."))) addError3(errors, "unsafe_path", "manifest.instructions", "Skill instructions must be a safe root Markdown path");
  const compatibleWorkflows = item.compatibleWorkflows === void 0 ? void 0 : Array.isArray(item.compatibleWorkflows) && item.compatibleWorkflows.every((value) => typeof value === "string" && ID.test(value)) ? [...new Set(item.compatibleWorkflows)] : void 0;
  if (item.compatibleWorkflows !== void 0 && !compatibleWorkflows) addError3(errors, "invalid_type", "manifest.compatibleWorkflows", "compatibleWorkflows must contain kebab-case ids");
  const requiredRoles = item.requiredRoles === void 0 ? void 0 : Array.isArray(item.requiredRoles) && item.requiredRoles.every((value) => ROLES2.has(value)) ? [...new Set(item.requiredRoles)] : void 0;
  if (item.requiredRoles !== void 0 && !requiredRoles) addError3(errors, "invalid_type", "manifest.requiredRoles", "requiredRoles contains an unknown role");
  validateSkillChat(item, errors);
  const expected = /* @__PURE__ */ new Set(["manifest.json", instructions]);
  for (const path of Object.keys(files)) if (!expected.has(path)) addError3(errors, "unknown_file", path, `Undeclared skill file "${path}"`);
  const content = files[instructions];
  if (instructions && typeof content !== "string") addError3(errors, "missing_file", instructions, `Missing skill instructions "${instructions}"`);
  if (errors.length) return fail(errors);
  const chat = parseSkillChat(item);
  return { ok: true, value: { formatVersion: 1, id, name, version, description, instructions, ...compatibleWorkflows ? { compatibleWorkflows } : {}, ...requiredRoles ? { requiredRoles } : {}, ...chat ? { chat } : {}, content } };
}
var ID, VERSION, ROLES2, CHAT_SCOPES, CHAT_LABEL_MAX;
var init_skills = __esm({
  "src/lib/workflows/skills.ts"() {
    "use strict";
    ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
    VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
    ROLES2 = /* @__PURE__ */ new Set(["backlog", "ready", "active", "review", "terminal", "custom"]);
    CHAT_SCOPES = /* @__PURE__ */ new Set(["task", "board"]);
    CHAT_LABEL_MAX = 40;
  }
});

// src/lib/workflows/index.ts
var init_workflows = __esm({
  "src/lib/workflows/index.ts"() {
    "use strict";
    init_validation();
    init_capsule();
    init_skills();
  }
});

// src/cli/lib/workflows-store.ts
var workflows_store_exports = {};
__export(workflows_store_exports, {
  WORKFLOW_REGISTRY_URL: () => WORKFLOW_REGISTRY_URL,
  applyWorkflowUpdate: () => applyWorkflowUpdate,
  fetchWorkflowRegistry: () => fetchWorkflowRegistry,
  installStoreWorkflow: () => installStoreWorkflow,
  previewWorkflowUpdate: () => previewWorkflowUpdate
});
import { createHash as createHash4 } from "crypto";
import { existsSync as existsSync28, readFileSync as readFileSync28 } from "fs";
import { join as join35 } from "path";
function installFilePath(kandownDir) {
  return join35(kandownDir, "workflow-installs.json");
}
function readInstalls(kandownDir) {
  try {
    const parsed = JSON.parse(readFileSync28(installFilePath(kandownDir), "utf8"));
    return parsed.version === 1 && parsed.installs && typeof parsed.installs === "object" ? parsed : { version: 1, installs: {} };
  } catch {
    return { version: 1, installs: {} };
  }
}
function writeInstalls(kandownDir, value) {
  atomicWriteFileSync(installFilePath(kandownDir), `${JSON.stringify(value, null, 2)}
`);
}
function validEntry(entry) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
  const item = entry;
  return typeof item.id === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.id) && typeof item.name === "string" && typeof item.author === "string" && typeof item.repo === "string" && typeof item.ref === "string" && (/^[0-9a-f]{40}$/i.test(item.ref) || /^v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(item.ref)) && typeof item.capsule === "string" && !item.capsule.includes("..") && !item.capsule.startsWith("/") && typeof item.sha256 === "string" && /^[0-9a-f]{64}$/i.test(item.sha256) && typeof item.version === "string";
}
async function fetchWorkflowRegistry(url = WORKFLOW_REGISTRY_URL) {
  try {
    const response = await fetch(url, { headers: { Accept: "application/json" } });
    if (!response.ok) return { entries: [], url, error: `HTTP ${response.status}` };
    const payload = await response.json();
    const raw = Array.isArray(payload) ? payload : payload && typeof payload === "object" ? payload.entries : [];
    if (!Array.isArray(raw)) return { entries: [], url, error: "Registry entries must be an array." };
    const entries = raw.filter(validEntry);
    return { entries, url, ...entries.length !== raw.length ? { error: `${raw.length - entries.length} invalid registry entries were ignored.` } : {} };
  } catch (error) {
    return { entries: [], url, error: error instanceof Error ? error.message : String(error) };
  }
}
function rawBase(entry) {
  const repo = entry.repo.replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/^\/+|\/+$/g, "");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new Error("Registry repository must be a GitHub owner/repo pair.");
  return `https://raw.githubusercontent.com/${repo}/${entry.ref}`;
}
async function fetchPackage(entry) {
  if (!validEntry(entry)) throw new Error("Invalid workflow registry entry.");
  const response = await fetch(`${rawBase(entry)}/${entry.capsule}`, { headers: { Accept: "text/markdown" } });
  if (!response.ok) throw new Error(`Capsule fetch failed: HTTP ${response.status}`);
  const capsule = await response.text();
  const checksum = createHash4("sha256").update(capsule).digest("hex");
  if (checksum !== entry.sha256.toLowerCase()) throw new Error("Workflow capsule checksum does not match the approved index.");
  const imported = importWorkflowCapsule(capsule);
  if (!imported.ok) throw new Error(imported.errors.map((item) => `${item.path}: ${item.message}`).join("; "));
  if (imported.value.manifest.id !== entry.id || imported.value.manifest.version !== entry.version) throw new Error("Registry metadata does not match the workflow capsule.");
  return {
    capsule,
    workflow: {
      ...imported.value,
      manifest: {
        ...imported.value.manifest,
        provenance: { sourceId: entry.id, sourceVersion: entry.version, repository: entry.repo, ref: entry.ref }
      }
    }
  };
}
async function installStoreWorkflow(kandownDir, entry) {
  try {
    if (existsSync28(join35(kandownDir, "workflows", entry.id))) return { ok: false, error: `Workflow ${entry.id} already exists.` };
    const { workflow } = await fetchPackage(entry);
    writeWorkflowPackage(kandownDir, workflow);
    const installs = readInstalls(kandownDir);
    installs.installs[entry.id] = { ...entry, installedAt: (/* @__PURE__ */ new Date()).toISOString() };
    writeInstalls(kandownDir, installs);
    return { ok: true, id: entry.id };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
function simpleDiff(before, after) {
  const left = before.split("\n");
  const right = after.split("\n");
  const lines = [];
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length && lines.length < 400; index += 1) {
    if (left[index] === right[index]) continue;
    if (left[index] !== void 0) lines.push(`- ${left[index]}`);
    if (right[index] !== void 0) lines.push(`+ ${right[index]}`);
  }
  return lines.join("\n") || "No content changes.";
}
async function previewWorkflowUpdate(kandownDir, entry) {
  const current = loadWorkflowById(kandownDir, entry.id);
  const currentCapsule = exportWorkflowCapsule(current);
  if (!currentCapsule.ok) throw new Error(currentCapsule.errors.map((item) => item.message).join("; "));
  const next = await fetchPackage(entry);
  const nextCapsule = exportWorkflowCapsule(next.workflow);
  if (!nextCapsule.ok) throw new Error(nextCapsule.errors.map((item) => item.message).join("; "));
  return {
    id: entry.id,
    currentVersion: current.manifest.version,
    nextVersion: next.workflow.manifest.version,
    changed: currentCapsule.value !== nextCapsule.value,
    diff: simpleDiff(currentCapsule.value, nextCapsule.value),
    entry
  };
}
async function applyWorkflowUpdate(kandownDir, entry, confirmed) {
  if (!confirmed) return { ok: false, error: "Explicit update confirmation is required." };
  try {
    const { workflow } = await fetchPackage(entry);
    replaceStoreWorkflowPackage(kandownDir, workflow);
    const installs = readInstalls(kandownDir);
    installs.installs[entry.id] = { ...entry, installedAt: (/* @__PURE__ */ new Date()).toISOString() };
    writeInstalls(kandownDir, installs);
    return { ok: true, id: entry.id };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
var WORKFLOW_REGISTRY_URL;
var init_workflows_store = __esm({
  "src/cli/lib/workflows-store.ts"() {
    "use strict";
    init_workflows();
    init_atomic_write();
    init_workflows_cli();
    WORKFLOW_REGISTRY_URL = "https://raw.githubusercontent.com/vava-nessa/kandown/main/registry/workflows.json";
  }
});

// src/cli/lib/workflows-cli.ts
import { existsSync as existsSync29, mkdirSync as mkdirSync16, readFileSync as readFileSync29, readdirSync as readdirSync13, statSync as statSync10, unlinkSync as unlinkSync8 } from "fs";
import { basename as basename13, join as join36, resolve as resolve13 } from "path";
function sourceFiles(directory, prefix = "") {
  const files = {};
  for (const name of readdirSync13(directory)) {
    const absolute = join36(directory, name);
    const relative4 = prefix ? `${prefix}/${name}` : name;
    if (statSync10(absolute).isDirectory()) Object.assign(files, sourceFiles(absolute, relative4));
    else files[relative4] = readFileSync29(absolute, "utf8");
  }
  return files;
}
function workflowRoots(kandownDir) {
  return [
    { directory: join36(kandownDir, "workflows"), source: "local" },
    { directory: join36(PKG_ROOT, "templates", "workflows"), source: "built-in" }
  ];
}
function installedStoreIds(kandownDir) {
  try {
    const raw = JSON.parse(readFileSync29(join36(kandownDir, "workflow-installs.json"), "utf8"));
    return new Set(Object.keys(raw.installs ?? {}));
  } catch {
    return /* @__PURE__ */ new Set();
  }
}
function workflowDirectory(kandownDir, id) {
  return workflowRoots(kandownDir).map((root) => ({ directory: join36(root.directory, id), source: root.source })).find((item) => existsSync29(join36(item.directory, "manifest.json"))) ?? null;
}
function packageDirectories(root) {
  if (!existsSync29(root)) return [];
  return readdirSync13(root, { withFileTypes: true }).filter((entry) => entry.isDirectory() && existsSync29(join36(root, entry.name, "manifest.json"))).map((entry) => join36(root, entry.name));
}
function compatibilityError(workflow) {
  const minimum = workflow.manifest.minKandownVersion;
  if (!minimum || semverGt(minimum, getCurrentVersion()) <= 0) return null;
  return `Requires Kandown ${minimum} or newer; running ${getCurrentVersion()}.`;
}
function listWorkflowPackages(kandownDir) {
  const active = loadConfig(kandownDir).workflow.active;
  const summaries = /* @__PURE__ */ new Map();
  for (const root of workflowRoots(kandownDir)) {
    for (const directory of packageDirectories(root.directory)) {
      let rawId = basename13(directory);
      let name = rawId;
      let version = "unknown";
      let description = "";
      let valid = false;
      let errors = [];
      try {
        const result = loadWorkflowPackage(sourceFiles(directory));
        if (result.ok) {
          rawId = result.value.manifest.id;
          name = result.value.manifest.name;
          version = result.value.manifest.version;
          description = result.value.manifest.description;
          const incompatible = compatibilityError(result.value);
          valid = !incompatible;
          if (incompatible) errors = [incompatible];
        } else errors = result.errors.map((item) => `${item.path}: ${item.message}`);
      } catch (error) {
        errors = [error instanceof Error ? error.message : String(error)];
      }
      const source = root.source === "local" && installedStoreIds(kandownDir).has(rawId) ? "store" : root.source;
      if (!summaries.has(rawId)) summaries.set(rawId, {
        id: rawId,
        name,
        version,
        description,
        source,
        active: rawId === active,
        valid,
        errors
      });
    }
  }
  return [...summaries.values()].sort((a, b) => a.name.localeCompare(b.name));
}
function loadWorkflowById(kandownDir, id) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new Error("Workflow id must be kebab-case.");
  for (const root of workflowRoots(kandownDir)) {
    const directory = join36(root.directory, id);
    if (!existsSync29(join36(directory, "manifest.json"))) continue;
    const result = loadWorkflowPackage(sourceFiles(directory));
    if (!result.ok) throw new Error(result.errors.map((item) => `${item.path}: ${item.message}`).join("; "));
    const incompatible = compatibilityError(result.value);
    if (incompatible) throw new Error(incompatible);
    return result.value;
  }
  throw new Error(`Workflow "${id}" is not installed.`);
}
function missingWorkflowRoles(kandownDir, workflow) {
  const config = loadConfig(kandownDir);
  return workflow.manifest.requiredRoles.filter((role) => resolveColumnNamesByRole(config, role).length === 0);
}
function forkWorkflow(kandownDir, id) {
  const source = loadWorkflowById(kandownDir, id);
  const forkId = `${id}-local`;
  const fork = {
    ...source,
    manifest: {
      ...source.manifest,
      id: forkId,
      name: `${source.manifest.name} Local`,
      version: `${source.manifest.version}+local.1`,
      provenance: {
        sourceId: source.manifest.id,
        sourceVersion: source.manifest.version,
        ...source.manifest.provenance?.repository ? { repository: source.manifest.provenance.repository } : {},
        ...source.manifest.provenance?.ref ? { ref: source.manifest.provenance.ref } : {},
        forkedAt: (/* @__PURE__ */ new Date()).toISOString()
      }
    }
  };
  writeWorkflowPackage(kandownDir, fork);
  return fork;
}
function updateLocalWorkflowFile(kandownDir, id, path, content) {
  const located = workflowDirectory(kandownDir, id);
  if (!located || located.source !== "local") throw new Error("Only local workflows are editable. Fork this workflow first.");
  if (installedStoreIds(kandownDir).has(id)) throw new Error("Store workflows are immutable. Fork this workflow first.");
  const current = loadWorkflowById(kandownDir, id);
  const declared = new Set([
    current.manifest.protocol,
    current.manifest.guide,
    ...current.manifest.taskTemplates.map((template) => template.file)
  ].filter((item) => Boolean(item)));
  if (!declared.has(path) || !path.endsWith(".md") || path.includes("..")) throw new Error("File is not an editable declared Markdown source.");
  const nextFiles = { ...sourceFiles(located.directory), [path]: content };
  const validated = loadWorkflowPackage(nextFiles);
  if (!validated.ok) throw new Error(validated.errors.map((item) => `${item.path}: ${item.message}`).join("; "));
  atomicWriteFileSync(join36(located.directory, path), content);
  return validated.value;
}
function presetColumns(workflow) {
  const columns = workflow.boardPreset?.value.columns;
  if (!Array.isArray(columns)) throw new Error("Workflow has no valid board preset columns.");
  return columns.map((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`board.columns[${index}] must be an object.`);
    const item = raw;
    if (typeof item.name !== "string" || !item.name.trim()) throw new Error(`board.columns[${index}].name is required.`);
    const roles = ["backlog", "ready", "active", "review", "terminal", "custom"];
    if (!roles.includes(item.role)) throw new Error(`board.columns[${index}].role is invalid.`);
    return { name: item.name.trim(), role: item.role, ...typeof item.instructions === "string" ? { instructions: item.instructions } : {} };
  });
}
function previewBoardPreset(kandownDir, id) {
  const workflow = loadWorkflowById(kandownDir, id);
  const preset = presetColumns(workflow);
  const config = loadConfig(kandownDir);
  const board = readBoard(kandownDir);
  const counts = new Map(board.columns.map((column) => [column.name, column.tasks.length]));
  const byRole = new Map(preset.map((column) => [column.role, column.name]));
  const targetColumns = preset.map((column) => column.name);
  const statusMapping = {};
  const preservedColumns = [];
  for (const current of config.board.columns) {
    const role = config.board.columnMeta[current]?.role ?? "custom";
    const target = byRole.get(role) ?? (targetColumns.includes(current) ? current : void 0);
    if (target) statusMapping[current] = target;
    else if ((counts.get(current) ?? 0) > 0) {
      statusMapping[current] = current;
      targetColumns.push(current);
      preservedColumns.push(current);
    }
  }
  const taskMoves = Object.entries(statusMapping).filter(([from, to]) => from !== to && (counts.get(from) ?? 0) > 0).map(([from, to]) => ({ from, to, count: counts.get(from) ?? 0 }));
  return { workflowId: id, currentColumns: config.board.columns, targetColumns, statusMapping, taskMoves, preservedColumns };
}
function applyBoardPreset(kandownDir, id) {
  const preview = previewBoardPreset(kandownDir, id);
  const preset = presetColumns(loadWorkflowById(kandownDir, id));
  const before = loadConfig(kandownDir);
  const doneAfter = preset.find((column) => column.role === "terminal")?.name ?? preview.targetColumns.at(-1);
  for (const taskId of listTaskIds(kandownDir)) {
    const task = readTask(kandownDir, taskId);
    const from = task.frontmatter.status ?? preview.currentColumns[0];
    const to = preview.statusMapping[from] ?? from;
    if (to === from) continue;
    const path = findTaskPath(kandownDir, taskId);
    if (!path) continue;
    atomicWriteFileSync(path, serializeTaskFile(stampUpdated(doneDateOnWrite(
      { ...task.frontmatter, status: to },
      isDoneColumn(from, before),
      to === doneAfter
    )), task.body));
  }
  const config = loadConfig(kandownDir);
  const nextMeta = {};
  for (const column of preset) nextMeta[column.name] = { role: column.role, ...column.instructions ? { instructions: column.instructions } : {} };
  for (const preserved of preview.preservedColumns) nextMeta[preserved] = config.board.columnMeta[preserved] ?? { role: "custom" };
  config.board.columns = preview.targetColumns;
  config.board.columnMeta = nextMeta;
  saveConfig(kandownDir, config);
  return preview;
}
function writeWorkflowPackage(kandownDir, workflow) {
  const directory = join36(kandownDir, "workflows", workflow.manifest.id);
  if (existsSync29(directory)) throw new Error(`Local workflow "${workflow.manifest.id}" already exists.`);
  mkdirSync16(join36(directory, "templates"), { recursive: true });
  atomicWriteFileSync(join36(directory, "manifest.json"), `${JSON.stringify(workflow.manifest, null, 2)}
`);
  atomicWriteFileSync(join36(directory, workflow.protocol.path), workflow.protocol.content);
  if (workflow.guide) atomicWriteFileSync(join36(directory, workflow.guide.path), workflow.guide.content);
  if (workflow.boardPreset) atomicWriteFileSync(join36(directory, workflow.boardPreset.path), workflow.boardPreset.content);
  for (const template of workflow.taskTemplates) atomicWriteFileSync(join36(directory, template.file), template.content);
  return directory;
}
function replaceStoreWorkflowPackage(kandownDir, workflow) {
  if (!installedStoreIds(kandownDir).has(workflow.manifest.id)) throw new Error("Only store-installed workflows can be updated in place.");
  const directory = join36(kandownDir, "workflows", workflow.manifest.id);
  const declared = new Set(["manifest.json", workflow.protocol.path, workflow.guide?.path, workflow.boardPreset?.path, ...workflow.taskTemplates.map((item) => item.file)].filter((item) => Boolean(item)));
  if (existsSync29(directory)) {
    for (const path of Object.keys(sourceFiles(directory))) if (!declared.has(path)) unlinkSync8(join36(directory, path));
  } else mkdirSync16(join36(directory, "templates"), { recursive: true });
  atomicWriteFileSync(join36(directory, "manifest.json"), `${JSON.stringify(workflow.manifest, null, 2)}
`);
  atomicWriteFileSync(join36(directory, workflow.protocol.path), workflow.protocol.content);
  if (workflow.guide) atomicWriteFileSync(join36(directory, workflow.guide.path), workflow.guide.content);
  if (workflow.boardPreset) atomicWriteFileSync(join36(directory, workflow.boardPreset.path), workflow.boardPreset.content);
  for (const template of workflow.taskTemplates) {
    mkdirSync16(join36(directory, "templates"), { recursive: true });
    atomicWriteFileSync(join36(directory, template.file), template.content);
  }
  return directory;
}
async function cmdWorkflow(rawArgs) {
  const args = taskParseArgs(rawArgs);
  const sub = args.positional[0];
  const { kandownDir } = ensureKandownDir(rawArgs);
  if (!sub || sub === "list" || sub === "ls") {
    for (const item of listWorkflowPackages(kandownDir)) {
      log(`${item.active ? "*" : " "} ${item.id} ${item.version} [${item.source}]${item.valid ? "" : " INVALID"}`);
      if (!item.valid) for (const message of item.errors) log(`    ${message}`);
    }
    return;
  }
  try {
    if (sub === "store") {
      const { fetchWorkflowRegistry: fetchWorkflowRegistry2 } = await Promise.resolve().then(() => (init_workflows_store(), workflows_store_exports));
      const registry = await fetchWorkflowRegistry2();
      if (registry.error) info(`Registry warning: ${registry.error}`);
      if (registry.entries.length === 0) {
        info("No approved community workflows are published yet.");
        return;
      }
      for (const entry of registry.entries) log(`${entry.id} ${entry.version} by ${entry.author}: ${entry.description ?? entry.name}`);
      return;
    }
    if (sub === "install") {
      const { fetchWorkflowRegistry: fetchWorkflowRegistry2, installStoreWorkflow: installStoreWorkflow2 } = await Promise.resolve().then(() => (init_workflows_store(), workflows_store_exports));
      const id = args.positional[1] ?? "";
      const registry = await fetchWorkflowRegistry2();
      const entry = registry.entries.find((item) => item.id === id);
      if (!entry) throw new Error(`Workflow ${id} is not present in the approved registry.`);
      const result = await installStoreWorkflow2(kandownDir, entry);
      if (!result.ok) throw new Error(result.error ?? "Install failed.");
      success(`Installed immutable workflow ${id}@${entry.version}.`);
      return;
    }
    if (sub === "update") {
      const { applyWorkflowUpdate: applyWorkflowUpdate2, fetchWorkflowRegistry: fetchWorkflowRegistry2, previewWorkflowUpdate: previewWorkflowUpdate2 } = await Promise.resolve().then(() => (init_workflows_store(), workflows_store_exports));
      const id = args.positional[1] ?? "";
      const registry = await fetchWorkflowRegistry2();
      const entry = registry.entries.find((item) => item.id === id);
      if (!entry) throw new Error(`Workflow ${id} is not present in the approved registry.`);
      const preview = await previewWorkflowUpdate2(kandownDir, entry);
      log(`${preview.currentVersion} -> ${preview.nextVersion}

${preview.diff}`);
      if (args.flags.confirm !== true) {
        info("Preview only. Re-run with --confirm to apply this validated update.");
        return;
      }
      const result = await applyWorkflowUpdate2(kandownDir, entry, true);
      if (!result.ok) throw new Error(result.error ?? "Update failed.");
      success(`Updated ${id} to ${entry.version}.`);
      return;
    }
    if (sub === "show") {
      const workflow = loadWorkflowById(kandownDir, args.positional[1] ?? "");
      log(`# ${workflow.manifest.name}

${workflow.manifest.description}

Version: ${workflow.manifest.version}
Author: ${workflow.manifest.author}
Required roles: ${workflow.manifest.requiredRoles.join(", ")}
Templates: ${workflow.taskTemplates.map((item) => `${item.id}${item.default ? " (default)" : ""}`).join(", ") || "none"}
Attribution: ${workflow.manifest.attribution.map((item) => item.name).join(", ") || "none"}

${workflow.protocol.content}${workflow.guide ? `

---

${workflow.guide.content}` : ""}`);
      return;
    }
    if (sub === "template") {
      const workflow = loadWorkflowById(kandownDir, args.positional[1] ?? "");
      const templateId = args.positional[2];
      if (!templateId) {
        for (const template2 of workflow.taskTemplates) log(`${template2.id}${template2.default ? " *" : ""}: ${template2.name} - ${template2.description}`);
        return;
      }
      const template = workflow.taskTemplates.find((item) => item.id === templateId);
      if (!template) throw new Error(`Template ${templateId} is not declared by ${workflow.manifest.id}.`);
      log(template.content);
      return;
    }
    if (sub === "use") {
      const id = args.positional[1] ?? "";
      const workflow = loadWorkflowById(kandownDir, id);
      const missing = missingWorkflowRoles(kandownDir, workflow);
      if (missing.length > 0) throw new Error(`Workflow requires missing column roles: ${missing.join(", ")}.${workflow.boardPreset ? " Preview its board preset in Settings." : ""}`);
      const config = loadConfig(kandownDir);
      config.workflow.active = workflow.manifest.id;
      saveConfig(kandownDir, config);
      success(`Using workflow ${workflow.manifest.name}.`);
      if (workflow.boardPreset) info("This workflow includes a board preset. It was not applied automatically. Preview it in Settings.");
      return;
    }
    if (sub === "validate" || sub === "pack") {
      const directory = resolve13(args.positional[1] ?? "");
      if (!existsSync29(join36(directory, "manifest.json"))) throw new Error("Expected a workflow directory containing manifest.json.");
      const result = loadWorkflowPackage(sourceFiles(directory));
      if (!result.ok) throw new Error(result.errors.map((item) => `${item.path}: ${item.message}`).join("\n"));
      if (sub === "validate") {
        success(`Valid workflow ${result.value.manifest.id}@${result.value.manifest.version}.`);
        return;
      }
      const capsule = exportWorkflowCapsule(result.value);
      if (!capsule.ok) throw new Error(capsule.errors.map((item) => item.message).join("; "));
      const destination = resolve13(String(args.flags.output || `${result.value.manifest.id}.kandown-workflow.md`));
      atomicWriteFileSync(destination, capsule.value);
      success(`Packed ${destination}.`);
      return;
    }
    if (sub === "import") {
      const capsulePath = resolve13(args.positional[1] ?? "");
      const result = importWorkflowCapsule(readFileSync29(capsulePath, "utf8"));
      if (!result.ok) throw new Error(result.errors.map((item) => `${item.path}: ${item.message}`).join("\n"));
      success(`Imported ${writeWorkflowPackage(kandownDir, result.value)}.`);
      return;
    }
    throw new Error(`Unknown workflow subcommand: ${sub}`);
  } catch (error) {
    err(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
var init_workflows_cli = __esm({
  "src/cli/lib/workflows-cli.ts"() {
    "use strict";
    init_workflows();
    init_atomic_write();
    init_cli_shared();
    init_config2();
    init_updater();
    init_board_reader();
    init_serializer();
    init_task_meta();
    init_done_date();
    init_config();
  }
});

// src/cli/cli.ts
init_updater();
import { existsSync as existsSync45 } from "fs";
import { join as join53 } from "path";

// src/cli/lib/daemon.ts
init_updater();
import { existsSync as existsSync2, readFileSync as readFileSync2, unlinkSync as unlinkSync2 } from "fs";
import { dirname as dirname2, join as join2 } from "path";
import { execFileSync, spawn as spawn2 } from "child_process";
import { createConnection } from "net";
function metadataPath(kandownDir) {
  return join2(kandownDir, "daemon.json");
}
function isRecord(value) {
  return typeof value === "object" && value !== null;
}
function parseMetadata(value) {
  if (!isRecord(value)) return null;
  const { pid, port, url, kandownDir, startedAt, version, token } = value;
  if (typeof pid !== "number" || !Number.isInteger(pid)) return null;
  if (typeof port !== "number" || !Number.isInteger(port)) return null;
  if (typeof url !== "string" || typeof kandownDir !== "string") return null;
  if (typeof startedAt !== "string") return null;
  if (version !== null && typeof version !== "string" && version !== void 0) return null;
  if (token !== null && typeof token !== "string" && token !== void 0) return null;
  return { pid, port, url, kandownDir, startedAt, version: version ?? null, token: typeof token === "string" ? token : null };
}
function readDaemonMetadata(kandownDir) {
  const path = metadataPath(kandownDir);
  if (!existsSync2(path)) return null;
  try {
    return parseMetadata(JSON.parse(readFileSync2(path, "utf8")));
  } catch {
    return null;
  }
}
function removeDaemonMetadata(kandownDir) {
  try {
    const path = metadataPath(kandownDir);
    if (existsSync2(path)) unlinkSync2(path);
  } catch {
  }
}
function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
function parseRemoteDaemonInfo(value) {
  if (!isRecord(value)) return null;
  const { ok, pid, kandownDir, version } = value;
  if (ok !== true || typeof pid !== "number" || !Number.isInteger(pid) || typeof kandownDir !== "string") return null;
  if (version !== null && typeof version !== "string" && version !== void 0) return null;
  return { ok, pid, kandownDir, version: typeof version === "string" ? version : null };
}
async function fetchDaemonInfo(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/daemon`, {
      signal: AbortSignal.timeout(700)
    });
    if (!response.ok) return null;
    return parseRemoteDaemonInfo(await response.json());
  } catch {
    return null;
  }
}
function isPortListening(port, timeoutMs = 400) {
  return new Promise((resolve18) => {
    const socket = createConnection({ port, host: "127.0.0.1" }, () => {
      socket.destroy();
      resolve18(true);
    });
    socket.on("error", () => resolve18(false));
    socket.setTimeout(timeoutMs);
    socket.on("timeout", () => {
      socket.destroy();
      resolve18(false);
    });
  });
}
async function getDaemonStatus(kandownDir) {
  const metadata = readDaemonMetadata(kandownDir);
  if (!metadata) return { running: false, metadata: null };
  if (!isProcessAlive(metadata.pid)) {
    removeDaemonMetadata(kandownDir);
    return { running: false, metadata: null };
  }
  const remote = await fetchDaemonInfo(metadata.port);
  if (!remote) {
    return { running: false, metadata: null };
  }
  if (remote.pid !== metadata.pid || remote.kandownDir !== kandownDir) {
    removeDaemonMetadata(kandownDir);
    return { running: false, metadata: null };
  }
  return { running: true, metadata: { ...metadata, version: remote.version ?? metadata.version } };
}
async function waitForDaemon(kandownDir, timeoutMs = 8e3) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const metadata = readDaemonMetadata(kandownDir);
    if (metadata && isProcessAlive(metadata.pid) && await isPortListening(metadata.port)) {
      return { running: true, metadata };
    }
    await new Promise((resolve18) => setTimeout(resolve18, 120));
  }
  return { running: false, metadata: null };
}
async function startProjectDaemon(kandownDir, preferredPort) {
  const current = await getDaemonStatus(kandownDir);
  if (current.running) {
    if (current.metadata?.version === getCurrentVersion()) return current;
    await stopProjectDaemon(kandownDir);
  }
  const cliPath = join2(PKG_ROOT, "bin", "kandown.js");
  if (!existsSync2(cliPath)) throw new Error(`Cannot locate kandown CLI entrypoint at ${cliPath}`);
  const args = [
    cliPath,
    "--no-update-check",
    "daemon",
    "run",
    "--path",
    kandownDir
  ];
  if (typeof preferredPort === "number" && Number.isInteger(preferredPort)) {
    args.push("--port", String(preferredPort));
  }
  const child = spawn2(process.execPath, args, {
    cwd: dirname2(kandownDir),
    detached: true,
    stdio: "ignore",
    env: { ...process.env, KANDOWN_DAEMON: "1" }
  });
  child.unref();
  return waitForDaemon(kandownDir);
}
async function isOwnedKandownDaemon(pid, port, kandownDir) {
  const remote = await fetchDaemonInfo(port);
  if (remote) return remote.pid === pid && remote.kandownDir === kandownDir;
  try {
    const cmd = execFileSync("ps", ["-p", String(pid), "-o", "command="], {
      encoding: "utf8",
      timeout: 2e3
    }).trim();
    return /kandown/.test(cmd) && cmd.includes(kandownDir);
  } catch {
    return false;
  }
}
async function stopProjectDaemon(kandownDir) {
  const metadata = readDaemonMetadata(kandownDir);
  if (!metadata) return false;
  const pid = metadata.pid;
  if (!isProcessAlive(pid)) {
    removeDaemonMetadata(kandownDir);
    return false;
  }
  if (!await isOwnedKandownDaemon(pid, metadata.port, kandownDir)) {
    removeDaemonMetadata(kandownDir);
    return false;
  }
  try {
    process.kill(pid, "SIGTERM");
  } catch {
  }
  const started = Date.now();
  while (Date.now() - started < 2500 && isProcessAlive(pid)) {
    await new Promise((resolve18) => setTimeout(resolve18, 100));
  }
  if (isProcessAlive(pid)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
    }
  }
  removeDaemonMetadata(kandownDir);
  return true;
}
var DAEMON_UPGRADE_ENV = "KANDOWN_DAEMON_UPGRADED_TO";
var FIRST_CHECK_MS = 15e3;
var CHECK_INTERVAL_MS = 5 * 6e4;
function pendingUpgradeTarget() {
  const running2 = getCurrentVersion();
  const installed = getInstalledVersion();
  if (!installed || !running2) return null;
  return semverGt(installed, running2) > 0 ? installed : null;
}
function scheduleDaemonSelfUpgrade(kandownDir) {
  const alreadyAttempted = process.env[DAEMON_UPGRADE_ENV];
  const check2 = () => {
    const target = pendingUpgradeTarget();
    if (!target) return;
    if (alreadyAttempted === target) return;
    const cliPath = join2(PKG_ROOT, "bin", "kandown.js");
    if (!existsSync2(cliPath)) return;
    try {
      const child = spawn2(
        process.execPath,
        [cliPath, "--no-update-check", "daemon", "restart", "--path", kandownDir],
        {
          cwd: dirname2(kandownDir),
          detached: true,
          stdio: "ignore",
          env: { ...process.env, [DAEMON_UPGRADE_ENV]: target }
        }
      );
      child.unref();
    } catch {
    }
  };
  const first = setTimeout(check2, FIRST_CHECK_MS);
  const interval = setInterval(check2, CHECK_INTERVAL_MS);
  first.unref?.();
  interval.unref?.();
  return () => {
    clearTimeout(first);
    clearInterval(interval);
  };
}

// src/cli/lib/mcp.ts
init_board_reader();

// src/cli/lib/attachments-server.ts
init_parser();
import { spawn as spawn3 } from "child_process";
import { createHash, randomBytes } from "crypto";
import { createReadStream, createWriteStream, existsSync as existsSync5, mkdirSync as mkdirSync3, readFileSync as readFileSync5, readdirSync as readdirSync3, renameSync as renameSync3, statSync as statSync3, unlinkSync as unlinkSync5 } from "fs";
import { join as join5 } from "path";
import { homedir as homedir2 } from "os";
import { Transform } from "stream";
import { pipeline } from "stream/promises";

// src/lib/attachments.ts
var ATTACHMENTS_DIR = "attachments";
function decodeList(value) {
  const lines = Array.isArray(value) ? value.map((entry) => String(entry)) : typeof value === "string" ? value.split("\n") : [];
  return lines.map((line) => line.trim()).filter(Boolean);
}
function encodeList(items) {
  return items.length > 0 ? `${items.join("\n")}
` : void 0;
}
function attachmentPath(name) {
  return `${ATTACHMENTS_DIR}/${name}`;
}
function attachmentName(path) {
  return path.startsWith(`${ATTACHMENTS_DIR}/`) ? path.slice(ATTACHMENTS_DIR.length + 1) : path;
}
function sanitizeAttachmentName(raw) {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f:]/g, "_").replace(/^[.\s]+/, "").trim();
  return cleaned || "file";
}
function numberedName(name, n2) {
  if (n2 <= 1) return name;
  const dot = name.lastIndexOf(".");
  return dot > 0 ? `${name.slice(0, dot)}-${n2}${name.slice(dot)}` : `${name}-${n2}`;
}
function isAttachmentPath(path) {
  if (typeof path !== "string" || !path.startsWith(`${ATTACHMENTS_DIR}/`)) return false;
  const name = attachmentName(path);
  return name.length > 0 && name === sanitizeAttachmentName(name) && name !== "..";
}
function withEntry(list, entry, same = (a, b) => a === b) {
  return list.some((existing) => same(existing, entry)) ? list : [...list, entry];
}

// src/cli/lib/attachments-server.ts
async function hashFile(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}
async function storeAttachment(tasksDir, rawName, body) {
  const dir = join5(tasksDir, ATTACHMENTS_DIR);
  mkdirSync3(dir, { recursive: true });
  const name = sanitizeAttachmentName(rawName);
  const temp = join5(dir, `.upload-${randomBytes(6).toString("hex")}`);
  const hash = createHash("sha256");
  let size = 0;
  try {
    await pipeline(body, new Transform({
      transform(chunk, _enc, done) {
        hash.update(chunk);
        size += chunk.length;
        done(null, chunk);
      }
    }), createWriteStream(temp));
  } catch (error) {
    if (existsSync5(temp)) unlinkSync5(temp);
    throw error;
  }
  const digest = hash.digest("hex");
  for (let n2 = 1; n2 < 1e4; n2++) {
    const candidate = numberedName(name, n2);
    const target = join5(dir, candidate);
    if (!existsSync5(target)) {
      renameSync3(temp, target);
      return attachmentPath(candidate);
    }
    if (statSync3(target).size === size && await hashFile(target) === digest) {
      unlinkSync5(temp);
      return attachmentPath(candidate);
    }
  }
  unlinkSync5(temp);
  throw new Error("Too many files with this name");
}
function attachmentFile(tasksDir, path) {
  if (!isAttachmentPath(path)) return null;
  const file = join5(tasksDir, ATTACHMENTS_DIR, attachmentName(path));
  return existsSync5(file) && statSync3(file).isFile() ? file : null;
}
function referencedAttachments(tasksDir) {
  const used = /* @__PURE__ */ new Set();
  for (const dir of [tasksDir, join5(tasksDir, "archive")]) {
    if (!existsSync5(dir)) continue;
    for (const name of readdirSync3(dir)) {
      if (!name.endsWith(".md")) continue;
      try {
        const task = parseTaskFile(readFileSync5(join5(dir, name), "utf8"));
        for (const entry of decodeList(task.frontmatter.attachments)) used.add(entry);
      } catch {
        return /* @__PURE__ */ new Set(["*"]);
      }
    }
  }
  return used;
}
function cleanupAttachments(tasksDir, paths) {
  const used = referencedAttachments(tasksDir);
  if (used.has("*")) return [];
  const deleted = [];
  for (const path of paths) {
    if (!isAttachmentPath(path) || used.has(path)) continue;
    const file = attachmentFile(tasksDir, path);
    if (!file) continue;
    unlinkSync5(file);
    deleted.push(path);
  }
  return deleted;
}
var TYPES = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  txt: "text/plain; charset=utf-8",
  md: "text/plain; charset=utf-8",
  json: "application/json",
  csv: "text/plain; charset=utf-8",
  mp4: "video/mp4",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  zip: "application/zip",
  html: "text/html; charset=utf-8"
};
function contentTypeFor(name) {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  return TYPES[ext] ?? "application/octet-stream";
}
var RUNNABLE = /\.(app|command|sh|bash|zsh|tool|terminal|pkg|mpkg|workflow|scpt|applescript|action|jar|exe|bat|cmd|ps1|py|rb|pl)$/i;
function isRunnableFile(name) {
  return RUNNABLE.test(name);
}
function openAttachment(file) {
  const reveal = isRunnableFile(file);
  const [command, args] = process.platform === "darwin" ? ["open", reveal ? ["-R", file] : [file]] : process.platform === "win32" ? ["explorer.exe", reveal ? [`/select,${file}`] : [file]] : ["xdg-open", [reveal ? file.replace(/\/[^/]*$/, "") : file]];
  const child = spawn3(command, args, { detached: true, stdio: "ignore" });
  child.on("error", () => {
  });
  child.unref();
  return { revealed: reveal };
}
function latestDownload(dir = join5(homedir2(), "Downloads")) {
  if (!existsSync5(dir)) return null;
  let best = null;
  for (const name of readdirSync3(dir)) {
    if (name.startsWith(".") || /\.(download|crdownload|part|partial)$/i.test(name)) continue;
    const file = join5(dir, name);
    let info2;
    try {
      info2 = statSync3(file);
    } catch {
      continue;
    }
    if (!info2.isFile()) continue;
    const at = info2.birthtimeMs > 0 ? info2.birthtimeMs : info2.ctimeMs;
    if (!best || at > best.at) best = { file, at };
  }
  return best?.file ?? null;
}

// src/cli/lib/mcp.ts
init_config2();
init_atomic_write();
import { createReadStream as createReadStream2, existsSync as existsSync13, readFileSync as readFileSync13, statSync as statSync5 } from "fs";
import { basename as basename5, isAbsolute, resolve as resolve6 } from "path";

// src/cli/lib/extensions-cli.ts
import { existsSync as existsSync12, readFileSync as readFileSync12, writeFileSync as writeFileSync5, mkdirSync as mkdirSync8, cpSync, rmSync, readdirSync as readdirSync6 } from "fs";
import { join as join14, resolve as resolve5 } from "path";

// src/lib/extensions/host.ts
import { createJiti } from "jiti";
import { existsSync as existsSync7 } from "fs";
import { join as join9, resolve as resolve2 } from "path";
import { fileURLToPath as fileURLToPath2 } from "url";

// src/lib/extensions/registry.ts
var ContributionRegistry = class _ContributionRegistry {
  fields = /* @__PURE__ */ new Map();
  panels = /* @__PURE__ */ new Map();
  commands = /* @__PURE__ */ new Map();
  gates = [];
  syncs = [];
  lifecycle = /* @__PURE__ */ new Map();
  /** Namespaced key for a field, `${extId}.${fieldKey}`. */
  static fieldKey(extId, fieldKey) {
    return `${extId}.${fieldKey}`;
  }
  registerField(extId, def) {
    const key = _ContributionRegistry.fieldKey(extId, def.key);
    if (this.fields.has(key)) return false;
    this.fields.set(key, { extId, def });
    return true;
  }
  registerPanel(extId, def) {
    const key = `${extId}.${def.id}`;
    if (this.panels.has(key)) return false;
    this.panels.set(key, { extId, def });
    return true;
  }
  registerCommand(extId, def) {
    if (this.commands.has(def.name)) return false;
    this.commands.set(def.name, { extId, def });
    return true;
  }
  registerGate(extId, def) {
    this.gates.push({ extId, def });
  }
  registerSync(extId, def) {
    this.syncs.push({ extId, def });
  }
  on(extId, event, handler) {
    const list = this.lifecycle.get(event) ?? [];
    list.push({ extId, handler });
    this.lifecycle.set(event, list);
  }
  /** Removes every contribution owned by `extId`. Used on disable/quarantine. */
  clearForExt(extId) {
    for (const [k, v] of this.fields) if (v.extId === extId) this.fields.delete(k);
    for (const [k, v] of this.panels) if (v.extId === extId) this.panels.delete(k);
    for (const [k, v] of this.commands) if (v.extId === extId) this.commands.delete(k);
    this.gates = this.gates.filter((g) => g.extId !== extId);
    this.syncs = this.syncs.filter((s) => s.extId !== extId);
    for (const [event, list] of this.lifecycle) {
      const filtered = list.filter((h) => h.extId !== extId);
      if (filtered.length > 0) this.lifecycle.set(event, filtered);
      else this.lifecycle.delete(event);
    }
  }
  /** Fields belonging to `extId`. */
  fieldsFor(extId) {
    return [...this.fields.values()].filter((field) => field.extId === extId).map((field) => field.def);
  }
  /** Panels belonging to `extId`. */
  panelsFor(extId) {
    return [...this.panels.values()].filter((panel) => panel.extId === extId).map((panel) => panel.def);
  }
  reset() {
    this.fields.clear();
    this.panels.clear();
    this.commands.clear();
    this.gates.length = 0;
    this.syncs.length = 0;
    this.lifecycle.clear();
  }
};

// src/lib/extensions/loader.ts
import { readdirSync as readdirSync4, readFileSync as readFileSync6, existsSync as existsSync6 } from "fs";
import { join as join6 } from "path";
import { homedir as homedir3 } from "os";

// src/lib/extensions/manifest.ts
var REQUIRED = ["id", "name", "version", "apiVersion"];
function parseManifest(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "manifest is not a JSON object" };
  }
  const m = raw;
  for (const key of REQUIRED) {
    if (m[key] === void 0 || m[key] === null || m[key] === "") {
      return { ok: false, error: `missing required field "${key}"` };
    }
  }
  if (typeof m.id !== "string" || !/^[a-z][a-z0-9-]{0,63}$/.test(m.id)) {
    return { ok: false, error: '"id" must be kebab-case (lowercase letters, digits, hyphens)' };
  }
  if (typeof m.name !== "string") return { ok: false, error: '"name" must be a string' };
  if (typeof m.version !== "string") return { ok: false, error: '"version" must be a string' };
  if (typeof m.apiVersion !== "number" || !Number.isInteger(m.apiVersion)) {
    return { ok: false, error: '"apiVersion" must be an integer' };
  }
  if (m.minKandownVersion !== void 0 && typeof m.minKandownVersion !== "string") {
    return { ok: false, error: '"minKandownVersion" must be a string' };
  }
  if (m.permissions !== void 0 && !Array.isArray(m.permissions)) {
    return { ok: false, error: '"permissions" must be an array' };
  }
  if (m.main !== void 0 && typeof m.main !== "string") {
    return { ok: false, error: '"main" must be a string' };
  }
  if (m.agent !== void 0) {
    if (!m.agent || typeof m.agent !== "object" || Array.isArray(m.agent)) {
      return { ok: false, error: '"agent" must be an object' };
    }
    const agent = m.agent;
    if (typeof agent.summary !== "string" || !agent.summary.trim()) {
      return { ok: false, error: '"agent.summary" must be a non-empty string' };
    }
    if (agent.guide !== void 0 && (typeof agent.guide !== "string" || !/^[a-zA-Z0-9._/-]+$/.test(agent.guide) || agent.guide.includes("..") || agent.guide.startsWith("/"))) {
      return { ok: false, error: '"agent.guide" must be a safe relative path' };
    }
    if (agent.source !== void 0 && typeof agent.source !== "string") {
      return { ok: false, error: '"agent.source" must be a string' };
    }
  }
  return { ok: true, manifest: m };
}
function semverTuple(v) {
  return v.split(".").map((p) => Number.parseInt(p.replace(/[^\d].*$/, ""), 10) || 0).slice(0, 3);
}
function isCompatible(manifest, kandownVersion) {
  if (!manifest.minKandownVersion) return true;
  const a = semverTuple(kandownVersion);
  const b = semverTuple(manifest.minKandownVersion);
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return true;
}

// src/lib/extensions/loader.ts
function globalExtensionsDir() {
  return join6(homedir3(), ".kandown", "extensions");
}
function projectExtensionsDir(projectDir) {
  return join6(projectDir, ".kandown", "extensions");
}
function scanLocation(location, source) {
  let entries = [];
  try {
    entries = readdirSync4(location, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
  const found = [];
  for (const name of entries) {
    const dir = join6(location, name);
    const manifestPath = join6(dir, "manifest.json");
    if (!existsSync6(manifestPath)) continue;
    let raw;
    try {
      raw = JSON.parse(readFileSync6(manifestPath, "utf8"));
    } catch {
      found.push({ dir, source, manifestResult: { ok: false, error: "manifest.json is not valid JSON" } });
      continue;
    }
    found.push({ dir, source, manifestResult: parseManifest(raw) });
  }
  return found;
}
function discoverExtensions(projectDir) {
  const globalList = scanLocation(globalExtensionsDir(), "global");
  const projectList = scanLocation(projectExtensionsDir(projectDir), "project");
  const projectIds = new Set(
    projectList.map((d) => d.manifestResult.ok ? d.manifestResult.manifest.id : null).filter((x) => x !== null)
  );
  const dedupedGlobal = globalList.filter(
    (d) => !(d.manifestResult.ok && projectIds.has(d.manifestResult.manifest.id))
  );
  return [...projectList, ...dedupedGlobal];
}

// src/lib/extensions/trust.ts
import { readFileSync as readFileSync8, writeFileSync as writeFileSync4, mkdirSync as mkdirSync5 } from "fs";
import { join as join8 } from "path";

// src/lib/extensions/state.ts
import { readFileSync as readFileSync7, writeFileSync as writeFileSync3, mkdirSync as mkdirSync4, realpathSync, renameSync as renameSync4 } from "fs";
import { homedir as homedir4 } from "os";
import { join as join7 } from "path";

// src/lib/project-hash.ts
function canonicalizeProjectPath(projectDir, realpath2) {
  if (realpath2) {
    try {
      return realpath2(projectDir);
    } catch {
    }
  }
  return lexicalResolve(projectDir);
}
function projectHash(canonicalProject) {
  return sha256Hex(canonicalProject).slice(0, 24);
}
var SHA256_K = new Uint32Array([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);
function rotr(x, n2) {
  return x >>> n2 | x << 32 - n2;
}
function sha256Hex(input) {
  const message = new TextEncoder().encode(input);
  const bitLength = message.length * 8;
  const paddedLength = (Math.floor((message.length + 8) / 64) + 1) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(message);
  padded[message.length] = 128;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 4294967296), false);
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);
  let h0 = 1779033703;
  let h1 = 3144134277;
  let h2 = 1013904242;
  let h3 = 2773480762;
  let h4 = 1359893119;
  let h5 = 2600822924;
  let h6 = 528734635;
  let h7 = 1541459225;
  const w = new Uint32Array(64);
  for (let block = 0; block < paddedLength; block += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(block + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ w[i - 15] >>> 3;
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ w[i - 2] >>> 10;
      w[i] = w[i - 16] + s0 + w[i - 7] + s1 >>> 0;
    }
    let a = h0;
    let b = h1;
    let c2 = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = e & f ^ ~e & g;
      const temp1 = h + S1 + ch + SHA256_K[i] + w[i] >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = a & b ^ a & c2 ^ b & c2;
      const temp2 = S0 + maj >>> 0;
      h = g;
      g = f;
      f = e;
      e = d + temp1 >>> 0;
      d = c2;
      c2 = b;
      b = a;
      a = temp1 + temp2 >>> 0;
    }
    h0 = h0 + a >>> 0;
    h1 = h1 + b >>> 0;
    h2 = h2 + c2 >>> 0;
    h3 = h3 + d >>> 0;
    h4 = h4 + e >>> 0;
    h5 = h5 + f >>> 0;
    h6 = h6 + g >>> 0;
    h7 = h7 + h >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((part) => part.toString(16).padStart(8, "0")).join("");
}
function lexicalResolve(projectDir) {
  const drive = /^[A-Za-z]:/.exec(projectDir)?.[0];
  const raw = drive ? projectDir.slice(2).replace(/\\/g, "/") : projectDir;
  const absolute = raw.startsWith("/");
  const stack = [];
  for (const segment of raw.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (stack.length > 0) stack.pop();
      continue;
    }
    stack.push(segment);
  }
  const body = stack.join("/");
  if (drive) return `${drive}/${body}`;
  return absolute ? `/${body}` : body;
}

// src/lib/extensions/state.ts
function extensionStateDir(projectDir) {
  const canonicalProject = canonicalizeProjectPath(projectDir, realpathSync);
  const hash = projectHash(canonicalProject);
  return join7(homedir4(), ".kandown", "project-state", hash, "extensions");
}
function enabledFilePath(projectDir) {
  return join7(extensionStateDir(projectDir), "enabled.json");
}
function loadEnabled(projectDir) {
  try {
    const raw = readFileSync7(enabledFilePath(projectDir), "utf8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return new Set(parsed.filter((x) => typeof x === "string"));
    return /* @__PURE__ */ new Set();
  } catch {
    return /* @__PURE__ */ new Set();
  }
}
function saveEnabled(projectDir, ids) {
  const file = enabledFilePath(projectDir);
  mkdirSync4(join7(file, ".."), { recursive: true });
  writeFileSync3(file, `${JSON.stringify([...ids].sort(), null, 2)}
`, "utf8");
}
function healthFilePath(projectDir) {
  return join7(extensionStateDir(projectDir), "health.json");
}
function loadFailureState(projectDir) {
  try {
    const parsed = JSON.parse(readFileSync7(healthFilePath(projectDir), "utf8"));
    if (parsed.version !== 1 || !parsed.extensions || typeof parsed.extensions !== "object") {
      return /* @__PURE__ */ new Map();
    }
    const records = /* @__PURE__ */ new Map();
    for (const [id, value] of Object.entries(parsed.extensions)) {
      if (!value || typeof value !== "object") continue;
      const item = value;
      if (typeof item.failures !== "number" || !Number.isInteger(item.failures) || item.failures < 1) continue;
      records.set(id, {
        failures: item.failures,
        surface: typeof item.surface === "string" ? item.surface : void 0,
        error: typeof item.error === "string" ? item.error : void 0,
        updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : (/* @__PURE__ */ new Date(0)).toISOString()
      });
    }
    return records;
  } catch {
    return /* @__PURE__ */ new Map();
  }
}
function saveFailureState(projectDir, records) {
  const file = healthFilePath(projectDir);
  const tmp = `${file}.tmp`;
  mkdirSync4(join7(file, ".."), { recursive: true });
  const extensions = Object.fromEntries([...records.entries()].sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync3(tmp, `${JSON.stringify({ version: 1, extensions }, null, 2)}
`, "utf8");
  renameSync4(tmp, file);
}

// src/lib/extensions/trust.ts
function isRestricted(config) {
  const flag = config?.extensions?.restricted;
  return typeof flag === "boolean" ? flag : true;
}
function trustFilePath(projectDir) {
  return join8(extensionStateDir(projectDir), "trust.json");
}
function loadProjectTrust(projectDir) {
  try {
    const raw = readFileSync8(trustFilePath(projectDir), "utf8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return new Set(parsed.filter((x) => typeof x === "string"));
    return /* @__PURE__ */ new Set();
  } catch {
    return /* @__PURE__ */ new Set();
  }
}
function saveProjectTrust(projectDir, trusted) {
  const file = trustFilePath(projectDir);
  mkdirSync5(join8(file, ".."), { recursive: true });
  writeFileSync4(file, `${JSON.stringify([...trusted].sort(), null, 2)}
`, "utf8");
}

// src/lib/extensions/permissions.ts
function isAllowed(declared, permission) {
  if (!declared || declared.length === 0) return false;
  for (const entry of declared) {
    if (entry === permission) return true;
    if (entry === "*") return true;
    if (entry.endsWith("*") && permission.startsWith(entry.slice(0, -1))) return true;
  }
  return false;
}

// src/lib/extensions/namespace.ts
var NS = "plugins";
function getPluginData(frontmatter, extId) {
  const plugins = frontmatter[NS];
  if (!plugins || typeof plugins !== "object" || Array.isArray(plugins)) return void 0;
  const ext = plugins[extId];
  if (!ext || typeof ext !== "object" || Array.isArray(ext)) return void 0;
  return ext;
}
function coerceField(raw, type) {
  switch (type) {
    case "number": {
      const n2 = Number(raw);
      return Number.isFinite(n2) ? n2 : void 0;
    }
    case "boolean":
      return raw === true || raw === "true" || raw === "True" || raw === 1 || raw === "1";
    case "string":
    case "date":
    case "select":
    default:
      return raw === void 0 ? void 0 : String(raw);
  }
}
function readField(frontmatter, extId, key, type) {
  const data = getPluginData(frontmatter, extId);
  if (!data || data[key] === void 0) return void 0;
  return coerceField(data[key], type);
}
function setField(frontmatter, extId, key, value) {
  const out = { ...frontmatter };
  const plugins = out[NS] && typeof out[NS] === "object" && !Array.isArray(out[NS]) ? { ...out[NS] } : {};
  const ext = plugins[extId] && typeof plugins[extId] === "object" && !Array.isArray(plugins[extId]) ? { ...plugins[extId] } : {};
  if (value === void 0 || value === null || value === "") {
    delete ext[key];
  } else {
    ext[key] = value;
  }
  if (Object.keys(ext).length > 0) plugins[extId] = ext;
  else delete plugins[extId];
  if (Object.keys(plugins).length > 0) out[NS] = plugins;
  else delete out[NS];
  return out;
}

// src/lib/extensions/host.ts
var QUARANTINE_THRESHOLD = 3;
var SUPPORTED_API_VERSION = 1;
function errMsg(e) {
  return e instanceof Error ? e.message : String(e);
}
var ExtensionHost = class {
  constructor(env) {
    this.env = env;
    this.trust = loadProjectTrust(env.projectDir);
    this.enabled = loadEnabled(env.projectDir);
    this.failures = loadFailureState(env.projectDir);
  }
  env;
  registry = new ContributionRegistry();
  byExtId = /* @__PURE__ */ new Map();
  trust;
  enabled;
  failures;
  jiti;
  /** All loaded extensions, with health and provenance. */
  list() {
    return [...this.byExtId.values()];
  }
  /** One extension by id, or undefined. */
  get(id) {
    return this.byExtId.get(id);
  }
  /** Summaries of what each enabled extension contributes, for settings/CLI. */
  installedSummary() {
    return this.list().map((ext) => ({
      id: ext.manifest.id,
      name: ext.manifest.name,
      version: ext.manifest.version,
      source: ext.source,
      health: ext.health,
      error: ext.error,
      failures: ext.failures,
      permissions: [...ext.manifest.permissions ?? []],
      fields: this.registry.fieldsFor(ext.manifest.id).map((field) => ({
        extId: ext.manifest.id,
        key: field.key,
        label: field.label,
        type: field.type,
        options: field.options,
        hasBadge: typeof field.badge === "function",
        editorComponentId: field.editorComponentId
      })),
      panels: this.registry.panelsFor(ext.manifest.id).map((panel) => ({
        extId: ext.manifest.id,
        id: panel.id,
        title: panel.title,
        entry: panel.entry,
        icon: panel.icon
      })),
      commands: [...this.registry.commands.values()].filter((command) => command.extId === ext.manifest.id).map((command) => command.def.name),
      gates: this.registry.gates.filter((gate) => gate.extId === ext.manifest.id).length,
      syncs: this.registry.syncs.filter((sync) => sync.extId === ext.manifest.id).length
    }));
  }
  /**
   * 📖 Discovers and loads every extension, applying restricted mode, project
   * trust and version compatibility. Safe to call repeatedly (it resets first).
   *
   * 📖 `options.inspect` skips the trust and restricted-mode gates, and
   * `options.only` narrows the load to one id. Both exist for `kandown plugin
   * check`, which must be able to report on a plugin the user has deliberately
   * not enabled yet. Inspection is in-process and one-shot: it never persists
   * trust, never installs the host anywhere, and the author already controls the
   * machine, so it grants no capability they did not have.
   */
  async loadAll(options = {}) {
    this.registry.reset();
    this.byExtId.clear();
    const restricted = isRestricted(this.env.config) && !options.inspect;
    const discovered = discoverExtensions(this.env.projectDir);
    for (const found of discovered) {
      if (options.only && found.manifestResult.ok && found.manifestResult.manifest.id !== options.only) continue;
      if (!found.manifestResult.ok) {
        this.byExtId.set(found.dir, {
          manifest: { id: "(invalid)", name: "(invalid)", version: "0", apiVersion: SUPPORTED_API_VERSION },
          health: "errored",
          error: found.manifestResult.error,
          failures: 0,
          source: found.source,
          dir: found.dir
        });
        continue;
      }
      const manifest = found.manifestResult.manifest;
      if (manifest.apiVersion !== SUPPORTED_API_VERSION) {
        this.byExtId.set(manifest.id, loaded(manifest, found.dir, found.source, "errored", `unsupported apiVersion ${manifest.apiVersion} (expected ${SUPPORTED_API_VERSION})`));
        continue;
      }
      if (!isCompatible(manifest, this.env.kandownVersion)) {
        this.byExtId.set(manifest.id, loaded(manifest, found.dir, found.source, "errored", `requires kandown >= ${manifest.minKandownVersion}`));
        continue;
      }
      const persistedFailure = this.failures.get(manifest.id);
      if (!options.inspect && persistedFailure && persistedFailure.failures >= QUARANTINE_THRESHOLD) {
        this.byExtId.set(manifest.id, loaded(
          manifest,
          found.dir,
          found.source,
          "quarantined",
          persistedFailure.error ?? `quarantined after ${persistedFailure.failures} failures`,
          persistedFailure.failures
        ));
        continue;
      }
      if (!options.inspect && found.source === "project" && !this.trust.has(manifest.id)) {
        this.byExtId.set(manifest.id, loaded(manifest, found.dir, found.source, "disabled", 'project extension not trusted; run "kandown extension enable"'));
        continue;
      }
      if (restricted && !this.enabled.has(manifest.id)) {
        this.byExtId.set(manifest.id, loaded(manifest, found.dir, found.source, "disabled", 'restricted mode is on; run "kandown extension enable"'));
        continue;
      }
      await this.loadEntry(manifest, found.dir, found.source, persistedFailure?.failures ?? 0);
    }
  }
  /** Loads and runs one extension's Node entry, registering its contributions. */
  async loadEntry(manifest, dir, source, failures = 0) {
    const entry = this.resolveEntry(manifest, dir);
    if (!entry) {
      this.byExtId.set(manifest.id, loaded(manifest, dir, source, "errored", "no Node entry found (index.js or index.ts)"));
      return;
    }
    try {
      const factory = await this.loadFactory(entry);
      if (typeof factory !== "function") {
        this.byExtId.set(manifest.id, loaded(manifest, dir, source, "errored", "default export is not a function"));
        return;
      }
      const kd = this.makeApi(manifest.id);
      await factory(kd);
      this.byExtId.set(manifest.id, loaded(manifest, dir, source, "enabled", void 0, failures));
    } catch (e) {
      this.registry.clearForExt(manifest.id);
      this.byExtId.set(manifest.id, loaded(manifest, dir, source, "errored", `load failed: ${errMsg(e)}`));
    }
  }
  resolveEntry(manifest, dir) {
    const mainRel = manifest.main;
    const candidates = mainRel ? [resolve2(dir, mainRel)] : [join9(dir, "index.ts"), join9(dir, "index.js"), join9(dir, "index.mjs")];
    for (const c2 of candidates) if (existsSync7(c2)) return c2;
    return null;
  }
  async loadFactory(entry) {
    if (!this.jiti) {
      const base = typeof __filename !== "undefined" ? __filename : fileURLToPath2(import.meta.url);
      this.jiti = createJiti(base);
    }
    const mod = await this.jiti.import(entry);
    return mod.default;
  }
  /** Builds the scoped `KandownExtensionAPI` an extension factory receives. */
  makeApi(extId) {
    const safe = (fn) => {
      try {
        fn();
      } catch (e) {
        this.env.log?.warn?.(`[${extId}] registration failed: ${errMsg(e)}`);
      }
    };
    return {
      id: extId,
      contributeField: (def) => safe(() => this.registry.registerField(extId, def)),
      contributeWebPanel: (def) => safe(() => this.registry.registerPanel(extId, def)),
      contributeCommand: (name, def) => safe(() => this.registry.registerCommand(extId, { ...def, name })),
      contributeGate: (def) => safe(() => this.registry.registerGate(extId, def)),
      contributeSync: (def) => safe(() => this.registry.registerSync(extId, def)),
      on: (event, handler) => this.registry.on(extId, event, handler)
    };
  }
  /** Builds the scoped `ExtensionContext` for a handler of `extId`. */
  makeContext(extId) {
    const perms = this.byExtId.get(extId)?.manifest.permissions;
    const hasNet = perms?.some((p) => p === "*" || p === "net:*" || p.startsWith("net:")) ?? false;
    const ctx = {
      extId,
      board: {
        readAll: async () => {
          if (!isAllowed(perms, "read:tasks")) throw new Error("permission denied: read:tasks");
          return this.env.readAll();
        },
        read: async (id) => {
          if (!isAllowed(perms, "read:tasks")) throw new Error("permission denied: read:tasks");
          return this.env.read(id);
        }
      },
      setField: async (taskId, key, value) => {
        const permission = `write:field:plugins.${extId}.${key}`;
        const declared = this.byExtId.get(extId)?.manifest.permissions;
        if (!isAllowed(declared, permission)) throw new Error(`permission denied: ${permission}`);
        await this.env.applyField(taskId, extId, key, value);
      },
      log: {
        info: (m) => this.env.log?.info?.(m),
        warn: (m) => this.env.log?.warn?.(m),
        error: (m) => this.env.log?.error?.(m)
      }
    };
    if (hasNet) ctx.fetch = fetch;
    return ctx;
  }
  /**
   * Validates and writes one registered field through the host. The browser can
   * never choose another extension's namespace or bypass the declared type.
   */
  async setFieldValue(taskId, extId, key, value) {
    const ext = this.byExtId.get(extId);
    if (!ext || ext.health !== "enabled") throw new Error(`extension is not enabled: ${extId}`);
    const field = this.registry.fields.get(ContributionRegistry.fieldKey(extId, key))?.def;
    if (!field) throw new Error(`unknown field: ${extId}.${key}`);
    const permission = `write:field:plugins.${extId}.${key}`;
    if (!isAllowed(ext.manifest.permissions, permission)) throw new Error(`permission denied: ${permission}`);
    let normalized = value;
    if (value !== void 0 && value !== null && value !== "") {
      normalized = coerceField(value, field.type);
      if (field.type === "number" && normalized === void 0) throw new Error(`${field.label} must be a number`);
      if (field.type === "select" && field.options && !field.options.some((option) => option.value === normalized)) {
        throw new Error(`${field.label} has an invalid option`);
      }
    }
    try {
      await this.env.applyField(taskId, extId, key, normalized);
      this.recordSuccess(extId, `field:${key}`);
    } catch (error) {
      this.recordFailure(extId, error, `field:${key}`);
      throw error;
    }
  }
  /** Computes every enabled card badge in one pass, avoiding browser N+1 calls. */
  async renderBadges() {
    const badges = {};
    const tasks = await this.env.readAll();
    for (const task of tasks) {
      const taskBadges = [];
      for (const { extId, def } of this.registry.fields.values()) {
        if (!def.badge || this.byExtId.get(extId)?.health !== "enabled") continue;
        try {
          const value = readField(task.frontmatter, extId, def.key, def.type);
          const text = def.badge(value, task);
          this.recordSuccess(extId, `badge:${def.key}`);
          if (typeof text === "string" && text.trim()) {
            taskBadges.push({ extId, fieldKey: def.key, text });
          }
        } catch (error) {
          this.recordFailure(extId, error, `badge:${def.key}`);
        }
      }
      if (taskBadges.length > 0) badges[task.id] = taskBadges;
    }
    return badges;
  }
  /** Health persistence is best-effort and must never break fail-open isolation. */
  persistFailures() {
    try {
      saveFailureState(this.env.projectDir, this.failures);
    } catch (error) {
      this.env.log?.warn?.(`Could not persist extension health: ${errMsg(error)}`);
    }
  }
  /** Bumps one surface's persistent failure counter and quarantines at the threshold. */
  recordFailure(extId, e, surface) {
    const ext = this.byExtId.get(extId);
    if (!ext || ext.health !== "enabled") return;
    const previous = this.failures.get(extId);
    ext.failures = previous?.surface === surface ? previous.failures + 1 : 1;
    const message = errMsg(e);
    this.failures.set(extId, {
      failures: ext.failures,
      surface,
      error: message,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    if (ext.failures >= QUARANTINE_THRESHOLD) {
      ext.health = "quarantined";
      ext.error = `quarantined after ${ext.failures} failures (last: ${message})`;
      this.failures.set(extId, {
        failures: ext.failures,
        surface,
        error: ext.error,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      this.registry.clearForExt(extId);
      this.env.log?.error?.(`[${extId}] quarantined`);
    }
    this.persistFailures();
  }
  /** Clears consecutive failures only for the same contribution surface. */
  recordSuccess(extId, surface) {
    const ext = this.byExtId.get(extId);
    const previous = this.failures.get(extId);
    if (!ext || ext.health !== "enabled" || ext.failures === 0 || previous?.surface !== surface) return;
    ext.failures = 0;
    ext.error = void 0;
    this.failures.delete(extId);
    this.persistFailures();
  }
  /** Records a browser contribution failure reported through the daemon API. */
  reportFailure(extId, error) {
    this.recordFailure(extId, error, "webPanel");
    return this.byExtId.get(extId);
  }
  /** Records a successful browser mount, resetting consecutive failures. */
  reportSuccess(extId) {
    this.recordSuccess(extId, "webPanel");
    return this.byExtId.get(extId);
  }
  /**
   * 📖 Runs every gate matching the event. Returns on the first block. A
   * throwing gate is fail-open (no objection) and counted toward quarantine.
   */
  async runGates(event) {
    for (const { extId, def } of this.registry.gates) {
      if (def.on !== event.type) continue;
      if (def.to && event.to && def.to !== event.to) continue;
      if (this.byExtId.get(extId)?.health !== "enabled") continue;
      try {
        const verdict = await def.handler(event, this.makeContext(extId));
        const surface = `gate:${def.id ?? def.on}:${def.to ?? "*"}`;
        this.recordSuccess(extId, surface);
        if (verdict?.block) {
          return { allowed: false, reason: verdict.reason ?? `Blocked by extension "${extId}"` };
        }
      } catch (e) {
        this.recordFailure(extId, e, `gate:${def.id ?? def.on}:${def.to ?? "*"}`);
      }
    }
    return { allowed: true };
  }
  /** Fires matching sync handlers, isolated. Fire-and-forget (returns void). */
  dispatchSync(event) {
    for (const { extId, def } of this.registry.syncs) {
      if (def.on !== event.type) continue;
      if (def.to && event.to && def.to !== event.to) continue;
      if (this.byExtId.get(extId)?.health !== "enabled") continue;
      const surface = `sync:${def.id ?? def.on}:${def.to ?? "*"}`;
      void Promise.resolve(def.handler(event, this.makeContext(extId))).then(() => this.recordSuccess(extId, surface)).catch((e) => this.recordFailure(extId, e, surface));
    }
  }
  /** Fires matching lifecycle handlers, isolated. */
  dispatchLifecycle(event) {
    const handlers = this.registry.lifecycle.get(event.type);
    if (!handlers) return;
    for (const { extId, handler } of handlers) {
      if (this.byExtId.get(extId)?.health !== "enabled") continue;
      const surface = `lifecycle:${event.type}`;
      void Promise.resolve(handler(event, this.makeContext(extId))).then(() => this.recordSuccess(extId, surface)).catch((e) => this.recordFailure(extId, e, surface));
    }
  }
  /** Returns a contributed command by name, or null. */
  getCommand(name) {
    const owned = this.registry.commands.get(name);
    if (!owned) return null;
    if (this.byExtId.get(owned.extId)?.health !== "enabled") return null;
    return { extId: owned.extId, handler: owned.def.handler };
  }
  /** Runs a contributed command by name. Throws if missing; isolated otherwise. */
  async runCommand(name, args) {
    const cmd = this.getCommand(name);
    if (!cmd) throw new Error(`Unknown extension command: ${name}`);
    try {
      await cmd.handler(args, this.makeContext(cmd.extId));
      this.recordSuccess(cmd.extId, `command:${name}`);
    } catch (e) {
      this.recordFailure(cmd.extId, e, `command:${name}`);
      throw e;
    }
  }
  /**
   * 📖 Enables an extension by id: trusts it (harmless for global ones), adds it
   * to the persisted enabled set, and reloads. Returns whether it ended up
   * enabled. Safe to call on a fresh host (no prior `loadAll`): the reload
   * discovers everything.
   */
  async enable(id) {
    this.failures.delete(id);
    this.persistFailures();
    this.trust.add(id);
    saveProjectTrust(this.env.projectDir, this.trust);
    this.enabled.add(id);
    saveEnabled(this.env.projectDir, this.enabled);
    await this.loadAll();
    return this.byExtId.get(id)?.health === "enabled";
  }
  /** Disables an extension (persists, clears contributions, keeps files). */
  disable(id) {
    const ext = this.byExtId.get(id);
    if (!ext) return false;
    this.enabled.delete(id);
    saveEnabled(this.env.projectDir, this.enabled);
    ext.health = "disabled";
    ext.error = void 0;
    this.registry.clearForExt(id);
    return true;
  }
};
function loaded(manifest, dir, source, health, error, failures = 0) {
  return { manifest, dir, source, health, error, failures };
}

// src/lib/checklist.ts
init_parser();
function checklistState(body) {
  const { subtasks } = extractSubtasks(body);
  return { dods: subtasks.filter((item) => typeof item.question !== "number").length, total: subtasks.length, open: subtasks.filter((item) => !item.done).length };
}
function isChecklistComplete(state) {
  return !!state && state.dods > 0 && state.open === 0;
}
function isHumanItem(item) {
  return item.assignee ? item.assignee === "human" : /^\W*human\b/i.test(item.text);
}
function openForHuman(body) {
  return extractSubtasks(body).subtasks.filter((item) => !item.done && isHumanItem(item)).length;
}

// src/cli/lib/extensions-cli.ts
init_board_reader();
init_config2();
init_updater();
init_serializer();
init_parser();
init_task_meta();
init_atomic_write();
init_cli_shared();
function buildHostEnvironment(kandownDir) {
  const projectDir = getProjectRoot(kandownDir);
  const toTaskLike = (id, fm) => ({
    id,
    frontmatter: fm,
    plugins: fm.plugins && typeof fm.plugins === "object" ? fm.plugins : void 0
  });
  return {
    projectDir,
    kandownVersion: getCurrentVersion(),
    config: loadConfig(kandownDir),
    async readAll() {
      return listTaskIds(kandownDir).map((id) => {
        try {
          return toTaskLike(id, readTask(kandownDir, id).frontmatter);
        } catch {
          return null;
        }
      }).filter((t) => t !== null);
    },
    async read(taskId) {
      try {
        const parsed = readTask(kandownDir, taskId);
        return toTaskLike(taskId, parsed.frontmatter);
      } catch {
        return null;
      }
    },
    async applyField(taskId, extId, key, value) {
      const taskPath = findTaskPath(kandownDir, taskId);
      if (!taskPath) throw new Error(`task not found: ${taskId}`);
      const parsed = readTask(kandownDir, taskId);
      const next = setField(parsed.frontmatter, extId, key, value);
      atomicWriteFileSync(taskPath, serializeTaskFile(stampUpdated(next), parsed.body));
    },
    log: {
      info: (m) => info(m),
      warn: (m) => info(`[warn] ${m}`),
      error: (m) => err(m)
    }
  };
}
async function loadExtensionHost(kandownDir) {
  const host = new ExtensionHost(buildHostEnvironment(kandownDir));
  await host.loadAll();
  return host;
}
async function runExtensionMoveGates(host, kandownDir, taskId, fromStatus, to, source) {
  let task;
  let checklist;
  try {
    const parsed = readTask(kandownDir, taskId);
    checklist = checklistState(parsed.body);
    const fm = parsed.frontmatter;
    task = { id: taskId, frontmatter: fm, plugins: fm.plugins };
  } catch {
    task = { id: taskId, frontmatter: {} };
  }
  return host.runGates({ type: "task:beforeMove", task, from: fromStatus, to, source, checklist });
}
async function runExtensionCreateGates(host, title2, to, source) {
  const task = { id: "", frontmatter: { title: title2, ...to ? { status: to } : {} } };
  return host.runGates({ type: "task:beforeCreate", task, to, source });
}
async function dispatchContributedCommand(kandownDir, name, args) {
  const host = await loadExtensionHost(kandownDir);
  if (!host.getCommand(name)) return false;
  await host.runCommand(name, args);
  return true;
}
async function cmdExtension(rawArgs) {
  const args = taskParseArgs(rawArgs);
  const sub = args.positional[0];
  const { kandownDir } = ensureKandownDir(rawArgs);
  const usage = `${c.cyan}kandown extension${c.reset} ${c.dim}<list|enable|disable|install|create|guide|purge>${c.reset}`;
  if (!sub) {
    log(usage);
    return;
  }
  const host = await loadExtensionHost(kandownDir);
  switch (sub) {
    case "guide": {
      const id = args.positional[1];
      if (!id) {
        err("Usage: kandown extension guide <id>");
        process.exitCode = 1;
        return;
      }
      const extension = host.get(id);
      if (!extension) {
        err(`Extension not found: ${id}`);
        process.exitCode = 1;
        return;
      }
      const guidance = extension.manifest.agent;
      if (!guidance) {
        info(`${id} does not provide agent guidance.`);
        return;
      }
      log(`# ${extension.manifest.name} agent guide

${guidance.summary}`);
      if (guidance.guide) {
        const guidePath = resolve5(extension.dir, guidance.guide);
        if (!guidePath.startsWith(`${resolve5(extension.dir)}/`) || !existsSync12(guidePath)) {
          err(`Declared guide is unavailable: ${guidance.guide}`);
          process.exitCode = 1;
          return;
        }
        log(`
${readFileSync12(guidePath, "utf8")}`);
      }
      if (guidance.source) log(`
Source: ${guidance.source}`);
      return;
    }
    case "list":
    case "ls": {
      const summary = host.installedSummary();
      if (summary.length === 0) {
        info("No extensions installed. Try: kandown extension create <name>");
        return;
      }
      for (const s of summary) {
        const tag = s.health === "enabled" ? c.green : s.health === "errored" || s.health === "quarantined" ? c.red : c.dim;
        log(`${tag}${s.health.padEnd(11)}${c.reset} ${c.bold}${s.id}${c.reset} ${c.dim}v${s.version}${c.reset} [${s.source}] ${s.name}`);
        if (s.error) log(`             ${c.dim}\u21B3 ${s.error}${c.reset}`);
        const bits = [
          s.fields.length && `${s.fields.length} field(s)`,
          s.panels.length && `${s.panels.length} panel(s)`,
          s.commands.length && `${s.commands.length} command(s)`,
          s.gates && `${s.gates} gate(s)`,
          s.syncs && `${s.syncs} sync(s)`
        ].filter(Boolean).join(", ");
        if (bits) log(`             ${c.dim}${bits}${c.reset}`);
      }
      return;
    }
    case "enable": {
      const id = args.positional[1];
      if (!id) {
        err("Usage: kandown extension enable <id>");
        process.exit(1);
      }
      const ok = await host.enable(id);
      ok ? success(`Enabled ${id}`) : err(`Could not enable ${id} (not found, incompatible, or errored)`);
      return;
    }
    case "disable": {
      const id = args.positional[1];
      if (!id) {
        err("Usage: kandown extension disable <id>");
        process.exit(1);
      }
      host.disable(id) ? success(`Disabled ${id}`) : err(`Not installed: ${id}`);
      return;
    }
    case "purge": {
      const id = args.positional[1];
      if (!id) {
        err("Usage: kandown extension purge <id>");
        process.exit(1);
      }
      const count = purgePluginData(kandownDir, id);
      success(`Purged plugins.${id}.* from ${count} task(s).`);
      return;
    }
    case "install": {
      const target = args.positional[1];
      if (!target) {
        err("Usage: kandown extension install <path-or-github-url>");
        process.exit(1);
      }
      const installedId = await installExtension(kandownDir, target);
      installedId ? success(`Installed ${installedId}. Enable it with: kandown extension enable ${installedId}`) : err("Install failed.");
      return;
    }
    case "create": {
      const name = args.positional[1];
      if (!name) {
        err("Usage: kandown extension create <kebab-name>");
        process.exit(1);
      }
      scaffoldExtension(kandownDir, name);
      success(`Scaffolded extension "${name}" at .kandown/extensions/${name}/`);
      info("Edit index.ts, then: kandown extension enable " + name);
      return;
    }
    default:
      err(`Unknown extension subcommand: ${sub}`);
      log(usage);
  }
}
function purgePluginData(kandownDir, extId) {
  const projectDir = getProjectRoot(kandownDir);
  const tasksDir = join14(projectDir, "tasks");
  let count = 0;
  if (!existsSync12(tasksDir)) return 0;
  for (const file of readdirSync6(tasksDir)) {
    if (!file.endsWith(".md")) continue;
    const path = join14(tasksDir, file);
    const raw = readFileSync12(path, "utf8");
    const fmMatch = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!fmMatch || !raw.includes(`plugins:`)) continue;
    const parsed = parseTaskFile(raw);
    const fm = parsed.frontmatter;
    const plugins = fm.plugins;
    if (!plugins || !(extId in plugins)) continue;
    delete plugins[extId];
    if (Object.keys(plugins).length === 0) delete fm.plugins;
    atomicWriteFileSync(path, serializeTaskFile(stampUpdated(fm), parsed.body));
    count++;
  }
  return count;
}
async function installExtension(kandownDir, target) {
  const projectDir = getProjectRoot(kandownDir);
  const destRoot = join14(projectDir, ".kandown", "extensions");
  mkdirSync8(destRoot, { recursive: true });
  const src = resolve5(target);
  if (existsSync12(src) && existsSync12(join14(src, "manifest.json"))) {
    const manifest = JSON.parse(readFileSync12(join14(src, "manifest.json"), "utf8"));
    if (!manifest.id) return null;
    const dest = join14(destRoot, manifest.id);
    rmSync(dest, { recursive: true, force: true });
    cpSync(src, dest, { recursive: true });
    return manifest.id;
  }
  err("install currently supports a local directory containing manifest.json. GitHub URL fetch is coming soon.");
  return null;
}
function scaffoldExtension(kandownDir, name) {
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(name)) {
    err("name must be kebab-case (lowercase letters, digits, hyphens)");
    process.exit(1);
  }
  const projectDir = getProjectRoot(kandownDir);
  const dir = join14(projectDir, ".kandown", "extensions", name);
  if (existsSync12(dir)) {
    err(`Already exists: ${dir}`);
    process.exit(1);
  }
  mkdirSync8(dir, { recursive: true });
  const manifest = {
    id: name,
    name,
    version: "0.1.0",
    apiVersion: 1,
    description: "A kandown extension.",
    permissions: ["read:tasks", `write:field:plugins.${name}.*`],
    contributes: { fields: [], webPanels: [], commands: [], gates: [] }
  };
  writeFileSync5(join14(dir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}
`);
  const indexTs = `// ${name} \u2014 a kandown extension. See docs/EXTENSIONS.md.
// Loaded via jiti, no build step. Register contributions on the \`kd\` API.
import type { KandownExtensionAPI } from 'kandown';

export default function (kd: KandownExtensionAPI) {
  // Example: a custom field stored under plugins.${name}.<key>.
  kd.contributeField({ key: 'note', label: 'Note', type: 'string' });

  // Example: a CLI command surfaced as: kandown ${name}
  kd.contributeCommand('${name}', {
    description: 'Example contributed command',
    handler: async (_args, ctx) => {
      const tasks = await ctx.board.readAll();
      ctx.log.info(\`${name} sees \${tasks.length} task(s)\`);
    },
  });
}
`;
  writeFileSync5(join14(dir, "index.ts"), indexTs);
  writeFileSync5(join14(dir, "README.md"), `# ${name}

A kandown extension. Enable with \`kandown extension enable ${name}\`.
`);
}

// src/cli/lib/mcp.ts
init_serializer();
init_task_meta();
init_done_date();
init_parser();

// src/lib/task-body-edit.ts
function applyTextEdits(body, edits) {
  let text = body ?? "";
  edits.forEach((edit, index) => {
    const oldText = typeof edit?.old_text === "string" ? edit.old_text : "";
    const newText = typeof edit?.new_text === "string" ? edit.new_text : "";
    if (!oldText) throw new Error(`Edit ${index + 1}: old_text is empty`);
    const first = text.indexOf(oldText);
    if (first === -1) throw new Error(`Edit ${index + 1}: old_text not found`);
    if (text.indexOf(oldText, first + 1) !== -1) {
      throw new Error(`Edit ${index + 1}: old_text occurs more than once, add surrounding text`);
    }
    text = text.slice(0, first) + newText + text.slice(first + oldText.length);
  });
  return text;
}

// src/cli/lib/mcp.ts
init_comments();
init_questions();

// src/lib/question-sections.ts
init_parser();
var LEAD = "(?:(?:noch|weiterhin|weitere|weiter|aktuell|derzeit|wichtige|meine|unsere|alle|die|diese|was|ist|sind|open|remaining|further|outstanding)\\s+)*";
var TAIL = "(?:\\s+(?:an|bei|vor|zu|zum|zur|f\xFCr|von|ist|sind|bleibt|bleiben|for|to|about|before)(?:\\s.*)?)?";
var LABELS = [
  `${LEAD}(?:offene[nrs]?\\s+)?(?:r\xFCck|nach|verst\xE4ndnis)?fragen?${TAIL}`,
  `${LEAD}offene?[nrs]?(?:\\s+(?:punkte?|themen|entscheidungen|stellen))?${TAIL}`,
  "(?:.*\\s)?zu\\s+kl\xE4rende[nrs]?(?:\\s.*)?",
  `(?:.*\\s)?zu\\s+kl\xE4ren${TAIL}`,
  `${LEAD}(?:kl\xE4rungsbedarf|ungekl\xE4rt(?:e[nrs]?(?:\\s+\\S+)?)?|unklar(?:heiten|e[nrs]?\\s+\\S+)?)${TAIL}`,
  `${LEAD}(?:questions?|open\\s+(?:points?|issues?|items?))${TAIL}`,
  "(?:.*\\s)?to\\s+(?:be\\s+clarified|clarify)"
].map((source) => new RegExp(`^${source}$`, "i"));
var isQuestionLabel = (label) => LABELS.some((pattern) => pattern.test(label));
function bareLabel(raw) {
  return raw.replace(/[*_`„“”"]/g, "").replace(/\([^)]*\)/g, " ").replace(/^[^\p{L}]+/u, "").replace(/[\s:.?!#]+$/, "").replace(/\s+/g, " ").trim();
}
function questionLabelOf(line) {
  const heading = line.match(/^\s{0,3}#{1,6}\s+(.*)$/);
  if (heading) {
    const whole = bareLabel(heading[1]);
    const lead = bareLabel(heading[1].split(":")[0]);
    return isQuestionLabel(whole) || isQuestionLabel(lead) ? whole : void 0;
  }
  const bullet = /^\s*(?:[-*+]|\d+[.)])\s+/.test(line);
  const text = line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").trim();
  const isBold = /^(\*\*|__)[^*_]+\1:?$/.test(text);
  const colon = text.indexOf(":");
  if (colon === -1) {
    const label2 = bareLabel(text);
    return (isBold || !bullet && label2.split(" ").length <= 2) && isQuestionLabel(label2) ? label2 : void 0;
  }
  const label = bareLabel(text.slice(0, colon));
  if (!isQuestionLabel(label)) return void 0;
  const rest = text.slice(colon + 1).replace(/[*_\s]/g, "");
  if (bullet && rest && /^offen$/i.test(label) && !rest.includes("?")) return void 0;
  return label;
}
function findQuestionSections(body) {
  const found = [];
  let fence;
  let inChecklist = false;
  for (const line of (body ?? "").split(/\r?\n/)) {
    const mark = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = void 0;
      continue;
    }
    if (mark) {
      fence = mark;
      continue;
    }
    if (QUESTION_HEADING.test(line) || SUBTASK_HEADING.test(line)) {
      inChecklist = true;
      continue;
    }
    if (/^#{1,6}\s+/.test(line)) inChecklist = false;
    if (inChecklist || /^\s*>/.test(line)) continue;
    const label = questionLabelOf(line);
    if (label) found.push(label);
  }
  return found;
}
function newQuestionSection(before, after) {
  const known = findQuestionSections(before).map((label) => label.toLowerCase());
  return findQuestionSections(after).find((label) => {
    const at = known.indexOf(label.toLowerCase());
    if (at === -1) return true;
    known.splice(at, 1);
    return false;
  });
}

// src/cli/lib/mcp.ts
init_elements();
function startMcpServer(kandownDir) {
  process.stdin.setEncoding("utf8");
  let buffer = "";
  process.stdin.on("data", (chunk) => {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const req = JSON.parse(trimmed);
        handleJsonRpc(kandownDir, req);
      } catch (e) {
        sendResponse(null, { error: { code: -32700, message: "Parse error" } });
      }
    }
  });
}
function sendResponse(id, resultOrError) {
  if (id === void 0) return;
  const resp = {
    jsonrpc: "2.0",
    id,
    ...resultOrError
  };
  process.stdout.write(JSON.stringify(resp) + "\n");
}
async function gatedMcpCall(id, call) {
  try {
    sendResponse(id, await call());
  } catch (e) {
    sendResponse(id, { error: { code: -32603, message: `Internal error: ${e.message}` } });
  }
}
function createMcpTask(kandownDir, args) {
  const newId = createTaskInBoard(kandownDir, args.title, args.status);
  const category = typeof args.category === "string" ? args.category.trim().toUpperCase() : "";
  const element = elementsValue(taskElements(args.element));
  if (args.body || args.priority || args.assignee || args.tags || category || element !== void 0) {
    const task = readTask(kandownDir, newId);
    const fm = {
      ...task.frontmatter,
      ...category ? { category } : {},
      ...element !== void 0 ? { element } : {},
      ...args.priority ? { priority: args.priority } : {},
      ...args.assignee ? { assignee: args.assignee } : {},
      ...args.tags ? { tags: args.tags } : {}
    };
    const body = args.body ? (task.body + "\n\n" + args.body).trim() : task.body;
    const taskPath = findTaskPath(kandownDir, newId);
    if (!taskPath) throw new Error(`Created ${newId} but cannot find its file`);
    atomicWriteFileSync(taskPath, serializeTaskFile(stampUpdated(fm), body));
  }
  return newId;
}
var McpToolError = class extends Error {
};
var isQuestion = (item) => typeof item.question === "number";
function loadTaskForEdit(kandownDir, taskId) {
  const id = typeof taskId === "string" ? taskId.trim() : "";
  const path = id ? findTaskPath(kandownDir, id) : null;
  if (!path) throw new McpToolError(`Task ${id || "(no id)"} not found`);
  const parsed = parseTaskFile(readFileSync13(path, "utf8"));
  return { id, frontmatter: parsed.frontmatter, body: parsed.body };
}
function saveEditedTask(kandownDir, id, frontmatter, body) {
  writeTaskContent(kandownDir, id, serializeTaskFile(stampUpdated(withDoneDate(frontmatter, frontmatter.status, loadConfig(kandownDir))), body), { useGit: false });
}
function subtaskAt(task, value) {
  const all = extractSubtasks(task.body).subtasks;
  const positions = all.map((item, i) => isQuestion(item) ? -1 : i).filter((i) => i >= 0);
  const index = Number(value);
  if (!Number.isInteger(index) || index < 1 || index > positions.length) {
    throw new McpToolError(`index must be between 1 and ${positions.length} (task ${task.id} has ${positions.length} subtasks)`);
  }
  return { all, at: positions[index - 1], index };
}
function guardBodyEdit(before, after) {
  const old = extractSubtasks(before).subtasks;
  const next = extractSubtasks(after).subtasks;
  const comments = (items) => JSON.stringify(items.flatMap((item) => item.comments ?? []));
  if (comments(old) !== comments(next)) throw new McpToolError("Comments cannot be added, changed or removed through the body; use add_comment");
  const kept = new Set(next.filter(isQuestion).map((item) => JSON.stringify(item)));
  const lost = old.filter(isQuestion).find((item) => !kept.has(JSON.stringify(item)));
  if (lost) throw new McpToolError(`Q.${questionLabel(lost)} cannot be changed or removed; ask a new one with add_question`);
  const checkedByUser = new Set(old.filter((item) => item.assignee === "human" && item.done).map((item) => item.text));
  const forged = next.find((item) => !isQuestion(item) && item.assignee === "human" && item.done && !checkedByUser.has(item.text));
  if (forged) throw new McpToolError(`"${forged.text}" is assigned to the human: only the user checks it`);
}
function questionSectionError(before, after) {
  const label = typeof after === "string" ? newQuestionSection(before, after) : void 0;
  return label && `Offene Fragen bitte mit add_question stellen: \u201E${label}\u201C geh\xF6rt nicht in die Beschreibung. Nichts wurde gespeichert. (Open questions belong into the Questions section: leave this part out of the body, then call add_question once per question.)`;
}
function dependencyList(value) {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  return raw.filter((d) => typeof d === "string").map((d) => d.trim()).filter(Boolean);
}
function reaches(graph, from, target) {
  const seen = /* @__PURE__ */ new Set();
  const stack = [from];
  while (stack.length) {
    const current = stack.pop();
    if (current === target) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    stack.push(...graph.get(current) ?? []);
  }
  return false;
}
function editTool(id, run2) {
  try {
    sendResponse(id, { result: { content: [{ type: "text", text: run2() }] } });
  } catch (e) {
    sendResponse(id, { error: { code: -32602, message: e.message } });
  }
}
function handleJsonRpc(kandownDir, req) {
  const { id, method, params } = req;
  if (method === "initialize") {
    sendResponse(id, {
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "kandown", version: "0.20.0" }
      }
    });
    return;
  }
  if (method === "notifications/initialized") {
    return;
  }
  if (method === "tools/list") {
    sendResponse(id, {
      result: {
        tools: [
          {
            name: "list_tasks",
            description: "List all tasks on the Kandown board with optional filtering",
            inputSchema: {
              type: "object",
              properties: {
                status: { type: "string", description: "Filter by column/status name" },
                assignee: { type: "string", description: "Filter by assignee" },
                tag: { type: "string", description: "Filter by tag" },
                priority: { type: "string", description: "Filter by priority (P1, P2, P3, P4)" }
              }
            }
          },
          {
            name: "get_task",
            description: "Get details and full content of a specific task by ID. questions: done = answered, answer = chosen option or own text (done false with an answer: text without a chosen option, not final), asked = when it was asked (missing on older questions). comments: on the task; each subtask has its own comments and assignee.",
            inputSchema: {
              type: "object",
              properties: {
                id: { type: "string", description: "Task ID (e.g. t1, t42)" }
              },
              required: ["id"]
            }
          },
          {
            name: "create_task",
            description: 'Create a new task on the Kandown board. Open questions do not belong into the body (a section like "Zu kl\xE4ren" or "Open questions" is refused): create the task, then ask each one with add_question.',
            inputSchema: {
              type: "object",
              properties: {
                title: { type: "string", description: "Task title (supports inline syntax #tag @user p1 due:date)" },
                status: { type: "string", description: "Target column name (default: first configured column)" },
                priority: { type: "string", description: "Priority level (P1, P2, P3, P4)" },
                assignee: { type: "string", description: "Assignee username" },
                tags: { type: "array", items: { type: "string" }, description: "Tags" },
                body: { type: "string", description: "Markdown body content" },
                category: { type: "string", description: "Category (stored in capitals, e.g. BUG, FEATURE)" },
                element: { anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "Element (second free property, stored as given); a list for several Elements" }
              },
              required: ["title"]
            }
          },
          {
            name: "move_task",
            description: "Move a task to a different column or to archived",
            inputSchema: {
              type: "object",
              properties: {
                id: { type: "string", description: "Task ID" },
                status: { type: "string", description: 'Target column name or "archived"' }
              },
              required: ["id", "status"]
            }
          },
          {
            name: "add_comment",
            description: "Add a comment (author KI, current time) to a task, or to one of its checklist items (subtask). This is where results belong: write only what is new in this run (what changed, how it was tested, what is open), never repeat earlier comments. Comments cannot be changed afterwards.",
            inputSchema: {
              type: "object",
              properties: {
                id: { type: "string", description: "Task ID" },
                text: { type: "string", description: "The comment (markdown)" },
                subtask: { type: "number", description: "1-based position of the checklist item, as listed by get_task; without it the comment belongs to the task itself" }
              },
              required: ["id", "text"]
            }
          },
          {
            name: "add_report",
            description: "Old name of add_comment for the task itself: the text becomes a comment. Use add_comment.",
            inputSchema: {
              type: "object",
              properties: {
                id: { type: "string", description: "Task ID" },
                report: { type: "string", description: "The comment (markdown)" }
              },
              required: ["id", "report"]
            }
          },
          {
            name: "update_task",
            description: "Edit a task: title, category, element, priority, and its markdown body, either replaced whole (body) or by exact snippets (edits). get_task shows the current body. A body that adds a section of open questions is refused: ask them with add_question.",
            inputSchema: {
              type: "object",
              properties: {
                id: { type: "string", description: "Task ID" },
                title: { type: "string", description: "New title" },
                category: { type: "string", description: "Category (stored in capitals)" },
                element: { anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "Element (stored as given); a list sets several Elements, an empty string or list removes them" },
                priority: { type: "string", description: "Priority level (P1, P2, P3, P4)" },
                body: { type: "string", description: "New markdown body, replacing the whole body. Not together with edits." },
                edits: {
                  type: "array",
                  description: "Exact replacements in the body, applied in order. Each old_text must occur exactly once. Not together with body.",
                  items: {
                    type: "object",
                    properties: {
                      old_text: { type: "string" },
                      new_text: { type: "string" }
                    },
                    required: ["old_text", "new_text"]
                  }
                }
              },
              required: ["id"]
            }
          },
          {
            name: "add_subtask",
            description: `Add a checklist item to the task's ## Subtasks section (shown as Subtasks or DOD in the browser). Set assignee "human" when only a human can do or test it, and say exactly what to check; an item without an assignee is yours to do.`,
            inputSchema: {
              type: "object",
              properties: {
                id: { type: "string", description: "Task ID" },
                text: { type: "string", description: "Item text (one line)" },
                description: { type: "string", description: "Optional details, e.g. what exactly to check; they become the first comment of the item" },
                assignee: { type: "string", enum: ["human", "ki"], description: "Who does it and decides whether it is good (default: nobody)" },
                done: { type: "boolean", description: 'Add it already checked (default false); not for assignee "human"' }
              },
              required: ["id", "text"]
            }
          },
          {
            name: "check_subtask",
            description: 'Check or uncheck one checklist item. get_task lists the items with their index. An item with assignee "human" is refused: only the user checks it. The same holds for older items without an assignee whose text is marked for a human ("HUMAN:", "[Human]"). Check any other item yourself once you have verified it.',
            inputSchema: {
              type: "object",
              properties: {
                id: { type: "string", description: "Task ID" },
                index: { type: "number", description: "1-based position of the item, as listed by get_task" },
                done: { type: "boolean", description: "true checks the item, false unchecks it (default true)" }
              },
              required: ["id", "index"]
            }
          },
          {
            name: "add_dependencies",
            description: "Add tasks this task depends on (frontmatter depends_on). A task cannot move to the terminal column while a dependency is unresolved. Unknown ids, self references and cycles are refused.",
            inputSchema: {
              type: "object",
              properties: {
                id: { type: "string", description: "Task ID" },
                depends_on: { type: "array", items: { type: "string" }, description: 'Task IDs to add, e.g. ["t89", "t77"]' }
              },
              required: ["id", "depends_on"]
            }
          },
          {
            name: "add_attachment",
            description: "Attach a file (image, video, PDF ...) to a task, like dropping it onto the open task in the browser: it is copied into tasks/attachments/ and listed under Attachments. Same name and same content reuses the stored file; same name and other content is stored as name-2.ext; nothing is overwritten. Description and subtasks stay unchanged.",
            inputSchema: {
              type: "object",
              properties: {
                id: { type: "string", description: "Task ID" },
                path: { type: "string", description: "Path of the file to attach: absolute, or relative to the project folder (the folder that contains tasks/)" }
              },
              required: ["id", "path"]
            }
          },
          {
            name: "answer_question",
            description: 'Answer a question that is assigned to you (assignee "ki"). A question without an assignee only when your instructions tell you to settle it: it may be meant for the user. A question of the human and an answered one are refused. Give either option or text.',
            inputSchema: {
              type: "object",
              properties: {
                id: { type: "string", description: "Task ID" },
                number: { type: "string", description: 'Number of the question as listed by get_task, e.g. "2" or "2.1"' },
                option: { type: "string", description: 'Letter of the chosen option, e.g. "A"' },
                text: { type: "string", description: "An answer in your own words, when no option fits or there are none" }
              },
              required: ["id", "number"]
            }
          },
          {
            name: "add_question",
            description: `Add a question to the task's Questions section (above the DOD). It gets the next number (Q.1, Q.2 ...); with follow_up_to: 2 it becomes Q.2.1 and stands right below Q.2. The user picks one option or "Other" with an own text (always offered, do not list it); then the question is answered. Questions cannot be changed afterwards: when an answer is not enough, ask a follow-up. Answer options are lettered A, B, C ... (at most 26). Attachments named here must already be attached to the task (add_attachment); they are named in the question.`,
            inputSchema: {
              type: "object",
              properties: {
                id: { type: "string", description: "Task ID" },
                text: { type: "string", description: "The question (one line)" },
                description: { type: "string", description: "Optional explanation, shown before the options" },
                options: { type: "array", items: { type: "string" }, description: "Answer options, lettered A, B, C ... in this order (at most 26)" },
                follow_up_to: { type: "number", description: "Number of the question this one follows up on, e.g. 2 for Q.2" },
                attachments: { type: "array", items: { type: "string" }, description: 'File names of attachments of this task that belong to the question, e.g. ["t98-bild.png"]' }
              },
              required: ["id", "text"]
            }
          },
          {
            name: "list_columns",
            description: "List configured board columns and task counts",
            inputSchema: { type: "object", properties: {} }
          }
        ]
      }
    });
    return;
  }
  if (method === "tools/call") {
    const { name, arguments: args = {} } = params || {};
    if (name === "list_tasks") {
      const board = readBoard(kandownDir);
      let tasks = [];
      for (const col of board.columns) {
        if (args.status && col.name.toLowerCase() !== String(args.status).toLowerCase()) continue;
        for (const t of col.tasks) {
          if (args.assignee && t.assignee !== args.assignee) continue;
          if (args.priority && t.priority !== args.priority) continue;
          if (args.tag && !t.tags.includes(args.tag)) continue;
          tasks.push({ ...t, status: col.name });
        }
      }
      sendResponse(id, { result: { content: [{ type: "text", text: JSON.stringify(tasks, null, 2) }] } });
      return;
    }
    if (name === "get_task") {
      const task = readTask(kandownDir, args.id);
      const checklist = extractSubtasks(task.body).subtasks;
      const subtasks = checklist.filter((item) => !isQuestion(item)).map((subtask, i) => ({ index: i + 1, ...subtask }));
      const questions = checklist.filter(isQuestion).map((item) => {
        const answer = answerText(item);
        return {
          number: item.followUp ? questionLabel(item) : item.question,
          done: item.done,
          text: item.text,
          ...item.asked ? { asked: item.asked } : {},
          ...item.assignee ? { assignee: item.assignee } : {},
          ...item.description ? { description: item.description } : {},
          ...answer ? { answer } : {},
          ...item.comments ? { comments: item.comments } : {}
        };
      });
      const { comments: stored, ...frontmatter } = task.frontmatter;
      const comments = parseComments(stored);
      const dependsOn = dependencyList(task.frontmatter.depends_on);
      sendResponse(id, { result: { content: [{ type: "text", text: JSON.stringify({ ...task, frontmatter, subtasks, ...questions.length > 0 ? { questions } : {}, ...comments.length > 0 ? { comments } : {}, depends_on: dependsOn }, null, 2) }] } });
      return;
    }
    if (name === "create_task") {
      const refused = questionSectionError("", args.body);
      if (refused) {
        sendResponse(id, { error: { code: -32602, message: refused } });
        return;
      }
      return gatedMcpCall(id, async () => {
        const host = await loadExtensionHost(kandownDir);
        const gate = await runExtensionCreateGates(host, String(args.title ?? ""), args.status, "mcp");
        if (!gate.allowed) {
          return { error: { code: -32602, message: `Cannot create task in ${args.status}: ${gate.reason ?? "blocked by an extension"}` } };
        }
        return { result: { content: [{ type: "text", text: `Created task ${createMcpTask(kandownDir, args)}` }] } };
      });
    }
    if (name === "move_task") {
      return gatedMcpCall(id, async () => {
        const host = await loadExtensionHost(kandownDir);
        let fromStatus;
        try {
          fromStatus = readTask(kandownDir, args.id).frontmatter.status;
        } catch {
        }
        const gate = await runExtensionMoveGates(host, kandownDir, args.id, fromStatus, args.status, "mcp");
        if (!gate.allowed) {
          return { error: { code: -32602, message: `Cannot move ${args.id} to ${args.status}: ${gate.reason ?? "blocked by an extension"}` } };
        }
        const outcome = moveTaskToColumnDetailed(kandownDir, args.id, args.status);
        if (!outcome.ok) return { error: { code: -32602, message: outcome.message } };
        try {
          const moved = readTask(kandownDir, args.id);
          const fm = moved.frontmatter;
          host.dispatchSync({ type: "task:afterMove", task: { id: args.id, frontmatter: fm, plugins: fm.plugins }, from: fromStatus, to: args.status, source: "mcp" });
        } catch {
        }
        return { result: { content: [{ type: "text", text: `Moved ${args.id} to ${args.status}` }] } };
      });
    }
    if (name === "add_comment" || name === "add_report") {
      editTool(id, () => {
        const text = name === "add_report" ? args.report : args.text;
        if (typeof text !== "string" || !text.trim()) throw new McpToolError(`${name === "add_report" ? "report" : "text"} is empty`);
        const task = loadTaskForEdit(kandownDir, args.id);
        const comment = newComment(COMMENT_KI, text);
        if (name === "add_comment" && args.subtask !== void 0) {
          const { all, at, index } = subtaskAt(task, args.subtask);
          all[at] = { ...all[at], comments: [...all[at].comments ?? [], comment] };
          saveEditedTask(kandownDir, task.id, task.frontmatter, injectSubtasks(task.body, all));
          return `Added a comment to subtask ${index} of ${task.id}`;
        }
        const comments = serializeComments([...parseComments(task.frontmatter.comments), comment]);
        saveEditedTask(kandownDir, task.id, { ...task.frontmatter, comments }, task.body);
        return `Added a comment to ${task.id}`;
      });
      return;
    }
    if (name === "update_task") {
      editTool(id, () => {
        const task = loadTaskForEdit(kandownDir, args.id);
        if (args.body !== void 0 && args.edits !== void 0) throw new McpToolError("Give either body or edits, not both");
        const fm = { ...task.frontmatter };
        const changed = [];
        if (typeof args.title === "string") {
          if (!args.title.trim()) throw new McpToolError("title is empty");
          fm.title = args.title.trim();
          changed.push("title");
        }
        if (typeof args.category === "string") {
          fm.category = args.category.trim().toUpperCase();
          changed.push("category");
        }
        if (typeof args.element === "string" || Array.isArray(args.element)) {
          const element = elementsValue(taskElements(args.element));
          if (element === void 0) delete fm.element;
          else fm.element = element;
          changed.push("element");
        }
        if (typeof args.priority === "string") {
          fm.priority = args.priority.trim();
          changed.push("priority");
        }
        let body = task.body;
        if (typeof args.body === "string") {
          body = args.body;
          changed.push("body");
        }
        if (args.edits !== void 0) {
          if (!Array.isArray(args.edits) || args.edits.length === 0) throw new McpToolError("edits must be a non-empty list");
          try {
            body = applyTextEdits(body, args.edits);
          } catch (e) {
            throw new McpToolError(e.message);
          }
          changed.push(`body (${args.edits.length} edit${args.edits.length === 1 ? "" : "s"})`);
        }
        if (body !== task.body) {
          guardBodyEdit(task.body, body);
          const refused = questionSectionError(task.body, body);
          if (refused) throw new McpToolError(refused);
        }
        if (!changed.length) throw new McpToolError("Nothing to change: give title, category, element, priority, body or edits");
        saveEditedTask(kandownDir, task.id, fm, body);
        return `Updated ${task.id}: ${changed.join(", ")}`;
      });
      return;
    }
    if (name === "add_subtask") {
      editTool(id, () => {
        const text = typeof args.text === "string" ? args.text.replace(/\r?\n/g, " ").trim() : "";
        if (!text) throw new McpToolError("text is empty");
        const task = loadTaskForEdit(kandownDir, args.id);
        const { subtasks } = extractSubtasks(task.body);
        const description = typeof args.description === "string" && args.description.trim() ? args.description.trim() : void 0;
        if (args.assignee !== void 0 && args.assignee !== "human" && args.assignee !== "ki") throw new McpToolError('assignee must be "human" or "ki"');
        if (args.assignee === "human" && args.done === true) throw new McpToolError("An item of the human is checked by the user only");
        subtasks.push({ done: args.done === true, text, ...args.assignee ? { assignee: args.assignee } : {}, ...description ? { comments: [newComment(COMMENT_KI, description)] } : {} });
        saveEditedTask(kandownDir, task.id, task.frontmatter, injectSubtasks(task.body, subtasks));
        return `Added subtask ${subtasks.filter((item) => !isQuestion(item)).length} to ${task.id}`;
      });
      return;
    }
    if (name === "check_subtask") {
      editTool(id, () => {
        const task = loadTaskForEdit(kandownDir, args.id);
        const { all, at, index } = subtaskAt(task, args.index);
        const done = args.done !== false;
        if (all[at].assignee === "human") {
          throw new McpToolError(`Subtask ${index} of ${task.id} is assigned to the human: only the user checks or unchecks it. Leave a comment with add_comment instead.`);
        }
        all[at] = { ...all[at], done };
        saveEditedTask(kandownDir, task.id, task.frontmatter, injectSubtasks(task.body, all));
        return `${done ? "Checked" : "Unchecked"} subtask ${index} of ${task.id}`;
      });
      return;
    }
    if (name === "add_dependencies") {
      editTool(id, () => {
        const task = loadTaskForEdit(kandownDir, args.id);
        const wanted = dependencyList(args.depends_on);
        if (!wanted.length) throw new McpToolError("depends_on is empty");
        const ids = new Set(listTaskIds(kandownDir));
        const graph = /* @__PURE__ */ new Map();
        for (const other of ids) {
          try {
            const path = findTaskPath(kandownDir, other);
            if (path) graph.set(other, dependencyList(parseTaskFile(readFileSync13(path, "utf8")).frontmatter.depends_on));
          } catch {
          }
        }
        const current = dependencyList(task.frontmatter.depends_on);
        const added = [];
        for (const dep of wanted) {
          if (dep === task.id) throw new McpToolError(`${task.id} cannot depend on itself`);
          if (!ids.has(dep)) throw new McpToolError(`Task ${dep} not found`);
          if (current.includes(dep) || added.includes(dep)) continue;
          if (reaches(graph, dep, task.id)) throw new McpToolError(`${task.id} -> ${dep} would create a cycle (${dep} already depends on ${task.id})`);
          added.push(dep);
          graph.set(task.id, [...current, ...added]);
        }
        if (!added.length) return `${task.id} already depends on ${wanted.join(", ")}`;
        saveEditedTask(kandownDir, task.id, { ...task.frontmatter, depends_on: [...current, ...added] }, task.body);
        return `${task.id} now depends on ${[...current, ...added].join(", ")}`;
      });
      return;
    }
    if (name === "add_question") {
      editTool(id, () => {
        const text = typeof args.text === "string" ? args.text.replace(/\r?\n/g, " ").trim() : "";
        if (!text) throw new McpToolError("text is empty");
        const options = Array.isArray(args.options) ? args.options.map((o) => String(o).trim()).filter(Boolean) : [];
        if (options.length > 26) throw new McpToolError(`at most 26 options (A to Z), got ${options.length}`);
        const task = loadTaskForEdit(kandownDir, args.id);
        const attached = decodeList(task.frontmatter.attachments).map((entry) => entry.replace(/^attachments\//, ""));
        const names = Array.isArray(args.attachments) ? args.attachments.map((n2) => String(n2).trim().replace(/^attachments\//, "")).filter(Boolean) : [];
        const missing = names.filter((n2) => !attached.includes(n2));
        if (missing.length > 0) throw new McpToolError(`${missing.join(", ")} not attached to ${task.id}; attach it first with add_attachment`);
        const intro = typeof args.description === "string" && args.description.trim() ? [args.description.trim()] : [];
        const lines = [
          ...intro,
          ...options.map((option, i) => `${String.fromCharCode(65 + i)}: ${option}`),
          ...names.length > 0 ? [`Attachment: ${names.join(", ")}`] : []
        ];
        const all = extractSubtasks(task.body).subtasks;
        const parent = args.follow_up_to === void 0 ? void 0 : Number(args.follow_up_to);
        if (parent !== void 0 && !all.some((item) => item.question === parent)) {
          const known = all.filter(isQuestion).map((item) => `Q.${questionLabel(item)}`);
          throw new McpToolError(`${task.id} has no Q.${args.follow_up_to} (questions: ${known.join(", ") || "none"})`);
        }
        const { items, added } = insertQuestion(all, { done: false, text, assignee: "human", ...lines.length > 0 ? { description: lines.join("\n") } : {} }, parent);
        saveEditedTask(kandownDir, task.id, task.frontmatter, injectSubtasks(task.body, items));
        return `Added Q.${questionLabel(added)} to ${task.id}`;
      });
      return;
    }
    if (name === "answer_question") {
      editTool(id, () => {
        const task = loadTaskForEdit(kandownDir, args.id);
        const all = extractSubtasks(task.body).subtasks;
        const wanted = String(args.number ?? "").trim().replace(/^Q\.?/i, "");
        const at = all.findIndex((item2) => isQuestion(item2) && questionLabel(item2) === wanted);
        if (at < 0) throw new McpToolError(`${task.id} has no Q.${wanted} (questions: ${all.filter(isQuestion).map((item2) => `Q.${questionLabel(item2)}`).join(", ") || "none"})`);
        const item = all[at];
        if (isHumanItem(item)) throw new McpToolError(`Q.${wanted} of ${task.id} is assigned to the human: only the user answers it`);
        if (item.done) throw new McpToolError(`Q.${wanted} of ${task.id} is already answered`);
        const option = typeof args.option === "string" ? args.option.trim().toUpperCase() : "";
        const text = typeof args.text === "string" ? args.text.trim() : "";
        if (!option === !text) throw new McpToolError("Give either option (its letter) or text (an answer of your own)");
        if (option) {
          const letters = parseQuestion(item.description).options.map((entry) => entry.letter);
          if (!letters.includes(option)) throw new McpToolError(`Q.${wanted} has no option ${option} (options: ${letters.join(", ") || "none"})`);
        }
        all[at] = option ? choose(item, option) : { ...choose(item, OTHER), answer: text };
        saveEditedTask(kandownDir, task.id, task.frontmatter, injectSubtasks(task.body, all));
        return `Answered Q.${wanted} of ${task.id}: ${answerText(all[at])}`;
      });
      return;
    }
    if (name === "add_attachment") {
      return (async () => {
        try {
          const task = loadTaskForEdit(kandownDir, args.id);
          const raw = typeof args.path === "string" ? args.path.trim() : "";
          if (!raw) throw new McpToolError("path is empty");
          const file = isAbsolute(raw) ? raw : resolve6(getProjectRoot(kandownDir), raw);
          if (!existsSync13(file) || !statSync5(file).isFile()) throw new McpToolError(`File not found: ${file}`);
          const stored = await storeAttachment(getTasksDir(kandownDir), basename5(file), createReadStream2(file));
          const fresh = loadTaskForEdit(kandownDir, task.id);
          const list = decodeList(fresh.frontmatter.attachments);
          const listed = list.includes(stored);
          if (!listed) {
            saveEditedTask(kandownDir, fresh.id, { ...fresh.frontmatter, attachments: encodeList(withEntry(list, stored)) }, fresh.body);
          }
          const text = listed ? `${fresh.id} already lists ${stored}` : `Attached ${stored} to ${fresh.id}`;
          sendResponse(id, { result: { content: [{ type: "text", text }] } });
        } catch (e) {
          sendResponse(id, { error: { code: -32602, message: e.message } });
        }
      })();
    }
    if (name === "list_columns") {
      const config = loadConfig(kandownDir);
      const board = readBoard(kandownDir);
      const cols = board.columns.map((c2) => ({ name: c2.name, count: c2.tasks.length }));
      sendResponse(id, { result: { content: [{ type: "text", text: JSON.stringify(cols, null, 2) }] } });
      return;
    }
    sendResponse(id, { error: { code: -32601, message: `Unknown tool: ${name}` } });
    return;
  }
  sendResponse(id, { error: { code: -32601, message: `Method not found: ${method}` } });
}

// src/cli/lib/browser.ts
import { spawn as spawn5 } from "child_process";
function openBrowser(target) {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
  try {
    spawn5(cmd, [target], { detached: true, stdio: "ignore" }).unref();
  } catch {
  }
}

// src/cli/cli.ts
init_cli_shared();

// src/cli/commands/project.ts
init_updater();
init_board_reader();
import { existsSync as existsSync18, readFileSync as readFileSync17, copyFileSync as copyFileSync2 } from "fs";
import { join as join19, resolve as resolve7 } from "path";
import { homedir as homedir10 } from "os";
import { spawn as spawn6 } from "child_process";

// src/cli/lib/kandown-work.ts
import { existsSync as existsSync16, readFileSync as readFileSync16, readdirSync as readdirSync8, statSync as statSync7 } from "fs";
import { homedir as homedir8 } from "os";
import { join as join17 } from "path";

// src/lib/kandown-work.ts
function estimateTokenCount(text) {
  const pieces = text.match(/[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? [];
  return pieces.reduce((total, piece) => {
    if (/^[\p{L}\p{N}_]+$/u.test(piece)) {
      const divisor = /^[\x00-\x7F]+$/.test(piece) ? 4 : 2;
      return total + Math.max(1, Math.ceil(piece.length / divisor));
    }
    return total + 1;
  }, 0);
}
function kandownWorkStats(text) {
  return {
    characters: text.length,
    words: text.trim() ? text.trim().split(/\s+/u).length : 0,
    estimatedTokens: estimateTokenCount(text)
  };
}
var CORE = {
  caveman: [
    "Task Markdown is truth. Read the target task first.",
    "Respect dependencies, decisions, and out of scope.",
    "Track progress, preserve user data, and prove completion before terminal status."
  ],
  standard: [
    "Task Markdown files are the only source of task truth.",
    "Read the targeted task before working and respect dependencies and blockers.",
    "Do not invent scope or silently change recorded decisions or out of scope.",
    "Record progress at the active cadence and preserve all user-authored data.",
    "Provide reproducible evidence before moving work to a terminal column.",
    "Use only commands listed as available in this document."
  ],
  complete: [
    "Task Markdown files are the only source of task truth. Do not create an index, cache, or parallel task state.",
    "Read the targeted task, its acceptance criteria, dependencies, blockers, decisions, and out of scope before changing anything.",
    "Do not invent scope, silently reverse a human decision, or turn deferred work into a completion blocker.",
    "Keep the task file faithful to real progress at the active tracking cadence, including discoveries and blockers.",
    "Preserve user-authored task data and make every migration or destructive action explicit.",
    "Before terminal status, satisfy acceptance criteria and record reproducible verification evidence and a useful completion report.",
    "Use only commands listed as available in this document. Never assume a Kandown command exists."
  ]
};
var TRACKING = {
  live: "Update the task checklist and reports after every meaningful step. Record blockers immediately.",
  balanced: "Update the task after each completed subtask, phase change, blocker, or important discovery.",
  economy: "Update the task at start, on blockers, at phase changes, and at completion."
};
function section(title2, body) {
  return `## ${title2}

${body.trim()}`;
}
function compileKandownWork(input) {
  const diagnostics = [];
  const roleNames = /* @__PURE__ */ new Map();
  for (const column of input.columns) {
    if (!roleNames.has(column.meta.role)) roleNames.set(column.meta.role, column.name);
  }
  const coreRoles = ["backlog", "active", "terminal"];
  for (const role of /* @__PURE__ */ new Set([...coreRoles, ...input.workflow.manifest.requiredRoles])) {
    if (!roleNames.has(role)) diagnostics.push({
      code: "missing_column_role",
      severity: "error",
      role,
      message: `${coreRoles.includes(role) ? "Kandown core" : "Workflow"} requires a column with role "${role}".`
    });
  }
  const compatibleSkills = (input.skills ?? []).filter((skill) => {
    if (skill.compatibleWorkflows?.length && !skill.compatibleWorkflows.includes(input.workflow.manifest.id)) {
      diagnostics.push({ code: "incompatible_skill", severity: "warning", message: `Skill "${skill.id}" is not compatible with workflow "${input.workflow.manifest.id}".` });
      return false;
    }
    const missing = (skill.requiredRoles ?? []).find((role) => !roleNames.has(role));
    if (missing) {
      diagnostics.push({ code: "missing_skill_role", severity: "error", role: missing, message: `Skill "${skill.id}" requires missing column role "${missing}".` });
      return false;
    }
    return true;
  });
  let protocol = input.workflow.protocol.content.replace(/\{\{trackingPolicy\}\}/g, TRACKING[input.trackingCadence]);
  protocol = protocol.replace(/\{\{column:([a-z]+)\}\}/g, (placeholder, role) => {
    const name = roleNames.get(role);
    if (name) return name;
    diagnostics.push({ code: "unresolved_placeholder", severity: "error", role, message: `Cannot resolve ${placeholder}.` });
    return `[missing column role: ${role}]`;
  });
  const columnLines = input.columns.map(
    ({ name, meta: meta2 }) => `- **${name}** (${meta2.role})${meta2.instructions ? `: ${meta2.instructions}` : ""}`
  );
  const commandLines = input.availableCommands.map((command) => `- \`${command}\``);
  const layers = [
    section("Kandown Core", CORE[input.detailMode].map((rule) => `- ${rule}`).join("\n")),
    section("Project Columns and Available Commands", `${columnLines.join("\n")}

Available commands:
${commandLines.join("\n") || "- None declared"}`)
  ];
  if (input.extensions?.length) layers.push(section("Active Extensions", input.extensions.map((item) => `- **${item.name}** (\`${item.id}\`): ${item.summary}`).join("\n")));
  layers.push(section(`Workflow: ${input.workflow.manifest.name}`, protocol));
  layers.push(section(`Tracking Policy: ${input.trackingCadence}`, TRACKING[input.trackingCadence]));
  if (compatibleSkills.length) layers.push(section("Active Skills", compatibleSkills.map((skill) => `### ${skill.name}

${skill.content.trim()}`).join("\n\n")));
  if (input.globalInstructions?.trim()) layers.push(section("Global Instructions", input.globalInstructions));
  if (input.projectInstructions?.trim()) layers.push(section("Project Instructions", input.projectInstructions));
  layers.push(section(input.context.kind === "task" ? "Target Task Context" : "Current Board Digest", input.context.markdown));
  const markdown = `# Kandown Work

${layers.join("\n\n---\n\n")}
`;
  return { markdown, diagnostics, stats: kandownWorkStats(markdown) };
}

// src/cli/lib/kandown-work.ts
init_workflows();
init_config2();
init_board_reader();
init_updater();
init_agent_migration();
init_dependencies();

// src/cli/lib/skills.ts
init_workflows();
init_updater();
import { existsSync as existsSync14, readFileSync as readFileSync14, readdirSync as readdirSync7, statSync as statSync6 } from "fs";
import { homedir as homedir7 } from "os";
import { join as join15 } from "path";
var APPLY_SKILL_DIRECTIVE = "Apply this skill to the context above now.";
var INTERACTIVE_SKILL_DIRECTIVE = "Follow this skill's process: produce only what its first step asks for (the numbered questions), then stop and wait for the user's answers.";
function readSourceFiles(directory, prefix = "") {
  const files = {};
  for (const name of readdirSync7(directory)) {
    const absolute = join15(directory, name);
    const relative4 = prefix ? `${prefix}/${name}` : name;
    if (statSync6(absolute).isDirectory()) Object.assign(files, readSourceFiles(absolute, relative4));
    else files[relative4] = readFileSync14(absolute, "utf8");
  }
  return files;
}
function packageListing(directory, source) {
  const fallbackId = directory.split("/").at(-1) ?? "invalid-skill";
  const result = loadWorkflowSkill(readSourceFiles(directory));
  if (!result.ok) return {
    id: fallbackId,
    name: fallbackId,
    version: "0.0.0",
    description: "Invalid skill package",
    source,
    content: "",
    valid: false,
    errors: result.errors.map((error) => `${error.path}: ${error.message}`)
  };
  return { ...result.value, source, valid: true, errors: [] };
}
function listWorkflowSkills(kandownDir) {
  const found = /* @__PURE__ */ new Map();
  for (const location of [
    { directory: join15(PKG_ROOT, "templates", "skills"), source: "built-in" },
    { directory: join15(homedir7(), ".kandown", "skills"), source: "global" },
    { directory: join15(kandownDir, "skills"), source: "project" }
  ]) {
    if (!existsSync14(location.directory)) continue;
    for (const name of readdirSync7(location.directory).sort()) {
      const absolute = join15(location.directory, name);
      if (statSync6(absolute).isDirectory() && existsSync14(join15(absolute, "manifest.json"))) {
        const listing = packageListing(absolute, location.source);
        found.set(listing.id, listing);
      } else if (statSync6(absolute).isFile() && /^[a-z0-9-]+\.md$/.test(name)) {
        const id = name.slice(0, -3);
        found.set(id, {
          id,
          name: id,
          version: "0.0.0",
          description: "Legacy Markdown skill",
          source: location.source,
          content: readFileSync14(absolute, "utf8"),
          valid: true,
          errors: []
        });
      }
    }
  }
  return [...found.values()].sort((a, b) => a.id.localeCompare(b.id));
}
function loadConfiguredWorkflowSkills(kandownDir, ids) {
  const installed = new Map(listWorkflowSkills(kandownDir).map((item) => [item.id, item]));
  const skills = [];
  const diagnostics = [];
  for (const id of ids) {
    const item = installed.get(id);
    if (!item) {
      diagnostics.push({ code: "missing_skill", severity: "warning", message: `Configured skill "${id}" is not installed.` });
      continue;
    }
    if (!item.valid) {
      diagnostics.push({ code: "invalid_skill", severity: "error", message: `Skill "${id}" is invalid: ${item.errors.join("; ")}` });
      continue;
    }
    skills.push({
      id: item.id,
      name: item.name,
      content: item.content,
      ...item.compatibleWorkflows ? { compatibleWorkflows: item.compatibleWorkflows } : {},
      ...item.requiredRoles ? { requiredRoles: item.requiredRoles } : {}
    });
  }
  return { skills, diagnostics };
}
function findSessionSkill(kandownDir, skillId, configuredIds) {
  const listing = listWorkflowSkills(kandownDir).find((item) => item.id === skillId);
  if (!listing || !listing.valid) return void 0;
  return listing.source === "built-in" || configuredIds.includes(skillId) ? listing : void 0;
}
function buildSkillSessionPrompt(compiled, skill) {
  const directive = skill.chat?.interactive ? INTERACTIVE_SKILL_DIRECTIVE : APPLY_SKILL_DIRECTIVE;
  return `${compiled}

---

# Skill: ${skill.id}

${skill.content.trim()}

${directive}`;
}

// src/cli/commands/reslug.ts
init_cli_shared();
init_board_reader();
init_parser();
init_task_filename();
import { existsSync as existsSync15, renameSync as renameSync6, readFileSync as readFileSync15 } from "fs";
import { join as join16, basename as basename6, dirname as dirname5 } from "path";
import { spawnSync } from "child_process";
function isTrackedByGit2(path) {
  const res = spawnSync("git", ["ls-files", "--error-unmatch", "--", basename6(path)], {
    cwd: dirname5(path),
    encoding: "utf8",
    stdio: ["ignore", "ignore", "ignore"]
  });
  return res.status === 0;
}
function renameFile(from, to, useGit) {
  if (useGit && isTrackedByGit2(from)) {
    const res = spawnSync("git", ["mv", "--", basename6(from), basename6(to)], {
      cwd: dirname5(from),
      encoding: "utf8",
      stdio: ["ignore", "ignore", "pipe"]
    });
    if (res.status === 0) return "git";
  }
  renameSync6(from, to);
  return "fs";
}
function planFor(directory, filename) {
  const id = taskIdFromFilename(filename);
  if (!id) return null;
  let frontmatter = null;
  try {
    frontmatter = parseTaskFile(readFileSync15(join16(directory, filename), "utf8")).frontmatter;
  } catch {
    return null;
  }
  const others = listTaskFilenames(directory).filter((f) => f !== filename);
  const target = buildTaskFilename(id, frontmatter.title, frontmatter.category, others);
  if (target === filename) return null;
  return { id, directory, from: filename, to: target };
}
function cmdReslug(rawArgs) {
  const { kandownDir } = ensureKandownDir(rawArgs);
  const args = taskParseArgs(rawArgs);
  const all = args.flags.all === true;
  const dryRun = args.flags["dry-run"] === true || args.flags.n === true;
  const force = args.flags.force === true;
  const useGit = args.flags["no-git"] !== true;
  const id = args.positional[0];
  if (!id && !all) {
    err("Usage: kandown reslug <task-id> | kandown reslug --all [--dry-run] [--no-git]");
    info("Renames tasks/t232.md to tasks/t232_remove_dead_code.md. The id never changes.");
    process.exit(1);
  }
  const tasksDir = getTasksDir(kandownDir);
  const archiveDir = join16(tasksDir, "archive");
  const plans = [];
  if (all) {
    for (const directory of [tasksDir, archiveDir]) {
      for (const filename of listTaskFilenames(directory).sort()) {
        if (!force && hasDescriptiveSlug(filename)) continue;
        const plan = planFor(directory, filename);
        if (plan) plans.push(plan);
      }
    }
  } else {
    const path = findTaskPath(kandownDir, id);
    if (!path) {
      err(`Task not found: ${id}`);
      process.exit(1);
    }
    const plan = planFor(dirname5(path), basename6(path));
    if (!plan) {
      info(`${id} already has the right filename: ${basename6(path)}`);
      return;
    }
    plans.push(plan);
  }
  if (plans.length === 0) {
    info(all ? "Every task filename is already descriptive." : "Nothing to rename.");
    return;
  }
  for (const plan of plans) {
    const label = plan.directory === archiveDir ? `${c.dim}archive/${c.reset}` : "";
    log(`  ${label}${plan.from} ${c.dim}\u2192${c.reset} ${c.bold}${plan.to}${c.reset}`);
  }
  if (dryRun) {
    info(`Dry run: ${plans.length} file${plans.length === 1 ? "" : "s"} would be renamed, nothing was touched.`);
    return;
  }
  let renamed = 0;
  let viaGit = 0;
  for (const plan of plans) {
    const from = join16(plan.directory, plan.from);
    const to = join16(plan.directory, plan.to);
    if (existsSync15(to)) {
      err(`Skipped ${plan.id}: ${plan.to} already exists`);
      continue;
    }
    try {
      if (renameFile(from, to, useGit) === "git") viaGit += 1;
      renamed += 1;
    } catch (error) {
      err(`Failed to rename ${plan.from}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  success(`Renamed ${renamed} task file${renamed === 1 ? "" : "s"}${viaGit ? ` (${viaGit} via git mv)` : ""}`);
  if (renamed) {
    info("Task ids are unchanged, so dependencies, links and branch names still resolve.");
  }
}
function countBareTaskFilenames(kandownDir) {
  const tasksDir = getTasksDir(kandownDir);
  let bare = 0;
  for (const directory of [tasksDir, join16(tasksDir, "archive")]) {
    for (const filename of listTaskFilenames(directory)) {
      if (hasDescriptiveSlug(filename)) continue;
      if (planFor(directory, filename)) bare += 1;
    }
  }
  return bare;
}

// src/cli/lib/kandown-work.ts
var AVAILABLE_COMMANDS = [
  "kandown work [task-id]",
  "kandown list [--json]",
  "kandown show <id>",
  "kandown create <title>",
  "kandown move <id> <status>",
  "kandown assign <id> [agent]",
  "kandown commit",
  "kandown reslug <id>|--all [--dry-run]"
];
function readSourceFiles2(directory, prefix = "") {
  const files = {};
  for (const name of readdirSync8(directory)) {
    const absolute = join17(directory, name);
    const relative4 = prefix ? `${prefix}/${name}` : name;
    if (statSync7(absolute).isDirectory()) Object.assign(files, readSourceFiles2(absolute, relative4));
    else files[relative4] = readFileSync16(absolute, "utf8");
  }
  return files;
}
function loadSelectedWorkflow(kandownDir, id) {
  const candidates = [join17(kandownDir, "workflows", id), join17(PKG_ROOT, "templates", "workflows", id)];
  const directory = candidates.find((candidate) => existsSync16(join17(candidate, "manifest.json")));
  if (!directory) throw new Error(`Selected workflow "${id}" is not installed.`);
  const result = loadWorkflowPackage(readSourceFiles2(directory));
  if (!result.ok) throw new Error(`Workflow "${id}" is invalid: ${result.errors.map((error) => error.message).join("; ")}`);
  return result.value;
}
function readOptional(path) {
  if (!existsSync16(path)) return void 0;
  try {
    return readFileSync16(path, "utf8");
  } catch {
    return void 0;
  }
}
function loadExtensionGuidance(kandownDir, config) {
  const projectRoot = getProjectRoot(kandownDir);
  const enabled = loadEnabled(projectRoot);
  const trusted = loadProjectTrust(projectRoot);
  const failed = loadFailureState(projectRoot);
  return discoverExtensions(projectRoot).flatMap((item) => {
    if (!item.manifestResult.ok) return [];
    const manifest = item.manifestResult.manifest;
    if (!manifest.agent?.summary || isRestricted(config) && !enabled.has(manifest.id)) return [];
    if (item.source === "project" && !trusted.has(manifest.id)) return [];
    if ((failed.get(manifest.id)?.failures ?? 0) >= 3) return [];
    return [{ id: manifest.id, name: manifest.name, summary: manifest.agent.summary }];
  });
}
function boardDigest(kandownDir, config) {
  const board = readBoard(kandownDir);
  const total = board.columns.reduce((sum, column) => sum + column.tasks.length, 0);
  const tasks = listTaskIds(kandownDir).map((id) => readTask(kandownDir, id));
  const dependencyStatus = resolveDependencyStatus(tasks, config);
  const detail = config.agent.workOutput.boardDigest;
  const lines = [`Tasks total: ${total}`];
  for (const column of board.columns) {
    const header = detail.showColumnCounts ? `- **${column.name}** (${column.tasks.length})` : `- **${column.name}**`;
    if (!detail.showTasks || column.tasks.length === 0) {
      lines.push(`${header}: ${column.tasks.length ? "tasks hidden" : "empty"}`);
      continue;
    }
    const rendered = column.tasks.slice(0, 12).map((task) => {
      const parsed = tasks.find((item) => item.frontmatter.id === task.id);
      const resolution = dependencyStatus.get(task.id);
      const blocked = parsed ? unresolvedDependencyIds(parsed, dependencyStatus) : [];
      return [
        `${task.id} ${task.title}`,
        detail.showPriority && parsed?.frontmatter.priority ? `[${parsed.frontmatter.priority}]` : "",
        detail.showAssignee && parsed?.frontmatter.assignee ? `@${parsed.frontmatter.assignee}` : "",
        detail.showBlockedBy && blocked.length ? `(blocked by ${blocked.join(", ")})` : ""
      ].filter(Boolean).join(" ");
    });
    lines.push(`${header}: ${rendered.join(", ")}${column.tasks.length > 12 ? `, and ${column.tasks.length - 12} more` : ""}`);
  }
  if (detail.showNextActionable) {
    const terminal = terminalStatus(config).toLocaleLowerCase();
    const priority = (task) => Number.parseInt(String(task.frontmatter.priority ?? "P9").slice(1), 10) || 9;
    const next = tasks.filter((task) => String(task.frontmatter.status ?? "").toLocaleLowerCase() !== terminal && unresolvedDependencyIds(task, dependencyStatus).length === 0).sort((a, b) => {
      const aColumn = config.board.columns.indexOf(String(a.frontmatter.status ?? ""));
      const bColumn = config.board.columns.indexOf(String(b.frontmatter.status ?? ""));
      return bColumn - aColumn || priority(a) - priority(b) || String(a.frontmatter.id).localeCompare(String(b.frontmatter.id), void 0, { numeric: true });
    })[0];
    lines.push(`
Next actionable: ${next ? `${next.frontmatter.id} ${next.frontmatter.title}` : "none"}`);
  }
  const bare = countBareTaskFilenames(kandownDir);
  if (bare > 0) {
    lines.push(`
Filenames: ${bare} task file${bare === 1 ? " is" : "s are"} still named after the id alone (\`t232.md\`). Descriptive names (\`t232_remove_dead_code.md\`) make git diffs and file lists readable, and the task id does not change. Offer the user \`kandown reslug --all --dry-run\` to preview it, then \`kandown reslug --all\`. Do not rename anything without being asked.`);
  }
  return lines.join("\n");
}
function compileProjectKandownWork(kandownDir, taskId) {
  for (const event of migrateAgentInstructions(kandownDir)) {
    const output = event.severity === "warning" ? console.warn : console.error;
    output(`[kandown] ${event.message}`);
  }
  ensureAgentBootstrap(getProjectRoot(kandownDir));
  const config = loadConfig(kandownDir);
  const workflow = loadSelectedWorkflow(kandownDir, config.workflow.active);
  const columns = config.board.columns.map((name) => ({
    name,
    meta: config.board.columnMeta[name] ?? { role: "custom" }
  }));
  const context = taskId ? { kind: "task", markdown: (() => {
    const task = readTask(kandownDir, taskId);
    return `**${task.frontmatter.id} ${task.frontmatter.title}**

Status: ${task.frontmatter.status}
Priority: ${task.frontmatter.priority ?? "unset"}
Dependencies: ${task.frontmatter.depends_on?.join(", ") || "none"}

${task.body.trim()}`;
  })() } : { kind: "board", markdown: boardDigest(kandownDir, config) };
  const configuredSkills = loadConfiguredWorkflowSkills(kandownDir, config.workflow.skills);
  const compiled = compileKandownWork({
    detailMode: config.agent.workOutput.detailMode,
    trackingCadence: config.workflow.trackingCadence,
    columns,
    availableCommands: AVAILABLE_COMMANDS,
    workflow,
    extensions: loadExtensionGuidance(kandownDir, config),
    skills: configuredSkills.skills,
    globalInstructions: readOptional(join17(homedir8(), ".kandown", "kandown_work.md")),
    projectInstructions: readOptional(join17(kandownDir, "kandown_work.md")),
    context
  });
  return { ...compiled, diagnostics: [...configuredSkills.diagnostics, ...compiled.diagnostics] };
}

// src/cli/commands/project.ts
init_init();

// src/cli/lib/home-workspace.ts
import { existsSync as existsSync17 } from "fs";
import { join as join18 } from "path";
import { homedir as homedir9 } from "os";
var HOME_WORKSPACE_MARKERS = ["package.json", "pnpm-workspace.yaml", "node_modules"];
function detectHomeWorkspace(home = homedir9()) {
  const markers = HOME_WORKSPACE_MARKERS.map((f) => join18(home, f)).filter(existsSync17);
  return markers.length >= 2 ? markers : [];
}

// src/cli/commands/project.ts
init_cli_shared();
function cmdInit(rawArgs) {
  const args = parseArgs(rawArgs);
  const kandownDir = resolve7(process.cwd(), args.path);
  const created = doInit(kandownDir);
  if (!created) {
    err("Failed to initialize Kandown.");
    process.exit(1);
  }
  success(`Kandown initialized at ${kandownDir}`);
}
async function cmdUpdate(rawArgs) {
  const current = getCurrentVersion();
  log(`${c.bold}kandown update${c.reset} ${c.dim}\u2014 v${current}${c.reset}`);
  const latest = await new Promise((resolve18) => {
    const child = spawn6("npm", ["view", "kandown", "version"], {
      timeout: 6e3,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env },
      detached: false
    });
    let stdout = "";
    child.stdout.on("data", (d) => {
      stdout += d;
    });
    child.stderr.on("data", () => {
    });
    child.on("error", () => resolve18(null));
    child.on("close", (code) => {
      if (code !== 0) return resolve18(null);
      const v = stdout.trim().replace(/^"|"$/g, "");
      resolve18(v || null);
    });
  });
  if (latest && semverGt(latest, current) > 0) {
    info(`Updating kandown package v${current} \u2192 v${latest}\u2026`);
    const updateOk = await performGlobalPackageUpdate(`kandown@${latest}`);
    if (updateOk) {
      success(`Successfully upgraded kandown to v${latest}`);
    } else {
      err(`Global CLI update failed \u2014 try: pnpm add -g kandown@latest or npm install -g kandown@latest`);
    }
  } else {
    info(`kandown CLI is already up to date (v${current}).`);
  }
  const args = parseArgs(rawArgs);
  const cwd = process.cwd();
  const kandownDir = resolve7(cwd, args.path);
  const htmlDest = join19(kandownDir, "kandown.html");
  if (existsSync18(htmlDest)) {
    const htmlSrc = resolve7(PKG_ROOT, "dist", "index.html");
    if (existsSync18(htmlSrc)) {
      copyFileSync2(htmlSrc, htmlDest);
      success(`Refreshed ${args.path}/kandown.html`);
    }
  }
}
async function cmdDoctor(rawArgs) {
  const { kandownDir } = ensureKandownDir(rawArgs);
  const currentVersion = getCurrentVersion();
  log(`${c.bold}kandown doctor${c.reset} ${c.dim}\u2014 environment & board diagnostic${c.reset}
`);
  log(`  CLI Version: ${currentVersion}`);
  const configPath = join19(kandownDir, "kandown.json");
  if (existsSync18(configPath)) {
    try {
      JSON.parse(readFileSync17(configPath, "utf8"));
      success("kandown.json valid");
    } catch (e) {
      err(`kandown.json invalid: ${e.message}`);
    }
  } else {
    err("Missing kandown.json");
  }
  const daemonStatus = await getDaemonStatus(kandownDir);
  if (daemonStatus.running && daemonStatus.metadata) {
    success(`Daemon running on port ${daemonStatus.metadata.port} (PID ${daemonStatus.metadata.pid})`);
  } else {
    info("Daemon not running");
  }
  const taskIds = listTaskIds(kandownDir);
  success(`Tasks: ${taskIds.length} active task files`);
  reportHomeWorkspace();
  log(`
${c.green}\u2713 Everything looks good!${c.reset}
`);
}
function reportHomeWorkspace(home = homedir10()) {
  const markers = detectHomeWorkspace(home);
  if (markers.length === 0) return;
  log(`
${c.yellow}\u26A0 pnpm workspace detected in your home directory${c.reset}`);
  info(`Found ${markers.map((m) => join19("~", m.slice(home.length + 1))).join(", ")} at ${home}`);
  err("This makes pnpm treat ~/ as the workspace root for every project below it \u2014 `pnpm dev` can hang and installs may target the wrong store.");
  info("Fix: remove these files/folders from your home (back them up first), or declare a pnpm-workspace.yaml inside each project.");
}
async function cmdWork(rawArgs) {
  const { kandownDir } = ensureKandownDir(rawArgs);
  const taskId = parseArgs(rawArgs).positional[0];
  const compiled = compileProjectKandownWork(kandownDir, taskId);
  for (const diagnostic of compiled.diagnostics) console.error(`[kandown] ${diagnostic.severity}: ${diagnostic.message}`);
  console.error(`[kandown] ~${compiled.stats.estimatedTokens.toLocaleString("en-US")} tokens (${compiled.stats.words.toLocaleString("en-US")} words, estimate varies by model).`);
  process.stdout.write(compiled.markdown);
}

// src/cli/commands/tasks.ts
init_board_reader();
import { existsSync as existsSync19, readFileSync as readFileSync18, mkdirSync as mkdirSync9 } from "fs";
import { join as join20, resolve as resolve8 } from "path";
import { spawnSync as spawnSync2 } from "child_process";
init_config2();

// src/cli/lib/agents.ts
init_agents_config();
import { execFileSync as execFileSync2 } from "child_process";
function combinedPrompt(opts) {
  return `${opts.systemPrompt}

---

${opts.taskPrompt}`;
}
var AGENTS = [
  {
    id: "claude",
    name: "Claude Code",
    bin: "claude",
    description: "Anthropic Claude (interactive session)",
    interactive: true,
    aliases: ["claude", "claudecode", "anthropic", "claudeai"],
    buildCommand: (opts) => ["claude", combinedPrompt(opts)]
  },
  {
    id: "codex",
    name: "OpenAI Codex",
    bin: "codex",
    description: "OpenAI Codex CLI",
    interactive: true,
    aliases: ["codex", "openaicodex"],
    buildCommand: (opts) => ["codex", combinedPrompt(opts)]
  },
  {
    id: "gemini",
    name: "Gemini CLI",
    bin: "gemini",
    description: "Google Gemini CLI",
    interactive: true,
    aliases: ["gemini", "geminicli", "googlegemini"],
    buildCommand: (opts) => {
      return ["gemini", "--prompt-interactive", combinedPrompt(opts)];
    }
  },
  {
    id: "goose",
    name: "Goose",
    bin: "goose",
    description: "Block open-source AI agent",
    interactive: false,
    aliases: ["goose", "blockgoose"],
    buildCommand: (opts) => ["goose", "run", "--text", combinedPrompt(opts)]
  },
  {
    id: "aider",
    name: "Aider",
    bin: "aider",
    description: "Git-aware AI pair programmer",
    interactive: true,
    aliases: ["aider"],
    buildCommand: (opts) => ["aider", "--message", combinedPrompt(opts)]
  },
  {
    id: "opencode",
    name: "OpenCode",
    bin: "opencode",
    description: "SST AI coding TUI",
    interactive: true,
    aliases: ["opencode", "sstopencode"],
    buildCommand: (opts) => {
      return ["opencode", "--prompt", combinedPrompt(opts)];
    }
  },
  {
    id: "cursor",
    name: "Cursor",
    bin: "cursor",
    description: "Cursor IDE (opens project; paste prompt)",
    interactive: true,
    aliases: ["cursor"],
    // 📖 Cursor is an IDE, not a prompt-taking CLI: there is no documented flag
    // to inject a task prompt, so we open the project root and rely on the
    // KANDOWN_CONTEXT_FILE env var (set by the launcher) + the prompt printed
    // to the terminal for the user to paste into Cursor's agent panel.
    buildCommand: (opts) => ["cursor", getProjectCwd(opts.kandownDir)]
  },
  {
    id: "pi",
    name: "Pi",
    bin: "pi",
    description: "Earendil Works pi coding agent",
    interactive: true,
    aliases: ["pi", "piearendil", "picodingagent"],
    buildCommand: (opts) => ["pi", combinedPrompt(opts)]
  },
  // 📖 Wide-compat push (mode-chasse / exa) — every entry here must also
  // exist in src/lib/agent-aliases.ts (alias table) and src/components/
  // agentIcons.tsx (brand glyph / kind). The `which <bin>` check happens
  // implicitly via isAgentInstalled — entries that aren't on PATH simply
  // don't show in the picker.
  {
    id: "crush",
    name: "Crush",
    bin: "crush",
    description: "Charmbracelet Crush (Glamourous agentic TUI)",
    interactive: true,
    aliases: ["crush", "charmbraceletcrush"],
    buildCommand: (opts) => ["crush", combinedPrompt(opts)]
  },
  {
    id: "openclaw",
    name: "OpenClaw",
    bin: "openclaw",
    description: "OpenClaw Foundation personal AI assistant",
    interactive: true,
    aliases: ["openclaw", "openclawfoundation", "claw"],
    buildCommand: (opts) => ["openclaw", combinedPrompt(opts)]
  },
  {
    id: "kimi",
    name: "Kimi Code CLI",
    bin: "kimi",
    description: "Moonshot Kimi Code CLI (terminal coding agent)",
    interactive: true,
    aliases: ["kimi", "moonshot", "moonshotai", "kimicode"],
    buildCommand: (opts) => ["kimi", combinedPrompt(opts)]
  },
  {
    id: "qwen",
    name: "Qwen Code",
    bin: "qwen",
    description: "Alibaba Qwen3-Coder CLI (QwenLM/qwen-code)",
    interactive: true,
    aliases: ["qwen", "qwencode", "qwenlm", "alibabaqwen"],
    buildCommand: (opts) => ["qwen", combinedPrompt(opts)]
  },
  {
    id: "vibe",
    name: "Mistral Vibe",
    bin: "vibe",
    description: "Mistral Vibe CLI (Devstral-powered)",
    interactive: true,
    aliases: ["vibe", "mistralvibe"],
    buildCommand: (opts) => ["vibe", combinedPrompt(opts)]
  },
  {
    id: "grok",
    name: "Grok Build",
    bin: "grok",
    description: "xAI Grok Build (terminal coding agent, pow. by Grok 4.5)",
    interactive: true,
    aliases: ["grok", "grokbuild", "xaigrok", "xai"],
    buildCommand: (opts) => ["grok", combinedPrompt(opts)]
  },
  {
    id: "openhands",
    name: "OpenHands",
    bin: "openhands",
    description: "OpenHands CLI (Python; multi-agent)",
    interactive: true,
    aliases: ["openhands", "openhandscli", "openhand"],
    buildCommand: (opts) => ["openhands", combinedPrompt(opts)]
  },
  {
    id: "pplx",
    name: "Perplexity CLI",
    bin: "pplx",
    description: "Perplexity pplx CLI (search + agent capabilities)",
    interactive: true,
    aliases: ["pplx", "pplxcli", "perplexitycli", "perplexity"],
    buildCommand: (opts) => ["pplx", combinedPrompt(opts)]
  },
  // 📖 Second compatibility wave. Same contract as the block above: an entry
  // here needs a matching alias in src/lib/agent-aliases.ts so the web view can
  // render the `assignee:` the CLI writes. Each buildCommand below mirrors the
  // flag the tool actually documents for "start a session on this prompt" —
  // several of these CLIs only expose a one-shot mode, and those are marked
  // `interactive: false` rather than being forced into a fake TUI launch.
  {
    id: "copilot",
    name: "GitHub Copilot CLI",
    bin: "copilot",
    description: "GitHub Copilot CLI (interactive session)",
    interactive: true,
    aliases: ["copilot", "githubcopilot", "ghcopilot"],
    // 📖 `-p/--prompt` exits after the answer; `-i/--interactive <prompt>` runs
    // the prompt and *keeps* the session, which is what a task launch wants.
    buildCommand: (opts) => ["copilot", "--interactive", combinedPrompt(opts)]
  },
  {
    id: "amp",
    name: "Amp",
    bin: "amp",
    description: "Sourcegraph Amp (execute mode)",
    interactive: false,
    aliases: ["amp", "sourcegraphamp", "ampcode"],
    // 📖 Amp's only prompt-taking entry point is execute mode: it runs the
    // prompt once and closes the session, hence interactive: false.
    buildCommand: (opts) => ["amp", "-x", combinedPrompt(opts)]
  },
  {
    id: "droid",
    name: "Factory Droid",
    bin: "droid",
    description: "Factory AI droid (headless exec)",
    interactive: false,
    aliases: ["droid", "factory", "factoryai", "factorydroid"],
    // 📖 `droid exec` is the scriptable, non-interactive entry point.
    buildCommand: (opts) => ["droid", "exec", combinedPrompt(opts)]
  },
  {
    id: "auggie",
    name: "Auggie",
    bin: "auggie",
    description: "Augment Code CLI",
    interactive: true,
    aliases: ["auggie", "augment", "augmentcode"],
    buildCommand: (opts) => ["auggie", combinedPrompt(opts)]
  },
  {
    id: "amazonq",
    name: "Amazon Q Developer",
    bin: "q",
    description: "Amazon Q Developer CLI (q chat)",
    interactive: true,
    aliases: ["q", "amazonq", "awsq", "qdeveloper"],
    buildCommand: (opts) => ["q", "chat", combinedPrompt(opts)]
  },
  {
    id: "cline",
    name: "Cline",
    bin: "cline",
    description: "Cline CLI (task mode)",
    interactive: false,
    aliases: ["cline", "clinedev", "claudedev"],
    buildCommand: (opts) => ["cline", "task", combinedPrompt(opts)]
  },
  {
    id: "agy",
    name: "Agy",
    bin: "agy",
    description: "Agy coding agent",
    interactive: true,
    aliases: ["agy"],
    // 📖 Same shape as Gemini: `--prompt-interactive` runs the prompt then
    // hands the session back to the user. `--print` would be headless.
    buildCommand: (opts) => ["agy", "--prompt-interactive", combinedPrompt(opts)]
  }
];
function getProjectCwd(kandownDir) {
  const m = kandownDir.replace(/\/(\.kandown|kandown)$/, "");
  return m && m !== kandownDir ? m : process.cwd();
}
var binPathCache = /* @__PURE__ */ new Map();
function detectCatalogJSON(kandownDir) {
  const catalog = loadCatalog(kandownDir);
  const preferred = kandownDir ? loadAgentsConfig(kandownDir).preferred : void 0;
  return {
    ...preferred ? { preferred } : {},
    agents: catalog.map((a) => {
      const binPath = resolveBinPath(a.bin);
      return {
        id: a.id,
        name: a.name,
        bin: a.bin,
        installed: binPath !== null,
        binPath,
        interactive: a.interactive,
        description: a.description,
        aliases: a.aliases ?? [],
        ...preferred === a.id ? { preferred: true } : {}
      };
    })
  };
}
function resolveBinPath(bin) {
  const cached2 = binPathCache.get(bin);
  if (cached2 !== void 0) return cached2;
  let resolved = null;
  try {
    const out = execFileSync2("which", [bin], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const first = out.split("\n").map((l) => l.trim()).find(Boolean);
    resolved = first && first.startsWith("/") ? first : null;
  } catch {
    resolved = null;
  }
  binPathCache.set(bin, resolved);
  return resolved;
}
function isAgentInstalled(bin) {
  return resolveBinPath(bin) !== null;
}
function warmupDetection(catalog) {
  for (const agent of catalog) resolveBinPath(agent.bin);
}
function loadCatalog(kandownDir) {
  const builtins = AGENTS;
  if (!kandownDir) return builtins.map(cloneDef);
  const cfg = loadAgentsConfig(kandownDir);
  const byId = /* @__PURE__ */ new Map();
  for (const b of builtins) byId.set(b.id, cloneDef(b));
  const custom = [];
  for (const entry of cfg.agents) {
    const existing = byId.get(entry.id);
    if (existing) {
      existing.name = entry.name ?? existing.name;
      existing.bin = entry.bin ?? existing.bin;
      existing.description = entry.description ?? existing.description;
      if (typeof entry.interactive === "boolean") existing.interactive = entry.interactive;
      if (entry.aliases) existing.aliases = entry.aliases;
      if (entry.extraArgs) existing.extraArgs = entry.extraArgs;
    } else {
      custom.push(catalogEntryToDef(entry));
    }
  }
  return [...builtins.map((b) => byId.get(b.id)), ...custom];
}
function cloneDef(d) {
  const { buildCommand, ...rest } = d;
  const copy = { ...rest, interactive: d.interactive };
  if (buildCommand) copy.buildCommand = buildCommand;
  if (d.aliases) copy.aliases = [...d.aliases];
  if (d.extraArgs) copy.extraArgs = [...d.extraArgs];
  return copy;
}
function catalogEntryToDef(entry) {
  return {
    id: entry.id,
    name: entry.name,
    bin: entry.bin,
    interactive: entry.interactive ?? true,
    description: entry.description ?? `${entry.name} (custom)`,
    ...entry.aliases ? { aliases: [...entry.aliases] } : {},
    ...entry.extraArgs ? { extraArgs: [...entry.extraArgs] } : {},
    ...entry.launchMode ? { launchMode: entry.launchMode } : {},
    ...entry.promptFlag ? { promptFlag: entry.promptFlag } : {}
  };
}
function detectInstalledAgents(kandownDir) {
  const catalog = loadCatalog(kandownDir);
  const installed = [];
  for (const agent of catalog) {
    const binPath = resolveBinPath(agent.bin);
    if (binPath) installed.push({ ...agent, binPath });
  }
  return installed;
}
function getAgentById(id, kandownDir) {
  return loadCatalog(kandownDir).find((a) => a.id === id);
}
function normAlias(s) {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}
function resolveAgentEntry(assignee, kandownDir) {
  if (!assignee) return void 0;
  const norm = normAlias(assignee);
  if (!norm) return void 0;
  const catalog = loadCatalog(kandownDir);
  for (const agent of catalog) {
    if (normAlias(agent.id) === norm) return agent;
    if (agent.aliases?.some((a) => normAlias(a) === norm)) return agent;
  }
  return void 0;
}
function buildAgentCommand(agent, opts) {
  let base;
  if (agent.buildCommand) {
    base = agent.buildCommand(opts);
    base = [agent.bin, ...base.slice(1)];
  } else {
    base = genericCommand(agent, opts);
  }
  if (agent.extraArgs && agent.extraArgs.length > 0) {
    base = [...base, ...agent.extraArgs];
  }
  return base;
}
function genericCommand(agent, opts) {
  const prompt = combinedPrompt(opts);
  switch (agent.launchMode ?? "positional") {
    case "prompt-flag":
      return [agent.bin, agent.promptFlag ?? "--prompt", prompt];
    case "message-flag":
      return [agent.bin, agent.promptFlag ?? "--message", prompt];
    case "text-flag":
      return [agent.bin, agent.promptFlag ?? "--text", prompt];
    case "positional":
    default:
      return [agent.bin, prompt];
  }
}
function getCascadeConfig(kandownDir) {
  const cfg = loadAgentsConfig(kandownDir);
  const cascade = resolveCascade(cfg.cascade);
  return {
    unassignedBehavior: cascade.unassignedBehavior,
    sameSessionChain: cascade.sameSessionChain,
    ...typeof cfg.preferred === "string" ? { preferred: cfg.preferred } : {}
  };
}
function buildPrompt(agentDoc, taskContent, taskId, kandownDir, activeStatus, terminalStatus2, handoff, queue) {
  const handoffBlock = handoff && handoff.length > 0 ? [
    "## Context from upstream tasks (cascade handoff)",
    "",
    ...handoff.flatMap((h) => [
      `### ${h.taskId} \u2014 ${h.title}`,
      h.report?.trim() ? h.report.trim() : "_(no completion report written)_",
      ""
    ]),
    "Use the above as prior context. Do not redo work that is already done; build on it.",
    "",
    "---",
    ""
  ].join("\n") : "";
  const queueBlock = queue && queue.length > 0 ? [
    "## Your queue (same-session cascade)",
    "",
    `Work through these tasks strictly in order. For each one: set its status to "${activeStatus}", do the work, update the task file as you go, then set it to "${terminalStatus2}" with a completion report before starting the next.`,
    "",
    ...queue.map((q, i) => `${i + 1}. ${q.id} \u2014 ${q.title}`),
    "",
    `When the whole queue is in "${terminalStatus2}", stop.`,
    "",
    "---",
    ""
  ].join("\n") : "";
  const systemPrompt = agentDoc.trim();
  const taskPrompt = [
    queueBlock,
    handoffBlock,
    `## Your Task: ${taskId}`,
    "",
    taskContent.trim(),
    "",
    "---",
    "",
    `**Start working on task ${taskId} now.**`,
    "",
    `The kandown directory is at: \`${kandownDir}\``,
    "",
    "Before anything else:",
    `1. Set task ${taskId} frontmatter status to "${activeStatus}" (it may already be there, which is fine)`,
    "2. Work through each subtask, checking them off and adding reports as you go",
    `3. When done, write the completion report and set the task status to "${terminalStatus2}"`
  ].join("\n");
  return { systemPrompt, taskPrompt };
}

// src/cli/commands/tasks.ts
init_atomic_write();
init_parser();
init_serializer();
init_task_title_category();
init_task_meta();
init_done_date();
init_cli_shared();
function cmdList(rawArgs) {
  const { kandownDir } = ensureKandownDir(rawArgs);
  const defaultStatus = loadConfig(kandownDir).board.columns[0] || "Backlog";
  const args = taskParseArgs(rawArgs);
  const includeArchived = args.flags.archived === true;
  const statusFilter = stringFlag(args.flags, "status")?.toLowerCase() ?? null;
  const priorityFilter = stringFlag(args.flags, "priority")?.toUpperCase() ?? null;
  const assigneeFilter = stringFlag(args.flags, "assignee");
  const tagFilters = listFlag(args.flags, "tag").map((tag) => tag.toLowerCase());
  const rows = [];
  for (const id of listTaskIds(kandownDir)) {
    const task = readTask(kandownDir, id);
    const archived = isArchived(task);
    if (archived && !includeArchived) continue;
    const baseStatus = task.frontmatter.status || defaultStatus;
    rows.push({
      id,
      title: task.frontmatter.title || id,
      status: archived ? `${baseStatus} (archived)` : baseStatus,
      priority: task.frontmatter.priority || "",
      assignee: task.frontmatter.assignee || "",
      tags: Array.isArray(task.frontmatter.tags) ? task.frontmatter.tags : [],
      archived
    });
  }
  const filtered = rows.filter((row) => {
    if (statusFilter && row.status.toLowerCase() !== statusFilter) return false;
    if (priorityFilter && row.priority.toUpperCase() !== priorityFilter) return false;
    if (assigneeFilter && row.assignee !== assigneeFilter) return false;
    if (tagFilters.length > 0 && !tagFilters.every((tag) => row.tags.map((t) => t.toLowerCase()).includes(tag))) return false;
    return true;
  });
  if (args.flags.json === true) {
    process.stdout.write(JSON.stringify(filtered, null, 2) + "\n");
    return;
  }
  const byStatus = /* @__PURE__ */ new Map();
  for (const row of filtered) {
    const list = byStatus.get(row.status) ?? [];
    list.push(row);
    byStatus.set(row.status, list);
  }
  for (const [status, tasks] of byStatus) {
    log(`
${c.bold}${status}${c.reset} (${tasks.length})`);
    for (const task of tasks) {
      const pri = task.priority || "P2";
      const assignee = task.assignee ? ` @${task.assignee}` : "";
      log(`  ${c.cyan}${task.id}${c.reset} [${pri}] ${task.title}${assignee}`);
    }
  }
  log("");
}
function cmdShow(rawArgs) {
  const { kandownDir } = ensureKandownDir(rawArgs);
  const args = taskParseArgs(rawArgs);
  const id = args.positional[0];
  if (!id) {
    err("Usage: kandown show <task-id>");
    process.exit(1);
  }
  const path = findTaskPath2(kandownDir, id);
  if (!path) {
    err(`Task not found: ${id}`);
    process.exit(1);
  }
  process.stdout.write(readFileSync18(path, "utf8"));
}
function cmdCreate(rawArgs) {
  const { kandownDir } = ensureKandownDir(rawArgs);
  const args = taskParseArgs(rawArgs);
  const title2 = args.positional.join(" ").trim();
  if (!title2) {
    err('Usage: kandown create "title" [-p P1] [-a user] [-t tag] [--to status] [--id custom-id] [--json]');
    process.exit(1);
  }
  const { category, cleanTitle } = parseTaskTitle(title2);
  const storedTitle = category ? cleanTitle : title2;
  const id = stringFlag(args.flags, "id") ?? nextTaskId(kandownDir);
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
    err(`Invalid task id: ${id}`);
    process.exit(1);
  }
  if (findTaskPath2(kandownDir, id)) {
    err(`Task already exists: ${id}`);
    process.exit(1);
  }
  const config = loadConfig(kandownDir);
  const rawStatus = stringFlag(args.flags, "to", "status");
  const status = rawStatus ? resolveStatusArg(kandownDir, rawStatus) : config.board.columns[0] || "Backlog";
  if (!status) {
    err(`Unknown status: ${rawStatus}`);
    process.exit(1);
  }
  const fm = stampUpdated(withDoneDate({
    id,
    title: storedTitle,
    status,
    created: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)
  }, void 0, config));
  if (category) fm.category = category;
  const priority = stringFlag(args.flags, "priority")?.toUpperCase();
  const assignee = stringFlag(args.flags, "assignee");
  const tags = listFlag(args.flags, "tag");
  if (priority) fm.priority = priority;
  if (assignee) fm.assignee = assignee;
  if (tags.length > 0) fm.tags = tags;
  const tasksDir = getTasksDir(kandownDir);
  if (!existsSync19(tasksDir)) mkdirSync9(tasksDir, { recursive: true });
  const path = newTaskPath(kandownDir, id, storedTitle, category);
  atomicWriteFileSync(path, serializeTaskFile(fm, ""));
  process.stderr.write(`${c.green}\u2713${c.reset} Created ${c.bold}${id}${c.reset} \u2192 ${status}
`);
  process.stdout.write(args.flags.json === true ? JSON.stringify(fm, null, 2) + "\n" : `${id}
`);
}
async function cmdMove(rawArgs) {
  const { kandownDir } = ensureKandownDir(rawArgs);
  const args = taskParseArgs(rawArgs);
  const id = args.positional[0];
  const rawStatus = args.positional.slice(1).join(" ") || stringFlag(args.flags, "to", "status");
  if (!id || !rawStatus) {
    err("Usage: kandown move <task-id> <status>");
    process.exit(1);
  }
  if (rawStatus.toLowerCase() === "archived") {
    if (!archiveTaskInBoard(kandownDir, id)) {
      err(`Archive failed: ${id}`);
      process.exit(1);
    }
    success(`Archived ${id}`);
    return;
  }
  const status = resolveStatusArg(kandownDir, rawStatus);
  if (!status) {
    err(`Unknown status: ${rawStatus}`);
    process.exit(1);
  }
  const host = await loadExtensionHost(kandownDir);
  let fromStatus;
  try {
    fromStatus = readTask(kandownDir, id).frontmatter.status;
  } catch {
  }
  const gate = await runExtensionMoveGates(host, kandownDir, id, fromStatus, status, "cli");
  if (!gate.allowed) {
    err(`Cannot move ${id} to ${status}: ${gate.reason ?? "blocked by an extension"}`);
    process.exit(1);
  }
  const outcome = moveTaskToColumnDetailed(kandownDir, id, status);
  if (!outcome.ok) {
    err(outcome.message);
    process.exit(1);
  }
  try {
    const moved = readTask(kandownDir, id);
    const fm = moved.frontmatter;
    host.dispatchSync({ type: "task:afterMove", task: { id, frontmatter: fm, plugins: fm.plugins }, from: fromStatus, to: status });
  } catch {
  }
  success(`Moved ${id} \u2192 "${status}"`);
}
function cmdAssign(rawArgs) {
  const { kandownDir } = ensureKandownDir(rawArgs);
  const args = taskParseArgs(rawArgs);
  const [id, assignee] = args.positional;
  if (!id) {
    err("Usage: kandown assign <task-id> [assignee]");
    process.exit(1);
  }
  const task = readTaskFile(kandownDir, id);
  if (!task) {
    err(`Task not found: ${id}`);
    process.exit(1);
  }
  const frontmatter = { ...task.frontmatter, id };
  if (assignee) {
    const resolved = resolveAgentEntry(assignee, kandownDir);
    frontmatter.assignee = resolved ? resolved.id : assignee;
  } else {
    delete frontmatter.assignee;
  }
  atomicWriteFileSync(task.path, serializeTaskFile(stampUpdated(withDoneDate(frontmatter, frontmatter.status, loadConfig(kandownDir))), task.body));
  success(assignee ? `Assigned ${id} \u2192 ${frontmatter.assignee ?? assignee}` : `Unassigned ${id}`);
}
function cmdCommit(rawArgs) {
  ensureKandownDir(rawArgs);
  const args = taskParseArgs(rawArgs);
  const message = stringFlag(args.flags, "message") || "tasks: update kandown board";
  const add = spawnSync2("git", ["add", "tasks", ".kandown/kandown.json"], { stdio: "inherit" });
  if (add.status !== 0) process.exit(add.status ?? 1);
  const commit = spawnSync2("git", ["commit", "-m", message], { stdio: "inherit" });
  process.exit(commit.status ?? 1);
}
function cmdExport(rawArgs) {
  const { kandownDir } = ensureKandownDir(rawArgs);
  const board = readBoard(kandownDir);
  process.stdout.write(JSON.stringify(board, null, 2) + "\n");
}
function cmdProjects(rawArgs) {
  const { kandownDir } = ensureKandownDir(rawArgs);
  const metadataPath2 = join20(kandownDir, "daemon.json");
  if (!existsSync19(metadataPath2)) {
    info("No daemon metadata for this project.");
    return;
  }
  process.stdout.write(readFileSync18(metadataPath2, "utf8").trim() + "\n");
}
function cmdImport(rawArgs) {
  const { kandownDir } = ensureKandownDir(rawArgs);
  const args = taskParseArgs(rawArgs);
  const file = args.positional[0];
  if (!file) {
    err("Usage: kandown import <file.json> [--overwrite]");
    process.exit(1);
  }
  const importPath = resolve8(process.cwd(), file);
  if (!existsSync19(importPath)) {
    err(`Import file not found: ${file}`);
    process.exit(1);
  }
  let raw;
  try {
    raw = JSON.parse(readFileSync18(importPath, "utf8"));
  } catch (error) {
    err(`Import file must be JSON: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  const defaultStatus = loadConfig(kandownDir).board.columns[0] || "Backlog";
  const rows = [];
  if (Array.isArray(raw)) {
    rows.push(...raw.filter((value) => typeof value === "object" && value !== null));
  } else if (typeof raw === "object" && raw !== null && Array.isArray(raw.columns)) {
    for (const column of raw.columns) {
      if (typeof column !== "object" || column === null) continue;
      const col = column;
      if (!Array.isArray(col.tasks)) continue;
      for (const task of col.tasks) {
        if (typeof task === "object" && task !== null) rows.push({ ...task, status: String(col.name || defaultStatus) });
      }
    }
  }
  if (rows.length === 0) {
    err("No tasks found to import. Expected a list JSON array or kandown export object.");
    process.exit(1);
  }
  const tasksDir = getTasksDir(kandownDir);
  if (!existsSync19(tasksDir)) mkdirSync9(tasksDir, { recursive: true });
  let imported = 0;
  for (const row of rows) {
    const id = typeof row.id === "string" && /^[a-zA-Z0-9_-]+$/.test(row.id) ? row.id : nextTaskId(kandownDir);
    const title2 = typeof row.title === "string" && row.title ? row.title : id;
    const { category: rowCategory, cleanTitle: rowCleanTitle } = parseTaskTitle(title2);
    const storedTitle = rowCategory ? rowCleanTitle : title2;
    const existing = findTaskPath2(kandownDir, id);
    if (existing && args.flags.overwrite !== true) continue;
    const path = existing ?? newTaskPath(kandownDir, id, storedTitle, rowCategory);
    const fm = {
      id,
      title: storedTitle,
      status: typeof row.status === "string" && row.status ? row.status.replace(/ \(archived\)$/i, "") : defaultStatus
    };
    if (rowCategory) fm.category = rowCategory;
    if (typeof row.priority === "string") fm.priority = row.priority;
    if (typeof row.assignee === "string") fm.assignee = row.assignee;
    if (Array.isArray(row.tags)) fm.tags = row.tags.map(String);
    atomicWriteFileSync(path, serializeTaskFile(stampUpdated(fm), typeof row.body === "string" ? row.body : ""));
    imported++;
  }
  success(`Imported ${imported} task${imported === 1 ? "" : "s"}`);
}

// src/cli/commands/undo.ts
init_cli_shared();
init_board_reader();

// src/cli/lib/undo.ts
import { existsSync as existsSync20, readFileSync as readFileSync19 } from "fs";
import { join as join21 } from "path";
function isStringOrNull(value) {
  return typeof value === "string" || value === null;
}
function isUndoRecord(value) {
  if (typeof value !== "object" || value === null) return false;
  const record = value;
  const { type, taskId, path, previousContent, newContent, timestamp: timestamp2 } = record;
  if (type !== "move" && type !== "create" && type !== "delete" && type !== "archive") return false;
  if (typeof taskId !== "string" || taskId.length === 0) return false;
  if (typeof path !== "string" || path.length === 0) return false;
  if (!isStringOrNull(previousContent) || !isStringOrNull(newContent)) return false;
  if (typeof timestamp2 !== "number" || !Number.isFinite(timestamp2)) return false;
  return true;
}
function listUndoRecords(kandownDir) {
  const logPath = join21(kandownDir, ".undo", "log.json");
  if (!existsSync20(logPath)) return [];
  let parsed;
  try {
    parsed = JSON.parse(readFileSync19(logPath, "utf8"));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(isUndoRecord);
}

// src/cli/commands/undo.ts
function describe(record) {
  switch (record.type) {
    case "move":
      return `Undid move of ${record.taskId} (previous status restored)`;
    case "create":
      return `Undid creation of ${record.taskId} (${record.path} deleted)`;
    case "delete":
      return `Undid deletion of ${record.taskId} (${record.path} restored)`;
    case "archive":
      return `Undid archive of ${record.taskId} (${record.path} restored to the board)`;
  }
}
function cmdUndo(rawArgs) {
  const { kandownDir } = ensureKandownDir(rawArgs);
  const args = parseArgs(rawArgs);
  if (args.flags.help === true || args.flags.h === true) {
    info("Usage: kandown undo [--list | -l] [--path <kandown-dir>]");
    info("");
    info("  (no flags)  Revert the most recent journalized board change.");
    info("  --list, -l  List the journal entries, newest first (read-only).");
    info("  -h, --help  Show this help.");
    return;
  }
  if (args.flags.list === true || args.flags.l === true) {
    const records = listUndoRecords(kandownDir);
    if (records.length === 0) {
      info("The undo journal is empty.");
      return;
    }
    for (const record of records) {
      const when = new Date(record.timestamp).toISOString();
      log(`${record.type.padEnd(8)}${record.taskId.padEnd(10)}${when}  ${record.path}`);
    }
    return;
  }
  const outcome = undoLastActionDetailed(kandownDir);
  if (!outcome.ok) {
    if (outcome.reason === "drifted" && outcome.record) {
      err(`Cannot undo ${outcome.record.type} of ${outcome.record.taskId}: ${outcome.record.path} changed after the journalized mutation. The journal entry is kept; resolve the file by hand.`);
      process.exit(1);
    }
    err("Nothing to undo: the journal is empty.");
    process.exit(1);
  }
  success(describe(outcome.record));
}

// src/cli/commands/rank.ts
init_board_reader();
init_cli_shared();
function cmdRank(rawArgs) {
  const [subcommand, ...rest] = rawArgs;
  if (subcommand !== "init") {
    err("Usage: kandown rank init");
    process.exit(1);
  }
  const { kandownDir } = ensureKandownDir(rest);
  const written = assignMissingRanks(kandownDir);
  if (written.length === 0) {
    info("Every task already has a rank.");
    return;
  }
  success(`Ranked ${written.length} task(s): ${written.join(", ")}`);
}

// src/cli/commands/daemon.ts
import { join as join44 } from "path";

// src/cli/lib/server.ts
import { createServer } from "http";
import { existsSync as existsSync35, readFileSync as readFileSync35, copyFileSync as copyFileSync3, unlinkSync as unlinkSync9, mkdirSync as mkdirSync21, statSync as statSync13, createReadStream as createReadStream4 } from "fs";
import { basename as basename17, join as join43 } from "path";
import { execFile as execFile3, spawn as spawn11 } from "child_process";
import { promisify as promisify3 } from "util";

// src/cli/lib/ki/live-run.ts
import { homedir as homedir13 } from "os";
import { resolve as resolve10 } from "path";

// src/cli/lib/ki/progress.ts
import { appendFileSync, mkdirSync as mkdirSync10, readFileSync as readFileSync20, rmSync as rmSync2, writeFileSync as writeFileSync6 } from "fs";
import { basename as basename7, join as join22 } from "path";
var HIDDEN = "\u2022\u2022\u2022";
var MESSAGE_LENGTH = 400;
var STEP_LENGTH = 120;
var SECRET_NAME = "[\\w-]*(?:token|secret|passw(?:or)?d|passwort|kennwort|api[_-]?key|access[_-]?key|private[_-]?key|credentials?)[\\w-]*";
function hideSecrets(text, env = process.env) {
  let out = text;
  for (const [name, value] of Object.entries(env)) {
    if (value && value.length >= 8 && !value.startsWith("/") && new RegExp(`^${SECRET_NAME}$`, "i").test(name)) {
      out = out.split(value).join(HIDDEN);
    }
  }
  return out.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, HIDDEN).replace(/\b(?:gh[a-z]_|github_pat_|glpat-|sk-|xox[a-z]-|npm_)[\w-]{8,}/g, HIDDEN).replace(/\bAKIA[A-Z0-9]{12,}/g, HIDDEN).replace(/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, HIDDEN).replace(/\b(Bearer|Basic|token)\s+[\w.~+/=-]{8,}/gi, `$1 ${HIDDEN}`).replace(/(\/\/)[^\s/@]+@/g, `$1${HIDDEN}@`).replace(new RegExp(`(${SECRET_NAME}["']?\\s*[=:]\\s*)("[^"]*"|'[^']*'|[^\\s"',;&|]+)`, "gi"), `$1${HIDDEN}`).replace(new RegExp(`(--${SECRET_NAME}\\s+)("[^"]*"|'[^']*'|[^\\s-][^\\s]*)`, "gi"), `$1${HIDDEN}`).replace(/(\bsshpass\s+-p\s*)("[^"]*"|'[^']*'|\S+)/g, `$1${HIDDEN}`).replace(/\b(echo|printf)\s+[^|]*(\|\s*sudo\b)/g, `$1 ${HIDDEN} $2`);
}
function clean(text, length) {
  const line = hideSecrets(text).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").replace(/ {2,}/g, " ").trim();
  return line.length > length ? `${line.slice(0, length - 1).trimEnd()}\u2026` : line;
}
var BOARD_STEPS = {
  get_task: "liest Ticket",
  list_tasks: "liest die Ticket-Liste",
  list_columns: "liest die Spalten",
  create_task: "legt ein Ticket an",
  update_task: "\xE4ndert Ticket",
  move_task: "verschiebt Ticket",
  add_question: "stellt eine Frage in Ticket",
  answer_question: "beantwortet eine Frage in Ticket",
  add_subtask: "erg\xE4nzt die Checkliste in Ticket",
  check_subtask: "hakt einen Punkt ab in Ticket",
  add_comment: "schreibt einen Kommentar in Ticket",
  add_report: "schreibt einen Kommentar in Ticket",
  add_attachment: "h\xE4ngt eine Datei an Ticket",
  add_dependencies: "verkn\xFCpft Ticket"
};
function describeTool(name, input = {}) {
  const mcp = name.match(/^mcp__(.+?)__(.+)$/);
  const tool = mcp ? mcp[2] : name;
  const str2 = (key) => typeof input[key] === "string" ? input[key].trim() : "";
  const file = basename7(str2("file_path") || str2("notebook_path") || str2("path"));
  if (tool in BOARD_STEPS && (!mcp || /kandown/i.test(mcp[1]))) {
    const target = tool === "move_task" && str2("status") ? ` nach \u201E${str2("status")}\u201C` : "";
    return [BOARD_STEPS[tool], str2("id")].filter(Boolean).join(" ") + target;
  }
  const where = mcp ? `[${mcp[1]}] ` : "";
  const known = (() => {
    switch (tool) {
      case "Bash": {
        if (str2("description")) return str2("description");
        const command = hideSecrets(str2("command")).replace(/^cd\s+(?:"[^"]*"|'[^']*'|[^\s;&]+)\s*(?:&&|;|\n)\s*/, "");
        return command ? `Befehl: ${command.split("\n")[0]}` : "Befehl";
      }
      case "Read":
        return file && `liest ${file}`;
      case "Edit":
      case "MultiEdit":
      case "NotebookEdit":
        return file && `\xE4ndert ${file}`;
      case "Write":
        return file && `schreibt ${file}`;
      case "Grep":
      case "Glob":
        return str2("pattern") && `sucht \u201E${str2("pattern")}\u201C`;
      case "WebSearch":
        return str2("query") && `sucht im Web \u201E${str2("query")}\u201C`;
      case "WebFetch": {
        try {
          return `liest Webseite ${new URL(str2("url")).hostname}`;
        } catch {
          return "liest Webseite";
        }
      }
      case "Agent":
      case "Task":
        return str2("description") && `Teilaufgabe: ${str2("description")}`;
      case "Skill":
        return str2("skill") && `nutzt Anleitung ${str2("skill")}`;
      case "ToolSearch":
        return "l\xE4dt Werkzeuge";
      default:
        return "";
    }
  })();
  return where + (known || str2("description") || `Werkzeug ${tool}`);
}
function messageText(block) {
  if (!block || typeof block !== "object") return "";
  const b = block;
  const text = b.type === "text" ? b.text : b.type === "thinking" ? b.thinking : "";
  return typeof text === "string" ? text.trim() : "";
}
function progressLine(block) {
  if (!block || typeof block !== "object") return null;
  const b = block;
  if (b.type === "tool_use" && typeof b.name === "string") {
    const input = b.input && typeof b.input === "object" ? b.input : {};
    const command = typeof input.command === "string" ? clean(input.command.trim().split("\n")[0] ?? "", MESSAGE_LENGTH) : "";
    return { kind: "step", text: clean(describeTool(b.name, input), STEP_LENGTH), ...command ? { command } : {} };
  }
  const text = clean(messageText(block), MESSAGE_LENGTH);
  return text ? { kind: "message", text } : null;
}
var ProgressFile = class {
  constructor(stateDir, projectKey) {
    this.stateDir = stateDir;
    this.projectKey = projectKey;
  }
  stateDir;
  projectKey;
  path(ticket) {
    return join22(this.stateDir, `verlauf-${this.projectKey}-${ticket}.jsonl`);
  }
  logPath(ticket) {
    return join22(this.stateDir, `protokoll-${this.projectKey}-${ticket}.log`);
  }
  /** Empties the live file for a new run; the log goes on below the earlier runs. */
  start(ticket, prompt, at) {
    mkdirSync10(this.stateDir, { recursive: true });
    writeFileSync6(this.path(ticket), "", { mode: 384 });
    this.log(ticket, `
===== Lauf ${at.toISOString()} =====
Auftrag:
${hideSecrets(prompt)}

`);
  }
  log(ticket, text) {
    try {
      appendFileSync(this.logPath(ticket), text, { mode: 384 });
    } catch {
    }
  }
  add(ticket, { command, ...line }) {
    this.log(ticket, `${line.at} ${line.kind === "message" ? "KI: " : ""}${line.text}${command ? `
    $ ${command}` : ""}
`);
    try {
      appendFileSync(this.path(ticket), `${JSON.stringify(line)}
`, { mode: 384 });
    } catch {
    }
  }
  read(ticket) {
    let text;
    try {
      text = readFileSync20(this.path(ticket), "utf8");
    } catch {
      return [];
    }
    return text.split("\n").flatMap((raw) => {
      try {
        const line = JSON.parse(raw);
        return typeof line?.text === "string" && typeof line.at === "string" ? [line] : [];
      } catch {
        return [];
      }
    });
  }
  remove(ticket) {
    rmSync2(this.path(ticket), { force: true });
  }
};

// src/cli/lib/ki/run.ts
init_ki_limit();
init_pricing();
import { existsSync as existsSync23, mkdirSync as mkdirSync12, readdirSync as readdirSync11, readFileSync as readFileSync23, rmSync as rmSync4, writeFileSync as writeFileSync8 } from "fs";
import { homedir as homedir11 } from "os";
import { join as join25 } from "path";

// src/cli/lib/ki/session-log.ts
init_pricing();
import { existsSync as existsSync21, readdirSync as readdirSync9, readFileSync as readFileSync21, statSync as statSync8 } from "fs";
import { join as join23 } from "path";
function n(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}
function messageUsage(usage) {
  const write = n(usage.cache_creation_input_tokens);
  const split = usage.cache_creation;
  const write1h = split && typeof split === "object" ? n(split.ephemeral_1h_input_tokens) : 0;
  return {
    input: n(usage.input_tokens),
    cacheWrite5m: Math.max(0, write - write1h),
    cacheWrite1h: write1h,
    cacheRead: n(usage.cache_read_input_tokens),
    output: n(usage.output_tokens)
  };
}
function answerOf(entry) {
  if (entry.type !== "assistant") return null;
  const message = entry.message;
  if (!message || typeof message !== "object") return null;
  const usage = message.usage;
  if (!usage || typeof usage !== "object") return null;
  const key = typeof message.id === "string" && message.id ? message.id : typeof entry.uuid === "string" ? entry.uuid : "";
  if (!key) return null;
  const model = typeof message.model === "string" && message.model && !message.model.startsWith("<") ? message.model : void 0;
  return {
    key,
    answer: {
      model,
      effort: typeof entry.effort === "string" && entry.effort ? entry.effort : void 0,
      time: typeof entry.timestamp === "string" ? entry.timestamp : void 0,
      ...messageUsage(usage)
    }
  };
}
function summarizeSessionLog(texts) {
  const answers = /* @__PURE__ */ new Map();
  for (const text of texts) {
    for (const line of text.split("\n")) {
      if (!line.includes('"assistant"')) continue;
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      if (!entry || typeof entry !== "object") continue;
      const found = answerOf(entry);
      if (found) answers.set(found.key, found.answer);
    }
  }
  const summary = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, usd: 0, limitUsd: 0, unpricedModels: [] };
  let lastModelTime = "";
  let lastEffortTime = "";
  for (const a of answers.values()) {
    summary.input += a.input;
    summary.cacheWrite += a.cacheWrite5m + a.cacheWrite1h;
    summary.cacheRead += a.cacheRead;
    summary.output += a.output;
    const time = a.time ?? "";
    if (time && (!summary.last || time > summary.last)) summary.last = time;
    if (a.model && time >= lastModelTime) {
      summary.model = a.model;
      lastModelTime = time;
    }
    if (a.effort && time >= lastEffortTime) {
      summary.effort = a.effort;
      lastEffortTime = time;
    }
    const tokens = a.input + a.cacheWrite5m + a.cacheWrite1h + a.cacheRead + a.output;
    if (tokens === 0) continue;
    summary.limitUsd += costAt(a, priceOrHighest(a.model));
    const cost = messageCostUsd(a, a.model);
    if (cost === null) {
      const name = a.model ?? "(unknown)";
      if (!summary.unpricedModels.includes(name)) summary.unpricedModels.push(name);
    } else {
      summary.usd += cost;
    }
  }
  return summary;
}
function findSessionLogFiles(projectsDir, sessionId) {
  if (!existsSync21(projectsDir)) return { main: null, subagents: [] };
  for (const project of readdirSync9(projectsDir)) {
    const main2 = join23(projectsDir, project, `${sessionId}.jsonl`);
    if (!existsSync21(main2)) continue;
    const subDir = join23(projectsDir, project, sessionId, "subagents");
    const subagents = existsSync21(subDir) ? readdirSync9(subDir).filter((f) => f.endsWith(".jsonl")).sort().map((f) => join23(subDir, f)) : [];
    return { main: main2, subagents };
  }
  return { main: null, subagents: [] };
}
function readSessionRecord(projectsDir, sessionId, options = {}) {
  const { main: main2, subagents } = findSessionLogFiles(projectsDir, sessionId);
  if (!main2) return null;
  const texts = [main2, ...subagents].map((file) => readFileSync21(file, "utf8"));
  const summary = summarizeSessionLog(texts);
  const record = {
    id: sessionId,
    last: summary.last ?? "",
    kb: Math.round(statSync8(main2).size / 1024),
    input: summary.input,
    cacheWrite: summary.cacheWrite,
    cacheRead: summary.cacheRead,
    output: summary.output,
    source: options.source ?? "claude-code"
  };
  if (summary.model) record.model = summary.model;
  if (summary.effort) record.effort = summary.effort;
  if (summary.limitUsd > 0) record.usd = Math.round(summary.limitUsd * 1e4) / 1e4;
  if (summary.unpricedModels.length > 0) record.knownUsd = Math.round(summary.usd * 1e4) / 1e4;
  if (options.eurPerUsd && options.eurPerUsd > 0) {
    record.eur = Math.round(summary.usd * options.eurPerUsd * 100) / 100;
  }
  if (options.note) record.note = options.note;
  return record;
}

// src/cli/lib/ki/test-board.ts
import { execFile } from "child_process";
import { cpSync as cpSync2, existsSync as existsSync22, mkdirSync as mkdirSync11, readdirSync as readdirSync10, readFileSync as readFileSync22, rmSync as rmSync3, writeFileSync as writeFileSync7 } from "fs";
import { basename as basename8, dirname as dirname6, join as join24 } from "path";
import { promisify } from "util";
init_updater();
var run = promisify(execFile);
var FIRST_PORT = 2080;
var SOURCE_FILE = "worktree.txt";
var DUMMY_BOARD = join24("examples", "test-board");
function isKandownCheckout(folder) {
  try {
    const pkg = JSON.parse(readFileSync22(join24(folder, "package.json"), "utf8"));
    return pkg.name === "kandown" && existsSync22(join24(folder, "bin", "kandown.js"));
  } catch {
    return false;
  }
}
function testBoardFolder(stateDir, id) {
  return join24(stateDir, "testboards", `Testboard-${id}`);
}
async function removeOrphans(root) {
  if (!existsSync22(root)) return;
  for (const name of readdirSync10(root)) {
    const folder = join24(root, name);
    const source = join24(folder, ".kandown", SOURCE_FILE);
    if (!existsSync22(source) || existsSync22(readFileSync22(source, "utf8").trim())) continue;
    await stopProjectDaemon(join24(folder, ".kandown"));
    rmSync3(folder, { recursive: true, force: true });
  }
}
async function prepareTestBoard(worktree, folder, fallback = PKG_ROOT) {
  if (!existsSync22(join24(worktree, "dist", "index.html"))) {
    throw new Error(`${basename8(worktree)} is not built yet (dist/index.html is missing). Run "npm ci && npx vite build" there.`);
  }
  const dummies = [worktree, fallback].map((root) => join24(root, DUMMY_BOARD)).find(existsSync22);
  if (!dummies) throw new Error(`No dummy tickets found (${DUMMY_BOARD})`);
  await removeOrphans(dirname6(folder));
  const kandownDir = join24(folder, ".kandown");
  const port = readDaemonMetadata(kandownDir)?.port ?? FIRST_PORT;
  await stopProjectDaemon(kandownDir);
  rmSync3(folder, { recursive: true, force: true });
  mkdirSync11(folder, { recursive: true });
  cpSync2(dummies, folder, { recursive: true });
  writeFileSync7(join24(kandownDir, SOURCE_FILE), `${worktree}
`);
  return port;
}
var running = /* @__PURE__ */ new Map();
function openTestBoard(worktree, folder) {
  const active = running.get(folder);
  if (active) return active;
  const started = start(worktree, folder).finally(() => running.delete(folder));
  running.set(folder, started);
  return started;
}
async function start(worktree, folder) {
  const port = await prepareTestBoard(worktree, folder);
  const kandownDir = join24(folder, ".kandown");
  await run(process.execPath, [
    join24(worktree, "bin", "kandown.js"),
    "--no-update-check",
    "daemon",
    "start",
    "--path",
    kandownDir,
    "--port",
    String(port)
  ], { cwd: folder, env: { ...process.env, KANDOWN_NO_UPDATE: "1" }, timeout: 2e4 });
  const url = readDaemonMetadata(kandownDir)?.url;
  if (!url) throw new Error("The test board did not start");
  if (process.env.KANDOWN_NO_OPEN !== "1") openBrowser(url);
}

// src/cli/lib/ki/types.ts
var PERMISSION_MODE = {
  vorsichtig: "acceptEdits",
  auto: "auto",
  alles: "bypassPermissions"
};
var ASSIGNEE_KI = "KI";
var ASSIGNEE_HUMAN = "Human";
var ASSIGNEE_MONEY = "Money";
function claudeProjectKey(path) {
  return path.replace(/[^a-zA-Z0-9]/g, "-");
}
function hhmm(date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

// src/cli/lib/ki/run.ts
function versionOf(text) {
  return (text.match(/(\d+(?:\.\d+)+)/)?.[1] ?? "0").split(".").map(Number);
}
function compareVersions(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
}
function findClaudeBin(onPath, home = homedir11(), askVersion = () => "") {
  const candidates = [];
  if (onPath) candidates.push(onPath);
  for (const candidate of [join25(home, ".local", "bin", "claude"), join25(home, ".claude", "local", "claude")]) {
    if (existsSync23(candidate)) candidates.push(candidate);
  }
  const extensions = join25(home, ".vscode", "extensions");
  if (existsSync23(extensions)) {
    const folders = readdirSync11(extensions).filter((f) => f.startsWith("anthropic.claude-code-")).sort((a, b) => compareVersions(versionOf(b), versionOf(a)));
    for (const folder of folders) {
      const bin = join25(extensions, folder, "resources", "native-binary", "claude");
      if (existsSync23(bin)) {
        candidates.push(bin);
        break;
      }
    }
  }
  const unique = [...new Set(candidates)];
  if (unique.length <= 1) return unique[0] ?? null;
  const versions = new Map(unique.map((bin) => [bin, versionOf(askVersion(bin))]));
  return unique.reduce((best, bin) => compareVersions(versions.get(bin), versions.get(best)) > 0 ? bin : best);
}
function testLines() {
  return [
    "Welche Tests wann (gilt \xFCberall, wo unten \u201Etesten\u201C steht):",
    "- Vor dem Zusammenf\xFChren: alle schnellen Tests, dazu von den langsamen Bedien-Tests (ein Programm klickt die App durch) nur die, die zum Ticket passen, einmal. Nach dem Zusammenf\xFChren auf dem Hauptzweig nur die schnellen Tests. Alle Bedien-Tests laufen t\xE4glich im Skript.",
    "- Kein Test zweimal f\xFCr denselben Stand: War ein Test f\xFCr genau diesen Stand schon gr\xFCn, auch in einem fr\xFCheren Lauf, gilt das Ergebnis weiter. Vor jedem Testen vergleichen: \u201Egit diff --quiet <gr\xFCner Commit> <neuer Commit>\u201C endet mit 0 = gleicher Stand, nicht noch einmal testen. In dem Repo, in dem das Board liegt, z\xE4hlen tasks und .kandown nicht mit (anh\xE4ngen: -- . ':!tasks' ':!.kandown'). Jede andere Abweichung: testen. Fehlte beim gr\xFCnen Lauf ein Test, l\xE4uft nur dieser nach. Rote d\xFCrfen wiederholt werden.",
    "- Nur committete St\xE4nde testen, sonst ist der Vergleich wertlos. Im Kommentar an Ticket und PR stehen Commit, Uhrzeit und welche Tests liefen; bei einem \xFCbernommenen Ergebnis z. B. \u201Enicht wiederholt, gleicher Stand wie der gr\xFCne Lauf von 22:02\u201C.",
    "- Test rot: einmal einzeln wiederholen. Bleibt er rot, pr\xFCfe, ob er vom Ticket kommt (derselbe Test auf dem Hauptzweig ohne das Ticket). Kommt er vom Ticket: hier beheben. Sonst mit list_tasks nach einem offenen Ticket suchen, dessen Titel mit \u201ETest rot:\u201C beginnt und das diesen Test nennt; gibt es keins, mit create_task eins in \u201EIn Progress\u201C anlegen (Titel \u201ETest rot: <Testname>\u201C, Category BUG, Element des betroffenen Repos, Meldung, m\xF6gliche Verursacher, ein DOD). Das eigene Ticket mit add_dependencies davon abh\xE4ngig machen, Kommentar, nach \u201ETodo\u201C.",
    "- Keine Endlosschleife: Beginnt der Titel des eigenen Tickets mit \u201ETest rot:\u201C, legst du nie ein weiteres Fehler-Ticket an. Gelingt die Behebung nicht: Kommentar, nach \u201ETodo\u201C."
  ];
}
function mergeLines(folders, projectRoot = "", from = "complete") {
  const mains = folders.map((f) => `${f.key}: ${f.mainBranch}`).join("; ");
  const start2 = from === "openItems" ? [
    "Das Ticket liegt in \u201EReview\u201C. Erledige in diesem Lauf alle offenen Fragen und DODs, die nicht \u201Ehuman\u201C geh\xF6ren. Baue nichts Neues. Offene Fragen und DODs von \u201Ehuman\u201C r\xFChrst du nicht an.",
    "- DOD: pr\xFCfe ihn, schreib den Beleg (Test, VM, Foto) mit add_comment an den DOD (subtask) und hake ihn mit check_subtask ab.",
    "- Frage: entscheide sie nach dem, was im Ticket steht, beantworte sie mit answer_question und begr\xFCnde das kurz im Kommentar am Ticket.",
    "Ist danach noch etwas von \u201Ehuman\u201C offen (auch etwas, das du \xFCbergeben hast): nicht zusammenf\xFChren, Zweig pushen, fehlt der PR, ihn erstellen, Ergebnis mit add_comment ans Ticket und das Ticket in \u201EReview\u201C lassen.",
    "Hat das Ticket keinen einzigen DOD: nicht zusammenf\xFChren, Kommentar mit add_comment, Ticket nach \u201ETodo\u201C.",
    `Sonst lies das Ticket mit get_task neu. Sind alle DODs abgehakt und alle Fragen beantwortet (done), f\xFChre es in diesem Lauf zusammen, ohne R\xFCckfrage und ohne Approve (Hauptzweige: ${mains}):`
  ] : from === "working" ? [
    "Ist die Arbeit fertig, committet und getestet, lies das Ticket mit get_task neu und pr\xFCfe die Bedingungen f\xFCr \u201EDone\u201C: mindestens ein DOD, alle DODs abgehakt (deine mit Beleg, die mit \u201Eassignee: human\u201C nur vom Nutzer) und alle Fragen beantwortet (done).",
    "Fehlt eine Bedingung (z. B. ein DOD des Nutzers offen, eine Frage offen, kein DOD): nicht zusammenf\xFChren, pushen, PR erstellen, Ticket nach \u201EReview\u201C.",
    `Sind alle erf\xFCllt: nicht nach \u201EReview\u201C schieben, sondern in diesem Lauf direkt zusammenf\xFChren, ohne R\xFCckfrage und ohne Approve (Hauptzweige: ${mains}):`
  ] : [`Das Ticket liegt in \u201EReview\u201C, alle DODs und Fragen sind abgehakt. F\xFChre es jetzt fertig zusammen, ohne R\xFCckfrage und ohne Approve (Hauptzweige: ${mains}). Baue nichts Neues.`];
  return [
    ...start2,
    "1. Je Repo: Hauptzweig von GitHub holen (git fetch; das richtige Repo ist der Upstream des Hauptzweigs). Probe-Zusammenschluss im Ticket-Zweig (Hauptzweig hineinf\xFChren, Konflikte l\xF6sen, committen), dann testen. Hat ein Repo keine \xC4nderungen f\xFCr das Ticket, \xFCberspringe es.",
    "2. Nur wenn alles gr\xFCn ist: Ticket-Zweig pushen (nie erzwingen), fehlt der PR, ihn erstellen, dann den PR \xFCber die GitHub-Schnittstelle zusammenf\xFChren. Bei mehreren Repos erst zusammenf\xFChren, wenn die Probe in allen gr\xFCn ist. Direkt vor dem Zusammenf\xFChren den Hauptzweig noch einmal holen: Ist er seit der Probe weitergegangen (ein anderer Lauf hat zusammengef\xFChrt), Schritt 1 wiederholen.",
    // 📖 t137: ticket branches carry no build output and no version number; the main branch gets both here.
    "Nur f\xFCr Repos mit scripts/generated-files.mjs (Kandown-Fork): Ticket-Zweige enthalten keine erzeugten Dateien und keine neue Versionsnummer. Bringt der Ticket-Zweig noch welche mit oder gibt es dort Konflikte: \u201Enode scripts/generated-files.mjs take <Hauptzweig auf GitHub>\u201C im Ticket-Zweig. Nach dem Zusammenf\xFChren des PR, als Teil von Schritt 3, im Ticket-Ordner: git fetch, \u201Egit checkout --detach <Hauptzweig auf GitHub>\u201C, \u201Enode scripts/generated-files.mjs release\u201C (z\xE4hlt die Version hoch, baut und merkt die erzeugten Dateien vor), committen (z. B. \u201E0.59.81: t137\u201C), testen und mit \u201Egit push <Remote> HEAD:<Hauptzweig>\u201C direkt auf den Hauptzweig pushen, nie erzwingen (einzige Ausnahme von \u201Enie auf dem Hauptzweig\u201C). Lehnt GitHub ab, weil der Hauptzweig weiter ist: den eigenen Commit verwerfen und ab git fetch wiederholen. Zum Schluss \u201Egit checkout <Ticket-Zweig>\u201C.",
    "3. Hauptzweig erneut holen (git fetch). Ist er derselbe Stand, der gerade gr\xFCn war: nicht noch einmal testen, sonst die schnellen Tests. Den lokalen Hauptzweig im Projektordner ziehst du mit \u201Egit merge --ff-only\u201C nach, wo die Sandbox es erlaubt (Ausnahme von der Ordner-Regel); sonst macht es das Skript nach deinem Lauf. Im Kandown-Fork danach dort auch \u201Evite build\u201C.",
    "4. Testergebnis als Kommentar in den PR und mit add_comment ins Ticket, dann das Ticket nach \u201EDone\u201C schieben.",
    "Test rot (nach den Regeln oben) oder Konflikt nicht l\xF6sbar: nicht zusammenf\xFChren, Kommentar mit add_comment, Ticket nach \u201ETodo\u201C. Wird erst der Hauptzweig nach dem Zusammenf\xFChren rot: ebenso Kommentar und \u201ETodo\u201C, nicht \u201EDone\u201C.",
    `Alle Commits, Pushes und Aufrufe mit dem KI-Konto (Zugang: ${projectRoot}/CLAUDE.md, Abschnitt \u201EGitHub aus der Sandbox\u201C). Den Token nie ausgeben und nie in Befehlszeilen, Adressen oder Kommentare schreiben. Ticket-Dateien \xE4nderst du nur \xFCber die MCP-Werkzeuge.`
  ];
}
function ruleLines(working, projectRoot = "", sameRun = false) {
  const account = projectRoot ? ` (Zugang: ${projectRoot}/CLAUDE.md, Abschnitt \u201EGitHub aus der Sandbox\u201C)` : "";
  return [
    "Regeln f\xFCr die Arbeit am Ticket:",
    // 📖 t132: a run that may merge itself is not told to stop at Review; mergeLines says what happens when everything is checked.
    sameRun ? "- Ticket-Dateien \xE4nderst du nur \xFCber die MCP-Werkzeuge. Am Ende schiebst du das Ticket selbst weiter: R\xFCckfragen \u2192 \u201ETodo\u201C." : "- Ticket-Dateien \xE4nderst du nur \xFCber die MCP-Werkzeuge. Am Ende schiebst du das Ticket selbst weiter: R\xFCckfragen \u2192 \u201ETodo\u201C, fertig \u2192 \u201EReview\u201C.",
    "- Nur bauen, was gew\xFCnscht ist. Ist etwas mehrdeutig oder h\xE4ltst du Zus\xE4tzliches f\xFCr sinnvoll: vorher im Ticket fragen, nicht im Chat und nicht im Klickdialog.",
    "- Vor dem Fragen die ganze Umsetzung durchdenken und alle Fragen, die unabh\xE4ngig voneinander beantwortbar sind, auf einmal stellen. Fragen, die von einer Antwort abh\xE4ngen, kommen in der n\xE4chsten Runde.",
    "- Jede Frage mit add_question, auf Deutsch: Optionen als Liste \u201Eoptions\u201C (eine eigene Antwort \u201EOther\u201C gibt es immer), ein konkretes Beispiel aus dem Ticket, Fachbegriffe erkl\xE4rt. Bilder zuerst mit add_attachment anh\xE4ngen und dann in der Frage nennen.",
    "- Taucht eine Frage erst mitten im Bauen auf: den unstrittigen Teil fertig bauen und testen, dann fragen.",
    "- Hat der Nutzer eine Option gew\xE4hlt, ist die Frage beantwortet (done). Reicht dir die Antwort nicht, stell mit add_question und follow_up_to eine Folgefrage (zu Q.2 wird das Q.2.1). Fragen \xE4nderst du nicht mehr.",
    "- Lies auch die Kommentare am Ticket und an jedem DOD: Der neueste Kommentar des Nutzers (\u201EHuman\u201C) an einem offenen DOD sagt, was dort noch fehlt.",
    "- Bemerkte Abh\xE4ngigkeiten zu anderen Tickets sofort mit add_dependencies eintragen.",
    ...working ? [`- Git nur auf dem Ticket-Zweig, nie auf dem Hauptzweig. Vor \u201EReview\u201C mit dem KI-Konto committen, pushen und den PR erstellen${account}. Den Token nie ausgeben und nie in Befehlszeilen, Adressen oder Kommentare schreiben. Zusammengef\xFChrt wird in einem eigenen Lauf, sobald alle DODs abgehakt und alle Fragen beantwortet sind.`] : [],
    ...working ? ["- Hat das Repo scripts/generated-files.mjs (Kandown-Fork): Auf dem Ticket-Zweig nur echten Code committen, keine erzeugten Dateien (Liste: .githooks/generated-files) und keine neue Versionsnummer in package.json oder package-lock.json; beides entsteht beim Zusammenf\xFChren auf dem Hauptzweig. Bauen zum Testen ist erlaubt, der Commit-Hook l\xE4sst die Dateien weg. Vor dem PR mit \u201Egit diff --name-only <Hauptzweig>...HEAD\u201C pr\xFCfen."] : [],
    "- Vor dem Weiterschieben das Ergebnis mit add_comment als Kommentar ans Ticket: kurz und nur, was in diesem Lauf neu ist (was ge\xE4ndert, wie getestet, was ungepr\xFCft ist), nichts aus fr\xFCheren Kommentaren wiederholen. Was nur einen DOD betrifft, als Kommentar an diesen DOD (subtask). Im Chat nur eine Zeile, z. B. \u201Et99: 4 R\xFCckfragen, nach Todo geschoben\u201C."
  ];
}
function dodOwnerLines() {
  return [
    "Zust\xE4ndigkeit der DODs (gilt vor \xE4lteren Regeln in CLAUDE.md): Es z\xE4hlt das Feld \u201Eassignee\u201C am DOD. Wem der DOD geh\xF6rt, der entscheidet mit dem H\xE4kchen, ob er gut ist.",
    "- \u201Ehuman\u201C: macht, pr\xFCft oder best\xE4tigt der Nutzer. Solche DODs hakst du nie ab.",
    "- \u201Eki\u201C oder kein assignee: machst du selbst: umsetzen, pr\xFCfen und mit Beleg (Test, VM, Foto) abhaken.",
    "- \xC4ltere DODs ohne assignee, die im Text mit \u201EHuman\u201C gekennzeichnet sind (\u201EHUMAN:\u201C, \u201E[Human]\u201C), geh\xF6ren weiter dem Nutzer.",
    // 📖 t150 Q.1 A: without this rule the AI's unproven DOD would keep the ticket in Review, one run after the other.
    "- Kannst du einen deiner DODs nicht belegen, hake ihn nicht ab. Kann ihn nur der Nutzer testen: \xDCbergib ihn mit update_task (edits): direkt unter die Zeile des DOD die Zeile \u201E  [ASSIGNEE] human\u201C setzen (steht dort \u201E  [ASSIGNEE] ki\u201C, diese ersetzen), dann mit add_comment an diesem DOD (subtask) schreiben, was genau zu pr\xFCfen ist. Fehlt noch etwas am Code: Kommentar mit add_comment, Ticket nach \u201ETodo\u201C.",
    "- Muss etwas getestet werden, das du nicht testen kannst, sondern nur ein Mensch: Lege daf\xFCr mit add_subtask einen DOD mit assignee \u201Ehuman\u201C an und schreib hinein, was genau zu pr\xFCfen ist. Hake nichts ab, was du nicht gepr\xFCft hast."
  ];
}
function backlogCheckLines(id) {
  return [
    `Backlog-Pr\xFCfung: Pr\xFCfe nur, ob ${id} so eingeplant werden kann. Baue nichts, \xE4ndere keinen Code und keine Ordner, committe nichts.`,
    "1. Hol dir mit list_tasks alle Tickets (auch \u201EDone\u201C) und vergleiche Titel, Category und Element. Lies mit get_task nur die Tickets ganz, die verwandt sein k\xF6nnten.",
    "2. Suche:",
    "- Dubletten: Ein anderes Ticket will dasselbe. Ein Ticket in \u201EDone\u201C, das von diesem hier abh\xE4ngt (depends_on), wurde aufgetrennt oder zusammengefasst und ist keine Dublette.",
    "- Teil\xFCberlappungen: Ein Teil dieses Tickets steht auch in einem anderen.",
    "- Abh\xE4ngigkeiten: Dieses Ticket kann erst nach einem anderen fertig werden, oder ein anderes erst nach diesem.",
    "- Zu gro\xDF: Das Ticket enth\xE4lt mehrere W\xFCnsche, die unabh\xE4ngig voneinander gebaut werden k\xF6nnen.",
    "- Unklarheiten im Ticket, die vor dem Einplanen gekl\xE4rt werden m\xFCssen.",
    "3. Eindeutige Abh\xE4ngigkeiten tr\xE4gst du sofort mit add_dependencies ein. Artverwandte Tickets ohne Handlungsbedarf nennst du nur im Kommentar. Schl\xE4gst du vor, dieses Ticket aufzutrennen, zusammenzufassen oder zu l\xF6schen, trag bei ihm selbst noch keine Abh\xE4ngigkeit ein (sie w\xFCrde sp\xE4ter \u201EDone\u201C sperren), sondern nenn sie in der Frage.",
    "4. Alles andere schl\xE4gst du als Frage vor, auch wenn es dir klar erscheint: Zusammenfassen, L\xF6schen, Auftrennen oder so lassen entscheidet der Nutzer. Du fasst nichts zusammen, trennst nichts auf, l\xF6schst nichts und \xE4nderst keine anderen Tickets (au\xDFer Abh\xE4ngigkeiten).",
    "- Jede Frage mit add_question in diesem Ticket, auf Deutsch, alle auf einmal: Optionen als Liste \u201Eoptions\u201C mit Ticketnummern und einem konkreten Beispiel aus dem Ticket, Fachbegriffe erkl\xE4rt. Beim Auftrennen steht in der Option, welcher Teil in welches neue Ticket kommt.",
    "- Schreib in die Frage: Nach der Antwort schiebt der Nutzer das Ticket nach \u201EIn Progress\u201C, dort setzt die KI die Antwort um.",
    "- Steht eine Frage schon im Ticket, stell sie nicht noch einmal. Reicht dir eine Antwort nicht, stell mit add_question und follow_up_to eine Folgefrage.",
    "5. Schreib das Ergebnis kurz mit add_comment ans Ticket, z. B. \u201EGepr\xFCft: keine Dublette, verwandt mit t54\u201C.",
    "6. Hast du Fragen gestellt, schieb das Ticket nach \u201ETodo\u201C. Sonst lass es im Backlog. Den Assignee setzt das Skript.",
    "Ticket-Dateien \xE4nderst du nur \xFCber die MCP-Werkzeuge. Im Chat nur eine Zeile, z. B. \u201Et139: gepr\xFCft, keine Dublette\u201C."
  ];
}
function splitLines(id) {
  return [
    `${id} kommt aus der Backlog-Pr\xFCfung. Lies zuerst die Antworten auf ihre Fragen. Will der Nutzer das Ticket auftrennen, zusammenfassen oder l\xF6schen, gilt nur dieser Abschnitt: nichts bauen, nichts committen, kein PR, kein Zusammenf\xFChren von Zweigen. Sonst arbeite nach den Regeln darunter ganz normal am Ticket.`,
    "1. Auftrennen: F\xFCr jeden Teil mit create_task ein neues Ticket im Backlog (Titel, Beschreibung im Wortlaut des Nutzers, Category, Element, die DODs und offenen Fragen dieses Teils; DODs des Nutzers wieder mit assignee \u201Ehuman\u201C, wichtige Kommentare als Text). Passende Bilder mit add_attachment auch dort anh\xE4ngen. Nichts vom alten Ticket darf verloren gehen. Die neuen Tickets h\xE4ngen nicht vom alten ab.",
    "   Zusammenfassen: Den Inhalt, der im anderen Ticket fehlt, dort mit update_task erg\xE4nzen. L\xF6schen: Es gibt nichts zu \xFCbertragen; ins Archiv verschiebt nur der Nutzer, das Ticket geht nach \u201EDone\u201C.",
    `2. H\xE4ngen andere Tickets von ${id} ab, trag dort mit add_dependencies die Tickets ein, in denen der n\xF6tige Teil jetzt steht. Abh\xE4ngigkeiten, die in ${id} oder in den Fragen genannt sind, tr\xE4gst du ebenso in die neuen Tickets ein, die sie brauchen.`,
    `3. In ${id}: Offene DODs, die jetzt in anderen Tickets stehen, mit update_task entfernen (nie abhaken); Fragen und DODs mit Kommentaren lassen sich nicht entfernen. Einen DOD mit add_subtask anlegen, z. B. \u201EIn t145 und t146 aufgetrennt\u201C, pr\xFCfen, dass die Tickets vollst\xE4ndig sind, und ihn abhaken. Ergebnis mit add_comment ans Ticket.`,
    `4. ${id} mit move_task nach \u201EDone\u201C schieben. Erst danach mit add_dependencies in ${id} die neuen Tickets (oder das zusammengefasste) eintragen; vorher lehnt die Sperre das Verschieben ab. Lehnt sie es aus einem anderen Grund ab (z. B. eine offene Frage): Kommentar mit dem Grund und Ticket nach \u201ETodo\u201C.`
  ];
}
function buildPrompt2(input) {
  const lines = [];
  lines.push(input.resume ? `Weiter mit Ticket ${input.id} im Kandown-Board (MCP-Server \u201Ekandown\u201C). Lies das Ticket zuerst mit get_task neu: Neue Antworten stehen im Feld \u201Eanswer\u201C der Fragen.` : `Du arbeitest an Ticket ${input.id} im Kandown-Board (MCP-Server \u201Ekandown\u201C). Lies das Ticket zuerst mit get_task; Antworten stehen im Feld \u201Eanswer\u201C der Fragen.`);
  if (input.instructions?.trim()) {
    lines.push(`Arbeitsauftrag der Spalte \u201E${input.column}\u201C: ${input.instructions.trim()}`);
  }
  const reading = input.folders.filter((f) => f.readOnly);
  if (reading.length) {
    lines.push(`Lese-Ordner auf dem Hauptzweig (nur lesen, nichts \xE4ndern; \xC4nderungen dort werden vor dem n\xE4chsten Lauf verworfen): ${reading.map((f) => `${f.path} (${f.mainBranch})`).join("; ")}.`);
  }
  const working = input.folders.filter((f) => !f.readOnly);
  if (working.length) {
    lines.push(`Deine Ordner (nur dort arbeiten, nie im Projektordner des Nutzers): ${working.map((f) => `${f.path} (Zweig ${input.id}, Hauptzweig ${f.mainBranch})`).join("; ")}.`);
    for (const f of input.folders.filter((f2) => f2.conflict)) {
      lines.push(`Das Aktualisieren von ${f.path} auf ${f.mainBranch} (rebase) hat Konflikte. L\xF6se sie zuerst.`);
    }
  }
  for (const f of input.merge && !input.openItems ? [] : working.filter((f2) => isKandownCheckout(f2.path))) {
    lines.push(`Der Nutzer probiert \xC4nderungen an Kandown vor dem Zusammenf\xFChren selbst aus: Im Ticket unter \u201EAnh\xE4nge und Links\u201C startet \u201EOpen test board\u201C (deutsch \u201ETestboard \xF6ffnen\u201C) den Stand von ${f.path} mit den Dummy-Tickets aus examples/test-board. Baue deshalb vor \u201EReview\u201C dort zuletzt noch einmal vollst\xE4ndig (dist/ und bin/) und beschreibe DODs mit assignee \u201Ehuman\u201C so, dass sie sich im Testboard pr\xFCfen lassen, mit Nummer des Dummy-Tickets. Fehlt daf\xFCr ein passendes Dummy-Ticket, erg\xE4nze es in examples/test-board/tasks. Das Skript \u201Ekandown ki\u201C l\xE4uft im Testboard nicht.`);
  }
  for (const line of input.extra ?? []) lines.push(line);
  lines.push("Gib bei jedem Befehl (Bash) im Feld \u201Edescription\u201C kurz auf Deutsch an, was er tut, z. B. \u201ELogik-Tests ausf\xFChren\u201C: Der Nutzer liest diese Zeile im Terminal mit.");
  if (input.merge) {
    if (input.openItems) lines.push(...dodOwnerLines());
    lines.push(...testLines());
    lines.push(...mergeLines(input.folders, input.projectRoot, input.openItems ? "openItems" : "complete"));
    return lines.join("\n");
  }
  if (input.backlogCheck) {
    lines.push(...backlogCheckLines(input.id));
    return lines.join("\n");
  }
  if (input.afterBacklogCheck) lines.push(...splitLines(input.id));
  lines.push(...dodOwnerLines());
  lines.push(...ruleLines(working.length > 0, input.projectRoot, input.mergeWhenComplete === true));
  if (working.length) lines.push(...testLines());
  if (input.mergeWhenComplete) lines.push(...mergeLines(input.folders, input.projectRoot, "working"));
  return lines.join("\n");
}
function parseLimitReset(text, now) {
  const epoch = text.match(/\|(\d{10})\b/);
  if (epoch) return new Date(Number(epoch[1]) * 1e3);
  const m = text.match(/resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  const ampm = m[3]?.toLowerCase();
  if (ampm === "pm" && hour < 12) hour += 12;
  if (ampm === "am" && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return null;
  const at = new Date(now);
  at.setHours(hour, minute, 0, 0);
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
  return at;
}
function isLimitText(text) {
  return /usage limit|session limit|weekly limit|limit reached|hit your .*limit/i.test(text);
}
function writeMcpConfig(input) {
  const source = join25(input.projectRoot, ".mcp.json");
  let servers = {};
  if (existsSync23(source)) {
    try {
      servers = JSON.parse(readFileSync23(source, "utf8")).mcpServers ?? {};
    } catch {
      servers = {};
    }
  }
  const existing = servers[input.serverName];
  if (existing && Array.isArray(existing.args)) {
    const args = existing.args.map(String);
    const at = args.indexOf("--path");
    if (at >= 0) args.splice(at, 2);
    servers[input.serverName] = { ...existing, args: [...args, "--path", input.kandownDir] };
  } else {
    servers[input.serverName] = {
      command: process.execPath,
      args: [process.argv[1] ?? "kandown", "mcp", "--path", input.kandownDir],
      env: { KANDOWN_NO_UPDATE: "1" }
    };
  }
  for (const name of input.remove ?? []) delete servers[name];
  for (const [name, entry] of Object.entries(input.replace ?? {})) servers[name] = entry;
  mkdirSync12(input.stateDir, { recursive: true });
  const file = join25(input.stateDir, `mcp-${input.fileKey}.json`);
  writeFileSync8(file, JSON.stringify({ mcpServers: servers }, null, 2));
  return file;
}
var RunRegistry = class {
  constructor(stateDir, projectKey) {
    this.stateDir = stateDir;
    this.projectKey = projectKey;
  }
  stateDir;
  projectKey;
  path(id) {
    return join25(this.stateDir, `${this.projectKey}-${id}.json`);
  }
  write(file) {
    mkdirSync12(this.stateDir, { recursive: true });
    writeFileSync8(this.path(file.ticket), JSON.stringify(file));
  }
  remove(id) {
    rmSync4(this.path(id), { force: true });
  }
  all() {
    if (!existsSync23(this.stateDir)) return [];
    const prefix = `${this.projectKey}-`;
    return readdirSync11(this.stateDir).filter((f) => f.startsWith(prefix) && f.endsWith(".json") && !f.startsWith("mcp-")).flatMap((f) => {
      try {
        const parsed = JSON.parse(readFileSync23(join25(this.stateDir, f), "utf8"));
        return typeof parsed.ticket === "string" && typeof parsed.pid === "number" ? [parsed] : [];
      } catch {
        return [];
      }
    });
  }
};
var OFFLINE_ATTEMPTS = 3;
function startRun(request, events, deps) {
  const expectedMode = PERMISSION_MODE[request.mode];
  const args = [
    "-p",
    request.prompt,
    "--output-format",
    "stream-json",
    "--verbose",
    "--permission-mode",
    expectedMode,
    "--model",
    request.model,
    "--effort",
    request.effort,
    "--mcp-config",
    request.mcpConfig,
    ...request.resume ? ["--resume", request.sessionId] : ["--session-id", request.sessionId],
    ...request.folders.slice(1).flatMap((f) => ["--add-dir", f.path])
  ];
  const cwd = request.folders[0]?.path ?? request.fallbackCwd;
  mkdirSync12(cwd, { recursive: true });
  let resultText = "";
  let resultError = false;
  let pauseNoted = false;
  let offline = false;
  let currentSession = request.sessionId;
  const pending = [];
  const runEur = /* @__PURE__ */ new Map();
  let limitStop = false;
  let modeMismatch = null;
  let handle = null;
  let lastAssistantText = "";
  const onLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) return;
    let event;
    try {
      event = JSON.parse(trimmed);
    } catch {
      return;
    }
    if (event.type === "system" && event.subtype === "init") {
      if (typeof event.session_id === "string") currentSession = event.session_id;
      const actual = typeof event.permissionMode === "string" ? event.permissionMode : typeof event.permission_mode === "string" ? event.permission_mode : null;
      if (actual && actual !== expectedMode && !modeMismatch) {
        modeMismatch = { expected: expectedMode, actual };
        deps.log(`${request.ticket}: Modus \u201E${expectedMode}\u201C nicht \xFCbernommen (Claude Code meldet \u201E${actual}\u201C), Lauf wird beendet`);
        handle?.stop();
      }
    } else if (event.type === "system" && event.subtype === "api_retry") {
      const limit = event.usage_limit;
      if (limit && typeof limit.resets_at === "number") {
        pauseNoted = true;
        offline = false;
        const until = new Date(limit.resets_at * 1e3);
        if (events.onUsagePause) pending.push(Promise.resolve(events.onUsagePause(currentSession, until)));
      } else if (event.error_status === null && typeof event.attempt === "number" && event.attempt >= OFFLINE_ATTEMPTS && !offline) {
        offline = true;
        if (events.onOffline) pending.push(Promise.resolve(events.onOffline(currentSession)));
      }
    } else if (event.type === "assistant") {
      if (event.message?.model !== "<synthetic>") events.onAnswer?.();
      if (offline && event.message?.model !== "<synthetic>") {
        offline = false;
        if (events.onOnline && !pauseNoted) pending.push(Promise.resolve(events.onOnline(currentSession)));
      }
      if (pauseNoted) {
        pauseNoted = false;
        if (events.onUsageResume) pending.push(Promise.resolve(events.onUsageResume(currentSession)));
      }
      const message = event.message;
      const usage = message?.usage;
      if (Array.isArray(message?.content)) {
        for (const block of message.content) {
          const line2 = progressLine(block);
          if (line2) {
            deps.log(`${request.ticket}${line2.kind === "message" ? ":" : ""} ${line2.text}`, line2.kind);
            events.onProgress?.(line2);
          }
          lastAssistantText = messageText(block) || lastAssistantText;
        }
      }
      if (message && typeof message.id === "string" && usage && typeof usage === "object") {
        const model = typeof message.model === "string" && message.model ? message.model : request.model;
        const usd = costAt(messageUsage(usage), priceOrHighest(model));
        runEur.set(message.id, usd * (request.eurPerUsd ?? FALLBACK_EUR_PER_USD));
        const fromStream = request.usedBefore + [...runEur.values()].reduce((a, b) => a + b, 0);
        const total = Math.max(fromStream, request.spentFromLog?.(currentSession) ?? 0);
        if (!limitStop && total >= request.stopAt) {
          limitStop = true;
          deps.log(`${request.ticket}: ${total.toFixed(2)} \u20AC, doppelte Grenze (${request.stopAt.toFixed(2)} \u20AC) erreicht, Lauf wird beendet`);
          handle?.stop();
        }
      }
    } else if (event.type === "result") {
      resultError = event.is_error === true;
      resultText = typeof event.result === "string" ? event.result : "";
    }
  };
  const env = { ...process.env, CLAUDE_CODE_RETRY_WATCHDOG: "1" };
  handle = deps.spawnClaude(args, cwd, env, onLine);
  if (limitStop) handle.stop();
  const started = handle;
  const end = (async () => {
    const code = await started.done;
    await Promise.all(pending);
    const failed = resultError || code !== 0;
    const usageLimit = failed && isLimitText(resultText) ? { until: parseLimitReset(resultText, deps.now()) } : null;
    const result = { code, resultError, usageLimit, limitStop, sessionId: currentSession };
    if (modeMismatch) result.modeMismatch = modeMismatch;
    if (lastAssistantText) result.lastAssistantText = lastAssistantText;
    return result;
  })();
  return { handle: started, end };
}

// src/cli/lib/ki/settings.ts
init_ki_limit();
import { existsSync as existsSync24, readFileSync as readFileSync24 } from "fs";
import { homedir as homedir12 } from "os";
import { isAbsolute as isAbsolute2, join as join26, resolve as resolve9 } from "path";
var DEFAULT_BACKLOG_SINCE = "2026-12-23";
var SUPPORTED_SOURCES = ["claude"];
var BACKUP_PATHS = ["tasks", ".kandown"];
function expandHome(path, home = homedir12()) {
  if (path === "~") return home;
  if (path.startsWith("~/")) return join26(home, path.slice(2));
  return path;
}
function parseTime(value, fallback) {
  const time = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(asString(value) ?? "");
  return time ? [Number(time[1]), Number(time[2])] : fallback;
}
function asString(value) {
  return typeof value === "string" && value.trim() ? value.trim() : void 0;
}
function parseVm(raw) {
  if (!raw || typeof raw !== "object") return [];
  const { name: rawName, server, dirs, idleMinutes, checkSeconds } = raw;
  const name = asString(rawName);
  if (!name) return [];
  return [{
    name,
    server: asString(server) ?? `${name}-vm`,
    dirs: Array.isArray(dirs) ? dirs.filter((d) => typeof d === "string") : ["apps:/Applications:ro"],
    idleMinutes: typeof idleMinutes === "number" && idleMinutes > 0 ? idleMinutes : 10,
    checkSeconds: typeof checkSeconds === "number" && checkSeconds > 0 ? checkSeconds : 60
  }];
}
function loadKiSettings(kandownDir, home = homedir12()) {
  const projectRoot = resolve9(kandownDir, "..");
  const file = join26(kandownDir, "ki.json");
  const raw = existsSync24(file) ? JSON.parse(readFileSync24(file, "utf8")) : {};
  const toPath = (value) => {
    const expanded = expandHome(value, home);
    return isAbsolute2(expanded) ? expanded : resolve9(projectRoot, expanded);
  };
  const worktreeRoot = toPath(asString(raw.worktreeRoot) ?? "~/Entwicklung/ki");
  const repos = Array.isArray(raw.repos) ? raw.repos.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const r = entry;
    const key = asString(r.key);
    const path = asString(r.path);
    if (!key || !path) return [];
    const elements = Array.isArray(r.elements) ? r.elements.filter((e) => typeof e === "string") : "*";
    const open2 = asString(r.open);
    return [{ key, path: toPath(path), mainBranch: asString(r.mainBranch) ?? "main", elements, ...open2 ? { open: open2 } : {} }];
  }) : [{ key: "repo", path: projectRoot, mainBranch: "main", elements: "*" }];
  const poll = typeof raw.pollSeconds === "number" && raw.pollSeconds > 0 ? raw.pollSeconds : 60;
  const sources = {};
  const unknownSources = [];
  if (raw.quellen && typeof raw.quellen === "object") {
    for (const [name, count] of Object.entries(raw.quellen)) {
      if (typeof count !== "number" || !Number.isInteger(count) || count < 0) continue;
      if (SUPPORTED_SOURCES.includes(name)) sources[name] = count;
      else unknownSources.push(name);
    }
  }
  if (!Object.keys(sources).length && !unknownSources.length) sources.claude = 1;
  const max = raw.max_parallel_sessions;
  const maxParallelSessions = typeof max === "number" && Number.isInteger(max) && max >= 1 ? max : void 0;
  if (maxParallelSessions !== void 0) {
    for (const name of Object.keys(sources)) if (sources[name] > 0) sources[name] = maxParallelSessions;
  }
  const since = asString(raw.backlogAb);
  const backlogSince = since && /^\d{4}-\d{2}-\d{2}$/.test(since) ? since : DEFAULT_BACKLOG_SINCE;
  const vms = (Array.isArray(raw.vm) ? raw.vm : [raw.vm]).flatMap(parseVm);
  const [vm, ...moreVms] = vms.filter((v, i) => vms.findIndex((other) => other.name === v.name) === i);
  const rawBackup = raw.sicherung && typeof raw.sicherung === "object" ? raw.sicherung : {};
  const [backupName, backupEmail, tokenFile] = [asString(rawBackup.name), asString(rawBackup.email), asString(rawBackup.tokenDatei)];
  const [hour, minute] = parseTime(rawBackup.uhrzeit, [9, 0]);
  const backup = backupName && backupEmail && tokenFile ? {
    hour,
    minute,
    name: backupName,
    email: backupEmail,
    tokenFile: toPath(tokenFile),
    skip: Array.isArray(rawBackup.auslassen) ? rawBackup.auslassen.filter((p) => typeof p === "string" && p.trim() !== "") : []
  } : void 0;
  const rawFull = raw.volltests && typeof raw.volltests === "object" ? raw.volltests : {};
  const command = asString(rawFull.befehl);
  const fullRepo = asString(rawFull.repo) ? repos.find((r) => r.key === asString(rawFull.repo)) : repos.find((r) => r.elements === "*");
  const [fullHour, fullMinute] = parseTime(rawFull.uhrzeit, [3, 0]);
  const fullTests = command && fullRepo && vm ? { hour: fullHour, minute: fullMinute, repo: fullRepo, command } : void 0;
  return {
    worktreeRoot,
    stateDir: toPath(asString(raw.stateDir) ?? join26(worktreeRoot, ".laeufe")),
    repos,
    eurLimit: parseEurLimit(raw.euroGrenze) ?? DEFAULT_EUR_LIMIT,
    pollSeconds: poll,
    claudeProjectsDir: toPath(asString(raw.claudeProjectsDir) ?? "~/.claude/projects"),
    mcpServer: asString(raw.mcpServer) ?? "kandown",
    ...asString(raw.gitName) ? { gitName: asString(raw.gitName) } : {},
    ...asString(raw.gitEmail) ? { gitEmail: asString(raw.gitEmail) } : {},
    sources,
    ...maxParallelSessions !== void 0 ? { maxParallelSessions } : {},
    ...unknownSources.length ? { unknownSources } : {},
    backlogSince,
    ...vm ? { vm } : {},
    ...moreVms.length ? { moreVms } : {},
    ...backup ? { backup } : {},
    ...fullTests ? { fullTests } : {},
    model: asString(raw.modell) ?? asString(raw.model) ?? "claude-opus-5-5",
    effort: asString(raw.aufwand) ?? asString(raw.effort) ?? "high"
  };
}
function reposForElements(repos, elements) {
  const fallback = repos.find((r) => r.elements === "*");
  const picked = /* @__PURE__ */ new Set();
  const list = elements.length ? elements : [""];
  for (const element of list) {
    const lower = element.toLowerCase();
    const match = repos.find((r) => r.elements !== "*" && r.elements.some((e) => e.toLowerCase() === lower));
    const repo = match ?? fallback;
    if (repo) picked.add(repo);
  }
  return repos.filter((r) => picked.has(r));
}

// src/cli/lib/ki/live-run.ts
function isAlive(pid) {
  if (pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}
function liveRun(kandownDir, id, home = homedir13()) {
  const { stateDir } = loadKiSettings(kandownDir, home);
  const key = claudeProjectKey(resolve10(kandownDir, ".."));
  const file = new RunRegistry(stateDir, key).all().find((f) => f.ticket === id);
  if (!file || !isAlive(file.pid)) return null;
  return { since: file.started, lines: new ProgressFile(stateDir, key).read(id) };
}

// src/cli/lib/ki/workspace.ts
init_elements();
import { existsSync as existsSync25 } from "fs";
import { homedir as homedir14 } from "os";
import { isAbsolute as isAbsolute3, join as join27, relative } from "path";
init_board_reader();
function ticketProjects(kandownDir, id, home = homedir14()) {
  if (!findTaskPath(kandownDir, id)) return [];
  const settings = loadKiSettings(kandownDir, home);
  const elements = taskElements(readTask(kandownDir, id).frontmatter.element);
  return reposForElements(settings.repos, elements).flatMap((repo) => {
    const worktree = join27(settings.worktreeRoot, `${repo.key}-${id}`);
    if (!repo.open) {
      return isKandownCheckout(worktree) ? [{ key: repo.key, name: "Kandown", testBoard: true, file: worktree, boardFolder: testBoardFolder(settings.stateDir, id) }] : [];
    }
    const folder = existsSync25(worktree) ? worktree : repo.path;
    const file = join27(folder, repo.open);
    const inside = relative(folder, file);
    if (!inside || inside.startsWith("..") || isAbsolute3(inside)) return [];
    return [{ key: repo.key, name: repo.open.replace(/\/+$/, "").split("/").pop() ?? repo.open, file }];
  });
}
async function openTicketProject(project) {
  if (project.testBoard && project.boardFolder) return openTestBoard(project.file, project.boardFolder);
  if (!existsSync25(project.file)) throw new Error(`Not found: ${project.file}`);
  if (process.env.KANDOWN_NO_OPEN !== "1") openAttachment(project.file);
}

// src/cli/lib/server.ts
init_board_reader();
init_task_filename();
init_parser();
init_config2();

// src/cli/lib/agent/detect.ts
import { execFileSync as execFileSync3 } from "child_process";
var HARNESS_DEFS = [
  {
    id: "claude",
    name: "Claude Code",
    bin: "claude",
    protocol: "claude-stream-json",
    protocolArgs: [],
    permissionModes: { yolo: "native", "accept-edits": "native" },
    installHint: "npm install -g @anthropic-ai/claude-code"
  },
  {
    id: "codex",
    name: "OpenAI Codex",
    bin: "codex",
    protocol: "codex-exec-json",
    protocolArgs: [],
    // 📖 codex exec has no interactive approver: yolo maps onto its bypass
    // flags natively, accept-edits can only be approximated by the
    // workspace-write sandbox, so the UI treats it as advisory.
    permissionModes: { yolo: "native", "accept-edits": "advisory" },
    installHint: "npm install -g @openai/codex"
  },
  {
    id: "pi",
    name: "Pi",
    bin: "pi",
    protocol: "pi-rpc",
    protocolArgs: ["--mode", "rpc"],
    // 📖 pi is deliberately permission-free (its extensions own confirmations):
    // both modes are advisory, the diff is shown after the fact.
    permissionModes: { yolo: "advisory", "accept-edits": "advisory" },
    installHint: "https://github.com/badlogic/pi-mono"
  },
  {
    id: "opencode",
    name: "OpenCode",
    bin: "opencode",
    protocol: "acp",
    protocolArgs: ["acp"],
    // 📖 ACP agents decide per session: session/new reports the available
    // modes and the runtime upgrades support to native when a mode matches.
    permissionModes: { yolo: "advisory", "accept-edits": "advisory" },
    installHint: "https://opencode.ai"
  },
  {
    id: "gemini",
    name: "Gemini CLI",
    bin: "gemini",
    protocol: "acp",
    protocolArgs: ["--experimental-acp"],
    permissionModes: { yolo: "advisory", "accept-edits": "advisory" },
    installHint: "npm install -g @google/gemini-cli"
  }
];
function probeVersion(bin) {
  try {
    const out = execFileSync3(bin, ["--version"], {
      encoding: "utf8",
      timeout: 3e3,
      stdio: ["ignore", "pipe", "ignore"]
    });
    const first = out.split("\n").map((line) => line.trim()).find(Boolean);
    return first ? first.slice(0, 80) : null;
  } catch {
    return null;
  }
}
function detectHarnessesJSON() {
  return {
    harnesses: HARNESS_DEFS.map((def) => {
      const binPath = resolveBinPath(def.bin);
      return {
        id: def.id,
        name: def.name,
        bin: def.bin,
        protocol: def.protocol,
        binPath,
        version: binPath ? probeVersion(def.bin) : null,
        installed: binPath !== null,
        permissionModes: { ...def.permissionModes },
        installHint: def.installHint
      };
    })
  };
}
function getHarnessDef(id) {
  return HARNESS_DEFS.find((def) => def.id === id);
}
function resolveHarness(id) {
  const def = getHarnessDef(id);
  if (!def) return null;
  const binPath = resolveBinPath(def.bin);
  return binPath ? { def, binPath } : null;
}

// src/cli/lib/agent/agent-runtime.ts
import { spawn as spawn7 } from "child_process";
import { EventEmitter } from "events";
import { randomUUID } from "crypto";

// src/cli/lib/agent/types.ts
var EDIT_TOOL_NAMES = /* @__PURE__ */ new Set(["write", "edit", "multiedit", "notebookedit", "apply_patch", "apply-patch", "str_replace", "create", "patch"]);

// src/cli/lib/agent/tool-excerpt.ts
function truncateLine(value) {
  const line = value.replace(/\s+/g, " ").trim();
  return line.length > 80 ? `${line.slice(0, 79)}\u2026` : line;
}
function excerptFromToolInput(input) {
  if (input === null || input === void 0) return void 0;
  if (typeof input === "string") return input.trim() ? truncateLine(input) : void 0;
  if (typeof input !== "object" || Array.isArray(input)) return void 0;
  const record = input;
  const commandKeys = ["command", "cmd", "script"];
  for (const key of commandKeys) {
    if (typeof record[key] === "string" && record[key].trim()) {
      return truncateLine(record[key]);
    }
  }
  const pathKeys = ["path", "file_path", "filePath", "notebook_path", "target", "file"];
  for (const key of pathKeys) {
    if (typeof record[key] === "string" && record[key].trim()) {
      return truncateLine(record[key]);
    }
  }
  const queryKeys = ["query", "url", "pattern", "question"];
  for (const key of queryKeys) {
    if (typeof record[key] === "string" && record[key].trim()) {
      return truncateLine(record[key]);
    }
  }
  try {
    const json = JSON.stringify(record);
    if (json && json !== "{}") return truncateLine(json);
  } catch {
    return void 0;
  }
  return void 0;
}

// src/cli/lib/agent/adapters/claude-code.ts
function buildArgs(config, binPath) {
  const args = [
    binPath,
    "-p",
    config.prompt,
    "--output-format",
    "stream-json",
    "--verbose",
    "--permission-mode",
    config.permissionMode === "yolo" ? "bypassPermissions" : "acceptEdits"
  ];
  if (config.model) args.push("--model", config.model);
  if (config.resumeSessionId) args.push("--resume", config.resumeSessionId);
  return args;
}
function editPath(input) {
  if (input === null || typeof input !== "object") return null;
  const record = input;
  for (const key of ["file_path", "filePath", "path", "notebook_path"]) {
    if (typeof record[key] === "string" && record[key]) return record[key];
  }
  return null;
}
function parseLine(line, state) {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) return { events: [] };
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { events: [] };
  }
  if (parsed === null || typeof parsed !== "object") return { events: [] };
  const event = parsed;
  const events = [];
  if (event.type === "system" && event.subtype === "init" && !state.sessionStartedEmitted) {
    state.sessionStartedEmitted = true;
    state.harnessSessionId = typeof event.session_id === "string" ? event.session_id : void 0;
    state.model = typeof event.model === "string" ? event.model : void 0;
    events.push({
      type: "session_started",
      harnessSessionId: state.harnessSessionId ?? "",
      ...state.model ? { model: state.model } : {},
      permissionMode: state.permissionMode,
      permissionSupport: state.permissionSupport
    });
    return { events };
  }
  if (event.type === "assistant" && event.message && typeof event.message === "object") {
    const message = event.message;
    if (Array.isArray(message.content)) {
      for (const block of message.content) {
        if (block === null || typeof block !== "object") continue;
        const content = block;
        if (content.type === "text" && typeof content.text === "string" && content.text) {
          events.push({ type: "message_delta", text: content.text, partial: false, channel: "text" });
        } else if (content.type === "tool_use") {
          const toolName = typeof content.name === "string" ? content.name : "tool";
          const path = editPath(content.input);
          const summary = excerptFromToolInput(content.input);
          events.push({
            type: "tool_started",
            toolCallId: typeof content.id === "string" ? content.id : void 0,
            toolName,
            ...summary ? { summary } : {}
          });
          if (path && EDIT_TOOL_NAMES.has(toolName.toLowerCase())) {
            events.push({ type: "file_changed", path });
          }
        }
      }
    }
    return { events };
  }
  if (event.type === "user" && event.message && typeof event.message === "object") {
    const message = event.message;
    if (Array.isArray(message.content)) {
      for (const block of message.content) {
        if (block === null || typeof block !== "object") continue;
        const content = block;
        if (content.type === "tool_result") {
          events.push({
            type: "tool_finished",
            toolCallId: typeof content.tool_use_id === "string" ? content.tool_use_id : void 0,
            ok: content.is_error !== true
          });
        }
      }
    }
    return { events };
  }
  if (event.type === "result") {
    if (event.usage && typeof event.usage === "object") {
      const usage = event.usage;
      events.push({
        type: "usage",
        inputTokens: typeof usage.input_tokens === "number" ? usage.input_tokens : void 0,
        outputTokens: typeof usage.output_tokens === "number" ? usage.output_tokens : void 0,
        cachedInputTokens: typeof usage.cache_read_input_tokens === "number" ? usage.cache_read_input_tokens : void 0,
        costUsd: typeof event.total_cost_usd === "number" ? event.total_cost_usd : void 0
      });
    }
    events.push({
      type: "turn_completed",
      stopReason: typeof event.subtype === "string" ? event.subtype : void 0
    });
    return { events };
  }
  return { events };
}
var claudeCodeAdapter = {
  protocol: "claude-stream-json",
  buildArgs,
  parseLine: (line, state) => parseLine(line, state)
};

// src/cli/lib/agent/adapters/codex.ts
function buildArgs2(config, binPath) {
  const modeFlags = config.permissionMode === "yolo" ? ["--dangerously-bypass-approvals-and-sandbox"] : ["--sandbox", "workspace-write"];
  const modelFlags = config.model ? ["-m", config.model] : [];
  const jsonAndCheck = ["--json", "--skip-git-repo-check"];
  if (config.resumeSessionId) {
    return [binPath, "exec", "resume", config.resumeSessionId, ...jsonAndCheck, ...modeFlags, ...modelFlags, config.prompt];
  }
  return [binPath, "exec", ...jsonAndCheck, ...modeFlags, ...modelFlags, config.prompt];
}
function itemFields(item) {
  const empty = { type: "", paths: [] };
  if (item === null || typeof item !== "object") return empty;
  const record = item;
  const type = typeof record.type === "string" ? record.type : "";
  const paths = [];
  if (Array.isArray(record.changes)) {
    for (const change of record.changes) {
      if (change && typeof change === "object" && typeof change.path === "string") {
        paths.push(change.path);
      }
    }
  }
  return {
    type,
    id: typeof record.id === "string" ? record.id : void 0,
    text: typeof record.text === "string" ? record.text : void 0,
    command: typeof record.command === "string" ? record.command : void 0,
    exitCode: typeof record.exit_code === "number" ? record.exit_code : void 0,
    paths
  };
}
function parseLine2(line, state) {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) return { events: [] };
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { events: [] };
  }
  if (parsed === null || typeof parsed !== "object") return { events: [] };
  const event = parsed;
  const events = [];
  if (event.type === "thread.started" && !state.sessionStartedEmitted) {
    state.sessionStartedEmitted = true;
    state.harnessSessionId = typeof event.thread_id === "string" ? event.thread_id : void 0;
    events.push({
      type: "session_started",
      harnessSessionId: state.harnessSessionId ?? "",
      permissionMode: state.permissionMode,
      permissionSupport: state.permissionSupport
    });
    return { events };
  }
  if ((event.type === "item.started" || event.type === "item.completed") && event.item !== void 0) {
    const item = itemFields(event.item);
    if (event.type === "item.started" && item.type === "command_execution") {
      events.push({
        type: "tool_started",
        toolCallId: item.id,
        toolName: "command",
        ...item.command ? { summary: item.command } : {}
      });
      return { events };
    }
    if (event.type === "item.completed") {
      if (item.type === "agent_message" && item.text) {
        events.push({ type: "message_delta", text: item.text, partial: false, channel: "text" });
      } else if (item.type === "command_execution") {
        events.push({
          type: "tool_finished",
          toolCallId: item.id,
          toolName: "command",
          ok: item.exitCode === void 0 ? true : item.exitCode === 0,
          ...item.command ? { summary: item.command } : {}
        });
      } else if (item.type === "file_change") {
        for (const path of item.paths) events.push({ type: "file_changed", path });
      } else if (item.type === "error") {
        events.push({ type: "error", message: item.text ?? "codex item failed", fatal: false });
      }
      return { events };
    }
    return { events };
  }
  if (event.type === "turn.completed") {
    if (event.usage && typeof event.usage === "object") {
      const usage = event.usage;
      events.push({
        type: "usage",
        inputTokens: typeof usage.input_tokens === "number" ? usage.input_tokens : void 0,
        outputTokens: typeof usage.output_tokens === "number" ? usage.output_tokens : void 0,
        cachedInputTokens: typeof usage.cached_input_tokens === "number" ? usage.cached_input_tokens : void 0
      });
    }
    events.push({ type: "turn_completed" });
    return { events };
  }
  if (event.type === "turn.failed") {
    const error = event.error;
    const message = error && typeof error.message === "string" ? error.message : "codex turn failed";
    events.push({ type: "error", message, fatal: true });
    return { events };
  }
  if (event.type === "error" && typeof event.message === "string") {
    events.push({ type: "error", message: event.message, fatal: false });
    return { events };
  }
  return { events };
}
var codexAdapter = {
  protocol: "codex-exec-json",
  buildArgs: buildArgs2,
  parseLine: (line, state) => parseLine2(line, state)
};

// src/cli/lib/agent/adapters/pi.ts
function buildArgs3(config, binPath) {
  return config.model ? [binPath, "--mode", "rpc", "--model", config.model] : [binPath, "--mode", "rpc"];
}
function initialStdin(config) {
  const lines = [];
  if (config.resumeSessionId) {
    lines.push(JSON.stringify({ type: "switch_session", sessionPath: config.resumeSessionId }));
  }
  lines.push(JSON.stringify({ id: "kandown-state", type: "get_state" }));
  lines.push(JSON.stringify({ id: "kandown-prompt-1", type: "prompt", message: config.prompt }));
  return lines;
}
function onStop() {
  return [JSON.stringify({ type: "abort" })];
}
function argsPath(args) {
  if (args === null || typeof args !== "object") return null;
  const record = args;
  for (const key of ["path", "file_path", "filePath", "file", "target"]) {
    if (typeof record[key] === "string" && record[key]) return record[key];
  }
  return null;
}
function parseMessageUpdate(event, events) {
  if (event.usage && typeof event.usage === "object") {
    const usage = event.usage;
    const cost = usage.cost && typeof usage.cost === "object" ? usage.cost : void 0;
    events.push({
      type: "usage",
      inputTokens: typeof usage.input === "number" ? usage.input : void 0,
      outputTokens: typeof usage.output === "number" ? usage.output : void 0,
      cachedInputTokens: typeof usage.cacheRead === "number" ? usage.cacheRead : void 0,
      costUsd: cost && typeof cost.total === "number" ? cost.total : void 0
    });
  }
  const delta = event.assistantMessageEvent && typeof event.assistantMessageEvent === "object" ? event.assistantMessageEvent : void 0;
  if (!delta) return;
  switch (delta.type) {
    case "text_delta":
      if (typeof delta.delta === "string") {
        events.push({ type: "message_delta", text: delta.delta, partial: true, channel: "text" });
      }
      break;
    case "thinking_delta":
      if (typeof delta.delta === "string") {
        events.push({ type: "message_delta", text: delta.delta, partial: true, channel: "thinking" });
      }
      break;
    case "toolcall_start":
      events.push({
        type: "tool_started",
        toolCallId: typeof delta.id === "string" ? delta.id : void 0,
        toolName: typeof delta.toolName === "string" ? delta.toolName : "tool"
      });
      break;
    default:
      break;
  }
}
function parseLine3(line, state) {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) return { events: [] };
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { events: [] };
  }
  if (parsed === null || typeof parsed !== "object") return { events: [] };
  const event = parsed;
  const events = [];
  if (event.type === "response") {
    if (event.command === "get_state" && event.success === true && !state.sessionStartedEmitted) {
      const data = event.data && typeof event.data === "object" ? event.data : {};
      state.sessionStartedEmitted = true;
      state.harnessSessionId = typeof data.sessionId === "string" ? data.sessionId : void 0;
      const model = data.model && typeof data.model === "object" ? data.model : void 0;
      state.model = model && typeof model.id === "string" ? model.id : void 0;
      events.push({
        type: "session_started",
        harnessSessionId: state.harnessSessionId ?? "",
        ...state.model ? { model: state.model } : {},
        permissionMode: state.permissionMode,
        permissionSupport: state.permissionSupport
      });
      return { events };
    }
    if (event.success === false) {
      const message = typeof event.error === "string" ? event.error : `pi command failed: ${String(event.command ?? "unknown")}`;
      events.push({ type: "error", message, fatal: event.command === "prompt" });
      return { events };
    }
    return { events };
  }
  if (event.type === "agent_start") {
    state.busy = true;
    return { events };
  }
  if (event.type === "agent_settled") {
    state.busy = false;
    return { events };
  }
  if (event.type === "message_update") {
    parseMessageUpdate(event, events);
    return { events };
  }
  if (event.type === "tool_execution_start") {
    const toolName = typeof event.toolName === "string" ? event.toolName : "tool";
    const summary = excerptFromToolInput(event.args);
    events.push({
      type: "tool_started",
      toolCallId: typeof event.toolCallId === "string" ? event.toolCallId : void 0,
      toolName,
      ...summary ? { summary } : {}
    });
    const path = argsPath(event.args);
    if (path && EDIT_TOOL_NAMES.has(toolName.toLowerCase())) {
      events.push({ type: "file_changed", path });
    }
    return { events };
  }
  if (event.type === "tool_execution_end") {
    const toolName = typeof event.toolName === "string" ? event.toolName : void 0;
    events.push({
      type: "tool_finished",
      toolCallId: typeof event.toolCallId === "string" ? event.toolCallId : void 0,
      ...toolName ? { toolName } : {},
      ok: event.isError !== true
    });
    const path = argsPath(event.args);
    if (path && toolName && EDIT_TOOL_NAMES.has(toolName.toLowerCase())) {
      events.push({ type: "file_changed", path });
    }
    return { events };
  }
  if (event.type === "turn_end") {
    events.push({ type: "turn_completed" });
    return { events };
  }
  if (event.type === "extension_error") {
    const message = typeof event.error === "string" ? event.error : "pi extension error";
    events.push({ type: "error", message, fatal: false });
    return { events };
  }
  return { events };
}
var piAdapter = {
  protocol: "pi-rpc",
  buildArgs: buildArgs3,
  initialStdin,
  parseLine: (line, state) => parseLine3(line, state),
  onStop
};

// src/cli/lib/agent/adapters/acp.ts
var JSONRPC_VERSION = "2.0";
var MODEL_FLAG_BY_HARNESS = {
  gemini: ["--model"]
};
function buildArgs4(config, binPath) {
  const args = [binPath, ...config.protocolArgs ?? []];
  const modelFlag = config.model ? MODEL_FLAG_BY_HARNESS[config.harnessId] : void 0;
  if (config.model && modelFlag) args.push(...modelFlag, config.model);
  return args;
}
function initialStdin2() {
  return [JSON.stringify({
    jsonrpc: JSONRPC_VERSION,
    id: 1,
    method: "initialize",
    params: { protocolVersion: 1, clientCapabilities: {} }
  })];
}
function matchModeId(modeId, mode) {
  const normalized = modeId.toLowerCase().replace(/[\s_-]/g, "");
  if (mode === "yolo") return /yolo|bypass|danger|fullaccess/.test(normalized);
  return /accept|edit|autowrite|write/.test(normalized);
}
function promptRequest(sessionId, id, prompt) {
  return JSON.stringify({
    jsonrpc: JSONRPC_VERSION,
    id,
    method: "session/prompt",
    params: { sessionId, prompt: [{ type: "text", text: prompt }] }
  });
}
function parseSessionUpdate(update, events) {
  const kind = typeof update.sessionUpdate === "string" ? update.sessionUpdate : "";
  if (kind === "agent_message_chunk") {
    const content = update.content && typeof update.content === "object" ? update.content : void 0;
    if (content && typeof content.text === "string" && content.text) {
      events.push({ type: "message_delta", text: content.text, partial: true, channel: "text" });
    }
  } else if (kind === "agent_thought_chunk") {
    const content = update.content && typeof update.content === "object" ? update.content : void 0;
    if (content && typeof content.text === "string" && content.text) {
      events.push({ type: "message_delta", text: content.text, partial: true, channel: "thinking" });
    }
  } else if (kind === "tool_call") {
    const summary = excerptFromToolInput(update.rawInput);
    events.push({
      type: "tool_started",
      toolCallId: typeof update.toolCallId === "string" ? update.toolCallId : void 0,
      toolName: typeof update.title === "string" ? update.title : "tool",
      ...summary ? { summary } : {}
    });
  } else if (kind === "tool_call_update") {
    const status = typeof update.status === "string" ? update.status : void 0;
    if (status === "completed" || status === "failed") {
      events.push({
        type: "tool_finished",
        toolCallId: typeof update.toolCallId === "string" ? update.toolCallId : void 0,
        ok: status === "completed"
      });
    }
  }
}
function parseLine4(line, state, config) {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) return { events: [] };
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { events: [] };
  }
  if (parsed === null || typeof parsed !== "object") return { events: [] };
  const message = parsed;
  const events = [];
  const outbound = [];
  if (message.id === 1 && message.method === void 0 && message.result !== void 0) {
    if (config.resumeSessionId && !state.acpResumeFailed) {
      state.acpAwaitingLoad = true;
      outbound.push(JSON.stringify({
        jsonrpc: JSONRPC_VERSION,
        id: 2,
        method: "session/load",
        params: { sessionId: config.resumeSessionId, cwd: config.projectRoot, mcpServers: [] }
      }));
    } else {
      outbound.push(JSON.stringify({
        jsonrpc: JSONRPC_VERSION,
        id: 2,
        method: "session/new",
        params: { cwd: config.projectRoot, mcpServers: [] }
      }));
    }
    return { events, outbound };
  }
  if (message.id === 2 && message.method === void 0 && message.error !== void 0 && message.error !== null) {
    if (state.acpAwaitingLoad) {
      state.acpAwaitingLoad = false;
      state.acpResumeFailed = true;
      events.push({
        type: "error",
        message: "Could not restore the previous session; starting a fresh one.",
        fatal: false
      });
      outbound.push(JSON.stringify({
        jsonrpc: JSONRPC_VERSION,
        id: 2,
        method: "session/new",
        params: { cwd: config.projectRoot, mcpServers: [] }
      }));
      return { events, outbound };
    }
    events.push({ type: "error", message: `ACP session could not be created: ${JSON.stringify(message.error)}`, fatal: true });
    return { events };
  }
  if (message.id === 2 && message.method === void 0 && message.result !== void 0) {
    const result = message.result && typeof message.result === "object" ? message.result : {};
    const wasLoad = state.acpAwaitingLoad === true;
    state.acpAwaitingLoad = false;
    state.acpSessionId = typeof result.sessionId === "string" ? result.sessionId : wasLoad ? config.resumeSessionId : void 0;
    state.harnessSessionId = state.acpSessionId;
    state.acpNextRequestId = 3;
    const modes = result.modes && typeof result.modes === "object" ? result.modes : void 0;
    const available = Array.isArray(modes?.availableModes) ? modes.availableModes : [];
    let matchedModeId = null;
    for (const mode of available) {
      const modeId = mode && typeof mode === "object" && typeof mode.id === "string" ? mode.id : "";
      if (modeId && matchModeId(modeId, state.permissionMode)) {
        matchedModeId = modeId;
        break;
      }
    }
    if (matchedModeId && state.acpSessionId) {
      state.permissionSupport = "native";
      outbound.push(JSON.stringify({
        jsonrpc: JSONRPC_VERSION,
        method: "session/set_mode",
        params: { sessionId: state.acpSessionId, modeId: matchedModeId }
      }));
    }
    if (state.acpSessionId && config.model) {
      const configOptions = Array.isArray(result.configOptions) ? result.configOptions : [];
      const modelOption = configOptions.find((option) => {
        return option && typeof option === "object" && option.id === "model";
      });
      const current = typeof modelOption?.currentValue === "string" ? modelOption.currentValue : void 0;
      if (modelOption && current !== config.model) {
        const configRequestId = state.acpNextRequestId;
        state.acpNextRequestId += 1;
        state.acpConfigOptionPendingId = configRequestId;
        outbound.push(JSON.stringify({
          jsonrpc: JSONRPC_VERSION,
          id: configRequestId,
          method: "session/set_config_option",
          params: { sessionId: state.acpSessionId, configId: "model", value: config.model }
        }));
      }
    }
    if (state.acpSessionId) {
      state.acpPendingPromptId = state.acpNextRequestId;
      state.acpNextRequestId += 1;
      outbound.push(promptRequest(state.acpSessionId, state.acpPendingPromptId, config.prompt));
    }
    state.sessionStartedEmitted = true;
    events.push({
      type: "session_started",
      harnessSessionId: state.harnessSessionId ?? "",
      permissionMode: state.permissionMode,
      permissionSupport: state.permissionSupport
    });
    return { events, outbound };
  }
  if (message.method === void 0 && message.id !== void 0 && message.id === state.acpConfigOptionPendingId) {
    state.acpConfigOptionPendingId = void 0;
    if (message.error !== void 0 && message.error !== null) {
      events.push({
        type: "error",
        message: `The model pick was not applied (${JSON.stringify(message.error)}); the session keeps the agent default.`,
        fatal: false
      });
    }
    return { events };
  }
  if (message.method === void 0 && message.id !== void 0 && message.id === state.acpPendingPromptId) {
    state.acpPendingPromptId = void 0;
    if (message.error !== void 0 && message.error !== null) {
      events.push({ type: "error", message: `ACP prompt failed: ${JSON.stringify(message.error)}`, fatal: true });
      return { events };
    }
    const result = message.result && typeof message.result === "object" ? message.result : {};
    events.push({ type: "turn_completed", stopReason: typeof result.stopReason === "string" ? result.stopReason : void 0 });
    return { events };
  }
  if (message.method !== void 0 && message.id !== void 0) {
    if (message.method === "session/request_permission") {
      const params = message.params && typeof message.params === "object" ? message.params : {};
      const options = Array.isArray(params.options) ? params.options : [];
      let optionId;
      for (const kind of ["allow_once", "allow_always"]) {
        for (const option of options) {
          const record = option && typeof option === "object" ? option : {};
          if (record.kind === kind && typeof record.optionId === "string") {
            optionId = record.optionId;
            break;
          }
        }
        if (optionId) break;
      }
      outbound.push(JSON.stringify({
        jsonrpc: JSONRPC_VERSION,
        id: message.id,
        result: {
          outcome: optionId ? { outcome: "selected", optionId } : { outcome: "cancelled" }
        }
      }));
      return { events, outbound };
    }
    outbound.push(JSON.stringify({
      jsonrpc: JSONRPC_VERSION,
      id: message.id,
      error: { code: -32601, message: `kandown does not implement ${String(message.method)}` }
    }));
    return { events, outbound };
  }
  if (message.method === "session/update" && message.params && typeof message.params === "object") {
    const params = message.params;
    const update = params.update && typeof params.update === "object" ? params.update : void 0;
    if (update) parseSessionUpdate(update, events);
    return { events };
  }
  return { events };
}
function isEditLikePermissionKind(kind) {
  return /edit|write|create|patch|delete|move|rename/.test(kind.toLowerCase());
}
function extractPermissionRequest(line) {
  if (!line.includes("session/request_permission")) return null;
  let parsed;
  try {
    parsed = JSON.parse(line.trim());
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object") return null;
  const message = parsed;
  if (message.method !== "session/request_permission") return null;
  if (message.id === void 0 || message.id === null) return null;
  const params = message.params && typeof message.params === "object" ? message.params : {};
  const toolCall = params.toolCall && typeof params.toolCall === "object" ? params.toolCall : {};
  const kind = typeof toolCall.kind === "string" ? toolCall.kind : "unknown";
  return {
    requestId: message.id,
    toolCallId: typeof toolCall.toolCallId === "string" ? toolCall.toolCallId : void 0,
    title: typeof toolCall.title === "string" && toolCall.title.trim() ? toolCall.title : `Permission: ${kind}`,
    kind,
    options: Array.isArray(params.options) ? params.options : []
  };
}
function buildPermissionResponse(request, approve) {
  const wantedKinds = approve ? ["allow_once", "allow_always"] : ["reject_once", "reject_always"];
  let optionId;
  for (const kind of wantedKinds) {
    for (const option of request.options) {
      const record = option && typeof option === "object" ? option : {};
      if (record.kind === kind && typeof record.optionId === "string") {
        optionId = record.optionId;
        break;
      }
    }
    if (optionId) break;
  }
  return JSON.stringify({
    jsonrpc: JSONRPC_VERSION,
    id: request.requestId,
    result: {
      outcome: optionId ? { outcome: "selected", optionId } : { outcome: "cancelled" }
    }
  });
}
var acpAdapter = {
  protocol: "acp",
  buildArgs: buildArgs4,
  initialStdin: () => initialStdin2(),
  parseLine: parseLine4,
  extractPermissionRequest,
  // 📖 yolo keeps the parseLine auto-allow. accept-edits routes edit-like
  // requests to the kandown approval sheet; reads and unknown kinds stay on
  // the auto-allow path so a session is never blocked on trivia.
  onPermissionRequest(state, request) {
    if (state.permissionMode === "accept-edits" && isEditLikePermissionKind(request.kind)) return "route";
    return "allow";
  }
};

// src/cli/lib/agent/agent-runtime.ts
var MAX_SESSIONS = 50;
var EVENT_BUFFER_LIMIT = 500;
var ADAPTERS = {
  "claude-stream-json": claudeCodeAdapter,
  "codex-exec-json": codexAdapter,
  "pi-rpc": piAdapter,
  "acp": acpAdapter
};
var sessions = /* @__PURE__ */ new Map();
function createLineSplitter(onLine) {
  let buffer = "";
  return {
    push(chunk) {
      buffer += chunk;
      let index = buffer.indexOf("\n");
      while (index !== -1) {
        const line = buffer.slice(0, index).replace(/\r$/, "");
        buffer = buffer.slice(index + 1);
        onLine(line);
        index = buffer.indexOf("\n");
      }
    },
    flush() {
      if (buffer.trim()) onLine(buffer.replace(/\r$/, ""));
      buffer = "";
    }
  };
}
function meta(record) {
  return { sessionId: record.info.id, harnessId: record.info.harnessId, timestamp: (/* @__PURE__ */ new Date()).toISOString() };
}
function finiteOrZero(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
function recordEvent(record, event) {
  if (event.type === "usage") {
    const totals = record.info.usageTotals ?? { tokens: 0, costUsd: 0 };
    totals.tokens += finiteOrZero(event.inputTokens) + finiteOrZero(event.outputTokens) + finiteOrZero(event.cachedInputTokens);
    totals.costUsd += finiteOrZero(event.costUsd);
    record.info.usageTotals = totals;
  }
  record.buffer.push(event);
  if (record.buffer.length > EVENT_BUFFER_LIMIT) record.buffer.shift();
  record.emitter.emit("event", event);
}
function snapshotInfo(record) {
  return {
    ...record.info,
    ...record.info.usageTotals ? { usageTotals: { ...record.info.usageTotals } } : {}
  };
}
function handleLine(record, line) {
  if (!line.trim()) return;
  const routable = record.adapter;
  const permission = routable.extractPermissionRequest?.(line) ?? null;
  if (permission && record.permissionHandler && !record.config.skillAutoApply && routable.onPermissionRequest?.(record.state, permission) === "route") {
    record.permissionHandler(permission);
    return;
  }
  let result;
  try {
    result = record.adapter.parseLine(line, record.state, record.config);
  } catch (error) {
    recordEvent(record, {
      type: "error",
      message: `adapter parse failure: ${error instanceof Error ? error.message : String(error)}`,
      fatal: false,
      ...meta(record)
    });
    return;
  }
  let turnJustCompleted = false;
  for (const event of result.events ?? []) {
    if (event.type === "session_started") {
      record.info.harnessSessionId = event.harnessSessionId || record.state.harnessSessionId;
    }
    if (event.type === "turn_completed") {
      record.turnSeen = true;
      turnJustCompleted = true;
    }
    recordEvent(record, { ...event, ...meta(record) });
  }
  if (result.outbound && record.child?.stdin && !record.child.stdin.destroyed) {
    for (const line2 of result.outbound) record.child.stdin.write(`${line2}
`);
  }
  if (turnJustCompleted && record.pendingAcp.length > 0 && record.child?.stdin && !record.child.stdin.destroyed) {
    const queued = record.pendingAcp.splice(0);
    const last = queued[queued.length - 1];
    if (last) record.state.acpPendingPromptId = last.id;
    for (const entry of queued) record.child.stdin.write(`${entry.line}
`);
  }
}
function attachChild(record, child) {
  record.child = child;
  const splitter = createLineSplitter((line) => handleLine(record, line));
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (chunk) => splitter.push(chunk));
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (chunk) => {
    record.stderrTail = `${record.stderrTail}${chunk}`.slice(-2e3);
  });
  const finish = (reason, code) => {
    splitter.flush();
    record.child = null;
    record.state.busy = false;
    record.info.exitCode = code;
    record.permissionHandler = null;
    record.pendingAcp = [];
    if (reason === "crash" && !record.turnSeen && record.stderrTail.trim()) {
      recordEvent(record, {
        type: "error",
        message: record.stderrTail.trim().split("\n").slice(-3).join("\n"),
        fatal: true,
        ...meta(record)
      });
    }
    record.info.status = reason === "crash" ? "failed" : reason === "user" ? "stopped" : "completed";
    recordEvent(record, { type: "stopped", reason, exitCode: code, ...meta(record) });
  };
  child.on("error", (error) => {
    recordEvent(record, {
      type: "error",
      message: `failed to start ${record.info.harnessId}: ${error.message}`,
      fatal: true,
      ...meta(record)
    });
    if (record.child === child) finish("crash", null);
  });
  child.on("close", (code) => {
    if (record.stopRequested) finish("user", code);
    else if (code === 0) finish("exit", code);
    else finish("crash", code);
  });
}
function startChild(record) {
  const config = record.config;
  const argv = record.adapter.buildArgs(config, record.resolvedBinPath);
  const child = spawn7(argv[0], argv.slice(1), {
    cwd: config.projectRoot,
    env: { ...process.env },
    stdio: ["pipe", "pipe", "pipe"]
  });
  attachChild(record, child);
  const initial = record.adapter.initialStdin?.(config) ?? [];
  if (initial.length > 0) {
    child.once("spawn", () => {
      for (const line of initial) child.stdin?.write(`${line}
`);
    });
  }
}
function evictIfNeeded() {
  if (sessions.size < MAX_SESSIONS) return;
  const settled = [...sessions.values()].filter((record) => record.info.status !== "starting" && record.info.status !== "running").sort((a, b) => a.info.startedAt.localeCompare(b.info.startedAt));
  if (settled.length > 0) sessions.delete(settled[0].info.id);
  else {
    const oldest = sessions.keys().next();
    if (!oldest.done) sessions.delete(oldest.value);
  }
}
function createAgentSession(config) {
  const resolved = resolveHarness(config.harnessId);
  if (!resolved) {
    throw new Error(`Harness "${config.harnessId}" is not installed or unknown.`);
  }
  const adapter = ADAPTERS[resolved.def.protocol];
  if (!adapter) {
    throw new Error(`No adapter for protocol "${resolved.def.protocol}".`);
  }
  evictIfNeeded();
  const record = {
    info: {
      id: `ses_${randomUUID().slice(0, 8)}`,
      harnessId: config.harnessId,
      status: "starting",
      startedAt: (/* @__PURE__ */ new Date()).toISOString(),
      usageTotals: { tokens: 0, costUsd: 0 },
      ...config.model ? { model: config.model } : {}
    },
    config: { ...config, protocolArgs: [...resolved.def.protocolArgs] },
    adapter,
    state: {
      permissionMode: config.permissionMode,
      // 📖 Detection-level support; ACP upgrades this per session when a
      // matching mode is reported by session/new.
      permissionSupport: resolved.def.permissionModes[config.permissionMode]
    },
    emitter: new EventEmitter(),
    buffer: [],
    child: null,
    stopRequested: false,
    turnSeen: false,
    stderrTail: "",
    resolvedBinPath: resolved.binPath,
    permissionHandler: null,
    pendingAcp: []
  };
  sessions.set(record.info.id, record);
  startChild(record);
  return snapshotInfo(record);
}
function listAgentSessions() {
  return [...sessions.values()].map(snapshotInfo);
}
function getAgentSession(id) {
  const record = sessions.get(id);
  return record ? snapshotInfo(record) : void 0;
}
function subscribeAgentSession(id, listener) {
  const record = sessions.get(id);
  if (!record) return null;
  for (const event of record.buffer) listener(event);
  record.emitter.on("event", listener);
  return () => record.emitter.off("event", listener);
}
function promptAcpSession(sessionId, id, text) {
  return JSON.stringify({
    jsonrpc: "2.0",
    id,
    method: "session/prompt",
    params: { sessionId, prompt: [{ type: "text", text }] }
  });
}
function piFollowUpCommand(message, busy, delivery, promptId) {
  if (delivery === "steer" && busy) {
    return JSON.stringify({ type: "steer", message });
  }
  return JSON.stringify(
    busy ? { type: "prompt", message, streamingBehavior: "followUp" } : { id: promptId, type: "prompt", message }
  );
}
function queueAcpPrompt(record, text) {
  const sessionId = record.state.acpSessionId;
  if (!sessionId) return;
  const nextId = record.state.acpNextRequestId ?? 3;
  record.state.acpNextRequestId = nextId + 1;
  record.pendingAcp.push({ id: nextId, line: promptAcpSession(sessionId, nextId, text) });
}
function sendToSession(id, text, delivery) {
  const record = sessions.get(id);
  if (!record) return { ok: false, error: "Unknown session" };
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: "Message is empty" };
  if (record.child?.stdin && !record.child.stdin.destroyed) {
    if (record.adapter === piAdapter) {
      record.child.stdin.write(`${piFollowUpCommand(trimmed, record.state.busy === true, delivery, `kandown-prompt-${Date.now()}`)}
`);
      return { ok: true };
    }
    if (record.adapter === acpAdapter && record.state.acpSessionId) {
      if (delivery === "queue") {
        queueAcpPrompt(record, trimmed);
        return { ok: true };
      }
      const nextId = record.state.acpNextRequestId ?? 3;
      record.state.acpNextRequestId = nextId + 1;
      record.state.acpPendingPromptId = nextId;
      record.child.stdin.write(`${promptAcpSession(record.state.acpSessionId, nextId, trimmed)}
`);
      return { ok: true };
    }
    return { ok: false, error: "This harness is one-shot; wait for the turn to finish." };
  }
  if (record.info.status === "completed" || record.info.status === "stopped" || record.info.status === "failed") {
    if (!record.info.harnessSessionId) {
      return { ok: false, error: "The harness never reported a session id; resume is impossible." };
    }
    record.config.prompt = trimmed;
    record.config.resumeSessionId = record.info.harnessSessionId;
    record.stopRequested = false;
    record.turnSeen = false;
    record.stderrTail = "";
    record.info.status = "running";
    try {
      startChild(record);
    } catch (error) {
      record.info.status = "failed";
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    return { ok: true };
  }
  return { ok: false, error: `Session is ${record.info.status}; cannot send now.` };
}
function setAgentPermissionHandler(sessionId, handler) {
  const record = sessions.get(sessionId);
  if (!record) return false;
  record.permissionHandler = handler;
  return true;
}
function deliverRawLine(sessionId, line) {
  const record = sessions.get(sessionId);
  if (!record?.child?.stdin || record.child.stdin.destroyed) return false;
  record.child.stdin.write(`${line}
`);
  return true;
}
function stopAgentSession(id) {
  const record = sessions.get(id);
  if (!record) return false;
  record.stopRequested = true;
  if (record.child) {
    const goodbye = record.adapter.onStop?.(record.state) ?? [];
    if (record.child.stdin && !record.child.stdin.destroyed) {
      for (const line of goodbye) record.child.stdin.write(`${line}
`);
    }
    const child = record.child;
    setTimeout(() => {
      if (record.child === child && child.exitCode === null && !child.killed) {
        child.kill("SIGTERM");
      }
    }, 3e3);
  } else {
    record.info.status = "stopped";
    recordEvent(record, { type: "stopped", reason: "user", exitCode: null, ...meta(record) });
  }
  return true;
}

// src/cli/lib/agent/permission-queue.ts
import { randomUUID as randomUUID2 } from "crypto";
function createPermissionQueue() {
  const bySession = /* @__PURE__ */ new Map();
  return {
    push(entry) {
      const stored = {
        ...entry,
        permissionId: entry.permissionId ?? `perm_${randomUUID2()}`
      };
      const list = bySession.get(stored.sessionId) ?? [];
      list.push(stored);
      bySession.set(stored.sessionId, list);
      return stored;
    },
    listPending(sessionId) {
      return (bySession.get(sessionId) ?? []).map((entry) => ({
        permissionId: entry.permissionId,
        title: entry.title,
        kind: entry.kind
      }));
    },
    resolve(sessionId, permissionId, approve) {
      const list = bySession.get(sessionId);
      if (!list) return false;
      const index = list.findIndex((entry2) => entry2.permissionId === permissionId);
      if (index === -1) return false;
      const [entry] = list.splice(index, 1);
      if (list.length === 0) bySession.delete(sessionId);
      try {
        entry.respond(approve ? "allow" : "reject");
      } catch {
      }
      return true;
    },
    clearSession(sessionId) {
      bySession.delete(sessionId);
    },
    pendingCount() {
      let total = 0;
      for (const list of bySession.values()) total += list.length;
      return total;
    }
  };
}

// src/cli/lib/agent/orchestrator.ts
init_config();
init_dependencies();
init_board_reader();
init_config2();
var AUTOPOLL_INTERVAL_MS = 5e3;
var MIN_PARALLEL2 = 1;
var MAX_PARALLEL2 = 8;
function boardWithTerminal(terminal) {
  return {
    board: {
      columns: [terminal],
      defaultPriority: "P3",
      defaultOwnerType: "human",
      columnMeta: { [terminal]: { role: "terminal" } },
      stackDefaultState: "collapsed"
    }
  };
}
function isTerminalTaskStatus(task, terminal) {
  const status = String(task.status ?? "").toLowerCase();
  return status === terminal.toLowerCase() || status === "archived" || task.archived === true || task.archived === "true";
}
function computeReadyTasks(tasks, terminal, liveTaskIds = []) {
  const excluded = new Set(liveTaskIds);
  const resolution = resolveDependencyStatus(tasks, boardWithTerminal(terminal));
  return tasks.filter((task) => {
    if (excluded.has(task.id)) return false;
    if (isTerminalTaskStatus(task, terminal)) return false;
    return unresolvedDependencyIds(
      { id: task.id, status: task.status, depends_on: task.depends_on },
      resolution
    ).length === 0;
  });
}
function orderQueue(tasks) {
  const rank = (task) => {
    const parsed = Number.parseInt(String(task.priority ?? "P9").slice(1), 10);
    return parsed || 9;
  };
  return [...tasks].sort(
    (a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id, void 0, { numeric: true })
  );
}
function computeOrphanTaskIds(tasks, terminal, backlog, liveTaskIds = [], queuedIds = []) {
  const live = new Set(liveTaskIds);
  const queued = new Set(queuedIds);
  const backlogLower = backlog === void 0 ? void 0 : backlog.toLowerCase();
  const candidates = tasks.filter((task) => {
    if (live.has(task.id) || queued.has(task.id)) return false;
    if (isTerminalTaskStatus(task, terminal)) return false;
    const status = String(task.status ?? "");
    if (backlogLower !== void 0 && status.toLowerCase() === backlogLower) return false;
    return true;
  });
  return orderQueue(candidates).map((task) => task.id);
}
function budgetDecision(session, run2, caps) {
  const runOver = caps.runTokenCap !== void 0 && run2.tokens > caps.runTokenCap || caps.runCostCapUsd !== void 0 && run2.costUsd > caps.runCostCapUsd;
  if (runOver) return "stop-run";
  const sessionOver = caps.sessionTokenCap !== void 0 && session.tokens > caps.sessionTokenCap || caps.sessionCostCapUsd !== void 0 && session.costUsd > caps.sessionCostCapUsd;
  return sessionOver ? "stop-session" : "none";
}
function extractHandoff(kandownDir, taskId, terminal) {
  try {
    const task = readTask(kandownDir, taskId);
    const status = String(task.frontmatter.status ?? "");
    if (status.toLowerCase() !== terminal.toLowerCase()) return null;
    const report = typeof task.frontmatter.report === "string" ? task.frontmatter.report.trim() : "";
    if (!report) return null;
    const title2 = typeof task.frontmatter.title === "string" && task.frontmatter.title.trim() ? task.frontmatter.title.trim() : taskId;
    return { id: taskId, title: title2, report };
  } catch {
    return null;
  }
}
function buildAutopilotPrompt(compiled, handoffs, terminalStatusName) {
  const sections = [];
  if (handoffs.length > 0) {
    const entries = handoffs.map((handoff) => `### ${handoff.id} ${handoff.title}

${handoff.report.trim()}`);
    sections.push(
      "## Cascade handoff: completed earlier in this autopilot run\n\nThese tasks were completed earlier in the same run. Treat their reports as context: build on this work, do not redo or contradict it.\n\n" + entries.join("\n\n")
    );
  }
  sections.push(compiled.trim());
  sections.push(
    `## Autopilot directives

You are running autonomously inside a kandown project. For the task above:

1. Work the task to done.
2. Keep the task checklist and reports updated as you go: the task file is the work log.
3. Respect the board column gates; never bypass a dependency.
4. Write a completion report into the task file when the work is finished.
5. Propose the move to "${terminalStatusName}" in your completion report, but let the human confirm the terminal move.`
  );
  return sections.join("\n\n");
}
function createOrchestrator(projectRoot, kandownDir, options = {}) {
  const broadcast = options.broadcast ?? (() => {
  });
  const subscribe = options.subscribe ?? subscribeAgentSession;
  const createSession = options.createSession ?? createAgentSession;
  const stopSession = options.stopSession ?? stopAgentSession;
  const compileWork = options.compileWork ?? compileProjectKandownWork;
  const isHarnessInstalled = options.isHarnessInstalled ?? ((id) => resolveHarness(id) !== null);
  const pollIntervalMs = options.pollIntervalMs ?? AUTOPOLL_INTERVAL_MS;
  let running2 = false;
  let harnessId;
  let queue = [];
  let timer = null;
  let lastBroadcastKey = "";
  const active = /* @__PURE__ */ new Map();
  const completed = /* @__PURE__ */ new Map();
  const abandoned = /* @__PURE__ */ new Set();
  const sessionTotals = /* @__PURE__ */ new Map();
  let runTotals = { tokens: 0, costUsd: 0 };
  const unsubscribes = /* @__PURE__ */ new Map();
  function finiteOrZero2(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
  }
  function roundCost(value) {
    return Math.round(value * 1e6) / 1e6;
  }
  function autopilotSettings(config) {
    return config.agent.autopilot ?? { maxParallel: 2 };
  }
  function snapshotConfig(config) {
    const autopilot = autopilotSettings(config);
    return {
      maxParallel: Math.min(MAX_PARALLEL2, Math.max(MIN_PARALLEL2, Math.floor(autopilot.maxParallel))),
      ...autopilot.sessionTokenCap !== void 0 ? { sessionTokenCap: autopilot.sessionTokenCap } : {},
      ...autopilot.sessionCostCapUsd !== void 0 ? { sessionCostCapUsd: autopilot.sessionCostCapUsd } : {},
      ...autopilot.runTokenCap !== void 0 ? { runTokenCap: autopilot.runTokenCap } : {},
      ...autopilot.runCostCapUsd !== void 0 ? { runCostCapUsd: autopilot.runCostCapUsd } : {}
    };
  }
  function readAllTasks() {
    const tasks = [];
    for (const id of listTaskIds(kandownDir)) {
      try {
        const task = readTask(kandownDir, id);
        const fm = task.frontmatter;
        tasks.push({
          id,
          status: typeof fm.status === "string" ? fm.status : "",
          priority: typeof fm.priority === "string" ? fm.priority : void 0,
          depends_on: fm.depends_on,
          archived: fm.archived
        });
      } catch (error) {
        console.error(`[kandown] autopilot: cannot read task ${id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return tasks;
  }
  function resolveHarnessId(override) {
    if (override && override.trim()) {
      const id = override.trim();
      if (!isHarnessInstalled(id)) {
        throw new Error(`Harness "${id}" is not installed or unknown.`);
      }
      return id;
    }
    const config = loadConfig(kandownDir);
    const preferred = config.agents?.preferred;
    if (preferred && isHarnessInstalled(preferred)) return preferred;
    for (const def of HARNESS_DEFS) {
      if (isHarnessInstalled(def.id)) return def.id;
    }
    throw new Error(`No agent harness is installed. Install one of: ${HARNESS_DEFS.map((def) => def.id).join(", ")}.`);
  }
  function buildSnapshot() {
    const config = loadConfig(kandownDir);
    const tasks = readAllTasks();
    const terminal = terminalStatus(config);
    const backlog = resolveColumnNameByRole(config, "backlog");
    const liveTaskIds = [...active.values()];
    const orphans = computeOrphanTaskIds(tasks, terminal, backlog, liveTaskIds, queue);
    return {
      state: running2 ? "running" : "idle",
      ...harnessId ? { harnessId } : {},
      active: [...active.entries()].map(([sessionId, taskId]) => ({ taskId, sessionId })),
      queue: [...queue],
      orphans,
      totals: { tokens: runTotals.tokens, costUsd: roundCost(runTotals.costUsd) },
      config: snapshotConfig(config)
    };
  }
  function publish() {
    const snapshot = buildSnapshot();
    const key = JSON.stringify([snapshot.state, snapshot.harnessId ?? null, snapshot.active, snapshot.queue, snapshot.orphans]);
    if (key !== lastBroadcastKey) {
      lastBroadcastKey = key;
      broadcast({
        type: "agent_autopilot",
        state: snapshot.state,
        active: snapshot.active,
        queue: snapshot.queue,
        orphans: snapshot.orphans,
        totals: snapshot.totals,
        at: (/* @__PURE__ */ new Date()).toISOString()
      });
    }
    return snapshot;
  }
  function spawnSession(taskId, config) {
    const compiled = compileWork(kandownDir, taskId);
    const prompt = buildAutopilotPrompt(compiled.markdown, [...completed.values()], terminalStatus(config));
    const session = createSession({
      harnessId: harnessId ?? "",
      projectRoot,
      prompt,
      permissionMode: config.agent.permissionMode
    });
    active.set(session.id, taskId);
    const unsubscribe = subscribe(session.id, (event) => handleSessionEvent(session.id, taskId, event));
    if (unsubscribe) unsubscribes.set(session.id, unsubscribe);
  }
  function dispatchFromQueue() {
    if (!running2) return false;
    const config = loadConfig(kandownDir);
    const maxParallel = snapshotConfig(config).maxParallel;
    let dispatched = false;
    while (running2 && active.size < maxParallel && queue.length > 0) {
      const taskId = queue.shift();
      if (completed.has(taskId)) continue;
      if ([...active.values()].includes(taskId)) continue;
      try {
        spawnSession(taskId, config);
        dispatched = true;
      } catch (error) {
        console.error(`[kandown] autopilot: failed to dispatch ${taskId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return dispatched;
  }
  function refreshQueue() {
    const config = loadConfig(kandownDir);
    const tasks = readAllTasks();
    const terminal = terminalStatus(config);
    const excluded = /* @__PURE__ */ new Set([...active.values(), ...abandoned, ...completed.keys()]);
    queue = orderQueue(computeReadyTasks(tasks, terminal, excluded)).map((task) => task.id);
  }
  function handleSessionEvent(sessionId, taskId, event) {
    if (event.type === "usage") {
      const tokens = finiteOrZero2(event.inputTokens) + finiteOrZero2(event.outputTokens) + finiteOrZero2(event.cachedInputTokens);
      const costUsd = finiteOrZero2(event.costUsd);
      const totals = sessionTotals.get(sessionId) ?? { tokens: 0, costUsd: 0 };
      totals.tokens += tokens;
      totals.costUsd += costUsd;
      sessionTotals.set(sessionId, totals);
      runTotals.tokens += tokens;
      runTotals.costUsd += costUsd;
      const caps = snapshotConfig(loadConfig(kandownDir));
      const decision = budgetDecision(totals, runTotals, caps);
      if (decision === "stop-run") {
        stopRunInternal();
        publish();
        return;
      }
      if (decision === "stop-session") stopSession(sessionId);
      return;
    }
    if (event.type === "stopped") handleFinish(sessionId, taskId);
  }
  function handleFinish(sessionId, taskId) {
    active.delete(sessionId);
    const unsubscribe = unsubscribes.get(sessionId);
    if (unsubscribe) {
      unsubscribe();
      unsubscribes.delete(sessionId);
    }
    sessionTotals.delete(sessionId);
    if (running2) {
      const terminal = terminalStatus(loadConfig(kandownDir));
      const handoff = extractHandoff(kandownDir, taskId, terminal);
      if (handoff) completed.set(taskId, handoff);
      else abandoned.add(taskId);
      refreshQueue();
      dispatchFromQueue();
    }
    publish();
  }
  function stopRunInternal() {
    running2 = false;
    queue = [];
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    for (const sessionId of [...active.keys()]) {
      try {
        stopSession(sessionId);
      } catch (error) {
        console.error(`[kandown] autopilot: failed to stop session ${sessionId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    for (const unsubscribe of [...unsubscribes.values()]) unsubscribe();
    unsubscribes.clear();
    active.clear();
    sessionTotals.clear();
  }
  function ensureTimer() {
    if (timer) return;
    timer = setInterval(() => {
      if (!running2) return;
      refreshQueue();
      dispatchFromQueue();
      publish();
    }, pollIntervalMs);
    timer.unref?.();
  }
  const orchestrator = {
    start(override) {
      if (running2) return publish();
      const resolved = resolveHarnessId(override);
      const config = loadConfig(kandownDir);
      completed.clear();
      abandoned.clear();
      sessionTotals.clear();
      runTotals = { tokens: 0, costUsd: 0 };
      active.clear();
      harnessId = resolved;
      running2 = true;
      const tasks = readAllTasks();
      const terminal = terminalStatus(config);
      const backlog = resolveColumnNameByRole(config, "backlog");
      const readyIds = new Set(computeReadyTasks(tasks, terminal, [...active.values()]).map((task) => task.id));
      const orphans = computeOrphanTaskIds(tasks, terminal, backlog, [...active.values()], []).filter((id) => readyIds.has(id));
      queue = [...orphans];
      const readyExcluded = new Set(orphans);
      for (const task of orderQueue(computeReadyTasks(tasks, terminal, readyExcluded))) {
        queue.push(task.id);
      }
      ensureTimer();
      dispatchFromQueue();
      return publish();
    },
    stop() {
      stopRunInternal();
      return publish();
    },
    snapshot() {
      return buildSnapshot();
    },
    dispose() {
      stopRunInternal();
      completed.clear();
      abandoned.clear();
      runTotals = { tokens: 0, costUsd: 0 };
      lastBroadcastKey = "";
    }
  };
  return orchestrator;
}

// src/cli/lib/agent/session-edits.ts
init_board_reader();
init_task_filename();
import { basename as basename9, isAbsolute as isAbsolute4, join as join28, resolve as resolvePath, sep as sep2 } from "path";
var DIFF_CHAR_CAP = 24e3;
var IDLE_TIMEOUT_MS = 12e4;
var TURN_LINGER_MS = 1e4;
var LISTING_TTL_MS = 1e3;
function pairKey(sessionId, taskId) {
  return `${sessionId}::${taskId}`;
}
function createSessionEditTracker(projectRoot, tasksDir, broadcast, options = {}) {
  const idleTimeoutMs = options.idleTimeoutMs ?? IDLE_TIMEOUT_MS;
  const turnLingerMs = options.turnLingerMs ?? TURN_LINGER_MS;
  const subscribe = options.subscribe ?? subscribeAgentSession;
  const now = options.now ?? (() => Date.now());
  const archiveDir = join28(tasksDir, "archive");
  const sessions2 = /* @__PURE__ */ new Map();
  const unsubscribes = /* @__PURE__ */ new Map();
  const idleTimers = /* @__PURE__ */ new Map();
  const closeTimers = /* @__PURE__ */ new Map();
  let listingCache = null;
  const iso = () => new Date(now()).toISOString();
  function listTaskNames(dir) {
    if (listingCache && listingCache.dir === dir && now() - listingCache.atMs < LISTING_TTL_MS) {
      return listingCache.names;
    }
    const names = listTaskFilenames(dir);
    listingCache = { dir, names, atMs: now() };
    return names;
  }
  function taskIdForPath(absolutePath) {
    let normalized;
    try {
      normalized = resolvePath(absolutePath);
    } catch {
      return null;
    }
    for (const dir of [archiveDir, tasksDir]) {
      const dirNormalized = resolvePath(dir);
      const prefix = dirNormalized.endsWith(sep2) ? dirNormalized : dirNormalized + sep2;
      if (!normalized.startsWith(prefix)) continue;
      const name = basename9(normalized);
      if (!isTaskFilename(name)) return null;
      const id = taskIdFromFilename(name);
      if (!id) return null;
      const match = resolveTaskFilename(id, listTaskNames(dirNormalized));
      return match ? id : null;
    }
    return null;
  }
  function clearTimers(key) {
    const idle = idleTimers.get(key);
    if (idle) {
      clearTimeout(idle);
      idleTimers.delete(key);
    }
    const close = closeTimers.get(key);
    if (close) {
      clearTimeout(close);
      closeTimers.delete(key);
    }
  }
  function armIdleTimer(sessionId, taskId) {
    const key = pairKey(sessionId, taskId);
    const existing = idleTimers.get(key);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      idleTimers.delete(key);
      deactivate(sessionId, taskId);
    }, idleTimeoutMs);
    timer.unref?.();
    idleTimers.set(key, timer);
  }
  function activatePair(sessionId, taskId, harnessId) {
    const byTask = sessions2.get(sessionId) ?? /* @__PURE__ */ new Map();
    const existing = byTask.get(taskId);
    const pendingClose = closeTimers.get(pairKey(sessionId, taskId));
    if (pendingClose) {
      clearTimeout(pendingClose);
      closeTimers.delete(pairKey(sessionId, taskId));
    }
    if (!existing) {
      byTask.set(taskId, { taskId, harnessId, startedAtMs: now(), lastActivityMs: now() });
      sessions2.set(sessionId, byTask);
      broadcast({
        type: "agent_edit_started",
        sessionId,
        taskId,
        harnessId,
        at: iso()
      });
    } else {
      existing.lastActivityMs = now();
    }
    armIdleTimer(sessionId, taskId);
  }
  function deactivate(sessionId, taskId) {
    const byTask = sessions2.get(sessionId);
    if (!byTask?.delete(taskId)) return;
    if (byTask.size === 0) sessions2.delete(sessionId);
    clearTimers(pairKey(sessionId, taskId));
    broadcast({
      type: "agent_edit_ended",
      sessionId,
      taskId,
      at: iso()
    });
  }
  function deactivateSession(sessionId) {
    const byTask = sessions2.get(sessionId);
    if (!byTask) return;
    for (const taskId of [...byTask.keys()]) deactivate(sessionId, taskId);
  }
  function clip(text) {
    return text.length > DIFF_CHAR_CAP ? { text: text.slice(0, DIFF_CHAR_CAP), clipped: true } : { text, clipped: false };
  }
  const tracker = {
    attachSession(sessionId, harnessId) {
      if (unsubscribes.has(sessionId)) return;
      const unsubscribe = subscribe(sessionId, (event) => {
        if (event.type === "file_changed") {
          const absolute = isAbsolute4(event.path) ? event.path : join28(projectRoot, event.path);
          const taskId = taskIdForPath(absolute);
          if (taskId) activatePair(sessionId, taskId, harnessId);
        } else if (event.type === "turn_completed") {
          const byTask = sessions2.get(sessionId);
          if (!byTask) return;
          for (const taskId of [...byTask.keys()]) {
            const key = pairKey(sessionId, taskId);
            const existing = closeTimers.get(key);
            if (existing) clearTimeout(existing);
            const timer = setTimeout(() => {
              closeTimers.delete(key);
              deactivate(sessionId, taskId);
            }, turnLingerMs);
            timer.unref?.();
            closeTimers.set(key, timer);
          }
        } else if (event.type === "stopped") {
          tracker.detachSession(sessionId);
        }
      });
      if (!unsubscribe) return;
      unsubscribes.set(sessionId, unsubscribe);
    },
    detachSession(sessionId) {
      const unsubscribe = unsubscribes.get(sessionId);
      if (unsubscribe) {
        unsubscribe();
        unsubscribes.delete(sessionId);
      }
      deactivateSession(sessionId);
    },
    isTaskBeingEditedByAgent(absolutePath) {
      const taskId = taskIdForPath(absolutePath);
      if (!taskId) return null;
      for (const [sessionId, byTask] of sessions2) {
        if (byTask.has(taskId)) return { taskId, sessionId };
      }
      return null;
    },
    recordChange(absolutePath, before, after) {
      const taskId = taskIdForPath(absolutePath);
      if (!taskId) return;
      for (const [sessionId, byTask] of sessions2) {
        const pair = byTask.get(taskId);
        if (!pair) continue;
        pair.lastActivityMs = now();
        armIdleTimer(sessionId, taskId);
        const clippedBefore = clip(before ?? "");
        const clippedAfter = clip(after);
        broadcast({
          type: "task_diff",
          taskId,
          sessionId,
          path: absolutePath,
          before: clippedBefore.text,
          after: clippedAfter.text,
          truncated: clippedBefore.clipped || clippedAfter.clipped,
          at: iso()
        });
      }
    },
    pendingPairs() {
      const result = [];
      for (const [sessionId, byTask] of sessions2) {
        for (const pair of byTask.values()) {
          result.push({
            sessionId,
            taskId: pair.taskId,
            harnessId: pair.harnessId,
            startedAt: new Date(pair.startedAtMs).toISOString(),
            lastActivityAt: new Date(pair.lastActivityMs).toISOString()
          });
        }
      }
      return result;
    },
    dispose() {
      for (const sessionId of [...unsubscribes.keys()]) tracker.detachSession(sessionId);
      for (const timer of idleTimers.values()) clearTimeout(timer);
      for (const timer of closeTimers.values()) clearTimeout(timer);
      idleTimers.clear();
      closeTimers.clear();
      sessions2.clear();
      listingCache = null;
    }
  };
  return tracker;
}

// src/cli/lib/file-watcher.ts
import { createReadStream as createReadStream3, readFileSync as readFileSync25, statSync as statSync9 } from "fs";
import { createHash as createHash3 } from "crypto";
import { basename as basename12, join as join31 } from "path";

// node_modules/.pnpm/chokidar@4.0.3/node_modules/chokidar/esm/index.js
import { stat as statcb } from "fs";
import { stat as stat3, readdir as readdir2 } from "fs/promises";
import { EventEmitter as EventEmitter2 } from "events";
import * as sysPath2 from "path";

// node_modules/.pnpm/readdirp@4.1.2/node_modules/readdirp/esm/index.js
import { stat, lstat, readdir, realpath } from "fs/promises";
import { Readable } from "stream";
import { resolve as presolve, relative as prelative, join as pjoin, sep as psep } from "path";
var EntryTypes = {
  FILE_TYPE: "files",
  DIR_TYPE: "directories",
  FILE_DIR_TYPE: "files_directories",
  EVERYTHING_TYPE: "all"
};
var defaultOptions = {
  root: ".",
  fileFilter: (_entryInfo) => true,
  directoryFilter: (_entryInfo) => true,
  type: EntryTypes.FILE_TYPE,
  lstat: false,
  depth: 2147483648,
  alwaysStat: false,
  highWaterMark: 4096
};
Object.freeze(defaultOptions);
var RECURSIVE_ERROR_CODE = "READDIRP_RECURSIVE_ERROR";
var NORMAL_FLOW_ERRORS = /* @__PURE__ */ new Set(["ENOENT", "EPERM", "EACCES", "ELOOP", RECURSIVE_ERROR_CODE]);
var ALL_TYPES = [
  EntryTypes.DIR_TYPE,
  EntryTypes.EVERYTHING_TYPE,
  EntryTypes.FILE_DIR_TYPE,
  EntryTypes.FILE_TYPE
];
var DIR_TYPES = /* @__PURE__ */ new Set([
  EntryTypes.DIR_TYPE,
  EntryTypes.EVERYTHING_TYPE,
  EntryTypes.FILE_DIR_TYPE
]);
var FILE_TYPES = /* @__PURE__ */ new Set([
  EntryTypes.EVERYTHING_TYPE,
  EntryTypes.FILE_DIR_TYPE,
  EntryTypes.FILE_TYPE
]);
var isNormalFlowError = (error) => NORMAL_FLOW_ERRORS.has(error.code);
var wantBigintFsStats = process.platform === "win32";
var emptyFn = (_entryInfo) => true;
var normalizeFilter = (filter) => {
  if (filter === void 0)
    return emptyFn;
  if (typeof filter === "function")
    return filter;
  if (typeof filter === "string") {
    const fl = filter.trim();
    return (entry) => entry.basename === fl;
  }
  if (Array.isArray(filter)) {
    const trItems = filter.map((item) => item.trim());
    return (entry) => trItems.some((f) => entry.basename === f);
  }
  return emptyFn;
};
var ReaddirpStream = class extends Readable {
  constructor(options = {}) {
    super({
      objectMode: true,
      autoDestroy: true,
      highWaterMark: options.highWaterMark
    });
    const opts = { ...defaultOptions, ...options };
    const { root, type } = opts;
    this._fileFilter = normalizeFilter(opts.fileFilter);
    this._directoryFilter = normalizeFilter(opts.directoryFilter);
    const statMethod = opts.lstat ? lstat : stat;
    if (wantBigintFsStats) {
      this._stat = (path) => statMethod(path, { bigint: true });
    } else {
      this._stat = statMethod;
    }
    this._maxDepth = opts.depth ?? defaultOptions.depth;
    this._wantsDir = type ? DIR_TYPES.has(type) : false;
    this._wantsFile = type ? FILE_TYPES.has(type) : false;
    this._wantsEverything = type === EntryTypes.EVERYTHING_TYPE;
    this._root = presolve(root);
    this._isDirent = !opts.alwaysStat;
    this._statsProp = this._isDirent ? "dirent" : "stats";
    this._rdOptions = { encoding: "utf8", withFileTypes: this._isDirent };
    this.parents = [this._exploreDir(root, 1)];
    this.reading = false;
    this.parent = void 0;
  }
  async _read(batch) {
    if (this.reading)
      return;
    this.reading = true;
    try {
      while (!this.destroyed && batch > 0) {
        const par = this.parent;
        const fil = par && par.files;
        if (fil && fil.length > 0) {
          const { path, depth } = par;
          const slice = fil.splice(0, batch).map((dirent) => this._formatEntry(dirent, path));
          const awaited = await Promise.all(slice);
          for (const entry of awaited) {
            if (!entry)
              continue;
            if (this.destroyed)
              return;
            const entryType = await this._getEntryType(entry);
            if (entryType === "directory" && this._directoryFilter(entry)) {
              if (depth <= this._maxDepth) {
                this.parents.push(this._exploreDir(entry.fullPath, depth + 1));
              }
              if (this._wantsDir) {
                this.push(entry);
                batch--;
              }
            } else if ((entryType === "file" || this._includeAsFile(entry)) && this._fileFilter(entry)) {
              if (this._wantsFile) {
                this.push(entry);
                batch--;
              }
            }
          }
        } else {
          const parent = this.parents.pop();
          if (!parent) {
            this.push(null);
            break;
          }
          this.parent = await parent;
          if (this.destroyed)
            return;
        }
      }
    } catch (error) {
      this.destroy(error);
    } finally {
      this.reading = false;
    }
  }
  async _exploreDir(path, depth) {
    let files;
    try {
      files = await readdir(path, this._rdOptions);
    } catch (error) {
      this._onError(error);
    }
    return { files, depth, path };
  }
  async _formatEntry(dirent, path) {
    let entry;
    const basename22 = this._isDirent ? dirent.name : dirent;
    try {
      const fullPath = presolve(pjoin(path, basename22));
      entry = { path: prelative(this._root, fullPath), fullPath, basename: basename22 };
      entry[this._statsProp] = this._isDirent ? dirent : await this._stat(fullPath);
    } catch (err3) {
      this._onError(err3);
      return;
    }
    return entry;
  }
  _onError(err3) {
    if (isNormalFlowError(err3) && !this.destroyed) {
      this.emit("warn", err3);
    } else {
      this.destroy(err3);
    }
  }
  async _getEntryType(entry) {
    if (!entry && this._statsProp in entry) {
      return "";
    }
    const stats = entry[this._statsProp];
    if (stats.isFile())
      return "file";
    if (stats.isDirectory())
      return "directory";
    if (stats && stats.isSymbolicLink()) {
      const full = entry.fullPath;
      try {
        const entryRealPath = await realpath(full);
        const entryRealPathStats = await lstat(entryRealPath);
        if (entryRealPathStats.isFile()) {
          return "file";
        }
        if (entryRealPathStats.isDirectory()) {
          const len = entryRealPath.length;
          if (full.startsWith(entryRealPath) && full.substr(len, 1) === psep) {
            const recursiveError = new Error(`Circular symlink detected: "${full}" points to "${entryRealPath}"`);
            recursiveError.code = RECURSIVE_ERROR_CODE;
            return this._onError(recursiveError);
          }
          return "directory";
        }
      } catch (error) {
        this._onError(error);
        return "";
      }
    }
  }
  _includeAsFile(entry) {
    const stats = entry && entry[this._statsProp];
    return stats && this._wantsEverything && !stats.isDirectory();
  }
};
function readdirp(root, options = {}) {
  let type = options.entryType || options.type;
  if (type === "both")
    type = EntryTypes.FILE_DIR_TYPE;
  if (type)
    options.type = type;
  if (!root) {
    throw new Error("readdirp: root argument is required. Usage: readdirp(root, options)");
  } else if (typeof root !== "string") {
    throw new TypeError("readdirp: root argument must be a string. Usage: readdirp(root, options)");
  } else if (type && !ALL_TYPES.includes(type)) {
    throw new Error(`readdirp: Invalid type passed. Use one of ${ALL_TYPES.join(", ")}`);
  }
  options.root = root;
  return new ReaddirpStream(options);
}

// node_modules/.pnpm/chokidar@4.0.3/node_modules/chokidar/esm/handler.js
import { watchFile, unwatchFile, watch as fs_watch } from "fs";
import { open, stat as stat2, lstat as lstat2, realpath as fsrealpath } from "fs/promises";
import * as sysPath from "path";
import { type as osType } from "os";
var STR_DATA = "data";
var STR_END = "end";
var STR_CLOSE = "close";
var EMPTY_FN = () => {
};
var pl = process.platform;
var isWindows = pl === "win32";
var isMacos = pl === "darwin";
var isLinux = pl === "linux";
var isFreeBSD = pl === "freebsd";
var isIBMi = osType() === "OS400";
var EVENTS = {
  ALL: "all",
  READY: "ready",
  ADD: "add",
  CHANGE: "change",
  ADD_DIR: "addDir",
  UNLINK: "unlink",
  UNLINK_DIR: "unlinkDir",
  RAW: "raw",
  ERROR: "error"
};
var EV = EVENTS;
var THROTTLE_MODE_WATCH = "watch";
var statMethods = { lstat: lstat2, stat: stat2 };
var KEY_LISTENERS = "listeners";
var KEY_ERR = "errHandlers";
var KEY_RAW = "rawEmitters";
var HANDLER_KEYS = [KEY_LISTENERS, KEY_ERR, KEY_RAW];
var binaryExtensions = /* @__PURE__ */ new Set([
  "3dm",
  "3ds",
  "3g2",
  "3gp",
  "7z",
  "a",
  "aac",
  "adp",
  "afdesign",
  "afphoto",
  "afpub",
  "ai",
  "aif",
  "aiff",
  "alz",
  "ape",
  "apk",
  "appimage",
  "ar",
  "arj",
  "asf",
  "au",
  "avi",
  "bak",
  "baml",
  "bh",
  "bin",
  "bk",
  "bmp",
  "btif",
  "bz2",
  "bzip2",
  "cab",
  "caf",
  "cgm",
  "class",
  "cmx",
  "cpio",
  "cr2",
  "cur",
  "dat",
  "dcm",
  "deb",
  "dex",
  "djvu",
  "dll",
  "dmg",
  "dng",
  "doc",
  "docm",
  "docx",
  "dot",
  "dotm",
  "dra",
  "DS_Store",
  "dsk",
  "dts",
  "dtshd",
  "dvb",
  "dwg",
  "dxf",
  "ecelp4800",
  "ecelp7470",
  "ecelp9600",
  "egg",
  "eol",
  "eot",
  "epub",
  "exe",
  "f4v",
  "fbs",
  "fh",
  "fla",
  "flac",
  "flatpak",
  "fli",
  "flv",
  "fpx",
  "fst",
  "fvt",
  "g3",
  "gh",
  "gif",
  "graffle",
  "gz",
  "gzip",
  "h261",
  "h263",
  "h264",
  "icns",
  "ico",
  "ief",
  "img",
  "ipa",
  "iso",
  "jar",
  "jpeg",
  "jpg",
  "jpgv",
  "jpm",
  "jxr",
  "key",
  "ktx",
  "lha",
  "lib",
  "lvp",
  "lz",
  "lzh",
  "lzma",
  "lzo",
  "m3u",
  "m4a",
  "m4v",
  "mar",
  "mdi",
  "mht",
  "mid",
  "midi",
  "mj2",
  "mka",
  "mkv",
  "mmr",
  "mng",
  "mobi",
  "mov",
  "movie",
  "mp3",
  "mp4",
  "mp4a",
  "mpeg",
  "mpg",
  "mpga",
  "mxu",
  "nef",
  "npx",
  "numbers",
  "nupkg",
  "o",
  "odp",
  "ods",
  "odt",
  "oga",
  "ogg",
  "ogv",
  "otf",
  "ott",
  "pages",
  "pbm",
  "pcx",
  "pdb",
  "pdf",
  "pea",
  "pgm",
  "pic",
  "png",
  "pnm",
  "pot",
  "potm",
  "potx",
  "ppa",
  "ppam",
  "ppm",
  "pps",
  "ppsm",
  "ppsx",
  "ppt",
  "pptm",
  "pptx",
  "psd",
  "pya",
  "pyc",
  "pyo",
  "pyv",
  "qt",
  "rar",
  "ras",
  "raw",
  "resources",
  "rgb",
  "rip",
  "rlc",
  "rmf",
  "rmvb",
  "rpm",
  "rtf",
  "rz",
  "s3m",
  "s7z",
  "scpt",
  "sgi",
  "shar",
  "snap",
  "sil",
  "sketch",
  "slk",
  "smv",
  "snk",
  "so",
  "stl",
  "suo",
  "sub",
  "swf",
  "tar",
  "tbz",
  "tbz2",
  "tga",
  "tgz",
  "thmx",
  "tif",
  "tiff",
  "tlz",
  "ttc",
  "ttf",
  "txz",
  "udf",
  "uvh",
  "uvi",
  "uvm",
  "uvp",
  "uvs",
  "uvu",
  "viv",
  "vob",
  "war",
  "wav",
  "wax",
  "wbmp",
  "wdp",
  "weba",
  "webm",
  "webp",
  "whl",
  "wim",
  "wm",
  "wma",
  "wmv",
  "wmx",
  "woff",
  "woff2",
  "wrm",
  "wvx",
  "xbm",
  "xif",
  "xla",
  "xlam",
  "xls",
  "xlsb",
  "xlsm",
  "xlsx",
  "xlt",
  "xltm",
  "xltx",
  "xm",
  "xmind",
  "xpi",
  "xpm",
  "xwd",
  "xz",
  "z",
  "zip",
  "zipx"
]);
var isBinaryPath = (filePath) => binaryExtensions.has(sysPath.extname(filePath).slice(1).toLowerCase());
var foreach = (val, fn) => {
  if (val instanceof Set) {
    val.forEach(fn);
  } else {
    fn(val);
  }
};
var addAndConvert = (main2, prop, item) => {
  let container = main2[prop];
  if (!(container instanceof Set)) {
    main2[prop] = container = /* @__PURE__ */ new Set([container]);
  }
  container.add(item);
};
var clearItem = (cont) => (key) => {
  const set = cont[key];
  if (set instanceof Set) {
    set.clear();
  } else {
    delete cont[key];
  }
};
var delFromSet = (main2, prop, item) => {
  const container = main2[prop];
  if (container instanceof Set) {
    container.delete(item);
  } else if (container === item) {
    delete main2[prop];
  }
};
var isEmptySet = (val) => val instanceof Set ? val.size === 0 : !val;
var FsWatchInstances = /* @__PURE__ */ new Map();
function createFsWatchInstance(path, options, listener, errHandler, emitRaw) {
  const handleEvent = (rawEvent, evPath) => {
    listener(path);
    emitRaw(rawEvent, evPath, { watchedPath: path });
    if (evPath && path !== evPath) {
      fsWatchBroadcast(sysPath.resolve(path, evPath), KEY_LISTENERS, sysPath.join(path, evPath));
    }
  };
  try {
    return fs_watch(path, {
      persistent: options.persistent
    }, handleEvent);
  } catch (error) {
    errHandler(error);
    return void 0;
  }
}
var fsWatchBroadcast = (fullPath, listenerType, val1, val2, val3) => {
  const cont = FsWatchInstances.get(fullPath);
  if (!cont)
    return;
  foreach(cont[listenerType], (listener) => {
    listener(val1, val2, val3);
  });
};
var setFsWatchListener = (path, fullPath, options, handlers) => {
  const { listener, errHandler, rawEmitter } = handlers;
  let cont = FsWatchInstances.get(fullPath);
  let watcher;
  if (!options.persistent) {
    watcher = createFsWatchInstance(path, options, listener, errHandler, rawEmitter);
    if (!watcher)
      return;
    return watcher.close.bind(watcher);
  }
  if (cont) {
    addAndConvert(cont, KEY_LISTENERS, listener);
    addAndConvert(cont, KEY_ERR, errHandler);
    addAndConvert(cont, KEY_RAW, rawEmitter);
  } else {
    watcher = createFsWatchInstance(
      path,
      options,
      fsWatchBroadcast.bind(null, fullPath, KEY_LISTENERS),
      errHandler,
      // no need to use broadcast here
      fsWatchBroadcast.bind(null, fullPath, KEY_RAW)
    );
    if (!watcher)
      return;
    watcher.on(EV.ERROR, async (error) => {
      const broadcastErr = fsWatchBroadcast.bind(null, fullPath, KEY_ERR);
      if (cont)
        cont.watcherUnusable = true;
      if (isWindows && error.code === "EPERM") {
        try {
          const fd = await open(path, "r");
          await fd.close();
          broadcastErr(error);
        } catch (err3) {
        }
      } else {
        broadcastErr(error);
      }
    });
    cont = {
      listeners: listener,
      errHandlers: errHandler,
      rawEmitters: rawEmitter,
      watcher
    };
    FsWatchInstances.set(fullPath, cont);
  }
  return () => {
    delFromSet(cont, KEY_LISTENERS, listener);
    delFromSet(cont, KEY_ERR, errHandler);
    delFromSet(cont, KEY_RAW, rawEmitter);
    if (isEmptySet(cont.listeners)) {
      cont.watcher.close();
      FsWatchInstances.delete(fullPath);
      HANDLER_KEYS.forEach(clearItem(cont));
      cont.watcher = void 0;
      Object.freeze(cont);
    }
  };
};
var FsWatchFileInstances = /* @__PURE__ */ new Map();
var setFsWatchFileListener = (path, fullPath, options, handlers) => {
  const { listener, rawEmitter } = handlers;
  let cont = FsWatchFileInstances.get(fullPath);
  const copts = cont && cont.options;
  if (copts && (copts.persistent < options.persistent || copts.interval > options.interval)) {
    unwatchFile(fullPath);
    cont = void 0;
  }
  if (cont) {
    addAndConvert(cont, KEY_LISTENERS, listener);
    addAndConvert(cont, KEY_RAW, rawEmitter);
  } else {
    cont = {
      listeners: listener,
      rawEmitters: rawEmitter,
      options,
      watcher: watchFile(fullPath, options, (curr, prev) => {
        foreach(cont.rawEmitters, (rawEmitter2) => {
          rawEmitter2(EV.CHANGE, fullPath, { curr, prev });
        });
        const currmtime = curr.mtimeMs;
        if (curr.size !== prev.size || currmtime > prev.mtimeMs || currmtime === 0) {
          foreach(cont.listeners, (listener2) => listener2(path, curr));
        }
      })
    };
    FsWatchFileInstances.set(fullPath, cont);
  }
  return () => {
    delFromSet(cont, KEY_LISTENERS, listener);
    delFromSet(cont, KEY_RAW, rawEmitter);
    if (isEmptySet(cont.listeners)) {
      FsWatchFileInstances.delete(fullPath);
      unwatchFile(fullPath);
      cont.options = cont.watcher = void 0;
      Object.freeze(cont);
    }
  };
};
var NodeFsHandler = class {
  constructor(fsW) {
    this.fsw = fsW;
    this._boundHandleError = (error) => fsW._handleError(error);
  }
  /**
   * Watch file for changes with fs_watchFile or fs_watch.
   * @param path to file or dir
   * @param listener on fs change
   * @returns closer for the watcher instance
   */
  _watchWithNodeFs(path, listener) {
    const opts = this.fsw.options;
    const directory = sysPath.dirname(path);
    const basename22 = sysPath.basename(path);
    const parent = this.fsw._getWatchedDir(directory);
    parent.add(basename22);
    const absolutePath = sysPath.resolve(path);
    const options = {
      persistent: opts.persistent
    };
    if (!listener)
      listener = EMPTY_FN;
    let closer;
    if (opts.usePolling) {
      const enableBin = opts.interval !== opts.binaryInterval;
      options.interval = enableBin && isBinaryPath(basename22) ? opts.binaryInterval : opts.interval;
      closer = setFsWatchFileListener(path, absolutePath, options, {
        listener,
        rawEmitter: this.fsw._emitRaw
      });
    } else {
      closer = setFsWatchListener(path, absolutePath, options, {
        listener,
        errHandler: this._boundHandleError,
        rawEmitter: this.fsw._emitRaw
      });
    }
    return closer;
  }
  /**
   * Watch a file and emit add event if warranted.
   * @returns closer for the watcher instance
   */
  _handleFile(file, stats, initialAdd) {
    if (this.fsw.closed) {
      return;
    }
    const dirname10 = sysPath.dirname(file);
    const basename22 = sysPath.basename(file);
    const parent = this.fsw._getWatchedDir(dirname10);
    let prevStats = stats;
    if (parent.has(basename22))
      return;
    const listener = async (path, newStats) => {
      if (!this.fsw._throttle(THROTTLE_MODE_WATCH, file, 5))
        return;
      if (!newStats || newStats.mtimeMs === 0) {
        try {
          const newStats2 = await stat2(file);
          if (this.fsw.closed)
            return;
          const at = newStats2.atimeMs;
          const mt = newStats2.mtimeMs;
          if (!at || at <= mt || mt !== prevStats.mtimeMs) {
            this.fsw._emit(EV.CHANGE, file, newStats2);
          }
          if ((isMacos || isLinux || isFreeBSD) && prevStats.ino !== newStats2.ino) {
            this.fsw._closeFile(path);
            prevStats = newStats2;
            const closer2 = this._watchWithNodeFs(file, listener);
            if (closer2)
              this.fsw._addPathCloser(path, closer2);
          } else {
            prevStats = newStats2;
          }
        } catch (error) {
          this.fsw._remove(dirname10, basename22);
        }
      } else if (parent.has(basename22)) {
        const at = newStats.atimeMs;
        const mt = newStats.mtimeMs;
        if (!at || at <= mt || mt !== prevStats.mtimeMs) {
          this.fsw._emit(EV.CHANGE, file, newStats);
        }
        prevStats = newStats;
      }
    };
    const closer = this._watchWithNodeFs(file, listener);
    if (!(initialAdd && this.fsw.options.ignoreInitial) && this.fsw._isntIgnored(file)) {
      if (!this.fsw._throttle(EV.ADD, file, 0))
        return;
      this.fsw._emit(EV.ADD, file, stats);
    }
    return closer;
  }
  /**
   * Handle symlinks encountered while reading a dir.
   * @param entry returned by readdirp
   * @param directory path of dir being read
   * @param path of this item
   * @param item basename of this item
   * @returns true if no more processing is needed for this entry.
   */
  async _handleSymlink(entry, directory, path, item) {
    if (this.fsw.closed) {
      return;
    }
    const full = entry.fullPath;
    const dir = this.fsw._getWatchedDir(directory);
    if (!this.fsw.options.followSymlinks) {
      this.fsw._incrReadyCount();
      let linkPath;
      try {
        linkPath = await fsrealpath(path);
      } catch (e) {
        this.fsw._emitReady();
        return true;
      }
      if (this.fsw.closed)
        return;
      if (dir.has(item)) {
        if (this.fsw._symlinkPaths.get(full) !== linkPath) {
          this.fsw._symlinkPaths.set(full, linkPath);
          this.fsw._emit(EV.CHANGE, path, entry.stats);
        }
      } else {
        dir.add(item);
        this.fsw._symlinkPaths.set(full, linkPath);
        this.fsw._emit(EV.ADD, path, entry.stats);
      }
      this.fsw._emitReady();
      return true;
    }
    if (this.fsw._symlinkPaths.has(full)) {
      return true;
    }
    this.fsw._symlinkPaths.set(full, true);
  }
  _handleRead(directory, initialAdd, wh, target, dir, depth, throttler) {
    directory = sysPath.join(directory, "");
    throttler = this.fsw._throttle("readdir", directory, 1e3);
    if (!throttler)
      return;
    const previous = this.fsw._getWatchedDir(wh.path);
    const current = /* @__PURE__ */ new Set();
    let stream = this.fsw._readdirp(directory, {
      fileFilter: (entry) => wh.filterPath(entry),
      directoryFilter: (entry) => wh.filterDir(entry)
    });
    if (!stream)
      return;
    stream.on(STR_DATA, async (entry) => {
      if (this.fsw.closed) {
        stream = void 0;
        return;
      }
      const item = entry.path;
      let path = sysPath.join(directory, item);
      current.add(item);
      if (entry.stats.isSymbolicLink() && await this._handleSymlink(entry, directory, path, item)) {
        return;
      }
      if (this.fsw.closed) {
        stream = void 0;
        return;
      }
      if (item === target || !target && !previous.has(item)) {
        this.fsw._incrReadyCount();
        path = sysPath.join(dir, sysPath.relative(dir, path));
        this._addToNodeFs(path, initialAdd, wh, depth + 1);
      }
    }).on(EV.ERROR, this._boundHandleError);
    return new Promise((resolve18, reject) => {
      if (!stream)
        return reject();
      stream.once(STR_END, () => {
        if (this.fsw.closed) {
          stream = void 0;
          return;
        }
        const wasThrottled = throttler ? throttler.clear() : false;
        resolve18(void 0);
        previous.getChildren().filter((item) => {
          return item !== directory && !current.has(item);
        }).forEach((item) => {
          this.fsw._remove(directory, item);
        });
        stream = void 0;
        if (wasThrottled)
          this._handleRead(directory, false, wh, target, dir, depth, throttler);
      });
    });
  }
  /**
   * Read directory to add / remove files from `@watched` list and re-read it on change.
   * @param dir fs path
   * @param stats
   * @param initialAdd
   * @param depth relative to user-supplied path
   * @param target child path targeted for watch
   * @param wh Common watch helpers for this path
   * @param realpath
   * @returns closer for the watcher instance.
   */
  async _handleDir(dir, stats, initialAdd, depth, target, wh, realpath2) {
    const parentDir = this.fsw._getWatchedDir(sysPath.dirname(dir));
    const tracked = parentDir.has(sysPath.basename(dir));
    if (!(initialAdd && this.fsw.options.ignoreInitial) && !target && !tracked) {
      this.fsw._emit(EV.ADD_DIR, dir, stats);
    }
    parentDir.add(sysPath.basename(dir));
    this.fsw._getWatchedDir(dir);
    let throttler;
    let closer;
    const oDepth = this.fsw.options.depth;
    if ((oDepth == null || depth <= oDepth) && !this.fsw._symlinkPaths.has(realpath2)) {
      if (!target) {
        await this._handleRead(dir, initialAdd, wh, target, dir, depth, throttler);
        if (this.fsw.closed)
          return;
      }
      closer = this._watchWithNodeFs(dir, (dirPath, stats2) => {
        if (stats2 && stats2.mtimeMs === 0)
          return;
        this._handleRead(dirPath, false, wh, target, dir, depth, throttler);
      });
    }
    return closer;
  }
  /**
   * Handle added file, directory, or glob pattern.
   * Delegates call to _handleFile / _handleDir after checks.
   * @param path to file or ir
   * @param initialAdd was the file added at watch instantiation?
   * @param priorWh depth relative to user-supplied path
   * @param depth Child path actually targeted for watch
   * @param target Child path actually targeted for watch
   */
  async _addToNodeFs(path, initialAdd, priorWh, depth, target) {
    const ready = this.fsw._emitReady;
    if (this.fsw._isIgnored(path) || this.fsw.closed) {
      ready();
      return false;
    }
    const wh = this.fsw._getWatchHelpers(path);
    if (priorWh) {
      wh.filterPath = (entry) => priorWh.filterPath(entry);
      wh.filterDir = (entry) => priorWh.filterDir(entry);
    }
    try {
      const stats = await statMethods[wh.statMethod](wh.watchPath);
      if (this.fsw.closed)
        return;
      if (this.fsw._isIgnored(wh.watchPath, stats)) {
        ready();
        return false;
      }
      const follow = this.fsw.options.followSymlinks;
      let closer;
      if (stats.isDirectory()) {
        const absPath = sysPath.resolve(path);
        const targetPath = follow ? await fsrealpath(path) : path;
        if (this.fsw.closed)
          return;
        closer = await this._handleDir(wh.watchPath, stats, initialAdd, depth, target, wh, targetPath);
        if (this.fsw.closed)
          return;
        if (absPath !== targetPath && targetPath !== void 0) {
          this.fsw._symlinkPaths.set(absPath, targetPath);
        }
      } else if (stats.isSymbolicLink()) {
        const targetPath = follow ? await fsrealpath(path) : path;
        if (this.fsw.closed)
          return;
        const parent = sysPath.dirname(wh.watchPath);
        this.fsw._getWatchedDir(parent).add(wh.watchPath);
        this.fsw._emit(EV.ADD, wh.watchPath, stats);
        closer = await this._handleDir(parent, stats, initialAdd, depth, path, wh, targetPath);
        if (this.fsw.closed)
          return;
        if (targetPath !== void 0) {
          this.fsw._symlinkPaths.set(sysPath.resolve(path), targetPath);
        }
      } else {
        closer = this._handleFile(wh.watchPath, stats, initialAdd);
      }
      ready();
      if (closer)
        this.fsw._addPathCloser(path, closer);
      return false;
    } catch (error) {
      if (this.fsw._handleError(error)) {
        ready();
        return path;
      }
    }
  }
};

// node_modules/.pnpm/chokidar@4.0.3/node_modules/chokidar/esm/index.js
var SLASH = "/";
var SLASH_SLASH = "//";
var ONE_DOT = ".";
var TWO_DOTS = "..";
var STRING_TYPE = "string";
var BACK_SLASH_RE = /\\/g;
var DOUBLE_SLASH_RE = /\/\//;
var DOT_RE = /\..*\.(sw[px])$|~$|\.subl.*\.tmp/;
var REPLACER_RE = /^\.[/\\]/;
function arrify(item) {
  return Array.isArray(item) ? item : [item];
}
var isMatcherObject = (matcher) => typeof matcher === "object" && matcher !== null && !(matcher instanceof RegExp);
function createPattern(matcher) {
  if (typeof matcher === "function")
    return matcher;
  if (typeof matcher === "string")
    return (string) => matcher === string;
  if (matcher instanceof RegExp)
    return (string) => matcher.test(string);
  if (typeof matcher === "object" && matcher !== null) {
    return (string) => {
      if (matcher.path === string)
        return true;
      if (matcher.recursive) {
        const relative4 = sysPath2.relative(matcher.path, string);
        if (!relative4) {
          return false;
        }
        return !relative4.startsWith("..") && !sysPath2.isAbsolute(relative4);
      }
      return false;
    };
  }
  return () => false;
}
function normalizePath(path) {
  if (typeof path !== "string")
    throw new Error("string expected");
  path = sysPath2.normalize(path);
  path = path.replace(/\\/g, "/");
  let prepend = false;
  if (path.startsWith("//"))
    prepend = true;
  const DOUBLE_SLASH_RE2 = /\/\//;
  while (path.match(DOUBLE_SLASH_RE2))
    path = path.replace(DOUBLE_SLASH_RE2, "/");
  if (prepend)
    path = "/" + path;
  return path;
}
function matchPatterns(patterns, testString, stats) {
  const path = normalizePath(testString);
  for (let index = 0; index < patterns.length; index++) {
    const pattern = patterns[index];
    if (pattern(path, stats)) {
      return true;
    }
  }
  return false;
}
function anymatch(matchers, testString) {
  if (matchers == null) {
    throw new TypeError("anymatch: specify first argument");
  }
  const matchersArray = arrify(matchers);
  const patterns = matchersArray.map((matcher) => createPattern(matcher));
  if (testString == null) {
    return (testString2, stats) => {
      return matchPatterns(patterns, testString2, stats);
    };
  }
  return matchPatterns(patterns, testString);
}
var unifyPaths = (paths_) => {
  const paths = arrify(paths_).flat();
  if (!paths.every((p) => typeof p === STRING_TYPE)) {
    throw new TypeError(`Non-string provided as watch path: ${paths}`);
  }
  return paths.map(normalizePathToUnix);
};
var toUnix = (string) => {
  let str2 = string.replace(BACK_SLASH_RE, SLASH);
  let prepend = false;
  if (str2.startsWith(SLASH_SLASH)) {
    prepend = true;
  }
  while (str2.match(DOUBLE_SLASH_RE)) {
    str2 = str2.replace(DOUBLE_SLASH_RE, SLASH);
  }
  if (prepend) {
    str2 = SLASH + str2;
  }
  return str2;
};
var normalizePathToUnix = (path) => toUnix(sysPath2.normalize(toUnix(path)));
var normalizeIgnored = (cwd = "") => (path) => {
  if (typeof path === "string") {
    return normalizePathToUnix(sysPath2.isAbsolute(path) ? path : sysPath2.join(cwd, path));
  } else {
    return path;
  }
};
var getAbsolutePath = (path, cwd) => {
  if (sysPath2.isAbsolute(path)) {
    return path;
  }
  return sysPath2.join(cwd, path);
};
var EMPTY_SET = Object.freeze(/* @__PURE__ */ new Set());
var DirEntry = class {
  constructor(dir, removeWatcher) {
    this.path = dir;
    this._removeWatcher = removeWatcher;
    this.items = /* @__PURE__ */ new Set();
  }
  add(item) {
    const { items } = this;
    if (!items)
      return;
    if (item !== ONE_DOT && item !== TWO_DOTS)
      items.add(item);
  }
  async remove(item) {
    const { items } = this;
    if (!items)
      return;
    items.delete(item);
    if (items.size > 0)
      return;
    const dir = this.path;
    try {
      await readdir2(dir);
    } catch (err3) {
      if (this._removeWatcher) {
        this._removeWatcher(sysPath2.dirname(dir), sysPath2.basename(dir));
      }
    }
  }
  has(item) {
    const { items } = this;
    if (!items)
      return;
    return items.has(item);
  }
  getChildren() {
    const { items } = this;
    if (!items)
      return [];
    return [...items.values()];
  }
  dispose() {
    this.items.clear();
    this.path = "";
    this._removeWatcher = EMPTY_FN;
    this.items = EMPTY_SET;
    Object.freeze(this);
  }
};
var STAT_METHOD_F = "stat";
var STAT_METHOD_L = "lstat";
var WatchHelper = class {
  constructor(path, follow, fsw) {
    this.fsw = fsw;
    const watchPath = path;
    this.path = path = path.replace(REPLACER_RE, "");
    this.watchPath = watchPath;
    this.fullWatchPath = sysPath2.resolve(watchPath);
    this.dirParts = [];
    this.dirParts.forEach((parts) => {
      if (parts.length > 1)
        parts.pop();
    });
    this.followSymlinks = follow;
    this.statMethod = follow ? STAT_METHOD_F : STAT_METHOD_L;
  }
  entryPath(entry) {
    return sysPath2.join(this.watchPath, sysPath2.relative(this.watchPath, entry.fullPath));
  }
  filterPath(entry) {
    const { stats } = entry;
    if (stats && stats.isSymbolicLink())
      return this.filterDir(entry);
    const resolvedPath = this.entryPath(entry);
    return this.fsw._isntIgnored(resolvedPath, stats) && this.fsw._hasReadPermissions(stats);
  }
  filterDir(entry) {
    return this.fsw._isntIgnored(this.entryPath(entry), entry.stats);
  }
};
var FSWatcher = class extends EventEmitter2 {
  // Not indenting methods for history sake; for now.
  constructor(_opts = {}) {
    super();
    this.closed = false;
    this._closers = /* @__PURE__ */ new Map();
    this._ignoredPaths = /* @__PURE__ */ new Set();
    this._throttled = /* @__PURE__ */ new Map();
    this._streams = /* @__PURE__ */ new Set();
    this._symlinkPaths = /* @__PURE__ */ new Map();
    this._watched = /* @__PURE__ */ new Map();
    this._pendingWrites = /* @__PURE__ */ new Map();
    this._pendingUnlinks = /* @__PURE__ */ new Map();
    this._readyCount = 0;
    this._readyEmitted = false;
    const awf = _opts.awaitWriteFinish;
    const DEF_AWF = { stabilityThreshold: 2e3, pollInterval: 100 };
    const opts = {
      // Defaults
      persistent: true,
      ignoreInitial: false,
      ignorePermissionErrors: false,
      interval: 100,
      binaryInterval: 300,
      followSymlinks: true,
      usePolling: false,
      // useAsync: false,
      atomic: true,
      // NOTE: overwritten later (depends on usePolling)
      ..._opts,
      // Change format
      ignored: _opts.ignored ? arrify(_opts.ignored) : arrify([]),
      awaitWriteFinish: awf === true ? DEF_AWF : typeof awf === "object" ? { ...DEF_AWF, ...awf } : false
    };
    if (isIBMi)
      opts.usePolling = true;
    if (opts.atomic === void 0)
      opts.atomic = !opts.usePolling;
    const envPoll = process.env.CHOKIDAR_USEPOLLING;
    if (envPoll !== void 0) {
      const envLower = envPoll.toLowerCase();
      if (envLower === "false" || envLower === "0")
        opts.usePolling = false;
      else if (envLower === "true" || envLower === "1")
        opts.usePolling = true;
      else
        opts.usePolling = !!envLower;
    }
    const envInterval = process.env.CHOKIDAR_INTERVAL;
    if (envInterval)
      opts.interval = Number.parseInt(envInterval, 10);
    let readyCalls = 0;
    this._emitReady = () => {
      readyCalls++;
      if (readyCalls >= this._readyCount) {
        this._emitReady = EMPTY_FN;
        this._readyEmitted = true;
        process.nextTick(() => this.emit(EVENTS.READY));
      }
    };
    this._emitRaw = (...args) => this.emit(EVENTS.RAW, ...args);
    this._boundRemove = this._remove.bind(this);
    this.options = opts;
    this._nodeFsHandler = new NodeFsHandler(this);
    Object.freeze(opts);
  }
  _addIgnoredPath(matcher) {
    if (isMatcherObject(matcher)) {
      for (const ignored of this._ignoredPaths) {
        if (isMatcherObject(ignored) && ignored.path === matcher.path && ignored.recursive === matcher.recursive) {
          return;
        }
      }
    }
    this._ignoredPaths.add(matcher);
  }
  _removeIgnoredPath(matcher) {
    this._ignoredPaths.delete(matcher);
    if (typeof matcher === "string") {
      for (const ignored of this._ignoredPaths) {
        if (isMatcherObject(ignored) && ignored.path === matcher) {
          this._ignoredPaths.delete(ignored);
        }
      }
    }
  }
  // Public methods
  /**
   * Adds paths to be watched on an existing FSWatcher instance.
   * @param paths_ file or file list. Other arguments are unused
   */
  add(paths_, _origAdd, _internal) {
    const { cwd } = this.options;
    this.closed = false;
    this._closePromise = void 0;
    let paths = unifyPaths(paths_);
    if (cwd) {
      paths = paths.map((path) => {
        const absPath = getAbsolutePath(path, cwd);
        return absPath;
      });
    }
    paths.forEach((path) => {
      this._removeIgnoredPath(path);
    });
    this._userIgnored = void 0;
    if (!this._readyCount)
      this._readyCount = 0;
    this._readyCount += paths.length;
    Promise.all(paths.map(async (path) => {
      const res = await this._nodeFsHandler._addToNodeFs(path, !_internal, void 0, 0, _origAdd);
      if (res)
        this._emitReady();
      return res;
    })).then((results) => {
      if (this.closed)
        return;
      results.forEach((item) => {
        if (item)
          this.add(sysPath2.dirname(item), sysPath2.basename(_origAdd || item));
      });
    });
    return this;
  }
  /**
   * Close watchers or start ignoring events from specified paths.
   */
  unwatch(paths_) {
    if (this.closed)
      return this;
    const paths = unifyPaths(paths_);
    const { cwd } = this.options;
    paths.forEach((path) => {
      if (!sysPath2.isAbsolute(path) && !this._closers.has(path)) {
        if (cwd)
          path = sysPath2.join(cwd, path);
        path = sysPath2.resolve(path);
      }
      this._closePath(path);
      this._addIgnoredPath(path);
      if (this._watched.has(path)) {
        this._addIgnoredPath({
          path,
          recursive: true
        });
      }
      this._userIgnored = void 0;
    });
    return this;
  }
  /**
   * Close watchers and remove all listeners from watched paths.
   */
  close() {
    if (this._closePromise) {
      return this._closePromise;
    }
    this.closed = true;
    this.removeAllListeners();
    const closers = [];
    this._closers.forEach((closerList) => closerList.forEach((closer) => {
      const promise = closer();
      if (promise instanceof Promise)
        closers.push(promise);
    }));
    this._streams.forEach((stream) => stream.destroy());
    this._userIgnored = void 0;
    this._readyCount = 0;
    this._readyEmitted = false;
    this._watched.forEach((dirent) => dirent.dispose());
    this._closers.clear();
    this._watched.clear();
    this._streams.clear();
    this._symlinkPaths.clear();
    this._throttled.clear();
    this._closePromise = closers.length ? Promise.all(closers).then(() => void 0) : Promise.resolve();
    return this._closePromise;
  }
  /**
   * Expose list of watched paths
   * @returns for chaining
   */
  getWatched() {
    const watchList = {};
    this._watched.forEach((entry, dir) => {
      const key = this.options.cwd ? sysPath2.relative(this.options.cwd, dir) : dir;
      const index = key || ONE_DOT;
      watchList[index] = entry.getChildren().sort();
    });
    return watchList;
  }
  emitWithAll(event, args) {
    this.emit(event, ...args);
    if (event !== EVENTS.ERROR)
      this.emit(EVENTS.ALL, event, ...args);
  }
  // Common helpers
  // --------------
  /**
   * Normalize and emit events.
   * Calling _emit DOES NOT MEAN emit() would be called!
   * @param event Type of event
   * @param path File or directory path
   * @param stats arguments to be passed with event
   * @returns the error if defined, otherwise the value of the FSWatcher instance's `closed` flag
   */
  async _emit(event, path, stats) {
    if (this.closed)
      return;
    const opts = this.options;
    if (isWindows)
      path = sysPath2.normalize(path);
    if (opts.cwd)
      path = sysPath2.relative(opts.cwd, path);
    const args = [path];
    if (stats != null)
      args.push(stats);
    const awf = opts.awaitWriteFinish;
    let pw;
    if (awf && (pw = this._pendingWrites.get(path))) {
      pw.lastChange = /* @__PURE__ */ new Date();
      return this;
    }
    if (opts.atomic) {
      if (event === EVENTS.UNLINK) {
        this._pendingUnlinks.set(path, [event, ...args]);
        setTimeout(() => {
          this._pendingUnlinks.forEach((entry, path2) => {
            this.emit(...entry);
            this.emit(EVENTS.ALL, ...entry);
            this._pendingUnlinks.delete(path2);
          });
        }, typeof opts.atomic === "number" ? opts.atomic : 100);
        return this;
      }
      if (event === EVENTS.ADD && this._pendingUnlinks.has(path)) {
        event = EVENTS.CHANGE;
        this._pendingUnlinks.delete(path);
      }
    }
    if (awf && (event === EVENTS.ADD || event === EVENTS.CHANGE) && this._readyEmitted) {
      const awfEmit = (err3, stats2) => {
        if (err3) {
          event = EVENTS.ERROR;
          args[0] = err3;
          this.emitWithAll(event, args);
        } else if (stats2) {
          if (args.length > 1) {
            args[1] = stats2;
          } else {
            args.push(stats2);
          }
          this.emitWithAll(event, args);
        }
      };
      this._awaitWriteFinish(path, awf.stabilityThreshold, event, awfEmit);
      return this;
    }
    if (event === EVENTS.CHANGE) {
      const isThrottled = !this._throttle(EVENTS.CHANGE, path, 50);
      if (isThrottled)
        return this;
    }
    if (opts.alwaysStat && stats === void 0 && (event === EVENTS.ADD || event === EVENTS.ADD_DIR || event === EVENTS.CHANGE)) {
      const fullPath = opts.cwd ? sysPath2.join(opts.cwd, path) : path;
      let stats2;
      try {
        stats2 = await stat3(fullPath);
      } catch (err3) {
      }
      if (!stats2 || this.closed)
        return;
      args.push(stats2);
    }
    this.emitWithAll(event, args);
    return this;
  }
  /**
   * Common handler for errors
   * @returns The error if defined, otherwise the value of the FSWatcher instance's `closed` flag
   */
  _handleError(error) {
    const code = error && error.code;
    if (error && code !== "ENOENT" && code !== "ENOTDIR" && (!this.options.ignorePermissionErrors || code !== "EPERM" && code !== "EACCES")) {
      this.emit(EVENTS.ERROR, error);
    }
    return error || this.closed;
  }
  /**
   * Helper utility for throttling
   * @param actionType type being throttled
   * @param path being acted upon
   * @param timeout duration of time to suppress duplicate actions
   * @returns tracking object or false if action should be suppressed
   */
  _throttle(actionType, path, timeout) {
    if (!this._throttled.has(actionType)) {
      this._throttled.set(actionType, /* @__PURE__ */ new Map());
    }
    const action = this._throttled.get(actionType);
    if (!action)
      throw new Error("invalid throttle");
    const actionPath = action.get(path);
    if (actionPath) {
      actionPath.count++;
      return false;
    }
    let timeoutObject;
    const clear = () => {
      const item = action.get(path);
      const count = item ? item.count : 0;
      action.delete(path);
      clearTimeout(timeoutObject);
      if (item)
        clearTimeout(item.timeoutObject);
      return count;
    };
    timeoutObject = setTimeout(clear, timeout);
    const thr = { timeoutObject, clear, count: 0 };
    action.set(path, thr);
    return thr;
  }
  _incrReadyCount() {
    return this._readyCount++;
  }
  /**
   * Awaits write operation to finish.
   * Polls a newly created file for size variations. When files size does not change for 'threshold' milliseconds calls callback.
   * @param path being acted upon
   * @param threshold Time in milliseconds a file size must be fixed before acknowledging write OP is finished
   * @param event
   * @param awfEmit Callback to be called when ready for event to be emitted.
   */
  _awaitWriteFinish(path, threshold, event, awfEmit) {
    const awf = this.options.awaitWriteFinish;
    if (typeof awf !== "object")
      return;
    const pollInterval = awf.pollInterval;
    let timeoutHandler;
    let fullPath = path;
    if (this.options.cwd && !sysPath2.isAbsolute(path)) {
      fullPath = sysPath2.join(this.options.cwd, path);
    }
    const now = /* @__PURE__ */ new Date();
    const writes = this._pendingWrites;
    function awaitWriteFinishFn(prevStat) {
      statcb(fullPath, (err3, curStat) => {
        if (err3 || !writes.has(path)) {
          if (err3 && err3.code !== "ENOENT")
            awfEmit(err3);
          return;
        }
        const now2 = Number(/* @__PURE__ */ new Date());
        if (prevStat && curStat.size !== prevStat.size) {
          writes.get(path).lastChange = now2;
        }
        const pw = writes.get(path);
        const df = now2 - pw.lastChange;
        if (df >= threshold) {
          writes.delete(path);
          awfEmit(void 0, curStat);
        } else {
          timeoutHandler = setTimeout(awaitWriteFinishFn, pollInterval, curStat);
        }
      });
    }
    if (!writes.has(path)) {
      writes.set(path, {
        lastChange: now,
        cancelWait: () => {
          writes.delete(path);
          clearTimeout(timeoutHandler);
          return event;
        }
      });
      timeoutHandler = setTimeout(awaitWriteFinishFn, pollInterval);
    }
  }
  /**
   * Determines whether user has asked to ignore this path.
   */
  _isIgnored(path, stats) {
    if (this.options.atomic && DOT_RE.test(path))
      return true;
    if (!this._userIgnored) {
      const { cwd } = this.options;
      const ign = this.options.ignored;
      const ignored = (ign || []).map(normalizeIgnored(cwd));
      const ignoredPaths = [...this._ignoredPaths];
      const list = [...ignoredPaths.map(normalizeIgnored(cwd)), ...ignored];
      this._userIgnored = anymatch(list, void 0);
    }
    return this._userIgnored(path, stats);
  }
  _isntIgnored(path, stat4) {
    return !this._isIgnored(path, stat4);
  }
  /**
   * Provides a set of common helpers and properties relating to symlink handling.
   * @param path file or directory pattern being watched
   */
  _getWatchHelpers(path) {
    return new WatchHelper(path, this.options.followSymlinks, this);
  }
  // Directory helpers
  // -----------------
  /**
   * Provides directory tracking objects
   * @param directory path of the directory
   */
  _getWatchedDir(directory) {
    const dir = sysPath2.resolve(directory);
    if (!this._watched.has(dir))
      this._watched.set(dir, new DirEntry(dir, this._boundRemove));
    return this._watched.get(dir);
  }
  // File helpers
  // ------------
  /**
   * Check for read permissions: https://stackoverflow.com/a/11781404/1358405
   */
  _hasReadPermissions(stats) {
    if (this.options.ignorePermissionErrors)
      return true;
    return Boolean(Number(stats.mode) & 256);
  }
  /**
   * Handles emitting unlink events for
   * files and directories, and via recursion, for
   * files and directories within directories that are unlinked
   * @param directory within which the following item is located
   * @param item      base path of item/directory
   */
  _remove(directory, item, isDirectory) {
    const path = sysPath2.join(directory, item);
    const fullPath = sysPath2.resolve(path);
    isDirectory = isDirectory != null ? isDirectory : this._watched.has(path) || this._watched.has(fullPath);
    if (!this._throttle("remove", path, 100))
      return;
    if (!isDirectory && this._watched.size === 1) {
      this.add(directory, item, true);
    }
    const wp = this._getWatchedDir(path);
    const nestedDirectoryChildren = wp.getChildren();
    nestedDirectoryChildren.forEach((nested) => this._remove(path, nested));
    const parent = this._getWatchedDir(directory);
    const wasTracked = parent.has(item);
    parent.remove(item);
    if (this._symlinkPaths.has(fullPath)) {
      this._symlinkPaths.delete(fullPath);
    }
    let relPath = path;
    if (this.options.cwd)
      relPath = sysPath2.relative(this.options.cwd, path);
    if (this.options.awaitWriteFinish && this._pendingWrites.has(relPath)) {
      const event = this._pendingWrites.get(relPath).cancelWait();
      if (event === EVENTS.ADD)
        return;
    }
    this._watched.delete(path);
    this._watched.delete(fullPath);
    const eventName = isDirectory ? EVENTS.UNLINK_DIR : EVENTS.UNLINK;
    if (wasTracked && !this._isIgnored(path))
      this._emit(eventName, path);
    this._closePath(path);
  }
  /**
   * Closes all watchers for a path
   */
  _closePath(path) {
    this._closeFile(path);
    const dir = sysPath2.dirname(path);
    this._getWatchedDir(dir).remove(sysPath2.basename(path));
  }
  /**
   * Closes only file-specific watchers
   */
  _closeFile(path) {
    const closers = this._closers.get(path);
    if (!closers)
      return;
    closers.forEach((closer) => closer());
    this._closers.delete(path);
  }
  _addPathCloser(path, closer) {
    if (!closer)
      return;
    let list = this._closers.get(path);
    if (!list) {
      list = [];
      this._closers.set(path, list);
    }
    list.push(closer);
  }
  _readdirp(root, opts) {
    if (this.closed)
      return;
    const options = { type: EVENTS.ALL, alwaysStat: true, lstat: true, ...opts, depth: 0 };
    let stream = readdirp(root, options);
    this._streams.add(stream);
    stream.once(STR_CLOSE, () => {
      stream = void 0;
    });
    stream.once(STR_END, () => {
      if (stream) {
        this._streams.delete(stream);
        stream = void 0;
      }
    });
    return stream;
  }
};
function watch(paths, options = {}) {
  const watcher = new FSWatcher(options);
  watcher.add(paths);
  return watcher;
}

// src/cli/lib/file-watcher.ts
init_board_reader();
init_task_filename();
var CONTENT_CACHE_LIMIT = 200;
var CONTENT_CACHE_MAX_BYTES = 512 * 1024;
function hashFile2(filePath) {
  return new Promise((resolve18, reject) => {
    const hash = createHash3("sha256");
    const stream = createReadStream3(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve18(hash.digest("hex")));
    stream.on("error", reject);
  });
}
function hashFileSync(filePath) {
  const content = __require("fs").readFileSync(filePath, "utf8");
  return createHash3("sha256").update(content).digest("hex");
}
function taskFilePath(tasksDir, taskId) {
  for (const directory of [tasksDir, join31(tasksDir, "archive")]) {
    const match = resolveTaskFilename(taskId, listTaskFilenames(directory));
    if (match) return join31(directory, match.filename);
  }
  return join31(tasksDir, "archive", `${taskId}.md`);
}
var FileWatcher = class {
  watcher = null;
  taskHashes = /* @__PURE__ */ new Map();
  knownTaskIds = /* @__PURE__ */ new Set();
  listeners = /* @__PURE__ */ new Map();
  debounceTimers = /* @__PURE__ */ new Map();
  debounceDelay = 30;
  watchDebounceDelay = 75;
  pollInterval = null;
  stopped = false;
  /** 📖 Bounded LRU of recent task file contents, keyed by absolute path.
   *  Insertion order is the recency order: a hit re-inserts, an overflow
   *  evicts the oldest entry. */
  contentCache = /* @__PURE__ */ new Map();
  onTaskContentChange = null;
  /** 📖 Wires the live-diff callback (the daemon connects this to the agent
   *  session edit tracker). Pass null to disconnect. Never throws. */
  setOnTaskContentChange(callback) {
    this.onTaskContentChange = callback;
  }
  /**
   * 📖 Start watching task files and kandown.json.
   * Uses chokidar for immediate FS event detection, plus a fallback 500ms
   * poll to catch any races or network-mounted file changes.
   *
   * Tasks live at the project root (`./tasks/`, sibling of `.kandown/`);
   * kandown.json lives inside `.kandown/`.
   */
  start(kandownDir) {
    const tasksDir = getTasksDir(kandownDir);
    const configPath = join31(kandownDir, "kandown.json");
    const existingIds = listTaskIds(kandownDir);
    for (const id of existingIds) {
      this.knownTaskIds.add(id);
      try {
        const filePath = taskFilePath(tasksDir, id);
        this.taskHashes.set(id, hashFileSync(filePath));
        const content = this.readSmallFile(filePath);
        if (content !== void 0) this.contentCacheSet(filePath, content);
      } catch {
      }
    }
    this.watcher = watch([join31(tasksDir, "*.md"), join31(tasksDir, "archive", "*.md"), configPath], {
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 25, pollInterval: 25 },
      alwaysStat: true
    });
    this.watcher.on("all", (event, path) => {
      this.handleFsEvent(event, path, kandownDir);
    });
    this.pollInterval = setInterval(() => {
      this.pollHashes(kandownDir);
    }, 300);
  }
  /**
   * 📖 Stop watching and clean up all resources.
   */
  stop() {
    this.stopped = true;
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
    this.debounceTimers.forEach((t) => clearTimeout(t));
    this.debounceTimers.clear();
    this.taskHashes.clear();
    this.knownTaskIds.clear();
    this.contentCache.clear();
    this.onTaskContentChange = null;
    this.emit("stopped");
  }
  /** 📖 Register an event handler. Returns an unsubscribe function. */
  on(event, handler) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, /* @__PURE__ */ new Set());
    }
    this.listeners.get(event).add(handler);
    return () => {
      this.listeners.get(event)?.delete(handler);
    };
  }
  /** 📖 Current set of known task IDs. */
  getKnownTaskIds() {
    return Array.from(this.knownTaskIds);
  }
  // ─── Private ───────────────────────────────────────────────────────────────
  handleFsEvent(event, filePath, kandownDir) {
    if (this.stopped) return;
    const tasksDir = getTasksDir(kandownDir);
    const configPath = join31(kandownDir, "kandown.json");
    if (filePath === configPath) {
      const key = `config:${event}`;
      const existing = this.debounceTimers.get(key);
      if (existing) clearTimeout(existing);
      this.debounceTimers.set(key, setTimeout(() => {
        this.debounceTimers.delete(key);
        this.emit("configChanged");
      }, this.watchDebounceDelay));
      return;
    }
    const taskId = taskIdFromFilename(basename12(filePath.replace(/\\/g, "/")));
    if (!taskId) return;
    if (event === "add" || event === "change") {
      const key = `task:${taskId}:${event}`;
      const existing = this.debounceTimers.get(key);
      if (existing) clearTimeout(existing);
      this.debounceTimers.set(key, setTimeout(() => {
        this.debounceTimers.delete(key);
        void this.checkTaskContentChange(taskId, filePath, true);
      }, this.watchDebounceDelay));
    } else if (event === "unlink") {
      this.taskHashes.delete(taskId);
      this.knownTaskIds.delete(taskId);
      this.contentCache.delete(filePath);
    }
  }
  // ─── Content cache (live-edit support) ──────────────────────────────────────
  /** 📖 Reads a file only when it is small enough to cache; undefined when it
   *  is too big, unreadable or gone. */
  readSmallFile(filePath) {
    try {
      if (statSync9(filePath).size > CONTENT_CACHE_MAX_BYTES) return void 0;
      return readFileSync25(filePath, "utf8");
    } catch {
      return void 0;
    }
  }
  contentCacheGet(filePath) {
    const hit = this.contentCache.get(filePath);
    if (hit !== void 0) {
      this.contentCache.delete(filePath);
      this.contentCache.set(filePath, hit);
    }
    return hit;
  }
  contentCacheSet(filePath, content) {
    this.contentCache.delete(filePath);
    this.contentCache.set(filePath, content);
    while (this.contentCache.size > CONTENT_CACHE_LIMIT) {
      const oldest = this.contentCache.keys().next();
      if (oldest.done) break;
      this.contentCache.delete(oldest.value);
    }
  }
  /** 📖 After a real content change: read the fresh text, pair it with the
   *  cached before text and notify the live-edit callback. Also refreshes the
   *  cache so the NEXT change has a real before text. Silent no-op when the
   *  file is gone or too big to read. */
  noteContent(filePath) {
    const after = this.readSmallFile(filePath);
    if (after === void 0) return;
    const before = this.contentCacheGet(filePath);
    this.contentCacheSet(filePath, after);
    if (before !== after) this.onTaskContentChange?.(filePath, before, after);
  }
  async checkTaskContentChange(taskId, filePath, isNew) {
    try {
      const newHash = await hashFile2(filePath);
      const oldHash = this.taskHashes.get(taskId);
      if (isNew && !this.knownTaskIds.has(taskId)) {
        this.knownTaskIds.add(taskId);
        this.taskHashes.set(taskId, newHash);
        this.noteContent(filePath);
        this.emit("newTaskDetected", taskId);
        return;
      }
      if (oldHash !== void 0 && newHash !== oldHash) {
        this.taskHashes.set(taskId, newHash);
        this.noteContent(filePath);
        this.emit("taskChanged", taskId);
      } else if (oldHash === void 0) {
        this.knownTaskIds.add(taskId);
        this.taskHashes.set(taskId, newHash);
        this.noteContent(filePath);
        if (isNew) {
          this.emit("newTaskDetected", taskId);
        }
      }
    } catch {
    }
  }
  /** 📖 Fallback poll — catches changes that chokidar missed (network mounts, exotic FS). */
  async pollHashes(kandownDir) {
    if (this.stopped) return;
    const tasksDir = getTasksDir(kandownDir);
    const configPath = join31(kandownDir, "kandown.json");
    try {
      const newHash = hashFileSync(configPath);
    } catch {
    }
    for (const taskId of this.knownTaskIds) {
      const filePath = taskFilePath(tasksDir, taskId);
      try {
        statSync9(filePath);
        const newHash = await hashFile2(filePath);
        const oldHash = this.taskHashes.get(taskId);
        if (oldHash !== void 0 && newHash !== oldHash) {
          this.taskHashes.set(taskId, newHash);
          this.noteContent(filePath);
          this.emit("taskChanged", taskId);
        }
      } catch {
        this.taskHashes.delete(taskId);
        this.knownTaskIds.delete(taskId);
        this.contentCache.delete(filePath);
      }
    }
    const currentIds = listTaskIds(kandownDir);
    for (const id of currentIds) {
      if (!this.knownTaskIds.has(id)) {
        const filePath = taskFilePath(tasksDir, id);
        try {
          const newHash = await hashFile2(filePath);
          this.knownTaskIds.add(id);
          this.taskHashes.set(id, newHash);
          this.noteContent(filePath);
          this.emit("newTaskDetected", id);
        } catch {
        }
      }
    }
  }
  debouncedEmit(event, ...args) {
    const key = event + JSON.stringify(args);
    const existing = this.debounceTimers.get(key);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.debounceTimers.delete(key);
      this.emit(event, ...args);
    }, this.debounceDelay);
    this.debounceTimers.set(key, timer);
  }
  emit(event, ...args) {
    if (this.stopped) return;
    const handlers = this.listeners.get(event);
    handlers?.forEach((handler) => {
      if (event === "configChanged") {
        handler();
      } else if (event === "taskChanged") {
        handler(...args);
      } else if (event === "newTaskDetected") {
        handler(...args);
      } else {
        handler();
      }
    });
  }
};
function createWatcher() {
  return new FileWatcher();
}

// src/cli/lib/agent/session-index.ts
import { mkdirSync as mkdirSync13, readFileSync as readFileSync26, readdirSync as readdirSync12, realpathSync as realpathSync2, unlinkSync as unlinkSync7 } from "fs";
import { homedir as homedir15 } from "os";
import { join as join32 } from "path";
init_atomic_write();
function sessionIndexBaseDir() {
  return join32(homedir15(), ".kandown", "sessions");
}
function sessionIndexDir(projectRoot) {
  const canonicalProject = canonicalizeProjectPath(projectRoot, realpathSync2);
  return join32(sessionIndexBaseDir(), projectHash(canonicalProject));
}
function entryFileName(id) {
  if (typeof id !== "string") return null;
  const safe = id.replace(/[^A-Za-z0-9._-]/g, "_");
  return safe ? `${safe}.json` : null;
}
function entryPath(projectRoot, id) {
  const fileName = entryFileName(id);
  return fileName ? join32(sessionIndexDir(projectRoot), fileName) : null;
}
function isSessionIndexEntry(value) {
  if (!value || typeof value !== "object") return false;
  const item = value;
  if (typeof item.id !== "string" || !item.id) return false;
  if (typeof item.harnessId !== "string" || !item.harnessId) return false;
  if (typeof item.title !== "string") return false;
  if (typeof item.createdAt !== "string" || typeof item.updatedAt !== "string") return false;
  if (item.harnessSessionId !== void 0 && typeof item.harnessSessionId !== "string") return false;
  if (item.taskId !== void 0 && typeof item.taskId !== "string") return false;
  return true;
}
function readEntry(projectRoot, id) {
  const file = entryPath(projectRoot, id);
  if (!file) return null;
  try {
    const parsed = JSON.parse(readFileSync26(file, "utf8"));
    return isSessionIndexEntry(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
function upsertSessionIndexEntry(projectRoot, entry) {
  const file = entryPath(projectRoot, entry?.id ?? "");
  if (!file) return;
  try {
    mkdirSync13(sessionIndexDir(projectRoot), { recursive: true });
    atomicWriteFileSync(file, `${JSON.stringify(entry, null, 2)}
`);
  } catch {
  }
}
function patchSessionIndexEntry(projectRoot, id, patch) {
  if (typeof id !== "string" || !id) return;
  const existing = readEntry(projectRoot, id);
  if (!existing) return;
  const next = {
    ...existing,
    ...patch.harnessSessionId !== void 0 ? { harnessSessionId: patch.harnessSessionId } : {},
    ...patch.title !== void 0 ? { title: patch.title } : {},
    ...patch.taskId !== void 0 ? { taskId: patch.taskId } : {},
    updatedAt: patch.updatedAt ?? (/* @__PURE__ */ new Date()).toISOString()
  };
  upsertSessionIndexEntry(projectRoot, next);
}
function forgetSessionIndexEntry(projectRoot, id) {
  const file = entryPath(projectRoot, id);
  if (!file) return;
  try {
    unlinkSync7(file);
  } catch {
  }
}
function listSessionIndexEntries(projectRoot) {
  const dir = sessionIndexDir(projectRoot);
  let fileNames;
  try {
    fileNames = readdirSync12(dir);
  } catch {
    return [];
  }
  const entries = [];
  for (const fileName of fileNames) {
    if (!fileName.endsWith(".json")) continue;
    try {
      const parsed = JSON.parse(readFileSync26(join32(dir, fileName), "utf8"));
      if (isSessionIndexEntry(parsed)) entries.push(parsed);
    } catch {
      continue;
    }
  }
  return entries.sort(
    (a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)
  );
}
function indexEntryForPrompt(prompt) {
  const firstLine = prompt.split("\n").map((line) => line.trim()).find((line) => line.length > 0) ?? "";
  const collapsed = firstLine.replace(/\s+/g, " ").trim();
  return collapsed.slice(0, 60).trimEnd();
}

// src/lib/task-content-hash.ts
var CONTENT_HASH_LENGTH = 16;
function contentHash(content) {
  return sha256Hex(content).slice(0, CONTENT_HASH_LENGTH);
}

// src/cli/lib/server.ts
init_updater();
init_atomic_write();

// src/cli/lib/task-move.ts
init_atomic_write();
init_board_reader();
init_config2();
import { readFileSync as readFileSync27 } from "fs";
init_dependencies();
init_dod_gate();
init_parser();
init_done_date();
init_serializer();
init_task_meta();
init_rank();
function userReadyExtensionReason(taskId, target, reason) {
  return `Cannot move ${taskId} to ${target}: ${reason ?? "blocked by an extension"}`;
}
var moveLocks = /* @__PURE__ */ new Map();
async function withProjectMoveLock(projectKey, operation) {
  const previous = moveLocks.get(projectKey) ?? Promise.resolve();
  let release = () => {
  };
  const current = new Promise((resolveLock) => {
    release = resolveLock;
  });
  const tail = previous.then(() => current);
  moveLocks.set(projectKey, tail);
  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (moveLocks.get(projectKey) === tail) moveLocks.delete(projectKey);
  }
}
async function performTaskMove(host, kandownDir, taskId, targetStatus, toIndex) {
  const taskPath = findTaskPath(kandownDir, taskId);
  if (!taskPath) {
    return { ok: false, kind: "not-found", reason: `Task not found: ${taskId}` };
  }
  const config = loadConfig(kandownDir);
  const board = readBoard(kandownDir);
  const sourceColumn = board.columns.find((column) => column.tasks.some((task) => task.id === taskId));
  const targetColumn = board.columns.find((column) => column.name.toLowerCase() === targetStatus.toLowerCase());
  if (!sourceColumn) {
    return { ok: false, kind: "not-found", reason: `Task is not active: ${taskId}` };
  }
  if (!targetColumn) {
    return { ok: false, kind: "invalid-target", reason: `Unknown status: ${targetStatus}` };
  }
  const target = targetColumn.name;
  const parsed = readTask(kandownDir, taskId);
  const from = typeof parsed.frontmatter.status === "string" ? parsed.frontmatter.status : sourceColumn.name;
  const allTasks = listTaskIds(kandownDir).map((id) => {
    try {
      return readTask(kandownDir, id);
    } catch {
      return null;
    }
  }).filter((task) => task !== null);
  const snapshot = resolveDependencyStatus(allTasks, config);
  const dependencyVerdict = resolveTransition(parsed, target, snapshot, config);
  if (!dependencyVerdict.allowed) {
    const error = new DependencyGateError(taskId, target, dependencyVerdict.blockedBy);
    return {
      ok: false,
      kind: "dependency",
      reason: error.message,
      blockedBy: dependencyVerdict.blockedBy
    };
  }
  const dodVerdict = resolveDodGate({
    id: taskId,
    status: from,
    progress: taskToBoardTask(parsed).progress,
    sessions: parsed.frontmatter.sessions
  }, target, config);
  if (!dodVerdict.allowed) {
    if (dodVerdict.kind === "open-dods") return { ok: false, kind: "dod", reason: dodVerdict.message };
    try {
      writeReturnedTask(kandownDir, taskId, taskPath, dodVerdict);
    } catch {
      return { ok: false, kind: "write", reason: `Failed to persist move for ${taskId}` };
    }
    return { ok: false, kind: "dod", reason: dodVerdict.message, returnedTo: dodVerdict.returnTo };
  }
  const extensionVerdict = await runExtensionMoveGates(host, kandownDir, taskId, from, target, "browser");
  if (!extensionVerdict.allowed) {
    return {
      ok: false,
      kind: "extension",
      reason: userReadyExtensionReason(taskId, target, extensionVerdict.reason)
    };
  }
  const sourceIds = sourceColumn.tasks.map((task) => task.id).filter((id) => id !== taskId);
  const targetIds = sourceColumn === targetColumn ? sourceIds : targetColumn.tasks.map((task) => task.id).filter((id) => id !== taskId);
  const insertionIndex = toIndex === void 0 ? targetIds.length : Math.max(0, Math.min(Math.trunc(toIndex), targetIds.length));
  targetIds.splice(insertionIndex, 0, taskId);
  const rankOf = (id) => {
    if (!id) return null;
    try {
      return readTask(kandownDir, id).frontmatter.rank;
    } catch {
      return null;
    }
  };
  const ranked = !isDoneColumn(target, config);
  const newRank = rankForPosition(
    ranked ? rankOf(targetIds[insertionIndex - 1]) : null,
    ranked ? rankOf(targetIds[insertionIndex + 1]) : null,
    listTaskIds(kandownDir).map(rankOf),
    rankOf(taskId)
  );
  const failedIds = [];
  const path = findTaskPath(kandownDir, taskId);
  if (!path) {
    failedIds.push(taskId);
  } else {
    try {
      const current = readTask(kandownDir, taskId);
      const nextContent = serializeTaskFile(stampUpdated(withDoneDate({
        ...current.frontmatter,
        id: taskId,
        status: target,
        rank: newRank
      }, current.frontmatter.status, config)), current.body);
      const prevContent = readFileSync27(path, "utf8");
      atomicWriteFileSync(path, nextContent);
      pushUndo(kandownDir, {
        type: "move",
        taskId,
        path,
        previousContent: prevContent,
        newContent: nextContent,
        timestamp: Date.now()
      });
    } catch {
      failedIds.push(taskId);
    }
  }
  const uniqueFailedIds = [...new Set(failedIds)];
  if (uniqueFailedIds.includes(taskId)) {
    return {
      ok: false,
      kind: "write",
      reason: `Failed to persist move for ${taskId}`
    };
  }
  try {
    const moved = readTask(kandownDir, taskId);
    const frontmatter = moved.frontmatter;
    const event = {
      type: "task:afterMove",
      task: {
        id: taskId,
        frontmatter,
        plugins: frontmatter.plugins
      },
      from,
      to: target
    };
    host.dispatchSync(event);
    host.dispatchLifecycle(event);
  } catch {
  }
  return { ok: true, from, to: target, failedIds: uniqueFailedIds };
}
async function moveTaskWithGates(host, kandownDir, taskId, targetStatus, toIndex) {
  return withProjectMoveLock(kandownDir, () => performTaskMove(host, kandownDir, taskId, targetStatus, toIndex));
}

// src/cli/lib/extensions-store.ts
import { mkdirSync as mkdirSync14, writeFileSync as writeFileSync9 } from "fs";
import { join as join33 } from "path";
var DEFAULT_REGISTRY_URL = "https://raw.githubusercontent.com/vava-nessa/kandown/main/registry/extensions.json";
var REGISTRY_FILES = ["manifest.json", "index.js", "index.ts", "web.js", "styles.css"];
async function fetchRegistry(url = DEFAULT_REGISTRY_URL) {
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return { entries: [], url, error: `HTTP ${res.status}` };
    const data = await res.json();
    const entries = Array.isArray(data) ? data : data.entries ?? [];
    return { entries: Array.isArray(entries) ? entries : [], url };
  } catch (e) {
    return { entries: [], url, error: e instanceof Error ? e.message : String(e) };
  }
}
function githubRawBase(repo, ref) {
  const cleaned = repo.replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "");
  return `https://raw.githubusercontent.com/${cleaned}/${ref}`;
}
function githubRawBaseHead(repo) {
  return githubRawBase(repo, "HEAD");
}
async function installExtension2(projectDir, input) {
  let baseUrl;
  let manifestPath;
  if (input.entry) {
    const ref = input.entry.ref || "HEAD";
    baseUrl = `${githubRawBase(input.entry.repo, ref)}/${input.entry.path || ""}`.replace(/\/$/, "");
    manifestPath = "manifest.json";
  } else if (input.url) {
    baseUrl = githubRawBaseHead(input.url).replace(/\/$/, "");
    manifestPath = "manifest.json";
  } else {
    return { ok: false, error: "Provide a registry entry or a GitHub URL." };
  }
  const manifestUrl = `${baseUrl}/${manifestPath}`;
  let manifestJson;
  try {
    const res = await fetch(manifestUrl, { headers: { Accept: "application/json" } });
    if (!res.ok) return { ok: false, error: `manifest fetch failed: HTTP ${res.status}` };
    manifestJson = await res.text();
  } catch (e) {
    return { ok: false, error: `manifest fetch failed: ${e instanceof Error ? e.message : String(e)}` };
  }
  let manifest;
  try {
    manifest = JSON.parse(manifestJson);
  } catch {
    return { ok: false, error: "manifest.json is not valid JSON" };
  }
  if (!manifest.id || !/^[a-z][a-z0-9-]{0,63}$/.test(manifest.id)) {
    return { ok: false, error: "manifest.json is missing a valid id" };
  }
  const destDir = join33(projectDir, ".kandown", "extensions", manifest.id);
  mkdirSync14(destDir, { recursive: true });
  const copied = [];
  const write = (relPath, content) => {
    writeFileSync9(join33(destDir, relPath), content, "utf8");
    copied.push(relPath);
  };
  write("manifest.json", manifestJson);
  const otherFiles = REGISTRY_FILES.filter((f) => f !== "manifest.json");
  const results = await Promise.allSettled(
    otherFiles.map(async (f) => {
      const r = await fetch(`${baseUrl}/${f}`);
      if (!r.ok) return null;
      const text = await r.text();
      write(f, text);
      return f;
    })
  );
  return {
    ok: true,
    id: manifest.id
  };
}

// src/cli/lib/themes-store.ts
import { existsSync as existsSync27, mkdirSync as mkdirSync15, writeFileSync as writeFileSync10 } from "fs";
import { join as join34 } from "path";

// src/lib/themes/shared.ts
var sharedLight = {
  "destructive": "0 72% 51%",
  "destructive-foreground": "0 0% 100%",
  "success": "148 55% 39%",
  "warning": "38 82% 49%",
  "grid": "220 13% 0% / 0.05",
  "grid-strong": "220 13% 0% / 0.085"
};
var sharedDark = {
  "destructive": "358 74% 59%",
  "destructive-foreground": "0 0% 100%",
  "success": "151 55% 42%",
  "warning": "38 82% 57%",
  "grid": "0 0% 100% / 0.018",
  "grid-strong": "0 0% 100% / 0.04"
};

// src/lib/themes/base.ts
var baseTheme = {
  id: "base",
  name: "Base",
  author: "Kandown",
  description: "The single house theme: neutral paper surfaces, brand lime accents, quiet 6px radius.",
  appearance: {
    radius: "6px",
    borderWidth: "1px",
    shadows: "soft",
    density: "comfortable",
    glass: false,
    motion: "subtle"
  },
  fonts: {
    sans: "'Inter var', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    display: "'Inter Tight', 'Inter var', Inter, sans-serif",
    mono: "'SF Mono', Menlo, Monaco, Consolas, monospace"
  },
  light: {
    ...sharedLight,
    "background": "0 0% 99%",
    "foreground": "0 0% 10%",
    "card": "0 0% 100%",
    "card-foreground": "0 0% 10%",
    "popover": "0 0% 100%",
    "popover-foreground": "0 0% 10%",
    "primary": "91 67% 40%",
    "primary-foreground": "96 55% 9%",
    "secondary": "0 0% 95%",
    "secondary-foreground": "0 0% 18%",
    "muted": "0 0% 95%",
    "muted-foreground": "0 0% 42%",
    "accent": "0 0% 93%",
    "accent-foreground": "0 0% 12%",
    "border": "0 0% 91%",
    "border-strong": "0 0% 84%",
    "border-focus": "91 67% 40%",
    "input": "0 0% 90%",
    "ring": "91 67% 40%",
    "success": "130 90% 28%",
    "grid": "0 0% 20% / 0.05",
    "grid-strong": "0 0% 20% / 0.09",
    "glass": "0 0% 100% / 0.8",
    "glass-border": "0 0% 88% / 0.85",
    // 📖 Code blocks mirror the BASE_CODE_TOKENS_LIGHT safety net in
    // src/lib/theme.ts exactly: one source of truth for these values, so a
    // stripped community theme backfills to the same look as the bundle.
    "code-bg": "220 14% 96%",
    "code-fg": "220 30% 12%",
    "code-inline-bg": "75 35% 90%",
    "code-inline-fg": "120 25% 18%",
    "code-block-border": "220 14% 88%"
  },
  dark: {
    ...sharedDark,
    "background": "0 0% 7%",
    "foreground": "0 0% 93%",
    "card": "0 0% 10%",
    "card-foreground": "0 0% 93%",
    "popover": "0 0% 11%",
    "popover-foreground": "0 0% 93%",
    "primary": "92 74% 55%",
    "primary-foreground": "0 0% 7%",
    "secondary": "0 0% 15%",
    "secondary-foreground": "0 0% 93%",
    "muted": "0 0% 13%",
    "muted-foreground": "0 0% 60%",
    "accent": "0 0% 17%",
    "accent-foreground": "0 0% 93%",
    "border": "0 0% 18%",
    "border-strong": "0 0% 26%",
    "border-focus": "92 74% 55%",
    "input": "0 0% 18%",
    "ring": "92 74% 55%",
    "success": "130 90% 48%",
    "grid": "0 0% 60% / 0.03",
    "grid-strong": "0 0% 60% / 0.06",
    "glass": "0 0% 10% / 0.8",
    "glass-border": "0 0% 24% / 0.8",
    // 📖 Code blocks mirror the BASE_CODE_TOKENS_DARK safety net in
    // src/lib/theme.ts exactly (deep neutral close to github-dark's own
    // #0d1117, so the bundled Shiki light tokens stay readable).
    "code-bg": "220 15% 11%",
    "code-fg": "80 20% 92%",
    "code-inline-bg": "92 20% 22%",
    "code-inline-fg": "92 50% 78%",
    "code-block-border": "220 14% 22%"
  }
};

// src/lib/themes/index.ts
var THEME_PRESETS = [baseTheme];

// src/lib/theme.ts
var LEGACY_SKIN_MAP = {};
var SKIN_OPTIONS = THEME_PRESETS.map((t) => ({
  id: t.id,
  label: t.name,
  description: t.description ?? "",
  light: t.light,
  dark: t.dark
}));
var customThemesRegistry = [];
function getAllThemes() {
  return [...THEME_PRESETS, ...customThemesRegistry];
}
function normalizeSkinId(value) {
  if (typeof value !== "string") return "base";
  const all = getAllThemes();
  const target = LEGACY_SKIN_MAP[value] ?? value;
  return all.some((t) => t.id === target) ? target : "base";
}

// src/cli/lib/themes-store.ts
var DEFAULT_REGISTRY_URL2 = "https://raw.githubusercontent.com/vava-nessa/kandown/main/registry/themes.json";
async function fetchRegistry2(url = DEFAULT_REGISTRY_URL2) {
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return { entries: [], url, error: `HTTP ${res.status}` };
    const data = await res.json();
    const entries = Array.isArray(data) ? data : data.entries ?? [];
    return { entries: Array.isArray(entries) ? entries : [], url };
  } catch (e) {
    return { entries: [], url, error: e instanceof Error ? e.message : String(e) };
  }
}
function githubRawBase2(repo, ref) {
  const cleaned = repo.replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "");
  return `https://raw.githubusercontent.com/${cleaned}/${ref}`;
}
async function installTheme(projectDir, input) {
  let themeUrl;
  if (input.entry) {
    const ref = input.entry.ref || "HEAD";
    const base = githubRawBase2(input.entry.repo, ref);
    const path = input.entry.path || `registry/themes/${input.entry.id}.json`;
    themeUrl = `${base}/${path}`.replace(/\/+$/, "");
  } else if (input.url) {
    const trimmed = input.url.replace(/\/+$/, "");
    if (trimmed.includes("raw.githubusercontent.com")) {
      themeUrl = trimmed;
    } else {
      const base = githubRawBase2(trimmed, "HEAD");
      themeUrl = `${base}/registry/themes/${guessIdFromUrl(trimmed)}.json`;
    }
  } else {
    return { ok: false, error: "Provide a registry entry or a GitHub URL." };
  }
  let themeJson;
  try {
    const res = await fetch(themeUrl, { headers: { Accept: "application/json" } });
    if (!res.ok) return { ok: false, error: `theme fetch failed: HTTP ${res.status}` };
    themeJson = await res.text();
  } catch (e) {
    return { ok: false, error: `theme fetch failed: ${e instanceof Error ? e.message : String(e)}` };
  }
  let theme;
  try {
    theme = JSON.parse(themeJson);
  } catch {
    return { ok: false, error: "theme file is not valid JSON" };
  }
  if (!theme.id || !/^[a-z][a-z0-9-]{0,63}$/.test(theme.id)) {
    return { ok: false, error: "theme is missing a valid id" };
  }
  normalizeSkinId(theme.id);
  const { description: _desc, author: _author, name: _name, ..._rest } = theme;
  const destDir = join34(projectDir, ".kandown", "themes");
  mkdirSync15(destDir, { recursive: true });
  writeFileSync10(join34(destDir, `${theme.id}.json`), `${themeJson}
`, "utf8");
  return { ok: true, id: theme.id };
}
function guessIdFromUrl(url) {
  const m = url.match(/\/([a-z0-9_-]+?)(?:\.git)?$/i);
  return m ? m[1].toLowerCase().replace(/[^a-z0-9-]/g, "-") : "unknown";
}
function base64EncodeUtf8(input) {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(input, "utf8").toString("base64");
  }
  return btoa(unescape(encodeURIComponent(input)));
}
function buildProposeUrl(opts) {
  const branch = opts.branch ?? "main";
  const dir = (opts.dir ?? "registry/themes").replace(/\/+$/, "");
  const params = new URLSearchParams({
    filename: `${dir}/${opts.themeId}.json`,
    value: base64EncodeUtf8(opts.json)
  });
  return `https://github.com/${opts.githubOwner}/${opts.githubRepo}/new/${branch}/${dir}?${params.toString()}`;
}
function listInstalledThemes(projectDir) {
  const dir = join34(projectDir, ".kandown", "themes");
  if (!existsSync27(dir)) return [];
  const themes = [];
  const { readFileSync: readFileSync41, readdirSync: readdirSync18 } = __require("fs");
  for (const file of readdirSync18(dir)) {
    if (!file.endsWith(".json")) continue;
    try {
      const raw = readFileSync41(join34(dir, file), "utf8");
      const parsed = JSON.parse(raw);
      if (parsed && parsed.id && parsed.light && parsed.dark) {
        themes.push({ ...parsed, isCustom: true });
      }
    } catch {
    }
  }
  return themes;
}

// src/cli/lib/server.ts
init_workflows_cli();

// src/cli/lib/runner/default-runner.ts
init_board_reader();
init_config2();
var ALWAYS_AVAILABLE = { available: true, endpoint: null, version: null };
function mapSessionStatus(status) {
  switch (status) {
    case "starting":
      return "starting";
    case "running":
      return "working";
    case "completed":
      return "done";
    case "stopped":
      return "gone";
    case "failed":
      return "failed";
    default:
      return "unknown";
  }
}
function renderEventsAsText(events) {
  const lines = [];
  let pending = "";
  const flush = () => {
    if (!pending.trim()) {
      pending = "";
      return;
    }
    lines.push(...pending.replace(/\n+$/, "").split("\n"));
    pending = "";
  };
  for (const event of events) {
    switch (event.type) {
      case "message_delta":
        if (event.channel === "text") pending += event.text;
        break;
      case "tool_started":
        flush();
        lines.push(`\xB7 ${event.toolName}${event.summary ? ` ${event.summary}` : ""}`);
        break;
      case "error":
        flush();
        lines.push(`! ${event.message}`);
        break;
      case "turn_completed":
        flush();
        break;
      case "stopped":
        flush();
        lines.push(`- session ${event.reason}${typeof event.exitCode === "number" ? ` (exit ${event.exitCode})` : ""}`);
        break;
      default:
        break;
    }
  }
  flush();
  return lines.join("\n");
}
function snapshotEvents(sessionId) {
  const collected = [];
  const unsubscribe = subscribeAgentSession(sessionId, (event) => {
    collected.push(event);
  });
  if (!unsubscribe) return collected;
  unsubscribe();
  return collected;
}
function createDefaultRunner(kandownDir) {
  const projectRoot = () => getProjectRoot(kandownDir);
  return {
    id: "default",
    name: "Kandown",
    detect() {
      return ALWAYS_AVAILABLE;
    },
    async start(request) {
      const compiled = compileProjectKandownWork(kandownDir, request.taskId);
      const config = loadConfig(kandownDir);
      const root = projectRoot();
      const session = createAgentSession({
        harnessId: request.agentId,
        projectRoot: root,
        prompt: compiled.markdown,
        permissionMode: config.agent.permissionMode
      });
      const now = (/* @__PURE__ */ new Date()).toISOString();
      upsertSessionIndexEntry(root, {
        id: session.id,
        harnessId: session.harnessId,
        title: indexEntryForPrompt(`${request.taskId} ${compiled.markdown}`),
        taskId: request.taskId,
        createdAt: now,
        updatedAt: now
      });
      return {
        runnerId: "default",
        runId: session.id,
        taskId: request.taskId,
        agentId: session.harnessId,
        state: mapSessionStatus(session.status),
        startedAt: session.startedAt
      };
    },
    async list() {
      const byId = new Map(listSessionIndexEntries(projectRoot()).map((entry) => [entry.id, entry]));
      return listAgentSessions().map((session) => ({
        runnerId: "default",
        runId: session.id,
        taskId: byId.get(session.id)?.taskId ?? null,
        agentId: session.harnessId,
        state: mapSessionStatus(session.status),
        startedAt: session.startedAt,
        ...byId.get(session.id)?.title ? { label: byId.get(session.id).title } : {}
      }));
    },
    async read(runId, lines) {
      if (!getAgentSession(runId)) return { text: "", truncated: false };
      const text = renderEventsAsText(snapshotEvents(runId));
      const all = text ? text.split("\n") : [];
      const wanted = Math.max(1, lines);
      const kept = all.slice(-wanted);
      return { text: kept.join("\n"), truncated: kept.length < all.length };
    },
    async stop(runId) {
      stopAgentSession(runId);
    }
  };
}

// src/cli/lib/runner/herdr-client.ts
import { execFile as execFile2, execFileSync as execFileSync4 } from "child_process";
import { existsSync as existsSync30 } from "fs";
import { homedir as homedir16 } from "os";
import { join as join37 } from "path";
import { promisify as promisify2 } from "util";
var execFileAsync = promisify2(execFile2);
var HERDR_TAB_LABEL_PREFIX = "kd:";
var DETECT_TTL_MS = 3e4;
var CALL_TIMEOUT_MS = 8e3;
var MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
var cached = null;
function herdrSocketPath() {
  const explicit = process.env.HERDR_SOCKET;
  if (explicit && explicit.trim()) return explicit.trim();
  const xdg = process.env.XDG_CONFIG_HOME;
  const base = xdg && xdg.trim() ? xdg.trim() : join37(homedir16(), ".config");
  return join37(base, "herdr", "herdr.sock");
}
function detectHerdr() {
  const now = Date.now();
  if (cached && now - cached.at < DETECT_TTL_MS) return cached.value;
  const value = probe();
  cached = { at: now, value };
  return value;
}
function probe() {
  const socket = herdrSocketPath();
  let binPath = null;
  try {
    binPath = resolveBinPath("herdr");
  } catch {
    binPath = null;
  }
  if (!binPath) {
    return { available: false, endpoint: socket, version: null, reason: "herdr is not on PATH" };
  }
  let socketExists = false;
  try {
    socketExists = existsSync30(socket);
  } catch {
    socketExists = false;
  }
  if (!socketExists) {
    return { available: false, endpoint: socket, version: null, reason: "no running herdr server" };
  }
  return { available: true, endpoint: socket, version: probeVersion2(binPath) };
}
function probeVersion2(binPath) {
  try {
    const out = execFileSync4(binPath, ["--version"], {
      encoding: "utf8",
      timeout: 3e3,
      stdio: ["ignore", "pipe", "ignore"]
    });
    const first = out.split("\n").map((line) => line.trim()).find(Boolean);
    return first ? first.slice(0, 80) : null;
  } catch {
    return null;
  }
}
async function herdrCall(args, timeoutMs = CALL_TIMEOUT_MS) {
  const availability = detectHerdr();
  if (!availability.available) return { ok: false, error: availability.reason ?? "herdr unavailable" };
  try {
    const { stdout } = await execFileAsync("herdr", args, {
      encoding: "utf8",
      timeout: timeoutMs,
      maxBuffer: MAX_OUTPUT_BYTES
    });
    const trimmed = stdout.trim();
    if (!trimmed) return { ok: true, result: {} };
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && "result" in parsed) return { ok: true, result: parsed.result };
    return { ok: true, result: parsed };
  } catch (error) {
    return { ok: false, error: describeCallFailure(error) };
  }
}
async function herdrCallText(args, timeoutMs = CALL_TIMEOUT_MS) {
  const availability = detectHerdr();
  if (!availability.available) return { ok: false, error: availability.reason ?? "herdr unavailable" };
  try {
    const { stdout } = await execFileAsync("herdr", args, {
      encoding: "utf8",
      timeout: timeoutMs,
      maxBuffer: MAX_OUTPUT_BYTES
    });
    return { ok: true, text: stdout };
  } catch (error) {
    return { ok: false, error: describeCallFailure(error) };
  }
}
function describeCallFailure(error) {
  const stderr = typeof error === "object" && error && "stderr" in error ? String(error.stderr ?? "") : "";
  const trimmed = stderr.trim();
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed);
      const detail = typeof parsed.error === "string" ? parsed.error : parsed.error?.message ?? parsed.error?.code;
      if (detail) return String(detail).slice(0, 400);
    } catch {
      return trimmed.slice(0, 400);
    }
  }
  return error instanceof Error ? error.message.slice(0, 400) : String(error).slice(0, 400);
}
function asRecord(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}
function asString2(value) {
  return typeof value === "string" && value.length > 0 ? value : null;
}
function parseHerdrPanes(payload) {
  const root = asRecord(payload);
  const panes = root?.panes;
  if (!Array.isArray(panes)) return [];
  const out = [];
  for (const entry of panes) {
    const pane = asRecord(entry);
    if (!pane) continue;
    const paneId = asString2(pane.pane_id);
    const tabId = asString2(pane.tab_id);
    const workspaceId = asString2(pane.workspace_id);
    if (!paneId || !tabId || !workspaceId) continue;
    out.push({
      paneId,
      tabId,
      workspaceId,
      cwd: asString2(pane.cwd),
      agent: asString2(pane.agent),
      status: asString2(pane.agent_status)
    });
  }
  return out;
}
function parseHerdrTabs(payload) {
  const root = asRecord(payload);
  const tabs = root?.tabs;
  if (!Array.isArray(tabs)) return [];
  const out = [];
  for (const entry of tabs) {
    const tab = asRecord(entry);
    if (!tab) continue;
    const tabId = asString2(tab.tab_id);
    const workspaceId = asString2(tab.workspace_id);
    if (!tabId || !workspaceId) continue;
    out.push({ tabId, workspaceId, label: asString2(tab.label) ?? "", status: asString2(tab.agent_status) });
  }
  return out;
}
function mapHerdrStatus(status) {
  switch (status) {
    case "working":
      return "working";
    case "blocked":
      return "blocked";
    case "done":
      return "done";
    case "idle":
      return "idle";
    case "unknown":
      return "unknown";
    default:
      return "gone";
  }
}
function tabLabelForTask(taskId) {
  return `${HERDR_TAB_LABEL_PREFIX}${taskId}`;
}
function taskIdFromTabLabel(label) {
  if (!label || !label.startsWith(HERDR_TAB_LABEL_PREFIX)) return null;
  const rest = label.slice(HERDR_TAB_LABEL_PREFIX.length).trim();
  return /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(rest) ? rest : null;
}
function pickWorkspaceForProject(panes, projectRoot) {
  const normalized = projectRoot.replace(/\/+$/, "");
  if (!normalized) return null;
  const counts = /* @__PURE__ */ new Map();
  for (const pane of panes) {
    if (!pane.cwd) continue;
    const cwd = pane.cwd.replace(/\/+$/, "");
    if (cwd !== normalized && !cwd.startsWith(`${normalized}/`)) continue;
    counts.set(pane.workspaceId, (counts.get(pane.workspaceId) ?? 0) + 1);
  }
  let best = null;
  let bestCount = 0;
  for (const [workspaceId, count] of counts) {
    if (count > bestCount) {
      best = workspaceId;
      bestCount = count;
    }
  }
  return best;
}

// src/cli/lib/runner/herdr-runner.ts
init_board_reader();

// src/cli/lib/launcher.ts
init_board_reader();
import { execSync as execSync2, spawn as spawn8 } from "child_process";
import { writeFileSync as writeFileSync11 } from "fs";
import { join as join38 } from "path";
import { tmpdir } from "os";
init_config2();
init_config();
function prepareAgentLaunch(opts) {
  const { taskId, agentId, kandownDir, handoff, queue } = opts;
  const agentDef = getAgentById(agentId, kandownDir);
  if (!agentDef) {
    throw new Error(`Unknown agent: ${agentId}`);
  }
  let task;
  try {
    task = readTask(kandownDir, taskId);
  } catch (e) {
    throw new Error(`Failed to read task ${taskId}: ${e.message}`);
  }
  const config = loadConfig(kandownDir);
  const originalStatus = task.frontmatter.status || config.board.columns[0];
  const activeStatus = resolveColumnNameByRole(config, "active") ?? config.board.columns[0];
  const terminalStatus2 = resolveColumnNameByRole(config, "terminal") ?? config.board.columns.at(-1);
  const agentDoc = compileProjectKandownWork(kandownDir, taskId).markdown;
  const taskFileContent = [
    `---`,
    `id: ${task.frontmatter.id}`,
    `title: ${task.frontmatter.title}`,
    `status: ${task.frontmatter.status ?? "unknown"}`,
    `---`,
    "",
    task.body.trim()
  ].join("\n");
  const { systemPrompt, taskPrompt } = buildPrompt(agentDoc, taskFileContent, taskId, kandownDir, activeStatus, terminalStatus2, handoff, queue);
  assignTaskToAgent(kandownDir, taskId, agentDef.id);
  const taskMoved = moveTaskToColumn(kandownDir, taskId, activeStatus);
  if (!taskMoved) {
    throw new Error(`Could not move task ${taskId} to ${activeStatus}: task file missing or unwritable.`);
  }
  const contextFile = join38(tmpdir(), `kandown-${taskId}-context.md`);
  const prompt = `${systemPrompt}

---

${taskPrompt}`;
  try {
    writeFileSync11(contextFile, prompt, "utf8");
  } catch (e) {
    console.warn(`[kandown] Failed to write context file (${e.message}); launching anyway.`);
  }
  const launchOpts = { systemPrompt, taskPrompt, kandownDir, taskId };
  const [binary, ...args] = buildAgentCommand(agentDef, launchOpts);
  if (!binary) {
    rollbackTaskStatus(kandownDir, taskId, originalStatus);
    throw new Error(`Agent ${agentId} returned an empty command`);
  }
  return { agentName: agentDef.name, binary, args, prompt, contextFile, originalStatus, taskMoved };
}
function launchEnv(contextFile, taskId, kandownDir) {
  return {
    ...process.env,
    KANDOWN_CONTEXT_FILE: contextFile,
    KANDOWN_TASK_ID: taskId,
    KANDOWN_DIR: kandownDir
  };
}
function runAgentSync(opts) {
  const { taskId, kandownDir } = opts;
  const prepared = prepareAgentLaunch(opts);
  const { binary, args, contextFile, originalStatus, agentName } = prepared;
  return new Promise((resolve18, reject) => {
    const child = spawn8(binary, args, { stdio: "inherit", env: launchEnv(contextFile, taskId, kandownDir) });
    child.on("error", (e) => {
      rollbackTaskStatus(kandownDir, taskId, originalStatus);
      reject(new Error(`Failed to launch ${agentName}: ${e.message}`));
    });
    child.on("exit", (code) => {
      resolve18({ exitCode: code ?? 0 });
    });
  });
}
function rollbackTaskStatus(kandownDir, taskId, originalStatus) {
  const ok = moveTaskToColumn(kandownDir, taskId, originalStatus);
  if (!ok) {
    console.warn(`[kandown] Could not roll back task ${taskId} to ${originalStatus} \u2014 update it manually.`);
  }
}
function shellescape(str2) {
  return `'${str2.replace(/'/g, "'\\''")}'`;
}

// src/cli/lib/runner/herdr-runner.ts
var MAX_READ_LINES = 2e3;
function herdrLaunchCommand(binary, args, prompt, contextFile) {
  const substitution = `"$(cat ${shellescape(contextFile)})"`;
  const rendered = args.map((arg) => arg === prompt ? substitution : shellescape(arg));
  return [shellescape(binary), ...rendered].join(" ");
}
function runsFromHerdrState(panes, tabs, startedAt) {
  const tabById = new Map(tabs.map((tab) => [tab.tabId, tab]));
  const runs = [];
  for (const pane of panes) {
    const tab = tabById.get(pane.tabId);
    const taskId = taskIdFromTabLabel(tab?.label);
    if (!taskId) continue;
    const started = startedAt.get(pane.paneId);
    runs.push({
      runnerId: "herdr",
      runId: pane.paneId,
      taskId,
      agentId: pane.agent ?? "unknown",
      state: mapHerdrStatus(pane.status ?? tab?.status ?? null),
      ...started ? { startedAt: started } : {},
      ...tab?.label ? { label: tab.label } : {},
      workspaceId: pane.workspaceId,
      tabId: pane.tabId
    });
  }
  return runs;
}
function readCreatedTab(result) {
  if (!result || typeof result !== "object") return null;
  const root = result;
  const pane = root.root_pane && typeof root.root_pane === "object" ? root.root_pane : null;
  const tab = root.tab && typeof root.tab === "object" ? root.tab : null;
  const paneId = typeof pane?.pane_id === "string" ? pane.pane_id : null;
  const tabId = typeof tab?.tab_id === "string" ? tab.tab_id : typeof pane?.tab_id === "string" ? pane.tab_id : null;
  const workspaceId = typeof tab?.workspace_id === "string" ? tab.workspace_id : typeof pane?.workspace_id === "string" ? pane.workspace_id : null;
  return paneId && tabId && workspaceId ? { paneId, tabId, workspaceId } : null;
}
function createHerdrRunner(kandownDir) {
  const startedAt = /* @__PURE__ */ new Map();
  async function listPanesAndTabs() {
    const [paneCall, tabCall] = await Promise.all([herdrCall(["pane", "list"]), herdrCall(["tab", "list"])]);
    return {
      panes: paneCall.ok ? parseHerdrPanes(paneCall.result) : [],
      tabs: tabCall.ok ? parseHerdrTabs(tabCall.result) : []
    };
  }
  return {
    id: "herdr",
    name: "Herdr",
    detect() {
      return detectHerdr();
    },
    async start(request) {
      const availability = detectHerdr();
      if (!availability.available) throw new Error(availability.reason ?? "Herdr is not available");
      const projectRoot = getProjectRoot(kandownDir);
      const prepared = prepareAgentLaunch({ taskId: request.taskId, agentId: request.agentId, kandownDir });
      const { panes } = await listPanesAndTabs();
      const workspaceId = pickWorkspaceForProject(panes, projectRoot);
      const createArgs = [
        "tab",
        "create",
        ...workspaceId ? ["--workspace", workspaceId] : [],
        "--cwd",
        projectRoot,
        "--label",
        tabLabelForTask(request.taskId),
        "--env",
        `KANDOWN_CONTEXT_FILE=${prepared.contextFile}`,
        "--env",
        `KANDOWN_TASK_ID=${request.taskId}`,
        "--env",
        `KANDOWN_DIR=${kandownDir}`,
        // 📖 The board keeps focus: starting a run must not yank the user's
        // terminal away from whatever they were doing.
        "--no-focus"
      ];
      const created = await herdrCall(createArgs);
      if (!created.ok) {
        rollbackTaskStatus(kandownDir, request.taskId, prepared.originalStatus);
        throw new Error(`Herdr could not open a tab: ${created.error}`);
      }
      const tab = readCreatedTab(created.result);
      if (!tab) {
        rollbackTaskStatus(kandownDir, request.taskId, prepared.originalStatus);
        throw new Error("Herdr opened a tab but reported no pane id.");
      }
      const command = herdrLaunchCommand(prepared.binary, prepared.args, prepared.prompt, prepared.contextFile);
      const ran = await herdrCall(["pane", "run", tab.paneId, command]);
      if (!ran.ok) {
        await herdrCall(["tab", "close", tab.tabId]);
        rollbackTaskStatus(kandownDir, request.taskId, prepared.originalStatus);
        throw new Error(`Herdr could not start ${prepared.agentName}: ${ran.error}`);
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      startedAt.set(tab.paneId, now);
      return {
        runnerId: "herdr",
        runId: tab.paneId,
        taskId: request.taskId,
        agentId: request.agentId,
        state: "starting",
        startedAt: now,
        label: tabLabelForTask(request.taskId),
        workspaceId: tab.workspaceId,
        tabId: tab.tabId
      };
    },
    async list() {
      if (!detectHerdr().available) return [];
      const { panes, tabs } = await listPanesAndTabs();
      return runsFromHerdrState(panes, tabs, startedAt);
    },
    async read(runId, lines) {
      const wanted = Math.min(Math.max(1, lines), MAX_READ_LINES);
      const out = await herdrCallText(["pane", "read", runId, "--lines", String(wanted), "--source", "recent-unwrapped"]);
      if (!out.ok) return { text: "", truncated: false };
      const text = out.text.replace(/\s+$/, "");
      return { text, truncated: text.split("\n").length >= wanted };
    },
    async stop(runId) {
      await herdrCall(["pane", "close", runId]);
    }
  };
}

// src/cli/lib/runner/index.ts
function createRunnerRegistry(kandownDir) {
  const runners = [createDefaultRunner(kandownDir), createHerdrRunner(kandownDir)];
  return {
    kandownDir,
    all: () => [...runners],
    get: (id) => runners.find((runner) => runner.id === id),
    describe: () => runners.map((runner) => {
      const availability = runner.detect();
      return {
        id: runner.id,
        name: runner.name,
        available: availability.available,
        version: availability.version ?? null,
        endpoint: availability.endpoint ?? null,
        ...availability.reason ? { reason: availability.reason } : {}
      };
    }),
    runs: async () => {
      const settled = await Promise.allSettled(
        runners.filter((runner) => runner.detect().available).map((runner) => runner.list())
      );
      return settled.flatMap((result) => result.status === "fulfilled" ? result.value : []);
    }
  };
}
var cache = null;
function getRunnerRegistry(kandownDir) {
  if (!cache || cache.kandownDir !== kandownDir) cache = createRunnerRegistry(kandownDir);
  return cache;
}

// src/cli/lib/ki/live.ts
init_sessions();
init_cli_shared();
init_config2();
import { spawnSync as spawnSync4 } from "child_process";
import { statSync as statSync12 } from "fs";
import { resolve as resolve14 } from "path";

// src/cli/lib/ki/board.ts
init_comments();
init_config();
import { readFileSync as readFileSync33, statSync as statSync11 } from "fs";
init_done_date();
init_dependencies();
init_elements();
init_ki_limit();
init_sessions();
init_serializer();
init_task_meta();
init_atomic_write();
init_board_reader();
init_cli_shared();
init_config2();

// src/cli/lib/ki/fulltest.ts
import { existsSync as existsSync33, mkdirSync as mkdirSync19, readFileSync as readFileSync32, rmSync as rmSync7, writeFileSync as writeFileSync14 } from "fs";
import { basename as basename16, join as join41 } from "path";

// src/cli/lib/ki/backup.ts
import { spawnSync as spawnSync3 } from "child_process";
import { existsSync as existsSync31, mkdirSync as mkdirSync17, mkdtempSync, readFileSync as readFileSync30, rmSync as rmSync5, writeFileSync as writeFileSync12 } from "fs";
import { homedir as homedir17, tmpdir as tmpdir2 } from "os";
import { basename as basename14, join as join39 } from "path";

// src/cli/lib/ki/github.ts
import { spawn as spawn9 } from "child_process";
var GIT_TIMEOUT_MS = 10 * 6e4;
var spawnGit = (args, cwd, env) => new Promise((done) => {
  const child = spawn9("git", args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], timeout: GIT_TIMEOUT_MS });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.setEncoding("utf8").on("data", (chunk) => {
    stderr += chunk;
  });
  child.on("error", (e) => done({ status: null, stdout, stderr: String(e) }));
  child.on("close", (status) => done({ status, stdout, stderr }));
});
function withToken(args, tokenFile) {
  const helper = '!f() { [ "$1" = get ] || exit 0; echo username=x-access-token; printf "password=%s\\n" "$(tr -d "[:space:]" < "$KANDOWN_TOKEN_FILE")"; }; f';
  return {
    args: ["-c", "credential.helper=", "-c", `credential.helper=${helper}`, "-c", "http.postBuffer=157286400", ...args],
    env: { KANDOWN_TOKEN_FILE: tokenFile }
  };
}
function firstError(r) {
  const lines = (r.stderr || r.stdout).trim().split("\n");
  return lines.find((l) => /^(error|fatal|remote: error)|rejected/.test(l.trim())) ?? lines[0];
}
var Github = class {
  constructor(deps, tokenFile) {
    this.deps = deps;
    this.tokenFile = tokenFile;
  }
  deps;
  tokenFile;
  remote(args, repo) {
    const call = this.tokenFile ? withToken(args, this.tokenFile) : { args, env: {} };
    if (!this.deps.gitRemote) return Promise.resolve(this.deps.git(args, repo.path));
    return this.deps.gitRemote(call.args, repo.path, { GIT_TERMINAL_PROMPT: "0", ...call.env });
  }
  /** Remote and branch the main branch belongs to; null when it has none. */
  upstream(repo) {
    const read = (key) => this.deps.git(["config", `branch.${repo.mainBranch}.${key}`], repo.path).stdout.trim();
    const [name, branch] = [read("remote"), read("merge").replace(/^refs\/heads\//, "")];
    return name && branch ? { name, branch } : null;
  }
  isAncestor(repo, commit, of) {
    return this.deps.git(["merge-base", "--is-ancestor", commit, of], repo.path).status === 0;
  }
  /** The commit itself, or every one of its changes, is in the main branch as this Mac knows it. */
  inMain(repo, commit) {
    return [repo.mainBranch, `${repo.mainBranch}@{upstream}`].some((main2) => {
      if (this.isAncestor(repo, commit, main2)) return true;
      const merges = this.deps.git(["rev-list", "--merges", "--count", `${main2}..${commit}`], repo.path);
      if (merges.status !== 0 || merges.stdout.trim() !== "0") return false;
      const cherry = this.deps.git(["cherry", main2, commit], repo.path);
      const lines = cherry.stdout.split("\n").filter(Boolean);
      return cherry.status === 0 && lines.length > 0 && lines.every((line) => line.startsWith("- "));
    });
  }
  /** t158: the main branch as GitHub has it now. Throws when GitHub does not answer. */
  async fetchMain(repo) {
    const upstream = this.upstream(repo);
    if (!upstream) throw new Error(`${repo.mainBranch} hat keinen Zweig auf GitHub zugeordnet`);
    const ref = `refs/remotes/${upstream.name}/${upstream.branch}`;
    const fetched = await this.remote(["fetch", "-q", upstream.name, `+refs/heads/${upstream.branch}:${ref}`], repo);
    if (fetched.status !== 0) throw new Error(`git fetch: ${firstError(fetched)}`);
    return this.deps.git(["rev-parse", ref], repo.path).stdout.trim();
  }
  /** t158: moves a branch on GitHub forward to this commit, never forced; true when it moved. */
  async advance(repo, branch, commit) {
    const upstream = this.upstream(repo);
    if (!upstream) throw new Error(`${repo.mainBranch} hat keinen Zweig auf GitHub zugeordnet`);
    const heads = await this.remote(["ls-remote", upstream.name, `refs/heads/${branch}`], repo);
    if (heads.status !== 0) throw new Error(firstError(heads));
    if (heads.stdout.split("	")[0] === commit) return false;
    const push = await this.remote(["push", "-q", upstream.name, `${commit}:refs/heads/${branch}`], repo);
    if (push.status !== 0) throw new Error(firstError(push));
    return true;
  }
  /** Is this commit in the main branch? Asks GitHub before it says no. */
  async merged(repo, commit) {
    if (this.inMain(repo, commit)) return "merged";
    const upstream = this.upstream(repo);
    if (!upstream) return "open";
    if ((await this.remote(["fetch", "-q", upstream.name, upstream.branch], repo)).status !== 0) return "unclear";
    if (this.inMain(repo, commit)) return "merged";
    const main2 = `${repo.mainBranch}@{upstream}`;
    const log2 = this.deps.git(["log", "--format=%s", `${commit}..${main2}`], repo.path);
    if (log2.status !== 0) return "unclear";
    const numbers = new Set([...log2.stdout.matchAll(/\(#(\d+)\)$/gm)].map((m) => m[1]));
    if (!numbers.size) return "open";
    const heads = await this.remote(["ls-remote", upstream.name, ...[...numbers].map((n2) => `refs/pull/${n2}/head`)], repo);
    if (heads.status !== 0) return "unclear";
    return this.holds(repo, heads.stdout, commit) ? "merged" : "open";
  }
  /** One of the listed branches (output of ls-remote) contains the commit. */
  holds(repo, listed, commit) {
    return listed.split("\n").map((line) => line.split("	")[0]).filter(Boolean).some((head) => head === commit || this.isAncestor(repo, commit, head));
  }
  /**
   * The commit is on GitHub afterwards: in a branch there already, or uploaded
   * to the ticket's branch. 📖 After a rebase that branch has another history;
   * forcing would throw commits away, so it gets a branch of its own then.
   * Returns the branch it was uploaded to, or null when it was there.
   */
  async upload(repo, commit, branch) {
    const upstream = this.upstream(repo);
    if (!upstream) throw new Error(`${repo.mainBranch} hat keinen Zweig auf GitHub zugeordnet`);
    const heads = await this.remote(["ls-remote", "--heads", upstream.name], repo);
    if (heads.status !== 0) throw new Error(firstError(heads));
    if (this.holds(repo, heads.stdout, commit)) return null;
    const push = (to) => this.remote(["push", "-q", upstream.name, `${commit}:refs/heads/${to}`], repo);
    const first = await push(branch);
    if (first.status === 0) return branch;
    if (!/rejected/.test(first.stderr)) throw new Error(firstError(first));
    const own = `${branch}-sicherung-${commit.slice(0, 7)}`;
    const second = await push(own);
    if (second.status !== 0) throw new Error(firstError(second));
    return own;
  }
  /**
   * The ticket's branch on GitHub, as this Mac last saw it, when it holds work
   * that is not in the main branch. For a ticket that comes back from the archive.
   */
  openBranch(repo, id) {
    const upstream = this.upstream(repo);
    if (!upstream) return null;
    const ref = `refs/remotes/${upstream.name}/${id}`;
    if (this.deps.git(["rev-parse", "--verify", "--quiet", ref], repo.path).status !== 0 || this.inMain(repo, ref)) return null;
    const log2 = this.deps.git(["log", "--format=%s", `${ref}..${repo.mainBranch}`], repo.path);
    return new RegExp(`^${id}\\b.*\\(#\\d+\\)$`, "m").test(log2.stdout) ? null : ref;
  }
};

// src/cli/lib/ki/backup.ts
var BACKUP_MESSAGE = "updating organisational tickets and todos by ki-kandown-skript";
var RETRY_MS = 10 * 6e4;
function userLastName() {
  const words = (spawnSync3("id", ["-F"], { encoding: "utf8" }).stdout ?? "").trim().split(/\s+/).filter(Boolean);
  return words.length > 1 ? words[words.length - 1] : basename14(homedir17());
}
function realBackupDeps(now, log2, rewriteTicket) {
  return {
    now,
    log: log2,
    rewriteTicket,
    home: homedir17(),
    lastName: userLastName(),
    git: spawnGit
  };
}
function dayOf(date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}
function backupDue(now, last, hour, minute) {
  if (!last) return true;
  if (dayOf(last) === dayOf(now)) return false;
  const slot = new Date(now);
  slot.setHours(hour, minute, 0, 0);
  if (now < slot) slot.setDate(slot.getDate() - 1);
  return last < slot;
}
function shortenHome(text, home) {
  const escaped = home.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`${escaped}(?![\\w-]|\\.\\w)`, "g"), "~");
}
var DailyBackup = class {
  constructor(projectRoot, settings, backup, deps) {
    this.projectRoot = projectRoot;
    this.settings = settings;
    this.backup = backup;
    this.deps = deps;
    this.stateFile = join39(settings.stateDir, `${claudeProjectKey(projectRoot)}.sicherung.json`);
    this.branch = settings.repos.find((r) => r.path === projectRoot)?.mainBranch ?? "main";
  }
  projectRoot;
  settings;
  backup;
  deps;
  stateFile;
  branch;
  notBefore = 0;
  lastProblem = "";
  last() {
    try {
      const at = new Date(JSON.parse(readFileSync30(this.stateFile, "utf8")).last);
      return Number.isNaN(at.getTime()) ? null : at;
    } catch {
      return null;
    }
  }
  markDone(at) {
    mkdirSync17(this.settings.stateDir, { recursive: true });
    writeFileSync12(this.stateFile, JSON.stringify({ last: at.toISOString() }));
  }
  /** Called on every pass; does something only when a backup is due. Never throws. */
  async tick() {
    const now = this.deps.now();
    if (now.getTime() < this.notBefore || !backupDue(now, this.last(), this.backup.hour, this.backup.minute)) return;
    try {
      await this.run(now);
      this.markDone(now);
      this.lastProblem = "";
    } catch (e) {
      this.notBefore = now.getTime() + RETRY_MS;
      const problem = e.message;
      if (problem !== this.lastProblem) this.deps.log(`Sicherung der Tickets nicht m\xF6glich, neuer Versuch alle 10 Minuten: ${problem}`);
      this.lastProblem = problem;
    }
  }
  raw(args, env = {}) {
    return this.deps.git(args, this.projectRoot, { GIT_TERMINAL_PROMPT: "0", ...env });
  }
  async git(args, env) {
    const r = await this.raw(args, env);
    if (r.status !== 0) {
      const lines = (r.stderr || r.stdout).trim().split("\n");
      const why = lines.find((l) => /^(error|fatal|remote: error)|rejected/.test(l.trim())) ?? lines[0];
      throw new Error(`git ${args.find((a) => /^[a-z]+(-[a-z]+)*$/.test(a)) ?? ""}: ${why}`);
    }
    return r.stdout;
  }
  /** As the AI account (github.ts). */
  remoteGit(args) {
    const call = withToken(args, this.backup.tokenFile);
    return this.git(call.args, call.env);
  }
  /** Moves the local main branch onto a pushed backup; the files in the folder stay, only their index entries follow. */
  async adopt(commit, head) {
    const paths = (await this.git(["diff", "--name-only", "--no-renames", "-z", head, commit])).split("\0").filter(Boolean);
    await this.git(["update-ref", "-m", "kandown ki: Sicherung", `refs/heads/${this.branch}`, commit, head]);
    const dir = mkdtempSync(join39(tmpdir2(), "ki-sicherung-"));
    try {
      const list = join39(dir, "pfade");
      writeFileSync12(list, paths.join("\0"));
      await this.git(["--literal-pathspecs", "reset", "-q", `--pathspec-from-file=${list}`, "--pathspec-file-nul", commit]);
    } finally {
      rmSync5(dir, { recursive: true, force: true });
    }
  }
  /** Brings the local main branch to the state of GitHub, only forward. Returns its commit. */
  async syncWithRemote(remote, remoteBranch) {
    await this.remoteGit(["fetch", "-q", remote, `+refs/heads/${remoteBranch}:refs/remotes/${remote}/${remoteBranch}`]);
    const upstream = (await this.git(["rev-parse", `refs/remotes/${remote}/${remoteBranch}`])).trim();
    const head = (await this.git(["rev-parse", "HEAD"])).trim();
    if ((await this.raw(["merge-base", "--is-ancestor", upstream, head])).status === 0) return head;
    const [parent, subject] = (await this.git(["log", "-1", "--format=%P%n%s", upstream])).trim().split("\n");
    if (parent === head && subject === BACKUP_MESSAGE) await this.adopt(upstream, head);
    else await this.git(["merge", "-q", "--ff-only", upstream]);
    return upstream;
  }
  /** Files of `tasks` and `.kandown` that differ from `head` in the backup's own index. */
  async changed(head, env) {
    return (await this.git(["diff", "--cached", "--name-only", "--no-renames", "-z", head, "--", ...BACKUP_PATHS], env)).split("\0").filter(Boolean);
  }
  async run(now) {
    if (!existsSync31(this.backup.tokenFile)) throw new Error('Datei mit dem Token des KI-Kontos nicht gefunden (ki.json "sicherung", "tokenDatei")');
    if ((await this.git(["rev-parse", "--show-prefix"])).trim()) throw new Error("der Projektordner ist nicht der oberste Ordner des Repos");
    const current = (await this.raw(["symbolic-ref", "--short", "-q", "HEAD"])).stdout.trim();
    if (current !== this.branch) throw new Error(`im Projektordner ist nicht ${this.branch} ausgecheckt`);
    if ((await this.raw(["rev-parse", "-q", "--verify", "MERGE_HEAD"])).status === 0) throw new Error("im Projektordner ist ein Zusammenf\xFChren nicht abgeschlossen");
    const remote = (await this.raw(["config", `branch.${this.branch}.remote`])).stdout.trim();
    const remoteBranch = (await this.raw(["config", `branch.${this.branch}.merge`])).stdout.trim().replace(/^refs\/heads\//, "");
    if (!remote || !remoteBranch) throw new Error(`${this.branch} hat keinen Zweig auf GitHub zugeordnet`);
    const head = await this.syncWithRemote(remote, remoteBranch);
    const latest = (await this.git(["log", "-1", "--format=%cI", "--fixed-strings", `--grep=${BACKUP_MESSAGE}`, head])).trim();
    if (latest && !backupDue(now, new Date(latest), this.backup.hour, this.backup.minute)) return;
    const dir = mkdtempSync(join39(tmpdir2(), "ki-sicherung-"));
    try {
      const env = { GIT_INDEX_FILE: join39(dir, "index") };
      const skip = this.backup.skip.map((path) => `:(exclude,literal)${path}`);
      const addAll = () => this.git(["add", "-A", "--", ...BACKUP_PATHS, ...skip], env);
      await this.git(["read-tree", head], env);
      await addAll();
      let shortened = 0;
      for (const path of await this.changed(head, env)) {
        const file = join39(this.projectRoot, path);
        if (!path.startsWith("tasks/") || !path.endsWith(".md") || !existsSync31(file)) continue;
        if (this.deps.rewriteTicket(file, (text) => shortenHome(text, this.deps.home))) shortened++;
      }
      if (shortened) await addAll();
      const changed = await this.changed(head, env);
      const needle = this.deps.lastName.toLowerCase();
      const grep = await this.raw(["grep", "--cached", "-l", "-z", "-i", "-a", "-F", "-e", this.deps.lastName, "--", ...BACKUP_PATHS], { ...env, LC_ALL: "C" });
      if (grep.status !== 0 && grep.status !== 1) throw new Error("Suche nach dem Nachnamen fehlgeschlagen");
      const hits = new Set(grep.stdout.split("\0").filter(Boolean));
      const left = changed.filter((path) => hits.has(path) || path.toLowerCase().includes(needle));
      if (left.length) {
        const list = join39(dir, "pfade");
        writeFileSync12(list, left.join("\0"));
        await this.git(["--literal-pathspecs", "reset", "-q", `--pathspec-from-file=${list}`, "--pathspec-file-nul", head], env);
        this.deps.log(`Sicherung: ausgelassen, weil dein Nachname darin steht: ${left.map((path) => basename14(path)).join(", ")}`);
      }
      const count = changed.length - left.length;
      if (count === 0) {
        this.deps.log("Sicherung der Tickets: nichts ge\xE4ndert, kein Commit");
        return;
      }
      const tree = (await this.git(["write-tree"], env)).trim();
      const { name, email } = this.backup;
      const commit = (await this.git(["commit-tree", tree, "-p", head, "-m", BACKUP_MESSAGE], {
        GIT_AUTHOR_NAME: name,
        GIT_AUTHOR_EMAIL: email,
        GIT_COMMITTER_NAME: name,
        GIT_COMMITTER_EMAIL: email
      })).trim();
      await this.remoteGit(["push", "-q", remote, `${commit}:refs/heads/${remoteBranch}`]);
      await this.adopt(commit, head);
      this.deps.log(`Tickets gesichert: ${count} ${count === 1 ? "Datei" : "Dateien"}, Commit ${commit.slice(0, 7)} auf ${this.branch}, hochgeladen`);
    } finally {
      rmSync5(dir, { recursive: true, force: true });
    }
  }
};

// src/cli/lib/ki/vm.ts
import { existsSync as existsSync32, mkdirSync as mkdirSync18, readFileSync as readFileSync31, renameSync as renameSync7, rmSync as rmSync6, writeFileSync as writeFileSync13 } from "fs";
import { basename as basename15, join as join40 } from "path";
var VM_SHARE_ROOT = "/Volumes/My Shared Files/ki";
function vmFolder(path) {
  return `${VM_SHARE_ROOT}/${basename15(path)}`;
}
function readServerEntry(projectRoot, name) {
  const file = join40(projectRoot, ".mcp.json");
  if (!existsSync32(file)) return null;
  try {
    const entry = (JSON.parse(readFileSync31(file, "utf8")).mcpServers ?? {})[name];
    return entry && typeof entry.command === "string" ? entry : null;
  } catch {
    return null;
  }
}
function usableVms(settings, projectRoot) {
  return [...settings.vm ? [settings.vm] : [], ...settings.moreVms ?? []].filter((vm) => readServerEntry(projectRoot, vm.server));
}
var MAX_RUNNING_VMS = 2;
function vmJunk(entries, isFinished) {
  return entries.filter((entry) => {
    const tickets = [...basename15(entry).matchAll(/(?<![a-z0-9])t\d+/gi)].map((m) => m[0].toLowerCase());
    return tickets.length > 0 && tickets.every(isFinished);
  });
}
var LIST_COMMAND = 'cd ~ && for d in . arbeit R; do [ -d "$d" ] && ls -1 "$d" | grep -E "[tT][0-9]" | sed "s|^|$d/|"; done; true';
var MIN_FREE_GB = 10;
var FREE_COMMAND = "df -k / | tail -1 | awk '{print $4}'";
var BUILD_COMMAND = `cd ~ && find . arbeit R -mindepth 1 -maxdepth 1 -iname "*t[0-9]*" -exec find {} -maxdepth 5 -type d \\( -name ModuleCache.noindex -o -name .build \\) -prune -print \\; 2>/dev/null; true`;
function buildFolders(marks, mayGo) {
  const folders = new Set(marks.map((mark) => mark.replace(/\/ModuleCache\.noindex$/, "")));
  return [...folders].filter((folder) => {
    const parts = folder.replace(/^\.\//, "").split("/");
    const top = parts[0] === "arbeit" || parts[0] === "R" ? parts.slice(0, 2) : parts.slice(0, 1);
    if (parts[0] === "arbeit" && parts.length <= 2) return false;
    return vmJunk([top[top.length - 1]], mayGo).length > 0;
  });
}
async function vmBash(client, command, description) {
  const result = await client.request("tools/call", { name: "Bash", arguments: { command, description } }, 12e4);
  const text = result?.content?.[0]?.text ?? "";
  if (result?.isError) throw new Error(text.trim().split("\n")[0]);
  try {
    return String(JSON.parse(text).stdout ?? "");
  } catch {
    return text;
  }
}
async function connectVm(files, deps, input) {
  const { vm } = files;
  const entry = readServerEntry(input.projectRoot, vm.server);
  if (!entry) return null;
  let client = await deps.connect(entry, 2e4);
  if (client) return client;
  if (!deps.isVmRunning(vm.name)) {
    const dirs = [`projekt:${input.projectRoot}`, `ki:${input.worktreeRoot}`, ...vm.dirs];
    deps.log(`${input.who}: VM ${vm.name} wird gestartet`);
    deps.startVm(vm.name, dirs);
    files.markStartedByScript();
  }
  const until = deps.now().getTime() + (input.startWaitSeconds ?? 180) * 1e3;
  while (!client && deps.now().getTime() < until) {
    await deps.sleep(5e3);
    client = await deps.connect(entry, 2e4);
  }
  return client;
}
function writeJson(path, value) {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync13(tmp, JSON.stringify(value));
  renameSync7(tmp, path);
}
function readJson(path) {
  try {
    return JSON.parse(readFileSync31(path, "utf8"));
  } catch {
    return null;
  }
}
var VmFiles = class {
  constructor(stateDir, vm) {
    this.stateDir = stateDir;
    this.vm = vm;
  }
  stateDir;
  vm;
  get lockPath() {
    return join40(this.stateDir, `vm-${this.vm.name}.json`);
  }
  get toolsPath() {
    return join40(this.stateDir, `vm-${this.vm.name}-werkzeuge.json`);
  }
  /** t107 Q.39: a marker file the broker writes when it started the VM; without it the VM is treated as externally used. */
  get startedByScriptPath() {
    return join40(this.stateDir, `vm-${this.vm.name}-gestartet-von-skript.json`);
  }
  reportPath(project, ticket) {
    return join40(this.stateDir, `vm-meldung-${project}-${ticket}.json`);
  }
  lock() {
    const lock = readJson(this.lockPath);
    return lock && typeof lock.ticket === "string" ? lock : null;
  }
  /** Takes the VM in one step; fails when the file exists. */
  tryCreate(lock) {
    mkdirSync18(this.stateDir, { recursive: true });
    try {
      writeFileSync13(this.lockPath, JSON.stringify(lock), { flag: "wx" });
      return true;
    } catch (e) {
      if (e.code === "EEXIST") return false;
      throw e;
    }
  }
  update(lock) {
    writeJson(this.lockPath, lock);
  }
  free() {
    rmSync6(this.lockPath, { force: true });
  }
  markStartedByScript() {
    mkdirSync18(this.stateDir, { recursive: true });
    writeJson(this.startedByScriptPath, { since: (/* @__PURE__ */ new Date()).toISOString() });
  }
  forgetStartedByScript() {
    rmSync6(this.startedByScriptPath, { force: true });
  }
  startedByScript() {
    return existsSync32(this.startedByScriptPath);
  }
  /** t107 Q.39: the VM is on, but neither the script started it nor does a session have it. */
  usedByOthers(deps) {
    return !this.lock() && !this.startedByScript() && deps.isVmRunning(this.vm.name);
  }
  /** t215: the VM each ticket had last; its files are in there. */
  lastPath(project) {
    return join40(this.stateDir, `vm-zuletzt-${project}.json`);
  }
  lastVm(project, ticket) {
    return readJson(this.lastPath(project))?.[ticket];
  }
  noteLastVm(project, ticket) {
    const all = readJson(this.lastPath(project)) ?? {};
    if (all[ticket] !== this.vm.name) writeJson(this.lastPath(project), { ...all, [ticket]: this.vm.name });
  }
};
function inOrder(all, deps, last) {
  const ranked = all.flatMap((files) => {
    if (files.usedByOthers(deps)) return [];
    const on = deps.isVmRunning(files.vm.name);
    if (!on && !files.lock() && deps.runningCount() >= MAX_RUNNING_VMS) return [];
    return [{ files, rank: files.vm.name === last ? 0 : on ? 1 : 2 }];
  });
  return ranked.sort((a, b) => a.rank - b.rank).map((r) => r.files);
}
var VmResource = class {
  constructor(vm, stateDir, projectRoot, deps) {
    this.vm = vm;
    this.stateDir = stateDir;
    this.projectRoot = projectRoot;
    this.deps = deps;
    this.files = new VmFiles(stateDir, vm);
    this.project = claudeProjectKey(projectRoot);
  }
  vm;
  stateDir;
  projectRoot;
  deps;
  files;
  project;
  /** Tickets whose run the script stopped because the VM did not answer. */
  crashed = /* @__PURE__ */ new Set();
  idleSince = null;
  lastCheck = 0;
  /** The run whose VM was already tidied up (t123). */
  tidiedFor = "";
  owner() {
    return this.files.lock();
  }
  /** True when the VM belongs to this ticket's run. */
  owns(ticket) {
    const lock = this.owner();
    return !!lock && lock.ticket === ticket && lock.project === this.project;
  }
  /** The run has ended: frees the VM if the run had it. */
  release(ticket) {
    if (!this.owns(ticket)) return;
    this.files.free();
    this.idleSince = this.deps.now().getTime();
    this.deps.log(`VM ${this.vm.name} wieder frei (Lauf von ${ticket} beendet)`);
  }
  /** Did the script stop this ticket's run because the VM did not answer? Asked once per run. */
  hasCrashed(ticket) {
    return this.crashed.delete(ticket);
  }
  /** 📖 Q.24 D: stopped now, started fresh by the resumed session's first VM call. Q.39: only a VM the script started. */
  stopCrashed() {
    if (!this.files.startedByScript()) return;
    this.deps.stopVm(this.vm.name);
    this.files.forgetStartedByScript();
    this.idleSince = null;
  }
  /**
   * Once per pass of the control block: frees a VM whose session of this
   * project no longer runs, checks the owner's VM (Q.24 D) and shuts an
   * unowned VM down after the idle time (Q.26 A). `stopRun` ends a run of this script.
   */
  async tick(liveTickets, stopRun, isFinished = () => false, isPaused = () => false) {
    const now = this.deps.now().getTime();
    let lock = this.owner();
    if (lock && lock.project === this.project && !liveTickets.has(lock.ticket) && !this.deps.isProcessAlive(lock.pid)) {
      this.files.free();
      this.deps.log(`VM ${this.vm.name} freigegeben (Session von ${lock.ticket} l\xE4uft nicht mehr)`);
      lock = null;
      this.idleSince = now;
    }
    if (lock) {
      this.idleSince = null;
      const mine = lock.project === this.project && liveTickets.has(lock.ticket);
      if (mine && lock.ready && !this.crashed.has(lock.ticket) && now - this.lastCheck >= this.vm.checkSeconds * 1e3) {
        this.lastCheck = now;
        if (!await this.answers()) {
          this.deps.log(`${lock.ticket}: VM ${this.vm.name} antwortet nicht, Lauf wird angehalten und sp\xE4ter fortgesetzt`);
          this.crashed.add(lock.ticket);
          stopRun(lock.ticket);
        } else if (this.files.startedByScript() && this.tidiedFor !== `${lock.sessionId} ${lock.since}`) {
          this.tidiedFor = `${lock.sessionId} ${lock.since}`;
          await this.tidy(isFinished, isPaused);
        }
      }
      return;
    }
    if (!this.deps.isVmRunning(this.vm.name)) {
      this.idleSince = null;
      this.files.forgetStartedByScript();
      return;
    }
    if (!this.files.startedByScript()) {
      this.idleSince = null;
      return;
    }
    if (this.idleSince === null) {
      this.idleSince = now;
      return;
    }
    if (now - this.idleSince >= this.vm.idleMinutes * 6e4) {
      this.deps.log(`VM ${this.vm.name} seit ${this.vm.idleMinutes} Minuten ohne Lauf, wird heruntergefahren`);
      this.deps.stopVm(this.vm.name);
      this.files.forgetStartedByScript();
      this.idleSince = null;
    }
  }
  /** t123: deletes the files of finished tickets in the VM; short of space also build folders of tickets without a run (t159). Never throws: tidying up must not disturb a run. */
  async tidy(isFinished, isPaused = () => false) {
    const entry = readServerEntry(this.projectRoot, this.vm.server);
    const client = entry ? await this.deps.connect(entry, 2e4) : null;
    if (!client) return;
    const bash = (command) => vmBash(client, command, "Aufr\xE4umen");
    try {
      const lines = async (command) => (await bash(command)).split("\n").filter(Boolean);
      const inGb = (kb) => `${(kb / 1024 ** 2).toFixed(1).replace(".", ",")} GB frei`;
      const remove = async (entries, what) => {
        const names = entries.map((name) => `'${name.replace(/'/g, `'\\''`)}'`).join(" ");
        const kb = Number((await bash(`cd ~ && rm -rf -- ${names} && sync && sleep 2 && ${FREE_COMMAND}`)).trim());
        this.deps.log(`VM ${this.vm.name} aufger\xE4umt: ${what}${entries.map((name) => name.replace(/^\.\//, "")).join(", ")} gel\xF6scht${kb ? `, ${inGb(kb)}` : ""}`);
        return kb;
      };
      const junk = vmJunk(await lines(LIST_COMMAND), isFinished);
      const free = junk.length ? await remove(junk, "") : Number((await bash(FREE_COMMAND)).trim());
      if (!free || free >= MIN_FREE_GB * 1024 ** 2) return;
      const builds = buildFolders(await lines(BUILD_COMMAND), isPaused);
      const after = builds.length ? await remove(builds, `nur ${inGb(free)}, Bauordner offener Tickets: `) : free;
      if (after && after < MIN_FREE_GB * 1024 ** 2) this.deps.log(`VM ${this.vm.name}: weiter nur ${inGb(after)}, mehr l\xF6scht das Skript nicht`);
    } catch (e) {
      this.deps.log(`VM ${this.vm.name} nicht aufger\xE4umt: ${e.message}`);
    } finally {
      client.close();
    }
  }
  /**
   * t123 Q.3: tidies up and shuts the VM down, after a finished run or when the
   * script ends. Only a VM the script started (Q.39) and nobody has. The lock is
   * held meanwhile, so no other run gets a VM that is going down.
   */
  async tidyAndClose(isFinished, isPaused = () => false) {
    if (!this.files.startedByScript() || this.owner() || !this.deps.isVmRunning(this.vm.name)) return;
    const since = this.deps.now().toISOString();
    if (!this.files.tryCreate({ ticket: "Aufr\xE4umen", sessionId: "", project: this.project, pid: process.pid, since, ready: false })) return;
    try {
      await this.tidy(isFinished, isPaused);
      this.deps.log(`VM ${this.vm.name} wird heruntergefahren`);
      this.deps.stopVm(this.vm.name);
      this.files.forgetStartedByScript();
      this.idleSince = null;
    } finally {
      this.files.free();
    }
  }
  /**
   * t158: the script takes this VM for itself, as a run would. 'busy': a ticket or somebody else has it.
   * `who` stands in for the ticket in the lock, so a run that wants the VM meanwhile reads "VM belegt durch …".
   */
  async borrow(who, worktreeRoot) {
    if (this.files.usedByOthers(this.deps)) return "busy";
    const since = this.deps.now().toISOString();
    if (!this.files.tryCreate({ ticket: who, sessionId: "", project: this.project, pid: process.pid, since, ready: false })) return "busy";
    const free = () => {
      this.files.free();
      this.idleSince = this.deps.now().getTime();
    };
    let client = null;
    try {
      client = await connectVm(this.files, this.deps, { projectRoot: this.projectRoot, worktreeRoot, who });
    } catch (e) {
      free();
      throw e;
    }
    if (!client) {
      free();
      throw new Error(`VM ${this.vm.name} antwortet nicht`);
    }
    const connected = client;
    return {
      name: this.vm.name,
      bash: (command, description) => vmBash(connected, command, description),
      release: () => {
        connected.close();
        free();
      }
    };
  }
  /** One `initialize` to the VM's own server. */
  async answers() {
    const entry = readServerEntry(this.projectRoot, this.vm.server);
    if (!entry) return false;
    const client = await this.deps.connect(entry, 2e4);
    if (!client) return false;
    client.close();
    return true;
  }
};
var VmPool = class {
  constructor(vms, stateDir, projectRoot, deps) {
    this.stateDir = stateDir;
    this.projectRoot = projectRoot;
    this.deps = deps;
    this.vms = vms.map((vm) => new VmResource(vm, stateDir, projectRoot, deps));
    this.project = claudeProjectKey(projectRoot);
  }
  stateDir;
  projectRoot;
  deps;
  vms;
  project;
  /** The name under which every run sees its VM, whichever it gets. */
  get server() {
    return this.vms[0].vm.server;
  }
  get checkSeconds() {
    return Math.min(...this.vms.map((v) => v.vm.checkSeconds));
  }
  /** The VM this ticket's run has right now. */
  nameFor(ticket) {
    return this.vms.find((v) => v.owns(ticket))?.vm.name ?? null;
  }
  /**
   * Q.25 D, t171 Q.1 A: a ticket paused with "VM belegt" or "VM in Benutzung" waits while
   * every VM belongs to another ticket, was started by hand or may not be started now.
   */
  busyFor(ticket) {
    if (this.nameFor(ticket)) return false;
    return !inOrder(this.vms.map((v) => v.files), this.deps).some((files) => !files.lock());
  }
  /** The go-between as the run's VM server (same name, so the AI sees the same tools). */
  brokerEntry(input) {
    return {
      command: process.execPath,
      // 📖 The names go along: with a VM added to ki.json meanwhile, the go-between would take one this script never frees.
      args: [process.argv[1] ?? "kandown", "ki", "vermittler", "--vms", this.vms.map((v) => v.vm.name).join(","), "--ticket", input.ticket, "--session", input.sessionId, "--path", input.kandownDir],
      env: { KANDOWN_NO_UPDATE: "1" }
    };
  }
  /** Lines for the prompt: where the run's folders are in the VM and what to do when the VM is busy. */
  promptLines(folders, ticket) {
    const working = folders.filter((f) => !f.readOnly);
    const shown = (working.length ? working : folders).map((f) => vmFolder(f.path));
    return [
      `VM (Werkzeuge des Servers \u201E${this.server}\u201C): ${shown.length ? `deine Ordner in der VM: ${shown.join("; ")}. ` : ""}Beim ersten Aufruf geh\xF6rt die VM dir bis zum Ende dieses Laufs; ist sie aus, wird sie gestartet (das dauert etwa eine Minute). Antwortet ein VM-Werkzeug \u201EVM belegt\u201C, \u201EVM in Benutzung\u201C oder \u201EVM antwortet nicht\u201C, beende den Lauf sofort, ohne das Ticket zu verschieben; das Skript setzt ihn sp\xE4ter fort.`,
      ...this.vms.length > 1 ? [
        `Es gibt ${this.vms.length} VMs, das Skript gibt dir eine freie; die Werkzeuge hei\xDFen immer gleich. Nach einer Pause kann es die andere sein: Pr\xFCf dann zuerst, ob deine Dateien unter ~/arbeit/${ticket}/ da und aktuell sind, und leg sie sonst neu an.`
      ] : [],
      // 📖 t123: the script deletes by ticket number, so everything the AI creates there has to carry it.
      `Alles, was du in der VM anlegst (Testergebnisse, Bauordner, Kopien, Videos, Skripte), kommt nach ~/arbeit/${ticket}/; Auftr\xE4ge der Wache hei\xDFen \u201E${ticket}-\u2026\u201C. Ist das Ticket in \u201EDone\u201C und zusammengef\xFChrt, l\xF6scht das Skript in der VM alles mit dieser Ticketnummer. Fotos und Videos, die bleiben sollen, h\xE4ngst du vorher mit add_attachment ans Ticket.`
    ];
  }
  /** At the end of a run: what the VM block noted for it; frees the VM if the run had one. */
  endOfRun(ticket) {
    const reportPath = this.vms[0].files.reportPath(this.project, ticket);
    const report = readJson(reportPath);
    rmSync6(reportPath, { force: true });
    let end = report && (report.kind === "busy" || report.kind === "crashed" || report.kind === "inUse") ? report : null;
    const had = this.vms.find((v) => v.owns(ticket)) ?? (this.vms.length === 1 ? this.vms[0] : void 0);
    if (this.vms.filter((v) => v.hasCrashed(ticket)).length) end = { kind: "crashed" };
    had?.release(ticket);
    if (end?.kind === "crashed") had?.stopCrashed();
    return end;
  }
  async tick(...args) {
    for (const vm of this.vms) await vm.tick(...args);
  }
  /** Without a name: all of them (the script ends). */
  async tidyAndClose(isFinished, isPaused, name) {
    for (const vm of this.vms) if (!name || vm.vm.name === name) await vm.tidyAndClose(isFinished, isPaused);
  }
  /** t158: a free VM for the script itself; 'busy' when there is none. */
  async borrow(who, worktreeRoot) {
    for (const files of inOrder(this.vms.map((v) => v.files), this.deps)) {
      const borrowed = await this.vms.find((v) => v.files === files).borrow(who, worktreeRoot);
      if (borrowed !== "busy") return borrowed;
    }
    return "busy";
  }
};
var BOOTSTRAP_TOOL = {
  name: "vm_belegen",
  description: "Belegt die VM f\xFCr dieses Ticket (startet sie, falls sie aus ist). Danach stehen die Werkzeuge der VM bereit.",
  inputSchema: { type: "object", properties: {} }
};
function textResult(text, isError = true) {
  return { content: [{ type: "text", text }], isError };
}
var VmBroker = class {
  constructor(vms, stateDir, input, deps, send) {
    this.stateDir = stateDir;
    this.input = input;
    this.deps = deps;
    this.send = send;
    this.all = [vms].flat().map((vm) => new VmFiles(stateDir, vm));
    this.files = this.all[0];
  }
  stateDir;
  input;
  deps;
  send;
  all;
  /** The VM this session has; before the first call the first one. */
  files;
  /** t215: for the AI, when it got another VM than last time; goes out with the next answer. */
  hint = "";
  client = null;
  /** One connection attempt at a time (Claude Code may call two VM tools at once). */
  connecting = null;
  clientProtocol = "2025-06-18";
  offered = [];
  get project() {
    return claudeProjectKey(this.input.projectRoot);
  }
  cachedTools() {
    for (const files of this.all) {
      const tools = readJson(files.toolsPath);
      if (Array.isArray(tools) && tools.length) return tools;
    }
    return null;
  }
  report(end) {
    mkdirSync18(this.stateDir, { recursive: true });
    writeJson(this.files.reportPath(this.project, this.input.ticket), end);
  }
  /** Takes this VM for this session. Returns the ticket that has it when that is another one. */
  take(files) {
    const mine = {
      ticket: this.input.ticket,
      sessionId: this.input.sessionId,
      project: this.project,
      pid: this.input.pid,
      since: this.deps.now().toISOString(),
      ready: false
    };
    for (let attempt = 0; attempt < 2; attempt++) {
      if (files.tryCreate(mine)) return null;
      const lock = files.lock();
      if (!lock) continue;
      if (lock.ticket === this.input.ticket && lock.project === this.project) {
        if (lock.pid !== this.input.pid) files.update({ ...lock, pid: this.input.pid, sessionId: this.input.sessionId });
        return null;
      }
      if (this.deps.isProcessAlive(lock.pid)) return lock.ticket;
      files.free();
    }
    return files.lock()?.ticket ?? "?";
  }
  /** Takes the VM this session has already, otherwise the best free one (t215). Null: it has one now. */
  choose() {
    const { ticket } = this.input;
    const own = this.all.find((files) => {
      const lock = files.lock();
      return lock?.ticket === ticket && lock.project === this.project;
    });
    const last = this.files.lastVm(this.project, ticket);
    const holders = [];
    for (const files of own ? [own] : inOrder(this.all, this.deps, last)) {
      const holder = this.take(files);
      if (holder) {
        holders.push(holder);
        continue;
      }
      if (files !== this.files) {
        this.client?.close();
        this.client = null;
        this.files = files;
      }
      if (last && last !== files.vm.name) {
        this.hint = `Hinweis des Skripts: Du hast jetzt die VM \u201E${files.vm.name}\u201C, beim letzten Mal war es \u201E${last}\u201C. Was dort unter ~/arbeit/${ticket}/ lag, fehlt hier oder ist veraltet; leg es neu an.`;
      }
      files.noteLastVm(this.project, ticket);
      return null;
    }
    return holders.length ? { kind: "busy", holder: holders.join(", ") } : { kind: "inUse" };
  }
  ensureClient() {
    if (this.client?.alive()) return Promise.resolve(true);
    this.connecting ??= this.connect().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }
  /** Connects to the VM's own server, starting the VM when it does not answer. */
  async connect() {
    this.client = null;
    const { projectRoot, worktreeRoot, ticket, startWaitSeconds } = this.input;
    const client = await connectVm(this.files, this.deps, { projectRoot, worktreeRoot, who: ticket, startWaitSeconds });
    if (!client) return false;
    this.client = client;
    const lock = this.files.lock();
    if (lock && lock.ticket === this.input.ticket) this.files.update({ ...lock, ready: true });
    try {
      const listed = await client.request("tools/list", {}, 2e4);
      const tools = Array.isArray(listed?.tools) ? listed.tools : [];
      if (tools.length) {
        writeJson(this.files.toolsPath, tools);
        const names = tools.map((t) => String(t.name)).sort();
        if (names.join("\n") !== [...this.offered].sort().join("\n")) {
          this.offered = names;
          this.send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
        }
      }
    } catch {
    }
    return true;
  }
  /** Answers one message from Claude Code; null for notifications. */
  async handle(message) {
    const id = message.id;
    if (id === void 0 || id === null) return null;
    const reply = (result) => ({ jsonrpc: "2.0", id, result });
    switch (message.method) {
      case "initialize": {
        const asked = message.params?.protocolVersion;
        if (typeof asked === "string") this.clientProtocol = asked;
        return reply({
          protocolVersion: this.clientProtocol,
          capabilities: { tools: { listChanged: true } },
          serverInfo: { name: `kandown-vm-vermittler (${this.all[0].vm.server})`, version: "1" }
        });
      }
      case "ping":
        return reply({});
      case "tools/list": {
        const tools = this.cachedTools() ?? [BOOTSTRAP_TOOL];
        this.offered = tools.map((t) => String(t.name));
        return reply({ tools });
      }
      case "resources/list":
        return reply({ resources: [] });
      case "prompts/list":
        return reply({ prompts: [] });
      case "tools/call":
        return reply(await this.call(message.params ?? {}));
      default:
        return { jsonrpc: "2.0", id, error: { code: -32601, message: `Unbekannt: ${message.method}` } };
    }
  }
  async call(params) {
    const refused = this.choose();
    if (refused) this.report(refused);
    if (refused?.kind === "inUse") {
      return textResult("VM in Benutzung (von Hand oder einem anderen Skript gestartet). Beende diesen Lauf jetzt, ohne das Ticket zu verschieben; das Skript setzt ihn fort, sobald die VM wieder frei ist.");
    }
    if (refused?.kind === "busy") {
      return textResult(`VM belegt durch ${refused.holder}. Beende diesen Lauf jetzt, ohne das Ticket zu verschieben; das Skript setzt ihn fort, sobald die VM frei ist.`);
    }
    if (!await this.ensureClient()) {
      this.report({ kind: "crashed" });
      return textResult("VM antwortet nicht. Beende diesen Lauf jetzt, ohne das Ticket zu verschieben; das Skript startet die VM neu und setzt den Lauf fort.");
    }
    if (params.name === BOOTSTRAP_TOOL.name) {
      return this.withHint(textResult(`Die VM geh\xF6rt jetzt ${this.input.ticket}. Ihre Werkzeuge: ${this.offered.join(", ")}.`, false));
    }
    try {
      return this.withHint(await this.client.request("tools/call", params, 24 * 36e5));
    } catch (e) {
      if (this.client?.alive()) return textResult(`Fehler der VM: ${e.message}`);
      this.report({ kind: "crashed" });
      return textResult("VM antwortet nicht. Beende diesen Lauf jetzt, ohne das Ticket zu verschieben; das Skript startet die VM neu und setzt den Lauf fort.");
    }
  }
  withHint(result) {
    const { hint } = this;
    if (!hint) return result;
    this.hint = "";
    return { ...result, content: [{ type: "text", text: hint }, ...Array.isArray(result.content) ? result.content : []] };
  }
  close() {
    this.client?.close();
    this.client = null;
  }
};

// src/cli/lib/ki/fulltest.ts
var RC_BRANCH = "release-candidate";
var FAILURE_TITLE = "Test rot:";
var WHO = "volle Tests";
var RETRY_MS2 = 10 * 6e4;
var MAX_TRIES = 2;
var POLL_MS = 2e4;
var TIME_LIMIT_MS = 60 * 6e4;
var VM_DIR = "$HOME/arbeit/volltest";
var KILL_COMMAND = "pkill -f 'arbeit/[v]olltest'; true";
function parseResults(text) {
  return text.split("\n").flatMap((line) => {
    const [mark, name, ...message] = line.split("	");
    return (mark === "ok" || mark === "rot") && name?.trim() ? [{ name: name.trim(), ok: mark === "ok", message: message.join(" ").trim() }] : [];
  });
}
function lastSaturday(now) {
  const at = new Date(now);
  at.setHours(9, 0, 0, 0);
  at.setDate(at.getDate() - (at.getDay() + 1) % 7);
  if (at > now) at.setDate(at.getDate() - 7);
  return at;
}
function ticketsIn(subjects) {
  return [...new Set([...subjects.matchAll(/^(?:Merge pull request #\d+ from \S+\/)?(t\d+)\b/gm)].map((m) => m[1]))];
}
var quote = (text) => `'${text.replace(/'/g, `'\\''`)}'`;
var Stopped = class extends Error {
};
var FullTests = class {
  constructor(projectRoot, settings, tests, deps, github, vm, tickets, onVmFree = async () => {
  }) {
    this.projectRoot = projectRoot;
    this.settings = settings;
    this.tests = tests;
    this.deps = deps;
    this.github = github;
    this.vm = vm;
    this.tickets = tickets;
    this.onVmFree = onVmFree;
    this.stateFile = join41(settings.stateDir, `${claudeProjectKey(projectRoot)}.volltests.json`);
  }
  projectRoot;
  settings;
  tests;
  deps;
  github;
  vm;
  tickets;
  onVmFree;
  stateFile;
  work = null;
  stopping = false;
  notBefore = 0;
  tries = 0;
  lastProblem = "";
  saidBusy = false;
  read() {
    try {
      return JSON.parse(readFileSync32(this.stateFile, "utf8"));
    } catch {
      return {};
    }
  }
  write(change) {
    mkdirSync19(this.settings.stateDir, { recursive: true });
    writeFileSync14(this.stateFile, JSON.stringify({ ...this.read(), ...change }));
  }
  /** Called on every pass; works in the background, so the runs of the tickets go on meanwhile. */
  tick() {
    if (this.work || this.stopping || this.deps.now().getTime() < this.notBefore) return;
    this.work = this.pass().finally(() => {
      this.work = null;
    });
  }
  /** Something is on right now; a restart of the script (t173) waits for it. */
  get running() {
    return this.work !== null;
  }
  /** The end of what is on right now (for the tests). */
  async idle() {
    await this.work;
  }
  /** The script ends: gives the VM back; the full tests start again next time. */
  async stop() {
    this.stopping = true;
    await this.work;
  }
  async pass() {
    try {
      const { last } = this.read();
      if (backupDue(this.deps.now(), last ? new Date(last) : null, this.tests.hour, this.tests.minute) && !await this.daily()) return;
      await this.candidate();
      this.lastProblem = "";
    } catch (e) {
      if (e instanceof Stopped) return;
      this.notBefore = this.deps.now().getTime() + RETRY_MS2;
      const problem = e.message;
      if (problem !== this.lastProblem) this.deps.log(`Volle Tests: ${problem}, neuer Versuch in 10 Minuten`);
      this.lastProblem = problem;
    }
  }
  git(args) {
    return this.deps.git(args, this.tests.repo.path);
  }
  /** Every file in git is the same; tickets and settings of the board do not count (Q.7 A). */
  sameCode(a, b) {
    const without = this.tests.repo.path === this.projectRoot ? BACKUP_PATHS.map((p) => `:(exclude,top)${p}`) : [];
    return a === b || this.git(["diff", "--quiet", a, b, "--", ":/", ...without]).status === 0;
  }
  /** The full tests of the day; false while they wait for the VM. */
  async daily() {
    const start2 = this.deps.now();
    const commit = await this.github.fetchMain(this.tests.repo);
    const { green, red } = this.read();
    const main2 = this.tests.repo.mainBranch;
    if (green && this.sameCode(green.commit, commit)) {
      this.write({ last: start2.toISOString(), green: { ...green, commit } });
      this.deps.log(`Volle Tests nicht wiederholt: ${main2} hat denselben Stand wie beim gr\xFCnen Lauf vom ${this.when(green.at)}`);
      return true;
    }
    if (red && this.sameCode(red.commit, commit)) {
      this.write({ last: start2.toISOString() });
      this.deps.log(`Volle Tests nicht wiederholt: ${main2} ist unver\xE4ndert seit dem roten Lauf vom ${this.when(red.at)}`);
      return true;
    }
    let vm;
    let results;
    try {
      vm = await this.vm.borrow(WHO, this.settings.worktreeRoot);
      if (vm === "busy") {
        if (!this.saidBusy) this.deps.log("Volle Tests warten, bis die VM frei ist");
        this.saidBusy = true;
        return false;
      }
      this.saidBusy = false;
      this.deps.log(`Volle Tests von ${main2} (${commit.slice(0, 7)}) laufen in der VM ${vm.name}`);
      try {
        results = await this.runAll(vm, commit);
      } finally {
        vm.release();
        await this.onVmFree(vm.name);
      }
      this.tries = 0;
    } catch (e) {
      if (e instanceof Stopped || ++this.tries < MAX_TRIES) throw e;
      this.tries = 0;
      this.write({ last: start2.toISOString() });
      this.deps.log(`Volle Tests heute nicht m\xF6glich, weiter am n\xE4chsten Tag: ${e.message}`);
      return true;
    }
    await this.finish(commit, start2, results);
    return true;
  }
  when(iso) {
    const at = new Date(iso);
    return `${String(at.getDate()).padStart(2, "0")}.${String(at.getMonth() + 1).padStart(2, "0")}. ${hhmm(at)} Uhr`;
  }
  async runAll(vm, commit) {
    const archive = join41(this.settings.worktreeRoot, `volltest-${commit}.tar`);
    try {
      const made = this.git(["archive", "--format=tar", "-o", archive, commit]);
      if (made.status !== 0 || !existsSync33(archive)) throw new Error(`git archive: ${made.stderr.trim().split("\n")[0]}`);
      await vm.bash(KILL_COMMAND, "Reste eines fr\xFCheren Laufs beenden");
      await vm.bash(`mkdir -p "${VM_DIR}" && cd "${VM_DIR}" && rm -rf code && mkdir code && tar -xf ${quote(`${VM_SHARE_ROOT}/${basename16(archive)}`)} -C code`, "Stand des Hauptzweigs entpacken");
    } finally {
      rmSync7(archive, { force: true });
    }
    const results = new Map((await this.runOnce(vm, [])).map((r) => [r.name, r]));
    if (!results.size) throw new Error("das Testskript hat kein Ergebnis geliefert");
    const repeated = /* @__PURE__ */ new Set();
    for (; ; ) {
      const red = [...results.values()].filter((r) => !r.ok && !repeated.has(r.name)).map((r) => r.name);
      if (!red.length) return [...results.values()];
      this.deps.log(`Volle Tests: ${red.length} rot, werden einmal einzeln wiederholt: ${red.join(", ")}`);
      for (const name of red) repeated.add(name);
      for (const r of await this.runOnce(vm, red)) results.set(r.name, r);
    }
  }
  /** Starts the test script in the background and asks for its end; one long call would lose the connection. */
  async runOnce(vm, names) {
    const args = [`"${VM_DIR}/code"`, `"${VM_DIR}/ergebnis.txt"`, ...names.map(quote)].join(" ");
    const script = `"${VM_DIR}/code/"${quote(this.tests.command)}`;
    await vm.bash(`cd "${VM_DIR}" && rm -f fertig ergebnis.txt && (nohup sh -c '"$@" > lauf.log 2>&1; echo $? > fertig' sh ${script} ${args} > /dev/null 2>&1 &)`, "Volle Tests starten");
    const until = this.deps.now().getTime() + TIME_LIMIT_MS;
    for (; ; ) {
      await this.deps.sleep(POLL_MS);
      if (this.stopping) {
        await vm.bash(KILL_COMMAND, "Volle Tests beenden").catch(() => "");
        throw new Stopped();
      }
      const code = (await vm.bash(`cat "${VM_DIR}/fertig" 2>/dev/null; true`, "Sind die vollen Tests fertig?")).trim();
      if (code === "0") return parseResults(await vm.bash(`cat "${VM_DIR}/ergebnis.txt"`, "Ergebnis lesen"));
      if (code) {
        const tail = (await vm.bash(`tail -n 3 "${VM_DIR}/lauf.log"`, "Fehler lesen")).trim().replace(/\s*\n\s*/g, " | ");
        throw new Error(`das Testskript ist abgebrochen (${code}): ${tail}`);
      }
      if (this.deps.now().getTime() >= until) {
        await vm.bash(KILL_COMMAND, "Volle Tests beenden");
        throw new Error("nach 60 Minuten nicht fertig, beendet");
      }
    }
  }
  async finish(commit, start2, results) {
    const { green, tickets = {} } = this.read();
    const at = start2.toISOString();
    const red = results.filter((r) => !r.ok);
    if (!red.length) {
      this.write({ last: at, green: { commit, at, count: results.length }, red: void 0, tickets: {} });
      this.deps.log(`Volle Tests gr\xFCn: ${results.length} Tests, ${this.tests.repo.mainBranch} (${commit.slice(0, 7)})`);
      return;
    }
    const passed = new Set(results.filter((r) => r.ok).map((r) => r.name));
    const known = Object.fromEntries(Object.entries(tickets).filter(([name]) => !passed.has(name)));
    this.write({ last: at, red: { commit, at }, tickets: known });
    this.deps.log(`Volle Tests: ${red.length} von ${results.length} zweimal rot: ${red.map((r) => r.name).join(", ")}`);
    const fresh = [];
    const back = /* @__PURE__ */ new Map();
    for (const test of red) {
      const id = known[test.name] ?? this.tickets.find(test.name);
      if (!id) {
        fresh.push(test);
        continue;
      }
      known[test.name] = id;
      const state = this.tickets.state(id);
      if (state === "finished") back.set(id, [...back.get(id) ?? [], test.name]);
      else this.deps.log(`${test.name}: ${state === "open" ? `Fehler-Ticket ${id} ist noch offen` : `Fehler-Ticket ${id} hast du archiviert`}, kein neues`);
    }
    for (const [id, names] of back) {
      await this.tickets.giveBack(id, `Nach dem Zusammenf\xFChren ist der Test im vollen Lauf auf ${this.tests.repo.mainBranch} (${commit.slice(0, 7)}) wieder zweimal rot: ${names.join(", ")}. Damit keine Endlosschleife entsteht, legt das Skript kein neues Ticket an. Soll die KI es noch einmal versuchen, schieb das Ticket nach \u201EIn Progress\u201C.`);
      this.deps.log(`${id}: Test nach der Behebung wieder rot, zur\xFCck an dich`);
    }
    if (fresh.length) {
      const id = await this.tickets.create(this.title(fresh), this.body(fresh, commit, green?.commit), this.tests.repo.elements === "*" ? [] : this.tests.repo.elements.slice(0, 1));
      for (const test of fresh) known[test.name] = id;
      this.deps.log(`${id}: Fehler-Ticket f\xFCr ${fresh.length === 1 ? "einen roten Test" : `${fresh.length} rote Tests`} angelegt`);
    }
    this.write({ tickets: known });
  }
  title(red) {
    return `${FAILURE_TITLE} ${red[0].name}${red.length > 1 ? ` und ${red.length - 1} weitere` : ""}`;
  }
  body(red, commit, green) {
    const main2 = this.tests.repo.mainBranch;
    const subjects = green ? this.git(["log", "--format=%s", `${green}..${commit}`]).stdout : "";
    const suspects = ticketsIn(subjects);
    return [
      `Im vollen Testlauf auf ${main2} (${commit.slice(0, 7)}) zweimal rot, beim zweiten Mal einzeln:`,
      "",
      ...red.map((r) => `- ${r.name}${r.message ? `: ${r.message.slice(0, 500)}` : ""}`),
      "",
      green ? `Letzter gr\xFCner Stand: ${green.slice(0, 7)}. Seitdem auf ${main2}: ${suspects.length ? suspects.join(", ") : "keine Tickets, nur andere Commits"}.` : "Einen fr\xFCheren gr\xFCnen vollen Lauf gibt es nicht.",
      "",
      "Dies ist ein Fehler-Ticket: Lege daf\xFCr kein weiteres Fehler-Ticket an. Gelingt die Behebung nicht, Kommentar und nach \u201ETodo\u201C.",
      "",
      "## Subtasks",
      "",
      `- [ ] ${red.length === 1 ? "Der Test ist" : "Die Tests sind"} wieder gr\xFCn, die Ursache ist behoben (nicht der Test abgeschw\xE4cht)`,
      "  [ASSIGNEE] ki"
    ].join("\n");
  }
  /** Saturday 9:00, or later when the full tests of the day are not through before. */
  async candidate() {
    const now = this.deps.now();
    const { rc, green } = this.read();
    if (!rc) {
      this.write({ rc: now.toISOString() });
      return;
    }
    if (new Date(rc) >= lastSaturday(now)) return;
    if (!green) {
      this.write({ rc: now.toISOString() });
      this.deps.log(`Kein ${RC_BRANCH}: Es gibt noch keinen Stand, auf dem alle Tests gr\xFCn waren`);
      return;
    }
    const moved = await this.github.advance(this.tests.repo, RC_BRANCH, green.commit);
    this.write({ rc: now.toISOString() });
    this.deps.log(moved ? `${RC_BRANCH} steht jetzt auf ${green.commit.slice(0, 7)}, alle ${green.count} Tests gr\xFCn am ${this.when(green.at)}` : `${RC_BRANCH} bleibt auf ${green.commit.slice(0, 7)}: seitdem kein neuer gr\xFCner Stand`);
  }
};

// src/cli/lib/ki/states.ts
init_ki_limit();
init_sessions();
var NOTES = {
  running: SESSION_RUNNING_NOTE,
  offline: SESSION_OFFLINE_NOTE,
  aborted: "abgebrochen",
  questions: "beendet: R\xFCckfragen \u2192 Todo",
  review: "beendet: fertig \u2192 Review",
  // 📖 t150 Q.1 A: the AI could not prove one of its DODs and handed it to the user.
  waitsForHuman: "beendet: wartet auf Human \u2192 Review",
  notMerged: "beendet: nicht zusammengef\xFChrt \u2192 Todo",
  // 📖 t143: both notes of a Backlog check start the same way, see isBacklogCheckNote.
  checked: "beendet: gepr\xFCft",
  checkedQuestions: "beendet: gepr\xFCft, R\xFCckfragen \u2192 Todo",
  limit: LIMIT_NOTE,
  noMove: "beendet: ohne Spaltenwechsel",
  vmCrashed: `${SESSION_PAUSED_PREFIX}: VM abgest\xFCrzt`,
  vmInUse: `${SESSION_PAUSED_PREFIX}: VM in Benutzung`
};
function isBacklogCheckNote(note) {
  return (note ?? "").startsWith(NOTES.checked);
}
function modeMismatchNote(expected, actual) {
  return `abgebrochen: Modus \u201E${expected}\u201C nicht \xFCbernommen (Claude Code meldet \u201E${actual}\u201C)`;
}
function vmBusyNote(holder) {
  return `${SESSION_PAUSED_PREFIX}: VM belegt (${holder})`;
}
function isVmWaitNote(note) {
  return note === NOTES.vmInUse || (note ?? "").startsWith(`${SESSION_PAUSED_PREFIX}: VM belegt`);
}
var FALLBACK_PAUSE_MINUTES = 30;
function pausedNote(until) {
  return until ? `${SESSION_PAUSED_PREFIX}: Nutzungslimit bis ${hhmm(until)}` : `${SESSION_PAUSED_PREFIX}: Nutzungslimit`;
}
var STATES = {
  questions: { assignee: "Human", toReady: "never", again: "byChoice", colour: "green" },
  review: { assignee: "Human", toReady: "never", again: "byChoice", colour: "green" },
  moved: { assignee: "Human", toReady: "never", again: "byChoice", colour: "green" },
  noMove: { assignee: "Human", toReady: "fromActive", again: "byChoice", colour: "green" },
  // 📖 t143 Q.4 B: checked without a finding, it stays in the Backlog.
  checked: { assignee: "Human", toReady: "never", again: "byChoice", colour: "green" },
  limit: { assignee: "Money", toReady: "always", again: "byChoice", colour: "green" },
  // 📖 t127 Q.2: a finished ticket stays in Review; the selection takes it again once its limit is raised.
  limitReview: { assignee: "Money", toReady: "never", again: "byChoice", colour: "green" },
  error: { assignee: "Human", toReady: "never", again: "afterRestart", colour: "green" },
  paused: { assignee: null, toReady: "never", again: "afterWait", colour: "yellow" },
  aborted: { assignee: null, toReady: "never", again: "afterPoll", colour: "yellow" },
  vmBusy: { assignee: null, toReady: "never", again: "afterVmFree", colour: "yellow" },
  vmCrashed: { assignee: null, toReady: "never", again: "afterPoll", colour: "yellow" },
  vmInUse: { assignee: null, toReady: "never", again: "afterVmFree", colour: "yellow" }
};
function endState(end, statusBefore, statusAfter, roleOf, now) {
  if (end.modeMismatch) return { kind: "error", note: modeMismatchNote(end.modeMismatch.expected, end.modeMismatch.actual) };
  if (end.limitStop) return { kind: "limit", note: NOTES.limit };
  if (end.vm?.kind === "crashed") return { kind: "vmCrashed", note: NOTES.vmCrashed };
  const sameColumn = statusAfter.toLowerCase() === statusBefore.toLowerCase();
  if (end.limitHang && sameColumn) return { kind: "paused", note: pausedNote(end.limitHang), waitUntil: end.limitHang };
  const failed = !end.limitHang && (end.resultError || end.code !== 0);
  if (failed && end.usageLimit) {
    const until = end.usageLimit.until;
    const waitUntil = until ?? new Date(now.getTime() + FALLBACK_PAUSE_MINUTES * 6e4);
    return { kind: "paused", note: pausedNote(until), waitUntil };
  }
  if (end.vm?.kind === "busy" && sameColumn) return { kind: "vmBusy", note: vmBusyNote(end.vm.holder), holder: end.vm.holder };
  if (end.vm?.kind === "inUse" && sameColumn) return { kind: "vmInUse", note: NOTES.vmInUse };
  if (failed) return { kind: "aborted", note: NOTES.aborted };
  if (sameColumn) return { kind: "noMove", note: NOTES.noMove };
  const role = roleOf(statusAfter);
  if (role === "ready") return { kind: "questions", note: NOTES.questions };
  if (role === "review") return { kind: "review", note: NOTES.review };
  return { kind: "moved", note: `beendet: \u2192 ${statusAfter}` };
}

// src/cli/lib/ki/board.ts
function rowOfRun(whole, rows, key, eurPerUsd) {
  const share = runShare(whole, rows.filter((r) => r.id === key.id && !isSameRun(r, key)), eurPerUsd);
  if (!key.run) return share;
  return { ...share, run: key.run, last: share.last > key.run ? share.last : key.run };
}
function rewriteTicketText(path, change) {
  const text = readFileSync33(path, "utf8");
  const next = change(text);
  if (next === text) return false;
  atomicWriteFileSync(path, next);
  return true;
}
var Board = class {
  constructor(kandownDir, claudeProjectsDir, deps) {
    this.kandownDir = kandownDir;
    this.claudeProjectsDir = claudeProjectsDir;
    this.deps = deps;
  }
  kandownDir;
  claudeProjectsDir;
  deps;
  config() {
    return loadConfig(this.kandownDir);
  }
  roleOf(column) {
    return resolveColumnRole(this.config(), column);
  }
  readTasks() {
    const config = this.config();
    const out = [];
    for (const id of listTaskIds(this.kandownDir)) {
      try {
        const t = readTask(this.kandownDir, id, config.board.columns[0]);
        const fm = t.frontmatter;
        out.push({
          id,
          status: fm.status || config.board.columns[0] || "Backlog",
          rank: typeof fm.rank === "string" ? fm.rank : void 0,
          assignee: typeof fm.assignee === "string" ? fm.assignee : void 0,
          archived: fm.archived === true,
          elements: taskElements(fm.element),
          dependsOn: normalizeDeps({ id, depends_on: fm.depends_on }, id),
          sessions: typeof fm.sessions === "string" ? fm.sessions : void 0,
          eurLimit: parseEurLimit(fm.eur_limit),
          model: typeof fm.model === "string" && fm.model.trim() ? fm.model.trim() : void 0,
          effort: parseEffort(fm.effort),
          checklist: checklistState(t.body),
          openForHuman: openForHuman(t.body),
          created: typeof fm.created === "string" ? fm.created.trim() : void 0,
          changedAt: this.changedAt(id, fm),
          backlogChecked: typeof fm.backlog_checked === "string" && fm.backlog_checked.trim() !== ""
        });
      } catch {
      }
    }
    return out;
  }
  /** 📖 t143: the file's own time counts too, an editor outside the board does not write `updated`. */
  changedAt(id, fm) {
    const path = findTaskPath(this.kandownDir, id);
    return Math.max(taskTimestamp(fm) ?? 0, path ? statSync11(path).mtimeMs : 0);
  }
  /** t143: the Backlog check has looked at the ticket; it is not taken for a check again. */
  async markBacklogChecked(id) {
    await this.changeTask(id, (fm) => {
      fm.backlog_checked = this.deps.now().toISOString();
    });
  }
  readTask(id) {
    return this.readTasks().find((t) => t.id === id);
  }
  /** Read, change and write the frontmatter of one ticket; retried, the board may write at the same moment. */
  async changeTask(id, change) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const file = readTaskFile(this.kandownDir, id);
        if (!file) return false;
        const fm = { ...file.frontmatter, id };
        change(fm);
        atomicWriteFileSync(file.path, serializeTaskFile(stampUpdated(withDoneDate(fm, fm.status, this.config())), file.body));
        return true;
      } catch (e) {
        this.deps.log(`${id}: Schreiben ins Ticket fehlgeschlagen (${e.message}), neuer Versuch`);
        await this.deps.sleep(1e3);
      }
    }
    return false;
  }
  async writeSession(id, record, assignee) {
    await this.changeTask(id, (fm) => {
      fm.sessions = upsertSession(fm.sessions, record);
      if (assignee) fm.assignee = assignee;
    });
  }
  /**
   * The row of a run with fresh numbers: the session's log minus the rows of its
   * earlier runs (Q.38 B). Without a log the old row, or an empty one.
   */
  sessionRecord(ticket, key, note) {
    const rows = parseSessions(this.readTask(ticket)?.sessions);
    const eurPerUsd = this.config().agent?.eurPerUsd;
    const whole = readSessionRecord(this.claudeProjectsDir, key.id, { eurPerUsd, source: "claude-code", note });
    if (!whole) return { ...rows.find((r) => isSameRun(r, key)) ?? this.emptyRow(key), note };
    return rowOfRun(whole, rows, key, eurPerUsd);
  }
  emptyRow(key) {
    return { ...key, last: this.deps.now().toISOString(), input: 0, cacheWrite: 0, cacheRead: 0, output: 0, source: "claude-code" };
  }
  /** State "läuft": assignee KI, a new row for this run with the note. */
  async markRunning(id, key) {
    await this.writeSession(id, { ...this.emptyRow(key), note: NOTES.running }, ASSIGNEE_KI);
  }
  /** Only the note of a run's row changes (usage-limit pause during a run); numbers from the log. */
  async noteSession(id, key, note) {
    await this.writeSession(id, this.sessionRecord(id, key, note));
  }
  /**
   * Claude Code goes on under its own session id: the rows of the planned id
   * belong to the new one. A row the new id already has for the same run stays.
   */
  async renameSession(id, from, to) {
    await this.changeTask(id, (fm) => {
      const rows = parseSessions(fm.sessions);
      fm.sessions = serializeSessions(rows.filter((r) => r.id !== from || !rows.some((other) => isSameRun(other, { id: to, run: r.run }))).map((r) => r.id === from ? { ...r, id: to } : r));
    });
  }
  /**
   * t107 Q.34: a comment on the ticket (t149: before, a line in its report).
   * Used when the AI stopped without moving the ticket, so the user sees why.
   */
  async addComment(id, text) {
    await this.changeTask(id, (fm) => {
      fm.comments = serializeComments([...parseComments(fm.comments), newComment(COMMENT_KI, text, this.deps.now())]);
    });
  }
  /**
   * t159: a ticket in Done whose code is not in the main branch goes back to Todo, to the user.
   * 📖 First the move: refused, it would otherwise get the same comment on every pass.
   */
  async giveBack(id, missing) {
    const ready = resolveColumnNameByRole(this.config(), "ready");
    const moved = ready ? moveTaskToColumnDetailed(this.kandownDir, id, ready) : null;
    if (!moved?.ok) return;
    await this.changeTask(id, (fm) => {
      fm.assignee = ASSIGNEE_HUMAN;
    });
    await this.addComment(id, `Zur\xFCck nach \u201E${ready}\u201C: Das Ticket stand auf \u201EDone\u201C, aber sein Code ist nicht im Hauptzweig. Gel\xF6scht wurde nichts.

${missing.map((line) => `- ${line}`).join("\n")}

Zum Zusammenf\xFChren nach \u201EIn Progress\u201C schieben. Wird der Code nicht mehr gebraucht: Ticket archivieren, dann sichert das Skript ihn auf GitHub und r\xE4umt auf.`);
    this.deps.log(`${id}: in Done, aber nicht zusammengef\xFChrt, zur\xFCck nach ${ready}`);
  }
  /** t158: the failure tickets of the full tests (block 9). */
  failureTickets() {
    const isLast = (task) => this.roleOf(task.status) === "terminal";
    return {
      state: (id) => {
        const task = this.readTask(id);
        return !task || task.archived ? "gone" : isLast(task) ? "finished" : "open";
      },
      find: (test) => this.readTasks().find((task) => {
        if (task.archived || isLast(task)) return false;
        const { frontmatter, body } = readTask(this.kandownDir, task.id);
        const name = new RegExp(`(?<![\\w])${test.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`);
        return String(frontmatter.title ?? "").startsWith(FAILURE_TITLE) && name.test(`${frontmatter.title}
${body}`);
      })?.id ?? null,
      create: async (title2, text, elements) => {
        const id = createTaskInBoard(this.kandownDir, title2, resolveColumnNameByRole(this.config(), "active"));
        const file = readTaskFile(this.kandownDir, id);
        if (!file) throw new Error(`Fehler-Ticket ${id} nicht lesbar`);
        const element = elementsValue(elements);
        const fm = { ...file.frontmatter, id, category: "BUG", ...element === void 0 ? {} : { element } };
        atomicWriteFileSync(file.path, serializeTaskFile(fm, text));
        return id;
      },
      giveBack: async (id, text) => {
        const ready = resolveColumnNameByRole(this.config(), "ready");
        if (ready) moveTaskToColumnDetailed(this.kandownDir, id, ready);
        await this.changeTask(id, (fm) => {
          fm.assignee = ASSIGNEE_HUMAN;
        });
        await this.addComment(id, text);
      }
    };
  }
  /**
   * Writes a state of the table (states.ts): the session row with the note,
   * the assignee and, in the script's own cases, the move to Todo.
   * `row` null = no session row (the ticket has none yet): only the assignee.
   */
  async applyState(id, outcome, row, fromActiveColumn) {
    const rule = STATES[outcome.kind];
    const names = { KI: ASSIGNEE_KI, Human: ASSIGNEE_HUMAN, Money: ASSIGNEE_MONEY };
    const assignee = rule.assignee ? names[rule.assignee] : void 0;
    if (row) await this.writeSession(id, { ...row, note: outcome.note }, assignee);
    else if (assignee) await this.changeTask(id, (fm) => {
      fm.assignee = assignee;
    });
    const move = rule.toReady === "always" || rule.toReady === "fromActive" && fromActiveColumn;
    if (move) {
      const ready = resolveColumnNameByRole(this.config(), "ready");
      if (ready) moveTaskToColumnDetailed(this.kandownDir, id, ready);
    }
  }
};

// src/cli/lib/ki/instance.ts
init_atomic_write();
import { existsSync as existsSync34, mkdirSync as mkdirSync20, readFileSync as readFileSync34, rmSync as rmSync8, writeFileSync as writeFileSync15 } from "fs";
import { join as join42 } from "path";
var Instance = class {
  constructor(stateDir, projectRoot, deps) {
    this.deps = deps;
    this.path = join42(stateDir, `instanz-${claudeProjectKey(projectRoot)}.json`);
  }
  deps;
  path;
  read() {
    try {
      const parsed = JSON.parse(readFileSync34(this.path, "utf8"));
      return typeof parsed.pid === "number" ? parsed : null;
    } catch {
      return null;
    }
  }
  record(mode, status) {
    const now = this.deps.now().toISOString();
    return { pid: this.deps.pid, started: now, mode, status, updated: now };
  }
  acquire(mode) {
    mkdirSync20(join42(this.path, ".."), { recursive: true });
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        writeFileSync15(this.path, JSON.stringify(this.record(mode, { activity: "startet" })), { flag: "wx" });
        return { ok: true };
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
      }
      const other2 = this.read();
      if (other2 && other2.pid !== this.deps.pid && this.deps.isScriptAlive(other2.pid)) return { ok: false, other: other2 };
      rmSync8(this.path, { force: true });
    }
    const other = this.read();
    return other ? { ok: false, other } : { ok: false, other: this.record(mode, { activity: "unbekannt" }) };
  }
  /** Ends the running script and takes its place. Fails when it has not ended within `timeoutMs`. */
  async replace(mode, timeoutMs = 12e4) {
    const first = this.acquire(mode);
    if (first.ok) return first;
    this.deps.sendStop(first.other.pid);
    for (let waited = 0; waited < timeoutMs; waited += 500) {
      await this.deps.sleep(500);
      if (!existsSync34(this.path) || !this.deps.isScriptAlive(first.other.pid)) {
        const next = this.acquire(mode);
        if (next.ok) return next;
      }
    }
    return this.acquire(mode);
  }
  update(status) {
    const current = this.read();
    if (!current || current.pid !== this.deps.pid) return;
    atomicWriteFileSync(this.path, JSON.stringify({ ...current, status, updated: this.deps.now().toISOString() }));
  }
  release() {
    const current = this.read();
    if (current && current.pid === this.deps.pid) rmSync8(this.path, { force: true });
  }
};
function dayTime(iso) {
  if (!iso) return "?";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "?";
  return `${d.getDate()}.${d.getMonth() + 1}. ${hhmm(d)}`;
}
function describeInstance(other, requestedMode = other.mode) {
  const s = other.status ?? { activity: "?" };
  const one = (ticket, sessionId, since) => `${ticket}${sessionId ? ` (Session ${sessionId.slice(0, 8)}\u2026, seit ${dayTime(since)})` : ""}`;
  const runs = s.runs?.length ? s.runs : s.ticket ? [{ ticket: s.ticket, sessionId: s.sessionId, since: s.since }] : [];
  const now = runs.length === 0 ? [`  Jetzt: ${s.activity}`] : runs.length === 1 ? [`  Jetzt: ${s.activity} ${one(runs[0].ticket, runs[0].sessionId, runs[0].since)}`] : [`  Jetzt: ${runs.length} L\xE4ufe`, ...runs.map((r) => `    ${one(r.ticket, r.sessionId, r.since)}`)];
  return [
    `kandown ki l\xE4uft schon f\xFCr dieses Projekt (Prozess ${other.pid}, seit ${dayTime(other.started)}, Modus \u201E${other.mode}\u201C).`,
    ...now,
    `  Stand von ${dayTime(other.updated)}`,
    `Die laufende Instanz beenden und neu starten: kandown ki --modus ${requestedMode} --ersetzen`
  ];
}

// src/cli/lib/ki/live.ts
var logs = /* @__PURE__ */ new Map();
function sessionNumbers(claudeProjectsDir, sessionId, eurPerUsd) {
  const { main: main2, subagents } = findSessionLogFiles(claudeProjectsDir, sessionId);
  if (!main2) return null;
  const stamp = [String(eurPerUsd), ...[main2, ...subagents].map((file) => `${file} ${statSync12(file).size}`)].join("\n");
  const known = logs.get(sessionId);
  if (known?.stamp === stamp) return known.record;
  const record = readSessionRecord(claudeProjectsDir, sessionId, { eurPerUsd, source: "claude-code", note: NOTES.running });
  logs.set(sessionId, { stamp, record });
  return record;
}
function processCommands(pids) {
  const commands = /* @__PURE__ */ new Map();
  const valid = pids.filter((pid) => Number.isInteger(pid) && pid > 0);
  if (!valid.length) return commands;
  const r = spawnSync4("ps", ["-p", valid.join(","), "-o", "pid=,command="], { encoding: "utf8" });
  for (const line of (r.stdout ?? "").split("\n")) {
    const m = line.match(/^\s*(\d+)\s+(.*)$/);
    if (m) commands.set(Number(m[1]), m[2] ?? "");
  }
  return commands;
}
function readKiLive(kandownDir, commandsOf = processCommands, settings = loadKiSettings(kandownDir)) {
  const projectRoot = resolve14(kandownDir, "..");
  const runs = new RunRegistry(settings.stateDir, claudeProjectKey(projectRoot)).all();
  const script = new Instance(settings.stateDir, projectRoot, {
    pid: -1,
    now: () => /* @__PURE__ */ new Date(),
    isScriptAlive: () => false,
    sendStop: () => void 0,
    sleep: () => Promise.resolve()
  }).read();
  const commands = commandsOf([...runs.map((r) => r.pid), ...script ? [script.pid] : []]);
  const alive = runs.filter((r) => /claude/i.test(commands.get(r.pid) ?? ""));
  const rows = {};
  if (alive.length) {
    const eurPerUsd = loadConfig(kandownDir).agent?.eurPerUsd;
    for (const id of logs.keys()) if (!alive.some((r) => r.sessionId === id)) logs.delete(id);
    for (const r of alive) {
      try {
        const whole = sessionNumbers(settings.claudeProjectsDir, r.sessionId, eurPerUsd);
        if (!whole) continue;
        const written = parseSessions(readTaskFile(kandownDir, r.ticket)?.frontmatter.sessions);
        rows[r.ticket] = rowOfRun(whole, written, { id: r.sessionId, run: r.started }, eurPerUsd);
      } catch {
      }
    }
  }
  return {
    script: !!script && /\bki\b/.test(commands.get(script.pid) ?? ""),
    tickets: alive.map((r) => r.ticket),
    rows
  };
}

// src/cli/lib/agent/model-catalog.ts
import { spawn as spawn10 } from "child_process";
var BASELINE_MODELS = {
  claude: ["opus", "sonnet", "haiku"],
  codex: ["gpt-5.6", "gpt-5.5"],
  gemini: ["gemini-3.8-flash"],
  // 📖 opencode model ids are provider/model slugs (its own catalog format);
  // these are the common ones worth offering before discovery has answered
  // (or when it cannot: no binary, broken install, timeout).
  opencode: ["zai-coding-plan/glm-5.3", "anthropic/claude-sonnet-4-5", "openai/gpt-5.6"]
};
var MODELS_DEV_SOURCES = {
  claude: { providers: ["anthropic"], prefix: false },
  codex: { providers: ["openai"], prefix: false, filter: /gpt-5|o[3-9]-|codex/ },
  gemini: { providers: ["google"], prefix: false, filter: /gemini/ },
  pi: {
    providers: ["anthropic", "openai", "google", "zai-coding-plan", "zai", "openrouter", "cerebras", "mistral", "minimax", "nvidia", "xai", "groq"],
    prefix: true
  }
};
var MODELS_DEV_URL = "https://models.dev/api.json";
var MODELS_DEV_TTL_MS = 24 * 60 * 60 * 1e3;
var MODELS_DEV_TIMEOUT_MS = 8e3;
var modelsDevCache = null;
var modelsDevPending = null;
async function fetchModelsDevCatalog() {
  if (modelsDevCache && Date.now() - modelsDevCache.at < MODELS_DEV_TTL_MS) {
    return modelsDevCache.data;
  }
  if (!modelsDevPending) {
    modelsDevPending = (async () => {
      try {
        const response = await fetch(MODELS_DEV_URL, {
          signal: AbortSignal.timeout(MODELS_DEV_TIMEOUT_MS),
          headers: { accept: "application/json" }
        });
        if (!response.ok) return null;
        const data = await response.json();
        if (!data || typeof data !== "object") return null;
        modelsDevCache = { at: Date.now(), data };
        return data;
      } catch {
        return null;
      } finally {
        modelsDevPending = null;
      }
    })();
  }
  return modelsDevPending;
}
function modelsDevToHarness(catalog, source) {
  const out = [];
  for (const provider of source.providers) {
    const models = catalog[provider]?.models;
    if (!models) continue;
    for (const [modelId, meta2] of Object.entries(models)) {
      if (meta2.tool_call === false) continue;
      if (source.filter && !source.filter.test(modelId)) continue;
      const id = source.prefix ? `${provider}/${modelId}` : modelId;
      const name = typeof meta2.name === "string" && meta2.name ? `${meta2.name}${source.prefix ? ` (${provider})` : ""}` : id;
      out.push({
        id,
        name,
        ...typeof meta2.release_date === "string" ? { release: meta2.release_date } : {}
      });
    }
  }
  out.sort((a, b) => {
    if (a.release !== b.release) return (b.release ?? "").localeCompare(a.release ?? "");
    return a.id.localeCompare(b.id, void 0, { numeric: true });
  });
  return out.slice(0, 24);
}
function baselineFor(harnessId) {
  return (BASELINE_MODELS[harnessId] ?? []).map((id) => ({ id, name: id }));
}
var DISCOVERY_TTL_MS = 10 * 60 * 1e3;
var DISCOVERY_TIMEOUT_MS = 25e3;
var cache2 = /* @__PURE__ */ new Map();
var inFlight = /* @__PURE__ */ new Map();
async function listHarnessModels(harnessId) {
  const baseline = baselineFor(harnessId);
  const def = resolveHarness(harnessId);
  if (!def) return { models: baseline, source: "baseline" };
  if (def.def.protocol !== "acp") {
    const source = MODELS_DEV_SOURCES[harnessId];
    if (!source) return { models: baseline, source: "baseline" };
    const catalog = await fetchModelsDevCatalog();
    if (!catalog) return { models: baseline, source: "baseline" };
    return mergeModels(baseline, modelsDevToHarness(catalog, source));
  }
  const cached2 = cache2.get(harnessId);
  if (cached2 && Date.now() - cached2.at < DISCOVERY_TTL_MS) {
    return cached2.list;
  }
  let pending = inFlight.get(harnessId);
  if (!pending) {
    pending = discoverAcpModels(def.binPath, def.def.protocolArgs).catch(() => null).then(async (discovered) => {
      let dynamic = discovered;
      if (!dynamic || dynamic.length === 0) {
        const source = MODELS_DEV_SOURCES[harnessId];
        if (source) {
          const catalog = await fetchModelsDevCatalog();
          if (catalog) dynamic = modelsDevToHarness(catalog, source);
        }
      }
      const list = mergeModels(baseline, dynamic);
      cache2.set(harnessId, { at: Date.now(), list });
      inFlight.delete(harnessId);
      return list;
    });
    inFlight.set(harnessId, pending);
  }
  return pending;
}
function mergeModels(baseline, discovered) {
  if (!discovered || discovered.length === 0) return { models: baseline, source: "baseline" };
  const merged = new Map(baseline.map((model) => [model.id, model]));
  for (const model of discovered) merged.set(model.id, model);
  return { models: [...merged.values()], source: "discovered" };
}
async function discoverAcpModels(binPath, protocolArgs) {
  return new Promise((resolve18) => {
    const child = spawn10(binPath, [...protocolArgs], {
      cwd: process.cwd(),
      stdio: ["pipe", "pipe", "ignore"]
    });
    let buffer = "";
    let settled = false;
    const models = [];
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.removeAllListeners();
      if (!child.killed) child.kill();
      resolve18(result);
    };
    const timer = setTimeout(() => finish(null), DISCOVERY_TIMEOUT_MS);
    const send = (message) => {
      child.stdin?.write(`${JSON.stringify(message)}
`);
    };
    child.stdout?.on("data", (chunk) => {
      buffer += chunk.toString();
      let index;
      while ((index = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        const brace = line.indexOf("{");
        if (brace < 0) continue;
        let message;
        try {
          message = JSON.parse(line.slice(brace));
        } catch {
          continue;
        }
        if (message.id === 1) {
          send({ jsonrpc: "2.0", id: 2, method: "session/new", params: { cwd: process.cwd(), mcpServers: [] } });
          continue;
        }
        if (message.id !== 2 || !message.result || typeof message.result !== "object") continue;
        const result = message.result;
        const options = Array.isArray(result.configOptions) ? result.configOptions : [];
        const modelOption = options.find((option) => option && typeof option === "object" && option.id === "model");
        const current = typeof modelOption?.currentValue === "string" ? modelOption.currentValue : void 0;
        if (Array.isArray(modelOption?.options)) {
          for (const entry of modelOption.options) {
            const record = entry && typeof entry === "object" ? entry : null;
            const id = typeof record?.value === "string" ? record.value : null;
            if (!id) continue;
            const name = typeof record?.name === "string" && record.name ? record.name : id;
            models.push({ id, name, ...current === id ? { current: true } : {} });
          }
        }
        if (typeof result.sessionId === "string") {
          send({ jsonrpc: "2.0", id: 3, method: "session/close", params: { sessionId: result.sessionId } });
        }
        setTimeout(() => finish(models), 250);
        return;
      }
    });
    child.on("error", () => finish(null));
    child.stdin?.on("error", () => finish(null));
    child.on("close", () => finish(models.length > 0 ? models : null));
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: 1, clientCapabilities: {} } });
  });
}

// src/cli/lib/server.ts
init_workflows_store();

// src/cli/lib/daemon-auth.ts
import { randomBytes as randomBytes2, timingSafeEqual } from "crypto";
var TOKEN_HEADER = "X-Kandown-Token";
var TOKEN_QUERY = "token";
function generateToken() {
  return randomBytes2(32).toString("hex");
}
function extractToken(req, url) {
  const headerValue = req.headers[TOKEN_HEADER.toLowerCase()];
  const fromHeader = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (typeof fromHeader === "string" && fromHeader.length > 0) return fromHeader;
  const fromQuery = url?.searchParams.get(TOKEN_QUERY);
  return typeof fromQuery === "string" && fromQuery.length > 0 ? fromQuery : null;
}
function verifyToken(expected, candidate) {
  const expectedBuffer = Buffer.from(expected, "utf8");
  const candidateBuffer = Buffer.from(candidate, "utf8");
  if (expectedBuffer.length !== candidateBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, candidateBuffer);
}
function selfOrigin(port) {
  return `http://127.0.0.1:${port}`;
}

// src/cli/lib/server.ts
var START_PORT_RANGE = 2050;
var END_PORT_RANGE = 2099;
var UNSAFE_PORTS = /* @__PURE__ */ new Set([2049, 4045, 6e3, 6665, 6666, 6667, 6668, 6669, 6697]);
var CHAT_AFFORDANCES_PROMPT = [
  "## Kandown agent charter",
  "",
  "Your role here is managing this project's task board: reading, creating, editing and moving TASK MARKDOWN FILES (tasks/*.md) and writing clear task content. This is not a coding session: do not write or refactor application code unless the user explicitly asks.",
  "Your replies render as Markdown in the kandown chat sidebar: be structured and airy (short paragraphs, headings, lists, no walls of text).",
  "",
  "Affordances: reference a task inline as [[t123]] (a bare t123 works too) and it renders as a clickable chip. To point the user at a task, end your reply with the directive on its own line: [show: t123], optionally with a tight anchor: [show: t123]#description, #subtasks or #report (the app opens that task and scrolls to the section when your turn completes). When the user @mentions a task, read that task file integrally before answering.",
  "",
  "When you ask the user a question that has clear options, end your reply with an options block instead of a plain list, one choice per line; the chat renders it as clickable choice cards:",
  "```options",
  "First option",
  "Second option",
  "Third option",
  "```",
  "",
  `To propose a board action on your own initiative, write it on its own line as PROPOSE: move t271 to Done. The chat renders an Accept/Dismiss card; Accept sends "Approved: <your line>" as the user's reply.`
].join("\n");
var MAX_MENTIONED_TASKS = 5;
function buildMentionSections(kandownDir, mentionedTaskIds) {
  if (!Array.isArray(mentionedTaskIds)) return "";
  const ids = [];
  for (const value of mentionedTaskIds) {
    if (typeof value !== "string") continue;
    const id = value.trim();
    if (!id || ids.includes(id)) continue;
    ids.push(id);
    if (ids.length >= MAX_MENTIONED_TASKS) break;
  }
  let sections = "";
  for (const id of ids) {
    const taskPath = findTaskPath(kandownDir, id);
    if (!taskPath) continue;
    try {
      const content = readFileSync35(taskPath, "utf8");
      const title2 = parseTaskFile(content).frontmatter.title || `Task ${id}`;
      sections += `## Task ${id}: ${title2}

${content}

`;
    } catch {
    }
  }
  return sections;
}
var sseClients = [];
var nextClientId = 1;
var activeToken = null;
function setActiveToken(token) {
  activeToken = token;
}
function corsHeaders(port) {
  return {
    "Access-Control-Allow-Origin": selfOrigin(port),
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    // 📖 X-Kandown-Base-Hash carries the optimistic-concurrency digest of the
    // content a client loaded before editing (see the PUT /api/tasks route).
    "Access-Control-Allow-Headers": "Content-Type, X-Kandown-Token, X-Kandown-Base-Hash"
  };
}
function authenticateHttp(req, url, res) {
  if (activeToken === null) return true;
  const candidate = extractToken(req, url);
  if (candidate === null || !verifyToken(activeToken, candidate)) {
    res.writeHead(401, {
      "Content-Type": "application/json",
      ...corsHeaders(localPort(res))
    });
    res.end(JSON.stringify({ error: "Token missing or invalid" }));
    return false;
  }
  return true;
}
var extensionHost = null;
var extensionHostDir = null;
async function getExtensionHost(kandownDir) {
  if (!extensionHost || extensionHostDir !== kandownDir) {
    extensionHost = await loadExtensionHost(kandownDir);
    extensionHostDir = kandownDir;
  }
  return extensionHost;
}
function broadcastSseEvent(data) {
  const payload = `data: ${JSON.stringify(data)}

`;
  sseClients.forEach((c2) => c2.res.write(payload));
}
var agentEditRuntime = null;
var agentEditRuntimeDir = null;
function getAgentEditRuntime(kandownDir) {
  if (agentEditRuntime && agentEditRuntimeDir === kandownDir) return agentEditRuntime;
  agentEditRuntime?.watcher.stop();
  agentEditRuntime?.tracker.dispose();
  const tracker = createSessionEditTracker(
    getProjectRoot(kandownDir),
    getTasksDir(kandownDir),
    broadcastSseEvent
  );
  const watcher = createWatcher();
  watcher.setOnTaskContentChange((absolutePath, before, after) => {
    tracker.recordChange(absolutePath, before, after);
  });
  watcher.start(kandownDir);
  agentEditRuntime = { tracker, watcher };
  agentEditRuntimeDir = kandownDir;
  return agentEditRuntime;
}
var permissionQueue = createPermissionQueue();
var autopilotOrchestrator = null;
var autopilotOrchestratorDir = null;
function getAutopilotOrchestrator(kandownDir) {
  if (autopilotOrchestrator && autopilotOrchestratorDir === kandownDir) return autopilotOrchestrator;
  autopilotOrchestrator?.dispose();
  autopilotOrchestrator = createOrchestrator(
    getProjectRoot(kandownDir),
    kandownDir,
    { broadcast: broadcastSseEvent }
  );
  autopilotOrchestratorDir = kandownDir;
  return autopilotOrchestrator;
}
var gitWorkTreeCache = /* @__PURE__ */ new Map();
var execFileAsync2 = promisify3(execFile3);
async function isGitWorkTree(projectRoot) {
  const cached2 = gitWorkTreeCache.get(projectRoot);
  if (cached2 !== void 0) return cached2;
  let inside = existsSync35(join43(projectRoot, ".git"));
  if (!inside) {
    try {
      const { stdout } = await execFileAsync2("git", ["rev-parse", "--is-inside-work-tree"], {
        cwd: projectRoot,
        timeout: 2e3
      });
      inside = stdout.trim() === "true";
    } catch {
      inside = false;
    }
  }
  gitWorkTreeCache.set(projectRoot, inside);
  return inside;
}
function localPort(res) {
  const socket = res.socket;
  return socket && typeof socket.localPort === "number" ? socket.localPort : 0;
}
function handleCors(res) {
  res.writeHead(204, corsHeaders(localPort(res)));
  res.end();
}
function writeJson2(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    ...corsHeaders(localPort(res))
  });
  res.end(JSON.stringify(data));
}
function writeText(res, status, text) {
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    ...corsHeaders(localPort(res))
  });
  res.end(text);
}
function readRequestBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => resolveBody(body));
    req.on("error", rejectBody);
  });
}
function syncProjectKandownHtml(kandownDir) {
  try {
    const projectHtml = join43(kandownDir, "kandown.html");
    const distHtml = join43(PKG_ROOT, "dist", "index.html");
    if (!existsSync35(distHtml)) return false;
    if (!existsSync35(projectHtml)) {
      copyFileSync3(distHtml, projectHtml);
      return true;
    }
    const currentContent = readFileSync35(projectHtml, "utf8");
    const newContent = readFileSync35(distHtml, "utf8");
    if (currentContent !== newContent) {
      atomicWriteFileSync(projectHtml, newContent);
      return true;
    }
  } catch {
  }
  return false;
}
function readDaemonPort(kandownDir) {
  try {
    const raw = JSON.parse(readFileSync35(join43(kandownDir, "daemon.json"), "utf8"));
    return typeof raw.port === "number" && Number.isInteger(raw.port) ? raw.port : null;
  } catch {
    return null;
  }
}
function restartDaemonAfterUpdateResponse(res, kandownDir) {
  const cliPath = process.argv[1];
  if (!cliPath) return;
  const args = ["--no-update-check", "daemon", "run", "--path", kandownDir];
  const port = readDaemonPort(kandownDir);
  if (port !== null) args.push("--port", String(port));
  const launcher = `
const { spawn } = require('node:child_process');
const [nodeBin, cliPath, ...cliArgs] = process.argv.slice(1);
setTimeout(() => {
  const child = spawn(nodeBin, [cliPath, ...cliArgs], {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, KANDOWN_DAEMON: '1' },
  });
  child.unref();
}, 350);
`;
  res.on("finish", () => {
    const child = spawn11(process.execPath, ["-e", launcher, process.execPath, cliPath, ...args], {
      detached: true,
      stdio: "ignore",
      env: { ...process.env, KANDOWN_DAEMON: "1" }
    });
    child.unref();
    setTimeout(() => process.exit(0), 50).unref();
  });
}
async function handleApi(req, res, url, kandownDir) {
  const path = url.pathname;
  const method = req.method || "GET";
  if (path === "/api/daemon" && method === "GET") {
    return writeJson2(res, 200, {
      ok: true,
      pid: process.pid,
      kandownDir,
      version: getCurrentVersion(),
      startedAt: (/* @__PURE__ */ new Date()).toISOString(),
      agentHook: process.env.KANDOWN_AGENT_HOOK_URL ? { enabled: true, label: process.env.KANDOWN_AGENT_HOOK_LABEL || "Send to Agent" } : null
    });
  }
  if (!authenticateHttp(req, url, res)) return;
  if (path === "/api/version" && method === "GET") {
    return writeJson2(res, 200, {
      version: getCurrentVersion()
    });
  }
  if (path === "/api/git" && method === "GET") {
    const projectRoot = getProjectRoot(kandownDir);
    const inside = await isGitWorkTree(projectRoot);
    if (!inside) return writeJson2(res, 200, { branch: null, worktree: false });
    let branch = null;
    let worktree = false;
    try {
      const { stdout } = await execFileAsync2("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
        cwd: projectRoot,
        timeout: 2e3
      });
      const trimmed = stdout.trim();
      branch = trimmed.length > 0 ? trimmed : null;
    } catch {
      branch = null;
    }
    try {
      worktree = statSync13(join43(projectRoot, ".git")).isFile();
    } catch {
      worktree = false;
    }
    return writeJson2(res, 200, { branch, worktree });
  }
  if (path === "/api/update/check" && method === "GET") {
    const current = getCurrentVersion();
    const latest = await new Promise((resolve18) => {
      const child = spawn11("npm", ["view", "kandown", "version"], {
        timeout: 4e3,
        stdio: ["pipe", "pipe", "pipe"],
        env: { ...process.env },
        detached: false
      });
      let stdout = "";
      child.stdout.on("data", (d) => {
        stdout += d;
      });
      child.stderr.on("data", () => {
      });
      child.on("error", () => resolve18(null));
      child.on("close", (code) => {
        if (code !== 0) return resolve18(null);
        resolve18(stdout.trim().replace(/^"|"$/g, "") || null);
      });
    });
    const installed = getInstalledVersion() ?? current;
    const updateAvailable = latest ? semverGt(latest, installed) > 0 : false;
    const restartRequired = semverGt(installed, current) > 0;
    return writeJson2(res, 200, {
      current: installed,
      running: current,
      latest: latest || installed,
      updateAvailable,
      restartRequired
    });
  }
  if (path === "/api/update/apply" && method === "POST") {
    const current = getCurrentVersion();
    const latest = await new Promise((resolve18) => {
      const child = spawn11("npm", ["view", "kandown", "version"], {
        timeout: 4e3,
        stdio: ["pipe", "pipe", "pipe"],
        env: { ...process.env },
        detached: false
      });
      let stdout = "";
      child.stdout.on("data", (d) => {
        stdout += d;
      });
      child.on("error", () => resolve18(null));
      child.on("close", (code) => resolve18(code === 0 ? stdout.trim() : null));
    });
    const targetVersion = latest || current;
    const ok = await performGlobalPackageUpdate(`kandown@${targetVersion}`);
    syncProjectKandownHtml(kandownDir);
    if (ok) {
      restartDaemonAfterUpdateResponse(res, kandownDir);
      writeJson2(res, 200, { ok: true, version: targetVersion, message: "Update installed successfully; daemon is restarting" });
      broadcastSseEvent({ type: "update", version: targetVersion });
    } else {
      writeJson2(res, 500, { ok: false, message: "Global package installation failed" });
    }
    return;
  }
  if (path === "/api/events" && method === "GET") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
      ...corsHeaders(localPort(res))
    });
    res.write("retry: 2000\n\n");
    const id = nextClientId++;
    sseClients.push({ id, res });
    req.on("close", () => {
      sseClients = sseClients.filter((c2) => c2.id !== id);
    });
    return;
  }
  if (path === "/api/board") {
    if (method === "GET") {
      const tasksDir = getTasksDir(kandownDir);
      const boardPath = join43(tasksDir, "board.md");
      const text = existsSync35(boardPath) ? readFileSync35(boardPath, "utf8") : "";
      return writeText(res, 200, text);
    }
    if (method === "PUT") {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        const tasksDir = getTasksDir(kandownDir);
        if (!existsSync35(tasksDir)) mkdirSync21(tasksDir, { recursive: true });
        atomicWriteFileSync(join43(tasksDir, "board.md"), body);
        broadcastSseEvent({ type: "board" });
        writeJson2(res, 200, { ok: true });
      });
      return;
    }
  }
  if (path === "/api/config") {
    if (method === "GET") {
      return writeJson2(res, 200, loadConfig(kandownDir));
    }
    if (method === "PUT") {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        try {
          const parsed = JSON.parse(body);
          saveConfig(kandownDir, parsed);
          if (extensionHostDir === kandownDir) {
            extensionHost = null;
            extensionHostDir = null;
          }
          broadcastSseEvent({ type: "config" });
          writeJson2(res, 200, { ok: true });
        } catch (error) {
          writeJson2(res, 400, { error: error instanceof Error ? error.message : String(error) });
        }
      });
      return;
    }
  }
  if (path === "/api/ki/limit" && method === "GET") {
    try {
      return writeJson2(res, 200, { eur: loadKiSettings(kandownDir).eurLimit });
    } catch (error) {
      return writeJson2(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (path === "/api/instructions") {
    const instructionsPath = join43(kandownDir, "kandown_work.md");
    if (method === "GET") return writeText(res, 200, existsSync35(instructionsPath) ? readFileSync35(instructionsPath, "utf8") : "");
    if (method === "PUT") {
      try {
        atomicWriteFileSync(instructionsPath, await readRequestBody(req));
        broadcastSseEvent({ type: "instructions" });
        return writeJson2(res, 200, { ok: true });
      } catch (error) {
        return writeJson2(res, 500, { error: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  if (path === "/api/skills" && method === "GET") {
    const config = loadConfig(kandownDir);
    const active = new Set(config.workflow.skills);
    const roles = new Set(Object.values(config.board.columnMeta).map((meta2) => meta2.role));
    const skills = listWorkflowSkills(kandownDir).map((skill) => {
      const missingRole = skill.requiredRoles?.find((role) => !roles.has(role));
      const wrongWorkflow = skill.compatibleWorkflows?.length && !skill.compatibleWorkflows.includes(config.workflow.active);
      const reason = !skill.valid ? skill.errors.join("; ") : wrongWorkflow ? `Compatible with: ${skill.compatibleWorkflows?.join(", ")}` : missingRole ? `Requires column role: ${missingRole}` : void 0;
      return { ...skill, active: active.has(skill.id), compatible: !reason, ...reason ? { compatibilityReason: reason } : {} };
    });
    return writeJson2(res, 200, { skills });
  }
  if (path === "/api/workflows" && method === "GET") {
    try {
      const config = loadConfig(kandownDir);
      const selected = loadWorkflowById(kandownDir, config.workflow.active);
      const compiled = compileProjectKandownWork(kandownDir);
      return writeJson2(res, 200, {
        workflows: listWorkflowPackages(kandownDir),
        selected,
        preview: compiled.markdown,
        stats: compiled.stats,
        diagnostics: compiled.diagnostics,
        boardPresetPreview: selected.boardPreset ? previewBoardPreset(kandownDir, selected.manifest.id) : null
      });
    } catch (error) {
      return writeJson2(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (path === "/api/workflows/registry" && method === "GET") {
    return writeJson2(res, 200, await fetchWorkflowRegistry());
  }
  if (path === "/api/workflows/install" && method === "POST") {
    try {
      const body = JSON.parse(await readRequestBody(req));
      if (!body.entry) return writeJson2(res, 400, { ok: false, error: "Registry entry is required." });
      const result = await installStoreWorkflow(kandownDir, body.entry);
      broadcastSseEvent({ type: "workflows" });
      return writeJson2(res, result.ok ? 200 : 400, result);
    } catch (error) {
      return writeJson2(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (path === "/api/workflows/update" && method === "POST") {
    try {
      const body = JSON.parse(await readRequestBody(req));
      if (!body.entry) return writeJson2(res, 400, { ok: false, error: "Registry entry is required." });
      if (body.confirm !== true) return writeJson2(res, 200, { ok: true, preview: await previewWorkflowUpdate(kandownDir, body.entry) });
      const result = await applyWorkflowUpdate(kandownDir, body.entry, true);
      broadcastSseEvent({ type: "workflows" });
      return writeJson2(res, result.ok ? 200 : 400, result);
    } catch (error) {
      return writeJson2(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (path.startsWith("/api/workflows/") && method === "POST") {
    const action = path.slice("/api/workflows/".length);
    let body = {};
    try {
      body = JSON.parse(await readRequestBody(req));
    } catch (error) {
      return writeJson2(res, 400, { error: `Invalid JSON: ${error instanceof Error ? error.message : String(error)}` });
    }
    if (typeof body.id !== "string") return writeJson2(res, 400, { error: "Workflow id is required." });
    try {
      if (action === "use") {
        const workflow = loadWorkflowById(kandownDir, body.id);
        const missing = missingWorkflowRoles(kandownDir, workflow);
        if (missing.length > 0) return writeJson2(res, 409, { error: `Missing required column roles: ${missing.join(", ")}.`, missing, boardPresetPreview: workflow.boardPreset ? previewBoardPreset(kandownDir, body.id) : null });
        const config = loadConfig(kandownDir);
        config.workflow.active = workflow.manifest.id;
        saveConfig(kandownDir, config);
        broadcastSseEvent({ type: "config" });
        return writeJson2(res, 200, { ok: true });
      }
      if (action === "fork") {
        const workflow = forkWorkflow(kandownDir, body.id);
        broadcastSseEvent({ type: "workflows" });
        return writeJson2(res, 200, { ok: true, workflow });
      }
      if (action === "edit") {
        if (typeof body.path !== "string" || typeof body.content !== "string") return writeJson2(res, 400, { error: "path and content are required." });
        const workflow = updateLocalWorkflowFile(kandownDir, body.id, body.path, body.content);
        broadcastSseEvent({ type: "workflows" });
        return writeJson2(res, 200, { ok: true, workflow });
      }
      if (action === "apply-preset") {
        const preview = previewBoardPreset(kandownDir, body.id);
        if (body.confirm !== true) return writeJson2(res, 409, { error: "Explicit confirmation is required.", preview });
        const applied = applyBoardPreset(kandownDir, body.id);
        broadcastSseEvent({ type: "config" });
        broadcastSseEvent({ type: "board" });
        return writeJson2(res, 200, { ok: true, preview: applied });
      }
      return writeJson2(res, 404, { error: "Unknown workflow action." });
    } catch (error) {
      return writeJson2(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (path === "/api/tasks" && method === "GET") {
    return writeJson2(res, 200, listTaskIds(kandownDir));
  }
  if (path === "/api/agents" && method === "GET") {
    return writeJson2(res, 200, detectCatalogJSON(kandownDir));
  }
  if (path === "/api/agent/harnesses" && method === "GET") {
    return writeJson2(res, 200, detectHarnessesJSON());
  }
  if (path === "/api/agent/runners" && method === "GET") {
    return writeJson2(res, 200, { runners: getRunnerRegistry(kandownDir).describe() });
  }
  if (path === "/api/agent/runs" && method === "GET") {
    return writeJson2(res, 200, { runs: await getRunnerRegistry(kandownDir).runs() });
  }
  if (path === "/api/agent/runs" && method === "POST") {
    let body;
    try {
      body = JSON.parse(await readRequestBody(req));
    } catch (error) {
      return writeJson2(res, 400, { error: `Invalid JSON: ${error instanceof Error ? error.message : String(error)}` });
    }
    if (typeof body.taskId !== "string" || !body.taskId.trim()) {
      return writeJson2(res, 400, { error: "taskId is required" });
    }
    if (typeof body.agentId !== "string" || !body.agentId.trim()) {
      return writeJson2(res, 400, { error: "agentId is required" });
    }
    const runnerId = typeof body.runner === "string" && body.runner.trim() ? body.runner.trim() : "default";
    const runner = getRunnerRegistry(kandownDir).get(runnerId);
    if (!runner) return writeJson2(res, 400, { error: `Unknown runner: ${runnerId}` });
    try {
      const run2 = await runner.start({ taskId: body.taskId.trim(), agentId: body.agentId.trim() });
      return writeJson2(res, 200, { run: run2 });
    } catch (error) {
      return writeJson2(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (path === "/api/agent/runs/output" && method === "GET") {
    const runnerId = url.searchParams.get("runner") ?? "default";
    const runId = url.searchParams.get("runId") ?? "";
    const lines = Math.min(Math.max(Number.parseInt(url.searchParams.get("lines") ?? "400", 10) || 400, 1), 2e3);
    const runner = getRunnerRegistry(kandownDir).get(runnerId);
    if (!runner) return writeJson2(res, 400, { error: `Unknown runner: ${runnerId}` });
    if (!runId) return writeJson2(res, 400, { error: "runId is required" });
    try {
      return writeJson2(res, 200, { output: await runner.read(runId, lines) });
    } catch (error) {
      return writeJson2(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (path === "/api/agent/runs/stop" && method === "POST") {
    let body;
    try {
      body = JSON.parse(await readRequestBody(req));
    } catch (error) {
      return writeJson2(res, 400, { error: `Invalid JSON: ${error instanceof Error ? error.message : String(error)}` });
    }
    const runnerId = typeof body.runner === "string" && body.runner.trim() ? body.runner.trim() : "default";
    if (typeof body.runId !== "string" || !body.runId.trim()) {
      return writeJson2(res, 400, { error: "runId is required" });
    }
    const runner = getRunnerRegistry(kandownDir).get(runnerId);
    if (!runner) return writeJson2(res, 400, { error: `Unknown runner: ${runnerId}` });
    try {
      await runner.stop(body.runId.trim());
      return writeJson2(res, 200, { ok: true });
    } catch (error) {
      return writeJson2(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (path === "/api/agent/models" && method === "GET") {
    const harnessId = url.searchParams.get("harness") ?? "";
    return writeJson2(res, 200, await listHarnessModels(harnessId));
  }
  if (path === "/api/agent/sessions" && method === "GET") {
    return writeJson2(res, 200, { sessions: listAgentSessions() });
  }
  if (path === "/api/agent/sessions" && method === "POST") {
    let body;
    try {
      body = JSON.parse(await readRequestBody(req));
    } catch (error) {
      return writeJson2(res, 400, { error: `Invalid JSON: ${error instanceof Error ? error.message : String(error)}` });
    }
    if (typeof body.harnessId !== "string" || !body.harnessId.trim()) {
      return writeJson2(res, 400, { error: "harnessId is required" });
    }
    let model;
    if (typeof body.model === "string" && body.model.trim()) {
      model = body.model.trim();
      if (model.length > 80 || !/^[A-Za-z0-9._:\/-]+$/.test(model)) {
        return writeJson2(res, 400, { error: "Invalid model: use at most 80 characters of letters, digits, dot, underscore, colon, slash or dash" });
      }
    }
    const taskId = typeof body.taskId === "string" && body.taskId.trim() ? body.taskId.trim() : void 0;
    const skillId = typeof body.skillId === "string" && body.skillId.trim() ? body.skillId.trim() : void 0;
    let compiled;
    try {
      compiled = compileProjectKandownWork(kandownDir, taskId);
    } catch {
      return writeJson2(res, 404, { error: `Task not found: ${taskId}` });
    }
    const config = loadConfig(kandownDir);
    let prompt = compiled.markdown;
    let skillAutoApply = false;
    if (skillId) {
      const skill = findSessionSkill(kandownDir, skillId, config.workflow.skills);
      if (!skill) return writeJson2(res, 400, { error: `Unknown or inactive skill: ${skillId}` });
      prompt = buildSkillSessionPrompt(prompt, skill);
      skillAutoApply = skill.chat?.autoApply === true;
    }
    const message = typeof body.message === "string" && body.message.trim() ? body.message.trim() : void 0;
    prompt = `${prompt}

${CHAT_AFFORDANCES_PROMPT}`;
    const mentionSections = buildMentionSections(kandownDir, body.mentionedTaskIds);
    if (mentionSections) prompt = `${prompt}

${mentionSections.trimEnd()}`;
    if (message) prompt = `${prompt}

---

${message}`;
    const permissionMode = body.permissionMode === "accept-edits" || body.permissionMode === "yolo" ? body.permissionMode : config.agent.permissionMode;
    const projectRoot = getProjectRoot(kandownDir);
    try {
      const session = createAgentSession({
        harnessId: body.harnessId.trim(),
        projectRoot,
        prompt,
        permissionMode,
        ...skillAutoApply ? { skillAutoApply: true } : {},
        ...typeof body.resumeSessionId === "string" && body.resumeSessionId ? { resumeSessionId: body.resumeSessionId } : {},
        ...model ? { model } : {}
      });
      const titleOverride = typeof body.title === "string" && body.title.trim() ? body.title.trim() : void 0;
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const indexEntry = {
        id: session.id,
        harnessId: session.harnessId,
        title: titleOverride ?? indexEntryForPrompt(message ?? compiled.markdown),
        ...taskId ? { taskId } : {},
        // 📖 t337 round 5: keep the user's opening prompt (capped) so a
        // harness that dies before registering never eats the typed text.
        ...message ? { promptPreview: message.slice(0, 400) } : {},
        createdAt: now,
        updatedAt: now
      };
      upsertSessionIndexEntry(projectRoot, indexEntry);
      const editRuntime = getAgentEditRuntime(kandownDir);
      editRuntime.tracker.attachSession(session.id, session.harnessId);
      setAgentPermissionHandler(session.id, (request) => {
        const stored = permissionQueue.push({
          sessionId: session.id,
          title: request.title,
          kind: request.kind,
          respond: (answer) => {
            const line = buildPermissionResponse(
              { requestId: request.requestId, options: request.options },
              answer === "allow"
            );
            deliverRawLine(session.id, line);
          }
        });
        broadcastSseEvent({
          type: "agent_permission",
          sessionId: session.id,
          permissionId: stored.permissionId,
          title: stored.title,
          kind: stored.kind,
          at: (/* @__PURE__ */ new Date()).toISOString()
        });
      });
      let unsubscribeIndex = null;
      let sawStopped = false;
      unsubscribeIndex = subscribeAgentSession(session.id, (event) => {
        if (event.type === "session_started" && event.harnessSessionId) {
          patchSessionIndexEntry(projectRoot, session.id, { harnessSessionId: event.harnessSessionId });
        } else if (event.type === "stopped" && !sawStopped) {
          sawStopped = true;
          patchSessionIndexEntry(projectRoot, session.id, { updatedAt: (/* @__PURE__ */ new Date()).toISOString() });
          editRuntime.tracker.detachSession(session.id);
          permissionQueue.clearSession(session.id);
          setAgentPermissionHandler(session.id, null);
          unsubscribeIndex?.();
        }
      });
      const responseBody = { session };
      if (!await isGitWorkTree(projectRoot)) responseBody.gitWarning = "not-a-git-repo";
      return writeJson2(res, 201, responseBody);
    } catch (error) {
      return writeJson2(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (path === "/api/agent/sessions-index" && method === "GET") {
    return writeJson2(res, 200, { sessions: listSessionIndexEntries(getProjectRoot(kandownDir)) });
  }
  if (path.startsWith("/api/agent/sessions-index/") && method === "DELETE") {
    let entryId;
    try {
      entryId = decodeURIComponent(path.slice("/api/agent/sessions-index/".length).split("?")[0] ?? "");
    } catch {
      return writeJson2(res, 400, { error: "Invalid session id" });
    }
    const projectRoot = getProjectRoot(kandownDir);
    const known = listSessionIndexEntries(projectRoot).some((entry) => entry.id === entryId);
    if (!known) return writeJson2(res, 404, { error: "Session not found" });
    forgetSessionIndexEntry(projectRoot, entryId);
    return writeJson2(res, 200, { ok: true });
  }
  if (path === "/api/agent/autopilot" && method === "GET") {
    return writeJson2(res, 200, getAutopilotOrchestrator(kandownDir).snapshot());
  }
  if (path === "/api/agent/autopilot/start" && method === "POST") {
    let body = {};
    try {
      body = JSON.parse(await readRequestBody(req));
    } catch {
    }
    const override = typeof body.harnessId === "string" && body.harnessId.trim() ? body.harnessId.trim() : void 0;
    try {
      return writeJson2(res, 200, getAutopilotOrchestrator(kandownDir).start(override));
    } catch (error) {
      return writeJson2(res, 400, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (path === "/api/agent/autopilot/stop" && method === "POST") {
    return writeJson2(res, 200, getAutopilotOrchestrator(kandownDir).stop());
  }
  if (path === "/api/agent/active-edits" && method === "GET") {
    const edits = agentEditRuntime && agentEditRuntimeDir === kandownDir ? agentEditRuntime.tracker.pendingPairs() : [];
    return writeJson2(res, 200, { edits });
  }
  if (path === "/api/agent/ki-live" && method === "GET") {
    try {
      return writeJson2(res, 200, readKiLive(kandownDir));
    } catch (error) {
      return writeJson2(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  }
  const pendingMatch = path.match(/^\/api\/agent\/sessions\/([^/]+)\/pending$/);
  if (pendingMatch && method === "GET") {
    const sessionId = decodeURIComponent(pendingMatch[1]);
    if (!getAgentSession(sessionId)) return writeJson2(res, 404, { error: "Session not found" });
    return writeJson2(res, 200, { permissions: permissionQueue.listPending(sessionId) });
  }
  const resolveMatch = path.match(/^\/api\/agent\/sessions\/([^/]+)\/permissions\/([^/]+)\/resolve$/);
  if (resolveMatch && method === "POST") {
    const sessionId = decodeURIComponent(resolveMatch[1]);
    const permissionId = decodeURIComponent(resolveMatch[2]);
    if (!getAgentSession(sessionId)) return writeJson2(res, 404, { error: "Session not found" });
    let body = {};
    try {
      body = JSON.parse(await readRequestBody(req));
    } catch {
    }
    const resolved = permissionQueue.resolve(sessionId, permissionId, body.approve === true);
    return resolved ? writeJson2(res, 200, { ok: true }) : writeJson2(res, 404, { error: "Permission not found" });
  }
  const agentSessionMatch = path.match(/^\/api\/agent\/sessions\/([^/]+)(\/events|\/stop|\/send)?$/);
  if (agentSessionMatch) {
    const sessionId = decodeURIComponent(agentSessionMatch[1]);
    const sub = agentSessionMatch[2];
    if (!sub && method === "GET") {
      const session = listAgentSessions().find((entry) => entry.id === sessionId);
      return session ? writeJson2(res, 200, { session }) : writeJson2(res, 404, { error: "Session not found" });
    }
    if (sub === "/events" && method === "GET") {
      const unsubscribe = subscribeAgentSession(sessionId, (event) => {
        res.write(`data: ${JSON.stringify(event)}

`);
      });
      if (!unsubscribe) return writeJson2(res, 404, { error: "Session not found" });
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
        ...corsHeaders(localPort(res))
      });
      res.write("retry: 2000\n\n");
      req.on("close", unsubscribe);
      return;
    }
    if (sub === "/stop" && method === "POST") {
      const stopped = stopAgentSession(sessionId);
      if (stopped) patchSessionIndexEntry(getProjectRoot(kandownDir), sessionId, { updatedAt: (/* @__PURE__ */ new Date()).toISOString() });
      return stopped ? writeJson2(res, 200, { ok: true }) : writeJson2(res, 404, { error: "Session not found" });
    }
    if (sub === "/send" && method === "POST") {
      let body;
      try {
        body = JSON.parse(await readRequestBody(req));
      } catch (error) {
        return writeJson2(res, 400, { error: `Invalid JSON: ${error instanceof Error ? error.message : String(error)}` });
      }
      if (typeof body.message !== "string" || !body.message.trim()) {
        return writeJson2(res, 400, { error: "message is required" });
      }
      const deliveryMode = body.deliveryMode === "steer" || body.deliveryMode === "queue" ? body.deliveryMode : void 0;
      const mentionSections = buildMentionSections(kandownDir, body.mentionedTaskIds);
      const delivered = mentionSections ? `${mentionSections}## User message

${body.message}` : body.message;
      const result = sendToSession(sessionId, delivered, deliveryMode);
      return result.ok ? writeJson2(res, 200, { ok: true }) : writeJson2(res, 400, { ok: false, error: result.error ?? "Send failed" });
    }
  }
  if (path === "/api/extensions" && method === "GET") {
    const host = await getExtensionHost(kandownDir);
    const badges = await host.renderBadges();
    return writeJson2(res, 200, { extensions: host.installedSummary(), badges });
  }
  if (path === "/api/extensions/reload" && method === "POST") {
    extensionHost = null;
    extensionHostDir = null;
    await getExtensionHost(kandownDir);
    broadcastSseEvent({ type: "extensions" });
    return writeJson2(res, 200, { ok: true });
  }
  if (path.startsWith("/api/extensions/")) {
    const parts = path.slice("/api/extensions/".length).split("/").filter(Boolean);
    let id;
    try {
      id = decodeURIComponent(parts[0] ?? "");
    } catch {
      return writeJson2(res, 400, { error: "Invalid extension id" });
    }
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(id)) return writeJson2(res, 400, { error: "Invalid extension id" });
    const host = await getExtensionHost(kandownDir);
    if (parts.length === 2 && parts[1] === "enable" && method === "POST") {
      const ok = await host.enable(id);
      broadcastSseEvent({ type: "extensions" });
      return writeJson2(res, 200, { ok, summary: host.installedSummary() });
    }
    if (parts.length === 2 && parts[1] === "disable" && method === "POST") {
      const ok = host.disable(id);
      broadcastSseEvent({ type: "extensions" });
      return writeJson2(res, 200, { ok });
    }
    if (parts.length === 2 && parts[1] === "health" && method === "POST") {
      let body;
      try {
        body = JSON.parse(await readRequestBody(req));
      } catch (error) {
        return writeJson2(res, 400, { error: `Invalid JSON: ${error instanceof Error ? error.message : String(error)}` });
      }
      if (body.outcome !== "success" && body.outcome !== "failure") {
        return writeJson2(res, 400, { error: "outcome must be success or failure" });
      }
      const ext = body.outcome === "success" ? host.reportSuccess(id) : host.reportFailure(id, typeof body.message === "string" ? body.message : "web panel failed");
      if (!ext) return writeJson2(res, 404, { error: "Extension not found" });
      if (ext.health === "quarantined") broadcastSseEvent({ type: "extensions" });
      return writeJson2(res, 200, {
        health: ext.health,
        failures: ext.failures,
        error: ext.error
      });
    }
    if (parts.length >= 2 && parts[1] === "files" && method === "GET") {
      const ext = host.get(id);
      if (!ext) return writeText(res, 404, "Extension not found");
      const rel = parts.slice(2).join("/");
      if (!/^[a-zA-Z0-9._\/-]+$/.test(rel) || rel.includes("..")) return writeText(res, 400, "Bad path");
      const file = join43(ext.dir, rel);
      if (!existsSync35(file)) return writeText(res, 404, "File not found");
      return writeText(res, 200, readFileSync35(file, "utf8"));
    }
  }
  if (path === "/api/extensions/registry" && method === "GET") {
    const result = await fetchRegistry();
    return writeJson2(res, 200, result);
  }
  if (path === "/api/extensions/install" && method === "POST") {
    try {
      const body = JSON.parse(await readRequestBody(req));
      const projectDir = getProjectRoot(kandownDir);
      const result = await installExtension2(projectDir, { entry: body.entry, url: body.url });
      if (result.ok) await (await getExtensionHost(kandownDir)).loadAll();
      broadcastSseEvent({ type: "extensions" });
      return writeJson2(res, result.ok ? 200 : 400, result);
    } catch (e) {
      return writeJson2(res, 500, { ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  if (path === "/api/themes" && method === "GET") {
    const projectDir = getProjectRoot(kandownDir);
    const themes = listInstalledThemes(projectDir);
    return writeJson2(res, 200, { themes });
  }
  if (path === "/api/themes/registry" && method === "GET") {
    const result = await fetchRegistry2();
    return writeJson2(res, 200, result);
  }
  if (path === "/api/themes/install" && method === "POST") {
    try {
      const body = JSON.parse(await readRequestBody(req));
      const projectDir = getProjectRoot(kandownDir);
      const result = await installTheme(projectDir, { entry: body.entry, url: body.url });
      broadcastSseEvent({ type: "themes" });
      return writeJson2(res, result.ok ? 200 : 400, result);
    } catch (e) {
      return writeJson2(res, 500, { ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  if (path.startsWith("/api/themes/") && method === "DELETE") {
    const rawId = decodeURIComponent(path.slice("/api/themes/".length).split("?")[0] ?? "");
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(rawId)) return writeJson2(res, 400, { error: "Invalid theme id" });
    const { unlinkSync: unlinkSync10, existsSync: existsSync46 } = await import("fs");
    const { join: join54 } = await import("path");
    const file = join54(getProjectRoot(kandownDir), ".kandown", "themes", `${rawId}.json`);
    if (!existsSync46(file)) return writeJson2(res, 404, { error: "Theme not installed" });
    try {
      unlinkSync10(file);
      broadcastSseEvent({ type: "themes" });
      return writeJson2(res, 200, { ok: true, id: rawId });
    } catch (e) {
      return writeJson2(res, 500, { ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  if (path.startsWith("/api/tasks/") && path.endsWith("/field") && method === "POST") {
    const parts = path.slice("/api/tasks/".length).split("/").filter(Boolean);
    const taskId = decodeURIComponent(parts[0] ?? "");
    if (!/^[a-zA-Z0-9_-]+$/.test(taskId)) return writeText(res, 400, "Invalid task id");
    if (!findTaskPath(kandownDir, taskId)) return writeText(res, 404, "Task not found");
    let body;
    try {
      body = JSON.parse(await readRequestBody(req));
    } catch (error) {
      return writeJson2(res, 400, { error: `Invalid JSON: ${error instanceof Error ? error.message : String(error)}` });
    }
    if (typeof body.extId !== "string" || typeof body.key !== "string") {
      return writeJson2(res, 400, { error: "extId and key required" });
    }
    try {
      const host = await getExtensionHost(kandownDir);
      await host.setFieldValue(taskId, body.extId, body.key, body.value);
      const updated = readTask(kandownDir, taskId).frontmatter;
      broadcastSseEvent({ type: "task", id: taskId });
      return writeJson2(res, 200, {
        ok: true,
        plugins: updated.plugins && typeof updated.plugins === "object" ? updated.plugins : void 0
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const status = message.startsWith("permission denied") ? 403 : message.startsWith("extension is not enabled") ? 409 : 400;
      return writeJson2(res, status, { error: message });
    }
  }
  const projectRoute = path.match(/^\/api\/tasks\/([a-zA-Z0-9_-]+)\/projects$/);
  if (projectRoute && (method === "GET" || method === "POST")) {
    try {
      const projects = ticketProjects(kandownDir, projectRoute[1]);
      if (method === "GET") {
        return writeJson2(res, 200, { projects: projects.map(({ key, name, testBoard }) => ({ key, name, ...testBoard ? { testBoard } : {} })) });
      }
      let input;
      try {
        input = JSON.parse(await readRequestBody(req));
      } catch {
        return writeJson2(res, 400, { ok: false, error: "Invalid JSON" });
      }
      const project = projects.find((entry) => entry.key === input?.key);
      if (!project) return writeJson2(res, 404, { ok: false, error: "No project to open" });
      await openTicketProject(project);
      return writeJson2(res, 200, { ok: true });
    } catch (error) {
      return writeJson2(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  }
  const runRoute = path.match(/^\/api\/tasks\/([a-zA-Z0-9_-]+)\/run$/);
  if (runRoute && method === "GET") {
    try {
      return writeJson2(res, 200, { run: liveRun(kandownDir, runRoute[1]) });
    } catch (error) {
      return writeJson2(res, 500, { run: null, error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (path.startsWith("/api/tasks/") && path.endsWith("/agent") && method === "POST") {
    const taskId = decodeURIComponent(path.slice("/api/tasks/".length, -"/agent".length));
    if (!/^[a-zA-Z0-9_-]+$/.test(taskId)) return writeText(res, 400, "Invalid task id");
    const taskPath = findTaskPath(kandownDir, taskId);
    if (!taskPath) return writeText(res, 404, "Task not found");
    const hookUrl = process.env.KANDOWN_AGENT_HOOK_URL?.trim();
    if (!hookUrl) {
      return writeJson2(res, 400, { ok: false, error: "No agent hook is configured on this daemon (KANDOWN_AGENT_HOOK_URL is not set)." });
    }
    const content = readFileSync35(taskPath, "utf8");
    const parsed = parseTaskFile(content);
    const fm = parsed.frontmatter;
    const payload = {
      id: taskId,
      title: typeof fm.title === "string" ? fm.title : taskId,
      status: typeof fm.status === "string" ? fm.status : null,
      priority: typeof fm.priority === "string" ? fm.priority : null,
      assignee: typeof fm.assignee === "string" ? fm.assignee : null,
      content,
      kandownDir
    };
    try {
      const hookResponse = await fetch(hookUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(2e4)
      });
      const raw = await hookResponse.text();
      let forwarded = null;
      try {
        forwarded = raw === "" ? null : JSON.parse(raw);
      } catch {
        forwarded = raw;
      }
      if (!hookResponse.ok) {
        const message = forwarded !== null && typeof forwarded === "object" && "error" in forwarded ? String(forwarded.error) : raw.slice(0, 500);
        return writeJson2(res, 502, { ok: false, error: message || `Agent hook responded ${hookResponse.status}` });
      }
      return writeJson2(res, 200, typeof forwarded === "object" && forwarded !== null ? { ok: true, ...forwarded } : { ok: true, forwarded: raw });
    } catch (error) {
      return writeJson2(res, 502, { ok: false, error: `Agent hook unreachable: ${error instanceof Error ? error.message : String(error)}` });
    }
  }
  if (path === "/api/attachments" && method === "POST") {
    const name = url.searchParams.get("name") ?? "";
    if (!name.trim()) return writeJson2(res, 400, { ok: false, error: "name is required" });
    try {
      const stored = await storeAttachment(getTasksDir(kandownDir), name, req);
      return writeJson2(res, 200, { ok: true, path: stored });
    } catch (error) {
      return writeJson2(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (path === "/api/attachments/cleanup" && method === "POST") {
    let input;
    try {
      input = JSON.parse(await readRequestBody(req));
    } catch {
      return writeJson2(res, 400, { ok: false, error: "Invalid JSON" });
    }
    const paths = Array.isArray(input.paths) ? input.paths : [];
    const deleted = cleanupAttachments(getTasksDir(kandownDir), paths);
    return writeJson2(res, 200, { ok: true, deleted });
  }
  if (path === "/api/attachments/from-downloads" && method === "POST") {
    const file = latestDownload(process.env.KANDOWN_DOWNLOADS_DIR || void 0);
    if (!file) return writeJson2(res, 404, { ok: false, error: "No file in Downloads" });
    try {
      const stored = await storeAttachment(getTasksDir(kandownDir), basename17(file), createReadStream4(file));
      return writeJson2(res, 200, { ok: true, path: stored, source: basename17(file) });
    } catch (error) {
      return writeJson2(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  }
  if (path === "/api/attachments/open" && method === "POST") {
    let input;
    try {
      input = JSON.parse(await readRequestBody(req));
    } catch {
      return writeJson2(res, 400, { ok: false, error: "Invalid JSON" });
    }
    const file = typeof input.path === "string" ? attachmentFile(getTasksDir(kandownDir), input.path) : null;
    if (!file) return writeJson2(res, 404, { ok: false, error: "Attachment not found" });
    if (process.env.KANDOWN_NO_OPEN === "1") return writeJson2(res, 200, { ok: true, revealed: isRunnableFile(file), skipped: true });
    return writeJson2(res, 200, { ok: true, ...openAttachment(file) });
  }
  if (path.startsWith("/api/attachments/") && method === "GET") {
    let name;
    try {
      name = decodeURIComponent(path.slice("/api/attachments/".length));
    } catch {
      return writeText(res, 400, "Invalid name");
    }
    const file = attachmentFile(getTasksDir(kandownDir), attachmentPath(name));
    if (!file) return writeText(res, 404, "Attachment not found");
    res.writeHead(200, {
      "Content-Type": contentTypeFor(name),
      "Content-Length": statSync13(file).size,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(name)}`,
      // 📖 No scripts from attachments (HTML/SVG) with the board's rights.
      "Content-Security-Policy": "sandbox",
      "X-Content-Type-Options": "nosniff"
    });
    createReadStream4(file).pipe(res);
    return;
  }
  if (path.startsWith("/api/tasks/")) {
    const routeParts = path.slice("/api/tasks/".length).split("/").filter(Boolean);
    let taskId;
    try {
      taskId = decodeURIComponent(routeParts[0] ?? "");
    } catch {
      return writeText(res, 400, "Invalid task id");
    }
    if (!/^[a-zA-Z0-9_-]+$/.test(taskId)) return writeText(res, 400, "Invalid task id");
    const tasksDir = getTasksDir(kandownDir);
    const archiveDir = join43(tasksDir, "archive");
    const resolveIn = (directory) => {
      const match = resolveTaskFilename(taskId, listTaskFilenames(directory));
      return match ? join43(directory, match.filename) : null;
    };
    const activePath = resolveIn(tasksDir);
    const archivedPath = resolveIn(archiveDir);
    const action = routeParts[1];
    if (method === "POST" && action === "move") {
      if (routeParts.length !== 2) return writeText(res, 400, "Invalid task route");
      let input;
      try {
        input = JSON.parse(await readRequestBody(req));
      } catch (error) {
        return writeJson2(res, 400, {
          ok: false,
          kind: "invalid-target",
          reason: `Invalid JSON: ${error instanceof Error ? error.message : String(error)}`
        });
      }
      if (typeof input.to !== "string" || !input.to.trim()) {
        return writeJson2(res, 400, {
          ok: false,
          kind: "invalid-target",
          reason: "Move target is required"
        });
      }
      if (input.toIndex !== void 0 && (typeof input.toIndex !== "number" || !Number.isFinite(input.toIndex))) {
        return writeJson2(res, 400, {
          ok: false,
          kind: "invalid-target",
          reason: "Move target index must be a finite number"
        });
      }
      try {
        const host = await getExtensionHost(kandownDir);
        const result = await moveTaskWithGates(
          host,
          kandownDir,
          taskId,
          input.to.trim(),
          input.toIndex
        );
        const status = result.ok ? 200 : result.kind === "not-found" ? 404 : result.kind === "invalid-target" ? 400 : result.kind === "write" ? 500 : 409;
        if (result.ok || result.returnedTo) broadcastSseEvent({ type: "task", id: taskId });
        return writeJson2(res, status, result);
      } catch (error) {
        return writeJson2(res, 500, {
          ok: false,
          kind: "write",
          reason: `Move failed: ${error instanceof Error ? error.message : String(error)}`
        });
      }
    }
    if (method === "POST" && (action === "archive" || action === "unarchive")) {
      if (routeParts.length !== 2) return writeText(res, 400, "Invalid task route");
      const archiving = action === "archive";
      const source = archiving ? activePath : archivedPath;
      const existingDestination = archiving ? archivedPath : activePath;
      if (!source && !existingDestination) {
        return writeText(res, 404, "Task not found");
      }
      const destinationDir = archiving ? archiveDir : tasksDir;
      const destination = existingDestination ?? join43(destinationDir, basename17(source));
      try {
        if (!existsSync35(tasksDir)) mkdirSync21(tasksDir, { recursive: true });
        if (!existsSync35(archiveDir)) mkdirSync21(archiveDir, { recursive: true });
        const body = await readRequestBody(req);
        atomicWriteFileSync(destination, body);
        if (source && source !== destination && existsSync35(source)) unlinkSync9(source);
        broadcastSseEvent({ type: "task", id: taskId });
        return writeJson2(res, 200, { ok: true });
      } catch (error) {
        return writeJson2(res, 500, {
          error: `Failed to ${action} task: ${error instanceof Error ? error.message : String(error)}`
        });
      }
    }
    if (routeParts.length !== 1) return writeText(res, 404, "Route not found");
    if (method === "GET") {
      const taskPath = findTaskPath(kandownDir, taskId);
      if (!taskPath) return writeText(res, 404, "Task not found");
      return writeText(res, 200, readFileSync35(taskPath, "utf8"));
    }
    if (method === "PUT") {
      try {
        if (!existsSync35(tasksDir)) mkdirSync21(tasksDir, { recursive: true });
        const body = await readRequestBody(req);
        const rawBaseHash = req.headers["x-kandown-base-hash"];
        const baseHash = Array.isArray(rawBaseHash) ? rawBaseHash[0] : rawBaseHash;
        if (typeof baseHash === "string" && baseHash.trim()) {
          const currentPath = activePath ?? archivedPath;
          if (currentPath && existsSync35(currentPath)) {
            let currentContent = "";
            try {
              currentContent = readFileSync35(currentPath, "utf8");
            } catch (readError) {
              return writeJson2(res, 500, {
                error: `Failed to read current task before write: ${readError instanceof Error ? readError.message : String(readError)}`
              });
            }
            if (contentHash(currentContent) !== baseHash.trim()) {
              return writeJson2(res, 409, { error: "conflict", currentContent });
            }
          }
        }
        writeTaskContent(kandownDir, taskId, body, { useGit: false });
        broadcastSseEvent({ type: "task", id: taskId });
        return writeJson2(res, 200, { ok: true });
      } catch (error) {
        return writeJson2(res, 500, {
          error: `Failed to write task: ${error instanceof Error ? error.message : String(error)}`
        });
      }
    }
    if (method === "DELETE") {
      try {
        if (activePath && existsSync35(activePath)) unlinkSync9(activePath);
        if (archivedPath && existsSync35(archivedPath)) unlinkSync9(archivedPath);
        broadcastSseEvent({ type: "task_delete", id: taskId });
        return writeJson2(res, 200, { ok: true });
      } catch (error) {
        return writeJson2(res, 500, {
          error: `Failed to delete task: ${error instanceof Error ? error.message : String(error)}`
        });
      }
    }
  }
  writeJson2(res, 404, { error: "Route not found" });
}
function injectServerRoot(html, kandownDir) {
  const marker = "</head>";
  const markerIndex = html.toLowerCase().lastIndexOf(marker);
  const safeRoot = JSON.stringify(kandownDir).replace(/</g, "\\u003c");
  const tokenLiteral = activeToken === null ? "null" : JSON.stringify(activeToken).replace(/</g, "\\u003c");
  const script = `<script>window.__KANDOWN_ROOT__ = ${safeRoot};
window.__KANDOWN_TOKEN__ = ${tokenLiteral};</script>
`;
  if (markerIndex === -1) return script + html;
  return html.slice(0, markerIndex) + script + html.slice(markerIndex);
}
function serveApp(res, kandownDir) {
  syncProjectKandownHtml(kandownDir);
  const htmlPath = join43(kandownDir, "kandown.html");
  if (existsSync35(htmlPath)) {
    const html = readFileSync35(htmlPath, "utf8");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(injectServerRoot(html, kandownDir));
  } else {
    writeText(res, 404, "kandown.html not found");
  }
}
function createServeServer(kandownDir) {
  syncProjectKandownHtml(kandownDir);
  return createServer((req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    if (req.method === "OPTIONS") return handleCors(res);
    if (url.pathname === "/" || url.pathname === "/kandown.html" || !url.pathname.startsWith("/api/")) {
      return serveApp(res, kandownDir);
    }
    if (url.pathname.startsWith("/api/")) {
      return handleApi(req, res, url, kandownDir);
    }
    writeText(res, 404, "Not found");
  });
}
function listen(server, port) {
  return new Promise((resolveListen, rejectListen) => {
    const onError = (e) => {
      server.off("listening", onListening);
      rejectListen(e);
    };
    const onListening = () => {
      server.off("error", onError);
      resolveListen();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, "127.0.0.1");
  });
}
async function listenOnAvailablePort(kandownDir, preferredPort) {
  const startPort = preferredPort ?? START_PORT_RANGE;
  for (let p = startPort; p <= END_PORT_RANGE; p++) {
    if (UNSAFE_PORTS.has(p)) continue;
    const server = createServeServer(kandownDir);
    try {
      await listen(server, p);
      return { server, port: p };
    } catch (e) {
      if (e.code !== "EADDRINUSE" && e.code !== "EACCES") throw e;
    }
  }
  throw new Error(`No free port in range ${START_PORT_RANGE}-${END_PORT_RANGE}`);
}

// src/cli/commands/daemon.ts
init_atomic_write();
init_updater();
init_cli_shared();
init_board_reader();
async function cmdDaemon(rest) {
  const parsedDaemonArgs = parseArgs(rest);
  const subcommand = parsedDaemonArgs.positional[0] || "status";
  const daemonArgs = subcommand ? stripFirstPositional(rest, subcommand) : rest;
  const { kandownDir } = ensureKandownDir(daemonArgs);
  if (subcommand === "run") {
    const daemonOptions = parseArgs(daemonArgs);
    const preferredPort = typeof daemonOptions.flags.port === "string" ? Number(daemonOptions.flags.port) : null;
    try {
      assignMissingRanks(kandownDir);
    } catch {
    }
    const token = generateToken();
    setActiveToken(token);
    const { port } = await listenOnAvailablePort(kandownDir, Number.isInteger(preferredPort) ? preferredPort : null);
    const url = `http://localhost:${port}`;
    const metadataPath2 = join44(kandownDir, "daemon.json");
    atomicWriteFileSync(metadataPath2, JSON.stringify({
      pid: process.pid,
      port,
      url,
      kandownDir,
      startedAt: (/* @__PURE__ */ new Date()).toISOString(),
      version: getCurrentVersion(),
      token
    }, null, 2));
    info(`Kandown daemon running on port ${port} (PID ${process.pid})`);
    scheduleDaemonSelfUpgrade(kandownDir);
    await new Promise(() => {
    });
  } else if (subcommand === "start") {
    const daemonOptions = parseArgs(daemonArgs);
    const preferredPort = typeof daemonOptions.flags.port === "string" ? Number(daemonOptions.flags.port) : null;
    const status = await startProjectDaemon(kandownDir, Number.isInteger(preferredPort) ? preferredPort : null);
    if (status.running && status.metadata) success(`Daemon running on port ${status.metadata.port} (PID ${status.metadata.pid})`);
    else {
      err("Daemon failed to start");
      process.exit(1);
    }
  } else if (subcommand === "restart") {
    await stopProjectDaemon(kandownDir);
    const status = await startProjectDaemon(kandownDir);
    if (status.running && status.metadata) success(`Daemon restarted on port ${status.metadata.port} (PID ${status.metadata.pid})`);
    else {
      err("Daemon failed to restart");
      process.exit(1);
    }
  } else if (subcommand === "stop") {
    const stopped = await stopProjectDaemon(kandownDir);
    if (stopped) success("Daemon stopped");
    else info("Daemon not running");
  } else if (subcommand === "status") {
    const status = await getDaemonStatus(kandownDir);
    if (status.running && status.metadata) {
      success(`Daemon running on port ${status.metadata.port} (PID ${status.metadata.pid})`);
    } else {
      info("Daemon not running");
    }
  } else if (subcommand === "refresh-all") {
    const status = await getDaemonStatus(kandownDir);
    if (status.running) await stopProjectDaemon(kandownDir);
    const restarted = await startProjectDaemon(kandownDir);
    if (restarted.running && restarted.metadata) success(`Refreshed current project daemon on port ${restarted.metadata.port}`);
    else info("No running daemon refreshed");
  } else {
    err(`Unknown daemon command: ${subcommand}`);
    log(`  Use ${c.cyan}kandown daemon start|stop|restart|status|refresh-all${c.reset}`);
    process.exit(1);
  }
}

// src/cli/commands/run.ts
init_cli_shared();

// src/cli/lib/cascade.ts
init_board_reader();
init_config();
init_dependencies();
init_config2();
function loadAllTasks(kandownDir) {
  const tasks = [];
  for (const id of listTaskIds(kandownDir)) {
    try {
      const t = readTask(kandownDir, id);
      const archived = String(t.frontmatter.archived) === "true";
      if (archived) continue;
      tasks.push({ ...t, frontmatter: { ...t.frontmatter, id: t.frontmatter.id || id } });
    } catch (e) {
      console.error(`[kandown] Skipping unreadable task ${id}:`, e.message);
    }
  }
  return tasks;
}
var PRIORITY_RANK = { P1: 1, P2: 2, P3: 3, P4: 4 };
function reachedTerminal(status, cfg) {
  const s = (status || "").trim().toLowerCase();
  if (!s) return false;
  if (s === "archived") return true;
  return s === terminalStatus(cfg).trim().toLowerCase();
}
function priorityAndIdKey(t) {
  const rank = PRIORITY_RANK[String(t.priority ?? "").toUpperCase()] ?? 99;
  return `${rank.toString().padStart(2, "0")}	${t.id.padStart(6, "0")}`;
}
function downstreamClosure(all, startId) {
  const depsOf = /* @__PURE__ */ new Map();
  for (const t of all) depsOf.set(t.frontmatter.id || "", Array.isArray(t.frontmatter.depends_on) ? t.frontmatter.depends_on.filter((d) => typeof d === "string") : []);
  const closure = /* @__PURE__ */ new Set([startId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const t of all) {
      const id = t.frontmatter.id || "";
      if (closure.has(id)) continue;
      const deps = depsOf.get(id) ?? [];
      if (deps.some((d) => closure.has(d))) {
        closure.add(id);
        changed = true;
      }
    }
  }
  return closure;
}
function buildCascadePlan(kandownDir, opts = {}) {
  const cfg = loadConfig(kandownDir);
  const all = loadAllTasks(kandownDir);
  const scope = opts.startTaskId ? downstreamClosure(all, opts.startTaskId) : null;
  const resolution = resolveDependencyStatus(all, cfg);
  const activeStatus = resolveColumnNameByRole(cfg, "active");
  const candidates = [];
  for (const t of all) {
    const id = t.frontmatter.id || "";
    if (scope && !scope.has(id)) continue;
    const status = t.frontmatter.status || cfg.board.columns[0];
    if (reachedTerminal(status, cfg)) continue;
    if (activeStatus && status.toLowerCase() === activeStatus.toLowerCase() && !opts.includeInProgress) continue;
    candidates.push(toCascadeTask(t, cfg.board.columns[0]));
  }
  const candidateIds = new Set(candidates.map((c2) => c2.id));
  const orderable = [];
  const blocked = [];
  for (const t of candidates) {
    const stuckOn = t.dependsOn.find((d) => {
      const r = resolution.get(d);
      const resolved = !r || r.resolved;
      return !resolved && !candidateIds.has(d);
    });
    if (stuckOn) blocked.push(t);
    else orderable.push(t);
  }
  const orderableIds = new Set(orderable.map((r) => r.id));
  const depsWithin = /* @__PURE__ */ new Map();
  for (const r of orderable) {
    depsWithin.set(r.id, r.dependsOn.filter((d) => orderableIds.has(d)));
  }
  const orderedIds = topoSort([...orderableIds], depsWithin, orderable);
  const ordered = orderedIds.map((id) => orderable.find((r) => r.id === id)).filter(Boolean);
  const cascadeCfg = getCascadeConfig(kandownDir);
  const skippedNoAgent = [];
  const withAgent = [];
  for (const t of ordered) {
    if (resolveAgentFor(t, opts.agentOverride, cascadeCfg.preferred, kandownDir)) {
      withAgent.push(t);
    } else {
      skippedNoAgent.push(t);
    }
  }
  return { order: withAgent, skippedNoAgent, blocked };
}
function resolveAgentFor(task, override, preferred, kandownDir) {
  if (override) {
    return isAgentInstalled(getBinFor(override, kandownDir)) ? override : void 0;
  }
  const byAssignee = task.assignee ? resolveAgentEntry(task.assignee, kandownDir) : void 0;
  if (byAssignee && isAgentInstalled(byAssignee.bin)) return byAssignee.id;
  if (!task.assignee) {
    const cascadeCfg = getCascadeConfig(kandownDir);
    if (cascadeCfg.unassignedBehavior === "preferred" && preferred) {
      return isAgentInstalled(getBinFor(preferred, kandownDir)) ? preferred : void 0;
    }
  }
  return void 0;
}
function getBinFor(agentId, kandownDir) {
  return getAgentById(agentId, kandownDir)?.bin ?? agentId;
}
function toCascadeTask(t, fallbackStatus) {
  return {
    id: t.frontmatter.id || "",
    title: typeof t.frontmatter.title === "string" ? t.frontmatter.title : "",
    status: t.frontmatter.status || fallbackStatus,
    ...typeof t.frontmatter.assignee === "string" ? { assignee: t.frontmatter.assignee } : {},
    ...typeof t.frontmatter.priority === "string" ? { priority: t.frontmatter.priority } : {},
    dependsOn: Array.isArray(t.frontmatter.depends_on) ? t.frontmatter.depends_on.filter((d) => typeof d === "string") : []
  };
}
function topoSort(ids, depsWithin, ready) {
  const inDegree = /* @__PURE__ */ new Map();
  const dependents = /* @__PURE__ */ new Map();
  for (const id of ids) {
    inDegree.set(id, 0);
    dependents.set(id, []);
  }
  for (const id of ids) {
    for (const dep of depsWithin.get(id) ?? []) {
      if (!ids.includes(dep)) continue;
      inDegree.set(id, (inDegree.get(id) ?? 0) + 1);
      dependents.get(dep).push(id);
    }
  }
  const byTask = new Map(ready.map((r) => [r.id, r]));
  const remaining = new Set(ids);
  const out = [];
  while (remaining.size > 0) {
    const freed = [...remaining].filter((id) => (inDegree.get(id) ?? 0) === 0);
    if (freed.length === 0) break;
    freed.sort((a, b) => priorityAndIdKey(byTask.get(a)).localeCompare(priorityAndIdKey(byTask.get(b))));
    const pick = freed[0];
    out.push(pick);
    remaining.delete(pick);
    for (const d of dependents.get(pick) ?? []) inDegree.set(d, (inDegree.get(d) ?? 0) - 1);
  }
  if (remaining.size > 0) {
    out.push(...[...remaining].sort((a, b) => priorityAndIdKey(byTask.get(a)).localeCompare(priorityAndIdKey(byTask.get(b)))));
  }
  return out;
}
async function runCascade(kandownDir, opts = {}) {
  warmupDetection(loadCatalog(kandownDir));
  const plan = buildCascadePlan(kandownDir, opts);
  if (opts.dryRun) {
    return { mode: "multi-agent", steps: plan.order.map((t) => ({ taskId: t.id, outcome: "skipped", note: "dry-run" })), completed: [], incomplete: [] };
  }
  const cascadeCfg = getCascadeConfig(kandownDir);
  const sameSession = opts.sameSession ?? cascadeCfg.sameSessionChain;
  if (plan.order.length === 0) {
    return { mode: sameSession ? "same-session" : "multi-agent", steps: [], completed: [], incomplete: [] };
  }
  if (sameSession) {
    return runSameSession(kandownDir, plan, opts);
  }
  return runMultiAgent(kandownDir, plan, opts);
}
async function runMultiAgent(kandownDir, plan, opts) {
  const cascadeCfg = getCascadeConfig(kandownDir);
  const cfg = loadConfig(kandownDir);
  const steps = [];
  const completed = [];
  const incomplete = [];
  const handoff = [];
  for (const task of plan.order) {
    const fresh = loadAllTasks(kandownDir);
    const freshRes = resolveDependencyStatus(fresh, cfg);
    const tp = fresh.find((x) => (x.frontmatter.id || "") === task.id);
    if (tp) {
      const status = tp.frontmatter.status || "";
      if (reachedTerminal(status, cfg)) {
        steps.push({ taskId: task.id, outcome: "done", note: "already terminal" });
        completed.push(task.id);
        const report = typeof tp.frontmatter.report === "string" ? tp.frontmatter.report : "";
        handoff.push({ taskId: task.id, title: task.title, report });
        continue;
      }
      if (unresolvedDependencyIds(tp, freshRes).length > 0) {
        steps.push({ taskId: task.id, outcome: "skipped", note: "dependency not done" });
        incomplete.push(task.id);
        continue;
      }
    }
    const agentId = resolveAgentFor(task, opts.agentOverride, cascadeCfg.preferred, kandownDir);
    if (!agentId) {
      steps.push({ taskId: task.id, outcome: "skipped", note: "no resolvable agent" });
      continue;
    }
    try {
      const { exitCode } = await runAgentSync({
        taskId: task.id,
        agentId,
        kandownDir,
        handoff: handoff.length > 0 ? handoff : void 0
      });
      const after = readTask(kandownDir, task.id);
      const afterStatus = after.frontmatter.status || "";
      const done = reachedTerminal(afterStatus, cfg);
      const report = typeof after.frontmatter.report === "string" ? after.frontmatter.report : "";
      if (done) {
        steps.push({ taskId: task.id, agentId, outcome: "done", exitCode });
        completed.push(task.id);
        handoff.push({ taskId: task.id, title: task.title, report });
      } else {
        steps.push({ taskId: task.id, agentId, outcome: "not-done", exitCode, note: `status is "${afterStatus || "unknown"}", expected terminal` });
        incomplete.push(task.id);
        break;
      }
    } catch (e) {
      steps.push({ taskId: task.id, agentId, outcome: "failed", note: e.message });
      incomplete.push(task.id);
      break;
    }
  }
  return { mode: "multi-agent", steps, completed, incomplete };
}
async function runSameSession(kandownDir, plan, opts) {
  const cascadeCfg = getCascadeConfig(kandownDir);
  const first = plan.order[0];
  const agentId = opts.agentOverride ?? resolveAgentFor(first, void 0, cascadeCfg.preferred, kandownDir) ?? cascadeCfg.preferred;
  if (!agentId) {
    return { mode: "same-session", steps: plan.order.map((t) => ({ taskId: t.id, outcome: "skipped", note: "no agent for queue" })), completed: [], incomplete: plan.order.map((t) => t.id) };
  }
  const queue = plan.order.map((t) => ({ id: t.id, title: t.title }));
  try {
    const { exitCode } = await runAgentSync({
      taskId: first.id,
      agentId,
      kandownDir,
      queue
    });
    const cfg = loadConfig(kandownDir);
    const steps = [];
    const completed = [];
    const incomplete = [];
    for (const t of plan.order) {
      const after = readTask(kandownDir, t.id);
      const status = after.frontmatter.status || "";
      if (reachedTerminal(status, cfg)) {
        steps.push({ taskId: t.id, agentId, outcome: "done", exitCode });
        completed.push(t.id);
      } else {
        steps.push({ taskId: t.id, agentId, outcome: "not-done", exitCode, note: `status is "${status || "unknown"}"` });
        incomplete.push(t.id);
      }
    }
    return { mode: "same-session", steps, completed, incomplete };
  } catch (e) {
    return { mode: "same-session", steps: [{ taskId: first.id, agentId, outcome: "failed", note: e.message }], completed: [], incomplete: plan.order.map((t) => t.id) };
  }
}

// src/cli/commands/run.ts
init_config2();
init_dependencies();
async function cmdRun(rawArgs) {
  const args = parseArgs(rawArgs);
  const kandownDir = resolveKandownDir(args.path, process.cwd());
  const opts = {
    startTaskId: args.positional[0],
    agentOverride: typeof args.flags["agent"] === "string" ? args.flags["agent"] : void 0,
    includeInProgress: args.flags["resume"] === true,
    sameSession: args.flags["same-session"] === true,
    dryRun: args.flags["dry-run"] === true
  };
  if (opts.agentOverride) {
    const def = loadCatalog(kandownDir).find((a) => a.id === opts.agentOverride);
    if (!def) {
      err(`Unknown agent: ${opts.agentOverride}`);
      log(`  Available: ${loadCatalog(kandownDir).map((a) => a.id).join(", ")}`);
      process.exit(1);
    }
    if (!isAgentInstalled(def.bin)) {
      err(`Agent ${opts.agentOverride} (${def.bin}) is not installed in your $PATH.`);
      process.exit(1);
    }
  }
  const plan = buildCascadePlan(kandownDir, opts);
  const mode = opts.sameSession ? "same-session" : "multi-agent";
  log("");
  log(`${c.bold}Cascade plan${c.reset} ${c.dim}(${mode})${c.reset}`);
  if (opts.startTaskId) log(`${c.dim}scoped to ${opts.startTaskId} + downstream dependents${c.reset}`);
  log("");
  if (plan.order.length === 0) {
    info("No ready tasks with a resolvable agent. Nothing to run.");
    if (plan.blocked.length > 0) {
      log(`${c.dim}  Blocked (unresolved deps): ${plan.blocked.map((t) => t.id).join(", ") || "\u2014"}${c.reset}`);
    }
    if (plan.skippedNoAgent.length > 0) {
      log(`${c.dim}  Skipped (no agent): ${plan.skippedNoAgent.map((t) => `${t.id}${t.assignee ? `(@${t.assignee})` : ""}`).join(", ")}${c.reset}`);
    }
    log("");
    return;
  }
  for (let i = 0; i < plan.order.length; i++) {
    const t = plan.order[i];
    const agent = opts.agentOverride ?? t.assignee ?? "(preferred)";
    log(`  ${c.cyan}${i + 1}.${c.reset} ${c.bold}${t.id}${c.reset} ${t.title}`);
    log(`     ${c.dim}agent: ${agent} \xB7 status: ${t.status}${t.priority ? ` \xB7 ${t.priority}` : ""}${t.dependsOn.length ? ` \xB7 after ${t.dependsOn.join(",")}` : ""}${c.reset}`);
  }
  if (plan.skippedNoAgent.length > 0) {
    log("");
    log(`${c.dim}Skipping (no agent assigned): ${plan.skippedNoAgent.map((t) => t.id).join(", ")}${c.reset}`);
  }
  log("");
  if (opts.dryRun) {
    info("Dry run \u2014 nothing launched.");
    return;
  }
  const result = await runCascade(kandownDir, opts);
  log("");
  log(`${c.bold}Cascade result${c.reset} ${c.dim}(${result.mode})${c.reset}`);
  for (const step of result.steps) {
    const mark = step.outcome === "done" ? `${c.green}\u2713${c.reset}` : step.outcome === "not-done" ? `${c.yellow}~${c.reset}` : step.outcome === "failed" ? `${c.red}\u2717${c.reset}` : `${c.dim}\xB7${c.reset}`;
    const tail = step.agentId ? ` ${c.dim}via ${step.agentId}${c.reset}` : "";
    const note = step.note ? ` ${c.dim}\u2014 ${step.note}${c.reset}` : "";
    log(`  ${mark} ${step.taskId}${tail}${note}`);
  }
  log("");
  if (result.incomplete.length === 0 && result.completed.length > 0) {
    success(`All ${result.completed.length} task(s) reached ${terminalStatus(loadConfig(kandownDir))}.`);
  } else if (result.completed.length > 0) {
    info(`${result.completed.length} done, ${result.incomplete.length} not done. Chain stopped at the first non-done task.`);
  } else {
    err("No tasks completed.");
  }
}

// src/cli/commands/agents.ts
init_cli_shared();
import { existsSync as existsSync36 } from "fs";
import { join as join45 } from "path";
init_agents_config();
function cmdAgents(rawArgs) {
  const args = parseArgs(rawArgs);
  const kandownDir = resolveKandownDir(args.path, process.cwd());
  const sub = args.positional[0];
  if (sub === "init") {
    const target = join45(kandownDir, "agents.json");
    if (existsSync36(target)) {
      info(`${c.bold}agents.json${c.reset} already exists at ${target}`);
      return;
    }
    saveAgentsConfig(kandownDir, defaultAgentsConfig());
    success(`Wrote default ${c.bold}agents.json${c.reset} to ${target}`);
    log(`${c.dim}  Commit it so your team shares the same agent catalog + aliases.${c.reset}`);
    return;
  }
  warmupDetection(loadCatalog(kandownDir));
  const catalog = loadCatalog(kandownDir);
  const installed = detectInstalledAgents(kandownDir);
  const cascade = getCascadeConfig(kandownDir);
  const agentsFile = join45(kandownDir, "agents.json");
  log("");
  log(`${c.bold}Agent catalog${c.reset} ${c.dim}(${installed.length}/${catalog.length} installed)${c.reset}`);
  log(`${c.dim}catalog: ${existsSync36(agentsFile) ? agentsFile : "built-in defaults (run `kandown agents init` to commit one)"}${c.reset}`);
  log("");
  for (const a of catalog) {
    const ok = isAgentInstalled(a.bin);
    const mark = ok ? `${c.green}\u2713${c.reset}` : `${c.dim}\xB7${c.reset}`;
    const interactive = a.interactive ? "" : `${c.dim} (one-shot)${c.reset}`;
    const preferred = cascade.preferred === a.id ? ` ${c.cyan}[preferred]${c.reset}` : "";
    log(`  ${mark} ${c.bold}${a.id.padEnd(10)}${c.reset} ${a.name}${preferred}${interactive}`);
    log(`     ${c.dim}${a.bin}${a.aliases && a.aliases.length ? ` \xB7 aliases: ${a.aliases.join(", ")}` : ""}${c.reset}`);
    if (a.extraArgs && a.extraArgs.length) {
      log(`     ${c.dim}extraArgs: ${a.extraArgs.join(" ")}${c.reset}`);
    }
  }
  log("");
  log(`${c.dim}cascade: unassignedBehavior=${cascade.unassignedBehavior} \xB7 sameSessionChain=${cascade.sameSessionChain}${c.reset}`);
  log(`${c.dim}assign a task with: kandown assign <id> <agent>   \xB7   run a chain with: kandown run${c.reset}`);
  log("");
}

// src/cli/commands/ki.ts
import { spawn as spawn12, spawnSync as spawnSync6 } from "child_process";
import { existsSync as existsSync38 } from "fs";
import { randomUUID as randomUUID3 } from "crypto";
import { resolve as resolve16 } from "path";
import { createInterface } from "readline";
init_cli_shared();
init_config2();

// src/cli/lib/ki/activity.ts
function formatDuration(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1e3));
  const two = (n2) => String(n2).padStart(2, "0");
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  return h ? `${h}:${two(m)}:${two(seconds % 60)}` : `${m}:${two(seconds % 60)}`;
}
function runStatusLine(run2, now) {
  const duration = formatDuration(now.getTime() - new Date(run2.since).getTime());
  const last = run2.lastStep ? `, zuletzt: ${run2.lastStep}` : "";
  return `\u23F3 ${run2.ticket} l\xE4uft seit ${duration}, ${run2.output.toLocaleString("de-DE")} Output-Tokens${last}`;
}
var StatusLine = class {
  constructor(out) {
    this.out = out;
  }
  out;
  lines = [];
  /** Lines on the screen right now. */
  drawn = 0;
  /** Shows these lines at the bottom in place of the ones before. */
  update(lines) {
    this.clear();
    this.lines = lines;
    this.draw();
  }
  /** Other output: above the status lines. */
  print(write) {
    this.clear();
    write();
    this.draw();
  }
  clear() {
    if (!this.drawn) return;
    this.out.write(`\r\x1B[2K${"\x1B[1A\x1B[2K".repeat(this.drawn - 1)}`);
    this.drawn = 0;
  }
  draw() {
    if (!this.out.isTTY || !this.lines.length) return;
    const width = Math.max(10, (this.out.columns || 80) - 2);
    this.out.write(this.lines.map((l) => l.length > width ? `${l.slice(0, width - 1)}\u2026` : l).join("\n"));
    this.drawn = this.lines.length;
  }
};

// src/cli/lib/ki/control.ts
import { resolve as resolve15 } from "path";
init_ki_limit();
init_sessions();

// src/cli/lib/ki/checks.ts
init_ki_limit();
init_sessions();
function checkStart(task, generalLimit, eurPerUsd) {
  const used = usedEur(parseSessions(task.sessions), eurPerUsd);
  const limit = task.eurLimit ?? generalLimit;
  if (used >= limit) return { ok: false, outcome: { kind: "limit", note: NOTES.limit }, used, limit };
  return { ok: true, used, limit, stopAt: 2 * limit };
}

// src/cli/lib/ki/folders.ts
import { existsSync as existsSync37, lstatSync, mkdirSync as mkdirSync22, readdirSync as readdirSync15, readFileSync as readFileSync36, realpathSync as realpathSync3, renameSync as renameSync8, rmdirSync, rmSync as rmSync9, symlinkSync, writeFileSync as writeFileSync16 } from "fs";
import { join as join46, sep as sep3 } from "path";
var RETRY_MS3 = 10 * 6e4;
var Folders = class {
  constructor(projectRoot, settings, deps) {
    this.projectRoot = projectRoot;
    this.settings = settings;
    this.deps = deps;
    this.github = new Github(deps, settings.backup?.tokenFile);
  }
  projectRoot;
  settings;
  deps;
  logged = /* @__PURE__ */ new Set();
  retryAfter = /* @__PURE__ */ new Map();
  github;
  cleaning = Promise.resolve();
  worktreePath(repo, id) {
    return join46(this.settings.worktreeRoot, `${repo.key}-${id}`);
  }
  gitIdentity() {
    const args = [];
    if (this.settings.gitName) args.push("-c", `user.name=${this.settings.gitName}`);
    if (this.settings.gitEmail) args.push("-c", `user.email=${this.settings.gitEmail}`);
    return args;
  }
  /** t107 Q.17 A: the folder's memory points to the project's memory folder. */
  linkMemory(folder) {
    const projects = this.settings.claudeProjectsDir;
    const target = join46(projects, claudeProjectKey(this.projectRoot), "memory");
    const link = join46(projects, claudeProjectKey(folder), "memory");
    if (!existsSync37(target)) mkdirSync22(target, { recursive: true });
    let stat4 = null;
    try {
      stat4 = lstatSync(link);
    } catch {
      stat4 = null;
    }
    if (stat4?.isSymbolicLink()) return;
    if (stat4?.isDirectory()) {
      if (readdirSync15(link).length > 0) {
        this.deps.log(`Ged\xE4chtnis von ${folder} hat eigene Notizen; nicht verkn\xFCpft`);
        return;
      }
      rmdirSync(link);
    }
    mkdirSync22(join46(projects, claudeProjectKey(folder)), { recursive: true });
    symlinkSync(target, link);
  }
  /**
   * t137: ticket branches do not commit build output, so it lies changed in the
   * folder and would block rebase, merge and the clean-up. A repo that works
   * this way lists the files in `.githooks/generated-files`; only those are reset.
   */
  dropGenerated(path) {
    const list = join46(path, ".githooks", "generated-files");
    if (!existsSync37(list)) return;
    const files = readFileSync36(list, "utf8").split("\n").map((l) => l.trim()).filter(Boolean);
    if (!files.length) return;
    const tracked = this.deps.git(["ls-files", "--", ...files], path).stdout.split("\n").filter(Boolean);
    if (tracked.length) this.deps.git(["checkout", "HEAD", "--", ...tracked], path);
  }
  /**
   * The folders of a run: worktrees in the active column, reading folders elsewhere. Throws when one cannot be created.
   * `slot` is the number of the run among the runs at the same time (t107 Q.31); each has its own reading folder.
   */
  prepare(task, active, slot = 1) {
    return active ? this.prepareWorktrees(task) : this.prepareReadFolders(task, slot);
  }
  /**
   * t152: true when the main branch has only gone on by tickets and settings (the daily backup).
   * 📖 Then no rebase: it would rewrite commits that are already in an open PR, every day,
   * and the ticket branch does not need these files.
   */
  onlyBackupsSince(repo, path) {
    if (repo.path !== this.projectRoot) return false;
    const diff = this.deps.git(["diff", "--name-only", "--no-renames", "-z", `HEAD...${repo.mainBranch}`], path);
    const files = diff.stdout.split("\0").filter(Boolean);
    return diff.status === 0 && files.length > 0 && files.every((f) => BACKUP_PATHS.some((p) => f.startsWith(`${p}/`)));
  }
  /**
   * Worktree per repo, created on first use and rebased before every run.
   * 📖 `rebase` false for the merge run (t127): the reviewed and pushed commits stay
   * as they are; a rebase would need a force push onto the open PR.
   */
  prepareWorktrees(task, rebase = true) {
    const out = [];
    for (const repo of reposForElements(this.settings.repos, task.elements)) {
      const path = this.worktreePath(repo, task.id);
      if (existsSync37(path) && !this.isWorktree(path)) {
        const rest = `${path}-rest-${Date.now()}`;
        renameSync8(path, rest);
        this.deps.log(`${task.id}: Ordner ${path} war nur noch ein Rest ohne Git, verschoben nach ${rest}`);
        this.deps.git(["worktree", "prune"], repo.path);
      }
      if (!existsSync37(path)) {
        mkdirSync22(this.settings.worktreeRoot, { recursive: true });
        const branchExists = this.deps.git(["rev-parse", "--verify", "--quiet", `refs/heads/${task.id}`], repo.path).status === 0;
        const start2 = branchExists ? null : this.github.openBranch(repo, task.id);
        if (start2) this.deps.log(`${task.id}: Zweig ${task.id} in ${repo.key} vom gesicherten Stand auf GitHub geholt`);
        const add = this.deps.git(
          branchExists ? ["worktree", "add", path, task.id] : ["worktree", "add", "--no-track", "-b", task.id, path, start2 ?? repo.mainBranch],
          repo.path
        );
        if (add.status !== 0) {
          throw new Error(`Ordner ${repo.key}-${task.id} nicht angelegt: ${(add.stderr || add.stdout).trim().split("\n")[0]}`);
        }
        this.deps.log(`${task.id}: Ordner ${path} angelegt (Zweig ${task.id})`);
      }
      this.dropGenerated(path);
      const conflict = rebase && !this.onlyBackupsSince(repo, path) && this.deps.git([...this.gitIdentity(), "rebase", "--autostash", repo.mainBranch], path).status !== 0;
      this.linkMemory(path);
      out.push({ key: repo.key, path, mainBranch: repo.mainBranch, conflict });
    }
    return out;
  }
  /**
   * t107 Q.19 A: one reading folder per repo on the main branch, e.g. ki/beatcut-main; changes are dropped before every run.
   * A second run at the same time reads in ki/beatcut-main-2 and so on (t107 Q.31), so one run never resets the folder of another.
   */
  prepareReadFolders(task, slot = 1) {
    const out = [];
    for (const repo of reposForElements(this.settings.repos, task.elements)) {
      const name = slot > 1 ? `${repo.key}-main-${slot}` : `${repo.key}-main`;
      const path = join46(this.settings.worktreeRoot, name);
      if (!existsSync37(path)) {
        mkdirSync22(this.settings.worktreeRoot, { recursive: true });
        const add = this.deps.git(["worktree", "add", "--detach", path, repo.mainBranch], repo.path);
        if (add.status !== 0) {
          throw new Error(`Lese-Ordner ${name} nicht angelegt: ${(add.stderr || add.stdout).trim().split("\n")[0]}`);
        }
      } else {
        this.deps.git(["reset", "--hard", "-q"], path);
        this.deps.git(["clean", "-fdq"], path);
        this.deps.git(["checkout", "--detach", "--force", "-q", repo.mainBranch], path);
      }
      this.linkMemory(path);
      out.push({ key: repo.key, path, mainBranch: repo.mainBranch, conflict: false, readOnly: true });
    }
    return out;
  }
  /**
   * t127: moves the local main branch of the ticket's repos forward to its
   * upstream, which the merge run has fetched (worktrees share the remote
   * branches, so no network and no token here). 📖 Only forward: own commits or
   * changed files of the user in the way stop git, nothing is overwritten.
   * Returns one line per repo that could not be moved.
   */
  updateMain(task) {
    const problems = [];
    for (const repo of reposForElements(this.settings.repos, task.elements)) {
      const upstream = this.deps.git(["rev-parse", "--abbrev-ref", `${repo.mainBranch}@{upstream}`], repo.path);
      if (upstream.status !== 0) {
        problems.push(`${repo.key}: ${repo.mainBranch} hat keinen Zweig auf GitHub zugeordnet`);
        continue;
      }
      const remote = upstream.stdout.trim();
      if (this.deps.git(["merge-base", "--is-ancestor", remote, repo.mainBranch], repo.path).status === 0) continue;
      const head = this.deps.git(["rev-parse", "--abbrev-ref", "HEAD"], repo.path).stdout.trim();
      const moved = head === repo.mainBranch ? this.deps.git(["merge", "--ff-only", remote], repo.path) : this.deps.git(["fetch", ".", `${remote}:${repo.mainBranch}`], repo.path);
      if (moved.status === 0) this.deps.log(`${task.id}: ${repo.mainBranch} in ${repo.path} nachgezogen auf ${remote}`);
      else problems.push(`${repo.key}: ${repo.mainBranch} nicht auf ${remote} nachgezogen: ${(moved.stderr || moved.stdout).trim().split("\n")[0]}`);
    }
    return problems;
  }
  /**
   * Its files in the VM may go: the ticket is in Done or archived and the
   * clean-up on the Mac is through with it, or only waits (t123 Q.1, Q.2 D, t159).
   * 📖 Code is never only in the VM, but as long as it is not safe nothing goes (t159).
   */
  isFinished(task, roleOf) {
    const done = roleOf(task.status) === "terminal" && !task.archived;
    if (!task.archived && (!done || (task.checklist?.open ?? 0) > 0)) return false;
    return this.settings.repos.every((repo) => {
      const tip = this.branchTip(repo, task.id);
      if (!tip) return done || !existsSync37(this.worktreePath(repo, task.id));
      return done && [repo.mainBranch, `${repo.mainBranch}@{upstream}`].some((main2) => this.deps.git(["merge-base", "--is-ancestor", tip, main2], repo.path).status === 0);
    });
  }
  branchTip(repo, id) {
    const ref = this.deps.git(["rev-parse", "--verify", "--quiet", `refs/heads/${id}`], repo.path);
    return ref.status === 0 ? ref.stdout.trim() : null;
  }
  /** The clean-up runs on every pass: the same message only once per start of the script (t123). */
  logOnce(message) {
    if (this.logged.has(message)) return;
    this.logged.add(message);
    this.deps.log(message);
  }
  /** False when git no longer knows the folder: its entry under .git/worktrees is gone. */
  isWorktree(path) {
    return existsSync37(join46(path, ".git")) && this.deps.git(["rev-parse", "--git-dir"], path).status === 0;
  }
  /**
   * t123: the script was started from this ticket folder (28.12.2026: kandown-t152).
   * 📖 Every run starts the VM's go-between from the same program file; with the
   * folder gone, no run gets the VM any more.
   */
  holdsScript(path) {
    try {
      return realpathSync3(process.argv[1]).startsWith(realpathSync3(path) + sep3);
    } catch {
      return (process.argv[1] ?? "").startsWith(path + sep3);
    }
  }
  /**
   * Files that would be lost with the folder. 📖 The main branch's .gitignore
   * decides what is junk (.DS_Store, xcuserdata, log.txt): an old ticket
   * branch may not have one yet, and then git calls all of that a change.
   * .vm-austausch only hands photos from the VM to the Mac; what is to stay is
   * attached to the ticket (Q.1).
   */
  uncommitted(repo, path) {
    const status = this.deps.git([...this.ignoring(repo), "status", "--porcelain", "--untracked-files=all"], path);
    if (status.status !== 0) throw new Error("git status antwortet nicht");
    return status.stdout.split("\n").filter(Boolean).map((line) => line.slice(3));
  }
  ignoring(repo) {
    const ignore = this.deps.git(["show", `${repo.mainBranch}:.gitignore`], repo.path);
    const file = join46(this.settings.stateDir, `ignoriert-${repo.key}`);
    mkdirSync22(this.settings.stateDir, { recursive: true });
    writeFileSync16(file, `${ignore.status === 0 ? ignore.stdout : ""}
.DS_Store
.vm-austausch/
`);
    return ["-c", `core.excludesFile=${file}`];
  }
  /** t159: the work lying in an archived ticket's folder becomes a commit, so it can be uploaded. */
  commitRest(repo, path, id) {
    const run2 = (args) => {
      const r = this.deps.git(args, path);
      if (r.status !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n")[0]);
      return r.stdout;
    };
    run2([...this.ignoring(repo), "add", "-A"]);
    const name = this.deps.lastName;
    if (name) {
      const changed = run2(["diff", "--cached", "--name-only", "--no-renames", "-z", "HEAD"]).split("\0").filter(Boolean);
      const grep = this.deps.git(["grep", "--cached", "--full-name", "-l", "-z", "-i", "-a", "-F", "-e", name], path);
      const hits = new Set(grep.stdout.split("\0").filter(Boolean));
      const named = changed.filter((file) => hits.has(file) || file.toLowerCase().includes(name.toLowerCase()));
      if (named.length || grep.status !== 0 && grep.status !== 1) {
        run2(["reset", "-q"]);
        throw new Error(named.length ? `dein Nachname steht in ${named.slice(0, 3).join(", ")}` : "Suche nach dem Nachnamen fehlgeschlagen");
      }
    }
    const { backup } = this.settings;
    const identity = backup ? ["-c", `user.name=${backup.name}`, "-c", `user.email=${backup.email}`] : this.gitIdentity();
    run2([...identity, "-c", "core.hooksPath=/dev/null", "commit", "-q", "-m", `${id}: Stand beim Archivieren gesichert`]);
  }
  /**
   * Removes a folder. 📖 The Finder writes a new .DS_Store while git deletes; git
   * then stops half way ("Directory not empty") but has already forgotten the
   * worktree, and no later `worktree remove` works. The rest is deleted here.
   */
  removeFolder(repo, path, force) {
    if (this.isWorktree(path)) {
      const removed = this.deps.git(["worktree", "remove", ...force ? ["--force"] : [], path], repo.path);
      if (removed.status === 0) return true;
      if (this.isWorktree(path)) return false;
    } else if (!force) return false;
    try {
      rmSync9(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      return true;
    } catch {
      return false;
    }
  }
  /**
   * t123, t159: tickets in Done and archived ones lose folder and branch on the Mac.
   *  - Done: only with everything in the main branch. Otherwise the ticket goes
   *    back to Todo with a comment, and nothing is deleted.
   *  - Archived: what is not merged is committed and uploaded first. When that
   *    does not work, nothing is deleted.
   *  - Back in Backlog: only the folder, and only when git finds nothing in it (t107 Q.9 A).
   * 📖 One pass at a time: the end of a run and the next pass may ask at the same moment.
   */
  cleanup(tasks, roleOf, tickets) {
    const pass = this.cleaning.then(() => this.cleanupPass(tasks, roleOf, tickets));
    this.cleaning = pass.catch(() => void 0);
    return pass;
  }
  async cleanupPass(tasks, roleOf, tickets) {
    const branches = this.settings.repos.map((repo) => new Set(this.deps.git(["for-each-ref", "--format=%(refname:short)", "refs/heads/"], repo.path).stdout.split("\n")));
    for (const task of tasks) {
      const places = this.settings.repos.map((repo, i) => ({ repo, path: this.worktreePath(repo, task.id), branch: branches[i].has(task.id) })).map((p) => ({ ...p, folder: existsSync37(p.path) })).filter((p) => p.folder || p.branch);
      if (!places.length) continue;
      const terminal = roleOf(task.status) === "terminal";
      if (!task.archived && !terminal) {
        if (roleOf(task.status) === "backlog") {
          for (const { repo, path, folder } of places) if (folder) this.dropCleanFolder(repo, path, task.id);
        }
        continue;
      }
      if ((this.retryAfter.get(task.id) ?? 0) > Date.now()) continue;
      try {
        if (task.archived) for (const place of places) await this.secure(place, task.id, tickets);
        else {
          const missing = [];
          for (const place of places) missing.push(...await this.missingInMain(place, task.id));
          if (missing.length) {
            if (tickets.unchanged(task)) await tickets.giveBack(task.id, missing);
            continue;
          }
          if ((task.checklist?.open ?? 0) > 0) {
            this.logOnce(`${task.id}: ${places[0].folder ? `Ordner ${places[0].path}` : `Zweig ${task.id} in ${places[0].repo.key}`} bleibt (DODs oder Fragen offen)`);
            continue;
          }
        }
      } catch (e) {
        this.retryAfter.set(task.id, Date.now() + RETRY_MS3);
        this.logOnce(`${task.id}: nichts gel\xF6scht, neuer Versuch alle 10 Minuten: ${e.message}`);
        continue;
      }
      if (!tickets.unchanged(task)) continue;
      for (const { repo, path, folder, branch } of places) {
        if (folder) {
          if (this.holdsScript(path)) {
            this.logOnce(`${task.id}: Ordner ${path} bleibt, das Skript l\xE4uft gerade aus diesem Ordner (nach einem Neustart aus dem Hauptordner wird er gel\xF6scht)`);
            continue;
          }
          if (!this.removeFolder(repo, path, true)) {
            this.logOnce(`${task.id}: Ordner ${path} nicht gel\xF6scht`);
            continue;
          }
          this.deps.log(`${task.id}: Ordner ${path} gel\xF6scht`);
        }
        if (branch) {
          const gone = this.deps.git(["branch", "-D", task.id], repo.path);
          if (gone.status === 0) this.deps.log(`${task.id}: Zweig ${task.id} in ${repo.key} gel\xF6scht`);
          else this.logOnce(`${task.id}: Zweig ${task.id} in ${repo.key} nicht gel\xF6scht: ${(gone.stderr || gone.stdout).trim().split("\n")[0]}`);
        }
      }
    }
  }
  /** Backlog: the branch stays, the folder goes when git finds nothing in it. */
  dropCleanFolder(repo, path, id) {
    if (this.holdsScript(path)) {
      this.logOnce(`${id}: Ordner ${path} bleibt, das Skript l\xE4uft gerade aus diesem Ordner (nach einem Neustart aus dem Hauptordner wird er gel\xF6scht)`);
      return;
    }
    if (this.isWorktree(path)) this.dropGenerated(path);
    if (this.removeFolder(repo, path, false)) this.deps.log(`${id}: Ordner ${path} gel\xF6scht`);
    else this.logOnce(`${id}: Ordner ${path} nicht gel\xF6scht (nicht committete \xC4nderungen?)`);
  }
  /** The commits a ticket has in a repo: its branch and what its folder is on (differs in a stopped rebase). */
  tips({ repo, path, folder }, id) {
    const tips = [this.branchTip(repo, id)];
    if (folder && this.isWorktree(path)) {
      const head = this.deps.git(["rev-parse", "--verify", "HEAD"], path);
      if (head.status !== 0) throw new Error(`${path}: Stand nicht lesbar`);
      tips.push(head.stdout.trim());
    }
    return [...new Set(tips.filter((tip) => !!tip))];
  }
  uncommittedIn({ repo, path, folder }) {
    if (!folder || !this.isWorktree(path)) return [];
    this.dropGenerated(path);
    return this.uncommitted(repo, path);
  }
  /** t159: what a ticket in Done has that the main branch does not, one line each. Throws when GitHub does not answer. */
  async missingInMain(place, id) {
    const { repo } = place;
    const missing = [];
    for (const tip of this.tips(place, id)) {
      const state = await this.github.merged(repo, tip);
      if (state === "unclear") throw new Error(`GitHub antwortet nicht, unklar, ob der Zweig in ${repo.key} zusammengef\xFChrt ist`);
      if (state === "open") missing.push(`${repo.key}: ${this.deps.git(["log", "-1", "--format=Commit %h \u201E%s\u201C", tip], repo.path).stdout.trim()} fehlt in ${repo.mainBranch}`);
    }
    const files = this.uncommittedIn(place);
    if (files.length) missing.push(`${repo.key}: nicht committet in ${place.path}: ${files.slice(0, 5).join(", ")}${files.length > 5 ? ` und ${files.length - 5} weitere` : ""}`);
    return missing;
  }
  /** t159: afterwards everything an archived ticket has in a repo is in the main branch or on GitHub; otherwise throws. */
  async secure(place, id, tickets) {
    const { repo, path, folder } = place;
    if (folder && !this.isWorktree(path)) throw new Error(`Ordner ${path} ist nur noch ein Rest ohne Git, bitte ansehen und selbst l\xF6schen`);
    if (this.uncommittedIn(place).length) this.commitRest(repo, path, id);
    for (const tip of this.tips(place, id)) {
      if (await this.github.merged(repo, tip) === "merged") continue;
      const branch = await this.github.upload(repo, tip, id);
      if (!branch) continue;
      this.deps.log(`${id}: Code in ${repo.key} auf GitHub gesichert (Zweig ${branch})`);
      if (branch !== id) await tickets.comment(id, `Beim Archivieren gesichert: Der letzte Stand liegt auf GitHub im Zweig ${branch} (${repo.key}). Der Zweig ${id} dort hat einen anderen Verlauf und ist unver\xE4ndert.`);
    }
    if (this.uncommittedIn(place).length) throw new Error(`${path} wird gerade ge\xE4ndert`);
  }
};

// src/cli/lib/ki/selection.ts
init_config();
init_dependencies();
init_rank();
function taskNumber(id) {
  const n2 = Number(id.replace(/^\D+/, ""));
  return Number.isFinite(n2) ? n2 : Number.MAX_SAFE_INTEGER;
}
function byRank(a, b) {
  const ra = isValidRank(a.rank) ? a.rank : null;
  const rb = isValidRank(b.rank) ? b.rank : null;
  if (ra && rb && ra !== rb) return compareRanks(ra, rb);
  if (ra && !rb) return -1;
  if (!ra && rb) return 1;
  return taskNumber(a.id) - taskNumber(b.id);
}
function isMoney(assignee) {
  return (assignee ?? "").trim().toLowerCase() === ASSIGNEE_MONEY.toLowerCase();
}
function isUsersTicket(assignee) {
  const name = (assignee ?? "").trim().toLowerCase();
  return name === ASSIGNEE_HUMAN.toLowerCase() || isMoney(assignee);
}
var BACKLOG_QUIET_MINUTES = 10;
function readyForBacklogCheck(task, since, now) {
  if (task.backlogChecked) return false;
  if (task.created && task.created.slice(0, 10) < since) return false;
  return now - (task.changedAt ?? 0) >= BACKLOG_QUIET_MINUTES * 6e4;
}
function readyInReview(task) {
  const list = task.checklist;
  return !!list && (list.open > (task.openForHuman ?? 0) || isChecklistComplete(list));
}
function pickNext(tasks, config, skip) {
  const columns = [...config.board.columns].reverse();
  for (const column of columns) {
    const meta2 = config.board.columnMeta?.[column];
    if (!meta2?.aiWorks) continue;
    const role = resolveColumnRole(config, column);
    const candidates = tasks.filter((t) => !t.archived && t.status.toLowerCase() === column.toLowerCase()).filter((t) => !skip(t.id)).sort(byRank);
    for (const task of candidates) {
      if (role === "review") {
        if (!readyInReview(task)) continue;
      } else if (isUsersTicket(task.assignee) && role !== "active") continue;
      return { task, column };
    }
  }
  return { task: null };
}
function withDependencies(id, byId) {
  const seen = /* @__PURE__ */ new Set([id]);
  for (const current of seen) for (const dep of byId.get(current)?.dependsOn ?? []) seen.add(dep);
  return seen;
}
function crossingRun(id, running2, tasks, config) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const status = resolveDependencyStatus(tasks.map((t) => ({ id: t.id, status: t.status, archived: t.archived, depends_on: t.dependsOn })), config);
  const own = withDependencies(id, byId);
  for (const other of running2) {
    for (const shared of withDependencies(other, byId)) {
      if (own.has(shared) && (shared === other || shared === id || status.get(shared)?.resolved === false)) return other;
    }
  }
  return null;
}

// src/cli/lib/ki/control.ts
var LIMIT_GRACE_MS = 2 * 6e4;
var KiRunner = class {
  constructor(kandownDir, mode, settings, deps, vmDeps, backup, upgrade) {
    this.kandownDir = kandownDir;
    this.mode = mode;
    this.settings = settings;
    this.deps = deps;
    this.backup = backup;
    this.upgrade = upgrade;
    this.projectRoot = resolve15(kandownDir, "..");
    this.board = new Board(kandownDir, settings.claudeProjectsDir, deps);
    this.folders = new Folders(this.projectRoot, settings, deps);
    this.registry = new RunRegistry(settings.stateDir, claudeProjectKey(this.projectRoot));
    this.progress = new ProgressFile(settings.stateDir, claudeProjectKey(this.projectRoot));
    this.vm = settings.vm && vmDeps ? new VmPool([settings.vm, ...settings.moreVms ?? []], settings.stateDir, this.projectRoot, vmDeps) : null;
    this.fullTests = settings.fullTests && this.vm ? new FullTests(this.projectRoot, settings, settings.fullTests, deps, new Github(deps, settings.backup?.tokenFile), this.vm, this.board.failureTickets(), (name) => this.closeVm(name)) : null;
    this.sources = settings.sources ?? { claude: 1 };
    this.maxParallel = settings.maxParallelSessions ?? Object.values(this.sources).reduce((sum, n2) => sum + n2, 0);
  }
  kandownDir;
  mode;
  settings;
  deps;
  backup;
  upgrade;
  projectRoot;
  board;
  folders;
  registry;
  progress;
  /** The VMs of ki.json, one or two (t215). */
  vm;
  /** t158: null = off (no "volltests" in ki.json or no VM). */
  fullTests;
  /** Runs at the same time per source (t107 Q.31). */
  sources;
  /** Runs at the same time over all sources (t130 Q.1). */
  maxParallel;
  /** Tickets not to take again in this run of the script (state "error"). */
  skipped = /* @__PURE__ */ new Set();
  /** Tickets to take again only after this time (states "aborted", "vmCrashed"). */
  retryAfter = /* @__PURE__ */ new Map();
  /** Tickets this script paused because the VM was taken; the VM is not shut down while they wait (t123 Q.3). */
  waitingForVm = /* @__PURE__ */ new Set();
  /** Runs of a source wait until this time (state "paused", usage limit; t107 Q.30: per source). */
  pausedUntil = /* @__PURE__ */ new Map();
  /** Tickets resumed after a usage limit that have not answered since (t168): no second try right away. */
  limitTried = /* @__PURE__ */ new Set();
  /** Tickets that wait because they cross a run, with that run's ticket (t130); said once in the terminal. */
  crossing = /* @__PURE__ */ new Map();
  active = /* @__PURE__ */ new Map();
  /** Runs including what follows their end (the VM is tidied up); longer than `active` (t173). */
  unfinished = /* @__PURE__ */ new Set();
  onStatus = () => {
  };
  /** The runs that are on right now. */
  runs() {
    return [...this.active.values()].map((a) => a.info);
  }
  /** The status line of the terminal: one line per run that is on (t107 Q.37 C). */
  statusLines() {
    const now = this.deps.now();
    return [...this.active.values()].map(({ info: info2, lastStep }) => runStatusLine({
      ticket: info2.ticket,
      since: info2.since,
      // 📖 The same number the run's row gets at the end.
      output: this.board.sessionRecord(info2.ticket, { id: info2.sessionId, run: info2.since }, NOTES.running).output,
      lastStep
    }, now));
  }
  /** Ends every run that is on (the sessions stay; state "abgebrochen", resumed later). */
  stopRuns() {
    for (const run2 of this.active.values()) run2.handle?.stop();
  }
  /** t168: ends runs that still wait although the time of the usage limit is over; their sessions are resumed. */
  endHungRuns() {
    const now = this.deps.now().getTime();
    for (const { info: info2, limit, handle } of this.active.values()) {
      if (!limit.wait || limit.hang || now < Math.max(limit.wait.until, limit.wait.since) + LIMIT_GRACE_MS) continue;
      limit.hang = new Date(limit.wait.until);
      this.deps.log(`${info2.ticket}: Nutzungslimit war bis ${hhmm(limit.hang)}, Claude Code wartet immer noch: Lauf wird beendet und die Session fortgesetzt`);
      handle?.stop();
    }
  }
  /** t168: until when the source is held by the usage limit, by an ended run or by one that is waiting now. Null: free. */
  limitOf(source) {
    const now = this.deps.now().getTime();
    const waiting = [...this.active.values()].flatMap((a) => a.info.source === source && a.limit.wait ? [a.limit.wait.until] : []);
    const ended = this.pausedUntil.get(source);
    if (ended !== void 0 && now < ended) waiting.push(ended);
    return waiting.length ? Math.max(...waiting) : null;
  }
  /**
   * t168: a time that is already over allows one try at once. When that try gets no answer either, the reported
   * time is worth nothing and the next one comes after FALLBACK_PAUSE_MINUTES, not in an endless loop of restarts.
   */
  planLimitWait(id, outcome) {
    const now = this.deps.now().getTime();
    if (!outcome.waitUntil) return;
    if (outcome.waitUntil.getTime() > now) {
      this.limitTried.delete(id);
      return;
    }
    if (this.limitTried.has(id)) {
      outcome.waitUntil = new Date(now + FALLBACK_PAUSE_MINUTES * 6e4);
      outcome.note = pausedNote(outcome.waitUntil);
    }
    this.limitTried.add(id);
  }
  runningOf(source) {
    return [...this.active.values()].filter((a) => a.info.source === source).length;
  }
  freeSlot(source) {
    const used = new Set([...this.active.values()].filter((a) => a.info.source === source).map((a) => a.slot));
    let slot = 1;
    while (used.has(slot)) slot++;
    return slot;
  }
  /** PID file without a live process → "abgebrochen"; the ticket is resumed later. Returns tickets with a live run. */
  async recoverAborted() {
    const live = new Set(this.active.keys());
    for (const file of this.registry.all()) {
      if (this.active.has(file.ticket)) continue;
      if (this.deps.isClaudeAlive(file.pid)) {
        live.add(file.ticket);
        continue;
      }
      const rows = parseSessions(this.board.readTask(file.ticket)?.sessions).filter((r) => r.id === file.sessionId);
      const latest = rows[rows.length - 1];
      const key = { id: file.sessionId, run: latest && !latest.run ? void 0 : file.started };
      await this.board.noteSession(file.ticket, key, NOTES.aborted);
      const lastMessage = this.progress.read(file.ticket).filter((line) => line.kind === "message").pop()?.text;
      await this.board.addComment(file.ticket, `Lauf ${NOTES.aborted}, wird fortgesetzt.${lastMessage ? ` Letzte Meldung der KI: ${lastMessage}` : ""}`);
      this.progress.remove(file.ticket);
      this.registry.remove(file.ticket);
      this.vm?.endOfRun(file.ticket);
      this.deps.log(`${file.ticket}: letzter Lauf wurde abgebrochen (Prozess ${file.pid} l\xE4uft nicht mehr), wird fortgesetzt`);
    }
    return live;
  }
  /** What follows a state, from the table: skip, retry later, the source waits, wait for the VM. */
  follow(id, outcome, source) {
    const again = STATES[outcome.kind].again;
    this.waitingForVm.delete(id);
    if (again === "afterRestart") this.skipped.add(id);
    if (again === "afterPoll") this.retryAfter.set(id, this.deps.now().getTime() + this.settings.pollSeconds * 1e3);
    if (again === "afterWait" && outcome.waitUntil) this.pausedUntil.set(source, Math.max(outcome.waitUntil.getTime(), this.pausedUntil.get(source) ?? 0));
    if (again === "afterVmFree") this.waitingForVm.add(id);
  }
  /** Block 4 between the passes: frees a VM left over, checks the owner's VM, shuts an unused VM down. */
  async vmTick() {
    await this.vm?.tick(new Set(this.active.keys()), (ticket) => this.active.get(ticket)?.handle?.stop(), this.finishedCheck(), this.pausedCheck());
  }
  /** t123, t159: folders and branches of tickets in Done and archived ones. True when a ticket was moved meanwhile. */
  async cleanFolders(tasks) {
    let moved = false;
    await this.folders.cleanup(tasks.filter((t) => !this.active.has(t.id)), (c2) => this.board.roleOf(c2), {
      unchanged: (task) => {
        const now = this.board.readTask(task.id);
        return !!now && !this.active.has(task.id) && now.status === task.status && now.archived === task.archived;
      },
      giveBack: async (id, missing) => {
        moved = true;
        await this.board.giveBack(id, missing);
      },
      comment: (id, text) => this.board.addComment(id, text)
    });
    return moved;
  }
  /** Tickets with a run on, also one a crashed script left behind: their files in the VM stay. */
  isRunning(ticket) {
    return this.active.has(ticket) || this.registry.all().some((file) => file.ticket === ticket && this.deps.isClaudeAlive(file.pid));
  }
  /** t159: the tickets whose build folders may go when the VM is short of space: known on the board, no run on. */
  pausedCheck() {
    const known = new Set(this.board.readTasks().map((t) => t.id));
    return (id) => known.has(id) && !this.isRunning(id);
  }
  /** t123: is this ticket through? The board is read once, at the first question. */
  finishedCheck() {
    let tasks = null;
    return (id) => {
      tasks ??= new Map(this.board.readTasks().map((t) => [t.id, t]));
      const task = tasks.get(id);
      return !!task && !this.active.has(id) && this.folders.isFinished(task, (c2) => this.board.roleOf(c2));
    };
  }
  /** t123 Q.3: the script ends; no ticket gets the VM any more, so nobody is waited for. */
  async stopVmAtExit() {
    if (!this.vm) return;
    await this.cleanFolders(this.board.readTasks());
    await this.vm.tidyAndClose(this.finishedCheck(), this.pausedCheck());
  }
  /** t123 Q.3: tidies the VM of this name up and shuts it down, unless a ticket waits for one. */
  async closeVm(name) {
    if (!this.vm || this.waitingForVm.size > 0) return;
    await this.cleanFolders(this.board.readTasks());
    await this.vm.tidyAndClose(this.finishedCheck(), this.pausedCheck(), name);
  }
  /** Prepares and starts the run of a ticket; the promise resolves with its state at the end. */
  async launch(task, column, stopAt, usedBefore, source, slot) {
    const config = this.board.config();
    const model = task.model ?? this.settings.model;
    const effort = task.effort ?? this.settings.effort;
    const eurPerUsd = config.agent?.eurPerUsd;
    const merge = this.board.roleOf(column) === "review";
    const active = merge || this.board.roleOf(column) === "active";
    const mergeWhenComplete = !merge && active && config.board.columns.some((c2) => this.board.roleOf(c2) === "review" && config.board.columnMeta?.[c2]?.aiWorks === true);
    const sessions2 = parseSessions(task.sessions);
    const latest = sessions2[sessions2.length - 1];
    const check2 = this.board.roleOf(column) === "backlog";
    const resume = !!latest && (check2 || !isBacklogCheckNote(latest.note));
    const sessionId = resume ? latest.id : this.deps.newSessionId();
    let folders;
    try {
      folders = merge ? this.folders.prepareWorktrees(task, false) : this.folders.prepare(task, active, slot);
    } catch (e) {
      const outcome = { kind: "error", note: `abgebrochen: ${e.message}` };
      await this.board.applyState(task.id, outcome, latest ?? null, active);
      this.follow(task.id, outcome, source);
      this.deps.log(`${task.id}: ${outcome.note}`);
      return { kind: "done", outcome };
    }
    const since = this.deps.now().toISOString();
    await this.board.markRunning(task.id, { id: sessionId, run: since });
    const prompt = buildPrompt2({
      id: task.id,
      column,
      instructions: config.board.columnMeta?.[column]?.instructions,
      resume,
      folders,
      extra: check2 ? void 0 : this.vm?.promptLines(folders, task.id),
      merge,
      openItems: merge && !isChecklistComplete(task.checklist),
      mergeWhenComplete,
      backlogCheck: check2,
      afterBacklogCheck: active && !merge && !resume && task.backlogChecked,
      projectRoot: this.projectRoot
    });
    const mcpConfig = writeMcpConfig({
      projectRoot: this.projectRoot,
      kandownDir: this.kandownDir,
      stateDir: this.settings.stateDir,
      serverName: this.settings.mcpServer,
      fileKey: `${claudeProjectKey(this.projectRoot)}-${task.id}`,
      replace: this.vm ? { [this.vm.server]: { ...this.vm.brokerEntry({ ticket: task.id, sessionId, kandownDir: this.kandownDir }) } } : void 0,
      remove: this.vm?.vms.map((v) => v.vm.server)
    });
    const cwdLabel = folders[0]?.path ?? this.settings.worktreeRoot;
    this.deps.log(`${task.id}: ${resume ? "setze Session fort" : "starte neue Session"} ${sessionId.slice(0, 8)}\u2026 in ${cwdLabel} (Modus ${this.mode}, ${model}, ${effort}, bisher ${usedBefore.toFixed(2)} \u20AC von ${(stopAt / 2).toFixed(2)} \u20AC)`);
    this.progress.start(task.id, prompt, this.deps.now());
    this.deps.log(`${task.id}: Protokoll mit Auftrag und Befehlen: ${this.progress.logPath(task.id)}`);
    const limit = { wait: null };
    const started = startRun({
      ticket: task.id,
      prompt,
      mode: this.mode,
      resume,
      sessionId,
      folders,
      fallbackCwd: this.settings.worktreeRoot,
      mcpConfig,
      usedBefore,
      stopAt,
      eurPerUsd,
      spentFromLog: (id) => {
        const row = readSessionRecord(this.settings.claudeProjectsDir, id, { eurPerUsd });
        return row ? usedEur([...sessions2.filter((s) => s.id !== id), row], eurPerUsd) : null;
      },
      model,
      effort
    }, {
      onUsagePause: (current, until) => {
        if (limit.wait?.until !== until.getTime()) limit.wait = { until: until.getTime(), since: this.deps.now().getTime() };
        if (until.getTime() > this.deps.now().getTime()) this.limitTried.delete(task.id);
        this.deps.log(`${task.id}: Nutzungslimit, Claude Code wartet bis ${hhmm(until)}`);
        return this.board.noteSession(task.id, { id: current, run: since }, pausedNote(until));
      },
      onUsageResume: (current) => this.board.noteSession(task.id, { id: current, run: since }, NOTES.running),
      onOffline: (current) => {
        this.deps.log(`${task.id}: keine Verbindung zum API-Server, Claude Code versucht es weiter`);
        return this.board.noteSession(task.id, { id: current, run: since }, NOTES.offline);
      },
      onOnline: (current) => {
        this.deps.log(`${task.id}: Verbindung wieder da`);
        return this.board.noteSession(task.id, { id: current, run: since }, NOTES.running);
      },
      onAnswer: () => {
        limit.wait = null;
        this.limitTried.delete(task.id);
      },
      onProgress: (line) => {
        this.progress.add(task.id, { ...line, at: this.deps.now().toISOString() });
        const entry2 = this.active.get(task.id);
        if (entry2 && line.kind === "step") entry2.lastStep = line.text;
      }
    }, this.deps);
    this.registry.write({ pid: started.handle.pid, ticket: task.id, sessionId, kandownDir: this.kandownDir, started: since });
    const entry = {
      info: { ticket: task.id, sessionId, since, source },
      slot,
      merge,
      handle: started.handle,
      limit,
      done: Promise.resolve(null)
    };
    this.active.set(task.id, entry);
    entry.done = (async () => {
      let hadVm = null;
      let ended = null;
      try {
        const end = await started.end;
        hadVm = this.vm?.nameFor(task.id) ?? null;
        const vmEnd = this.vm?.endOfRun(task.id) ?? null;
        const after = this.board.readTask(task.id);
        const statusAfter = after?.status ?? task.status;
        const outcome = endState({ ...end, vm: vmEnd, limitHang: limit.hang }, task.status, statusAfter, (c2) => this.board.roleOf(c2), this.deps.now());
        if (outcome.kind === "paused") this.planLimitWait(task.id, outcome);
        if (merge && outcome.kind === "questions") outcome.note = NOTES.notMerged;
        if (merge && outcome.kind === "noMove" && after?.openForHuman && !readyInReview(after)) Object.assign(outcome, { kind: "review", note: NOTES.waitsForHuman });
        if (check2 && outcome.kind === "noMove") Object.assign(outcome, { kind: "checked", note: NOTES.checked });
        if (check2 && outcome.kind === "questions") outcome.note = NOTES.checkedQuestions;
        const finished = this.board.roleOf(statusAfter) === "terminal";
        if ((merge || finished) && outcome.kind === "limit") outcome.kind = "limitReview";
        if (end.sessionId !== sessionId) await this.board.renameSession(task.id, sessionId, end.sessionId);
        await this.board.applyState(task.id, outcome, this.board.sessionRecord(task.id, { id: end.sessionId, run: since }, outcome.note), active);
        if (check2 && ["checked", "questions", "review", "moved"].includes(outcome.kind)) await this.board.markBacklogChecked(task.id);
        this.progress.remove(task.id);
        if (end.lastAssistantText && (outcome.kind === "noMove" || outcome.kind === "aborted" || outcome.kind === "error")) {
          await this.board.addComment(task.id, `${outcome.note}. Letzte Meldung der KI: ${end.lastAssistantText}`);
        }
        if ((merge || finished) && STATES[outcome.kind].colour === "green") {
          const problems = this.folders.updateMain(task);
          for (const problem of problems) this.deps.log(`${task.id}: ${problem}`);
          if (problems.length) await this.board.addComment(task.id, problems.join("\n"));
        }
        this.registry.remove(task.id);
        this.follow(task.id, outcome, source);
        this.deps.log(`${task.id}: ${outcome.note}`);
        ended = outcome;
        return outcome;
      } finally {
        this.active.delete(task.id);
        this.emitStatus();
        if (hadVm && ended && STATES[ended.kind].colour === "green") await this.closeVm(hadVm);
      }
    })();
    const settled = entry.done.catch(() => void 0).then(() => this.unfinished.delete(settled));
    this.unfinished.add(settled);
    this.emitStatus();
    return { kind: "started", ticket: task.id, done: entry.done };
  }
  /** Fills one free place of a source: pick, check, start. */
  async startNext(source) {
    const now = this.deps.now().getTime();
    if (this.limitOf(source) !== null) return { kind: "paused" };
    this.pausedUntil.delete(source);
    const live = await this.recoverAborted();
    if (live.size >= this.maxParallel) return { kind: "idle" };
    let tasks = this.board.readTasks();
    if (await this.cleanFolders(tasks)) tasks = this.board.readTasks();
    const merging = [...this.active.values()].some((a) => a.merge);
    const inReview = new Set(tasks.filter((t) => this.board.roleOf(t.status) === "review").map((t) => t.id));
    const eurPerUsd = this.board.config().agent?.eurPerUsd;
    const blocked = new Set(tasks.filter((t) => inReview.has(t.id) && isMoney(t.assignee) && !checkStart(t, this.settings.eurLimit, eurPerUsd).ok).map((t) => t.id));
    const config = this.board.config();
    const since = this.settings.backlogSince ?? DEFAULT_BACKLOG_SINCE;
    const notForCheck = new Set(tasks.filter((t) => this.board.roleOf(t.status) === "backlog" && !readyForBacklogCheck(t, since, now)).map((t) => t.id));
    const forVm = new Set(tasks.filter((t) => isVmWaitNote(parseSessions(t.sessions).pop()?.note)).map((t) => t.id));
    const crossed = /* @__PURE__ */ new Map();
    const next = () => pickNext(tasks, config, (id) => live.has(id) || crossed.has(id) || merging && inReview.has(id) || blocked.has(id) || notForCheck.has(id) || this.skipped.has(id) || (this.retryAfter.get(id) ?? 0) > now || forVm.has(id) && !!this.vm?.busyFor(id));
    let pick = next();
    while (pick.task) {
      const other = crossingRun(pick.task.id, live, tasks, config);
      if (!other) break;
      crossed.set(pick.task.id, other);
      if (this.crossing.get(pick.task.id) !== other) this.deps.log(`${pick.task.id}: wartet, bis der Lauf von ${other} fertig ist (die Tickets oder ihre Abh\xE4ngigkeiten kreuzen sich)`);
      pick = next();
    }
    this.crossing.clear();
    for (const [id, other] of crossed) this.crossing.set(id, other);
    if (!pick.task || !pick.column) return { kind: "idle" };
    const task = pick.task;
    const check2 = checkStart(task, this.settings.eurLimit, eurPerUsd);
    if (!check2.ok) {
      const review = inReview.has(task.id);
      if (review) check2.outcome.kind = "limitReview";
      const sessions2 = parseSessions(task.sessions);
      await this.board.applyState(task.id, check2.outcome, sessions2[sessions2.length - 1] ?? null, true);
      this.follow(task.id, check2.outcome, source);
      this.deps.log(`${task.id}: \u20AC-Grenze \xFCberschritten (${check2.used.toFixed(2)} \u20AC von ${check2.limit.toFixed(2)} \u20AC) \u2192 ${review ? "bleibt in Review, Money" : "Todo"}`);
      return { kind: "done", outcome: check2.outcome };
    }
    return this.launch(task, pick.column, check2.stopAt, check2.used, source, this.freeSlot(source));
  }
  /** One ticket from start to end (the first source with a free place). Returns what it did, for the tests. */
  async step() {
    await this.vmTick();
    const source = Object.entries(this.sources).find(([name, count]) => this.runningOf(name) < count)?.[0];
    if (!source) return "idle";
    const start2 = await this.startNext(source);
    if (start2.kind === "started") return (await start2.done).kind;
    if (start2.kind === "done") return start2.outcome.kind;
    return start2.kind;
  }
  emitStatus(waiting) {
    const runs = this.runs();
    this.onStatus(runs.length ? { activity: "l\xE4uft", runs } : { activity: waiting ?? "wartet: nichts zu tun" });
  }
  /**
   * Fills the free places of every source until stopped; on stop the runs on are awaited.
   * Returns the newer version to go on with (t173), or null when it was stopped.
   */
  async run(shouldStop = () => false) {
    let loggedPause = null;
    let announced = null;
    while (!shouldStop()) {
      await this.backup?.tick();
      if (shouldStop()) break;
      await this.vmTick();
      this.endHungRuns();
      let newer = this.upgrade?.pending() ?? null;
      if (!newer) this.fullTests?.tick();
      const limited = Object.keys(this.sources).some((source) => (this.pausedUntil.get(source) ?? 0) > this.deps.now().getTime());
      if (newer && this.unfinished.size === 0 && !this.fullTests?.running && !limited) {
        newer = this.upgrade?.pending(true) ?? null;
        if (newer) return newer;
      }
      if (newer && this.active.size > 0 && announced !== newer) {
        announced = newer;
        this.deps.log(`Neue Version ${newer} liegt bereit: kein neues Ticket mehr, Neustart nach ${[...this.active.keys()].join(" und ")}`);
      }
      let pausedTill = null;
      for (const [source, count] of Object.entries(this.sources)) {
        if (newer && this.limitOf(source) === null) continue;
        while (!shouldStop() && this.runningOf(source) < count) {
          const start2 = await this.startNext(source);
          if (start2.kind === "started" || start2.kind === "done") continue;
          if (start2.kind === "paused") {
            const till = this.limitOf(source) ?? this.deps.now().getTime();
            pausedTill = pausedTill === null ? till : Math.min(pausedTill, till);
          }
          break;
        }
      }
      if (shouldStop()) break;
      const now = this.deps.now().getTime();
      let wait = this.settings.pollSeconds * 1e3;
      if (pausedTill !== null) {
        if (loggedPause !== pausedTill) this.deps.log(`Nutzungslimit: warte bis ${hhmm(new Date(pausedTill))}`);
        loggedPause = pausedTill;
        this.emitStatus(`wartet: Nutzungslimit bis ${hhmm(new Date(pausedTill))}`);
        if (pausedTill > now) wait = Math.min(wait, Math.max(1e3, pausedTill - now));
      } else {
        this.emitStatus();
      }
      if (this.vm) wait = Math.min(wait, this.vm.checkSeconds * 1e3);
      await Promise.race([...[...this.active.values()].map((a) => a.done.catch((e) => this.deps.log(`${a.info.ticket}: Fehler am Ende des Laufs: ${e.message}`))), this.deps.sleep(wait)]);
    }
    await this.fullTests?.stop();
    await Promise.all([...this.active.values()].map((a) => a.done.catch(() => void 0)));
    return null;
  }
};

// src/cli/commands/ki.ts
init_updater();

// src/cli/lib/ki/upgrade.ts
init_updater();
import { spawnSync as spawnSync5 } from "child_process";
var Upgrade = class {
  constructor(deps) {
    this.deps = deps;
  }
  deps;
  /** Version whose program has started in the probe. */
  tested = null;
  /** Version already reported as not startable; said once, tried again on every pass. */
  refused = null;
  /** The newer version to go on with, or null. `again` repeats the probe, for the moment right before the restart. */
  pending(again = false) {
    const target = this.deps.installed();
    if (!target || semverGt(target, this.deps.running) <= 0) return null;
    if (!again && this.tested === target) return target;
    const problem = !this.deps.canRestart ? "diese Node-Version kann das Skript nicht selbst neu starten, bitte von Hand neu starten" : this.deps.probe() !== target ? "sie l\xE4sst sich nicht starten" : null;
    this.tested = problem ? null : target;
    if (problem && this.refused !== target) {
      this.refused = target;
      this.deps.log(`Neue Version ${target} liegt bereit, aber ${problem}. Das Skript arbeitet mit ${this.deps.running} weiter.`);
    }
    return this.tested;
  }
};
function restartArgs(args) {
  const kept = args.filter((arg, i) => !/^--ersetzen(=|$)/.test(arg) && !(arg === "true" && args[i - 1] === "--ersetzen"));
  return kept.includes("--no-update-check") ? kept : ["--no-update-check", ...kept];
}
var execve = () => process.execve;
function canReplaceProcess() {
  return typeof execve() === "function" && process.platform !== "win32";
}
function replaceProcess() {
  execve()?.call(process, process.execPath, [process.execPath, ...process.execArgv, process.argv[1], ...restartArgs(process.argv.slice(2))], process.env);
}
function realUpgradeDeps(log2) {
  return {
    running: getCurrentVersion(),
    installed: getInstalledVersion,
    probe() {
      const r = spawnSync5(process.execPath, [process.argv[1], "--version"], {
        encoding: "utf8",
        timeout: 15e3,
        env: { ...process.env, KANDOWN_NO_UPDATE: "1" }
      });
      return r.status === 0 ? (r.stdout ?? "").trim() : null;
    },
    canRestart: canReplaceProcess(),
    log: log2
  };
}

// src/cli/commands/ki.ts
var STATUS_LINE_MS = 5e3;
var sleepers = /* @__PURE__ */ new Set();
function sleep(ms) {
  return new Promise((done) => {
    const finish = () => {
      clearTimeout(timer);
      sleepers.delete(finish);
      done();
    };
    const timer = setTimeout(finish, ms);
    sleepers.add(finish);
  });
}
function wakeAll() {
  for (const finish of [...sleepers]) finish();
}
function claudeVersion(bin) {
  const r = spawnSync6(bin, ["--version"], { encoding: "utf8", timeout: 15e3 });
  return r.status === 0 ? (r.stdout ?? "").trim() : "";
}
function realKiDeps(claudeBin, terminal = new StatusLine(process.stderr)) {
  return {
    now: () => /* @__PURE__ */ new Date(),
    sleep,
    spawnClaude(args, cwd, env, onLine) {
      if (!existsSync38(claudeBin)) claudeBin = findClaudeBin(resolveBinPath("claude"), void 0, claudeVersion) ?? claudeBin;
      const child = spawn12(claudeBin, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
      createInterface({ input: child.stdout }).on("line", onLine);
      createInterface({ input: child.stderr }).on("line", (line) => terminal.print(() => console.error(line)));
      const done = new Promise((resolveDone) => {
        child.on("error", () => resolveDone(null));
        child.on("close", (code) => resolveDone(code));
      });
      return { pid: child.pid ?? -1, stop: () => {
        child.kill("SIGTERM");
      }, done };
    },
    git(args, cwd) {
      const r = spawnSync6("git", args, { cwd, encoding: "utf8" });
      return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? String(r.error ?? "") };
    },
    gitRemote: spawnGit,
    lastName: userLastName(),
    isClaudeAlive(pid) {
      if (pid <= 0) return false;
      const r = spawnSync6("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" });
      return r.status === 0 && /claude/i.test(r.stdout ?? "");
    },
    newSessionId: () => randomUUID3(),
    log: (message, kind) => terminal.print(() => {
      if (!kind) {
        console.error(`${c.blue}ki${c.reset} ${(/* @__PURE__ */ new Date()).toLocaleTimeString("de-DE")}  ${message}`);
        return;
      }
      const time = (/* @__PURE__ */ new Date()).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
      console.error(kind === "message" ? `${c.bold}${c.cyan}${time} ${message}${c.reset}` : `${c.dim}${time}   ${message}${c.reset}`);
    })
  };
}
async function spawnMcpClient(entry, timeoutMs) {
  const child = spawn12(entry.command, entry.args ?? [], { env: { ...process.env, ...entry.env ?? {} }, stdio: ["pipe", "pipe", "ignore"] });
  let ended = false;
  let nextId = 1;
  const pending = /* @__PURE__ */ new Map();
  const failAll = (why) => {
    for (const p of pending.values()) p.fail(new Error(why));
    pending.clear();
  };
  child.on("error", () => {
    ended = true;
    failAll("Server nicht gestartet");
  });
  child.on("close", () => {
    ended = true;
    failAll("Server beendet");
  });
  child.stdin.on("error", () => {
  });
  createInterface({ input: child.stdout }).on("line", (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (typeof message.id !== "number") return;
    const waiting = pending.get(message.id);
    if (!waiting) return;
    pending.delete(message.id);
    if (message.error) waiting.fail(new Error(message.error.message ?? "Fehler"));
    else waiting.ok(message.result);
  });
  const client = {
    request(method, params, ms = 3e4) {
      if (ended) return Promise.reject(new Error("Server beendet"));
      const id = nextId++;
      return new Promise((ok, fail2) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          fail2(new Error(`keine Antwort auf ${method}`));
        }, ms);
        pending.set(id, { ok: (v) => {
          clearTimeout(timer);
          ok(v);
        }, fail: (e) => {
          clearTimeout(timer);
          fail2(e);
        } });
        child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params: params ?? {} }) + "\n");
      });
    },
    notify(method, params) {
      if (!ended) child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params: params ?? {} }) + "\n");
    },
    close() {
      if (!ended) child.kill("SIGTERM");
    },
    alive: () => !ended
  };
  try {
    await client.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "kandown-ki", version: "1" }
    }, timeoutMs);
    client.notify("notifications/initialized");
    return client;
  } catch {
    client.close();
    return null;
  }
}
function tartRunArgs(name, dirs) {
  return ["run", name, "--no-audio", "--no-graphics", ...dirs.map((d) => `--dir=${d}`)];
}
function realVmDeps(log2) {
  const tart = resolveBinPath("tart") ?? "/opt/homebrew/bin/tart";
  const runningVms = () => {
    const r = spawnSync6(tart, ["list", "--format", "json"], { encoding: "utf8", timeout: 2e4 });
    try {
      const list = JSON.parse(r.stdout ?? "[]");
      return list.filter((vm) => String(vm.State).toLowerCase() === "running").map((vm) => String(vm.Name));
    } catch {
      return [];
    }
  };
  return {
    now: () => /* @__PURE__ */ new Date(),
    log: log2,
    startVm(name, dirs) {
      const child = spawn12(tart, tartRunArgs(name, dirs), { detached: true, stdio: "ignore" });
      child.on("error", (e) => log2(`VM ${name} nicht gestartet: ${e.message}`));
      child.unref();
    },
    stopVm(name) {
      spawnSync6(tart, ["stop", name], { encoding: "utf8", timeout: 9e4 });
    },
    isVmRunning: (name) => runningVms().includes(name),
    runningCount: () => runningVms().length,
    connect: spawnMcpClient,
    isProcessAlive(pid) {
      if (pid <= 0) return false;
      try {
        process.kill(pid, 0);
        return true;
      } catch (e) {
        return e.code === "EPERM";
      }
    },
    sleep: (ms) => new Promise((done) => setTimeout(done, ms))
  };
}
async function cmdBroker(rawArgs) {
  const args = parseArgs(rawArgs);
  const kandownDir = resolve16(typeof args.flags.path === "string" ? args.flags.path : ".kandown");
  const settings = loadKiSettings(kandownDir);
  const ticket = typeof args.flags.ticket === "string" ? args.flags.ticket : "";
  const sessionId = typeof args.flags.session === "string" ? args.flags.session : "";
  const projectRoot = resolve16(kandownDir, "..");
  const names = typeof args.flags.vms === "string" ? args.flags.vms.split(",") : null;
  const vms = usableVms(settings, projectRoot).filter((vm) => names ? names.includes(vm.name) : vm === settings.vm);
  if (!vms.length || !ticket) {
    process.stderr.write("kandown ki vermittler: keine VM in .kandown/ki.json oder kein Ticket\n");
    process.exit(1);
  }
  const log2 = (message) => {
    process.stderr.write(`ki-vm ${message}
`);
  };
  const send = (message) => {
    process.stdout.write(JSON.stringify(message) + "\n");
  };
  const broker = new VmBroker(vms, settings.stateDir, {
    ticket,
    sessionId,
    projectRoot,
    worktreeRoot: settings.worktreeRoot,
    pid: process.pid
  }, realVmDeps(log2), send);
  const lines = createInterface({ input: process.stdin });
  const open2 = /* @__PURE__ */ new Set();
  lines.on("line", (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    const job = broker.handle(message).then((reply) => {
      if (reply) send(reply);
    }).catch((e) => log2(String(e)));
    open2.add(job);
    void job.finally(() => open2.delete(job));
  });
  await new Promise((done) => lines.on("close", () => done()));
  await Promise.all(open2);
  broker.close();
}
function realInstanceDeps() {
  return {
    pid: process.pid,
    now: () => /* @__PURE__ */ new Date(),
    isScriptAlive(pid) {
      if (pid <= 0) return false;
      const r = spawnSync6("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" });
      return r.status === 0 && /\bki\b/.test(r.stdout ?? "");
    },
    sendStop(pid) {
      try {
        process.kill(pid, "SIGTERM");
      } catch {
      }
    },
    sleep: (ms) => new Promise((done) => setTimeout(done, ms))
  };
}
async function cmdKi(rawArgs) {
  if (rawArgs[0] === "vermittler") return cmdBroker(rawArgs.slice(1));
  const { kandownDir } = ensureKandownDir(rawArgs);
  const args = parseArgs(rawArgs);
  const mode = typeof args.flags.modus === "string" ? args.flags.modus : "";
  if (!(mode in PERMISSION_MODE)) {
    err("Bitte den Modus angeben: kandown ki --modus vorsichtig | auto | alles");
    err("  vorsichtig: Dateien \xE4ndern ohne R\xFCckfrage, andere Befehle nur, wenn in den Einstellungen erlaubt");
    err("  auto:       eine Pr\xFCfung l\xE4sst gew\xF6hnliche Befehle durch, ungew\xF6hnliche nicht");
    err("  alles:      alles ohne R\xFCckfrage (innerhalb der Sandbox)");
    process.exit(1);
  }
  const claudeBin = findClaudeBin(resolveBinPath("claude"), void 0, claudeVersion);
  if (!claudeBin) {
    err("Claude Code nicht gefunden: weder der Befehl \u201Eclaude\u201C noch ~/.local/bin/claude, ~/.claude/local/claude oder die VS-Code-Erweiterung (~/.vscode/extensions/anthropic.claude-code-\u2026).");
    process.exit(1);
  }
  const settings = loadKiSettings(kandownDir);
  const instance = new Instance(settings.stateDir, resolve16(kandownDir, ".."), realInstanceDeps());
  const replace = args.flags.ersetzen === true || args.flags.ersetzen === "true";
  if (replace) info("Beende die laufende Instanz (ihr Lauf wird angehalten und sp\xE4ter fortgesetzt) \u2026");
  const lock = replace ? await instance.replace(mode) : instance.acquire(mode);
  if (!lock.ok) {
    for (const line of describeInstance(lock.other, mode)) err(line);
    if (replace) err("Die laufende Instanz hat sich nicht beendet.");
    process.exit(1);
  }
  for (const name of settings.unknownSources ?? []) {
    err(`Quelle \u201E${name}\u201C aus ki.json kann das Skript noch nicht starten; sie wird \xFCbergangen.`);
  }
  const vms = usableVms(settings, resolve16(kandownDir, ".."));
  for (const vm of [...settings.vm ? [settings.vm] : [], ...settings.moreVms ?? []]) {
    if (!vms.includes(vm)) err(`VM: Server \u201E${vm.server}\u201C steht nicht in der .mcp.json des Projekts; ${vms.length ? `die VM ${vm.name} wird nicht genutzt` : "die L\xE4ufe bekommen keine VM"}.`);
  }
  if (vms.length) info(`VMs: ${vms.map((vm) => vm.name).join(", ")} (ki.json "vm")`);
  settings.vm = vms[0];
  settings.moreVms = vms.slice(1);
  info(`\u20AC-Grenze je Ticket: ${settings.eurLimit.toFixed(2)} \u20AC (ki.json "euroGrenze"), Modell ${settings.model}, Aufwand ${settings.effort}; ein Ticket kann eigene Werte haben.`);
  if (loadConfig(kandownDir).agent?.eurPerUsd === void 0) {
    info("\u201EEuro per US dollar\u201C fehlt in den Settings: 1 $ z\xE4hlt als 1 \u20AC.");
  }
  const terminal = new StatusLine(process.stderr);
  const kiDeps = realKiDeps(claudeBin, terminal);
  const backup = settings.backup ? new DailyBackup(resolve16(kandownDir, ".."), settings, settings.backup, realBackupDeps(kiDeps.now, kiDeps.log, rewriteTicketText)) : void 0;
  info(settings.backup ? `T\xE4gliche Sicherung der Tickets: ${String(settings.backup.hour).padStart(2, "0")}:${String(settings.backup.minute).padStart(2, "0")} Uhr oder beim n\xE4chsten Start danach.` : "T\xE4gliche Sicherung der Tickets: aus (\u201Esicherung\u201C mit name, email und tokenDatei fehlt in ki.json).");
  info(settings.fullTests ? `Volle Tests von ${settings.fullTests.repo.key}: ${String(settings.fullTests.hour).padStart(2, "0")}:${String(settings.fullTests.minute).padStart(2, "0")} Uhr oder beim n\xE4chsten Start danach, nur bei ge\xE4ndertem Code; release-candidate samstags 09:00 Uhr.` : "Volle Tests: aus (\u201Evolltests\u201C mit befehl oder die VM fehlt in ki.json).");
  const runner = new KiRunner(kandownDir, mode, settings, kiDeps, vms.length ? realVmDeps(kiDeps.log) : void 0, backup, new Upgrade(realUpgradeDeps(kiDeps.log)));
  const showStatus = () => {
    if (!process.stderr.isTTY) return;
    try {
      terminal.update(runner.statusLines());
    } catch {
    }
  };
  runner.onStatus = (status) => {
    instance.update(status);
    showStatus();
  };
  const places = Object.entries(runner.sources).map(([name, count]) => `${count} \xD7 ${name}`).join(", ") || "keine";
  info(`kandown ki l\xE4uft im Modus \u201E${mode}\u201C (L\xE4ufe gleichzeitig: h\xF6chstens ${runner.maxParallel}, ki.json "max_parallel_sessions"; Quellen: ${places}). Beenden mit Ctrl+C. Ordner der KI: ${settings.worktreeRoot}`);
  info(`Claude Code: ${claudeBin} (${claudeVersion(claudeBin) || "Version unbekannt"})`);
  let stop = false;
  let replaced = false;
  process.on("SIGINT", () => {
    if (stop) {
      terminal.update([]);
      instance.release();
      process.exit(130);
    }
    stop = true;
    wakeAll();
    terminal.print(() => info("Wird beendet, sobald die laufenden L\xE4ufe fertig sind (nochmal Ctrl+C: sofort)."));
  });
  process.on("SIGTERM", () => {
    stop = true;
    replaced = true;
    runner.stopRuns();
    wakeAll();
    terminal.print(() => info("Wird von einer neuen Instanz ersetzt."));
  });
  const statusTimer = setInterval(showStatus, STATUS_LINE_MS);
  try {
    const newer = await runner.run(() => stop);
    if (newer && !stop) {
      clearInterval(statusTimer);
      terminal.update([]);
      kiDeps.log(`Neue Version ${newer} (bisher ${getCurrentVersion()}): Das Skript startet sich neu.`);
      replaceProcess();
    }
    if (!replaced) await runner.stopVmAtExit();
  } finally {
    clearInterval(statusTimer);
    terminal.update([]);
    instance.release();
  }
}

// src/cli/lib/plugin-cli.ts
import { spawn as spawn13 } from "child_process";
import { existsSync as existsSync43, readFileSync as readFileSync39 } from "fs";
import { basename as basename21, join as join51 } from "path";

// src/lib/extensions/agent-brief.ts
var EXTENSION_AGENT_BRIEF = "# Kandown plugin brief (for coding agents)\n\n<!-- Generated by scripts/build-extension-brief.js from src/lib/extensions/types.ts.\n     Do not edit by hand: run `pnpm extension-brief`. -->\n\nYou are writing a **kandown plugin**. This document is the complete contract.\nEverything below is extracted from the shipped type definitions, so it matches\nthe runtime you will be loaded into. Read it once, write the code, then run the\nloop at the bottom until it is green.\n\n## 1. What a plugin is\n\nA directory under `.kandown/extensions/<id>/` containing:\n\n| File | Required | Purpose |\n|---|---|---|\n| `manifest.json` | yes | identity, permissions, display hints |\n| `index.ts` | yes | the Node entry, loaded with jiti (no build step in dev) |\n| `index.js` | to ship | bundled entry, the only thing the browser can execute |\n| `web.tsx` / `web.js` | panels only | the panel module, bundled the same way |\n| `README.md` | no | human documentation |\n\n`index.ts` default-exports a factory. It is called once at load, it registers\ncontributions, and it must not do slow or throwing work at module scope.\n\n```typescript\nimport type { KandownExtensionAPI } from 'kandown';\n\nexport default function (kd: KandownExtensionAPI) {\n  // register here\n}\n```\n\n## 2. The API you are handed\n\n```typescript\nexport interface KandownExtensionAPI {\n  readonly id: string;\n  contributeField(def: FieldContribution): void;\n  contributeWebPanel(def: WebPanelContribution): void;\n  contributeCommand(name: string, def: CommandContribution): void;\n  contributeGate(def: GateContribution): void;\n  contributeSync(def: SyncContribution): void;\n  on(event: 'task:afterCreate' | 'task:afterMove' | 'task:afterArchive' | 'board:load', handler: LifecycleHandler): void;\n}\n```\n\nContribution shapes, verbatim:\n\n```typescript\nexport interface FieldContribution {\n  key: string;\n  label: string;\n  type: FieldType;\n  options?: { value: string; label: string }[];\n  badge?: (value: unknown, task: TaskLike) => string | null;\n  editorComponentId?: string;\n}\n\nexport interface WebPanelContribution {\n  id: string;\n  title: string;\n  entry: string;\n  icon?: string;\n}\n\nexport interface CommandContribution {\n  name: string;\n  description?: string;\n  handler: (args: string, ctx: ExtensionCommandContext) => void | Promise<void>;\n}\n\nexport interface GateContribution {\n  id?: string;\n  on: 'task:beforeMove' | 'task:beforeCreate' | 'task:beforeArchive' | 'task:beforeDelete';\n  to?: string;\n  handler: (event: GateEvent, ctx: ExtensionContext) => void | Promise<void | GateVerdict>;\n}\n\nexport interface SyncContribution {\n  id?: string;\n  on: 'task:afterMove' | 'task:afterCreate' | 'task:afterArchive';\n  to?: string;\n  handler: (event: TaskEvent, ctx: ExtensionContext) => void | Promise<void>;\n}\n\nexport interface GateVerdict {\n  block?: boolean;\n  reason?: string;\n}\n```\n\n## 3. The context handlers receive\n\n```typescript\nexport interface ExtensionContext {\n  extId: string;\n  signal?: AbortSignal;\n  board: {\n    readAll(): Promise<TaskLike[]>;\n    read(taskId: string): Promise<TaskLike | null>;\n  };\n  setField(taskId: string, key: string, value: unknown): Promise<void>;\n  log: {\n    info(msg: string): void;\n    warn(msg: string): void;\n    error(msg: string): void;\n  };\n  fetch?: typeof fetch;\n}\n\nexport interface TaskLike {\n  id: string;\n  frontmatter: Record<string, unknown>;\n  plugins?: Record<string, unknown>;\n}\n```\n\n`ctx.fetch` is present **only** when a `net:` permission is declared. `ctx.board`\nthrows without `read:tasks`. `ctx.setField` throws without\n`write:field:plugins.<id>.<key>` (a trailing `*` covers every key).\n\n## 4. Events\n\n| Kind | Names | Semantics |\n|---|---|---|\n| Gates (`contributeGate`) | `task:beforeMove`, `task:beforeCreate`, `task:beforeArchive`, `task:beforeDelete` | may veto by returning `{ block: true, reason }`; a throw is treated as no objection |\n| Syncs (`contributeSync`) | `task:afterMove`, `task:afterCreate`, `task:afterArchive` | fire and forget, after the file is written |\n| Lifecycle (`kd.on`) | `task:afterCreate`, `task:afterMove`, `task:afterArchive`, `board:load` | observation only, never blocks |\n\nBoth gates and syncs accept an optional `to` to restrict them to one target\ncolumn. A move is allowed only when **every** gate abstains or permits.\n\n## 5. Field types\n\n`string`, `number`, `boolean`, `date`, `select`. Scalars are persisted as strings and coerced back on read,\nso a `number` field reads back as a number. A `select` field must declare\n`options: [{ value, label }]`, and a value outside that list is rejected.\n\n## 6. Where your data lives\n\nOnly under `plugins.<id>.*` in the task frontmatter, opaque to the core:\n\n```yaml\n---\ntitle: Ship the thing\nstatus: Done\nplugins:\n  my-plugin:\n    points: 5\n---\n```\n\nRead it from `event.task.plugins`, write it with `ctx.setField(taskId, key, value)`.\n**Never** write a core field (`title`, `status`, `depends_on`, `created`, ...),\nnever write a second file, never call the serializer.\n\n## 7. Permissions\n\n| Declare | Unlocks |\n|---|---|\n| `read:tasks` | `ctx.board.readAll()`, `ctx.board.read(id)` |\n| `write:field:plugins.<id>.*` | `ctx.setField(...)` for your namespace |\n| `net:*` or `net:<url-prefix>` | `ctx.fetch` |\n| `*` | everything, avoid it |\n\nUndeclared calls throw at runtime. Declare exactly what you use, nothing more:\n`kandown plugin check` reports both missing and unused permissions.\n\n## 8. Web panels\n\nDeclare the panel in `index.ts`, implement it in `web.tsx`:\n\n```typescript\nkd.contributeWebPanel({ id: 'chart', title: 'Burndown', entry: './web.js' });\n```\n\n```javascript\nfunction Chart({ task, api, ui }) {\n  const [tasks, setTasks] = ui.useState([]);\n  ui.useEffect(() => { void api.readAllTasks().then(setTasks); }, [api]);\n  return ui.createElement('div', null, tasks.length + ' tasks');\n}\n\nexport const panels = { chart: Chart };\n```\n\nHard rules for panel modules:\n\n- **Never import React.** The host React runtime arrives as the `ui` prop\n  (`ui.createElement`, `ui.useState`, `ui.useEffect`, `ui.Fragment`). A second\n  React copy in the bundle breaks hooks.\n- The module must be self-contained: it is imported through a Blob URL and\n  cannot resolve sibling files. `kandown plugin build` bundles it for you.\n- Props are exactly `{ task, api, ui }` where `api` is\n  `{ readField(key), readAllTasks(), setField(key, value), refresh() }`.\n- Three consecutive render failures quarantine the plugin.\n\n## 9. The build and verify loop\n\n```bash\nkandown plugin build <id>          # index.ts -> index.js, web.tsx -> web.js\nkandown plugin check <id> --json   # structured verdict, exit code 1 on failure\nkandown plugin enable <id>         # trust + enable\nkandown plugin dev <id>            # watch: rebuild, recheck, hot reload the web UI\n```\n\n`check --json` returns `{ ok, id, checks: [{ id, status, message, fix }] }`.\nRead `fix` on any failing check, apply it, run again. Do not stop until `ok`\nis `true`.\n\n## 10. Failure table\n\n| Symptom from `plugin check` | Fix |\n|---|---|\n| `manifest` invalid id | id must match `^[a-z][a-z0-9-]{0,63}$` |\n| `entry` default export is not a function | export the factory as `export default function (kd) {}` |\n| `permissions` missing | add the exact permission string the check names to `manifest.json` |\n| `bundle` missing index.js | run `kandown plugin build <id>` |\n| `panel` module exports nothing | export `panels` (a map) or a `default` component |\n| `panel` imports react | drop the import, use the `ui` prop |\n| `namespace` write outside plugins.\\<id\\> | only `ctx.setField` may write, and only your own keys |\n| `roundtrip` frontmatter drift | store plain JSON values, no class instances, no `undefined` |\n| quarantined | fix the throw, then `kandown plugin enable <id>` clears the counter |\n\n## 11. Style rules for this codebase\n\n- Never use an em dash or an en dash in any string, comment or document you write.\n- Comment the why, not the what, and open explanatory comments with `\u{1F4D6}`.\n- Keep the factory synchronous unless you genuinely need to await something.\n- Handle your own errors: a throw inside a gate is silently fail-open, which\n  hides bugs. Log with `ctx.log.warn` instead of throwing.\n";

// src/cli/lib/plugin-build.ts
import { existsSync as existsSync39, readdirSync as readdirSync16, readFileSync as readFileSync37 } from "fs";
import { basename as basename18, extname as extname3, join as join47 } from "path";
var SOURCE_EXTENSIONS = [".ts", ".tsx", ".jsx", ".mts"];
function findSource(dir, stem) {
  for (const extension of SOURCE_EXTENSIONS) {
    const candidate = join47(dir, `${stem}${extension}`);
    if (existsSync39(candidate)) return candidate;
  }
  return null;
}
function discoverEntries(dir) {
  const entries = [];
  const index = findSource(dir, "index");
  if (index) entries.push({ stem: "index", source: index });
  let names = [];
  try {
    names = readdirSync16(dir);
  } catch {
    return entries;
  }
  for (const name of names.sort()) {
    const extension = extname3(name);
    if (!SOURCE_EXTENSIONS.includes(extension)) continue;
    const stem = basename18(name, extension);
    if (!stem.startsWith("web")) continue;
    if (entries.some((entry) => entry.stem === stem)) continue;
    entries.push({ stem, source: join47(dir, name) });
  }
  return entries;
}
async function loadEsbuild() {
  try {
    return await import("esbuild");
  } catch {
    return null;
  }
}
async function buildPlugin(dir) {
  const result = { ok: true, outputs: [], errors: [], warnings: [] };
  const entries = discoverEntries(dir);
  if (entries.length === 0) {
    return { ...result, ok: false, errors: ["no TypeScript entry found (expected index.ts or web.tsx)"] };
  }
  const esbuild = await loadEsbuild();
  if (!esbuild) {
    return {
      ...result,
      ok: false,
      errors: ['esbuild is unavailable; reinstall kandown or run "npm install esbuild" in this project']
    };
  }
  for (const entry of entries) {
    const out = join47(dir, `${entry.stem}.js`);
    try {
      const built = await esbuild.build({
        entryPoints: [entry.source],
        outfile: out,
        bundle: true,
        format: "esm",
        platform: "neutral",
        target: "es2022",
        // 📖 `neutral` keeps the output browser-safe; these stay external so a
        // Node-flavoured plugin still compiles and a panel never ships React.
        external: ["react", "react-dom", "react/jsx-runtime", "kandown", "node:*"],
        jsx: "automatic",
        legalComments: "none",
        logLevel: "silent",
        write: true
      });
      for (const warning of built.warnings) result.warnings.push(`${entry.stem}: ${warning.text}`);
      const source = readFileSync37(out, "utf8");
      if (/from\s*["']react(?:-dom|\/jsx-runtime)?["']/.test(source)) {
        result.errors.push(
          `${entry.stem}: bundle imports react; panels must use the "ui" prop instead of importing React`
        );
        result.ok = false;
      }
      result.outputs.push({ entry: entry.source, out, bytes: Buffer.byteLength(source) });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result.errors.push(`${entry.stem}: ${message.replace(/\n+/g, " ").trim()}`);
      result.ok = false;
    }
  }
  return result;
}

// src/cli/lib/plugin-check.ts
import { existsSync as existsSync40, readFileSync as readFileSync38, statSync as statSync14 } from "fs";
import { basename as basename19, extname as extname4, join as join48 } from "path";
init_parser();
init_serializer();
init_updater();
init_config2();
init_cli_shared();
function syntheticTasks() {
  const make = (id, title2, status) => ({
    id,
    frontmatter: { id, title: title2, status, created: "2026-01-01", priority: "P2" },
    plugins: void 0
  });
  return [
    make("check-1", "Synthetic backlog task", "Backlog"),
    make("check-2", "Synthetic active task", "In Progress"),
    make("check-3", "Synthetic finished task", "Done")
  ];
}
function stubUi() {
  const noop = () => void 0;
  return {
    createElement: (type, props, ...children) => ({ type, props, children }),
    Fragment: /* @__PURE__ */ Symbol("Fragment"),
    useState: (initial) => [typeof initial === "function" ? initial() : initial, noop],
    // 📖 Effects run so a panel that explodes on mount is caught, but their
    // async results are dropped: the checker asserts "does not throw", not
    // "renders the right numbers".
    useEffect: (effect) => {
      try {
        effect();
      } catch {
      }
    },
    useLayoutEffect: (effect) => {
      try {
        effect();
      } catch {
      }
    },
    useMemo: (factory) => factory(),
    useCallback: (callback) => callback,
    useRef: (initial) => ({ current: initial }),
    useReducer: (_reducer, initial) => [initial, noop],
    useId: () => "check-id",
    memo: (component) => component
  };
}
function check(id, status, message, fix) {
  return fix ? { id, status, message, fix } : { id, status, message };
}
function newestMtime(paths) {
  let newest = 0;
  for (const path of paths) {
    try {
      newest = Math.max(newest, statSync14(path).mtimeMs);
    } catch {
    }
  }
  return newest;
}
function scanPermissionUsage(source) {
  const usesRead = /\.board\s*\.\s*(readAll|read)\s*\(/.test(source);
  const usesWrite = /\.setField\s*\(/.test(source);
  const usesFetch = /\.fetch\s*(\?\.)?\s*\(/.test(source);
  const needs = [];
  if (usesRead) needs.push("read:tasks");
  if (usesFetch) needs.push("net:*");
  return { needs, uses: { read: usesRead, write: usesWrite, fetch: usesFetch } };
}
async function checkPlugin(kandownDir, projectDir, id) {
  const checks = [];
  const discovered = discoverExtensions(projectDir);
  const found = discovered.find((entry) => entry.manifestResult.ok ? entry.manifestResult.manifest.id === id : basename19(entry.dir) === id);
  if (!found) {
    return {
      ok: false,
      id,
      dir: null,
      checks: [check(
        "discovery",
        "fail",
        `no plugin "${id}" found under .kandown/extensions/ or ~/.kandown/extensions/`,
        `Create it with "kandown plugin create ${id}", or check the directory name.`
      )]
    };
  }
  const dir = found.dir;
  if (!found.manifestResult.ok) {
    return {
      ok: false,
      id,
      dir,
      checks: [check(
        "manifest",
        "fail",
        found.manifestResult.error,
        "Fix manifest.json. Required: id (kebab-case), name, version, apiVersion (1)."
      )]
    };
  }
  const manifest = found.manifestResult.manifest;
  checks.push(check("manifest", "pass", `manifest.json is valid (v${manifest.version}, apiVersion ${manifest.apiVersion})`));
  if (basename19(dir) !== manifest.id) {
    checks.push(check(
      "manifest-dir",
      "warn",
      `directory is "${basename19(dir)}" but the manifest id is "${manifest.id}"`,
      `Rename the directory to "${manifest.id}" so install and purge target the same namespace.`
    ));
  }
  const tasks = syntheticTasks();
  const writes = [];
  const logs2 = [];
  const env = {
    projectDir,
    kandownVersion: getCurrentVersion(),
    config: loadConfig(kandownDir),
    readAll: async () => tasks,
    read: async (taskId) => tasks.find((task) => task.id === taskId) ?? null,
    applyField: async (taskId, extId, key, value) => {
      if (extId !== manifest.id) throw new Error(`refused a write to plugins.${extId}.*`);
      writes.push({ taskId, key, value });
    },
    log: {
      info: (message) => logs2.push(message),
      warn: (message) => logs2.push(`[warn] ${message}`),
      error: (message) => logs2.push(`[error] ${message}`)
    }
  };
  const host = new ExtensionHost(env);
  await host.loadAll({ only: manifest.id, inspect: true });
  const loaded2 = host.get(manifest.id);
  if (!loaded2 || loaded2.health !== "enabled") {
    checks.push(check(
      "entry",
      "fail",
      loaded2?.error ?? "the plugin did not load",
      "The default export of index.ts must be a function receiving the kd API, and must not throw while registering."
    ));
    return { ok: false, id: manifest.id, dir, checks };
  }
  checks.push(check("entry", "pass", "index loaded and the factory ran"));
  const summary = host.installedSummary().find((entry) => entry.id === manifest.id);
  const counts = {
    fields: summary?.fields.length ?? 0,
    panels: summary?.panels.length ?? 0,
    commands: summary?.commands.length ?? 0,
    gates: summary?.gates ?? 0,
    syncs: summary?.syncs ?? 0
  };
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
  if (total === 0) {
    checks.push(check(
      "contributions",
      "fail",
      "the factory registered nothing",
      "Call at least one of contributeField, contributeWebPanel, contributeCommand, contributeGate or contributeSync."
    ));
  } else {
    checks.push(check(
      "contributions",
      "pass",
      `${counts.fields} field(s), ${counts.panels} panel(s), ${counts.commands} command(s), ${counts.gates} gate(s), ${counts.syncs} sync(s)`
    ));
  }
  const sources = ["index.ts", "index.tsx", "index.js", "index.mjs"].map((name) => join48(dir, name)).filter((path) => existsSync40(path));
  const sourceText = sources.map((path) => readFileSync38(path, "utf8")).join("\n");
  const declared = manifest.permissions ?? [];
  const usage = scanPermissionUsage(sourceText);
  const missing = [];
  for (const permission of usage.needs) {
    if (!isAllowed(declared, permission)) missing.push(permission);
  }
  const needsWrite = usage.uses.write || counts.fields > 0;
  if (needsWrite && !declared.some((entry) => entry === "*" || entry.startsWith(`write:field:plugins.${manifest.id}.`))) {
    missing.push(`write:field:plugins.${manifest.id}.*`);
  }
  const unused = declared.filter((permission) => {
    if (permission === "*") return false;
    if (permission === "read:tasks") return !usage.uses.read;
    if (permission.startsWith("net:")) return !usage.uses.fetch;
    if (permission.startsWith("write:field:")) return !needsWrite;
    return false;
  });
  if (missing.length > 0) {
    checks.push(check(
      "permissions",
      "fail",
      `code calls capabilities the manifest does not declare: ${missing.join(", ")}`,
      `Add ${JSON.stringify(missing)} to "permissions" in manifest.json.`
    ));
  } else if (unused.length > 0) {
    checks.push(check(
      "permissions",
      "warn",
      `declared but never used: ${unused.join(", ")}`,
      `Remove ${JSON.stringify(unused)} from "permissions"; an over-broad declaration makes the model meaningless.`
    ));
  } else if (declared.includes("*")) {
    checks.push(check(
      "permissions",
      "warn",
      'the manifest declares "*"',
      'Replace "*" with the exact permissions used: read:tasks, write:field:plugins.<id>.*, net:*.'
    ));
  } else {
    checks.push(check("permissions", "pass", declared.length > 0 ? `declares ${declared.join(", ")}` : "needs no permission"));
  }
  const bundleTargets = [{ stem: "index", sources: sources.filter((path) => extname4(path) === ".ts" || extname4(path) === ".tsx") }];
  for (const panel of summary?.panels ?? []) {
    const stem = basename19(panel.entry.replace(/^\.\//, ""), ".js");
    if (bundleTargets.some((target) => target.stem === stem)) continue;
    bundleTargets.push({
      stem,
      sources: [".tsx", ".ts", ".jsx"].map((extension) => join48(dir, `${stem}${extension}`)).filter((path) => existsSync40(path))
    });
  }
  const staleBundles = [];
  const missingBundles = [];
  for (const target of bundleTargets) {
    const out = join48(dir, `${target.stem}.js`);
    if (!existsSync40(out)) {
      if (target.sources.length > 0 || target.stem !== "index") missingBundles.push(`${target.stem}.js`);
      continue;
    }
    if (target.sources.length > 0 && statSync14(out).mtimeMs < newestMtime(target.sources)) {
      staleBundles.push(`${target.stem}.js`);
    }
  }
  if (missingBundles.length > 0) {
    checks.push(check(
      "bundle",
      "fail",
      `missing browser bundle(s): ${missingBundles.join(", ")}`,
      `Run "kandown plugin build ${manifest.id}". The web UI can only execute bundled JavaScript.`
    ));
  } else if (staleBundles.length > 0) {
    checks.push(check(
      "bundle",
      "warn",
      `bundle(s) older than their source: ${staleBundles.join(", ")}`,
      `Run "kandown plugin build ${manifest.id}" so the browser sees your latest changes.`
    ));
  } else {
    checks.push(check("bundle", "pass", bundleTargets.length > 0 ? "browser bundles are present and current" : "nothing to bundle"));
  }
  if ((summary?.panels.length ?? 0) === 0) {
    checks.push(check("panel", "skip", "no web panel declared"));
  } else {
    for (const panel of summary?.panels ?? []) {
      const entry = panel.entry.replace(/^\.\//, "");
      const out = join48(dir, entry);
      if (!existsSync40(out)) {
        checks.push(check(
          `panel:${panel.id}`,
          "fail",
          `declared entry ${panel.entry} does not exist`,
          `Run "kandown plugin build ${manifest.id}", or point entry at the bundle it produces.`
        ));
        continue;
      }
      const source = readFileSync38(out, "utf8");
      if (/from\s*["']react["']/.test(source)) {
        checks.push(check(
          `panel:${panel.id}`,
          "fail",
          "the panel bundle imports react",
          'Delete the React import and use the "ui" prop (ui.createElement, ui.useState, ui.useEffect).'
        ));
        continue;
      }
      try {
        const module = await import(`data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`);
        const component = module.panels?.[panel.id] ?? module.default;
        if (typeof component !== "function") {
          checks.push(check(
            `panel:${panel.id}`,
            "fail",
            `the module exports no component for panel "${panel.id}"`,
            `Export it as "export const panels = { ${panel.id}: Component }" or as the default export.`
          ));
          continue;
        }
        component({
          task: tasks[0],
          api: {
            readField: () => void 0,
            readAllTasks: async () => tasks,
            setField: async () => void 0,
            refresh: async () => void 0
          },
          ui: stubUi()
        });
        checks.push(check(`panel:${panel.id}`, "pass", "panel module renders once without throwing"));
      } catch (error) {
        checks.push(check(
          `panel:${panel.id}`,
          "fail",
          `panel failed to load or render: ${error instanceof Error ? error.message : String(error)}`,
          "Keep the module self-contained and side-effect free at import time; three render failures quarantine the plugin."
        ));
      }
    }
  }
  if (counts.gates === 0 && counts.syncs === 0 && counts.commands === 0) {
    checks.push(check("runtime", "skip", "no gate, sync or command to exercise"));
  } else {
    const failuresBefore = host.get(manifest.id)?.failures ?? 0;
    for (const task of tasks) {
      for (const to of ["Todo", "In Progress", "Done"]) {
        await host.runGates({ type: "task:beforeMove", task, from: String(task.frontmatter.status ?? ""), to });
      }
    }
    for (const task of tasks) {
      host.dispatchSync({ type: "task:afterMove", task, from: "In Progress", to: "Done" });
      host.dispatchLifecycle({ type: "task:afterMove", task, from: "In Progress", to: "Done" });
    }
    const commandErrors = [];
    for (const name of summary?.commands ?? []) {
      try {
        await host.runCommand(name, "");
      } catch (error) {
        commandErrors.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    await new Promise((resolve18) => setTimeout(resolve18, 25));
    const after = host.get(manifest.id);
    const newFailures = (after?.failures ?? 0) - failuresBefore;
    if (commandErrors.length > 0) {
      const denied = commandErrors.map((entry) => /permission denied: (\S+)/.exec(entry)?.[1]).filter((permission) => Boolean(permission));
      checks.push(check(
        "runtime",
        "fail",
        `contributed command threw: ${commandErrors.join("; ")}`,
        denied.length > 0 ? `Declare ${JSON.stringify([...new Set(denied)])} in "permissions" in manifest.json.` : "Handle your own errors inside the command handler and report them with ctx.log.error."
      ));
    } else if (newFailures > 0 || after?.health === "quarantined") {
      checks.push(check(
        "runtime",
        "fail",
        `${newFailures} handler failure(s) against a synthetic board: ${after?.error ?? "see logs"}`,
        "A throwing gate fails open and a throwing sync is swallowed. Guard your handlers and log with ctx.log.warn."
      ));
    } else {
      checks.push(check(
        "runtime",
        "pass",
        `gates, syncs and commands ran clean on 3 synthetic tasks (${writes.length} field write(s))`
      ));
    }
  }
  if (writes.length === 0) {
    checks.push(check("roundtrip", "skip", "the plugin wrote no field during the run"));
  } else {
    const problems = [];
    for (const write of writes) {
      const frontmatter = setField({ id: "check-1", title: "Round trip", status: "Todo" }, manifest.id, write.key, write.value);
      const reparsed = parseTaskFile(serializeTaskFile(frontmatter, "body")).frontmatter;
      const namespace = reparsed.plugins?.[manifest.id];
      if (!namespace || !(write.key in namespace)) {
        problems.push(`${write.key} disappeared through the serializer`);
        continue;
      }
      if (String(namespace[write.key]) !== String(write.value)) {
        problems.push(`${write.key}: wrote ${JSON.stringify(write.value)}, read back ${JSON.stringify(namespace[write.key])}`);
      }
    }
    if (problems.length > 0) {
      checks.push(check(
        "roundtrip",
        "fail",
        problems.join("; "),
        "Store plain JSON scalars or plain objects under plugins.<id>.*; class instances, undefined and functions do not survive the file."
      ));
    } else {
      checks.push(check("roundtrip", "pass", `${writes.length} field write(s) survive the frontmatter round-trip`));
    }
  }
  return {
    ok: checks.every((entry) => entry.status !== "fail"),
    id: manifest.id,
    dir,
    checks
  };
}
var MARK = {
  pass: `${c.green}\u2713${c.reset}`,
  fail: `${c.red}\u2717${c.reset}`,
  warn: `${c.yellow}!${c.reset}`,
  skip: `${c.dim}-${c.reset}`
};
function formatCheckReport(report) {
  const lines = [];
  for (const entry of report.checks) {
    lines.push(`${MARK[entry.status]} ${c.bold}${entry.id.padEnd(14)}${c.reset} ${entry.message}`);
    if (entry.fix) lines.push(`  ${c.dim}\u21B3 fix: ${entry.fix}${c.reset}`);
  }
  const failed = report.checks.filter((entry) => entry.status === "fail").length;
  const warned = report.checks.filter((entry) => entry.status === "warn").length;
  lines.push("");
  lines.push(report.ok ? `${c.green}${report.id} passes${c.reset}${warned > 0 ? ` ${c.dim}(${warned} warning(s))${c.reset}` : ""}` : `${c.red}${report.id} fails ${failed} check(s)${c.reset}`);
  return lines.join("\n");
}

// src/cli/lib/plugin-dev.ts
import { existsSync as existsSync41 } from "fs";
import { basename as basename20, dirname as dirname9, extname as extname5, join as join49, sep as sep4 } from "path";
init_cli_shared();
function isGeneratedBundle(dir, path) {
  if (path.includes(`${sep4}node_modules${sep4}`) || basename20(path).startsWith(".")) return true;
  if (extname5(path) !== ".js") return false;
  const stem = basename20(path, ".js");
  return [".ts", ".tsx", ".jsx", ".mts"].some((extension) => existsSync41(join49(dirname9(path) || dir, `${stem}${extension}`)));
}
async function requestDaemonReload(kandownDir) {
  try {
    const status = await getDaemonStatus(kandownDir);
    if (!status.running || !status.metadata) return false;
    const response = await fetch(`http://localhost:${status.metadata.port}/api/extensions/reload`, {
      method: "POST",
      headers: status.metadata.token ? { [TOKEN_HEADER]: status.metadata.token } : {}
    });
    return response.ok;
  } catch {
    return false;
  }
}
async function cycle(kandownDir, projectDir, id, dir, quiet) {
  const build = await buildPlugin(dir);
  for (const warning of build.warnings) info(warning);
  if (!build.ok) {
    for (const error of build.errors) err(error);
    return false;
  }
  if (!quiet) {
    const summary = build.outputs.map((output) => `${output.out.split("/").pop()} ${(output.bytes / 1024).toFixed(1)}kb`).join(", ");
    info(`built ${summary}`);
  }
  const report = await checkPlugin(kandownDir, projectDir, id);
  log(formatCheckReport(report));
  const reloaded = await requestDaemonReload(kandownDir);
  if (reloaded) success("reloaded the board");
  else if (!quiet) info('no daemon running; start one with "kandown" to see the plugin live');
  return report.ok;
}
async function runPluginDev(kandownDir, projectDir, id, dir) {
  const host = await loadExtensionHost(kandownDir);
  const enabled = await host.enable(id);
  if (enabled) success(`${id} is trusted and enabled`);
  else info(`${id} is not enabled yet; the checks below explain why`);
  await cycle(kandownDir, projectDir, id, dir, false);
  const watcher = watch(dir, {
    ignoreInitial: true,
    ignored: (path) => isGeneratedBundle(dir, path),
    // 📖 Editors write in several steps. Waiting for the size to settle stops a
    // rebuild from reading a truncated file.
    awaitWriteFinish: { stabilityThreshold: 120, pollInterval: 30 }
  });
  log("");
  log(`${c.dim}watching ${dir}, press Ctrl+C to stop${c.reset}`);
  let running2 = false;
  let queued = false;
  const trigger = async () => {
    if (running2) {
      queued = true;
      return;
    }
    running2 = true;
    try {
      log("");
      log(`${c.dim}${(/* @__PURE__ */ new Date()).toLocaleTimeString()} rebuilding${c.reset}`);
      await cycle(kandownDir, projectDir, id, dir, true);
    } finally {
      running2 = false;
      if (queued) {
        queued = false;
        void trigger();
      }
    }
  };
  watcher.on("all", () => {
    void trigger();
  });
  await new Promise((resolve18) => {
    const stop = () => {
      void watcher.close().then(() => resolve18());
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
}

// src/cli/lib/plugin-scaffold.ts
import { existsSync as existsSync42, mkdirSync as mkdirSync23, writeFileSync as writeFileSync17 } from "fs";
import { join as join50 } from "path";
var PLUGIN_KINDS = ["field", "panel", "gate", "sync", "command", "full"];
function isValidPluginId(id) {
  return /^[a-z][a-z0-9-]{0,63}$/.test(id);
}
function camel(id) {
  return id.replace(/-([a-z0-9])/g, (_, char) => char.toUpperCase());
}
function title(id) {
  const spaced = id.replace(/-/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
function fieldPart(id) {
  return {
    body: [
      `  // \u{1F4D6} A number field stored at plugins.${id}.points. The badge renders on`,
      `  // the card; returning null hides it for tasks that never set a value.`,
      `  kd.contributeField({`,
      `    key: 'points',`,
      `    label: 'Story points',`,
      `    type: 'number',`,
      `    badge: (value) => (typeof value === 'number' && value > 0 ? \`\u{1F53A} \${value}\` : null),`,
      `  });`
    ],
    permissions: [`write:field:plugins.${id}.*`],
    contributes: { fields: ["points"] },
    web: false,
    summary: `Adds a "Story points" field on every task, stored under plugins.${id}.points.`
  };
}
function panelPart(id) {
  return {
    body: [
      `  // \u{1F4D6} The panel is declared here and implemented in web.tsx. \`entry\` must`,
      `  // point at the bundled web.js that \`kandown plugin build\` produces.`,
      `  kd.contributeWebPanel({`,
      `    id: 'overview',`,
      `    title: '${title(id)}',`,
      `    entry: './web.js',`,
      `  });`
    ],
    // 📖 A panel needs no permission: the browser hands it a task snapshot and
    // a scoped api, and every privileged call still goes through the host.
    permissions: [],
    contributes: { webPanels: ["overview"] },
    web: true,
    summary: `Adds an "${title(id)}" panel to the task editor.`
  };
}
function gatePart(id) {
  return {
    body: [
      `  // \u{1F4D6} Gates compose: the move happens only when every gate abstains or`,
      `  // permits. Return nothing to abstain, never throw (a throw fails open).`,
      `  kd.contributeGate({`,
      `    id: '${id}-requires-report',`,
      `    on: 'task:beforeMove',`,
      `    to: 'Done',`,
      `    handler: (event) => {`,
      `      const body = String(event.task.frontmatter.title ?? '');`,
      `      if (!body.trim()) return { block: true, reason: 'A task needs a title before Done.' };`,
      `      return undefined;`,
      `    },`,
      `  });`
    ],
    permissions: [],
    contributes: { gates: [`${id}-requires-report`] },
    web: false,
    summary: "Blocks a move to Done when the task has no title."
  };
}
function syncPart(id) {
  return {
    body: [
      `  // \u{1F4D6} Syncs are fire and forget: they run after the file is written and`,
      `  // their failures never block the board. \`ctx.fetch\` exists only because`,
      `  // this manifest declares a net: permission.`,
      `  kd.contributeSync({`,
      `    id: '${id}-notify',`,
      `    on: 'task:afterMove',`,
      `    to: 'Done',`,
      `    handler: async (event, ctx) => {`,
      `      const url = process.env.${camel(id).toUpperCase()}_WEBHOOK;`,
      `      if (!url || !ctx.fetch) return;`,
      `      await ctx.fetch(url, {`,
      `        method: 'POST',`,
      `        headers: { 'Content-Type': 'application/json' },`,
      `        body: JSON.stringify({ id: event.task.id, to: event.to }),`,
      `      });`,
      `    },`,
      `  });`
    ],
    permissions: ["net:*"],
    contributes: { syncs: [`${id}-notify`] },
    web: false,
    summary: "Posts a webhook every time a task lands in Done."
  };
}
function commandPart(id) {
  return {
    body: [
      `  // \u{1F4D6} Surfaces as \`kandown ${id}\`. Contributed commands are additive and`,
      `  // can never shadow a core command.`,
      `  kd.contributeCommand('${id}', {`,
      `    description: 'Summarise the board.',`,
      `    handler: async (_args, ctx) => {`,
      `      const tasks = await ctx.board.readAll();`,
      `      ctx.log.info(\`${id}: \${tasks.length} task(s) on the board\`);`,
      `    },`,
      `  });`
    ],
    permissions: ["read:tasks"],
    contributes: { commands: [id] },
    web: false,
    summary: `Adds the \`kandown ${id}\` command.`
  };
}
function partsFor(kind, id) {
  switch (kind) {
    case "field":
      return fieldPart(id);
    case "panel":
      return panelPart(id);
    case "gate":
      return gatePart(id);
    case "sync":
      return syncPart(id);
    case "command":
      return commandPart(id);
    case "full":
      return mergeParts(id, [fieldPart(id), panelPart(id), gatePart(id), commandPart(id)]);
  }
}
function mergeParts(id, parts) {
  const body = [];
  const permissions = /* @__PURE__ */ new Set();
  const contributes = {};
  for (const part of parts) {
    if (body.length > 0) body.push("");
    body.push(...part.body);
    for (const permission of part.permissions) permissions.add(permission);
    for (const [key, values] of Object.entries(part.contributes)) {
      const bucket = key;
      contributes[bucket] = [...contributes[bucket] ?? [], ...values ?? []];
    }
  }
  return {
    body,
    permissions: [...permissions],
    contributes,
    web: parts.some((part) => part.web),
    summary: `Field, panel, gate and command for ${id}.`
  };
}
function indexSource(id, parts) {
  return `/**
 * @file ${id} plugin entry
 * @description ${parts.summary}
 *
 * \u{1F4D6} Loaded by kandown through jiti, so this TypeScript runs with no build step
 * during development. Run \`kandown plugin build ${id}\` before sharing it: the
 * browser can only execute the bundled index.js.
 */

import type { KandownExtensionAPI } from 'kandown';

export default function (kd: KandownExtensionAPI) {
${parts.body.join("\n")}
}
`;
}
function webSource(id) {
  return `/**
 * @file ${id} panel module
 * @description The browser half of the plugin. Bundled to web.js by
 * \`kandown plugin build ${id}\` and imported through a Blob URL, so it must stay
 * self-contained.
 *
 * \u{1F4D6} Never import React here. The host passes its own React runtime as \`ui\`;
 * a second copy in the bundle breaks hooks and blanks the panel.
 */

/** Props kandown passes to every panel. */
interface PanelProps {
  task: { id: string; frontmatter: Record<string, unknown> };
  api: {
    readField(key: string): unknown;
    readAllTasks(): Promise<Array<{ id: string; frontmatter: Record<string, unknown> }>>;
    setField(key: string, value: unknown): Promise<void>;
    refresh(): Promise<void>;
  };
  ui: {
    createElement: (...args: unknown[]) => unknown;
    useState: <T>(initial: T) => [T, (next: T) => void];
    useEffect: (effect: () => void, deps: unknown[]) => void;
  };
}

function Overview({ task, api, ui }: PanelProps) {
  const [total, setTotal] = ui.useState(0);

  ui.useEffect(() => {
    void api.readAllTasks().then((tasks) => setTotal(tasks.length));
  }, [api]);

  return ui.createElement(
    'div',
    { style: { display: 'grid', gap: '4px', fontSize: '13px' } },
    ui.createElement('div', { key: 'id' }, 'Task: ' + task.id),
    ui.createElement('div', { key: 'total' }, 'Board size: ' + total),
  );
}

export const panels = { overview: Overview };
`;
}
function agentSource(id, kind, parts) {
  return `# ${id} plugin

${parts.summary}

## Layout

- \`index.ts\`, the Node entry. Registers every contribution.
${parts.web ? "- `web.tsx`, the panel component. Bundled to `web.js`.\n" : ""}- \`manifest.json\`, identity and permissions.

## Working on it

\`\`\`bash
kandown plugin check ${id} --json   # structured verdict, fix every failing check
kandown plugin dev ${id}            # watch, rebuild, hot reload the web UI
\`\`\`

Scaffolded as \`--kind ${kind}\`. Data lives only under \`plugins.${id}.*\`.
Run \`kandown plugin brief\` for the full authoring contract.
`;
}
function scaffoldPlugin(projectDir, id, kind) {
  if (!isValidPluginId(id)) {
    throw new Error("plugin id must be kebab-case (lowercase letters, digits, hyphens)");
  }
  const dir = join50(projectDir, ".kandown", "extensions", id);
  if (existsSync42(dir)) throw new Error(`already exists: ${dir}`);
  const parts = partsFor(kind, id);
  mkdirSync23(dir, { recursive: true });
  const manifest = {
    id,
    name: title(id),
    version: "0.1.0",
    apiVersion: 1,
    description: parts.summary,
    permissions: parts.permissions,
    contributes: parts.contributes,
    agent: {
      summary: parts.summary,
      guide: "AGENT.md"
    }
  };
  const files = [];
  const write = (name, content) => {
    writeFileSync17(join50(dir, name), content, "utf8");
    files.push(name);
  };
  write("manifest.json", `${JSON.stringify(manifest, null, 2)}
`);
  write("index.ts", indexSource(id, parts));
  if (parts.web) write("web.tsx", webSource(id));
  write("AGENT.md", agentSource(id, kind, parts));
  write("README.md", `# ${title(id)}

${parts.summary}

Enable it with \`kandown plugin enable ${id}\`.
`);
  return { dir, files, kind };
}

// src/cli/lib/plugin-cli.ts
init_board_reader();
init_cli_shared();
var USAGE = `${c.cyan}kandown plugin${c.reset} ${c.dim}<create|build|check|dev|brief|publish|list|enable|disable|install|guide|purge>${c.reset}

  ${c.bold}create${c.reset} <id> [--kind ${PLUGIN_KINDS.join("|")}] [--from "<what it should do>"] [--agent <id>]
  ${c.bold}build${c.reset}  <id>            bundle index.ts and web.tsx for the browser
  ${c.bold}check${c.reset}  <id> [--json]   validate against a synthetic board
  ${c.bold}dev${c.reset}    <id>            watch, rebuild, revalidate, hot reload
  ${c.bold}brief${c.reset}                  print the full authoring contract
  ${c.bold}publish${c.reset} <id>           verify, then print the store entry`;
function resolvePluginDir(projectDir, id) {
  const found = discoverExtensions(projectDir).find((entry) => entry.manifestResult.ok ? entry.manifestResult.manifest.id === id : basename21(entry.dir) === id);
  return found?.dir ?? null;
}
function buildAgentPrompt(id, dir, kind, description) {
  return `${EXTENSION_AGENT_BRIEF}

---

# Your assignment

A plugin scaffold already exists. Turn it into this:

> ${description}

Files to edit, all under \`${dir}\`:

- \`index.ts\`, the Node entry (scaffolded as \`--kind ${kind}\`)
- \`manifest.json\`, keep \`permissions\` exactly matching what the code calls
- \`web.tsx\` if the plugin renders a panel
- \`README.md\` and \`AGENT.md\`, keep them truthful

Then run this loop until it is green, from the project root:

\`\`\`bash
kandown plugin build ${id}
kandown plugin check ${id} --json
\`\`\`

\`check\` returns \`{ ok, checks: [{ id, status, message, fix }] }\`. For every
check whose status is \`fail\`, apply its \`fix\` and run the loop again. You are
done when \`ok\` is true. Do not edit anything outside \`${dir}\`, and never write
task frontmatter outside \`plugins.${id}.*\`.`;
}
async function delegateToAgent(kandownDir, id, dir, kind, description, requestedAgent) {
  const prompt = buildAgentPrompt(id, dir, kind, description);
  const agent = requestedAgent ? getAgentById(requestedAgent, kandownDir) : detectInstalledAgents(kandownDir)[0];
  if (!agent) {
    err(requestedAgent ? `Unknown or missing agent: ${requestedAgent}` : "No coding agent CLI detected on this machine.");
    info("Paste the working order below into your agent instead:");
    log("");
    log(prompt);
    return;
  }
  const [binary, ...args] = buildAgentCommand(agent, {
    systemPrompt: prompt,
    taskPrompt: `Build the "${id}" kandown plugin described above, then make "kandown plugin check ${id}" pass.`,
    kandownDir,
    taskId: id
  });
  success(`Handing "${id}" to ${agent.name}`);
  await new Promise((resolve18) => {
    const child = spawn13(binary, args, { stdio: "inherit", env: process.env });
    child.on("error", (error) => {
      err(`Could not launch ${agent.name}: ${error.message}`);
      resolve18();
    });
    child.on("close", () => resolve18());
  });
}
async function cmdPlugin(rawArgs) {
  const args = taskParseArgs(rawArgs);
  const sub = args.positional[0];
  const json = args.flags.json === true;
  if (!sub) {
    log(USAGE);
    return;
  }
  if (["list", "ls", "enable", "disable", "install", "purge", "guide"].includes(sub)) {
    await cmdExtension(rawArgs);
    return;
  }
  if (sub === "brief") {
    log(EXTENSION_AGENT_BRIEF);
    return;
  }
  const { kandownDir } = ensureKandownDir(rawArgs);
  const projectDir = getProjectRoot(kandownDir);
  switch (sub) {
    case "create": {
      const id = args.positional[1];
      if (!id) {
        err("Usage: kandown plugin create <kebab-id> [--kind field|panel|gate|sync|command|full]");
        process.exitCode = 1;
        return;
      }
      if (!isValidPluginId(id)) {
        err("The id must be kebab-case (lowercase letters, digits, hyphens).");
        process.exitCode = 1;
        return;
      }
      const requestedKind = stringFlag(args.flags, "kind") ?? "full";
      if (!PLUGIN_KINDS.includes(requestedKind)) {
        err(`Unknown --kind "${requestedKind}". Use one of: ${PLUGIN_KINDS.join(", ")}`);
        process.exitCode = 1;
        return;
      }
      const kind = requestedKind;
      let created;
      try {
        created = scaffoldPlugin(projectDir, id, kind);
      } catch (error) {
        err(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
        return;
      }
      if (json) {
        log(JSON.stringify({ ok: true, id, dir: created.dir, kind, files: created.files, brief: EXTENSION_AGENT_BRIEF }, null, 2));
      } else {
        log(EXTENSION_AGENT_BRIEF);
        log("");
        log(`${c.bold}Scaffolded ${id}${c.reset} (--kind ${kind}) at ${created.dir}`);
        for (const file of created.files) log(`  ${c.dim}+${c.reset} ${file}`);
        log("");
        log(`${c.bold}Next${c.reset}`);
        log(`  1. edit ${join51(created.dir, "index.ts")}`);
        log(`  2. ${c.cyan}kandown plugin build ${id}${c.reset}`);
        log(`  3. ${c.cyan}kandown plugin check ${id} --json${c.reset}   ${c.dim}fix every "fail", repeat${c.reset}`);
        log(`  4. ${c.cyan}kandown plugin dev ${id}${c.reset}            ${c.dim}watch and hot reload the board${c.reset}`);
      }
      const description = stringFlag(args.flags, "from");
      if (description) {
        log("");
        await delegateToAgent(kandownDir, id, created.dir, kind, description, stringFlag(args.flags, "agent"));
      }
      return;
    }
    case "build": {
      const id = args.positional[1];
      if (!id) {
        err("Usage: kandown plugin build <id>");
        process.exitCode = 1;
        return;
      }
      const dir = resolvePluginDir(projectDir, id);
      if (!dir) {
        err(`No plugin "${id}" found. Create it with: kandown plugin create ${id}`);
        process.exitCode = 1;
        return;
      }
      const result = await buildPlugin(dir);
      if (json) {
        log(JSON.stringify(result, null, 2));
      } else {
        for (const warning of result.warnings) info(warning);
        for (const output of result.outputs) {
          success(`${basename21(output.out)} ${c.dim}${(output.bytes / 1024).toFixed(1)}kb${c.reset}`);
        }
        for (const error of result.errors) err(error);
      }
      if (!result.ok) process.exitCode = 1;
      return;
    }
    case "check": {
      const id = args.positional[1];
      if (!id) {
        err("Usage: kandown plugin check <id> [--json]");
        process.exitCode = 1;
        return;
      }
      const report = await checkPlugin(kandownDir, projectDir, id);
      log(json ? JSON.stringify(report, null, 2) : formatCheckReport(report));
      if (!report.ok) process.exitCode = 1;
      return;
    }
    case "dev": {
      const id = args.positional[1];
      if (!id) {
        err("Usage: kandown plugin dev <id>");
        process.exitCode = 1;
        return;
      }
      const dir = resolvePluginDir(projectDir, id);
      if (!dir) {
        err(`No plugin "${id}" found. Create it with: kandown plugin create ${id}`);
        process.exitCode = 1;
        return;
      }
      await runPluginDev(kandownDir, projectDir, id, dir);
      return;
    }
    case "publish": {
      const id = args.positional[1];
      if (!id) {
        err("Usage: kandown plugin publish <id>");
        process.exitCode = 1;
        return;
      }
      const dir = resolvePluginDir(projectDir, id);
      if (!dir) {
        err(`No plugin "${id}" found.`);
        process.exitCode = 1;
        return;
      }
      const build = await buildPlugin(dir);
      for (const error of build.errors) err(error);
      const report = await checkPlugin(kandownDir, projectDir, id);
      if (!build.ok || !report.ok) {
        log(formatCheckReport(report));
        err("Fix the failing checks before publishing.");
        process.exitCode = 1;
        return;
      }
      const manifestPath = join51(dir, "manifest.json");
      const manifest = existsSync43(manifestPath) ? JSON.parse(readFileSync39(manifestPath, "utf8")) : {};
      const entry = {
        id: manifest.id ?? id,
        name: manifest.name ?? id,
        author: manifest.author ?? "you",
        repo: "you/kandown-" + id,
        description: manifest.description ?? "",
        minKandownVersion: manifest.minKandownVersion ?? void 0,
        tags: []
      };
      if (json) {
        log(JSON.stringify({ ok: true, id, entry, assets: ["manifest.json", "index.js"] }, null, 2));
        return;
      }
      success(`${id} passes every check and is ready to publish`);
      log("");
      log(`${c.bold}1.${c.reset} push ${dir} to a public repo, with the built assets committed:`);
      log(`   ${c.dim}manifest.json, index.js, web.js (when it has a panel), README.md${c.reset}`);
      log(`${c.bold}2.${c.reset} open a PR on registry/extensions.json in the kandown repo, adding:`);
      log("");
      log(JSON.stringify(entry, null, 2));
      log("");
      log(`${c.bold}3.${c.reset} users then install it with ${c.cyan}kandown plugin install <repo-url>${c.reset}`);
      return;
    }
    default:
      err(`Unknown plugin subcommand: ${sub}`);
      log(USAGE);
      process.exitCode = 1;
  }
}

// src/cli/lib/themes-cli.ts
import { existsSync as existsSync44, mkdirSync as mkdirSync24, readFileSync as readFileSync40, readdirSync as readdirSync17, writeFileSync as writeFileSync18 } from "fs";
import { join as join52, resolve as resolve17 } from "path";
init_board_reader();
init_cli_shared();

// src/cli/lib/themes-meta.ts
var KANDOWN_THEME_REPO_OWNER = "vava-nessa";
var KANDOWN_THEME_REPO_NAME = "kandown";

// src/cli/lib/themes-cli.ts
async function cmdTheme(rawArgs) {
  const args = taskParseArgs(rawArgs);
  const sub = args.positional[0];
  const { kandownDir } = ensureKandownDir(rawArgs);
  const projectDir = getProjectRoot(kandownDir);
  const usage = `${c.cyan}kandown theme${c.reset} ${c.dim}<list|install|create|publish>${c.reset}`;
  if (!sub) {
    log(usage);
    return;
  }
  switch (sub) {
    case "list":
    case "ls": {
      const themes = listInstalledThemesForCli(projectDir);
      if (themes.length === 0) {
        info("No community themes installed. Try: kandown theme install <path-or-github-url>");
        return;
      }
      for (const theme of themes) {
        log(`${c.green}installed${c.reset} ${c.bold}${theme.id}${c.reset} ${c.dim}v${theme.version ?? "1.0.0"}${c.reset} \u2014 ${theme.name}${theme.author ? ` \xB7 ${theme.author}` : ""}`);
        if (theme.description) log(`             ${c.dim}${theme.description}${c.reset}`);
      }
      return;
    }
    case "install": {
      const target = args.positional[1];
      if (!target) {
        err("Usage: kandown theme install <path-or-github-url>");
        process.exit(1);
      }
      const result = await installFromTarget(projectDir, target);
      if (result.ok) success(`Installed ${result.id}. It will appear in the theme gallery on the next reload.`);
      else {
        err(`Install failed: ${result.error}`);
        process.exit(1);
      }
      return;
    }
    case "create": {
      const name = args.positional[1];
      if (!name) {
        err("Usage: kandown theme create <kebab-name>");
        process.exit(1);
      }
      if (!/^[a-z][a-z0-9-]{0,63}$/.test(name)) {
        err("name must be kebab-case (lowercase letters, digits, hyphens)");
        process.exit(1);
      }
      scaffoldTheme(projectDir, name);
      success(`Scaffolded theme "${name}" at .kandown/themes/${name}.json`);
      info("Edit it, then: kandown theme publish .kandown/themes/" + name + ".json");
      return;
    }
    case "publish":
    case "propose": {
      const file = args.positional[1];
      if (!file) {
        err("Usage: kandown theme publish <path-to-theme.json> [--github-user <username>]");
        process.exit(1);
      }
      const githubUser = String(args.flags["github-user"] ?? args.flags["githubUser"] ?? "");
      publishTheme(file, githubUser);
      return;
    }
    default:
      err(`Unknown theme subcommand: ${sub}`);
      log(usage);
  }
}
async function installFromTarget(projectDir, target) {
  const src = resolve17(target);
  if (existsSync44(src) && src.endsWith(".json")) {
    const text = readFileSync40(src, "utf8");
    const parsed = JSON.parse(text);
    if (!parsed.id) return { ok: false, error: "theme JSON is missing id" };
    const destDir = join52(projectDir, ".kandown", "themes");
    mkdirSync24(destDir, { recursive: true });
    writeFileSync18(join52(destDir, `${parsed.id}.json`), text, "utf8");
    return { ok: true, id: parsed.id };
  }
  return installTheme(projectDir, { url: target });
}
function listInstalledThemesForCli(projectDir) {
  const dir = join52(projectDir, ".kandown", "themes");
  if (!existsSync44(dir)) return [];
  const out = [];
  for (const file of readdirSync17(dir)) {
    if (!file.endsWith(".json")) continue;
    try {
      const raw = readFileSync40(join52(dir, file), "utf8");
      const parsed = JSON.parse(raw);
      if (parsed.id) out.push({ id: parsed.id, name: parsed.name ?? parsed.id, author: parsed.author, description: parsed.description, version: parsed.version });
    } catch {
    }
  }
  return out;
}
function scaffoldTheme(projectDir, name) {
  const destDir = join52(projectDir, ".kandown", "themes");
  mkdirSync24(destDir, { recursive: true });
  const dest = join52(destDir, `${name}.json`);
  if (existsSync44(dest)) {
    err(`Already exists: ${dest}`);
    process.exit(1);
  }
  const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const starter = {
    $schema: "https://kandown.dev/schemas/theme.v1.json",
    id: name,
    name: name.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" "),
    author: "Your GitHub Username",
    description: "A community theme for kandown.",
    appearance: {
      radius: "6px",
      borderWidth: "1px",
      shadows: "soft",
      density: "comfortable",
      glass: false,
      motion: "subtle"
    },
    fonts: {
      sans: "'Inter var', Inter, sans-serif",
      display: "'Inter var', Inter, sans-serif",
      mono: "'SF Mono', Menlo, monospace"
    },
    light: {
      background: "0 0% 100%",
      foreground: "220 13% 14%",
      card: "0 0% 100%",
      "card-foreground": "220 13% 14%",
      popover: "0 0% 100%",
      "popover-foreground": "220 13% 14%",
      primary: "220 90% 56%",
      "primary-foreground": "0 0% 100%",
      secondary: "220 14% 96%",
      "secondary-foreground": "220 13% 14%",
      muted: "220 14% 96%",
      "muted-foreground": "220 9% 46%",
      accent: "220 14% 96%",
      "accent-foreground": "220 13% 14%",
      border: "220 13% 91%",
      "border-strong": "220 13% 84%",
      "border-focus": "220 90% 56%",
      input: "220 13% 91%",
      ring: "220 90% 56%",
      destructive: "0 84% 60%",
      "destructive-foreground": "0 0% 100%",
      success: "142 71% 45%",
      warning: "38 92% 50%"
    },
    dark: {
      background: "220 13% 8%",
      foreground: "220 13% 95%",
      card: "220 13% 11%",
      "card-foreground": "220 13% 95%",
      popover: "220 13% 11%",
      "popover-foreground": "220 13% 95%",
      primary: "220 90% 60%",
      "primary-foreground": "220 13% 8%",
      secondary: "220 13% 16%",
      "secondary-foreground": "220 13% 95%",
      muted: "220 13% 14%",
      "muted-foreground": "220 9% 60%",
      accent: "220 13% 18%",
      "accent-foreground": "220 13% 95%",
      border: "220 13% 18%",
      "border-strong": "220 13% 26%",
      "border-focus": "220 90% 60%",
      input: "220 13% 18%",
      ring: "220 90% 60%",
      destructive: "0 72% 55%",
      "destructive-foreground": "0 0% 100%",
      success: "142 71% 50%",
      warning: "38 92% 55%"
    },
    version: "0.1.0",
    created: today
  };
  writeFileSync18(dest, `${JSON.stringify(starter, null, 2)}
`, "utf8");
}
function publishTheme(file, githubUser) {
  const resolved = resolve17(file);
  if (!existsSync44(resolved)) {
    err(`Theme file not found: ${file}`);
    process.exit(1);
  }
  const raw = readFileSync40(resolved, "utf8");
  let theme;
  try {
    theme = JSON.parse(raw);
  } catch {
    err("Theme file is not valid JSON.");
    process.exit(1);
  }
  if (!theme.id) {
    err("Theme JSON is missing the `id` field.");
    process.exit(1);
  }
  if (githubUser && (!theme.author || theme.author === "Your GitHub Username")) {
    try {
      const updated = JSON.parse(raw);
      updated.author = githubUser;
      const updatedRaw = `${JSON.stringify(updated, null, 2)}
`;
      writeFileSync18(resolved, updatedRaw, "utf8");
      info(`Set author to @${githubUser} in ${file}.`);
    } catch {
    }
  }
  const json = existsSync44(resolved) ? readFileSync40(resolved, "utf8") : raw;
  const url = buildProposeUrl({
    githubOwner: KANDOWN_THEME_REPO_OWNER,
    githubRepo: KANDOWN_THEME_REPO_NAME,
    themeId: theme.id,
    json
  });
  success(`Open this URL in your browser to propose "${theme.id}" via PR:`);
  log(url);
  log("");
  info(`If you are not a ${KANDOWN_THEME_REPO_OWNER} collaborator, GitHub will fork the repo automatically and open a PR from your fork.`);
  log("");
  log(`${c.dim}Don't forget to add an entry to ${DEFAULT_REGISTRY_URL2} in the same PR:${c.reset}`);
  const entryJson = JSON.stringify({
    id: theme.id,
    name: theme.id,
    author: githubUser || theme.author || "unknown",
    description: theme.description ?? "",
    repo: `https://github.com/${KANDOWN_THEME_REPO_OWNER}/${KANDOWN_THEME_REPO_NAME}`,
    path: `registry/themes/${theme.id}.json`,
    ref: "main",
    tags: ["community"]
  }, null, 2);
  log(c.dim + entryJson + c.reset);
}

// src/cli/cli.ts
init_workflows_cli();
async function cmdTui(screen, rawArgs) {
  const args = parseArgs(rawArgs);
  const kandownDir = resolveKandownDir(args.path, process.cwd());
  await launchTui(screen, kandownDir);
}
async function main() {
  const rawArgs = process.argv.slice(2);
  if (rawArgs.length === 1 && (rawArgs[0] === "--version" || rawArgs[0] === "version")) {
    log(getCurrentVersion());
    return;
  }
  const { cmd, rest } = splitCommand(rawArgs);
  const skipUpdate = rawArgs.includes("--no-update-check") || process.env.KANDOWN_NO_UPDATE === "1";
  if (!skipUpdate) {
    await checkForUpdate(process.argv);
  }
  switch (cmd) {
    case "init":
      cmdInit(rest);
      break;
    case "update":
    case "upgrade":
      await cmdUpdate(rest);
      break;
    case "doctor":
      await cmdDoctor(rest);
      break;
    case "work":
      await cmdWork(rest);
      break;
    case "board":
      await cmdTui("board", rest);
      break;
    case "settings":
      await cmdTui("settings", rest);
      break;
    case "list":
    case "ls":
      cmdList(rest);
      break;
    case "show":
      cmdShow(rest);
      break;
    case "create":
    case "new":
      cmdCreate(rest);
      break;
    case "move":
      await cmdMove(rest);
      break;
    case "reslug":
      cmdReslug(rest);
      break;
    case "undo":
      cmdUndo(rest);
      break;
    case "rank":
      cmdRank(rest);
      break;
    case "assign":
      cmdAssign(rest);
      break;
    case "commit":
      cmdCommit(rest);
      break;
    case "run":
      await cmdRun(rest);
      break;
    case "agents":
      cmdAgents(rest);
      break;
    case "ki":
      await cmdKi(rest);
      break;
    case "extension":
    case "extensions":
      await cmdExtension(rest);
      break;
    case "plugin":
    case "plugins":
      await cmdPlugin(rest);
      break;
    case "theme":
    case "themes":
      await cmdTheme(rest);
      break;
    case "workflow":
    case "workflows":
      await cmdWorkflow(rest);
      break;
    case "tasks":
      printTaskCommandsHelp();
      break;
    case "projects":
      cmdProjects(rest);
      break;
    case "export":
      cmdExport(rest);
      break;
    case "import":
      cmdImport(rest);
      break;
    case "mcp": {
      const { kandownDir } = ensureKandownDir(rest);
      startMcpServer(kandownDir);
      break;
    }
    case "help":
    case "--help":
    case "-h":
      help();
      break;
    case "daemon":
      await cmdDaemon(rest);
      break;
    case void 0: {
      const parsed = parseArgs(rest);
      const kandownDir = resolveKandownDir(parsed.path, process.cwd());
      if (existsSync45(join53(kandownDir, "kandown.json"))) {
        let status = await getDaemonStatus(kandownDir);
        if (!status.running) {
          status = await startProjectDaemon(kandownDir);
        }
        if (!parsed.flags["no-open"]) {
          const urlToOpen = status.metadata?.url || join53(kandownDir, "kandown.html");
          openBrowser(urlToOpen);
        }
      } else if (!process.stdin.isTTY) {
        err(`No kandown project found at ${c.bold}${kandownDir}${c.reset} \u2014 run ${c.cyan}kandown init${c.reset} first.`);
        process.exit(1);
      }
      await launchTui("board", kandownDir);
      break;
    }
    default: {
      if (!cmd || cmd.startsWith("-")) {
        help();
        break;
      }
      const parsed = parseArgs(rest);
      const kandownDir = resolveKandownDir(parsed.path, process.cwd());
      if (existsSync45(join53(kandownDir, "kandown.json"))) {
        const positional = rest.filter((a) => !a.startsWith("-") && !a.startsWith("--path"));
        const ran = await dispatchContributedCommand(kandownDir, cmd, positional.join(" "));
        if (ran) break;
      }
      err(`Unknown command: ${cmd}`);
      help();
      process.exit(1);
    }
  }
}
void main();
/*! Bundled license information:

chokidar/esm/index.js:
  (*! chokidar - MIT License (c) 2012 Paul Miller (paulmillr.com) *)
*/
