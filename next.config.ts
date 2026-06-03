import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  compress: false,
  turbopack: {
    root: path.resolve("."),
  },
};

export default nextConfig;
