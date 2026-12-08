"use client";

// Usuarios con cuenta en la tienda, con el lenguaje del panel (Panel.dc.html).
// Lectura por RPC (get_users_with_stats); cambio de rol y borrado de cuenta por
// /api/admin/users, que verifica el rol y las reglas en el servidor.
import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Search, Shield, User as UserIcon } from "lucide-react";
import { getUsersWithStats, getUserCountByRole } from "@/lib/supabase/user-management";
import type { UserWithStats, UserCountByRole, UserRole } from "@/types/user-management";
import { adminFetch, errorText } from "@/lib/admin/client";
import { useAuthStore } from "@/stores/auth-store";
import { PanelLoading, Pill } from "@/components/admin/panel/ui";
import { ConfirmDialog, EmptyState, PanelHead, StatTile } from "@/components/admin/panel/kit";

type PendingAction =
  | { kind: "role"; user: UserWithStats; role: UserRole }
  | { kind: "delete"; user: UserWithStats };

export default function UsersAdmin() {
  const t = useTranslations('admin.users');
  const [searchTerm, setSearchTerm] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [users, setUsers] = useState<UserWithStats[]>([]);
  const [userCounts, setUserCounts] = useState<UserCountByRole>({
    total_users: 0,
    admin_count: 0,
    user_count: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const currentUserId = useAuthStore((s) => s.user?.id ?? null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [working, setWorking] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Recarga lista y conteos; la carga inicial muestra el estado de carga (isLoading empieza en true)
  const loadData = useCallback(
    () =>
      Promise.all([getUsersWithStats(), getUserCountByRole()]).then(([usersData, countsData]) => {
        setUsers(usersData);
        setUserCounts(countsData);
        setIsLoading(false);
      }),
    []
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  const adminCount = users.filter((u) => u.role === "admin").length;

  const ask = (action: PendingAction) => {
    setActionError(null);
    setPending(action);
  };

  /** Ejecuta la acción confirmada; si el servidor la rechaza, el motivo queda en el diálogo. */
  const runPending = async () => {
    if (!pending) return;
    const { user } = pending;
    setWorking(true);
    setActionError(null);
    try {
      if (pending.kind === "role") {
        await adminFetch<{ success: boolean }>("/api/admin/users", {
          method: "PATCH",
          body: JSON.stringify({ userId: user.id, role: pending.role }),
        });
        toast.success(
          pending.role === "admin"
            ? `${user.email} ahora es administrador`
            : `${user.email} ya no es administrador`
        );
      } else {
        const res = await adminFetch<{ success: boolean; unlinkedOrders: number }>("/api/admin/users", {
          method: "DELETE",
          body: JSON.stringify({ userId: user.id }),
        });
        toast.success(`Cuenta de ${user.email} borrada`, {
          description:
            res.unlinkedOrders > 0
              ? `Sus ${res.unlinkedOrders} ${res.unlinkedOrders === 1 ? "pedido se conserva" : "pedidos se conservan"} sin cuenta vinculada.`
              : undefined,
        });
      }
      setPending(null);
      await loadData();
    } catch (e) {
      setActionError(errorText(e));
    } finally {
      setWorking(false);
    }
  };

  const filteredUsers = users.filter((user) => {
    const userName = user.full_name || t('noName');
    const matchesSearch =
      userName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      user.email.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesRole = roleFilter === "all" || user.role === roleFilter;

    return matchesSearch && matchesRole;
  });

  if (isLoading) {
    return <PanelLoading text="Cargando usuarios…" />;
  }

  return (
    <div className="c-config pn-stack">
      <PanelHead title={t('title')} sub={t('subtitle')} />

      <div className="pn-stats">
        <StatTile label={t('totalUsers')} value={userCounts.total_users} />
        <StatTile label={t('customers')} value={userCounts.user_count} tone="ok" />
        <StatTile label={t('administrators')} value={userCounts.admin_count} tone="gold" />
        <StatTile
          label={t('totalValue')}
          value={`$${users.reduce((sum, u) => sum + Number(u.total_spent), 0).toLocaleString("es-MX")}`}
        />
      </div>

      <div className="pn-bar">
        <span className="pn-inicon" style={{ flex: "1 1 260px", maxWidth: 420 }}>
          <Search size={16} aria-hidden="true" />
          <input
            className="in"
            type="search"
            placeholder={t('searchPlaceholder')}
            aria-label={t('searchPlaceholder')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </span>
        <select
          className="in"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          aria-label={t('filterByRole')}
          style={{ width: "auto", minWidth: 200 }}
        >
          <option value="all">{t('allRoles')}</option>
          <option value="user">{t('user')}</option>
          <option value="admin">{t('admin')}</option>
        </select>
      </div>

      <div className="card pn-tablewrap">
        {filteredUsers.length === 0 ? (
          <EmptyState title={t('noUsersFound')} />
        ) : (
          <table className="pn-table pn-cards">
            <thead>
              <tr>
                <th>{t('userColumn')}</th>
                <th>{t('roleColumn')}</th>
                <th className="num">{t('ordersColumn')}</th>
                <th className="num">{t('totalSpentColumn')}</th>
                <th>{t('registrationColumn')}</th>
                <th>{t('lastAccessColumn')}</th>
                <th className="num">{t('actionsColumn')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredUsers.map((user) => (
                <tr key={user.id}>
                  <td className="pn-cardtitle">
                    <span className="pn-person">
                      <span className="pn-avatar" aria-hidden="true">
                        <UserIcon size={16} />
                      </span>
                      <span>
                        <span className="pn-strong" style={{ display: "block" }}>
                          {user.full_name || t('noName')}
                        </span>
                        <span className="pn-cellsub" style={{ overflowWrap: "anywhere" }}>
                          {user.email}
                        </span>
                      </span>
                    </span>
                  </td>
                  <td data-label={t('roleColumn')}>
                    {user.role === "admin" ? (
                      <Pill tone="org">
                        <Shield size={12} aria-hidden="true" style={{ marginRight: 4 }} />
                        {t('administrator')}
                      </Pill>
                    ) : (
                      <Pill tone="info">{t('user')}</Pill>
                    )}
                  </td>
                  <td className="num" data-label={t('ordersColumn')} style={{ whiteSpace: "nowrap" }}>
                    {user.order_count} {user.order_count === 1 ? t('orderSingular') : t('orderPlural')}
                  </td>
                  <td className="num pn-strong" data-label={t('totalSpentColumn')} style={{ whiteSpace: "nowrap" }}>
                    ${Number(user.total_spent).toLocaleString("es-MX")} MXN
                  </td>
                  <td data-label={t('registrationColumn')} className="pn-muted" style={{ whiteSpace: "nowrap", fontSize: 12.5 }}>
                    {new Date(user.created_at).toLocaleDateString("es-MX")}
                  </td>
                  <td data-label={t('lastAccessColumn')} className="pn-muted">
                    -
                  </td>
                  <td className="pn-cardactions num">
                    {(() => {
                      const isSelf = user.id === currentUserId;
                      const lastAdmin = user.role === "admin" && adminCount <= 1;
                      const blockedReason = isSelf
                        ? "Es tu cuenta"
                        : lastAdmin
                          ? "Es el único administrador"
                          : null;
                      return (
                        <span style={{ display: "inline-flex", flexWrap: "wrap", gap: 6, justifyContent: "flex-end" }}>
                          {user.role === "admin" ? (
                            <button
                              type="button"
                              className="btn btn-line btn-sm"
                              disabled={!!blockedReason || working}
                              title={blockedReason ?? undefined}
                              aria-label={`Quitar rol de administrador a ${user.email}`}
                              onClick={() => ask({ kind: "role", user, role: "user" })}
                            >
                              Quitar admin
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-line btn-sm"
                              disabled={working}
                              aria-label={`Hacer administrador a ${user.email}`}
                              onClick={() => ask({ kind: "role", user, role: "admin" })}
                            >
                              Hacer admin
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-red btn-sm"
                            disabled={!!blockedReason || working}
                            title={blockedReason ?? undefined}
                            aria-label={`Borrar la cuenta de ${user.email}`}
                            onClick={() => ask({ kind: "delete", user })}
                          >
                            Borrar
                          </button>
                        </span>
                      );
                    })()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && !working && setPending(null)}
        title={
          pending?.kind === "delete"
            ? "Borrar cuenta"
            : pending?.role === "admin"
              ? "Hacer administrador"
              : "Quitar rol de administrador"
        }
        confirmLabel={
          pending?.kind === "delete" ? "Borrar cuenta" : pending?.role === "admin" ? "Hacer administrador" : "Quitar admin"
        }
        tone={pending?.kind === "role" && pending.role === "admin" ? "primary" : "danger"}
        busy={working}
        busyLabel={pending?.kind === "delete" ? "Borrando…" : "Guardando…"}
        onConfirm={runPending}
      >
        {pending && (
          <>
            {pending.kind === "delete" ? (
              <>
                <p>
                  Se borrará la cuenta de <strong style={{ overflowWrap: "anywhere" }}>{pending.user.email}</strong>.
                  Ya no podrá iniciar sesión y se borrarán sus direcciones guardadas.
                </p>
                <p className="pn-muted" style={{ fontSize: 12.5, marginTop: 8 }}>
                  {pending.user.order_count > 0
                    ? `Sus pedidos (${pending.user.order_count}) se conservan con el nombre y correo del cliente, sin cuenta vinculada.`
                    : "Sus pedidos, si los hay, se conservan sin cuenta vinculada."}{" "}
                  Esta acción no se puede deshacer.
                </p>
              </>
            ) : pending.role === "admin" ? (
              <p>
                <strong style={{ overflowWrap: "anywhere" }}>{pending.user.email}</strong> tendrá acceso completo al
                panel: pedidos, precios, catálogo, configuración y usuarios.
              </p>
            ) : (
              <p>
                <strong style={{ overflowWrap: "anywhere" }}>{pending.user.email}</strong> dejará de tener acceso al
                panel y quedará como cliente.
              </p>
            )}
            {actionError && (
              <div className="pn-alert bad" role="alert" style={{ marginTop: 10 }}>
                {actionError}
              </div>
            )}
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}
