'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { C, G, S, P } from '../../lib/theme';
import { getApiUrl } from '../../lib/config';
import BrandLockup from '../../components/BrandLockup';
import { toast } from '../../lib/toast';
import { mapDrupalRolesToDisplay, resolveDrupalRoles } from '../../lib/authRole';
import { fetchCurrentSessionUser, resetCurrentSessionUserCache, seedCurrentSessionUser } from '../../lib/session';
import { Spinner } from '../../components/PageLoader';

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    router.prefetch('/home');
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const preset = params.get('username');
      if (preset) setUsername(preset);
    }
  }, [router]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMessage(null);

    const apiUrl = getApiUrl();

    const attemptLogin = async () => {
      return fetch(`${apiUrl}/login_proxy.php`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ name: username, pass: password }),
        credentials: 'include',
      });
    };

    try {
      let res = await attemptLogin();

      // Only clear session via logout_proxy (no /user/logout redirect) if Drupal reports 403 session conflict.
      if (res.status === 403) {
        await fetch(`${apiUrl}/logout_proxy.php`, {
          method: 'POST',
          credentials: 'include',
          headers: { Accept: 'application/json' },
        }).catch(() => {});
        resetCurrentSessionUserCache();
        res = await attemptLogin();
      }

      let data = await res.json().catch(() => null);

      if (res.ok) {
        // Verify that the browser actually stored the session cookie (old backend login_proxy
        // could emit Set-Cookie: SESS=deleted on first call when a stale cookie existed).
        let verifiedMe = await fetchCurrentSessionUser({ force: true }).catch(() => null);
        if (!verifiedMe?.authenticated) {
          res = await attemptLogin();
          if (res.ok) {
            data = await res.json().catch(() => data);
            verifiedMe = await fetchCurrentSessionUser({ force: true }).catch(() => null);
          }
        }
      }

      if (res.ok) {
        const cur = data?.current_user || {};
        const name = cur.display_name || cur.name || username;
        const uid = cur.uid;
        if (uid && Array.isArray(cur.roles) && cur.roles.length > 0 && cur.uuid) {
          seedCurrentSessionUser(cur);
        } else {
          const resolved = await resolveDrupalRoles({
            uid,
            name,
            rolesFromLogin: cur.roles || [],
          });
          resetCurrentSessionUserCache();
          seedCurrentSessionUser({
            ...cur,
            uid: resolved.uid || uid,
            uuid: resolved.uuid || cur.uuid || null,
            name: cur.name || name,
            roles: resolved.roles || [],
            role: mapDrupalRolesToDisplay(resolved.roles || [], name),
          });
        }
        toast.success(`Signed in as ${cur.name || username}`);
        setMessage({
          type: 'success',
          text: `Authenticated as ${cur.name || username}. Redirecting...`,
        });
        const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
        const nextPath = params?.get('next');
        if (nextPath && nextPath.startsWith('/') && !nextPath.startsWith('//')) {
          router.replace(nextPath);
        } else {
          router.replace('/home');
        }
      } else {
        let errorMsg = 'Login failed: invalid username or password.';
        if (res.status === 429 || data?.flood_blocked) {
          errorMsg = 'Too many failed login attempts. Please wait a few minutes or contact your administrator.';
        } else if (res.status === 403) {
          errorMsg = 'Session conflict after retry. Please clear site cookies for the API host and try again.';
        } else if (res.status >= 500) {
          errorMsg = data?.error || data?.message || 'Cannot reach the backend server (HTTP ' + res.status + '). Check your connection or backend URL.';
        } else if (data?.error) errorMsg = data.error;
        else if (data && data.message) errorMsg = data.message;
        else if (data && data.errors && data.errors[0]) {
          errorMsg = data.errors[0].detail || data.errors[0].title || errorMsg;
        }
        toast.error(errorMsg);
        setMessage({ type: 'error', text: errorMsg });
      }
    } catch (err) {
      const msg = 'Could not reach the server. Please check your connection and try again.';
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
          <h1 style={styles.title}>Welcome Back</h1>
          <p style={styles.subtitle}>Sign in to your workplace community portal</p>
        </div>

        {message && (
          <div style={{
            ...styles.alert,
            backgroundColor: message.type === 'success' ? '#ecfdf5' : '#fef2f2',
            color: message.type === 'success' ? '#065f46' : '#991b1b',
            border: `1px solid ${message.type === 'success' ? '#a7f3d0' : '#fecaca'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}>
            <span>{message.text}</span>
            {message.text.includes('Redirecting') && (
              <Link href="/home" style={{
                backgroundColor: '#059669',
                color: '#ffffff',
                padding: '6px 12px',
                borderRadius: '6px',
                textDecoration: 'none',
                fontSize: '12px',
                fontWeight: '700',
                marginLeft: '12px'
              }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>Open Hub <ArrowRight size={14} /></span>
              </Link>
            )}
          </div>
        )}

        <>
            <form onSubmit={handleSubmit} style={styles.form}>
              <div style={styles.inputGroup}>
                  <label style={styles.label}>Username or Email</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. admin or you@example.com"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    style={styles.input}
                  />
                </div>

              <div style={styles.inputGroup}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <label style={styles.label}>Password</label>
                  <Link href="/forgot-password" style={{ ...styles.switchBtn, fontSize: '12.5px' }}>
                    Forgot password?
                  </Link>
                </div>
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
                    style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'none', cursor: 'pointer', color: C.muted, display: 'flex' }}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <button type="submit" disabled={loading} style={{ ...styles.submitBtn, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', opacity: loading ? 0.75 : 1, cursor: loading ? 'wait' : 'pointer' }}>
                {loading && <Spinner size={16} />}
                {loading ? 'Authenticating...' : 'Sign In'}
              </button>
            </form>

            <div style={styles.cardFooter}>
              <span style={{ color: C.muted, fontSize: '14px' }}>New to the portal? </span>
              <Link href="/signup" style={styles.switchBtn}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>Create Account <ArrowRight size={14} /></span>
              </Link>
            </div>
        </>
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
    maxWidth: '440px',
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
    maxWidth: '440px',
    padding: '36px',
  },
  cardHeader: {
    marginBottom: '28px',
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
    gap: '18px'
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
    marginTop: '8px',
  },
  cardFooter: {
    marginTop: '24px',
    textAlign: 'center',
    borderTop: `1px solid ${C.borderLight}`,
    paddingTop: '20px'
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