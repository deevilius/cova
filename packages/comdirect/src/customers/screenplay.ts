import { QueryOracleDatabase } from '@comdirect-qa/cova-core';
import {
  type AnswersQuestions,
  type HasName,
  Interaction,
  Masked,
  Question,
  type QuestionAdapter,
  type UsesAbilities,
} from '@serenity-js/core';
import { JSONData, Name } from '@serenity-js/core/model';

import { ActAsCustomer, ManageTestCustomers } from './abilities';
import { type AttributeValue, describeCriteria, type TestCustomer } from './model';
import { TestDataManager } from './personas';
import { acquireCustomer } from './sources';

type QuestionActor = AnswersQuestions & UsesAbilities & HasName;

/**
 * Performed by the special actor `TestDataManager`: provides a test customer for a persona – found, reserved or newly
 * created, depending on the source and on whether the persona needs the customer exclusively.
 * Usually not called in tests: a persona asks for its customer on first use.
 */
export class ProvideCustomer {
  static for(persona: ActAsCustomer): Interaction {
    return Interaction.where(
      `#actor provides a ${describeCriteria(persona.criteria)} for ${persona.persona}` +
        (persona.exclusive ? ' (exclusively)' : ''),
      async (actor) => {
        const { source } = ManageTestCustomers.as(actor);
        const acquisition = await acquireCustomer(
          source,
          persona.criteria,
          { exclusive: persona.exclusive },
          QueryOracleDatabase.as(actor),
        );
        persona.assign(acquisition);
        // the report shows who the persona is – never the password
        actor.collect(
          JSONData.fromJSON({
            persona: persona.persona,
            criteria: describeCriteria(persona.criteria),
            source: source.description,
            how: acquisition.how,
            customerNumber: acquisition.customer.number ?? null,
            attributes: { ...acquisition.customer.attributes },
            warnings: [...acquisition.warnings],
          }),
          new Name(`Test customer of ${persona.persona}`),
        );
      },
    );
  }
}

/** Questions about a persona's test customer. */
export interface CustomerQuestions {
  username(): QuestionAdapter<string>;
  /** Masked: reports show "[a masked value]", never the password. */
  password(): QuestionAdapter<string>;
  /** Customer number; fails for fixed customers whose number is unknown. */
  number(): QuestionAdapter<string>;
  attribute<T extends AttributeValue = AttributeValue>(name: string): QuestionAdapter<T>;
}

function questionsAbout(
  owner: (actor: QuestionActor) => string,
  ability: (actor: QuestionActor) => ActAsCustomer,
): CustomerQuestions {
  const customerOf = async (actor: QuestionActor): Promise<TestCustomer> => ability(actor).customer();
  return {
    username: () =>
      Question.about('the username of the customer', async (actor) => (await customerOf(actor)).username),
    password: () =>
      Masked.valueOf(Question.about('the password', async (actor) => (await customerOf(actor)).password)),
    number: () =>
      Question.about('the customer number', async (actor) => {
        const customer = await customerOf(actor);
        if (!customer.number) {
          throw new Error(`The customer number of ${owner(actor)} is unknown (fixed test customer)`);
        }
        return customer.number;
      }),
    attribute: <T extends AttributeValue>(name: string) =>
      Question.about(`the ${name} of the customer`, async (actor) => {
        const attributes = (await customerOf(actor)).attributes;
        if (!(name in attributes)) {
          throw new Error(`The customer of ${owner(actor)} has no attribute "${name}"`);
        }
        return attributes[name] as T;
      }) as QuestionAdapter<T>,
  };
}

const own = questionsAbout(
  (actor) => actor.name,
  (actor) => {
    try {
      return ActAsCustomer.as(actor);
    } catch {
      throw new Error(
        actor.name === TestDataManager
          ? `${TestDataManager} is no customer – ask about a persona: Customer.of('Paul').number()`
          : `${actor.name} is no persona – declare it with definePersonas() in src/screenplay/personas.ts`,
      );
    }
  },
);

/**
 * The test customer of the actor itself, or – with `Customer.of('Paul')` – of another persona, e.g. for the special
 * actor `TestDataManager` checking Paul's data in the database.
 *
 * @example
 * LogIn.with({ username: Customer.username(), password: Customer.password() }).using(LoginPage)
 * ExecuteQuery.of('SELECT … WHERE customer_number = :no', { no: Customer.of('Paul').number() })
 */
export const Customer: CustomerQuestions & { of(persona: string): CustomerQuestions } = {
  ...own,
  of: (persona: string) =>
    questionsAbout(
      () => persona,
      (actor) => {
        try {
          return ManageTestCustomers.as(actor).persona(persona);
        } catch (error) {
          if (actor.name !== TestDataManager) {
            throw new Error(
              `Only ${TestDataManager} can ask about the customer of another persona (${persona})`,
              {
                cause: error,
              },
            );
          }
          throw error;
        }
      },
    ),
};
