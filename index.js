
require("dotenv").config();

const {
  Client, GatewayIntentBits, Partials, PermissionFlagsBits, ChannelType,
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  SlashCommandBuilder, REST, Routes
} = require("discord.js");
const fs = require("fs");
const path = require("path");

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID || "";

if (!TOKEN || !CLIENT_ID) {
  console.error("DISCORD_TOKEN ve CLIENT_ID .env dosyasinda olmali.");
  process.exit(1);
}

const DATA = path.join(__dirname, "data");
if (!fs.existsSync(DATA)) fs.mkdirSync(DATA);

const files = [
  "settings","warns","afk","tickets","giveaways","reminders",
  "customCommands","reactionRoles","suggestions","levels","economy"
];

for (const n of files) {
  const p = path.join(DATA, n + ".json");
  if (!fs.existsSync(p)) fs.writeFileSync(p, "{}", "utf8");
}

const db = {
  get(n) { return JSON.parse(fs.readFileSync(path.join(DATA,n+".json"),"utf8")); },
  set(n,v) { fs.writeFileSync(path.join(DATA,n+".json"), JSON.stringify(v,null,2),"utf8"); }
};

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildVoiceStates
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction]
});

const RANKS = [
  ["Private", "#4B5563"], ["Private First Class", "#6B7280"],
  ["Lance Corporal", "#7C8A3A"], ["Corporal", "#A3A847"],
  ["Sergeant", "#3B82F6"], ["Staff Sergeant", "#2563EB"],
  ["First Sergeant", "#1D4ED8"], ["Master Sergeant", "#1E40AF"],
  ["Second Lieutenant", "#22C55E"], ["First Lieutenant", "#16A34A"],
  ["Captain", "#15803D"], ["Major", "#166534"],
  ["Lieutenant Colonel", "#7C3AED"], ["Colonel", "#6D28D9"]
];
const RANK_NAMES = RANKS.map(x=>x[0]);

function guildSettings(g) {
  const all = db.get("settings");
  all[g.id] ||= {};
  db.set("settings", all);
  return all[g.id];
}
function saveSettings(g,s) {
  const all=db.get("settings"); all[g.id]=s; db.set("settings",all);
}
function admin(i) {
  return i.memberPermissions?.has(PermissionFlagsBits.Administrator);
}
function staff(i) {
  return i.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ||
         i.memberPermissions?.has(PermissionFlagsBits.ManageMessages) ||
         admin(i);
}
function findRole(g,n) { return g.roles.cache.find(r=>r.name===n); }
function rankRoles(g) { return RANK_NAMES.map(n=>findRole(g,n)).filter(Boolean); }
function mentionRole(id) { return id ? `<@&${id}>` : "Kapali"; }

async function log(g,title,text) {
  const s=guildSettings(g);
  const ch=s.logChannel ? g.channels.cache.get(s.logChannel) : null;
  if (!ch) return;
  ch.send({embeds:[new EmbedBuilder().setTitle(title).setDescription(text).setTimestamp()]}).catch(()=>{});
}

async function setupRanks(g) {
  const me=await g.members.fetchMe();
  if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) throw new Error("Botta Rolleri Yonet yetkisi yok.");
  for (const [name,color] of RANKS) {
    let r=findRole(g,name);
    if (!r) r=await g.roles.create({name,color,mentionable:true,reason:"ÖKK Bot rank kurulumu"});
    else await r.setColor(color).catch(()=>{});
  }
}

const categories = {
  "BILGI KANALLARI": [
    ["rules","text"],["black-list","text"],["who-we-are","text"],["ranks","text"],
    ["combat-logs","text"],["hall-of-shame-and-fame","text"],["leaderboard","text"],["members","text"],["medals","text"]
  ],
  "DUYURULAR": [
    ["chief-announcement","text"],["member-announcement","text"],["general-decree","text"],
    ["deployment-announcement","text"],["media-sharing","text"],["strike-announcement","text"],
    ["event-announcement","text"],["fa-announcement","text"],["voting-announcement","text"]
  ],
  "WG'S": [["wgs-tactics","text"],["wg1","text"],["wg2","text"],["wg3","text"]],
  "SOSYAL": [["chat","text"],["visual","text"],["bot-command","text"],["q-a","text"],["clips","text"]],
  "PERSONEL": [["role-request","text"],["leave-request","text"],["inactivity-request","text"],
    ["inactivity-cancelled","text"],["deployment-excuse","text"],["deployment-logs","text"]],
  "TROOPS": [["scorpion","text"],["hawk-division","text"],["hunters","text"],["kara-engerek","text"],["scrim-squad","text"]],
  "SES": [["no-mic","voice"],["BRIFING","voice"],["VC-1","voice"],["VC-2","voice"],["VC-3","voice"],["OP-1","voice"],["OP-2","voice"],["OP-3","voice"]]
};

async function ensureChannel(g, categoryName, channelName, type) {
  let cat=g.channels.cache.find(c=>c.type===ChannelType.GuildCategory && c.name===categoryName);
  if (!cat) cat=await g.channels.create({name:categoryName,type:ChannelType.GuildCategory});
  let ch=g.channels.cache.find(c=>c.name===channelName && c.parentId===cat.id);
  if (!ch) ch=await g.channels.create({
    name:channelName,
    type:type==="voice"?ChannelType.GuildVoice:ChannelType.GuildText,
    parent:cat.id
  });
  return ch;
}

