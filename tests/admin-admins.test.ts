import { afterAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import * as realDb from '@/src/db';
import * as realAdminAuth from '@/src/lib/admin-auth';
import * as realCache from 'next/cache';

type DbRow = Record<string, unknown>;

type ConditionFacts = {
  columns: Set<string>;
  values: Set<string>;
};

type SelectCall = {
  shape: unknown;
  table: unknown;
  condition: unknown;
  orderByColumns: string[];
  mode: 'limit' | 'orderBy';
};

type DeleteCall = {
  table: unknown;
  condition: unknown;
  shape: unknown;
};

type SelectChain = {
  limit: (n: number) => Promise<DbRow[]>;
  orderBy: (...args: unknown[]) => Promise<DbRow[]>;
};

type FakeDb = {
  select: (shape?: unknown) => {
    from: (table: unknown) => {
      where: (condition: unknown) => SelectChain;
    };
  };
  delete: (table: unknown) => {
    where: (
      condition: unknown
    ) => Promise<void> & { returning: (shape?: unknown) => Promise<DbRow[]> };
  };
  transaction: <T>(fn: (tx: FakeDb) => Promise<T>) => Promise<T>;
};

type FakeDbState = {
  admins: DbRow[];
  usersById: Map<string, DbRow[]>;
  usersByEmail: Map<string, DbRow[]>;
  verificationRows: DbRow[];
  deleteCalls: DeleteCall[];
  selectCalls: SelectCall[];
  transactionCalls: number;
};

type AdminAccountRow = {
  id: string;
  name: string;
  email: string;
  createdAt: Date | string;
};

type DeletedAdmin = {
  id: string;
  name: string;
  email: string;
  role: string;
};

type DeleteAdminTarget = { id: string } | { email: string };

type DeleteAdminResult =
  | { ok: true; deleted: DeletedAdmin }
  | {
      ok: false;
      code: 'SELF_DELETE' | 'NOT_FOUND' | 'DB_ERROR';
      error: string;
    };

type ListAdminAccounts = (dbOverride?: unknown) => Promise<AdminAccountRow[]>;

type DeleteAdminAccount = (
  target: DeleteAdminTarget,
  currentAdminId: string | null,
  dbOverride?: unknown
) => Promise<DeleteAdminResult>;

type DeleteAdminAction = (
  rawId: unknown
) => Promise<
  | { ok: true; deleted: DeletedAdmin }
  | { ok: false; error: string; code?: string }
>;

type AdminSessionLike = {
  user: { id: string; name: string; email: string; role: string };
  session: { id: string; userId: string; expiresAt: Date };
};

function createFakeDbState(): FakeDbState {
  return {
    admins: [],
    usersById: new Map(),
    usersByEmail: new Map(),
    verificationRows: [],
    deleteCalls: [],
    selectCalls: [],
    transactionCalls: 0,
  };
}

let fakeDbState = createFakeDbState();

function getTableName(table: unknown): string | undefined {
  if (!table || typeof table !== 'object') return undefined;
  const candidate = table as Record<string, unknown>;
  const drizzleName = candidate[Symbol.for('drizzle:Name') as unknown as string];
  if (typeof drizzleName === 'string') return drizzleName;
  const meta = candidate._;
  if (meta && typeof meta === 'object') {
    const name = (meta as Record<string, unknown>).name;
    if (typeof name === 'string') return name;
  }
  return undefined;
}

function getColumnName(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const name = (value as Record<string, unknown>).name;
  return typeof name === 'string' ? name : undefined;
}

function collectConditionFacts(
  condition: unknown,
  facts: ConditionFacts,
  seen = new Set<unknown>()
): void {
  if (!condition || typeof condition !== 'object' || seen.has(condition)) return;
  seen.add(condition);

  const value = condition as Record<string, unknown>;
  const columnName = getColumnName(value);
  if (columnName) facts.columns.add(columnName);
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

function conditionHas(condition: unknown, column: string, value: string): boolean {
  const facts = getConditionFacts(condition);
  return facts.columns.has(column) && facts.values.has(value);
}

function findRowsById(id: string): DbRow[] {
  const rows = fakeDbState.usersById.get(id);
  if (rows) return [...rows];
  return fakeDbState.admins.filter((row) => String(row.id) === id);
}

function findRowsByEmail(email: string): DbRow[] {
  const rows = fakeDbState.usersByEmail.get(email);
  if (rows) return [...rows];
  return fakeDbState.admins.filter((row) => String(row.email) === email);
}

function resolveSelectRows(table: unknown, condition: unknown): DbRow[] {
  if (getTableName(table) !== 'user') return [];

  const { columns, values } = getConditionFacts(condition);
  const isAdminQuery = columns.has('role') && values.has('admin');

  if (isAdminQuery) {
    if (columns.has('id')) {
      for (const value of values) {
        if (value === 'admin') continue;
        const rows = findRowsById(value).filter((row) => row.role === 'admin');
        if (rows.length > 0) return rows;
      }
      return [];
    }
    if (columns.has('email')) {
      for (const value of values) {
        if (value === 'admin') continue;
        const rows = findRowsByEmail(value).filter((row) => row.role === 'admin');
        if (rows.length > 0) return rows;
      }
      return [];
    }
    return [...fakeDbState.admins];
  }

  if (columns.has('id')) {
    for (const value of values) {
      const rows = findRowsById(value);
      if (rows.length > 0) return rows;
    }
    return [];
  }

  if (columns.has('email')) {
    for (const value of values) {
      const rows = findRowsByEmail(value);
      if (rows.length > 0) return rows;
    }
    return [];
  }

  return [];
}

function getCreatedAtTime(row: DbRow): number {
  const value = row.createdAt;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string' || typeof value === 'number') {
    return new Date(value).getTime();
  }
  return 0;
}

function sortByCreatedAtAscending(rows: DbRow[]): DbRow[] {
  return [...rows].sort((left, right) => {
    const byTime = getCreatedAtTime(left) - getCreatedAtTime(right);
    if (byTime !== 0) return byTime;
    return String(left.id).localeCompare(String(right.id));
  });
}

function projectRow(row: DbRow, shape: unknown): DbRow {
  if (!shape || typeof shape !== 'object') return { ...row };
  const projected: DbRow = {};
  for (const column of Object.values(shape as Record<string, unknown>)) {
    const name = getColumnName(column);
    if (name && name in row) projected[name] = row[name];
  }
  return projected;
}

function createFakeDb(): FakeDb {
  const db: FakeDb = {
    select: (shape?: unknown) => ({
      from: (table: unknown) => ({
        where: (condition: unknown) => ({
          limit: async (n: number) => {
            fakeDbState.selectCalls.push({
              shape,
              table,
              condition,
              orderByColumns: [],
              mode: 'limit',
            });
            return resolveSelectRows(table, condition).slice(0, n);
          },
          orderBy: async (...orderByArgs: unknown[]) => {
            const facts: ConditionFacts = {
              columns: new Set(),
              values: new Set(),
            };
            for (const arg of orderByArgs) collectConditionFacts(arg, facts);
            fakeDbState.selectCalls.push({
              shape,
              table,
              condition,
              orderByColumns: [...facts.columns],
              mode: 'orderBy',
            });
            return sortByCreatedAtAscending(resolveSelectRows(table, condition));
          },
        }),
      }),
    }),
    delete: (table: unknown) => ({
      where: (condition: unknown) => {
        const runReturning = async (shape?: unknown): Promise<DbRow[]> => {
          fakeDbState.deleteCalls.push({ table, condition, shape });
          const tableName = getTableName(table);
          const { columns, values } = getConditionFacts(condition);

          if (tableName === 'verification') {
            const identifiers = new Set(values);
            const deleted = fakeDbState.verificationRows.filter((row) =>
              identifiers.has(String(row.identifier))
            );
            fakeDbState.verificationRows = fakeDbState.verificationRows.filter(
              (row) => !identifiers.has(String(row.identifier))
            );
            return deleted.map((row) => projectRow(row, shape));
          }

          if (tableName === 'user' && columns.has('role') && values.has('admin')) {
            let deleted: DbRow[] = [];
            if (columns.has('id')) {
              for (const value of values) {
                if (value === 'admin') continue;
                deleted = findRowsById(value).filter((row) => row.role === 'admin');
                if (deleted.length > 0) break;
              }
            } else if (columns.has('email')) {
              for (const value of values) {
                if (value === 'admin') continue;
                deleted = findRowsByEmail(value).filter((row) => row.role === 'admin');
                if (deleted.length > 0) break;
              }
            }

            const deletedIds = new Set(deleted.map((row) => String(row.id)));
            fakeDbState.admins = fakeDbState.admins.filter(
              (row) => !deletedIds.has(String(row.id))
            );
            for (const [id, rows] of fakeDbState.usersById) {
              fakeDbState.usersById.set(
                id,
                rows.filter((row) => !deletedIds.has(String(row.id)))
              );
            }
            for (const [email, rows] of fakeDbState.usersByEmail) {
              fakeDbState.usersByEmail.set(
                email,
                rows.filter((row) => !deletedIds.has(String(row.id)))
              );
            }
            return deleted.map((row) => projectRow(row, shape));
          }

          return [];
        };

        const result = Promise.resolve() as Promise<void> & {
          returning: (shape?: unknown) => Promise<DbRow[]>;
        };
        result.returning = runReturning;
        return result;
      },
    }),
    transaction: async <T>(fn: (tx: FakeDb) => Promise<T>): Promise<T> => {
      fakeDbState.transactionCalls += 1;
      return fn(db);
    },
  };
  return db;
}

function createThrowingDb(): FakeDb {
  return {
    select: (_shape?: unknown) => {
      throw new Error('database unavailable');
    },
    delete: (_table: unknown) => {
      throw new Error('database unavailable');
    },
    transaction: <T>(_fn: (tx: FakeDb) => Promise<T>): Promise<T> => {
      throw new Error('database unavailable');
    },
  };
}

const fakeDb = createFakeDb();

function makeAdminSession(id: string): AdminSessionLike {
  return {
    user: {
      id,
      name: 'Gérant test',
      email: `${id}@example.com`,
      role: 'admin',
    },
    session: {
      id: `session-${id}`,
      userId: id,
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
    },
  };
}

let assertAdminSessionBehavior: () => Promise<AdminSessionLike> = async () =>
  makeAdminSession('admin-1');

const assertAdminSessionCalls: number[] = [];
const assertAdminSessionMock = mock(async () => {
  assertAdminSessionCalls.push(assertAdminSessionCalls.length + 1);
  return assertAdminSessionBehavior();
});

const revalidatePathCalls: string[] = [];
const revalidatePathMock = mock((path: string) => {
  revalidatePathCalls.push(path);
});

const consoleErrorCalls: unknown[][] = [];
const consoleErrorMock = mock((...args: unknown[]) => {
  consoleErrorCalls.push(args);
});
const originalConsoleError = console.error;

mock.module('@/src/db', () => ({
  ...realDb,
  isDatabaseConfigured: () => true,
  getDb: () => fakeDb,
}));

mock.module('@/src/lib/admin-auth', () => ({
  ...realAdminAuth,
  assertAdminSession: assertAdminSessionMock,
}));

mock.module('next/cache', () => ({
  ...realCache,
  revalidatePath: revalidatePathMock,
}));

const adminAdminsModule = (await import('@/src/lib/admin-admins')) as unknown as {
  listAdminAccounts: ListAdminAccounts;
  deleteAdminAccount: DeleteAdminAccount;
};

const realListAdminAccounts = adminAdminsModule.listAdminAccounts;
const realDeleteAdminAccount = adminAdminsModule.deleteAdminAccount;

type DeleteAdminCall = {
  target: DeleteAdminTarget;
  currentAdminId: string | null;
  dbOverride?: unknown;
};

const deleteAdminAccountCalls: DeleteAdminCall[] = [];
let deleteAdminAccountBehavior: DeleteAdminAccount = realDeleteAdminAccount;

const deleteAdminAccountSpy = mock(
  async (
    target: DeleteAdminTarget,
    currentAdminId: string | null,
    dbOverride?: unknown
  ): Promise<DeleteAdminResult> => {
    deleteAdminAccountCalls.push({ target, currentAdminId, dbOverride });
    return deleteAdminAccountBehavior(target, currentAdminId, dbOverride);
  }
);

mock.module('@/src/lib/admin-admins', () => ({
  ...adminAdminsModule,
  deleteAdminAccount: deleteAdminAccountSpy,
}));

const actionModule = (await import('@/src/actions/admin-admins')) as unknown as {
  deleteAdminAction: DeleteAdminAction;
};
const deleteAdminAction = actionModule.deleteAdminAction;

function getLastSelectCall(): SelectCall | undefined {
  return fakeDbState.selectCalls[fakeDbState.selectCalls.length - 1];
}

function getDeleteCallsForTable(tableName: string): DeleteCall[] {
  return fakeDbState.deleteCalls.filter(
    (call) => getTableName(call.table) === tableName
  );
}

beforeEach(() => {
  fakeDbState = createFakeDbState();
  assertAdminSessionCalls.length = 0;
  assertAdminSessionBehavior = async () => makeAdminSession('admin-1');
  deleteAdminAccountCalls.length = 0;
  deleteAdminAccountBehavior = realDeleteAdminAccount;
  revalidatePathCalls.length = 0;
  consoleErrorCalls.length = 0;
  console.error = consoleErrorMock;
});

afterAll(() => {
  console.error = originalConsoleError;
  mock.module('@/src/db', () => ({ ...realDb }));
  mock.module('@/src/lib/admin-auth', () => ({ ...realAdminAuth }));
  mock.module('next/cache', () => ({ ...realCache }));
  mock.module('@/src/lib/admin-admins', () => ({ ...adminAdminsModule }));
});

describe('listAdminAccounts', () => {
  it('ne montre que les comptes gérants, du plus ancien au plus récent', async () => {
    fakeDbState.admins = [
      {
        id: 'admin-2',
        name: 'Deuxième gérant',
        email: 'deuxieme@example.com',
        role: 'admin',
        createdAt: new Date('2026-02-01T10:00:00.000Z'),
      },
      {
        id: 'admin-1',
        name: 'Premier gérant',
        email: 'premier@example.com',
        role: 'admin',
        createdAt: new Date('2026-01-01T10:00:00.000Z'),
      },
    ];
    fakeDbState.usersById.set('user-1', [
      {
        id: 'user-1',
        name: 'Joueur',
        email: 'joueur@example.com',
        role: 'user',
        createdAt: new Date('2025-01-01T10:00:00.000Z'),
      },
    ]);

    const rows = await realListAdminAccounts(fakeDb);

    expect(rows.map((row) => row.id)).toEqual(['admin-1', 'admin-2']);
    expect(rows.map((row) => row.name)).toEqual([
      'Premier gérant',
      'Deuxième gérant',
    ]);
    expect(rows.map((row) => row.email)).toEqual([
      'premier@example.com',
      'deuxieme@example.com',
    ]);
    expect(rows.map((row) => new Date(row.createdAt).getTime())).toEqual([
      Date.parse('2026-01-01T10:00:00.000Z'),
      Date.parse('2026-02-01T10:00:00.000Z'),
    ]);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual([
        'createdAt',
        'email',
        'id',
        'name',
      ]);
    }

    const lastSelect = getLastSelectCall();
    expect(lastSelect?.mode).toBe('orderBy');
    expect(conditionHas(lastSelect?.condition, 'role', 'admin')).toBe(true);
    expect(lastSelect?.orderByColumns).toContain('createdAt');
  });
});

