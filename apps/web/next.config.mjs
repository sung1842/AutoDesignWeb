/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: { tsconfigPath: "tsconfig.next.json" },
  poweredByHeader: false,
  // fonts-node는 import.meta.url로 py 스크립트를 찾는다 → 번들하지 않고 런타임 require(ASM-133)
  serverExternalPackages: ["@tastefit/assets"],
  // 08장 8.9.4·06장: 공유 페이지 noindex(/p는 라우트 핸들러가 직접 붙인다)
  async headers() {
    return [
      { source: "/r/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
    ];
  },
};
export default nextConfig;
