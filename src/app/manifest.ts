import type { MetadataRoute } from "next";

// what phones use when you add Colosseum to your home screen: the name under the icon,
// the icons, and opening full screen like an app instead of in a browser tab
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Colosseum",
    short_name: "Colosseum",
    description: "Make calls about your friends. Get proven right.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#73000A",
    theme_color: "#73000A",
    icons: [
      { src: "/brand/colosseum-logo/app-icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/colosseum-logo/app-icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // android crops these into a circle or squircle. the arena sits well inside, so the same image works
      { src: "/brand/colosseum-logo/app-icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