async function setupServer(g) {
  await setupRanks(g);
  for (const [cat, chans] of Object.entries(categories))
    for (const [name,type] of chans) await ensureChannel(g,cat,name,type);

  let ticketCat=g.channels.cache.find(c=>c.type===ChannelType.GuildCategory && c.name==="TICKET");
  if (!ticketCat) ticketCat=await g.channels.create({name:"TICKET",type:ChannelType.GuildCategory});

  const s=guildSettings(g);
  s.setupDone=true;
  s.ticketCategory=ticketCat.id;
  s.logChannel=s.logChannel || (g.channels.cache.find(c=>c.name==="combat-logs")?.id);
  saveSettings(g,s);
  return ticketCat;
}

function slash(name,desc) { return new SlashCommandBuilder().setName(name).setDescription(desc); }
const C=[];

C.push(
 slash("yardim","Botun tüm sistemlerini gösterir."),
 slash("ping","Bot gecikmesini gösterir."),
 slash("sunucu-bilgi","Sunucu bilgilerini gösterir."),
 slash("kullanici-bilgi","Kullanıcı bilgilerini gösterir.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı")),
 slash("avatar","Avatar gösterir.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı")),
 slash("sunucu-kur","Delta Bot kanal ve rütbe yapısını otomatik kurar.").setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
 slash("rank-kur","Rütbeleri oluşturur ve renklendirir.").setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
 slash("rankler","Rütbeleri listeler."),
 slash("rank","Kullanıcıya rütbe verir.")
   .addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı").setRequired(true))
   .addStringOption(o=>{o.setName("rutbe").setDescription("Rütbe").setRequired(true); RANK_NAMES.forEach(x=>o.addChoices({name:x,value:x})); return o;}),
 slash("rank-al","Kullanıcının rütbesini alır.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı").setRequired(true)),
 slash("terfi","Bir üst rütbeye çıkarır.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı").setRequired(true)),
 slash("tenzil","Bir alt rütbeye indirir.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı").setRequired(true)),
 slash("ban","Kullanıcıyı banlar.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı").setRequired(true)).addStringOption(o=>o.setName("sebep").setDescription("Sebep")),
 slash("unban","Ban kaldırır.").addStringOption(o=>o.setName("id").setDescription("Kullanıcı ID").setRequired(true)),
 slash("kick","Kullanıcıyı atar.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı").setRequired(true)).addStringOption(o=>o.setName("sebep").setDescription("Sebep")),
 slash("timeout","Timeout verir.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı").setRequired(true)).addIntegerOption(o=>o.setName("dakika").setDescription("Dakika").setRequired(true).setMinValue(1).setMaxValue(40320)),
 slash("untimeout","Timeout kaldırır.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı").setRequired(true)),
 slash("warn","Uyarı verir.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı").setRequired(true)).addStringOption(o=>o.setName("sebep").setDescription("Sebep")),
 slash("warnings","Uyarıları gösterir.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı").setRequired(true)),
 slash("warn-sil","Uyarı siler.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı").setRequired(true)).addIntegerOption(o=>o.setName("numara").setDescription("Numara").setRequired(true)),
 slash("clear","Mesaj siler.").addIntegerOption(o=>o.setName("miktar").setDescription("1-100").setRequired(true).setMinValue(1).setMaxValue(100)),
 slash("slowmode","Slowmode ayarlar.").addIntegerOption(o=>o.setName("saniye").setDescription("0-21600").setRequired(true).setMinValue(0).setMaxValue(21600)),
 slash("lock","Kanalı kilitler."), slash("unlock","Kanalı açar."),
 slash("rol-ver","Rol verir.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı").setRequired(true)).addRoleOption(o=>o.setName("rol").setDescription("Rol").setRequired(true)),
 slash("rol-al","Rol alır.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı").setRequired(true)).addRoleOption(o=>o.setName("rol").setDescription("Rol").setRequired(true)),
 slash("nick","Nick değiştirir.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı").setRequired(true)).addStringOption(o=>o.setName("isim").setDescription("Yeni isim").setRequired(true)),
 slash("duyuru","Embed duyuru gönderir.").addStringOption(o=>o.setName("baslik").setDescription("Başlık").setRequired(true)).addStringOption(o=>o.setName("metin").setDescription("Metin").setRequired(true)),
 slash("embed","Embed mesaj gönderir.").addStringOption(o=>o.setName("baslik").setDescription("Başlık").setRequired(true)).addStringOption(o=>o.setName("metin").setDescription("Metin").setRequired(true)),
 slash("say","Mesaj gönderir.").addStringOption(o=>o.setName("metin").setDescription("Metin").setRequired(true)),
 slash("anket","Anket oluşturur.").addStringOption(o=>o.setName("soru").setDescription("Soru").setRequired(true)),
 slash("ticket-panel","Ticket paneli gönderir."),
 slash("ticket-kapat","Ticket kapatır."), slash("ticket-claim","Ticketi üstlenir."), slash("ticket-unclaim","Üstlenmeyi kaldırır."),
 slash("ticket-ekle","Ticketa kullanıcı ekler.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı").setRequired(true)),
 slash("ticket-cikar","Tickettan kullanıcı çıkarır.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı").setRequired(true)),
 slash("ticket-isim","Ticket adını değiştirir.").addStringOption(o=>o.setName("isim").setDescription("Yeni isim").setRequired(true)),
 slash("log-kanali","Log kanalını ayarlar.").addChannelOption(o=>o.setName("kanal").setDescription("Kanal").setRequired(true)),
 slash("otorol","Otorol ayarlar.").addRoleOption(o=>o.setName("rol").setDescription("Rol").setRequired(true)),
 slash("otorol-kapat","Otorolü kapatır."),
 slash("hosgeldin","Hoş geldin kanalını ayarlar.").addChannelOption(o=>o.setName("kanal").setDescription("Kanal").setRequired(true)),
 slash("hosgeldin-kapat","Hoş geldini kapatır."),
 slash("automod","Automod aç/kapat.").addBooleanOption(o=>o.setName("durum").setDescription("Açık/Kapalı").setRequired(true)),
 slash("link-filtresi","Link filtresini aç/kapat.").addBooleanOption(o=>o.setName("durum").setDescription("Açık/Kapalı").setRequired(true)),
 slash("reklam-filtresi","Reklam filtresini aç/kapat.").addBooleanOption(o=>o.setName("durum").setDescription("Açık/Kapalı").setRequired(true)),
 slash("sunucu-ayarlari","Sunucu bot ayarlarını gösterir."),
 slash("afk","AFK ayarlar.").addStringOption(o=>o.setName("sebep").setDescription("Sebep")),
 slash("afk-al","AFK kaldırır."),
 slash("hatirlat","Hatırlatıcı kurar.").addIntegerOption(o=>o.setName("dakika").setDescription("Dakika").setRequired(true).setMinValue(1).setMaxValue(10080)).addStringOption(o=>o.setName("metin").setDescription("Metin").setRequired(true)),
 slash("cekilis","Çekiliş başlatır.").addIntegerOption(o=>o.setName("dakika").setDescription("Dakika").setRequired(true).setMinValue(1).setMaxValue(10080)).addStringOption(o=>o.setName("odul").setDescription("Ödül").setRequired(true)),
 slash("cekilis-bitir","Çekilişi bitirir.").addStringOption(o=>o.setName("mesaj-id").setDescription("Mesaj ID").setRequired(true)),
 slash("rol-panel","Butonlu rol paneli oluşturur.").addRoleOption(o=>o.setName("rol").setDescription("Rol").setRequired(true)).addStringOption(o=>o.setName("etiket").setDescription("Buton yazısı").setRequired(true)),
 slash("komut-ekle","Özel komut ekler.").addStringOption(o=>o.setName("isim").setDescription("Komut adı").setRequired(true)).addStringOption(o=>o.setName("cevap").setDescription("Cevap").setRequired(true)),
 slash("komut-sil","Özel komut siler.").addStringOption(o=>o.setName("isim").setDescription("Komut adı").setRequired(true)),
 slash("oneri-kanali","Öneri kanalını ayarlar.").addChannelOption(o=>o.setName("kanal").setDescription("Kanal").setRequired(true)),
 slash("oneri","Öneri gönderir.").addStringOption(o=>o.setName("metin").setDescription("Öneri").setRequired(true)),
 slash("istatistik","Bot/üye istatistiklerini gösterir."),
 slash("seviye","Kendi seviyeni gösterir.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı")),
 slash("leaderboard","Seviye sıralamasını gösterir."),
 slash("bakiye","Ekonomi bakiyesini gösterir.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı")),
 slash("gunluk","Günlük para alır."),
 slash("transfer","Para transfer eder.").addUserOption(o=>o.setName("kullanici").setDescription("Kullanıcı").setRequired(true)).addIntegerOption(o=>o.setName("miktar").setDescription("Miktar").setRequired(true).setMinValue(1)),
 slash("çal","Çalışarak para kazanır."),
 slash("kasa","Ekonomi bakiyeni gösterir.")
);

