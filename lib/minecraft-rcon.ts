import { Socket } from "node:net";

const PROTOCOL_AUTH = 3;
const PROTOCOL_COMMAND = 2;
const PROTOCOL_RESPONSE = 0;
const RESPONSE_TIMEOUT_MS = 6000;
const MAX_RESPONSE_BYTES = 64 * 1024;

export interface RconConnection {
  host: string;
  port: number;
  password: string;
}

export function getRconConfig(): RconConnection | null {
  const host = process.env.MC_RCON_HOST?.trim();
  const password = process.env.MC_RCON_PASSWORD ?? "";
  if (!host || !password) return null;

  const rawPort = Number(process.env.MC_RCON_PORT || 25575);
  const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort < 65536 ? rawPort : 25575;
  return { host, port, password };
}

function encodePacket(id: number, type: number, body: string): Buffer {
  const payload = Buffer.concat([Buffer.from(body, "utf8"), Buffer.from([0, 0])]);
  const packet = Buffer.alloc(12 + payload.length);
  packet.writeInt32LE(10 + payload.length, 0);
  packet.writeInt32LE(id, 4);
  packet.writeInt32LE(type, 8);
  payload.copy(packet, 12);
  return packet;
}

/**
 * Runs one RCON command (Source protocol). Only trusted, validated command
 * strings should be passed in — the caller owns sanitisation.
 */
export async function runRconCommand(command: string, config: RconConnection): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const socket = new Socket();
    const authId = 1;
    const commandId = 2;
    let buffer = Buffer.alloc(0);
    let settled = false;
    let authenticating = true;

    const cleanup = () => {
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.destroy();
    };

    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(message));
    };

    const succeed = (body: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(body);
    };

    const timer = setTimeout(() => {
      fail("The Minecraft server did not respond to the RCON request in time.");
    }, RESPONSE_TIMEOUT_MS);

    socket.on("connect", () => {
      socket.write(encodePacket(authId, PROTOCOL_AUTH, config.password));
    });

    socket.on("error", (error) => {
      fail(`Could not reach the Minecraft server over RCON (${error.message}).`);
    });

    socket.on("close", () => {
      fail("The Minecraft server closed the RCON connection before replying.");
    });

    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length > MAX_RESPONSE_BYTES) {
        fail("The Minecraft server sent an unexpectedly large RCON response.");
        return;
      }

      while (buffer.length >= 4) {
        const length = buffer.readInt32LE(0);
        if (length < 10 || length > MAX_RESPONSE_BYTES) {
          fail("The Minecraft server sent an invalid RCON response.");
          return;
        }
        if (buffer.length < 4 + length) return;

        const frame = buffer.subarray(4, 4 + length);
        buffer = buffer.subarray(4 + length);
        const id = frame.readInt32LE(0);
        const type = frame.readInt32LE(4);
        const body = frame.subarray(8, Math.max(8, frame.length - 2)).toString("utf8");

        if (type === PROTOCOL_RESPONSE && id === -1) {
          fail("The Minecraft server rejected the RCON password.");
          return;
        }

        if (type === PROTOCOL_COMMAND && id === authId && authenticating) {
          authenticating = false;
          socket.write(encodePacket(commandId, PROTOCOL_COMMAND, command));
          continue;
        }

        if (type === PROTOCOL_RESPONSE && id === commandId) {
          succeed(body);
          return;
        }
      }
    });

    socket.connect(config.port, config.host);
  });
}
