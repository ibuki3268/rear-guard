# 画面をビルドしてから、Perl サーバーが画面と API を同じポートで配る
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM perl:5.38-slim
WORKDIR /app
COPY api ./api
COPY --from=build /app/dist ./dist
# Render は PORT を渡す。外から届くように 0.0.0.0 で待つ
ENV HOST=0.0.0.0
CMD ["perl", "api/server.pl"]
