import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { NextRequest } from 'next/server';
import * as realDb from '@/src/db';
import * as realCrypto from 'better-auth/crypto';

type DbRow = Record<string, unknown>;

type SelectResult = {
  from: (table: unknown) => {
    where: (condition: unknown) => {
      limit: (n: number) => Promise<DbRow[]>;
    };
  };
};

type InsertResult = {
  values: (value: unknown) => Promise<void>;
};

type DeleteResult = {
  where: (condition: unknown) => Promise<void> & {
    returning: (shape: unknown) => Promise<DbRow[]>;
  };
};

type FakeDb = {
  select: (shape?: unknown) => SelectResult;
  insert: (table: unknown) => InsertResult;
  delete: (table: unknown) => DeleteResult;
  transaction: <T>(fn: (tx: FakeDb) => Promise<T>) => Promise<T>;
};

type FakeDbState = {
  admins: DbRow[];
  usersByEmail: Map<string, DbRow[]>;
  usersById: Map<string, DbRow[]>;
  insertCalls: Array<{ table: unknown; value: unknown }>;
  deleteCalls: Array<{ table: unknown; condition: unknown }>;
  selectCalls: Array<{ shape: unknown; table: unknown; condition: unknown }>;
};

function createFakeDbState(): FakeDbState {
  return {
    admins: [],
    usersByEmail: new Map(),
    usersById: new Map(),
    insertCalls: [],
    deleteCalls: [],
    selectCalls: [],
  };
}

let fakeDbState = createFakeDbState();

function getTableName(table: unknown): string | undefined {
  if (!table || typeof table !== 'object') return undefined;
  const t = table as Record<string, unknown>;
  const drizzleName = Symbol.for('drizzle:Name');
  const name = t[drizzleName as unknown as string];
  if (typeof name === 'string') return name;
  if (typeof t._ === 'object' && t._ && typeof (t._ as Record<string, unknown>).name === 'string') {
    return (t._ as Record<string, unknown>).name as string;
  }
  return undefined;
}

type ConditionFacts = {
  columns: Set<string>;
  values: Set<string>;
};

function collectConditionFacts(condition: unknown, facts: ConditionFacts, seen = new Set<unknown>()): void {
  if (!condition || typeof condition !== 'object' || seen.has(condition)) return;
  seen.add(condition);

  const value = condition as Record<string, unknown>;
  if (typeof value.name === 'string') facts.columns.add(value.name);
  if (typeof value.value === 'string' || typeof value.value === 'number') {
    facts.values.add(String(value.value));
  }
  if (Array.isArray(value.value)) {
    for (const item of value.value) collectConditionFacts(item, facts, seen);
  }
  if (Array.isArray(value.queryChunks)) {
    for (const chunk of value.queryChunks) collectConditionFacts(chunk, facts, seen);
  }
}

function getConditionFacts(condition: unknown): ConditionFacts {
  const facts: ConditionFacts = { columns: new Set(), values: new Set() };
  collectConditionFacts(condition, facts);
  return facts;
}

function getConditionString(condition: unknown): string {
  const facts = getConditionFacts(condition);
  return JSON.stringify({
    columns: [...facts.columns],
    values: [...facts.values],
  });
}

function resolveSelectRows(table: unknown, condition: unknown): DbRow[] {
  const tableName = getTableName(table);
  const { columns, values } = getConditionFacts(condition);

  if (tableName === 'user') {
    if (columns.has('role') && values.has('admin')) {
      if (columns.has('id')) {
        for (const value of values) {
          const rows = fakeDbState.usersById.get(value);
          if (rows) return rows.filter((row) => row.role === 'admin');
        }
        return [];
      }
      if (columns.has('email')) {
        for (const value of values) {
          const rows = fakeDbState.usersByEmail.get(value);
          if (rows) return rows.filter((row) => row.role === 'admin');
        }
        return [];
      }
      return [...fakeDbState.admins];
    }
    if (columns.has('email')) {
      for (const value of values) {
        const rows = fakeDbState.usersByEmail.get(value);
        if (rows) return [...rows];
      }
      return [];
    }
    if (columns.has('id')) {
      for (const value of values) {
        const rows = fakeDbState.usersById.get(value);
        if (rows) return [...rows];
      }
      return [];
    }
  }

  return [];
}

