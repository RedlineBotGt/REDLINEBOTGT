import "dotenv/config";

import express from "express";
import session from "express-session";
import MongoStore from "connect-mongo";
import path from "path";
import { fileURLToPath } from "url";

import authRoutes from "./auth.js";
import eventRoutes from "./routes/eventRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import clasificacionRoutes from "./routes/clasificacionRoutes.js";

// ======================================
// CONFIGURACIÓN GENERAL
// ======================================

const PORT = Number(process.env.PORT) || 10000;

const MONGODB_URI = process.env.MONGODB_URI;
const SESSION_SECRET = process.env.SESSION_SECRET;
const DISCORD_TOKEN = process.env.DISCORD_TOKEN;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const publicPath = path.resolve(
  __dirname,
  "../public"
);

// ======================================
// COMPROBAR VARIABLES DE ENTORNO
// ======================================

if (!MONGODB_URI) {
  throw new Error("Falta la variable MONGODB_URI.");
}

if (!SESSION_SECRET) {
  throw new Error("Falta la variable SESSION_SECRET.");
}

if (!DISCORD_TOKEN) {
  throw new Error("Falta la variable DISCORD_TOKEN.");
}

// ======================================
// CREAR APLICACIÓN EXPRESS
// ======================================

const app = express();

app.set("trust proxy", 1);

app.use(express.json());

app.use(
  express.urlencoded({
    extended: true
  })
);

// ======================================
// CONFIGURACIÓN DE SESIONES
// ======================================

app.use(
  session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,

    store: MongoStore.create({
      mongoUrl: MONGODB_URI
    }),

    cookie: {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000
    }
  })
);

// ======================================
// CONECTAR RUTAS
// ======================================

app.use("/auth", authRoutes);

app.use("/api", eventRoutes);

app.use("/api", chatRoutes);

app.use("/api", clasificacionRoutes);

// ======================================
// PÁGINA PRINCIPAL
// ======================================

app.get("/", (req, res) => {
  const user = (req.session as any)?.user;

  const userAgent = req.get("user-agent") || "";

  // Permitir que Discord lea los metadatos
  // de la página para generar la vista previa.
  const isDiscordBot = /Discordbot/i.test(userAgent);

  // Los visitantes normales siguen necesitando
  // iniciar sesión con Discord.
  if (!user && !isDiscordBot) {
    return res.redirect("/auth/discord");
  }

  // Discord y los usuarios autenticados reciben
  // el HTML real de WEBLINE GT.
  return res.sendFile(
    path.join(publicPath, "index.html")
  );
});

// ======================================
// ARCHIVOS PÚBLICOS
// ======================================

// Forzar la descarga de la configuración de sala T3.
app.get("/descargar-configuracion-sala-t3", (_req, res) => {
  const filePath = path.join(
    publicPath,
    "docs",
    "Configuración de Sala - REDLINE GT CUP 3 (2) (2).pdf"
  );

  return res.download(
    filePath,
    "Configuración de Sala - REDLINE GT CUP 3 (2) (2).pdf"
  );
});

// Compatibilidad con enlaces antiguos del reglamento.
app.get("/docs/reglamento-temporada-3.pdf", (_req, res) => {
  return res.redirect(
    302,
    "/docs/Reglamento%20Temporada%203%20-%20REDLINE%20GT%20CUP%20(1).pdf"
  );
});

app.use(express.static(publicPath));

// ======================================
// COMPROBACIÓN DEL SERVIDOR
// ======================================

app.get("/health", (_req, res) => {
  return res.send("WEBLINEGT activo");
});

// ======================================
// EXPORTAR APLICACIÓN
// ======================================

// Vercel importa la aplicación como una función.
// Render conserva el arranque tradicional mediante npm start.
export default app;

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`WEBLINEGT activo en el puerto ${PORT}`);
    console.log("Sistema de autenticación conectado.");
    console.log("Sistema de eventos conectado.");
    console.log("Sistema de chat conectado.");
    console.log("Sistema de clasificación conectado.");
  });
}
