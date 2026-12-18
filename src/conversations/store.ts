import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync, chmodSync } from "node:fs";
import { dirname } from "node:path";
import type { MessageKey } from "../types.js";

export type Session = {
  id: string; number: string; canonicalNumber?: string; goal: string; startedAt: number; expiresAt: number;
};

type StoredMessage = {
  id: string; number: string; fromMe: boolean; key: MessageKey & { participant?: string };
  kind: string; text: string; timestamp: number; quotedId?: string; acknowledged: boolean; status?: string; sentByMcp: boolean;
  media?: { mimeType?: string; fileName?: string; size?: number };
};

type Row = Record<string, any>;
const MAX_TEXT = 8_000;
const MAX_MESSAGES = 500;

function obj(value: unknown): Row | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Row : undefined;
}
function str(value: unknown, max = MAX_TEXT) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

// Somente chats individuais com telefone. Não aceite grupos, status ou LIDs sem telefone conhecido.
export function normalizeNumber(input: string) {
  const number = input.trim().replace(/@(s\.whatsapp\.net|c\.us)$/, "").replace(/[+()\s.-]/g, "");
  if (!/^\d{8,15}$/.test(number)) throw new Error("Informe o telefone com DDI e DDD, sem JID de grupo.");
  return number;
}
function keyNumber(key: Row) {
  const primary = str(key.remoteJid, 100);
  const alternate = str(key.remoteJidAlt, 100);
  const value = primary.endsWith("@lid") ? alternate : primary;
  if (!/^(\d+)@(s\.whatsapp\.net|c\.us)$/.test(value)) return undefined;
  try { return normalizeNumber(value); } catch { return undefined; }
}
function messageContent(raw: Row) {
  let content = obj(raw.message) ?? {};
  // Não exponha conteúdo de visualização única; os demais wrappers podem ser temporários.
  for (let i = 0; i < 4; i++) {
    if (Object.keys(content).some(k => /viewOnce/i.test(k))) return { kind: "viewOnce", text: "[Mídia de visualização única]" };
    const nested = obj(content.ephemeralMessage)?.message ?? obj(content.documentWithCaptionMessage)?.message;
    if (!obj(nested)) break;
    content = obj(nested)!;
  }
  const candidates = Object.keys(content).filter(k => !["messageContextInfo", "senderKeyDistributionMessage"].includes(k));
  const kind = candidates[0] || str(raw.messageType, 100) || "unknown";
  const item = obj(content[kind]);
  const text = str(content.conversation ?? item?.text ?? item?.caption ?? item?.name ?? item?.displayName);
  // Evolution 2.3.7 normaliza extendedTextMessage para conversation e move contextInfo para o nível superior.
  const context = obj(raw.contextInfo) ?? obj(item?.contextInfo);
  const fileLength = typeof item?.fileLength === "number" ? item.fileLength : undefined;
  const media = ["imageMessage", "videoMessage", "audioMessage", "documentMessage", "stickerMessage", "ptvMessage"].includes(kind)
    ? { mimeType: str(item?.mimetype, 100) || undefined, fileName: str(item?.fileName, 250) || undefined, size: fileLength }
    : undefined;
  // Exponha detalhes úteis de contatos/localizações/enquetes sem devolver payload bruto.
  let detail = text;
  if (kind === "reactionMessage") detail = str(item?.text) || "[Reação removida]";
  if (kind === "locationMessage" && typeof item?.degreesLatitude === "number" && typeof item?.degreesLongitude === "number")
    detail = [text, String(item.degreesLatitude), String(item.degreesLongitude), str(item.address)].filter(Boolean).join(" ");
  if (kind === "contactMessage") detail = [text, str(item?.vcard, 2000)].filter(Boolean).join("\n");
  if (kind === "contactsArrayMessage") detail = (Array.isArray(item?.contacts) ? item.contacts.slice(0, 10).map((c: Row) => [str(c.displayName), str(c.vcard, 1000)].join("\n")).join("\n") : text).slice(0, MAX_TEXT);
  if (kind.startsWith("pollCreationMessage") && Array.isArray(item?.options))
    detail = [text, ...item.options.slice(0, 10).map((v: Row) => str(v.optionName, 250))].join("\n");
  return { kind, text: detail.slice(0, MAX_TEXT), quotedId: str(context?.stanzaId ?? obj(item?.key)?.id, 200) || undefined, media };
}
function decode(row: Row): StoredMessage {
  return { id: row.id, number: row.number, fromMe: Boolean(row.from_me), key: JSON.parse(row.key_json),
    kind: row.kind, text: row.text, timestamp: row.timestamp, quotedId: row.quoted_id ?? undefined,
    acknowledged: Boolean(row.acknowledged), sentByMcp: Boolean(row.sent_by_mcp), status: row.status ?? undefined, media: row.media_json ? JSON.parse(row.media_json) : undefined };
}

