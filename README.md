<p align="center"><img src="docs/banner.svg" alt="owl-git-notes" width="100%"></p>

# owl-git-notes

[![CI](https://github.com/fsinama/owl-git-notes/actions/workflows/ci.yml/badge.svg)](https://github.com/fsinama/owl-git-notes/actions/workflows/ci.yml)

Changelog generator that builds concise release notes from Git commits and diff statistics, and writes nothing that is not in the repository.

## Problem

Release notes written by hand are late, and release notes written by a text generator describe changes that did not happen. owl-git-notes only reports what Git records: the commits of a range grouped by Conventional Commits type, the breaking changes with their notes, the referenced issues, and the measured size of the diff.

## Quick start

```bash
npm install -g github:fsinama/owl-git-notes
owl-git-notes                                  # commits since the most recent tag
owl-git-notes v1.0.0..v1.1.0
owl-git-notes -t v1.1.0 -o CHANGELOG.md --prepend
```

## Example

Commits since `v1.0.0`:

```text
feat(api): add pagination to the list endpoint (#12)
fix: reject negative amounts                         body: Closes #15 and #9.
feat(auth)!: require a token on every route          footer: BREAKING CHANGE: anonymous access is removed; ...
chore: bump dev dependencies
Update the readme
perf: cache the parsed schema
```

Output of `owl-git-notes -t v1.1.0`:

```markdown
## v1.1.0 (2026-03-01)

### Breaking changes

- **auth:** require a token on every route (a32778b)
  anonymous access is removed; send an Authorization header.

### Features

- **api:** add pagination to the list endpoint (3952bf8, #12)
- **auth:** require a token on every route (a32778b)

### Fixes

- reject negative amounts (5d0c1ae, #9, #15)

### Performance

- cache the parsed schema (9b1f3c2)

### Statistics

- 6 commits by 2 authors
- 6 files changed, 11 insertions, 0 deletions
- Most changed: `src/` (6 lines), `docs/` (2 lines), `README.md` (2 lines), `package.json` (1 line)
- 2 commits not listed (maintenance types; use --all to include them)

Full diff: https://github.com/example/demo/compare/v1.0.0...HEAD
```

## Architecture and configuration

```text
src/
  git.ts     git log with numstat, last tag, remote URL
  notes.ts   Conventional Commits parsing, sections, statistics, Markdown
  cli.ts     range and option parsing, file output
```

There is no runtime dependency; the `git` executable must be on the `PATH`. Merge commits are skipped, so each change is counted once.

### What is listed

| Commit type | Section | Listed by default |
| --- | --- | --- |
| `feat` | Features | yes |
| `fix` | Fixes | yes |
| `perf` | Performance | yes |
| `revert` | Reverts | yes |
| `refactor`, `docs`, `test`, `build`, `ci`, `style`, `chore` | one section each | with `--all` |
| anything else, including subjects without a type | Other changes | with `--all` |

A commit marked with `!` or carrying a `BREAKING CHANGE:` footer is always listed, under Breaking changes and in its own section. The date is the author date of the newest commit of the range, so the same range always produces the same notes.

### Range

| Argument | Notes cover |
| --- | --- |
| none | most recent tag to `HEAD`; the whole history when there is no tag |
| `<to>` | the tag before `<to>` up to `<to>` |
| `<from>..<to>` | exactly that range |

### Options

| Option | Effect |
| --- | --- |
| `-t, --title <text>` | Heading; default is the `<to>` ref, or `Unreleased` for `HEAD` |
| `-a, --all` | List every commit type |
| `--areas <n>` | Number of most-changed top-level paths, default 5 |
| `-f, --format <kind>` | `markdown` (default) or `json` |
| `-o, --output <file>` | Write to a file |
| `--prepend` | With `--output`: insert above the existing entries, below the `# ` title |
| `-C <dir>` | Run in another repository |

### Library

```ts
import { formatMarkdown, generateNotes } from "owl-git-notes";

const notes = generateNotes(process.cwd(), { from: "v1.0.0", to: "v1.1.0" });
console.log(notes.stats.commits, formatMarkdown(notes));
```

### Development

```bash
npm install
npm run lint
npm test
```

## License

MIT, see [LICENSE](LICENSE).
