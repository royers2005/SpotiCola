FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:24-alpine
WORKDIR /app
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/drizzle ./drizzle
COPY --from=build --chown=node:node /app/local.mjs /app/network.mjs /app/apk.mjs /app/configure-admin.mjs /app/package.json ./
COPY --from=build --chown=node:node /app/public/app ./public/app
COPY --from=build /app/ytmusic.mjs /app/ytmusic-search.py /app/requirements-ytmusic.txt ./
RUN apk add --no-cache python3 py3-pip && python3 -m venv /opt/ytmusic && /opt/ytmusic/bin/pip install --no-cache-dir -r requirements-ytmusic.txt
ENV YTMUSIC_PYTHON=/opt/ytmusic/bin/python
RUN mkdir -p /app/.runtime && chown node:node /app/.runtime
USER node
ENV PORT=3217
VOLUME ["/app/.runtime"]
EXPOSE 3217 41235/udp
CMD ["node", "local.mjs"]
