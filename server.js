const WebSocket = require('ws');

const PORT = process.env.PORT || 3001;
const wss = new WebSocket.Server({ port: PORT });

// rooms[sessionCode] = { streamer: ws, players: { playerId: ws } }
const rooms = {};

function send(ws, data) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

wss.on('connection', (ws) => {
  ws.id = Math.random().toString(36).slice(2, 9);

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    switch (msg.type) {

      // Стример создаёт сессию
      case 'create-session': {
        const code = msg.code || Math.random().toString(36).slice(2, 6).toUpperCase();
        rooms[code] = { streamer: ws, players: {} };
        ws.sessionCode = code;
        ws.role = 'streamer';
        send(ws, { type: 'session-created', code });
        console.log(`[+] Session created: ${code}`);
        break;
      }

      // Игрок подключается к сессии
      case 'join-session': {
        const room = rooms[msg.code];
        if (!room) {
          send(ws, { type: 'error', message: 'Сессия не найдена' });
          return;
        }
        ws.sessionCode = msg.code;
        ws.role = 'player';
        ws.playerName = msg.name || `Player_${ws.id}`;
        room.players[ws.id] = ws;

        send(ws, { type: 'joined', playerId: ws.id });

        // Говорим стримеру что пришёл новый игрок
        send(room.streamer, {
          type: 'player-joined',
          playerId: ws.id,
          playerName: ws.playerName,
        });
        console.log(`[+] ${ws.playerName} joined ${msg.code}`);
        break;
      }

      // WebRTC offer/answer/candidate — просто релеим между нужными участниками
      case 'offer':
      case 'answer':
      case 'ice-candidate': {
        const room = rooms[ws.sessionCode];
        if (!room) return;

        if (ws.role === 'player') {
          // Игрок → стример
          send(room.streamer, { ...msg, playerId: ws.id });
        } else if (ws.role === 'streamer' && msg.playerId) {
          // Стример → конкретный игрок
          send(room.players[msg.playerId], msg);
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    const room = rooms[ws.sessionCode];
    if (!room) return;

    if (ws.role === 'player') {
      delete room.players[ws.id];
      send(room.streamer, { type: 'player-left', playerId: ws.id });
      console.log(`[-] Player left: ${ws.id}`);
    } else if (ws.role === 'streamer') {
      // Стример ушёл — закрываем комнату
      Object.values(room.players).forEach(p =>
        send(p, { type: 'session-closed' })
      );
      delete rooms[ws.sessionCode];
      console.log(`[-] Session closed: ${ws.sessionCode}`);
    }
  });
});

console.log(`StreamHub signal server running on port ${PORT}`);
