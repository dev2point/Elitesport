'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck, Trash2 } from 'lucide-react';
import { deleteAdminAction } from '@/src/actions/admin-admins';
import type { AdminAccount } from '@/src/lib/admin-admins';

interface AdminAdminsPanelProps {
  admins: AdminAccount[];
  currentAdminId: string;
  loadError?: string | null;
}

const DATE_FORMATTER = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  timeZone: 'Africa/Porto-Novo',
});

export function AdminAdminsPanel({
  admins,
  currentAdminId,
  loadError = null,
}: AdminAdminsPanelProps) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  async function handleDelete(admin: AdminAccount) {
    setActionError(null);
    setActionSuccess(null);
    setBusyId(admin.id);

    try {
      const result = await deleteAdminAction(admin.id);

      if (!result.ok) {
        setActionError(result.error);
        return;
      }

      setActionSuccess(`Le compte de ${result.deleted.name} a été supprimé.`);
      setConfirmId(null);
      router.refresh();
    } catch {
      setActionError('Erreur réseau. Veuillez réessayer.');
    } finally {
      setBusyId(null);
    }
  }

  const hasAdmins = admins.length > 0;

  return (
    <section
      aria-labelledby="admin-admins-heading"
      className="bg-white border border-[#16231b]/15 rounded-2xl p-4 mt-5 pb-6"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#1f5d3a]/10 text-[#1f5d3a]">
          <ShieldCheck className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2
            id="admin-admins-heading"
            className="font-display text-xl sm:text-2xl font-bold text-[#16231b] leading-tight"
          >
            Gérants
          </h2>
          <p className="mt-1 text-sm text-[#16231b]/70">
            Ces comptes peuvent consulter et gérer le planning du terrain.
          </p>
        </div>
      </div>

      {(loadError || actionError) && (
        <div
          role="alert"
          className="mt-3.5 p-3.5 rounded-xl bg-white border border-[#e8590c] text-sm font-semibold text-[#9e3602]"
        >
          {loadError || actionError}
        </div>
      )}

      {actionSuccess && (
        <p
          aria-live="polite"
          className="mt-3.5 p-3.5 rounded-xl bg-[#1f5d3a]/10 border border-[#1f5d3a]/30 text-sm font-semibold text-[#1f5d3a]"
        >
          {actionSuccess}
        </p>
      )}

      {!loadError && !hasAdmins && (
        <p className="mt-4 text-sm text-[#16231b]/70">
          Aucun compte gérant pour le moment.
        </p>
      )}

      {hasAdmins && (
        <ul className="mt-4 divide-y divide-[#16231b]/10">
          {admins.map((admin) => {
            const isCurrent = admin.id === currentAdminId;
            const isBusy = busyId === admin.id;
            const isConfirming = confirmId === admin.id;

            return (
              <li
                key={admin.id}
                className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-display text-lg font-bold text-[#16231b] leading-snug truncate">
                      {admin.name}
                    </p>
                    {isCurrent && (
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#1f5d3a]/15 text-[#1f5d3a] border border-[#1f5d3a]/30">
                        Vous
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-[#16231b]/70 truncate">
                    {admin.email}
                  </p>
                  <p className="text-xs text-[#16231b]/60 tabular-nums mt-0.5">
                    Gérant depuis le {DATE_FORMATTER.format(new Date(admin.createdAt))}
                  </p>
                </div>

                {!isCurrent && (
                  <div className="shrink-0">
                    {!isConfirming ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setActionError(null);
                          setActionSuccess(null);
                          setConfirmId(admin.id);
                        }}
                        className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 rounded-xl border border-[#e8590c]/50 text-[#9e3602] hover:bg-[#e8590c]/10 disabled:opacity-60 text-sm font-bold inline-flex items-center justify-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e8590c] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Supprimer</span>
                      </button>
                    ) : (
                      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDelete(admin)}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-[#c94705] hover:bg-[#b23d03] disabled:opacity-60 text-white text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16231b] cursor-pointer"
                        >
                          {isBusy ? 'Suppression...' : 'Confirmer'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmId(null)}
                          className="min-h-[44px] px-3 py-2 rounded-xl border border-[#16231b]/20 text-[#16231b] text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e8590c] cursor-pointer"
                        >
                          Annuler
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
