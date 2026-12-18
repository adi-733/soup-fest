import type { NextConfig } from "next";

const config: NextConfig = {
  async headers() {
    return [{
      source: "/:path((?!_next/).*)",
      headers: [
        { key: "Cache-Control", value: "no-store" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Content-Type-Options", value: "nosniff" },
      ],
    }];
  },
};

export default config;
