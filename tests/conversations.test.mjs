import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ConversationStore } from "../dist/conversations/store.js";
import { DatabaseSync } from "node:sqlite";

const owner = "5500000000001", another = "5500000000002", outside = "5500000000003";
const jid = number => `${number}@s.whatsapp.net`;
const alias = "5500999000001", canonical = "550099000001", duplicateAlias = "5500999000002", rejected = "5500999000003";
const canonicalByNumber = new Map([[alias,canonical],[duplicateAlias,canonical]]);

const TOKEN = "test-mcp-token-not-real-123456789012";
const WEBHOOK = "test-webhook-token-not-real-123456789";
const calls = [];
let currentWebhook = null;
let generated = 0;
let quoteResponseMode = "flat";

const mock = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
  calls.push({ method: req.method, url: req.url, body, key: req.headers.apikey });
  res.setHeader("Content-Type", "application/json");
  if (req.url === "/") return res.end(JSON.stringify({version:"2.3.7"}));
  if (req.url === "/instance/connectionState/Pen") return res.end(JSON.stringify({instance:{instanceName:"Pen",state:"open"}}));
  if (req.url === "/webhook/find/Pen") return res.end(JSON.stringify(currentWebhook));
  if (req.url === "/webhook/set/Pen") {
    currentWebhook = body.webhook;
    return res.end(JSON.stringify({enabled:true}));
  }
  if (req.url === "/chat/whatsappNumbers/Pen") {
    return res.end(JSON.stringify(body.numbers.map(number => ({
      number, exists:number !== rejected, jid:jid(canonicalByNumber.get(number) ?? number)
    }))));
  }
  if (req.url === "/chat/updateBlockStatus/Pen") return res.end(JSON.stringify({block:"success"}));
  if (req.url === "/chat/getBase64FromMediaMessage/Pen") {
    return res.end(JSON.stringify({base64:Buffer.from("fake-img").toString("base64"),mimetype:"image/png",fileName:"test.png"}));
  }
  if (req.url?.startsWith("/message/send")) {
    generated++;
    // A resposta da Evolution 2.3.7 move contextInfo para fora de extendedTextMessage.
    const quote = body.quoted;
    const context = quote && quote.key.remoteJid && typeof quote.key.fromMe === "boolean" && quoteResponseMode !== "missing"
      ? {stanzaId:quoteResponseMode === "wrong" ? "unexpected-id" : quote.key.id,participant:quote.key.remoteJid,quotedMessage:quote.message ?? {imageMessage:{caption:"foto"}}}
      : undefined;
    return res.end(JSON.stringify({
      key:{id:`out-${generated}`,fromMe:true,remoteJid:jid(canonicalByNumber.get(body.number) ?? body.number ?? owner)},
      message:quoteResponseMode === "nested" && context ? {extendedTextMessage:{text:body.text,contextInfo:context}} : {conversation:body.text || ""},
      ...(context && quoteResponseMode !== "nested" ? {contextInfo:context} : {}),
      messageTimestamp:Math.floor(Date.now()/1000), status:"PENDING"
    }));
  }
  res.end(JSON.stringify({accepted:true}));
});
await new Promise(resolve => mock.listen(0,"127.0.0.1",resolve));
const directory = mkdtempSync(join(tmpdir(),"pen-mcp-"));
Object.assign(process.env, {
  EVOLUTION_API_URL:`http://127.0.0.1:${mock.address().port}`,
  EVOLUTION_API_KEY:"fake-key",
  EVOLUTION_API_INSTANCE:"Pen",
  MCP_AUTH_TOKEN:TOKEN,
  MCP_WEBHOOK_TOKEN:WEBHOOK,
  MCP_CONVERSATION_MODE:"restricted",
  MCP_DATA_DIR:directory,
  MCP_MAX_SESSION_MINUTES:"60",
  MCP_MAX_ACTIVE_CONVERSATIONS:"2"
});
const { startHttpServer } = await import("../dist/index.js");
const server = await startHttpServer(0);
const base = `http://127.0.0.1:${server.address().port}`;
const client = new Client({name:"test-pen",version:"1"});
await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {requestInit:{headers:{Authorization:`Bearer ${TOKEN}`}}}));

