FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force \
    && mkdir -p /app/data/logbooks /app/data/telemetry \
    && chown -R node:node /app/data
COPY --from=build /app/dist ./dist
COPY --from=build /app/build-server ./build-server
USER node
ENV POLAR_HOST=0.0.0.0 PORT=5180
EXPOSE 5180
CMD ["node", "build-server/server/index.js"]
