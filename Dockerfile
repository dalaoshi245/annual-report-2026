FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --registry=https://registry.npmmirror.com
COPY . .
RUN npm run build
ENV NODE_ENV=production
ENV TRUST_PROXY=1
ENV PORT=7860
EXPOSE 7860
CMD ["npm", "start"]