async function call(name, args) {
  return client.callTool({name,arguments:args});
}
async function ok(name,args) {
  const result = await call(name,args);
  assert.notEqual(result.isError,true, result.content[0]?.text);
  return JSON.parse(result.content[0].text);
}
async function blocked(name,args) {
  const before = calls.length;
  const result = await call(name,args);
  assert.equal(result.isError,true,JSON.stringify(result));
  assert.equal(calls.length,before,"Operação não autorizada não pode chamar a Evolution API");
  return result;
}
function event(number,id,text,{instance="Pen",remoteJid=jid(number),remoteJidAlt,fromMe=false,message,when=Math.floor(Date.now()/1000),eventName="messages.upsert"}={}) {
  return {event:eventName,instance,apikey:"DO-NOT-STORE",data:{
    key:{id,remoteJid,remoteJidAlt,fromMe},
    message:message || {conversation:text},messageTimestamp:when
  }};
}
async function post(payload,token=WEBHOOK) {
  return fetch(`${base}/webhooks/evolution`,{method:"POST",headers:{
    Authorization:`Bearer ${token}`,"Content-Type":"application/json"
  },body:JSON.stringify(payload)});
}

test("modo restrito não expõe recursos amplos, grupos ou administração; bloqueia envio sem sessão",async()=>{
  const list = await client.listTools();
  const names = list.tools.map(t=>t.name);
  for (const name of ["startConversation","getPendingMessages","waitForPendingMessages","replyToMessage","sendReaction","getMessageMedia","blockContact","unblockContact"]) assert.ok(names.includes(name));
  for (const name of ["logoutInstance","restartInstance","createGroup","setPresence","updateProfileName"]) assert.ok(!names.includes(name));
  assert.equal((await client.listResources().catch(()=>({resources:[]}))).resources.length,0);
  await blocked("sendTextMessage",{number:owner,text:"Oi"});
  const disallowed = [
    ["sendMedia",{number:owner,mediaType:"image",url:"https://example.com/file.png"}],
    ["sendAudio",{number:owner,url:"https://example.com/file.ogg"}],
    ["sendSticker",{number:owner,url:"https://example.com/sticker.webp"}],
    ["sendLocation",{number:owner,lat:0,lng:0}],
    ["sendContact",{number:owner,fullName:"Test",wuid:another,phoneNumber:another}],
    ["sendPoll",{number:owner,name:"?",options:["A","B"]}],
    ["sendList",{number:owner,title:"Lista",description:"Teste",buttonText:"Abrir",sections:[{title:"A",rows:[{id:"a",title:"A"}]}]}],
    ["sendPresence",{number:owner,presence:"composing"}],
    ["archiveChat",{number:owner}],
    ["waitForPendingMessages",{number:owner,timeoutSeconds:60}],
    ["blockContact",{number:owner,ownerAuthorized:true}],
    ["unblockContact",{number:owner,ownerAuthorized:true}],
    ["getContactProfile",{number:owner}],
    ["checkWhatsAppNumber",{number:owner}],
    ["replyToMessage",{number:owner,messageId:"x",text:"x"}],
    ["markMessageAsRead",{number:owner,messageId:"x"}],
    ["markChatUnread",{number:owner}],
  ];
  for (const [tool,args] of disallowed) await blocked(tool,args);
  assert.equal((await post(event(owner,"before","privado"),TOKEN)).status,401);
  assert.equal((await post(event(owner,"before","privado"))).status,200);
  const status = await ok("getInstanceStatus",{});
  assert.equal(status.state,"open");
});

