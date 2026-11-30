import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  History,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  XCircle,
} from 'lucide-react';
import { auditLogsApi, usersApi } from '@/src/services/apiClient';
import { useBuildFlow } from '@/src/context/BuildFlowContext';
import { PageHeader } from '@/src/components/layout/PageContainer';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Input, Label } from '@/src/components/ui/input';
import { Badge } from '@/src/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/src/components/ui/tabs';

interface ManagedUser {
  id: string;
  email: string;
  name: string;
  role: 'owner' | 'admin' | 'supervisor' | 'worker' | 'client';
  isActive: boolean;
  phone: string | null;
  createdAt: string;
  activeSessions: number;
  pendingInvitation: { id: string; expiresAt: string; createdAt: string } | null;
  assignedProjects: Array<{ projectId: string; projectName: string; status: string }>;
  workerProfile?: { id: string; name: string; role: string; dailyWage: string | null } | null;
  clientProfile?: { id: string; name: string; phone: string | null } | null;
}

export function UserManagementPage() {
  const { projects } = useBuildFlow();
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [invitations, setInvitations] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Create/Invite dialog state
  const [inviteOpen, setInviteOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formRole, setFormRole] = useState<'supervisor' | 'worker' | 'client'>('supervisor');
  const [formProjectIds, setFormProjectIds] = useState<string[]>([]);
  const [formTradeRole, setFormTradeRole] = useState('');
  const [formDailyWage, setFormDailyWage] = useState('');
  const [formClientAddress, setFormClientAddress] = useState('');
  const [formClientGst, setFormClientGst] = useState('');

  // Generated invite link modal
  const [inviteLinkModal, setInviteLinkModal] = useState<{
    email: string;
    role: string;
    url: string;
    expiresAt: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  // Edit user dialog
  const [editingUser, setEditingUser] = useState<ManagedUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRole, setEditRole] = useState<'supervisor' | 'worker' | 'client'>('supervisor');
  const [editProjectIds, setEditProjectIds] = useState<string[]>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [uRes, iRes, aRes] = await Promise.all([
        usersApi.list(),
        usersApi.listInvitations(),
        auditLogsApi.list({ limit: 100 }),
      ]);
      setUsers(uRes.users ?? []);
      setInvitations(iRes.invitations ?? []);
      setAuditLogs(aRes.logs ?? []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load user management data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const toggleProject = (id: string, list: string[], setter: (v: string[]) => void) => {
    setter(list.includes(id) ? list.filter((p) => p !== id) : [...list, id]);
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const res = await usersApi.invite({
        name: formName.trim(),
        email: formEmail.trim(),
        phone: formPhone.trim() || undefined,
        role: formRole,
        projectIds: formProjectIds,
        workerDetails:
          formRole === 'worker' || formRole === 'supervisor'
            ? {
                tradeRole: formTradeRole.trim() || undefined,
                dailyWage: formDailyWage.trim() || undefined,
              }
            : undefined,
        clientDetails:
          formRole === 'client'
            ? {
                address: formClientAddress.trim() || undefined,
                gstNumber: formClientGst.trim() || undefined,
              }
            : undefined,
      });

      const fullUrl = `${window.location.origin}${res.invitation.invitePath}`;
      setInviteOpen(false);
      setFormName('');
      setFormEmail('');
      setFormPhone('');
      setFormProjectIds([]);
      setFormTradeRole('');
      setFormDailyWage('');
      setFormClientAddress('');
      setFormClientGst('');

      setInviteLinkModal({
        email: res.user.email,
        role: res.user.role,
        url: fullUrl,
        expiresAt: res.invitation.expiresAt,
      });
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to invite user');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditDialog = (user: ManagedUser) => {
    if (user.role === 'owner' || user.role === 'admin') return;
    setEditingUser(user);
    setEditName(user.name);
    setEditPhone(user.phone ?? '');
    setEditRole(user.role);
    setEditProjectIds(user.assignedProjects.map((p) => p.projectId));
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSubmitting(true);
    setError('');
    try {
      await usersApi.update(editingUser.id, {
        name: editName.trim(),
        phone: editPhone.trim() || null,
        role: editRole,
        projectIds: editProjectIds,
      });
      setEditingUser(null);
      setNotice(`Updated account details for ${editName.trim()}.`);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update user');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (user: ManagedUser) => {
    setError('');
    setNotice('');
    try {
      await usersApi.setStatus(user.id, !user.isActive);
      setNotice(
        !user.isActive
          ? `Activated ${user.email}.`
          : `Deactivated ${user.email} and revoked all active sessions.`
      );
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to change account status');
    }
  };

  const handleRevokeSessions = async (user: ManagedUser) => {
    setError('');
    setNotice('');
    try {
      const res = await usersApi.revokeSessions(user.id);
      setNotice(`Revoked ${res.sessionsRevoked} active session(s) for ${user.email}.`);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to revoke sessions');
    }
  };

  const handleResetAccess = async (user: ManagedUser) => {
    setError('');
    setNotice('');
    try {
      const res = await usersApi.resetAccess(user.id);
      setInviteLinkModal({
        email: user.email,
        role: user.role,
        url: `${window.location.origin}${res.invitation.invitePath}`,
        expiresAt: res.invitation.expiresAt,
      });
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to reset access');
    }
  };

  const handleRevokeInvitation = async (invId: string) => {
    setError('');
    try {
      await usersApi.revokeInvitation(invId);
      setNotice('Invitation revoked.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to revoke invitation');
    }
  };

  const copyLink = async () => {
    if (!inviteLinkModal) return;
    await navigator.clipboard.writeText(inviteLinkModal.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Owner Access Control"
        title="User Management & Invitations"
        description="Create and manage Supervisor, Worker, and Client accounts with single-use invitation links, project assignments, and session revocation."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button size="sm" onClick={() => setInviteOpen(true)}>
              <UserPlus className="h-4 w-4 mr-1.5" />
              Create User
            </Button>
          </div>
        }
      />

      {error && (
        <div className="rounded-[4px] border border-[#E8C5B2] bg-[#FDF6F2] p-3 text-xs font-medium text-[#9A3026] flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="rounded-[4px] border border-[#B7D7C5] bg-[#F2F9F5] p-3 text-xs font-medium text-[#2F6B4F] flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <Tabs defaultValue="users">
        <TabsList>
          <TabsTrigger value="users">
            <Users className="h-3.5 w-3.5 mr-1.5" />
            Accounts ({users.length})
          </TabsTrigger>
          <TabsTrigger value="invitations">
            <Mail className="h-3.5 w-3.5 mr-1.5" />
            Invitations ({invitations.length})
          </TabsTrigger>
          <TabsTrigger value="audit">
            <History className="h-3.5 w-3.5 mr-1.5" />
            Audit Logs ({auditLogs.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Workspace Accounts</CardTitle>
              <CardDescription>
                Public registration is disabled. Only the Owner can invite Supervisors, Workers, and Clients.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="py-10 flex items-center justify-center text-sm text-[#77766F]">
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  Loading accounts...
                </div>
              ) : users.length === 0 ? (
                <p className="py-8 text-center text-sm text-[#77766F]">No accounts found.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E6E0D5] text-[#77766F] font-mono uppercase">
                        <th className="py-2.5 pr-4">User</th>
                        <th className="py-2.5 pr-4">Role</th>
                        <th className="py-2.5 pr-4">Status</th>
                        <th className="py-2.5 pr-4">Assigned Projects</th>
                        <th className="py-2.5 pr-4">Sessions</th>
                        <th className="py-2.5 pr-4">Created</th>
                        <th className="py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE6]">
                      {users.map((u) => (
                        <tr key={u.id} className="hover:bg-[#FAF8F3]">
                          <td className="py-3 pr-4">
                            <p className="font-semibold text-[#252A27]">{u.name}</p>
                            <p className="text-[#77766F]">{u.email}</p>
                            {u.phone && <p className="text-[#8E8C83] font-mono">{u.phone}</p>}
                          </td>
                          <td className="py-3 pr-4">
                            <Badge
                              variant={
                                u.role === 'owner'
                                  ? 'blue'
                                  : u.role === 'supervisor'
                                  ? 'amber'
                                  : u.role === 'worker'
                                  ? 'green'
                                  : 'neutral'
                              }
                            >
                              {u.role}
                            </Badge>
                          </td>
                          <td className="py-3 pr-4">
                            {u.isActive ? (
                              <Badge variant="green">Active</Badge>
                            ) : u.pendingInvitation ? (
                              <Badge variant="amber">Pending Setup</Badge>
                            ) : (
                              <Badge variant="neutral">Deactivated</Badge>
                            )}
                          </td>
                          <td className="py-3 pr-4 max-w-[220px]">
                            {u.role === 'owner' || u.role === 'admin' ? (
                              <span className="text-[#77766F] italic">All workspace projects</span>
                            ) : u.assignedProjects.length === 0 ? (
                              <span className="text-[#8E8C83]">None assigned</span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {u.assignedProjects.map((p) => (
                                  <span
                                    key={p.projectId}
                                    className="px-1.5 py-0.5 rounded bg-[#EFECE6] text-[#252A27] text-[11px]"
                                  >
                                    {p.projectName}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="py-3 pr-4 font-mono">{u.activeSessions}</td>
                          <td className="py-3 pr-4 font-mono text-[#77766F]">
                            {new Date(u.createdAt).toLocaleDateString()}
                          </td>
                          <td className="py-3 text-right">
                            {u.role === 'owner' || u.role === 'admin' ? (
                              <span className="text-[11px] text-[#8E8C83] font-mono">Protected Owner</span>
                            ) : (
                              <div className="flex items-center justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openEditDialog(u)}
                                  title="Edit details & projects"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => void handleResetAccess(u)}
                                  title="Reset access & generate new invite link"
                                >
                                  <KeyRound className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => void handleRevokeSessions(u)}
                                  title="Revoke active sessions"
                                >
                                  <Lock className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant={u.isActive ? 'outline' : 'default'}
                                  onClick={() => void handleToggleStatus(u)}
                                  title={u.isActive ? 'Deactivate user' : 'Activate user'}
                                >
                                  {u.isActive ? (
                                    <UserX className="h-3.5 w-3.5 text-[#9A3026]" />
                                  ) : (
                                    <UserCheck className="h-3.5 w-3.5" />
                                  )}
                                </Button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="invitations" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Single-Use Invitations</CardTitle>
              <CardDescription>
                Tokens are stored exclusively as SHA-256 hashes and expire automatically after 72 hours.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {invitations.length === 0 ? (
                <p className="py-8 text-center text-sm text-[#77766F]">No invitations issued yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E6E0D5] text-[#77766F] font-mono uppercase">
                        <th className="py-2 pr-4">Recipient</th>
                        <th className="py-2 pr-4">Role</th>
                        <th className="py-2 pr-4">State</th>
                        <th className="py-2 pr-4">Expires</th>
                        <th className="py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE6]">
                      {invitations.map((inv) => {
                        const expired = new Date(inv.expiresAt) <= new Date();
                        const state = inv.acceptedAt
                          ? 'Accepted'
                          : inv.revokedAt
                          ? 'Revoked'
                          : expired
                          ? 'Expired'
                          : 'Pending';
                        return (
                          <tr key={inv.id}>
                            <td className="py-2.5 pr-4">
                              <span className="font-medium text-[#252A27]">{inv.user?.name}</span>{' '}
                              <span className="text-[#77766F]">({inv.email})</span>
                            </td>
                            <td className="py-2.5 pr-4">
                              <Badge variant="neutral">{inv.role}</Badge>
                            </td>
                            <td className="py-2.5 pr-4">
                              <Badge
                                variant={
                                  state === 'Accepted'
                                    ? 'green'
                                    : state === 'Pending'
                                    ? 'amber'
                                    : 'neutral'
                                }
                              >
                                {state}
                              </Badge>
                            </td>
                            <td className="py-2.5 pr-4 font-mono text-[#77766F]">
                              {new Date(inv.expiresAt).toLocaleString()}
                            </td>
                            <td className="py-2.5 text-right">
                              {state === 'Pending' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => void handleRevokeInvitation(inv.id)}
                                >
                                  <XCircle className="h-3.5 w-3.5 mr-1 text-[#9A3026]" />
                                  Revoke
                                </Button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="audit" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Persistent Security &amp; Activity Audit Logs</CardTitle>
              <CardDescription>
                Immutable record of authentication, user lifecycle, payroll, expense, and document actions.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {auditLogs.length === 0 ? (
                <p className="py-8 text-center text-sm text-[#77766F]">No audit events recorded yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E6E0D5] text-[#77766F] font-mono uppercase">
                        <th className="py-2 pr-4">Timestamp</th>
                        <th className="py-2 pr-4">Actor</th>
                        <th className="py-2 pr-4">Action</th>
                        <th className="py-2 pr-4">Target</th>
                        <th className="py-2 pr-4">IP</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE6]">
                      {auditLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="py-2 pr-4 font-mono text-[#77766F]">
                            {new Date(log.createdAt).toLocaleString()}
                          </td>
                          <td className="py-2 pr-4">
                            {log.actorEmail || 'System'}{' '}
                            {log.actorRole && (
                              <span className="text-[10px] font-mono text-[#77766F]">({log.actorRole})</span>
                            )}
                          </td>
                          <td className="py-2 pr-4 font-mono font-medium text-[#252A27]">{log.action}</td>
                          <td className="py-2 pr-4 text-[#57564F]">
                            {log.targetType}
                            {log.targetId ? `:${log.targetId.slice(-6)}` : ''}
                          </td>
                          <td className="py-2 pr-4 font-mono text-[#77766F]">{log.ipAddress || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Create / Invite User Dialog */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create &amp; Invite User</DialogTitle>
            <DialogDescription>
              Create a Supervisor, Worker, or Client account. A single-use password setup link will be generated.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleInviteSubmit} className="space-y-4 p-6 pt-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="invite-name">Full Name</Label>
                <Input
                  id="invite-name"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  required
                  placeholder="e.g. Karthik Nair"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invite-phone">Mobile Number</Label>
                <Input
                  id="invite-phone"
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  placeholder="e.g. +91 98765 43210"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="invite-email">Email Address</Label>
                <Input
                  id="invite-email"
                  type="email"
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  required
                  placeholder="user@company.com"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invite-role">Role</Label>
                <select
                  id="invite-role"
                  value={formRole}
                  onChange={(e) => setFormRole(e.target.value as 'supervisor' | 'worker' | 'client')}
                  className="w-full h-9 rounded-[4px] border border-[#D8D1C5] bg-white px-3 text-sm text-[#252A27]"
                >
                  <option value="supervisor">Supervisor</option>
                  <option value="worker">Worker</option>
                  <option value="client">Client</option>
                </select>
              </div>
            </div>

            {(formRole === 'worker' || formRole === 'supervisor') && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-[4px] bg-[#FAF8F3] border border-[#E6E0D5]">
                <div className="space-y-1.5">
                  <Label htmlFor="invite-trade">Trade / Designation</Label>
                  <Input
                    id="invite-trade"
                    value={formTradeRole}
                    onChange={(e) => setFormTradeRole(e.target.value)}
                    placeholder={formRole === 'supervisor' ? 'Site Supervisor' : 'Mason / Electrician'}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="invite-wage">Daily Wage (INR)</Label>
                  <Input
                    id="invite-wage"
                    type="number"
                    min="0"
                    value={formDailyWage}
                    onChange={(e) => setFormDailyWage(e.target.value)}
                    placeholder="e.g. 800"
                  />
                </div>
              </div>
            )}

            {formRole === 'client' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-[4px] bg-[#FAF8F3] border border-[#E6E0D5]">
                <div className="space-y-1.5">
                  <Label htmlFor="invite-address">Client Address</Label>
                  <Input
                    id="invite-address"
                    value={formClientAddress}
                    onChange={(e) => setFormClientAddress(e.target.value)}
                    placeholder="City / Address"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="invite-gst">GST Number (Optional)</Label>
                  <Input
                    id="invite-gst"
                    value={formClientGst}
                    onChange={(e) => setFormClientGst(e.target.value)}
                    placeholder="29ABCDE1234F1Z5"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Assign Projects</Label>
              {projects.length === 0 ? (
                <p className="text-xs text-[#77766F] italic">
                  No projects created yet. You can assign projects later after creating them.
                </p>
              ) : (
                <div className="max-h-36 overflow-y-auto border border-[#D8D1C5] rounded-[4px] p-2 space-y-1.5 bg-white">
                  {projects.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formProjectIds.includes(p.id)}
                        onChange={() => toggleProject(p.id, formProjectIds, setFormProjectIds)}
                      />
                      <span>{p.name}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                    Creating...
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4 mr-1.5" />
                    Create &amp; Generate Invite Link
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit User Dialog */}
      <Dialog open={!!editingUser} onOpenChange={(open) => !open && setEditingUser(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit User Account</DialogTitle>
            <DialogDescription>{editingUser?.email}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEditSubmit} className="space-y-4 p-6 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-name">Full Name</Label>
              <Input id="edit-name" value={editName} onChange={(e) => setEditName(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-phone">Phone</Label>
              <Input id="edit-phone" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-role">Role</Label>
              <select
                id="edit-role"
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as 'supervisor' | 'worker' | 'client')}
                className="w-full h-9 rounded-[4px] border border-[#D8D1C5] bg-white px-3 text-sm"
              >
                <option value="supervisor">Supervisor</option>
                <option value="worker">Worker</option>
                <option value="client">Client</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Assigned Projects</Label>
              {projects.length === 0 ? (
                <p className="text-xs text-[#77766F] italic">No projects available.</p>
              ) : (
                <div className="max-h-36 overflow-y-auto border border-[#D8D1C5] rounded-[4px] p-2 space-y-1.5 bg-white">
                  {projects.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editProjectIds.includes(p.id)}
                        onChange={() => toggleProject(p.id, editProjectIds, setEditProjectIds)}
                      />
                      <span>{p.name}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditingUser(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Single-Use Invitation Link Display Modal */}
      <Dialog open={!!inviteLinkModal} onOpenChange={(open) => !open && setInviteLinkModal(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-[#C66A3D]" />
              <DialogTitle>Single-Use Setup Link Ready</DialogTitle>
            </div>
            <DialogDescription>
              Share this private link directly with <strong>{inviteLinkModal?.email}</strong> ({inviteLinkModal?.role}).
              It expires on {inviteLinkModal ? new Date(inviteLinkModal.expiresAt).toLocaleString() : ''} and can only be used once.
            </DialogDescription>
          </DialogHeader>
          <div className="p-6 pt-2 space-y-3">
            <div className="p-3 rounded-[4px] bg-[#FAF8F3] border border-[#D8D1C5] font-mono text-xs break-all select-all">
              {inviteLinkModal?.url}
            </div>
            <Button type="button" className="w-full" onClick={() => void copyLink()}>
              {copied ? (
                <>
                  <Check className="h-4 w-4 mr-1.5" />
                  Copied to Clipboard
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 mr-1.5" />
                  Copy Invitation Link
                </>
              )}
            </Button>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInviteLinkModal(null)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