function createFakeDb(): FakeDb {
  const db: FakeDb = {
    select: (shape?: unknown) => ({
      from: (table: unknown) => ({
        where: (condition: unknown) => ({
          limit: async (_n: number) => {
            fakeDbState.selectCalls.push({ shape, table, condition });
            return resolveSelectRows(table, condition);
          },
        }),
      }),
    }),
    insert: (table: unknown) => ({
      values: async (value: unknown) => {
        fakeDbState.insertCalls.push({ table, value });
      },
    }),
    delete: (table: unknown) => ({
      where: (condition: unknown) => {
        fakeDbState.deleteCalls.push({ table, condition });
        const result = Promise.resolve() as Promise<void> & {
          returning: (shape: unknown) => Promise<DbRow[]>;
        };
        result.returning = async () => {
          if (getTableName(table) !== 'user') return [];
          const { columns, values } = getConditionFacts(condition);
          if (!columns.has('role') || !values.has('admin')) return [];

          if (columns.has('id')) {
            for (const value of values) {
              const rowsById = fakeDbState.usersById.get(value);
              if (rowsById) return rowsById.filter((row) => row.role === 'admin');
              for (const rows of fakeDbState.usersByEmail.values()) {
                const matchingRows = rows.filter((row) => row.id === value && row.role === 'admin');
                if (matchingRows.length > 0) return matchingRows;
              }
            }
          }

          if (columns.has('email')) {
            for (const value of values) {
              const rows = fakeDbState.usersByEmail.get(value);
              if (rows) return rows.filter((row) => row.role === 'admin');
            }
          }

          return [];
        };
        return result;
      },
    }),
    transaction: async <T>(fn: (tx: FakeDb) => Promise<T>) => fn(db),
  };
  return db;
}

const fakeDb = createFakeDb();

mock.module('@/src/db', () => ({
  ...realDb,
  isDatabaseConfigured: () => true,
  getDb: () => fakeDb,
}));

mock.module('better-auth/crypto', () => ({
  ...realCrypto,
  hashPassword: async (password: string) => `hashed:${password}`,
}));

const routeModule = await import('@/app/api/admin/setup/route');
const POST = (routeModule as Record<string, unknown>).POST as
  | ((req: NextRequest) => Promise<Response>)
  | undefined;
const DELETE = (routeModule as Record<string, unknown>).DELETE as
  | ((req: NextRequest) => Promise<Response>)
  | undefined;

const validationsModule = await import('@/src/lib/validations');
const adminDeleteSchema = (validationsModule as Record<string, unknown>).adminDeleteSchema as
  | {
      safeParse: (value: unknown) => {
        success: boolean;
        data?: unknown;
        error?: { issues?: Array<{ message?: string }> };
      };
    }
  | undefined;

const ORIGINAL_SETUP_TOKEN = process.env.ADMIN_SETUP_TOKEN;
const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
const VALID_SETUP_TOKEN = 'test-admin-setup-token-123456';

function restoreEnv(name: string, original: string | undefined): void {
  if (original === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = original;
  }
}

function makeRequest(
  method: 'POST' | 'DELETE',
  body: unknown,
  token: string | null = VALID_SETUP_TOKEN
): NextRequest {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (token !== null) {
    headers.authorization = `Bearer ${token}`;
  }
  return new NextRequest('http://localhost/api/admin/setup', {
    method,
    headers,
    body: JSON.stringify(body),
  });
}

function getInsertCallsForTable(tableName: string): Array<{ table: unknown; value: unknown }> {
  return fakeDbState.insertCalls.filter((call) => getTableName(call.table) === tableName);
}

function getDeleteCallsForTable(tableName: string): Array<{ table: unknown; condition: unknown }> {
  return fakeDbState.deleteCalls.filter((call) => getTableName(call.table) === tableName);
}

beforeEach(() => {
  fakeDbState = createFakeDbState();
  process.env.ADMIN_SETUP_TOKEN = VALID_SETUP_TOKEN;
  process.env.NODE_ENV = 'test';
});

