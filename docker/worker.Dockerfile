# worker 이미지(06장 6.10·6.13.3, 09장 9.1.2). 베이스 버전은 package.json의 @playwright/test(1.63.0)와 일치해야 한다(CI 비교).
# 로컬 환경에는 Docker가 없어 빌드·실행은 needs_ci(worker-image-build). 비밀값은 이미지에 넣지 않는다(Fly secrets, 6.13.2).
FROM mcr.microsoft.com/playwright:v1.63.0-noble
WORKDIR /app
ENV NODE_ENV=production
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/worker/package.json apps/worker/
COPY packages ./packages
RUN pnpm install --frozen-lockfile --filter @tastefit/worker-app...
COPY apps/worker ./apps/worker
RUN pnpm --filter @tastefit/worker-app build
# 런타임 데이터(임계값·택소노미·폰트·이미지 manifest·법무 문서·models.yaml·프롬프트). findRepoRoot = pnpm-workspace.yaml 위치(/app)
COPY config ./config
COPY data ./data
COPY legal ./legal
EXPOSE 8081
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD node -e "fetch('http://127.0.0.1:8081/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/worker/dist/main.js"]