test("somente contatos/tarefa autorizados; limites e deduplicação",async()=>{
  const started = await ok("startConversation",{number:owner,goal:"Consultar disponibilidade",durationMinutes:10});
  assert.equal(started.number,owner);
  await blocked("startConversation",{number:owner,goal:"Mudar objetivo",durationMinutes:10});
  await blocked("startConversation",{number:another,goal:"Longa",durationMinutes:61});
  assert.equal((await ok("getPendingMessages",{number:owner})).messages.length,0);
  await post(event(outside,"outside","não guardar"));
  await post(event(owner,"wrong-instance","não guardar",{instance:"other"}));
  await post(event(owner,"old","não guardar",{when:Math.floor(Date.now()/1000)-600}));
  await post(event(owner,"group","não guardar",{remoteJid:"12345@g.us"}));
  await post(event(owner,"lid","não guardar",{remoteJid:"12345@lid"}));
  await post(event(owner,"in-1","Olá! 😊"));
  await post(event(owner,"in-1","duplicado"));
  await post(event(owner,"in-lid","resposta com LID",{remoteJid:"12345@lid",remoteJidAlt:jid(owner)}));
  const result = await ok("getPendingMessages",{number:owner});
  assert.deepEqual(result.messages.map(m=>m.id).sort(),["in-1","in-lid"]);
  assert.equal(result.messages.find(m=>m.id==="in-1").text,"Olá! 😊");
  assert.doesNotMatch(JSON.stringify(result),/DO-NOT-STORE|não guardar|privado/);
  await blocked("getPendingMessages",{number:outside});
  await ok("startConversation",{number:another,goal:"Outra tarefa",durationMinutes:10});
  await blocked("startConversation",{number:outside,goal:"Excedente",durationMinutes:10});
  await blocked("replyToMessage",{number:another,messageId:"in-1",text:"cross contact"});
});

test("ações WhatsApp são direcionadas ao contato ativo e mensagens conhecidas",async()=>{
  const reply = await ok("replyToMessage",{number:owner,messageId:"in-1",text:"Obrigado! 🙌"});
  assert.equal(reply.accepted,true);
  assert.equal(reply.quoteConfirmed,true);
  assert.equal(reply.requestedQuotedMessageId,"in-1");
  assert.equal((await ok("getConversationHistory",{number:owner})).messages.find(m=>m.id===reply.messageId).quotedId,"in-1");
  assert.equal(reply.status,"PENDING");
  const sent = calls.at(-1);
  assert.equal(sent.url,"/message/sendText/Pen");
  assert.deepEqual(sent.body,{number:owner,text:"Obrigado! 🙌",quoted:{key:{id:"in-1",remoteJid:jid(owner),fromMe:false},message:{conversation:"Olá! 😊"}}});
  assert.equal((await ok("getMessageStatus",{number:owner,messageId:reply.messageId})).status,"PENDING");
  await post({event:"messages.update",instance:"Pen",data:{keyId:reply.messageId,remoteJid:jid(owner),fromMe:true,status:"READ"}});
  assert.equal((await ok("getMessageStatus",{number:owner,messageId:reply.messageId})).status,"READ");
  await post({event:"messages.update",instance:"Pen",data:{keyId:reply.messageId,remoteJid:jid(owner),fromMe:true,status:"DELIVERY_ACK"}});
  assert.equal((await ok("getMessageStatus",{number:owner,messageId:reply.messageId})).status,"READ");
  await ok("sendReaction",{number:owner,messageId:"in-1",emoji:"❤️"});
  assert.deepEqual(calls.at(-1).body,{key:{id:"in-1",remoteJid:jid(owner),fromMe:false},reaction:"❤️"});
  await ok("removeReaction",{number:owner,messageId:"in-1"});
  assert.equal(calls.at(-1).body.reaction,"");
  await ok("sendPresence",{number:owner,presence:"composing",durationMs:500});
  assert.deepEqual(calls.at(-1).body,{number:owner,presence:"composing",delay:500});
  await ok("markMessageAsRead",{number:owner,messageId:"in-1"});
  assert.equal(calls.at(-1).url,"/chat/markMessageAsRead/Pen");
  await blocked("editMessage",{number:owner,messageId:"in-1",text:"não editar mensagem recebida"});
  await blocked("deleteMessageForEveryone",{number:owner,messageId:"in-1"});
  await post(event(owner,"device-out","Mensagem enviada manualmente",{fromMe:true,eventName:"send.message"}));
  await blocked("editMessage",{number:owner,messageId:"device-out",text:"não alterar manual"});
  await blocked("deleteMessageForEveryone",{number:owner,messageId:"device-out"});
  await ok("editMessage",{number:owner,messageId:reply.messageId,text:"Obrigado!"});
  assert.equal(calls.at(-1).url,"/chat/updateMessage/Pen");
  await ok("deleteMessageForEveryone",{number:owner,messageId:reply.messageId});
  assert.equal(calls.at(-1).method,"DELETE");
  await ok("archiveChat",{number:owner,shouldArchive:false});
  assert.equal(calls.at(-1).body.archive,false);
  await blocked("sendTextMessage",{number:owner,text:"quote invalid",options:{quotedMessageId:"not-known"}});
  await blocked("sendMedia",{number:owner,mediaType:"image",url:"http://127.0.0.1/private"});
  await ok("sendMedia",{number:owner,mediaType:"image",url:"https://example.com/test.png"});
  assert.equal(calls.at(-1).body.mediatype,"image");
  const ack = await ok("acknowledgeMessages",{number:owner,messageIds:["in-1"]});
  assert.equal(ack.acknowledged,1);
  assert.deepEqual((await ok("getPendingMessages",{number:owner})).messages.map(m=>m.id),["in-lid"]);
  await post(event(owner,"in-1","duplicado depois do ack"));
  assert.deepEqual((await ok("getPendingMessages",{number:owner})).messages.map(m=>m.id),["in-lid"]);
  await post({event:"messages.edited",instance:"Pen",data:{key:{id:"in-1",remoteJid:jid(owner),fromMe:false},editedMessage:{conversation:"Texto alterado"}}});
  const edited = (await ok("getPendingMessages",{number:owner})).messages.find(m=>m.id==="in-1");
  assert.equal(edited.text,"Texto alterado");
  await post({event:"messages.delete",instance:"Pen",data:{id:"in-1",remoteJid:jid(owner),fromMe:false,status:"DELETED"}});
  assert.equal((await ok("getPendingMessages",{number:owner})).messages.find(m=>m.id==="in-1").kind,"deleted");
});

