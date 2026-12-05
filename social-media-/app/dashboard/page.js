'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { fetchCurrentSessionUser } from '../../lib/session';

export default function DashboardRedirect() {
  const router = useRouter();
  useEffect(() => {
    fetchCurrentSessionUser()
      .then((me) => {
        router.replace(me?.authenticated ? '/home' : '/login');
      })
      .catch(() => {
        router.replace('/login');
      });
  }, [router]);
  return null;
}
