/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: { tsconfigPath: "tsconfig.next.json" },
  poweredByHeader: false,
  // fonts-node는 import.meta.url로 py 스크립트를 찾는다 → 번들하지 않고 런타임 require(ASM-133)
  serverExternalPackages: ["@tastefit/assets"],
};
export default nextConfig;
