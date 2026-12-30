'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { ArrowLeft, Mail, KeyRound, Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import { C, P } from '../../lib/theme';
import { getApiUrl } from '../../lib/config';
import BrandLockup from '../../components/BrandLockup';
import { toast } from '../../lib/toast';
import { PASSWORD_POLICY_SUMMARY, validatePasswordStrength } from '../../lib/passwordPolicy';
import { isValidEmail, normalizeEmail } from '../../lib/userValidation';
import PasswordStrengthMeter from '../../components/PasswordStrengthMeter';
import { Spinner } from '../../components/PageLoader';

export default function ForgotPasswordPage() {
  const [token, setToken] = useState('');
  const [tokenState, setTokenState] = useState('none'); // none | checking | valid | invalid
  const [tokenUser, setTokenUser] = useState('');
  const [resetDone, setResetDone] = useState(false);

  const [identifier, setIdentifier] = useState('');
  const [requestLoading, setRequestLoading] = useState(false);
  const [requestDone, setRequestDone] = useState(false);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);

  const [message, setMessage] = useState(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const urlToken = (params.get('token') || '').trim();
    if (!urlToken) return;

    setToken(urlToken);
    setTokenState('checking');
    (async () => {
      try {
        const res = await fetch(`${getApiUrl()}/forgot_password_proxy.php`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ action: 'verify', token: urlToken }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.valid) {
          setTokenUser(data.username || '');
          setTokenState('valid');
        } else {
          setTokenState('invalid');
          setMessage({
            type: 'error',
            text: data?.error || 'This reset link is invalid or has expired. Please request a new one.',
          });
        }
      } catch (_) {
        setTokenState('invalid');
        setMessage({ type: 'error', text: 'Could not verify reset link. Please try again.' });
      }
    })();
  }, []);

  const handleRequestReset = async (e) => {
    e.preventDefault();
    const cleanId = identifier.trim();
    if (!cleanId) {
      setMessage({ type: 'error', text: 'Please enter your registered username or email address.' });
      return;
    }
    if (cleanId.includes('@') && !isValidEmail(cleanId)) {
      const errMsg = 'Please enter a valid email address.';
      setMessage({ type: 'error', text: errMsg });
      toast.error(errMsg);
      return;
    }

    setRequestLoading(true);
    setMessage(null);
    try {
      const apiBase = getApiUrl();
      // Check active accounts in DB directly so invalid/wrong emails are blocked even before server proxy pull.
      try {
        const usersRes = await fetch(`${apiBase}/users_proxy.php`, { cache: 'no-store' });
        if (usersRes.ok) {
          const usersJson = await usersRes.json().catch(() => null);
          const list = Array.isArray(usersJson?.data) ? usersJson.data : [];
          if (list.length > 0) {
            const needle = normalizeEmail(cleanId);
            const matched = list.some((u) => {
              const a = u?.attributes || {};
              return (
                normalizeEmail(a.mail) === needle ||
                normalizeEmail(a.name) === needle ||
                normalizeEmail(a.username) === needle
              );
            });
            if (!matched) {
              throw new Error('No account found with that email address or username in the database.');
            }
          }
        }
      } catch (probeErr) {
        if (probeErr?.message?.includes('No account found')) {
          throw probeErr;
        }
      }

      const res = await fetch(`${apiBase}/forgot_password_proxy.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ action: 'request', identifier: cleanId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok === false) {
        if (res.status === 404 && !data?.error) {
          throw new Error('Password reset service (forgot_password_proxy.php) is not deployed on the backend server yet (HTTP 404).');
        }
        throw new Error(data?.error || `Could not process reset request (HTTP ${res.status})`);
      }
      setRequestDone(true);
      setMessage({
        type: 'success',
        text: data?.message || 'A password reset link valid for 15 minutes has been sent to your registered email address.',
      });
      toast.success('Password reset link sent');
    } catch (err) {
      const msg = err.message || 'Could not send reset link';
      setMessage({ type: 'error', text: msg });
      toast.error(msg);
    } finally {
      setRequestLoading(false);
    }
  };

  const handleCompleteReset = async (e) => {
    e.preventDefault();
    setMessage(null);

    if (newPassword !== confirmPassword) {
      setMessage({ type: 'error', text: 'Passwords do not match.' });
      return;
    }

    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.valid) {
      setMessage({ type: 'error', text: pwCheck.error });
      return;
    }

    setResetLoading(true);
    try {
      const res = await fetch(`${getApiUrl()}/forgot_password_proxy.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          action: 'reset',
          token,
          password: newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 404) {
          throw new Error('Password reset service (forgot_password_proxy.php) is not deployed on the backend server yet (HTTP 404).');
        }
        throw new Error(data?.error || `Could not reset password (HTTP ${res.status})`);
      }
      toast.success('Password updated successfully!');
      setResetDone(true);
      setNewPassword('');
      setConfirmPassword('');
      setMessage({
        type: 'success',
        text: 'Password updated successfully!',
      });
    } catch (err) {
      const msg = err.message || 'Could not reset password';
      setMessage({ type: 'error', text: msg });
      toast.error(msg);
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <div style={styles.container}>
      <div style={styles.stack}>
        <div style={styles.logoAbove}>
          <BrandLockup showWordmark={false} />
        </div>
        <div style={styles.card}>
          <div style={styles.cardHeader}>
            <h1 style={styles.title}>
              {token ? 'Set New Password' : 'Reset Password'}
            </h1>
            <p style={styles.subtitle}>
              {token
                ? tokenUser
                  ? `Create a strong new password for "${tokenUser}".`
                  : 'Create a strong new password for your account.'
                : 'Enter your username or registered email address to receive a 15-minute password reset link.'}
            </p>
          </div>

          {message && (
            <div
              style={{
                ...styles.alert,
                backgroundColor: message.type === 'success' ? '#ecfdf5' : '#fef2f2',
                color: message.type === 'success' ? '#065f46' : '#991b1b',
                border: `1px solid ${message.type === 'success' ? '#a7f3d0' : '#fecaca'}`,
              }}
            >
              {message.text}
            </div>
          )}

          {token && tokenState === 'checking' && (
            <div style={{ textAlign: 'center', padding: '18px 0', color: C.muted, fontSize: '14px' }}>
              Verifying your reset link...
            </div>
          )}

          {token && tokenState === 'valid' && !resetDone && (
            <form onSubmit={handleCompleteReset} style={styles.form}>
              <div style={styles.inputGroup}>
                <label style={styles.label}>New Password</label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    placeholder="Min 8 chars, upper, lower, number, symbol"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    style={{ ...styles.input, paddingRight: 44 }}
                  />
                  <button
                    type="button"
                    aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowNewPassword((v) => !v)}
                    style={styles.eyeBtn}
                  >
                    {showNewPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                <PasswordStrengthMeter password={newPassword} />
              </div>

              <div style={styles.inputGroup}>
                <label style={styles.label}>Confirm New Password</label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    placeholder="Re-enter new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    style={{
                      ...styles.input,
                      paddingRight: 44,
                      borderColor: confirmPassword && confirmPassword !== newPassword ? '#ef4444' : '',
                    }}
                  />
                  <button
                    type="button"
                    aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    style={styles.eyeBtn}
                  >
                    {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                {confirmPassword && confirmPassword !== newPassword && (
                  <span style={{ color: '#ef4444', fontSize: '12px' }}>Passwords do not match</span>
                )}
              </div>

              <div style={styles.policyNote}>
                <KeyRound size={14} style={{ flexShrink: 0 }} />
                <span>{PASSWORD_POLICY_SUMMARY}</span>
              </div>

              <button type="submit" disabled={resetLoading} style={{ ...styles.submitBtn, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', opacity: resetLoading ? 0.75 : 1, cursor: resetLoading ? 'wait' : 'pointer' }}>
                {resetLoading && <Spinner size={15} />}
                {resetLoading ? 'Updating Password...' : 'Update Password'}
              </button>
            </form>
          )}

          {token && resetDone && (
            <div style={{ textAlign: 'center', padding: '12px 0 6px', color: C.heading, fontSize: '14px', lineHeight: 1.6 }}>
              <CheckCircle2 size={36} color="#10b981" style={{ marginBottom: 10 }} />
              <div style={{ fontWeight: 700, color: '#065f46' }}>Password updated successfully!</div>
              <div style={{ fontSize: '13px', color: C.muted, marginTop: 6 }}>
                You can now close this page or sign in with your new password.
              </div>
            </div>
          )}

          {(!token || tokenState === 'invalid') && !requestDone && (
            <form onSubmit={handleRequestReset} style={styles.form}>
              <div style={styles.inputGroup}>
                <label style={styles.label}>Username or Email</label>
                <div style={{ position: 'relative' }}>
                  <Mail size={16} style={styles.inputIcon} />
                  <input
                    type="text"
                    required
                    placeholder="e.g. john.doe or john@company.com"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    style={{ ...styles.input, paddingLeft: 40 }}
                  />
                </div>
              </div>

              <button type="submit" disabled={requestLoading} style={{ ...styles.submitBtn, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', opacity: requestLoading ? 0.75 : 1, cursor: requestLoading ? 'wait' : 'pointer' }}>
                {requestLoading && <Spinner size={15} />}
                {requestLoading ? 'Sending Reset Link...' : 'Send Reset Link'}
              </button>

              <p style={{ margin: 0, fontSize: '12px', color: C.muted, textAlign: 'center', lineHeight: 1.5 }}>
                Reset links expire after <strong>15 minutes</strong>. If your workplace portal email is not configured or you don&apos;t receive the link, ask your Portal Administrator for a reset.
              </p>
            </form>
          )}

          {requestDone && !token && (
            <div style={{ textAlign: 'center', padding: '10px 0 6px', color: C.muted, fontSize: '13px', lineHeight: 1.6 }}>
              <CheckCircle2 size={32} color="#10b981" style={{ marginBottom: 10 }} />
              <div>Check your inbox for the reset link (valid for 15 minutes).</div>
              <button
                type="button"
                onClick={() => { setRequestDone(false); setMessage(null); }}
                style={{ ...styles.switchBtn, marginTop: 12 }}
              >
                Try another username or email
              </button>
            </div>
          )}

          {!token && (
            <div style={styles.cardFooter}>
              <Link href="/login" style={{ ...styles.switchBtn, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <ArrowLeft size={14} /> Back to Sign In
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const styles = {
  container: {
    minHeight: '100vh',
    backgroundColor: C.bg,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px',
    fontFamily: "var(--font-body), 'Inter', system-ui, sans-serif",
    color: C.text,
  },
  stack: {
    width: '100%',
    maxWidth: '440px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '24px',
  },
  logoAbove: {
    width: '100%',
    maxWidth: '220px',
    display: 'flex',
    justifyContent: 'center',
    padding: '0 12px',
  },
  card: {
    ...P.card,
    width: '100%',
    maxWidth: '440px',
    padding: '36px',
  },
  cardHeader: {
    marginBottom: '24px',
    textAlign: 'center',
  },
  title: {
    fontSize: '24px',
    fontWeight: '700',
    margin: '0 0 8px 0',
    color: C.heading,
  },
  subtitle: {
    fontSize: '14px',
    color: C.muted,
    margin: 0,
    lineHeight: '1.5',
  },
  alert: {
    padding: '12px 14px',
    borderRadius: '8px',
    fontSize: '13px',
    fontWeight: '500',
    marginBottom: '18px',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  },
  inputGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  label: {
    fontSize: '13px',
    fontWeight: '600',
    color: C.heading,
  },
  input: {
    ...P.input,
    width: '100%',
    padding: '12px 14px',
    color: C.text,
    fontSize: '14px',
    boxSizing: 'border-box',
  },
  inputIcon: {
    position: 'absolute',
    left: '14px',
    top: '50%',
    transform: 'translateY(-50%)',
    color: C.muted,
    pointerEvents: 'none',
  },
  eyeBtn: {
    position: 'absolute',
    right: '12px',
    top: '50%',
    transform: 'translateY(-50%)',
    border: 'none',
    background: 'none',
    cursor: 'pointer',
    color: C.muted,
    display: 'flex',
    padding: 0,
  },
  policyNote: {
    padding: '10px 12px',
    backgroundColor: '#f8fafc',
    border: `1px solid ${C.borderLight}`,
    borderRadius: '8px',
    fontSize: '11.5px',
    color: C.muted,
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    lineHeight: 1.4,
  },
  submitBtn: {
    ...P.btn,
    width: '100%',
    padding: '12px',
    fontSize: '15px',
    fontWeight: '600',
    marginTop: '4px',
  },
  cardFooter: {
    marginTop: '24px',
    textAlign: 'center',
    borderTop: `1px solid ${C.borderLight}`,
    paddingTop: '20px',
  },
  switchBtn: {
    background: 'none',
    border: 'none',
    color: C.primary,
    fontSize: '14px',
    fontWeight: '600',
    cursor: 'pointer',
    textDecoration: 'none',
  },
};

