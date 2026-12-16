import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export interface Repo {
  dir: string;
  git: (...args: string[]) => string;
  commit: (message: string, files: Record<string, string>, author?: string) => void;
}

/** A throwaway repository with deterministic dates and identities. */
export function tempRepo(): Repo {
  const dir = mkdtempSync(join(tmpdir(), "owl-git-notes-"));
  let clock = Date.parse("2026-03-01T10:00:00Z");
  const env = (author: string) => {
    clock += 60_000;
    const date = new Date(clock).toISOString();
    return {
      ...process.env,
      GIT_AUTHOR_NAME: author,
      GIT_AUTHOR_EMAIL: `${author.toLowerCase()}@example.com`,
      GIT_COMMITTER_NAME: author,
      GIT_COMMITTER_EMAIL: `${author.toLowerCase()}@example.com`,
      GIT_AUTHOR_DATE: date,
      GIT_COMMITTER_DATE: date,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
    };
  };
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8", env: env("Ada") });
  git("init", "-q", "-b", "main");
  return {
    dir,
    git,
    commit(message, files, author = "Ada") {
      for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), content);
      }
      execFileSync("git", ["add", "-A"], { cwd: dir, env: env(author) });
      execFileSync("git", ["-c", "commit.gpgsign=false", "commit", "-q", "-m", message], {
        cwd: dir,
        env: env(author),
      });
    },
  };
}

/** Repository with a v1.0.0 tag followed by six commits. */
export function sampleRepo(): Repo {
  const repo = tempRepo();
  repo.commit("chore: initial commit", { "README.md": "# demo\n" });
  repo.git("tag", "v1.0.0");
  repo.commit("feat(api): add pagination to the list endpoint (#12)", {
    "src/api/list.ts": "a\nb\nc\n",
  });
  repo.commit(
    "fix: reject negative amounts\n\nCloses #15 and #9.",
    { "src/money.ts": "x\n" },
    "Grace",
  );
  repo.commit(
    "feat(auth)!: require a token on every route\n\nBREAKING CHANGE: anonymous access is removed;\nsend an Authorization header.",
    { "src/auth.ts": "t\n", "docs/auth.md": "d\nd\n" },
  );
  repo.commit("chore: bump dev dependencies", { "package.json": "{}\n" });
  repo.commit("Update the readme", { "README.md": "# demo\n\nmore\n" }, "Grace");
  repo.commit("perf: cache the parsed schema", { "src/api/list.ts": "a\nb\nc\nd\n" });
  return repo;
}
