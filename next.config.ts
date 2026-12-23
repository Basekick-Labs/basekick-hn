import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // A self-contained server (node server.js) for the Docker image.
  output: 'standalone',
  // The model runtime is native code: loaded from node_modules, not bundled.
  serverExternalPackages: ['@huggingface/transformers', 'onnxruntime-node'],
  // The model files ship with the server (scripts/fetch-model.mjs puts them in ./models).
  outputFileTracingIncludes: { '/**': ['./models/**/*'] },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ]
  },
}

export default nextConfig
