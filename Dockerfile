# HN radar: Next.js standalone server with an in-process embedding model.
#
# glibc base (bookworm-slim): onnxruntime-node's binaries need it.
# Runtime env (set on the Basekick app, never baked in):
#   DATABASE_URL  the Postgres database (db attach)
# Basekick injects BASEKICK_TASK_SECRET and BASEKICK_APP_ID itself.

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# CPU only: no CUDA/TensorRT providers (they'd add about 270 MB).
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
RUN npm ci
# Keep only the linux/x64 model runtime (the package ships every platform's).
RUN find node_modules/onnxruntime-node/bin -mindepth 3 -maxdepth 3 -type d ! -path '*/linux/x64' -exec rm -rf {} + \
 && find node_modules/onnxruntime-node/bin -mindepth 2 -maxdepth 2 -type d ! -name linux -exec rm -rf {} + \
 && rm -f node_modules/onnxruntime-node/bin/napi-v*/linux/x64/libonnxruntime_providers_cuda.so node_modules/onnxruntime-node/bin/napi-v*/linux/x64/libonnxruntime_providers_tensorrt.so

FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# The model, at a pinned revision, every file checked against its SHA-256.
RUN node scripts/fetch-model.mjs
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=8080 \
    HOSTNAME=0.0.0.0
RUN groupadd -r -g 1001 nodejs && useradd -r -u 1001 -g nodejs nextjs
COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/assets ./assets
COPY --from=build /app/models ./models
# The model runtime is loaded dynamically, so standalone tracing misses it: copy it in (linux/x64 only).
COPY --from=deps /app/node_modules/onnxruntime-node ./node_modules/onnxruntime-node
COPY --from=deps /app/node_modules/onnxruntime-common ./node_modules/onnxruntime-common
USER nextjs
EXPOSE 8080
CMD ["node", "server.js"]
