---
applyTo: 'projects/**/spec/api/**/*.ts'
description: 'How to write COVA API tests'
---

# API specs

Reference: `projects/restful-booker` – real, passing API tests with builder, schema, token login and clean-up. Also
the guide `docs/guide/api.md` and `projects/comdirect-api/`.

- Requests with `Send.a(GetRequest.to('path'))`, `PostRequest.to('path').with(body)` etc. from `@serenity-js/rest`;
  paths are relative to `apiUrl` of the environment.
- Check status and contract: `Ensure.that(LastResponse.status(), equals(200))` and
  `Ensure.that(LastResponse.body(), matchesSchema(SomeSchema))`. Schemas are zod objects in
  `src/screenplay/<capability>/<Name>.ts`, built from the API documentation – never loosened to match a wrong response.
- Request bodies from a `Builder` with `testData` defaults; override only what the test is about.
- Authentication: `Authenticate` from cova-core or a project task using `Environment.username/password(role)`.
- Remember ids between steps with `notes<…>().set/get`.
- Everything you create is cleaned up (`ManageCleanup`) or the test is `@destructive`.
