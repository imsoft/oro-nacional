"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "@/i18n/routing";
import { useTranslations } from "next-intl";
import { useAuthStore } from "@/stores/auth-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Mail,
  Search,
  Loader2,
  Eye,
  Trash2,
  CheckCircle,
  Clock,
  MessageSquare,
  Archive,
} from "lucide-react";
import {
  getAllContactMessages,
  updateContactMessage,
  deleteContactMessage,
  getContactMessageStats,
} from "@/lib/supabase/contact";
import type { ContactMessage, MessageStatus, ContactMessageStats } from "@/types/contact";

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

  const handleDelete = async (id: string) => {
    if (!confirm(t('deleteConfirm'))) return;

    const result = await deleteContactMessage(id);
    if (result.success) {
      loadData();
      setIsDialogOpen(false);
    }
  };

  const getStatusBadge = (status: MessageStatus) => {
    const variants: Record<MessageStatus, { color: string; icon: React.ReactElement }> = {
      pending: {
        color: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400",
        icon: <Clock className="h-3 w-3" />,
      },
      read: {
        color: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400",
        icon: <Eye className="h-3 w-3" />,
      },
      replied: {
        color: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400",
        icon: <CheckCircle className="h-3 w-3" />,
      },
      archived: {
        color: "bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-400",
        icon: <Archive className="h-3 w-3" />,
      },
    };

    const variant = variants[status];
    return (
      <Badge className={`${variant.color} flex items-center gap-1`}>
        {variant.icon}
        {status === "pending" && t('pending')}
        {status === "read" && t('read')}
        {status === "replied" && t('replied')}
        {status === "archived" && t('archived')}
      </Badge>
    );
  };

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
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="h-12 w-12 animate-spin text-[#D4AF37]" />
      </div>
    );
  }

  return (
    <div className="container mx-auto py-10">
      <div className="mb-8">
        <h1 className="text-3xl font-semibold text-foreground">{t('title')}</h1>
        <p className="text-muted-foreground mt-2">
          {t('subtitle')}
        </p>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4 mb-8">
        <div className="bg-card p-4 rounded-lg shadow">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t('total')}</p>
              <p className="text-2xl font-semibold">{stats.total}</p>
            </div>
            <Mail className="h-8 w-8 text-muted-foreground" />
          </div>
        </div>

        <div className="bg-card p-4 rounded-lg shadow">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t('pending')}</p>
              <p className="text-2xl font-semibold text-yellow-600">{stats.pending}</p>
            </div>
            <Clock className="h-8 w-8 text-yellow-600" />
          </div>
        </div>

        <div className="bg-card p-4 rounded-lg shadow">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t('read')}</p>
              <p className="text-2xl font-semibold text-blue-600">{stats.read}</p>
            </div>
            <Eye className="h-8 w-8 text-blue-600" />
          </div>
        </div>

        <div className="bg-card p-4 rounded-lg shadow">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t('replied')}</p>
              <p className="text-2xl font-semibold text-green-600">{stats.replied}</p>
            </div>
            <CheckCircle className="h-8 w-8 text-green-600" />
          </div>
        </div>

        <div className="bg-card p-4 rounded-lg shadow">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t('archived')}</p>
              <p className="text-2xl font-semibold text-gray-600">{stats.archived}</p>
            </div>
            <Archive className="h-8 w-8 text-gray-600" />
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-4 mb-6">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder={t('searchPlaceholder')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-10"
          />
        </div>

        <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as MessageStatus | "all")}>
          <SelectTrigger className="w-full sm:w-56">
            <SelectValue placeholder={t('filterByStatus')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('allStatuses')}</SelectItem>
            <SelectItem value="pending">{t('pending')}</SelectItem>
            <SelectItem value="read">{t('read')}</SelectItem>
            <SelectItem value="replied">{t('replied')}</SelectItem>
            <SelectItem value="archived">{t('archived')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Messages Table */}
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('dateColumn')}</TableHead>
              <TableHead>{t('nameColumn')}</TableHead>
              <TableHead>{t('emailColumn')}</TableHead>
              <TableHead>{t('subjectColumn')}</TableHead>
              <TableHead>{t('statusColumn')}</TableHead>
              <TableHead className="text-right">{t('actionsColumn')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredMessages.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                  <MessageSquare className="h-12 w-12 mx-auto mb-2 opacity-50" />
                  {t('noMessagesFound')}
                </TableCell>
              </TableRow>
            ) : (
              filteredMessages.map((message) => (
                <TableRow key={message.id}>
                  <TableCell className="text-sm text-muted-foreground">
                    {formatDate(message.created_at)}
                  </TableCell>
                  <TableCell className="font-medium">{message.name}</TableCell>
                  <TableCell>{message.email}</TableCell>
                  <TableCell>{message.subject}</TableCell>
                  <TableCell>{getStatusBadge(message.status)}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleViewMessage(message)}
                    >
                      <Eye className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Message Detail Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('messageDetails')}</DialogTitle>
            <DialogDescription>
              {selectedMessage && formatDate(selectedMessage.created_at)}
            </DialogDescription>
          </DialogHeader>

          {selectedMessage && (
            <div className="space-y-6">
              {/* Contact Info */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-sm font-semibold">{t('nameLabel')}</Label>
                  <p className="text-sm">{selectedMessage.name}</p>
                </div>
                <div>
                  <Label className="text-sm font-semibold">{t('emailLabel')}</Label>
                  <p className="text-sm">{selectedMessage.email}</p>
                </div>
                {selectedMessage.phone && (
                  <div>
                    <Label className="text-sm font-semibold">{t('phoneLabel')}</Label>
                    <p className="text-sm">{selectedMessage.phone}</p>
                  </div>
                )}
                <div>
                  <Label className="text-sm font-semibold">{t('subjectLabel')}</Label>
                  <p className="text-sm">{selectedMessage.subject}</p>
                </div>
              </div>

              {/* Message */}
              <div>
                <Label className="text-sm font-semibold">{t('messageLabel')}</Label>
                <div className="mt-2 p-4 bg-muted rounded-lg">
                  <p className="text-sm whitespace-pre-wrap">{selectedMessage.message}</p>
                </div>
              </div>

              {/* Status */}
              <div>
                <Label className="text-sm font-semibold mb-2 block">{t('statusLabel')}</Label>
                <Select
                  value={selectedMessage.status}
                  onValueChange={(value) =>
                    handleStatusChange(selectedMessage.id, value as MessageStatus)
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pending">{t('pending')}</SelectItem>
                    <SelectItem value="read">{t('read')}</SelectItem>
                    <SelectItem value="replied">{t('replied')}</SelectItem>
                    <SelectItem value="archived">{t('archived')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Admin Notes */}
              <div>
                <Label className="text-sm font-semibold mb-2 block">{t('internalNotes')}</Label>
                <Textarea
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  placeholder={t('internalNotesPlaceholder')}
                  rows={4}
                />
                <Button
                  onClick={handleSaveNotes}
                  className="mt-2 bg-[#D4AF37] hover:bg-[#B8941E] text-[#1a1a1a]"
                  size="sm"
                >
                  {t('saveNotes')}
                </Button>
              </div>

              {/* Actions */}
              <div className="flex justify-between pt-4 border-t">
                <Button
                  variant="destructive"
                  onClick={() => handleDelete(selectedMessage.id)}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t('delete')}
                </Button>
                <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
                  {t('close')}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default MessagesPage;
