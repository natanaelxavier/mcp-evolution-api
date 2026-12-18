// Testes de contrato (API simulada), alinhados à tag oficial 2.3.7.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

let observed;
let response = {};
let status = 200;
const mock = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks).toString();
  const url = new URL(req.url, "http://localhost");
  observed = { method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams),
    body: body ? JSON.parse(body) : undefined, apikey: req.headers.apikey };
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(response));
});
await new Promise(resolve => mock.listen(0, "127.0.0.1", resolve));
Object.assign(process.env, {
  EVOLUTION_API_URL: `http://127.0.0.1:${mock.address().port}`,
  EVOLUTION_API_KEY: "fake-key",
  EVOLUTION_API_INSTANCE: "Test Instance",
});
const { EvolutionApiService } = await import("../dist/services/evolutionApiService.js");
const service = new EvolutionApiService();
const instance = "Test%20Instance";
const number = "5500000000000";
const remoteJid = `${number}@s.whatsapp.net`;
const group = "12345@g.us";
const code = "A".repeat(22);
const key = { id: "test-id", remoteJid, fromMe: false };
const media = "https://example.invalid/file";
const privacy = { readreceipts:"all", profile:"contacts", status:"contacts", online:"match_last_seen", last:"contacts", groupadd:"contacts" };
const settings = {rejectCall:false,groupsIgnore:false,alwaysOnline:false,readMessages:false,readStatus:false,syncFullHistory:false};
const webhook = { enabled:true, url:"https://example.invalid", events:["MESSAGES_UPSERT"] };
const typebot = {enabled:true,url:media,typebot:"test",triggerType:"none"};
const chatwoot = {enabled:true,url:media,accountId:"1",token:"fake",signMsg:false,reopenConversation:false,conversationPending:false};
const contact = {fullName:"Test", wuid:number, phoneNumber:number};
const participants = [number];
// Cada rota, método e payload esperados vêm dos routers/DTOs/schema da versão.
const cases = [
  ["getApiInfo", [], "GET", "/", undefined, {}, {version:"2.3.7",status:200}],
  ["getInstanceStatus", [], "GET", "instance/connectionState", undefined, {}, {instance:{instanceName:"Test Instance",state:"open"}}, {instanceName:"Test Instance",state:"open"}],
  ["createInstance", ["other"], "POST", "/instance/create", {instanceName:"other",integration:"WHATSAPP-BAILEYS"}],
  ["deleteInstance", [], "DELETE", "instance/delete"],
  ["restartInstance", [], "POST", "instance/restart"],
  ["setPresence", ["available"], "POST", "instance/setPresence",{presence:"available"}],
  ["logout", [], "DELETE", "instance/logout"],
  ["setWebhook", [webhook], "POST", "webhook/set", {webhook}],
  ["getWebhook", [], "GET", "webhook/find"],
  ["setSettings", [settings], "POST", "settings/set",settings],
  ["getSettings", [], "GET", "settings/find"],
  ["sendTextMessage", [{number,text:"Oi",options:{delay:0,linkPreview:false,quotedMessageId:"q",quotedKey:{id:"q",remoteJid:`${number}@s.whatsapp.net`,fromMe:false},quotedText:"original"}}], "POST", "message/sendText", {number,text:"Oi",delay:0,linkPreview:false,quoted:{key:{id:"q",remoteJid:`${number}@s.whatsapp.net`,fromMe:false},message:{conversation:"original"}}}],
  ["sendTemplate", [{number,template:{namespace:"old",name:"test",language:{code:"pt_BR"},components:[]}}], "POST", "message/sendTemplate", {number,name:"test",language:"pt_BR",components:[]}],
  ["sendStatus", [{status:{type:"text",content:"Test",allContacts:false,statusJidList:[number],options:{font:1}}}], "POST", "message/sendStatus", {type:"text",content:"Test",allContacts:false,statusJidList:[number],font:1}],
  ["sendMedia", [{number,media:{url:media,mediaType:"image",caption:"test"}}], "POST", "message/sendMedia",{number,media,mediatype:"image",caption:"test"}],
  ["sendAudio", [{number,audio:{url:media}}], "POST", "message/sendWhatsAppAudio",{number,audio:media}],
  ["sendAudio", [{number,audio:{url:media,ptt:false}}], "POST", "message/sendMedia",{number,media,mediatype:"audio"}],
  ["sendSticker", [{number,sticker:{url:media}}], "POST", "message/sendSticker",{number,sticker:media}],
  ["sendLocation", [{number,location:{lat:1,lng:2,title:"T",address:"A"}}], "POST", "message/sendLocation",{number,latitude:1,longitude:2,name:"T",address:"A"}],
  ["sendContact", [{number,contact}], "POST", "message/sendContact",{number,contact:[contact]}],
  ["sendReaction", [{reactionMessage:{key,reaction:"👍"}}], "POST", "message/sendReaction",{key,reaction:"👍"}],
  ["sendPoll", [{number,poll:{name:"?",options:["A","B"],multipleChoice:true}}], "POST", "message/sendPoll",{number,name:"?",values:["A","B"],selectableCount:2}],
  ["sendList", [{number,list:{title:"T",description:"D",buttonText:"B",sections:[{title:"S",rows:[{id:"r",title:"R"}]}]}}], "POST", "message/sendList",{number,title:"T",description:"D",buttonText:"B",sections:[{title:"S",rows:[{rowId:"r",title:"R"}]}]}],
  ["checkWhatsAppNumber", [{phone:number}], "POST", "chat/whatsappNumbers",{numbers:[number]}, {}, [{number,jid:remoteJid,exists:true}], {numbers:[{number,jid:remoteJid,exists:true}]}],
  ["markMessageAsRead", [key], "POST", "chat/markMessageAsRead",{readMessages:[key]}],
  ["archiveChat", [number,false], "POST", "chat/archiveChat",{chat:remoteJid,archive:false}],
  ["updateBlockStatus", [number,"block"], "POST", "chat/updateBlockStatus",{number,status:"block"}],
  ["updateBlockStatus", [number,"unblock"], "POST", "chat/updateBlockStatus",{number,status:"unblock"}],
  ["markChatUnread", [key,123], "POST", "chat/markChatUnread",{lastMessage:{key,messageTimestamp:123}}],
  ["getMedia", [key], "POST", "chat/getBase64FromMediaMessage",{message:{key},convertToMp4:false}],
  ["deleteMessageForEveryone", [key], "DELETE", "chat/deleteMessageForEveryone",key],
  ["sendPresence", ["composing",remoteJid,100], "POST", "chat/sendPresence",{number:remoteJid,presence:"composing",delay:100}],
  ["fetchProfilePictureUrl", [number], "POST", "chat/fetchProfilePictureUrl",{number}],
  ["fetchContacts", [], "POST", "chat/findContacts",{}, {}, [{remoteJid,pushName:"Test"}], {data:[{remoteJid,pushName:"Test"}]}],
  ["findMessages", [number,10,2,"id"], "POST", "chat/findMessages",{where:{key:{remoteJid,id:"id"}},offset:10,page:2}],
  ["findStatusMessages", [], "POST", "chat/findStatusMessage",{}],
  ["updateMessage", [key,"Edited"], "POST", "chat/updateMessage",{number:remoteJid,key,text:"Edited"}],
  ["fetchChats", [], "POST", "chat/findChats",{}, {}, [{remoteJid}], {data:[{remoteJid}]}],
  ["fetchBusinessProfile", [number], "POST", "chat/fetchBusinessProfile",{number}],
  ["fetchProfile", [], "POST", "chat/fetchProfile",{}],
  ["updateProfileName", ["Test"], "POST", "chat/updateProfileName",{name:"Test"}],
  ["updateProfileStatus", ["Test"], "POST", "chat/updateProfileStatus",{status:"Test"}],
  ["updateProfilePicture", [media], "POST", "chat/updateProfilePicture",{picture:media}],
  ["removeProfilePicture", [], "DELETE", "chat/removeProfilePicture"],
  ["fetchPrivacySettings", [], "GET", "chat/fetchPrivacySettings"],
  ["updatePrivacySettings", [privacy], "POST", "chat/updatePrivacySettings",privacy],
  ["createGroup", [{subject:"Test",participants}], "POST", "group/create",{subject:"Test",participants}],
  ["updateGroupPicture", ["12345",media], "POST", "group/updateGroupPicture",{groupJid:group,image:media}],
  ["updateGroupSubject", [group,"Test"], "POST", "group/updateGroupSubject",{groupJid:group,subject:"Test"}],
  ["updateGroupDescription", [group,"Test"], "POST", "group/updateGroupDescription",{groupJid:group,description:"Test"}],
  ["fetchInviteCode", [group], "GET", "group/inviteCode",undefined,{groupJid:group}],
  ["acceptInviteCode", [code], "GET", "group/acceptInviteCode",undefined,{inviteCode:code}],
  ["revokeInviteCode", [group], "POST", "group/revokeInviteCode",{groupJid:group}],
  ["sendGroupInvite", [group,[number],"Test"], "POST", "group/sendInvite",{groupJid:group,numbers:[number],description:"Test"}],
  ["findGroupByInviteCode", [code], "GET", "group/inviteInfo",undefined,{inviteCode:code}],
  ["findGroupByJid", [group], "GET", "group/findGroupInfos",undefined,{groupJid:group}],
  ["fetchAllGroups", [], "GET", "group/fetchAllGroups",undefined,{getParticipants:"false"},[{id:group,size:5}],{data:[{id:group,size:5}]}],
  ["findGroupMembers", [group], "GET", "group/participants",undefined,{groupJid:group}],
  ["updateGroupMembers", [{groupJid:group,action:"add",participants}], "POST", "group/updateParticipant",{groupJid:group,action:"add",participants}],
  ["updateGroupSetting", [{groupJid:group,setting:"locked"}], "POST", "group/updateSetting",{groupJid:group,action:"locked"}],
  ["toggleEphemeral", [group,86400], "POST", "group/toggleEphemeral",{groupJid:group,expiration:86400}],
  ["leaveGroup", [group], "DELETE", "group/leaveGroup",undefined,{groupJid:group}],
  ["setTypebot", [typebot], "POST", "typebot/create",typebot],
  ["startTypebot", [number,media,"test"], "POST", "typebot/start",{remoteJid,url:media,typebot:"test"}],
  ["findTypebot", [], "GET", "typebot/find"],
  ["changeTypebotStatus", [remoteJid,"paused"], "POST", "typebot/changeStatus",{remoteJid,status:"paused"}],
  ["setChatwoot", [chatwoot], "POST", "chatwoot/set",chatwoot],
  ["findChatwoot", [], "GET", "chatwoot/find"],
];

for (const [name,args,method,path,body,query={},mockResponse={},expected] of cases) {
  test(`Evolution 2.3.7: ${name} (${method} ${path})`, async () => {
    response = mockResponse;
    status = 200;
    const result = await service[name](...args);
    assert.deepEqual(observed,{method,path:path.startsWith("/")?path:`/${path}/${instance}`,query,body,apikey:"fake-key"});
    if (expected !== undefined) assert.deepEqual(result,expected);
  });
}

test("404 informa rota e nome da instância, sem afirmar que está desconectada", async () => {
  status = 404;
  response = { error:"Not Found", secret:"never-leak-this" };
  await assert.rejects(service.sendTextMessage({number,text:"fake"}), error => {
    assert.match(error.message,/HTTP 404/);
    assert.match(error.message,/nome da instância/);
    assert.doesNotMatch(error.message,/never-leak-this|fake-key/);
    return true;
  });
  status = 200;
  response = { instance: { instanceName:"Test Instance" } };
  await assert.rejects(service.getInstanceStatus(), /não retornou o estado/);
});

after(async () => {
  mock.closeAllConnections();
  await new Promise(resolve => mock.close(resolve));
});
