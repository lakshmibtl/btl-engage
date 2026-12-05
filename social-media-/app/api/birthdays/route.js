import { NextResponse } from 'next/server';

export const revalidate = 3600;

const HRMS_EMPLOYEES_URL =
  process.env.HRMS_EMPLOYEES_URL ||
  'https://hrms.brihaspathi.in/api/locationtracking/employees';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function cleanText(value) {
  return String(value || '')
    .replace(/,+$/g, '')
    .trim()
    .replace(/\s+/g, ' ');
}

function formatDay(day) {
  return String(day).padStart(2, '0');
}

/**
 * Upcoming birthdays this calendar month (today or later) from HRMS.
 * Returns slim rows only (no email/phone).
 */
export async function GET() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch(HRMS_EMPLOYEES_URL, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      next: { revalidate: 3600 },
    });

    if (!res.ok) {
      return NextResponse.json(
        { data: [], error: `HRMS request failed (${res.status})` },
        {
          status: 500,
          headers: { 'Cache-Control': 'no-store' },
        }
      );
    }

    const json = await res.json().catch(() => ({}));
    const employees = Array.isArray(json?.data) ? json.data : [];

    // Asia/Kolkata calendar month + day
    const nowParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const currentMonth = Number(nowParts.find((p) => p.type === 'month')?.value || 0);
    const currentDay = Number(nowParts.find((p) => p.type === 'day')?.value || 0);

    const birthdays = [];
    for (const emp of employees) {
      const dobRaw = emp?.DOB;
      if (!dobRaw) continue;
      const dob = new Date(dobRaw);
      if (Number.isNaN(dob.getTime())) continue;

      // Use UTC month/day from ISO DOB (dates are midnight local stored as UTC)
      const month = dob.getUTCMonth() + 1;
      const day = dob.getUTCDate();
      // Upcoming only: this month, today or later
      if (month !== currentMonth || day < currentDay || day < 1 || day > 31) continue;

      const name = cleanText(emp.FirstName);
      if (!name) continue;

      birthdays.push({
        id: emp.EmpId ?? `${name}-${month}-${day}`,
        name,
        role: cleanText(emp.Designation) || cleanText(emp.Department) || 'Employee',
        date: `${MONTH_SHORT[month - 1]} ${formatDay(day)}`,
        day,
      });
    }

    birthdays.sort((a, b) => a.day - b.day || a.name.localeCompare(b.name));

    return NextResponse.json(
      { data: birthdays, month: currentMonth, day: currentDay, count: birthdays.length },
      {
        status: 200,
        headers: {
          'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
        },
      }
    );
  } catch (e) {
    return NextResponse.json(
      { data: [], error: String(e?.message || e) },
      {
        status: 500,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  } finally {
    clearTimeout(timer);
  }
}
