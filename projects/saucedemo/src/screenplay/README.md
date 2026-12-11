# Screenplay building blocks

Put page elements, tasks and questions specific to the application under test here, e.g.

```ts
// src/screenplay/login/LoginPage.ts
export const LoginPage = {
  username: () => PageElement.located(By.css('#username')).describedAs('username field'),
};
```
