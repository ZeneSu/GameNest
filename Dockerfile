FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY server.js startup-port.js LICENSE NOTICE ./
COPY games ./games
COPY bots ./bots
COPY lang ./lang
COPY public ./public
USER node
ENV PORT=3000
EXPOSE 3000
CMD ["npm", "start"]
