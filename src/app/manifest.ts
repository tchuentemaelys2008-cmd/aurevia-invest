import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Aurevia Invest",
    short_name: "Aurevia",
    description:
      "Plateforme d'investissement africaine — achetez un pass, générez des revenus quotidiens en FCFA et retirez via Mobile Money.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#04070f",
    theme_color: "#04070f",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  };
}
