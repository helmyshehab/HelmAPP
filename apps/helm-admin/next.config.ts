import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@helm/api-client-ts"],
  experimental: {
    serverActions: {
      // Booking documents can be 10 MiB. Allow room for multipart metadata.
      bodySizeLimit: "11mb",
    },
  },
  // A lockfile above this repo would otherwise be chosen as the workspace root.
  outputFileTracingRoot: path.resolve(process.cwd(), "../.."),
};

export default nextConfig;
