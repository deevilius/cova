import { type Answerable, d, Task } from '@serenity-js/core';
import { Navigate } from '@serenity-js/web';

import { Environment } from '../abilities/UseEnvironment';

/** Navigates to a path relative to the `baseUrl` of the environment under test. */
export class NavigateTo {
  static path(path: Answerable<string>): Task {
    return Task.where(d`#actor navigates to ${path}`, Navigate.to(Environment.url(path)));
  }

  static homePage(): Task {
    return Task.where('#actor navigates to the home page', Navigate.to(Environment.url('/')));
  }
}
