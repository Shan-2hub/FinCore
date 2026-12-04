FROM node:20-alpine
WORKDIR /app
COPY backend/package*.json ./
RUN npm install --omit=dev
COPY backend/ ./
RUN mkdir -p data
EXPOSE 5000
CMD ["npm","start"]
