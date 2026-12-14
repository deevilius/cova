import {
  ExecuteQuery,
  LogIn,
  type OracleDriver,
  QueryOracleDatabase,
  resolveEnvironment,
  secret,
  UseEnvironment,
} from '@comdirect-qa/cova-core';
import { type Actor, actorCalled, Cast, configure, Masked } from '@serenity-js/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  acquireCustomer,
  ActAsCustomer,
  comdirectEnvironment,
  Customer,
  type CustomerProcedures,
  Customers,
  customerSourceFor,
  definePersonas,
  FakeCustomerSource,
  isDatabaseUnavailable,
  ManageTestCustomers,
  NoDatabaseAccess,
  type Personas,
  ProvideCustomer,
  StaticCustomerSource,
  StoredProcedureCustomerSource,
  Testdaten,
  testCustomers,
  withFallback,
} from '../src';

const variables = {
  INT_KUNDE_USERNAME: 'kim',
  INT_KUNDE_PASSWORD: 'kim-secret',
  INT_DEPOTKUNDE_USERNAME: 'paul',
  INT_DEPOTKUNDE_PASSWORD: 'paul-secret',
  INT_TESTDATA_PASSWORD: 'db-secret',
};

const testdata = { connectString: 'db.invalid:1521/X', user: 'u', password: secret('INT_TESTDATA_PASSWORD') };

const int = resolveEnvironment(
  comdirectEnvironment({
    stage: 'int',
    baseUrl: 'https://web.int.placeholder.invalid/',
    credentials: testCustomers('int', ['kunde', 'depotkunde']),
    databases: { testdata },
  }),
  variables,
);

const noDatabase = QueryOracleDatabase.using({});

describe('Customers', () => {
  it('describes what kind of customer a persona is', () => {
    const paul = Customers.depotkunde().with({
      products: ['kreditkarte'],
      attributes: { segment: 'premium' },
    });
    expect(paul.toString()).toBe('depotkunde with depot, kreditkarte (segment: premium)');
    expect(Customers.depotkunde().products).toEqual(['depot']);
  });
});

describe('definePersonas', () => {
  it('rejects the name of the special actor', () => {
    expect(() => definePersonas({ [Testdaten]: Customers.kunde() })).toThrow(/special actor/);
    expect(Object.keys(definePersonas({ Kim: Customers.kunde() }))).toEqual(['Kim']);
  });
});

describe('acquireCustomer', () => {
  const paul = Customers.depotkunde();

  it('lets read-only tests share a found customer, and creates one if none matches', async () => {
    const source = new FakeCustomerSource();
    const first = await acquireCustomer(source, paul, { exclusive: false }, noDatabase);
    const second = await acquireCustomer(source, paul, { exclusive: false }, noDatabase);
    expect(first.how).toBe('created');
    expect(second.how).toBe('found');
    expect(second.customer).toBe(first.customer);
  });

  it('reserves a customer exclusively and releases it again', async () => {
    const source = new FakeCustomerSource();
    const shared = await acquireCustomer(source, paul, { exclusive: false }, noDatabase);

    const exclusive = await acquireCustomer(source, paul, { exclusive: true }, noDatabase);
    expect(exclusive.how).toBe('reserved');
    expect(exclusive.customer).toBe(shared.customer);

    const other = await acquireCustomer(source, paul, { exclusive: true }, noDatabase);
    expect(other.how).toBe('created');
    expect(other.customer).not.toBe(exclusive.customer);

    await exclusive.release();
    expect(source.reserved.has(exclusive.customer.number!)).toBe(false);
  });

  it('creates a new customer for exclusive use when the source can not reserve', async () => {
    const fake = new FakeCustomerSource();
    const withoutReservation = {
      description: 'no reservation',
      find: fake.find.bind(fake),
      create: fake.create.bind(fake),
    };
    const acquisition = await acquireCustomer(withoutReservation, paul, { exclusive: true }, noDatabase);
    expect(acquisition.how).toBe('created');
  });

  it('shares a fixed customer when it can neither reserve nor create, and says so', async () => {
    const acquisition = await acquireCustomer(
      new StaticCustomerSource(int),
      paul.with({ products: ['kreditkarte'] }),
      { exclusive: true },
      noDatabase,
    );
    expect(acquisition.how).toBe('shared');
    expect(acquisition.customer.username).toBe('paul');
    expect(acquisition.warnings.join('\n')).toMatch(/not checked[\s\S]*shares its customer/);
  });

  it('fails clearly when there is no matching fixed customer', async () => {
    const env = resolveEnvironment(
      comdirectEnvironment({ stage: 'int', baseUrl: 'https://web.int.placeholder.invalid/' }),
      {},
    );
    await expect(
      acquireCustomer(new StaticCustomerSource(env), paul, { exclusive: false }, noDatabase),
    ).rejects.toThrow('No depotkunde with depot customer available from fixed customers of environment int');
  });
});

