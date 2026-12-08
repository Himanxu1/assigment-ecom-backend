import path from "node:path";
import { fileURLToPath } from "node:url";

import { Router } from "express";
import helmet from "helmet";

/**
 * Serves the OpenAPI spec and a browsable rendering of it.
 *
 * The spec file is the source of truth and lives next to the code; the viewer
 * is a CDN-hosted renderer, which needs its own relaxed CSP because the global
 * helmet policy only permits scripts from this origin.
 */
const specFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "openapi.yaml");

export const docsRoutes = Router();

docsRoutes.get("/openapi.yaml", (_req, res) => {
  res.type("text/yaml").sendFile(specFile);
});

const docsCsp = helmet.contentSecurityPolicy({
  directives: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net"],
    styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
    imgSrc: ["'self'", "data:", "https:"],
    workerSrc: ["'self'", "blob:"],
    connectSrc: ["'self'"],
  },
});

docsRoutes.get("/docs", docsCsp, (_req, res) => {
  res.type("html").send(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Hyperlocal Marketplace API</title>
  </head>
  <body>
    <script id="api-reference" data-url="/openapi.yaml"></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
  </body>
</html>`);
});
