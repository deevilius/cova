import { version } from '@comdirect-qa/cova-engine/version.js';

import { app } from '../app.js';
import type { PracticeMessage } from './launch.js';

// The process of a practice mode that was started from Studio (launch.ts): `cova app --demo` without a terminal.

const tell = (message: PracticeMessage) => process.connected && process.send?.(message);

try {
  process.exitCode = await app(version, {
    demo: true,
    open: !process.argv.includes('--no-open'),
    window: !process.argv.includes('--no-window'),
    onReady: (loginUrl) => tell({ loginUrl }),
    onStop: (stop) => {
      process.once('disconnect', stop);
      if (!process.connected) {
        stop(); // the Studio that started it is gone already
      }
    },
  });
} catch (error) {
  tell({ error: (error as Error).message });
  process.exitCode = 1;
}
if (process.connected) {
  process.disconnect();
}
