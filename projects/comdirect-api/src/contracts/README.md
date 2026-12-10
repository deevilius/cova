# API contracts

Zod schemas of the API's requests and responses, checked with `matchesSchema` from `@comdirect-qa/tyrell-core`:

```ts
Ensure.that(LastResponse.body(), matchesSchema(AccountSchema));
```

TODO(work PC): derive the schemas from the OpenAPI specification of the API.
