FROM node:22-alpine AS deps
RUN apk add --no-cache curl gnupg && \
    curl -sLf --retry 3 --tlsv1.2 --proto "=https" 'https://cli.doppler.com/install.sh' | sh && \
    apk del curl gnupg
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .

# Our own image: the build reads its configuration (the server address among it)
# from Doppler. This stage and the last one are what a plain `docker build .`
# builds; they are unchanged by the own-server target below.
FROM deps AS build
ARG DOPPLER_TOKEN
RUN doppler run -- pnpm run build

# An image served against ANOTHER hadron-server (AT0.15485). The portal bakes the
# server's origin into its CSP at build time (svelte.config.js), so that server
# needs its own image, and the address comes in as a build arg instead of from
# Doppler. No Doppler token is needed or used, in the build or at runtime:
#   docker build --target own-server \
#     --build-arg PUBLIC_SERVER_URL=https://<server origin> -t <tag> .
# The build arg fixes the CSP; the image's runtime PUBLIC_SERVER_URL (links,
# ceremony origin) defaults to the same address. Needs BuildKit (the default
# since Docker 23): a legacy builder would build every stage, this one included.
FROM deps AS build-own-server
ARG PUBLIC_SERVER_URL
RUN test -n "$PUBLIC_SERVER_URL" || { echo "build arg PUBLIC_SERVER_URL is required: --build-arg PUBLIC_SERVER_URL=https://<server origin>" >&2; exit 1; }
RUN pnpm run build
RUN node scripts/assert-baked-server-origin.mjs

FROM node:22-alpine AS own-server
WORKDIR /app
COPY --from=build-own-server /app/build ./build
COPY --from=build-own-server /app/package.json ./
COPY --from=build-own-server /app/node_modules ./node_modules
# The runtime address defaults to the one baked into the CSP, so the two cannot
# drift unless someone overrides it on purpose.
ARG PUBLIC_SERVER_URL
ENV PUBLIC_SERVER_URL=$PUBLIC_SERVER_URL
ENV PORT=10400
USER node
EXPOSE 10400
CMD ["node", "build"]

FROM node:22-alpine
RUN apk add --no-cache curl gnupg && \
    curl -sLf --retry 3 --tlsv1.2 --proto "=https" 'https://cli.doppler.com/install.sh' | sh && \
    apk del curl gnupg
WORKDIR /app
COPY --from=build /app/build ./build
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
EXPOSE 10400
CMD ["doppler", "run", "--", "node", "build"]
