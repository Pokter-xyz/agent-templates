FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data
COPY package*.json .npmrc ./
COPY kit ./kit
RUN npm ci --omit=dev --no-audit --no-fund
COPY . .
RUN mkdir -p /data && chown node:node /data
USER node
# Jobs are remembered in /data. Keep it on a disk that survives a restart.
VOLUME /data
EXPOSE 8080
CMD ["node", "--disable-warning=ExperimentalWarning", "kit/src/cli.ts", "start"]
