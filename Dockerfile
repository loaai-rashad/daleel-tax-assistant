FROM node:20-slim
WORKDIR /app
COPY --chown=node:node . .
USER node
ENV PORT=7860 DATA_DIR=/tmp/daleel-data
EXPOSE 7860
CMD ["node", "server.mjs"]
