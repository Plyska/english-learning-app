import { fileURLToPath } from "node:url";
import express from "express";
import { app } from "./app.js";

const port = Number(process.env.API_PORT ?? 3011);
const host = "127.0.0.1";
const webRoot = fileURLToPath(new URL("../../web/dist/", import.meta.url));

app.use(express.static(webRoot));
app.get("/{*path}", (request, response, next) => {
  if (!request.accepts("html") || request.path.split("/").pop()?.includes(".")) {
    next();
    return;
  }
  response.sendFile("index.html", { root: webRoot });
});
const server = app.listen(port, host, () => {
  console.log(`API listening at http://${host}:${port}`);
});
server.on("error", (error) => {
  console.error(error.message);
  process.exit(1);
});
