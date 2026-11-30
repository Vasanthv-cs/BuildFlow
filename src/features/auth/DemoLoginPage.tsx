import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Eye,
  EyeOff,
  HardHat,
  HelpCircle,
  Home,
  Info,
  KeyRound,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  UserCheck,
} from 'lucide-react';
import { useAuth, isDemoAuthEnabled } from '@/src/context/AuthContext';
import {
  ROLE_DEFAULT_HOME,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
} from '@/src/config/permissions';
import { BuildFlowLogo } from '@/src/components/brand/BuildFlowLogo';
import { LOGIN_STUDIO_IMAGE } from '@/src/data/projectVisuals';
import { Button } from '@/src/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/src/components/ui/card';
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
import { authApi } from '@/src/services/apiClient';
import type { AppRole } from '@/src/types';

const ROLE_ICONS: Record<AppRole, React.ComponentType<{ className?: string }>> = {
  owner: ShieldCheck,
  supervisor: UserCheck,
  worker: HardHat,
  client: Home,
};

export function DemoLoginPage() {
  const { currentUser, authLoading, demoUsers, loginAsDemoUser, loginWithCredentials } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const fromPath = (location.state as { from?: string } | null)?.from;

  const [username, setUsername] = useState('');

  useEffect(() => {
    if (!authLoading && currentUser) {
      const target =
        fromPath && fromPath !== '/login'
          ? fromPath
          : ROLE_DEFAULT_HOME[currentUser.role];
      navigate(target, { replace: true });
    }
  }, [authLoading, currentUser, fromPath, navigate]);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Forgot password dialog state
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotResponse, setForgotResponse] = useState<{ message: string; procedure?: string } | null>(null);

  const handleSelectDemoUser = (userId: string) => {
    const user = loginAsDemoUser(userId);
    if (!user) return;
    navigate(ROLE_DEFAULT_HOME[user.role], { replace: true });
  };

  const handleCredentialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);
    try {
      const result = await loginWithCredentials(username, password, rememberMe);
      if (!result.ok || !result.user) {
        setError(result.error ?? 'Invalid credentials or unable to sign in.');
        return;
      }
      const target =
        fromPath && fromPath !== '/login'
          ? fromPath
          : ROLE_DEFAULT_HOME[result.user.role];
      navigate(target, { replace: true });
    } catch (err: any) {
      setError(err?.message || 'An unexpected error occurred during login.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotEmail.trim()) return;
    setForgotLoading(true);
    try {
      const res = await authApi.forgotPassword({ email: forgotEmail.trim() });
      setForgotResponse({
        message: res.message,
        procedure: res.procedure,
      });
    } catch (err: any) {
      setForgotResponse({
        message: err?.message || 'Unable to submit password reset request.',
      });
    } finally {
      setForgotLoading(false);
    }
  };

  const openForgotPassword = () => {
    setForgotEmail(username.includes('@') ? username : '');
    setForgotResponse(null);
    setForgotOpen(true);
  };

  return (
    <div className="min-h-screen bg-[#F4F0E8] text-[#252A27] flex flex-col lg:flex-row">
      {/* Left: Architectural Fieldwork Brand Showcase Panel */}
      <aside className="relative hidden lg:flex lg:w-[44%] xl:w-[42%] flex-col justify-between bg-[#252A27] bg-blueprint-grid-dark text-[#F4F0E8] p-10 xl:p-12 border-r border-[#363C38]">
        <div>
          <BuildFlowLogo theme="dark" showTagline />
          <div className="mt-10 max-w-md">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#C66A3D]">
              Fieldwork Edition · Menon Civil &amp; Homes
            </p>
            <h1 className="mt-3 text-[32px] xl:text-[36px] font-semibold tracking-[-0.03em] leading-[1.12] text-[#F4F0E8]">
              Precision site operations from foundation to handover.
            </h1>
            <p className="mt-4 text-sm text-[#C6C2B8] leading-relaxed">
              One structured workspace connecting residential project budgets, daily muster rolls, weekly wage settlements, material stock, and transparent homeowner progress reports.
            </p>
          </div>
        </div>

        {/* Framed Architectural Drafting Studio Photograph */}
        <div className="my-8 overflow-hidden rounded-[6px] border border-[#3E4540] bg-[#1D211F]">
          <div className="aspect-[16/10] w-full overflow-hidden">
            <img
              src={LOGIN_STUDIO_IMAGE.src}
              alt={LOGIN_STUDIO_IMAGE.alt}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="flex items-center justify-between border-t border-[#363C38] px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#A7A49B]">
            <span>Bengaluru · Pune · Hyderabad</span>
            <span className="text-[#E8C5B2]">Residential Turnkey OS</span>
          </div>
        </div>

        {/* Architectural Spec Footer */}
        <div className="grid grid-cols-3 gap-4 border-t border-[#363C38] pt-5">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#8E8C83]">
              Role Isolation
            </p>
            <p className="mt-1 text-xs font-medium text-[#F4F0E8]">
              4 Scoped Portals
            </p>
          </div>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#8E8C83]">
              Payroll Engine
            </p>
            <p className="mt-1 text-xs font-medium text-[#F4F0E8]">
              Shift-Weighted INR
            </p>
          </div>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#8E8C83]">
              Client Dossiers
            </p>
            <p className="mt-1 text-xs font-medium text-[#F4F0E8]">
              Approved Only
            </p>
          </div>
        </div>
      </aside>

      {/* Right: Credential Sign-In + Role Quick Selector */}
      <main className="flex-1 bg-blueprint-grid px-5 py-8 sm:px-8 lg:px-12 xl:px-16 flex items-center justify-center">
        <div className="w-full max-w-2xl space-y-6">
          {/* Mobile Brand Header */}
          <div className="flex items-center justify-between border-b border-[#D8D1C5] pb-4 lg:hidden">
            <BuildFlowLogo theme="light" showTagline />
            <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#77766F]">
              Fieldwork Edition
            </span>
          </div>

          {/* Credential Sign-in Card */}
          <Card className="border-[#D8D1C5] shadow-sm">
            <CardHeader className="pb-4 border-b border-[#E6E0D5]">
              <div className="flex items-center justify-between">
                <p className="arch-label">Workspace Authentication</p>
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#2F6B4F]">
                  <span className="h-2 w-2 rounded-full bg-[#2F6B4F]" />
                  <span>PostgreSQL Connected</span>
                </div>
              </div>
              <CardTitle className="text-xl mt-1">
                Access your BuildFlow workspace
              </CardTitle>
              <CardDescription>
                Sign in with your email or username. Sessions use secure HTTP-only cookies.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-6">
              <form onSubmit={handleCredentialSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="login-username">Username or Email</Label>
                  <Input
                    id="login-username"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. vasanthvvt@gmail.com"
                    autoComplete="username"
                    disabled={isSubmitting}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="login-password">Password</Label>
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="text-xs text-[#77766F] hover:text-[#252A27] flex items-center gap-1 focus:outline-none"
                      tabIndex={-1}
                    >
                      {showPassword ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          <span>Hide</span>
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" />
                          <span>Show</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="relative">
                    <Input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      autoComplete="current-password"
                      disabled={isSubmitting}
                      required
                      className="pr-10"
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#77766F] hover:text-[#252A27] p-1 focus:outline-none"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      id="login-remember-me"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      disabled={isSubmitting}
                      className="h-4 w-4 rounded border-[#D8D1C5] text-[#C66A3D] focus:ring-[#C66A3D] accent-[#C66A3D] cursor-pointer"
                    />
                    <span className="text-xs text-[#57564F] font-medium">
                      Remember me for 30 days
                    </span>
                  </label>

                  <button
                    type="button"
                    onClick={openForgotPassword}
                    className="text-xs font-medium text-[#C66A3D] hover:text-[#A75429] hover:underline text-left sm:text-right"
                  >
                    Forgot password?
                  </button>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-[4px] border border-[#E8C5B2] bg-[#FDF6F2] p-3 text-xs font-medium text-[#9A3026] flex items-start gap-2"
                  >
                    <ShieldAlert className="h-4 w-4 text-[#9A3026] shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <Button
                  type="submit"
                  className="w-full mt-2 h-10 text-sm font-semibold"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin mr-2" />
                      <span>Authenticating...</span>
                    </>
                  ) : (
                    <>
                      <span>Sign In to Workspace</span>
                      <ArrowRight className="h-4 w-4 ml-2" />
                    </>
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Forgot Password Dialog */}
          <Dialog open={forgotOpen} onOpenChange={setForgotOpen}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-[4px] bg-[#FAF8F3] border border-[#D8D1C5] text-[#C66A3D]">
                    <KeyRound className="h-4 w-4" />
                  </div>
                  <DialogTitle>Reset Password</DialogTitle>
                </div>
                <DialogDescription className="mt-1">
                  Request password reset guidance or view the secure local administrator procedure.
                </DialogDescription>
              </DialogHeader>

              <div className="p-6 space-y-4">
                <form onSubmit={handleForgotPasswordSubmit} className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="forgot-email">Account Email</Label>
                    <Input
                      id="forgot-email"
                      type="email"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="e.g. vasanthvvt@gmail.com"
                      required
                      disabled={forgotLoading}
                    />
                  </div>

                  <Button
                    type="submit"
                    variant="default"
                    className="w-full"
                    disabled={forgotLoading || !forgotEmail.trim()}
                  >
                    {forgotLoading ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                        <span>Submitting...</span>
                      </>
                    ) : (
                      <span>Request Password Reset</span>
                    )}
                  </Button>
                </form>

                {forgotResponse && (
                  <div className="rounded-[4px] border border-[#D8D1C5] bg-[#FAF8F3] p-3 text-xs space-y-2">
                    <div className="flex items-center gap-1.5 font-medium text-[#252A27]">
                      <Info className="h-3.5 w-3.5 text-[#2F6B4F]" />
                      <span>{forgotResponse.message}</span>
                    </div>
                    {forgotResponse.procedure && (
                      <p className="text-[#57564F]">{forgotResponse.procedure}</p>
                    )}
                  </div>
                )}

                {/* Secure Local Owner Reset Info Box */}
                <div className="rounded-[4px] border border-[#D8D1C5] bg-[#1D211F] p-4 text-[#F4F0E8] text-xs space-y-2.5">
                  <div className="flex items-center gap-2 text-[#E8C5B2] font-mono text-[11px] uppercase tracking-wider">
                    <Terminal className="h-3.5 w-3.5" />
                    <span>Owner CLI Password Reset</span>
                  </div>
                  <p className="text-[#C6C2B8] text-[11.5px] leading-relaxed">
                    To securely rotate the primary owner password without transmitting credentials over the network, execute the local script:
                  </p>
                  <pre className="p-2 rounded bg-[#141716] border border-[#363C38] font-mono text-[11px] text-[#F4F0E8] overflow-x-auto select-all">
{`$env:OWNER_PASSWORD="YourNewPassword"
npm run create:owner -- --update`}
                  </pre>
                </div>
              </div>

              <DialogFooter>
                <Button
                  variant="outline"
                  onClick={() => setForgotOpen(false)}
                >
                  Close
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* 4-Role Quick Demo Selector (Only available when explicit development demo mode is enabled) */}
          {isDemoAuthEnabled() && (
            <section aria-label="Role demo selector" className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <p className="arch-label">Role Workspaces</p>
                  <h2 className="mt-0.5 text-base font-semibold text-[#252A27]">
                    Quick Demo Account Selector
                  </h2>
                </div>
                <span className="font-mono text-[11px] text-[#77766F]">
                  4 roles configured
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {demoUsers.map((user) => {
                  const Icon = ROLE_ICONS[user.role];
                  return (
                    <Card
                      key={user.id}
                      className="flex flex-col justify-between p-4 transition-colors hover:border-[#C66A3D]"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex h-9 w-9 items-center justify-center rounded-[4px] border border-[#D8D1C5] bg-[#FAF8F3] text-[#252A27]">
                            <Icon className="h-4 w-4" />
                          </div>
                          <Badge
                            variant={
                              user.role === 'owner'
                                ? 'blue'
                                : user.role === 'supervisor'
                                ? 'amber'
                                : user.role === 'worker'
                                ? 'green'
                                : 'neutral'
                            }
                          >
                            {ROLE_LABELS[user.role]}
                          </Badge>
                        </div>

                        <p className="mt-3 text-sm font-semibold text-[#252A27]">
                          {user.fullName}
                        </p>
                        <p className="text-xs text-[#77766F]">{user.title}</p>
                        <p className="mt-2 text-xs text-[#57564F] leading-relaxed">
                          {ROLE_DESCRIPTIONS[user.role]}
                        </p>
                      </div>

                      <div className="mt-4 pt-3 border-t border-[#E6E0D5] flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-[#77766F]">
                          @{user.username}
                        </span>
                        <Button
                          size="sm"
                          variant={user.role === 'owner' ? 'default' : 'outline'}
                          onClick={() => handleSelectDemoUser(user.id)}
                        >
                          <span>Enter</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </section>
          )}

          {/* System Security Notice */}
          <div className="rounded-[4px] border border-[#D8D1C5] bg-[#FAF8F3] px-4 py-3 text-xs text-[#57564F] flex items-start gap-2.5">
            <ShieldCheck className="h-4 w-4 text-[#2F6B4F] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong className="text-[#252A27]">Enterprise Security Architecture:</strong>{' '}
              BuildFlow is connected to Supabase PostgreSQL with Row Level Security (RLS) on all tables, HTTP-only secure cookie tokens, and strict role-based access control across owner, admin, supervisor, worker, and client portals.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
