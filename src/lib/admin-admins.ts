import { and, asc, eq } from 'drizzle-orm';
import { getDb, type Database } from '@/src/db';
import { user, verification } from '@/src/db/schema';

export interface AdminAccount {
  id: string;
  name: string;
  email: string;
  createdAt: Date;
}

export type AdminDeleteTarget = { id: string } | { email: string };

export type DeleteAdminFailureCode =
  | 'INVALID_TARGET'
  | 'SELF_DELETE'
  | 'NOT_FOUND'
  | 'DB_ERROR';

export type DeleteAdminResult =
  | {
      ok: true;
      deleted: { id: string; name: string; email: string; role: 'admin' };
    }
  | {
      ok: false;
      code: DeleteAdminFailureCode;
      error: string;
    };

export async function listAdminAccounts(
  dbOverride?: Database
): Promise<AdminAccount[]> {
  const db = dbOverride ?? getDb();

  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.createdAt,
    })
    .from(user)
    .where(eq(user.role, 'admin'))
    .orderBy(asc(user.createdAt));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: row.createdAt,
  }));
}

export async function deleteAdminAccount(
  target: AdminDeleteTarget,
  currentAdminId: string | null,
  dbOverride?: Database
): Promise<DeleteAdminResult> {
  if ('id' in target && currentAdminId && target.id === currentAdminId) {
    return {
      ok: false,
      code: 'SELF_DELETE',
      error: 'Vous ne pouvez pas supprimer votre propre compte.',
    };
  }

  try {
    const db = dbOverride ?? getDb();
    const targetCondition = 'id' in target ? eq(user.id, target.id) : eq(user.email, target.email);

    const admins = await db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      })
      .from(user)
      .where(and(targetCondition, eq(user.role, 'admin')))
      .limit(1);

    const admin = admins[0];
    if (!admin) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        error: 'Compte administrateur introuvable.',
      };
    }

    const deleteCondition =
      'id' in target
        ? and(eq(user.id, admin.id), eq(user.role, 'admin'))
        : and(eq(user.email, admin.email), eq(user.role, 'admin'));

    const deleted = await db.transaction(async (tx) => {
      await tx
        .delete(verification)
        .where(eq(verification.identifier, admin.email))
        .returning({ id: verification.id });

      return tx
        .delete(user)
        .where(deleteCondition)
        .returning({
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
        });
    });

    const deletedAdmin = deleted[0];
    if (!deletedAdmin) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        error: 'Compte administrateur introuvable.',
      };
    }

    return {
      ok: true,
      deleted: {
        id: deletedAdmin.id,
        name: deletedAdmin.name,
        email: deletedAdmin.email,
        role: 'admin',
      },
    };
  } catch (error) {
    console.error('deleteAdminAccount failed:', error);
    return {
      ok: false,
      code: 'DB_ERROR',
      error: 'Impossible de supprimer ce compte gérant.',
    };
  }
}
