# InsightFlow dashboard — multi-stage build.
# Build context is the repository root (see docker-compose.yml: context ".", dockerfile frontend/Dockerfile):
#   docker build -f frontend/Dockerfile --build-arg VITE_API_URL=https://api.example.com .

FROM node:22-alpine AS build
WORKDIR /app
ARG VITE_API_URL=http://localhost:8000
ENV VITE_API_URL=${VITE_API_URL}
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
# The replay engine (format + player) is shared with the tracking SDK; vite/tsconfig alias it from ../sdk.
COPY sdk/src/replay /sdk/src/replay
RUN npm run build

FROM nginx:1.27-alpine AS runtime
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