test("citação preserva identidade de remetente e informa falha sem reenvio", async()=>{
  // O id de LID foi capturado de mensagem autorizada, não inventado pelo agente.
  const lid = await ok("replyToMessage",{number:owner,messageId:"in-lid",text:"Citando LID"});
  assert.equal(lid.quoteConfirmed,true);
  assert.deepEqual(calls.at(-1).body.quoted.key,{id:"in-lid",remoteJid:"12345@lid",fromMe:false});
  const own = await ok("sendTextMessage",{number:owner,text:"mensagem própria"});
  quoteResponseMode = "nested";
  try {
    const selfQuote = await ok("sendTextMessage",{number:owner,text:"Citar a própria",options:{quotedMessageId:own.messageId,delay:0}});
    assert.equal(selfQuote.quoteConfirmed,true);
    assert.deepEqual(calls.at(-1).body.quoted.key,{id:own.messageId,remoteJid:jid(owner),fromMe:true});
    assert.equal((await ok("getConversationHistory",{number:owner})).messages.find(m=>m.id===selfQuote.messageId).quotedId,own.messageId);
    for(const mode of ["missing","wrong"]) {
      quoteResponseMode = mode;
      const before = calls.length;
      const result = await ok("replyToMessage",{number:owner,messageId:"in-lid",text:"Teste sem confirmação"});
      assert.equal(result.accepted,true);
      assert.equal(result.quoteConfirmed,false);
      assert.match(result.warning,/não confirmou a citação/);
      assert.equal(calls.length,before+1);
    }
  } finally {
    quoteResponseMode = "flat";
  }
  await blocked("replyToMessage",{number:owner,messageId:"in-1",text:"Mensagem excluída"});
});

