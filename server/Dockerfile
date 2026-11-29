FROM node:22-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev --no-package-lock --registry=https://registry.npmjs.org/

COPY protocol.js index.js ./

ENV NODE_ENV=production
ENV PORT=8080
ENV FIREBASE_PROJECT_ID=formula1-gemini-neon-rs
ENV MIN_ONLINE_FOR_EXTRA_PUBLIC_LOBBY=10

EXPOSE 8080

CMD ["node", "index.js"]
