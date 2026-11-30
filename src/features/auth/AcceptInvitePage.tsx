import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, KeyRound, Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { authApi } from '@/src/services/apiClient';
import { BuildFlowLogo } from '@/src/components/brand/BuildFlowLogo';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Input, Label } from '@/src/components/ui/input';
import { Badge } from '@/src/components/ui/badge';

export function AcceptInvitePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token') ?? '';

  const [verifying, setVerifying] = useState(true);
  const [inviteInfo, setInviteInfo] = useState<{
    email: string;
    name: string;
    role: string;
    expiresAt: string;
  } | null>(null);
  const [verifyError, setVerifyError] = useState('');

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (!token) {
      setVerifyError('Missing invitation token.');
      setVerifying(false);
      return;
    }

    authApi
      .verifyInvitation(token)
      .then((res) => {
        setInviteInfo(res.invitation);
      })
      .catch((err: any) => {
        setVerifyError(err?.message || 'This invitation link is invalid or expired.');
      })
      .finally(() => {
        setVerifying(false);
      });
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');

    if (password !== confirmPassword) {
      setSubmitError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await authApi.acceptInvite({ token, password });
      setSuccessMsg(res.message || 'Account activated! Redirecting to sign in...');
      setTimeout(() => {
        navigate('/login', { replace: true });
      }, 2000);
    } catch (err: any) {
      setSubmitError(err?.message || 'Unable to set password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F0E8] bg-blueprint-grid text-[#252A27] flex items-center justify-center p-6">
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center">
          <BuildFlowLogo theme="light" showTagline />
        </div>

        <Card className="border-[#D8D1C5] shadow-sm">
          <CardHeader className="border-b border-[#E6E0D5] pb-4">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#C66A3D]" />
              <CardTitle className="text-lg">Complete Account Setup</CardTitle>
            </div>
            <CardDescription>
              Set your personal password to activate your BuildFlow workspace account.
            </CardDescription>
          </CardHeader>

          <CardContent className="pt-6">
            {verifying ? (
              <div className="py-8 flex items-center justify-center text-sm text-[#77766F]">
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                Verifying invitation...
              </div>
            ) : verifyError ? (
              <div className="space-y-4">
                <div className="rounded-[4px] border border-[#E8C5B2] bg-[#FDF6F2] p-3 text-xs font-medium text-[#9A3026] flex items-start gap-2">
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{verifyError}</span>
                </div>
                <Button variant="outline" className="w-full" onClick={() => navigate('/login')}>
                  Go to Sign In
                </Button>
              </div>
            ) : successMsg ? (
              <div className="rounded-[4px] border border-[#B7D7C5] bg-[#F2F9F5] p-4 text-xs font-medium text-[#2F6B4F] flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {inviteInfo && (
                  <div className="rounded-[4px] bg-[#FAF8F3] border border-[#E6E0D5] p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#252A27]">{inviteInfo.name}</span>
                      <Badge variant="amber">{inviteInfo.role}</Badge>
                    </div>
                    <p className="text-[#77766F]">{inviteInfo.email}</p>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="invite-password">New Password</Label>
                  <div className="relative">
                    <Input
                      id="invite-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      minLength={8}
                      placeholder="Min 8 chars, uppercase, lowercase & number"
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#77766F] p-1"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="invite-confirm">Confirm Password</Label>
                  <Input
                    id="invite-confirm"
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                    minLength={8}
                    placeholder="Re-enter password"
                  />
                </div>

                {submitError && (
                  <div className="rounded-[4px] border border-[#E8C5B2] bg-[#FDF6F2] p-3 text-xs font-medium text-[#9A3026] flex items-start gap-2">
                    <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{submitError}</span>
                  </div>
                )}

                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                      Activating Account...
                    </>
                  ) : (
                    'Activate Account & Set Password'
                  )}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
