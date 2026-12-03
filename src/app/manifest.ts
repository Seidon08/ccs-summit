import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CCS-SUMMIT Campus Harbor",
    short_name: "Campus Harbor",
    start_url: "/",
    display: "standalone",
    background_color: "#f6f7f2",
    theme_color: "#152434",
    icons: [{ src: "/art/lighthouse.png", sizes: "96x96", type: "image/png" }],
  };
}
