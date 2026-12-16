import { actorCalled, Cast, configure, Masked, Question } from '@serenity-js/core';
import { By, PageElement } from '@serenity-js/web';
import { beforeEach, describe, expect, it } from 'vitest';

import { defineEnvironment, plaintext, resolveEnvironment } from '../src/config';
import { UseEnvironment } from '../src/screenplay/abilities/UseEnvironment';
import { DismissIfPresent, LogIn, NavigateTo, WaitForNetworkIdle } from '../src/screenplay/web';

// Only descriptions and argument handling: everything that touches a page needs a browser.

const element = (description: string) => PageElement.located(By.css('#element')).describedAs(description);
const loginForm = {
  username: element('username field'),
  password: element('password field'),
  submit: element('login button'),
};

beforeEach(() => {
  const environment = resolveEnvironment(
    defineEnvironment({
      ai: 'auto',
      name: 'int',
      baseUrl: 'https://int.example.com',
      credentials: {
        demo: { username: 'demo', password: plaintext('demo-pw', { reason: 'public demo app' }) },
      },
    }),
    {},
  );
  configure({ crew: [], actors: Cast.where((actor) => actor.whoCan(UseEnvironment.of(environment))) });
});

describe('NavigateTo', () => {
  it('describes the path it navigates to', () => {
    expect(NavigateTo.path('/login').toString()).toBe(`#actor navigates to '/login'`);
    expect(NavigateTo.homePage().toString()).toBe('#actor navigates to the home page');
  });

  it('describes a path given as a question with the question and the actor', async () => {
    const accountPage = Question.about('the path of the account page', () => '/account');

    expect(await NavigateTo.path(accountPage).describedBy(actorCalled('Nina'))).toBe(
      'Nina navigates to the path of the account page',
    );
  });
});

describe('LogIn', () => {
  it('names the role but never the credentials', async () => {
    const task = LogIn.as('demo').using(loginForm);

    expect(task.toString()).toBe('#actor logs in as demo');
    const description = await task.describedBy(actorCalled('Lena'));
    expect(description).toBe('Lena logs in as demo');
    expect(description).not.toContain('demo-pw');
  });

  it('does not reveal credentials the actor brings along', async () => {
    const task = LogIn.with({ username: 'kim', password: Masked.valueOf('Geheim-4711') }).using(loginForm);

    expect(task.toString()).toBe('#actor logs in');
    const description = await task.describedBy(actorCalled('Kim'));
    expect(description).not.toContain('kim');
    expect(description).not.toContain('Geheim-4711');
  });
});

describe('DismissIfPresent', () => {
  it('describes the element it dismisses', () => {
    expect(DismissIfPresent.the(element('cookie banner')).toString()).toBe(
      '#actor dismisses cookie banner if present',
    );
  });
});

describe('WaitForNetworkIdle', () => {
  it('describes the wait, with or without a timeout', () => {
    expect(WaitForNetworkIdle.now().toString()).toBe('#actor waits for the network to be idle');
    expect(WaitForNetworkIdle.now(5_000).toString()).toBe('#actor waits for the network to be idle');
  });

  it('needs an actor who can browse the web', async () => {
    await expect(actorCalled('Wanda').attemptsTo(WaitForNetworkIdle.now())).rejects.toThrow(/BrowseTheWeb/);
  });
});
