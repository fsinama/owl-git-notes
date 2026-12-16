import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { formatMarkdown, generateNotes, type NotesOptions, VERSION } from "./notes.ts";

const HELP = `Usage: owl-git-notes [options] [range]

Builds release notes from the commits of a range. Without a range, the notes
cover the commits since the most recent tag.

  range                 <from>..<to>, or a single <to> ref

Options:
  -t, --title <text>    Heading (default: the <to> ref, or "Unreleased")
  -a, --all             List every commit type, not only feat, fix, perf and revert
      --areas <n>       Number of most-changed paths in the statistics (default 5)
  -f, --format <kind>   markdown (default) or json
  -o, --output <file>   Write to a file instead of stdout
      --prepend         With --output: insert above the existing content, below a "# " title
  -C <dir>              Run in another repository
  -h, --help
  -v, --version

Exit codes: 0 notes written, 1 git error, 2 usage error.
`;

export interface CliIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  cwd: string;
}

const defaultIO: CliIO = {
  stdout: (t) => process.stdout.write(t),
  stderr: (t) => process.stderr.write(t),
  cwd: process.cwd(),
};

/** Inserts `notes` after the first level-1 heading of `existing`, or at the top. */
export function prepend(existing: string, notes: string): string {
  const match = /^# .*\n+/m.exec(existing);
  if (match?.index !== 0) return `${notes}\n${existing}`;
  return `${match[0].trimEnd()}\n\n${notes}\n${existing.slice(match[0].length)}`;
}

export function run(argv: string[], io: CliIO = defaultIO): number {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        title: { type: "string", short: "t" },
        all: { type: "boolean", short: "a", default: false },
        areas: { type: "string", default: "5" },
        format: { type: "string", short: "f", default: "markdown" },
        output: { type: "string", short: "o" },
        prepend: { type: "boolean", default: false },
        C: { type: "string", short: "C" },
        help: { type: "boolean", short: "h", default: false },
        version: { type: "boolean", short: "v", default: false },
      },
    });
  } catch (error) {
    io.stderr(`${(error as Error).message}\n`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.version) {
    io.stdout(`${VERSION}\n`);
    return 0;
  }
  if (values.help) {
    io.stdout(HELP);
    return 0;
  }
  const kind = String(values.format);
  const areas = Number(values.areas);
  if (
    !["markdown", "json"].includes(kind) ||
    positionals.length > 1 ||
    !Number.isInteger(areas) ||
    areas < 0
  ) {
    io.stderr(
      positionals.length > 1
        ? "Only one range is accepted\n"
        : `Invalid --format or --areas value\n`,
    );
    return 2;
  }
  if (values.prepend && !values.output) {
    io.stderr("--prepend needs --output\n");
    return 2;
  }
  const options: NotesOptions = { all: values.all === true, areas };
  if (values.title) options.title = String(values.title);
  const range = positionals[0];
  if (range?.includes("..")) {
    const [from, to] = range.split(/\.{2,3}/);
    if (!from || !to) {
      io.stderr("A range needs both ends: <from>..<to>\n");
      return 2;
    }
    options.from = from;
    options.to = to;
  } else if (range) options.to = range;

  try {
    const cwd = resolve(io.cwd, String(values.C ?? "."));
    const notes = generateNotes(cwd, options);
    const text = kind === "json" ? `${JSON.stringify(notes, null, 2)}\n` : formatMarkdown(notes);
    if (!values.output) io.stdout(text);
    else {
      const file = resolve(io.cwd, String(values.output));
      const existing = values.prepend && existsSync(file) ? readFileSync(file, "utf8") : "";
      writeFileSync(file, existing ? prepend(existing, text) : text);
      io.stdout(`Wrote ${values.output}\n`);
    }
    return 0;
  } catch (error) {
    io.stderr(`${(error as Error).message}\n`);
    return 1;
  }
}
