import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "취향핏",
  // OG 이미지 등 상대 URL의 기준(06장 WEB_ORIGIN)
  metadataBase: new URL(process.env.WEB_ORIGIN || "http://localhost:3000"),
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