afterEach(() => {
  restoreEnv('ADMIN_SETUP_TOKEN', ORIGINAL_SETUP_TOKEN);
  restoreEnv('NODE_ENV', ORIGINAL_NODE_ENV);
});

afterAll(() => {
  mock.module('@/src/db', () => ({ ...realDb }));
  mock.module('better-auth/crypto', () => ({ ...realCrypto }));
});

describe('adminDeleteSchema', () => {
  it('accepts { id: "admin-1" }', () => {
    expect(adminDeleteSchema).toBeDefined();
    const result = adminDeleteSchema!.safeParse({ id: 'admin-1' });
    expect(result.success).toBe(true);
  });

  it('accepts { email: " Admin@Test.local " } and normalizes email to lowercase', () => {
    expect(adminDeleteSchema).toBeDefined();
    const result = adminDeleteSchema!.safeParse({ email: ' Admin@Test.local ' });
    expect(result.success).toBe(true);
    expect(result.data).toEqual({ email: 'admin@test.local' });
  });

  it('rejects when both id and email are provided', () => {
    expect(adminDeleteSchema).toBeDefined();
    const result = adminDeleteSchema!.safeParse({ id: 'admin-1', email: 'admin@test.local' });
    expect(result.success).toBe(false);
  });

  it('rejects when neither id nor email is provided', () => {
    expect(adminDeleteSchema).toBeDefined();
    const result = adminDeleteSchema!.safeParse({});
    expect(result.success).toBe(false);
  });

  it('rejects invalid email', () => {
    expect(adminDeleteSchema).toBeDefined();
    const result = adminDeleteSchema!.safeParse({ email: 'not-an-email' });
    expect(result.success).toBe(false);
  });
});

describe('POST /api/admin/setup', () => {
  it('creates a second admin when one admin already exists', async () => {
    expect(POST).toBeDefined();
    fakeDbState.admins = [{ id: 'existing-admin' }];

    const response = await POST!(
      makeRequest('POST', {
        name: 'Second Admin',
        email: 'second@example.com',
        password: 'password12345',
      })
    );

    expect(response.status).toBe(201);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);

    const userInserts = getInsertCallsForTable('user');
    expect(userInserts.length).toBeGreaterThan(0);
    const insertedUser = userInserts[0]?.value as Record<string, unknown>;
    expect(insertedUser.role).toBe('admin');
    expect(insertedUser.email).toBe('second@example.com');
  });

  it('still rejects duplicate email with 409', async () => {
    expect(POST).toBeDefined();
    fakeDbState.usersByEmail.set('dup@example.com', [{ id: 'user-1' }]);

    const response = await POST!(
      makeRequest('POST', {
        name: 'Admin',
        email: 'dup@example.com',
        password: 'password12345',
      })
    );

    expect(response.status).toBe(409);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.error).toBe('Cette adresse e-mail est déjà utilisée.');
  });

  it('rejects invalid or missing token with 401', async () => {
    expect(POST).toBeDefined();

    const missingTokenResponse = await POST!(
      makeRequest(
        'POST',
        { name: 'Admin', email: 'a@example.com', password: 'password12345' },
        null
      )
    );
    expect(missingTokenResponse.status).toBe(401);
    expect(((await missingTokenResponse.json()) as Record<string, unknown>).error).toBe(
      'Jeton de configuration invalide.'
    );

    const invalidTokenResponse = await POST!(
      makeRequest(
        'POST',
        { name: 'Admin', email: 'a@example.com', password: 'password12345' },
        'wrong-token-value-123456'
      )
    );
    expect(invalidTokenResponse.status).toBe(401);
    expect(((await invalidTokenResponse.json()) as Record<string, unknown>).error).toBe(
      'Jeton de configuration invalide.'
    );
  });

  it('rejects missing or short server token with 503', async () => {
    expect(POST).toBeDefined();

    delete process.env.ADMIN_SETUP_TOKEN;
    const missingResponse = await POST!(
      makeRequest('POST', {
        name: 'Admin',
        email: 'a@example.com',
        password: 'password12345',
      })
    );
    expect(missingResponse.status).toBe(503);
    expect(((await missingResponse.json()) as Record<string, unknown>).error).toBe(
      'ADMIN_SETUP_TOKEN non configuré sur le serveur.'
    );

    process.env.ADMIN_SETUP_TOKEN = 'short-token';
    const shortResponse = await POST!(
      makeRequest('POST', {
        name: 'Admin',
        email: 'b@example.com',
        password: 'password12345',
      })
    );
    expect(shortResponse.status).toBe(503);
    expect(((await shortResponse.json()) as Record<string, unknown>).error).toBe(
      'ADMIN_SETUP_TOKEN non configuré sur le serveur.'
    );
  });
});