client.once("ready", async () => {
  try {
    const rest=new REST({version:"10"}).setToken(TOKEN);
    const body=C.map(x=>x.toJSON());
    if (GUILD_ID) {
      await rest.put(Routes.applicationGuildCommands(CLIENT_ID,GUILD_ID),{body});
      console.log(`${client.user.tag} aktif. ${body.length} komut sunucuya kaydedildi.`);
    } else {
      await rest.put(Routes.applicationCommands(CLIENT_ID),{body});
      console.log(`${client.user.tag} aktif. ${body.length} global komut kaydedildi.`);
      console.log("Global slash komutlar Discord'da görünmek için biraz zaman alabilir.");
    }
  } catch(e) { console.error("KOMUT KAYIT HATASI:",e); }
});

client.on("guildMemberAdd", async m=>{
  const s=guildSettings(m.guild);
  if(s.autorole) await m.roles.add(s.autorole).catch(()=>{});
  if(s.welcomeChannel) m.guild.channels.cache.get(s.welcomeChannel)?.send(`Hoş geldin ${m}!`).catch(()=>{});
  log(m.guild,"Üye Girişi",`${m.user.tag} sunucuya katıldı.`);
});

client.on("guildMemberRemove",m=>log(m.guild,"Üye Çıkışı",`${m.user?.tag||m.id} sunucudan ayrıldı.`));

