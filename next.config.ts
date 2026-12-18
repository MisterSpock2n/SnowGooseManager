import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 2.3.0: Checklists moved under Maintenance. Keep old links and bookmarks working.
  async redirects() {
    return [
      { source: "/checklists", destination: "/maintenance/checklists", permanent: true },
      { source: "/checklists/:path*", destination: "/maintenance/checklists/:path*", permanent: true },
    ];
  },
};

export default nextConfig;
