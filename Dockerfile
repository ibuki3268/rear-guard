# Render の Web Service 1 つで動かす構成。Perl が dist/ と /api/v1 を同じポートで配信する（SETUP.md「本番・当日」）

# ---- ビルド段：画面をビルドして dist/ を作る ----
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# ---- 実行段：Perl で dist/ と api/ を配信する ----
FROM node:22-bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends perl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY api ./api
RUN mkdir -p api/data
ENV PORT=10000
EXPOSE 10000
CMD ["perl", "api/server.pl"]
