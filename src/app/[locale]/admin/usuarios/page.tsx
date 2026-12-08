"use client";

// Usuarios con cuenta en la tienda, con el lenguaje del panel (Panel.dc.html).
import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { Search, Shield, User as UserIcon } from "lucide-react";
import { getUsersWithStats, getUserCountByRole } from "@/lib/supabase/user-management";
import type { UserWithStats, UserCountByRole } from "@/types/user-management";
import { PanelLoading, Pill } from "@/components/admin/panel/ui";
import { EmptyState, PanelHead, StatTile } from "@/components/admin/panel/kit";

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

  useEffect(() => {
    const loadData = async () => {
      setIsLoading(true);
      const [usersData, countsData] = await Promise.all([
        getUsersWithStats(),
        getUserCountByRole(),
      ]);
      setUsers(usersData);
      setUserCounts(countsData);
      setIsLoading(false);
    };

    loadData();
  }, []);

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
                    <button type="button" className="btn btn-line btn-sm">
                      {t('viewDetails')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
