# Screenplay building blocks – API

TODO(work PC): authentication of the API client. `Authenticate` in `@comdirect-qa/tyrell-core` supports
bearer tokens, basic auth with a role of the environment and OAuth 2.0 client credentials, e.g.

```ts
Authenticate.withOAuth2ClientCredentials({
  tokenUrl: Environment.apiUrl('/oauth/token'),
  clientId: Environment.username('admin'),
  clientSecret: Environment.password('admin'),
});
```