test("bloqueio/desbloqueio exige sessão e declaração explícita de autorização",async()=>{
  for(const name of ["blockContact","unblockContact"]) {
    await blocked(name,{number:outside,ownerAuthorized:true});
    await blocked(name,{number:owner});
    await blocked(name,{number:owner,ownerAuthorized:false});
    const status = name === "blockContact" ? "block" : "unblock";
    const result = await ok(name,{number:owner,ownerAuthorized:true});
    assert.equal(result.confirmed,true);
    assert.equal(result.requestedStatus,status);
    assert.equal(calls.at(-1).url,"/chat/updateBlockStatus/Pen");
    assert.deepEqual(calls.at(-1).body,{number:owner,status});
  }
});

test("mídias normais apenas de sessão e sem base64 persistido; não lê visualização única",async()=>{
  await post(event(owner,"img","",{message:{imageMessage:{mimetype:"image/png",caption:"foto",base64:"secret-image",fileLength:5}}}));
  await post(event(owner,"once","",{message:{viewOnceMessage:{message:{imageMessage:{caption:"privado"}}}}}));
  const history = await ok("getConversationHistory",{number:owner});
  assert.doesNotMatch(JSON.stringify(history),/secret-image|privado/);
  const result = await call("getMessageMedia",{number:owner,messageId:"img"});
  assert.notEqual(result.isError,true);
  assert.equal(result.content[1].type,"image");
  assert.deepEqual(calls.at(-1).body,{message:{key:{id:"img",remoteJid:jid(owner),fromMe:false}},convertToMp4:false});
  await blocked("getMessageMedia",{number:owner,messageId:"once"});
  await blocked("replyToMessage",{number:owner,messageId:"once",text:"não citar"});
  const reply = await ok("replyToMessage",{number:owner,messageId:"img",text:"Foto recebida"});
  assert.equal(reply.quoteConfirmed,true);
  assert.deepEqual(calls.at(-1).body.quoted,{key:{id:"img",remoteJid:jid(owner),fromMe:false}});
  await blocked("getMessageMedia",{number:another,messageId:"img"});
});

test("encerramento apaga fila e bloqueia todas as ações; novas sessões não herdam histórico",async()=>{
  assert.equal((await ok("endConversation",{number:owner})).closed,true);
  await post(event(owner,"after","fora da tarefa"));
  await blocked("getConversationHistory",{number:owner});
  await blocked("sendTextMessage",{number:owner,text:"sem sessão"});
  await blocked("sendReaction",{number:owner,messageId:"in-1",emoji:"😊"});
  await ok("startConversation",{number:owner,goal:"Nova tarefa",durationMinutes:10});
  assert.equal((await ok("getConversationHistory",{number:owner})).messages.length,0);
});

test("long-poll HTTP retorna após webhook autorizado, sem consultar Evolution e sem consumir fila",async()=>{
  await blocked("waitForPendingMessages",{number:owner,timeoutSeconds:61});
  await blocked("waitForPendingMessages",{number:owner,timeoutSeconds:0});
  await blocked("waitForPendingMessages",{number:outside,timeoutSeconds:1});
  const before = calls.length;
  let returned = false;
  const waiting = ok("waitForPendingMessages",{number:owner,timeoutSeconds:5,limit:1}).then(value=>{returned=true;return value;});
  await delay(80);
  await post(event(owner,"bad-token","não guardar"),TOKEN);
  await post(event(outside,"other","não guardar"));
  await post(event(another,"other-known","outra sessão"));
  await post(event(owner,"outgoing","mensagem própria",{fromMe:true,eventName:"send.message"}));
  assert.equal(returned,false);
  await post(event(owner,"wait-in","Resposta por webhook"));
  const result = await waiting;
  assert.equal(result.status,"messages");
  assert.equal(result.timedOut,false);
  assert.deepEqual(result.messages.map(m=>m.id),["wait-in"]);
  assert.equal(calls.length,before);
  const immediate = await ok("waitForPendingMessages",{number:owner,timeoutSeconds:5});
  assert.equal(immediate.status,"messages");
  assert.deepEqual(immediate.messages.map(m=>m.id),["wait-in"]);
  await ok("acknowledgeMessages",{number:owner,messageIds:["wait-in"]});
  assert.deepEqual((await ok("getPendingMessages",{number:owner})).messages,[]);
  const timeout = await ok("waitForPendingMessages",{number:owner,timeoutSeconds:1});
  assert.equal(timeout.status,"timeout");
  assert.equal(timeout.timedOut,true);
  assert.deepEqual(timeout.messages,[]);
});

