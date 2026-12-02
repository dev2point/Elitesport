'use server';

import { revalidatePath } from 'next/cache';
import { AdminUnauthorizedError, assertAdminSession } from '@/src/lib/admin-auth';
import {
  deleteAdminAccount,
  type DeleteAdminFailureCode,
  type DeleteAdminResult,
} from '@/src/lib/admin-admins';
import { adminDeleteSchema } from '@/src/lib/validations';

export type DeleteAdminActionResult =
  | Extract<DeleteAdminResult, { ok: true }>
  | { ok: false; code?: DeleteAdminFailureCode; error: string };

export async function deleteAdminAction(
  rawAdminId: unknown
): Promise<DeleteAdminActionResult> {
  let session;
  try {
    session = await assertAdminSession();
  } catch (error) {
    if (error instanceof AdminUnauthorizedError) {
      return {
        ok: false,
        error: 'Session gérant expirée. Veuillez vous reconnecter.',
      };
    }
    throw error;
  }

  const parsed = adminDeleteSchema.safeParse({ id: rawAdminId });
  if (!parsed.success || !parsed.data.id) {
    return {
      ok: false,
      error: 'Identifiant administrateur invalide.',
    };
  }

  const result = await deleteAdminAccount(
    { id: parsed.data.id },
    session.user.id
  );

  if (result.ok) {
    revalidatePath('/admin');
  }

  return result;
}
