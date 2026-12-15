import { Box, Text } from 'ink';

import { docTopics, type DocsServer, openInBrowser, startDocsServer } from '../../../commands/docs.js';
import { style } from '../../../ui/theme.js';
import { type AppApi, useApi, useHints, useScreenState } from '../context.js';
import { type Field, Form, type Values } from '../form/Form.js';
import { Title } from './common.js';

let server: Promise<DocsServer> | undefined;

/** Opens a docs topic in the browser; the docs server runs until cova ends. */
export async function openDocs(api: AppApi, topic: string | undefined): Promise<void> {
  try {
    if (!server) {
      server = startDocsServer();
      const started = server;
      api.onExit(() => void started.then((running) => running.close()).catch(() => {}));
    }
    const url = (await server).urlOf(topic);
    if (!url) {
      api.toast(`No page "${topic}".`, 'warn');
      return;
    }
    openInBrowser(url);
    api.toast(`Opened ${url} in your browser.`, 'success');
  } catch (error) {
    server = undefined;
    api.toast(error instanceof Error ? error.message : String(error), 'error');
  }
}

/** The documentation, offline: choose a topic, it opens in the browser. */
export function Docs() {
  const api = useApi();
  const [values, setValues] = useScreenState<Values>('docs.values', { topic: 'start' });
  useHints('↑↓ choose · type to filter · Enter open in the browser');
  const fields: Field[] = [
    {
      kind: 'list',
      name: 'topic',
      label: 'Topic',
      rows: 14,
      options: Object.entries(docTopics).map(([value, { title }]) => ({
        value,
        label: title,
        hint: `cova docs ${value}`,
      })),
    },
  ];
  return (
    <Box flexDirection="column">
      <Title title="Docs" subtitle="served from this machine – nothing is hosted" />
      <Form
        fields={fields}
        values={values}
        onChange={setValues}
        onSubmit={(submitted) => void openDocs(api, String(submitted.topic))}
        submitLabel="Open in the browser"
      />
      <Box marginTop={1}>
        <Text>{style.dim('The docs keep running while cova is open; every topic opens in a new tab.')}</Text>
      </Box>
    </Box>
  );
}
