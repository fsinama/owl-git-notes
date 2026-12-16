import { execFileSync } from "node:child_process";

export interface RawCommit {
  hash: string;
  author: string;
  date: string;
  subject: string;
  body: string;
  files: Array<{ path: string; added: number; deleted: number }>;
}

const RS = "\x1e";
const US = "\x1f";

export function git(cwd: string, args: string[]): string {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 256 * 1024 * 1024,
    });
  } catch (error) {
    const stderr = String((error as { stderr?: unknown }).stderr ?? "").trim();
    throw new Error(stderr.split("\n")[0] || `git ${args[0]} failed`);
  }
}

/** Most recent tag reachable from `ref`, or undefined when there is none. */
export function lastTag(cwd: string, ref = "HEAD"): string | undefined {
  try {
    return git(cwd, ["describe", "--tags", "--abbrev=0", ref]).trim() || undefined;
  } catch {
    return undefined;
  }
}

export function resolveRef(cwd: string, ref: string): string {
  return git(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).trim();
}

/** `https://host/owner/repo` for the origin remote, when it has one. */
export function remoteUrl(cwd: string): string | undefined {
  let url: string;
  try {
    url = git(cwd, ["remote", "get-url", "origin"]).trim();
  } catch {
    return undefined;
  }
  const ssh = /^(?:ssh:\/\/)?git@([^:/]+)[:/](.+?)(?:\.git)?$/.exec(url);
  if (ssh) return `https://${ssh[1]}/${ssh[2]}`;
  const http = /^https?:\/\/(?:[^@/]+@)?([^/]+)\/(.+?)(?:\.git)?\/?$/.exec(url);
  return http ? `https://${http[1]}/${http[2]}` : undefined;
}

/** Renames in numstat appear as `old => new` or `dir/{old => new}/file`. */
function finalPath(path: string): string {
  return path
    .replace(/\{[^{}]* => ([^{}]*)\}/g, "$1")
    .replace(/^.* => /, "")
    .replace(/\/\//g, "/");
}

/** Commits of `range`, oldest first, without merge commits. */
export function readCommits(cwd: string, range: string): RawCommit[] {
  const format = `${RS}%H${US}%an${US}%aI${US}%s${US}%b${US}`;
  const out = git(cwd, [
    "log",
    "--no-merges",
    "--reverse",
    "--numstat",
    `--format=${format}`,
    range,
  ]);
  const commits: RawCommit[] = [];
  for (const chunk of out.split(RS).slice(1)) {
    const [hash, author, date, subject, body, stats = ""] = chunk.split(US);
    const files = stats
      .split("\n")
      .map((line) => /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line))
      .filter((m): m is RegExpExecArray => m !== null)
      .map((m) => ({
        path: finalPath(m[3] as string),
        added: Number(m[1]) || 0,
        deleted: Number(m[2]) || 0,
      }));
    commits.push({
      hash: hash as string,
      author: author as string,
      date: date as string,
      subject: (subject as string).trim(),
      body: (body ?? "").trim(),
      files,
    });
  }
  return commits;
}
