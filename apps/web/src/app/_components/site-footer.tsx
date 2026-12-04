// 01장 1.3.2 공용 푸터(S01·S03·S13·S14·S15 등): 이용약관 · 개인정보처리방침(굵게, 08장 8.11.1) · 레퍼런스·권리자 문의 · 오픈소스 라이선스 · 요금 안내 · 문의.
import { KO } from "../../copy/ko";

const LINKS: [string, keyof typeof KO, boolean][] = [
  ["/terms", "footer.terms", false],
  ["/privacy", "footer.privacy", true],
  ["/sources", "footer.sources", false],
  ["/licenses", "footer.licenses", false],
  ["/pricing", "footer.pricing", false],
  ["/support", "footer.support", false],
];

export function SiteFooter() {
  return (
    <footer className="svc-footer" data-testid="site-footer">
      <nav aria-label="사이트 정보">
        {LINKS.map(([href, key, bold], i) => (
          <span key={href}>
            {i > 0 ? " · " : null}
            <a href={href}>{bold ? <strong>{KO[key]}</strong> : KO[key]}</a>
          </span>
        ))}
      </nav>
    </footer>
  );
}
