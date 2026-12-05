import './globals.css';
import { Inter } from 'next/font/google';
import Toaster from '../components/Toaster';

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-body',
  display: 'swap',
});

export const metadata = {
  title: 'Brihaspathi',
  description: 'Brihaspathi workplace community',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

const bodyFont = "var(--font-body), 'Inter', system-ui, sans-serif";

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={inter.variable}>
      <body style={{ margin: 0, backgroundColor: '#F5F7FA', fontFamily: bodyFont }}>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
