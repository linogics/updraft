# syntax=docker/dockerfile:1

# Build from the repository root: docker build -f server/Dockerfile .
FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/kit packages/kit
COPY packages/analysis packages/analysis
# Only the production dependencies of the kit and the analysis package, not the app.
RUN npm ci --omit=dev --ignore-scripts --include-workspace-root=false --workspace packages/kit \
  && mkdir /data && chown node /data
USER node
ENV UPDRAFT_DATA=/data
VOLUME /data
EXPOSE 8090
CMD ["node", "packages/kit/src/main.ts", "serve"]
