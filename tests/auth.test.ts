import { describe, expect, it } from 'bun:test';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { verifySetupToken } from '@/src/lib/admin-auth';
import {
  requireBetterAuthSecret,
  resolveAdvancedOptions,
  resolveAuthOptions,
  resolveBaseUrl,
  resolveTrustedOrigins,
} from '@/src/lib/auth';
import { adminLoginSchema, adminSetupSchema } from '@/src/lib/validations';

describe('Admin setup & auth validation', () => {
  it('validates setup tokens in constant time', () => {
    expect(verifySetupToken('super-secret-token-1234', 'super-secret-token-1234')).toBe(
      true
    );
    expect(verifySetupToken('super-secret-token-1234', 'wrong-secret-token-1234')).toBe(
      false
    );
    expect(verifySetupToken('', 'super-secret-token-1234')).toBe(false);
    expect(verifySetupToken(null, 'super-secret-token-1234')).toBe(false);
  });

  it('validates admin setup input and enforces strong password length', () => {
    const valid = adminSetupSchema.safeParse({
      name: 'Gérant Godomey',
      email: 'GERANT@Example.com',
      password: 'MotDePasseTresRobuste2026!',
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.email).toBe('gerant@example.com');
    }

    const shortPw = adminSetupSchema.safeParse({
      name: 'Gérant',
      email: 'gerant@example.com',
      password: 'short',
    });
    expect(shortPw.success).toBe(false);
  });

  it('validates admin login schema', () => {
    expect(
      adminLoginSchema.safeParse({ email: 'admin@godomey.bj', password: 'secret' }).success
    ).toBe(true);
    expect(
      adminLoginSchema.safeParse({ email: 'not-an-email', password: 'secret' }).success
    ).toBe(false);
  });

  it('hashes and verifies passwords compatibly with Better Auth', async () => {
    const hash = await hashPassword('EliteSport2026!');
    expect(await verifyPassword({ hash, password: 'EliteSport2026!' })).toBe(true);
    expect(await verifyPassword({ hash, password: 'WrongPassword' })).toBe(false);
  });
});

