import { describe, expect, it } from 'vitest';
import { corsOriginFor, isOriginAllowed, parseAllowedOrigins } from './cors';

describe('ALLOWED_ORIGINS', () => {
  it('unset, empty or "*" allows every origin', () => {
    expect(parseAllowedOrigins(undefined)).toBeNull();
    expect(parseAllowedOrigins('  ')).toBeNull();
    expect(parseAllowedOrigins('https://a.com,*')).toBeNull();
    expect(isOriginAllowed('https://evil.example', null)).toBe(true);
  });

  it('exact entries, case and trailing slash insensitive', () => {
    const p = parseAllowedOrigins(' https://Rift.vercel.app/ , http://localhost:5173');
    expect(p).toEqual(['https://rift.vercel.app', 'http://localhost:5173']);
    expect(isOriginAllowed('https://rift.vercel.app', p)).toBe(true);
    expect(isOriginAllowed('http://localhost:5173', p)).toBe(true);
    expect(isOriginAllowed('https://other.vercel.app', p)).toBe(false);
    expect(isOriginAllowed('http://rift.vercel.app', p)).toBe(false);
  });

  it('"*." wildcard matches subdomains only, same scheme', () => {
    const p = parseAllowedOrigins('https://*.vercel.app');
    expect(isOriginAllowed('https://rift-git-main-me.vercel.app', p)).toBe(true);
    expect(isOriginAllowed('https://vercel.app', p)).toBe(false);
    expect(isOriginAllowed('https://evilvercel.app', p)).toBe(false);
    expect(isOriginAllowed('http://x.vercel.app', p)).toBe(false);
  });

  it('requests without Origin (curl, health checks) pass', () => {
    const p = parseAllowedOrigins('https://a.com');
    expect(isOriginAllowed(undefined, p)).toBe(true);
    expect(corsOriginFor(undefined, p)).toBe('*');
    expect(corsOriginFor('https://a.com', p)).toBe('https://a.com');
    expect(corsOriginFor('https://b.com', p)).toBeNull();
  });
});