describe('customerSourceFor', () => {
  const procedures = { database: 'testdata' } as CustomerProcedures;

  it('uses the fixed customers in production, without procedures or without the test data database', () => {
    const prod = resolveEnvironment(
      comdirectEnvironment({
        stage: 'prod',
        baseUrl: 'https://web.prod.placeholder.invalid/',
        databases: { testdata },
      }),
      {},
    );
    expect(customerSourceFor(prod, procedures)).toBeInstanceOf(StaticCustomerSource);
    expect(customerSourceFor(int)).toBeInstanceOf(StaticCustomerSource);
    expect(customerSourceFor(int, { ...procedures, database: 'other' })).toBeInstanceOf(StaticCustomerSource);
    expect(customerSourceFor(int, procedures).description).toBe(
      'test data procedures on database "testdata" (fallback: fixed customers of environment int)',
    );
  });

  it('falls back only when the database can not be reached', async () => {
    const failing = (message: string) => ({
      description: 'procedures',
      find: async () => {
        throw new Error(message);
      },
      create: async () => {
        throw new Error(message);
      },
    });
    const fixed = new StaticCustomerSource(int);

    const unreachable = withFallback(failing('ORA-12541: Cannot connect. No listener'), fixed);
    expect((await unreachable.find(Customers.kunde(), noDatabase))?.username).toBe('kim');

    const broken = withFallback(failing('ORA-06550: line 1, column 7: PLS-00201'), fixed);
    await expect(broken.find(Customers.kunde(), noDatabase)).rejects.toThrow('ORA-06550');

    expect(
      isDatabaseUnavailable(
        new Error('NJS-503: connection to host db.invalid port 1521 could not be established'),
      ),
    ).toBe(true);
    expect(isDatabaseUnavailable(new Error('ORA-01400: cannot insert NULL'))).toBe(false);
  });
});

describe('StoredProcedureCustomerSource', () => {
  const calls: Array<{ sql: string; binds: unknown }> = [];
  const rows: Array<Record<string, unknown>> = [
    { KUNDENNUMMER: 1234567890, BENUTZERNAME: 'p.depot', SEGMENT: 'premium' },
  ];
  const driver: OracleDriver = {
    async createPool() {
      return {
        async getConnection() {
          return {
            async execute(sql, binds) {
              calls.push({ sql, binds });
              return { outBinds: { kunden: { getRows: async () => rows, close: async () => undefined } } };
            },
            commit: async () => undefined,
            rollback: async () => undefined,
            close: async () => undefined,
          };
        },
        close: async () => undefined,
      };
    },
  };

  const procedures: CustomerProcedures = {
    database: 'testdata',
    find: {
      sql: 'BEGIN pkg.find(:rolle, :kunden); END;',
      binds: (criteria) => ({ rolle: criteria.role, kunden: 'cursor' }),
      result: async (result) => {
        const cursor = (result.outBinds as { kunden: { getRows(): Promise<typeof rows> } }).kunden;
        const [row] = await cursor.getRows();
        return {
          number: String(row!.KUNDENNUMMER),
          username: String(row!.BENUTZERNAME),
          password: 'pw',
          attributes: {},
        };
      },
    },
    create: {
      sql: 'BEGIN pkg.create; END;',
      binds: () => ({}),
      result: () => ({ username: 'x', password: 'y', attributes: {} }),
    },
  };

  it('calls the procedures on the test data database and maps the result', async () => {
    const db = QueryOracleDatabase.using(
      { testdata: { ...int.databases.testdata!, poolMin: 0, poolMax: 1 } },
      driver,
    );

    const customer = await new StoredProcedureCustomerSource(procedures, int).find(
      Customers.depotkunde(),
      db,
    );

    expect(calls).toEqual([
      { sql: 'BEGIN pkg.find(:rolle, :kunden); END;', binds: { rolle: 'depotkunde', kunden: 'cursor' } },
    ]);
    expect(customer).toEqual({ number: '1234567890', username: 'p.depot', password: 'pw', attributes: {} });
    await db.discard();
  });

  it('never runs on a read-only database', async () => {
    const readOnly = QueryOracleDatabase.using(
      { testdata: { ...int.databases.testdata!, readOnly: true } },
      driver,
    );
    const source = new StoredProcedureCustomerSource(procedures, int);
    await expect(source.create(Customers.kunde(), readOnly)).rejects.toThrow(/read-only/);
  });
});