describe('deleteAdminAccount', () => {
  it('refuse de supprimer le gérant connecté sans toucher à la base', async () => {
    fakeDbState.admins = [
      {
        id: 'admin-1',
        name: 'Gérant connecté',
        email: 'admin1@example.com',
        role: 'admin',
        createdAt: new Date('2026-01-01T10:00:00.000Z'),
      },
    ];

    const result = await realDeleteAdminAccount(
      { id: 'admin-1' },
      'admin-1',
      fakeDb
    );

    expect(result).toEqual({
      ok: false,
      code: 'SELF_DELETE',
      error: 'Vous ne pouvez pas supprimer votre propre compte.',
    });
    expect(fakeDbState.deleteCalls).toHaveLength(0);
  });

  it('signale un compte introuvable quand la cible n’existe pas ou n’est pas gérant', async () => {
    const missing = await realDeleteAdminAccount(
      { id: 'admin-inexistant' },
      'admin-1',
      fakeDb
    );
    expect(missing).toEqual({
      ok: false,
      code: 'NOT_FOUND',
      error: 'Compte administrateur introuvable.',
    });

    fakeDbState.usersById.set('user-1', [
      {
        id: 'user-1',
        name: 'Joueur',
        email: 'joueur@example.com',
        role: 'user',
        createdAt: new Date('2026-01-01T10:00:00.000Z'),
      },
    ]);
    const notAdmin = await realDeleteAdminAccount(
      { id: 'user-1' },
      'admin-1',
      fakeDb
    );
    expect(notAdmin).toEqual({
      ok: false,
      code: 'NOT_FOUND',
      error: 'Compte administrateur introuvable.',
    });
    expect(fakeDbState.deleteCalls).toHaveLength(0);
  });

  it('supprime les vérifications par e-mail puis le compte gérant par identifiant', async () => {
    fakeDbState.usersById.set('admin-2', [
      {
        id: 'admin-2',
        name: 'Deuxième gérant',
        email: 'admin2@example.com',
        role: 'admin',
        createdAt: new Date('2026-02-01T10:00:00.000Z'),
      },
    ]);
    fakeDbState.admins = [
      {
        id: 'admin-2',
        name: 'Deuxième gérant',
        email: 'admin2@example.com',
        role: 'admin',
        createdAt: new Date('2026-02-01T10:00:00.000Z'),
      },
    ];
    fakeDbState.verificationRows = [
      {
        id: 'verification-1',
        identifier: 'admin2@example.com',
        value: 'token',
      },
    ];

    const result = await realDeleteAdminAccount(
      { id: 'admin-2' },
      'admin-1',
      fakeDb
    );

    expect(result).toEqual({
      ok: true,
      deleted: {
        id: 'admin-2',
        name: 'Deuxième gérant',
        email: 'admin2@example.com',
        role: 'admin',
      },
    });
    expect(
      fakeDbState.deleteCalls.map((call) => getTableName(call.table))
    ).toEqual(['verification', 'user']);
    expect(
      conditionHas(
        getDeleteCallsForTable('verification')[0]?.condition,
        'identifier',
        'admin2@example.com'
      )
    ).toBe(true);
    expect(
      conditionHas(
        getDeleteCallsForTable('user')[0]?.condition,
        'id',
        'admin-2'
      )
    ).toBe(true);
    expect(
      conditionHas(
        getDeleteCallsForTable('user')[0]?.condition,
        'role',
        'admin'
      )
    ).toBe(true);
    expect(fakeDbState.usersById.get('admin-2')).toEqual([]);
  });

  it('supprime aussi un compte gérant ciblé par son adresse e-mail', async () => {
    fakeDbState.usersByEmail.set('admin3@example.com', [
      {
        id: 'admin-3',
        name: 'Troisième gérant',
        email: 'admin3@example.com',
        role: 'admin',
        createdAt: new Date('2026-03-01T10:00:00.000Z'),
      },
    ]);
    fakeDbState.verificationRows = [
      {
        id: 'verification-2',
        identifier: 'admin3@example.com',
        value: 'token',
      },
    ];

    const result = await realDeleteAdminAccount(
      { email: 'admin3@example.com' },
      'admin-1',
      fakeDb
    );

    expect(result).toEqual({
      ok: true,
      deleted: {
        id: 'admin-3',
        name: 'Troisième gérant',
        email: 'admin3@example.com',
        role: 'admin',
      },
    });
    expect(
      conditionHas(
        getDeleteCallsForTable('verification')[0]?.condition,
        'identifier',
        'admin3@example.com'
      )
    ).toBe(true);
    expect(
      conditionHas(
        getDeleteCallsForTable('user')[0]?.condition,
        'role',
        'admin'
      )
    ).toBe(true);
  });

  it('renvoie une erreur générique et journalise en cas de panne de base', async () => {
    const result = await realDeleteAdminAccount(
      { id: 'admin-2' },
      'admin-1',
      createThrowingDb()
    );

    expect(result).toEqual({
      ok: false,
      code: 'DB_ERROR',
      error: 'Impossible de supprimer ce compte gérant.',
    });
    expect(consoleErrorCalls.length).toBeGreaterThan(0);
  });
});

