// native 프로파일 preview 호스트(6.1 "web과 같은 배포, 다른 등록 도메인", ASM-129): PREVIEW_ORIGIN 포트로 받은 요청을
// Host 헤더를 그대로 둔 채 web(WEB_ORIGIN)으로 넘긴다. web 라우트(/render)가 Host로 preview 요청을 가린다.
import { createServer, request } from "node:http";

export function startPreviewProxy(previewOrigin: string, webOrigin: string): () => void {
  const pv = new URL(previewOrigin);
  const web = new URL(webOrigin);
  const srv = createServer((req, res) => {
    const up = request(
      {
        host: web.hostname,
        port: web.port,
        method: req.method,
        path: req.url,
        headers: { ...req.headers, host: pv.host },
      },
      (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      },
    );
    up.on("error", () => {
      res.writeHead(502).end();
    });
    req.pipe(up);
  });
  srv.listen(Number(pv.port), pv.hostname);
  return () => srv.close();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const pv = process.env.PREVIEW_ORIGIN ?? "http://127.0.0.1:3001";
  const web = process.env.WEB_ORIGIN ?? "http://localhost:3000";
  startPreviewProxy(pv, web);
  process.stdout.write(`preview-proxy: ${pv} → ${web}\n`);
}
