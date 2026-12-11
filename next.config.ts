import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async redirects() {
    return [
      {
        source: "/book-demo",
        destination: "/contact",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;

