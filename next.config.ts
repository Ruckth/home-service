import type { NextConfig } from "next";

const remotePatterns: NonNullable<NextConfig["images"]>["remotePatterns"] = [
  {
    protocol: "https",
    hostname: "images.unsplash.com",
  },
  {
    protocol: "https",
    hostname: "uploadthing.com",
  },
  {
    protocol: "https",
    hostname: "utfs.io",
  },
  {
    protocol: "https",
    hostname: "*.ufs.sh",
  },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  images: {
    remotePatterns,
  },
};

export default nextConfig;
