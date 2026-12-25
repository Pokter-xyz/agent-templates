FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data
COPY package*.json .npmrc ./
COPY kit ./kit
RUN npm ci --omit=dev --no-audit --no-fund
COPY . .

# Jobs are remembered in /data. Keep it on a disk that survives a restart.
# Hosts hand that disk over as root, so it is given to an ordinary user first,
# and the agent runs as that user.
RUN mkdir -p /data
EXPOSE 8080
CMD ["sh", "-c", "chown -R node:node /data && exec setpriv --reuid=node --regid=node --init-groups node --disable-warning=ExperimentalWarning kit/src/cli.ts start"]
