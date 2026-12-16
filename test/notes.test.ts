import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { prepend, run } from "../src/cli.ts";
import { remoteUrl } from "../src/git.ts";
import { formatMarkdown, generateNotes, parseCommit } from "../src/notes.ts";
import { sampleRepo, tempRepo } from "./helpers.ts";

const parse = (subject: string, body = "") => parseCommit({ hash: "a".repeat(40), subject, body });

function cli(argv: string[], cwd: string) {
  let stdout = "";
  let stderr = "";
  const code = run(argv, {
    stdout: (t) => {
      stdout += t;
    },
    stderr: (t) => {
      stderr += t;
    },
    cwd,
  });
  return { code, stdout, stderr };
}

describe("parseCommit", () => {
  it("reads type, scope, description and references", () => {
    const c = parse(
      "Fix(parser): handle empty input (#42)",
      "Refs #7, see also #42.\nNot a ref: abc#3",
    );
    assert.deepEqual(
      [c.type, c.scope, c.description, c.references],
      ["fix", "parser", "handle empty input", [7, 42]],
    );
  });

  it("detects breaking changes from the marker and from the footer", () => {
    assert.equal(parse("feat!: drop Node 20").breaking, true);
    const footer = parse(
      "refactor: rename option",
      "Details.\n\nBREAKING CHANGE: `--out` is now\n`--output`.\n\nReviewed-by: Z",
    );
    assert.equal(footer.breaking, true);
    assert.equal(footer.breakingNote, "`--out` is now `--output`.");
    assert.equal(parse("feat: add x", "nothing breaking here").breaking, false);
  });

  it("files unconventional and unknown types under other", () => {
    assert.deepEqual(
      [parse("Update the readme").type, parse("Update the readme").conventional],
      ["other", false],
    );
    assert.equal(parse("wip: half done").type, "other");
    assert.equal(parse("Merge: something").type, "other");
  });
});