describe('DELETE /api/admin/setup', () => {
  it('deletes admin by id with valid Bearer token and returns deleted admin', async () => {
    expect(DELETE).toBeDefined();
    fakeDbState.usersById.set('admin-1', [
      { id: 'admin-1', name: 'Admin One', email: 'admin1@example.com', role: 'admin' },
    ]);

    const response = await DELETE!(makeRequest('DELETE', { id: 'admin-1' }));

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(body.deleted).toEqual({
      id: 'admin-1',
      name: 'Admin One',
      email: 'admin1@example.com',
      role: 'admin',
    });

    const userDeletes = getDeleteCallsForTable('user');
    expect(userDeletes.length).toBeGreaterThan(0);

    const verificationDeletes = getDeleteCallsForTable('verification');
    expect(verificationDeletes.length).toBeGreaterThan(0);
    const verificationCond = getConditionString(verificationDeletes[0]?.condition);
    expect(verificationCond).toContain('admin1@example.com');
  });

  it('deletes admin by email and normalizes email', async () => {
    expect(DELETE).toBeDefined();
    fakeDbState.usersByEmail.set('admin@test.local', [
      { id: 'admin-2', name: 'Admin Two', email: 'admin@test.local', role: 'admin' },
    ]);

    const response = await DELETE!(
      makeRequest('DELETE', { email: ' Admin@Test.local ' })
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(body.deleted).toEqual({
      id: 'admin-2',
      name: 'Admin Two',
      email: 'admin@test.local',
      role: 'admin',
    });
  });

  it('returns 404 when target does not exist or is not role admin', async () => {
    expect(DELETE).toBeDefined();

    const missingResponse = await DELETE!(makeRequest('DELETE', { id: 'missing-admin' }));
    expect(missingResponse.status).toBe(404);
    expect(((await missingResponse.json()) as Record<string, unknown>).error).toBe(
      'Compte administrateur introuvable.'
    );

    fakeDbState.usersById.set('user-1', [
      { id: 'user-1', name: 'Regular User', email: 'user@example.com', role: 'user' },
    ]);
    const nonAdminResponse = await DELETE!(makeRequest('DELETE', { id: 'user-1' }));
    expect(nonAdminResponse.status).toBe(404);
    expect(((await nonAdminResponse.json()) as Record<string, unknown>).error).toBe(
      'Compte administrateur introuvable.'
    );
  });

  it('rejects invalid JSON/body with 400 and invalid token with 401', async () => {
    expect(DELETE).toBeDefined();

    const invalidJsonRequest = new NextRequest('http://localhost/api/admin/setup', {
      method: 'DELETE',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${VALID_SETUP_TOKEN}`,
      },
      body: '{invalid-json',
    });
    const invalidJsonResponse = await DELETE!(invalidJsonRequest);
    expect(invalidJsonResponse.status).toBe(400);

    const invalidBodyResponse = await DELETE!(makeRequest('DELETE', {}));
    expect(invalidBodyResponse.status).toBe(400);

    const invalidTokenResponse = await DELETE!(
      makeRequest('DELETE', { id: 'admin-1' }, 'wrong-token-value-123456')
    );
    expect(invalidTokenResponse.status).toBe(401);
    expect(((await invalidTokenResponse.json()) as Record<string, unknown>).error).toBe(
      'Jeton de configuration invalide.'
    );
  });
});
