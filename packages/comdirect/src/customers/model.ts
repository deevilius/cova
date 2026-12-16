import type { Role } from '../roles';

/** Products a test customer can hold. Extend when the test data procedures support more. */
export type Product =
  'currentAccount' | 'securitiesAccount' | 'creditCard' | 'savingsAccount' | 'fixedDeposit';

export type AttributeValue = string | number | boolean;

/**
 * What a test needs from a customer. Deliberately open: the exact search parameters of the test data procedures are
 * mapped in {@link CustomerProcedures}.
 */
export interface CustomerCriteria {
  /** Basic kind of customer; also the role of the fixed fallback customers (`TEST_INVESTOR_USERNAME` …). */
  readonly role: Role;
  readonly products: readonly Product[];
  /** Further characteristics, e.g. `{ segment: 'premium', age: 30 }`. */
  readonly attributes: Readonly<Record<string, AttributeValue>>;
}

/** Criteria builder: `Customers.investor().with({ products: ['creditCard'] })`. */
export class CustomerProfile implements CustomerCriteria {
  constructor(
    readonly role: Role,
    readonly products: readonly Product[] = [],
    readonly attributes: Readonly<Record<string, AttributeValue>> = {},
  ) {}

  /** Adds products and attributes; products are merged, attributes overwrite. */
  with(extra: {
    products?: readonly Product[];
    attributes?: Record<string, AttributeValue>;
  }): CustomerProfile {
    return new CustomerProfile(this.role, [...new Set([...this.products, ...(extra.products ?? [])])], {
      ...this.attributes,
      ...extra.attributes,
    });
  }

  toString(): string {
    return describeCriteria(this);
  }
}

/** Starting points for personas. */
export const Customers = {
  /** Customer with a current account. */
  customer: () => new CustomerProfile('customer', ['currentAccount']),
  /** Customer with a securities account. */
  investor: () => new CustomerProfile('investor', ['securitiesAccount']),
};

/** A test customer the actor can log in with. The password never appears in descriptions or reports. */
export interface TestCustomer {
  /** Customer number, if the source knows it (fixed fallback customers usually don't). */
  readonly number?: string;
  readonly username: string;
  readonly password: string;
  readonly attributes: Readonly<Record<string, AttributeValue>>;
}

/** Human-readable criteria for reports, e.g. `investor with securitiesAccount, creditCard (segment: premium)`. */
export function describeCriteria(criteria: CustomerCriteria): string {
  const products = criteria.products.length > 0 ? ` with ${criteria.products.join(', ')}` : '';
  const attributes = Object.entries(criteria.attributes).map(([key, value]) => `${key}: ${value}`);
  return `${criteria.role}${products}${attributes.length > 0 ? ` (${attributes.join(', ')})` : ''}`;
}
