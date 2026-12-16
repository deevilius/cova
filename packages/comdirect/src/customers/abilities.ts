import { OraclePools, type OracleQueryResult, QueryOracleDatabase } from '@comdirect-qa/cova-core';
import { Ability, type Discardable } from '@serenity-js/core';

import type { CustomerCriteria, TestCustomer } from './model';
import { TestDataManager } from './personas';
import type { CustomerAcquisition, CustomerSource } from './sources';

/** Gets a customer for a persona, usually by asking the actor `TestDataManager` to provide one. */
export type CustomerProvider = (persona: ActAsCustomer) => Promise<void>;

/**
 * Ability of a persona: **being** a test customer.
 *
 * The customer is obtained the first time the actor needs it (`Customer.username()` …), and given back when the
 * actor is dismissed at the end of the test – also when the test fails.
 */
export class ActAsCustomer extends Ability implements Discardable {
  private acquisition?: CustomerAcquisition;
  private pending?: Promise<CustomerAcquisition>;

  /**
   * @param persona name of the actor
   * @param criteria what kind of customer the actor is
   * @param exclusive whether the actor needs the customer for itself (tests that change data)
   * @param provide how the customer is obtained
   */
  constructor(
    readonly persona: string,
    readonly criteria: CustomerCriteria,
    readonly exclusive: boolean,
    private readonly provide: CustomerProvider,
  ) {
    super();
  }

  /** The actor's customer; obtained on first use. */
  async customer(): Promise<TestCustomer> {
    if (!this.acquisition) {
      this.pending ??= this.provide(this).then(() => {
        if (!this.acquisition) {
          throw new Error(`No test customer was assigned to ${this.persona}`);
        }
        return this.acquisition;
      });
      try {
        await this.pending;
      } catch (error) {
        this.pending = undefined;
        throw error;
      }
    }
    return this.acquisition!.customer;
  }

  /** Called by `ProvideCustomer`. */
  assign(acquisition: CustomerAcquisition): void {
    this.acquisition = acquisition;
  }

  /** How the current customer was obtained, if there is one. */
  current(): CustomerAcquisition | undefined {
    return this.acquisition;
  }

  async discard(): Promise<void> {
    const acquisition = this.acquisition;
    this.acquisition = undefined;
    this.pending = undefined;
    await acquisition?.release();
  }
}

/**
 * Ability of the special actor `TestDataManager`: handing out test customers from a source, and knowing the personas of the
 * test so that, for example, `Customer.of('Paul').number()` can be used in a database query.
 */
export class ManageTestCustomers extends Ability {
  static using(source: CustomerSource, personaCalled: (name: string) => ActAsCustomer): ManageTestCustomers {
    return new ManageTestCustomers(source, personaCalled);
  }

  constructor(
    readonly source: CustomerSource,
    private readonly personaCalled: (name: string) => ActAsCustomer,
  ) {
    super();
  }

  persona(name: string): ActAsCustomer {
    return this.personaCalled(name);
  }
}

/**
 * Stands in for {@link QueryOracleDatabase} with every actor except `TestDataManager`: any attempt to use a database fails
 * with a message saying who may.
 */
export class NoDatabaseAccess extends QueryOracleDatabase {
  static for(actor: string, isCustomer: boolean): NoDatabaseAccess {
    return new NoDatabaseAccess(actor, isCustomer);
  }

  constructor(
    private readonly actor: string,
    private readonly isCustomer: boolean,
  ) {
    super(new OraclePools({}), false);
  }

  override aliases(): string[] {
    return [];
  }

  override async query(): Promise<OracleQueryResult> {
    throw this.denied();
  }

  override async execute(): Promise<OracleQueryResult> {
    throw this.denied();
  }

  override async beginTransaction(): Promise<void> {
    throw this.denied();
  }

  override async commit(): Promise<void> {
    throw this.denied();
  }

  override async rollback(): Promise<void> {
    throw this.denied();
  }

  override lastResult(): OracleQueryResult {
    throw this.denied();
  }

  private denied(): Error {
    const who = this.isCustomer ? `${this.actor} is a customer and has` : `${this.actor} has`;
    return new Error(
      `${who} no database access – use actorCalled(TestDataManager) ("${TestDataManager}") for database steps`,
    );
  }
}