describe('Better Auth configuration hardening', () => {
  it('rejects loopback origins in production even when explicitly configured', () => {
    expect(() =>
      resolveTrustedOrigins({
        nodeEnv: 'production',
        betterAuthUrl: 'http://localhost:3000',
        appUrl: undefined,
      })
    ).toThrow(/loopback/i);
    expect(() =>
      resolveTrustedOrigins({
        nodeEnv: 'production',
        betterAuthUrl: undefined,
        appUrl: 'http://127.0.0.1:3000',
      })
    ).toThrow(/loopback/i);
    expect(() =>
      resolveBaseUrl({
        nodeEnv: 'production',
        betterAuthUrl: 'http://localhost:3000',
        appUrl: undefined,
      })
    ).toThrow(/loopback/i);
  });

  it('allows localhost fallback outside production and deduplicates origins', () => {
    expect(
      resolveTrustedOrigins({
        nodeEnv: 'development',
        betterAuthUrl: undefined,
        appUrl: undefined,
      })
    ).toEqual(['http://localhost:3000']);
    expect(
      resolveTrustedOrigins({
        nodeEnv: 'test',
        betterAuthUrl: 'https://app.example.com/',
        appUrl: 'https://app.example.com',
      })
    ).toEqual(['https://app.example.com']);
    expect(
      resolveBaseUrl({
        nodeEnv: 'development',
        betterAuthUrl: undefined,
        appUrl: undefined,
      })
    ).toBe('http://localhost:3000');
  });

  it('rejects invalid and non-http(s) origins', () => {
    expect(() =>
      resolveTrustedOrigins({
        nodeEnv: 'development',
        betterAuthUrl: 'not-a-url',
        appUrl: undefined,
      })
    ).toThrow(/http\(s\)|invalid/i);
    expect(() =>
      resolveTrustedOrigins({
        nodeEnv: 'development',
        betterAuthUrl: 'ftp://example.com',
        appUrl: undefined,
      })
    ).toThrow(/http\(s\)|invalid/i);
    expect(() =>
      resolveBaseUrl({
        nodeEnv: 'production',
        betterAuthUrl: 'javascript:alert(1)',
        appUrl: undefined,
      })
    ).toThrow(/http\(s\)|invalid/i);
  });

  it('fails closed in production when no configured origin exists', () => {
    expect(() =>
      resolveBaseUrl({
        nodeEnv: 'production',
        betterAuthUrl: undefined,
        appUrl: undefined,
      })
    ).toThrow(/BETTER_AUTH_URL|APP_URL|origin/i);
    expect(() =>
      resolveTrustedOrigins({
        nodeEnv: 'production',
        betterAuthUrl: undefined,
        appUrl: undefined,
      })
    ).toThrow(/BETTER_AUTH_URL|APP_URL|origin/i);
  });

  it('resolves a valid production base URL and trusted origins', () => {
    const input = {
      nodeEnv: 'production',
      betterAuthUrl: 'https://auth.example.com',
      appUrl: 'https://app.example.com',
    };
    expect(resolveBaseUrl(input)).toBe('https://auth.example.com');
    expect(resolveTrustedOrigins(input)).toEqual([
      'https://auth.example.com',
      'https://app.example.com',
    ]);
  });

  it('requires BETTER_AUTH_SECRET in production but not outside production', () => {
    expect(() =>
      requireBetterAuthSecret({ nodeEnv: 'production', secret: undefined })
    ).toThrow(/BETTER_AUTH_SECRET/i);
    expect(() =>
      requireBetterAuthSecret({ nodeEnv: 'production', secret: '   ' })
    ).toThrow(/BETTER_AUTH_SECRET/i);
    expect(
      requireBetterAuthSecret({ nodeEnv: 'production', secret: '  strong-secret  ' })
    ).toBe('strong-secret');
    expect(
      requireBetterAuthSecret({ nodeEnv: 'development', secret: undefined })
    ).toBeUndefined();
    expect(
      requireBetterAuthSecret({ nodeEnv: 'test', secret: 'local-secret' })
    ).toBe('local-secret');
  });

  it('uses lax sameSite with secure httpOnly cookies for HTTPS', () => {
    expect(resolveAdvancedOptions({ baseURL: 'https://elitesport.bj' })).toEqual({
      useSecureCookies: true,
      defaultCookieAttributes: { sameSite: 'lax', secure: true, httpOnly: true },
    });
    expect(resolveAdvancedOptions({ baseURL: 'http://localhost:3000' })).toBeUndefined();
  });

  it('rejects invalid base URLs for cookie configuration', () => {
    expect(() => resolveAdvancedOptions({ baseURL: 'ftp://elitesport.bj' })).toThrow(
      /http\(s\)|invalid/i
    );
  });

  it('builds hardened auth options from injected inputs', () => {
    expect(
      resolveAuthOptions({
        nodeEnv: 'production',
        betterAuthUrl: 'https://auth.example.com',
        appUrl: 'https://app.example.com',
        secret: 'production-secret',
      })
    ).toEqual({
      baseURL: 'https://auth.example.com',
      secret: 'production-secret',
      trustedOrigins: ['https://auth.example.com', 'https://app.example.com'],
      advanced: {
        useSecureCookies: true,
        defaultCookieAttributes: { sameSite: 'lax', secure: true, httpOnly: true },
      },
    });
    expect(
      resolveAuthOptions({
        nodeEnv: 'development',
        betterAuthUrl: undefined,
        appUrl: undefined,
        secret: undefined,
      })
    ).toEqual({
      baseURL: 'http://localhost:3000',
      secret: undefined,
      trustedOrigins: ['http://localhost:3000'],
      advanced: undefined,
    });
  });
});
