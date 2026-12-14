import { type Answerable, d, Interaction, Task, type UsesAbilities } from '@serenity-js/core';
import { CallAnApi } from '@serenity-js/rest';

import { UseEnvironment } from '../abilities/UseEnvironment';

export interface OAuth2ClientCredentials {
  tokenUrl: Answerable<string>;
  clientId: Answerable<string>;
  clientSecret: Answerable<string>;
  scope?: Answerable<string>;
}

/**
 * Configures how the actor's API client authenticates subsequent requests.
 */
export class Authenticate {
  static withBearerToken(token: Answerable<string>): Interaction {
    return Interaction.where('#actor authenticates with a bearer token', async (actor) => {
      const value = await actor.answer(token);
      CallAnApi.as(actor).modifyConfig((config) => {
        config.headers.common = { ...config.headers.common, Authorization: `Bearer ${value}` };
      });
    });
  }

  /** HTTP Basic auth using the credentials of a role defined in the environment. */
  static withBasicAuthAs(role: string): Interaction {
    return Interaction.where(`#actor authenticates with basic auth as ${role}`, async (actor) => {
      const { username, password } = UseEnvironment.as(actor).credentials(role);
      useBasicAuth(actor, username, password);
    });
  }

  /** HTTP Basic auth with credentials the actor brings along, e.g. `{ username: Customer.username(), … }`. */
  static withBasicAuth(credentials: {
    username: Answerable<string>;
    password: Answerable<string>;
  }): Interaction {
    return Interaction.where('#actor authenticates with basic auth', async (actor) => {
      useBasicAuth(actor, await actor.answer(credentials.username), await actor.answer(credentials.password));
    });
  }

  /** OAuth 2.0 client credentials grant; the obtained access token is used as bearer token. */
  static withOAuth2ClientCredentials(grant: OAuth2ClientCredentials): Task {
    return Task.where(
      d`#actor authenticates via OAuth2 client credentials at ${grant.tokenUrl}`,
      Interaction.where('#actor requests an access token', async (actor) => {
        const body = new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: await actor.answer(grant.clientId),
          client_secret: await actor.answer(grant.clientSecret),
          ...(grant.scope ? { scope: await actor.answer(grant.scope) } : {}),
        });
        const response = await CallAnApi.as(actor).request({
          method: 'POST',
          url: await actor.answer(grant.tokenUrl),
          data: body.toString(),
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        });
        const token = (response.data as { access_token?: string })?.access_token;
        if (!token) {
          throw new Error(`Token endpoint responded with ${response.status} but without an access_token`);
        }
        CallAnApi.as(actor).modifyConfig((config) => {
          config.headers.common = { ...config.headers.common, Authorization: `Bearer ${token}` };
        });
      }),
    );
  }
}

function useBasicAuth(actor: UsesAbilities, username: string, password: string): void {
  const encoded = Buffer.from(`${username}:${password}`).toString('base64');
  CallAnApi.as(actor).modifyConfig((config) => {
    config.headers.common = { ...config.headers.common, Authorization: `Basic ${encoded}` };
  });
}
