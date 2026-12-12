FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_DATA_SOURCE=api
ARG VITE_API_BASE_URL=http://localhost:8081/api
RUN npm run build && node -e "require('node:fs').writeFileSync('dist/build-config.json', JSON.stringify({data_source:process.env.VITE_DATA_SOURCE,api_base_url:process.env.VITE_API_BASE_URL}))"

FROM nginx/nginx-unprivileged:stable-alpine
ENV PORT=5173 FRONTEND_SERVING_MODE=static
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 5173
HEALTHCHECK --interval=10s --timeout=5s --retries=6 \
  CMD wget -q -T 3 -O /dev/null "http://127.0.0.1:${PORT}/" || exit 1
