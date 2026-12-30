'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { FullPageLoader } from '../components/PageLoader';

export default function RootRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/login');
  }, [router]);

  return <FullPageLoader label="Loading Brihaspathi Engage…" />;
}