client.on("messageCreate", async m=>{
  if(!m.guild || m.author.bot) return;

  const s=guildSettings(m.guild);
  const afk=db.get("afk");
  if(afk[m.author.id]) { delete afk[m.author.id]; db.set("afk",afk); }
  for(const u of m.mentions.users.values())
    if(afk[u.id]) m.reply(`**${u.tag}** AFK: ${afk[u.id].reason||"Belirtilmedi"}`).catch(()=>{});

  if(!m.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
    const link = /(https?:\/\/|www\.|discord\.gg\/)/i.test(m.content);
const ad = /(free\s*nitro|discord\.gg\/|t\.me\/|dm\s*me)/i.test(m.content);
    if(s.automod && ((s.linkFilter&&link)||(s.adFilter&&ad))) {
      await m.delete().catch(()=>{});
      await log(m.guild,"Filtre",`${m.author} tarafından filtrelenen mesaj silindi.`);
      return;
    }
  }

  const custom=db.get("customCommands");
  const answer=custom[m.guild.id]?.[m.content.toLowerCase()];
  if(answer) m.channel.send(answer).catch(()=>{});

  const lv=db.get("levels");
  lv[m.guild.id] ||= {};
  lv[m.guild.id][m.author.id] ||= {xp:0,level:1};
  lv[m.guild.id][m.author.id].xp += Math.floor(Math.random() * 8) + 5;

const cur = lv[m.guild.id][m.author.id];
const need = cur.level * 100;
  if(cur.xp>=need) {
    cur.xp-=need; cur.level++;
    m.channel.send(`${m.author} seviye atladı: **${cur.level}**`).catch(()=>{});
  }
  db.set("levels",lv);
});

async function createTicket(i) {
  const g=i.guild,s=guildSettings(g);
  const existing=g.channels.cache.find(c=>c.type===ChannelType.GuildText && c.topic===`ticket:${i.user.id}`);
  if(existing) return i.reply({content:`Zaten açık ticketin var: ${existing}`,ephemeral:true});

  const cat=s.ticketCategory ? g.channels.cache.get(s.ticketCategory) : null;
  const ch=await g.channels.create({
    name:`ticket-${i.user.username.toLowerCase().replace(/[^a-z0-9]/g,"").slice(0,18)}`,
    type:ChannelType.GuildText,
    parent:cat?.type===ChannelType.GuildCategory?cat.id:undefined,
    topic:`ticket:${i.user.id}`,
    permissionOverwrites:[
      {id:g.roles.everyone.id,deny:[PermissionFlagsBits.ViewChannel]},
      {id:i.user.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory]}
    ]
  });

  const row=new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("ticket_claim").setLabel("Üstlen").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("ticket_close").setLabel("Kapat").setStyle(ButtonStyle.Danger)
  );
  await ch.send({content:`${i.user} ticketin oluşturuldu.`,embeds:[
    new EmbedBuilder().setTitle("Destek Talebi").setDescription("Yetkili bekleyin.").setTimestamp()
  ],components:[row]});

  const t=db.get("tickets"); t[ch.id]={owner:i.user.id,claim:null}; db.set("tickets",t);
  await i.reply({content:`Ticket oluşturuldu: ${ch}`,ephemeral:true});
  log(g,"Ticket Açıldı",`${i.user.tag} -> ${ch.name}`);
}

async function closeTicket(i) {
  if(!i.channel?.name?.startsWith("ticket-")) return i.reply({content:"Bu komut ticket kanalında kullanılabilir.",ephemeral:true});
  if(!staff(i)) return i.reply({content:"Yetkin yok.",ephemeral:true});
  await i.reply({content:"Ticket kapatılıyor.",ephemeral:true});
  const t=db.get("tickets"); delete t[i.channel.id]; db.set("tickets",t);
  await log(i.guild,"Ticket Kapandı",`${i.user.tag} -> ${i.channel.name}`);
  setTimeout(()=>i.channel.delete().catch(()=>{}),1000);
}

