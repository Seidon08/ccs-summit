import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CCS-SUMMIT",
    short_name: "CCS-SUMMIT",
    description: "CCS-SUMMIT Hackathon web and mobile application.",
    start_url: "/",
    display: "standalone",
    background_color: "#f7f6f2",
    theme_color: "#111315",
    icons: [
      {
        src: "/favicon.ico",
        sizes: "any",
        type: "image/x-icon",
      },
    ],
  };
}
