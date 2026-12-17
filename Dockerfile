FROM node:22-bookworm-slim

# Install FFmpeg and system dependencies for video & image processing
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /app

# Copy dependency manifests first for layer caching
COPY package*.json ./

# Install npm dependencies
RUN npm ci

# Copy full application source code
COPY . .

# Build Vite frontend bundle into /app/dist
RUN npm run build

# Create data directory and grant write permissions for SQLite & media uploads
RUN mkdir -p /app/data/uploads /app/data/cleaned \
    && chmod -R 777 /app/data

# Hugging Face Spaces uses port 7860
ENV PORT=10000
ENV NODE_ENV=production

EXPOSE 10000

# Start MetaPurge AI server
CMD ["npx", "tsx", "server/index.ts"]
