import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Voxly | دستیار صوتی فارسی",
    short_name: "Voxly",
    description: "یادداشت صوتی و دستیار هوشمند فارسی",
    start_url: "/",
    display: "standalone",
    background_color: "#f7f7ff",
    theme_color: "#f7f7ff",
    lang: "fa",
    dir: "rtl",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" }],
  };
}