test("long-poll não atravessa fechamento/reabertura da sessão e mantém servidor disponível",async()=>{
  const waiting = ok("waitForPendingMessages",{number:owner,timeoutSeconds:5});
  await delay(80);
  // A mesma sessão não acumula requisições longas paralelas.
  const duplicate = await blocked("waitForPendingMessages",{number:owner,timeoutSeconds:1});
  assert.match(duplicate.content[0].text,/Já existe uma espera/);
  await ok("endConversation",{number:owner});
  await ok("startConversation",{number:owner,goal:"Outra tarefa",durationMinutes:10});
  await post(event(owner,"new-wait","Nova sessão"));
  const result = await waiting;
  assert.equal(result.status,"session_ended");
  assert.deepEqual(result.messages,[]);
  assert.deepEqual((await ok("getPendingMessages",{number:owner})).messages.map(m=>m.id),["new-wait"]);
  await ok("acknowledgeMessages",{number:owner,messageIds:["new-wait"]});
});

test("long-poll libera espera ao desconectar requisição HTTP",async()=>{
  const transient = new Client({name:"disconnect-test",version:"1"});
  await transient.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {requestInit:{headers:{Authorization:`Bearer ${TOKEN}`}}}));
  const waiting = transient.callTool({name:"waitForPendingMessages",arguments:{number:owner,timeoutSeconds:5}}).catch(()=>null);
  await delay(80);
  const duplicate = await blocked("waitForPendingMessages",{number:owner,timeoutSeconds:1});
  assert.match(duplicate.content[0].text,/Já existe uma espera/);
  await transient.close();
  await waiting;
  await delay(80);
  const restarted = ok("waitForPendingMessages",{number:owner,timeoutSeconds:3});
  await delay(80);
  await post(event(owner,"after-disconnect","Retorno"));
  assert.equal((await restarted).status,"messages");
});

test("long-poll reage a edição pendente e cancela no encerramento, expiração ou abort",async()=>{
  const store = new ConversationStore(":memory:",5,2);
  try {
    store.start(owner,"teste",1);
    store.start(another,"outra",1);
    store.ingest(event(owner,"edited","original"),"Pen");
    store.acknowledge(owner,["edited"]);
    let waiting = store.waitForPendingMessages(owner,60);
    await assert.rejects(store.waitForPendingMessages(owner,60),/Já existe uma espera/);
    store.ingest({event:"messages.edited",instance:"Pen",data:{key:{id:"edited",remoteJid:jid(owner),fromMe:false},editedMessage:{conversation:"alterado"}}},"Pen");
    assert.equal((await waiting).messages[0].text,"alterado");
    store.acknowledge(owner,["edited"]);
    const controller = new AbortController();
    waiting = store.waitForPendingMessages(owner,60,30,controller.signal);
    const cancelled = assert.rejects(waiting,/cancelada/);
    controller.abort();
    await cancelled;
    waiting = store.waitForPendingMessages(owner,60);
    store.cleanup(Date.now()+120000);
    assert.equal((await waiting).status,"session_ended");
    store.start(owner,"reaberta",1);
    waiting = store.waitForPendingMessages(owner,60);
    const closed = assert.rejects(waiting,/Servidor encerrado/);
    store.close();
    await closed;
  } catch (error) {
    try { store.close(); } catch {}
    throw error;
  }
});

