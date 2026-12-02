import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Gatot Remote Console",
    short_name: "Gatot",
    description:
      "Konsol web pribadi untuk mengontrol dan memantau laptop Gatot dari HP atau browser.",
    start_url: "/",
    display: "standalone",
    background_color: "#070d12",
    theme_color: "#070d12",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
