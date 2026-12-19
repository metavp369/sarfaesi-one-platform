'use client';

import { ApiError, createApiClient } from '@sarfaesi/api-client';
import { hasPermission } from '@sarfaesi/shared-types';
import { Button } from '@sarfaesi/ui';
import { indianMobile, otpCode } from '@sarfaesi/validation';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

// Tokens stay in memory for now. The production flow moves them into
// httpOnly cookies behind a route handler and adds MFA for admins (ARCH §12.1).
const api = createApiClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1',
});

export function SignInForm() {
  const router = useRouter();
  const [mobile, setMobile] = useState('');
  const [code, setCode] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (!challengeId) {
        const parsed = indianMobile.safeParse(mobile);
        if (!parsed.success) throw new Error(parsed.error.issues[0]?.message);
        const res = await api.auth.login({ mobile: parsed.data });
        setChallengeId(res.challengeId);
        if (res.devCode) setCode(res.devCode);
      } else {
        if (!otpCode.safeParse(code).success) throw new Error('OTP must be 6 digits');
        const res = await api.auth.verifyOtp({ challengeId, code, deviceName: 'admin-web' });
        if (!hasPermission(res.user.roles, 'admin:dashboard')) {
          await api.auth.logout();
          throw new Error('This account does not have administrator access.');
        }
        router.push('/');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
      <label className="text-sm font-medium" htmlFor="mobile">
        Mobile number
      </label>
      <input
        id="mobile"
        inputMode="tel"
        autoComplete="tel"
        value={mobile}
        onChange={(e) => setMobile(e.target.value)}
        disabled={!!challengeId}
        className="h-10 rounded-md border border-border px-3"
      />
      {challengeId && (
        <>
          <label className="text-sm font-medium" htmlFor="otp">
            One-time code
          </label>
          <input
            id="otp"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="h-10 rounded-md border border-border px-3 tracking-widest"
          />
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger-700">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy}>
        {challengeId ? 'Verify and sign in' : 'Send code'}
      </Button>
    </form>
  );
}
