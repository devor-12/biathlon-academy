import { io, Socket } from 'socket.io-client';

let socket: Socket | null = null;
let currentToken = '';

export function getSocket(token: string): Socket {
  if (!socket || currentToken !== token) {
    if (socket) socket.disconnect();
    currentToken = token;
    socket = io({ auth: { token }, transports: ['websocket', 'polling'] });
  }
  return socket;
}

export function closeSocket() {
  if (socket) socket.disconnect();
  socket = null;
  currentToken = '';
}
