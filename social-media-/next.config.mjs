/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [
      {
        source: '/groups',
        destination: '/communities',
        permanent: true,
      },
      {
        source: '/groups/:path*',
        destination: '/communities/:path*',
        permanent: true,
      },
    ];
  },
  async rewrites() {
    const drupal = (process.env.DRUPAL_INTERNAL_URL || 'http://127.0.0.1:8890').replace(/\/+$/, '');
    return [
      {
        source: '/drupal/:path*',
        destination: `${drupal}/:path*`,
      },
    ];
  },
};

export default nextConfig;
