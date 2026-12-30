'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Eye, EyeOff, UserPlus, ShieldCheck } from 'lucide-react';
import { C, G, S, P } from '../../lib/theme';
import { getApiUrl } from '../../lib/config';
import BrandLockup from '../../components/BrandLockup';
import { toast } from '../../lib/toast';
import { fetchCurrentSessionUser, resetCurrentSessionUserCache } from '../../lib/session';
import { PASSWORD_POLICY_SUMMARY, validatePasswordStrength } from '../../lib/passwordPolicy';
import { checkEmailUnique, isValidEmail, normalizeEmail } from '../../lib/userValidation';
import PasswordStrengthMeter from '../../components/PasswordStrengthMeter';
import { Spinner } from '../../components/PageLoader';

export default function SignupPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);
  const [emailError, setEmailError] = useState(null);
  const [checkingEmail, setCheckingEmail] = useState(false);

  const handleEmailBlur = async () => {
    const clean = normalizeEmail(email);
    if (!clean) {
      setEmailError(null);
      return;
    }
    if (!isValidEmail(clean)) {
      setEmailError('Please enter a valid email address.');
      return;
    }
    setCheckingEmail(true);
    try {
      const check = await checkEmailUnique(clean, { apiBase: getApiUrl() });
      setEmailError(check.unique ? null : check.error);
    } finally {
      setCheckingEmail(false);
    }
  };

  const usernameFromName = (name) =>
    String(name || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '.')
      .replace(/[^a-z0-9._-]/g, '');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage(null);

    const username = usernameFromName(fullName);
    if (username.length < 3) {
      setMessage({ type: 'error', text: 'Please provide your full name (min 3 letters).' });
      return;
    }
    if (!isValidEmail(email)) {
      setMessage({ type: 'error', text: 'Please enter a valid email address.' });
      return;
    }
    const cleanEmail = normalizeEmail(email);
    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      setMessage({ type: 'error', text: pwCheck.error });
      return;
    }
    if (password !== confirmPassword) {
      setMessage({ type: 'error', text: 'Passwords do not match.' });
      return;
    }

    setLoading(true);
    try {
      const apiUrl = getApiUrl();
      const emailCheck = await checkEmailUnique(cleanEmail, { apiBase: apiUrl });
      if (!emailCheck.unique) {
        const dupMsg = emailCheck.error || `An account with the email "${cleanEmail}" already exists.`;
        setEmailError(dupMsg);
        setMessage({ type: 'error', text: dupMsg });
        toast.error(dupMsg);
        setLoading(false);
        return;
      }

      const res = await fetch(`${apiUrl}/signup_proxy.php`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({
          name: username,
          email: cleanEmail,
          pass: password,
          display_name: fullName.trim(),
        }),
      });

      let data = null;
      try {
        data = await res.json();
      } catch (_) {}

      if (!res.ok) {
        const detail = data?.error || data?.message || `Server returned status ${res.status}`;
        throw new Error(detail);
      }

      const loginRes = await fetch(`${apiUrl}/login_proxy.php`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ name: username, pass: password }),
      });
      const loginData = await loginRes.json().catch(() => null);

      if (loginRes.ok && loginData?.current_user?.name) {
        resetCurrentSessionUserCache();
        await fetchCurrentSessionUser({ force: true }).catch(() => null);
        toast.success(`Welcome, ${loginData.current_user.name}! Your account is ready.`);
        setMessage({
          type: 'success',
          text: `Account created and signed in as ${loginData.current_user.name}. Redirecting to your hub...`,
        });
        router.push('/home');
        return;
      }

      toast.success('Account created! Sign in with your username or email.');
      setMessage({
        type: 'success',
        text: `Account created for ${fullName.trim()}. Your username is "${username}". Redirecting to sign in...`,
      });
      setTimeout(() => router.push(`/login?username=${encodeURIComponent(username)}`), 2500);
    } catch (err) {
      const msg = `Sign up failed: ${err.message}`;
      toast.error(msg);
      setMessage({ type: 'error', text: msg });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={styles.container}>
      <div style={styles.loginStack}>
        <div style={styles.logoAbove}>
          <BrandLockup showWordmark={false} />
        </div>
        <div style={styles.card}>
          <div style={styles.cardHeader}>
            <h1 style={styles.title}>Create Your Account</h1>
            <p style={styles.subtitle}>
              Register to join your workplace community as an Employee.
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

          <form onSubmit={handleSubmit} style={styles.form}>
            <div style={styles.inputGroup}>
              <label style={styles.label}>Full Name</label>
              <div style={{ position: 'relative' }}>
                <UserPlus size={17} style={styles.inputIcon} />
                <input
                  type="text"
                  required
                  placeholder="e.g. John Doe"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  style={{ ...styles.input, paddingLeft: 42 }}
                />
              </div>
              <span style={styles.hint}>Your username will be {usernameFromName(fullName) || 'your.name'}</span>
            </div>

            <div style={styles.inputGroup}>
              <label style={styles.label}>Email ID</label>
              <input
                type="email"
                required
                placeholder="e.g. john@example.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (emailError) setEmailError(null);
                }}
                onBlur={handleEmailBlur}
                style={{
                  ...styles.input,
                  borderColor: emailError ? '#dc2626' : undefined,
                }}
              />
              {checkingEmail && (
                <span style={styles.hint}>Checking email availability…</span>
              )}
              {emailError && (
                <span style={{ fontSize: '12px', color: '#dc2626', fontWeight: 600 }}>
                  {emailError}
                </span>
              )}
            </div>

            <div style={styles.inputGroup}>
              <label style={styles.label}>Password</label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  style={{ ...styles.input, paddingRight: 44 }}
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                  style={styles.eyeBtn}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              <PasswordStrengthMeter password={password} />
              <span style={styles.hint}>{PASSWORD_POLICY_SUMMARY}</span>
            </div>

            <div style={styles.inputGroup}>
              <label style={styles.label}>Confirm Password</label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showConfirm ? 'text' : 'password'}
                  required
                  placeholder="••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  style={{ ...styles.input, paddingRight: 44 }}
                />
                <button
                  type="button"
                  aria-label={showConfirm ? 'Hide password' : 'Show password'}
                  onClick={() => setShowConfirm((v) => !v)}
                  style={styles.eyeBtn}
                >
                  {showConfirm ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <div style={styles.roleNotice}>
              <ShieldCheck size={16} />
              <span>Assigned role: <strong>Employee</strong></span>
            </div>

            <button type="submit" disabled={loading || checkingEmail || Boolean(emailError)} style={{ ...styles.submitBtn, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', opacity: (loading || checkingEmail || emailError) ? 0.65 : 1, cursor: loading ? 'wait' : 'pointer' }}>
              {loading && <Spinner size={16} />}
              {loading ? 'Creating Account...' : 'Sign Up'}
            </button>

            <div style={styles.cardFooter}>
              <span style={{ color: C.muted, fontSize: '14px' }}>Already have an account? </span>
              <Link href="/login" style={styles.switchBtn}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>Sign In <ArrowRight size={14} /></span>
              </Link>
            </div>
          </form>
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
    color: C.text
  },
  loginStack: {
    width: '100%',
    maxWidth: '460px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '24px'
  },
  logoAbove: {
    width: '100%',
    maxWidth: '220px',
    display: 'flex',
    justifyContent: 'center',
    padding: '0 12px'
  },
  card: {
    ...P.card,
    width: '100%',
    maxWidth: '460px',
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
    lineHeight: '1.5'
  },
  alert: {
    padding: '12px 14px',
    borderRadius: '8px',
    fontSize: '13px',
    fontWeight: '500',
    marginBottom: '20px'
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px'
  },
  inputGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px'
  },
  label: {
    fontSize: '13px',
    fontWeight: '600',
    color: C.heading,
  },
  hint: {
    fontSize: '12px',
    color: C.muted,
    marginTop: '-2px'
  },
  inputIcon: {
    position: 'absolute',
    left: 14,
    top: '50%',
    transform: 'translateY(-50%)',
    color: C.muted,
    pointerEvents: 'none'
  },
  eyeBtn: {
    position: 'absolute',
    right: 12,
    top: '50%',
    transform: 'translateY(-50%)',
    border: 'none',
    background: 'none',
    cursor: 'pointer',
    color: C.muted,
    display: 'flex'
  },
  roleNotice: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '13px',
    color: C.muted,
    backgroundColor: C.primarySoft,
    borderRadius: '8px',
    padding: '10px 12px'
  },
  input: {
    ...P.input,
    width: '100%',
    padding: '12px 14px',
    color: C.text,
    fontSize: '14px',
    boxSizing: 'border-box',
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
    marginTop: '20px',
    textAlign: 'center',
    borderTop: `1px solid ${C.borderLight}`,
    paddingTop: '18px'
  },
  switchBtn: {
    background: 'none',
    border: 'none',
    color: C.primary,
    fontSize: '14px',
    fontWeight: '600',
    cursor: 'pointer',
    textDecoration: 'none',
  }
};
