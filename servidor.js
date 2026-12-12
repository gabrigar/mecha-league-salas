// Servidor de salas de Mecha League '99 para el juego en línea 1 contra 1.
//
// No sabe nada del juego: solo junta a dos jugadores por un código de 4 letras y pasa los
// mensajes del uno al otro tal cual. El partido lo calcula el ordenador o móvil del que crea
// la sala (el anfitrión).
//
//   wss://servidor/?crear=1        -> responde "SALA:ABCD" y espera al otro
//   wss://servidor/?sala=ABCD      -> si la sala existe, a los dos les llega "EMPAREJADOS"
//   Después, todo lo que envía uno le llega al otro. Si uno se va, al otro le llega "SE_FUE".
//
// Arranque: npm install && node servidor.js   (puerto: variable PORT, por defecto 8080)

const http = require("http");
const { WebSocketServer } = require("ws");

const PUERTO = process.env.PORT || 8080;
const LETRAS = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // sin I ni O, que se confunden con 1 y 0
const salas = new Map(); // código -> { anfitrion, invitado, creada }

function codigoNuevo() {
  for (let intento = 0; intento < 1000; intento++) {
    let c = "";
    for (let i = 0; i < 4; i++) c += LETRAS[Math.floor(Math.random() * LETRAS.length)];
    if (!salas.has(c)) return c;
  }
  return null;
}

function enviar(ws, datos, binario = false) {
  if (ws && ws.readyState === 1) ws.send(datos, { binary: binario });
}

const web = http.createServer((req, res) => {
  // Para comprobar que está vivo (y para que los servicios gratis lo despierten).
  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(`Mecha League '99 - servidor de salas. Salas abiertas: ${salas.size}\n`);
});

const wss = new WebSocketServer({ server: web, maxPayload: 256 * 1024 });

wss.on("connection", (ws, req) => {
  const url = new URL(req.url, "http://x");
  let sala = null;
  let soyAnfitrion = false;

  if (url.searchParams.get("crear")) {
    const c = codigoNuevo();
    if (!c) return ws.close(1013, "LLENO");
    sala = c;
    soyAnfitrion = true;
    salas.set(c, { anfitrion: ws, invitado: null, creada: Date.now() });
    enviar(ws, "SALA:" + c);
  } else {
    const c = (url.searchParams.get("sala") || "").toUpperCase().trim();
    const s = salas.get(c);
    if (!s) {
      enviar(ws, "NO_EXISTE");
      return ws.close(1000, "NO_EXISTE");
    }
    if (s.invitado) {
      enviar(ws, "LLENA");
      return ws.close(1000, "LLENA");
    }
    sala = c;
    s.invitado = ws;
    enviar(s.anfitrion, "EMPAREJADOS");
    enviar(ws, "EMPAREJADOS");
  }

  ws.isAlive = true;
  ws.on("pong", () => (ws.isAlive = true));

  ws.on("message", (datos, binario) => {
    const s = salas.get(sala);
    if (!s) return;
    const otro = soyAnfitrion ? s.invitado : s.anfitrion;
    enviar(otro, datos, binario);
  });

  ws.on("close", () => {
    const s = salas.get(sala);
    if (!s) return;
    const otro = soyAnfitrion ? s.invitado : s.anfitrion;
    if ((soyAnfitrion && s.anfitrion === ws) || (!soyAnfitrion && s.invitado === ws)) {
      enviar(otro, "SE_FUE");
      if (otro) otro.close(1000, "SE_FUE");
      salas.delete(sala);
    }
  });
});

// Conexiones muertas (móvil que se queda sin cobertura) y salas abandonadas.
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
  const ahora = Date.now();
  for (const [c, s] of salas) {
    if (!s.invitado && ahora - s.creada > 30 * 60 * 1000) {
      if (s.anfitrion) s.anfitrion.close(1000, "CADUCADA");
      salas.delete(c);
    }
  }
}, 20000);

web.listen(PUERTO, () => console.log(`Servidor de salas escuchando en el puerto ${PUERTO}`));
