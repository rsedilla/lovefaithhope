import net from 'node:net';
import tls from 'node:tls';
import { throwawayCert } from './throwaway-cert.js';

// A fake SMTP server for tests only (ADR 0038 Decision 8), on 127.0.0.1 and a free port. Node's built-in
// modules only. It offers STARTTLS with a throwaway certificate, because the real SmtpMailer refuses to send
// without TLS, and it refuses mail on a connection that is not encrypted and signed in. Nothing it receives
// leaves the test process.

export interface FakeMessage {
  readonly from: string;
  readonly to: readonly string[];
  /** Headers and body as sent, dot-unstuffed. */
  readonly raw: string;
}

export interface FakeSmtp {
  readonly port: number;
  /** The certificate to trust (PEM). Its name is "localhost". */
  readonly cert: string;
  /** Messages the server accepted (it answered 250 to the data). */
  readonly messages: FakeMessage[];
  /**
   * Scripted replies. `rcpt`: the reply to every RCPT TO (default 250). `data`: the reply after the message
   * text (default 250). Use a full reply line such as "451 4.7.1 try later". `{to}` is replaced by the
   * recipient, the way real servers quote it.
   */
  reply: { rcpt?: string; data?: string };
  /** Counts for assertions: connections opened, MAIL commands refused for want of TLS or sign-in. */
  readonly seen: { connections: number; refusedPlain: number; rcptCommands: number };
  reset(): void;
  close(): Promise<void>;
}

export async function startFakeSmtp(): Promise<FakeSmtp> {
  const { key, cert } = throwawayCert('localhost');
  const secureContext = tls.createSecureContext({ key, cert });
  const messages: FakeMessage[] = [];
  const seen = { connections: 0, refusedPlain: 0, rcptCommands: 0 };
  const sockets = new Set<net.Socket>();
  const fake: { reply: { rcpt?: string; data?: string } } = { reply: {} };

  function serve(socket: net.Socket, encrypted: boolean): void {
    let buffer = '';
    let signedIn = false;
    let waitingForPlainAuth = false;
    let inData = false;
    let from = '';
    let to: string[] = [];
    const send = (line: string): void => {
      if (!socket.destroyed) {
        socket.write(`${line}\r\n`);
      }
    };

    const onLine = (line: string): boolean => {
      if (waitingForPlainAuth) {
        waitingForPlainAuth = false;
        signedIn = true;
        send('235 2.7.0 signed in');
        return true;
      }
      const upper = line.toUpperCase();
      if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
        send('250-fake.test');
        send(encrypted ? '250 AUTH PLAIN' : '250 STARTTLS');
      } else if (upper === 'STARTTLS' && !encrypted) {
        send('220 2.0.0 ready for TLS');
        socket.removeAllListeners('data');
        const secure = new tls.TLSSocket(socket, { isServer: true, secureContext });
        sockets.add(secure);
        secure.on('close', () => sockets.delete(secure));
        secure.on('error', () => secure.destroy());
        serve(secure, true);
        return false; // this plain handler is done
      } else if (upper.startsWith('AUTH PLAIN')) {
        if (line.length > 'AUTH PLAIN'.length) {
          signedIn = true;
          send('235 2.7.0 signed in');
        } else {
          waitingForPlainAuth = true;
          send('334 ');
        }
      } else if (upper.startsWith('MAIL FROM:')) {
        if (!encrypted || !signedIn) {
          seen.refusedPlain += 1;
          send('530 5.7.0 TLS and sign-in first');
        } else {
          from = /<([^>]*)>/.exec(line)?.[1] ?? '';
          to = [];
          send('250 2.1.0 ok');
        }
      } else if (upper.startsWith('RCPT TO:')) {
        seen.rcptCommands += 1;
        const address = /<([^>]*)>/.exec(line)?.[1] ?? '';
        if (fake.reply.rcpt) {
          send(fake.reply.rcpt.replace('{to}', address));
        } else {
          to.push(address);
          send('250 2.1.5 ok');
        }
      } else if (upper === 'DATA') {
        if (to.length === 0) {
          send('503 5.5.1 no recipient');
        } else {
          inData = true;
          send('354 end with a dot');
        }
      } else if (upper === 'RSET' || upper === 'NOOP') {
        send('250 2.0.0 ok');
      } else if (upper === 'QUIT') {
        send('221 2.0.0 bye');
        socket.end();
      } else {
        send('502 5.5.2 not understood');
      }
      return true;
    };

    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      for (;;) {
        if (inData) {
          const end = buffer.indexOf('\r\n.\r\n');
          if (end === -1) {
            return;
          }
          const raw = buffer
            .slice(0, end)
            .split('\r\n')
            .map((l) => (l.startsWith('..') ? l.slice(1) : l))
            .join('\r\n');
          buffer = buffer.slice(end + 5);
          inData = false;
          if (fake.reply.data) {
            send(fake.reply.data.replace('{to}', to[0] ?? ''));
          } else {
            messages.push({ from, to: [...to], raw });
            send('250 2.0.0 queued as synthetic-message-id');
          }
          continue;
        }
        const eol = buffer.indexOf('\r\n');
        if (eol === -1) {
          return;
        }
        const line = buffer.slice(0, eol);
        buffer = buffer.slice(eol + 2);
        if (!onLine(line)) {
          return;
        }
      }
    });
  }

  const server = net.createServer((socket) => {
    seen.connections += 1;
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    socket.write('220 fake.test ESMTP for tests\r\n');
    serve(socket, false);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as net.AddressInfo;

  return {
    port,
    cert,
    messages,
    seen,
    get reply() {
      return fake.reply;
    },
    set reply(next) {
      fake.reply = next;
    },
    reset() {
      messages.length = 0;
      fake.reply = {};
      seen.connections = 0;
      seen.refusedPlain = 0;
      seen.rcptCommands = 0;
    },
    async close() {
      for (const s of sockets) {
        s.destroy();
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/** A port on 127.0.0.1 where nothing listens: "no connection". */
export async function closedPort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as net.AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}
