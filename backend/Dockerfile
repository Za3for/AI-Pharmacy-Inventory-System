FROM node:22-alpine

WORKDIR /app

# Install mysql-client for optional local mysqldump backups
RUN apk add --no-cache mysql-client

COPY package*.json ./
RUN npm ci --omit=dev

COPY src ./src

ENV NODE_ENV=production
EXPOSE 5000

CMD ["node", "src/server.js"]