describe('deleteAdminAction', () => {
  it('refuse la suppression quand la session gérant a expiré', async () => {
    assertAdminSessionBehavior = async () => {
      throw new realAdminAuth.AdminUnauthorizedError();
    };

    const result = await deleteAdminAction('admin-2');

    expect(result).toEqual({
      ok: false,
      error: 'Session gérant expirée. Veuillez vous reconnecter.',
    });
    expect(deleteAdminAccountCalls).toHaveLength(0);
    expect(revalidatePathCalls).toHaveLength(0);
  });

  it('refuse un identifiant vide ou non textuel avant toute suppression', async () => {
    const empty = await deleteAdminAction('');
    expect(empty).toEqual({
      ok: false,
      error: 'Identifiant administrateur invalide.',
    });

    const blank = await deleteAdminAction('   ');
    expect(blank).toEqual({
      ok: false,
      error: 'Identifiant administrateur invalide.',
    });

    const nonString = await deleteAdminAction(42);
    expect(nonString).toEqual({
      ok: false,
      error: 'Identifiant administrateur invalide.',
    });
    expect(deleteAdminAccountCalls).toHaveLength(0);
    expect(revalidatePathCalls).toHaveLength(0);
  });

  it('supprime l’autre gérant avec la session courante et rafraîchit /admin', async () => {
    const success: DeleteAdminResult = {
      ok: true,
      deleted: {
        id: 'admin-2',
        name: 'Deuxième gérant',
        email: 'admin2@example.com',
        role: 'admin',
      },
    };
    deleteAdminAccountBehavior = async () => success;

    const result = await deleteAdminAction('admin-2');

    expect(result).toEqual(success);
    expect(deleteAdminAccountCalls).toEqual([
      {
        target: { id: 'admin-2' },
        currentAdminId: 'admin-1',
        dbOverride: undefined,
      },
    ]);
    expect(revalidatePathCalls).toEqual(['/admin']);
  });

  it('ne rafraîchit pas /admin quand la suppression échoue', async () => {
    const failure: DeleteAdminResult = {
      ok: false,
      code: 'NOT_FOUND',
      error: 'Compte administrateur introuvable.',
    };
    deleteAdminAccountBehavior = async () => failure;

    const result = await deleteAdminAction('admin-2');

    expect(result).toEqual(failure);
    expect(deleteAdminAccountCalls).toHaveLength(1);
    expect(revalidatePathCalls).toHaveLength(0);
  });
});