describe("generateNotes", () => {
  it("covers the commits since the last tag", () => {
    const repo = sampleRepo();
    const notes = generateNotes(repo.dir);
    assert.equal(notes.from, "v1.0.0");
    assert.equal(notes.title, "Unreleased");
    assert.deepEqual(
      notes.sections.map((s) => [s.title, s.changes.length]),
      [
        ["Features", 2],
        ["Fixes", 1],
        ["Performance", 1],
      ],
    );
    assert.equal(notes.hidden, 2);
    assert.deepEqual(notes.stats, {
      commits: 6,
      authors: 2,
      filesChanged: 6,
      insertions: 11,
      deletions: 0,
      areas: [
        { path: "src/", files: 3, lines: 6 },
        { path: "docs/", files: 1, lines: 2 },
        { path: "README.md", files: 1, lines: 2 },
        { path: "package.json", files: 1, lines: 1 },
      ],
    });
  });

  it("renders factual markdown", () => {
    const repo = sampleRepo();
    repo.git("remote", "add", "origin", "git@github.com:example/demo.git");
    const short = (subject: string) =>
      repo.git("log", "--format=%h", "--abbrev=7", `--grep=${subject}`).trim();
    assert.equal(
      formatMarkdown(generateNotes(repo.dir, { title: "v1.1.0" })),
      `## v1.1.0 (2026-03-01)

### Breaking changes

- **auth:** require a token on every route (${short("require a token")})
  anonymous access is removed; send an Authorization header.

### Features

- **api:** add pagination to the list endpoint (${short("pagination")}, #12)
- **auth:** require a token on every route (${short("require a token")})

### Fixes

- reject negative amounts (${short("negative")}, #9, #15)

### Performance

- cache the parsed schema (${short("cache")})

### Statistics

- 6 commits by 2 authors
- 6 files changed, 11 insertions, 0 deletions
- Most changed: \`src/\` (6 lines), \`docs/\` (2 lines), \`README.md\` (2 lines), \`package.json\` (1 line)
- 2 commits not listed (maintenance types; use --all to include them)

Full diff: https://github.com/example/demo/compare/v1.0.0...HEAD
`,
    );
  });

  it("lists every type with all, and handles ranges, tags and empty ranges", () => {
    const repo = sampleRepo();
    const all = generateNotes(repo.dir, { all: true });
    assert.deepEqual(
      all.sections.map((s) => s.title),
      ["Features", "Fixes", "Performance", "Chores", "Other changes"],
    );
    assert.equal(all.hidden, 0);

    repo.git("tag", "v1.1.0");
    const tagged = generateNotes(repo.dir, { to: "v1.1.0" });
    assert.deepEqual([tagged.from, tagged.title, tagged.stats.commits], ["v1.0.0", "v1.1.0", 6]);
    assert.equal(generateNotes(repo.dir, { from: "v1.1.0~2", to: "v1.1.0" }).stats.commits, 2);
    assert.match(
      formatMarkdown(generateNotes(repo.dir)),
      /^## Unreleased \(1970-01-01\)\n\nNo commits since v1.1.0\.\n$/,
    );
    assert.throws(() => generateNotes(repo.dir, { from: "nope" }));
  });

  it("starts from the first commit when there is no tag and follows renames", () => {
    const repo = tempRepo();
    repo.commit("feat: first", { "src/a.ts": "1\n2\n3\n" });
    repo.git("mv", "src/a.ts", "src/b.ts");
    repo.commit("refactor: rename a to b", {});
    const notes = generateNotes(repo.dir, { all: true });
    assert.equal(notes.from, undefined);
    assert.equal(notes.compareUrl, undefined);
    assert.deepEqual(notes.stats.areas, [{ path: "src/", files: 2, lines: 3 }]);
  });

  it("normalises remote URLs", () => {
    const repo = tempRepo();
    assert.equal(remoteUrl(repo.dir), undefined);
    repo.git("remote", "add", "origin", "https://user@gitlab.com/group/sub/project.git");
    assert.equal(remoteUrl(repo.dir), "https://gitlab.com/group/sub/project");
  });
});

describe("cli", () => {
  it("prints markdown and json", () => {
    const repo = sampleRepo();
    const md = cli([], repo.dir);
    assert.equal(md.code, 0, md.stderr);
    assert.match(md.stdout, /^## Unreleased \(2026-03-01\)\n/);
    const json = JSON.parse(cli(["-f", "json", "v1.0.0..HEAD~1", "--areas", "1"], repo.dir).stdout);
    assert.equal(json.stats.commits, 5);
    assert.equal(json.stats.areas.length, 1);
  });

  it("writes and prepends to a changelog file", () => {
    const repo = sampleRepo();
    const file = join(repo.dir, "NOTES.md");
    writeFileSync(file, "# Changelog\n\n## v1.0.0 (2026-01-01)\n\n- first\n");
    const r = cli(["-o", "NOTES.md", "--prepend", "-t", "v1.1.0"], repo.dir);
    assert.equal(r.stdout, "Wrote NOTES.md\n");
    const text = readFileSync(file, "utf8");
    assert.match(text, /^# Changelog\n\n## v1\.1\.0 \(2026-03-01\)\n/);
    assert.match(text, /\n\n## v1\.0\.0 \(2026-01-01\)\n\n- first\n$/);
    assert.equal(prepend("## old\n", "## new\n"), "## new\n\n## old\n");
  });

  it("reports git and usage errors", () => {
    const repo = sampleRepo();
    assert.equal(cli(["nope..HEAD"], repo.dir).code, 1);
    assert.equal(cli(["-C", "/"], repo.dir).code, 1);
    assert.equal(cli(["a", "b"], repo.dir).code, 2);
    assert.equal(cli(["..HEAD"], repo.dir).code, 2);
    assert.equal(cli(["-f", "html"], repo.dir).code, 2);
    assert.equal(cli(["--prepend"], repo.dir).code, 2);
  });
});
