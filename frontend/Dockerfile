# 多阶段构建：Node 构建静态资源 → Nginx 托管（含 SPA 路由回退、/api 反向代理、大模型代理）
ARG NODE_IMAGE=node:20-alpine
ARG NGINX_IMAGE=nginx:1.27-alpine
ARG NPM_REGISTRY=https://registry.npmjs.org

FROM ${NODE_IMAGE} AS build
ARG NPM_REGISTRY
WORKDIR /app
COPY package*.json ./
# npm 缓存挂载：换 package-lock.json 时复用已下载的 tarball，不必重下整包
RUN --mount=type=cache,target=/root/.npm \
    npm config set registry ${NPM_REGISTRY} && npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM ${NGINX_IMAGE}
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
