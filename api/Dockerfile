FROM node:20
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev || npm i --only=production
COPY . .
EXPOSE 3000
CMD ["node","server.js"]
