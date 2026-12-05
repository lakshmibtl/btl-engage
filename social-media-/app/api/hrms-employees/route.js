import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const HRMS_EMPLOYEES_URL =
  process.env.HRMS_EMPLOYEES_URL ||
  'https://hrms.brihaspathi.in/api/locationtracking/employees';

function cleanText(value) {
  return String(value || '')
    .replace(/,+$/g, '')
    .trim()
    .replace(/\s+/g, ' ');
}

function cleanEmail(value) {
  const tokens = String(value || '')
    .split(/[,;\s]+/)
    .map((part) => part.replace(/^[<>"'`.,;:\s]+|[<>"'`.,;:\s]+$/g, '').trim())
    .filter(Boolean);
  const valid = tokens.find((token) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(token));
  return valid || tokens[0] || '';
}

function buildUsername(name, email, empId, usedUsernames) {
  const fromName = cleanText(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  const emailLocal = String(email || '')
    .split('@')[0]
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, '')
    .replace(/^\.+|\.+$/g, '');

  let base = fromName.length >= 3 ? fromName : emailLocal;
  if (base.length < 3) {
    base = empId != null ? `emp.${empId}` : `user.${Math.random().toString(36).slice(2, 6)}`;
  }
  base = base.slice(0, 50);

  let candidate = base;
  if (usedUsernames.has(candidate)) {
    const suffix = empId != null ? `.${empId}` : `.${usedUsernames.size + 1}`;
    candidate = `${base.slice(0, 60 - suffix.length)}${suffix}`;
  }
  while (usedUsernames.has(candidate)) {
    candidate = `${base.slice(0, 54)}.${Math.floor(Math.random() * 9000 + 1000)}`;
  }
  usedUsernames.add(candidate);
  return candidate;
}

/**
 * Fetch employees from Brihaspathi HRMS API for user creation & import.
 */
export async function GET() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(HRMS_EMPLOYEES_URL, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
    });

    if (!res.ok) {
      return NextResponse.json(
        { data: [], error: `HRMS request failed (${res.status})` },
        { status: 502, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const json = await res.json().catch(() => ({}));
    const raw = Array.isArray(json?.data) ? json.data : [];
    const usedUsernames = new Set();

    const employees = [];
    for (const emp of raw) {
      const name = cleanText(emp?.FirstName);
      const email = cleanEmail(emp?.CompanyEmail);
      const empId = emp?.EmpId ?? null;
      if (!name && !email) continue;

      const username = buildUsername(name, email, empId, usedUsernames);
      employees.push({
        empId,
        name: name || username,
        username,
        email,
        phone: cleanText(emp?.CompanyCellNo),
        department: cleanText(emp?.Department),
        designation: cleanText(emp?.Designation),
        branch: cleanText(emp?.Branch),
        hrmsRole: cleanText(emp?.Role) || 'Employee',
        dob: emp?.DOB || null,
        doj: emp?.DOJ || null,
      });
    }

    employees.sort((a, b) => a.name.localeCompare(b.name));

    return NextResponse.json(
      { data: employees, count: employees.length },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (e) {
    return NextResponse.json(
      { data: [], error: String(e?.message || e) },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  } finally {
    clearTimeout(timer);
  }
}

