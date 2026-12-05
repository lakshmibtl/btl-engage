'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { X, Search, RefreshCw, Check, UserPlus, Building2 } from 'lucide-react';
import { C, P } from '../lib/theme';
import { getApiUrl } from '../lib/config';
import { toast } from '../lib/toast';

/**
 * Modal to browse employees from Brihaspathi HRMS and create Engage users in bulk.
 */
export default function HrmsImportModal({
  open,
  onClose,
  existingUsers = [],
  onImported,
}) {
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  const [defaultPassword, setDefaultPassword] = useState('123456789');
  const [defaultRole, setDefaultRole] = useState('employee');
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, created: 0, skipped: 0, failed: 0 });
  const [failures, setFailures] = useState([]);

  const empKey = (emp) => `${emp.empId ?? ''}:${emp.username}:${emp.email}`.toLowerCase();

  const existingSet = useMemo(() => {
    const emails = new Set();
    const names = new Set();
    (existingUsers || []).forEach((u) => {
      const email = String(u.email || u.attributes?.mail || '').trim().toLowerCase();
      const name = String(u.name || u.attributes?.name || u.username || '').trim().toLowerCase();
      if (email) emails.add(email);
      if (name) names.add(name);
    });
    return { emails, names };
  }, [existingUsers]);

  const isAlreadyCreated = (emp) => {
    const email = String(emp.email || '').trim().toLowerCase();
    const username = String(emp.username || '').trim().toLowerCase();
    const name = String(emp.name || '').trim().toLowerCase();
    return (
      (email && existingSet.emails.has(email)) ||
      (username && existingSet.names.has(username)) ||
      (name && existingSet.names.has(name))
    );
  };

  async function loadEmployees() {
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch('/api/hrms-employees', { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || `HRMS returned HTTP ${res.status}`);
      }
      setEmployees(Array.isArray(json?.data) ? json.data : []);
    } catch (err) {
      setLoadError(err?.message || 'Could not load HRMS employees');
      setEmployees([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    setSelectedKeys(new Set());
    setProgress({ done: 0, total: 0, created: 0, skipped: 0, failed: 0 });
    setFailures([]);
    loadEmployees();
  }, [open]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter((e) =>
      [e.name, e.username, e.email, e.department, e.designation, e.branch, String(e.empId ?? '')]
        .some((v) => String(v || '').toLowerCase().includes(q))
    );
  }, [employees, search]);

  const missingFiltered = useMemo(
    () => filtered.filter((e) => !isAlreadyCreated(e)),
    [filtered, existingSet]
  );

  if (!open) return null;

  const toggleOne = (emp) => {
    if (importing || isAlreadyCreated(emp)) return;
    const key = empKey(emp);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectAllMissing = () => {
    if (importing) return;
    setSelectedKeys(new Set(missingFiltered.map(empKey)));
  };

  const clearSelection = () => {
    if (importing) return;
    setSelectedKeys(new Set());
  };

  const handleImportSelected = async () => {
    if (importing) return;
    if (!defaultPassword || defaultPassword.length < 6) {
      toast.error('Default password must be at least 6 characters.');
      return;
    }

    const chosen = employees.filter((e) => selectedKeys.has(empKey(e)) && !isAlreadyCreated(e));
    if (chosen.length === 0) {
      toast.error('Select at least one new HRMS employee to create.');
      return;
    }

    setImporting(true);
    setFailures([]);
    const apiUrl = getApiUrl();
    const createdUsers = [];
    const failDetails = [];
    let created = 0;
    let skipped = 0;
    let failed = 0;
    let done = 0;
    setProgress({ done: 0, total: chosen.length, created: 0, skipped: 0, failed: 0 });

    const sanitizeEmail = (rawEmail, fallbackUsername) => {
      const tokens = String(rawEmail || '')
        .split(/[,;\s]+/)
        .map((part) => part.replace(/^[<>"'`.,;:\s]+|[<>"'`.,;:\s]+$/g, '').trim())
        .filter(Boolean);
      const valid = tokens.find((token) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(token));
      return valid || `${fallbackUsername}@brihaspathi.com`;
    };

    const batchSize = 5;
    for (let i = 0; i < chosen.length; i += batchSize) {
      const batch = chosen.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (emp) => {
          try {
            const email = sanitizeEmail(emp.email, emp.username);
            const res = await fetch(`${apiUrl}/signup_proxy.php`, {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({
                name: emp.username,
                email,
                pass: defaultPassword,
                display_name: emp.name,
                role: defaultRole === 'administrator' ? 'administrator' : 'employee',
              }),
            });
            const json = await res.json().catch(() => ({}));
            if (res.ok && json?.success) {
              created += 1;
              createdUsers.push({ ...json, employee: emp });
            } else if (res.status === 409) {
              skipped += 1;
            } else {
              failed += 1;
              failDetails.push({
                name: emp.name,
                email,
                reason: json?.error || json?.message || `HTTP ${res.status}`,
              });
            }
          } catch (err) {
            failed += 1;
            failDetails.push({
              name: emp.name,
              email: emp.email || emp.username,
              reason: err?.message || 'Network error',
            });
          } finally {
            done += 1;
            setProgress({ done, total: chosen.length, created, skipped, failed });
          }
        })
      );
    }

    setImporting(false);
    setSelectedKeys(new Set());
    setFailures(failDetails);
    const firstReason = failDetails[0]?.reason ? ` (${failDetails[0].reason})` : '';
    if (created > 0) {
      toast.success(`Created ${created} user(s) from HRMS${skipped ? `, ${skipped} already existed` : ''}${failed ? `, ${failed} failed${firstReason}` : ''}.`);
      await onImported?.(createdUsers);
    } else if (skipped > 0 && failed === 0) {
      toast.info(`All ${skipped} selected user(s) already exist.`);
    } else {
      toast.error(`Could not create users (${failed} failed, ${skipped} skipped)${firstReason}.`);
    }
  };

  return (
    <div
      onClick={() => !importing && onClose?.()}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.5)',
        backdropFilter: 'blur(4px)',
        zIndex: 10000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: '#fff',
          borderRadius: '18px',
          border: `1px solid ${C.border}`,
          width: '100%',
          maxWidth: '720px',
          maxHeight: '88vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 24px 48px rgba(15, 23, 42, 0.2)',
        }}
      >
        <div
          style={{
            padding: '18px 22px',
            borderBottom: `1px solid ${C.border}`,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: C.heading, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Building2 size={18} color={C.primary} /> Create Users from HRMS API
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: '12px', color: C.muted }}>
              Live employees from hrms.brihaspathi.in ({employees.length} loaded)
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={loadEmployees}
              disabled={loading || importing}
              title="Refresh HRMS list"
              style={{
                border: `1px solid ${C.border}`,
                background: '#fff',
                borderRadius: '8px',
                padding: '7px 10px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                fontSize: '12px',
                fontWeight: 700,
                color: C.text,
              }}
            >
              <RefreshCw size={13} /> Refresh
            </button>
            <button
              type="button"
              onClick={() => !importing && onClose?.()}
              aria-label="Close"
              style={{
                border: 'none',
                background: '#f1f5f9',
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Search + Bulk options */}
        <div style={{ padding: '14px 22px', borderBottom: `1px solid ${C.border}`, background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 0 }}>
              <Search size={15} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: C.muted }} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search HRMS by name, email, department, EmpId..."
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '9px 12px 9px 36px',
                  borderRadius: '10px',
                  border: `1px solid ${C.border}`,
                  fontSize: '13px',
                  background: '#fff',
                  outline: 'none',
                }}
              />
            </div>
            <input
              type="text"
              value={defaultPassword}
              onChange={(e) => setDefaultPassword(e.target.value)}
              placeholder="Default password (min 6)"
              disabled={importing}
              style={{
                width: '165px',
                boxSizing: 'border-box',
                padding: '9px 12px',
                borderRadius: '10px',
                border: `1px solid ${C.border}`,
                fontSize: '13px',
                background: '#fff',
                outline: 'none',
              }}
            />
            <select
              value={defaultRole}
              onChange={(e) => setDefaultRole(e.target.value)}
              disabled={importing}
              style={{
                padding: '9px 12px',
                borderRadius: '10px',
                border: `1px solid ${C.border}`,
                fontSize: '13px',
                background: '#fff',
                cursor: 'pointer',
              }}
            >
              <option value="employee">Employee (User)</option>
              <option value="administrator">Administrator</option>
            </select>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', fontSize: '12px' }}>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <button
                type="button"
                onClick={selectAllMissing}
                disabled={importing || missingFiltered.length === 0}
                style={{
                  padding: '5px 10px',
                  borderRadius: '8px',
                  border: `1px solid ${C.border}`,
                  background: '#fff',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: C.primary,
                  cursor: 'pointer',
                }}
              >
                Select All New ({missingFiltered.length})
              </button>
              {selectedKeys.size > 0 && (
                <button
                  type="button"
                  onClick={clearSelection}
                  disabled={importing}
                  style={{
                    padding: '5px 10px',
                    borderRadius: '8px',
                    border: `1px solid ${C.border}`,
                    background: '#fff',
                    fontSize: '12px',
                    fontWeight: 600,
                    color: C.muted,
                    cursor: 'pointer',
                  }}
                >
                  Clear ({selectedKeys.size})
                </button>
              )}
            </div>
            <span style={{ color: C.muted, fontWeight: 600 }}>
              Showing {filtered.length} employee(s) · {selectedKeys.size} selected
            </span>
          </div>
        </div>

        {/* Employee List */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '12px 22px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {loading ? (
            <div style={{ padding: '32px', textAlign: 'center', color: C.muted, fontSize: '14px', fontWeight: 600 }}>
              Loading employees from HRMS…
            </div>
          ) : loadError ? (
            <div style={{ padding: '16px', borderRadius: '10px', background: '#fef2f2', color: '#b91c1c', fontSize: '13px', fontWeight: 600 }}>
              {loadError}
            </div>
          ) : filtered.length === 0 ? (
            <div style={{ padding: '32px', textAlign: 'center', color: C.muted, fontSize: '13px' }}>
              No matching HRMS employees found.
            </div>
          ) : (
            filtered.map((emp) => {
              const exists = isAlreadyCreated(emp);
              const key = empKey(emp);
              const checked = selectedKeys.has(key);
              return (
                <div
                  key={key}
                  onClick={() => toggleOne(emp)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    padding: '10px 12px',
                    borderRadius: '12px',
                    border: `1px solid ${checked ? C.primary : C.border}`,
                    background: exists ? '#f8fafc' : checked ? '#eff6ff' : '#fff',
                    opacity: exists ? 0.68 : 1,
                    cursor: exists || importing ? 'default' : 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <input
                      type="checkbox"
                      checked={checked || exists}
                      disabled={exists || importing}
                      onChange={() => toggleOne(emp)}
                      onClick={(e) => e.stopPropagation()}
                      style={{ width: '16px', height: '16px', accentColor: C.primary, flexShrink: 0 }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: C.heading, display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span>{emp.name}</span>
                        {emp.empId != null && (
                          <span style={{ fontSize: '11px', color: C.muted, fontWeight: 600 }}>#{emp.empId}</span>
                        )}
                      </div>
                      <div style={{ fontSize: '11px', color: C.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        @{emp.username} · {emp.email || 'no email'}
                        {emp.department ? ` · ${emp.department}` : ''}
                        {emp.designation ? ` (${emp.designation})` : ''}
                      </div>
                    </div>
                  </div>
                  {exists ? (
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#059669', background: '#d1fae5', padding: '4px 8px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                      <Check size={11} /> Exists
                    </span>
                  ) : (
                    <span style={{ fontSize: '11px', fontWeight: 700, color: C.primary, background: C.primarySoft, padding: '4px 8px', borderRadius: '6px', flexShrink: 0 }}>
                      {emp.hrmsRole}
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Failure summary if any */}
        {failures.length > 0 && (
          <div
            style={{
              padding: '10px 22px',
              background: '#fef2f2',
              borderTop: `1px solid #fecaca`,
              color: '#991b1b',
              fontSize: '12px',
              maxHeight: '110px',
              overflowY: 'auto',
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: '4px' }}>
              Failed records ({failures.length}):
            </div>
            {failures.slice(0, 10).map((f, idx) => (
              <div key={`${f.name}-${idx}`}>
                <strong>{f.name}</strong> ({f.email}): {f.reason}
              </div>
            ))}
            {failures.length > 10 && <div>…and {failures.length - 10} more</div>}
          </div>
        )}

        {/* Footer */}
        <div
          style={{
            padding: '14px 22px',
            borderTop: `1px solid ${C.border}`,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
            background: '#fff',
          }}
        >
          <div style={{ fontSize: '12px', color: C.muted, fontWeight: 600 }}>
            {progress.total > 0
              ? `Progress: ${progress.done}/${progress.total} (Created: ${progress.created}, Skipped: ${progress.skipped}, Failed: ${progress.failed})`
              : 'Select employees and click Create Selected Users'}
          </div>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button
              type="button"
              onClick={() => !importing && onClose?.()}
              disabled={importing}
              style={{
                padding: '9px 16px',
                borderRadius: '10px',
                border: `1px solid ${C.border}`,
                background: '#fff',
                color: C.text,
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleImportSelected}
              disabled={importing || selectedKeys.size === 0}
              style={{
                ...P.btn,
                padding: '9px 18px',
                fontSize: '13px',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                opacity: importing || selectedKeys.size === 0 ? 0.55 : 1,
                cursor: importing || selectedKeys.size === 0 ? 'not-allowed' : 'pointer',
              }}
            >
              <UserPlus size={14} />
              {importing
                ? `Creating ${progress.done}/${progress.total}…`
                : `Create Selected (${selectedKeys.size})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

