FROM node:26.15.1-bookworm-slim AS build

WORKDIR /workspace

COPY archive/ ./archive/
COPY packages/ ./packages/
COPY platform/intelligence/ ./platform/intelligence/

RUN npm --prefix archive install --package-lock-only --ignore-scripts --no-audit --no-fund \
    && npm --prefix archive ci --no-audit --no-fund
RUN npm --prefix archive run validate:publication
RUN npm --prefix archive test
RUN npm --prefix archive run build

FROM nginx/nginx-unprivileged:1.31.10-alpine3.24-slim

# Apply current Alpine security fixes to the final nginx runtime layer.
USER root
RUN apk upgrade --no-cache && apk add --no-cache wget

COPY archive/nginx-main.conf /etc/nginx/nginx.conf
COPY archive/nginx.conf /etc/nginx/conf.d/default.conf
COPY --chown=101:101 --from=build /workspace/archive/dist/ /usr/share/nginx/html/

RUN mkdir -p /var/cache/nginx/client_temp /var/cache/nginx/proxy_temp \
      /var/cache/nginx/fastcgi_temp /var/cache/nginx/uwsgi_temp \
      /var/cache/nginx/scgi_temp \
    && chown -R 101:101 /usr/share/nginx/html /var/cache/nginx

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:8080/ || exit 1

USER 101:101
RUN nginx -t

ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
