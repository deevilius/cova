import { testData } from '@comdirect-qa/tyrell-core';

/**
 * Formally valid, **synthetic** banking identifiers for test data (form validation, API payloads).
 * They pass check-digit validation but don't belong to real accounts or securities.
 */

const ALNUM = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // without I and O, which WKNs don't use

/** German IBAN (`DE` + check digits + 8-digit bank code + 10-digit account number). */
export function germanIban(
  bankCode = testData.string.numeric(8),
  accountNumber = testData.string.numeric(10),
): string {
  if (!/^\d{8}$/.test(bankCode) || !/^\d{1,10}$/.test(accountNumber)) {
    throw new Error(`Invalid bank code "${bankCode}" or account number "${accountNumber}"`);
  }
  const bban = bankCode + accountNumber.padStart(10, '0');
  const check = 98 - mod97(`${bban}${lettersToDigits('DE')}00`);
  return `DE${String(check).padStart(2, '0')}${bban}`;
}

export function isValidIban(iban: string): boolean {
  const normalised = iban.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(normalised)) {
    return false;
  }
  return mod97(lettersToDigits(normalised.slice(4) + normalised.slice(0, 4))) === 1;
}

/** ISIN with a valid check digit, e.g. `DE000` + 6 characters + check digit. */
export function isin(country = 'DE', nsin = `000${wkn()}`): string {
  if (!/^[A-Z]{2}$/.test(country) || !/^[A-Z0-9]{9}$/.test(nsin)) {
    throw new Error(`Invalid country "${country}" or NSIN "${nsin}"`);
  }
  const body = country + nsin;
  return body + isinCheckDigit(body);
}

export function isValidIsin(value: string): boolean {
  return /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(value) && isinCheckDigit(value.slice(0, 11)) === value[11];
}

/** WKN (Wertpapierkennnummer): 6 characters, digits and capital letters except I and O. */
export function wkn(): string {
  return Array.from({ length: 6 }, () => testData.helpers.arrayElement([...ALNUM])).join('');
}

export function isValidWkn(value: string): boolean {
  return /^[0-9A-HJ-NP-Z]{6}$/.test(value);
}

function lettersToDigits(value: string): string {
  return [...value].map((char) => (/[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char)).join('');
}

function mod97(digits: string): number {
  let remainder = 0;
  for (const digit of digits) {
    remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder;
}

function isinCheckDigit(body: string): string {
  // Luhn over the digit expansion, doubling every second digit from the right
  const digits = lettersToDigits(body);
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 0) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
  }
  return String((10 - (sum % 10)) % 10);
}
