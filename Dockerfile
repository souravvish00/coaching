FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
RUN npm install
COPY . .
RUN npm run build && npm prune --omit=dev && mkdir -p /data && chown node:node /data
ENV NODE_ENV=production STORAGE_DIR=/data/files
USER node
CMD ["npm", "start"]
