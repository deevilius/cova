# @comdirect-qa/cova-server

The local server of COVA Studio, started by `cova app`: the HTTP API on 127.0.0.1 with its session guard
(`security.ts`), live events, the agent chat, the sync of a tester's work and the services behind the screens. The
web app itself is [`packages/studio`](../studio); `npm run copy-studio` bundles its build into `studio/`. `src/contract.ts` lists the JSON shapes of the API; Studio
imports its types from there.

It builds on [`cova-engine`](../engine) and never imports the terminal front end ([`cova-cli`](../cli)) – ESLint
checks it.
