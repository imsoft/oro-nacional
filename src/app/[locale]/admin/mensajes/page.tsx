"use client";

// Mensajes del formulario de contacto, con el lenguaje del panel
// (Panel.dc.html, sección Clientes: cifras que filtran, búsqueda y tabla).
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "@/i18n/routing";
import { useTranslations } from "next-intl";
import { useAuthStore } from "@/stores/auth-store";
import { Eye, Search, Trash2 } from "lucide-react";
import {
  getAllContactMessages,
  updateContactMessage,
  deleteContactMessage,
  getContactMessageStats,
} from "@/lib/supabase/contact";
import type { ContactMessage, MessageStatus, ContactMessageStats } from "@/types/contact";
import { PanelLoading, Pill, type PillTone } from "@/components/admin/panel/ui";
import { ConfirmDialog, EmptyState, Field, PanelDialog, PanelHead } from "@/components/admin/panel/kit";

const STATUS_TONE: Record<MessageStatus, PillTone> = {
  pending: "warn",
  read: "info",
  replied: "ok",
  archived: "mute",
};

const MessagesPage = () => {
  const router = useRouter();
  const t = useTranslations('admin.messages');
  const { isAuthenticated, isAdmin, hasCheckedSession } = useAuthStore();
  const [isLoading, setIsLoading] = useState(true);
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [stats, setStats] = useState<ContactMessageStats>({
    total: 0,
    pending: 0,
    read: 0,
    replied: 0,
    archived: 0,
  });
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<MessageStatus | "all">("all");
  const [selectedMessage, setSelectedMessage] = useState<ContactMessage | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [adminNotes, setAdminNotes] = useState("");
  // Mensaje que se va a eliminar (confirmación en un diálogo del panel)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  // Los setState van en el callback de la promesa, no de forma síncrona, para que el
  // efecto de sesión pueda llamarla (isLoading ya inicia en true)
  const fetchData = () =>
    Promise.all([getAllContactMessages(), getContactMessageStats()]).then(
      ([messagesData, statsData]) => {
        setMessages(messagesData);
        setStats(statsData);
        setIsLoading(false);
      }
    );

  // Recarga con indicador de carga (después de cambiar estado, notas o eliminar)
  const loadData = async () => {
    setIsLoading(true);
    await fetchData();
  };

  useEffect(() => {
    // Esperar a que termine la verificación de sesión antes de decidir
    if (!hasCheckedSession) return;

    if (!isAuthenticated || !isAdmin) {
      router.replace("/login");
    } else {
      fetchData();
    }
  }, [hasCheckedSession, isAuthenticated, isAdmin, router]);

  // Mensajes filtrados: se derivan en el render, sin estado extra
  const filteredMessages = useMemo(() => {
    let filtered = messages;

    if (statusFilter !== "all") {
      filtered = filtered.filter((msg) => msg.status === statusFilter);
    }

    if (searchTerm) {
      filtered = filtered.filter(
        (msg) =>
          msg.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
          msg.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
          msg.subject.toLowerCase().includes(searchTerm.toLowerCase()) ||
          msg.message.toLowerCase().includes(searchTerm.toLowerCase())
      );
    }

    return filtered;
  }, [messages, searchTerm, statusFilter]);

  const handleViewMessage = (message: ContactMessage) => {
    setSelectedMessage(message);
    setAdminNotes(message.admin_notes || "");
    setIsDialogOpen(true);

    // Mark as read if it's pending
    if (message.status === "pending") {
      handleStatusChange(message.id, "read");
    }
  };

  const handleStatusChange = async (id: string, newStatus: MessageStatus) => {
    const result = await updateContactMessage(id, { status: newStatus });
    if (result.success) {
      loadData();
      if (selectedMessage && selectedMessage.id === id) {
        setSelectedMessage({ ...selectedMessage, status: newStatus });
      }
    }
  };

  const handleSaveNotes = async () => {
    if (!selectedMessage) return;

    const result = await updateContactMessage(selectedMessage.id, {
      admin_notes: adminNotes,
    });

    if (result.success) {
      loadData();
      setSelectedMessage({ ...selectedMessage, admin_notes: adminNotes });
    }
  };

  // Se llama al confirmar en el diálogo (antes era window.confirm)
  const handleDelete = async (id: string) => {
    const result = await deleteContactMessage(id);
    if (result.success) {
      loadData();
      setIsDialogOpen(false);
    }
  };

  const statusLabel = (status: MessageStatus) =>
    status === "pending" ? t('pending') : status === "read" ? t('read') : status === "replied" ? t('replied') : t('archived');

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleString("es-MX", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  if (!hasCheckedSession || !isAuthenticated || !isAdmin) {
    return null;
  }

  if (isLoading) {
    return <PanelLoading text="Cargando mensajes…" />;
  }

  // Cifras que también filtran (como los prospectos)
  const tiles: { key: MessageStatus | "all"; label: string; value: number; color: string; bg: string }[] = [
    { key: "all", label: t('total'), value: stats.total, color: "#1B1515", bg: "#EFEDE8" },
    { key: "pending", label: t('pending'), value: stats.pending, color: "#7E6637", bg: "#F4EAC8" },
    { key: "read", label: t('read'), value: stats.read, color: "#4A433A", bg: "#E7E2D8" },
    { key: "replied", label: t('replied'), value: stats.replied, color: "#3F5A48", bg: "#E8EEE8" },
    { key: "archived", label: t('archived'), value: stats.archived, color: "#5E564B", bg: "#EFEDE8" },
  ];

  return (
    <div className="c-clientes pn-stack">
      <PanelHead title={t('title')} sub={t('subtitle')} />

      <div className="pn-tiles" role="group" aria-label={t('filterByStatus')}>
        {tiles.map((tile) => (
          <button
            key={tile.key}
            type="button"
            className="pn-ctile pn-ctile-sm"
            aria-pressed={statusFilter === tile.key}
            onClick={() => setStatusFilter(tile.key)}
            style={{ ["--tc" as string]: tile.color, background: statusFilter === tile.key ? tile.color : tile.bg }}
          >
            <b>{tile.value}</b>
            <span>{tile.label}</span>
          </button>
        ))}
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
        <span className="pn-muted" style={{ fontSize: 12.5 }}>
          {filteredMessages.length} {filteredMessages.length === 1 ? "mensaje" : "mensajes"}
        </span>
      </div>

      <div className="card pn-tablewrap">
        {filteredMessages.length === 0 ? (
          <EmptyState title={t('noMessagesFound')} />
        ) : (
          <table className="pn-table pn-cards">
            <thead>
              <tr>
                <th>{t('nameColumn')}</th>
                <th>{t('subjectColumn')}</th>
                <th>{t('emailColumn')}</th>
                <th>{t('dateColumn')}</th>
                <th>{t('statusColumn')}</th>
                <th className="num">{t('actionsColumn')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredMessages.map((message) => (
                <tr key={message.id}>
                  <td className="pn-cardtitle pn-strong">{message.name}</td>
                  <td data-label={t('subjectColumn')}>
                    <span className="pn-trunc" style={{ maxWidth: 280 }}>
                      {message.subject}
                    </span>
                  </td>
                  <td data-label={t('emailColumn')} style={{ fontSize: 12.5, overflowWrap: "anywhere" }}>
                    {message.email}
                  </td>
                  <td data-label={t('dateColumn')} className="pn-muted" style={{ fontSize: 12.5, whiteSpace: "nowrap" }}>
                    {formatDate(message.created_at)}
                  </td>
                  <td data-label={t('statusColumn')}>
                    <Pill tone={STATUS_TONE[message.status]}>{statusLabel(message.status)}</Pill>
                  </td>
                  <td className="pn-cardactions num">
                    <button
                      type="button"
                      className="btn btn-line btn-sm"
                      onClick={() => handleViewMessage(message)}
                      aria-label={`${t('messageDetails')}: ${message.name}`}
                    >
                      <Eye size={14} aria-hidden="true" />
                      Ver
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="pn-note">
        Mensajes enviados desde la página de Contacto. Al abrir uno pendiente se marca como leído.
      </p>

      {/* Detalle del mensaje */}
      <PanelDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        title={t('messageDetails')}
        description={selectedMessage ? formatDate(selectedMessage.created_at) : undefined}
        size="md"
        footer={
          selectedMessage && (
            <>
              <button
                type="button"
                className="btn btn-red"
                onClick={() => setPendingDelete(selectedMessage.id)}
                style={{ marginRight: "auto" }}
              >
                <Trash2 size={16} aria-hidden="true" />
                {t('delete')}
              </button>
              <button type="button" className="btn btn-line" onClick={() => setIsDialogOpen(false)}>
                {t('close')}
              </button>
            </>
          )
        }
      >
        {selectedMessage && (
          <div className="pn-stack" style={{ gap: 14 }}>
            <dl className="pn-kv">
              <dt>{t('nameLabel')}</dt>
              <dd>{selectedMessage.name}</dd>
              <dt>{t('emailLabel')}</dt>
              <dd>{selectedMessage.email}</dd>
              {selectedMessage.phone && (
                <>
                  <dt>{t('phoneLabel')}</dt>
                  <dd>{selectedMessage.phone}</dd>
                </>
              )}
              <dt>{t('subjectLabel')}</dt>
              <dd>{selectedMessage.subject}</dd>
            </dl>

            <div>
              <h3 className="pn-h3">{t('messageLabel')}</h3>
              <p className="pn-msgbody">{selectedMessage.message}</p>
            </div>

            <Field htmlFor="msg-status" label={t('statusLabel')}>
              <select
                id="msg-status"
                className="in"
                value={selectedMessage.status}
                onChange={(e) => handleStatusChange(selectedMessage.id, e.target.value as MessageStatus)}
              >
                <option value="pending">{t('pending')}</option>
                <option value="read">{t('read')}</option>
                <option value="replied">{t('replied')}</option>
                <option value="archived">{t('archived')}</option>
              </select>
            </Field>

            <Field htmlFor="msg-notes" label={t('internalNotes')}>
              <textarea
                id="msg-notes"
                className="in"
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder={t('internalNotesPlaceholder')}
                rows={4}
              />
            </Field>
            <div>
              <button type="button" className="btn btn-pri btn-sm" onClick={handleSaveNotes}>
                {t('saveNotes')}
              </button>
            </div>
          </div>
        )}
      </PanelDialog>

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title={t('delete')}
        confirmLabel={t('delete')}
        cancelLabel={t('close')}
        onConfirm={() => {
          const id = pendingDelete;
          setPendingDelete(null);
          if (id) handleDelete(id);
        }}
      >
        <p>{t('deleteConfirm')}</p>
      </ConfirmDialog>
    </div>
  );
};

export default MessagesPage;
