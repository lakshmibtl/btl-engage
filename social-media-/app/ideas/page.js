'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function IdeasRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/innovation-ideas');
  }, [router]);
  return null;
}
