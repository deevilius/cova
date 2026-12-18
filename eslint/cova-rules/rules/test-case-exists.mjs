import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { isSpecFile, normalizedFilename, staticString } from '../utils.mjs';

/** Same form as `testCase()` of `@comdirect-qa/cova-core`. */
const TEST_CASE_ID = /^[A-Z][A-Z0-9]*-TC-\d{4,}$/;
/** How long the ids of a library are kept before the files are read again (the editor keeps ESLint running). */
const CACHE_MS = 2000;
const cache = new Map();

/** The project folder of a file: the nearest folder above it with a `package.json`. */
function projectRoot(file) {
  let dir = path.dirname(path.resolve(file));
  for (;;) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/** Id and status of every case in `qa/library/<capability>/<ID>.md` – read from the front matter only. */
export function libraryCases(root) {
  const cached = cache.get(root);
  if (cached && Date.now() - cached.time < CACHE_MS) return cached.cases;
  const cases = new Map();
  const library = path.join(root, 'qa', 'library');
  if (fs.existsSync(library)) {
    for (const folder of fs.readdirSync(library, { withFileTypes: true })) {
      if (!folder.isDirectory()) continue;
      for (const name of fs.readdirSync(path.join(library, folder.name))) {
        if (!name.endsWith('.md')) continue;
        const text = fs.readFileSync(path.join(library, folder.name, name), 'utf8');
        const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';
        const id = /^id:\s*['"]?([^'"\s#]+)/m.exec(front)?.[1];
        const status = /^status:\s*['"]?([^'"\s#]+)/m.exec(front)?.[1];
        if (id) cases.set(id, { status, file: `qa/library/${folder.name}/${name}` });
      }
    }
  }
  cache.set(root, { time: Date.now(), cases });
  return cases;
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: "Requires every testCase('<ID>') in a spec to name a case of the project's test library.",
    },
    schema: [],
    messages: {
      dynamicId:
        "testCase(…) needs the id as a plain string, e.g. testCase('SAUCE-TC-0001') – only then can it be " +
        'checked and traced to Octane.',
      badId: "testCase('{{id}}'): a test case id looks like SAUCE-TC-0042 (<PREFIX>-TC-<number>).",
      unknownId:
        "testCase('{{id}}') is not in the test library of this project ({{library}}). Create the case " +
        'qa/library/<capability>/{{id}}.md first (docs/guide/test-library.md) or fix the id.',
      obsoleteId:
        "testCase('{{id}}') is obsolete ({{file}}). Link the test to the case that replaced it, or delete the test.",
    },
  },
  create(context) {
    if (!isSpecFile(context)) return {};
    const root = projectRoot(normalizedFilename(context));
    if (!root) return {};
    return {
      CallExpression(node) {
        if (node.callee.type !== 'Identifier' || node.callee.name !== 'testCase') return;
        const [argument] = node.arguments;
        const id = staticString(argument);
        if (id === undefined) {
          context.report({ node: argument ?? node, messageId: 'dynamicId' });
          return;
        }
        if (!TEST_CASE_ID.test(id)) {
          context.report({ node: argument, messageId: 'badId', data: { id } });
          return;
        }
        const known = libraryCases(root).get(id);
        if (!known) {
          const library = path
            .relative(process.cwd(), path.join(root, 'qa', 'library'))
            .replaceAll('\\', '/');
          context.report({ node: argument, messageId: 'unknownId', data: { id, library } });
        } else if (known.status === 'obsolete') {
          context.report({ node: argument, messageId: 'obsoleteId', data: { id, file: known.file } });
        }
      },
    };
  },
};
