# Contributing

```sh
npm install
npx playwright install chromium
npm run build && npm run test:unit   # unit tests of core and CLI
npm test                             # end-to-end tests of the example project
npm run docs                         # documentation with live reload
```

- Code style: `npm run lint` and `npm run format` (ESLint + Prettier).
- **Every change to `packages/*` needs a changeset** – run `npm run changeset` and commit the generated file.
  See [docs/contributing/releasing.md](docs/contributing/releasing.md).
- Document new public building blocks with TSDoc comments; they appear in the generated API reference.
- Add or update guides in `docs/guide/` when behaviour changes.
