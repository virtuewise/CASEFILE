FROM node:26.15.1-bookworm-slim AS build

WORKDIR /workspace

COPY archive/ ./archive/
COPY packages/ ./packages/

RUN npm --prefix archive ci --no-audit --no-fund
RUN npm --prefix archive run validate:publication
RUN npm --prefix archive test
RUN npm --prefix archive run build

FROM nginx:1.29-alpine

COPY archive/nginx.conf /etc/nginx/conf.d/default.conf
COPY --chown=101:101 --from=build /workspace/archive/dist/ /usr/share/nginx/html/

RUN chown -R 101:101 /var/cache/nginx /var/run /var/log/nginx /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:8080/ || exit 1

USER 101:101
