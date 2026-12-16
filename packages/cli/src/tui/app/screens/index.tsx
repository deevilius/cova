import type { Route } from '../model.js';
import { Agent } from './Agent.js';
import { Browse } from './Browse.js';
import { Chat } from './Chat.js';
import { Docs } from './Docs.js';
import { Doctor } from './Doctor.js';
import { Home } from './Home.js';
import { Live } from './Live.js';
import { Log } from './Log.js';
import { New } from './New.js';
import { Results } from './Results.js';
import { Run } from './Run.js';
import { Debug, Record, UiMode } from './Tools.js';
import { Tree } from './Tree.js';

/** The screen of a route; a new run gets a new live screen, a new chat a new chat screen. */
export function Screen({ route }: { route: Route }) {
  switch (route.id) {
    case 'start':
      return null; // the app shows the start screen in place of menu and screen
    case 'home':
      return <Home />;
    case 'run':
      return <Run />;
    case 'live':
      return <Live key={route.run.id} request={route.run} />;
    case 'chat':
      return <Chat key={route.chat.id} route={route.chat} />;
    case 'browse':
      return <Browse />;
    case 'results':
      return <Results />;
    case 'tree':
      return <Tree />;
    case 'debug':
      return <Debug />;
    case 'ui':
      return <UiMode />;
    case 'record':
      return <Record />;
    case 'doctor':
      return <Doctor />;
    case 'new':
      return <New />;
    case 'agent':
      return <Agent />;
    case 'docs':
      return <Docs />;
    case 'log':
      return <Log />;
  }
}
