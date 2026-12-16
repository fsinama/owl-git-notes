import { lastTag, type RawCommit, readCommits, remoteUrl, resolveRef } from "./git.ts";

export const VERSION = "0.1.0";

export interface Change {
  hash: string;
  type: string;
  scope?: string;
  description: string;
  breaking: boolean;
  /** Text of the BREAKING CHANGE footer, when present. */
  breakingNote?: string;
  /** Issue or pull request numbers referenced by the commit. */
  references: number[];
  conventional: boolean;
}

export interface Section {
  title: string;
  changes: Change[];
}

export interface Stats {
  commits: number;
  authors: number;
  filesChanged: number;
  insertions: number;
  deletions: number;
  /** Top-level paths ordered by changed lines. */
  areas: Array<{ path: string; files: number; lines: number }>;
}

export interface ReleaseNotes {
  title: string;
  from?: string;
  to: string;
  date: string;
  compareUrl?: string;
  breaking: Change[];
  sections: Section[];
  /** Commits whose type is hidden by default (chore, ci, test, ...). */
  hidden: number;
  stats: Stats;
}

export interface NotesOptions {
  from?: string;
  to?: string;
  title?: string;
  /** Include every commit type, and commits that do not follow the convention. */
  all?: boolean;
  /** Number of areas listed in the statistics (default 5). */
  areas?: number;
}

const SECTION_ORDER: Array<[string, string]> = [
  ["feat", "Features"],
  ["fix", "Fixes"],
  ["perf", "Performance"],
  ["revert", "Reverts"],
  ["refactor", "Refactoring"],
  ["docs", "Documentation"],
  ["test", "Tests"],
  ["build", "Build"],
  ["ci", "Continuous integration"],
  ["style", "Style"],
  ["chore", "Chores"],
  ["other", "Other changes"],
];
const VISIBLE = new Set(["feat", "fix", "perf", "revert"]);
const HEADER = /^(\w+)(?:\(([^)]+)\))?(!)?:\s+(.+)$/;