describe('actors', () => {
  let source: FakeCustomerSource;
  let provided: string[];
  const personas: Personas = definePersonas({
    Kim: Customers.kunde(),
    Paul: Customers.depotkunde().with({ products: ['kreditkarte'] }),
  });

  // the same cast as the comdirect `test` fixture builds, without Playwright
  function stage({ exclusive }: { exclusive: boolean }) {
    configure({
      actors: Cast.where((actor) => {
        if (actor.name === Testdaten) {
          return actor.whoCan(
            UseEnvironment.of(int),
            QueryOracleDatabase.using({}),
            ManageTestCustomers.using(source, (name) => ActAsCustomer.as(actorCalled(name))),
          );
        }
        const criteria = personas[actor.name];
        if (criteria) {
          return actor.whoCan(
            UseEnvironment.of(int),
            new ActAsCustomer(actor.name, criteria, exclusive, async (persona) => {
              provided.push(persona.persona);
              await actorCalled(Testdaten).attemptsTo(ProvideCustomer.for(persona));
            }),
            NoDatabaseAccess.for(actor.name, true),
          );
        }
        return actor.whoCan(UseEnvironment.of(int), NoDatabaseAccess.for(actor.name, false));
      }),
    });
  }

  beforeEach(() => {
    source = new FakeCustomerSource();
    provided = [];
  });

  afterEach(async () => {
    for (const name of ['Kim', 'Paul', Testdaten, 'Ali']) {
      await (actorCalled(name) as Actor).dismiss();
    }
  });

  it('get their customer on first use only, from Testdaten', async () => {
    stage({ exclusive: false });
    const paul = actorCalled('Paul');
    expect(provided).toEqual([]);

    const username = await paul.answer(Customer.username());
    expect(await paul.answer(Customer.number())).toMatch(/^9\d{9}$/);
    expect(username).toBe('fake-depotkunde-1');
    expect(provided).toEqual(['Paul']);
  });

  it('never show the password in descriptions', async () => {
    stage({ exclusive: false });
    const paul = actorCalled('Paul');
    const password = await paul.answer(Customer.password());
    expect(password).toBe('fake-password-1');

    const login = LogIn.with({ username: Customer.username(), password: Customer.password() }).using({
      username: 'username field' as never,
      password: 'password field' as never,
      submit: 'submit button' as never,
    });
    expect(await login.describedBy(paul)).not.toContain(password);
    expect(Customer.password().toString()).toBe(Masked.valueOf('x').toString());
  });

  it('hold their customer exclusively in tests that change data, until they are dismissed', async () => {
    stage({ exclusive: true });
    const number = await actorCalled('Paul').answer(Customer.number());
    expect(source.reserved.has(number)).toBe(false); // created for Paul, nothing to reserve

    await (actorCalled('Paul') as Actor).dismiss();
    const kim = await actorCalled('Kim').answer(Customer.number());
    expect(kim).not.toBe(number);
  });

  it('let only Testdaten use the database', async () => {
    stage({ exclusive: false });
    await expect(actorCalled('Paul').attemptsTo(ExecuteQuery.of('SELECT 1 FROM dual'))).rejects.toThrow(
      'Paul is a customer and has no database access – use actorCalled(Testdaten)',
    );
    await expect(actorCalled('Ali').attemptsTo(ExecuteQuery.of('SELECT 1 FROM dual'))).rejects.toThrow(
      'Ali has no database access',
    );
  });

  it('tell actors that are no persona how to become one', async () => {
    stage({ exclusive: false });
    await expect(actorCalled('Ali').answer(Customer.username())).rejects.toThrow(/Ali is no persona/);
    await expect(actorCalled(Testdaten).answer(Customer.username())).rejects.toThrow(
      /Testdaten is no customer/,
    );
  });

  it('let Testdaten ask about the customer of a persona', async () => {
    stage({ exclusive: false });
    const number = await actorCalled(Testdaten).answer(Customer.of('Kim').number());
    expect(number).toBe(await actorCalled('Kim').answer(Customer.number()));
    await expect(actorCalled('Paul').answer(Customer.of('Kim').number())).rejects.toThrow(
      'Only Testdaten can ask about the customer of another persona (Kim)',
    );
  });
});