test("long-poll termina no prazo da sessão mesmo sem executar limpeza periódica",async t=>{
  const store = new ConversationStore(":memory:");
  const actualNow = Date.now;
  const clock = t.mock.method(Date,"now",()=>actualNow()-59_000);
  try {
    store.start(owner,"expira logo",1);
    clock.mock.restore();
    const result = await store.waitForPendingMessages(owner,60);
    assert.equal(result.status,"session_ended");
    assert.equal(result.timedOut,false);
    assert.deepEqual(result.messages,[]);
  } finally {
    clock.mock.restore();
    store.close();
  }
});

test("sessões persistem, expiram e descartam os dados; allowlist opcional",()=>{
  const path = join(directory,"restart.sqlite");
  let store = new ConversationStore(path,5,1,new Set([owner]));
  store.start(owner,"teste",1);
  assert.equal(store.ingest(event(owner,"persist","persistiu"),"Pen"),1);
  store.close();
  store = new ConversationStore(path,5,1,new Set([owner]));
  assert.equal(store.history(owner).messages[0].text,"persistiu");
  assert.throws(()=>store.start(another,"fora",1),/lista permitida/);
  store.cleanup(Date.now()+120000);
  assert.throws(()=>store.active(owner),/sem sessão/);
  store.start(owner,"novo",1);
  assert.equal(store.history(owner).messages.length,0);
  store.close();
});

test("sessão resolve JID canônico, recebe o telefone alternativo verificado e mantém long-poll",async()=>{
  await ok("endConversation",{number:owner});
  await ok("endConversation",{number:another});
  const invalid = await call("startConversation",{number:rejected,goal:"não verificado"});
  assert.equal(invalid.isError,true);
  assert.match(invalid.content[0].text,/não confirmou/);
  assert.deepEqual((await ok("listActiveConversations",{})),[]);
  const session = await ok("startConversation",{number:alias,goal:"Contato com número canônico",durationMinutes:10});
  assert.equal(session.number,alias);
  assert.equal(session.canonicalNumber,canonical);
  assert.deepEqual(calls.at(-1).body,{numbers:[alias]});
  assert.equal((await ok("checkWhatsAppNumber",{number:alias})).canonicalNumber,canonical);
  await blocked("startConversation",{number:canonical,goal:"não duplicar"});
  const overlap = await call("startConversation",{number:duplicateAlias,goal:"mesma pessoa"});
  assert.equal(overlap.isError,true);
  assert.match(overlap.content[0].text,/mesmo contato canônico/);
  await blocked("getPendingMessages",{number:duplicateAlias});
  const waiting = ok("waitForPendingMessages",{number:alias,timeoutSeconds:5});
  await delay(80);
  await post(event(canonical,"canonical-in","Resposta do número canônico"));
  const result = await waiting;
  assert.equal(result.status,"messages");
  assert.equal(result.session.id,session.id);
  assert.equal(result.messages[0].number,alias);
  assert.equal(result.messages[0].key.remoteJid,jid(canonical));
  assert.deepEqual((await ok("getPendingMessages",{number:canonical})).messages.map(m=>m.id),["canonical-in"]);
  const sent = await ok("replyToMessage",{number:alias,messageId:"canonical-in",text:"Resposta citada"});
  assert.equal(sent.quoteConfirmed,true);
  assert.equal(calls.at(-1).body.quoted.key.remoteJid,jid(canonical));
  assert.equal(calls.at(-1).body.number,canonical);
  await ok("acknowledgeMessages",{number:canonical,messageIds:["canonical-in"]});
  assert.deepEqual((await ok("getPendingMessages",{number:alias})).messages,[]);
  await ok("endConversation",{number:canonical});
  await blocked("getPendingMessages",{number:alias});
  await blocked("getPendingMessages",{number:canonical});
});

