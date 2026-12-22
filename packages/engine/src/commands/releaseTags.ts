import fs from 'node:fs';
import path from 'node:path';

/**
 * The release tags of the specs (docs/guide/releases.md): `@next` marks tests of the coming release, `@outgoing` tests
 * of behaviour that it changes. After the release the first tag has to go, and the tests with the second one.
 */

/** A test, or a `describe` block, with its place in the spec. */
export interface TaggedTest {
  /** Relative to the project, forward slashes. */
  file: string;
  line: number;
  title: string;
}

export interface FinishedRelease {
  /** Tests that lost their `@next` tag. */
  released: TaggedTest[];
  /** `@outgoing` tests: to be deleted by a person. */
  outgoing: TaggedTest[];
  /** `@next` outside of a `tag` option, e.g. in a title or a constant: to be changed by a person. */
  leftovers: Omit<TaggedTest, 'title'>[];
}

const TAG_OPTION = /\btag\s*:\s*(\[[^\]]*\]|[\w$.]+|(['"`])[^'"`]*\2)/g;
const TITLE = /\b(?:it|test|describe)(?:\.\w+)*\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;

const tagExpression = (name: string) => `(?:\\bTags\\.${name}\\b|(['"\`])@${name}\\1)`;
const NEXT = tagExpression('next');
const OUTGOING = new RegExp(tagExpression('outgoing'));

const lineAt = (text: string, index: number) => text.slice(0, index).split('\n').length;

function withoutNext(value: string): string {
  if (!value.startsWith('[')) {
    return new RegExp(`^${NEXT}$`).test(value) ? '[]' : value;
  }
  return value
    .replace(new RegExp(`${NEXT}\\s*,[^\\S\\n]*`, 'g'), '')
    .replace(new RegExp(`(?:,\\s*)?${NEXT}`, 'g'), '');
}

/** Removes `@next` from the tags of one spec and finds its `@outgoing` tests. */
export function finishSpec(file: string, text: string): FinishedRelease & { text: string } {
  const titles = [...text.matchAll(TITLE)];
  const testAt = (index: number): TaggedTest => {
    const match = titles.findLast((candidate) => candidate.index < index);
    return { file, line: lineAt(text, match?.index ?? index), title: match?.[2] ?? '(no title)' };
  };
  const released: TaggedTest[] = [];
  const outgoing: TaggedTest[] = [];
  const result = text.replace(TAG_OPTION, (option: string, value: string, _quote, index: number) => {
    if (OUTGOING.test(value)) {
      outgoing.push(testAt(index));
    }
    const kept = withoutNext(value);
    if (kept === value) {
      return option;
    }
    released.push(testAt(index));
    return option.slice(0, option.length - value.length) + kept;
  });
  const leftovers = [...result.matchAll(/\bTags\.next\b|@next(?![\w-])/g)].map((match) => ({
    file,
    line: lineAt(result, match.index),
  }));
  return { text: result, released, outgoing, leftovers };
}

/** {@link finishSpec} for all specs of a project; writes the changed ones unless `dryRun`. */
export function finishRelease(root: string, options: { dryRun?: boolean } = {}): FinishedRelease {
  const finished: FinishedRelease = { released: [], outgoing: [], leftovers: [] };
  const specs = path.join(root, 'spec');
  const files = fs.existsSync(specs)
    ? fs
        .readdirSync(specs, { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.ts'))
        .sort()
    : [];
  for (const file of files) {
    const absolute = path.join(specs, file);
    const text = fs.readFileSync(absolute, 'utf8');
    const spec = finishSpec(path.posix.join('spec', file.split(path.sep).join('/')), text);
    finished.released.push(...spec.released);
    finished.outgoing.push(...spec.outgoing);
    finished.leftovers.push(...spec.leftovers);
    if (spec.text !== text && !options.dryRun) {
      fs.writeFileSync(absolute, spec.text);
    }
  }
  return finished;
}
