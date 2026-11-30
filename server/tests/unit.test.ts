import { describe, expect, it } from 'vitest';

import { maskPhone, normalizePhone } from '../src/lib/phone.js';
import { nameMatches } from '../src/services/identity.js';

describe('normalizePhone', () => {
  it.each([
    ['0712 345 678', '+255712345678'],
    ['0612345678', '+255612345678'],
    ['712345678', '+255712345678'],
    ['255712345678', '+255712345678'],
    ['+255 712-345-678', '+255712345678'],
    ['+254712345678', '+254712345678'],
  ])('%s -> %s', (input, out) => expect(normalizePhone(input)).toBe(out));

  it.each(['', 'abc', '0812345678', '071234567', '+0123456789', '12345'])('rejects %s', (input) =>
    expect(normalizePhone(input)).toBeNull(),
  );

  it('masks numbers', () => expect(maskPhone('+255712345678')).toBe('+2557•• ••• 678'));
});

describe('nameMatches', () => {
  it('accepts two matching words in any order and case', () => {
    expect(nameMatches('Datius Daniel Damian', 'damian datius')).toBe(true);
    expect(nameMatches('Datius Daniel Damian', 'DATIUS DANIEL')).toBe(true);
  });
  it('ignores accents and punctuation', () => expect(nameMatches('Agnès Mwita', 'agnes, mwita')).toBe(true));
  it('needs two words when the account has two or more', () => expect(nameMatches('Datius Daniel Damian', 'Datius')).toBe(false));
  it('one-word names need that word', () => {
    expect(nameMatches('Bijengwa', 'bijengwa')).toBe(true);
    expect(nameMatches('Bijengwa', 'Juma')).toBe(false);
  });
  it('rejects empty input', () => expect(nameMatches('Juma Ali', '')).toBe(false));
});
