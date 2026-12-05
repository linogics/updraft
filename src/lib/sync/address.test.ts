import { describe, expect, it } from 'vitest';

import { addressError, probeError } from './address';
import { NOT_SYNC } from './api/http';

describe('addressError', () => {
  it('accepts https and local http', () => {
    expect(addressError('https://sync.example.com')).toBeNull();
    expect(addressError('http://localhost:8080')).toBeNull();
  });

  it('says it is no web address when it does not parse or has another scheme', () => {
    expect(addressError('sync example')).toBe('That is not a web address.');
    expect(addressError('')).toBe('That is not a web address.');
    expect(addressError('ftp://sync.example.com')).toBe('That is not a web address.');
  });

  it('asks for https on a remote http address', () => {
    expect(addressError('http://sync.example.com')).toContain('https');
  });
});

describe('probeError', () => {
  it('maps a failed fetch to a plain text', () => {
    expect(probeError(new TypeError('Failed to fetch'))).toBe(
      'No updraft server answered at this address. Check the address and your connection.'
    );
  });

  it('maps a server of another kind', () => {
    expect(probeError(new Error(NOT_SYNC))).toBe('Something answered, but it is not an updraft server.');
  });

  it('never shows a raw error text', () => {
    expect(probeError(new Error('boom'))).not.toContain('boom');
  });
});