/** Parses one commit according to Conventional Commits 1.0. */
export function parseCommit(commit: Pick<RawCommit, "hash" | "subject" | "body">): Change {
  const header = HEADER.exec(commit.subject);
  const footer = /(?:^|\n)BREAKING[ -]CHANGE:\s*([\s\S]+?)(?=\n\n|\n[\w-]+: |$)/.exec(commit.body);
  const references = new Set<number>();
  for (const m of `${commit.subject}\n${commit.body}`.matchAll(/(?:^|[\s(])#(\d+)\b/g))
    references.add(Number(m[1]));
  const change: Change = {
    hash: commit.hash,
    type: header ? (header[1] as string).toLowerCase() : "other",
    description: (header ? (header[4] as string) : commit.subject)
      .replace(/\s*\(#\d+\)\s*$/, "")
      .trim(),
    breaking: Boolean(header?.[3]) || footer !== null,
    references: [...references].sort((a, b) => a - b),
    conventional: header !== null,
  };
  if (header?.[2]) change.scope = header[2];
  if (footer) change.breakingNote = (footer[1] as string).replace(/\s+/g, " ").trim();
  if (!SECTION_ORDER.some(([type]) => type === change.type)) change.type = "other";
  return change;
}

export function computeStats(commits: RawCommit[], areaCount = 5): Stats {
  const files = new Set<string>();
  const areas = new Map<string, { files: Set<string>; lines: number }>();
  let insertions = 0;
  let deletions = 0;
  for (const commit of commits) {
    for (const file of commit.files) {
      files.add(file.path);
      insertions += file.added;
      deletions += file.deleted;
      const top = file.path.includes("/") ? `${file.path.split("/")[0]}/` : file.path;
      const area = areas.get(top) ?? { files: new Set<string>(), lines: 0 };
      area.files.add(file.path);
      area.lines += file.added + file.deleted;
      areas.set(top, area);
    }
  }
  return {
    commits: commits.length,
    authors: new Set(commits.map((c) => c.author)).size,
    filesChanged: files.size,
    insertions,
    deletions,
    areas: [...areas.entries()]
      .map(([path, a]) => ({ path, files: a.files.size, lines: a.lines }))
      .sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path))
      .slice(0, areaCount),
  };
}

/** Builds release notes from already-read commits. Pure: no git access. */
export function buildNotes(
  commits: RawCommit[],
  meta: { title: string; from?: string; to: string; date: string; repository?: string },
  options: NotesOptions = {},
): ReleaseNotes {
  const changes = commits.map(parseCommit);
  const shown = changes.filter((c) => options.all || VISIBLE.has(c.type) || c.breaking);
  const sections: Section[] = [];
  for (const [type, title] of SECTION_ORDER) {
    const list = shown.filter((c) => c.type === type);
    if (list.length) sections.push({ title, changes: list });
  }
  const notes: ReleaseNotes = {
    title: meta.title,
    to: meta.to,
    date: meta.date,
    breaking: changes.filter((c) => c.breaking),
    sections,
    hidden: changes.length - shown.length,
    stats: computeStats(commits, options.areas ?? 5),
  };
  if (meta.from) notes.from = meta.from;
  if (meta.repository && meta.from)
    notes.compareUrl = `${meta.repository}/compare/${meta.from}...${meta.to}`;
  return notes;
}

/** Reads the repository at `cwd` and builds the notes for `from..to`. */
export function generateNotes(cwd: string, options: NotesOptions = {}): ReleaseNotes {
  const to = options.to ?? "HEAD";
  resolveRef(cwd, to);
  let from = options.from;
  if (from === undefined) {
    const tag = lastTag(cwd, to);
    // When `to` is itself the latest tag, compare with the tag before it.
    from = tag !== undefined && tag === to ? lastTag(cwd, `${to}^`) : tag;
  } else resolveRef(cwd, from);
  const commits = readCommits(cwd, from ? `${from}..${to}` : to);
  const date = (commits.at(-1)?.date ?? new Date(0).toISOString()).slice(0, 10);
  const meta: Parameters<typeof buildNotes>[1] = {
    title: options.title ?? (to === "HEAD" ? "Unreleased" : to),
    to,
    date,
  };
  if (from) meta.from = from;
  const repository = remoteUrl(cwd);
  if (repository) meta.repository = repository;
  return buildNotes(commits, meta, options);
}

function line(change: Change): string {
  const scope = change.scope ? `**${change.scope}:** ` : "";
  const refs = change.references.map((n) => `#${n}`).join(", ");
  return `- ${scope}${change.description} (${change.hash.slice(0, 7)}${refs ? `, ${refs}` : ""})`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function formatMarkdown(notes: ReleaseNotes): string {
  const out: string[] = [`## ${notes.title} (${notes.date})`, ""];
  if (notes.stats.commits === 0) {
    out.push(`No commits${notes.from ? ` since ${notes.from}` : ""}.`, "");
    return out.join("\n");
  }
  if (notes.breaking.length) {
    out.push("### Breaking changes", "");
    for (const c of notes.breaking) {
      out.push(line(c));
      if (c.breakingNote) out.push(`  ${c.breakingNote}`);
    }
    out.push("");
  }
  for (const section of notes.sections) {
    out.push(`### ${section.title}`, "", ...section.changes.map(line), "");
  }
  const s = notes.stats;
  out.push(
    "### Statistics",
    "",
    `- ${plural(s.commits, "commit")} by ${plural(s.authors, "author")}`,
    `- ${plural(s.filesChanged, "file")} changed, ${plural(s.insertions, "insertion")}, ${plural(s.deletions, "deletion")}`,
  );
  if (s.areas.length)
    out.push(
      `- Most changed: ${s.areas.map((a) => `\`${a.path}\` (${plural(a.lines, "line")})`).join(", ")}`,
    );
  if (notes.hidden)
    out.push(
      `- ${plural(notes.hidden, "commit")} not listed (maintenance types; use --all to include them)`,
    );
  if (notes.compareUrl) out.push("", `Full diff: ${notes.compareUrl}`);
  out.push("");
  return out.join("\n");
}
