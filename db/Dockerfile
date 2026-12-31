FROM node:22-alpine

WORKDIR /app/db

COPY db/package.json ./
RUN npm install --omit=dev

COPY db/ ./

CMD ["sh", "-c", "node migrate.js && node seed.js"]
