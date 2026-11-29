import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import { getDb } from '@/src/db';
import * as schema from '@/src/db/schema';

export type AuthEnvironmentInput = {
  nodeEnv: string | undefined;
  betterAuthUrl: string | undefined;
  appUrl: string | undefined;
};

export type AuthConfigInput = AuthEnvironmentInput & {
  secret: string | undefined;
};

export type AuthAdvancedOptions = {
  useSecureCookies: boolean;
  defaultCookieAttributes: {
    sameSite: 'lax';
    secure: boolean;
    httpOnly: boolean;
  };
};

export type AuthOptions = {
  baseURL: string;
  secret: string | undefined;
  trustedOrigins: string[];
  advanced: AuthAdvancedOptions | undefined;
};

type ParsedUrl = {
  url: URL;
  value: string;
};

function isProduction(nodeEnv: string | undefined): boolean {
  return nodeEnv === 'production';
}

function parseHttpUrl(value: string | undefined, label: string): ParsedUrl | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }

  const trimmed = value.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ${label}: expected an absolute http(s) URL`);
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`Invalid ${label}: only http(s) URLs are allowed`);
  }

  return { url, value: trimmed };
}

function isLoopbackUrl(url: URL): boolean {
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

export function resolveBaseUrl(input: AuthEnvironmentInput): string {
  const configured =
    parseHttpUrl(input.betterAuthUrl, 'BETTER_AUTH_URL') ??
    parseHttpUrl(input.appUrl, 'APP_URL');

  if (configured) {
    if (isProduction(input.nodeEnv) && isLoopbackUrl(configured.url)) {
      throw new Error('Loopback base URLs are not allowed in production');
    }
    return configured.value;
  }

  if (isProduction(input.nodeEnv)) {
    throw new Error('BETTER_AUTH_URL or APP_URL must be configured in production');
  }

  return 'http://localhost:3000';
}

export function resolveTrustedOrigins(input: AuthEnvironmentInput): string[] {
  const candidates = [
    { value: input.betterAuthUrl, label: 'BETTER_AUTH_URL' },
    { value: input.appUrl, label: 'APP_URL' },
  ];
  const origins: string[] = [];

  for (const candidate of candidates) {
    const parsed = parseHttpUrl(candidate.value, candidate.label);
    if (!parsed) {
      continue;
    }
    if (isProduction(input.nodeEnv) && isLoopbackUrl(parsed.url)) {
      throw new Error('Loopback trusted origins are not allowed in production');
    }
    origins.push(parsed.url.origin);
  }

  if (origins.length === 0) {
    if (isProduction(input.nodeEnv)) {
      throw new Error('BETTER_AUTH_URL or APP_URL must be configured in production');
    }
    origins.push('http://localhost:3000');
  }

  return Array.from(new Set(origins));
}

export function requireBetterAuthSecret(input: {
  nodeEnv: string | undefined;
  secret: string | undefined;
}): string | undefined {
  const secret = input.secret?.trim();
  if (secret) {
    return secret;
  }
  if (isProduction(input.nodeEnv)) {
    throw new Error('BETTER_AUTH_SECRET is required in production');
  }
  return undefined;
}

export function resolveAdvancedOptions(input: {
  baseURL: string;
}): AuthAdvancedOptions | undefined {
  const parsed = parseHttpUrl(input.baseURL, 'base URL');
  if (!parsed) {
    throw new Error('Invalid base URL: expected an absolute http(s) URL');
  }
  if (parsed.url.protocol !== 'https:') {
    return undefined;
  }

  return {
    useSecureCookies: true,
    defaultCookieAttributes: {
      sameSite: 'lax',
      secure: true,
      httpOnly: true,
    },
  };
}

export function resolveAuthOptions(input: AuthConfigInput): AuthOptions {
  const baseURL = resolveBaseUrl(input);

  return {
    baseURL,
    secret: requireBetterAuthSecret({
      nodeEnv: input.nodeEnv,
      secret: input.secret,
    }),
    trustedOrigins: resolveTrustedOrigins(input),
    advanced: resolveAdvancedOptions({ baseURL }),
  };
}

function createAuthInstance() {
  const options = resolveAuthOptions({
    nodeEnv: process.env.NODE_ENV,
    betterAuthUrl: process.env.BETTER_AUTH_URL,
    appUrl: process.env.APP_URL,
    secret: process.env.BETTER_AUTH_SECRET,
  });

  return betterAuth({
    ...options,
    database: drizzleAdapter(getDb(), {
      provider: 'pg',
      schema,
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
    },
    user: {
      additionalFields: {
        role: {
          type: 'string',
          required: true,
          defaultValue: 'user',
          input: false,
        },
      },
    },
    plugins: [nextCookies()],
  });
}

export type AppAuth = ReturnType<typeof createAuthInstance>;

declare global {
  var __eliteSportAuth: AppAuth | undefined;
}

export function getAuth(): AppAuth {
  if (globalThis.__eliteSportAuth) {
    return globalThis.__eliteSportAuth;
  }
  const instance = createAuthInstance();
  globalThis.__eliteSportAuth = instance;
  return instance;
}