export class ConversationStore {
  private readonly db: DatabaseSync;
  // No máximo uma espera em memória por sessão; não há polling ao banco ou à Evolution.
  private readonly waiters = new Map<string, (reason: "pending" | "session_ended" | "store_closed") => void>();
  constructor(path: string, private readonly maxMinutes = 120, private readonly maxActive = 10, private readonly allowedNumbers?: Set<string>) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path);
    if (path !== ":memory:") chmodSync(path, 0o600);
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA secure_delete = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY, number TEXT UNIQUE NOT NULL, goal TEXT NOT NULL,
        started_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, canonical_number TEXT
      );
      CREATE TABLE IF NOT EXISTS messages (
        session_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        id TEXT NOT NULL, number TEXT NOT NULL, from_me INTEGER NOT NULL,
        key_json TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL,
        timestamp INTEGER NOT NULL, quoted_id TEXT, media_json TEXT, acknowledged INTEGER NOT NULL, status TEXT, sent_by_mcp INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (session_id, id, from_me)
      );
      CREATE INDEX IF NOT EXISTS pending_by_session ON messages(session_id, from_me, acknowledged, timestamp);
    `);
    const sessionColumns = new Set((this.db.prepare("PRAGMA table_info(conversations)").all() as Row[]).map(column => column.name));
    if (!sessionColumns.has("canonical_number")) this.db.exec("ALTER TABLE conversations ADD COLUMN canonical_number TEXT");
    this.db.exec("CREATE UNIQUE INDEX IF NOT EXISTS canonical_conversation_number ON conversations(canonical_number) WHERE canonical_number IS NOT NULL");
    const columns = new Set((this.db.prepare("PRAGMA table_info(messages)").all() as Row[]).map(column => column.name));
    if (!columns.has("status")) this.db.exec("ALTER TABLE messages ADD COLUMN status TEXT");
    if (!columns.has("sent_by_mcp")) this.db.exec("ALTER TABLE messages ADD COLUMN sent_by_mcp INTEGER NOT NULL DEFAULT 0");
    this.cleanup();
  }
  close() {
    for (const wake of this.waiters.values()) wake("store_closed");
    this.db.close();
  }
  cleanup(now = Date.now()) {
    const expired = this.db.prepare("DELETE FROM conversations WHERE expires_at <= ? RETURNING id").all(now) as Row[];
    for (const row of expired) this.waiters.get(row.id)?.("session_ended");
  }

  private rowToSession(row: Row): Session {
    return { id: row.id, number: row.number, canonicalNumber: row.canonical_number ?? undefined, goal: row.goal, startedAt: row.started_at, expiresAt: row.expires_at };
  }
  active(number: string): Session {
    this.cleanup();
    const n = normalizeNumber(number);
    const rows = this.db.prepare("SELECT * FROM conversations WHERE number = ? OR canonical_number = ?").all(n,n) as Row[];
    // Canônico é só um alias verificado da sessão, não uma autorização independente.
    const row = rows.length === 1 ? rows[0] : undefined;
    if (!row || (this.allowedNumbers && !this.allowedNumbers.has(row.number))) {
      throw new Error("Contato sem sessão ativa. Inicie uma conversa somente após instrução explícita do proprietário.");
    }
    return this.rowToSession(row);
  }
  validateStart(number: string, goal: string, minutes = 30) {
    this.cleanup();
    const n = normalizeNumber(number);
    if (this.allowedNumbers && !this.allowedNumbers.has(n)) throw new Error("Número fora da lista permitida.");
    if (!goal.trim() || goal.length > 1000) throw new Error("Descreva o objetivo autorizado em até 1000 caracteres.");
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > this.maxMinutes) throw new Error(`Duração deve estar entre 1 e ${this.maxMinutes} minutos.`);
    if (this.db.prepare("SELECT 1 FROM conversations WHERE number = ? OR canonical_number = ?").get(n,n))
      throw new Error("Já existe uma sessão ativa para este contato. Não amplie nem renove automaticamente.");
    const total = this.db.prepare("SELECT COUNT(*) AS count FROM conversations").get() as Row;
    if (Number(total.count) >= this.maxActive) throw new Error("Limite de conversas simultâneas atingido.");
    return n;
  }
  // canonicalNumber só pode vir de uma consulta autenticada à Evolution para o número autorizado.
  start(number: string, goal: string, minutes = 30, canonicalNumber?: string) {
    const n = this.validateStart(number, goal, minutes);
    const canonical = canonicalNumber === undefined ? undefined : normalizeNumber(canonicalNumber);
    if (canonical && this.db.prepare("SELECT 1 FROM conversations WHERE number = ? OR canonical_number = ?").get(canonical,canonical))
      throw new Error("Já existe uma sessão ativa para o mesmo contato canônico. Não abra sessões duplicadas.");
    const startedAt = Date.now();
    const session = { id: randomUUID(), number: n, canonicalNumber: canonical, goal: goal.trim(), startedAt, expiresAt: startedAt + minutes * 60_000 };
    this.db.prepare("INSERT INTO conversations (id,number,goal,started_at,expires_at,canonical_number) VALUES (?, ?, ?, ?, ?, ?)").run(session.id, n, session.goal, startedAt, session.expiresAt, canonical ?? null);
    return session;
  }
  // Migração de sessões antigas sem alias confirmado. Nunca troca uma identidade já vinculada.
  confirmCanonicalNumber(session: Session, canonicalNumber: string) {
    const current = this.active(session.number);
    if (current.id !== session.id) throw new Error("A sessão original foi encerrada.");
    const canonical = normalizeNumber(canonicalNumber);
    if (current.canonicalNumber && current.canonicalNumber !== canonical)
      throw new Error("A identidade confirmada mudou. Encerre a sessão e solicite revisão do proprietário.");
    if (this.db.prepare("SELECT 1 FROM conversations WHERE id <> ? AND (number = ? OR canonical_number = ?)").get(session.id,canonical,canonical))
      throw new Error("O contato canônico pertence a outra sessão ativa.");
    this.db.prepare("UPDATE conversations SET canonical_number = ? WHERE id = ?").run(canonical,session.id);
    return {...current, canonicalNumber:canonical};
  }
  list() {
    this.cleanup();
    return this.db.prepare("SELECT * FROM conversations ORDER BY started_at").all().map(row => this.rowToSession(row as Row))
      .filter(session => !this.allowedNumbers || this.allowedNumbers.has(session.number));
  }
  end(number: string) {
    const session = this.active(number);
    this.db.prepare("DELETE FROM conversations WHERE id = ?").run(session.id);
    this.waiters.get(session.id)?.("session_ended");
    return { number: session.number, closed: true };
  }
  getMessage(number: string, id: string, fromMe?: boolean) {
    const session = this.active(number);
    const rows = this.db.prepare("SELECT * FROM messages WHERE session_id = ? AND id = ? ORDER BY from_me").all(session.id, id) as Row[];
    const row = fromMe === undefined ? (rows.length === 1 ? rows[0] : undefined) : rows.find(row => Boolean(row.from_me) === fromMe);
    if (!row) throw new Error("Mensagem não encontrada na sessão ativa. Consulte o histórico desta conversa.");
    return decode(row);
  }
  history(number: string, limit = 50, pendingOnly = false) {
    const session = this.active(number);
    const n = Math.max(1, Math.min(100, Math.floor(limit)));
    const sql = pendingOnly
      ? "SELECT * FROM messages WHERE session_id = ? AND from_me = 0 AND acknowledged = 0 ORDER BY timestamp ASC, rowid ASC LIMIT ?"
      : "SELECT * FROM messages WHERE session_id = ? ORDER BY timestamp DESC, rowid DESC LIMIT ?";
    const rows = this.db.prepare(sql).all(session.id, n) as Row[];
    return { session, messages: (pendingOnly ? rows : rows.reverse()).map(decode) };
  }
  async waitForPendingMessages(number: string, timeoutSeconds = 30, limit = 30, signal?: AbortSignal) {
    if (!Number.isInteger(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > 60)
      throw new Error("timeoutSeconds deve estar entre 1 e 60.");
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new Error("limit deve estar entre 1 e 100.");
    if (signal?.aborted) throw new Error("Espera cancelada.");
    const initial = this.history(number, limit, true);
    const {session} = initial;
    if (this.waiters.has(session.id)) throw new Error("Já existe uma espera em andamento para esta sessão.");
    if (initial.messages.length) return {...initial, status:"messages" as const, timedOut:false};

    type Result =
      | {status:"messages" | "timeout"; timedOut:boolean; session:Session; messages:StoredMessage[]}
      | {status:"session_ended"; timedOut:false; sessionId:string; messages:StoredMessage[]};
    return new Promise<Result>((resolve, reject) => {
      let done = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const release = () => {
        if (done) return false;
        done = true;
        if (timer) clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        this.waiters.delete(session.id);
        return true;
      };
      const finish = (result: Result) => { if (release()) resolve(result); };
      const fail = (error: unknown) => { if (release()) reject(error); };
      const abort = () => fail(new Error("Espera cancelada."));
      const ended = () => finish({status:"session_ended", timedOut:false, sessionId:session.id, messages:[]});
      const check = (atTimeout = false) => {
        if (done) return;
        try {
          // Nunca atravessar o encerramento/expiração e a reabertura da conversa.
          const latest = this.history(session.number, limit, true);
          if (latest.session.id !== session.id) return ended();
          if (latest.messages.length) return finish({...latest, status:"messages", timedOut:false});
          if (atTimeout) finish({...latest, status:"timeout", timedOut:true});
        } catch (error) {
          if (error instanceof Error && error.message.includes("Contato sem sessão ativa")) ended();
          else fail(error);
        }
      };
      this.waiters.set(session.id, reason => {
        if (reason === "session_ended") ended();
        else if (reason === "store_closed") fail(new Error("Servidor encerrado."));
        else check();
      });
      signal?.addEventListener("abort", abort, {once:true});
      if (signal?.aborted) return abort();
      // O timer também garante retorno na expiração, sem depender da limpeza periódica.
      timer = setTimeout(() => check(true), Math.max(0, Math.min(timeoutSeconds * 1000, session.expiresAt - Date.now())));
      // Tudo acima ocorre sem await, de forma atômica no event loop com os webhooks.
    });
  }
  acknowledge(number: string, ids: string[]) {
    const session = this.active(number);
    let count = 0;
    for (const id of new Set(ids)) {
      const result = this.db.prepare("UPDATE messages SET acknowledged = 1 WHERE session_id = ? AND id = ? AND from_me = 0 AND acknowledged = 0").run(session.id, id);
      count += Number(result.changes);
    }
    return { acknowledged: count };
  }
  // Aceite somente webhooks da instância configurada, previamente autenticados no HTTP.
  ingest(eventPayload: unknown, expectedInstance: string) {
    const payload = obj(eventPayload);
    if (payload?.instance !== expectedInstance) return 0;
    const event = str(payload.event, 80).replace(/[.-]/g, "_").toUpperCase();
    if (!["MESSAGES_UPSERT", "SEND_MESSAGE", "MESSAGES_UPDATE", "MESSAGES_EDITED", "SEND_MESSAGE_UPDATE", "MESSAGES_DELETE"].includes(event)) return 0;
    const values = Array.isArray(payload.data) ? payload.data : [payload.data];
    let count = 0;
    for (const value of values.slice(0, 500)) {
      const record = obj(value);
      if (!record) continue;
      if (event === "MESSAGES_UPSERT" || event === "SEND_MESSAGE") {
        count += Number(this.record(record, event === "SEND_MESSAGE"));
      } else {
        count += Number(this.updateFromWebhook(record, event));
      }
    }
    return count;
  }
  record(record: Row, outgoingEvent = false, expectedSessionId?: string): boolean {
    this.cleanup();
    const rawKey = obj(record.key);
    if (!rawKey || typeof rawKey.fromMe !== "boolean" || !str(rawKey.id, 200)) return false;
    if (outgoingEvent && rawKey.fromMe !== true) return false;
    const number = keyNumber(rawKey);
    if (!number) return false;
    let session: Session;
    try { session = this.active(number); } catch { return false; }
    if (expectedSessionId && session.id !== expectedSessionId) return false;
    const rawTime = Number(record.messageTimestamp);
    if ((!Number.isFinite(rawTime) || rawTime <= 0) && !outgoingEvent) return false;
    const timestamp = Number.isFinite(rawTime) && rawTime > 0 ? (rawTime < 1e12 ? rawTime * 1000 : rawTime) : Date.now();
    // Não armazene replays antigos (timestamps do WhatsApp têm resolução em segundos).
    if (timestamp < Math.floor(session.startedAt / 1000) * 1000 || timestamp >= session.expiresAt) return false;
    const remoteJid = str(rawKey.remoteJid, 100);
    const key = { id: str(rawKey.id, 200), remoteJid, fromMe: rawKey.fromMe, participant: str(rawKey.participant, 100) || undefined };
    // Nunca persistir apikey, base64 ou o payload integral do webhook.
    const content = messageContent(record);
    const result = this.db.prepare(`INSERT OR IGNORE INTO messages
      (session_id,id,number,from_me,key_json,kind,text,timestamp,quoted_id,media_json,acknowledged,status,sent_by_mcp)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(session.id, key.id, session.number, Number(key.fromMe), JSON.stringify(key),
        content.kind, content.text, Math.floor(timestamp), content.quotedId ?? null,
        content.media ? JSON.stringify(content.media) : null, Number(key.fromMe), str(record.status, 40) || null, Number(Boolean(expectedSessionId && key.fromMe)));
    if (expectedSessionId && key.fromMe) {
      this.db.prepare("UPDATE messages SET sent_by_mcp = 1, status = COALESCE(status, ?) WHERE session_id = ? AND id = ? AND from_me = 1").run(str(record.status, 40) || null,session.id,key.id);
    }
    if (Number(result.changes)) {
      this.db.prepare(`DELETE FROM messages WHERE session_id = ? AND rowid NOT IN
        (SELECT rowid FROM messages WHERE session_id = ? ORDER BY timestamp DESC, rowid DESC LIMIT ?)`).run(session.id, session.id, MAX_MESSAGES);
      if (!key.fromMe) this.waiters.get(session.id)?.("pending");
    }
    return Boolean(result.changes);
  }
  private updateFromWebhook(record: Row, event: string) {
    const rawKey = obj(record.key) ?? {
      id: record.keyId ?? record.id, remoteJid: record.remoteJid, remoteJidAlt: record.remoteJidAlt, fromMe: record.fromMe
    };
    if (!str(rawKey.id, 200) || typeof rawKey.fromMe !== "boolean") return false;
    const number = keyNumber(rawKey);
    if (!number) return false;
    let session: Session, message: StoredMessage;
    try {
      session = this.active(number);
      message = this.getMessage(number, rawKey.id, rawKey.fromMe);
    } catch { return false; }
    if (event === "MESSAGES_DELETE") {
      const changed = Boolean(this.db.prepare("UPDATE messages SET kind = 'deleted', text = '', media_json = NULL, status = 'DELETED', acknowledged = from_me WHERE session_id = ? AND id = ? AND from_me = ? AND kind <> 'deleted'")
        .run(session.id, message.id, Number(message.fromMe)).changes);
      if (changed && !message.fromMe) this.waiters.get(session.id)?.("pending");
      return changed;
    }
    if (event === "MESSAGES_EDITED" || event === "SEND_MESSAGE_UPDATE") {
      const edited = obj(record.editedMessage);
      if (!edited) return false;
      const content = messageContent({ message: edited });
      if (message.kind === "deleted" || !["conversation","extendedTextMessage","imageMessage","videoMessage","documentMessage"].includes(content.kind)) return false;
      const changed = Boolean(this.db.prepare("UPDATE messages SET text = ?, acknowledged = from_me WHERE session_id = ? AND id = ? AND from_me = ? AND text <> ?")
        .run(content.text,session.id,message.id,Number(message.fromMe),content.text).changes);
      if (changed && !message.fromMe) this.waiters.get(session.id)?.("pending");
      return changed;
    }
    const receipt = str(record.status, 30);
    const ranks: Record<string,number> = {ERROR:0,PENDING:1,SERVER_ACK:2,DELIVERY_ACK:3,READ:4,PLAYED:5};
    if (!Object.hasOwn(ranks,receipt) || message.kind === "deleted" || (ranks[message.status ?? ""] ?? -1) > ranks[receipt]) return false;
    return Boolean(this.db.prepare("UPDATE messages SET status = ? WHERE session_id = ? AND id = ? AND from_me = ?")
      .run(receipt,session.id,message.id,Number(message.fromMe)).changes);
  }
  edit(number: string, id: string, text: string) {
    const session = this.active(number);
    this.db.prepare("UPDATE messages SET text = ? WHERE session_id = ? AND id = ? AND from_me = 1").run(text.slice(0, MAX_TEXT), session.id, id);
  }
  markDeleted(number: string, id: string) {
    const session = this.active(number);
    this.db.prepare("UPDATE messages SET text = '', kind = 'deleted', status = 'DELETED', media_json = NULL WHERE session_id = ? AND id = ? AND from_me = 1").run(session.id, id);
  }
}