test("alias canônico persiste após reinício e não amplia a allowlist",()=>{
  const path = join(directory,"canonical.sqlite");
  let store = new ConversationStore(path,5,2,new Set([alias]));
  const session = store.start(alias,"teste",1,canonical);
  assert.equal(store.active(canonical).id,session.id);
  assert.throws(()=>store.start(canonical,"não acrescentar permissão",1),/lista permitida/);
  store.close();
  store = new ConversationStore(path,5,2,new Set([alias]));
  assert.equal(store.active(canonical).id,session.id);
  assert.equal(store.ingest(event(canonical,"alias-restart","recebido"),"Pen"),1);
  assert.equal(store.history(alias).messages[0].number,alias);
  assert.throws(()=>store.confirmCanonicalNumber(session,duplicateAlias),/identidade confirmada mudou/);
  assert.equal(store.ingest(event(duplicateAlias,"other","não guardar"),"Pen"),0);
  store.end(alias);
  assert.throws(()=>store.active(canonical),/sem sessão/);
  store.close();
});

test("migra sessão existente sem apagar fila; confirmação tardia vincula canônico sem conflito",()=>{
  const path = join(directory,"old-session.sqlite");
  const db = new DatabaseSync(path);
  db.exec("CREATE TABLE conversations (id TEXT PRIMARY KEY, number TEXT UNIQUE NOT NULL, goal TEXT NOT NULL, started_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)");
  db.prepare("INSERT INTO conversations VALUES (?,?,?,?,?)").run("legacy-id",alias,"tarefa antiga",Date.now()-1000,Date.now()+60000);
  db.close();
  const store = new ConversationStore(path,5,2);
  try {
    const session = store.active(alias);
    assert.equal(session.canonicalNumber,undefined);
    store.ingest(event(alias,"before-fix","mensagem existente"),"Pen");
    assert.equal(store.ingest(event(canonical,"old-no-match","não associar sem verificação"),"Pen"),0);
    store.start(canonical,"outra sessão",1);
    assert.throws(()=>store.confirmCanonicalNumber(session,canonical),/outra sessão ativa/);
    store.end(canonical);
    const confirmed = store.confirmCanonicalNumber(session,canonical);
    assert.equal(confirmed.id,session.id);
    assert.equal(confirmed.expiresAt,session.expiresAt);
    assert.equal(store.active(canonical).canonicalNumber,canonical);
    assert.equal(store.ingest(event(canonical,"after-fix","recebido"),"Pen"),1);
    assert.deepEqual(store.history(alias).messages.map(m=>m.id),["before-fix","after-fix"]);
  } finally { store.close(); }
});

test("configuração explícita do webhook: usa token distinto e não sobrescreve outro destino",async()=>{
  const url = "https://mcp.example.com/webhooks/evolution";
  function configure(url) {
    return new Promise((resolve,reject)=>{
      const child = spawn(process.execPath,["dist/configureWebhook.js"],{env:{...process.env,MCP_WEBHOOK_URL:url}});
      let output = "";
      child.stdout.on("data",chunk=>{output+=chunk});
      child.stderr.on("data",chunk=>{output+=chunk});
      child.on("error",reject);
      child.on("close",code=>resolve({code,output}));
    });
  }
  const successful = await configure(url);
  assert.equal(successful.code,0,successful.output);
  assert.equal(currentWebhook.url,url);
  assert.equal(currentWebhook.headers.Authorization,`Bearer ${WEBHOOK}`);
  assert.equal(currentWebhook.byEvents,false);
  assert.equal(currentWebhook.base64,false);
  assert.ok(currentWebhook.events.includes("MESSAGES_UPSERT"));
  assert.ok(currentWebhook.events.includes("MESSAGES_UPDATE"));
  assert.doesNotMatch(successful.output,new RegExp(WEBHOOK));
  const before = calls.filter(call=>call.url==="/webhook/set/Pen").length;
  const refused = await configure("https://outro.example.com/webhooks/evolution");
  assert.notEqual(refused.code,0);
  assert.match(refused.output,/outro destino/);
  assert.equal(calls.filter(call=>call.url==="/webhook/set/Pen").length,before);
});

after(async()=>{
  await client.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  mock.closeAllConnections();
  await new Promise(resolve=>mock.close(resolve));
  rmSync(directory,{recursive:true,force:true});
});
