import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CCS-SUMMIT Campus Watch",
    short_name: "CCS-SUMMIT",
    description: "Mobile-first campus facility reporting system for CCS-SUMMIT.",
    start_url: "/",
    display: "standalone",
    background_color: "#10182B",
    theme_color: "#10182B",
    icons: [
      {
        src: "/favicon.ico",
        sizes: "any",
        type: "image/x-icon",
      },
    ],
  };
}