client.on("interactionCreate", async i=>{
  try {
    if(i.isButton()) {
      if(i.customId==="open_ticket") return createTicket(i);
      if(i.customId==="ticket_close") return closeTicket(i);
      if(i.customId==="ticket_claim" || i.customId==="ticket_unclaim") {
        if(!staff(i)) return i.reply({content:"Yetkin yok.",ephemeral:true});
        const t=db.get("tickets");
        if(t[i.channel.id]) { t[i.channel.id].claim=i.customId==="ticket_claim"?i.user.id:null; db.set("tickets",t); }
        return i.reply(i.customId==="ticket_claim"?`${i.user} ticketi üstlendi.`:"Ticket üstlenmesi kaldırıldı.");
      }
      if(i.customId.startsWith("rr:")) {
        const id=i.customId.slice(3),r=i.guild.roles.cache.get(id);
        if(!r) return i.reply({content:"Rol bulunamadı.",ephemeral:true});
        if(i.member.roles.cache.has(id)) { await i.member.roles.remove(r); return i.reply({content:`${r} alındı.`,ephemeral:true}); }
        await i.member.roles.add(r); return i.reply({content:`${r} verildi.`,ephemeral:true});
      }
      return;
    }

    if(!i.isChatInputCommand()) return;
    const g=i.guild, n=i.commandName;

    if(n==="yardim") return i.reply({embeds:[new EmbedBuilder().setTitle("Delta Bot Bot").setDescription(
      "**Yönetim:** ban, unban, kick, timeout, warn, clear, slowmode, lock, unlock, rol-ver, rol-al, nick\n"+
      "**Rütbe:** rank-kur, rank, rank-al, terfi, tenzil, rankler\n"+
      "**Ticket:** ticket-panel, ticket-kapat, ticket-claim, ticket-unclaim, ticket-ekle, ticket-cikar, ticket-isim\n"+
      "**Sunucu:** sunucu-kur, log-kanali, otorol, hoşgeldin, automod, filtreler\n"+
      "**Topluluk:** anket, duyuru, öneri, çekiliş, rol-panel\n"+
      "**Eğlence/yardımcı:** afk, hatırlat, seviye, leaderboard, bakiye, günlük, transfer, çalış, kasa\n\nBaşvuru, eğitim ve operasyon modülleri bu sürümde yoktur."
    )],ephemeral:true});

    if(n==="ping") return i.reply(`Pong: **${client.ws.ping}ms**`);
    if(n==="sunucu-bilgi") return i.reply({embeds:[new EmbedBuilder().setTitle(g.name).addFields(
      {name:"Üyeler",value:String(g.memberCount),inline:true},
      {name:"Kanallar",value:String(g.channels.cache.size),inline:true},
      {name:"Roller",value:String(g.roles.cache.size),inline:true}
    ).setTimestamp()]});
    if(n==="kullanici-bilgi") {
      const u=i.options.getUser("kullanici")||i.user, m=await g.members.fetch(u.id);
      return i.reply({embeds:[new EmbedBuilder().setTitle(u.tag).setThumbnail(u.displayAvatarURL()).addFields(
        {name:"ID",value:u.id},{name:"Hesap",value:`<t:${Math.floor(u.createdTimestamp/1000)}:R>`},
        {name:"Sunucuya Katılım",value:m.joinedTimestamp?`<t:${Math.floor(m.joinedTimestamp/1000)}:R>`:"-"}
      )]});
    }
    if(n==="avatar") return i.reply((i.options.getUser("kullanici")||i.user).displayAvatarURL({size:1024}));

    if(n==="sunucu-kur") {
      if(!admin(i)) return i.reply({content:"Administrator yetkisi gerekli.",ephemeral:true});
      await i.deferReply({ephemeral:true}); await setupServer(g);
      return i.editReply("Sunucu kurulumu tamamlandı. Kategoriler, kanallar, ticket alanı ve rütbeler oluşturuldu.");
    }
    if(n==="rank-kur") {
      if(!admin(i)) return i.reply({content:"Administrator yetkisi gerekli.",ephemeral:true});
      await setupRanks(g); return i.reply("Rütbeler oluşturuldu ve renkleri ayarlandı.");
    }
    if(n==="rankler") return i.reply(
      "**EN-LISTED (ER/ERBAŞ)**\n"+RANK_NAMES.slice(0,4).join("\n")+
      "\n\n**NCO - ASTSUBAY**\n"+RANK_NAMES.slice(4,8).join("\n")+
      "\n\n**CO - SUBAY**\n"+RANK_NAMES.slice(8).join("\n")
    );

    if(["rank","rank-al","terfi","tenzil"].includes(n)) {
      if(!staff(i)) return i.reply({content:"Yetkin yok.",ephemeral:true});
      await setupRanks(g);
      const m=await g.members.fetch(i.options.getUser("kullanici").id), rs=rankRoles(g);
      let idx=rs.findIndex(r=>m.roles.cache.has(r.id));

      if(n==="rank") {
        const r=findRole(g,i.options.getString("rutbe"));
        if(!r) return i.reply("Rütbe bulunamadı.");
        await m.roles.remove(rs); await m.roles.add(r);
        return i.reply(`${m} -> **${r.name}**`);
      }
      if(n==="rank-al") { await m.roles.remove(rs); return i.reply(`${m} rütbesi alındı.`); }
      if(idx<0) return i.reply("Kullanıcının askeri rütbesi yok.");
      const next=n==="terfi"?idx-1:idx+1;
      if(next<0||next>=rs.length) return i.reply("Daha ileri rütbe yok.");
      await m.roles.remove(rs); await m.roles.add(rs[next]);
      return i.reply(`${m} -> **${rs[next].name}**`);
    }

    if(["ban","kick","timeout","untimeout","warn","warnings","warn-sil"].includes(n)) {
      if(!staff(i)) return i.reply({content:"Yetkin yok.",ephemeral:true});
      const u=i.options.getUser("kullanici");
      const m=u?await g.members.fetch(u.id).catch(()=>null):null;
      if(n==="ban"){if(!m)return i.reply("Kullanıcı bulunamadı.");await m.ban({reason:i.options.getString("sebep")||"Belirtilmedi"});await log(g,"Ban",`${u.tag} -> ${i.options.getString("sebep")||"Belirtilmedi"}`);return i.reply(`${u} banlandı.`);}
      if(n==="unban"){await g.members.unban(i.options.getString("id"));return i.reply("Ban kaldırıldı.");}
      if(n==="kick"){if(!m)return i.reply("Kullanıcı bulunamadı.");await m.kick(i.options.getString("sebep")||"Belirtilmedi");return i.reply(`${u} atıldı.`);}
      if(n==="timeout"){if(!m)return i.reply("Kullanıcı bulunamadı.");await m.timeout(i.options.getInteger("dakika")*60000);return i.reply(`${u} timeoutlandı.`);}
      if(n==="untimeout"){if(!m)return i.reply("Kullanıcı bulunamadı.");await m.timeout(null);return i.reply(`${u} timeout kaldırıldı.`);}
      const w=db.get("warns"); w[g.id] ||= {}; w[g.id][u.id] ||= [];
      if(n==="warn"){w[g.id][u.id].push({reason:i.options.getString("sebep")||"Belirtilmedi",by:i.user.id,at:Date.now()});db.set("warns",w);return i.reply(`${u} uyarıldı. Toplam: ${w[g.id][u.id].length}`);}
      if(n==="warnings"){const a=w[g.id]?.[u.id]||[];return i.reply(a.length?a.map((x,k)=>`**${k+1}.** ${x.reason}`).join("\n"):"Uyarı yok.");}
      const k=i.options.getInteger("numara")-1;if(!w[g.id]?.[u.id]?.[k])return i.reply("Uyarı bulunamadı.");w[g.id][u.id].splice(k,1);db.set("warns",w);return i.reply("Uyarı silindi.");
    }

    if(n==="clear"){if(!i.memberPermissions.has(PermissionFlagsBits.ManageMessages))return i.reply({content:"Yetkin yok.",ephemeral:true});await i.channel.bulkDelete(i.options.getInteger("miktar"),true);return i.reply({content:"Mesajlar silindi.",ephemeral:true});}
    if(n==="slowmode"){if(!i.memberPermissions.has(PermissionFlagsBits.ManageChannels))return i.reply({content:"Yetkin yok.",ephemeral:true});await i.channel.setRateLimitPerUser(i.options.getInteger("saniye"));return i.reply("Slowmode ayarlandı.");}
    if(n==="lock"||n==="unlock"){if(!i.memberPermissions.has(PermissionFlagsBits.ManageChannels))return i.reply({content:"Yetkin yok.",ephemeral:true});await i.channel.permissionOverwrites.edit(g.roles.everyone,{SendMessages:n==="lock"?false:null});return i.reply(n==="lock"?"Kanal kilitlendi.":"Kanal açıldı.");}
    if(n==="rol-ver"||n==="rol-al"){if(!i.memberPermissions.has(PermissionFlagsBits.ManageRoles))return i.reply({content:"Yetkin yok.",ephemeral:true});const m=await g.members.fetch(i.options.getUser("kullanici").id),r=i.options.getRole("rol");if(r.position>=g.members.me.roles.highest.position)return i.reply("Bot bu rolü yönetemiyor.");n==="rol-ver"?await m.roles.add(r):await m.roles.remove(r);return i.reply("İşlem tamamlandı.");}
    if(n==="nick"){if(!i.memberPermissions.has(PermissionFlagsBits.ManageNicknames))return i.reply({content:"Yetkin yok.",ephemeral:true});const m=await g.members.fetch(i.options.getUser("kullanici").id);await m.setNickname(i.options.getString("isim"));return i.reply("Nick değiştirildi.");}

    if(n==="duyuru"||n==="embed"){
      if(!i.memberPermissions.has(PermissionFlagsBits.ManageMessages))return i.reply({content:"Yetkin yok.",ephemeral:true});
      await i.channel.send({embeds:[new EmbedBuilder().setTitle(i.options.getString("baslik")).setDescription(i.options.getString("metin")).setTimestamp()]});
      return i.reply({content:"Gönderildi.",ephemeral:true});
    }
    if(n==="say"){if(!i.memberPermissions.has(PermissionFlagsBits.ManageMessages))return i.reply({content:"Yetkin yok.",ephemeral:true});await i.channel.send(i.options.getString("metin"));return i.reply({content:"Gönderildi.",ephemeral:true});}
    if(n==="anket"){if(!staff(i))return i.reply({content:"Yetkin yok.",ephemeral:true});const m=await i.channel.send(`**Anket:** ${i.options.getString("soru")}\n\nEvet: 👍\nHayır: 👎`);await m.react("👍");await m.react("👎");return i.reply({content:"Anket oluşturuldu.",ephemeral:true});}

    if(n==="ticket-panel"){
      if(!staff(i))return i.reply({content:"Yetkin yok.",ephemeral:true});
      const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("open_ticket").setLabel("Ticket Aç").setStyle(ButtonStyle.Primary));
      await i.channel.send({embeds:[new EmbedBuilder().setTitle("Destek Merkezi").setDescription("Destek almak için butona basın.")],components:[row]});
      return i.reply({content:"Panel gönderildi.",ephemeral:true});
    }
    if(["ticket-kapat","ticket-claim","ticket-unclaim","ticket-ekle","ticket-cikar","ticket-isim"].includes(n)) {
      if(n==="ticket-kapat") return closeTicket(i);
      if(!i.channel?.name?.startsWith("ticket-")||!staff(i))return i.reply({content:"Yetkin yok veya bu kanal ticket değil.",ephemeral:true});
      if(n==="ticket-claim"||n==="ticket-unclaim"){const t=db.get("tickets");if(t[i.channel.id])t[i.channel.id].claim=n==="ticket-claim"?i.user.id:null;db.set("tickets",t);return i.reply("İşlem tamamlandı.");}
      if(n==="ticket-ekle"||n==="ticket-cikar"){const u=i.options.getUser("kullanici");await i.channel.permissionOverwrites.edit(u.id,n==="ticket-ekle"?{ViewChannel:true,SendMessages:true,ReadMessageHistory:true}:{ViewChannel:null});return i.reply("İşlem tamamlandı.");}
      await i.channel.setName(i.options.getString("isim"));return i.reply("Ticket adı değiştirildi.");
    }

    if(n==="log-kanali"){if(!admin(i))return i.reply({content:"Administrator yetkisi gerekli.",ephemeral:true});const s=guildSettings(g);s.logChannel=i.options.getChannel("kanal").id;saveSettings(g,s);return i.reply("Log kanalı ayarlandı.");}
    if(n==="otorol"){if(!admin(i))return i.reply({content:"Administrator yetkisi gerekli.",ephemeral:true});const s=guildSettings(g);s.autorole=i.options.getRole("rol").id;saveSettings(g,s);return i.reply("Otorol ayarlandı.");}
    if(n==="otorol-kapat"){if(!admin(i))return i.reply({content:"Administrator yetkisi gerekli.",ephemeral:true});const s=guildSettings(g);delete s.autorole;saveSettings(g,s);return i.reply("Otorol kapatıldı.");}
    if(n==="hosgeldin"){if(!admin(i))return i.reply({content:"Administrator yetkisi gerekli.",ephemeral:true});const s=guildSettings(g);s.welcomeChannel=i.options.getChannel("kanal").id;saveSettings(g,s);return i.reply("Hoş geldin kanalı ayarlandı.");}
    if(n==="hosgeldin-kapat"){if(!admin(i))return i.reply({content:"Administrator yetkisi gerekli.",ephemeral:true});const s=guildSettings(g);delete s.welcomeChannel;saveSettings(g,s);return i.reply("Hoş geldin kapatıldı.");}
    if(["automod","link-filtresi","reklam-filtresi"].includes(n)){if(!admin(i))return i.reply({content:"Administrator yetkisi gerekli.",ephemeral:true});const s=guildSettings(g);const key=n==="automod"?"automod":n==="link-filtresi"?"linkFilter":"adFilter";s[key]=i.options.getBoolean("durum");saveSettings(g,s);return i.reply(`${key}: ${s[key]?"açık":"kapalı"}`);}
    if(n==="sunucu-ayarlari"){const s=guildSettings(g);return i.reply(`Log: ${s.logChannel?`<#${s.logChannel}>`:"Kapalı"}\nOtorol: ${mentionRole(s.autorole)}\nHoş geldin: ${s.welcomeChannel?`<#${s.welcomeChannel}>`:"Kapalı"}\nAutomod: ${s.automod?"Açık":"Kapalı"}\nLink filtresi: ${s.linkFilter?"Açık":"Kapalı"}\nReklam filtresi: ${s.adFilter?"Açık":"Kapalı"}`);}

    if(n==="afk"){const a=db.get("afk");a[i.user.id]={reason:i.options.getString("sebep")||"Belirtilmedi"};db.set("afk",a);return i.reply("AFK ayarlandı.");}
    if(n==="afk-al"){const a=db.get("afk");delete a[i.user.id];db.set("afk",a);return i.reply("AFK kaldırıldı.");}
    if(n==="hatirlat"){const a=db.get("reminders");const id=Date.now().toString();a[id]={channel:i.channel.id,user:i.user.id,text:i.options.getString("metin"),at:Date.now()+i.options.getInteger("dakika")*60000};db.set("reminders",a);return i.reply("Hatırlatıcı kuruldu.");}

    if(n==="cekilis"){
      if(!staff(i))return i.reply({content:"Yetkin yok.",ephemeral:true});
      const end=Date.now()+i.options.getInteger("dakika")*60000;
      const m=await i.channel.send({embeds:[new EmbedBuilder().setTitle("Çekiliş").setDescription(`Ödül: **${i.options.getString("odul")}**\n🎉 tepkisine basın.\nBitiş: <t:${Math.floor(end/1000)}:R>`)]});
      await m.react("🎉");
      const gdb=db.get("giveaways");gdb[m.id]={channel:i.channel.id,end,prize:i.options.getString("odul")};db.set("giveaways",gdb);
      return i.reply({content:"Çekiliş başlatıldı.",ephemeral:true});
    }
    if(n==="cekilis-bitir"){
      if(!staff(i))return i.reply({content:"Yetkin yok.",ephemeral:true});
      const m=await i.channel.messages.fetch(i.options.getString("mesaj-id")).catch(()=>null);if(!m)return i.reply("Mesaj bulunamadı.");
      const r=m.reactions.cache.get("🎉");const u=r?await r.users.fetch():new Map();const arr=[...u.values()].filter(x=>!x.bot);
      return i.reply(arr.length?`Kazanan: ${arr[Math.floor(Math.random()*arr.length)]}`:"Katılımcı yok.");
    }

    if(n==="rol-panel"){
      if(!staff(i))return i.reply({content:"Yetkin yok.",ephemeral:true});
      const r=i.options.getRole("rol");
      const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`rr:${r.id}`).setLabel(i.options.getString("etiket")).setStyle(ButtonStyle.Secondary));
      await i.channel.send({content:"Rol almak/almak istememek için butona basın.",components:[row]});
      return i.reply({content:"Rol paneli gönderildi.",ephemeral:true});
    }

    if(n==="komut-ekle"){if(!admin(i))return i.reply({content:"Administrator yetkisi gerekli.",ephemeral:true});const a=db.get("customCommands");a[g.id] ||= {};a[g.id][i.options.getString("isim").toLowerCase()]=i.options.getString("cevap");db.set("customCommands",a);return i.reply("Özel komut eklendi.");}
    if(n==="komut-sil"){if(!admin(i))return i.reply({content:"Administrator yetkisi gerekli.",ephemeral:true});const a=db.get("customCommands");if(a[g.id])delete a[g.id][i.options.getString("isim").toLowerCase()];db.set("customCommands",a);return i.reply("Özel komut silindi.");}

    if(n==="oneri-kanali"){if(!admin(i))return i.reply({content:"Administrator yetkisi gerekli.",ephemeral:true});const s=guildSettings(g);s.suggestionChannel=i.options.getChannel("kanal").id;saveSettings(g,s);return i.reply("Öneri kanalı ayarlandı.");}
    if(n==="oneri"){const s=guildSettings(g);const ch=s.suggestionChannel?g.channels.cache.get(s.suggestionChannel):i.channel;if(!ch)return i.reply("Öneri kanalı ayarlanmamış.");await ch.send({embeds:[new EmbedBuilder().setTitle("Yeni Öneri").setDescription(i.options.getString("metin")).setFooter({text:i.user.tag}).setTimestamp()]});return i.reply({content:"Önerin gönderildi.",ephemeral:true});}

    if(n==="istatistik")return i.reply(`Üye: **${g.memberCount}**\nKanal: **${g.channels.cache.size}**\nRol: **${g.roles.cache.size}**\nBot gecikmesi: **${client.ws.ping}ms**`);

    if(n==="seviye"||n==="leaderboard"){
      const lv=db.get("levels");const data=lv[g.id]||{};
      if(n==="seviye"){const u=i.options.getUser("kullanici")||i.user;const x=data[u.id]||{xp:0,level:1};return i.reply(`${u} — Seviye **${x.level}**, XP **${x.xp}**`);}
      const arr=Object.entries(data).sort((a,b)=>b[1].level-a[1].level||b[1].xp-a[1].xp).slice(0,10);
      return i.reply(arr.length?arr.map((x,k)=>`**${k+1}.** <@${x[0]}> — Seviye ${x[1].level} (${x[1].xp} XP)`).join("\n"):"Henüz seviye verisi yok.");
    }

    const money=db.get("economy");money[g.id] ||= {};
    function wallet(uid){money[g.id][uid] ||= {cash:0,lastDaily:0};return money[g.id][uid];}
    if(n==="bakiye"||n==="kasa"){const u=i.options.getUser("kullanici")||i.user;return i.reply(`${u} bakiyesi: **${wallet(u.id).cash}**`);}
    if(n==="gunluk"){const w=wallet(i.user.id);if(Date.now()-w.lastDaily<86400000)return i.reply("Günlük paranı zaten aldın.");w.cash+=500;w.lastDaily=Date.now();db.set("economy",money);return i.reply("Günlük **500** kazandın.");}
    if(n==="çal"){const w=wallet(i.user.id),gain=Math.floor(Math.random()*301)+100;w.cash+=gain;db.set("economy",money);return i.reply(`Çalıştın ve **${gain}** kazandın.`);}
    if(n==="transfer"){const to=i.options.getUser("kullanici"),amount=i.options.getInteger("miktar"),a=wallet(i.user.id),b=wallet(to.id);if(a.cash<amount)return i.reply("Yeterli bakiyen yok.");a.cash-=amount;b.cash+=amount;db.set("economy",money);return i.reply(`${to} kullanıcısına **${amount}** aktarıldı.`);}
  } catch(e) {
    console.error(e);
    if(!i.replied&&!i.deferred) i.reply({content:"Hata: "+e.message,ephemeral:true}).catch(()=>{});
  }
});

setInterval(async()=>{
  const r=db.get("reminders"),now=Date.now();
  for(const [id,x] of Object.entries(r)) if(x.at<=now) {
    client.channels.cache.get(x.channel)?.send(`<@${x.user}> Hatırlatma: ${x.text}`).catch(()=>{});
    delete r[id];
  }
  db.set("reminders",r);

  const g=db.get("giveaways");
  for(const [id,x] of Object.entries(g)) if(x.end<=now) {
    const ch=client.channels.cache.get(x.channel);
    const m=ch?await ch.messages.fetch(id).catch(()=>null):null;
    if(m){
      const rr=m.reactions.cache.get("🎉"),us=rr?await rr.users.fetch():new Map();
      const arr=[...us.values()].filter(u=>!u.bot);
      ch?.send(arr.length?`Çekiliş bitti. Kazanan: ${arr[Math.floor(Math.random()*arr.length)]} — **${x.prize}**`:`Çekiliş bitti. Katılımcı yok.`).catch(()=>{});
    }
    delete g[id];
  }
  db.set("giveaways",g);
},15000);

client.login(TOKEN);
