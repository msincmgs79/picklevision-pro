/** @type {import('next').NextConfig} */
const noCache = [
  { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
  { key: "Service-Worker-Allowed", value: "/" },
];

const nextConfig = {
  async redirects() {
    // The staff area moved from /compete/club to the Director Desk.
    return [
      { source: "/compete/club", destination: "/admin", permanent: false },
      { source: "/compete/club/screens", destination: "/admin/screens", permanent: false },
      { source: "/compete/club/settings", destination: "/admin/settings", permanent: false },
    ];
  },
  async headers() {
    // Never let the browser HTTP-cache the service worker or manifest, so a new
    // deploy's SW is detected immediately (otherwise a phone can serve a
    // months-old sw.js and never update). The SW itself version-caches assets.
    return [
      { source: "/sw.js", headers: noCache },
      { source: "/manifest.webmanifest", headers: noCache },
    ];
  },
};

module.exports = nextConfig;
